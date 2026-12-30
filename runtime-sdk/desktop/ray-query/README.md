# Windows DXR batch ray queries

[简体中文](README.zh-CN.md)

This experimental x64 tool traces a batch against a snapshot of opaque, two-sided world triangles. Use it to check visibility for a bake or find a reflection hit outside the camera frustum. A hit identifies a triangle and point. The caller supplies the materials, shading, lights and any subsequent rays.

The CLI runs as a separate process. It adds no runtime dependency or switch to the desktop player, a game package or the WebGPU renderer. Each invocation creates a D3D12 device, builds one triangle BLAS and one identity instance in a TLAS, then runs an inline DXR query per ray. A UAV barrier orders each build before its consumer and protects the shared scratch buffer. One copy and a fence precede readback. The process retains no scene or GPU cache between batches. Use batches for offline work. Per-frame tracing would require a persistent scene and device.

## Build and check

Use an existing Node.js installation with `import.meta.dirname`, MSVC x64 C++ tools and a Windows SDK with DXC supporting `cs_6_5`. Run the following in PowerShell from the repository root. Choose a new build directory outside the game and the checkout.

```powershell
$src = 'runtime-sdk/desktop/ray-query'
$out = Join-Path $env:TEMP ('egret-dxr-' + [guid]::NewGuid())
node "$src/build.mjs" $out
$exe = Join-Path $out 'egret-ray-query.exe'
node "$src/verify.mjs" $exe $out
```

The build embeds the compiled DXIL and statically links the C++ runtime. The first check exercises the file protocol without selecting a graphics adapter. The next check explicitly uses the GPU. It probes the adapter, traces 131 rays spanning three thread groups and checks closest hits, reversed directions, clipping, misses, distances and barycentric weights against known values. Each run writes its own directory with the inputs and `report.json`.

```powershell
node "$src/verify.mjs" $exe $out --hardware
```

## Use

```powershell
& $exe --probe
& $exe --validate .\rays.bin
& $exe --input .\rays.bin --output .\hits.bin
```

The caller must provide a new output path with an existing parent directory. Read it only after exit 0. Standard output is one JSON object. Check both the exit code and `mode`. A successful validation checks data only. A probe creates the pipeline but does not trace rays.

| Exit | Status | Meaning |
| --- | --- | --- |
| 0 | `ready` | `validate`, `probe` or `query` succeeded |
| 1 | `error` | Runtime, device, allocation, fence, readback or output error |
| 2 | `unavailable` | No eligible hardware path. The caller can choose an explicit CPU fallback |
| 3 | `invalid` | Bad command line, missing or invalid input |

Adapters are enumerated in DXGI high-performance order. Remote, software and WARP adapters are skipped. The first candidate needs D3D12 feature level 12.0, Options5 raytracing tier 1.1 and shader model 6.5. A pipeline error after this check is reported as an error. No software tracing is substituted. A query reports adapter identity and local LUID. `setupWallMs` covers hardware selection and pipeline creation. `batchWallMs` includes allocation, upload, builds, dispatch, synchronization, readback and cleanup of transient batch resources. These are CPU wall times, excluding file I/O. They do not measure GPU-only time or presentation latency.

## Binary format

All fields are little-endian with no padding. Each file starts with 16 bytes.

| Offset | Type | Meaning |
| --- | --- | --- |
| 0 | 4 ASCII bytes | Input `EGR1` or output `EGH1` |
| 4 | uint32 | Triangle count N, 1 to 1,048,576 |
| 8 | uint32 | Ray count M, 1 to 1,048,576 |
| 12 | uint32 | Reserved, zero |

**Input** contains N triangles followed by M rays. The exact length is `16 + 36*N + 32*M` bytes.

- Each triangle has nine float32 values, three vertices A, B, C in XYZ order. Resolve indices and transforms into a single world coordinate system. Retain a parallel table mapping each input triangle to its source mesh, instance and material.
- Each ray has eight float32 values in the order `ox oy oz tMin dx dy dz tMax`. The direction must be normalized within 0.0001 and `0 <= tMin < tMax <= 1e9`. Coordinates have absolute value at most 1e9. All values must be finite. Prefer a shared local origin for distant geometry.
- Set a suitable positive minimum distance or offset surface origins to avoid self-hits. Remove degenerate triangles before export. Hits at shared edges, coplanar ties or exact interval boundaries can depend on floating-point precision.

**Output** holds M records in ray order. Its length is `16 + 16*M` bytes. Each record contains a uint32 zero-based triangle index and three float32 values `t u v`. A miss is `0xffffffff` followed by three zeros. For a hit, `O + t*D` gives the world point and the vertex weights are `(1-u-v, u, v)`. With unit D, t is world distance. A hit can be behind the camera or outside the screen.

The CLI rejects an acceleration result or scratch request over 512 MiB per allocation. A 30-second fence timeout fails the batch. The maximum file counts bound memory but do not guarantee a particular driver, workload or triangle distribution will finish in time. Split large ray batches or reduce the static snapshot as needed. No alpha test, transparency, animated deformation, lighting or recursive reflection is evaluated by this tool.
