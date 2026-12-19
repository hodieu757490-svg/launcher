//! C-ABI Foreign Function Interface (FFI) for embedding `wsc_wasm_runtime.dll`
//! directly inside the CitizenFX C++ Fork (`citizen-scripting-wasm`).

use crate::runtime::{DefaultHostCallbacks, HostCallbacks, NativeResult, ResourceEngine, RuntimeLimits};
use std::ffi::{CStr, CString};
use std::os::raw::{c_char, c_int};
use std::path::Path;
use std::sync::Arc;

pub type LogCallbackFn = extern "C" fn(resource: *const c_char, message: *const c_char);
pub type ClientEventCallbackFn =
    extern "C" fn(resource: *const c_char, event_name: *const c_char, target: c_int, args_json: *const c_char);

struct CFfiCallbacks {
    on_log_cb: Option<LogCallbackFn>,
    on_client_event_cb: Option<ClientEventCallbackFn>,
}

unsafe impl Send for CFfiCallbacks {}
unsafe impl Sync for CFfiCallbacks {}

impl HostCallbacks for CFfiCallbacks {
    fn on_log(&self, resource: &str, message: &str) {
        if let Some(cb) = self.on_log_cb {
            if let (Ok(r), Ok(m)) = (CString::new(resource), CString::new(message)) {
                cb(r.as_ptr(), m.as_ptr());
            }
        }
    }

    fn on_client_event(&self, resource: &str, event_name: &str, target: i32, args_json: &str) {
        if let Some(cb) = self.on_client_event_cb {
            if let (Ok(r), Ok(e), Ok(a)) = (
                CString::new(resource),
                CString::new(event_name),
                CString::new(args_json),
            ) {
                cb(r.as_ptr(), e.as_ptr(), target as c_int, a.as_ptr());
            }
        }
    }

    fn on_invoke_native(&self, resource: &str, hash: u64, args_json: &str) -> NativeResult {
        DefaultHostCallbacks.on_invoke_native(resource, hash, args_json)
    }
}

pub struct WscRuntimeHandle {
    engine: ResourceEngine,
}

#[no_mangle]
pub extern "C" fn wsc_runtime_create(
    on_log: Option<LogCallbackFn>,
    on_client_event: Option<ClientEventCallbackFn>,
) -> *mut WscRuntimeHandle {
    let callbacks: Arc<dyn HostCallbacks> = Arc::new(CFfiCallbacks {
        on_log_cb: on_log,
        on_client_event_cb: on_client_event,
    });
    match ResourceEngine::new(RuntimeLimits::default(), callbacks) {
        Ok(engine) => Box::into_raw(Box::new(WscRuntimeHandle { engine })),
        Err(_) => std::ptr::null_mut(),
    }
}

#[no_mangle]
pub unsafe extern "C" fn wsc_runtime_destroy(handle: *mut WscRuntimeHandle) {
    if !handle.is_null() {
        drop(Box::from_raw(handle));
    }
}

#[no_mangle]
pub unsafe extern "C" fn wsc_runtime_load_resource(
    handle: *mut WscRuntimeHandle,
    resource_dir_utf8: *const c_char,
) -> c_int {
    if handle.is_null() || resource_dir_utf8.is_null() {
        return -1;
    }
    let Ok(dir_str) = CStr::from_ptr(resource_dir_utf8).to_str() else {
        return -2;
    };
    let runtime = &mut *handle;
    match runtime.engine.load_resource(Path::new(dir_str)) {
        Ok(_) => 0,
        Err(_) => -3,
    }
}

#[no_mangle]
pub unsafe extern "C" fn wsc_runtime_trigger_event(
    handle: *mut WscRuntimeHandle,
    event_name_utf8: *const c_char,
    payload_json_utf8: *const c_char,
) -> c_int {
    if handle.is_null() || event_name_utf8.is_null() {
        return -1;
    }
    let Ok(event_name) = CStr::from_ptr(event_name_utf8).to_str() else {
        return -2;
    };
    let payload: serde_json::Value = if payload_json_utf8.is_null() {
        serde_json::Value::Null
    } else {
        CStr::from_ptr(payload_json_utf8)
            .to_str()
            .ok()
            .and_then(|s| serde_json::from_str(s).ok())
            .unwrap_or(serde_json::Value::Null)
    };

    let runtime = &*handle;
    match runtime.engine.trigger_event(event_name, &payload) {
        Ok(count) => count as c_int,
        Err(_) => -3,
    }
}
