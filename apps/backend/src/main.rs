mod bootstrap;
mod config;
mod error;
mod extractors;
mod routes;
mod security;
mod state;

use crate::config::AppConfig;
use crate::state::AppState;
use anyhow::Context;
use axum::http::{header, Method};
use sqlx::mysql::MySqlPoolOptions;
use std::net::SocketAddr;
use tower_http::cors::{Any, CorsLayer};
use tower_http::trace::TraceLayer;
use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt};

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    let _ = dotenvy::dotenv();

    tracing_subscriber::registry()
        .with(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "wsc_backend=info,tower_http=info".into()),
        )
        .with(tracing_subscriber::fmt::layer())
        .init();

    let config = AppConfig::from_env()?;
    tracing::info!("Connecting to MariaDB/MySQL...");

    let db = MySqlPoolOptions::new()
        .max_connections(16)
        .connect(&config.database_url)
        .await
        .context("Failed to connect to MariaDB/MySQL (check DATABASE_URL in .env)")?;

    bootstrap::run_migrations_and_seed(&db, &config).await?;

    let cors = build_cors(&config.cors_origins);
    let addr: SocketAddr = format!("{}:{}", config.host, config.port).parse()?;
    let state = AppState::new(db, config);

    let app = routes::api_router()
        .layer(cors)
        .layer(TraceLayer::new_for_http())
        .with_state(state);

    tracing::info!("WSC Rust Backend listening on http://{addr}");
    let listener = tokio::net::TcpListener::bind(addr).await?;
    axum::serve(
        listener,
        app.into_make_service_with_connect_info::<SocketAddr>(),
    )
    .await?;

    Ok(())
}

fn build_cors(_origins: &[String]) -> CorsLayer {
    // Allow WaveClient embedded CEF (`nui://game`, `https://cfx-nui-*`), localhost & Tauri cleanly.
    CorsLayer::new()
        .allow_origin(Any)
        .allow_methods([Method::GET, Method::POST, Method::PUT, Method::DELETE, Method::OPTIONS])
        .allow_headers([header::AUTHORIZATION, header::CONTENT_TYPE])
}
