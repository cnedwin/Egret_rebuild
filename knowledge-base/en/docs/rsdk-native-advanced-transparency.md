# Native World3D advanced transparency (composable v9)

[简体中文](../../Cns/docs/rsdk-native-advanced-transparency.md)

Normal-blended rigid instance groups preserve authored active-row order in addition to additive groups. An explicit blended draw marker allows linear material RGB and active instance RGB of 0–16, alpha and material opacity of 0–1, and an independent depth-write choice. Standard and Unlit materials are admitted by the existing surface policy. Geometry, row, packet and page limits do not change; a frame draws the same visible order supplied by the renderer-neutral render list. Ordinary blended draws keep depth testing. They cannot cast directional shadows. Skinned instance groups, per-row sorting, arbitrary material shaders and soft particles are not introduced by this revision.

```js
const world = createPortableWorld3D(() => ({ scene, camera }), {
  composableWorld3D: true,
  composableAdvancedTransparency: true,
  residentGeometry: true,
  streamGeometry: true
});
// defineSharedGame requirements include world3d, world3d.composable
// and world3d.composableAdvancedTransparency.
```

The runtime must negotiate actual `worldComposableVersion() >= 9`. Android, iOS and HarmonyOS export the same feature requirement. Revision 5 remains opt-in normalized additive particle RGBA, with depth writes disabled. An independently opted-in v9 adapter chooses the advanced marker for all of its blended draws, even if v5 was also enabled. Opaque and cutout group RGB remains normalized with opaque alpha. A nonblended opaque material can finish a fade with opacity still near one: opaque rendering ignores that scalar and keeps the historical wire bytes. Cutout validation is unchanged.

E3DB keeps its original 132-byte draw and variable instance lanes. Draw bit 6 identifies advanced transparency and is legal only with blend bit 2; bit 7 independently enables depth writes and requires bit 6. Instance row flags retain bit 0 for color presence, bit 1 for normalized additive v5, and add bit 2 for advanced transparency. The two row modes are exclusive; a group must match its draw. Native decoding revalidates the entire resolved color lane after delta assembly, so relabeling HDR or fractional retained rows cannot bypass the older rules. No new auxiliary table, second geometry store, sorting pass or full-frame copy is required.

The C query `egret_world3d_get_depth_write(world, drawIndex)` returns 1 / 0 or -1 for an absent draw. The existing blend and material descriptors retain layout. GLES3 selects its depth mask independently of the blend equation, and Metal selects its existing depth-stencil states independently of the blend pipelines. Recovery uses the original captured tick, keeping exact flags and complete immutable resident data.

## Evidence (2026-11-30)

On Windows with hardware NVIDIA GeForce RTX 5090 Laptop GPU, ANGLE GLES 3.0 / D3D11, the original programmatic fixture `runtime-sdk/ios/transparency-metal-fixtures.mjs` exercised five states and ten analytical RGBA probes (maximum channel error 1): group depth-write, ordinary depth-write, no depth-write, additive HDR and opaque return. Initial geometry batch 332 bytes, geometry resident 296 bytes, active instance row 80 bytes; subsequent geometry batches zero. Per-frame instance uploads 80/0/0/16/16 bytes. Each state used three real world draws, one instanced. Three independent device-context recreations recovered identical full images; the subsequent standalone HUD left zero geometry/row residency. See [measurement record](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/rsdk-native-advanced-transparency-20261130.json).

The shared fixture is also part of the Metal project test; Apple hardware and mobile gameplay/performance are separate acceptance, not inferred from Windows GLES3. Native host unit/cross-build results establish the stated protocol behavior, not a complete game.
