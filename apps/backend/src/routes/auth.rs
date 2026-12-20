use crate::error::{AppError, AppResult};
use crate::extractors::AuthUser;
use crate::security::{hash_password, issue_jwt, verify_password};
use crate::state::{AppState, DiscordRoleCheck, PendingOAuthState};
use axum::{
    extract::{Path, Query, State},
    response::{Html, IntoResponse, Redirect, Response},
    routing::{get, post},
    Json, Router,
};
use chrono::{Duration, Utc};
use serde::{Deserialize, Serialize};
use serde_json::json;
use uuid::Uuid;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/register", post(register))
        .route("/login", post(login))
        .route("/me", get(me))
        .route("/discord/url", get(discord_oauth_url))
        .route("/discord/callback", get(discord_oauth_callback))
        .route("/discord/implicit", post(discord_implicit_finish))
        .route("/discord/local-detect", get(discord_local_detect))
        .route("/discord/local-confirm", post(discord_local_confirm))
        .route("/discord/poll-start", post(discord_poll_start))
        .route("/discord/poll/:poll_id", get(discord_poll_status))
        .route("/discord/poll-complete/:poll_id", get(discord_poll_complete))
}

#[derive(Deserialize)]
struct RegisterRequest {
    username: String,
    email: String,
    password: String,
}

#[derive(Deserialize)]
struct LoginRequest {
    email: String,
    password: String,
    hwid_hash: Option<String>,
}

#[derive(Serialize)]
pub struct UserProfileDto {
    pub id: u64,
    pub username: String,
    pub email: String,
    pub role: String,
    pub discord_id: Option<String>,
    pub discord_username: Option<String>,
    pub discord_avatar: Option<String>,
    pub is_banned: bool,
    pub ban_reason: Option<String>,
    pub whitelist_status: String,
}

#[derive(Serialize)]
struct AuthResponse {
    token: String,
    user: UserProfileDto,
}

pub async fn fetch_user_profile(state: &AppState, user_id: u64) -> AppResult<UserProfileDto> {
    let row: Option<(
        u64,
        String,
        String,
        String,
        Option<String>,
        Option<String>,
        Option<String>,
        bool,
        Option<String>,
    )> = sqlx::query_as(
        "SELECT id, username, email, role, discord_id, discord_username, discord_avatar, is_banned, ban_reason FROM users WHERE id = ?",
    )
    .bind(user_id)
    .fetch_optional(&state.db)
    .await?;

    let (id, username, email, role, discord_id, discord_username, discord_avatar, is_banned, ban_reason) =
        row.ok_or_else(|| AppError::NotFound("User not found".to_string()))?;

    let whitelist_status = match state.check_discord_whitelist_role(discord_id.as_deref()).await {
        DiscordRoleCheck::Approved => "approved".to_string(),
        DiscordRoleCheck::NotInGuild => "not_in_guild".to_string(),
        DiscordRoleCheck::MissingRole => "missing_role".to_string(),
        DiscordRoleCheck::NotConfigured => "role_not_configured".to_string(),
    };

    Ok(UserProfileDto {
        id,
        username,
        email,
        role,
        discord_id,
        discord_username,
        discord_avatar,
        is_banned,
        ban_reason,
        whitelist_status,
    })
}

async fn register(
    State(state): State<AppState>,
    Json(req): Json<RegisterRequest>,
) -> AppResult<Json<AuthResponse>> {
    let username = req.username.trim();
    let email = req.email.trim().to_ascii_lowercase();

    if username.len() < 3 || username.len() > 32 {
        return Err(AppError::BadRequest(
            "Username must be between 3 and 32 characters".to_string(),
        ));
    }
    if !email.contains('@') || email.len() < 5 {
        return Err(AppError::BadRequest("Invalid email address".to_string()));
    }
    if req.password.len() < 8 {
        return Err(AppError::BadRequest(
            "Password must be at least 8 characters".to_string(),
        ));
    }

    let existing: Option<(u64,)> =
        sqlx::query_as("SELECT id FROM users WHERE email = ? OR username = ? LIMIT 1")
            .bind(&email)
            .bind(username)
            .fetch_optional(&state.db)
            .await?;

    if existing.is_some() {
        return Err(AppError::Conflict(
            "Email or username is already registered".to_string(),
        ));
    }

    let pw_hash = hash_password(&req.password)?;
    let res = sqlx::query(
        "INSERT INTO users (username, email, password_hash, role) VALUES (?, ?, ?, 'player')",
    )
    .bind(username)
    .bind(&email)
    .bind(&pw_hash)
    .execute(&state.db)
    .await?;

    let user_id = res.last_insert_id();
    let token = issue_jwt(user_id, username, "player", &state.config.jwt_secret)?;
    let user = fetch_user_profile(&state, user_id).await?;

    Ok(Json(AuthResponse { token, user }))
}

async fn login(
    State(state): State<AppState>,
    Json(req): Json<LoginRequest>,
) -> AppResult<Json<AuthResponse>> {
    let email = req.email.trim().to_ascii_lowercase();
    let row: Option<(u64, String, String, String, bool, Option<String>)> = sqlx::query_as(
        "SELECT id, username, password_hash, role, is_banned, ban_reason FROM users WHERE email = ? LIMIT 1",
    )
    .bind(&email)
    .fetch_optional(&state.db)
    .await?;

    let (id, username, pw_hash, role, is_banned, ban_reason) =
        row.ok_or_else(|| AppError::Unauthorized("Invalid email or password".to_string()))?;

    if !verify_password(&req.password, &pw_hash) {
        return Err(AppError::Unauthorized("Invalid email or password".to_string()));
    }
    if is_banned {
        return Err(AppError::Forbidden(format!(
            "Account banned: {}",
            ban_reason.unwrap_or_else(|| "No reason provided".to_string())
        )));
    }

    if let Some(hwid) = req.hwid_hash.filter(|s| !s.trim().is_empty()) {
        // Reject login if this HWID belongs to a banned account.
        let banned_hwid: Option<(u64,)> = sqlx::query_as(
            "SELECT id FROM users WHERE hwid_hash = ? AND is_banned = 1 LIMIT 1",
        )
        .bind(&hwid)
        .fetch_optional(&state.db)
        .await?;
        if banned_hwid.is_some() {
            return Err(AppError::Forbidden(
                "This hardware device is banned from the platform".to_string(),
            ));
        }

        let _ = sqlx::query("UPDATE users SET hwid_hash = ? WHERE id = ?")
            .bind(&hwid)
            .bind(id)
            .execute(&state.db)
            .await;
    }

    let token = issue_jwt(id, &username, &role, &state.config.jwt_secret)?;
    let user = fetch_user_profile(&state, id).await?;

    Ok(Json(AuthResponse { token, user }))
}

async fn me(State(state): State<AppState>, user: AuthUser) -> AppResult<Json<UserProfileDto>> {
    let profile = fetch_user_profile(&state, user.id).await?;
    Ok(Json(profile))
}

#[derive(Deserialize)]
struct DiscordUrlQuery {
    /// Optional redirect URL after OAuth completes (e.g. web portal or http://127.0.0.1:<port>/callback for Launcher).
    redirect_after: Option<String>,
}

async fn discord_oauth_url(
    State(state): State<AppState>,
    Query(query): Query<DiscordUrlQuery>,
) -> AppResult<Json<serde_json::Value>> {
    let client_id = state.config.discord_client_id.as_ref().ok_or_else(|| {
        AppError::BadRequest(
            "Discord OAuth2 is not configured yet (set DISCORD_CLIENT_ID & DISCORD_CLIENT_SECRET in .env)"
                .to_string(),
        )
    })?;

    let redirect_after = query
        .redirect_after
        .filter(|u| {
            u.starts_with(&state.config.public_web_url)
                || u.starts_with("http://127.0.0.1:")
                || u.starts_with("http://localhost:")
        })
        .unwrap_or_else(|| format!("{}/auth/callback", state.config.public_web_url));

    let state_token = Uuid::new_v4().to_string();
    {
        let mut map = state.oauth_states.write().await;
        let now = Utc::now();
        map.retain(|_, v| v.expires_at > now);
        map.insert(
            state_token.clone(),
            PendingOAuthState {
                redirect_after,
                link_user_id: None,
                expires_at: now + Duration::minutes(10),
            },
        );
    }

    let redirect_uri = urlencoding::encode(&state.config.discord_redirect_uri);
    // Use Authorization Code Grant when DISCORD_CLIENT_SECRET is set,
    // or official Discord Implicit Grant (response_type=token) when only DISCORD_CLIENT_ID is configured.
    let response_type = if state.config.discord_client_secret.is_some() {
        "code"
    } else {
        "token"
    };
    let url = format!(
        "https://discord.com/api/oauth2/authorize?client_id={client_id}&redirect_uri={redirect_uri}&response_type={response_type}&scope=identify%20email&state={state_token}"
    );

    Ok(Json(json!({ "url": url, "state": state_token, "mode": response_type })))
}

#[derive(Deserialize)]
struct DiscordCallbackQuery {
    code: Option<String>,
    state: Option<String>,
}

#[derive(Deserialize)]
struct DiscordTokenResponse {
    access_token: String,
}

#[derive(Deserialize)]
struct DiscordUser {
    id: String,
    username: String,
    email: Option<String>,
    avatar: Option<String>,
}

#[derive(Deserialize)]
struct DiscordImplicitRequest {
    access_token: String,
    state: String,
}

async fn provision_discord_user(state: &AppState, access_token: &str) -> AppResult<String> {
    let user_res = state
        .http
        .get("https://discord.com/api/users/@me")
        .bearer_auth(access_token)
        .send()
        .await
        .map_err(|e| AppError::Internal(format!("Discord user fetch failed: {e}")))?;

    if !user_res.status().is_success() {
        return Err(AppError::Unauthorized(
            "Discord access token is invalid or expired".to_string(),
        ));
    }

    let d_user: DiscordUser = user_res
        .json()
        .await
        .map_err(|e| AppError::Internal(format!("Invalid Discord user JSON: {e}")))?;

    let avatar_url = d_user.avatar.as_ref().map(|hash| {
        format!(
            "https://cdn.discordapp.com/avatars/{}/{hash}.png",
            d_user.id
        )
    });

    let existing: Option<(u64, String, String, bool)> = sqlx::query_as(
        "SELECT id, username, role, is_banned FROM users WHERE discord_id = ? LIMIT 1",
    )
    .bind(&d_user.id)
    .fetch_optional(&state.db)
    .await?;

    let (user_id, username, role) = if let Some((id, uname, role, is_banned)) = existing {
        if is_banned {
            return Err(AppError::Forbidden("Account is banned".to_string()));
        }
        let _ = sqlx::query(
            "UPDATE users SET discord_username = ?, discord_avatar = ? WHERE id = ?",
        )
        .bind(&d_user.username)
        .bind(&avatar_url)
        .bind(id)
        .execute(&state.db)
        .await;
        (id, uname, role)
    } else if let Some(email) = d_user.email.as_deref() {
        let by_email: Option<(u64, String, String, bool)> = sqlx::query_as(
            "SELECT id, username, role, is_banned FROM users WHERE email = ? LIMIT 1",
        )
        .bind(email.to_ascii_lowercase())
        .fetch_optional(&state.db)
        .await?;

        if let Some((id, uname, role, is_banned)) = by_email {
            if is_banned {
                return Err(AppError::Forbidden("Account is banned".to_string()));
            }
            let _ = sqlx::query(
                "UPDATE users SET discord_id = ?, discord_username = ?, discord_avatar = ? WHERE id = ?",
            )
            .bind(&d_user.id)
            .bind(&d_user.username)
            .bind(&avatar_url)
            .bind(id)
            .execute(&state.db)
            .await;
            (id, uname, role)
        } else {
            let synthetic_pw = hash_password(&Uuid::new_v4().to_string())?;
            let unique_uname = format!(
                "{}_{}",
                d_user.username,
                &d_user.id[d_user.id.len().saturating_sub(4)..]
            );
            let res = sqlx::query(
                "INSERT INTO users (username, email, password_hash, role, discord_id, discord_username, discord_avatar) VALUES (?, ?, ?, 'player', ?, ?, ?)",
            )
            .bind(&unique_uname)
            .bind(email.to_ascii_lowercase())
            .bind(&synthetic_pw)
            .bind(&d_user.id)
            .bind(&d_user.username)
            .bind(&avatar_url)
            .execute(&state.db)
            .await?;
            (res.last_insert_id(), unique_uname, "player".to_string())
        }
    } else {
        let synthetic_email = format!("{}@discord.wsc.local", d_user.id);
        let synthetic_pw = hash_password(&Uuid::new_v4().to_string())?;
        let unique_uname = format!(
            "{}_{}",
            d_user.username,
            &d_user.id[d_user.id.len().saturating_sub(4)..]
        );
        let res = sqlx::query(
            "INSERT INTO users (username, email, password_hash, role, discord_id, discord_username, discord_avatar) VALUES (?, ?, ?, 'player', ?, ?, ?)",
        )
        .bind(&unique_uname)
        .bind(&synthetic_email)
        .bind(&synthetic_pw)
        .bind(&d_user.id)
        .bind(&d_user.username)
        .bind(&avatar_url)
        .execute(&state.db)
        .await?;
        (res.last_insert_id(), unique_uname, "player".to_string())
    };

    issue_jwt(user_id, &username, &role, &state.config.jwt_secret)
}

async fn discord_oauth_callback(
    State(state): State<AppState>,
    Query(query): Query<DiscordCallbackQuery>,
) -> AppResult<Response> {
    // Implicit Grant flow: Discord returns #access_token=...&state=... in URL hash fragment.
    let (Some(code), Some(state_token)) = (query.code, query.state) else {
        let bridge_html = r#"<!doctype html>
<html lang="vi"><head><meta charset="utf-8"><title>WAVE ROLEPLAY — Xác thực Discord</title></head>
<body style="background:#040812;color:#e2e8f0;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0">
<div style="text-align:center;max-width:420px;padding:24px;border:1px solid #1e3a8a;border-radius:16px;background:#071124">
  <h2 style="color:#38bdf8;margin:0 0 8px">WAVE ROLEPLAY</h2>
  <p id="msg">Đang xác thực tài khoản Discord...</p>
</div>
<script>
(async () => {
  const params = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  const access_token = params.get('access_token');
  const state = params.get('state');
  const err = params.get('error_description') || params.get('error');
  const msg = document.getElementById('msg');
  if (err) { msg.textContent = 'Lỗi Discord: ' + err; return; }
  if (!access_token || !state) { msg.textContent = 'Không tìm thấy token từ Discord.'; return; }
  try {
    const res = await fetch('/api/v1/auth/discord/implicit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ access_token, state })
    });
    const data = await res.json();
    if (!res.ok) { msg.textContent = data?.error?.message || 'Xác thực thất bại'; return; }
    window.location.href = data.redirect_url;
  } catch (e) {
    msg.textContent = 'Lỗi kết nối Backend: ' + e.message;
  }
})();
</script></body></html>"#;
        return Ok(Html(bridge_html).into_response());
    };

    let pending = {
        let mut map = state.oauth_states.write().await;
        map.remove(&state_token)
    }
    .ok_or_else(|| AppError::BadRequest("Invalid or expired Discord OAuth state".to_string()))?;

    if pending.expires_at < Utc::now() {
        return Err(AppError::BadRequest("Discord OAuth state expired".to_string()));
    }

    let client_id = state
        .config
        .discord_client_id
        .as_ref()
        .ok_or_else(|| AppError::BadRequest("DISCORD_CLIENT_ID missing".to_string()))?;
    let client_secret = state
        .config
        .discord_client_secret
        .as_ref()
        .ok_or_else(|| AppError::BadRequest("DISCORD_CLIENT_SECRET missing".to_string()))?;

    let token_res = state
        .http
        .post("https://discord.com/api/oauth2/token")
        .form(&[
            ("client_id", client_id.as_str()),
            ("client_secret", client_secret.as_str()),
            ("grant_type", "authorization_code"),
            ("code", code.as_str()),
            ("redirect_uri", state.config.discord_redirect_uri.as_str()),
        ])
        .send()
        .await
        .map_err(|e| AppError::Internal(format!("Discord token exchange failed: {e}")))?;

    if !token_res.status().is_success() {
        return Err(AppError::Unauthorized("Discord rejected authorization code".to_string()));
    }

    let discord_token: DiscordTokenResponse = token_res
        .json()
        .await
        .map_err(|e| AppError::Internal(format!("Invalid Discord token JSON: {e}")))?;

    let jwt = provision_discord_user(&state, &discord_token.access_token).await?;
    let sep = if pending.redirect_after.contains('?') { "&" } else { "?" };
    let target = format!("{}{sep}token={}", pending.redirect_after, urlencoding::encode(&jwt));
    Ok(Redirect::temporary(&target).into_response())
}

async fn discord_implicit_finish(
    State(state): State<AppState>,
    Json(req): Json<DiscordImplicitRequest>,
) -> AppResult<Json<serde_json::Value>> {
    let pending = {
        let mut map = state.oauth_states.write().await;
        map.remove(&req.state)
    }
    .ok_or_else(|| AppError::BadRequest("Invalid or expired Discord OAuth state".to_string()))?;

    if pending.expires_at < Utc::now() {
        return Err(AppError::BadRequest("Discord OAuth state expired".to_string()));
    }

    let jwt = provision_discord_user(&state, &req.access_token).await?;
    let sep = if pending.redirect_after.contains('?') { "&" } else { "?" };
    let target = format!("{}{sep}token={}", pending.redirect_after, urlencoding::encode(&jwt));
    Ok(Json(json!({ "redirect_url": target })))
}

#[derive(Deserialize)]
struct LocalDiscordConfirmRequest {
    discord_id: String,
    username: String,
    global_name: Option<String>,
    avatar_url: Option<String>,
    hwid_hash: Option<String>,
}

/// 1-click confirmation login for Discord Desktop account detected via local Discord IPC pipe.
async fn discord_local_confirm(
    State(state): State<AppState>,
    Json(req): Json<LocalDiscordConfirmRequest>,
) -> AppResult<Json<AuthResponse>> {
    let discord_id = req.discord_id.trim();
    if discord_id.len() < 15 || !discord_id.chars().all(|c| c.is_ascii_digit()) {
        return Err(AppError::BadRequest("Invalid Discord ID".to_string()));
    }

    if let Some(hwid) = req.hwid_hash.as_deref().filter(|s| !s.trim().is_empty()) {
        let hwid_banned: Option<(u64,)> =
            sqlx::query_as("SELECT id FROM users WHERE hwid_hash = ? AND is_banned = 1 LIMIT 1")
                .bind(hwid)
                .fetch_optional(&state.db)
                .await?;
        if hwid_banned.is_some() {
            return Err(AppError::Forbidden(
                "Thiết bị này đã bị cấm khỏi hệ thống WAVE ROLEPLAY".to_string(),
            ));
        }
    }

    let display_name = req
        .global_name
        .as_deref()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or(req.username.trim());

    let existing: Option<(u64, String, String, bool, Option<String>)> = sqlx::query_as(
        "SELECT id, username, role, is_banned, ban_reason FROM users WHERE discord_id = ? LIMIT 1",
    )
    .bind(discord_id)
    .fetch_optional(&state.db)
    .await?;

    let (user_id, uname, role) = if let Some((id, uname, role, is_banned, ban_reason)) = existing {
        if is_banned {
            return Err(AppError::Forbidden(format!(
                "Tài khoản đã bị khóa: {}",
                ban_reason.unwrap_or_default()
            )));
        }
        let _ = sqlx::query(
            "UPDATE users SET discord_username = ?, discord_avatar = ?, hwid_hash = COALESCE(?, hwid_hash) WHERE id = ?",
        )
        .bind(display_name)
        .bind(req.avatar_url.as_deref())
        .bind(req.hwid_hash.as_deref())
        .bind(id)
        .execute(&state.db)
        .await;
        (id, uname, role)
    } else {
        let synthetic_email = format!("{discord_id}@discord.waverp.local");
        let synthetic_pw = hash_password(&Uuid::new_v4().to_string())?;
        let unique_uname = format!(
            "{}_{}",
            req.username.trim(),
            &discord_id[discord_id.len().saturating_sub(4)..]
        );
        let res = sqlx::query(
            "INSERT INTO users (username, email, password_hash, role, discord_id, discord_username, discord_avatar, hwid_hash) VALUES (?, ?, ?, 'player', ?, ?, ?, ?)",
        )
        .bind(&unique_uname)
        .bind(&synthetic_email)
        .bind(&synthetic_pw)
        .bind(discord_id)
        .bind(display_name)
        .bind(req.avatar_url.as_deref())
        .bind(req.hwid_hash.as_deref())
        .execute(&state.db)
        .await?;
        (res.last_insert_id(), unique_uname, "player".to_string())
    };

    let token = issue_jwt(user_id, &uname, &role, &state.config.jwt_secret)?;
    let user = fetch_user_profile(&state, user_id).await?;
    Ok(Json(AuthResponse { token, user }))
}

/// Detects locally open Discord Desktop account via process check + non-blocking Windows Named Pipe
/// (`\\.\pipe\discord-ipc-0..9`) with a strict timeout & cache so busy RPC pipes never stall login/connect.
async fn discord_local_detect(State(state): State<AppState>) -> AppResult<Json<serde_json::Value>> {
    // 1. Fast OS process check (~30ms): if Discord Desktop is NOT running at all, immediately clear cache & return null!
    let discord_process_running = tokio::task::spawn_blocking(|| -> bool {
        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x08000000;
            let out = std::process::Command::new("tasklist")
                .args(["/NH", "/FO", "CSV"])
                .creation_flags(CREATE_NO_WINDOW)
                .output();
            if let Ok(output) = out {
                let text = String::from_utf8_lossy(&output.stdout).to_ascii_lowercase();
                return text.contains("\"discord.exe\"")
                    || text.contains("\"discordptb.exe\"")
                    || text.contains("\"discordcanary.exe\"");
            }
            true
        }
        #[cfg(not(target_os = "windows"))]
        {
            false
        }
    })
    .await
    .unwrap_or(false);

    if !discord_process_running {
        *state.last_local_discord.write().await = None;
        return Ok(Json(json!({ "detected": serde_json::Value::Null })));
    }

    // 2. If we already cached the active Discord identity while Discord.exe is still running, return fast
    //    (avoids hammering Discord's limited IPC pipe slots every 5 seconds while WaveClient Rich Presence is active).
    if let Some(cached) = state.last_local_discord.read().await.clone() {
        return Ok(Json(json!({ "detected": cached })));
    }

    let client_id = state
        .config
        .discord_client_id
        .clone()
        .unwrap_or_else(|| "1526599897527357571".to_string());

    // 3. Probe Discord IPC pipes with a strict 700ms timeout so it NEVER hangs!
    let probe = tokio::task::spawn_blocking(move || -> Option<serde_json::Value> {
        #[cfg(target_os = "windows")]
        {
            use std::fs::OpenOptions;
            use std::io::{Read, Write};
            for idx in 0..10 {
                let pipe_path = format!(r"\\.\pipe\discord-ipc-{idx}");
                let Ok(mut pipe) = OpenOptions::new().read(true).write(true).open(&pipe_path) else {
                    continue;
                };
                let handshake = json!({ "v": 1, "client_id": client_id }).to_string();
                let payload = handshake.as_bytes();
                let mut frame = Vec::with_capacity(8 + payload.len());
                frame.extend_from_slice(&0u32.to_le_bytes());
                frame.extend_from_slice(&(payload.len() as u32).to_le_bytes());
                frame.extend_from_slice(payload);
                if pipe.write_all(&frame).is_err() {
                    continue;
                }
                let mut header = [0u8; 8];
                if pipe.read_exact(&mut header).is_err() {
                    continue;
                }
                let len = u32::from_le_bytes([header[4], header[5], header[6], header[7]]) as usize;
                if len == 0 || len > 512 * 1024 {
                    continue;
                }
                let mut body = vec![0u8; len];
                if pipe.read_exact(&mut body).is_err() {
                    continue;
                }
                if let Ok(parsed) = serde_json::from_slice::<serde_json::Value>(&body) {
                    if let Some(u) = parsed.pointer("/data/user") {
                        let id = u.get("id").and_then(|v| v.as_str()).unwrap_or("");
                        let username = u.get("username").and_then(|v| v.as_str()).unwrap_or("");
                        if !id.is_empty() && !username.is_empty() {
                            let global_name = u.get("global_name").and_then(|v| v.as_str());
                            let avatar_url = u.get("avatar").and_then(|v| v.as_str()).map(|h| {
                                format!("https://cdn.discordapp.com/avatars/{id}/{h}.png?size=256")
                            });
                            return Some(json!({
                                "id": id,
                                "username": username,
                                "global_name": global_name,
                                "avatar_url": avatar_url
                            }));
                        }
                    }
                }
            }
        }
        None
    });

    let detected = match tokio::time::timeout(std::time::Duration::from_millis(700), probe).await {
        Ok(Ok(val)) => val,
        _ => None,
    };

    if let Some(ref acc) = detected {
        *state.last_local_discord.write().await = Some(acc.clone());
    }

    Ok(Json(json!({ "detected": detected })))
}

/// Starts a browser-based Discord OAuth2 session for the in-game `WaveClient.exe` UI (works remotely on VPS too!).
async fn discord_poll_start(State(state): State<AppState>) -> AppResult<Json<serde_json::Value>> {
    let client_id = state.config.discord_client_id.as_ref().ok_or_else(|| {
        AppError::BadRequest("DISCORD_CLIENT_ID is not configured".to_string())
    })?;

    let poll_id = Uuid::new_v4().to_string();
    let state_token = Uuid::new_v4().to_string();
    let redirect_after = format!(
        "{}/api/v1/auth/discord/poll-complete/{poll_id}",
        state.config.public_api_url
    );

    {
        let mut map = state.oauth_states.write().await;
        let now = Utc::now();
        map.retain(|_, v| v.expires_at > now);
        map.insert(
            state_token.clone(),
            PendingOAuthState {
                redirect_after,
                link_user_id: None,
                expires_at: now + Duration::minutes(10),
            },
        );
    }

    let redirect_uri = urlencoding::encode(&state.config.discord_redirect_uri);
    let response_type = if state.config.discord_client_secret.is_some() {
        "code"
    } else {
        "token"
    };
    let url = format!(
        "https://discord.com/api/oauth2/authorize?client_id={client_id}&redirect_uri={redirect_uri}&response_type={response_type}&scope=identify%20email&state={state_token}"
    );

    Ok(Json(json!({ "poll_id": poll_id, "url": url })))
}

#[derive(Deserialize)]
struct PollCompleteQuery {
    token: String,
}

async fn discord_poll_complete(
    State(state): State<AppState>,
    Path(poll_id): Path<String>,
    Query(query): Query<PollCompleteQuery>,
) -> Html<&'static str> {
    let mut map = state.poll_tokens.write().await;
    let now = Utc::now();
    map.retain(|_, (_, exp)| *exp > now);
    map.insert(poll_id, (query.token, now + Duration::minutes(5)));
    Html(r#"<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>WAVE ROLEPLAY — Xác minh thành công</title></head>
<body style="background:#040812;color:#e2e8f0;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0">
<div style="text-align:center;max-width:420px;padding:32px;border:1px solid #0284c7;border-radius:18px;background:#071124;box-shadow:0 20px 60px rgba(2,132,199,0.25)">
  <h2 style="color:#38bdf8;margin:0 0 10px;letter-spacing:1px">WAVE ROLEPLAY</h2>
  <p style="margin:0;font-size:15px">Xác minh Discord thành công! Bạn có thể đóng tab này và quay lại cửa sổ game.</p>
</div></body></html>"#)
}

async fn discord_poll_status(
    State(state): State<AppState>,
    Path(poll_id): Path<String>,
) -> AppResult<Json<serde_json::Value>> {
    let found = {
        let mut map = state.poll_tokens.write().await;
        map.remove(&poll_id).map(|(tok, _)| tok)
    };
    if let Some(tok) = found {
        let claims = crate::security::verify_jwt(&tok, &state.config.jwt_secret)?;
        let user = fetch_user_profile(&state, claims.sub).await?;
        Ok(Json(json!({ "status": "completed", "token": tok, "user": user })))
    } else {
        Ok(Json(json!({ "status": "pending" })))
    }
}
