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

## Evidence and boundaries

Actual Windows RTX 5090 Laptop, ANGLE D3D11 GLES3, 144×96 surface: seven states, exact full-surface ETC2/RGBA color, linear AO and cutout equality (maximum channel difference zero), same-slot replacement and restoration, three fresh-context recoveries byte-identical. Color-only and data-only sources refuse the complementary missing role; truncated replacement, forged HUD and released HUD refused, with zero texture payload after release. No steady geometry batches needed. For a 256×256 texture the ETC2 packet (all authored mips, single transport) is 87,428 bytes versus 262,144 raw RGBA base bytes. Accounted native payload for both roles is 174,816 versus 961,192 bytes (RGBA base plus two generated mip views). This is API payload/renderer accounting, **not measured driver allocation, power, phone throughput or frame-time improvement**. See [device record](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/rsdk-native-compressed-etc2-20261130.json).

The hosted Metal test has the same synthetic fixture and conditionally checks unsupported-family refusal; it does not imply physical iPhone acceptance. Android/HarmonyOS mobile GPU and real compressed game assets remain separate tests. Current scope does not cover other compression formats, new replay transport, or automatic browser/native format selection.

Format references: [Khronos KTX2 specification](https://registry.khronos.org/KTX/specs/2.0/ktxspec.v2.html), [Khronos ETC2/EAC OpenGL ES texture formats](https://registry.khronos.org/OpenGL/specs/es/3.0/es_spec_3.0.pdf), and [Apple Metal feature-set tables](https://developer.apple.com/metal/Metal-Feature-Set-Tables.pdf). Implementation and test blocks are first-party.
