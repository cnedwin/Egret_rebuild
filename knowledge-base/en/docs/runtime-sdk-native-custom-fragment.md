# Android native World3D custom fragment profile

[简体中文](../../Cns/docs/runtime-sdk-native-custom-fragment.md)

The Android v9 profile adds a bounded GLSL ES Standard-material fragment hook to the streamed World3D path. It retains native geometry residency, transparent HUD composition and the v8 normal-blend constraints. No independent renderer or GLSL-to-Metal translator is introduced.

## Admission and lifetime

A project explicitly declares the fragment hook and each native Standard-material program variant that it will use. The variant has two bits: bit 0 selects the skin-format geometry path; bit 1 selects extended lighting. The registry matches the **exact source text and variant** rather than trusting a caller-selected shader key as code identity. Different keys may share an identical program; a reused key with different source text is rejected. Uniform values stay independent of code identity and are captured as sixteen finite float32 values per draw.

The structural profile admits the documented `vec4 customFragment(vec4, vec3, vec3, vec2)` signature, ordinary ASCII source and helper functions. It refuses preprocessor directives, alternative entry points, fragment discard, vertex and normal hooks, external resource declarations/sampler access, invalid delimiters and non-Standard shading. WGSL is not a native implementation; an optional WGSL alternative for browser use does not change the admitted GLSL identity. This is not a GLSL security sandbox or a complete source compiler. Only trusted packaged project sources belong in the registry. The GLES backend compiles the admitted variants into context-owned programs as a single staged catalog before the initial opted-in 3D frame. A failed compile retires candidate program names without publishing the catalog. The first profile does not supply an MSL translation.

The native host owns one immutable catalog per project/device generation. A new context receives the complete catalog again; the same context cannot replace code behind an admitted identifier. Once admitted, acknowledged frames carry only IDs and uniform values; an EGL reset or recovery includes the complete original catalog. A catalog cannot first appear after an already acknowledged World3D frame in that context. The application must choose the profile at its first 3D loading boundary; preparation can incur synchronous GLES compilation before that first frame. No timing or KHR parallel-compile claim is made. Unknown programs, missing variants and unimplemented hosts must refuse the opt-in path, not draw a materially different fallback silently.

## Wire sections (little-endian)

- `S3D1` catalog: a 16-byte header contains magic, program count, total byte length and zero reserved word. Each entry contains u32 program ID (dense and one-based), u32 variant and u32 ASCII source length, followed by the exact source bytes padded with zeroes to four-byte alignment. Limit: 16 distinct programs, 8,192 bytes per source, 65,536 bytes for the standalone catalog. Duplicate source/variant combinations are noncanonical.
- `C3D1` draw records: a 16-byte header contains magic, enclosing frame draw count, record count and the native variant. Each 72-byte record contains u32 draw index, u32 program ID and sixteen float32 values. The indices are strictly increasing and refer to the exact enclosing render order; ordinary draws do not require a record. The parser rejects absent IDs, variant mismatches, out-of-range/duplicate indices and nonfinite values. At most 4,096 enclosing draws; the frame byte budget imposes a further bound.
- `WFX1` auxiliary envelope for the negotiated `E3D8` streamed frame: magic, total bytes, block count and zero reserved word. Each block is u32 kind, u32 payload bytes and payload including its own magic. Payload length is a nonzero multiple of four. Canonical block order is optional `LIT1`, optional `S3D1`, optional `C3D1`. Duplicate, unknown and out-of-order blocks are refused; `REF1` is reserved and not admitted by the initial parser. The envelope occupies the existing high-16-bit auxiliary size field and is bounded to 65,532 bytes, including headers. The overall 2 MiB wire and 16 MiB geometry budgets stay unchanged. Legacy `E3D1`–`E3D7` definitions are not altered by this CPU contract.

## Use and verify

```js
const tint = createCustomShader3D({
  key: 'scene-tint',
  glsl: 'vec4 customFragment(vec4 c, vec3 p, vec3 n, vec2 uv) { return vec4(c.rgb * uCustom[0].rgb, c.a); }',
  uniforms: [1, 0.8, 0.6, 1]
});
material.shader = tint;
const world = createPortableWorld3D(() => ({ scene, camera }), {
  advancedWorld3D: true, residentGeometry: true, streamGeometry: true,
  customFragmentPrograms: [{ shader: tint, variants: [1, 3] }]
});
```

The hook receives shaded linear color and supplied alpha before fog and tone mapping, plus world position, geometric normal and UV. Opaque output remains opaque; alpha output from blended materials keeps the established v8 depth-write and normal blend restrictions. Switching program IDs restores view, light, palette and opacity uniforms before drawing. The program table survives ordinary frame and geometry changes, while context destruction retires all names. The portable Android adapter negotiates native version 9; iOS/HarmonyOS portable adapters currently refuse this opt-in. Existing streamed recording remains unsupported, rather than recording an incorrect shader result.

The built-in Standard programs require their full set of surface uniforms. For a custom program, the vertex view-projection and model transforms must remain active. The GLES compiler may remove a surface or custom uniform that the hook never reads. An inactive uniform is valid in that case. The shared portable C entry retains its E3D7 ceiling. E3D8 requires the Android project entry and its v9 native renderer.

The three Node suites `world3d-custom-fragment`, `world3d-project` and `portable-android` passed all 30 tests. The Windows Rust suite passed 61 tests, including rejection by the shared portable ABI and a unit test that supplies inactive uniform locations. The existing JVM check exercised the linked AAR's actual transport classes.

## Fold7 results, 30 November 2026

The final Android-only ABI build at `5173503d` passed on the Fold7. Three draws used program IDs 2, 1 and 1. The initial frame sent two catalog entries and one geometry batch. The uniform change sent neither. After a second EGL context was created, both programs and the geometry were sent again; all 1,781,780 game-surface pixels matched the pre-recovery image. The constant yellow sample, both tinted materials, HUD and background matched the reference samples below.

On Android 17, the trimmed V8 15.8.62.52/GLES3 probe at `ef0e2ec6` drew two materials with the same E3D8 program ID and independent uniforms. An injected tap changed the opaque sample from RGB (232, 33, 20) to (26, 229, 232). The blended object over its opaque backing stayed at (19, 178, 141); the HUD stayed at (255, 221, 68). The update sent no catalog entries or geometry batches. Recreating EGL restored the catalog and geometry once.

The `754bbca1` build added a hook returning constant RGBA, independent of all inputs. Its yellow sample stayed at (232, 232, 0). The first recovery comparison rejected the full-device screenshot: 1,391 pixels outside the game changed, and all 1,781,780 game-surface pixels matched. The same APK passed the repeat using the game surface as the comparison region. The packet IDs establish source reuse; driver link counts, link time and frame-time gains were not measured. [Build fingerprints, pixel samples and packet records](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/android-rsdk-custom-fragment-20261130.json)
