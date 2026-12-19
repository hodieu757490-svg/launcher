use crate::error::AppError;
use crate::security::verify_jwt;
use crate::state::AppState;
use axum::{
    async_trait,
    extract::FromRequestParts,
    http::{header, request::Parts},
};
use shared_types::UserRole;

#[derive(Debug, Clone)]
pub struct AuthUser {
    pub id: u64,
    pub username: String,
    pub role: UserRole,
}

#[derive(Debug, Clone)]
pub struct StaffUser(pub AuthUser);

#[derive(Debug, Clone)]
pub struct AdminUser(pub AuthUser);

#[derive(Debug, Clone)]
pub struct ServerSecretGuard;

#[async_trait]
impl FromRequestParts<AppState> for AuthUser {
    type Rejection = AppError;

    async fn from_request_parts(parts: &mut Parts, state: &AppState) -> Result<Self, Self::Rejection> {
        let auth_header = parts
            .headers
            .get(header::AUTHORIZATION)
            .and_then(|v| v.to_str().ok())
            .ok_or_else(|| AppError::Unauthorized("Missing Authorization header".to_string()))?;

        let token = auth_header
            .strip_prefix("Bearer ")
            .ok_or_else(|| AppError::Unauthorized("Expected Bearer token".to_string()))?;

        let claims = verify_jwt(token, &state.config.jwt_secret)?;

        // Always fetch live role and ban state from DB so bans/demotions take effect immediately.
        let row: Option<(u64, String, String, bool)> = sqlx::query_as(
            "SELECT id, username, role, is_banned FROM users WHERE id = ?",
        )
        .bind(claims.sub)
        .fetch_optional(&state.db)
        .await?;

        let (id, username, role_str, is_banned) =
            row.ok_or_else(|| AppError::Unauthorized("Account no longer exists".to_string()))?;

        if is_banned {
            return Err(AppError::Forbidden("Account is banned".to_string()));
        }

        Ok(AuthUser {
            id,
            username,
            role: UserRole::from_db(&role_str),
        })
    }
}

#[async_trait]
impl FromRequestParts<AppState> for StaffUser {
    type Rejection = AppError;

    async fn from_request_parts(parts: &mut Parts, state: &AppState) -> Result<Self, Self::Rejection> {
        let user = AuthUser::from_request_parts(parts, state).await?;
        if !user.role.is_staff() {
            return Err(AppError::Forbidden("Staff permission required".to_string()));
        }
        Ok(StaffUser(user))
    }
}

#[async_trait]
impl FromRequestParts<AppState> for AdminUser {
    type Rejection = AppError;

    async fn from_request_parts(parts: &mut Parts, state: &AppState) -> Result<Self, Self::Rejection> {
        let user = AuthUser::from_request_parts(parts, state).await?;
        if !user.role.is_admin() {
            return Err(AppError::Forbidden("Admin permission required".to_string()));
        }
        Ok(AdminUser(user))
    }
}

#[async_trait]
impl FromRequestParts<AppState> for ServerSecretGuard {
    type Rejection = AppError;

    async fn from_request_parts(parts: &mut Parts, state: &AppState) -> Result<Self, Self::Rejection> {
        let secret = parts
            .headers
            .get("x-server-secret")
            .and_then(|v| v.to_str().ok())
            .ok_or_else(|| AppError::Unauthorized("Missing X-Server-Secret header".to_string()))?;

        if secret != state.config.server_api_secret {
            return Err(AppError::Forbidden("Invalid server secret".to_string()));
        }
        Ok(ServerSecretGuard)
    }
}
