// SPDX-License-Identifier: Apache-2.0
#pragma once
#include <ark_runtime/jsvm.h>
#include "egret_runtime.h"

/** The custom 2D shaders of the game, which its script registers and asks for, and the host builds in each new context. */
class ShaderBindings {
public:
    ShaderBindings() = default;
    ShaderBindings(const ShaderBindings&) = delete;
    ShaderBindings& operator=(const ShaderBindings&) = delete;
    ~ShaderBindings();
    void Install(JSVM_Env env);
    void Reset() noexcept;
    /** Null until the game has a shader. */
    const EgretShaders* List() const { return list_; }
    const EgretShaders* Create();
private:
    const EgretShaders* list_ = nullptr;
    // JSVM retains callback descriptors. They live at least as long as the VM.
    JSVM_CallbackStruct callbacks_[4]{};
};
