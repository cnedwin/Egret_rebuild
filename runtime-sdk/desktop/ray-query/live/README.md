<!-- SPDX-License-Identifier: Apache-2.0 -->
# Live DXR reflections and sun shadows on Windows

[简体中文](README.zh-CN.md)

This optional x64 library keeps a static scene on the desktop WebGPU host's D3D12 adapter. A synchronous call produces a small RGBA8 image per perspective view. Use the [batch CLI](../README.md) for individual ray hits and barycentrics.

## Build and verify

Use PowerShell at the repository root with x64 Node.js supporting `import.meta.dirname`, Visual Studio MSVC x64 C++ tools and a Windows SDK with DXC for `cs_6_5`. The library embeds DXIL and uses the dynamic MSVC runtime (`/MD`).

```powershell
$src = 'runtime-sdk/desktop/ray-query/live'
$out = Join-Path $env:TEMP ('egret-live-' + [guid]::NewGuid())
node "$src/build.mjs" $out
node "$src/build.mjs" $out --check
& "$out/verify-live.exe" --hardware
```

The first command builds `egret_live.lib`. `--check` links the C ABI verifier and checks invalid inputs offline. Only the last command opens a GPU. It requires DXR 1.1 and shader model 6.5 on local hardware. WARP and remote adapters are excluded. Exit 2 means unavailable. Exit 0 verifies mirror clipping, moving light and camera, shadow visibility, independent switches and a 17×9 → 9×5 → 1×1 → 17×9 round trip on one scene. This checks correctness at small sizes. Measure game performance separately.

## Link the host

With the [desktop host prerequisites](../../README.md) and Rust x86_64 MSVC, set `$scene` to an absolute scene directory built by [webgpu/prepare.mjs](../../webgpu/prepare.mjs). The [host build](../../host/build.rs) reads the absolute archive directory at compile time. Rebuild after changing the library. Without this opt-in the binding is absent.

Run Cargo inside the host directory so it picks up the Windows ANGLE configuration used by the compatibility backend. The DX12 scene can also use --library-dir followed by the absolute directory of the DXC libraries.

```powershell
$previous = $env:EGRET_LIVE_RAYS_DIR
try {
  $env:EGRET_LIVE_RAYS_DIR = $out
  Push-Location -LiteralPath runtime-sdk/desktop/host -ErrorAction Stop
  try {
    cargo build --locked --release --target-dir "$out/host"
    if ($LASTEXITCODE -ne 0) { throw "cargo build ($LASTEXITCODE)" }
  } finally {
    Pop-Location
  }
} finally {
  $env:EGRET_LIVE_RAYS_DIR = $previous
}
& "$out/host/release/egret-desktop.exe" --backend dx12 --scene $scene
```

After configuring the main canvas, pass `globalThis.EgretDesktop?.liveRays` as `host` to [createLiveRays3D](../../../../packages/engine/rendering/world3d/LiveRays3D.ts). Supply the first directional light, a millisecond clock and the selected water or opaque shadow receivers. Call `prepare(camera)` during loading, `update(camera, { level })` before the main render, `invalidate()` after static changes and `dispose()` on exit. Fall back to raster if unavailable. Vulkan and browsers do not expose this DXR path.

## Direct bridge

- `probe()` reports availability and a reason on failure. The host requires the actual canvas adapter's nonzero LUID when opening. Dedicated MiB is capacity. Local usage, when available, covers the process on this adapter.
- `open(positions, albedo, width, height)` copies fixed, unshared Float32Arrays for 1–4,194,304 opaque two-sided triangles. Supply nine world XYZ values and three linear RGB values in [0,1] per triangle. Exclude water. The engine wrapper defaults to a tighter 524,288 triangle budget. One scene per page, maximum 640×400. The static BLAS and TLAS survive changes of camera, sun and resolution.
- `frame(params, out)` takes 24 float32 values and a fixed, unshared Uint8Array of exactly the original width × height × 4 bytes. Call serially. All vectors below use unit directions and the camera axes must be orthogonal.

| Float indices | Values |
| --- | --- |
| 0–3 | Eye XYZ, horizontal water Y |
| 4–7 | Forward XYZ, tangent of half the vertical field of view |
| 8–11 | Right XYZ, aspect ratio |
| 12–15 | Up XYZ, maximum distance |
| 16–19 | Direction to sun XYZ, angular radius in radians |
| 20–23 | Reflection 0/1, shadow samples 0/4/8/16, skip backlit faces 0/1, packed extent |

Keep index 22 at zero for two-sided leaves or strong normal maps. Enable only when raster lighting rejects backlighting. Index 23 is zero for the original size or `w + 1024*h` with both dimensions positive and within the original bounds. Read only `out.subarray(0, w*h*4)`, tightly packed from the top row. The static snapshot omits animated deformation and transparency.

Interpret RGB and alpha independently, using the original byte values before filtering.

- RGB holds linear, single-bounce mirror shading. All zeros mean disabled or no hit. A hit has at least 1/255 per channel, including a black surface.
- Alpha 0 leaves the raster shadow intact. It means disabled, no eligible hit in range, or a skipped backlit surface. If a filtered foreground object could expose a different hit behind it, exclude that foreground receiver from composition. The snapshot carries no ID for omitted surfaces.
- Alpha 1–255 stores `1 + round(254 * visibility)` for the real camera's first hit. Decode with `(A - 1) / 254`. Fully blocked, half visible and fully lit are 1, 128 and 255. Reject invalid samples before interpolating visibility.

`frame` returns `{gpuMs}` for the compute dispatch. A valid image can return `{gpuMs: null}` when timestamps are unavailable or invalid. The wrapper's `bridgeMs` already includes fence waiting and readback. Do not add these times. Measure startup, renderer upload and presentation separately.

Call `close()` before replacing a scene or leaving the page. Reopen after device changes. Invalid arguments preserve a valid scene. A failed GPU call retires it. Fence waits allow 30 seconds for construction and 200 ms per frame. In-flight resources remain owned until completion or device loss. See [live.h](live.h) for ownership and return codes.
