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
constexpr size_t MAX_VOICES = 32;
constexpr uint32_t MEDIA_VOICE_BIT = 0x40000000u;
constexpr uint32_t MAX_MEDIA_SERIAL = 0x3fffffffu;
uint32_t VolumeQ16(float value) {
    if (!std::isfinite(value) || value <= 0.0f) return 0;
    if (value >= 1.0f) return 65535;
    return static_cast<uint32_t>(std::lround(value * 65535.0f));
}
bool IsCompressedContainer(NativeResourceManager* resources, const std::string& resource, uint32_t bytes) {
    if (!resources || bytes < 4) return false;
    const std::string firstPart = bytes <= PART_BYTES ? resource :
        resource.substr(0, resource.size() - 5) + "-0.data";
    std::unique_ptr<RawFile, decltype(&OH_ResourceManager_CloseRawFile)>
        file(OH_ResourceManager_OpenRawFile(resources, firstPart.c_str()), OH_ResourceManager_CloseRawFile);
    if (!file) return false;
    uint8_t h[16]{};
    const int want = static_cast<int>(std::min<uint32_t>(16u, bytes));
    if (OH_ResourceManager_ReadRawFile(file.get(), h, want) != want) return false;
    if (want >= 12 && std::memcmp(h, "RIFF", 4) == 0 && std::memcmp(h + 8, "WAVE", 4) == 0) return false;
    if (std::memcmp(h, "ID3", 3) == 0 || std::memcmp(h, "OggS", 4) == 0) return true;
    if (want >= 8 && std::memcmp(h + 4, "ftyp", 4) == 0) return true;
    if (h[0] == 0xff && (h[1] & 0xf6) == 0xf0) return true;
    if (h[0] == 0xff && (h[1] & 0xe0) == 0xe0 && ((h[1] >> 3) & 3) != 1 && ((h[1] >> 1) & 3) != 0) return true;
    return false;
}
void Check(JSVM_Status status) {
    if (status != JSVM_OK) throw std::runtime_error("Invalid Harmony audio call");
}
// The mixer keeps the sounds that a script made, under names that no resource has.
bool StoredName(const std::string& name) { return name.find(':') != std::string::npos; }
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
double Rate(double value) {
    if (!(value >= 0.25 && value <= 4)) throw std::runtime_error("Invalid Harmony audio rate");
    return value;
}
double Seconds(double value) {
    if (!(value >= 0 && value <= INT32_MAX)) throw std::runtime_error("Invalid Harmony audio time");
    return value;
}
JSVM_Value Double(JSVM_Env env, double number) {
    JSVM_Value value;
    Check(OH_JSVM_CreateDouble(env, number, &value));
    return value;
}
enum class Action { Play, Gain, Stop, Alive, Master, Stats, Limiter, Version, Voice, Begin, Fade, Rate, Pan, Position, Store, Forget };
constexpr const char* NAMES[] = {"play","gain","stop","alive","master","stats","limiter",
    "version","voice","begin","fade","rate","pan","position","store","forget"};
constexpr size_t ARGUMENTS[] = {7, 2, 1, 1, 1, 0, 6, 0, 9, 0, 3, 2, 2, 1, 2, 1};
template <Action action>
JSVM_Value JSVM_CDECL AudioCall(JSVM_Env env, JSVM_CallbackInfo info) noexcept {
    try {
        JSVM_Value args[9];
        size_t count = 9;
        void* data = nullptr;
        Check(OH_JSVM_GetCbInfo(env, info, &count, args, nullptr, &data));
        if (!data || count != ARGUMENTS[static_cast<size_t>(action)]) throw std::runtime_error("Invalid Harmony audio arguments");
        auto& audio = *static_cast<AudioBindings*>(data);
        if constexpr (action == Action::Play) {
            bool loop;
            Check(OH_JSVM_GetValueBool(env, args[4], &loop));
            return Uint(env, audio.Play(Text(env, args[0]), Integer(env, args[1]), {Integer(env, args[2]),
                Integer(env, args[3]), 0, loop, Scalar(env, args[5], 0), Scalar(env, args[6], -1), 1}));
        } else if constexpr (action == Action::Voice) {
            bool loop;
            Check(OH_JSVM_GetValueBool(env, args[5], &loop));
            return Uint(env, audio.Voice(Text(env, args[0]), Integer(env, args[1]), {Integer(env, args[2]), Integer(env, args[3]),
                Seconds(Number(env, args[4])), loop, Scalar(env, args[6], 0), Scalar(env, args[7], -1), Rate(Number(env, args[8]))}));
        } else if constexpr (action == Action::Version) return Uint(env, egret_audio_voice_version());
        else if constexpr (action == Action::Begin) return Bool(env, audio.Begin());
        else if constexpr (action == Action::Fade) return Bool(env, audio.Fade(Integer(env, args[0]), Scalar(env, args[1], 0),
            static_cast<float>(Seconds(Number(env, args[2])))));
        else if constexpr (action == Action::Rate) return Bool(env, audio.Rate(Integer(env, args[0]), Rate(Number(env, args[1]))));
        else if constexpr (action == Action::Pan) return Bool(env, audio.Pan(Integer(env, args[0]), Scalar(env, args[1], -1)));
        else if constexpr (action == Action::Position) return Double(env, audio.Position(Integer(env, args[0])));
        else if constexpr (action == Action::Store) {
            void* wav = nullptr;
            size_t length = 0;
            Check(OH_JSVM_GetArraybufferInfo(env, args[1], &wav, &length));
            return Bool(env, audio.Store(Text(env, args[0]), static_cast<const uint8_t*>(wav), length));
        } else if constexpr (action == Action::Forget) return Bool(env, audio.Forget(Text(env, args[0])));
        else if constexpr (action == Action::Gain) return Bool(env, audio.Gain(Integer(env, args[0]), Scalar(env, args[1], 0)));
        else if constexpr (action == Action::Stop) return Bool(env, audio.Stop(Integer(env, args[0])));
        else if constexpr (action == Action::Alive) return Bool(env, audio.Alive(Integer(env, args[0])));
        else if constexpr (action == Action::Master) return Bool(env, audio.Master(Scalar(env, args[0], 0)));
        else if constexpr (action == Action::Limiter) {bool enabled;Check(OH_JSVM_GetValueBool(env,args[0],&enabled));return Bool(env,audio.Limiter(enabled,Number(env,args[1]),Number(env,args[2]),Number(env,args[3]),Number(env,args[4]),Number(env,args[5])));}
        else {
            const EgretAudioStats stats = audio.Stats();
            JSVM_Value object;
            Check(OH_JSVM_CreateObject(env, &object));
            auto add = [&](const char* name, double number) {
                Check(OH_JSVM_SetNamedProperty(env, object, name, Double(env, number)));
            };
            add("frames", stats.frames); add("audible", stats.audible);
            add("leftPeak", stats.left_peak); add("rightPeak", stats.right_peak);
            add("voices", stats.voices); add("ready", stats.ready); add("cacheBytes", stats.cache_bytes);
            return object;
        }
    } catch (...) {
        // Invalid values fail locally, matching the portable voice-id/boolean contract.
        JSVM_Value failed = nullptr;
        if constexpr (action == Action::Play || action == Action::Voice) OH_JSVM_CreateUint32(env, 0, &failed);
        else if constexpr (action == Action::Position) OH_JSVM_CreateDouble(env, -1, &failed);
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
    callbacks_[6] = { AudioCall<Action::Limiter>, this };
    callbacks_[7] = { AudioCall<Action::Version>, this };
    callbacks_[8] = { AudioCall<Action::Voice>, this };
    callbacks_[9] = { AudioCall<Action::Begin>, this };
    callbacks_[10] = { AudioCall<Action::Fade>, this };
    callbacks_[11] = { AudioCall<Action::Rate>, this };
    callbacks_[12] = { AudioCall<Action::Pan>, this };
    callbacks_[13] = { AudioCall<Action::Position>, this };
    callbacks_[14] = { AudioCall<Action::Store>, this };
    callbacks_[15] = { AudioCall<Action::Forget>, this };
    JSVM_Value object, global;
    Check(OH_JSVM_CreateObject(env, &object));
    for (size_t i = 0; i < std::size(NAMES); ++i) {
        JSVM_Value function;
        Check(OH_JSVM_CreateFunction(env, NAMES[i], JSVM_AUTO_LENGTH, &callbacks_[i], &function));
        Check(OH_JSVM_SetNamedProperty(env, object, NAMES[i], function));
    }
    Check(OH_JSVM_GetGlobal(env, &global));
    Check(OH_JSVM_SetNamedProperty(env, global, "EgretHarmonyAudio", object));
}

uint32_t AudioBindings::OpenMedia(const std::string& resource, uint32_t bytes, const Sound& sound) {
    if (nextMediaId_ >= MAX_MEDIA_SERIAL) return 0;
    const uint32_t id = MEDIA_VOICE_BIT | ++nextMediaId_;
    mediaCommands_.push_back("{\"op\":\"open\",\"id\":" + std::to_string(id) +
        ",\"resource\":\"" + resource + "\",\"bytes\":" + std::to_string(bytes) +
        ",\"loop\":" + (sound.loop ? "true" : "false") + ",\"volumeQ16\":" + std::to_string(VolumeQ16(masterGain_ * sound.gain)) +
        ",\"startMs\":" + std::to_string(std::llround(sound.start * 1000)) +
        ",\"rateQ16\":" + std::to_string(std::llround(sound.rate * 65536)) + "}");
    mediaVoices_.emplace(id, MediaVoice{sound.gain, sound.start, sound.rate, false, Clock::now()});
    return id;
}

/// Gives a voice of the mixer its sound, at once if the mixer has it. Called with the lock held.
uint32_t AudioBindings::Attach(std::string name, uint32_t bytes, uint32_t id) {
    const auto held = egret_audio_cached(mixer_, id, reinterpret_cast<const uint8_t*>(name.data()), name.size());
    // Canceled requests cannot consume the bounded worker queue.
    jobs_.erase(std::remove_if(jobs_.begin(),jobs_.end(),[&](const Job& job) { return !egret_audio_alive(mixer_, job.id); }),jobs_.end());
    if (held > 1 || (!held && (StoredName(name) || jobs_.size() >= MAX_VOICES))) { egret_audio_stop(mixer_, id); return 0; }
    try {
        if (!worker_.joinable()) worker_ = std::thread(&AudioBindings::Work,this);
        if (!held) jobs_.push_back({id,bytes,std::move(name)});
    } catch (...) { egret_audio_stop(mixer_, id); return 0; }
    blocked_ = false;
    wake_ = true;
    return id;
}

uint32_t AudioBindings::Play(std::string resource, uint32_t bytes, const Sound& sound) {
    if (!mixer_ || !ResourceName(resource) || !bytes || bytes > MAX_BYTES || closing_) return 0;
    const bool compressed = !sound.first && !sound.count && IsCompressedContainer(resources_.get(), resource, bytes);
    uint32_t id = 0;
    {
        std::lock_guard<std::mutex> lock(mutex_);
        EgretAudioStats pcm{};
        egret_audio_stats(mixer_, &pcm);
        if (closing_ || pcm.voices + mediaVoices_.size() >= MAX_VOICES) return 0;
        if (compressed && !limiterEnabled_) return OpenMedia(resource, bytes, sound);
        id = egret_audio_reserve(mixer_,sound.first,sound.count,sound.loop,sound.gain,sound.pan);
        if (id) id = Attach(std::move(resource), bytes, id);
    }
    changed_.notify_one();
    return id;
}

uint32_t AudioBindings::Voice(std::string name, uint32_t bytes, const Sound& sound) {
    const bool stored = StoredName(name);
    if (!mixer_ || closing_ || (!stored && (!ResourceName(name) || !bytes || bytes > MAX_BYTES))) return 0;
    const bool compressed = !stored && !sound.first && !sound.count && IsCompressedContainer(resources_.get(), name, bytes);
    uint32_t id = 0;
    {
        std::lock_guard<std::mutex> lock(mutex_);
        EgretAudioStats pcm{};
        egret_audio_stats(mixer_, &pcm);
        if (closing_ || pcm.voices + mediaVoices_.size() >= MAX_VOICES) return 0;
        if (compressed && !limiterEnabled_) return OpenMedia(name, bytes, sound);
        id = egret_audio_voice(mixer_,sound.first,sound.count,sound.start,sound.loop,sound.gain,sound.pan,sound.rate,true);
        if (id) id = Attach(std::move(name), bytes, id);
    }
    changed_.notify_one();
    return id;
}

/// Has the worker look again, for it sleeps while nothing is heard.
void AudioBindings::Wake() {
    { std::lock_guard<std::mutex> lock(mutex_); wake_ = true; }
    changed_.notify_one();
}

bool AudioBindings::Begin() {
    const bool begun = egret_audio_begin(mixer_);
    if (begun) Wake();
    return begun;
}

bool AudioBindings::Store(const std::string& name, const uint8_t* wav, size_t length) {
    return mixer_ && StoredName(name) && wav && length <= MAX_BYTES &&
        egret_audio_store(mixer_, reinterpret_cast<const uint8_t*>(name.data()), name.size(), wav, length);
}

bool AudioBindings::Forget(const std::string& name) {
    return mixer_ && StoredName(name) && egret_audio_forget(mixer_, reinterpret_cast<const uint8_t*>(name.data()), name.size());
}

void AudioBindings::SendVolume(uint32_t id, const MediaVoice& voice) {
    mediaCommands_.push_back("{\"op\":\"volume\",\"id\":" + std::to_string(id) +
        ",\"volumeQ16\":" + std::to_string(VolumeQ16(masterGain_ * voice.gain)) + "}");
}

bool AudioBindings::Gain(uint32_t id, float gain) {
    if ((id & MEDIA_VOICE_BIT) == 0) return egret_audio_gain(mixer_, id, gain);
    std::lock_guard<std::mutex> lock(mutex_);
    auto found = mediaVoices_.find(id);
    if (found == mediaVoices_.end()) return false;
    found->second.gain = gain;
    SendVolume(id, found->second);
    return true;
}

bool AudioBindings::Fade(uint32_t id, float gain, float seconds) {
    // A game tells each level a frame ahead, and a player of the page takes it at once.
    if (id & MEDIA_VOICE_BIT) return Gain(id, gain);
    if (!egret_audio_fade(mixer_, id, gain, seconds)) return false;
    if (!id) {
        std::lock_guard<std::mutex> lock(mutex_);
        masterGain_ = gain;
        for (const auto& entry : mediaVoices_) SendVolume(entry.first, entry.second);
    }
    return true;
}

double AudioBindings::PlaceOf(const MediaVoice& voice) {
    const std::chrono::duration<double> passed = Clock::now() - voice.since;
    return voice.place + (voice.playing ? passed.count() * voice.rate : 0);
}

bool AudioBindings::Rate(uint32_t id, double rate) {
    if ((id & MEDIA_VOICE_BIT) == 0) return egret_audio_speed(mixer_, id, rate);
    std::lock_guard<std::mutex> lock(mutex_);
    auto found = mediaVoices_.find(id);
    if (found == mediaVoices_.end()) return false;
    found->second.place = PlaceOf(found->second);
    found->second.since = Clock::now();
    found->second.rate = rate;
    mediaCommands_.push_back("{\"op\":\"rate\",\"id\":" + std::to_string(id) +
        ",\"rateQ16\":" + std::to_string(std::llround(rate * 65536)) + "}");
    return true;
}

/// A player of the page has no sides to its sound, which stays in the middle.
bool AudioBindings::Pan(uint32_t id, float pan) {
    return id & MEDIA_VOICE_BIT ? Alive(id) : egret_audio_pan(mixer_, id, pan);
}

double AudioBindings::Position(uint32_t id) {
    if ((id & MEDIA_VOICE_BIT) == 0) return egret_audio_position(mixer_, id);
    std::lock_guard<std::mutex> lock(mutex_);
    auto found = mediaVoices_.find(id);
    return found == mediaVoices_.end() ? -1 : PlaceOf(found->second);
}

bool AudioBindings::Stop(uint32_t id) {
    if ((id & MEDIA_VOICE_BIT) == 0) return egret_audio_stop(mixer_, id);
    std::lock_guard<std::mutex> lock(mutex_);
    if (mediaVoices_.erase(id) == 0) return false;
    mediaCommands_.push_back("{\"op\":\"stop\",\"id\":" + std::to_string(id) + "}");
    return true;
}

bool AudioBindings::Alive(uint32_t id) {
    if ((id & MEDIA_VOICE_BIT) == 0) return egret_audio_alive(mixer_, id);
    std::lock_guard<std::mutex> lock(mutex_);
    return mediaVoices_.find(id) != mediaVoices_.end();
}

bool AudioBindings::Master(float gain) {
    if (!egret_audio_master(mixer_, gain)) return false;
    std::lock_guard<std::mutex> lock(mutex_);
    masterGain_ = gain;
    for (const auto& entry : mediaVoices_) SendVolume(entry.first, entry.second);
    return true;
}

bool AudioBindings::Limiter(bool enabled, float threshold, float knee, float ratio, float attack, float release) {
    std::lock_guard<std::mutex> lock(mutex_);
    if (enabled && !mediaVoices_.empty()) return false;
    if (!egret_audio_configure_limiter(mixer_, enabled, threshold, knee, ratio, attack, release)) return false;
    limiterEnabled_ = enabled;
    return true;
}

EgretAudioStats AudioBindings::Stats() {
    EgretAudioStats result{};
    egret_audio_stats(mixer_, &result);
    std::lock_guard<std::mutex> lock(mutex_);
    const auto extra = static_cast<uint32_t>(mediaVoices_.size());
    result.voices += extra;
    result.ready += extra;
    return result;
}

std::string AudioBindings::DrainMediaCommands() {
    std::vector<std::string> pending;
    {
        std::lock_guard<std::mutex> lock(mutex_);
        if (mediaCommands_.empty()) return {};
        pending.swap(mediaCommands_);
    }
    std::string json = "[";
    for (size_t i = 0; i < pending.size(); ++i) {
        if (i) json.push_back(',');
        json += pending[i];
    }
    json.push_back(']');
    return json;
}

void AudioBindings::MediaPlace(uint32_t id, double seconds, bool playing) {
    std::lock_guard<std::mutex> lock(mutex_);
    auto found = mediaVoices_.find(id);
    if (found == mediaVoices_.end() || !(seconds >= 0)) return;
    found->second.place = seconds;
    found->second.playing = playing;
    found->second.since = Clock::now();
}

void AudioBindings::MediaEnded(uint32_t id) {
    if ((id & MEDIA_VOICE_BIT) == 0) return;
    std::lock_guard<std::mutex> lock(mutex_);
    mediaVoices_.erase(id);
}

void AudioBindings::Active(bool active) {
    foreground_ = active;
    if (active) blocked_ = false;
    if (mixer_) egret_audio_active(mixer_,active);
    // The page holds its players and lets them go itself. Their places stand still until it tells that they play.
    if (!active) {
        std::lock_guard<std::mutex> lock(mutex_);
        for (auto& entry : mediaVoices_) {
            entry.second.place = PlaceOf(entry.second);
            entry.second.playing = false;
        }
    }
    Wake();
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
    uintptr_t output = 0;
    bool running = false;
    auto idleSince = std::chrono::steady_clock::now();
    auto retire = [&]() {
        // Remove the callback token before any vendor stop/release calls.
        // Even a delayed or duplicate event can no longer reach this mixer.
        if (output) egret_audio_output_retire(output);
        output = 0;
        if (renderer) {
            if (running) OH_AudioRenderer_Stop(renderer);
            OH_AudioRenderer_Release(renderer);
        }
        renderer = nullptr; running = false;
    };
    // Voices of an output that ended stay in their places. The next sound, or the
    // return of the app, opens a fresh one with a distinct token for all of them.
    auto failOutput = [&]() {
        retire();
        std::lock_guard<std::mutex> lock(mutex_);
        blocked_ = !wake_;
    };
    auto open = [&]() -> bool {
        OH_AudioStreamBuilder* builder = nullptr;
        if (OH_AudioStreamBuilder_Create(&builder,AUDIOSTREAM_TYPE_RENDERER) != AUDIOSTREAM_SUCCESS) return false;
        output = egret_audio_output_open(mixer_);
        const OH_AudioRenderer_Callbacks callbacks{Write,Event,Interrupt,Error};
        const bool ok = output &&
            OH_AudioStreamBuilder_SetSamplingRate(builder,48000) == AUDIOSTREAM_SUCCESS &&
            OH_AudioStreamBuilder_SetChannelCount(builder,2) == AUDIOSTREAM_SUCCESS &&
            OH_AudioStreamBuilder_SetSampleFormat(builder,AUDIOSTREAM_SAMPLE_S16LE) == AUDIOSTREAM_SUCCESS &&
            OH_AudioStreamBuilder_SetEncodingType(builder,AUDIOSTREAM_ENCODING_TYPE_RAW) == AUDIOSTREAM_SUCCESS &&
            OH_AudioStreamBuilder_SetRendererInfo(builder,AUDIOSTREAM_USAGE_GAME) == AUDIOSTREAM_SUCCESS &&
            OH_AudioStreamBuilder_SetRendererCallback(builder,callbacks,reinterpret_cast<void*>(output)) == AUDIOSTREAM_SUCCESS &&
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
                else changed_.wait(lock,[&] { return closing_ || wake_ || !jobs_.empty(); });
            }
            if (closing_) break;
            wake_ = false;
            if (!jobs_.empty()) { job=std::move(jobs_.front()); jobs_.pop_front(); }
        }
        if (output && egret_audio_output_state(output) == EGRET_AUDIO_OUTPUT_TERMINAL) {
            failOutput();
            continue;
        }
        if (job.id && Alive(job.id)) {
            try { if (!Decode(job)) Stop(job.id); }
            catch (...) { Stop(job.id); }
        }
        // The players of the page have an output of their own.
        EgretAudioStats stats{};
        egret_audio_stats(mixer_, &stats);
        const auto state = output ? egret_audio_output_state(output) : EGRET_AUDIO_OUTPUT_READY;
        if (state == EGRET_AUDIO_OUTPUT_TERMINAL) {
            failOutput();
            continue;
        }
        const bool shouldPlay = foreground_ && !blocked_ && state == EGRET_AUDIO_OUTPUT_READY && stats.ready && !closing_;
        if (shouldPlay && !running) {
            if ((!renderer && !open()) ||
                egret_audio_output_state(output) == EGRET_AUDIO_OUTPUT_TERMINAL ||
                OH_AudioRenderer_Start(renderer) != AUDIOSTREAM_SUCCESS) {
                failOutput();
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
    if (!buffer || length <= 0) return 0;
    // Rust writes the full ordinary buffer; retain a zeroed fallback for
    // malformed/oversized callbacks and any odd trailing byte.
    if (length < 2 || length > 2 * 262144) { std::memset(buffer,0,static_cast<size_t>(length)); return 0; }
    if (length & 1) static_cast<uint8_t*>(buffer)[length - 1] = 0;
    egret_audio_output_render(reinterpret_cast<uintptr_t>(user),static_cast<int16_t*>(buffer),
        static_cast<size_t>(length)/sizeof(int16_t));
    return 0;
}
int32_t AudioBindings::Event(OH_AudioRenderer*, void*, OH_AudioStream_Event) { return 0; }
int32_t AudioBindings::Interrupt(OH_AudioRenderer*, void* user, OH_AudioInterrupt_ForceType, OH_AudioInterrupt_Hint hint) {
    const auto output = reinterpret_cast<uintptr_t>(user);
    if (hint == AUDIOSTREAM_INTERRUPT_HINT_STOP)
        egret_audio_output_notify(output,EGRET_AUDIO_OUTPUT_TERMINAL);
    else if (hint == AUDIOSTREAM_INTERRUPT_HINT_PAUSE || hint == AUDIOSTREAM_INTERRUPT_HINT_MUTE)
        egret_audio_output_notify(output,EGRET_AUDIO_OUTPUT_INTERRUPTED);
    else if (hint == AUDIOSTREAM_INTERRUPT_HINT_RESUME || hint == AUDIOSTREAM_INTERRUPT_HINT_UNMUTE)
        egret_audio_output_notify(output,EGRET_AUDIO_OUTPUT_READY);
    return 0;
}
int32_t AudioBindings::Error(OH_AudioRenderer*, void* user, OH_AudioStream_Result) {
    egret_audio_output_notify(reinterpret_cast<uintptr_t>(user),EGRET_AUDIO_OUTPUT_TERMINAL);
    return 0;
}
void AudioBindings::Reset() noexcept {
    {
        std::lock_guard<std::mutex> lock(mutex_);
        closing_=true;
        mediaVoices_.clear();
        mediaCommands_.clear();
        limiterEnabled_=false;
        masterGain_=1.0f;
    }
    if (mixer_) egret_audio_active(mixer_,false);
    changed_.notify_one();
    if (worker_.joinable()) worker_.join();
    if (mixer_) egret_audio_destroy(mixer_);
    mixer_=nullptr;
    jobs_.clear();
    resources_.reset();
}
