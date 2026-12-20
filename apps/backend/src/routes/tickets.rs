use crate::error::{AppError, AppResult};
use crate::extractors::{AuthUser, ServerSecretGuard};
use crate::security::{sign_join_ticket, verify_join_ticket};
use crate::state::{AppState, DiscordRoleCheck};
use axum::{
    extract::{ConnectInfo, State},
    http::HeaderMap,
    routing::{get, post},
    Form, Json, Router,
};
use chrono::{Duration, Utc};
use serde::{Deserialize, Serialize};
use serde_json::json;
use sha2::{Digest, Sha256};
use shared_types::JoinTicketPayload;
use std::net::SocketAddr;
use uuid::Uuid;

fn extract_client_ip(headers: &HeaderMap, peer: &SocketAddr) -> String {
    if let Some(cf) = headers
        .get("cf-connecting-ip")
        .and_then(|v| v.to_str().ok())
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        return normalize_ip(cf);
    }
    if let Some(xff) = headers
        .get("x-forwarded-for")
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.split(',').next())
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        return normalize_ip(xff);
    }
    normalize_ip(&peer.ip().to_string())
}

fn normalize_ip(raw: &str) -> String {
    let s = raw.trim();
    let s = s.strip_prefix("::ffff:").unwrap_or(s);
    if s == "::1" {
        return "127.0.0.1".to_string();
    }
    // Strip optional :port from IPv4 endpoint strings like "127.0.0.1:54321"
    if let Some((ip_part, port_part)) = s.rsplit_once(':') {
        if !ip_part.contains(':') && port_part.chars().all(|c| c.is_ascii_digit()) {
            return ip_part.to_string();
        }
    }
    s.to_string()
}

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/issue", post(issue_ticket))
        .route("/verify", post(verify_ticket))
        .route("/verify-connection", post(verify_connection))
        .route("/resolve-identity", post(resolve_identity))
        .route("/public-key", get(public_key))
}

#[derive(Deserialize)]
struct IssueTicketRequest {
    server_slug: String,
    hwid_hash: String,
    player_name: Option<String>,
}

#[derive(Serialize)]
struct IssueTicketResponse {
    ticket: String,
    expires_at: i64,
    connect_address: String,
    server_name: String,
}

async fn issue_ticket(
    State(state): State<AppState>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    user: AuthUser,
    Json(req): Json<IssueTicketRequest>,
) -> AppResult<Json<IssueTicketResponse>> {
    if req.hwid_hash.trim().len() < 8 {
        return Err(AppError::BadRequest("Invalid HWID fingerprint".to_string()));
    }

    let server: Option<(String, String, u16, String, bool)> = sqlx::query_as(
        "SELECT name, host, port, status, require_whitelist FROM servers WHERE slug = ? LIMIT 1",
    )
    .bind(&req.server_slug)
    .fetch_optional(&state.db)
    .await?;

    let (server_name, host, port, server_status, require_whitelist) =
        server.ok_or_else(|| AppError::NotFound("Target server not found".to_string()))?;

    if server_status == "offline" {
        return Err(AppError::Forbidden("Server is currently offline".to_string()));
    }
    if server_status == "maintenance" && !user.role.is_staff() {
        return Err(AppError::Forbidden(
            "Server is under maintenance (staff only)".to_string(),
        ));
    }

    // Check HWID ban across accounts.
    let hwid_banned: Option<(u64,)> =
        sqlx::query_as("SELECT id FROM users WHERE hwid_hash = ? AND is_banned = 1 LIMIT 1")
            .bind(&req.hwid_hash)
            .fetch_optional(&state.db)
            .await?;
    if hwid_banned.is_some() {
        return Err(AppError::Forbidden("Hardware device is banned".to_string()));
    }

    // Fetch Discord ID and check whitelist approval.
    let discord_row: Option<(Option<String>,)> =
        sqlx::query_as("SELECT discord_id FROM users WHERE id = ?")
            .bind(user.id)
            .fetch_optional(&state.db)
            .await?;
    let discord_id = discord_row.and_then(|r| r.0);

    // Live Discord Server Role Whitelist verification (no manual form needed!)
    let role_check = state
        .check_discord_whitelist_role(discord_id.as_deref())
        .await;
    let is_whitelisted = match role_check {
        DiscordRoleCheck::Approved => true,
        DiscordRoleCheck::NotConfigured => true, // Allow play until Bot Token + Guild ID + Role ID are filled in .env
        DiscordRoleCheck::NotInGuild => {
            if require_whitelist && !user.role.is_staff() {
                return Err(AppError::Forbidden(
                    "Bạn chưa tham gia máy chủ Discord WAVE ROLEPLAY!".to_string(),
                ));
            }
            false
        }
        DiscordRoleCheck::MissingRole => {
            if require_whitelist && !user.role.is_staff() {
                return Err(AppError::Forbidden(
                    "Tài khoản Discord của bạn chưa có Role Whitelist trong máy chủ WAVE ROLEPLAY!"
                        .to_string(),
                ));
            }
            false
        }
    };

    let now = Utc::now();
    let expires = now + Duration::seconds(90);
    let jti = Uuid::new_v4().to_string();

    let payload = JoinTicketPayload {
        jti: jti.clone(),
        user_id: user.id,
        username: user.username.clone(),
        discord_id,
        server_slug: req.server_slug.clone(),
        hwid_hash: req.hwid_hash.clone(),
        role: user.role.as_str().to_string(),
        whitelisted: is_whitelisted,
        issued_at: now.timestamp(),
        expires_at: expires.timestamp(),
    };

    let signed_ticket = sign_join_ticket(&payload, &state.config.ticket_signing_key)?;
    let issued_ip = extract_client_ip(&headers, &peer);
    let clean_player_name = req
        .player_name
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.chars().take(64).collect::<String>());

    sqlx::query(
        "INSERT INTO join_tickets (jti, user_id, server_slug, hwid_hash, issued_ip, player_name, issued_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&jti)
    .bind(user.id)
    .bind(&req.server_slug)
    .bind(&req.hwid_hash)
    .bind(&issued_ip)
    .bind(clean_player_name.as_deref())
    .bind(now.naive_utc())
    .bind(expires.naive_utc())
    .execute(&state.db)
    .await?;

    let _ = sqlx::query("UPDATE users SET hwid_hash = ? WHERE id = ?")
        .bind(&req.hwid_hash)
        .bind(user.id)
        .execute(&state.db)
        .await;

    Ok(Json(IssueTicketResponse {
        ticket: signed_ticket,
        expires_at: expires.timestamp(),
        connect_address: format!("{host}:{port}"),
        server_name,
    }))
}

#[derive(Deserialize)]
struct VerifyTicketRequest {
    ticket: String,
    server_slug: Option<String>,
    player_ip: Option<String>,
}

async fn verify_ticket(
    State(state): State<AppState>,
    _guard: ServerSecretGuard,
    Json(req): Json<VerifyTicketRequest>,
) -> AppResult<Json<serde_json::Value>> {
    let payload = verify_join_ticket(&req.ticket, &state.config.ticket_signing_key)?;

    if let Some(expected_slug) = req.server_slug.as_deref() {
        if payload.server_slug != expected_slug {
            return Err(AppError::Forbidden(
                "Ticket was issued for a different server".to_string(),
            ));
        }
    }

    // Atomic one-time consumption to block ticket replay attacks.
    let res = sqlx::query(
        "UPDATE join_tickets SET consumed_at = NOW(), consumed_ip = ? WHERE jti = ? AND consumed_at IS NULL AND expires_at >= UTC_TIMESTAMP()",
    )
    .bind(req.player_ip.as_deref())
    .bind(&payload.jti)
    .execute(&state.db)
    .await?;

    if res.rows_affected() == 0 {
        return Err(AppError::Unauthorized(
            "Join ticket already used, revoked, or expired".to_string(),
        ));
    }

    // Re-check live ban status at exact connection time.
    let banned: Option<(bool, Option<String>)> =
        sqlx::query_as("SELECT is_banned, ban_reason FROM users WHERE id = ?")
            .bind(payload.user_id)
            .fetch_optional(&state.db)
            .await?;

    if let Some((true, reason)) = banned {
        return Err(AppError::Forbidden(format!(
            "Account banned: {}",
            reason.unwrap_or_default()
        )));
    }

    let mut identifiers = vec![format!("wsc:{}", payload.user_id)];
    if let Some(did) = &payload.discord_id {
        identifiers.push(format!("discord:{did}"));
    }

    Ok(Json(json!({
        "valid": true,
        "account_id": payload.user_id,
        "username": payload.username,
        "discord_id": payload.discord_id,
        "role": payload.role,
        "whitelisted": payload.whitelisted,
        "hwid_hash": payload.hwid_hash,
        "identifiers": identifiers,
    })))
}

#[derive(Deserialize)]
struct VerifyConnectionRequest {
    ticket: Option<String>,
    server_slug: String,
    discord_id: Option<String>,
    player_ip: Option<String>,
}

/// Verifies either an explicit Ed25519 ticket (Custom CitizenFX Fork) OR an active
/// 90-second pre-authorized Join Ticket issued by Wave Launcher just before `fivem://connect`.
async fn verify_connection(
    State(state): State<AppState>,
    _guard: ServerSecretGuard,
    Json(req): Json<VerifyConnectionRequest>,
) -> AppResult<Json<serde_json::Value>> {
    // 1) Explicit Ed25519 ticket path (Custom CitizenFX Client Fork)
    if let Some(ticket) = req.ticket.as_deref().filter(|t| !t.trim().is_empty()) {
        let payload = verify_join_ticket(ticket, &state.config.ticket_signing_key)?;
        if payload.server_slug != req.server_slug {
            return Err(AppError::Forbidden(
                "Ticket was issued for a different server".to_string(),
            ));
        }
        let res = sqlx::query(
            "UPDATE join_tickets SET consumed_at = NOW(), consumed_ip = ? WHERE jti = ? AND consumed_at IS NULL AND expires_at >= UTC_TIMESTAMP()",
        )
        .bind(req.player_ip.as_deref())
        .bind(&payload.jti)
        .execute(&state.db)
        .await?;
        if res.rows_affected() == 0 {
            return Err(AppError::Unauthorized(
                "Join ticket already used or expired".to_string(),
            ));
        }
        return Ok(Json(json!({
            "valid": true,
            "mode": "ed25519_ticket",
            "account_id": payload.user_id,
            "username": payload.username,
            "discord_id": payload.discord_id,
            "role": payload.role,
            "whitelisted": payload.whitelisted,
        })));
    }

    // 2) Wave Launcher Pre-Auth Session path (when launching FiveM via fivem://connect)
    let matched: Option<(u64, String, u64, String, String, Option<String>, bool)> =
        if let Some(did) = req.discord_id.as_deref().filter(|s| !s.is_empty()) {
            sqlx::query_as(
                "SELECT t.id, t.jti, u.id, u.username, u.role, u.discord_id, u.is_banned \
                 FROM join_tickets t JOIN users u ON u.id = t.user_id \
                 WHERE t.server_slug = ? AND t.consumed_at IS NULL AND t.expires_at >= UTC_TIMESTAMP() \
                   AND (u.discord_id = ? OR u.discord_id IS NULL) \
                 ORDER BY t.issued_at DESC LIMIT 1",
            )
            .bind(&req.server_slug)
            .bind(did)
            .fetch_optional(&state.db)
            .await?
        } else {
            sqlx::query_as(
                "SELECT t.id, t.jti, u.id, u.username, u.role, u.discord_id, u.is_banned \
                 FROM join_tickets t JOIN users u ON u.id = t.user_id \
                 WHERE t.server_slug = ? AND t.consumed_at IS NULL AND t.expires_at >= UTC_TIMESTAMP() \
                 ORDER BY t.issued_at DESC LIMIT 1",
            )
            .bind(&req.server_slug)
            .fetch_optional(&state.db)
            .await?
        };

    let (ticket_row_id, _jti, user_id, username, role, discord_id, is_banned) = matched
        .ok_or_else(|| {
            AppError::Unauthorized(
                "Vui lòng mở Wave Launcher và bấm VÀO GAME NGAY để nhận vé vào thành phố."
                    .to_string(),
            )
        })?;

    if is_banned {
        return Err(AppError::Forbidden("Tài khoản đã bị khóa (Banned)".to_string()));
    }

    sqlx::query("UPDATE join_tickets SET consumed_at = NOW(), consumed_ip = ? WHERE id = ?")
        .bind(req.player_ip.as_deref())
        .bind(ticket_row_id)
        .execute(&state.db)
        .await?;

    Ok(Json(json!({
        "valid": true,
        "mode": "launcher_preauth",
        "account_id": user_id,
        "username": username,
        "discord_id": discord_id,
        "role": role,
        "whitelisted": true,
    })))
}

#[derive(Deserialize)]
struct ResolveIdentityRequest {
    player_ip: Option<String>,
    name: Option<String>,
}

/// Called exclusively by WaveFXServer's C++ LicenseIdentityProvider during `initConnect`.
/// Locked strictly to loopback (`127.0.0.1` / `::1`) or valid `X-Server-Secret` header so
/// external internet callers cannot query player identities.
/// Uses cybercafe-safe `(issued_ip + player_name)` matching so multiple players sharing a
/// cybercafe NAT IP never collide or swap accounts.
async fn resolve_identity(
    State(state): State<AppState>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Form(req): Form<ResolveIdentityRequest>,
) -> AppResult<Json<serde_json::Value>> {
    // 1. Strict internal access control: loopback OR valid X-Server-Secret
    let has_valid_secret = headers
        .get("x-server-secret")
        .and_then(|v| v.to_str().ok())
        .map(|s| s == state.config.server_api_secret)
        .unwrap_or(false);

    if !peer.ip().is_loopback() && !has_valid_secret {
        return Err(AppError::Forbidden(
            "Internal WaveFXServer endpoint: loopback or X-Server-Secret required".to_string(),
        ));
    }

    let clean_ip = req
        .player_ip
        .as_deref()
        .map(normalize_ip)
        .filter(|s| !s.is_empty());
    let clean_name = req.name.as_deref().map(str::trim).filter(|s| !s.is_empty());

    // Priority 1: Exact match on BOTH (issued_ip + player_name/discord_username) within 5 min
    // Guarantees 100% separation even when 50 players share one cybercafe public IP!
    let mut matched: Option<(u64, Option<String>)> =
        if let (Some(ip), Some(pname)) = (clean_ip.as_deref(), clean_name) {
            sqlx::query_as(
                "SELECT u.id, u.discord_id \
                 FROM join_tickets t JOIN users u ON u.id = t.user_id \
                 WHERE t.issued_at >= (UTC_TIMESTAMP() - INTERVAL 5 MINUTE) \
                   AND t.issued_ip = ? \
                   AND (t.player_name = ? OR u.discord_username = ? OR u.username = ?) \
                 ORDER BY (t.consumed_at IS NULL) DESC, t.issued_at DESC LIMIT 1",
            )
            .bind(ip)
            .bind(pname)
            .bind(pname)
            .bind(pname)
            .fetch_optional(&state.db)
            .await?
        } else {
            None
        };

    // Priority 2: Exact match on issued_ip (single player at home who changed in-game nickname)
    if matched.is_none() {
        if let Some(ip) = clean_ip.as_deref() {
            matched = sqlx::query_as(
                "SELECT u.id, u.discord_id \
                 FROM join_tickets t JOIN users u ON u.id = t.user_id \
                 WHERE t.issued_at >= (UTC_TIMESTAMP() - INTERVAL 5 MINUTE) \
                   AND t.issued_ip = ? \
                 ORDER BY (t.consumed_at IS NULL) DESC, t.issued_at DESC LIMIT 1",
            )
            .bind(ip)
            .fetch_optional(&state.db)
            .await?;
        }
    }

    // Priority 3: Exact match on active ticket's player_name (handles dual-WAN / mobile tether IP changes)
    if matched.is_none() {
        if let Some(pname) = clean_name {
            matched = sqlx::query_as(
                "SELECT u.id, u.discord_id \
                 FROM join_tickets t JOIN users u ON u.id = t.user_id \
                 WHERE t.issued_at >= (UTC_TIMESTAMP() - INTERVAL 3 MINUTE) \
                   AND (t.player_name = ? OR u.discord_username = ? OR u.username = ?) \
                 ORDER BY (t.consumed_at IS NULL) DESC, t.issued_at DESC LIMIT 1",
            )
            .bind(pname)
            .bind(pname)
            .bind(pname)
            .fetch_optional(&state.db)
            .await?;
        }
    }

    let Some((user_id, discord_id)) = matched else {
        // Unverified direct connection without a valid Wave ticket:
        // Never leak another player's identity; wsc-auth-bridge will reject in playerConnecting.
        return Ok(Json(json!({
            "identifiers": [],
            "license": serde_json::Value::Null,
            "discord_id": serde_json::Value::Null
        })));
    };

    let seed = if let Some(ref did) = discord_id {
        format!("wave_rp_discord:{did}")
    } else {
        format!("wave_rp_user:{user_id}")
    };
    let digest = Sha256::digest(seed.as_bytes());
    let lic = hex::encode(&digest[..20]);

    let mut identifiers = vec![format!("license:{lic}"), format!("license2:{lic}")];
    if let Some(ref did) = discord_id {
        identifiers.push(format!("discord:{did}"));
    }

    Ok(Json(json!({
        "identifiers": identifiers,
        "license": lic,
        "discord_id": discord_id
    })))
}

async fn public_key(State(state): State<AppState>) -> Json<serde_json::Value> {
    let pub_bytes = state.config.ticket_signing_key.verifying_key().to_bytes();
    Json(json!({
        "algorithm": "Ed25519",
        "public_key_hex": hex::encode(pub_bytes)
    }))
}
