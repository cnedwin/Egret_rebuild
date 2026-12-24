// SPDX-License-Identifier: Apache-2.0
#pragma once
#include <ark_runtime/jsvm.h>

/**
 * Writes what the script of a game says in its console to the log of the system, under the tag EgretGame. The console of a
 * bare JSVM prints nowhere, so an error that a game survives, such as a label that cannot be drawn, would not be seen.
 */
class LogBindings {
public:
    void Install(JSVM_Env env);
private:
    // JSVM keeps the descriptor for the lifetime of its environment.
    JSVM_CallbackStruct callback_{};
};
