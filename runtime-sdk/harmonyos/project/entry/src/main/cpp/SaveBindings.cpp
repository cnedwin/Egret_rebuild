// SPDX-License-Identifier: Apache-2.0
#include "SaveBindings.h"
#include <stdexcept>

namespace {
void Check(JSVM_Status status) {
    if (status != JSVM_OK) throw std::runtime_error("Invalid Harmony save call");
}
const uint8_t* Bytes(const std::string& value) {
    return reinterpret_cast<const uint8_t*>(value.data());
}
std::string Text(JSVM_Env env, JSVM_Value value, size_t limit) {
    size_t length = 0;
    Check(OH_JSVM_GetValueStringUtf8(env, value, nullptr, 0, &length));
    if (length > limit) throw std::runtime_error("Harmony save exceeds UTF-8 limit");
    std::string text(length + 1, '\0');
    size_t copied = 0;
    Check(OH_JSVM_GetValueStringUtf8(env, value, text.data(), text.size(), &copied));
    if (copied != length) throw std::runtime_error("Incomplete Harmony save text");
    text.resize(length);
    return text;
}
struct ReadResult {
    JSVM_Env env;
    JSVM_Value value = nullptr;
};
int32_t Collect(void* raw, const uint8_t* data, size_t size) {
    auto& result = *static_cast<ReadResult*>(raw);
    return OH_JSVM_CreateStringUtf8(result.env, size ? reinterpret_cast<const char*>(data) : "",
                                    size, &result.value) == JSVM_OK ? 0 : 1;
}
enum class Action { Read, Write, Remove };
template <Action action>
JSVM_Value JSVM_CDECL SaveCall(JSVM_Env env, JSVM_CallbackInfo info) noexcept {
    try {
        JSVM_Value args[2];
        size_t count = 2;
        void* data = nullptr;
        Check(OH_JSVM_GetCbInfo(env, info, &count, args, nullptr, &data));
        if (!data || count != (action == Action::Write ? 2u : 1u))
            throw std::runtime_error("Invalid Harmony save arguments");
        auto* store = static_cast<SaveBindings*>(data)->Store();
        const auto key = Text(env, args[0], 768);
        if constexpr (action == Action::Read) {
            ReadResult result{env};
            const auto status = egret_save_read(store, Bytes(key), key.size(), Collect, &result);
            if (!status) return result.value;
            if (status != 1) throw std::runtime_error("Harmony save read failed");
            Check(OH_JSVM_GetNull(env, &result.value));
            return result.value;
        } else {
            int32_t status;
            if constexpr (action == Action::Write) {
                const auto value = Text(env, args[1], 1024 * 1024);
                status = egret_save_write(store, Bytes(key), key.size(), Bytes(value), value.size());
            } else status = egret_save_remove(store, Bytes(key), key.size());
            JSVM_Value result = nullptr;
            Check(OH_JSVM_GetBoolean(env, status == 0, &result));
            return result;
        }
    } catch (const std::exception& error) {
        OH_JSVM_ThrowError(env, nullptr, error.what());
    } catch (...) { OH_JSVM_ThrowError(env, nullptr, "Unexpected Harmony save failure"); }
    return nullptr;
}
}

SaveBindings::~SaveBindings() { Reset(); }
void SaveBindings::Reset() noexcept {
    if (store_) egret_save_destroy(store_);
    store_ = nullptr;
}

EgretSaveStore* SaveBindings::Store() {
    // A game that does not request persistence performs no filesystem I/O at launch.
    if (!store_) store_ = egret_save_open(Bytes(directory_), directory_.size());
    if (!store_) throw std::runtime_error("Cannot open private Harmony save store");
    return store_;
}
void SaveBindings::Install(JSVM_Env env, const std::string& filesDirectory) {
    directory_ = filesDirectory;
    callbacks_[0] = { SaveCall<Action::Read>, this };
    callbacks_[1] = { SaveCall<Action::Write>, this };
    callbacks_[2] = { SaveCall<Action::Remove>, this };
    const char* names[] = { "read", "write", "remove" };
    JSVM_Value object, global;
    Check(OH_JSVM_CreateObject(env, &object));
    for (size_t i = 0; i < 3; i++) {
        JSVM_Value function;
        Check(OH_JSVM_CreateFunction(env, names[i], JSVM_AUTO_LENGTH, &callbacks_[i], &function));
        Check(OH_JSVM_SetNamedProperty(env, object, names[i], function));
    }
    Check(OH_JSVM_GetGlobal(env, &global));
    Check(OH_JSVM_SetNamedProperty(env, global, "EgretHarmonySave", object));
}
