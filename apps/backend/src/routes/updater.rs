use crate::error::AppResult;
use crate::extractors::AdminUser;
use crate::state::AppState;
use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use chrono::{NaiveDateTime, TimeZone, Utc};
use serde::{Deserialize, Serialize};
use serde_json::json;
use shared_types::{ClientFileEntry, ClientManifest, TauriUpdateResponse};

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/launcher/:target/:arch/:current_version", get(check_launcher_update))
        .route("/client/manifest", get(get_client_manifest))
        .route("/releases", get(list_releases))
        .route("/admin/releases", post(publish_release))
}

/// Tauri v2 Updater endpoint: returns 204 No Content when already up to date,
/// or 200 JSON matching Tauri v2 updater format when a newer version is available.
async fn check_launcher_update(
    State(state): State<AppState>,
    Path((_target, _arch, current_version)): Path<(String, String, String)>,
) -> AppResult<Response> {
    let row: Option<(String, String, String, String, NaiveDateTime)> = sqlx::query_as(
        "SELECT version, download_url, signature, notes, published_at FROM releases \
         WHERE component = 'launcher' AND channel = 'stable' ORDER BY published_at DESC LIMIT 1",
    )
    .fetch_optional(&state.db)
    .await?;

    let Some((version, url, signature, notes, published_at)) = row else {
        return Ok(StatusCode::NO_CONTENT.into_response());
    };

    if version.trim_start_matches('v') == current_version.trim_start_matches('v') {
        return Ok(StatusCode::NO_CONTENT.into_response());
    }

    let payload = TauriUpdateResponse {
        version,
        notes,
        pub_date: Utc.from_utc_datetime(&published_at),
        url,
        signature,
    };

    Ok((StatusCode::OK, Json(payload)).into_response())
}

#[derive(Deserialize)]
struct ManifestQuery {
    channel: Option<String>,
}

async fn get_client_manifest(
    State(state): State<AppState>,
    Query(query): Query<ManifestQuery>,
) -> AppResult<Json<ClientManifest>> {
    let channel = query.channel.unwrap_or_else(|| "stable".to_string());
    let row: Option<(String, String, Option<String>, NaiveDateTime)> = sqlx::query_as(
        "SELECT version, notes, manifest_json, published_at FROM releases \
         WHERE component = 'client' AND channel = ? ORDER BY published_at DESC LIMIT 1",
    )
    .bind(&channel)
    .fetch_optional(&state.db)
    .await?;

    if let Some((version, notes, manifest_json, published_at)) = row {
        let files: Vec<ClientFileEntry> = manifest_json
            .as_deref()
            .and_then(|j| serde_json::from_str(j).ok())
            .unwrap_or_default();

        return Ok(Json(ClientManifest {
            channel,
            version,
            published_at: Utc.from_utc_datetime(&published_at),
            notes,
            files,
        }));
    }

    Ok(Json(ClientManifest {
        channel,
        version: "0.1.0".to_string(),
        published_at: Utc::now(),
        notes: "Initial client baseline".to_string(),
        files: vec![],
    }))
}

#[derive(Serialize)]
struct ReleaseDto {
    id: u64,
    component: String,
    channel: String,
    version: String,
    download_url: String,
    sha256: String,
    notes: String,
    published_at: String,
}

async fn list_releases(State(state): State<AppState>) -> AppResult<Json<Vec<ReleaseDto>>> {
    let rows: Vec<(u64, String, String, String, String, String, String, NaiveDateTime)> =
        sqlx::query_as(
            "SELECT id, component, channel, version, download_url, sha256, notes, published_at FROM releases ORDER BY published_at DESC LIMIT 50",
        )
        .fetch_all(&state.db)
        .await?;

    Ok(Json(
        rows.into_iter()
            .map(|r| ReleaseDto {
                id: r.0,
                component: r.1,
                channel: r.2,
                version: r.3,
                download_url: r.4,
                sha256: r.5,
                notes: r.6,
                published_at: r.7.to_string(),
            })
            .collect(),
    ))
}

#[derive(Deserialize)]
struct PublishReleaseRequest {
    component: String, // "launcher" | "client" | "cache"
    channel: Option<String>,
    version: String,
    download_url: String,
    sha256: Option<String>,
    signature: Option<String>,
    files: Option<Vec<ClientFileEntry>>,
    notes: String,
}

async fn publish_release(
    State(state): State<AppState>,
    AdminUser(admin): AdminUser,
    Json(req): Json<PublishReleaseRequest>,
) -> AppResult<Json<serde_json::Value>> {
    let channel = req.channel.unwrap_or_else(|| "stable".to_string());
    let manifest_json = req
        .files
        .as_ref()
        .and_then(|f| serde_json::to_string(f).ok());

    sqlx::query(
        "INSERT INTO releases (component, channel, version, download_url, sha256, signature, manifest_json, notes) \
         VALUES (?, ?, ?, ?, ?, ?, ?, ?) \
         ON DUPLICATE KEY UPDATE download_url=VALUES(download_url), sha256=VALUES(sha256), signature=VALUES(signature), manifest_json=VALUES(manifest_json), notes=VALUES(notes), published_at=NOW()",
    )
    .bind(&req.component)
    .bind(&channel)
    .bind(&req.version)
    .bind(&req.download_url)
    .bind(req.sha256.unwrap_or_default())
    .bind(req.signature.unwrap_or_default())
    .bind(manifest_json)
    .bind(&req.notes)
    .execute(&state.db)
    .await?;

    state
        .write_audit(
            Some(admin.id),
            "release.publish",
            &req.component,
            &req.version,
            json!({ "channel": channel, "download_url": req.download_url }),
        )
        .await;

    Ok(Json(json!({ "ok": true, "version": req.version })))
}
