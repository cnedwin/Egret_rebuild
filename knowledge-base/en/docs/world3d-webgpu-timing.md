# Measuring GPU time in World3D WebGPU

English | [简体中文](../../Cns/docs/world3d-webgpu-timing.md)

Use `measureFrame` on the concrete [World3D renderer](world3d.md) from `@egret/engine/webgpu/world3d`. As on WebGL2, the callback runs synchronously and may draw several views. Nested measurements and promise-returning callbacks raise `WORLD3D_INPUT_INVALID`. Ordinary rendering and CPU-only measurements allocate no timestamp queries.

```ts
const frame = renderer.measureFrame(() => {
  renderer.render(scene, camera);
}, { gpuTiming: true });

// In a later animation frame, poll again if samples are still pending.
renderer.pollFrameTimings();
const span = frame.gpuTime;
if (span.status === 'ready') console.log(span.milliseconds);
console.log(frame.gpuCoverage);
for (const pass of frame.allPasses ?? frame.passes) console.log(pass.viewIndex, pass.stage, pass.gpuTime);
```

Use `frame.passes` for tables keyed by the 7.6 set of stages and kinds. For every submitted pass in order, use `frame.allPasses ?? frame.passes`. The complete list also covers custom post passes (`stage` is `post-pass`, `label` is the key), effects, upscaling, features and compute. Draw calls, triangle counts, coverage and the frame interval always cover the full measurement.

Starting another measurement also polls. Keep the frame and read its properties again. Each timing value is an immutable snapshot. The entry exports the types `WebGPUFrameMetrics3D`, `WebGPUFramePass3D`, `WebGPUTiming3D` and `WebGPUStage3D`.

The WebGPU renderer normally times up to 64 passes per measurement. For an upload with 98 passes, request `renderer.measureFrame(draw, { gpuTiming: true, gpuPassLimit: 128 })`. The optional limit is an integer from 1 through 256. A bad value raises `WORLD3D_INPUT_INVALID` before drawing. The next measurement without a limit again uses 64. Only idle slots grow. A larger slot may stay allocated for reuse until reset or disposal. Up to four frames can be in flight, with at most 512 queries and two 4096-byte buffers per slot. The limit alone never enables GPU timing.

## Reading a sample

A renderer requesting its own device requests `timestamp-query` when the adapter offers it. A borrowed device must already have the feature enabled. The renderer adds start and end writes to its own [WebGPU render pass descriptors](https://www.w3.org/TR/webgpu/#dictdef-gpurenderpassdescriptor). It resolves the written pairs once per measured frame and maps a staging buffer asynchronously. Neither rendering nor polling waits for the queue.

- Each pass records its view, stage, size, draws, triangles and CPU encoding time. Stages distinguish mip generation, shadow atlas, depth prepass, outline mask, color, transmission, depth resolve, SSAO, depth of field, individual bloom levels, composite, FXAA and draws after post-processing. A shadow atlas is one pass with the tile sizes in `shadowMapSizes`.
- Frame CPU time covers renderer view calls. The GPU span runs from the first submitted pass start to the final pass end, including gaps between submissions. Uploads before the first timestamp, presentation and display latency lie outside this interval. The frame can have a positive span even when some short passes have identical endpoints.
- `gpuCoverage.validRatio` is ready passes divided by all requested passes. Pending and missed samples stay in the denominator. With no requests the ratio is `null`. For a series of frames, count ready spans separately and divide by the number of attempted frames.

| Status | Meaning |
| --- | --- |
| `ready` | Positive interval in milliseconds. Subtract 64-bit timestamps before converting to a number. |
| `equal`, `inverted` | Same tick or reversed order. Neither has a duration. A reversed sequence also invalidates the span. |
| `disabled`, `unsupported` | GPU measurement was off or the current device lacks the feature. |
| `pending` | Poll on a later turn. |
| `busy`, `overflow` | All four slots are occupied, or the frame exceeded its timed pass limit. Drawing continues. A partial set of pairs never yields a complete span. |
| `unavailable`, `context-lost` | Empty capture, missing timestamp, allocation or readback failure, or disposal before publication. Device loss reports `context-lost` for outstanding samples. |

Loss and disposal retire the query sets and buffers. A late map cannot publish results for a replacement device. After `restoreDevice()` the next measurement checks the new feature set.

## Reproduction and scope

After building the workspace, run the controlled tests and the optional local Edge check separately.

```text
node --test tests/world3d/world3d-webgpu-timing.test.mjs
node tests/world3d/world3d-webgpu-timing-browser.mjs <absolute-playwright-directory> <fresh-absolute-output.json>
```

The browser check uses a fresh headed Edge process, default flags and local assets. It reuses three scenes from `tools/world3d/cases.mjs` and the local probe's alternating off/on/on/off schedule. It uses the public timing API without replacing GPU methods. The JSON contains each frame, status counts, valid ratios and positive-only P50/P95 in milliseconds. A percentile without a positive sample is `null`.

On 2026-12-11, Windows Edge 158.0.4370.61 with Node 26.7.0 and Playwright 1.63.0 reported a non-fallback NVIDIA Blackwell adapter. Each 960 × 600 scene had five warmups and 36 measurements per mode. Before, control and timed pixel hashes agreed within each scene.

| Scene | Ready spans / attempts | Ready passes / attempts |
| --- | --- | --- |
| shadows | 13/36 | shadow 3/36, color 5/36 |
| pointShadows | 10/36 | shadow 0/36, color 7/36 |
| postProcess | 36/36 | color 5/36, bloom down 4/180, bloom up 6/144, composite 3/36, FXAA 2/36 |

The final run returned 59/108 positive spans and 35/576 positive pass samples. The remaining intervals were equal ticks. The JSON receipt has SHA-256 `61a011f35545ab8c6e5fe316e93a6529541eda8881a94f17b7b4957bce1b132b`.

An early probe assertion expected six point-light faces. The shared planner uses four tetrahedral faces, verified in the corrected run. A separate burst reported `overflow` at pass 33 and `busy` on the fifth frame while still drawing. Destroying a test device during readback produced `context-lost`. A replacement without timestamps reported `unsupported`, and the next renderer-owned device enabled timestamps and reproduced the same pixels.

These results check behavior on one adapter. The low share of positive intervals limits comparisons. They establish neither a speedup nor physical GPU failure recovery, mobile support or release acceptance.
