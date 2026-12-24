// SPDX-License-Identifier: Apache-2.0
// Stands in for the script engine of HarmonyOS in the tests of the packaged JsScene.cpp. Its functions are those of
// Node-API under other names, so the bridge runs its scripts in Node, started with --allow-natives-syntax. Pictures,
// sounds and saves are left out.
#pragma once
#include <node_api.h>
#include <cstdint>
#include <cstring>
#include <stdexcept>
#include <string>

#define JSVM_OK napi_ok
#define JSVM_CDECL
using JSVM_Status = napi_status;
using JSVM_Env = napi_env;
using JSVM_Value = napi_value;
using JSVM_Script = napi_value;
using JSVM_HandleScope = napi_handle_scope;
using JSVM_VM = void*;
using JSVM_VMScope = void*;
using JSVM_EnvScope = void*;
struct JSVM_InitOptions {};
struct JSVM_CreateVMOptions {};
/** The environment that Node has given this addon. */
inline napi_env nodeEnvironment = nullptr;

inline JSVM_Status OH_JSVM_Init(const JSVM_InitOptions*) { return napi_ok; }
inline JSVM_Status OH_JSVM_CreateVM(const JSVM_CreateVMOptions*, JSVM_VM* vm) { *vm = &nodeEnvironment; return napi_ok; }
inline JSVM_Status OH_JSVM_CreateEnv(JSVM_VM, size_t, const void*, JSVM_Env* env) { *env = nodeEnvironment; return napi_ok; }
inline JSVM_Status OH_JSVM_OpenVMScope(JSVM_VM vm, JSVM_VMScope* scope) { *scope = vm; return napi_ok; }
inline JSVM_Status OH_JSVM_OpenEnvScope(JSVM_Env env, JSVM_EnvScope* scope) { *scope = env; return napi_ok; }
inline JSVM_Status OH_JSVM_CloseVMScope(JSVM_VM, JSVM_VMScope) { return napi_ok; }
inline JSVM_Status OH_JSVM_CloseEnvScope(JSVM_Env, JSVM_EnvScope) { return napi_ok; }
inline JSVM_Status OH_JSVM_DestroyEnv(JSVM_Env) { return napi_ok; }
inline JSVM_Status OH_JSVM_DestroyVM(JSVM_VM) { return napi_ok; }
inline JSVM_Status OH_JSVM_PumpMessageLoop(JSVM_VM, bool* more) { *more = false; return napi_ok; }
inline JSVM_Status OH_JSVM_PerformMicrotaskCheckpoint(JSVM_VM) {
    napi_value script, nothing;
    napi_create_string_utf8(nodeEnvironment, "%PerformMicrotaskCheckpoint()", NAPI_AUTO_LENGTH, &script);
    return napi_run_script(nodeEnvironment, script, &nothing);
}
inline JSVM_Status OH_JSVM_CompileScript(JSVM_Env, JSVM_Value source, const uint8_t*, size_t, bool, bool*, JSVM_Script* script) { *script = source; return napi_ok; }
#define OH_JSVM_RunScript napi_run_script
#define OH_JSVM_OpenHandleScope napi_open_handle_scope
#define OH_JSVM_CloseHandleScope napi_close_handle_scope
#define OH_JSVM_IsExceptionPending napi_is_exception_pending
#define OH_JSVM_GetAndClearLastException napi_get_and_clear_last_exception
#define OH_JSVM_CoerceToString napi_coerce_to_string
#define OH_JSVM_CreateStringUtf8 napi_create_string_utf8
#define OH_JSVM_CreateDouble napi_create_double
#define OH_JSVM_CreateArraybuffer napi_create_arraybuffer
#define OH_JSVM_GetGlobal napi_get_global
#define OH_JSVM_GetNull napi_get_null
#define OH_JSVM_GetBoolean napi_get_boolean
#define OH_JSVM_GetNamedProperty napi_get_named_property
#define OH_JSVM_SetNamedProperty napi_set_named_property
#define OH_JSVM_HasNamedProperty napi_has_named_property
#define OH_JSVM_GetElement napi_get_element
#define OH_JSVM_GetArrayLength napi_get_array_length
#define OH_JSVM_GetArraybufferInfo napi_get_arraybuffer_info
#define OH_JSVM_GetValueStringUtf8 napi_get_value_string_utf8
#define OH_JSVM_GetValueUint32 napi_get_value_uint32
#define OH_JSVM_GetValueInt32 napi_get_value_int32
#define OH_JSVM_GetValueBool napi_get_value_bool
#define OH_JSVM_IsArraybuffer napi_is_arraybuffer
inline JSVM_Status OH_JSVM_IsFunction(JSVM_Env env, JSVM_Value value, bool* result) {
    napi_valuetype kind = napi_undefined;
    const auto status = napi_typeof(env, value, &kind);
    *result = kind == napi_function;
    return status;
}
#define OH_JSVM_CallFunction napi_call_function
#define JSVM_CallbackInfo napi_callback_info
#define JSVM_AUTO_LENGTH NAPI_AUTO_LENGTH
#define OH_JSVM_GetCbInfo napi_get_cb_info
#define OH_JSVM_CreateObject napi_create_object
#define OH_JSVM_CreateUint32 napi_create_uint32
#define OH_JSVM_ThrowError napi_throw_error
struct JSVM_CallbackStruct { napi_callback callback; void* data; };
inline JSVM_Status OH_JSVM_CreateFunction(JSVM_Env env, const char* name, size_t length, JSVM_CallbackStruct* call, JSVM_Value* result) {
    return napi_create_function(env, name, length, call->callback, call->data, result);
}

struct HarmonyResources {};
struct RasterBindings { void Install(JSVM_Env) {} };
struct SaveBindings {
    void Install(JSVM_Env, const std::string&) {}
    void Reset() noexcept {}
};
struct AudioBindings {
    void Install(JSVM_Env, HarmonyResources) {}
    void Active(bool) {}
    void Reset() noexcept {}
    std::string DrainMediaCommands() { return {}; }
    void MediaPlace(uint32_t, double, bool) {}
    void MediaEnded(uint32_t) {}
};

#ifdef EGRET_SCENE_ADDON
#include "JsScene.h"
#include "egret_etc2.h"
#include <hilog/log.h>
#include "egret_runtime.h"

// What the renderer says of itself. A script asks for it before it opens a game.
int32_t egret_etc2_page_info(const uint8_t*, size_t, EgretEtc2Info*) { return 1; }
uint32_t egret_renderer_project_frame_version() { return 9; }
uint32_t egret_renderer_project_clip_version() { return 1; }
uint32_t egret_renderer_project_tint_version() { return 1; }
uint32_t egret_renderer_project_layer_version() { return 2; }
uint32_t egret_renderer_project_srgb_blend_version() { return 1; }
uint32_t egret_renderer_project_shader_version() { return 1; }
/** One program at a time, which fails where its description says so. */
static std::string description;
static uint32_t registered = 0;
static const int shaderList = 0;
const EgretShaders* egret_shaders_create() { return reinterpret_cast<const EgretShaders*>(&shaderList); }
void egret_shaders_destroy(const EgretShaders*) { registered = 0; }
int32_t egret_shaders_register(const EgretShaders*, uint32_t number, const uint8_t* text, size_t length) {
    description.assign(reinterpret_cast<const char*>(text), length);
    registered = number;
    return length != 0;
}
uint32_t egret_shaders_state(const EgretShaders*, uint32_t number, uint32_t blend) { return number != registered ? 2 : blend; }
size_t egret_shaders_log(const EgretShaders*, uint32_t, uint8_t* out, size_t capacity) {
    if (capacity >= description.size() && out) std::memcpy(out, description.data(), description.size());
    return description.size();
}
void egret_shaders_release(const EgretShaders*, uint32_t number) { if (number == registered) registered = 0; }
uint32_t egret_renderer_project_mask_version() { return 1; }
uint32_t egret_renderer_world_instancing_version() { return 1; }
uint32_t egret_renderer_world_mixed_materials_version() { return 1; }
uint32_t egret_renderer_world_composable_version() { return 20; }
uint32_t egret_renderer_world_program_prewarm_version() { return 1; }
uint32_t egret_renderer_world_adaptive_sampler_version() { return 2; }
uint32_t egret_renderer_world_segmented_geometry_version() { return 1; }
uint32_t egret_renderer_world_composable_glsl_hooks_version() { return 1; }
uint32_t egret_renderer_world_scene_scale_version() { return 1; }
uint32_t egret_renderer_world_compressed_etc2_version() { return 1; }

namespace {
JsScene scene;
napi_env env;
napi_value args[9];
size_t count;

std::string Text(napi_value value) {
    size_t length = 0;
    napi_get_value_string_utf8(env, value, nullptr, 0, &length);
    std::string text(length, '\0');
    napi_get_value_string_utf8(env, value, text.data(), length + 1, &length);
    return text;
}
double Number(napi_value value) { double number = 0; napi_get_value_double(env, value, &number); return number; }
bool Flag(napi_value value) { bool flag = false; napi_get_value_bool(env, value, &flag); return flag; }
napi_value Value(const std::string& text) { napi_value value; napi_create_string_utf8(env, text.data(), text.size(), &value); return value; }
napi_value Value(double number) { napi_value value; napi_create_double(env, number, &value); return value; }
napi_value Value(bool flag) { napi_value value; napi_get_boolean(env, flag, &value); return value; }
napi_value Bytes(const uint8_t* data, size_t length) {
    napi_value value;
    napi_create_buffer_copy(env, length, data, nullptr, &value);
    return value;
}
napi_value List() { napi_value list; napi_create_array(env, &list); return list; }
void Add(napi_value list, napi_value value) { uint32_t length = 0; napi_get_array_length(env, list, &length); napi_set_element(env, list, length, value); }

/** What the device is told to do with a page: its slot and its size, or its slot alone where it is taken away. */
/** The page of this slot is one that the graphics card has no memory for. */
uint32_t refused = 0;
JsScene::ApplyPage Pages(napi_value list) {
    return [list](uint32_t slot, uint32_t width, uint32_t height, const uint8_t* data, size_t, bool, bool, bool) {
        Add(list, Value(std::to_string(slot) + (data ? ":" + std::to_string(width) + "x" + std::to_string(height) : "")));
        return data && slot == refused ? 3 : 0;
    };
}

/** Opens the scene, for a phone that has no senses and tells no languages. */
void Start(const std::string& script, bool fillsWindow) {
    scene.Open(reinterpret_cast<const uint8_t*>(script.data()), script.size(), "/data", {}, fillsWindow, "", "");
}

/** A command of the test to the scene, by its name. What the scene throws is an error of the script that asked. */
napi_value Command(napi_env caller, napi_callback_info info) {
    env = caller;
    count = 9;
    napi_get_cb_info(env, info, &count, args, nullptr, nullptr);
    napi_value result = nullptr;
    try {
        const std::string name = Text(args[0]);
        if (name == "open") Start(Text(args[1]), Flag(args[2]));
        else if (name == "advance") scene.Advance(Number(args[1]));
        else if (name == "ready") {
            uint32_t width = 0, height = 0;
            result = scene.Ready(width, height) ? Value(std::to_string(width) + "x" + std::to_string(height)) : Value(false);
        } else if (name == "viewport") scene.Viewport({uint32_t(Number(args[1])), uint32_t(Number(args[2])), uint32_t(Number(args[3])), Number(args[4]),
                {Number(args[5]), Number(args[6]), Number(args[7]), Number(args[8])}});
        else if (name == "place") result = Value(scene.Place());
        else if (name == "publish") scene.Publish(Pages(result = List()), Flag(args[1]));
        else if (name == "log") for (const auto& line : systemLog) Add(result ? result : result = List(), Value(line));
        else if (name == "refuse") refused = uint32_t(Number(args[1]));
        else if (name == "hasShaders") result = Value(scene.Shaders() != nullptr);
        else if (name == "gaveWay") result = Value(scene.GaveWay());
        else if (name == "memory") scene.MemoryPressure(Text(args[1]));
        else if (name == "layers") {
            result = Value(double(scene.LayerRestoreState(uint32_t(Number(args[1])))));
            if (scene.HasLayerCommands()) throw std::runtime_error("Unexpected layer commands");
        } else if (name == "frame") {
            result = List();
            scene.Frame(uint32_t(Number(args[1])), uint32_t(Number(args[2])), -1, Pages(result), [&](const uint8_t* data, size_t length) {
                Add(result, Bytes(data, length));
                return 0;
            });
        } else if (name == "presented") scene.LayerFramePresented(uint32_t(Number(args[1])));
        else if (name == "reads") {
            result = List();
            for (const auto& read : scene.ReadRequests(8)) {
                Add(result, Value(double(read.id)));
                Add(result, Value(read.resource));
            }
        } else if (name == "read") {
            void* data = nullptr;
            size_t length = 0;
            napi_get_buffer_info(env, args[2], &data, &length);
            scene.ReadResult(uint32_t(Number(args[1])), static_cast<const uint8_t*>(data), length);
        } else if (name == "editors") result = Value(scene.EditorRequests());
        else if (name == "edited") scene.EditorResult(uint32_t(Number(args[1])), Flag(args[2]), Text(args[3]));
        else if (name == "typed") scene.EditorEvent(uint32_t(Number(args[1])), Text(args[2]), Text(args[3]));
        else if (name == "pointer") scene.Pointer(Text(args[1]).c_str(), int32_t(Number(args[2])), Number(args[3]), Number(args[4]));
        else if (name == "cancel") scene.CancelPointers();
        else if (name == "pause") scene.Pause();
        else if (name == "resume") scene.Resume();
        else if (name == "close") scene.Close();
        else throw std::runtime_error("Unknown command " + name);
    } catch (const std::exception& error) {
        napi_throw_error(env, nullptr, error.what());
        return nullptr;
    }
    return result;
}
}

NAPI_MODULE_INIT() {
    nodeEnvironment = env;
    napi_value command;
    napi_create_function(env, "command", NAPI_AUTO_LENGTH, Command, nullptr, &command);
    return command;
}
#endif
