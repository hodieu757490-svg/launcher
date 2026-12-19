use crate::error::{AppError, AppResult};
use crate::extractors::{AdminUser, StaffUser};
use crate::state::AppState;
use axum::{
    extract::{Path, Query, State},
    routing::{get, post},
    Json, Router,
};
use chrono::NaiveDateTime;
use serde::{Deserialize, Serialize};
use serde_json::json;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/stats", get(dashboard_stats))
        .route("/users", get(list_users))
        .route("/users/:id/ban", post(ban_user))
        .route("/users/:id/unban", post(unban_user))
        .route("/users/:id/role", post(update_role))
        .route("/audit", get(list_audit_logs))
}

async fn dashboard_stats(
    State(state): State<AppState>,
    StaffUser(_staff): StaffUser,
) -> AppResult<Json<serde_json::Value>> {
    let (total_users,): (i64,) = sqlx::query_as("SELECT COUNT(*) FROM users")
        .fetch_one(&state.db)
        .await?;
    let (banned_users,): (i64,) = sqlx::query_as("SELECT COUNT(*) FROM users WHERE is_banned = 1")
        .fetch_one(&state.db)
        .await?;
    let (pending_wl,): (i64,) =
        sqlx::query_as("SELECT COUNT(*) FROM whitelist_applications WHERE status = 'pending'")
            .fetch_one(&state.db)
            .await?;
    let (approved_wl,): (i64,) =
        sqlx::query_as("SELECT COUNT(*) FROM whitelist_applications WHERE status = 'approved'")
            .fetch_one(&state.db)
            .await?;
    let (online_players,): (Option<i64>,) =
        sqlx::query_as("SELECT SUM(current_players) FROM servers WHERE status = 'online'")
            .fetch_one(&state.db)
            .await?;

    Ok(Json(json!({
        "total_users": total_users,
        "banned_users": banned_users,
        "pending_whitelists": pending_wl,
        "approved_whitelists": approved_wl,
        "online_players": online_players.unwrap_or(0),
    })))
}

#[derive(Deserialize)]
struct UserSearchQuery {
    q: Option<String>,
}

#[derive(Serialize)]
struct AdminUserRow {
    id: u64,
    username: String,
    email: String,
    role: String,
    discord_id: Option<String>,
    discord_username: Option<String>,
    hwid_hash: Option<String>,
    is_banned: bool,
    ban_reason: Option<String>,
    created_at: String,
}

async fn list_users(
    State(state): State<AppState>,
    StaffUser(_staff): StaffUser,
    Query(query): Query<UserSearchQuery>,
) -> AppResult<Json<Vec<AdminUserRow>>> {
    let rows: Vec<(
        u64,
        String,
        String,
        String,
        Option<String>,
        Option<String>,
        Option<String>,
        bool,
        Option<String>,
        NaiveDateTime,
    )> = if let Some(q) = query.q.filter(|s| !s.trim().is_empty()) {
        let like = format!("%{}%", q.trim());
        sqlx::query_as(
            "SELECT id, username, email, role, discord_id, discord_username, hwid_hash, is_banned, ban_reason, created_at \
             FROM users WHERE username LIKE ? OR email LIKE ? OR discord_username LIKE ? ORDER BY created_at DESC LIMIT 100",
        )
        .bind(&like)
        .bind(&like)
        .bind(&like)
        .fetch_all(&state.db)
        .await?
    } else {
        sqlx::query_as(
            "SELECT id, username, email, role, discord_id, discord_username, hwid_hash, is_banned, ban_reason, created_at \
             FROM users ORDER BY created_at DESC LIMIT 100",
        )
        .fetch_all(&state.db)
        .await?
    };

    Ok(Json(
        rows.into_iter()
            .map(|r| AdminUserRow {
                id: r.0,
                username: r.1,
                email: r.2,
                role: r.3,
                discord_id: r.4,
                discord_username: r.5,
                hwid_hash: r.6,
                is_banned: r.7,
                ban_reason: r.8,
                created_at: r.9.to_string(),
            })
            .collect(),
    ))
}

#[derive(Deserialize)]
struct BanRequest {
    reason: String,
}

async fn ban_user(
    State(state): State<AppState>,
    StaffUser(staff): StaffUser,
    Path(user_id): Path<u64>,
    Json(req): Json<BanRequest>,
) -> AppResult<Json<serde_json::Value>> {
    if user_id == staff.id {
        return Err(AppError::BadRequest("You cannot ban yourself".to_string()));
    }

    sqlx::query("UPDATE users SET is_banned = 1, ban_reason = ? WHERE id = ?")
        .bind(req.reason.trim())
        .bind(user_id)
        .execute(&state.db)
        .await?;

    state
        .write_audit(
            Some(staff.id),
            "user.ban",
            "user",
            &user_id.to_string(),
            json!({ "reason": req.reason }),
        )
        .await;

    Ok(Json(json!({ "ok": true, "banned": true })))
}

async fn unban_user(
    State(state): State<AppState>,
    StaffUser(staff): StaffUser,
    Path(user_id): Path<u64>,
) -> AppResult<Json<serde_json::Value>> {
    sqlx::query("UPDATE users SET is_banned = 0, ban_reason = NULL, ban_expires_at = NULL WHERE id = ?")
        .bind(user_id)
        .execute(&state.db)
        .await?;

    state
        .write_audit(
            Some(staff.id),
            "user.unban",
            "user",
            &user_id.to_string(),
            json!({}),
        )
        .await;

    Ok(Json(json!({ "ok": true, "banned": false })))
}

#[derive(Deserialize)]
struct RoleRequest {
    role: String,
}

async fn update_role(
    State(state): State<AppState>,
    AdminUser(admin): AdminUser,
    Path(user_id): Path<u64>,
    Json(req): Json<RoleRequest>,
) -> AppResult<Json<serde_json::Value>> {
    let role = req.role.to_ascii_lowercase();
    if !matches!(role.as_str(), "player" | "moderator" | "admin" | "superadmin") {
        return Err(AppError::BadRequest("Invalid role".to_string()));
    }

    sqlx::query("UPDATE users SET role = ? WHERE id = ?")
        .bind(&role)
        .bind(user_id)
        .execute(&state.db)
        .await?;

    state
        .write_audit(
            Some(admin.id),
            "user.role",
            "user",
            &user_id.to_string(),
            json!({ "role": role }),
        )
        .await;

    Ok(Json(json!({ "ok": true, "role": role })))
}

#[derive(Serialize)]
struct AuditRow {
    id: u64,
    actor_username: Option<String>,
    action: String,
    target_type: String,
    target_id: String,
    metadata_json: String,
    created_at: String,
}

async fn list_audit_logs(
    State(state): State<AppState>,
    StaffUser(_staff): StaffUser,
) -> AppResult<Json<Vec<AuditRow>>> {
    let rows: Vec<(u64, Option<String>, String, String, String, String, NaiveDateTime)> =
        sqlx::query_as(
            "SELECT a.id, u.username, a.action, a.target_type, a.target_id, a.metadata_json, a.created_at \
             FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_id ORDER BY a.created_at DESC LIMIT 100",
        )
        .fetch_all(&state.db)
        .await?;

    Ok(Json(
        rows.into_iter()
            .map(|r| AuditRow {
                id: r.0,
                actor_username: r.1,
                action: r.2,
                target_type: r.3,
                target_id: r.4,
                metadata_json: r.5,
                created_at: r.6.to_string(),
            })
            .collect(),
    ))
}
