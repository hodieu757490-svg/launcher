use anyhow::{Context, Result};
use ed25519_dalek::SigningKey;
use rand::rngs::OsRng;
use std::env;

#[derive(Debug, Clone)]
pub struct AppConfig {
    pub host: String,
    pub port: u16,
    pub public_api_url: String,
    pub public_web_url: String,
    pub cors_origins: Vec<String>,
    pub database_url: String,
    pub jwt_secret: String,
    pub server_api_secret: String,
    pub ticket_signing_key: SigningKey,
    pub discord_client_id: Option<String>,
    pub discord_client_secret: Option<String>,
    pub discord_redirect_uri: String,
    pub discord_whitelist_webhook_url: Option<String>,
    pub discord_bot_token: Option<String>,
    pub discord_guild_id: Option<String>,
    pub discord_whitelist_role_ids: Vec<String>,
    pub bootstrap_admin_email: String,
    pub bootstrap_admin_username: String,
    pub bootstrap_admin_password: String,
}

impl AppConfig {
    pub fn from_env() -> Result<Self> {
        let host = env::var("BACKEND_HOST").unwrap_or_else(|_| "0.0.0.0".to_string());
        let port = env::var("BACKEND_PORT")
            .unwrap_or_else(|_| "8080".to_string())
            .parse::<u16>()
            .context("BACKEND_PORT must be a valid u16")?;
        let public_api_url =
            env::var("PUBLIC_API_URL").unwrap_or_else(|_| format!("http://localhost:{port}"));
        let public_web_url =
            env::var("PUBLIC_WEB_URL").unwrap_or_else(|_| "http://localhost:5173".to_string());
        let cors_origins = env::var("CORS_ORIGINS")
            .unwrap_or_else(|_| {
                "http://localhost:5173,http://localhost:1420,tauri://localhost,http://tauri.localhost"
                    .to_string()
            })
            .split(',')
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .collect();

        let database_url = env::var("DATABASE_URL")
            .context("DATABASE_URL is required (e.g. mysql://root:pass@127.0.0.1:3306/wsc_platform)")?;
        let jwt_secret = env::var("JWT_SECRET")
            .unwrap_or_else(|_| "dev-only-jwt-secret-change-me-in-production".to_string());
        let server_api_secret = env::var("SERVER_API_SECRET")
            .unwrap_or_else(|_| "dev-only-server-secret-change-me".to_string());

        let ticket_signing_key = match env::var("TICKET_ED25519_PRIVATE_KEY_HEX") {
            Ok(hex_key) if !hex_key.trim().is_empty() => {
                let bytes = hex::decode(hex_key.trim())
                    .context("TICKET_ED25519_PRIVATE_KEY_HEX must be valid hex")?;
                let key_bytes: [u8; 32] = bytes
                    .try_into()
                    .map_err(|_| anyhow::anyhow!("Ed25519 private key must be exactly 32 bytes (64 hex chars)"))?;
                SigningKey::from_bytes(&key_bytes)
            }
            _ => {
                let generated = SigningKey::generate(&mut OsRng);
                tracing::warn!(
                    "TICKET_ED25519_PRIVATE_KEY_HEX is unset — generated ephemeral Ed25519 key (set this in .env for persistent ticket keys across restarts): {}",
                    hex::encode(generated.to_bytes())
                );
                generated
            }
        };

        let discord_client_id = env::var("DISCORD_CLIENT_ID")
            .ok()
            .filter(|s| !s.trim().is_empty());
        let discord_client_secret = env::var("DISCORD_CLIENT_SECRET")
            .ok()
            .filter(|s| !s.trim().is_empty());
        let discord_redirect_uri = env::var("DISCORD_REDIRECT_URI")
            .unwrap_or_else(|_| format!("{public_api_url}/api/v1/auth/discord/callback"));
        let discord_whitelist_webhook_url = env::var("DISCORD_WHITELIST_WEBHOOK_URL")
            .ok()
            .filter(|s| !s.trim().is_empty());
        let discord_bot_token = env::var("DISCORD_BOT_TOKEN")
            .ok()
            .filter(|s| !s.trim().is_empty());
        let discord_guild_id = env::var("DISCORD_GUILD_ID")
            .ok()
            .filter(|s| !s.trim().is_empty());
        let discord_whitelist_role_ids = env::var("DISCORD_WHITELIST_ROLE_IDS")
            .unwrap_or_default()
            .split(',')
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .collect();

        let bootstrap_admin_email =
            env::var("BOOTSTRAP_ADMIN_EMAIL").unwrap_or_else(|_| "admin@wsc.local".to_string());
        let bootstrap_admin_username =
            env::var("BOOTSTRAP_ADMIN_USERNAME").unwrap_or_else(|_| "superadmin".to_string());
        let bootstrap_admin_password =
            env::var("BOOTSTRAP_ADMIN_PASSWORD").unwrap_or_else(|_| "Admin@123456".to_string());

        Ok(Self {
            host,
            port,
            public_api_url,
            public_web_url,
            cors_origins,
            database_url,
            jwt_secret,
            server_api_secret,
            ticket_signing_key,
            discord_client_id,
            discord_client_secret,
            discord_redirect_uri,
            discord_whitelist_webhook_url,
            discord_bot_token,
            discord_guild_id,
            discord_whitelist_role_ids,
            bootstrap_admin_email,
            bootstrap_admin_username,
            bootstrap_admin_password,
        })
    }
}
