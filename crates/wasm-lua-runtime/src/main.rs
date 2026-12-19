use anyhow::Result;
use serde_json::json;
use std::path::PathBuf;
use std::sync::Arc;
use wsc_wasm_runtime::runtime::{DefaultHostCallbacks, ResourceEngine, RuntimeLimits};

fn main() -> Result<()> {
    tracing_subscriber::fmt()
        .with_env_filter("info")
        .init();

    let resource_dir = std::env::args()
        .nth(1)
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("crates/wasm-lua-runtime/examples/sample_rp_resource"));

    let mut engine = ResourceEngine::new(RuntimeLimits::default(), Arc::new(DefaultHostCallbacks))?;
    let name = engine.load_resource(&resource_dir)?;
    tracing::info!("Loaded resources: {:?}", engine.list_resources());

    // Simulate a player joining event & RP command execution
    engine.trigger_event(
        "wsc:playerJoined",
        &json!({ "source": 1, "username": "HungNguyen", "wsc_id": "wsc:1" }),
    )?;
    engine.execute_command(1, "pay", &["2".to_string(), "5000".to_string()])?;

    tracing::info!("Hot-reloading resource '{name}'...");
    engine.reload_resource(&name)?;

    Ok(())
}
