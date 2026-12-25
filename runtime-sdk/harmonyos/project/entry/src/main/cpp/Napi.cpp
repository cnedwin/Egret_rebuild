// SPDX-License-Identifier: Apache-2.0
#include <napi/native_api.h>
#include "RuntimeHost.h"
#include <charconv>
#include <cmath>
#include <memory>
#include <stdexcept>
#include <string>

namespace {
thread_local std::unique_ptr<RuntimeHost> host;
void Require(napi_status status) {
    if (status != napi_ok) throw std::runtime_error("Invalid Harmony host argument or result");
}
RuntimeHost& Host() {
    if (!host) throw std::runtime_error("Harmony host not open");
    return *host;
}
napi_value Undefined(napi_env env) {
    napi_value result;
    Require(napi_get_undefined(env, &result));
    return result;
}
void ReadArgs(napi_env env, napi_callback_info info, size_t count, napi_value* arguments) {
    size_t actual = count;
    Require(napi_get_cb_info(env, info, &actual, arguments, nullptr, nullptr));
    if (actual != count) throw std::runtime_error("Wrong Harmony argument count");
}
std::string ReadText(napi_env env, napi_value value, size_t limit = 64) {
    size_t length = 0;
    Require(napi_get_value_string_utf8(env, value, nullptr, 0, &length));
    if (length > limit) throw std::runtime_error("Harmony argument too long");
    std::string text(length + 1, '\0');
    Require(napi_get_value_string_utf8(env, value, text.data(), text.size(), &length));
    text.resize(length);
    return text;
}
uint64_t ReadSurface(napi_env env, napi_value value) {
    const std::string text = ReadText(env, value);
    uint64_t id = 0;
    const auto parsed = std::from_chars(text.data(), text.data() + text.size(), id);
    if (parsed.ec != std::errc{} || parsed.ptr != text.data() + text.size() || !id)
        throw std::runtime_error("Invalid Harmony surface id");
    return id;
}
template <typename Callback>
napi_value Invoke(napi_env env, Callback callback) noexcept {
    try { return callback(); }
    catch (const std::exception& error) { napi_throw_error(env, nullptr, error.what()); return nullptr; }
    catch (...) { napi_throw_error(env, nullptr, "Unexpected Harmony host failure"); return nullptr; }
}
napi_value Open(napi_env env, napi_callback_info info) {
    return Invoke(env, [&] {
        napi_value args[6];
        ReadArgs(env, info, 6, args);
        if (host) throw std::runtime_error("Harmony game already active");
        bool fillsWindow = false;
        Require(napi_get_value_bool(env, args[3], &fillsWindow));
        const auto filesDirectory = ReadText(env, args[1], 4096);
        size_t length = 0, offset = 0;
        napi_typedarray_type type;
        void* data = nullptr;
        napi_value buffer;
        Require(napi_get_typedarray_info(env, args[0], &type, &length, &data, &buffer, &offset));
        if (type != napi_uint8_array) throw std::runtime_error("Harmony expects packaged UTF-8 bytes");
        auto candidate = std::make_unique<RuntimeHost>();
        HarmonyResources resources(OH_ResourceManager_InitNativeResourceManager(env, args[2]),
            OH_ResourceManager_ReleaseNativeResourceManager);
        candidate->Open(static_cast<const uint8_t*>(data), length, filesDirectory, std::move(resources), fillsWindow, ReadText(env, args[4]),
            ReadText(env, args[5], 4096));
        host = std::move(candidate);
        return Undefined(env);
    });
}
napi_value Surface(napi_env env, napi_callback_info info) {
    return Invoke(env, [&] {
        napi_value args[1];
        ReadArgs(env, info, 1, args);
        Host().Surface(ReadSurface(env, args[0]));
        return Undefined(env);
    });
}
napi_value Viewport(napi_env env, napi_callback_info info) {
    return Invoke(env, [&] {
        napi_value args[8];
        ReadArgs(env, info, 8, args);
        SurfaceMeasure measured{};
        Require(napi_get_value_uint32(env, args[0], &measured.revision));
        Require(napi_get_value_uint32(env, args[1], &measured.width));
        Require(napi_get_value_uint32(env, args[2], &measured.height));
        Require(napi_get_value_double(env, args[3], &measured.density));
        for (size_t i = 0; i < 4; ++i) Require(napi_get_value_double(env, args[4 + i], &measured.insets[i]));
        Host().Viewport(measured);
        return Undefined(env);
    });
}
napi_value DestroySurface(napi_env env, napi_callback_info info) {
    return Invoke(env, [&] {
        napi_value args[1];
        ReadArgs(env, info, 1, args);
        if (host) host->ClearSurface(ReadSurface(env, args[0]));
        return Undefined(env);
    });
}
napi_value Active(napi_env env, napi_callback_info info) {
    return Invoke(env, [&] {
        napi_value args[1];
        ReadArgs(env, info, 1, args);
        bool active;
        Require(napi_get_value_bool(env, args[0], &active));
        Host().Active(active);
        return Undefined(env);
    });
}
napi_value MemoryPressure(napi_env env, napi_callback_info info) {
    return Invoke(env, [&] {
        napi_value args[1];
        ReadArgs(env, info, 1, args);
        Host().MemoryPressure(ReadText(env, args[0]));
        return Undefined(env);
    });
}
napi_value CancelPointers(napi_env env, napi_callback_info info) {
    return Invoke(env, [&] {
        Host().CancelPointers();
        return Undefined(env);
    });
}
napi_value Pointer(napi_env env, napi_callback_info info) {
    return Invoke(env, [&] {
        napi_value args[4];
        ReadArgs(env, info, 4, args);
        const auto phase = ReadText(env, args[0]);
        if (phase != "down" && phase != "move" && phase != "up" && phase != "cancel")
            throw std::runtime_error("Invalid pointer phase");
        int32_t id;
        double x, y;
        Require(napi_get_value_int32(env, args[1], &id));
        Require(napi_get_value_double(env, args[2], &x));
        Require(napi_get_value_double(env, args[3], &y));
        Host().Pointer(phase.c_str(), id, x, y);
        return Undefined(env);
    });
}
napi_value Tick(napi_env env, napi_callback_info info) {
    return Invoke(env, [&] {
        napi_value args[1];
        ReadArgs(env, info, 1, args);
        uint32_t capacity = 0;
        Require(napi_get_value_uint32(env, args[0], &capacity));
        uint32_t width = 0, height = 0;
        const bool ready = Host().Tick(width, height);
        const auto reads = Host().ReadRequests(capacity);
        napi_value result, value;
        Require(napi_create_object(env, &result));
        Require(napi_get_boolean(env, ready, &value));
        Require(napi_set_named_property(env, result, "ready", value));
        Require(napi_create_uint32(env, width, &value));
        Require(napi_set_named_property(env, result, "width", value));
        Require(napi_create_uint32(env, height, &value));
        Require(napi_set_named_property(env, result, "height", value));
        napi_value pending = nullptr;
        if (!reads.empty()) Require(napi_create_array_with_length(env, reads.size(), &pending));
        for (size_t i = 0; i < reads.size(); ++i) {
            napi_value job;
            Require(napi_create_object(env, &job));
            Require(napi_create_uint32(env, reads[i].id, &value));
            Require(napi_set_named_property(env, job, "id", value));
            Require(napi_create_string_utf8(env, reads[i].resource.data(), reads[i].resource.size(), &value));
            Require(napi_set_named_property(env, job, "resource", value));
            Require(napi_set_element(env, pending, i, job));
        }
        if (pending) Require(napi_set_named_property(env, result, "reads", pending));
        const auto place = Host().Place();
        if (!place.empty()) {
            Require(napi_create_string_utf8(env, place.data(), place.size(), &value));
            Require(napi_set_named_property(env, result, "place", value));
        }
        const auto jobs = Host().NetworkRequests();
        if (!jobs.empty() && jobs != "[]") {
            Require(napi_create_string_utf8(env, jobs.data(), jobs.size(), &value));
            Require(napi_set_named_property(env, result, "networkJobs", value));
        }
        const auto editors = Host().EditorRequests();
        if (!editors.empty() && editors != "[]") {
            Require(napi_create_string_utf8(env, editors.data(), editors.size(), &value));
            Require(napi_set_named_property(env, result, "editorJobs", value));
        }
        const auto senses = Host().SenseRequests();
        if (!senses.empty() && senses != "[]") {
            Require(napi_create_string_utf8(env, senses.data(), senses.size(), &value));
            Require(napi_set_named_property(env, result, "senseJobs", value));
        }
        const auto audioJobs = Host().AudioRequests();
        if (!audioJobs.empty() && audioJobs != "[]") {
            Require(napi_create_string_utf8(env, audioJobs.data(), audioJobs.size(), &value));
            Require(napi_set_named_property(env, result, "audioJobs", value));
        }
        return result;
    });
}
napi_value ReadResult(napi_env env, napi_callback_info info) {
    return Invoke(env, [&] {
        napi_value args[2];
        ReadArgs(env, info, 2, args);
        uint32_t id;
        Require(napi_get_value_uint32(env, args[0], &id));
        napi_valuetype kind;
        Require(napi_typeof(env, args[1], &kind));
        void* data = nullptr;
        size_t length = 0;
        if (kind != napi_null) {
            napi_typedarray_type type;
            napi_value buffer;
            size_t offset = 0;
            Require(napi_get_typedarray_info(env, args[1], &type, &length, &data, &buffer, &offset));
            if (type != napi_uint8_array) throw std::runtime_error("Expected a Harmony rawfile part");
        }
        Host().ReadResult(id, static_cast<const uint8_t*>(data), length);
        return Undefined(env);
    });
}
napi_value Close(napi_env env, napi_callback_info info) {
    return Invoke(env, [&] {
        if (host) {
            // Retire ownership even when game close reports an error.
            auto retired = std::move(host);
            retired->Close();
        }
        return Undefined(env);
    });
}
napi_value NetworkResult(napi_env env, napi_callback_info info) {
    return Invoke(env, [&] {
        napi_value args[3];
        ReadArgs(env, info, 3, args);
        uint32_t id;
        bool ok;
        Require(napi_get_value_uint32(env, args[0], &id));
        Require(napi_get_value_bool(env, args[1], &ok));
        Host().NetworkResult(id, ok, ReadText(env, args[2], 6 * 1024 * 1024));
        return Undefined(env);
    });
}
napi_value SenseResult(napi_env env, napi_callback_info info) {
    return Invoke(env, [&] {
        napi_value args[3];
        ReadArgs(env, info, 3, args);
        uint32_t id;
        bool ok;
        Require(napi_get_value_uint32(env, args[0], &id));
        Require(napi_get_value_bool(env, args[1], &ok));
        Host().SenseResult(id, ok, ReadText(env, args[2], 65536));
        return Undefined(env);
    });
}
napi_value AudioPlace(napi_env env, napi_callback_info info) {
    return Invoke(env, [&] {
        napi_value args[3];
        ReadArgs(env, info, 3, args);
        uint32_t id = 0;
        double seconds = 0;
        bool playing = false;
        Require(napi_get_value_uint32(env, args[0], &id));
        Require(napi_get_value_double(env, args[1], &seconds));
        Require(napi_get_value_bool(env, args[2], &playing));
        if (host) host->AudioPlace(id, seconds, playing);
        return Undefined(env);
    });
}
napi_value AudioEnded(napi_env env, napi_callback_info info) {
    return Invoke(env, [&] {
        napi_value args[1];
        ReadArgs(env, info, 1, args);
        uint32_t id = 0;
        Require(napi_get_value_uint32(env, args[0], &id));
        if (host) host->AudioEnded(id);
        return Undefined(env);
    });
}
napi_value EditorResult(napi_env env, napi_callback_info info) {
    return Invoke(env, [&] {
        napi_value args[3];
        ReadArgs(env, info, 3, args);
        uint32_t id;
        bool confirmed;
        Require(napi_get_value_uint32(env, args[0], &id));
        Require(napi_get_value_bool(env, args[1], &confirmed));
        Host().EditorResult(id, confirmed, ReadText(env, args[2], 65536));
        return Undefined(env);
    });
}

napi_value EditorEvent(napi_env env, napi_callback_info info) {
    return Invoke(env, [&] {
        napi_value args[3];
        ReadArgs(env, info, 3, args);
        uint32_t id;
        Require(napi_get_value_uint32(env, args[0], &id));
        Host().EditorEvent(id, ReadText(env, args[1]), ReadText(env, args[2], 65536));
        return Undefined(env);
    });
}

void Cleanup(void*) {
    if (!host) return;
    auto retired = std::move(host);
    try { retired->Close(); } catch (...) {}
}
napi_value Init(napi_env env, napi_value exports) {
    napi_property_descriptor descriptors[] = {
        { "open", nullptr, Open, nullptr, nullptr, nullptr, napi_default, nullptr },
        { "surface", nullptr, Surface, nullptr, nullptr, nullptr, napi_default, nullptr },
        { "viewport", nullptr, Viewport, nullptr, nullptr, nullptr, napi_default, nullptr },
        { "destroySurface", nullptr, DestroySurface, nullptr, nullptr, nullptr, napi_default, nullptr },
        { "active", nullptr, Active, nullptr, nullptr, nullptr, napi_default, nullptr },
        { "memoryPressure", nullptr, MemoryPressure, nullptr, nullptr, nullptr, napi_default, nullptr },
        { "cancelPointers", nullptr, CancelPointers, nullptr, nullptr, nullptr, napi_default, nullptr },
        { "pointer", nullptr, Pointer, nullptr, nullptr, nullptr, napi_default, nullptr },
        { "tick", nullptr, Tick, nullptr, nullptr, nullptr, napi_default, nullptr },
        { "readResult", nullptr, ReadResult, nullptr, nullptr, nullptr, napi_default, nullptr },
        { "editorResult", nullptr, EditorResult, nullptr, nullptr, nullptr, napi_default, nullptr },
        { "editorEvent", nullptr, EditorEvent, nullptr, nullptr, nullptr, napi_default, nullptr },
        { "networkResult", nullptr, NetworkResult, nullptr, nullptr, nullptr, napi_default, nullptr },
        { "senseResult", nullptr, SenseResult, nullptr, nullptr, nullptr, napi_default, nullptr },
        { "audioPlace", nullptr, AudioPlace, nullptr, nullptr, nullptr, napi_default, nullptr },
        { "audioEnded", nullptr, AudioEnded, nullptr, nullptr, nullptr, napi_default, nullptr },
        { "close", nullptr, Close, nullptr, nullptr, nullptr, napi_default, nullptr }
    };
    return Invoke(env, [&] {
        Require(napi_add_env_cleanup_hook(env, Cleanup, nullptr));
        Require(napi_define_properties(env, exports, sizeof(descriptors) / sizeof(descriptors[0]), descriptors));
        return exports;
    });
}
napi_module module = { 1, 0, nullptr, Init, "egret_runtime", nullptr, {nullptr} };
}
extern "C" __attribute__((constructor)) void RegisterEgretRuntime() {
    napi_module_register(&module);
}
