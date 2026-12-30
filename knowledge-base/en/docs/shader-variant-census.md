# Shader variant census

English | [简体中文](../../Cns/docs/shader-variant-census.md)

The engine builds its shaders from flags. World3D assembles a WGSL module for each set of `ShaderFeatures3D` flags and a GLSL program for each list of defines, and the shared 2D Hosts choose among sampled, paged, solid, resolve, effect and layer sources. A variant that no test draws can still be refused by a device. The shared 2D spread shader once named a value `from`, a reserved word in WGSL, and only a device found it: Dawn refused the module at `createShaderModule` ([hardware results](shared-2d-hardware-results.md)). The World3D browser comparison compiles only the variants its seven scenes happen to draw.

Two checks cover the variants the engine can build:

- **A headless WGSL lint** runs in the ordinary test suite, so continuous integration refuses a reserved word before any device sees it.
- **A browser census** compiles every enumerated variant on WebGPU and on WebGL2 in Edge.

Both read the same enumeration, made from the engine's own generators.

## The headless lint

`tools/shader-variants/wgsl-lint.mjs` tokenizes WGSL and refuses:

- a reserved word anywhere in the module;
- a keyword used to name a value, function, structure, member or parameter;
- a name that is `_` or starts with `__`;
- a name declared twice in one scope, or a member named twice in one structure;
- two module resources on one `@group` and `@binding`;
- two members or parameters on one `@location` or `@builtin`;
- an unbalanced bracket or comment.

The 26 keywords and 146 reserved words are copied into the tool from sections 16.1 and 16.2 of the [WGSL specification](https://www.w3.org/TR/WGSL/#reserved-words), W3C Candidate Recommendation Draft of 28 November 2026. The lint is not a compiler: a module it passes must still compile on a device.

`tests/rendering/shader-variant-lint.test.mjs` lints every enumerated WGSL module. The test also restores the historical spread shader by renaming `sampleOrigin` back to `from`, and requires the lint to refuse it. It also checks that every World3D material pipeline the census enumerates reads at most 8 vertex buffers and 16 attributes, WebGPU's default limits, and gives each input of its vertex stage once. It checks as well how extensions are put into a shader: their order, slots, keys and bind group layouts. It runs in about a second.

## Which variants are enumerated

`tools/shader-variants/variants.mjs` enumerates the variants; it imports nothing. `tools/shader-variants/sources.mjs` loads the generators from the built engine, and it is the only module that imports them (see the shader variant census section of `AGENTS.md`).

**World3D materials, WGSL.** The flag space has 50 factors: the shading (six values), the pass (five colour passes and two depth passes, which set `depthOnly`, `linearOutput` and, for a cut-out material in a multisampled pass, `alphaToCoverage`), 45 flags of `ShaderFeatures3D`, a vertex hook, a normal hook, and a fragment hook that is absent, plain or discarding.

**World3D materials, GLSL.** The flag space has 49 factors: the shading, the alpha mode, the renderer's 28 variant bits, 15 material properties that `buildMaterialDefinesWebGL23D` reads, the same three hooks, and whether the hooks read object space. Each row becomes a real `Material3D`, and the engine's own `buildMaterialDefinesWebGL23D` and `buildMaterialShader3D` turn it into a program.

The full cross product of either space is far too large. Each space has clauses: the conditions under which the renderer sets each flag, as `WebGPURenderer3D.features()` and `WebGL2Renderer3D.meshProgramVariant()` state them. For example, a tangent needs a normal map, and a normal map needs a lit colour pass and coordinates. Two clauses come from documented contracts rather than code:

- A splat material leaves the map, emissive, occlusion, metallic-roughness and light-map slots unset (`Material3D.splat`).
- GPU particles draw their own quad with instance colours (`GpuParticles3D`).

A small satisfiability search finds rows that satisfy every clause. The covering design of each space has three parts:

- **single**: for every value of every factor, the smallest row that holds it;
- **pair**: greedy rows until every pair of values that some valid row holds is held by a chosen row;
- **maximal**: for every shading, rows with every flag on that can be on, each built in two orders. On WGSL they start from two colour passes, a target pass and a depth pass; on GLSL from a cut-out and a blended material in a colour pass and a cut-out material in a depth pass.

The design is complete for pairs: all 5,761 admitted WGSL pairs and all 5,227 admitted GLSL pairs are held. It does not hold every triple. Rows that produce identical sources are compiled once.

**Engine hook materials.** These are the materials the engine makes with shader hooks: water, volumetric fog, the seven procedural surfaces, each laid in the world and in object space, and jelly. Each is compiled as an ordinary draw, as a rich draw and as a depth pass; on WGSL the depth pass is compiled only where a hook runs in it. The census plugs its own test hooks into the covering design. They read only what the hook contract offers, and the discarding one runs in depth passes.

**Everything else, whole.** World3D post-processing passes compile with and without custom hooks, including the atmosphere hook. The sky, mipmap and depth-resolve shaders compile as the engine builds them. The shared 2D sources compile for every kind, blend, colour space and repeat option, together with the resolves, effects and kept layers of both Hosts. The 2D pipeline descriptors are captured from the engine's own pipeline functions.

## Running the census

The census is the `shader-variants` suite of the browser gate. It uses the tool versions and Edge that [Getting started](getting-started.md#contribution-metadata-and-browser-checks) names:

```text
node tools/build.mjs
node tools/browser-verify.mjs --suite shader-variants --playwright <installed-playwright-module> --output <new-directory>
```

The collector `tools/verify-shader-variants.mjs` can also run directly with `--playwright`, `--output` and `--channel msedge`. It launches Edge headed with the default flags. It serves only its page, the page's script and the enumerated sources. On the computer of the first results, a run took about 15 seconds.

On WebGPU, each module goes through `createShaderModule` inside a validation error scope, and through `getCompilationInfo`. Each module's render pipelines are created with `createRenderPipelineAsync`, using the bind group layouts, vertex buffers, formats, sample counts and alpha-to-coverage that the renderer gives them. On WebGL2, each program is compiled, linked and drawn once into a small target with zeroed uniform blocks and a texture of each sampler's kind. ANGLE's Direct3D 11 backend compiles some pixel shaders only at draw time, so a link alone would miss them.

## Reading the report

The output directory holds three files:

- `report.json`: the status, the Node, Playwright and Edge versions, the adapter and renderer, the design's coverage, counts per backend, and every failure with its flags and the browser's own error text.
- `variants.json`: every variant with its flags, its source hash and its result.
- `lint.json`: the lint's findings for every WGSL module.

The sources of failing variants are written to `failures/`. Compiler warnings are kept with each variant and do not fail it. The suite passes only when every variant compiled, the lint found nothing, both designs held every admitted pair, the adapter was not a fallback adapter and the inputs did not change during the run.

A failure has one of two meanings:

- **A reachable variant failed.** This is an engine bug, never a reason to drop the variant.
- **A clause admits a row the renderer never builds.** The clause is corrected, with the code or contract that shows it.

## First results, 2026-12-10

The census ran on Windows 11 with Edge 158.0.4370.61, Playwright 1.65.2 and Node 26.7.0. WebGPU ran on an NVIDIA Blackwell adapter; WebGL2 ran on ANGLE Direct3D 11 with an NVIDIA GeForce RTX 5090 Laptop GPU. [The run's record](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/shader-variant-census-20261210.json) lists every failure with its flags and error text.

- WebGL2: all 142 programs compiled, linked and drew. Some gave warnings but no errors: ANGLE notes that dynamic indexing of vectors is emulated, and the Direct3D compiler warns of gradients in loops with a varying count (X3595, World3D materials) and of a possibly uninitialized variable (X4000, shared 2D sampled programs).
- The lint found nothing in 163 WGSL modules, and Dawn reported no message for any of them.
- WebGPU: 133 of 163 modules passed and 30 failed, out of 254 pipelines. All 30 failures share one cause.

**Skinned instanced draws on WebGPU.** An `InstancedMesh3D` with a bound skeleton reads joints and weights as well as its instance matrices. When its geometry also has tangents, vertex colours or a second coordinate set, and the mesh has instance colours, its pipeline needs 9 or 10 vertex buffers. WebGPU allows 8, so Dawn refuses the pipeline: "Vertex buffer count (9) exceeds the maximum number of vertex buffers (8)." The command buffer that draws with it is then invalid, so the whole frame is lost.

The same scene built through the public API reproduces it. The scene is a skinned cylinder with tangents and vertex colours, drawn by an `InstancedMesh3D` with `setColorAt` and `bind`. WebGPU reports the invalid pipeline and command buffer, and WebGL2 draws the scene. Baked crowds (`SkinnedInstancedMesh3D`) already give up tangents, vertex colours and second coordinates for this limit; ordinary skinned instancing does not.

The fix needs a decision: which inputs such a draw gives up, or how they are packed. It is recorded here and not made in the census change. The census keeps these variants and stays failing until the renderer handles them.

The first run also corrected two clauses that had admitted rows the engine does not build. One was a splat material with maps in the slots its layers take; it exceeded WebGL2's 16 fragment samplers. The other was GPU particles without instance colours, which the generated WGSL reads.

## Vertex buffers, 2026-12-10

The WebGPU renderer now binds at most four vertex buffers a draw: positions, an interleaved surface stream, a skin stream and an interleaved instance stream (see [WebGPU vertex buffers](world3d.md#webgpu-vertex-buffers)). The census's copy of the renderer's vertex layouts follows it, and its clauses are unchanged. Its rows give each variant the fullest records a draw can meet: a geometry with every surface attribute, and instance colors wherever the pass may meet them.

On the computer, browser and tools of the first results, all 163 WGSL modules compiled with their 254 pipelines, among them the 30 that had failed. All 142 GLSL programs compiled, linked and drew, and the lint found nothing. [The run's record](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/webgpu-vertex-streams-20261210.json) also holds the backend comparison and the shared WebGPU suite of the same build, and the public-API scene of the first results, which WebGPU now draws without an error and as WebGL2 draws it.

## Hooks in object space, 2026-12-22

A shader made with `objectSpace: true` gives its fragment and normal hooks the geometry's own coordinates (see [custom materials](world3d.md#stylized-and-custom-materials)). Both spaces gained one factor for it, with one clause: the renderers set it only where a fragment or a normal hook runs. Every other variant kept its source.

The census ran on Windows 11 with Edge 159.0.4402.72, Playwright 1.65.0 and Node 26.7.0, on an NVIDIA Blackwell adapter and on ANGLE Direct3D 11 with an NVIDIA GeForce RTX 5090 Laptop GPU. All 178 WGSL modules compiled with their 268 pipelines, 56 of them with object space. All 156 GLSL programs compiled, linked and drew, 44 of them with object space. The lint found nothing. [The run's record](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/object-space-surfaces-20261222.json) also holds the comparison of the two renderers and both shared suites of the same build.

## Mirrored parts and render targets, 2026-12-22

Two flags leave out one side of a surface that only some instances or bones of a draw mirror. In WGSL five more say which slots of a material hold a render target, beside the one for the base map. The clauses set the first two only on one-sided instanced or skinned draws outside shadow maps, and each of the others only where the draw reads its slot.

The census ran on Windows 11 with Edge 159.0.4402.72, Playwright 1.63.0 and Node 26.7.0, on the computer of the run above. All 199 WGSL modules compiled with their 287 pipelines, all 164 GLSL programs compiled, linked and drew, and the lint found nothing.

## Extended draws, 2026-12-30

A World3D draw can now carry more than the flags of its material: a material that extends the shader, a capability of the scene, textures of a custom shader, attachments beside the color, the rows of a mass of instances, or more than eight morph targets. The two covering designs still enumerate the flags of an ordinary draw and gained one factor, a normal map of two channels. `tools/shader-variants/extensions.mjs` lists what can be added. Each row is an ordinary draw with such additions, once with few flags and once with every flag that the clauses admit beside them:

- every slot of the shader at once, filled by two extensions of the census, for each shading;
- each material of the engine that extends the shader, alone and with the capabilities of a scene;
- four textures read in every hook: pictures, arrays, and both;
- every choice of attachments, and every way the last frame may have placed a vertex, with a vertex hook and without;
- masses of instances, whole and fading, opaque and cut out, and their impostors;
- meshes that blend up to 32 morph targets.

The passes of `postProcess.passes`, temporal anti-aliasing, reflections, motion blur, exposure and color tables compile as the engine builds them.

On 2026-12-30 all 542 WGSL modules with their 698 pipelines and all 254 GLSL programs compiled in headless Edge 159.0.4402.72 on an Apple M4 Pro without an error, and the lint found nothing. The 199 WGSL and 164 GLSL sources of the run above are among them, letter for letter. The headed census of the browser gate has not been run on Windows with the new variants.

## What the census does not cover

- Two GLSL programs private to `WebGL2Renderer3D` (the scene-depth copy and the encoded presentation) are not exported, so the census cannot read them.
- Pipelines differ from the realized ones only in state that does not reach the shader: line and point topology, additive and multiply blending, polygon offset and mirrored winding.
- The covering designs hold every admitted pair but not every combination. Hooks other than the census's and the engine's own are an application's to test.
- The census establishes compilation on one machine and browser. It does not establish pixels, performance, other GPUs, Safari, Firefox or phones.
