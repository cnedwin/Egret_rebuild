# Lantern Shadows: portable game audio

[简体中文](../../Cns/docs/runtime-sdk-harmony-lantern-audio.md)

The native Lantern Shadows campaign can opt into the existing `host.audio` PCM voice service. The historical Android comparison and default portable export remain muted so their image, interaction and timing evidence is reproducible. No WebAudio emulation or new public audio API is required.

The authorized reference is the original [Lantern Shadows game at 7b774670](https://github.com/cnedwin/PortedGamesEgret/tree/7b774670237666d73247cc793c55530f7f7c1e5f/LanternShadows). Preparation verifies the exact original `src/sound.mjs`, `src/foley.mjs` and `tools/compose-score.py` before generating any audio. It invokes the original deterministic cue synthesis and original three-act score composer. No unrelated music is substituted.

## Build

Use the standard checkout build, the existing game source and a licensed font. Python with NumPy is required only for this opt-in audio profile; FFmpeg is not required because the original composer exports stereo PCM masters.

```sh
node runtime-sdk/examples/lantern-shadows/prepare-portable.mjs /path/to/LanternShadows out/lantern-game \
  --font /path/to/NotoSansSC.ttf --font-license /path/to/OFL.txt --audio --python /path/to/python
node --test runtime-sdk/examples/lantern-shadows/portable-audio.test.mjs
node runtime-sdk/examples/lantern-shadows/check-portable-audio.mjs out/lantern-game
node runtime-sdk/harmonyos/prepare.mjs --project out/lantern-game --verify-delivery-inputs \
  --esbuild /path/to/esbuild --out out/lantern-harmony
```

The generated project includes one 32 kHz mono PCM16 cue bank with 19 effect groups and 195 sample ranges, including all fixed playback-rate variants used by the pinned campaign. Since the portable API does not expose runtime playback-rate changes, the adapter selects those prepared ranges. Three stereo PCM16 scores preserve the original composition, notes, seeds and loop durations, resampled to 16 kHz using a fractional-phase windowed low-pass filter. The score and cue files are separate declared resources. They fit the 16 MiB per-file and 24 MiB decoded-cache limits, including the two largest score decks during a transition.

The campaign reuses its original effects, pan and repeat limits; separate effects/score toggles remain persistent through the original `lantern-effects` and `lantern-music` storage keys. The native overlay exposes these toggles on the title, gameplay, paused and result views when the audio profile is enabled. Dynamic music level follows the original dim/court state and a bounded 0.9-second crossfade. A rapid change retires an earlier fading deck before accepting another. The host owns the native output lifetime; the game retires its remaining voices on close.

### Android native package

The same prepared game has a standalone Android entry that installs `openGame` through the existing native player. This is separate from the original muted `prepare.mjs` comparison. No duplicate campaign logic or second audio implementation is introduced. The prepared `portableEntry` remains unchanged for HarmonyOS.

```sh
node runtime-sdk/android/player/build-aar.mjs --project out/lantern-game --v8-profile trimmed --out out/player.aar
node runtime-sdk/android/player/create-app.mjs --project out/lantern-game --layout standalone --aar out/player.aar \
  --esbuild /path/to/esbuild --id org.example.lantern --name 'Lantern Shadows' --out out/lantern-android
# In the generated Android project, use the established local Release signing procedure.
gradle assembleRelease
```

The Android exporter resolves `@egret/native-engine-project` against the same first-party capture façade as HarmonyOS. The external bundling regression fails before that alias is registered and passes afterward. Exporting the 85 declared assets succeeds from the exact previously prepared audio project; the external game's files and audio masters are not added to the engine repository. The later [physical Android qualification](runtime-sdk-android-parity.md) records native drawing, three act openings, interaction, recovery and the actual PCM mute round trip separately from the export.

## Evidence and limits

Four local unit tests cover the portable voice policy, rate transformation, terminal-output retry, and rapid transitions. The actual prepared original campaign was opened with a Node host double: its Start input requested Act I score and the opening gong from the packaged cue bank; both native-overlay preferences toggled independently and persisted, and closing retired all voices. The generated PCM assets were decoded and their actual ranges and cache budget verified.

The 32 kHz Foley bank is 4,685,952 bytes; the three score files are 7,876,968, 8,013,956 and 8,777,188 bytes. Maximum simultaneous decoded samples for the two largest music tracks and full Foley bank total 21,476,964 bytes. [Measured source and asset receipt](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/measurements/harmonyos-lantern-audio.json).

The 16 kHz score conversion reduces upper-band detail relative to the browser's original MP3, and native saturation/pan/mix differs from WebAudio's compressor. Native asynchronous clip preparation also does not expose an exact playback cursor; the crossfade is driven by the game clock. This is a functional audio profile, not a waveform- or perceptual-quality equivalence claim. Real hardware audibility, audio interruption, performance, and full-campaign completion remain separately qualified.

## Actual game device check

The signed ARM64 Release HAP with audio opened all three acts on Pura 70 Ultra. A separate v30 local diagnostic copied the developer-only [QA wrapper](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/examples/lantern-shadows/qa-audio-probe.mjs) as portable.mjs in a fresh prepared clone before packaging; it was not part of the Release game. Four visible markers passed: opening native nonzero PCM, muted callback samples staying silent, music only, and effects only following normal gameplay input. See [device receipt](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/harmony-release-games-20261130.json). This establishes PCM activity and mute control, not measured acoustic output, latency or browser audio equivalence.
