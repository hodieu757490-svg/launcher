use anyhow::{Context, Result};
use std::path::Path;
use std::sync::{Arc, Mutex};
use wasmtime::{Caller, Config, Engine, Linker, Module, Store, StoreLimits, StoreLimitsBuilder};

pub struct WasmSandboxState {
    pub resource_name: String,
    pub limits: StoreLimits,
    pub logs: Arc<Mutex<Vec<String>>>,
}

/// Wasmtime host capable of running isolated WebAssembly resource modules with
/// deterministic CPU fuel limits and linear memory caps.
pub struct WasmHost {
    engine: Engine,
}

impl WasmHost {
    pub fn new() -> Result<Self> {
        let mut config = Config::new();
        config.consume_fuel(true);
        let engine = Engine::new(&config).context("Failed to initialize Wasmtime engine")?;
        Ok(Self { engine })
    }

    pub fn run_wasm_file(
        &self,
        resource_name: &str,
        wasm_path: &Path,
        fuel_limit: u64,
        memory_limit_bytes: usize,
    ) -> Result<Vec<String>> {
        let module = Module::from_file(&self.engine, wasm_path)
            .with_context(|| format!("Failed to compile WASM module {}", wasm_path.display()))?;
        self.run_module(resource_name, &module, fuel_limit, memory_limit_bytes)
    }

    pub fn run_wasm_bytes(
        &self,
        resource_name: &str,
        bytes: &[u8],
        fuel_limit: u64,
        memory_limit_bytes: usize,
    ) -> Result<Vec<String>> {
        let module = Module::new(&self.engine, bytes).context("Failed to compile WASM bytes")?;
        self.run_module(resource_name, &module, fuel_limit, memory_limit_bytes)
    }

    fn run_module(
        &self,
        resource_name: &str,
        module: &Module,
        fuel_limit: u64,
        memory_limit_bytes: usize,
    ) -> Result<Vec<String>> {
        let logs = Arc::new(Mutex::new(Vec::new()));
        let limits = StoreLimitsBuilder::new()
            .memory_size(memory_limit_bytes)
            .instances(8)
            .build();

        let mut store = Store::new(
            &self.engine,
            WasmSandboxState {
                resource_name: resource_name.to_string(),
                limits,
                logs: logs.clone(),
            },
        );
        store.limiter(|state| &mut state.limits);
        store.set_fuel(fuel_limit)?;

        let mut linker = Linker::<WasmSandboxState>::new(&self.engine);

        // Host ABI: wsc.log(ptr: i32, len: i32)
        linker.func_wrap(
            "wsc",
            "log",
            |mut caller: Caller<'_, WasmSandboxState>, ptr: i32, len: i32| {
                let Some(mem) = caller.get_export("memory").and_then(|e| e.into_memory()) else {
                    return;
                };
                let data = mem.data(&caller);
                let start = ptr.max(0) as usize;
                let end = start.saturating_add(len.max(0) as usize).min(data.len());
                if let Ok(msg) = std::str::from_utf8(&data[start..end]) {
                    let res_name = caller.data().resource_name.clone();
                    tracing::info!(resource = %res_name, "[WASM] {msg}");
                    if let Ok(mut guard) = caller.data().logs.lock() {
                        guard.push(msg.to_string());
                    }
                }
            },
        )?;

        let instance = linker.instantiate(&mut store, module)?;

        if let Ok(init_fn) = instance.get_typed_func::<(), ()>(&mut store, "wsc_init") {
            init_fn
                .call(&mut store, ())
                .context("WASM resource wsc_init trapped (possible fuel exhaustion)")?;
        } else if let Ok(start_fn) = instance.get_typed_func::<(), ()>(&mut store, "_start") {
            start_fn
                .call(&mut store, ())
                .context("WASM resource _start trapped")?;
        }

        let collected = logs.lock().map(|g| g.clone()).unwrap_or_default();
        Ok(collected)
    }
}
