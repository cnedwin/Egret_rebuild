# RSDK composable native image-based lighting

English | [简体中文](../../Cns/docs/rsdk-native-composable-ibl.md)

RSDK v13 admits Egret World3D's existing CubeTexture3D environment lighting in a composable frame. This is an additive profile, not a new scene renderer or a claim of complete R4 parity. Native projects can use the same scene and material parameters as the browser, with a bounded CPU pixel resource representation.

```js
const cube = new CubeTexture3D(faces, {colorSpace:'srgb', mipmaps:true});
scene.environment = cube;
scene.environmentIntensity = 0.8;
material.environmentIntensity = 1.2;
const world = createPortableWorld3D(() => ({scene, camera}), {
  composableWorld3D:true, composableIbl:true,
  residentGeometry:true, streamGeometry:true
});
```

The manifest can require world3d.composableIbl along with the ordinary composable World3D path. Hosts expose it only if the native compositor actually probes revision 13 or later. The native page registry publishes the six authored, straight RGBA8 face sources in +X,-X,+Y,-Y,+Z,-Z order; the cube is a real GPU texture, not a replacement hemisphere. All faces must share one square power-of-two edge from 1 to 1024, a color or linear data view, clamp sampling, nearest/linear filters and explicit mip choice. Missing or compressed faces, disposed owner, unsupported sampler, and invalid intensity (outside 0–16) refuse rather than silently downgrading.

IBL1 order 13 carries a 60-byte little-endian header and one eight-byte row per final World3D draw. Same-tick recovery retains the original descriptor and page identities. The native cube material sampling matches the in-house Web Standard shader: diffuse irradiance from the normal at maximum mip, and specular roughness LOD with its analytical split-sum environment BRDF. Occlusion and scene/material intensity apply to both indirect lobes; unlit shading is unchanged. A declared planar reflection map suppresses the specular environment lobe even at zero reflection strength. Direct lights, shadow policy and the HUD retain their previous contracts.

GLES3 copies each matching GPU face through a bounded same-format blit; Metal uses an actual cube texture, blit slices and mip generation. The derived cube and authored faces share each platform's existing texture payload accounting. Face replacement and release invalidate the cube independently of script IDs, and device recovery rebuilds from the current immutable snapshot. No GPU readback is needed. Cube allocation is bounded and retirement is tied to submission and source owners.

An independent procedural scene exercised six distinct direction faces, sRGB/linear color roles, scene/material intensity, metallic reflection, an instanced draw, reflection suppression, unlit control, a mip average and asymmetric row orientation. On Windows RTX 5090 Laptop with ANGLE D3D11 GLES3, all 48 analytical probes across eight states differed by at most one RGB value; three fresh-context pixel comparisons were exact. Missing or wrong-role face was refused, slot replacement with unchanged script cube identity invalidated the old GPU cube, the no-mip/mip logical cube charges were 384/504 bytes, and final retirement returned geometry and texture payload to zero. This does not measure browser-native performance, driver memory, original-game parity or sustained power. [Hardware receipt](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/rsdk-native-ibl-20261130.json).

This slice does not implement cube skyboxes, compressed/HDR float cube sources, light probes at runtime, arbitrary browser shaders, cascaded/point shadows or all-platform physical acceptance. Apple Metal hardware/simulator gate and HarmonyOS build/physical evidence are tracked separately; don't infer device support from source profiles.

### Physical Android and transaction verification

The actual Fold7 (Android 17, trimmed embedded V8 + native GLES3 signed Release QA APK) executed the same eight-state scene. Its 54 analytical samples (including the recovered state) had maximum RGB error 1. The 1502 × 1001 surface had the same full pixel fingerprint after backgrounding and native context generation 2. Geometry transferred 1,872 bytes initially and again only on device reconstruction. Changing face bytes, per-material intensity, color role or mip choice did not retransfer geometry. Turning the environment off removed all six resident face pages. The final test retired its activity and restored the preceding foreground.

The first physical run exposed the Android Java WFX table refusing IBL1 before GPU submission; all six already-uploaded faces were retired. The Java guard now validates IBL1, refuses pre-v13 binaries and visits each face's color or data view. The intervening fixture had used an initial-only page snapshot; it was corrected to use the existing dynamic currentPages contract and rerun with the same final AAR. Both failures remain in the receipt. Actual RTX failure injection confirmed a refused 4096² render target releases a new cube candidate while preserving the previous accepted cube and surface; Metal has corresponding protected hardware regression coverage pending CI. Commercial HarmonyOS ARM64 Release HAP (3,564,020 bytes) built without signing; no physical installation. Local focused suite: 294 Node passed/6 opt-in skips, 114 Rust passed, JVM packet/replay regression passed.
