use crate::config::AppConfig;
use chrono::{DateTime, Utc};
use sqlx::MySqlPool;
use std::collections::HashMap;
use std::sync::Arc;
use tokio::sync::RwLock;

#[derive(Debug, Clone)]
pub struct PendingOAuthState {
    pub redirect_after: String,
    pub link_user_id: Option<u64>,
    pub expires_at: DateTime<Utc>,
}

#[derive(Clone)]
pub struct AppState {
    pub db: MySqlPool,
    pub config: Arc<AppConfig>,
    pub http: reqwest::Client,
    pub oauth_states: Arc<RwLock<HashMap<String, PendingOAuthState>>>,
    pub poll_tokens: Arc<RwLock<HashMap<String, (String, DateTime<Utc>)>>>,
    pub last_local_discord: Arc<RwLock<Option<serde_json::Value>>>,
}

#[derive(Debug, Clone)]
pub enum DiscordRoleCheck {
    Approved,
    MissingRole,
    NotInGuild,
    NotConfigured,
}

impl AppState {
    pub fn new(db: MySqlPool, config: AppConfig) -> Self {
        Self {
            db,
            config: Arc::new(config),
            http: reqwest::Client::new(),
            oauth_states: Arc::new(RwLock::new(HashMap::new())),
            poll_tokens: Arc::new(RwLock::new(HashMap::new())),
            last_local_discord: Arc::new(RwLock::new(None)),
        }
    }

    /// Checks whether a Discord user holds at least one required Whitelist Role in the configured Discord Guild.
    pub async fn check_discord_whitelist_role(&self, discord_id: Option<&str>) -> DiscordRoleCheck {
        let (Some(bot_token), Some(guild_id)) = (
            self.config.discord_bot_token.as_deref(),
            self.config.discord_guild_id.as_deref(),
        ) else {
            return DiscordRoleCheck::NotConfigured;
        };
        if self.config.discord_whitelist_role_ids.is_empty() {
            return DiscordRoleCheck::NotConfigured;
        }
        let Some(uid) = discord_id.filter(|s| !s.trim().is_empty()) else {
            return DiscordRoleCheck::NotInGuild;
        };

        let url = format!("https://discord.com/api/v10/guilds/{guild_id}/members/{uid}");
        let res = self
            .http
            .get(&url)
            .header("Authorization", format!("Bot {bot_token}"))
            .send()
            .await;

        let Ok(resp) = res else {
            tracing::warn!(discord_id = %uid, "Failed contacting Discord API for role check");
            return DiscordRoleCheck::MissingRole;
        };

        if resp.status().as_u16() == 404 {
            return DiscordRoleCheck::NotInGuild;
        }
        if !resp.status().is_success() {
            tracing::warn!(
                status = %resp.status(),
                discord_id = %uid,
                "Discord Guild Member API returned non-200 (check DISCORD_BOT_TOKEN / Server Members Intent / Bot in server)"
            );
            return DiscordRoleCheck::MissingRole;
        }

        let body: serde_json::Value = resp.json().await.unwrap_or_default();
        let member_roles: Vec<&str> = body
            .get("roles")
            .and_then(|v| v.as_array())
            .map(|arr| arr.iter().filter_map(|r| r.as_str()).collect())
            .unwrap_or_default();

        let has_role = self
            .config
            .discord_whitelist_role_ids
            .iter()
            .any(|req_role| member_roles.iter().any(|r| r == req_role));

        if has_role {
            DiscordRoleCheck::Approved
        } else {
            DiscordRoleCheck::MissingRole
        }
    }

    pub async fn write_audit(
        &self,
        actor_id: Option<u64>,
        action: &str,
        target_type: &str,
        target_id: &str,
        metadata: serde_json::Value,
    ) {
        let meta_str = metadata.to_string();
        let _ = sqlx::query(
            "INSERT INTO audit_logs (actor_id, action, target_type, target_id, metadata_json) VALUES (?, ?, ?, ?, ?)",
        )
        .bind(actor_id)
        .bind(action)
        .bind(target_type)
        .bind(target_id)
        .bind(meta_str)
        .execute(&self.db)
        .await;
    }
}
