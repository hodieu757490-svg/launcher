use crate::manifest::{parse_fxmanifest, ResourceManifest};
use crate::wasm_host::WasmHost;
use anyhow::{Context, Result};
use mlua::{HookTriggers, Lua, MultiValue, RegistryKey, StdLib, Value, VmState};
use serde_json::Value as JsonValue;
use std::collections::HashMap;
use std::fs;
use std::path::Path;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

#[derive(Debug, Clone)]
pub struct RuntimeLimits {
    /// Maximum Lua VM instructions per call (protects server against infinite loops).
    pub lua_instruction_budget: u64,
    /// Maximum Lua memory per resource in bytes.
    pub lua_memory_bytes: usize,
    /// Maximum Wasmtime fuel per WASM module execution.
    pub wasm_fuel_budget: u64,
    /// Maximum WASM linear memory in bytes.
    pub wasm_memory_bytes: usize,
}

impl Default for RuntimeLimits {
    fn default() -> Self {
        Self {
            lua_instruction_budget: 2_000_000,
            lua_memory_bytes: 32 * 1024 * 1024, // 32 MiB per resource
            wasm_fuel_budget: 5_000_000,
            wasm_memory_bytes: 32 * 1024 * 1024,
        }
    }
}

#[derive(Debug, Clone)]
pub enum NativeResult {
    Nil,
    Bool(bool),
    Int(i64),
    Float(f64),
    String(String),
}

pub trait HostCallbacks: Send + Sync + 'static {
    fn on_log(&self, resource: &str, message: &str);
    fn on_client_event(&self, resource: &str, event_name: &str, target: i32, args_json: &str);
    fn on_invoke_native(&self, resource: &str, hash: u64, args_json: &str) -> NativeResult;
}

pub struct DefaultHostCallbacks;

impl HostCallbacks for DefaultHostCallbacks {
    fn on_log(&self, resource: &str, message: &str) {
        tracing::info!(resource = %resource, "{message}");
    }

    fn on_client_event(&self, resource: &str, event_name: &str, target: i32, args_json: &str) {
        tracing::info!(
            resource = %resource,
            event = %event_name,
            target = target,
            args = %args_json,
            "[TriggerClientEvent]"
        );
    }

    fn on_invoke_native(&self, resource: &str, hash: u64, args_json: &str) -> NativeResult {
        tracing::debug!(
            resource = %resource,
            native = format!("0x{hash:016X}"),
            args = %args_json,
            "[InvokeNative]"
        );
        match hash {
            // Example built-in native: GET_GAME_TIMER (0x9CD27B0045628463)
            0x9CD27B0045628463 => NativeResult::Int(
                std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)
                    .map(|d| d.as_millis() as i64)
                    .unwrap_or(0),
            ),
            _ => NativeResult::Nil,
        }
    }
}

struct LoadedResource {
    manifest: ResourceManifest,
    lua: Lua,
    commands: Arc<Mutex<HashMap<String, RegistryKey>>>,
    events: Arc<Mutex<HashMap<String, Vec<RegistryKey>>>>,
    instruction_counter: Arc<AtomicU64>,
}

pub struct ResourceEngine {
    limits: RuntimeLimits,
    callbacks: Arc<dyn HostCallbacks>,
    wasm_host: WasmHost,
    resources: HashMap<String, LoadedResource>,
}

impl ResourceEngine {
    pub fn new(limits: RuntimeLimits, callbacks: Arc<dyn HostCallbacks>) -> Result<Self> {
        Ok(Self {
            limits,
            callbacks,
            wasm_host: WasmHost::new()?,
            resources: HashMap::new(),
        })
    }

    pub fn load_resource(&mut self, resource_dir: &Path) -> Result<String> {
        let manifest = parse_fxmanifest(resource_dir)?;
        let res_name = manifest.name.clone();

        // Execute any declared WASM modules inside the Wasmtime fuel-metered sandbox.
        for wasm_rel in &manifest.wasm_modules {
            let wasm_path = manifest.root_dir.join(wasm_rel);
            self.wasm_host.run_wasm_file(
                &res_name,
                &wasm_path,
                self.limits.wasm_fuel_budget,
                self.limits.wasm_memory_bytes,
            )?;
        }

        // Sandboxed Lua 5.4 VM (no os/io/package/debug escape hatches).
        let safe_libs = StdLib::COROUTINE | StdLib::TABLE | StdLib::STRING | StdLib::UTF8 | StdLib::MATH;
        let lua = Lua::new_with(safe_libs, mlua::LuaOptions::default())
            .map_err(|e| anyhow::anyhow!("Failed to create Lua VM: {e}"))?;
        let _ = lua.set_memory_limit(self.limits.lua_memory_bytes);

        let instruction_counter = Arc::new(AtomicU64::new(0));
        let budget = self.limits.lua_instruction_budget;
        let counter_hook = instruction_counter.clone();
        lua.set_hook(
            HookTriggers::new().every_nth_instruction(1000),
            move |_lua, _debug| {
                let used = counter_hook.fetch_add(1000, Ordering::Relaxed) + 1000;
                if used > budget {
                    return Err(mlua::Error::RuntimeError(format!(
                        "Resource exceeded CPU instruction budget ({budget} instructions)"
                    )));
                }
                Ok(VmState::Continue)
            },
        );

        let commands: Arc<Mutex<HashMap<String, RegistryKey>>> = Arc::new(Mutex::new(HashMap::new()));
        let events: Arc<Mutex<HashMap<String, Vec<RegistryKey>>>> = Arc::new(Mutex::new(HashMap::new()));

        self.bind_rp_globals(&lua, &res_name, &commands, &events)?;

        // Load shared_scripts then server_scripts.
        let mut scripts = Vec::new();
        scripts.extend(manifest.shared_scripts.iter().cloned());
        scripts.extend(manifest.server_scripts.iter().cloned());

        for rel in scripts {
            let script_path = manifest.root_dir.join(&rel);
            let source = fs::read_to_string(&script_path)
                .with_context(|| format!("Failed to read script {}", script_path.display()))?;
            instruction_counter.store(0, Ordering::Relaxed);
            lua.load(&source)
                .set_name(format!("@{res_name}/{rel}"))
                .exec()
                .map_err(|e| anyhow::anyhow!("Error executing @{res_name}/{rel}: {e}"))?;
        }

        self.callbacks
            .on_log(&res_name, &format!("Resource started (v{})", manifest.version));

        self.resources.insert(
            res_name.clone(),
            LoadedResource {
                manifest,
                lua,
                commands,
                events,
                instruction_counter,
            },
        );

        Ok(res_name)
    }

    pub fn reload_resource(&mut self, name: &str) -> Result<()> {
        let dir = self
            .resources
            .get(name)
            .map(|r| r.manifest.root_dir.clone())
            .ok_or_else(|| anyhow::anyhow!("Resource '{name}' is not loaded"))?;
        self.resources.remove(name);
        self.load_resource(&dir)?;
        Ok(())
    }

    pub fn execute_command(&self, source_player: i32, command: &str, args: &[String]) -> Result<bool> {
        let mut handled = false;
        for res in self.resources.values() {
            let key_opt = res.commands.lock().ok().and_then(|map| {
                map.get(command).map(|k| res.lua.registry_value::<mlua::Function>(k))
            });
            if let Some(Ok(func)) = key_opt {
                res.instruction_counter.store(0, Ordering::Relaxed);
                let args_table = res
                    .lua
                    .create_table()
                    .map_err(|e| anyhow::anyhow!("Lua table error: {e}"))?;
                for (i, a) in args.iter().enumerate() {
                    args_table
                        .set(i + 1, a.as_str())
                        .map_err(|e| anyhow::anyhow!("Lua set arg error: {e}"))?;
                }
                let raw = format!("{command} {}", args.join(" "));
                func.call::<()>((source_player, args_table, raw))
                    .map_err(|e| anyhow::anyhow!("Command '{command}' error: {e}"))?;
                handled = true;
            }
        }
        Ok(handled)
    }

    pub fn trigger_event(&self, event_name: &str, payload: &JsonValue) -> Result<usize> {
        let mut invocations = 0usize;
        for res in self.resources.values() {
            let handlers: Vec<mlua::Function> = res
                .events
                .lock()
                .ok()
                .and_then(|map| {
                    map.get(event_name).map(|keys| {
                        keys.iter()
                            .filter_map(|k| res.lua.registry_value::<mlua::Function>(k).ok())
                            .collect()
                    })
                })
                .unwrap_or_default();

            for func in handlers {
                res.instruction_counter.store(0, Ordering::Relaxed);
                let lua_val = json_to_lua(&res.lua, payload)
                    .map_err(|e| anyhow::anyhow!("JSON->Lua convert failed: {e}"))?;
                func.call::<()>(lua_val)
                    .map_err(|e| anyhow::anyhow!("Event '{event_name}' handler error: {e}"))?;
                invocations += 1;
            }
        }
        Ok(invocations)
    }

    pub fn list_resources(&self) -> Vec<String> {
        self.resources.keys().cloned().collect()
    }

    fn bind_rp_globals(
        &self,
        lua: &Lua,
        resource_name: &str,
        commands: &Arc<Mutex<HashMap<String, RegistryKey>>>,
        events: &Arc<Mutex<HashMap<String, Vec<RegistryKey>>>>,
    ) -> Result<()> {
        let globals = lua.globals();

        // print(...)
        {
            let cb = self.callbacks.clone();
            let rname = resource_name.to_string();
            let print_fn = lua
                .create_function(move |_, args: MultiValue| {
                    let parts: Vec<String> = args
                        .into_iter()
                        .map(|v| lua_value_to_string(&v))
                        .collect();
                    cb.on_log(&rname, &parts.join("\t"));
                    Ok(())
                })
                .map_err(|e| anyhow::anyhow!("{e}"))?;
            globals.set("print", print_fn).map_err(|e| anyhow::anyhow!("{e}"))?;
        }

        // GetCurrentResourceName()
        {
            let rname = resource_name.to_string();
            let f = lua
                .create_function(move |_, ()| Ok(rname.clone()))
                .map_err(|e| anyhow::anyhow!("{e}"))?;
            globals
                .set("GetCurrentResourceName", f)
                .map_err(|e| anyhow::anyhow!("{e}"))?;
        }

        // RegisterCommand(name, handler, restricted)
        {
            let cmds = commands.clone();
            let f = lua
                .create_function(move |lua, (name, handler, _restricted): (String, mlua::Function, Option<bool>)| {
                    let key = lua.create_registry_value(handler)?;
                    if let Ok(mut guard) = cmds.lock() {
                        guard.insert(name, key);
                    }
                    Ok(())
                })
                .map_err(|e| anyhow::anyhow!("{e}"))?;
            globals
                .set("RegisterCommand", f)
                .map_err(|e| anyhow::anyhow!("{e}"))?;
        }

        // RegisterNetEvent / AddEventHandler
        {
            let evs = events.clone();
            let add_handler = lua
                .create_function(move |lua, (name, handler): (String, mlua::Function)| {
                    let key = lua.create_registry_value(handler)?;
                    if let Ok(mut guard) = evs.lock() {
                        guard.entry(name).or_default().push(key);
                    }
                    Ok(())
                })
                .map_err(|e| anyhow::anyhow!("{e}"))?;
            globals
                .set("AddEventHandler", add_handler)
                .map_err(|e| anyhow::anyhow!("{e}"))?;

            let evs2 = events.clone();
            let reg_net = lua
                .create_function(move |lua, (name, handler): (String, Option<mlua::Function>)| {
                    if let Some(h) = handler {
                        let key = lua.create_registry_value(h)?;
                        if let Ok(mut guard) = evs2.lock() {
                            guard.entry(name).or_default().push(key);
                        }
                    }
                    Ok(())
                })
                .map_err(|e| anyhow::anyhow!("{e}"))?;
            globals
                .set("RegisterNetEvent", reg_net)
                .map_err(|e| anyhow::anyhow!("{e}"))?;
        }

        // TriggerClientEvent(eventName, target, ...)
        {
            let cb = self.callbacks.clone();
            let rname = resource_name.to_string();
            let f = lua
                .create_function(move |_, (event_name, target, rest): (String, i32, MultiValue)| {
                    let vals: Vec<JsonValue> = rest.iter().map(lua_to_json).collect();
                    let args_json = serde_json::to_string(&vals).unwrap_or_else(|_| "[]".to_string());
                    cb.on_client_event(&rname, &event_name, target, &args_json);
                    Ok(())
                })
                .map_err(|e| anyhow::anyhow!("{e}"))?;
            globals
                .set("TriggerClientEvent", f)
                .map_err(|e| anyhow::anyhow!("{e}"))?;
        }

        // InvokeNative(hash, ...)
        {
            let cb = self.callbacks.clone();
            let rname = resource_name.to_string();
            let f = lua
                .create_function(move |lua, (hash_raw, rest): (i64, MultiValue)| {
                    let hash = hash_raw as u64;
                    let vals: Vec<JsonValue> = rest.iter().map(lua_to_json).collect();
                    let args_json = serde_json::to_string(&vals).unwrap_or_else(|_| "[]".to_string());
                    let res = cb.on_invoke_native(&rname, hash, &args_json);
                    Ok(match res {
                        NativeResult::Nil => Value::Nil,
                        NativeResult::Bool(b) => Value::Boolean(b),
                        NativeResult::Int(i) => Value::Integer(i),
                        NativeResult::Float(n) => Value::Number(n),
                        NativeResult::String(s) => Value::String(lua.create_string(&s)?),
                    })
                })
                .map_err(|e| anyhow::anyhow!("{e}"))?;
            globals
                .set("InvokeNative", f)
                .map_err(|e| anyhow::anyhow!("{e}"))?;
        }

        // Cooperative CreateThread / Wait helper
        lua.load(
            r#"
            function Wait(ms)
                -- Cooperative yield point inside host scheduler
            end
            function CreateThread(fn)
                if type(fn) == "function" then
                    local co = coroutine.create(fn)
                    local ok, err = coroutine.resume(co)
                    if not ok then
                        print("[Thread Error] " .. tostring(err))
                    end
                end
            end
            Citizen = { CreateThread = CreateThread, Wait = Wait }
            "#,
        )
        .exec()
        .map_err(|e| anyhow::anyhow!("{e}"))?;

        Ok(())
    }
}

fn lua_value_to_string(v: &Value) -> String {
    match v {
        Value::Nil => "nil".to_string(),
        Value::Boolean(b) => b.to_string(),
        Value::Integer(i) => i.to_string(),
        Value::Number(n) => n.to_string(),
        Value::String(s) => s.to_string_lossy().to_string(),
        _ => serde_json::to_string(&lua_to_json(v)).unwrap_or_else(|_| "<value>".to_string()),
    }
}

fn lua_to_json(v: &Value) -> JsonValue {
    match v {
        Value::Nil => JsonValue::Null,
        Value::Boolean(b) => JsonValue::Bool(*b),
        Value::Integer(i) => JsonValue::from(*i),
        Value::Number(n) => JsonValue::from(*n),
        Value::String(s) => JsonValue::String(s.to_string_lossy().to_string()),
        Value::Table(t) => {
            let mut map = serde_json::Map::new();
            for pair in t.clone().pairs::<Value, Value>().flatten() {
                map.insert(lua_value_to_string(&pair.0), lua_to_json(&pair.1));
            }
            JsonValue::Object(map)
        }
        _ => JsonValue::Null,
    }
}

fn json_to_lua(lua: &Lua, v: &JsonValue) -> mlua::Result<Value> {
    Ok(match v {
        JsonValue::Null => Value::Nil,
        JsonValue::Bool(b) => Value::Boolean(*b),
        JsonValue::Number(n) => {
            if let Some(i) = n.as_i64() {
                Value::Integer(i)
            } else {
                Value::Number(n.as_f64().unwrap_or(0.0))
            }
        }
        JsonValue::String(s) => Value::String(lua.create_string(s)?),
        JsonValue::Array(arr) => {
            let t = lua.create_table()?;
            for (idx, item) in arr.iter().enumerate() {
                t.set(idx + 1, json_to_lua(lua, item)?)?;
            }
            Value::Table(t)
        }
        JsonValue::Object(obj) => {
            let t = lua.create_table()?;
            for (k, item) in obj {
                t.set(k.as_str(), json_to_lua(lua, item)?)?;
            }
            Value::Table(t)
        }
    })
}
