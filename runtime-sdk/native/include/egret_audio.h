// SPDX-License-Identifier: Apache-2.0
#pragma once
#include <stdbool.h>
#include <stdint.h>
#include <stddef.h>
#ifdef __cplusplus
extern "C" {
#endif
typedef struct EgretAudioMixer EgretAudioMixer;
typedef struct {
    uint64_t frames, audible;
    uint32_t left_peak, right_peak, voices, ready, cache_bytes;
} EgretAudioStats;
EgretAudioMixer* egret_audio_create(void);
void egret_audio_destroy(EgretAudioMixer*);
uint32_t egret_audio_reserve(const EgretAudioMixer*, uint32_t first, uint32_t count, bool loop, float gain, float pan);
// Android can stage a clip without advancing it until the project accepts the asynchronous result.
#ifdef __ANDROID__
uint32_t egret_audio_reserve_deferred(const EgretAudioMixer*, uint32_t first, uint32_t count, bool loop, float gain, float pan);
bool egret_audio_start(const EgretAudioMixer*, uint32_t);
#endif
// 0 = decode required; 1 = attached; 2 = no longer live or invalid range.
uint32_t egret_audio_cached(const EgretAudioMixer*, uint32_t, const uint8_t*, size_t);
bool egret_audio_load(const EgretAudioMixer*, uint32_t, const uint8_t*, size_t, const uint8_t*, size_t);
bool egret_audio_alive(const EgretAudioMixer*, uint32_t);
bool egret_audio_stop(const EgretAudioMixer*, uint32_t);
bool egret_audio_gain(const EgretAudioMixer*, uint32_t, float);
bool egret_audio_master(const EgretAudioMixer*, float);
uint32_t egret_audio_limiter_version(void);
bool egret_audio_configure_limiter(const EgretAudioMixer*,bool enabled,float threshold,float knee,float ratio,float attack,float release);
void egret_audio_active(const EgretAudioMixer*, bool);
void egret_audio_clear(const EgretAudioMixer*);
typedef enum {
    EGRET_AUDIO_OUTPUT_MISSING = 0,
    EGRET_AUDIO_OUTPUT_READY = 1,
    EGRET_AUDIO_OUTPUT_INTERRUPTED = 2,
    EGRET_AUDIO_OUTPUT_TERMINAL = 3
} EgretAudioOutputState;
// Tokens are never reused. Callbacks must pass the token, not a host pointer.
uintptr_t egret_audio_output_open(const EgretAudioMixer*);
uint32_t egret_audio_output_state(uintptr_t);
void egret_audio_output_notify(uintptr_t, uint32_t);
void egret_audio_output_retire(uintptr_t);
void egret_audio_output_render(uintptr_t, int16_t*, size_t samples);
void egret_audio_stats(const EgretAudioMixer*, EgretAudioStats*);
#ifdef __cplusplus
}
#endif
