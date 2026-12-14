// SPDX-License-Identifier: Apache-2.0
#include "app/ThermalPacing.h"
#include <assert.h>
#include <stdio.h>

static void targets(void) {
    const uint32_t rates[] = {30, 60, 90, 120};
    const uint32_t warm[] = {30, 30, 60, 60};
    for (unsigned i = 0; i < 4; ++i) {
        EgretThermalPacing state = {0};
        assert(EgretThermalRate(&state, rates[i]) == rates[i]);
        EgretThermalUpdate(&state, 1, 0);
        assert(EgretThermalRate(&state, rates[i]) == rates[i]);
        EgretThermalUpdate(&state, 2, 1);
        assert(EgretThermalRate(&state, rates[i]) == warm[i]);
        EgretThermalUpdate(&state, 3, 2);
        assert(EgretThermalRate(&state, rates[i]) == 30);
        EgretThermalUpdate(&state, 1, 3);
        EgretThermalUpdate(&state, 1, 17.999);
        assert(state.pressure == 3);
        EgretThermalUpdate(&state, 1, 18);
        assert(state.pressure == 2 && EgretThermalRate(&state, rates[i]) == warm[i]);
        EgretThermalUpdate(&state, 1, 32.999);
        assert(state.pressure == 2);
        EgretThermalUpdate(&state, 1, 33);
        assert(state.pressure == 1 && EgretThermalRate(&state, rates[i]) == rates[i]);
    }
}

static void interruptedCooldown(void) {
    EgretThermalPacing state = {0};
    EgretThermalUpdate(&state, 3, 0);
    EgretThermalUpdate(&state, 1, 1);
    EgretThermalUpdate(&state, 2, 14);
    EgretThermalUpdate(&state, 1, 16);
    assert(state.pressure == 3); // An unstable sample restarts the whole interval.
    EgretThermalUpdate(&state, 1, 30);
    EgretThermalUpdate(&state, 1, 29);
    EgretThermalUpdate(&state, 1, 31);
    assert(state.pressure == 3); // Rollback invalidates even an otherwise plausible deadline.
    EgretThermalUpdate(&state, 0, 32);
    EgretThermalUpdate(&state, 1, 200);
    EgretThermalUpdate(&state, 1, 214);
    assert(state.pressure == 3); // Suspension or an unknown reading cannot buy recovery.
    EgretThermalUpdate(&state, 1, 400);
    assert(state.pressure == 2); // One step even after a long delay.
    EgretThermalUpdate(&state, 3, 401);
    assert(state.pressure == 3);
    EgretThermalUpdate(&state, 2, 402);
    EgretThermalUpdate(&state, 2, 417);
    EgretThermalUpdate(&state, 2, 500);
    assert(state.pressure == 2);
}

int main(void) {
    targets();
    interruptedCooldown();
    puts("iOS thermal pacing checks passed.");
    return 0;
}
