# Native ETC2 compressed world textures

[简体中文](../../Cns/docs/rsdk-native-compressed-etc2.md)

The independently negotiated capability `world3d.compressedEtc2` v1 admits **authored ETC2 RGBA8/EAC mip chains**, without changing the existing RGBA image API or World3D frame versions. Android and HarmonyOS require the native GLES3 renderer and its versioned upload operation. iOS also requires a Metal device reporting Apple GPU family 2 or newer. The static export report describes the selected source profile; the game-side host capability is the actual device negotiation. Older hosts and unsupported Metal devices refuse rather than silently decoding or changing quality. The browser reference adapter does not advertise this native-only upload operation.

Declare `world3d.compressedEtc2` in the shared game requirements. A caller can keep a separate uncompressed resource route for hosts that do not provide it.

```js
import {Texture3D} from '@egret/engine/world3d';
import {loadPortableKtx2Page} from '@egret/native-world3d';

const {page, source} = await loadPortableKtx2Page(host.assets, 'rock.ktx2', {
  slot: 7, worldColor: true, signal: host.signal
});
const map = new Texture3D(source, {colorSpace: 'srgb', flipY: false});
// Return page in the game's immutable world page set; bind map to its material.
```

The loader reads a bounded packaged stream (8 MiB), honors cancellation, validates non-overlapping exact mip and metadata spans and uses the existing World3D KTX2 parser. Accepted payloads are explicit Vulkan ETC2 RGBA8 UNORM or SRGB (151/152), 2D, one face, no supercompression, complete authored mips through 1×1. It does not transcode Basis/UASTC/ETC1S, process arbitrary KTX metadata transforms, import compressed GLB textures or automatically convert existing PNG/JPEG/WebP assets. The returned colorSpace identifies the file's declared transfer function; choose explicit color or linear material roles appropriate to authored channel semantics. With already available compressed World3D source pixels, use `createPortableCompressedPage(slot, source, {worldColor:true, worldData:true})`. The packet captures a copy of the authored mip bytes once.

The ECP1 packet has five little-endian u32 words: magic, dimensions, level count and role mask (1 sRGB color, 2 linear data), followed by 16-byte blocks in complete descending mip order. Each edge is 1–4096, at most 16 MiB logical RGBA per page, and total 64 MiB logical atlas as before. Packet size is bounded to 6 MiB. The renderer budgets committed texture payload bytes under its existing 64 MiB residency limit, including candidate and prior generations during replacement. A compressed page can hold color and linear views at the same slot but has no HUD texture or generated RGBA mip chain. The world and HUD share slot ownership; a world-only slot cannot be drawn by 2D. Native compressed replacements validate all required roles before retiring the old generation. Slot release clears both role views. Device recovery republishes immutable bytes and a full retained frame. Android tape recording still explicitly refuses this compressed page type; the existing RGBA tape format is unchanged.

## Automatic residency on Android and iOS

A composable World3D session may now shorten the GPU mip chain of a world-only page captured by `createPortableCompressedPage` or `loadPortableKtx2Page`. This requires the host to support compressed pages, adaptive sampling and the independent bridge response `worldTextureResidencyVersion() === 1`. Games already using these resources need no new capability declaration. Older hosts, HarmonyOS, diagnostics sessions, ordinary RGBA or HUD pages and caller-defined packet providers keep their existing behaviour. The original immutable compressed bytes remain available for recovery. No pixels are resampled.

The session starts reducing visible textures when its estimated page payload exceeds 32 MiB and automatic quality has fallen. A 512-pixel shorter edge allows omitting one level. At low quality an edge of at least 1024 permits two. The finest visible request wins across colour and data roles, including mirror and shadow draws. A protected material, a touched texture or a nondefault sampler requests the full chain. Once the estimate falls to 32 MiB the session stops reducing. Visible pages regain detail as demand rises or as the total at full resolution falls to 24 MiB. Android counts ordinary base images conservatively because it may create extra views later. Native allocation checks still include those views.

Each validated frame may request one optional replacement. The full chain across both roles must fit in 8 MiB and the old and new allocations together with other resident pages must fit in 64 MiB. A fresh publication cannot be replaced again that frame. Android passes only a slot and level after the initial transfer. The GL thread selects from the immutable source held by the queued frame. Metal receives a complete ECP1 packet for the chosen chain. A refused same-source switch keeps the previous allocation, with a retry delay of 120 validated frames or Android page synchronizations. Restoration can therefore lag demand when memory or the upload budget is tight. Recovery of an encoded frame does not advance the selection.

On 2026-12-13, the macOS 27.2.1 Metal test on Apple M4 Pro (`node runtime-sdk/ios/check-metal-project.mjs`) reported 2,796,256 → 174,816 → 2,796,256 resident payload bytes for a 1024×1024 dual-role chain reduced to 256×256 and restored. A truncated replacement preserved the short chain. Controlled Android and iOS sessions exercise pressure, recovery, shared consumers, role changes, refusal and old bridges in `runtime-sdk/project/world-texture-residency.test.mjs`. Android JVM checks exercise the direct buffers used for level selection. These checks establish renderer accounting and protocol behaviour. Physical phone memory and frame time remain unmeasured.

## Evidence and boundaries

Actual Windows RTX 5090 Laptop, ANGLE D3D11 GLES3, 144×96 surface: seven states, exact full-surface ETC2/RGBA color, linear AO and cutout equality (maximum channel difference zero), same-slot replacement and restoration, three fresh-context recoveries byte-identical. Color-only and data-only sources refuse the complementary missing role; truncated replacement, forged HUD and released HUD refused, with zero texture payload after release. No steady geometry batches needed. For a 256×256 texture the ETC2 packet (all authored mips, single transport) is 87,428 bytes versus 262,144 raw RGBA base bytes. Accounted native payload for both roles is 174,816 versus 961,192 bytes (RGBA base plus two generated mip views). This is API payload/renderer accounting, **not measured driver allocation, power, phone throughput or frame-time improvement**. See [device record](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/rsdk-native-compressed-etc2-20261130.json).

The hosted Metal test has the same synthetic fixture and conditionally checks unsupported-family refusal; it does not imply physical iPhone acceptance. Android/HarmonyOS mobile GPU and real compressed game assets remain separate tests. Current scope does not cover other compression formats, new replay transport, or automatic browser/native format selection.

Format references: [Khronos KTX2 specification](https://registry.khronos.org/KTX/specs/2.0/ktxspec.v2.html), [Khronos ETC2/EAC OpenGL ES texture formats](https://registry.khronos.org/OpenGL/specs/es/3.0/es_spec_3.0.pdf), and [Apple Metal feature-set tables](https://developer.apple.com/metal/Metal-Feature-Set-Tables.pdf). Implementation and test blocks are first-party.
