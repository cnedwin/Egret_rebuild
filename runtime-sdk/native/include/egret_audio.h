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
// Version 1 of voices with a speed and a place. One is heard once its clip is there and egret_audio_begin was called.
// Those made since the last call begin on the same frame, and loops among them wait for one another's clips. Names of
// stored sounds hold a colon, which no path has.
uint32_t egret_audio_voice_version(void);
uint32_t egret_audio_voice(const EgretAudioMixer*, uint32_t first, uint32_t count, double start_seconds, bool loop, float gain, float pan, double speed, bool ready);
bool egret_audio_begin(const EgretAudioMixer*);
// Voice 0 is the whole mix.
bool egret_audio_fade(const EgretAudioMixer*, uint32_t, float gain, float seconds);
bool egret_audio_speed(const EgretAudioMixer*, uint32_t, double);
bool egret_audio_pan(const EgretAudioMixer*, uint32_t, float);
// Seconds into the range, or less than 0 for a voice that has ended.
double egret_audio_position(const EgretAudioMixer*, uint32_t);
bool egret_audio_store(const EgretAudioMixer*, const uint8_t* name, size_t, const uint8_t* wav, size_t);
bool egret_audio_forget(const EgretAudioMixer*, const uint8_t* name, size_t);
// iOS decodes a long file as it goes. A stream is opened for a voice that has no sound yet, with the rate, channels and
// frames of the whole file and how many frames ahead are held. The answer is the frame of the voice's range that is given
// first, or -1. Frames follow in order, round the range for a loop.
#ifdef __APPLE__
int64_t egret_audio_stream(const EgretAudioMixer*, uint32_t, uint32_t rate, uint32_t channels, uint32_t frames, uint32_t room);
// How many frames may be given now, or -1 for a voice that has ended.
int64_t egret_audio_stream_room(const EgretAudioMixer*, uint32_t);
bool egret_audio_stream_feed(const EgretAudioMixer*, uint32_t, const int16_t*, size_t samples);
#endif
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
