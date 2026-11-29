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
// 0 = decode required; 1 = attached; 2 = no longer live or invalid range.
uint32_t egret_audio_cached(const EgretAudioMixer*, uint32_t, const uint8_t*, size_t);
bool egret_audio_load(const EgretAudioMixer*, uint32_t, const uint8_t*, size_t, const uint8_t*, size_t);
bool egret_audio_alive(const EgretAudioMixer*, uint32_t);
bool egret_audio_stop(const EgretAudioMixer*, uint32_t);
bool egret_audio_gain(const EgretAudioMixer*, uint32_t, float);
bool egret_audio_master(const EgretAudioMixer*, float);
void egret_audio_active(const EgretAudioMixer*, bool);
void egret_audio_clear(const EgretAudioMixer*);
void egret_audio_render(const EgretAudioMixer*, int16_t*, size_t samples);
void egret_audio_stats(const EgretAudioMixer*, EgretAudioStats*);
#ifdef __cplusplus
}
#endif
