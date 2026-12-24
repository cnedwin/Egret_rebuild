/* SPDX-License-Identifier: Apache-2.0 */
#ifndef EGRET_TEXTURE_BUDGET_H
#define EGRET_TEXTURE_BUDGET_H
#include <stdint.h>

/*
 * How much of pictures a phone keeps on its graphics card between frames: a thirty-second part of its memory, in steps of
 * 16 MiB, and at least the 64 MiB of the players before. One frame may need as much as the limit. PlayerMemory.java has the
 * same rule. The scripts of a game decide which pictures these are.
 */
#define EGRET_TEXTURE_LIMIT (256u << 20)

static inline uint32_t egret_texture_budget(uint64_t memory_bytes) {
    const uint64_t step = 16u << 20, part = memory_bytes / 32 / step * step;
    return part < 4 * step ? 4u * (uint32_t)step : part > EGRET_TEXTURE_LIMIT ? EGRET_TEXTURE_LIMIT : (uint32_t)part;
}
#endif
