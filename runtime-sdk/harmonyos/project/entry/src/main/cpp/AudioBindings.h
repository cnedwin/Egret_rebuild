// SPDX-License-Identifier: Apache-2.0
#pragma once
#include <ark_runtime/jsvm.h>
#include <rawfile/raw_file_manager.h>
#include <ohaudio/native_audiostreambuilder.h>
#include <ohaudio/native_audiorenderer.h>
#include <atomic>
#include <chrono>
#include <condition_variable>
#include <deque>
#include <memory>
#include <mutex>
#include <string>
#include <thread>
#include <unordered_map>
#include <vector>
#include "egret_audio.h"

using HarmonyResources = std::unique_ptr<NativeResourceManager, decltype(&OH_ResourceManager_ReleaseNativeResourceManager)>;

class AudioBindings {
public:
    AudioBindings() = default;
    AudioBindings(const AudioBindings&) = delete;
    AudioBindings& operator=(const AudioBindings&) = delete;
    ~AudioBindings();
    void Install(JSVM_Env env, HarmonyResources resources);
    void Active(bool active);
    void Reset() noexcept;
    struct Sound { uint32_t first, count; double start; bool loop; float gain, pan; double rate; };
    uint32_t Play(std::string resource, uint32_t bytes, const Sound& sound);
    // Voices with a place and a speed. Those made since the last Begin are heard from the same frame, and loops wait for
    // one another's files. A sound that a script made has a name with a colon, and no size.
    uint32_t Voice(std::string name, uint32_t bytes, const Sound& sound);
    bool Begin();
    bool Fade(uint32_t id, float gain, float seconds);
    bool Rate(uint32_t id, double rate);
    bool Pan(uint32_t id, float pan);
    double Position(uint32_t id);
    bool Store(const std::string& name, const uint8_t* wav, size_t length);
    bool Forget(const std::string& name);
    bool Gain(uint32_t id, float gain);
    bool Stop(uint32_t id);
    bool Alive(uint32_t id);
    bool Master(float gain);
    bool Limiter(bool enabled, float threshold, float knee, float ratio, float attack, float release);
    EgretAudioStats Stats();
    std::string DrainMediaCommands();
    void MediaPlace(uint32_t id, double seconds, bool playing);
    void MediaEnded(uint32_t id);
private:
    using Clock = std::chrono::steady_clock;
    struct Job { uint32_t id, bytes; std::string resource; };
    // A player of the page tells its place now and then. Between, the place moves on at the rate.
    struct MediaVoice { float gain; double place, rate; bool playing; Clock::time_point since; };
    HarmonyResources resources_{nullptr, OH_ResourceManager_ReleaseNativeResourceManager};
    EgretAudioMixer* mixer_ = nullptr;
    std::atomic<bool> closing_{false}, foreground_{true};
    std::mutex mutex_;
    bool wake_ = false; // guarded by mutex_
    std::atomic<bool> blocked_{false};
    bool limiterEnabled_ = false; // guarded by mutex_
    float masterGain_ = 1.0f; // guarded by mutex_
    uint32_t nextMediaId_ = 0; // guarded by mutex_
    std::unordered_map<uint32_t, MediaVoice> mediaVoices_; // guarded by mutex_
    std::vector<std::string> mediaCommands_; // guarded by mutex_
    std::condition_variable changed_;
    std::deque<Job> jobs_;
    std::thread worker_;
    JSVM_CallbackStruct callbacks_[16]{};
    uint32_t OpenMedia(const std::string& resource, uint32_t bytes, const Sound& sound);
    uint32_t Attach(std::string name, uint32_t bytes, uint32_t id);
    void Wake();
    void SendVolume(uint32_t id, const MediaVoice& voice);
    static double PlaceOf(const MediaVoice& voice);
    void Work();
    bool Decode(const Job& job);
    static int32_t Write(OH_AudioRenderer*, void*, void*, int32_t);
    static int32_t Event(OH_AudioRenderer*, void*, OH_AudioStream_Event);
    static int32_t Interrupt(OH_AudioRenderer*, void*, OH_AudioInterrupt_ForceType, OH_AudioInterrupt_Hint);
    static int32_t Error(OH_AudioRenderer*, void*, OH_AudioStream_Result);
};
