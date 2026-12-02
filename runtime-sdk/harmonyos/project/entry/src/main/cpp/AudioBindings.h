// SPDX-License-Identifier: Apache-2.0
#pragma once
#include <ark_runtime/jsvm.h>
#include <rawfile/raw_file_manager.h>
#include <ohaudio/native_audiostreambuilder.h>
#include <ohaudio/native_audiorenderer.h>
#include <atomic>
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
    uint32_t Play(std::string resource, uint32_t bytes, uint32_t first, uint32_t count, bool loop, float gain, float pan);
    bool Gain(uint32_t id, float gain);
    bool Stop(uint32_t id);
    bool Alive(uint32_t id);
    bool Master(float gain);
    bool Limiter(bool enabled, float threshold, float knee, float ratio, float attack, float release);
    EgretAudioStats Stats();
    std::string DrainMediaCommands();
    void MediaEnded(uint32_t id);
private:
    struct Job { uint32_t id, bytes; std::string resource; };
    struct MediaVoice { uint32_t id, bytes; std::string resource; bool loop; float gain; };
    HarmonyResources resources_{nullptr, OH_ResourceManager_ReleaseNativeResourceManager};
    EgretAudioMixer* mixer_ = nullptr;
    std::atomic<bool> closing_{false}, foreground_{true};
    std::mutex mutex_;
    bool retiring_ = false; // guarded by mutex_
    bool limiterEnabled_ = false; // guarded by mutex_
    float masterGain_ = 1.0f; // guarded by mutex_
    uint32_t nextMediaId_ = 0; // guarded by mutex_
    std::unordered_map<uint32_t, MediaVoice> mediaVoices_; // guarded by mutex_
    std::vector<std::string> mediaCommands_; // guarded by mutex_
    std::condition_variable changed_;
    std::deque<Job> jobs_;
    std::thread worker_;
    JSVM_CallbackStruct callbacks_[7]{};
    void Work();
    bool Decode(const Job& job);
    static int32_t Write(OH_AudioRenderer*, void*, void*, int32_t);
    static int32_t Event(OH_AudioRenderer*, void*, OH_AudioStream_Event);
    static int32_t Interrupt(OH_AudioRenderer*, void*, OH_AudioInterrupt_ForceType, OH_AudioInterrupt_Hint);
    static int32_t Error(OH_AudioRenderer*, void*, OH_AudioStream_Result);
};
