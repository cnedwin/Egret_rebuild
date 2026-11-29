// SPDX-License-Identifier: Apache-2.0
#pragma once
#include <ark_runtime/jsvm.h>

class RasterBindings {
public:
    void Install(JSVM_Env env);
private:
    // JSVM stores these descriptors for the lifetime of its environment.
    JSVM_CallbackStruct callbacks_[4]{};
};
