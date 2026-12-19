use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::fs::{self, OpenOptions};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::Command;
use tauri::{AppHandle, Emitter, Manager};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;

#[derive(Debug, Clone, Serialize)]
struct LocalDiscordUser {
    id: String,
    username: String,
    global_name: Option<String>,
    avatar_url: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
struct SyncProgress {
    stage: String,
    current: usize,
    total: usize,
    percent: u8,
}

#[derive(Debug, Deserialize)]
struct ClientFileEntry {
    path: String,
    sha256: String,
    size: u64,
    url: String,
}

#[derive(Debug, Deserialize)]
struct ClientManifest {
    version: String,
    files: Vec<ClientFileEntry>,
}

/// Auto-detects the currently logged-in Discord Desktop account via local Discord IPC pipe
/// (`\\.\pipe\discord-ipc-0..9`) so the player can confirm their Discord account in 1 click.
#[tauri::command]
fn detect_local_discord(client_id: String) -> Result<Option<LocalDiscordUser>, String> {
    #[cfg(target_os = "windows")]
    {
        for idx in 0..10 {
            let pipe_path = format!(r"\\.\pipe\discord-ipc-{idx}");
            let Ok(mut pipe) = OpenOptions::new().read(true).write(true).open(&pipe_path) else {
                continue;
            };

            let handshake = serde_json::json!({
                "v": 1,
                "client_id": client_id,
            })
            .to_string();
            let payload_bytes = handshake.as_bytes();
            let mut frame = Vec::with_capacity(8 + payload_bytes.len());
            frame.extend_from_slice(&0u32.to_le_bytes());
            frame.extend_from_slice(&(payload_bytes.len() as u32).to_le_bytes());
            frame.extend_from_slice(payload_bytes);

            if pipe.write_all(&frame).is_err() {
                continue;
            }

            let mut header = [0u8; 8];
            if pipe.read_exact(&mut header).is_err() {
                continue;
            }
            let len = u32::from_le_bytes([header[4], header[5], header[6], header[7]]) as usize;
            if len == 0 || len > 1024 * 512 {
                continue;
            }
            let mut body = vec![0u8; len];
            if pipe.read_exact(&mut body).is_err() {
                continue;
            }

            if let Ok(json) = serde_json::from_slice::<serde_json::Value>(&body) {
                if let Some(user) = json.pointer("/data/user") {
                    let id = user.get("id").and_then(|v| v.as_str()).unwrap_or("").to_string();
                    let username = user
                        .get("username")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .to_string();
                    if !id.is_empty() && !username.is_empty() {
                        let global_name = user
                            .get("global_name")
                            .and_then(|v| v.as_str())
                            .map(|s| s.to_string());
                        let avatar_url = user.get("avatar").and_then(|v| v.as_str()).map(|hash| {
                            format!("https://cdn.discordapp.com/avatars/{id}/{hash}.png?size=256")
                        });
                        return Ok(Some(LocalDiscordUser {
                            id,
                            username,
                            global_name,
                            avatar_url,
                        }));
                    }
                }
            }
        }
    }
    Ok(None)
}

/// Computes a privacy-safe SHA-256 hardware fingerprint derived from Windows MachineGuid + Hostname.
#[tauri::command]
fn get_hwid_hash() -> String {
    let mut raw = String::new();

    #[cfg(target_os = "windows")]
    {
        if let Ok(output) = Command::new("reg")
            .args([
                "query",
                r"HKLM\SOFTWARE\Microsoft\Cryptography",
                "/v",
                "MachineGuid",
            ])
            .output()
        {
            let text = String::from_utf8_lossy(&output.stdout);
            for line in text.lines() {
                if line.contains("MachineGuid") {
                    if let Some(val) = line.split_whitespace().last() {
                        raw.push_str(val);
                    }
                }
            }
        }
    }

    if let Ok(host) = std::env::var("COMPUTERNAME") {
        raw.push(':');
        raw.push_str(&host);
    }
    if raw.is_empty() {
        raw.push_str("unknown-workstation");
    }

    let mut hasher = Sha256::new();
    hasher.update(raw.as_bytes());
    hex::encode(hasher.finalize())
}

/// Scans standard Steam, Epic Games, and Rockstar Games Launcher directories for GTA5.exe.
#[tauri::command]
fn detect_gta_path() -> Option<String> {
    let candidates = [
        r"C:\Program Files (x86)\Steam\steamapps\common\Grand Theft Auto V",
        r"C:\Program Files\Epic Games\GTAV",
        r"C:\Program Files\Rockstar Games\Grand Theft Auto V",
        r"D:\SteamLibrary\steamapps\common\Grand Theft Auto V",
        r"D:\Games\Grand Theft Auto V",
        r"E:\SteamLibrary\steamapps\common\Grand Theft Auto V",
    ];
    for dir in candidates {
        if Path::new(dir).join("GTA5.exe").exists() {
            return Some(dir.to_string());
        }
    }
    None
}

fn cache_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let base = app
        .path()
        .app_local_data_dir()
        .map_err(|e| format!("Could not resolve app data dir: {e}"))?;
    let dir = base.join("client-cache");
    fs::create_dir_all(&dir).map_err(|e| format!("Failed to create cache dir: {e}"))?;
    Ok(dir)
}

fn sha256_file(path: &Path) -> Result<String, String> {
    let bytes = fs::read(path).map_err(|e| e.to_string())?;
    let mut hasher = Sha256::new();
    hasher.update(&bytes);
    Ok(hex::encode(hasher.finalize()))
}

/// Fetches the latest client/cache manifest from the Rust Backend, verifies SHA-256 of local files,
/// and downloads only missing or changed files while emitting progress events.
#[tauri::command]
async fn verify_and_sync_client(
    app: AppHandle,
    api_base_url: String,
    channel: String,
) -> Result<String, String> {
    let dir = cache_dir(&app)?;
    let http = reqwest::Client::new();
    let manifest_url = format!("{api_base_url}/api/v1/updater/client/manifest?channel={channel}");

    let manifest: ClientManifest = http
        .get(&manifest_url)
        .send()
        .await
        .map_err(|e| format!("Failed to fetch client manifest: {e}"))?
        .json()
        .await
        .map_err(|e| format!("Invalid client manifest JSON: {e}"))?;

    let total = manifest.files.len();
    if total == 0 {
        return Ok(format!(
            "Client v{} is up to date (0 pending delta files)",
            manifest.version
        ));
    }

    let mut downloaded = 0usize;
    for (idx, file) in manifest.files.iter().enumerate() {
        let local_path = dir.join(&file.path);
        let percent = (((idx + 1) * 100) / total) as u8;
        let _ = app.emit(
            "sync-progress",
            SyncProgress {
                stage: format!("Checking {}", file.path),
                current: idx + 1,
                total,
                percent,
            },
        );

        let needs_download = match sha256_file(&local_path) {
            Ok(local_hash) => !local_hash.eq_ignore_ascii_case(&file.sha256),
            Err(_) => true,
        };

        if needs_download {
            if let Some(parent) = local_path.parent() {
                fs::create_dir_all(parent).map_err(|e| e.to_string())?;
            }
            let bytes = http
                .get(&file.url)
                .send()
                .await
                .map_err(|e| format!("Failed downloading {}: {e}", file.path))?
                .bytes()
                .await
                .map_err(|e| format!("Failed reading {}: {e}", file.path))?;
            fs::write(&local_path, &bytes).map_err(|e| format!("Failed writing {}: {e}", file.path))?;
            downloaded += 1;
        }
    }

    Ok(format!(
        "Client v{} verified ({total} files checked, {downloaded} updated)",
        manifest.version
    ))
}

#[tauri::command]
fn clear_cache(app: AppHandle) -> Result<String, String> {
    let dir = cache_dir(&app)?;
    if dir.exists() {
        fs::remove_dir_all(&dir).map_err(|e| format!("Failed clearing cache: {e}"))?;
        fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    }
    Ok("Client cache cleared successfully".to_string())
}

/// Runs a local loopback OAuth2 callback listener on an ephemeral port, opens Discord login in the
/// system browser, and returns the resulting platform JWT token to the Launcher.
#[tauri::command]
async fn start_discord_loopback_login(api_base_url: String) -> Result<String, String> {
    let listener = TcpListener::bind("127.0.0.1:0")
        .await
        .map_err(|e| format!("Failed to bind local OAuth callback port: {e}"))?;
    let port = listener
        .local_addr()
        .map_err(|e| e.to_string())?
        .port();
    let redirect_after = format!("http://127.0.0.1:{port}/callback");

    let http = reqwest::Client::new();
    let url_res: serde_json::Value = http
        .get(format!(
            "{api_base_url}/api/v1/auth/discord/url?redirect_after={}",
            urlencoding::encode(&redirect_after)
        ))
        .send()
        .await
        .map_err(|e| format!("Failed requesting Discord OAuth URL: {e}"))?
        .json()
        .await
        .map_err(|e| e.to_string())?;

    let authorize_url = url_res
        .get("url")
        .and_then(|v| v.as_str())
        .ok_or_else(|| {
            url_res
                .pointer("/error/message")
                .and_then(|v| v.as_str())
                .unwrap_or("Discord OAuth is not configured on Backend")
                .to_string()
        })?;

    #[cfg(target_os = "windows")]
    {
        let _ = Command::new("cmd")
            .args(["/C", "start", "", authorize_url])
            .spawn();
    }

    let accept_future = async {
        let (mut socket, _) = listener.accept().await.map_err(|e| e.to_string())?;
        let mut buf = [0u8; 4096];
        let n = socket.read(&mut buf).await.map_err(|e| e.to_string())?;
        let req_text = String::from_utf8_lossy(&buf[..n]);
        let first_line = req_text.lines().next().unwrap_or("");
        let path_part = first_line.split_whitespace().nth(1).unwrap_or("");
        let token = path_part
            .split('?')
            .nth(1)
            .and_then(|q| {
                q.split('&').find_map(|kv| {
                    let mut p = kv.splitn(2, '=');
                    if p.next() == Some("token") {
                        p.next().and_then(|v| urlencoding::decode(v).ok().map(|s| s.into_owned()))
                    } else {
                        None
                    }
                })
            })
            .ok_or_else(|| "Missing token in Discord callback".to_string())?;

        let html = "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\n\r\n<html><body style='background:#06090f;color:#e2e8f0;font-family:sans-serif;text-align:center;padding-top:80px'><h2>Đăng nhập thành công!</h2><p>Bạn có thể đóng tab này và quay lại WSC Launcher.</p></body></html>";
        let _ = socket.write_all(html.as_bytes()).await;
        Ok::<String, String>(token)
    };

    tokio::time::timeout(std::time::Duration::from_secs(180), accept_future)
        .await
        .map_err(|_| "Discord login timed out after 3 minutes".to_string())?
}

/// Launches managed `WaveClient.exe` (built from CitizenFX C++ Fork) directly into GTA V
/// without opening FiveM! Checks:
///   1) User-specified `client_exe_path`
///   2) Managed auto-synced `%LOCALAPPDATA%\gg.waveroleplay.launcher\client-cache\WaveClient.exe`
///   3) Standard `C:\WaveClient\WaveClient.exe`
/// Falls back to `fivem://connect/<address>` only if WaveClient.exe has not been installed yet.
#[tauri::command]
fn launch_game(
    app: AppHandle,
    client_exe_path: String,
    gta_path: String,
    connect_address: String,
    join_ticket: String,
    username: String,
) -> Result<String, String> {
    let managed_exe = cache_dir(&app).ok().map(|d| d.join("WaveClient.exe"));
    let candidates: Vec<PathBuf> = [
        (!client_exe_path.trim().is_empty()).then(|| PathBuf::from(client_exe_path.trim())),
        managed_exe,
        Some(PathBuf::from(r"C:\WaveClient\WaveClient.exe")),
    ]
    .into_iter()
    .flatten()
    .collect();

    if let Some(exe) = candidates.into_iter().find(|p| p.exists()) {
        let mut cmd = Command::new(&exe);
        cmd.args([
            "+connect",
            &connect_address,
            "+set",
            "wsc_ticket",
            &join_ticket,
            "+set",
            "wsc_account",
            &username,
            "+set",
            "cl_customLauncher",
            "1",
        ]);
        if !gta_path.trim().is_empty() {
            cmd.env("WSC_GTA_PATH", gta_path.trim());
        }
        cmd.spawn()
            .map_err(|e| format!("Failed to start WaveClient.exe: {e}"))?;
        return Ok(format!(
            "Đang vào thẳng GTA V bằng WaveClient.exe -> {connect_address}"
        ));
    }

    // Temporary fallback when WaveClient.exe has not been built/installed yet
    let fivem_uri = format!("fivem://connect/{connect_address}");
    #[cfg(target_os = "windows")]
    {
        Command::new("cmd")
            .args(["/C", "start", "", &fivem_uri])
            .spawn()
            .map_err(|e| format!("Failed launching FiveM protocol ({fivem_uri}): {e}"))?;
    }
    Ok(format!(
        "Chưa cài WaveClient.exe — đang kết nối tạm qua FiveM -> {connect_address}"
    ))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            detect_local_discord,
            get_hwid_hash,
            detect_gta_path,
            verify_and_sync_client,
            clear_cache,
            start_discord_loopback_login,
            launch_game
        ])
        .run(tauri::generate_context!())
        .expect("error while running WSC Launcher");
}
