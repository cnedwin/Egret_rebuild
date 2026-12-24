// SPDX-License-Identifier: Apache-2.0
#include "ShaderBindings.h"
#include <stdexcept>
#include <string>

namespace {
constexpr size_t MAX_DESCRIPTION_BYTES = 1024 * 1024;

void Check(JSVM_Status status) {
    if (status != JSVM_OK) throw std::runtime_error("Invalid Harmony shader call");
}
std::string Text(JSVM_Env env, JSVM_Value value) {
    size_t length = 0;
    Check(OH_JSVM_GetValueStringUtf8(env, value, nullptr, 0, &length));
    if (length > MAX_DESCRIPTION_BYTES) throw std::runtime_error("Harmony shader exceeds its limit");
    std::string text(length + 1, '\0');
    Check(OH_JSVM_GetValueStringUtf8(env, value, text.data(), text.size(), &length));
    text.resize(length);
    return text;
}
enum class Action { Register, State, Log, Release };
template <Action action>
JSVM_Value JSVM_CDECL ShaderCall(JSVM_Env env, JSVM_CallbackInfo info) noexcept {
    try {
        JSVM_Value args[2], result = nullptr;
        size_t count = 2;
        void* data = nullptr;
        Check(OH_JSVM_GetCbInfo(env, info, &count, args, nullptr, &data));
        if (!data || count < (action == Action::Register || action == Action::State ? 2u : 1u))
            throw std::runtime_error("Invalid Harmony shader arguments");
        auto& shaders = *static_cast<ShaderBindings*>(data);
        uint32_t number = 0;
        Check(OH_JSVM_GetValueUint32(env, args[0], &number));
        if constexpr (action == Action::Register) {
            const auto text = Text(env, args[1]);
            const auto* list = shaders.Create();
            Check(OH_JSVM_GetBoolean(env, list && egret_shaders_register(list, number,
                reinterpret_cast<const uint8_t*>(text.data()), text.size()) == 1, &result));
        } else if constexpr (action == Action::State) {
            uint32_t blend = 0;
            Check(OH_JSVM_GetValueUint32(env, args[1], &blend));
            Check(OH_JSVM_CreateUint32(env, shaders.List() ? egret_shaders_state(shaders.List(), number, blend) : 2, &result));
        } else if constexpr (action == Action::Log) {
            std::string log(shaders.List() ? egret_shaders_log(shaders.List(), number, nullptr, 0) : 0, '\0');
            if (!log.empty()) egret_shaders_log(shaders.List(), number, reinterpret_cast<uint8_t*>(log.data()), log.size());
            Check(OH_JSVM_CreateStringUtf8(env, log.data(), log.size(), &result));
        } else {
            if (shaders.List()) egret_shaders_release(shaders.List(), number);
            Check(OH_JSVM_GetBoolean(env, true, &result));
        }
        return result;
    } catch (const std::exception& error) {
        OH_JSVM_ThrowError(env, nullptr, error.what());
    } catch (...) { OH_JSVM_ThrowError(env, nullptr, "Unexpected Harmony shader failure"); }
    return nullptr;
}
}

ShaderBindings::~ShaderBindings() { Reset(); }
void ShaderBindings::Reset() noexcept {
    // A renderer that still has a share of the list keeps it.
    if (list_) egret_shaders_destroy(list_);
    list_ = nullptr;
}
const EgretShaders* ShaderBindings::Create() {
    if (!list_) list_ = egret_shaders_create();
    return list_;
}
void ShaderBindings::Install(JSVM_Env env) {
    callbacks_[0] = { ShaderCall<Action::Register>, this };
    callbacks_[1] = { ShaderCall<Action::State>, this };
    callbacks_[2] = { ShaderCall<Action::Log>, this };
    callbacks_[3] = { ShaderCall<Action::Release>, this };
    const char* names[] = { "register", "state", "log", "release" };
    JSVM_Value object, version, global;
    Check(OH_JSVM_CreateObject(env, &object));
    for (size_t i = 0; i < 4; i++) {
        JSVM_Value function;
        Check(OH_JSVM_CreateFunction(env, names[i], JSVM_AUTO_LENGTH, &callbacks_[i], &function));
        Check(OH_JSVM_SetNamedProperty(env, object, names[i], function));
    }
    Check(OH_JSVM_CreateUint32(env, egret_renderer_project_shader_version(), &version));
    Check(OH_JSVM_SetNamedProperty(env, object, "version", version));
    Check(OH_JSVM_GetGlobal(env, &global));
    Check(OH_JSVM_SetNamedProperty(env, global, "EgretHarmonyShaders", object));
}
