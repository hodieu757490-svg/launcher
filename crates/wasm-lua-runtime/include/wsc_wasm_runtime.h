#pragma once
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

typedef struct WscRuntimeHandle WscRuntimeHandle;

typedef void (*WscLogCallbackFn)(const char* resource, const char* message);
typedef void (*WscClientEventCallbackFn)(
    const char* resource,
    const char* event_name,
    int target,
    const char* args_json
);

WscRuntimeHandle* wsc_runtime_create(
    WscLogCallbackFn on_log,
    WscClientEventCallbackFn on_client_event
);

void wsc_runtime_destroy(WscRuntimeHandle* handle);

int wsc_runtime_load_resource(
    WscRuntimeHandle* handle,
    const char* resource_dir_utf8
);

int wsc_runtime_trigger_event(
    WscRuntimeHandle* handle,
    const char* event_name_utf8,
    const char* payload_json_utf8
);

#ifdef __cplusplus
}
#endif
