# Composable native texture samplers

[简体中文](../../Cns/docs/rsdk-native-composable-samplers.md)

The E3DB version 8 capability `world3d.composableSamplers` admits independently sampled texture uses on the resident renderer. This includes base color, metallic-roughness, normal, emissive and ambient occlusion. The same image may be reused by two different material slots or draws without mutating a global texture state. Color and linear-data views remain separately typed.

```js
const atlas = new Texture3D(image, {
  wrapS: 'clamp', wrapT: 'clamp', anisotropy: 2
});
const material = createStandardMaterial3D({map:atlas});
createPortableWorld3D(currentView, {
  composableWorld3D: true,
  composableSamplers: true,
  residentGeometry: true,
  streamGeometry: true
});
```

Declare both `world3d.composable` and `world3d.composableSamplers` in a shared game. Older native hosts refuse; the default repeat/repeat, linear/linear, mipmapped, anisotropy 1 state needs no extra wire record. Use the existing `composablePbrMaps` option separately for emission or AO. Public `Texture3D` options use `'repeat' | 'clamp' | 'mirror'` and nearest or linear magnification/minification. The mipmapped path uses linear interpolation between mip levels, matching the engine texture contract. Disabling mip sampling selects level 0; the existing resident page allocation still owns and budgets its generated mip chain. Integer anisotropy 1–16 is admitted; values above 1 require linear filters and mipmaps, and GLES3 verifies the actual anisotropy extension and maximum before allocating a sampler. Explicit requests exceeding the device limit are rejected. Metal creates the matching immutable sampler descriptor.

Wing native exports use an automatic path on Android and HarmonyOS when the GLES player reports adaptive sampler version 2. In this path only, SMP1 bit 13 marks legal anisotropy requests above 1 as device-limited. The renderer uses the requested value up to the context maximum, or ordinary trilinear filtering if the extension is unavailable. The game texture, UV wrapping and image remain unchanged. The marker cannot accompany a mip floor, disabled mipmaps or nearest filtering. Normal RSDK worlds remain strict. Wing omits the marker on Metal and older players, which reject it if received. Rebuild the player and export the game together to enable this adaptation.

On Android players reporting `worldAdaptiveSamplerVersion()` 1 or 2 and iOS players reporting version 1, [automatic quality](rsdk-native-full-runtime.md) may also emit a row for a default material. Bits 11–12 select a minimum mip of 0, 1 or 2. A positive floor requires linear mip filtering and anisotropy 1. Default-only games can carry just that floor. Visible foreground materials keep their original sampling. A draw shared by the main and mirror views honors the finer demand, including automatic batches. Custom addressing or filtering still requires the game declaration. Uncompressed pages used by eligible opaque materials must have a shorter edge of at least 512 for one step or 1024 for two. If the extra rows exceed the state, row, auxiliary or full recovery budget, the entire frame keeps authored sampling. Invalid authored settings still fail.

SMP1 follows the existing WFX1 block order (7). Its sorted sparse records are twelve bytes: draw index, material semantic (0 base, 1 metallic-roughness, 2 normal, 3 emissive, 4 occlusion), packed sampler state. The default code is zero and omitted. At most 1,024 records and 64 distinct nondefault states may appear. Invalid flags, repeated/out-of-order rows, missing texture uses and incorrect capabilities refuse. Native rendering precreates the bounded state set, samples shadow cutout with the same base sampler and clears the GLES bindings before presenting the HUD. Sampler-only changes retain geometry and image page ownership; recovery freezes the original state.

UV set 0, identity UV transform, unflipped rows and the admitted RGBA page formats remain required. The opt-in portable GLB loader preserves supported glTF sampler descriptions without changing the default preparation/loader:

```sh
node runtime-sdk/project/prepare-portable-glb.mjs --input model.glb --out new.egret-model --composable-samplers
```

Use `loadPortableGlb(assets, path, {composableSamplers:true})` along with the v8 renderer for nondefault samplers. The existing glTF conversion maps wrap and filter choices to Egret Texture3D; unadmitted glTF extensions, UV transforms, compressed image formats and alternate channels remain separate.

## Scope of verification

[Windows record](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/rsdk-native-composable-samplers-20261130.json): actual RTX 5090 Laptop, ANGLE D3D11 GLES3, three states and nine exact analytical pixel probes. A single resident page provides a Standard material's base/emission/linear AO with distinct samplers and adjacent ordinary draws. Clamp/clamp with anisotropy 2, mirror/nearest/no mip and restoring defaults produce the expected pixels. Initial geometry batch 948 bytes, later sampler-only changes zero; 888 bytes resident, three draws and six triangles. Both same-tick recoveries match exactly and returning to 2D retires geometry. Node 265 passed (2 optional skips), Rust 88 passed, Java replay/transport passed. Hosted Metal tests are defined but not executed in this desktop record; physical phones and sustained performance remain separate.

The protected [Apple CI #651](https://github.com/cnedwin/Egret_rebuild/actions/runs/46401430184/job/141788606010) separately passed three Metal sampler states and nine probes, including per-use address/filter state, anisotropy, defaults, residency and recovery. Device-specific physical sampler performance remains unmeasured.
