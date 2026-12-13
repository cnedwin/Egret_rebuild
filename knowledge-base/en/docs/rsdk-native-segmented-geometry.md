# Native segmented geometry

[简体中文](../../Cns/docs/rsdk-native-segmented-geometry.md)

The independent `world3d.segmentedGeometry` v1 capability admits larger immutable indexed meshes without widening the 2 MiB transport packet cap or changing their positions, normals, UVs, 4-joint/weight/color attributes, indices, topology, draw order, IDs, skin or instance transformations. The ordinary E3G1 profile retains its existing 16 MiB catalog and complete-record packet limits.

Require both `world3d.composable` and `world3d.segmentedGeometry` in the shared game definition. The host must offer its distinct native segment-version probe. Browser shared game reference rendering uses the original browser geometry rather than native wire chunks.

```js
createPortableWorld3D(currentView, {
  composableWorld3D: true, segmentedGeometry: true,
  residentGeometry: true, streamGeometry: true,
  skinning: true // only when the original game uses skin
});
```

E3DB streamed flag bit 2 (value 4) selects a 64 MiB aggregate catalog (including 12 bytes per authored geometry definition), a maximum of 128 distinct live/retained mesh identities and 16 MiB per complete mesh. The final draw packet is still at most 2 MiB and declares at most 128 ordered E3G2 packets. A large mesh consumes several packets. Even a delta must leave enough packets for full recovery of the visible set. Legacy E3G1 keeps its 64-mesh limit. Rebuild the native player and encoder together before using more than 64 identities. Each E3G2 packet contains eight little-endian u32 words: magic, target frame ID, transaction ordinal, total packet count, geometry ID, vertex count, index count and payload byte offset, followed by the original concatenated 68-byte vertex and u32 index bytes. Each non-final fragment uses the full 2 MiB minus 32-byte header payload; each final fragment has exactly the remaining span. An interrupted mesh cannot be followed by another identity. Bad counts, missing bytes, duplicate IDs, out-of-order/overlapping fragments, nonfinite attributes, invalid joints and out-of-range indices refuse. Legacy flags/ordinals and limits are unchanged.

Reassembly belongs to the native staging transaction, not a second game asset manager. Only one complete temporary mesh (maximum 16 MiB requested logical bytes) is reconstructed at a time and validated with the existing geometry parser; only then can GLES create mesh buffers or Metal copy validated descriptors. Candidate state (maximum 64 MiB requested logical bytes) remains separate from the confirmed generation (maximum 64 MiB). A failed or incomplete transaction destroys its candidate, preserves the confirmed predecessor, and never draws a partial mesh. Android retains individual bridge packets without joining them into an extra Java buffer; iOS and HarmonyOS pull one packet per native submission. Old 2D and normal frame admission remain independent. Returning to 2D, explicit trim and device restoration retain their existing ownership semantics. A camera/pose-only tick uses no geometry packets; same-tick recovery uses the immutable captured definitions rather than recapturing game state. Android recording still explicitly refuses streamed geometry; the existing tape format was not changed. This feature does not widen legacy portable GLB converter or asset admission limits.

Native diagnostics expose the committed vertex/index payload separately from the candidate definition payload and maximum requested single mesh assembly bytes within the current transaction. Prior and candidate payloads may coexist during replacement. GLES also retains its existing CPU mesh copy, and JavaScript owns authored/packed data and Android can retain queued packets; these counters are not total process, GPU allocation, driver memory or peak physical memory measurements.

## Verification

Actual Windows RTX 5090 Laptop, ANGLE D3D11 GLES3, original procedural high-density scene: five geometries including a skin and a two-row instanced mesh, 1,476,484 triangles. 54,229,556 bytes of complete definitions crossed in 27 E3G2 packets (54,230,360 total wire bytes), largest packet exactly 2,097,152 bytes. Committed vertex/index bytes were 54,229,496; largest single mesh and assembly peak were 13,974,516 bytes. The equivalent low-tessellation E3G1 control and high-density E3G2 scene were pixel-identical over the entire 144×96 surface before and after moving the camera, bone and instance. Motion sent zero geometry bytes and a 64-byte instance row update (64-byte GPU copy of unchanged row). Both fresh-context recoveries were exact. Incomplete final and wrong-offset packets refused; old pixels/mesh count stayed intact and retirement reduced resident and staged geometry to zero. See [device record](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/rsdk-native-segmented-geometry-20261130.json).

The hosted Metal fixture uses the same original scene and checks the reconstructed candidate, fallback predecessor, exact pixel comparisons, recovery and release. It is defined but not run on this Windows host. Android/HarmonyOS ARM64 source/C++ checks are not a physical mobile memory, performance or complete-game claim.
