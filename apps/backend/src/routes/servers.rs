use crate::error::AppResult;
use crate::extractors::{AdminUser, ServerSecretGuard};
use crate::state::AppState;
use axum::{
    extract::{Path, State},
    routing::{get, post},
    Json, Router,
};
use serde::{Deserialize, Serialize};
use serde_json::json;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/", get(list_servers))
        .route("/admin", post(upsert_server))
        .route("/:slug/heartbeat", post(server_heartbeat))
}

#[derive(Serialize)]
struct ServerDto {
    id: u64,
    slug: String,
    name: String,
    description: String,
    host: String,
    port: u16,
    max_players: u32,
    current_players: u32,
    status: String,
    require_whitelist: bool,
    tags: Vec<String>,
}

async fn list_servers(State(state): State<AppState>) -> AppResult<Json<Vec<ServerDto>>> {
    let rows: Vec<(
        u64,
        String,
        String,
        String,
        String,
        u16,
        u32,
        u32,
        String,
        bool,
        String,
    )> = sqlx::query_as(
        "SELECT id, slug, name, description, host, port, max_players, current_players, status, require_whitelist, tags_json FROM servers ORDER BY id ASC",
    )
    .fetch_all(&state.db)
    .await?;

    let list = rows
        .into_iter()
        .map(|r| {
            let tags: Vec<String> = serde_json::from_str(&r.10).unwrap_or_default();
            ServerDto {
                id: r.0,
                slug: r.1,
                name: r.2,
                description: r.3,
                host: r.4,
                port: r.5,
                max_players: r.6,
                current_players: r.7,
                status: r.8,
                require_whitelist: r.9,
                tags,
            }
        })
        .collect();

    Ok(Json(list))
}

#[derive(Deserialize)]
struct UpsertServerRequest {
    slug: String,
    name: String,
    description: String,
    host: String,
    port: u16,
    max_players: u32,
    status: String,
    require_whitelist: bool,
    tags: Vec<String>,
}

async fn upsert_server(
    State(state): State<AppState>,
    AdminUser(admin): AdminUser,
    Json(req): Json<UpsertServerRequest>,
) -> AppResult<Json<serde_json::Value>> {
    let tags_json = serde_json::to_string(&req.tags).unwrap_or_else(|_| "[]".to_string());
    sqlx::query(
        "INSERT INTO servers (slug, name, description, host, port, max_players, status, require_whitelist, tags_json) \
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) \
         ON DUPLICATE KEY UPDATE name=VALUES(name), description=VALUES(description), host=VALUES(host), port=VALUES(port), max_players=VALUES(max_players), status=VALUES(status), require_whitelist=VALUES(require_whitelist), tags_json=VALUES(tags_json)",
    )
    .bind(&req.slug)
    .bind(&req.name)
    .bind(&req.description)
    .bind(&req.host)
    .bind(req.port)
    .bind(req.max_players)
    .bind(&req.status)
    .bind(req.require_whitelist)
    .bind(&tags_json)
    .execute(&state.db)
    .await?;

    state
        .write_audit(
            Some(admin.id),
            "server.upsert",
            "server",
            &req.slug,
            json!({ "name": req.name, "status": req.status }),
        )
        .await;

    Ok(Json(json!({ "ok": true, "slug": req.slug })))
}

#[derive(Deserialize)]
struct HeartbeatRequest {
    current_players: u32,
    max_players: Option<u32>,
    status: Option<String>,
}

async fn server_heartbeat(
    State(state): State<AppState>,
    _guard: ServerSecretGuard,
    Path(slug): Path<String>,
    Json(req): Json<HeartbeatRequest>,
) -> AppResult<Json<serde_json::Value>> {
    let status = req.status.unwrap_or_else(|| "online".to_string());
    if let Some(max_p) = req.max_players {
        sqlx::query(
            "UPDATE servers SET current_players = ?, max_players = ?, status = ?, last_heartbeat_at = NOW() WHERE slug = ?",
        )
        .bind(req.current_players)
        .bind(max_p)
        .bind(&status)
        .bind(&slug)
        .execute(&state.db)
        .await?;
    } else {
        sqlx::query(
            "UPDATE servers SET current_players = ?, status = ?, last_heartbeat_at = NOW() WHERE slug = ?",
        )
        .bind(req.current_players)
        .bind(&status)
        .bind(&slug)
        .execute(&state.db)
        .await?;
    }

    Ok(Json(json!({ "ok": true })))
}
