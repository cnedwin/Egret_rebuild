# Reproducible content builds

English | [简体中文](../../Cns/docs/content-build-pipeline.md)

M2.1 build/runtime profile · updated 2026-12-19 · PNG, KTX2 (UASTC 4x4) images, single-page atlas, sequence and a separate first-party [multipage atlas profile](multipage-atlas-content.md). Complete M2.1 remains open.

## From authored files to playable resources

A content recipe joins source files already recorded in a project to a fixed set of importers. The build verifies source bytes, evaluates dependency keys, reuses complete cached outputs or imports changed resources, then binds the results back to that project. Atlas and sequence outputs use the existing SpriteSheet and SequenceClip representation; they do not introduce a second animation player.

The first profile preserves an admitted PNG as the primary distribution artifact and produces a tightly packed, top-left, straight-alpha RGBA8 reference. A [KTX2 image entry](#compressed-images-ktx2) reads the same admitted PNG and distributes its 2D page as a KTX2 file instead; its reference is the same straight RGBA8. Atlas metadata produces named normalized frames and sequence inputs. A sequence references its atlas through dependency ordinal zero; a single-page atlas references its page through ordinal zero. Intrinsic artifacts contain no owning project ID, resource ID, file ID or physical path. The admitted resource manifest resolves those dependencies.

The sample pixels and metadata are original synthetic fixtures under Apache-2.0. A successful fixture build does not certify a real Aseprite export, other exporters, licensed assets or target devices.

## Public boundaries

| Entry | Responsibility |
| --- | --- |
| `@egret/contracts/resources`: `validateResourceBuildPlanDescription`, `evaluateResourceBuildKeys` | Validate source-only descriptions and evaluate keys before artifacts exist, using the same authority as final manifest construction. |
| `@egret/project/resources`: `describeContentRecipes` | Capture project/recipe data, resolve sources, validate the finite importer profile and dependency graph, and reserve a producer/settings envelope. |
| `@egret/project/resources`: `bindContentArtifacts` | Bind complete intrinsic output descriptors to this project's files and resources, then build the admitted manifest. |
| `@egret/project/resources`: `createContentAdoption` | Prepare a complete project transaction from a genuine binding. It does not commit the caller's store or certify filesystem readiness. |
| Repository tool `tools/build-content.mjs` | Read actual owned files, run the finite Node pipeline and export the result and receipt. This is a build tool, not an engine runtime dependency. |

The old resource description still requires an actual artifact. Existing keys, runtime identities, manifest bytes and default package entries retain their meaning. There is no placeholder hash and no parallel key implementation.

A recipe has format `egret.content-build-recipe/1`, one `targetProfile`, and recipes with `resourceId`, `sourceFileId`, `importer`, `settings`, `artifactFormatVersion`, ordered `dependencies` and `provenance`. The finite importer identities are `egret.png@1.0.0`, `egret.ktx2-uastc@1.0.0`, `egret.aseprite-atlas@1.0.0`, `egret.sequence@1.0.0`, `egret.atlas-pages@1.0.0`, and for Spine 4.3 `egret.spine-atlas@1.0.0`, `egret.spine-json@1.0.0` and `egret.spine-binary@1.0.0` ([Spine through the content build](spine-content-ingress.md#through-the-content-build)). The Aseprite single-page profile is `aseprite-json-array-1.3.18.6-v1`; rotations and multiple pages are refused. The output schemas are `png/1`, `ktx2-uastc/1`, `egret.atlas/1`, `egret.sequence/1` and the separate `egret.atlas-pages/1`.

New recipes receive a reserved settings envelope containing recipe/output/reference versions, their options and the actual Node/pngjs/zlib producer identity. A KTX2 entry's options name its encoder; the producer identity does not change. Recipes cannot select executable code. Build tools enforce the installed versions before lookup. Target labels participate in the existing key algorithm, but this first importer set emits shared artifacts; a different label does not qualify a platform or target-specific texture conversion.

## Compressed images (KTX2)

A game that ships many large pictures can keep them compressed in GPU memory. An image entry chooses this with the `egret.ktx2-uastc` importer. Its source is the same admitted PNG, and the other entries of the recipe are unchanged:

```json
{
  "resourceId": "e_hero",
  "sourceFileId": "f_hero",
  "importer": { "id": "egret.ktx2-uastc", "version": "1.0.0" },
  "settings": {},
  "artifactFormatVersion": "ktx2-uastc/1",
  "dependencies": [],
  "provenance": { "origin": "first-party art", "license": "Apache-2.0", "notice": "Original pictures." }
}
```

`describeContentRecipes` gives the empty settings one meaning: the options of the planned entry record the encoder, Basis Universal `2.50` with the SHA-256 of its encoder module, UASTC quality `100`, effort level `2` and Zstd level `6`. A recipe may also spell out exactly those options. Any other encoder or setting is refused, by the project and again by the build tool. The encoder identity is therefore part of the KTX2 entry's build key and of no other: the keys of every other entry, and the producer identity, are those of a build without KTX2 entries.

The build decodes the PNG under the existing PNG profile and turns its straight pixels into the bytes of a 2D page by the engine's rule `egret.alpha8-capped-srgb-pma8/1` (`premultiplyImageData2D` of `@egret/contracts`). Those bytes are encoded as UASTC LDR 4x4 blocks at quality 100 without rate-distortion optimisation, with sRGB transfer, one level and Zstd supercompression. The encoder checks for alpha. A picture with any alpha below 255 becomes an RGBA file whose data format descriptor is marked premultiplied; an opaque picture becomes an RGB file. Each edge must fit within 4,096 pixels. The 4,194,304 pixel limit applies after rounding both edges up to multiples of four. The file keeps the picture's own width and height, and the encoder fills the blocks past the right and bottom edges by repeating the edge pixels. The primary artifact is the KTX2 file (`image/ktx2`); the reference artifact is still the straight RGBA8 of the source, as for a PNG entry.

Each file is then read back with the transcoder of the same release, decoded to RGBA32 and compared with the page bytes over the picture's own pixels:

| Measure | Counts |
| --- | --- |
| `psnr` | Red, green and blue of every pixel that is not fully transparent in both. |
| `alphaPsnr` | Alpha of every pixel. |
| `worstBlockPsnr` | The worst 32 x 32 tile with at least 256 such pixels, and never better than `psnr`. |

The receipt of a build with KTX2 entries carries `ktx2: { images, warnings }`. Each image lists `resourceId`, `width`, `height`, `hasAlpha`, `pngBytes`, `ktx2Bytes`, `sizeRatio` (KTX2 bytes over PNG bytes) and the three measures in dB, rounded to 0.01, where `null` means no loss at all. The report is measured from the outputs, so a cache hit reports what a fresh build does. It warns in two cases:

- `KTX2_LOW_PSNR`: the colour, or the alpha of a picture with alpha, keeps less than 34 dB. Such a picture may be better kept as PNG (`egret.png`, `png/1`).
- `KTX2_ATLAS_FRAMES_UNALIGNED`: frames of an atlas over a KTX2 page start or end inside a 4 x 4 block; an edge on the picture's own right or bottom side counts as aligned. Frames that share a block share its compression error, and frames packed at multiples of 4 do not.

`tools/build-content.mjs` prints each warning to standard error as `warning: <message>` and returns them as `warnings`. A warning does not fail the build.

The `egret.aseprite-atlas` and `egret.atlas-pages` atlases accept a KTX2 image page and read its size from the file. Spine atlases keep PNG pages. Other build tools can use the same encoder through `encodeKtx2Page({ width, height, pixels })` in `tools/content/ktx2.mjs`, which returns the file `bytes`, `hasAlpha` and the three measures, with `Infinity` for no loss. These are repository tools; the engine packages gain no encoder.

## Loading build artifacts at runtime

The optional `@egret/engine/web/resources` entry provides `createManifestContentLoader(engine, manifest, options)`. It accepts an already admitted manifest and a base URL, using the existing ManifestByteSource for byte-length/SHA-256 checks, strict UTF-8 metadata decoding and the existing browser PNG provider. Applications no longer create resource types and bindings, parse atlas JSON or manually assemble SpriteSheet/SequenceClip objects for this profile.

`loader.load(scope, roots, options?)` selects the declared dependency closure and returns a Scope-owned group. Its `ready` resolves only after every selected resource is loaded, the exact artifact schemas and relationships are checked, and all sheets/clips are assembled. `getImage(id)`, `getAtlas(id)` and `getSequence(id)` then return the corresponding typed values. A wrong resource kind, unselected ID, pending group or retired group is refused. Loading does not mount display objects, start playback or advance the clock.

```js
import { createManifestContentLoader } from '@egret/engine/web/resources';

// engine is genuine; manifest has already passed public manifest admission.
const loader = createManifestContentLoader(engine, manifest, { baseUrl });
const dataScope = engine.createScope();
const group = loader.load(dataScope, ['e_sequence', 'e_other']);
await group.ready;

const displayScope = engine.createScope();
const animationScope = engine.createScope();
const sheet = group.getAtlas('e_atlas');
const bitmap = displayScope.use(sheet.createBitmap(sheet.names[0]));
engine.stage.addChild(bitmap);
const playback = engine.createSequencePlayback(
  animationScope, bitmap, group.getSequence('e_sequence'), { mode: 'once' }
);
// The application explicitly starts playback and advances its game clock.
```

For a non-browser host, `createContentLoader` in `@egret/engine/resources` is the explicit integration boundary. Its provider factory receives immutable ID/kind/binding records and supplies texture and metadata-string providers through own data methods. That host owns byte integrity, decoding and provider shutdown. The shared core validates the artifact semantics and remains free of DOM, Node and project/build dependencies. Neither factory adds another asset manager, player or key algorithm.

### Ownership, failure and replacement

A loader represents one complete admitted manifest/source catalog. Its types and bindings are created once; overlapping groups in that loader share the existing AssetManager values while owning independent group leases. The current profile admits only the four fixed importer/format pairs. Each loaded closure is limited to 128 resources, preserving the existing manifest-group limits and priorities. A new source or manifest uses a new loader; logical resource IDs alone never authorize sharing across loaders or generations. Disposing a loader unregisters its types, so the Engine keeps neither its providers nor the IDs of its bindings: a binding it gave out is then refused with `ASSET_PROVIDER_MISSING`, while a value still lent stays until it is released. Making a loader for each level therefore leaves nothing behind once the level's loader is disposed.

Image leases and SpriteSheets returned by a group are borrowed. Do not release the leases, dispose the sheets or register them with another Scope. Application-created Bitmaps and playback controllers belong to application Scopes. Retire animation and display consumers first, then the data group/Scope. A group retires its assembled sheets before releasing its underlying leases. Clips are immutable metadata and grant no additional resource ownership.

`group.dispose()`, disposal of its Scope, loader disposal and Engine closure revoke the group and cancel outstanding demand. Partial load or assembly failure retires all acquired values; late completion cannot reopen the group. Use `loader.close()` on the browser loader to dispose its groups and await the existing source/PNG provider shutdown. Synchronous `dispose()` does not establish native settlement. `getStatus()` keeps source and provider observations separate; zero logical counters do not establish physical memory or GPU timing.

For replacement, prepare a new group while retaining the active display and old data group. After the candidate's complete `ready`, explicitly switch the application's display/playback objects and retire old consumers before their data. A failed or cancelled candidate leaves the active generation usable. This is an application-controlled prepare/switch sequence, not a new global hot-update transaction or a promise to preserve animation position. The example resets replacement playback explicitly.

Runtime admission checks canonical bounded `egret.atlas/1` and `egret.sequence/1` data, dependency ordinal/kind, actual PNG dimensions, matching atlas/sequence inputs and their metadata source ID/digest/length. Metadata is limited to 4 MiB; the existing image bounds, 1,024-frame bound, name limits and millisecond durations are retained. Artifact/relationship errors carry an asset ID and stage in their cause record, with original transport/provider failures retained in the error chain. Hash verification is not an asset-entitlement or producer-signature check.

## Cache and invalidation

Keys include source digest/length, importer and output versions, producer settings, target, project version pins, provenance and ordered dependency IDs/keys. Changing a page invalidates that page, its atlas and its sequence, while an unrelated image can remain cached. Changing common project version pins invalidates all selected keys. Relocating identical source bytes does not by itself change the intrinsic key. A dependency ID rename can change keys because those IDs are part of the established contract.

Cache records retain every output, including RGBA references. Every hit verifies actual byte lengths and hashes. A missing blob is a rebuildable miss; a present conflicting blob is an integrity refusal. Rebuilding an incomplete record must reproduce its complete output description. Same-key/different-output results are refused. This delivery includes no automatic repair, quarantine or garbage collection.

Cross-project hits reuse intrinsic bytes only. Each project receives new binding/admission and its own immutable files. No cached manifest or transaction is transplanted. The cache belongs to the cooperating build environment; byte integrity is not a signature of an independently trusted producer.

## Two explicit commit points

1. **Ready generation:** verified blobs and the manifest are staged under an exclusive cooperating writer, then a complete generation directory is published. Its identity hashes a canonical descriptor containing the manifest digest/length and every resource output. Blob paths are independent of that identity. The manifest excludes its own configuration file and selection entity, avoiding a hash/path self-reference. Cache records become discoverable only after readiness.
2. **Adopted project revision:** the existing `ProjectStore.commit` applies the complete resource/file/selection transaction against the captured revision. The selection entity records the target, exact generation, manifest file and resource IDs. A conflict or cancellation after readiness leaves a reusable ready generation and the existing project selection. A successful commit is not undone by late cancellation.

Each target has one active selection entity. Rebuilds must reuse that selector ID; introducing a second selector for the same target is refused before publication. Other targets can coexist when their resource ownership is disjoint.

Sources are checked again before readiness. Cancellation is observed between bounded synchronous importer calls and immediately before readiness/adoption; it cannot interrupt the middle of a synchronous decoder call. Old generation bytes are never deleted during a build. Filesystem publication and project adoption are deliberately separate transactions, not a distributed atomic commit or a power-loss durability guarantee. The CLI exports a new candidate snapshot; it does not overwrite an existing project file or update another current pointer.

## Bounds and dependencies

The sequential runner admits at most 64 MiB of unique source bytes, 512 MiB of complete outputs and 256 MiB of cumulative PNG scanline work, counting both decompressions. The last two are four times their first values, as the area of one page is, so one cold run still admits seven pages of the largest size; one stored blob is at most 16 MiB, the decoded RGBA of such a page. A KTX2 entry counts its file and its RGBA reference against the output budget and the two decompressions of its PNG against the scanline budget; its file is held to the 8 MiB of an encoded PNG. These are logical admission/work budgets, not a physical process-memory or GPU-memory ceiling. Existing manifest limits remain 4 MiB, 4,096 resources, 8,192 edges and depth 32; project transaction/reference limits can refuse a smaller complete adoption.

Each PNG is limited to 8 MiB encoded, 4,096 pixels per edge, 4,194,304 pixels and 1,024 chunks. The admitted profile is RGB/RGBA8, noninterlaced, with the selected sRGB-compatible metadata rules. Every admitted chunk receives CRC verification. Public Node inflation enforces exact scanline length, complete stream finishing and trailing-input refusal before public pngjs decoding. For a PNG entry, alpha is straight and encoded channel values are preserved; no gamma adjustment, premultiplication, recompression or custom codec is introduced. A KTX2 entry premultiplies and recompresses only as [compressed images](#compressed-images-ktx2) describes, with the reviewed upstream encoder. Invisible RGB preservation is tested offline, separately from browser composition.

The build-only dependency is exact `pngjs 7.0.0` under MIT, with its unmodified notice in `third-party/pngjs-7.0.0.LICENSE`. Node remains 26.7.0. Public [pngjs](https://github.com/pngjs/pngjs) and [Node zlib](https://nodejs.org/api/zlib.html) supply the codec/checksum primitives. Egret's recipe, ownership, cache, binding and transaction integration are independently authored. The dependency does not enter default Engine/Runtime packages.

The KTX2 encoder and its check use the unmodified [Basis Universal](https://github.com/BinomialLLC/basis_universal) 2.50 WebAssembly builds of Binomial LLC under Apache-2.0: `basis_encoder.js`, `basis_encoder.wasm`, `basis_transcoder.js` and `basis_transcoder.wasm` from tag `v2_50` (commit `9bebe16726b3a61c8c213eeee3b7cffb462ef34e`). They are kept byte for byte with the release's `LICENSE` and `NOTICE` in `third-party/basis-universal-2.50/`, and the tool compares each file with its recorded SHA-256 before running it. The encoder runs only in the build tool.

## Verification and remaining scope

Focused tests exercise actual source bytes, cold/warm builds, reverse invalidation, fresh project binding, missing/corrupt secondary outputs, source drift, cancellation and revision conflicts. PNG tests include independently authored pixel/filter expectations and malformed streams. Store tests use real owned directories and no filesystem replacement; unsupported symbolic-link creation is reported separately from actual junction/path checks. Independent review includes source and result evidence, rather than test counts alone.

KTX2 tests encode original synthetic pictures, including sizes that are not multiples of 4, read each file field by field, decode it with a separately loaded transcoder of the same release and count the measures again. They also compare the tool's file with the reviewed encoder's own output at the recorded settings, check that PNG, atlas and sequence build keys equal those of the base, and exercise the report and its warnings. These tests run in Node only. The measures are those of the RGBA32 decode; the formats a device receives after transcoding (ASTC, BC7, ETC2 and others), GPU upload, browsers and real game art are not established here.

The historical generated-output browser run on 2026-10-23, before the typed content-loader integration, passed five checks in headless Microsoft Edge 155.0.4283.62 on Windows x64, Node 26.7.0 and Playwright 1.62.1. It loaded the committed four-resource candidate, compared all 72 native Canvas pixels for the initial, advanced and completed frames, and verified cleanup with zero outstanding ownership counters. The public result summary (`examples/content-build/verification-summary.json` in the repository) records the environment, checks and raw-receipt hash; it is a projection, not a replacement for the retained original. This historical result does not qualify the new loader or its failure/cancellation/replacement paths. The current collector adds those finite Canvas scenarios; each new run records its own outcome. Browser functional evidence does not establish physical-device, WebGPU/WebGL2 or performance acceptance. Full merge gates and GitHub integration have separate outcomes.

The typed-loader browser run on 2026-10-29 passed all 13 finite checks in headless Microsoft Edge 156.0.4314.50, Windows x64, Node 26.7.0 and Playwright 1.62.1. Eight saved full-frame readbacks each matched all 72 independently specified Canvas pixels. Real hash-invalid responses were refused; cancellation of an actual held HTTP request prevented late publication; failed/cancelled replacements preserved the current generation, and a second actual build with the same logical IDs switched to its own reversed frame sequence. All generation loaders drained their current source/provider counters to zero and application/context/browser/server cleanup completed. The current verification summary retains the raw-result hash and the historical summary. This is not GPU-backend, phone, physical-memory, performance or complete M2.1 acceptance.

M2.1 delivers selected PNG, multipage atlas, sequence and font build/runtime paths, and KTX2 images in the build. Remaining work includes authorized Spine exports and reference assets, binary products, selected target variants, mips, transcoding and device qualification of compressed pages, and complete feature inventories. M2.2–M2.4, complex UI, IME and physical Android/iPhone each have their own acceptance packages.

The additional first-party `egret.atlas-pages@1.0.0` profile uses `egret.atlas-pages/1`, empty options and one to sixteen ordered image dependencies, PNG or KTX2. `getAtlasPages` and `getAtlasPage` are the multipage-specific group getters. The separate [multipage contract](multipage-atlas-content.md) defines page names, bounds, trim and rotation. Existing Aseprite/sequence formats and ownership stay unchanged.

Every page of these profiles is a PNG or KTX2 image entry, and every Spine atlas page is PNG. The planner of `@egret/project/atlas` accepts WebP pages from Engine 7.1.0, but the build has no WebP encoder or decoder and none was added, so a WebP page is not a build input or output. See [page formats](atlas-import-plan-contract.md#page-formats-png-and-webp).
