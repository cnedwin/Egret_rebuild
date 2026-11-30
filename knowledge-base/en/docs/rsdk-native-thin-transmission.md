# Native World3D thin Standard transmission

[简体中文](../../Cns/docs/rsdk-native-thin-transmission.md)

The author may opt into `world3d.composableThinTransmission` independently of built-in Water3D. Enable `composableThinTransmission: true` on a composable portable World3D adapter and declare the same capability in the project/game. A host reports the actual renderer at v20 or newer; Android/Harmony GLES source profiles admit v20. Metal exposure is a separate backend qualification, not implied by Rust parsing the packet.

The admitted first profile is rigid Standard thin dielectric glass, front-facing, normal alpha blend, depth test on / depth write off, thickness and softness zero, metallic zero, no attenuation volume, image maps, author shader, billboard, shadow caster, skinning, instancing or reflection receiver. Existing scalar color, roughness, emission, opacity, fog, PBR environment and receive-shadow policies are retained. Unsupported thick/soft/transmission-map, arbitrary feedback or advanced material combinations are refused rather than approximated.

## Stable lane and targets

TRN1 is WFX1 order 20, 24-byte header of magic, length, main and mirror opaque-prefix counts, row count, reserved zero; bounded 1–256 sparse 16-byte rows (draw index, reserved zero, finite transmission in [0.0001,1] and IOR in [1,3]). Main/mirror counts address the actual visible ordered list of each pass, while row indices address the common draw union. Rust verifies both prefixes against opaque/transparent (including the ordered built-in water suffix), excludes shadow-only records, and ensures each row belongs to at least one transparent pass. Geometry and all previous lanes remain unchanged. Android preflight rejects forged shapes, canonical order and older binary versions; the final native decoder validates draw material and role.

The renderer completes opaque geometry and depth-tested sky before publishing one immutable color snapshot per required view. Main TRN and WAT share the same copy, including the existing allocated depth plane; ordinary thin glass never samples that depth. An updated mirror containing thin glass owns a separate bounded mirror copy. Reused mirrors require no draw or copy. Targets are admitted against one total working set with WAT, post, shadow, reflection and HUD, then retired on absence or size/generation change. The conservatively charged allocation is 8 bytes/pixel LDR or 12 HDR (main); a thin mirror copy is LDR 8 bytes/pixel. No new geometry, repeated source copy per glass, or global material mutation.

A capability-specific Standard shader uses the browser's dielectric Fresnel-through fraction, zero-thickness offset, 12 roughness spiral taps, original tint, normal fog and authored alpha. It reduces only the diffuse portion and adds the transmitted opaque color before the correct final scene output; glass remains in original painter order. One glass must never sample a preceding transparent object or another glass. WAT retains its wave/depth/foam hook and prior wire format.

## Scope and evidence

The shared original procedural fixture has six thin-only states (single glass, overlap, unrelated transparent, HDR and clears), four actual reflected glass-only control/refresh/reuse/clear states, and three states combining a built-in Water3D pass with thin glass. Hardware Windows RTX 5090 Laptop ANGLE GLES3 passed all 13 states and 13 exact fresh-context recoveries; ten analytical RGB probes maximum channel error 1. All declared relational changes, unchanged geometry wire, mirror reuse and final resource retirement passed. This is bounded GPU functionality, not performance or physical mobile certification. [Native hardware receipt](../../../verification/devices/rsdk-native-thin-transmission-gles-20261201.json).

The actual original Rally Demo at public revision c278063ab478378f4cd9bcfd83439e41910195ec was served unchanged except redirects to the built engine module import paths. Both Windows WebGPU/NVIDIA Blackwell and WebGL2/ANGLE RTX 5090 Laptop high-quality routes reached the actual stone-bridge track flag through the original rules and semantic menu actions; all 12 manifest model roles loaded. The WebGPU single renderer-info observation recorded 100 draws, 1,060,482 triangles and 3 shadow maps. The WebGL2 single observation recorded 119 draws, 1,116,926 triangles and 0 shadow maps because Rally deliberately disables shadows on that exact D3D11 adapter. These are not matched-frame or performance comparisons. Actual browser geometry used the original high-quality 64×64 shared cube, 220–1,320 linear fog, 3 directional cascades with the default overall 2,048 atlas (1,024 tiles, same pure planner), 512² mirror at interval three, water depth/color and post effects.

Rally also authors seven golden-bell dome meshes (375 vertices/2,016 indices each), conditionally visible, using `createGlassMaterial3D({color:0xffd76a,roughness:.1,opacity:.4})` with scalar emissive [1,.75,.2] × .6, actual transmission 1, IOR 1.5, thickness 0. No original art is distributed in the engine. The direct browser scene cannot be submitted to a native page registry until Canvas and decoded source images are deliberately prepared as bounded straight RGBA. Consequently this browser evidence does not claim a complete native Rally port or device qualification. [Original route receipt](../../../verification/devices/rsdk-native-rally-high-browser-20261201.json).

Reproduce:

    node --test runtime-sdk/project/world3d-thin-transmission.test.mjs runtime-sdk/project/game-capabilities.test.mjs runtime-sdk/project/shared-game.test.mjs
    node --input-type=module -e "import {writeThinTransmissionFixtures} from './runtime-sdk/project/world3d-thin-transmission-fixtures.mjs';writeThinTransmissionFixtures(process.argv[1])" OUTPUT_DIRECTORY

The host-neutral source is `world3d-thin-transmission-probe.mjs`. Rust and JVM tests cover row admission, pass order, shared target charge, malformed/version refusal and FFI reset.
