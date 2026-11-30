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

The [30 November Fold7 qualification](runtime-sdk-android-parity.md) records all three Lantern act openings, a stopped/resumed audible-frame counter and settled background callback count, including two independently installed games. It also preserves the acoustic, interruption, route and idle-power boundaries.
