pub mod admin;
pub mod auth;
pub mod news;
pub mod servers;
pub mod tickets;
pub mod updater;
pub mod whitelist;

use crate::state::AppState;
use axum::{routing::get, Json, Router};
use serde_json::json;

pub fn api_router() -> Router<AppState> {
    Router::new()
        .route("/health", get(health))
        .nest("/api/v1/auth", auth::router())
        .nest("/api/v1/whitelist", whitelist::router())
        .nest("/api/v1/tickets", tickets::router())
        .nest("/api/v1/servers", servers::router())
        .nest("/api/v1/news", news::router())
        .nest("/api/v1/updater", updater::router())
        .nest("/api/v1/admin", admin::router())
}

async fn health() -> Json<serde_json::Value> {
    Json(json!({
        "status": "ok",
        "service": "wsc-backend",
        "version": env!("CARGO_PKG_VERSION")
    }))
}
