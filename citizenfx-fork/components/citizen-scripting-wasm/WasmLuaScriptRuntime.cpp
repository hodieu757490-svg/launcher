// ==============================================================================
// CitizenFX C++ Fork Component: citizen-scripting-wasm
// Bridges CitizenFX fx::IScriptRuntime -> Rust `wsc_wasm_runtime.dll` (C-ABI)
// Drop into: citizenfx-fork/fivem/code/components/citizen-scripting-wasm/src/
// ==============================================================================

#include <iostream>
#include <string>
#include "../../../crates/wasm-lua-runtime/include/wsc_wasm_runtime.h"

namespace wsc {

static void OnWscRuntimeLog(const char* resource, const char* message) {
    std::cout << "[WSC-WASM:" << (resource ? resource : "unknown") << "] "
              << (message ? message : "") << std::endl;
}

static void OnWscClientEvent(
    const char* resource,
    const char* eventName,
    int target,
    const char* argsJson
) {
    // Wire this directly into fx::ResourceManager -> ResourceEventManagerComponent::QueueEvent2
    // inside the CitizenFX C++ fork when compiling the server component.
    std::cout << "[WSC-WASM:NetEvent] res=" << (resource ? resource : "")
              << " event=" << (eventName ? eventName : "")
              << " target=" << target
              << " args=" << (argsJson ? argsJson : "[]") << std::endl;
}

class WasmLuaRuntimeBridge {
public:
    WasmLuaRuntimeBridge() {
        handle_ = wsc_runtime_create(&OnWscRuntimeLog, &OnWscClientEvent);
    }

    ~WasmLuaRuntimeBridge() {
        if (handle_) {
            wsc_runtime_destroy(handle_);
            handle_ = nullptr;
        }
    }

    bool LoadResourceDirectory(const std::string& dirPath) {
        if (!handle_) return false;
        return wsc_runtime_load_resource(handle_, dirPath.c_str()) == 0;
    }

    int DispatchEvent(const std::string& eventName, const std::string& payloadJson) {
        if (!handle_) return -1;
        return wsc_runtime_trigger_event(handle_, eventName.c_str(), payloadJson.c_str());
    }

private:
    WscRuntimeHandle* handle_ = nullptr;
};

} // namespace wsc
