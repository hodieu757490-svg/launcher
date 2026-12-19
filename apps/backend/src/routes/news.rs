use crate::error::AppResult;
use crate::extractors::AdminUser;
use crate::state::AppState;
use axum::{
    extract::{Path, State},
    routing::{delete, get, post},
    Json, Router,
};
use chrono::NaiveDateTime;
use serde::{Deserialize, Serialize};
use serde_json::json;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/", get(list_news))
        .route("/admin", post(create_news))
        .route("/admin/:id", delete(delete_news))
}

#[derive(Serialize)]
struct NewsDto {
    id: u64,
    title: String,
    category: String,
    summary: String,
    content_md: String,
    image_url: Option<String>,
    is_pinned: bool,
    published_at: String,
}

async fn list_news(State(state): State<AppState>) -> AppResult<Json<Vec<NewsDto>>> {
    let rows: Vec<(
        u64,
        String,
        String,
        String,
        String,
        Option<String>,
        bool,
        NaiveDateTime,
    )> = sqlx::query_as(
        "SELECT id, title, category, summary, content_md, image_url, is_pinned, published_at FROM news_posts ORDER BY is_pinned DESC, published_at DESC LIMIT 30",
    )
    .fetch_all(&state.db)
    .await?;

    let list = rows
        .into_iter()
        .map(|r| NewsDto {
            id: r.0,
            title: r.1,
            category: r.2,
            summary: r.3,
            content_md: r.4,
            image_url: r.5,
            is_pinned: r.6,
            published_at: r.7.to_string(),
        })
        .collect();

    Ok(Json(list))
}

#[derive(Deserialize)]
struct CreateNewsRequest {
    title: String,
    category: String,
    summary: String,
    content_md: String,
    image_url: Option<String>,
    is_pinned: Option<bool>,
}

async fn create_news(
    State(state): State<AppState>,
    AdminUser(admin): AdminUser,
    Json(req): Json<CreateNewsRequest>,
) -> AppResult<Json<serde_json::Value>> {
    let res = sqlx::query(
        "INSERT INTO news_posts (title, category, summary, content_md, image_url, is_pinned, author_id) VALUES (?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(req.title.trim())
    .bind(req.category.trim())
    .bind(req.summary.trim())
    .bind(req.content_md.trim())
    .bind(req.image_url.as_deref())
    .bind(req.is_pinned.unwrap_or(false))
    .bind(admin.id)
    .execute(&state.db)
    .await?;

    let id = res.last_insert_id();
    state
        .write_audit(
            Some(admin.id),
            "news.create",
            "news_post",
            &id.to_string(),
            json!({ "title": req.title }),
        )
        .await;

    Ok(Json(json!({ "id": id })))
}

async fn delete_news(
    State(state): State<AppState>,
    AdminUser(admin): AdminUser,
    Path(id): Path<u64>,
) -> AppResult<Json<serde_json::Value>> {
    sqlx::query("DELETE FROM news_posts WHERE id = ?")
        .bind(id)
        .execute(&state.db)
        .await?;

    state
        .write_audit(
            Some(admin.id),
            "news.delete",
            "news_post",
            &id.to_string(),
            json!({}),
        )
        .await;

    Ok(Json(json!({ "deleted": true })))
}
