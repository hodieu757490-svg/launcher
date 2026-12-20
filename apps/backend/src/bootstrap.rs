use crate::config::AppConfig;
use crate::security::hash_password;
use anyhow::Result;
use sqlx::MySqlPool;

const INIT_MIGRATION_SQL: &str = include_str!("../migrations/0001_init.sql");

pub async fn run_migrations_and_seed(db: &MySqlPool, config: &AppConfig) -> Result<()> {
    // Execute each DDL statement safely so MariaDB/MySQL works without multi-statement flags.
    for raw_stmt in INIT_MIGRATION_SQL.split(';') {
        let stmt = raw_stmt
            .lines()
            .filter(|l| !l.trim_start().starts_with("--"))
            .collect::<Vec<_>>()
            .join("\n");
        let trimmed = stmt.trim();
        if trimmed.is_empty() {
            continue;
        }
        sqlx::query(trimmed).execute(db).await?;
    }

    // Ensure cybercafe-safe IP + player_name binding columns exist on join_tickets
    let _ = sqlx::query(
        "ALTER TABLE join_tickets ADD COLUMN IF NOT EXISTS issued_ip VARCHAR(64) NULL",
    )
    .execute(db)
    .await;
    let _ = sqlx::query(
        "ALTER TABLE join_tickets ADD COLUMN IF NOT EXISTS player_name VARCHAR(64) NULL",
    )
    .execute(db)
    .await;

    // Seed initial superadmin if no users exist yet.
    let (user_count,): (i64,) = sqlx::query_as("SELECT COUNT(*) FROM users")
        .fetch_one(db)
        .await?;
    if user_count == 0 {
        let pw_hash = hash_password(&config.bootstrap_admin_password)
            .map_err(|e| anyhow::anyhow!("Failed to hash bootstrap admin password: {e}"))?;
        sqlx::query(
            "INSERT INTO users (username, email, password_hash, role) VALUES (?, ?, ?, 'superadmin')",
        )
        .bind(&config.bootstrap_admin_username)
        .bind(config.bootstrap_admin_email.to_ascii_lowercase())
        .bind(&pw_hash)
        .execute(db)
        .await?;
        tracing::info!(
            email = %config.bootstrap_admin_email,
            username = %config.bootstrap_admin_username,
            "Seeded default superadmin account"
        );
    }

    // Seed default RP server if servers table is empty.
    let (server_count,): (i64,) = sqlx::query_as("SELECT COUNT(*) FROM servers")
        .fetch_one(db)
        .await?;
    if server_count == 0 {
        sqlx::query(
            "INSERT INTO servers (slug, name, description, host, port, max_players, current_players, status, require_whitelist, tags_json) \
             VALUES ('main-rp', 'WSC City Roleplay', 'Serious GTA V Roleplay · Custom Launcher · Rust/WASM Runtime', '127.0.0.1', 30120, 512, 0, 'online', 1, ?)",
        )
        .bind(r#"["Roleplay","Custom","Whitelist","Voice"]"#)
        .execute(db)
        .await?;
    }

    // Seed initial news post if news_posts is empty.
    let (news_count,): (i64,) = sqlx::query_as("SELECT COUNT(*) FROM news_posts")
        .fetch_one(db)
        .await?;
    if news_count == 0 {
        sqlx::query(
            "INSERT INTO news_posts (title, category, summary, content_md, is_pinned) VALUES (?, 'announcement', ?, ?, 1)",
        )
        .bind("Chào mừng đến với Nền tảng Launcher Riêng WSC")
        .bind("Hệ thống tài khoản, duyệt Whitelist, vé vào game Ed25519 và Launcher tự cập nhật đã sẵn sàng.")
        .bind("## Thông báo vận hành\n\n- Đăng ký tài khoản và nộp đơn **Whitelist** trực tiếp trên Web Portal.\n- Tải **Launcher riêng** để tự động đồng bộ bản cập nhật client & cache.\n- Mọi kết nối vào server được bảo vệ bằng **Join Ticket Ed25519** một lần.")
        .execute(db)
        .await?;
    }

    Ok(())
}
