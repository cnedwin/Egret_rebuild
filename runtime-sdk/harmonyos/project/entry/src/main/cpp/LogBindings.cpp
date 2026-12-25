// SPDX-License-Identifier: Apache-2.0
#include "LogBindings.h"
#include <hilog/log.h>
#include <string>

namespace {
constexpr unsigned Domain = 0xE677;
// The log cuts an entry at 4096 bytes. A part ends well before, and never inside a character.
constexpr size_t Longest = 3000;

LogLevel LevelOf(const std::string& name) {
    return name == "error" ? LOG_ERROR : name == "warn" ? LOG_WARN : name == "debug" ? LOG_DEBUG : LOG_INFO;
}

bool Read(JSVM_Env env, JSVM_Value value, std::string& text) {
    size_t length = 0;
    if (OH_JSVM_GetValueStringUtf8(env, value, nullptr, 0, &length) != JSVM_OK) return false;
    text.assign(length + 1, '\0');
    if (OH_JSVM_GetValueStringUtf8(env, value, text.data(), text.size(), &length) != JSVM_OK) return false;
    text.resize(length);
    return true;
}

// What cannot be written is left out: a log stops no game.
JSVM_Value JSVM_CDECL FromScript(JSVM_Env env, JSVM_CallbackInfo info) noexcept {
    try {
        JSVM_Value args[2];
        size_t count = 2;
        std::string level, text;
        if (OH_JSVM_GetCbInfo(env, info, &count, args, nullptr, nullptr) != JSVM_OK || count != 2 ||
            !Read(env, args[0], level) || !Read(env, args[1], text)) return nullptr;
        LogBindings::Write(level, text);
    } catch (...) {}
    return nullptr;
}
}

void LogBindings::Write(const std::string& level, const std::string& text) {
    for (size_t from = 0; from < text.size();) {
        const size_t line = text.find('\n', from);
        size_t end = line == std::string::npos ? text.size() : line;
        if (end - from > Longest) {
            end = from + Longest;
            while ((uint8_t(text[end]) & 0xc0) == 0x80) --end;
        }
        if (end > from) OH_LOG_Print(LOG_APP, LevelOf(level), Domain, "EgretGame", "%{public}s", text.substr(from, end - from).c_str());
        from = end + (end == line);
    }
}

void LogBindings::Install(JSVM_Env env) {
    callback_ = {FromScript, nullptr};
    JSVM_Value function, global;
    if (OH_JSVM_CreateFunction(env, "EgretHarmonyLog", JSVM_AUTO_LENGTH, &callback_, &function) == JSVM_OK &&
        OH_JSVM_GetGlobal(env, &global) == JSVM_OK) OH_JSVM_SetNamedProperty(env, global, "EgretHarmonyLog", function);
}
