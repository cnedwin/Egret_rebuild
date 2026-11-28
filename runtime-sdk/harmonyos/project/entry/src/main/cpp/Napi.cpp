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
std::string ReadText(napi_env env, napi_value value) {
    size_t length = 0;
    Require(napi_get_value_string_utf8(env, value, nullptr, 0, &length));
    if (length > 64) throw std::runtime_error("Harmony argument too long");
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
        napi_value args[1];
        ReadArgs(env, info, 1, args);
        if (host) throw std::runtime_error("Harmony game already active");
        size_t length = 0, offset = 0;
        napi_typedarray_type type;
        void* data = nullptr;
        napi_value buffer;
        Require(napi_get_typedarray_info(env, args[0], &type, &length, &data, &buffer, &offset));
        if (type != napi_uint8_array) throw std::runtime_error("Harmony expects packaged UTF-8 bytes");
        auto candidate = std::make_unique<RuntimeHost>();
        candidate->Open(static_cast<const uint8_t*>(data), length);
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
        uint32_t width = 0, height = 0;
        const bool ready = Host().Tick(width, height);
        napi_value result, value;
        Require(napi_create_object(env, &result));
        Require(napi_get_boolean(env, ready, &value));
        Require(napi_set_named_property(env, result, "ready", value));
        Require(napi_create_uint32(env, width, &value));
        Require(napi_set_named_property(env, result, "width", value));
        Require(napi_create_uint32(env, height, &value));
        Require(napi_set_named_property(env, result, "height", value));
        return result;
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
void Cleanup(void*) {
    if (!host) return;
    auto retired = std::move(host);
    try { retired->Close(); } catch (...) {}
}
napi_value Init(napi_env env, napi_value exports) {
    napi_property_descriptor descriptors[] = {
        { "open", nullptr, Open, nullptr, nullptr, nullptr, napi_default, nullptr },
        { "surface", nullptr, Surface, nullptr, nullptr, nullptr, napi_default, nullptr },
        { "destroySurface", nullptr, DestroySurface, nullptr, nullptr, nullptr, napi_default, nullptr },
        { "active", nullptr, Active, nullptr, nullptr, nullptr, napi_default, nullptr },
        { "cancelPointers", nullptr, CancelPointers, nullptr, nullptr, nullptr, napi_default, nullptr },
        { "pointer", nullptr, Pointer, nullptr, nullptr, nullptr, napi_default, nullptr },
        { "tick", nullptr, Tick, nullptr, nullptr, nullptr, napi_default, nullptr },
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
