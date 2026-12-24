# Texture pages and shared rendering contract

English | [中文](../../Cns/docs/shared-render-profile-contract.md)

> **Scene mode removed.** `createSharedSceneWebGPUHost`, `createSharedSceneWebGL2Host`, `renderSceneSharedFrame`, `stageSceneSharedFrame`, `getSceneStatus` and the B1 path have been removed from the SDK. Passages below that describe them are a record and not current behavior.

2026-10-18 · M1.3 · Implementation specification; execution and acceptance remain pending

## Purpose and compatibility

Complex interfaces and animated atlases need many independently positioned regions of the same image. Uploading a separate texture for every crop duplicates work and obscures the relationship between source data, sampling and GPU ownership. M1.3 separates immutable source pages, logical regions and device resources, and introduces one explicit linear-composition profile for 2D content and the existing bounded 3D scene subset.

The profile is `egret.shared-frame2d/1`. It extends the existing display tree, Texture, AssetLease, Engine frame registry and WebGPUHost submission lifecycle. It does not create a second scene or asset system. Existing Canvas, textured frames and encoded B1 results retain their contracts and error order. Old entries explicitly refuse new metadata they cannot represent; saved old frames never acquire a new color interpretation.

This is one package in the [M1 plan](m1-rendering-resource-plan.md). Complete Spine integration remains M2; WebGL2 execution is M1.4; manifests, device reconstruction and sustained mixed-scene acceptance are M1.5. The finite linear B1 path described here ships with M1.3. M1.2 performance acceptance remains open independently of this package.

## Public API and authoritative state

Contracts owns the single authenticity registry for each new material/geometry value. Its package root exports isSharedMaterial2D and isSharedGeometry2D for runtime/rendering; neither the runtime nor engine facade forwards these guards. They convey no asset, frame or GPU authority.

The root SDK adds three CPU constructors: `createTextureView(image, region)`, `createSharedMaterial2D(input)` and `createSharedGeometry2D(input)`. The first returns a genuine existing Texture. Material and geometry values are immutable and independently authenticated; shape, a copied symbol or a cloned object supplies no authority.

`SHARED_FRAME_PROFILE_2D` selects the new branch of `createEngineForProfile`. Engine adds `captureSharedFrame` and `renderSharedFrame`; both share its current frame ID counter, open/clock/reentry barriers and completed-frame registry. Failed capture consumes no ID; a Host failure after frame registration consumes that committed ID. Replaying a saved frame advances no clock or animation. The old capture methods retain their original return types.

`DisplayObject.sharedMaterial` defaults to null and inherits the nearest ancestor's complete material. An explicit identity material resets inherited effects; null does not reset them. Materials are replaced as values, not multiplied at every ancestor. `renderBoundary` is either `none` or `isolate`. Setters obey existing node/Engine lifetime checks and invalidate the corresponding appearance state.

Mesh2D gains a geometry type parameter defaulting to TexturedGeometry2D. Its getter remains `G | undefined` after clear/disposal. Existing consumers retain their original type; a new SharedGeometry2D never passes the old geometry brand check. Both use the same genuine mesh content slot and exact borrowed Texture lease.

Optional entries add `createSharedWebGPUHost` and `createSharedSceneWebGPUHost`, with `renderSharedFrame` and `renderSceneSharedFrame` respectively. They reuse the internal Host/device/submission owner. New factories advertise only supported protocols; an unsupported old method refuses before reading its frame payload. The scene factory requires an explicit outputAlpha of opaque; its overlay must also be opaque. The general 2D factory defaults to premultiplied. Existing factories retain their behavior. Canvas remains isolated in `@egret/engine/web`; the default SDK adds no browser or Spine dependency.

`SharedWebGPUHostOptions` adds outputAlpha and three page bounds to the existing textured options: `maxFrameRegions`, `maxFramePageBytes` and `maxReadyPageBytes`. Its snapshot reads the 18 existing top-level fields, then outputAlpha, then the three page bounds, then the selected device policy. The page bounds are judged after every earlier option. `enableLayers`, read last, gives the Host [kept layers](#kept-layers). `SharedWebGPUReadback.alphaMode` reports premultiplied or opaque; the old readback type retains its original premultiplied literal. `getSharedStatus()` reports the existing Host status plus pendingGeometryBytes, pendingColorBytes and pendingCanonicalBytes. The last field counts accepted conversion outputs still held by submissions, not total temporary memory. Shared scene additionally retains the existing `getSceneStatus()` contract.

## Input stages and errors

Material reads all top-level fields once in this order: light, dark, blend, samplingDomain, filter, addressU, addressV, regionIsolation, mipLevel, minFilter, magFilter, maxAnisotropy, mipmapFilter. Only then does it validate tuple brands/lengths, read own tuple slots, validate values and supported combinations, and publish frozen owned data. Geometry reads positions, uvs, lightColors, darkColors, indices; all native array tags precede any backing check, shape/capacity precede every copy, and every native copy precedes component validation. Caller iterators/species are not used. A failed read stops the stage and preserves its exact cause.

Pure contracts factories use TypeError/RangeError with their declared messages; read wrappers preserve cause, while actual native intrinsic/allocation failures retain their identity. They do not depend on runtime EgretError. Runtime adds only TEXTURE_VIEW_REGION_INVALID, TEXTURE_VIEW_REGION_IMMUTABLE, FRAME_PROFILE_METADATA_UNSUPPORTED and SHARED_MATERIAL_UNSUPPORTED. The latter describes an effective material/content mismatch after resource qualification, not an unsupported factory option. Old source, lease, lifecycle and error precedence remain. Engine render wraps a direct Host failure as FRAME_RENDER_FAILED with the original cause; direct Host calls expose their Host error.

### Diagnosing a SharedFrame2D storage refusal

On a direct `stageSharedFrame` or `renderSharedFrame` call, check `EgretError.code` first. WebGL2 and WebGPU keep their respective `WEBGL2_FRAME_BUDGET`, `WEBGPU_FRAME_BUDGET`, `WEBGL2_BACKPRESSURE` and `WEBGPU_BACKPRESSURE` codes. When Engine wraps a Host error in `FRAME_RENDER_FAILED`, inspect the Host error in `cause`. Other failures, including earlier capture, profile and device checks, can have no `details`.

The optional, read-only `EgretError.details` records the first storage limit reached. Import `EgretError` from `@egret/engine` and use `NonNullable<EgretError['details']>` for the snapshot type. The frozen snapshot holds backing dimensions `width` and `height` in pixels, maximum effect nesting `depth` (zero without effects), a stable `reason` and a human-readable `hint`. Branch on the reason. The wording of the hint may change.

| Reason | What the Host compared | What to try |
| --- | --- | --- |
| `color` | Base color plus the effect storage charged for this frame, capped at 67,108,864 bytes | Lower `pixelRatio` or reduce nested effects. |
| `upload` | Logical upload before batching against `maxUploadBytes` | Reduce draws or split the work. |
| `readback` | Staging plus output against `maxReadbackBytes`, including WebGPU row padding | Reduce backing dimensions or disable unused readback. |
| `canonical` | Converted pages plus the largest source copy | Use fewer or smaller pages. |
| `pending-frames` | Frame slots including this request against `maxPendingFrames` | Submit or dispose held uploads and wait for outstanding work. |
| `pending-upload`, `pending-readback`, `pending-pages`, `pending-geometry`, `pending-color`, `pending-canonical` | Existing charge plus this request for the named resource | Release held work. If the frame alone exceeds the limit, reduce its cost before retrying. |

Byte checks report `requestedBytes` and `limitBytes`. Only `pending-frames` uses `requestedFrames` and `limitFrames`. For example, a held 440-byte upload and another 440-byte request against an 800-byte limit give `pending-upload`, 880 and 800. These are logical charges. A refusal allocates no native resources and consumes no submission serial.

`EgretErrorOptions.details` accepts the same shape. The constructor copies only known own data fields, ignores invalid details and preserves the original `cause` and `cleanupErrors`. It never derives details from a foreign cause. The snapshot cannot be replaced. Treat application-supplied hints as text.

## Sources, regions and ordinary display content

The current source is authentic straight-alpha, top-left, sRGB RGBA8 ImageData2D, identified by object identity. Equal bytes in two source objects do not merge owners. Texture.imageData remains that genuine source; Texture.width/height and sourceRect retain packed-image meaning. A new read-only viewRegion records packed rectangle, logicalWidth/Height, trimX/Y and clockwise quarterTurn 0–3. Odd turns swap content dimensions. All fields are safe integers; content must fit both its page and untrimmed logical extent.

Texture-view descriptor reads are ordered: packed, logicalWidth, logicalHeight, trimX, trimY, quarterTurn; then packed x, y, width, height. Validation and owned snapshots finish before publication. Disposing the Texture wrapper does not invalidate a completed frame's retained source values. Explicit views reject sourceRect mutation; replacement uses a new view and the existing binding transaction.

| Consumer | Shared-profile behavior |
| --- | --- |
| Bitmap and resource/binding slots | Preserve exact lease, entitlement, token and atomic commit/rollback. The real bitmap slot stores packed and logical region data together; natural dimensions use the logical extent. |
| SequenceClip/SequencePlayer | Preserve full-page old Texture qualification, exact lease and applyAt rules. Capture translates the already committed crop/layout once and never advances time. Cross-page and complete Spine sequences remain later adapter work. |
| NineSliceBitmap | Build from untrimmed, unrotated logical dimensions. All nine pieces sample the same complete region; internal slice boundaries do not clamp separately. Leaf state and mesh slot publish atomically. Page-domain sampling is refused. |
| Mesh2D | Old geometry supplies linear light coefficients and zero dark coefficients in this explicit profile. New geometry supplies light RGBA, dark RGB and qualified UV values. Material selects the UV domain. |
| Graphics | Each primitive retains its encoded fill color and alpha. Decode fill RGB once; primitive alpha enters the final source once, separately from ancestor opacity. |
| TextField | Consume only the committed raster and current Scope/lease. Capture performs no font request or preparation and does not apply baked text color/alpha again. |

SequencePlayer and SpriteSheet accept the existing full-page Texture atlas contract. An explicit view remains immutable even when its packed rectangle fills the source page. SequencePlayer rejects it with SEQ_ATLAS_MISMATCH at the existing atlas check, after mode and clip authentication; SpriteSheet uses SPRITE_SHEET_ATLAS_INVALID after current resource qualification and before reading frame descriptors. An existing player whose Bitmap changes to another lease still reports SEQ_BINDING_CHANGED first. Internal atlas publication cannot bypass the view crop restriction. Legacy atlas layouts keep their existing integer range; conversion to this shared profile requires logical extents and trim values no greater than 2^20. After current resource qualification, an unrepresentable layout refuses with FRAME_PROFILE_METADATA_UNSUPPORTED. Legacy capture remains unchanged.

Region-domain Bitmap uses a complete logical quad with virtual transparent trim. Page-domain Bitmap draws its actual content quad at the trim offset and uses packed page UVs; it does not apply region coverage again. Existing bounds, layout and explicit hitArea remain the source of their own behavior.

## Material and color interpretation

The material stores light RGBA, dark RGB, blend, samplingDomain, filter, addressU/V, regionIsolation, mipLevel, minFilter/magFilter and maxAnisotropy. Defaults are identity light, zero dark, normal blend, region domain, nearest filter, clamp-to-edge, bounded isolation, mip 0 and anisotropy 1. Supported filters are nearest, linear and linear-srgb, with minFilter = magFilter = filter. Region addressing is clamp or repeat on each axis; page addressing additionally supports mirror-repeat. A region repeats with the period of its untrimmed logical size: each logical tap index wraps into [0, logical extent) before the trim, content and quarter-turn mapping, so trimmed margins are transparent in every tile and no texel outside the packed content is read. A repeating region is read by four wrapped integer taps when linear, whatever its isolation, and by one wrapped tap when nearest; with smaller copies, each tap wraps at the level's extent, which the level reach keeps exact. Its coordinates are qualified at 8,192 texels, as a repeating page's are. Unsupported requests refuse rather than silently changing sampling. Page-domain isolation uses the bounded placeholder; strict isolation applies only to regions.

For classic browser sprites, `filter: 'linear-srgb'` takes four level-zero texel samples with the same addressing and trim rules as nearest sampling. For each linear premultiplied tap (P, a) with positive alpha, encode clamp(P/a, 0, 1) to sRGB and multiply by a. Zero-alpha taps contribute zero. Interpolate these codes and alpha with bilinear weights. Divide the combined codes by the combined alpha, decode to linear light, then premultiply again. A zero combined alpha yields transparent black. Tint and blending follow the existing pipeline. The blend space is independent. This mode requires `mipmapFilter: 'none'` and its own batch. Ordinary `linear` continues to interpolate in linear light. The new mode is available on shared WebGL2 and WebGPU hosts. Native replay support is separate.

`mipmapFilter` is `none` unless given. `linear`, with the linear filter only, samples a picture drawn smaller than its texels from smaller copies of its page, blended between the two nearest levels. Preparation gives a page that any draw of the frame samples this way all its levels, down to one texel, each half the size of the one before rounded down, and counts their bytes against the frame's page limit. Each texel of a level is the mean of the two by two texels above it in linear light with alpha premultiplied, encoded as the page is. Both Hosts upload every level and read them by explicit level loads. A draw of a whole, upright, untrimmed page reads every level, scaling its coordinates by each level's size. A draw of a region of a page shared with other regions reads only the levels on which every edge of its packed rectangle, trim and logical size halves exactly; the region's texels on those levels contain none of a neighbour's. A level-0 sample is the same as without copies. `examples/mipmaps/verify.mjs` draws `examples/mipmaps` in a browser and reads the pixels.

All light/dark coefficients are linear values in [0,1]. Let a page sample be premultiplied (P,a), vertex coefficients be Lv/Kv/tv, material coefficients be Lm/Km/tm, and accumulated display opacity be o:

```text
V  = P * Lv + (a - P) * Kv
S  = o * tv * tm * (V * Lm + (a - V) * Km)
as = o * tv * tm * a
```

Image/text vertices use identity coefficients. Graphics can use white source, Lv = decoded fill RGB and tv = primitive alpha. UV/color interpolation uses explicitly rounded f32 preparation values; 2D interpolation is linear and B1 retains perspective interpolation.

| Blend | RGB with destination C | Alpha with destination ad |
| --- | --- | --- |
| normal | S + C(1 − as) | as + ad(1 − as) |
| add-accumulate | S + C | as + ad |
| add-preserve | S + C | ad |
| multiply-factor | S*C + C(1 − as) | as + ad(1 − as) |
| screen | S + C(1 − S) | as + ad(1 − as) |
| erase | C(1 − as) | ad(1 − as) |

The target subsequently saturates and quantizes. Add-preserve requires opaque output with an alpha-one clear; transparent output refuses it before presentation. Multiply-factor denotes this factor equation, not CSS multiply. These linear recipes do not promise pixel identity with an encoded-space Spine renderer.

## Canonical pages, filtering and output

The source representation is `egret.srgb-straight-rgba8/1`; its page representation is `egret.alpha8-capped-srgb-pma8/1`. Define standard sRGB decode D and encode E. For source channel byte C and alpha byte A, a = A/255 and P = aD(C/255). Store alpha A and RGB min(round(255E(P)), cap[A]), where cap[A] is the largest byte b for which D(b/255) ≤ a. Round is floor(x+0.5); transparent RGB is zero. The fixed 256-entry cap table has an independent exact reference. Compared with uncapped encoding this alpha8 representation can decrease a channel by one additional code; that is not a lossless or final-image error guarantee.

Pages use single-mip rgba8unorm-srgb, four bytes per texel. Conversion is charged by the full source page and occurs once for a newly resident page, not once per region. Apart from the block-compressed representation below, encoded-premultiplied and floating-point source representations are reserved design extensions and explicitly unsupported here; they are not disguised as existing ImageData2D values.

For a compressed page, read `SharedPage2D.compressedSource` before accessing pixels. Its RGBA-only `source` and `sourceRepresentation` throw `TEXTURE_IMAGE_COMPRESSED`. The `CompressedImageData2D` contains 4 by 4 blocks of ASTC 4x4, BC7 or ETC2 RGBA8 whose decoded texels stand for the page representation above. The content build makes them by applying the same rule with `premultiplyImageData2D` before it encodes; the error of the block encoder is outside this contract. The blocks are uploaded as they are into an sRGB texture of the block format (WebGL2 exact mode samples the UNORM format and decodes in the shader), with one level, and the page is charged its block bytes, one byte per texel. The sides of such a page are multiples of 4; a picture of another size is a texture view of its top-left part. A Host lists the formats it samples in `compressedPageFormats`, in the order ASTC 4x4, BC7, ETC2 RGBA8, and the list is empty while it has no device or context. A frame that draws a compressed page in a format the Host does not list, or with a filter that needs smaller levels, is refused with the profile code before any of it is drawn. See [compressed 2D textures](compressed-textures-2d.md).

For region sampling, q = (uW,vH) is the interpolated logical texel position. For either axis, with logical extent W, trim t and content extent w:

```text
r = clamp(q, 0.5, W - 0.5)
c = clamp(r, t + 0.5, t + w - 0.5)
g = min(1, max(0, r - t + 0.5), max(0, t + w + 0.5 - r))
```

Bounded linear sampling maps c into packed page coordinates after the declared quarter-turn and multiplies the sampled value by gx*gy. Strict region sampling uses four integer logical taps, transparent trim and integer rotation before weighting. Nearest uses a fixed floor rule and integer load. Page-domain UVs address the source page directly, with clamp/repeat/mirror applied at the sampling stage; a repeating region wraps its logical taps at the same stage. Never clamp or wrap vertex UVs before interpolation. POT and NPOT pages use the same policy; no atlas gutter is required by the descriptor.

WebGPU hardware linear sampling decodes sRGB texels before filtering. Its bounded region path has declared finite quality targets, not a universal promise of zero neighboring contribution. Strict integer region loads preserve the texel-index boundary. A sampled RGB-to-alpha clamp is only a numerical guard. WebGL2 may implement the same canonical reference through manual decoding/filtering because its applicable specification permits a different sRGB filter order.

The working target is rgba8unorm-srgb, with linear blending and format quantization after every write; it is not a floating-point target. Clear color is authored encoded RGB, decoded and multiplied by clearAlpha. Transparent output defaults to alpha-zero clear. Opaque output requires alpha-one clear. Frame and Host outputAlpha must agree.

One final resolve writes an ordinary preferred rgba8unorm/bgra8unorm canvas view with blending disabled. For decoded target (C,a), first clamp RGB to [0,a]. Transparent output is (aE(C/a),a), with zero at a=0; opaque output is (E(C),1). Canvas color space is sRGB and alpha mode matches outputAlpha. Copying internal encoded premultiplied pixels directly to the browser canvas is not equivalent. Readback records and normalizes the actual RGBA/BGRA storage order.

### Blend space

The above is the default blend space, `linear`: frame recipe `egret.linear-srgb-pma/1`, target `egret.srgb-pma8-target/1`. A Host option `blendSpace: 'srgb'` chooses the other. The Host advertises it as `sharedBlendSpace`, and every frame of an Engine made for that Host records it: recipe `egret.srgb-pma/1`, target `egret.encoded-srgb-pma8-target/1`. Each draw computes its colour exactly as in `linear`, then writes (aE(C/a),a) for its premultiplied (C,a), clamped to [0,1], or E(C) with alpha zero where a is zero. The working targets are ordinary rgba8unorm (WebGL2 RGBA8), so the fixed-function blend mixes the stored codes, as a 2D canvas and Egret 5 do: white at 10% over 0x1c2433 is about (51,58,71) instead of (93,96,101). The clear colour is its codes multiplied by clearAlpha; a glow's colour is its codes; the colour matrix of an effect reads and writes codes without the transfer; the final resolve copies the codes, RGB clamped to [0,a]. A Host draws only frames of its own space and refuses others as an unsupported profile. Filtering inside a texture stays in linear light. Play uses `srgb` unless asked otherwise; the engine, `createBrowserGame` and the World3D overlay use `linear` unless given. The Android project player accepts `linear` frames only. `examples/blend-space/verify.mjs` compares both spaces with the page's own 2D canvas.

## Frames, ordering and finite B1 composition

A completed frame owns frozen commands/pages/regions/materials/geometries arrays. Tables use first actual draw occurrence: pages by source identity, regions by source and complete region tuple, materials by complete value, geometries by authentic immutable identity. Every call creates new top-level arrays and frame identity. Saved frames contain no mutable display object, lease or Texture wrapper references.

Draw order remains node rectangles, Bitmap, Mesh, committed text, then children. Commands preserve dense ordinal, source occurrence, material, opacity and ordered clips. Explicit isolate enter/exit events remain even for a reached hidden/alpha-zero/empty node; an entirely skipped ancestor subtree emits no descendant events. Effective clip boundaries and validated empty/degenerate/clipped-out content preserve barriers. These are rendering boundaries, not a claim that a complete Spine slot adapter already exists. Capture emits a public empty barrier only for qualified content it has itself proved empty. Later Host clipping preserves the saved frame and its tables, retaining any newly empty draw as a private ordered preparation boundary. A resource or capability refusal remains an error.

Capture compares conservative stage-space bounds of Bitmap and committed raster text draws against their active rectangular clip chain. A draw that is strictly separated emits an empty barrier and adds no page or region. A partial or uncertain intersection still goes to Host preparation. Effect inputs use the clips inside the effect, since an outer clip applies to its composited result. Resource ownership checks and the limits of 4,096 regions and 1 GiB of distinct images remain in force.

Only contiguous compatible draws may batch; preserve full ordinal ranges and never cross A–B–A order, empty events or boundaries. Contiguous draws share a batch whatever their regions, opacities and pages, as long as their regions lie in one window of the region table and the batch samples at most eight pages. A batch draws its draws in their order, so a batch of pages A, B, A keeps that order. Current resource/Scope checks and complete logical charges run even when kept records are used.

The new scene path accepts a genuine existing SceneFrame3D plus an opaque shared frame. It keeps bounded opaque vertex RGB geometry, current MVP/index conventions and reverse depth clear 0/greater/write. It decodes each authored vertex RGB before f32 packing and perspective interpolation. The old encoded B1 shader/reference remains separate. Scene and UI plan atomically, draw into one owned target with one clear, then perform one resolve; UI ignores scene depth. Unsupported scene/alpha combinations refuse before submission.

The shared collector, the geometry preparation and the batches keep derived records between frames, as [Kept records](#kept-records) states. Adjacent batching remains required and uses the same 8 MiB concatenation owner; a kept batch takes the room there that it would take joined anew. Compatibility includes the complete material, the kind of draw, whether the draw has a region, the sampling strategy, the window of the region table and the ordered clips. A draw's region, opacity and page are not part of it: each vertex carries the place of its region in the window and the opacity of its draw, and the region's row of the table names its page. A batch samples at most eight pages; a ninth page starts the next batch. Logical fees are charged before any physical merge. Cold-path correctness is separate from performance acceptance.

## Kept records

A frame captured or prepared with kept records holds exactly what a frame captured or prepared without them holds: every value, the order of properties, every logical charge, every batch with its rows, and every refusal with its cause and its place. Kept records save work and nothing else. A record is kept together with the values it was derived from and is used again only while those are the same values; numbers are compared as Object.is compares them, so the two zeros differ, and objects by identity.

**Capture.** Each display node keeps what the capture derived from it: its matrix, from its parent's matrix and its own position, scale, rotation and anchor; its clip, from its clip rectangle, its matrix and the clips above it; the rectangles of its primitives; the rectangle and the region of its bitmap; and the commands it last gave. A command is given again when every value in it would be the same, its ordinal, occurrence and indexes into the frame's tables included, so a command record may be shared by frames while what its indexes name is always the frame's own tables. Every capture makes a new frame, a new list of commands and new tables. Nothing kept stands for a check: every node is counted, checked and charged for every frame, and every lease, Texture and TextField Scope is read for every frame, at the place it was read before. Mesh and TextField content and render effects are derived for every frame. What a node keeps holds no resource and no node, and goes with the node.

**Rest.** A node is at rest when no change has been recorded for it since it last gave its commands, when it inherits the same matrix, opacity, clips and material, when its first command has the same ordinal and occurrence, and when the frame's tables hold its material and its region at the same places. A node at rest that gave draws and nothing else, so no barrier, mesh, text or effect, gives those commands again, and nothing is derived for it. It is counted, checked and charged as any node is: that it is a live node of this engine under this parent, its authoring units, and the charges of its draws, all of them or none; and the lease of its bitmap is read, down to the image. When a table does not yet hold its material or its region at its place, when the lease cannot be read, or when the charges of its draws do not fit, the node is drawn as if it had not rested, and that decides the refusal. Every change to a node is recorded where it is made: to its position, scale, rotation, anchor, opacity, visibility, material, boundary, clip and effect; to its primitives, bitmap, mesh and text; to its parent and its children; and to the engine it belongs to.

**Preparation.** Each Host keeps the prepared draws of the last frame whose geometry it completed: for each draw its clipped polygons, the charges they were given, and after packing a copy of its vertex rows and their charge. A draw of the next frame takes a kept draw when the two have the same kind, matrix, rectangle and fill or geometry, ordered clips, material, region and page, and both or neither have an opacity of zero, under the same backing size, pixel ratio and limits. Material, page and geometry are compared by identity, as resources are everywhere in this profile. The kept draw is looked for where the last frame had it, up to two commands to either side of where the draw before it was found. Its charges are replayed first, all or none: if any does not fit what is left of the frame's budget, the draw is prepared as if nothing were kept, and that preparation decides the refusal. Every command's own numbers and every frame-wide limit are checked for every frame.

For a mesh triangle whose authored and placed winding are already qualified as nonzero and consistent, preparation may keep its canonical corners instead of normalizing the same three corners again. The six tuple comparisons and three predicates are charged atomically; a refused replay gives the original path its unchanged first refusal. Negative winding still reverses the corner order. The two texture-domain qualifications, clipping and all frame limits stay in order. This is an implementation detail, not a reduced logical budget.

**Packed records.** A kept draw has rested when its command is the same object as in the last frame and its page has the same place among the frame's pages. Preparation then gives the record it gave for the draw before, and the first frame in which that happens packs the draw into a record of its own that the Host keeps: its rows, with the place of its region in the table and its opacity, and its 128-byte block. While the draw rests, each later frame is given that record, for the charge of its rows alone. For a kept draw that has not rested, the kept rows are copied into the rows of the frame and the place of the region and the opacity are written into the copy. Draws next to each other with the same material, page and kind of draw share one block, whether or not they are kept. Rows and blocks that are kept with a draw are never written.

**Batches.** A Host keeps every batch it joins out of several draws: the packed records of those draws, in order, and the array of their joined rows. The batch that begins at the same command of the next frame is not joined again when joining would certainly take the same number of draws, each like the first, each with as many rows and the same page as the kept batch has at its place, and would be given the same room. The rows of each draw that has another packed record than the batch had are then written over its rows in the kept array, and nothing is written for a draw that has the same record. In every other case the batch is joined anew, and kept. Because the kept array is written again for a later frame, a frame whose upload is staged, and so reads its rows after later frames are prepared, is given batches of its own: it neither uses nor replaces the kept ones. The region table and the uploads are made for every frame.

A draw that changed in two frames running is kept without its polygons and rows until it has been the same once; it is then prepared once more and kept whole. A frame refused while its geometry is prepared leaves the kept draws as they were. A frame refused at a later stage has kept what the stages it completed keep: what is kept is always the whole result of a stage, and the next frame uses it under the conditions above. What a Host keeps is bounded at 65,536 draws and 48 MiB by the logical measure of [Budgets and lifetime](#budgets-and-lifetime) below: 32 bytes and 8 per field for a record, 24 and 8 per element for an array, the byte length of typed storage, and 256 for each kept draw. A frame the largest limits admit keeps less. A draw there is no room for is prepared for each frame, a packed record there is no room for is packed for each frame, and a batch there is no room for is joined for each frame. A Host that is closed, or is asked for a frame while it is not active, keeps nothing; another backing size, pixel ratio or set of limits drops what is kept. The frames a Host bakes into a layer neither use nor replace what its ordinary frames keep.

## Kept layers

A shared Host can keep a layer drawn once on the GPU, such as a map chunk or a static draw group. Many frames then place it without drawing it again.
- The WebGL2 Host always has them, as its [cached 2D layers](webgl2-executor-contract.md#cached-2d-layers) describe.
- A WebGPU Host has them when it is made with `enableLayers: true`. Its `createSharedLayer2D()`, `renderSharedFrameWithLayers(frame, placements)` and `getSharedLayerStatus()` follow the same contract.
- Without the option, a WebGPU Host makes no layer pipeline, and the three refuse with `WEBGPU_LAYER_DISABLED`.

**Baking.** `update(frame)` takes a transparent Engine capture with premultiplied output and whole-pixel sides, holding only rectangles and images drawn source-over without effects.
- The Host draws it at one texel per source unit into a target made for the layer, not one taken from the reusable pool.
- It uses the same page residency as ordinary frames.
- The canvas is not touched, and nothing is copied to it.
- A replacement leaves the last ready revision in use until the replacement's own completion proof; then the replacement is published.
- Frames that sample a revision pin it. `dispose()` releases a revision when the last of those frames retires.

**Placing.** `renderSharedFrameWithLayers` reads every placement before any native work.
- The layers are drawn over the frame's clear, in painter order, before every draw of the frame.
- Each is six corners, sampled nearest and scaled by the Host's pixel ratio.
- A placement may carry an `effect`: bounds and a multiplied and an added colour. It needs a Host also made with `enableEffects`. Pixels whose centres lie in the bounds take min(rgb × multiply + alpha × add, alpha).
- On WebGPU each placement has an 80-byte block: its origin and size, the target's size, the effect's bounds, the multiply and the add.

**Limits.** Both Hosts read placements and effects by the same rules and limits:
- 512 live handles, and 512 placements in a frame;
- 2,048 pixels on a side;
- 32 MiB of targets, pending and pinned revisions included.

**Device loss and close.** On WebGPU a revision belongs to the device generation that baked it. When that device is lost, the layers become `stale`, and their targets go with the device. After recovery, the application updates them again. Close disposes every layer.

`node tools/verify-webgpu-layer-cache.mjs <playwright-root> <new-output> [chromium]` checks layers in a browser through the Host's own readback. It covers:
- placement at a pixel ratio of two, against independent colours;
- painter order and transparency;
- camera motion without page writes;
- an effect;
- a real device loss, manual recovery and an explicit rebuild.

## Budgets and lifetime

These are logical admission/ownership ledgers, not exact JavaScript heap or driver-memory measurements. Checked integer arithmetic and full charges precede publication. Cache hits and partial visibility do not reduce logical fees.

| Ledger | Bound |
| --- | --- |
| Source | Axis ≤4096, so pixels ≤16,777,216 and bytes ≤64 MiB per image (4,194,304 and 16 MiB through Engine 7.4.0) |
| Frame pages | Distinct sources ≤1 GiB, a guard against a frame no device holds; their number is bounded by the regions. What a frame uploads is not limited apart. A Host given `maxFramePageBytes` admits at most that |
| Regions/materials | ≤4,096 distinct regions and ≤256 complete materials. A Host admits at most its `maxFrameRegions` regions |
| Tree/commands | ≤65,536 nodes, authoring units, occurrence-charged source triangles and draw-plus-barrier commands; ≤262,144 ordered clip references |
| Geometry | V≤65,536, I≤196,608; indices in triples; new payload 88V+4I bytes, old payload 64V+4I; each ≤4,980,736 bytes, ≤128 unique values/16 MiB per frame |
| Preparation | ≤1,048,576 vertices, 4,194,304 predicates, 4,194,304 tuple comparisons (1,048,576 through Engine 7.4.0), 64 clip polygon corners |
| Upload | Default 32 MiB per call/64 MiB pending; 52-byte new 2D vertices, 128-byte non-dynamic draw uniforms and 48 bytes for each region of the frame, plus generated indices/B1 charges |
| Page textures | Without an option the budget is automatic: it starts at 64, 128 or 256 MiB by the memory of the device and is never less than the pages in use. See [page textures](#page-textures). A Host given `maxReadyPageBytes` keeps ready pages within exactly that. At most 8,192 textures |
| Kept records | Per display node, the records the capture derived from it; per Host, the prepared and packed draws and the joined batches of its last frame, at most 65,536 draws and 48 MiB |
| Active color targets | Four bytes per backing pixel, ≤64 MiB per frame and ≤128 MiB for at most two accepted frames; configured/device caps may be stricter |
| Reusable retention | Buffers plus owned color/depth targets share one 32 MiB/4,096-entry idle-and-return-reservation authority |
| Other existing bounds | Batch concatenation ≤8 MiB; readback staging plus output defaults to ≤64 MiB; original B1 geometry/uniform/depth limits remain, including depth ≤16 MiB per call/32 MiB pending |

The packed vertex stride is 52 bytes: position float32x2 at 0, UV float32x2 at 8, light float32x4 at 16, dark float32x3 at 32, and at 44 a float32x2 holding the place of the draw's region in its window of the region table and the opacity of the draw. Both are the same at every vertex of a draw and reach the fragment stage without interpolation. The 128-byte draw uniform is eight aligned vec4 blocks and holds what is the same for a whole batch: viewport at 0, light/tint at 16, dark at 32, the pages of the eight texture units at 48 and 64, sampling domain in the last value at 80, sampler policy at 96 and execution data at 112. The eight values at 48 and 64 are, for each texture unit, the index in the frame of the page that unit holds, and 0xffffffff for a unit that holds none; the block of a draw without a region holds eight zeros there. The viewport holds backing width and height followed by the origin in backing pixels. WebGPU local effect passes use the target size and origin. Other batches keep the full surface and a zero origin. WebGL2 translates its native viewport for local effects. The first three values at 80 and the first two at 112 are zero. Unused padding is zero. Opacity, vertex alpha and material alpha each apply once, in that order, as before. Every logical draw retains its 128-byte uniform charge even when batching reduces physical allocations.

The region table holds twelve uint32 values for every region of the frame, in frame order: logical width and height, trim x and y; content width and height in logical orientation, packed x and y; quarter turn, the index of the region's page in the frame, and that page's width and height. It is uploaded once with a frame that has a draw with a region, in a uniform buffer, and charged 48 bytes for each region of the frame. A draw reads it in the vertex stage through a window of 341 consecutive regions, 16,368 bytes, the most that fits the uniform block size every WebGL2 context provides. A frame of at most 341 regions has one window. A larger frame has more, and a batch ends where the next draw's region is in another window. A draw without a region reads no table, and a frame without such a draw uploads none.

A batch of one page is drawn by a pipeline with one page texture, read directly. A batch of two to eight pages is drawn by a second pipeline with eight page textures: the vertex stage finds the texture unit whose value in the draw uniform equals the page index in the region's row, and the fragment stage reads that unit. Every read of a page is at an explicit level, so the selection needs no derivative. A unit the batch does not name holds the batch's first page again and is never selected. Both pipelines compute the same values from the same page texels. A Host requires eight texture units of its device or context.

In WebGPU the window is the one binding of a second bind group of a sampled draw, made for each pipeline and window a frame uses; windows start at multiples of 16,384 bytes from the table's place in its buffer. A shared WebGPU Host requires maxBindGroups ≥ 2, maxVertexAttributes ≥ 5, maxVertexBufferArrayStride ≥ 52, maxUniformBuffersPerShaderStage ≥ 2, maxUniformBufferBindingSize ≥ 16,368, maxBindGroupsPlusVertexBuffers ≥ 3, maxInterStageShaderVariables ≥ 8, maxBindingsPerBindGroup ≥ 10 and maxSampledTexturesPerShaderStage ≥ 8, all within the default limits of WebGPU, and refuses a device below them before any target is configured. Blend/output policy and resource/session identity remain complete separate key fields.

**Uploads.** How the rows and blocks of a frame reach the GPU is not part of its logical charges, which are unchanged. The WebGPU Host writes every vertex row of the frame, batch after batch, into one vertex buffer with one `writeBuffer`; a draw names its first vertex there, and a pass binds the buffer once. It writes the block of every draw, the region table, and the block of every effect group and of every kept layer into one uniform buffer with one `writeBuffer`, each at a multiple of 256 bytes, the alignment of a bound offset that every device accepts; draws that share a block share its place, and the offset is part of a binding's cached key. Each of the two buffers is asked of the retention authority at a size class: the next power of two from 4 KiB, at most the device's largest buffer. A frame whose rows differ from the last frame's therefore takes a buffer that a finished frame gave back, under the same proofs, fences and joint limits as before. A frame larger than the device's largest buffer takes another buffer of the same kind where one is full; no part is split between two. The WebGL2 Host keeps its one vertex, uniform and region-table buffer for a record and writes each with one `bufferSubData` of a block copied first: the rows one after another, the blocks at their aligned stride, and the region table up to its last row. A staged upload writes the same blocks, in chunks of whole rows or of 16-byte values.

Frame metadata has a separate 32 MiB logical limit: header 256; each of five tables 24+8*length; page record 96; region 128; material 192; draw 192; barrier 64; owned clip value 80; clip-array 24+8*length. Payload is charged separately, and shared immutable clip values are counted once while every reference is charged. This does not limit caller-retained frame totals or imply a physical heap bound.

Texture/page keys include real source identity, representation, format, usage, mip count and device session. Target keys include kind, dimensions, format, usage, sample/mip/layer count, recipe and session. Borrowed canvas textures never enter a pool. Every accepted target is exclusive until all queue, error-scope, mapping and readback obligations settle.

The Host remains the sole native lifecycle owner. A shared private retention authority handles atomic reservations and identities only. Reserve return capacity before publishing idle resources; rollback preserves all owners still requiring native cleanup. Eviction uses global return FIFO. Oversized or overflow targets are transient rather than a new optional-pool rejection. Unknown destruction retains its charge, disables session reuse and stops acceptance; it is never treated as successful release. Unknown memory can exceed the idle limit and must be reported separately.

Page bytes and conversion memory hold no frame back. A frame waits only for the frames, uploads, readbacks, geometry and color targets that are pending. Buffer and target claims and their return reservations are atomic under the one retention authority.

### Page textures

`maxFramePageBytes` and `maxReadyPageBytes` are limits a developer may give, up to 1 GiB and 4 GiB. A given limit is kept to exactly: a frame that names more is refused with a cause of `WEBGL2_FRAME_BUDGET` or `WEBGPU_FRAME_BUDGET`, and ready pages never pass theirs. Leave both out and the Host decides, by the same rules in both Hosts. For use, see [how 2D textures are kept](2d-textures.md).

- A page is one image in one encoding, with the levels it is drawn at. Its charge is the bytes of its texture: every level, and the blocks of a compressed image. Naming a page that is already there costs a frame nothing.
- A page is found again from the submission of the frame that wrote it. The next frame draws it before that frame has finished, without uploading it.
- A page of the frame being planned, or of one that has not finished, is never deleted. Of the others, those drawn longest ago go first.
- The budget is the larger of its set size and 1.25 times the most the last 120 frames drew from. It is set to 64 MiB where `navigator.deviceMemory` is at most 2, to 256 MiB where it is at least 8, and to 128 MiB otherwise. A frame that needs a page beyond it lets others go until 95% of it is left. The budget never refuses a frame.
- When four pages are uploaded again within 300 frames of being deleted, the set size grows by a quarter, to at most 512 MiB.
- When a device runs out of memory, three quarters of what it held become the most the budget may be, at least 32 MiB. The same holds for a context or device lost within 600 frames while it held 64 MiB or more. It carries over a recovery, and a given `maxReadyPageBytes` does not lift it. If pages then come back too soon, as four in 300 frames do, that bound is raised by a quarter: first 600 frames after it was set, and after twice as long each time the device proves it right, up to 15,360 frames. Without trouble it is raised by a quarter after 3,600 frames too, and after twice as long, up to 57,600, each time that was too soon. It is dropped once it is above what the budget would be without it.
- A page out of view lets go of the pages beyond what its last 120 frames drew, or beyond 32 MiB if that is more, and of its idle buffers and targets. `reportMemoryPressure('moderate')` lets go of all pages beyond what those frames drew and sets the bound as a refusal does; `'critical'` also deletes idle buffers and targets.

**Sent before a frame.** `prepareSharedImages(images, { mipmaps, ahead })` of a Host sends pages between frames, in writes of at most 4 MiB and turns of 2, 4 or 12 ms, and resolves whether every one is there. It never lets go of a page in use. Prepared pages are let go last for 3,600 frames. With `ahead`, images of fewer than 65,536 bytes are left to the first frame that draws them, only spare room is used, and nothing is sent for ten seconds after `'critical'`. A frame that needs a page sent in part sends the rest of it.

**Large frames.** After `holdLargeFrames(waitMs)`, a frame with more than 64 MiB of pages to send is refused with a cause of `WEBGL2_BACKPRESSURE` or `WEBGPU_BACKPRESSURE` while the Host sends them, 12 ms each time it is asked, until at most 16 MiB are left or `waitMs` is over. Then the frame is drawn whole. No frame is held within a second of one that was. Staged frames, kept layers and frames with a readback are never held. A Host does not hold unless told to; `createBrowserGame` tells its Host 250 ms.

**Images whose pixels change.** An image of `createWritableTexture` keeps its identity, so its page stays. The frame that draws it next writes the rows and columns written since, joined where they lie close, and at most eight rectangles; a page with smaller copies or at half its size is written whole. A staged frame that has not been submitted, and a page read back from an older captured frame, show the pixels of the time they are read.

**Pages of data.** A page whose `encoding` is `'data'` holds the bytes of its image as they are given, in a linear format, without premultiplication or smaller copies. It has no half size, and it is left out only when the device refuses it.

**Targets of effects.** The target of a group whose effects change size a little from frame to frame is kept while the group fits it and fills at least half of it, and grows in steps of 64 pixels. The effect is computed within its own size, so the pixels do not change. When the targets of a frame pass 32 MiB, exact sizes are used.

**When a page does not fit.** The Host deletes the pages nothing draws and its idle buffers and targets, and tries again. If that is not enough, the page is held at half its width and height, a quarter of its bytes, made with the averages of a mip level. If that does not fit either, the other pages of the frame are made smaller too, the largest first, and only then are the draws of a page left out. The rest of the frame is drawn. The same is done when an effect, a buffer or a target has no room beside pages that are all there already. A page of fewer than 16,384 pixels, and a compressed one, has no half. The page is tried whole again after 120 frames; each refusal doubles the wait. `onDiagnostic` is told `WEBGL2_OUT_OF_MEMORY` or `WEBGPU_OUT_OF_MEMORY`. The Host stays active and `firstFailure` stays null.

WebGL2 knows of the refusal while it draws the frame, so that frame is drawn. WebGPU tells after the frame: that frame is lost, and the next one is drawn from fewer or smaller pages. `whenIdle()` and `completed` reject for the lost frame. A page left out in WebGPU is first tried at half its size, then whole, beside a frame that does not draw it, so that asking loses no frame.

A layer keeps what it was baked with. When there is no room for one of its pictures, its `update()` rejects with `WEBGL2_OUT_OF_MEMORY` or `WEBGPU_OUT_OF_MEMORY` and the layer keeps the revision it had: bake it again later, or from fewer pictures.

### First use of an atlas across two WebGPU frames

After all mip levels of an immutable atlas have been written and its direct draw has been submitted, a later direct draw on the same queue may sample that texture while the first fence is outstanding. The Host matches the current device generation, image identity, crop, format and mip-level count. The borrower pins the texture and observes the producer’s validation scopes as well as its own completion. The page qualifies for the ready cache only after the producer retires successfully and the cache has room. A page larger than the cache can still serve both draws and is released after the last borrower retires.

Cancellable staged uploads keep private ownership until they qualify for the ready cache. Cancelling a stage or failing to submit leaves its partially uploaded page unavailable to other frames. A lost device invalidates the generation. A retry acquires a fresh device texture and uploads the source again.

In the asset-free Bitmap reproduction, two consecutive frames revealed a 1024 × 1700 RGBA atlas. On Windows and Galaxy Z Fold7, each of three candidate runs per device bound the same texture in both draws and issued one full write (6,963,200 bytes). The two interleaved baseline runs on each device issued two writes (13,926,400 bytes). Every second draw was submitted before the first fence callback. Purple, orange and transparent-background sample pixels matched, and closing the game released the atlas. These counts measure upload traffic. The remaining Fold7 browser frame intervals have no confirmed cause.

On both devices, a separate recovery run destroyed the test’s WebGPU device, observed device loss and recovered the shared Host on a new device. The original CPU resource lease served both generations. Each generation uploaded the atlas once, produced identical RGBA samples and drained its pending work at shutdown.

### CPU cost of first atlas use

The first upload converts straight RGBA to premultiplied sRGB on the rendering thread. For each block of up to 1,024 pixels, a few pairs of adjacent alpha bytes select the conversion loop. Blocks with runs of transparent or opaque pixels can skip writing transparent black and copy opaque RGBA directly. The loop still reads each pixel’s own alpha. Other blocks use the existing color table throughout. Both paths give identical bytes, including for transparent pixels with nonzero source RGB. Mip levels are generated from the converted base. The source copy and output have separate ownership.

On a Galaxy Z Fold7, six interleaved pairs used the same WebGPU Nezha Sea scene and game-owned audio. With title prewarming disabled, the median time from the trusted click handler to the first WebGPU submission returning for a frame in which the simulation advanced fell from 46.35 to 34.00 ms. All six pairs improved, by 9.8–14.4 ms. With prewarming enabled, the two-pair medians were 16.4 and 15.8 ms. In a separate CPU comparison on the same device, converting the game’s 1024 × 1700 atlas took less time in all twelve pairs. Randomly distributed alpha and intermediate-only alpha showed no consistent change in that same-size comparison. Each gameplay run still wrote the 6,963,200-byte atlas once. CPU submission and the first sampled compositor image are separate observations. In a separately traced pair the pixel loop fell from 18.33 to 9.17 ms. In three pairs of compositor captures, the median upper bound for the first image containing the character was 55.2 and 55.0 ms.

## Numeric qualification and verification

New positions/UVs are checked for finite input, explicitly rounded with Math.fround, then checked for their rounded finite/range validity. Light/dark coefficients must first satisfy the original finite [0,1] input range before rounding, so an out-of-range value cannot gain admission by rounding. New immutable factories normalize signed zero. Logical extents and qualified interpolated q are bounded by 2^20. This is an arithmetic bound, not a precision proof. The Host preparation stage validates GPU q qualification; pure capture does not enforce that device-execution rule. Periodic page q has an initial tighter absolute bound of 8192 texels; exceeding it refuses without vertex wrapping or probe-based admission. The independent reference preserves the declared rounded input and distinguishes binary64 reference calculations from product f32 execution.

Before native execution, freeze source/build identities, exact cases, sample coordinates, output policy, literal expected RGBA, layer counts and negative-control margins. The reference independently performs source encoding, taps/trim/rotation, material, each blend and target quantization, then resolve. It never calls product helpers to produce expectations.

| Finite quality row | Per-channel absolute RGBA8 error limit |
| --- | --- |
| Q0: identity-material transparent zero, opaque primary/black/white endpoints, declared uncovered regions | [0,0,0,0] |
| Q1: one flat/nearest layer | [1,1,1,1] |
| Q2: one filtered/trimmed/two-color layer, or one scene gradient | [2,2,2,1] |
| Q3: two–four effective color writes, including scene and UI | [3,3,3,2] |

Each named pixel/channel must pass; no averaging hides failures. Red-region/blue-neighbor tests separately require forbidden blue ≤1 for bounded hardware and exactly zero for strict sampling. Transparent safe areas remain exact zero. A scene write rejected by depth is not a color layer; a far write later overwritten by a near write counts twice. Four layers bound this fixture's proof, not general runtime scene size.

An assigned native wrong-model witness must differ by at least 16 codes and at least 4T+4, where T is its channel tolerance, before execution. A timeout or import error is not a pixel counterexample. One-code cap omissions use exact CPU controls. Retain complete raw images and separately check transparent RGB≤alpha and opaque alpha=255; those checks are not full-image color comparisons.

Coverage includes four rotations, trim, no-gutter boundaries, both UV domains, wrapping, nine-slice, clips, two-color coefficients, every blend/alpha policy, ordering, saved frames, real concurrent targets, failures and new linear B1. Small and maximum legal POT/NPOT page pairs run separately within page budgets. Real browser results, allocation/upload counts, timing, other devices and physical display appearance remain distinct. Failures stay recorded and thresholds cannot be fitted after observation.

## Reproducible finite native matrix

The fixed inputs and literal target bytes are in `tools/shared-rendering/native-cases.json`. Run `node tools/shared-rendering/check-native-cases.mjs` to reconstruct input-to-reference relationships from source page patterns, geometry, UVs, clips, material and layer order. This check shares the scalar color oracle; it establishes neither a second independent color oracle nor product or browser acceptance.

| Group | Cases | Named points | Scope |
| --- | ---: | ---: | --- |
| A | 3 | 42 | Exact endpoints, flat alpha and output resolve |
| B | 4 | 52 | Two-axis filtering and two-color coefficients |
| C | 4 | 56 | Trim, rotations and bounded/strict region isolation |
| D | 3 | 46 | Region/page domains, address seams and nearest floor |
| E | 5 | 34 | Interpolated UVs, nine-slice seams and clip coverage |
| F | 4 | 31 | Blend modes, mixed order and alpha policies |
| G | 4 | 12 | World3D: a vertex-coloured mesh, a hidden mesh behind it and zero to three screen layers |
| H | 3 | 48 | Legal POT/NPOT page-size pairs without neighboring bleed |

The 321 points comprise 299 color points and 22 coverage-only points, with 1,236 assigned channel comparisons and 104 additional bleed checks. Eleven wrong-model witnesses have fixed scalar margins. Each actual native mutation still requires a healthy run, one recorded product-emission change, its assigned numeric failure and a restored healthy run. A missing capability, startup error or timeout never supplies that numeric failure.

### The G cases on World3D

The G cases were written for the linear B1 path, which the shared Hosts no longer have. They now draw through World3D, the engine's retained 3D renderer, using the public `@egret/engine/world3d` and `@egret/engine/webgpu/world3d` entries, which only these cases load. Each case lends its device to `createWebGPURenderer3D` and renders into a 256 × 256 `RenderTarget3D`, an `rgba8unorm-srgb` target read back with `readRenderTargetPixels`:

- An orthographic camera looks at an unlit, double-sided, vertex-coloured triangle covering the same pixels as before. World3D colours are linear, so the case gives the linear values of the authored sRGB colours, and the check verifies that relation.
- A white triangle behind it is drawn after it by render order, and the depth test must reject it. The receipt requires both meshes to be drawn and none culled.
- Zero to three screen layers (`createScreenLayer3D`) cover the scene: one-texel textures of the former UI pages at opacity 0.5, blended in linear light, with the target quantized after every write.

The references come from the same scalar oracle: the interpolated linear vertex colour, then each layer, with sRGB target quantization. The nested clips of the former G03 are gone, because a screen layer covers the whole target and has no clip; 2D clip coverage stays in E04. Control N09 now declares the vertex-colour varying of the emitted World3D WGSL flat (`@interpolate(flat, first)`), so every fragment takes the first vertex's colour and the red channel of G00 point p0 must fail. The scene is also drawn to the canvas for the screenshots, which are not compared.

The collector maps the World3D entries and the public entries the WebGPU one brings with Play (UI, text, paragraph, bitmap fonts, kit, audio, hover and gamepad input). It admits the two input aliases only at their importers and bounds the closure at 512 modules. The other ten controls changed only their anchors, where the emitted source moved, and keep their wrong models.

On 2026-12-08 the gate passed on Windows with Edge 158.0.4370.61, Node 26.7.0 and Playwright 1.64.0 on an NVIDIA RTX 5090 Laptop GPU, on the repair commit and on that commit merged with the then-current Wing fixes; a comparison run with Playwright 1.62.1 also passed. All 63 runs completed, and each control read exactly the value its wrong model predicts on its assigned point. The [record](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/browser-gates-world3d-20261208.json) keeps the identities and values.

The opt-in collector is `node tools/verify-shared-webgpu.mjs --playwright <absolute-installed-package> --channel msedge --output <fresh-absolute-private-directory>`. It uses Node 26.7.0 or newer within 26.x and Playwright 1.62.1 or newer within 1.x, and records the versions that ran. It uses default Edge without additional flags, a 256×256 backing surface and explicit rendering pixel ratio 1. Actual browser DPR, adapter, device limits, source/emitted inputs, readback and cleanup are recorded. A known fallback adapter is outside this hardware-quality run. Complete RGBA and black/white background screenshots are retained before cleanup. These screenshots do not qualify physical display appearance or ICC behavior.

Raw files and failed receipts remain private execution artifacts; the public evidence records their actual scope and relevant identities. A qualified named-point violation is FAIL. Unproven execution, source identity or cleanup is INCOMPLETE. These fixed checks do not replace legacy browser regressions, full local gates, other devices or sustained performance.

The current contributor entry also exposes this collector as `node tools/browser-verify.mjs --suite shared-webgpu --playwright <absolute-installed-package> --output <fresh-absolute-private-directory>`. It requires the complete 63-run schedule, retained raw samples, assigned failures and cleanup receipts. The [implementation record](shared-rendering-evidence.md) separates observed results from the remaining package obligations.

## Implementation and acceptance

Implement in four connected steps: authentic CPU inputs and independent references; existing display/lease capture with ordered preparation; shared page/target/Host execution including linear B1 and final resolve; then full regressions, actual browser matrix, bilingual evidence and protected integration. These are internal steps of one deliverable, not additional project milestones.

Completion requires the public SDK chain and old strict consumers, meaningful failure controls, independent source/result review, all affected legacy browser gates and new finite native acceptance. Full Spine, authorized Editor assets, mobile hosts, M1.2 formal timing and M1.5 recovery/sustained workloads retain their own open acceptance. No speedup follows merely from fewer allocations or uploads.

## Sources and independent implementation

The representation and ownership code are first-party Egret work under Apache-2.0. API and numerical requirements use the [WebGPU format rules](https://gpuweb.github.io/gpuweb/#texture-formats), [filter modes](https://gpuweb.github.io/gpuweb/#enumdef-gpufiltermode), [WGSL textureSampleLevel](https://gpuweb.github.io/gpuweb/wgsl/#texturesamplelevel), [WebGPU conformance tests](https://github.com/gpuweb/cts) and [OpenGL ES 3.0.6](https://registry.khronos.org/OpenGL/specs/es/3.0/es_spec_3.0.pdf). These define relevant semantics, not this engine's observed quality or speed.

Spine requirements use the already recorded core 4.3.13 at [revision b7beb2cc](https://github.com/EsotericSoftware/spine-runtimes/tree/b7beb2ccbbce667a12c02f44d070644f59b04968/spine-ts/spine-core). This package adds no third-party renderer or runtime distribution. Original notices, API qualification, authorized export compatibility and distribution conditions remain separate from first-party implementation and later complete Spine acceptance.
