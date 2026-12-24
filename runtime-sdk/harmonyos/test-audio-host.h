// SPDX-License-Identifier: Apache-2.0
// The few calls that AudioBindings.cpp makes of HarmonyOS, answered in memory so that the file runs on a computer.
// The names and types are those of the HarmonyOS SDK, whose own headers the package build compiles against.
#pragma once
#include <cstdint>
#include <cstring>
#include <map>
#include <string>
#include <vector>

struct JsValue;
using JSVM_Env = void*;
using JSVM_Value = JsValue*;
struct JsCall { std::vector<JSVM_Value> args; void* data; };
using JSVM_CallbackInfo = JsCall*;
struct JSVM_CallbackStruct { JSVM_Value (*callback)(JSVM_Env, JSVM_CallbackInfo); void* data; };
using JSVM_Callback = JSVM_CallbackStruct*;
enum JSVM_Status { JSVM_OK, JSVM_INVALID_ARG };
#define JSVM_CDECL
#define JSVM_AUTO_LENGTH SIZE_MAX
// Values live until the check ends.
struct JsValue {
    char kind = 'o';
    double number = 0;
    std::string text;
    std::vector<uint8_t> bytes;
    std::map<std::string, JSVM_Value> fields;
    JSVM_Callback callback = nullptr;
};
inline JsValue script;
inline JSVM_Value Js(double number) { auto* value = new JsValue; value->kind = 'n'; value->number = number; return value; }
inline JSVM_Value Js(int number) { return Js(static_cast<double>(number)); }
inline JSVM_Value Js(uint32_t number) { return Js(static_cast<double>(number)); }
inline JSVM_Value Js(bool truth) { auto* value = Js(truth ? 1.0 : 0.0); value->kind = 'b'; return value; }
inline JSVM_Value Js(const std::string& text) { auto* value = new JsValue; value->kind = 's'; value->text = text; return value; }
inline JSVM_Value Js(const char* text) { return Js(std::string(text)); }
inline JSVM_Value Js(std::vector<uint8_t> bytes) { auto* value = new JsValue; value->kind = 'a'; value->bytes = std::move(bytes); return value; }
template <class T> JSVM_Status Give(JSVM_Value value, char kind, T* result, T given) {
    if (!value || value->kind != kind) return JSVM_INVALID_ARG;
    *result = given;
    return JSVM_OK;
}
inline JSVM_Status OH_JSVM_GetValueDouble(JSVM_Env, JSVM_Value v, double* out) { return Give(v, 'n', out, v->number); }
inline JSVM_Status OH_JSVM_GetValueBool(JSVM_Env, JSVM_Value v, bool* out) { return Give(v, 'b', out, v->number != 0); }
inline JSVM_Status OH_JSVM_GetValueStringUtf8(JSVM_Env, JSVM_Value v, char* out, size_t room, size_t* length) {
    if (!v || v->kind != 's') return JSVM_INVALID_ARG;
    if (out) std::memcpy(out, v->text.c_str(), std::min(room, v->text.size() + 1));
    *length = v->text.size();
    return JSVM_OK;
}
inline JSVM_Status OH_JSVM_GetArraybufferInfo(JSVM_Env, JSVM_Value v, void** data, size_t* length) {
    if (!v || v->kind != 'a') return JSVM_INVALID_ARG;
    *data = v->bytes.data(); *length = v->bytes.size();
    return JSVM_OK;
}
inline JSVM_Status OH_JSVM_GetBoolean(JSVM_Env, bool truth, JSVM_Value* out) { *out = Js(truth); return JSVM_OK; }
inline JSVM_Status OH_JSVM_CreateUint32(JSVM_Env, uint32_t number, JSVM_Value* out) { *out = Js(number); return JSVM_OK; }
inline JSVM_Status OH_JSVM_CreateDouble(JSVM_Env, double number, JSVM_Value* out) { *out = Js(number); return JSVM_OK; }
inline JSVM_Status OH_JSVM_CreateObject(JSVM_Env, JSVM_Value* out) { *out = new JsValue; return JSVM_OK; }
inline JSVM_Status OH_JSVM_GetGlobal(JSVM_Env, JSVM_Value* out) { *out = &script; return JSVM_OK; }
inline JSVM_Status OH_JSVM_SetNamedProperty(JSVM_Env, JSVM_Value object, const char* name, JSVM_Value value) {
    object->fields[name] = value;
    return JSVM_OK;
}
inline JSVM_Status OH_JSVM_CreateFunction(JSVM_Env, const char*, size_t, JSVM_Callback callback, JSVM_Value* out) {
    *out = new JsValue; (*out)->kind = 'f'; (*out)->callback = callback;
    return JSVM_OK;
}
inline JSVM_Status OH_JSVM_GetCbInfo(JSVM_Env, JSVM_CallbackInfo info, size_t* count, JSVM_Value* args, JSVM_Value*, void** data) {
    for (size_t i = 0; i < *count && i < info->args.size(); ++i) args[i] = info->args[i];
    *count = info->args.size(); *data = info->data;
    return JSVM_OK;
}

// The files of a package, by the names that the packer gives them.
struct NativeResourceManager { std::map<std::string, std::vector<uint8_t>> files; };
struct RawFile { const std::vector<uint8_t>* bytes; size_t at; };
inline RawFile* OH_ResourceManager_OpenRawFile(const NativeResourceManager* resources, const char* name) {
    auto found = resources->files.find(name);
    return found == resources->files.end() ? nullptr : new RawFile{&found->second, 0};
}
inline void OH_ResourceManager_CloseRawFile(RawFile* file) { delete file; }
inline void OH_ResourceManager_ReleaseNativeResourceManager(NativeResourceManager* resources) { delete resources; }
inline long OH_ResourceManager_GetRawFileSize(RawFile* file) { return static_cast<long>(file->bytes->size()); }
inline int OH_ResourceManager_ReadRawFile(const RawFile* file, void* out, size_t length) {
    const auto n = std::min(length, file->bytes->size() - file->at);
    std::memcpy(out, file->bytes->data() + file->at, n);
    const_cast<RawFile*>(file)->at += n;
    return static_cast<int>(n);
}

// An output that asks for sound only when the check does.
enum OH_AudioStream_Result { AUDIOSTREAM_SUCCESS, AUDIOSTREAM_ERROR_SYSTEM = 3 };
enum OH_AudioStream_Event { AUDIOSTREAM_EVENT_ROUTING_CHANGED };
enum OH_AudioInterrupt_ForceType { AUDIOSTREAM_INTERRUPT_FORCE };
enum OH_AudioInterrupt_Hint {
    AUDIOSTREAM_INTERRUPT_HINT_NONE, AUDIOSTREAM_INTERRUPT_HINT_RESUME, AUDIOSTREAM_INTERRUPT_HINT_PAUSE,
    AUDIOSTREAM_INTERRUPT_HINT_STOP, AUDIOSTREAM_INTERRUPT_HINT_DUCK, AUDIOSTREAM_INTERRUPT_HINT_UNDUCK,
    AUDIOSTREAM_INTERRUPT_HINT_MUTE, AUDIOSTREAM_INTERRUPT_HINT_UNMUTE
};
enum { AUDIOSTREAM_TYPE_RENDERER = 1, AUDIOSTREAM_SAMPLE_S16LE = 1, AUDIOSTREAM_ENCODING_TYPE_RAW = 0, AUDIOSTREAM_USAGE_GAME = 11 };
struct OH_AudioRenderer;
struct OH_AudioRenderer_Callbacks {
    int32_t (*OH_AudioRenderer_OnWriteData)(OH_AudioRenderer*, void*, void*, int32_t);
    int32_t (*OH_AudioRenderer_OnStreamEvent)(OH_AudioRenderer*, void*, OH_AudioStream_Event);
    int32_t (*OH_AudioRenderer_OnInterruptEvent)(OH_AudioRenderer*, void*, OH_AudioInterrupt_ForceType, OH_AudioInterrupt_Hint);
    int32_t (*OH_AudioRenderer_OnError)(OH_AudioRenderer*, void*, OH_AudioStream_Result);
};
struct OH_AudioRenderer { OH_AudioRenderer_Callbacks calls; void* user; };
struct OH_AudioStreamBuilder { OH_AudioRenderer next; };
inline std::recursive_mutex outputLock;
inline OH_AudioRenderer* playing = nullptr;
inline int opened = 0, live = 0;
inline OH_AudioStream_Result OH_AudioStreamBuilder_Create(OH_AudioStreamBuilder** out, int) { *out = new OH_AudioStreamBuilder{}; return AUDIOSTREAM_SUCCESS; }
inline OH_AudioStream_Result OH_AudioStreamBuilder_Destroy(OH_AudioStreamBuilder* builder) { delete builder; return AUDIOSTREAM_SUCCESS; }
inline OH_AudioStream_Result OH_AudioStreamBuilder_SetSamplingRate(OH_AudioStreamBuilder*, int rate) { return rate == 48000 ? AUDIOSTREAM_SUCCESS : AUDIOSTREAM_ERROR_SYSTEM; }
inline OH_AudioStream_Result OH_AudioStreamBuilder_SetChannelCount(OH_AudioStreamBuilder*, int count) { return count == 2 ? AUDIOSTREAM_SUCCESS : AUDIOSTREAM_ERROR_SYSTEM; }
inline OH_AudioStream_Result OH_AudioStreamBuilder_SetSampleFormat(OH_AudioStreamBuilder*, int) { return AUDIOSTREAM_SUCCESS; }
inline OH_AudioStream_Result OH_AudioStreamBuilder_SetEncodingType(OH_AudioStreamBuilder*, int) { return AUDIOSTREAM_SUCCESS; }
inline OH_AudioStream_Result OH_AudioStreamBuilder_SetRendererInfo(OH_AudioStreamBuilder*, int) { return AUDIOSTREAM_SUCCESS; }
inline OH_AudioStream_Result OH_AudioStreamBuilder_SetRendererCallback(OH_AudioStreamBuilder* builder, OH_AudioRenderer_Callbacks calls, void* user) {
    builder->next = {calls, user};
    return AUDIOSTREAM_SUCCESS;
}
inline OH_AudioStream_Result OH_AudioStreamBuilder_GenerateRenderer(OH_AudioStreamBuilder* builder, OH_AudioRenderer** out) {
    std::lock_guard<std::recursive_mutex> lock(outputLock);
    *out = new OH_AudioRenderer(builder->next); ++opened; ++live;
    return AUDIOSTREAM_SUCCESS;
}
inline OH_AudioStream_Result OH_AudioRenderer_Start(OH_AudioRenderer* output) {
    std::lock_guard<std::recursive_mutex> lock(outputLock);
    playing = output;
    return AUDIOSTREAM_SUCCESS;
}
inline OH_AudioStream_Result OH_AudioRenderer_Pause(OH_AudioRenderer* output) {
    std::lock_guard<std::recursive_mutex> lock(outputLock);
    if (playing == output) playing = nullptr;
    return AUDIOSTREAM_SUCCESS;
}
inline OH_AudioStream_Result OH_AudioRenderer_Stop(OH_AudioRenderer* output) { return OH_AudioRenderer_Pause(output); }
inline OH_AudioStream_Result OH_AudioRenderer_Release(OH_AudioRenderer* output) {
    std::lock_guard<std::recursive_mutex> lock(outputLock);
    OH_AudioRenderer_Pause(output); --live;
    delete output;
    return AUDIOSTREAM_SUCCESS;
}
