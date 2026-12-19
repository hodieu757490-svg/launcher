use anyhow::{Context, Result};
use mlua::Lua;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct ResourceManifest {
    pub name: String,
    pub root_dir: PathBuf,
    pub fx_version: String,
    pub game: String,
    pub author: String,
    pub description: String,
    pub version: String,
    pub shared_scripts: Vec<String>,
    pub server_scripts: Vec<String>,
    pub client_scripts: Vec<String>,
    pub wasm_modules: Vec<String>,
}

/// Parses a standard GTA V RP `fxmanifest.lua` safely inside a restricted Lua sandbox.
pub fn parse_fxmanifest(resource_dir: &Path) -> Result<ResourceManifest> {
    let manifest_path = resource_dir.join("fxmanifest.lua");
    let content = fs::read_to_string(&manifest_path)
        .with_context(|| format!("Failed to read {}", manifest_path.display()))?;

    let lua = Lua::new();
    let manifest_name = resource_dir
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("unnamed_resource")
        .to_string();

    // Minimal safe DSL matching CitizenFX fxmanifest.lua directives.
    let prelude = r#"
        __M = {
            fx_version = "cerulean",
            game = "gta5",
            author = "",
            description = "",
            version = "1.0.0",
            shared_scripts = {},
            server_scripts = {},
            client_scripts = {},
            wasm_modules = {},
        }
        local function add_list(key, val)
            if type(val) == "string" then
                table.insert(__M[key], val)
            elseif type(val) == "table" then
                for _, item in ipairs(val) do
                    if type(item) == "string" then
                        table.insert(__M[key], item)
                    end
                end
            end
        end
        function fx_version(v) __M.fx_version = tostring(v) end
        function game(v) __M.game = tostring(v) end
        function author(v) __M.author = tostring(v) end
        function description(v) __M.description = tostring(v) end
        function version(v) __M.version = tostring(v) end
        function lua54(_) end
        function shared_script(v) add_list("shared_scripts", v) end
        function shared_scripts(v) add_list("shared_scripts", v) end
        function server_script(v) add_list("server_scripts", v) end
        function server_scripts(v) add_list("server_scripts", v) end
        function client_script(v) add_list("client_scripts", v) end
        function client_scripts(v) add_list("client_scripts", v) end
        function wasm_module(v) add_list("wasm_modules", v) end
        function wasm_modules(v) add_list("wasm_modules", v) end
    "#;

    lua.load(prelude)
        .exec()
        .map_err(|e| anyhow::anyhow!("Manifest prelude error: {e}"))?;
    lua.load(&content)
        .set_name(manifest_path.to_string_lossy().as_ref())
        .exec()
        .map_err(|e| anyhow::anyhow!("fxmanifest.lua syntax error: {e}"))?;

    let table: mlua::Table = lua
        .globals()
        .get("__M")
        .map_err(|e| anyhow::anyhow!("Manifest read failed: {e}"))?;

    let read_vec = |key: &str| -> Vec<String> {
        table
            .get::<mlua::Table>(key)
            .ok()
            .map(|t| {
                t.sequence_values::<String>()
                    .filter_map(|v| v.ok())
                    .collect()
            })
            .unwrap_or_default()
    };

    Ok(ResourceManifest {
        name: manifest_name,
        root_dir: resource_dir.to_path_buf(),
        fx_version: table.get("fx_version").unwrap_or_default(),
        game: table.get("game").unwrap_or_default(),
        author: table.get("author").unwrap_or_default(),
        description: table.get("description").unwrap_or_default(),
        version: table.get("version").unwrap_or_default(),
        shared_scripts: read_vec("shared_scripts"),
        server_scripts: read_vec("server_scripts"),
        client_scripts: read_vec("client_scripts"),
        wasm_modules: read_vec("wasm_modules"),
    })
}
