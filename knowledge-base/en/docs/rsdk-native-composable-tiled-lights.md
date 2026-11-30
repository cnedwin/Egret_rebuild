# Native World3D tiled point lights (composable v10)

[简体中文](../../Cns/docs/rsdk-native-composable-tiled-lights.md)

The first eight point lights retain the existing direct LIT1 path. World3D scenes can independently opt into the remaining ranged point lights chosen by the renderer-neutral render list, including an active planar reflector’s own camera ranking. Transparent geometry, shadow receivers, ordinary materials, texture samplers, post-processing and resident geometry retain their existing contracts. Directional shadow tiles do not become point shadows. Spotlights and dropped scene-light lists are not admitted.

```js
const world = createPortableWorld3D(() => ({ scene, camera }), {
  composableWorld3D: true,
  composableLighting: true,
  composableTiledLights: true,
  residentGeometry: true,
  streamGeometry: true
});
// declare world3d, world3d.composable, world3d.composableLighting
// and world3d.composableTiledLights in defineSharedGame.
```

The native bridge must actually report worldComposableVersion() >= 10; a declaration alone cannot admit a TIL1 packet. Android, iOS and HarmonyOS use the same profile and are independently verified. An unshaded material continues to ignore all lights. Existing games with eight or fewer selected point lights keep their previous LIT1 bytes when the mirror selection is unchanged.

## Wire and bounded execution

TIL1 is typed WFX1 section order 10, following the existing material, post, sampler and trusted hook sections. Its 20-byte header contains magic, main tiled-point count, mirror-present flag (0/1), mirror direct count and mirror tiled count. Each subsequent row is seven finite float32 values: position xyz, positive range for tiled lights (direct range 0 is still allowed), linear RGB radiance. Rows follow main tiled, mirror direct and mirror tiled order, with at most 256 extra points and eight direct points per view. When a mirror is active and TIL1 is needed, its direct and extra lists are both explicit. Existing LIT1 header and C lighting descriptor are unchanged. All frame, geometry and auxiliary byte limits remain unchanged. Same-tick recovery retains the captured light lists.

Each backend constructs the tile table for its physical viewport from the same validated native data, using a conservative projected range cube. A cube reaching behind the eye covers the view; one entirely behind is excluded. Tile size starts at 32 pixels and doubles if needed to fit at most 4096 tiles. Each tile accepts the first 32 ranked lights, with 16384 total indices across all tiles, matching the bounded browser lighting policy; these limits can omit excess local contributions just as on the Web. The shader visits only the existing direct eight and up to 32 tiled candidates per fragment and uses the same distance falloff, normal, material and light calculation. Tile-origin selection occurs before quantization to handle partial edge tiles. Reflection viewport and camera have independent point selection and table; its directional-shadow behavior stays unchanged.

A fixed 512 × 17 RGBA32F table is 139264 bytes per view, at most two scoped tables. The native cache retains exact light rows, projection and physical size. GLES3 allocates a context-owned texture and updates subimage storage only on a new or unconfirmed table; it reuses unchanged confirmed data and retires resources with the world. Metal consumes the same Rust-built layout through a borrowed EgretTiledLights3D descriptor (egret_world3d_get_tiled_lights, main=0/mirror=1) and reuses immutable per-view buffers by revision. Changed revisions never overwrite queued data. Lack of real-device performance measurement means these bounds are not a frame-time guarantee.

## Evidence (2026-11-30)

On Windows NVIDIA GeForce RTX 5090 Laptop GPU (ANGLE GLES 3.0 / D3D11), the self-authored fixture runtime-sdk/ios/tiled-light-metal-fixtures.mjs drew ten states at 145 × 97 with a separate 81 × 65 reflector. Images from a single relevant direct point and the same light moved into the ninth tiled position were byte-identical. Moving the tiled light changed 2916 pixels; the direct counterpart and later reentry matched exactly. Adding 16 irrelevant camera-local lights forced two distinct main/mirror rankings, including nine overflow lights in each, while the complete image matched the original direct view byte for byte. Removing the relevant light changed 5805 reflected/main pixels and reentry restored the original. Five independent-context recoveries were byte-identical. Geometry resident payload was 296 / 2072 bytes for the two suites; subsequent geometry batches were zero; a standalone HUD retired both. See [measurement record](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/rsdk-native-composable-tiled-lights-20261130.json).

The shared fixture is included in the Metal project check. The Windows GLES result, Java tests and Android/Harmony ARM64 cross-checks do not substitute for Apple, Android or Harmony physical-device performance or complete game qualification.
