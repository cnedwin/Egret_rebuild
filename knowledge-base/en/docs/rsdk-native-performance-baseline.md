# Native RSDK controlled performance baseline

This is a bounded R6 engineering baseline, not a certification of every game, device, native backend, GPU presentation interval or energy use. Keep the game logic and authored render quality constant before comparing hosts.

## Reproduction

Prepare the exact FPS source pinned by [`source.json`](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/examples/mixed-fps/source.json). The representative workload retains the original permitted barrel model and pure placement helpers; no commercial artwork is added to the engine repository. It enables the existing cutout, mixed transparent/opaque instancing, directional and colored point lighting, fog, PBR emissive/AO maps and 512-pixel per-light directional shadow. The camera orbits once every 16 seconds. A tap freezes the camera at the identical reference pose; a second tap starts the orbit again.

The model preparation uses the existing Java JPEG decoder; use JDK 17 and the pinned Node environment.

```text
node runtime-sdk/examples/mixed-fps/prepare.mjs <pinned-FPS-folder> <new-project> --performance
node runtime-sdk/examples/shared-game/prepare-browser.mjs --project <new-project> --esbuild <pinned-esbuild-module> --out <new-browser-folder>
```

The public `--performance` preparation was executed against the pinned raw inputs. The resulting model, placement module and Android entry are byte-identical to the measured private preparation. The parsed manifest fields match exactly, and the comparison module differs only in its source-notice comments. Both identity forms are recorded in the device receipt.

The final public browser preparation (including the corrected counter policy) was also opened, sampled at a fixed pose and closed on RTX WebGL2 in both direct and linear output modes: eight main draws/189,656 triangles in both, one resolve draw/two triangles only in the linear mode. This focused source-bound smoke is not another performance sample.

Serve the browser folder, enter `?backend=webgl2&shadowAtlasSize=1024` (or WebGPU for optical/functional comparison) and click Open. The reference renderer uses four atlas tiles, so a 1024-pixel atlas gives each light a 512-pixel tile. The native host's single target is 512 pixels. Both game buffers and the camera aspect are 960×540 and 16:9. The mobile reference uses the actual dynamic viewport, not a cropped 100vh stage. The two browser canvases and the native single composited target are intentionally different implementations. Native QA fixes its `GLSurfaceView` holder at 960×540 after the first ready callback, then verifies the actual surface buffer size before sampling. Do not alter system refresh, brightness or device density as a shortcut. Normal production applications retain their natural surface size.

For identical linear-sRGB world blending intent, optionally use `?backend=webgl2&shadowAtlasSize=1024&worldOutput=linear-srgb`. This reference-only path renders into the existing sRGB `RenderTarget3D`, then explicitly resolves to the canvas with one GPU draw/two triangles. It does not add a native renderer API, CPU readback or a second color transform; direct remains the default. The current optional path is WebGL2-only and non-post. On actual desktop RTX, the optional pink panel was RGB 238/186/196 versus direct 255/213/216 and earlier Fold7 native 237/186/195; other eight probe medians were unchanged by the browser switch. This is the desktop controlled output-policy check, separate from the later mobile ABBA measurements below.

Use the existing [native packaging guide](native-portable-project.md) to export the same project with the trimmed V8 Android Release AAR. For equal-buffer measurements only, an isolated test Activity may call `holder.setFixedSize(960,540)` on its own `GLSurfaceView`. This is not a production requirement or a claim that browser chrome has the same physical placement as a native window.

For production quality profiles, the game may choose authored resolution, reflection/shadow/particle budgets and the supported post options. `nativeFrameRate` is an opt-in target, not a measured refresh guarantee. On the independently admitted GLES scene-scale/post profile, `nativeWorldSceneScale(viewport, ratio)` keeps the foreground UI at physical resolution while changing the World3D target. Existing low/mid/high authored game settings and their device measurements should determine a profile. The current [automatic thermal limits](rsdk-native-full-runtime.md) apply independently of that choice. A same-quality benchmark fixes these choices before recording.

## Physical Android short comparison

Galaxy Z Fold7, Android 17, Chrome 158, trimmed V8 15.8.62.52 (GLES3). A/B/B/A is browser/native/native/browser, four 45-second foreground observations with a 12-second warmup and isolated device lease. A separate actual Windows Edge 158 RTX 5090 check confirmed the 960×540 buffers and eight main-view draws/189,656 main-view triangles in WebGL2 and WebGPU; the 4.3 ms rAF p95 is a desktop callback measurement, not GPU time.

| Case | Reference frame-loop / native successful-submit counter delta | Browser rAF p95 | Native CPU submit interval p95 | Package PSS snapshot at end |
|---|---:|---:|---:|---:|
| Browser A1 | 2,724 | 16.7 ms | unavailable | 220,545 KiB |
| Native B1 | 5,478 | unavailable | 9.921 ms | 206,018 KiB |
| Native B2 | 5,482 | unavailable | 9.958 ms | 214,739 KiB |
| Browser A2 | 2,729 | 16.7 ms | unavailable | 208,027 KiB |

Native timing covers only the first 180 CPU submissions after 30 warmup frames, explicitly rearmed after the 12-second warmup. Generation p95 was 1.353/1.365 ms, copy p95 0.038/0.070 ms. The historical direct reference counted its completed frame-loop iterations even if World3D returned false; there is no assertion that every such iteration submitted a world draw. The public reference now excludes refused World3D draws from its counter. This proves native producer throughput and measured bridge overhead, not that the display presented twice as many frames. The native profile does not request an explicit frame-rate cap; host scheduling differences contribute to the observed frame counts. Chrome package-wide PSS may include other tabs, unlike the isolated native package; do not infer whole-game memory savings. The USB-powered device is not an energy meter.

The initial comparison used incompatible camera projection and the browser's default 2048 shadow atlas. It was not accepted for like-for-like performance. The corrected fixed pose shows equivalent framing, material presence, depth order, fog, shadow and the full HUD with the same authored quality settings. Normalized ground spans agree within 0.0002; sampled HUD/background/white and blue panels match, floor and barrel medians differ by at most two channels. The pink layered cutout/additive plate differs materially (browser RGB 255/213/217 versus native 237/186/195). Source inspection identifies different output-space policies: the direct browser renders tone-mapped sRGB values and blends encoded RGB, while native renders linear values into an sRGB attachment and lets hardware encode after blending. This is not evidence of a wrong opacity; exact cross-host photometric parity is not claimed. Physical view scaling/chrome and renderer architecture differ, so cross-host pixels are not asserted equal.

Four actual 30-second Android FrameTimeline traces and direct SurfaceFlinger latency reads were also attempted. The device did not expose a usable exact game-owned SurfaceView-to-display present mapping: browser traces contained 3,615 actual rows each with 1,807 layer labels but no exact SurfaceView/process owner; native traces contained 3,618/3,619 actual rows, only one named layer each and no exact app label/owner. Direct latency yielded zero valid timestamps. The application counts and browser callback intervals remain usable, but physical presented p95, GPU duration and energy are explicitly unavailable. Do not fill these columns with the different CPU or callback metrics.

## Same-output Android short comparison

After a first Chrome USB debugging discovery timeout before sampling, an ordinary Chrome foreground launch restored the connection. The exact same native APK and the optional linear-sRGB browser build completed all four 45-second A/B/B/A observations. The browser reported eight main draws and 189,656 main triangles plus one resolve draw/two triangles. Both buffers remained 960×540. The native producer timing again covers 180 samples, not actual presentation.

| Case | Accepted world-draw / native successful-submit counter delta | Browser callback p95 | Native CPU submit interval p95 | Final package PSS |
|---|---:|---:|---:|---:|
| Browser A1 | 2,720 | 16.7 ms | unavailable | 207,441 KiB |
| Native B1 | 5,480 | unavailable | 9.842 ms | 217,363 KiB |
| Native B2 | 5,474 | unavailable | 10.019 ms | 216,491 KiB |
| Browser A2 | 2,724 | 16.7 ms | unavailable | 206,296 KiB |

Native generation p95 was 0.940/1.156 ms and copy p95 0.037/0.042 ms. Nine fixed-pose normalized 7×7-pixel median probes show a maximum cross-host channel difference of 3 (barrel surface); the formerly divergent pink panel is RGB 238/186/195 vs 237/186/195 (difference 1). Six probes are exact and the projected ground range differs by less than 0.0002. Thus the output-policy mismatch is corrected for this bounded workload, not every shader/pixel. Neither package PSS nor different timing domains prove a native resource or presented-frame advantage. Reuse this comparison and the existing sustained run rather than repeating it solely to obtain a favorable number.

## Sustained run

The same authored-quality direct reference and native fixture each ran for 600 foreground seconds on Fold7, without changing game data or quality controls. The browser recorded 36,193 frame-loop counter increments (historical direct-path scope), rAF p95 16.7 ms; the native recorded 72,443 successful submissions and a bounded rearmed CPU-submit interval p95 of 10.005 ms (generation 1.214 ms, copy 0.041 ms). These remain different host metrics, not actual display presentations.

Ten per-minute package PSS samples showed browser 210,158–214,442 KiB (first 210,719; final snapshot 210,546). Native started at 184,669 KiB, peaked at 221,959 KiB, fell to 202,296 KiB by the ninth minute, and finished at 186,332 KiB. This is observed rebound, not proof of every allocation being freed or long-run behavior of other games. Native geometry-batch bridge bytes remained exactly 669,492 throughout steady motion. When the paused reference pose went to background and returned, the context count advanced 1→2; geometry was reintroduced exactly once (cumulative 1,338,984 bytes), all seven pages restored and the actual surface crop hash was identical. Android Back exited the test Activity. The browser closed and reopened the same route with a fresh valid frame. The native packet/page evidence from earlier focused lifecycle tests remains separately relevant.

See the [sanitized physical device receipt](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/rsdk-native-performance-baseline-20261130.json) for source identity, timing domains, memory/thermal trails, and failed/unavailable presentation mapping. This sustained run used the direct browser blend policy; the optional linear-sRGB output has its own controlled receipt and must not be substituted for this run. A signed physical iOS/HarmonyOS run and independent power measurement are not inferred from source compilation, simulator execution or Android results.
