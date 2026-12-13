# Android Runtime: adaptive presentation, resource lifetime and image quality

English | [简体中文](../../Cns/docs/rsdk-native-adaptive-rendering.md)

## Admission and scope

An Android project that advances its simulation using actual elapsed time may opt in through its own project manifest:

```json
{"androidAdaptiveFrames": true}
```

This is an independent Android option, not a new V8 profile. It is mutually exclusive with the existing numeric `nativeFrameRate` cap (30, 60, 90, 120). Omission or false preserves the previous display-paced and explicit-cap behavior; no change is imposed on a project whose simulation is tied to its capture index. Fixed replay benchmarks retain their original cadence. The other native platforms do not advertise the Android policy.

## Frame and viewport ownership

The responsive host captures the immutable measured viewport at frame dispatch. It waits for both the current EGL generation and GL surface size to agree with the UI measurement. A frame captured for an older viewport is retired before synchronizing pages, staging geometry or mutating a render target. It never becomes an acknowledged GPU delta base. The game receives a retirement callback before the next capture; accepted GPU state stays live, and the subsequent packet may deliberately use the existing complete-frame recovery path. Genuine renderer errors remain errors. The strict physical-size checks and existing per-packet and GPU allocation limits are unchanged.

In adaptive mode an active game requests the highest supported 60/90/120 Hz tier at its current physical display resolution. A missed high-rate deadline alone must not remove the next vsync opportunity. Moderate or worse measured system thermal status caps the target at 60; release requires 60 admitted completions after a measured recovery notification. After 24 consecutive identical full 2D captures the target can drop to 60, and the first changed completed frame restores the highest active tier unless a measured thermal cap is still in force. The state machine does not issue catch-up submissions; pause/recreate retires the pending sample. SDK 30+ uses a per-surface refresh hint, seamless-only where available. The operating system may ignore the hint. Neither global refresh settings nor brightness is changed. The thermal listener belongs to the foreground player and is removed on pause/close.

The optional [World3D quality bridge](rsdk-native-full-runtime.md) shares the same target and thermal observations with WebView and V8. The active display rate limits the reported target without removing scheduling opportunities. Fixed and display-paced games keep their existing cadence. On API 29 or later they can supply an on-demand thermal reading without registering a listener. Older systems and inaccessible sensors report unknown. Benchmarks supply no live pressure. The bridge never changes global settings.

Simulation, input, async completion and audio ticks continue at the admitted cadence. An unchanged standalone opaque 2D capture may reuse the last drawn buffer only when every byte other than the frame ID matches, the immutable page table, viewport identity, actual Surface buffer identity, physical size and epoch agree, and there are no geometry batches or retained-layer operations. It still confirms the logical capture; it does not increment real-draw counts or advance the native delta base. A native window redraw without a game packet also invalidates the retained buffer. World3D, layered frames, transparent frames and unknown versions always follow ordinary submission, so animation, resource replacement and recovery cannot accidentally reuse an unrelated buffer.

The app-local [Surface frame-rate API](https://developer.android.com/reference/android/view/Surface) and [PowerManager thermal status](https://developer.android.com/reference/android/os/PowerManager) provide requests/observations, not a guarantee of actual display frequency or a GPU/power reading.

## Native transfer and retained geometry

The trimmed and standard V8 hosts negotiate bounded direct Canvas readback into the caller's exact-size ArrayBuffer and binary RGBA page publication into an immutable native page. An older host, including the system WebView, retains the existing Base64 path. A refused negotiated transfer is not retried through an older transport. Bounds, cancellation, detached ownership, replacement and retirement remain enforced. The direct path removes full-image string encoding/decoding; it is still CPU artwork rasterization and not a claim of GPU readback or zero copies.

For validated streamed E3G1/E3G2 geometry, Rust no longer retains an unnecessary second copy of immutable vertices and indices after synchronous GLES upload. Legacy inline geometry retains its exact-byte comparison. Completed GLES segment assemblies release their CPU bytes after successful staging; Metal's borrowed FFI lifetime is unchanged. Recovery republishes the complete frame when needed.

## Text and independent render resolution

World3D scene scaling continues to affect only the 3D target. The accepted HUD target retains physical output dimensions. Native glyph atlases additionally support explicit filter selection:

```js
createNativeUiHost({
  engine, host, screen,
  labelOptions: { pixelRatio: 2, sampling: 'linear' },
});
```

Linear sampling is useful for rasterized labels at fractional scale, with existing per-label crop clamping. It uses a neutral explicit material on the label: its own material may be changed by the caller, and the default omitted option preserves inherited material and prior behavior. Pixel-art textures and 3D materials are untouched. Density, logical layout, page budgets and lifecycle are independent of filtering. No project is silently switched to a smaller 3D target or a higher-cost glyph atlas density.

## Diagnostics

`EgretPlayerView.getDiagnostics()` reports configured and effective requested cadence, transitions, system thermal status or unknown, the refresh hint/API acceptance, retained logical captures, current physical viewport/Surface dimensions and a retired-frame receipt. It also exposes Canvas/page transport counts and durations, and sampled committed GPU logical geometry, Rust-retained geometry/assembly bytes, logical texture payload bytes and accepted World/HUD dimensions. Resource sampling is bounded in opted-in games and uses no GL readback or timer query. Unknown values remain unknown, and all byte counters have narrower scope than process PSS.

See [native performance baseline](rsdk-native-performance-baseline.md), [native offscreen artwork](rsdk-native-offscreen-canvas.md) and [native UI host](rsdk-native-ui-host.md). Physical FPS, thermal behavior and old/new product comparisons require actual hardware evidence. Do not replace them with application counters or compare different game routes, engine versions or rendering sizes as if they were equal.

## Physical route verification (2026-12-01)

Three original games were packaged privately as trimmed V8 + native GLES3 and exercised on the same physical Galaxy Z Fold7 (SM-F966U1, Android 17). The exact original source pins and signed APK hashes, scope-limited source-input identity and all raw sample hashes are in the [sanitized physical record](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/rsdk-native-adaptive-rendering-fold7-20261201.json). Candidate wrappers only requested adaptive Android cadence and linear glyph sampling; original gameplay modules/assets were checked unchanged. No game assets or screenshots are redistributed.

| Route | Old FPS / p95 ms / refresh Hz | Candidate FPS / p95 ms / refresh Hz | Sample seconds (old/new) | Old PSS KiB, before → after | Candidate PSS KiB, before → after |
| --- | ---: | ---: | ---: | ---: | ---: |
| SnowTemple road, idle camera | 76.64 / 24.861 / 120 | 94.71 / 16.579 / 120 | 90.4 / 90.1 | 549,209→547,740 | 514,726→486,668 |
| NezhaSea title | 118.58 / 8.290 / 120 | 116.64 / 8.290 / 120 | 60.3 / 60.3 | 320,957→238,139 | 322,408→279,120 |
| NezhaSea wave 1, no input | 119.88 / 8.290 / 120 | 118.21 / 8.290 / 120 | 10.1 / 10.1 | 260,067→276,051 | 288,593→282,110 |
| PeachCreek empty-slot county | 96.23 / 16.578 / 120 | 107.56 / 16.575 / 120 | 90.1 / 90.3 | 326,191→351,995 | 364,620→351,218 |

These are separate timed windows, not ABBA, a deterministic per-frame workload, a GPU timer or a stable general performance claim. The old SnowTemple installed APK uses engine `00a7eafc`, predating #658; the candidate is based on `47d6e3ea`. Its old/new numbers describe product versions at the observed same original route/quality and SurfaceView bounds, not the isolated effect of this PR. The other two old games use `47d6e3ea`. The old hosts lack actual internal world/HUD size counters. The SF source uses actual ordered presentation timestamps from each game's exact SurfaceView BLAST layer; qualification checks raw timestamps, 90–110% span coverage, no ring gaps, at least 121 presents and 0.85–1.15 present/draw coverage. All eight final windows passed the acquisition rule.

The original candidate v2 is preserved as rejected for pacing: SnowTemple requested and measured 60 Hz, 50.73 FPS / 33.159 ms p95, while the old route used 120 Hz. The v3 correction retains the high-rate opportunity when a deadline is missed; its SnowTemple active request/hint and actual refresh were 120 Hz. The candidate did not change the authored quality settings or scene-scale parameters; the older actual internal dimensions were not recorded.

The v3 SnowTemple road window recorded 28,585,576 B logical committed geometry, 0 B retained Rust geometry and 0 B live segment assembly; 0 geometry bridge bytes were added over 8,577 accepted draws. The accepted world target is 1091×476 while HUD is 2292×1001; logical texture payload is 34,443,380 B (not driver memory). Old/new PSS changes are mixed, including a higher Nezha title end total, so no universal memory reduction is asserted. The raw record separates total PSS, Java/Native Heap and Graphics (not VRAM). The device was USB-connected; current HAL AP/SKIN/BAT readings, not cached temperatures, were recorded: old→new SnowTemple windows 39.8/38.3/34.1→40.3/38.5/34.4 (0→0) and 43.1/39.1/35.6→44.1/39.9/36.0 (1→1) °C respectively (system thermal status in parentheses). No energy or temperature-normalized speed claim is made.

Actual v3 SnowTemple gameplay fullscreen and normal return kept one EGL generation, with viewport/GL sizes 2418×1080 and 2292×1001. Frame 23208 captured viewport revision 2 before measured revision 3; it was retired rather than acknowledged or drawn at the stale size. The subsequent full recovery added 11,675,848 geometry bridge bytes; road controls remained visible. This is a resize/retirement route check, not a new hardware context-loss stress test.

PeachCreek's actual title/menu/county-entry snapshots recorded cumulative retained-frame skips 85, 324, 1,610, with requested rates 60/60/120 Hz. The interactive county route returned to active cadence and the 1,610 cumulative skips did not increase during its 90-second active window; the animated Nezha title had 0 retained skips during its sampled window. These are logical captures reusing the prior buffer, not a count of GPU work or power eliminated. Peach county entry used 7 binary Canvas reads (19,434,792 B, summed binary-read wall 19.596 ms) and 11 binary RGBA publications (25,064,184 B, summed 7.031 ms), both legacy counts zero since launch. This is observed candidate work, not a paired legacy throughput measurement. A physical Android ART Canvas/page ownership fixture passed exact legacy/binary bytes, crop/stride, replacement, and closed-owner tests against v2's unchanged raster/bridge Java sources; the test invocation's 1094.5 ms is not a performance result.

Single input-to-observed-play boundaries were 860.67→838.15 ms (Nezha) and 1512.99→893.98 ms (Peach). The Nezha ordinary WARM/WARM title ready observations were 854.31→858.60 ms, not cold-start qualification. Original screen/hero/wave and county state, save and timing differences remain in the measurement; no manipulation to freeze a deterministic simulation was performed.

Windows RTX 5090 Laptop / ANGLE GLES3 controlled before/after fixtures also passed 12 exact appearances (including legacy inline geometry and independent scene scale) and 5 fresh context restorations. The 54,229,496 B segmented geometry retained 0 B duplicate Rust payload; accepted HUD remained 144×96 while the explicit half-world target was 72×48. A separate genuine label capture, with a synthetic monochrome edge and adjacent magenta source, was pixel-exact for omitted versus nearest; explicit linear produced 774 intermediate gray pixels versus 0 with nearest, neighbor leak 0, and zero texture payload after release. This establishes interpolation and region isolation, not subjective real-font or game-art superiority.

All 123 Android health samples across the original and corrected runs reported no screen-off (0) or lock (0) event. The final controller completed 21/21 actions and released its lease; the phone remained awake and unlocked, with prior browser tabs preserved. iOS/Harmony physical performance, GPU time, sustained battery/thermal behavior, full level completion and subjective audio/font appearance are outside this acceptance.
