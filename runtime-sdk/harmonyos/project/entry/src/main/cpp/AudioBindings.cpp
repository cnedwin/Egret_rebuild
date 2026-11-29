// SPDX-License-Identifier: Apache-2.0
#include "AudioBindings.h"
#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstring>
#include <stdexcept>
#include <vector>

namespace {
constexpr uint32_t MAX_BYTES = 16 * 1024 * 1024;
constexpr uint32_t PART_BYTES = 64 * 1024;
constexpr size_t MAX_VOICES = 24;
void Check(JSVM_Status status) {
    if (status != JSVM_OK) throw std::runtime_error("Invalid Harmony audio call");
}
bool ResourceName(const std::string& name) {
    return name.size() == 75 && name.compare(0, 6, "asset-") == 0 &&
        name.compare(70, 5, ".data") == 0 &&
        std::all_of(name.begin() + 6, name.begin() + 70, [](char c) {
            return (c >= 'a' && c <= 'f') || (c >= '0' && c <= '9');
        });
}
std::string Text(JSVM_Env env, JSVM_Value value) {
    size_t length = 0;
    Check(OH_JSVM_GetValueStringUtf8(env, value, nullptr, 0, &length));
    if (length > 75) return {};
    std::string name(length + 1, '\0');
    size_t copied = 0;
    Check(OH_JSVM_GetValueStringUtf8(env, value, name.data(), name.size(), &copied));
    if (length != copied) return {};
    name.resize(length);
    return name;
}
double Number(JSVM_Env env, JSVM_Value value) {
    double number;
    Check(OH_JSVM_GetValueDouble(env, value, &number));
    return number;
}
uint32_t Integer(JSVM_Env env, JSVM_Value value) {
    const auto number = Number(env, value);
    if (!std::isfinite(number) || number < 0 || number > INT32_MAX || std::floor(number) != number)
        throw std::runtime_error("Invalid Harmony audio sample range or voice id");
    return static_cast<uint32_t>(number);
}
float Scalar(JSVM_Env env, JSVM_Value value, double lower) {
    const auto number = Number(env, value);
    if (!std::isfinite(number) || number < lower || number > 1)
        throw std::runtime_error("Invalid Harmony audio gain or pan");
    return static_cast<float>(number);
}
JSVM_Value Bool(JSVM_Env env, bool sound) {
    JSVM_Value value;
    Check(OH_JSVM_GetBoolean(env, sound, &value));
    return value;
}
JSVM_Value Uint(JSVM_Env env, uint32_t number) {
    JSVM_Value value;
    Check(OH_JSVM_CreateUint32(env, number, &value));
    return value;
}
enum class Action { Play, Gain, Stop, Alive, Master, Stats };
template <Action action>
JSVM_Value JSVM_CDECL AudioCall(JSVM_Env env, JSVM_CallbackInfo info) noexcept {
    try {
        JSVM_Value args[7];
        size_t count = 7;
        void* data = nullptr;
        Check(OH_JSVM_GetCbInfo(env, info, &count, args, nullptr, &data));
        constexpr size_t expected = action == Action::Play ? 7 : action == Action::Gain ? 2 : action == Action::Stats ? 0 : 1;
        if (!data || count != expected) throw std::runtime_error("Invalid Harmony audio arguments");
        auto& audio = *static_cast<AudioBindings*>(data);
        if constexpr (action == Action::Play) {
            bool loop;
            Check(OH_JSVM_GetValueBool(env, args[4], &loop));
            return Uint(env, audio.Play(Text(env, args[0]), Integer(env, args[1]), Integer(env, args[2]),
                Integer(env, args[3]), loop, Scalar(env, args[5], 0), Scalar(env, args[6], -1)));
        } else if constexpr (action == Action::Gain) return Bool(env, audio.Gain(Integer(env, args[0]), Scalar(env, args[1], 0)));
        else if constexpr (action == Action::Stop) return Bool(env, audio.Stop(Integer(env, args[0])));
        else if constexpr (action == Action::Alive) return Bool(env, audio.Alive(Integer(env, args[0])));
        else if constexpr (action == Action::Master) return Bool(env, audio.Master(Scalar(env, args[0], 0)));
        else {
            const EgretAudioStats stats = audio.Stats();
            JSVM_Value object;
            Check(OH_JSVM_CreateObject(env, &object));
            auto add = [&](const char* name, double number) {
                JSVM_Value value;
                Check(OH_JSVM_CreateDouble(env, number, &value));
                Check(OH_JSVM_SetNamedProperty(env, object, name, value));
            };
            add("frames", stats.frames); add("audible", stats.audible);
            add("leftPeak", stats.left_peak); add("rightPeak", stats.right_peak);
            add("voices", stats.voices); add("ready", stats.ready); add("cacheBytes", stats.cache_bytes);
            return object;
        }
    } catch (...) {
        // Invalid values fail locally, matching the portable voice-id/boolean contract.
        JSVM_Value failed = nullptr;
        if constexpr (action == Action::Play) OH_JSVM_CreateUint32(env, 0, &failed);
        else OH_JSVM_GetBoolean(env, false, &failed);
        return failed;
    }
}
}

AudioBindings::~AudioBindings() { Reset(); }

void AudioBindings::Install(JSVM_Env env, HarmonyResources resources) {
    resources_ = std::move(resources);
    if (!resources_) return;
    mixer_ = egret_audio_create();
    if (!mixer_) return;
    callbacks_[0] = { AudioCall<Action::Play>, this };
    callbacks_[1] = { AudioCall<Action::Gain>, this };
    callbacks_[2] = { AudioCall<Action::Stop>, this };
    callbacks_[3] = { AudioCall<Action::Alive>, this };
    callbacks_[4] = { AudioCall<Action::Master>, this };
    callbacks_[5] = { AudioCall<Action::Stats>, this };
    const char* names[] = {"play","gain","stop","alive","master","stats"};
    JSVM_Value object, global;
    Check(OH_JSVM_CreateObject(env, &object));
    for (size_t i = 0; i < 6; ++i) {
        JSVM_Value function;
        Check(OH_JSVM_CreateFunction(env, names[i], JSVM_AUTO_LENGTH, &callbacks_[i], &function));
        Check(OH_JSVM_SetNamedProperty(env, object, names[i], function));
    }
    Check(OH_JSVM_GetGlobal(env, &global));
    Check(OH_JSVM_SetNamedProperty(env, global, "EgretHarmonyAudio", object));
}

uint32_t AudioBindings::Play(std::string resource, uint32_t bytes, uint32_t first, uint32_t count, bool loop, float gain, float pan) {
    if (!mixer_ || !ResourceName(resource) || !bytes || bytes > MAX_BYTES || closing_) return 0;
    const uint32_t id = egret_audio_reserve(mixer_,first,count,loop,gain,pan);
    if (!id) return 0;
    try {
        std::lock_guard<std::mutex> lock(mutex_);
        // Canceled requests cannot consume the bounded worker queue.
        jobs_.erase(std::remove_if(jobs_.begin(),jobs_.end(),[&](const Job& job) { return !Alive(job.id); }),jobs_.end());
        if (jobs_.size() >= MAX_VOICES) { Stop(id); return 0; }
        if (!worker_.joinable()) worker_ = std::thread(&AudioBindings::Work,this);
        jobs_.push_back({id,bytes,std::move(resource)});
    } catch (...) { Stop(id); return 0; }
    changed_.notify_one();
    return id;
}

void AudioBindings::Active(bool active) {
    foreground_=active;
    if (mixer_) egret_audio_active(mixer_,active);
    changed_.notify_one();
}

bool AudioBindings::Decode(const Job& job) {
    const auto* name = reinterpret_cast<const uint8_t*>(job.resource.data());
    const auto cached = egret_audio_cached(mixer_,job.id,name,job.resource.size());
    if (cached) return cached == 1;
    std::vector<uint8_t> data(job.bytes);
    for (uint32_t offset = 0; offset < job.bytes; offset += PART_BYTES) {
        if (closing_ || !Alive(job.id)) return false;
        const std::string part = job.bytes <= PART_BYTES ? job.resource :
            job.resource.substr(0,job.resource.size()-5) + "-" + std::to_string(offset/PART_BYTES) + ".data";
        std::unique_ptr<RawFile,decltype(&OH_ResourceManager_CloseRawFile)>
            file(OH_ResourceManager_OpenRawFile(resources_.get(),part.c_str()),OH_ResourceManager_CloseRawFile);
        const uint32_t size = std::min(PART_BYTES,job.bytes-offset);
        if (!file || OH_ResourceManager_GetRawFileSize(file.get()) != size ||
            OH_ResourceManager_ReadRawFile(file.get(),data.data()+offset,size) != static_cast<int>(size)) return false;
    }
    if (closing_ || !Alive(job.id)) return false;
    return egret_audio_load(mixer_,job.id,name,job.resource.size(),data.data(),data.size());
}

void AudioBindings::Work() {
    OH_AudioRenderer* renderer = nullptr;
    bool running = false;
    auto idleSince = std::chrono::steady_clock::now();
    auto retire = [&]() {
        if (renderer) {
            if (running) OH_AudioRenderer_Stop(renderer);
            OH_AudioRenderer_Release(renderer);
        }
        renderer = nullptr; running = false;
    };
    auto open = [&]() -> bool {
        OH_AudioStreamBuilder* builder = nullptr;
        if (OH_AudioStreamBuilder_Create(&builder,AUDIOSTREAM_TYPE_RENDERER) != AUDIOSTREAM_SUCCESS) return false;
        const OH_AudioRenderer_Callbacks callbacks{Write,Event,Interrupt,Error};
        const bool ok =
            OH_AudioStreamBuilder_SetSamplingRate(builder,48000) == AUDIOSTREAM_SUCCESS &&
            OH_AudioStreamBuilder_SetChannelCount(builder,2) == AUDIOSTREAM_SUCCESS &&
            OH_AudioStreamBuilder_SetSampleFormat(builder,AUDIOSTREAM_SAMPLE_S16LE) == AUDIOSTREAM_SUCCESS &&
            OH_AudioStreamBuilder_SetEncodingType(builder,AUDIOSTREAM_ENCODING_TYPE_RAW) == AUDIOSTREAM_SUCCESS &&
            OH_AudioStreamBuilder_SetRendererInfo(builder,AUDIOSTREAM_USAGE_GAME) == AUDIOSTREAM_SUCCESS &&
            OH_AudioStreamBuilder_SetRendererCallback(builder,callbacks,this) == AUDIOSTREAM_SUCCESS &&
            OH_AudioStreamBuilder_GenerateRenderer(builder,&renderer) == AUDIOSTREAM_SUCCESS;
        OH_AudioStreamBuilder_Destroy(builder);
        return ok;
    };
    while (!closing_) {
        Job job{};
        {
            std::unique_lock<std::mutex> lock(mutex_);
            if (jobs_.empty() && !closing_) {
                // No active voices means no periodic wakeups. Once callbacks
                // run, poll only until the last one-shot has completed.
                if (renderer) changed_.wait_for(lock,std::chrono::milliseconds(running ? 50 : 250));
                else changed_.wait(lock,[&] { return closing_ || !jobs_.empty(); });
            }
            if (closing_) break;
            if (!jobs_.empty()) { job=std::move(jobs_.front()); jobs_.pop_front(); }
        }
        if (failed_.exchange(false)) { retire(); egret_audio_clear(mixer_); }
        if (job.id && Alive(job.id)) {
            try { if (!Decode(job)) Stop(job.id); }
            catch (...) { Stop(job.id); }
        }
        const auto stats = Stats();
        const bool shouldPlay = foreground_ && !interrupted_ && stats.ready && !closing_;
        if (shouldPlay && !running) {
            if ((!renderer && !open()) || OH_AudioRenderer_Start(renderer) != AUDIOSTREAM_SUCCESS) {
                retire(); egret_audio_clear(mixer_);
            } else running = true;
        } else if (!shouldPlay && running) {
            OH_AudioRenderer_Pause(renderer);
            running = false;
        }
        // Reuse the native renderer through short gaps between sound effects.
        // A longer idle gap releases it and puts the worker fully to sleep.
        if (stats.voices) idleSince = std::chrono::steady_clock::now();
        else if (renderer && std::chrono::steady_clock::now() - idleSince >= std::chrono::seconds(2)) retire();
    }
    retire();
}

int32_t AudioBindings::Write(OH_AudioRenderer*, void* user, void* buffer, int32_t length) {
    auto& self = *static_cast<AudioBindings*>(user);
    if (!buffer || length <= 0) return 0;
    std::memset(buffer,0,static_cast<size_t>(length));
    if (!self.closing_ && self.foreground_ && !self.interrupted_)
        egret_audio_render(self.mixer_,static_cast<int16_t*>(buffer),static_cast<size_t>(length)/sizeof(int16_t));
    return 0;
}
int32_t AudioBindings::Event(OH_AudioRenderer*, void*, OH_AudioStream_Event) { return 0; }
int32_t AudioBindings::Interrupt(OH_AudioRenderer*, void* user, OH_AudioInterrupt_ForceType, OH_AudioInterrupt_Hint hint) {
    auto& self = *static_cast<AudioBindings*>(user);
    if (hint == AUDIOSTREAM_INTERRUPT_HINT_PAUSE || hint == AUDIOSTREAM_INTERRUPT_HINT_STOP ||
        hint == AUDIOSTREAM_INTERRUPT_HINT_MUTE) self.interrupted_ = true;
    else if (hint == AUDIOSTREAM_INTERRUPT_HINT_RESUME || hint == AUDIOSTREAM_INTERRUPT_HINT_UNMUTE) self.interrupted_ = false;
    self.changed_.notify_one();
    return 0;
}
int32_t AudioBindings::Error(OH_AudioRenderer*, void* user, OH_AudioStream_Result) {
    auto& self = *static_cast<AudioBindings*>(user);
    self.failed_ = true;
    self.changed_.notify_one();
    return 0;
}
void AudioBindings::Reset() noexcept {
    {
        std::lock_guard<std::mutex> lock(mutex_);
        closing_=true;
    }
    if (mixer_) egret_audio_active(mixer_,false);
    changed_.notify_one();
    if (worker_.joinable()) worker_.join();
    if (mixer_) egret_audio_destroy(mixer_);
    mixer_=nullptr;
    jobs_.clear();
    resources_.reset();
}
