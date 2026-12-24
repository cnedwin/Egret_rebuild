// SPDX-License-Identifier: Apache-2.0
// Runs the sound of a HarmonyOS game with the shared mixer and an output in memory. See check-audio.mjs.
#include "AudioBindings.h"
#include <chrono>
#include <cmath>
#include <cstdio>
#include <cstdlib>

#define REQUIRE(condition) do { if (!(condition)) { fprintf(stderr,"%s:%d: %s\n",__FILE__,__LINE__,#condition); exit(1); } } while (0)

template <class... Values> JSVM_Value Ask(const char* name, Values... values) {
    JSVM_Callback function = script.fields["EgretHarmonyAudio"]->fields.at(name)->callback;
    JsCall call{{Js(values)...}, function->data};
    return function->callback(nullptr, &call);
}
template <class... Values> double Call(const char* name, Values... values) { return Ask(name, values...)->number; }

/// A tone that rises by 20 Hz every second, so that what is heard tells its place.
static std::vector<uint8_t> Tone(double seconds, uint32_t rate, double hz) {
    const auto frames = static_cast<uint32_t>(seconds * rate);
    std::vector<uint8_t> wav(44 + frames * 2);
    auto word = [&](size_t at, uint32_t value) { std::memcpy(&wav[at], &value, 4); };
    std::memcpy(&wav[0], "RIFF", 4); word(4, static_cast<uint32_t>(wav.size() - 8));
    std::memcpy(&wav[8], "WAVEfmt ", 8); word(16, 16); word(20, 1 | 1 << 16);
    word(24, rate); word(28, rate * 2); word(32, 2 | 16 << 16);
    std::memcpy(&wav[36], "data", 4); word(40, frames * 2);
    double phase = 0;
    for (uint32_t i = 0; i < frames; ++i) {
        phase += 2 * M_PI * (hz + 20 * (i / rate)) / rate;
        const auto sample = static_cast<int16_t>(std::lround(12000 * std::sin(phase)));
        std::memcpy(&wav[44 + i * 2], &sample, 2);
    }
    return wav;
}
static void Wait(int ms) { std::this_thread::sleep_for(std::chrono::milliseconds(ms)); }
/// Some seconds of the mix, both sides in turn. An output that does not play gives nothing.
static std::vector<int16_t> Hear(double seconds) {
    std::vector<int16_t> heard(static_cast<size_t>(seconds * 48000) * 2);
    std::lock_guard<std::recursive_mutex> lock(outputLock);
    for (size_t at = 0; playing && at < heard.size();) {
        const size_t n = std::min<size_t>(heard.size() - at, 1920);
        playing->calls.OH_AudioRenderer_OnWriteData(playing, playing->user, &heard[at], static_cast<int32_t>(n * 2));
        at += n;
    }
    return heard;
}
struct Heard { int hz; double level; };
/// The tone of one side and how loud it is, from the times that the sound crosses zero.
static Heard Listen(const std::vector<int16_t>& mix, int side) {
    const size_t frames = mix.size() / 2;
    double most = 0;
    int rises = 0;
    size_t first = 0, last = 0;
    for (size_t i = 0; i < frames; ++i) {
        most = std::max(most, std::fabs(static_cast<double>(mix[2 * i + side])));
        if (i && mix[2 * i + side] >= 0 && mix[2 * i - 2 + side] < 0) { if (!rises++) first = i; last = i; }
    }
    return {rises > 1 ? static_cast<int>(std::lround(48000.0 * (rises - 1) / (last - first))) : 0, most / 12000};
}
static bool Near(double a, double b, double by) { return std::fabs(a - b) <= by; }
static bool Sounds(double hz, int side, double level) {
    const auto heard = Listen(Hear(.1), side);
    return Near(heard.hz, hz, 6) && Near(heard.level, level, .03);
}
/// Waits until the worker has the output playing, or not.
static bool Output(bool wanted) {
    for (int i = 0; i < 100; ++i) {
        { std::lock_guard<std::recursive_mutex> lock(outputLock); if ((playing != nullptr) == wanted) return true; }
        Wait(10);
    }
    return false;
}

int main() {
    const std::string sound = "asset-" + std::string(64, 'a') + ".data", song = "asset-" + std::string(64, 'b') + ".data";
    auto* files = new NativeResourceManager;
    const auto wav = Tone(4, 22050, 400);
    for (size_t at = 0, part = 0; at < wav.size(); at += 65536, ++part)
        files->files[sound.substr(0, 70) + "-" + std::to_string(part) + ".data"] =
            {wav.begin() + static_cast<long>(at), wav.begin() + static_cast<long>(std::min(wav.size(), at + 65536))};
    files->files[song] = std::vector<uint8_t>(5000, 0);
    std::memcpy(files->files[song].data(), "ID3", 3);
    const auto size = static_cast<uint32_t>(wav.size());
    AudioBindings audio;
    audio.Install(nullptr, HarmonyResources(files, OH_ResourceManager_ReleaseNativeResourceManager));
    REQUIRE(Call("version") == 1);

    // A sound that the game made, on one side and at another pitch, wakes the output and ends by itself.
    REQUIRE(Call("store", "pcm:1", Tone(1, 22050, 1000)) && !Call("store", "tone", Tone(1, 22050, 1000)));
    const double tone = Call("voice", "pcm:1", 0, 0, 0, 0, false, 1, -1, 1.5);
    REQUIRE(tone > 0 && opened == 0);
    REQUIRE(Call("begin") && Output(true) && opened == 1);
    REQUIRE(Sounds(1500, 0, 1) && Near(Call("position", tone), .15, .001));
    REQUIRE(Listen(Hear(.1), 1).level == 0);
    Hear(.6);
    REQUIRE(!Call("alive", tone) && Call("position", tone) == -1);

    // A file begins at its place, goes round all of itself, and takes another level, side and speed while it plays.
    const double loop = Call("voice", sound, size, 0, 0, 2.5, true, .5, 0, 1);
    REQUIRE(loop > 0 && Call("position", loop) == 2.5 && Call("begin"));
    for (int i = 0; i < 100 && audio.Stats().ready < 1; ++i) Wait(10);
    REQUIRE(Output(true) && Sounds(440, 0, .5) && Near(Call("position", loop), 2.6, .001));
    Hear(1.5);
    REQUIRE(Near(Call("position", loop), .1, .001) && Sounds(400, 1, .5));
    REQUIRE(Call("rate", loop, 2) && Sounds(800, 0, .5) && Near(Call("position", loop), .4, .001));
    REQUIRE(Call("fade", loop, 1, .2) && Hear(.2).size() && Sounds(800, 0, 1));
    REQUIRE(Call("pan", loop, 1) && Hear(.1).size() && Sounds(840, 1, 1) && Listen(Hear(.05), 0).level == 0);
    REQUIRE(Call("fade", 0, .25, .1) && Hear(.1).size() && Sounds(840, 1, .25) && Call("master", 1));

    // It stands still while the app is away, and goes on from its place.
    Hear(.05);
    audio.Active(false);
    REQUIRE(Output(false));
    const double place = Call("position", loop);
    Wait(60);
    REQUIRE(Call("position", loop) == place);
    audio.Active(true);
    REQUIRE(Output(true) && opened == 1 && Hear(.05).size() && Near(Call("position", loop), place + .1, .001));

    // An output that fails is not opened over and over. The next sound opens another, and the loop goes on there.
    { std::lock_guard<std::recursive_mutex> lock(outputLock);
      playing->calls.OH_AudioRenderer_OnError(playing, playing->user, AUDIOSTREAM_ERROR_SYSTEM); }
    REQUIRE(Output(false));
    Wait(400);
    REQUIRE(live == 0 && opened == 1 && Call("alive", loop));
    REQUIRE(Call("voice", "pcm:1", 0, 0, 0, 0, false, 0, 0, 1) && Call("begin") && Output(true) && opened == 2);
    REQUIRE(Listen(Hear(.1), 1).hz > 700 && Call("stop", loop) && !Call("stop", loop));

    // The page plays compressed files. It is told where to begin and how fast, and tells their places.
    const double music = Call("voice", song, 5000, 0, 0, 3.5, true, .5, -1, 2);
    const auto id = static_cast<uint32_t>(music);
    REQUIRE(audio.DrainMediaCommands() == "[{\"op\":\"open\",\"id\":" + std::to_string(id) + ",\"resource\":\"" + song +
        "\",\"bytes\":5000,\"loop\":true,\"volumeQ16\":32768,\"startMs\":3500,\"rateQ16\":131072}]");
    Wait(30);
    REQUIRE(Call("position", music) == 3.5);
    audio.MediaPlace(id, 3.5, true);
    Wait(100);
    REQUIRE(Call("position", music) > 3.68 && Call("position", music) < 4.5);
    audio.Active(false);
    const double held = Call("position", music);
    Wait(30);
    REQUIRE(Call("position", music) == held && audio.DrainMediaCommands().empty());
    audio.Active(true);
    REQUIRE(Call("fade", music, .25, .02) && Call("rate", music, 1) && Call("pan", music, 1));
    REQUIRE(audio.DrainMediaCommands() == "[{\"op\":\"volume\",\"id\":" + std::to_string(id) + ",\"volumeQ16\":16384},{\"op\":\"rate\",\"id\":" +
        std::to_string(id) + ",\"rateQ16\":65536}]");
    audio.MediaEnded(id);
    REQUIRE(Call("position", music) == -1 && !Call("alive", music) && !Call("pan", music, 0));

    // A package from before voices asks as it did.
    const double old = Call("play", song, 5000, 0, 0, true, 1, 0);
    REQUIRE(audio.DrainMediaCommands().find("\"volumeQ16\":65535,\"startMs\":0,\"rateQ16\":65536") != std::string::npos);
    REQUIRE(Call("stop", old) && audio.DrainMediaCommands().find("\"op\":\"stop\"") != std::string::npos);
    const double cue = Call("play", sound, size, 22050, 11025, false, 1, 0);
    REQUIRE(cue > 0 && Output(true) && Sounds(420, 0, 1));
    Hear(1);
    REQUIRE(!Call("alive", cue) && !audio.Stats().voices);

    // What cannot be played is refused, and no more than 32 are heard at once.
    REQUIRE(!Call("voice", "pcm:2", 0, 0, 0, 0, false, 1, 0, 1) && !Call("voice", "pcm:1", 0, 0, 0, 0, false, 1, 0, 9));
    REQUIRE(!Call("voice", "pcm:1") && Call("position") == -1 && !Call("begin", 1));
    for (int i = 0; i < 32; ++i) REQUIRE(Call("voice", "pcm:1", 0, 0, 0, 0, true, 0, 0, 1));
    REQUIRE(!Call("voice", "pcm:1", 0, 0, 0, 0, true, 0, 0, 1));
    REQUIRE(Call("forget", "pcm:1") && !Call("forget", "pcm:1") && !Call("forget", sound));
    audio.Reset();
    REQUIRE(live == 0);
    puts("Sound of the HarmonyOS player: made sounds, places, loops, speeds, sides, levels, a lost output, players of the page. PASS");
}
