use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum UserRole {
    Player,
    Moderator,
    Admin,
    Superadmin,
}

impl UserRole {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Player => "player",
            Self::Moderator => "moderator",
            Self::Admin => "admin",
            Self::Superadmin => "superadmin",
        }
    }

    pub fn from_db(value: &str) -> Self {
        match value.to_ascii_lowercase().as_str() {
            "superadmin" => Self::Superadmin,
            "admin" => Self::Admin,
            "moderator" => Self::Moderator,
            _ => Self::Player,
        }
    }

    pub fn is_staff(&self) -> bool {
        matches!(self, Self::Moderator | Self::Admin | Self::Superadmin)
    }

    pub fn is_admin(&self) -> bool {
        matches!(self, Self::Admin | Self::Superadmin)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum WhitelistStatus {
    None,
    Pending,
    Approved,
    Rejected,
}

/// Payload embedded inside the Ed25519-signed one-time Join Ticket.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct JoinTicketPayload {
    pub jti: String,
    pub user_id: u64,
    pub username: String,
    pub discord_id: Option<String>,
    pub server_slug: String,
    pub hwid_hash: String,
    pub role: String,
    pub whitelisted: bool,
    pub issued_at: i64,
    pub expires_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ClientFileEntry {
    pub path: String,
    pub sha256: String,
    pub size: u64,
    pub url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ClientManifest {
    pub channel: String,
    pub version: String,
    pub published_at: DateTime<Utc>,
    pub notes: String,
    pub files: Vec<ClientFileEntry>,
}

/// Tauri v2 Updater JSON response format.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TauriUpdateResponse {
    pub version: String,
    pub notes: String,
    pub pub_date: DateTime<Utc>,
    pub url: String,
    pub signature: String,
}
