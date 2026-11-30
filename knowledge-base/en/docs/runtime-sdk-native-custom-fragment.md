# Native World3D custom fragment profile: CPU contract

[简体中文](../../Cns/docs/runtime-sdk-native-custom-fragment.md)

This bounded contract defines a native GLSL ES fragment hook catalog and sparse, per-draw uniform records for the upcoming optional World3D effect profile. It is a CPU encoder/validator, not evidence that any native renderer currently compiles or draws these programs.

## Admission and lifetime

A project explicitly declares the fragment hook and each native Standard-material program variant that it will use. The variant has two bits: bit 0 selects the skin-format geometry path; bit 1 selects extended lighting. The registry matches the **exact source text and variant** rather than trusting a caller-selected shader key as code identity. Different keys may share an identical program; a reused key with different source text is rejected. Uniform values stay independent of code identity and are captured as sixteen finite float32 values per draw.

The structural profile admits the documented `vec4 customFragment(vec4, vec3, vec3, vec2)` signature, ordinary ASCII source and helper functions. It refuses preprocessor directives, alternative entry points, vertex and normal hooks, external resource declarations/sampler access, invalid delimiters and non-Standard shading. WGSL is not a native implementation; an optional WGSL alternative for browser use does not change the admitted GLSL identity. This is not a GLSL security sandbox or a complete source compiler. Only trusted packaged project sources belong in the registry. Compilation must still be checked by the selected GLES backend before the program is admitted. The first profile does not supply an MSL translation.

The intended host owns one immutable catalog per project/device generation. A new context receives the complete catalog again; the same context cannot replace code behind an admitted identifier. Once admitted, frames carry only program IDs and uniform values. Unknown programs, missing variants and unimplemented hosts must refuse the opt-in path, not draw a materially different fallback silently.

## Wire sections (little-endian)

- `S3D1` catalog: a 16-byte header contains magic, program count, total byte length and zero reserved word. Each entry contains u32 program ID (dense and one-based), u32 variant and u32 ASCII source length, followed by the exact source bytes padded with zeroes to four-byte alignment. Limit: 16 distinct programs, 8,192 bytes per source, 65,536 bytes for the standalone catalog. Duplicate source/variant combinations are noncanonical.
- `C3D1` draw records: a 16-byte header contains magic, enclosing frame draw count, record count and the native variant. Each 72-byte record contains u32 draw index, u32 program ID and sixteen float32 values. The indices are strictly increasing and refer to the exact enclosing render order; ordinary draws do not require a record. The parser rejects absent IDs, variant mismatches, out-of-range/duplicate indices and nonfinite values. At most 4,096 enclosing draws; the frame byte budget imposes a further bound.
- `WFX1` auxiliary envelope for the future `E3D8` streamed frame: magic, total bytes, block count and zero reserved word. Each block is u32 kind, u32 payload bytes and payload including its own magic. Payload length is a nonzero multiple of four. Canonical block order is optional `LIT1`, optional `S3D1`, optional `C3D1`. Duplicate, unknown and out-of-order blocks are refused; `REF1` is reserved and not admitted by the initial parser. The envelope occupies the existing high-16-bit auxiliary size field and is bounded to 65,532 bytes, including headers. The overall 2 MiB wire and 16 MiB geometry budgets stay unchanged. Legacy `E3D1`–`E3D7` definitions are not altered by this CPU contract.

## Verification

The standalone Node tests and pure Rust parser exercise exact source/variant sharing, uniform snapshots, changed-source and unsupported-stage refusals, malformed source, invalid IDs/order/lengths and bounded typed blocks. They do not exercise EGL, JNI, actual program linking, pixels, device recovery or the iOS/HarmonyOS consumers. Those are separate acceptance gates when the renderer and host negotiation are wired.
