// SPDX-License-Identifier: Apache-2.0
#ifndef EGRET_THERMAL_PACING_H
#define EGRET_THERMAL_PACING_H

#include <stdint.h>

// worldFrameStatusV1 uses 0 for unknown, 1 for nominal, 2 for elevated and
// 3 for severe pressure. Only the effective pressure reaches the scene.
typedef struct {
    uint32_t observed, pressure;
    double stableSince, last;
} EgretThermalPacing;

static inline void EgretThermalUpdate(EgretThermalPacing *state, uint32_t observed, double now) {
    if (observed != state->observed || now < state->last) state->stableSince = now;
    state->last = now;
    state->observed = observed;
    if (observed == 0) {
        // Forget the recovery interval on suspension and retain any active limit.
        if (state->pressure < 2) state->pressure = 0;
    } else if (observed >= state->pressure) {
        state->pressure = observed;
    } else if (now - state->stableSince >= 15.0) {
        // Each step needs its own stable foreground interval in monotonic seconds.
        --state->pressure;
        state->stableSince = now;
    }
}

static inline uint32_t EgretThermalRate(const EgretThermalPacing *state, uint32_t requested) {
    if (state->pressure < 2) return requested;
    return state->pressure == 2 && requested > 60 ? 60 : 30;
}

#endif
