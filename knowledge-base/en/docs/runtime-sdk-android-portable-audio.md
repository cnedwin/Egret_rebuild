# Android Runtime SDK: native portable audio and service parity

[简体中文](../../Cns/docs/runtime-sdk-android-portable-audio.md)

Android keeps the existing host and asset contracts rather than adding a second service provider. Before this change its native project player already supported bounded packaged UTF-8/byte/chunk reads, project-scoped saves, optional native HTTP/WebSocket providers, declared application actions, and native audio playback. The V8 adapter exposed the portable audio voice methods, but the WebView adapter omitted those five methods.

## Shared native PCM path

Both Android script hosts now expose the same five portable audio methods through the existing project lifetime. A manifest-declared PCM16 RIFF/WAV cue bank uses the same Rust 48 kHz stereo mixer, sample-frame selection, resampling, gain, pan and looping contract as [HarmonyOS](runtime-sdk-harmony-audio.md). The Android NDK AAudio output stream requests shared low-latency PCM16 playback, then verifies format, rate and channels. A single stream lazily opens on the first compatible asset, not on project launch. No microphone is used.

The asynchronous asset worker can prepare a voice without advancing its sample cursor. The owning project admits the voice only while its request is still live; cancellation or shutdown before admission cannot emit its samples. The native callback receives an opaque non-reused token. Terminal stream errors mark only that output; retirement removes the token before closing the stream, invalidates the associated voices, and permits a later request to create a new output. Foreground changes immediately gate native sample advancement; the asset worker performs the platform pause/start transition. Closing also gates the mixer before waiting for in-flight native preparation to relinquish its owned handle.

The existing MediaPlayer path remains available for compressed whole assets and unsupported PCM formats or unavailable AAudio output. No game script or old sound/music API needs to change. The external voice limit remains 24 and the input asset cap remains 16 MiB. Both paths share the steady-state 24 MiB cache-byte budget: the existing compressed-source cache is evicted when the decoded PCM cache grows. The existing 32 MiB MediaPlayer voice-source limit is separate; temporary decode and platform buffers are not covered by the cache figure.

Nested player diagnostics under `portableAudio.pcm` expose mixed and audible frame counts, left/right peaks, live/ready voices, decoded cache bytes and output liveness. These count PCM sent to the native callback; they do not certify audible loudness, physical output routing or playback latency.

## Validation and boundaries

The original shared mixer suite now includes a deferred-start regression: cached/decoded samples remain silent before admission, the first sample is retained, canceling a prepared voice prevents later activation. The existing exact-range, gain/pan, resampling, refusal, bounded cache and stale/terminal callback tests remain active. Windows native Rust tests passed 55/55 using the pinned local toolchain. Android arm64 Rust compilation, JNI/AAudio linking and the API 36/WebView AAR build completed using NDK r27c and JDK 17. These are source and build evidence, not a device or audible-output acceptance claim.

To reproduce, follow [Android project player](android-project-player.md) with API 36, NDK r27c and JDK 17, select WebView or the pinned V8 profile, then build a local Release consumer project containing a declared PCM16 cue. The common Rust suite runs with:

```sh
cargo test --locked --offline --manifest-path runtime-sdk/native/Cargo.toml
```

Use the existing player diagnostics when recording foreground/background, cancellation, gain/pan, repeated cues and close. Actual physical speaker output, Bluetooth, call/audio-focus interruption, route disconnection and broader handset/audio latency qualification remain separate scopes. AAudio API use was independently implemented against the installed NDK declarations and [Android NDK audio lifecycle documentation](https://developer.android.com/ndk/guides/audio/aaudio/aaudio).

The [30 November Fold7 qualification](runtime-sdk-android-parity.md) records PCM counters for all three Lantern act openings, mute and resume, and settled background callbacks. A listener also gave an overall assessment of Act I on that handset. Output route, acoustic latency and idle power were not measured.

## Shared mixer-shaped adapter (Android, iOS and HarmonyOS)

Native games can opt into the existing core mixer through the source module @egret/native-audio. It is available to the three portable project exporters and Android build kit. Browser projects continue to use their existing BrowserAudio backend; native entry points do not import Web Audio.

The native game passes its portable host to createNativeAudio. Supply the original bus names and volumes, optional explicit PCM bank ranges ({path, first, count}), and an optional alias table mapping a retained compressed source path to a separately prepared, declared PCM16 WAV. Use the output's readBytes and readJson when injecting file access into shared game audio logic, and own output.dispose in the game lifetime. The returned output.mixer is the engine's existing mixer, including named buses, gain automation, music crossfades, looping, initial stereo pan, voice limits, completion promises and release. Host lifecycle and frame ticks advance the transport; the original low-level host.audio API is unchanged.

For example, a packaged game's native adapter can use:

    const output = createNativeAudio(host, {
      volume: 0.87,
      buses: [{name:'music',volume:0.42},{name:'effects',volume:0.83}],
      ranges: [{path:'audio/bank.wav',first:100,count:240}],
      aliases: {'dialogue/open.mp3':'dialogue/open.wav'}
    });
    const sound = await output.mixer.decode(await output.readBytes('dialogue/open.mp3'));
    output.mixer.play(sound,{bus:'effects',pan:-0.3});
    // At retirement: output.dispose();

Declare both alias files in the project asset manifest and retain a build-time receipt that identifies the compressed inputs, decoder version, output source hashes and PCM sample format. The alias is an explicit prepared representation of the original asset, not a guessed codec conversion. The native backend verifies complete integer mono/stereo PCM16 WAV metadata, reads chunks through the existing cancellable asset service, compares generated cue samples byte-for-byte against only the declared bank ranges, and refuses unknown, altered or expired source bytes. A read is capped at 16 MiB, indexed banks at 16 MiB and source snapshots at 32 MiB/256 entries. Voice admission remains limited to 24 native voices. No extra decoded copy of a bank is uploaded per cue.

A private qualification used unchanged game audio source and palette with 11 original WAV files, eight original MP3 files, all 66 generated Foley cue ranges and hash-verified prepared dialogue PCM. It exercised score changes, UI and positioned battle effects, all eight dialogue lines, mute, game pause, host suspend/resume and disposal against a deterministic native-host contract double. 23 voices were requested, none refused and none retained at close. Public regression fixtures use independently authored synthetic audio; the original source and audio are not redistributed by this repository.

The native service schedules volume ramps through frame-observed host calls, not sample-accurate Web Audio automation. The optional PCM dynamics lane below is separately negotiated. Arbitrary runtime-synthesized PCM, arbitrary codec decoding, dynamic pan/rate and independent mixer transport suspension are outside this admission; whole PCM and exact declared ranges are supported. A PCM loop may begin at a place within its range, and one that is paused and resumed goes on from its place: its end is played first, and the whole range from the next frame on. The hosts cannot begin a compressed file at a place within it, so a compressed voice starts at the beginning, also when it is resumed. `mixer.stream(path)` opens a packaged file as a stream. A stream has one place at a time, and its samples do not count against `maxDecodedBytes`. An asynchronous native playback refusal is observable as a voice ending; the adapter does not assert that the platform's file decoder started successfully merely from metadata admission. Native hardware playback quality, auditory equivalence, interruption behavior and device timing require their own device evidence.

The final local qualification passed 35 native-adapter, portable-scene and shared-game Node regressions. All three source exporters assembled the private audio-only fixture; the Android Release APK also built and passed signature verification using the unchanged retained trimmed-V8 AAR (the adapter introduces no native ABI changes). The iOS and HarmonyOS results here are source/bundle preparation only. This fixture was neither installed on a phone nor a complete native game; neither an audible device result nor end-to-end game parity follows from these builds.

## Optional native PCM dynamics

Android and HarmonyOS hosts can separately advertise `audio.nativeDynamics`. Use `createNativeAudio(host, { limiter: {threshold:-12,knee:18,ratio:4.2,attack:0.008,release:0.22}, requireLimiter:true })` before playback. The shared Rust mixer uses stereo-linked peak soft-knee compression at its output before PCM16 saturation; no activity-time allocation or lookahead is introduced. Configuration is refused during active playback. Disposing the adapter retires its voices and resets its owned dynamics configuration. Android requires PCM or an explicit prepared PCM alias for this option; the independent compressed MediaPlayer lane is not routed through the mixer. Existing default playback remains unchanged. iOS does not advertise this capability, and a strict request refuses there rather than silently changing the effect. This is not a byte- or waveform-identical implementation of Web Audio's compressor.

The physical Fold7 trimmed-V8 Release fixture measured five actual native callback samples per state. Peak PCM16 magnitude was 16,384 (plain), 9,928 (configured), zero on stop (zero voices), then 16,384 again after disabling the effect. Stereo peaks matched and the callback continued while playing. The test retired its activity and restored the prior foreground. [Hardware receipt](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/rsdk-native-pcm-dynamics-20261130.json). This is native output telemetry, not human hearing or full-game audio parity.
