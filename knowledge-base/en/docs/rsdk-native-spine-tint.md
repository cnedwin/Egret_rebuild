# Native 2D two-color materials and screen blend

English | [简体中文](../../Cns/docs/rsdk-native-spine-tint.md)

A project may declare `ui.spineTintScreen` in its shared game requirements. Source packagers describe project frame version 8 and tint version 1; actual Android GLES3, HarmonyOS GLES3, and iOS Metal hosts must attest both independent version probes. EGR8 that contains an affine clip also requires `ui.affineClip`. Older hosts refuse unsupported packets before changing their page generations. Neutral frames still use EGR2–7, and existing callers need not opt in.

## Contract

The shared-frame capture is authoritative. EGR8 supports the painter-ordered normal, additive, multiply and screen policies already used by the Spine adapter. Mesh vertex light RGBA and optional dark RGB are copied as finite [0,1] linear coefficients, and draws may additionally carry a non-neutral material light RGBA and dark RGB. The two tint stages operate on canonical linear-premultiplied texture samples and retain the shared Web color recipe. Screen uses one-minus-source-color on RGB, with normal source-over alpha. No sRGB coefficient conversion, attachment reordering or duplicated texture lease is introduced.

The bounded packet retains the existing 360,472-byte limit. Its EGR7 prefix contains the exact immutable affine clip table, or an eight-byte empty table. Flags 512, 1024 and 2048 select screen, per-vertex dark and material tint respectively; the latter two add 12 bytes per mesh vertex and 28 bytes per draw only when actually used. Neutral coefficients that round to neutral in float32 do not create an extension. Invalid, conflicting or redundant fields are refused. E3DB can compose a transparent EGR8 HUD. Old 3D profiles remain unchanged. Android standalone replay validates the new fields and page references before recording.

A borrowed decoder sidecar exposes dense dark rows only when present and material coefficients per command. Metadata expires on decode, page mutation or retirement. GLES binds the optional stream and lazily builds the shader variant; Metal uses the matching separate pipeline with tightly packed RGB rows. Existing mask, clip, mapped atlas and isolated group paths remain shared.

## Evidence and limits

Windows physical RTX 5090 Laptop GPU with ANGLE D3D11 GLES3 rendered nine cases. The corpus included a neutral legacy frame, screen-only, material and vertex tint, combined tint, isolated effects, mapped atlas with affine clip, transparent World3D HUD, and an actual weighted two-page Spine display generated from first-party programmatic numerical data. All 36 independent pixels agreed within one 8-bit channel step; nine new-context recoveries and nine same-renderer transitions were byte-exact. Seven malformed packets were refused. [Windows native GPU receipt](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/rsdk-native-spine-tint-gles-20261130.json). The test uses no commercial art. It does not establish physical iPhone/HarmonyOS, human input, performance targets, all Spine Editor exports, or arbitrary custom blend support. Apple Metal fixture execution is a separate hardware-conditional CI check.

To generate the explicit pixel corpus in a built checkout with the declared dependencies:

```sh
node --input-type=module -e "import {writeSpineTintFixtures} from './runtime-sdk/scene/project-spine-tint-fixtures.mjs'; await writeSpineTintFixtures(process.argv[1]);" <existing-output-dir>
node --test runtime-sdk/scene/project-spine-tint.test.mjs runtime-sdk/project/shared-game.test.mjs
```
