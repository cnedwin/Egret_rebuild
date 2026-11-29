// SPDX-License-Identifier: Apache-2.0
#pragma once
#include <ark_runtime/jsvm.h>
#include <string>
#include "egret_save.h"

class SaveBindings {
public:
    SaveBindings() = default;
    SaveBindings(const SaveBindings&) = delete;
    SaveBindings& operator=(const SaveBindings&) = delete;
    ~SaveBindings();
    void Install(JSVM_Env env, const std::string& filesDirectory);
    void Reset() noexcept;
    EgretSaveStore* Store();
private:
    EgretSaveStore* store_ = nullptr;
    std::string directory_;
    // JSVM retains callback descriptors. They live at least as long as the VM.
    JSVM_CallbackStruct callbacks_[3]{};
};
