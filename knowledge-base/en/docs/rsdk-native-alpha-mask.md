# Native UI alpha masks

[简体中文](../../Cns/docs/rsdk-native-alpha-mask.md)

The independent `ui.alphaMask` capability extends existing EGR6 isolated effects without changing the base packet identity or old SDK API. Native hosts advertise real `projectMaskVersion() >= 1`; older hosts reject mask requests. Declare the capability in the game manifest and use the existing Sprite effect:

```js
panel.renderEffect = {
  alphaMask: bitmap,
  maskRect: { x: 0, y: 0, width: 272, height: 320 },
  blurRadius: 1
};
```

The developer publishes the mask bitmap's owned image as a resident texture page. The optional EGR6 effect-enter flag 8 includes exactly 44 extra bytes: page slot, six affine float32 coefficients mapping stage to local coordinates, and four float32 rectangle fields. The final premultiplied filtered result is multiplied by the nearest source alpha in the half-open mask rect. It works with transformed effect groups, color matrix, blur and existing glow paths, including 3D HUD. A missing or released mask page is refused rather than ignored, and replacement uses the existing page ownership and generation restore. No extra target grows the existing bounded group budget.

The alpha-mask sample is `runtime-sdk/examples/alpha-mask-ui`. Use the existing native exporter and the same shared browser reference. Tap the left control to replace a mask, the right for rotation, scale and blur. The old page handle must not release a newer owner of the same slot.

## Evidence

[Device record](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/rsdk-native-alpha-mask-20261130.json). Actual Windows RTX 5090 ANGLE GLES3: five fixtures including 3D HUD, 30 analytical pixel probes, maximum channel error 1; absent/released pages reject, zero-alpha replacement clears, recovery is exact and world geometry retires. Fold7 trimmed V8 Release APK: the mask swap changes 274,428 of 1,270,080 compared panel pixels; affine/blur changes 372,979. Background recovery, return to original mask and reopening are exact. Browser WebGL2 and WebGPU swap, tilt and clear agree in their comparison counts and restore exactly. An adapter configuration mistake initially left effects disabled; the correct shared-host enableEffects parameter fixes both backends. Harmony commercial unsigned ARM64 HAP built (3,255,008 bytes). Hosted Metal fixtures run in CI; physical iPhone/HarmonyOS remain unqualified.

This is a bounded alpha-mask feature, not full arbitrary rotated clipping, all UI behavior, general R3 completion or native performance superiority.

Final [#650 Apple job](https://github.com/cnedwin/Egret_rebuild/actions/runs/46392485109/job/141758127143) at 2bad20ce on Apple Paravirtual Metal passed all 22 baseline frames / 4,196 probes and five alpha-mask frames (nearest, transformed masks, post-filter coverage, resident geometry and recovery). The hosted simulator gate passed. No physical iPhone or HarmonyOS acceptance is inferred.
