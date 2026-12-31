// SPDX-License-Identifier: Apache-2.0
// In-process DXR bridge for the Rust desktop host. Single owner, serial calls, no retained caller pointers.
#pragma once
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

// Zero selects DXGI high-performance order. A nonzero LUID requires that exact local hardware adapter.
// info[4] = LUID, dedicated capacity in bytes, process LOCAL usage (UINT64_MAX if unavailable), ticks/second.
// Return codes: 0 success, 1 runtime error, 2 unsupported, 3 invalid. Diagnostics are NUL-terminated ASCII.
int32_t egret_live_probe(uint64_t requested_luid, uint64_t* info, char* error, uint32_t error_cap);

// positions[9 * triangles] and albedo[3 * triangles] describe the same static, double-sided opaque snapshot.
// On success the caller owns *out and must eventually pass it to egret_live_destroy.
int32_t egret_live_create(const float* positions, const float* albedo, uint32_t triangles,
                          uint32_t width, uint32_t height, uint64_t requested_luid,
                          void** out, uint64_t* info, char* error, uint32_t error_cap);

// Six float4s: eye/level, forward/tan(fovY/2), right/aspect, up/reach, toSun/angularRadius,
// reflectionEnabled/shadowSamples/rejectBacklit/packedSize. Set rejectBacklit to 1 only if raster lighting
// rejects backfacing sunlight. packedSize is 0 for the initial dimensions or width + 1024 * height within them.
// Keep rgba_bytes at initial capacity. Only the first width*height*4 bytes change, tightly packed, top row
// first, RGB mirror and A sunlight. Changing the extent never rebuilds the scene or its acceleration structures.
// gpu_ms times dispatch only, excluding readback, or returns -1 when timestamps are unavailable.
int32_t egret_live_frame(void* ctx, const float* params24, uint8_t* rgba, uint32_t rgba_bytes,
                         double* gpu_ms, char* error, uint32_t error_cap);
void egret_live_destroy(void* ctx);

#ifdef __cplusplus
}
#endif
