use crate::error::{AppError, AppResult};
use crate::extractors::{AuthUser, ServerSecretGuard, StaffUser};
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
        .route("/apply", post(apply_whitelist))
        .route("/me", get(my_applications))
        .route("/admin/queue", get(list_applications))
        .route("/admin/:id/review", post(review_application))
        .route("/server/queue", get(server_list_applications))
        .route("/server/:id/review", post(server_review_application))
}

#[derive(Deserialize)]
struct ApplyWhitelistRequest {
    character_name: String,
    age: u16,
    rp_experience: String,
    backstory: String,
    scenario_answer: String,
}

#[derive(Serialize)]
struct WhitelistApplicationDto {
    id: u64,
    user_id: u64,
    username: String,
    discord_username: Option<String>,
    character_name: String,
    age: u16,
    rp_experience: String,
    backstory: String,
    scenario_answer: String,
    status: String,
    review_note: Option<String>,
    created_at: String,
    reviewed_at: Option<String>,
}

async fn apply_whitelist(
    State(state): State<AppState>,
    user: AuthUser,
    Json(req): Json<ApplyWhitelistRequest>,
) -> AppResult<Json<serde_json::Value>> {
    if req.character_name.trim().len() < 3 {
        return Err(AppError::BadRequest("Character name is too short".to_string()));
    }
    if req.age < 16 || req.age > 99 {
        return Err(AppError::BadRequest("Character age must be between 16 and 99".to_string()));
    }
    if req.backstory.trim().len() < 40 {
        return Err(AppError::BadRequest(
            "Character backstory must be at least 40 characters".to_string(),
        ));
    }

    let existing: Option<(String,)> = sqlx::query_as(
        "SELECT status FROM whitelist_applications WHERE user_id = ? AND status IN ('pending', 'approved') LIMIT 1",
    )
    .bind(user.id)
    .fetch_optional(&state.db)
    .await?;

    if let Some((status,)) = existing {
        return Err(AppError::Conflict(format!(
            "You already have a whitelist application with status: {status}"
        )));
    }

    let res = sqlx::query(
        "INSERT INTO whitelist_applications (user_id, character_name, age, rp_experience, backstory, scenario_answer, status) VALUES (?, ?, ?, ?, ?, ?, 'pending')",
    )
    .bind(user.id)
    .bind(req.character_name.trim())
    .bind(req.age)
    .bind(req.rp_experience.trim())
    .bind(req.backstory.trim())
    .bind(req.scenario_answer.trim())
    .execute(&state.db)
    .await?;

    let app_id = res.last_insert_id();
    Ok(Json(json!({
        "id": app_id,
        "status": "pending",
        "message": "Whitelist application submitted successfully"
    })))
}

async fn my_applications(
    State(state): State<AppState>,
    user: AuthUser,
) -> AppResult<Json<Vec<WhitelistApplicationDto>>> {
    let rows: Vec<(
        u64,
        u64,
        String,
        Option<String>,
        String,
        u16,
        String,
        String,
        String,
        String,
        Option<String>,
        NaiveDateTime,
        Option<NaiveDateTime>,
    )> = sqlx::query_as(
        "SELECT w.id, w.user_id, u.username, u.discord_username, w.character_name, w.age, w.rp_experience, w.backstory, w.scenario_answer, w.status, w.review_note, w.created_at, w.reviewed_at \
         FROM whitelist_applications w JOIN users u ON u.id = w.user_id \
         WHERE w.user_id = ? ORDER BY w.created_at DESC",
    )
    .bind(user.id)
    .fetch_all(&state.db)
    .await?;

    let list = rows
        .into_iter()
        .map(|r| WhitelistApplicationDto {
            id: r.0,
            user_id: r.1,
            username: r.2,
            discord_username: r.3,
            character_name: r.4,
            age: r.5,
            rp_experience: r.6,
            backstory: r.7,
            scenario_answer: r.8,
            status: r.9,
            review_note: r.10,
            created_at: r.11.to_string(),
            reviewed_at: r.12.map(|d| d.to_string()),
        })
        .collect();

    Ok(Json(list))
}

#[derive(Deserialize)]
struct ListQuery {
    status: Option<String>,
}

async fn list_applications(
    State(state): State<AppState>,
    StaffUser(_staff): StaffUser,
    Query(query): Query<ListQuery>,
) -> AppResult<Json<Vec<WhitelistApplicationDto>>> {
    let status_filter = query.status.unwrap_or_else(|| "all".to_string());

    let rows: Vec<(
        u64,
        u64,
        String,
        Option<String>,
        String,
        u16,
        String,
        String,
        String,
        String,
        Option<String>,
        NaiveDateTime,
        Option<NaiveDateTime>,
    )> = if status_filter == "all" {
        sqlx::query_as(
            "SELECT w.id, w.user_id, u.username, u.discord_username, w.character_name, w.age, w.rp_experience, w.backstory, w.scenario_answer, w.status, w.review_note, w.created_at, w.reviewed_at \
             FROM whitelist_applications w JOIN users u ON u.id = w.user_id \
             ORDER BY FIELD(w.status, 'pending', 'approved', 'rejected'), w.created_at DESC LIMIT 200",
        )
        .fetch_all(&state.db)
        .await?
    } else {
        sqlx::query_as(
            "SELECT w.id, w.user_id, u.username, u.discord_username, w.character_name, w.age, w.rp_experience, w.backstory, w.scenario_answer, w.status, w.review_note, w.created_at, w.reviewed_at \
             FROM whitelist_applications w JOIN users u ON u.id = w.user_id \
             WHERE w.status = ? ORDER BY w.created_at DESC LIMIT 200",
        )
        .bind(&status_filter)
        .fetch_all(&state.db)
        .await?
    };

    let list = rows
        .into_iter()
        .map(|r| WhitelistApplicationDto {
            id: r.0,
            user_id: r.1,
            username: r.2,
            discord_username: r.3,
            character_name: r.4,
            age: r.5,
            rp_experience: r.6,
            backstory: r.7,
            scenario_answer: r.8,
            status: r.9,
            review_note: r.10,
            created_at: r.11.to_string(),
            reviewed_at: r.12.map(|d| d.to_string()),
        })
        .collect();

    Ok(Json(list))
}

#[derive(Deserialize)]
struct ReviewRequest {
    decision: String, // "approved" | "rejected"
    note: Option<String>,
}

async fn review_application(
    State(state): State<AppState>,
    StaffUser(staff): StaffUser,
    Path(app_id): Path<u64>,
    Json(req): Json<ReviewRequest>,
) -> AppResult<Json<serde_json::Value>> {
    let decision = req.decision.to_ascii_lowercase();
    if decision != "approved" && decision != "rejected" {
        return Err(AppError::BadRequest(
            "Decision must be 'approved' or 'rejected'".to_string(),
        ));
    }

    let app_info: Option<(u64, String, Option<String>)> = sqlx::query_as(
        "SELECT w.user_id, w.character_name, u.discord_id FROM whitelist_applications w JOIN users u ON u.id = w.user_id WHERE w.id = ?",
    )
    .bind(app_id)
    .fetch_optional(&state.db)
    .await?;

    let (target_user_id, char_name, discord_id) =
        app_info.ok_or_else(|| AppError::NotFound("Whitelist application not found".to_string()))?;

    sqlx::query(
        "UPDATE whitelist_applications SET status = ?, reviewer_id = ?, review_note = ?, reviewed_at = NOW() WHERE id = ?",
    )
    .bind(&decision)
    .bind(staff.id)
    .bind(req.note.as_deref())
    .bind(app_id)
    .execute(&state.db)
    .await?;

    state
        .write_audit(
            Some(staff.id),
            &format!("whitelist.{decision}"),
            "whitelist_application",
            &app_id.to_string(),
            json!({ "target_user_id": target_user_id, "note": req.note }),
        )
        .await;

    // Optional Discord webhook notification
    if let Some(webhook_url) = state.config.discord_whitelist_webhook_url.clone() {
        let http = state.http.clone();
        let mention = discord_id
            .map(|id| format!("<@{id}>"))
            .unwrap_or_else(|| format!("User #{target_user_id}"));
        let status_label = if decision == "approved" {
            "APPROVED"
        } else {
            "REJECTED"
        };
        let note_text = req.note.unwrap_or_else(|| "No note".to_string());
        tokio::spawn(async move {
            let _ = http
                .post(webhook_url)
                .json(&json!({
                    "content": format!("**[WHITELIST {status_label}]** {mention} — Nhân vật: `{char_name}` | Ghi chú: {note_text}")
                }))
                .send()
                .await;
        });
    }

    Ok(Json(json!({
        "id": app_id,
        "status": decision,
        "reviewed_by": staff.username
    })))
}

/// Allows txAdmin / FXServer console (`wsc-auth-bridge`) to view Whitelist queue using X-Server-Secret.
async fn server_list_applications(
    State(state): State<AppState>,
    _guard: ServerSecretGuard,
    Query(query): Query<ListQuery>,
) -> AppResult<Json<Vec<WhitelistApplicationDto>>> {
    let status_filter = query.status.unwrap_or_else(|| "pending".to_string());
    let rows: Vec<(
        u64,
        u64,
        String,
        Option<String>,
        String,
        u16,
        String,
        String,
        String,
        String,
        Option<String>,
        NaiveDateTime,
        Option<NaiveDateTime>,
    )> = if status_filter == "all" {
        sqlx::query_as(
            "SELECT w.id, w.user_id, u.username, u.discord_username, w.character_name, w.age, w.rp_experience, w.backstory, w.scenario_answer, w.status, w.review_note, w.created_at, w.reviewed_at \
             FROM whitelist_applications w JOIN users u ON u.id = w.user_id ORDER BY w.created_at DESC LIMIT 50",
        )
        .fetch_all(&state.db)
        .await?
    } else {
        sqlx::query_as(
            "SELECT w.id, w.user_id, u.username, u.discord_username, w.character_name, w.age, w.rp_experience, w.backstory, w.scenario_answer, w.status, w.review_note, w.created_at, w.reviewed_at \
             FROM whitelist_applications w JOIN users u ON u.id = w.user_id WHERE w.status = ? ORDER BY w.created_at ASC LIMIT 50",
        )
        .bind(&status_filter)
        .fetch_all(&state.db)
        .await?
    };

    Ok(Json(
        rows.into_iter()
            .map(|r| WhitelistApplicationDto {
                id: r.0,
                user_id: r.1,
                username: r.2,
                discord_username: r.3,
                character_name: r.4,
                age: r.5,
                rp_experience: r.6,
                backstory: r.7,
                scenario_answer: r.8,
                status: r.9,
                review_note: r.10,
                created_at: r.11.to_string(),
                reviewed_at: r.12.map(|d| d.to_string()),
            })
            .collect(),
    ))
}

/// Allows txAdmin / FXServer console (`wsc-auth-bridge`) to approve/reject Whitelist directly.
async fn server_review_application(
    State(state): State<AppState>,
    _guard: ServerSecretGuard,
    Path(app_id): Path<u64>,
    Json(req): Json<ReviewRequest>,
) -> AppResult<Json<serde_json::Value>> {
    let decision = req.decision.to_ascii_lowercase();
    if decision != "approved" && decision != "rejected" {
        return Err(AppError::BadRequest(
            "Decision must be 'approved' or 'rejected'".to_string(),
        ));
    }

    let exists: Option<(u64, String)> = sqlx::query_as(
        "SELECT user_id, character_name FROM whitelist_applications WHERE id = ?",
    )
    .bind(app_id)
    .fetch_optional(&state.db)
    .await?;

    let (target_user_id, char_name) =
        exists.ok_or_else(|| AppError::NotFound("Whitelist application not found".to_string()))?;

    sqlx::query(
        "UPDATE whitelist_applications SET status = ?, review_note = ?, reviewed_at = NOW() WHERE id = ?",
    )
    .bind(&decision)
    .bind(req.note.as_deref())
    .bind(app_id)
    .execute(&state.db)
    .await?;

    state
        .write_audit(
            None,
            &format!("txadmin.whitelist.{decision}"),
            "whitelist_application",
            &app_id.to_string(),
            json!({ "target_user_id": target_user_id, "character_name": char_name, "note": req.note }),
        )
        .await;

    Ok(Json(json!({
        "id": app_id,
        "character_name": char_name,
        "status": decision,
        "reviewed_by": "txAdmin Console"
    })))
}
