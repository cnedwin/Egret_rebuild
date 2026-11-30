# M4 — Mixed scenarios and core acceptance

English | [简体中文](../../Cns/docs/m4-core-acceptance-plan.md)

Original plan · 2026-11-12. Status reviewed November 30 against main [d0b183fa](https://github.com/cnedwin/Egret_rebuild/commit/d0b183fa12103e6d9213e7a0474f51a82f2cb9e3). Parent [#58](https://github.com/cnedwin/Egret_rebuild/issues/58) remains open. M4.1 [#91](https://github.com/cnedwin/Egret_rebuild/issues/91) accepted its selected mixed-scene workload; M4.2/M4.3 retain their separate exit criteria.

## 1. Outcome and scope

M4 demonstrates that the declared 2D rendering, complex UI, animation and resource capabilities work together in an editable game example, survive their complete lifecycle, and meet the selected release profile. It joins M2 and M3 through M1's existing rendering and resource contracts.

M4 retains the established scope: complex UI, complete Spine for the selected version, sequence animation, resource replacement and the existing bounded 3D background composition. It does not add imported or animated 3D characters, a general material/VFX system, a world editor, native Runtime or new platform SDKs. Those remain product obligations with subsequent implementation and acceptance plans.

The deliverable is a qualified core preview with a precise capability matrix, editable example, measurements and migration notes. Completion does not mean the full all-in-one creation platform or complete one-click legacy migration is available.

M4.3 must name its delivered scope as a complex 2D UI/animation/resource core preview with bounded 3D-background composition. It does not qualify general 3D scene assets, materials, animated characters or effects, native SDKs or the all-in-one editor. Those product capabilities remain explicit later roadmap work; completing M4 cannot close them.

## 2. Starting point and dependencies

Outfit Studio opens an exported project and handles cancellation and retry. X-D60/2 and X-MTouch/2 combine a World3D background with a shared 2D foreground; [#91](https://github.com/cnedwin/Egret_rebuild/issues/91) accepted six Windows/Fold7 backend/orientation combinations in [#543](https://github.com/cnedwin/Egret_rebuild/pull/543). [#92](https://github.com/cnedwin/Egret_rebuild/issues/92) owns remaining fixed performance, human-input and lifecycle measurement; [#93](https://github.com/cnedwin/Egret_rebuild/issues/93) owns release consumption and independent contributor handoff. Earlier X-D60/1 and X-MTouch/1 receipts remain bound to the retired Host.

M3.2's adopted provider is CanvasKit/SkParagraph. The earlier ICU/HarfBuzz/FreeType wording names its paragraph services, not another implementation to build. M4.1 and M3.2 must bind actual provider/font artifacts and measure cold transfer, initialization and separate residence early; M4.2 owns final measurement. Retain every published numeric ceiling. An incompatible scenario/provider change requires a reasoned versioned successor before collection, with the original profile/failures retained.

| Existing evidence | Consequence for M4 |
| --- | --- |
| [Architecture plan](architecture-and-engineering-plan.md), milestone table and section 12 | M4 is mixed scenarios/core acceptance; wider 3D, hosts and creator tools follow separately. |
| [M1.2 formal evidence](incremental-frame-preparation-evidence.md), final D60 | [#55](https://github.com/cnedwin/Egret_rebuild/issues/55) accepted the fixed desktop workload after [#560](https://github.com/cnedwin/Egret_rebuild/pull/560). GPU/lifecycle and earlier E20 failures remain in their original records. M4 mixed and device criteria are separate. |
| [Resource recovery contract](resource-recovery-contract.md) | Shared Host generations, independent resource leases and staged replacement already have defined ownership; M4 extends their use to new content. |
| [World3D example](https://github.com/cnedwin/Egret_rebuild/blob/main/examples/world3d/README.md) and [resource example](https://github.com/cnedwin/Egret_rebuild/blob/main/examples/resource-scene/README.md) | Current 3D and editable resource starting points. The retired prototype scene and its results remain in the historical record. |
| [Project transactions](project-transaction-core-contract.md) | Stable IDs, revision checks and recoverable edits exist as a bounded project kernel. An editor, model adapter or complete project-to-runtime compiler does not follow automatically. |

M4.1 consumes the already delivered M2/M3 public interfaces while their remaining features finish. Only changed boundaries need a new agreement in the owning package. Closing M4 requires the complete selected M2/M3 feature rows, not merely interface stubs.

M1.2's performance gap does not block independent M2/M3 correctness work, example authoring, fixture licensing, interface review or documentation. It blocks claims that the current core meets D60, and blocks M4 stable acceptance until the required performance rows are established. A bounded experimental increment may still merge after its applicable functional, browser and complete merge gates.

## 3. Shared architecture and ownership

| Boundary | Rule and existing implementation anchor |
| --- | --- |
| Editable project → running game | Persistent project data retains IDs and revisions. Runtime state is separate; playtest changes enter authored data only through an explicit edit. Reuse `packages/project/src/index.ts` and its transaction store. |
| Animation/UI → rendering | Preserve painter order, clipping, material semantics and resource references through `packages/contracts/src/SharedRenderFrame2D.ts`. M2/M3 use the selected shared contract; neither owns a second GPU resource manager. |
| Scene + overlay | X-D60/2 and X-MTouch/2 pair two canvases of the same size and backend. World3D owns the opaque background and depth. SharedFrame2D owns the transparent overlay, input and 2D effects. Review device ownership, current-epoch recovery and browser-composited pixels before formal collection. |
| Resource build → Runtime | Reuse `packages/project/src/resources/index.ts`, `packages/engine/src/resources.ts` and `packages/engine/web/resources.ts`. URLs locate artifacts; admitted metadata and verified bytes establish resource identity. |
| Replacement and recovery | Application state survives native-generation reconstruction. Prepare replacements before commitment, retain prior usable content, suppress obsolete publication and retire only owned resources. Resource-ready, display-ready and interactive-ready are distinct. |
| Timing and interaction | M2 animation and M3 UI consume the chosen game-clock and input rules. Recovery must not replay consumed animation/game events or manufacture elapsed catch-up work. Focus/IME restoration follows M3's explicit policy. |
| Platform ownership | `packages/contracts/src/HostAdapter.ts` retains surface, startup, stop and asynchronous close responsibilities. Browser/native loss and process termination remain separate capabilities. |
| Diagnostics | Preserve source resource/object identity, project revision, execution stage and resource generation where applicable. Existing errors retain order and cause; integration must not flatten distinct failures into “load failed.” |

Retain current public entries, ownership boundaries, shared execution and source/evidence records. Refactor example-local orchestration when it duplicates resource or interaction decisions; keep business state and UI actions explicit. Extend an existing core contract only when the selected M2/M3 behavior demonstrates a missing semantic requirement. M4 is not an occasion to rename packages, replace the backend abstraction or introduce a generic extension framework.

## 4. Three complete work packages

### M4.1 — Editable mixed reference game

**Result:** one reproducible project demonstrating the complete selected interaction loop, with source assets, editable code/data, expected state transitions and an English/Chinese guide.

The first desktop Outfit Studio uses the public M2/M3 interfaces for character selection, independent outfits, palette replacement and native rename. It contributes a scoped dual-backend result and an initial cold transfer intake. The earlier mixed X-D60/1 and X-MTouch/1 desktop and Android receipts remain historical. X-D60/2 and X-MTouch/2 keep eight authored actors, the full declared catalogue and desktop/mobile control layouts. X-D60/2 passed the scoped dual-backend Windows Edge checks, including independently induced loss of each layer. On physical Fold7 Chrome, both backends passed the final scoped X-MTouch/2 landscape input, project cancel/retry and induced layer-loss checks. The OS portrait checks covered both canvases' alignment, composited pixels and input. An earlier candidate covered the full portrait cases. Keep the failed timing and response rows, human/iPhone checks, and the formal startup/lifecycle budgets in M4.2. [Outfit Studio](https://github.com/cnedwin/Egret_rebuild/tree/main/examples/outfit-studio)

**Scope:** select a bounded outfit/character-management scene with complex UI, independent Spine tracks/skins, sequence effects, resource replacement and the existing opaque 3D background. Agree a subset of the U/A scenarios; do not silently add all their individual maximum loads together.

**Integration anchors:** `examples/resource-scene/`, `examples/prepared-resource-groups/`, `examples/world3d/`; actual M2/M3 public entries after their review. Keep the example under `examples/`; do not add another engine package.

**Acceptance:**

- Code/data changes alter the intended UI or animation after the documented build/preview steps; source assets remain editable and attributed.
- The scenario declaration fixes content, versions, quantities, event order, clip/mask/blend expectations, input actions and comparison domains before collection.
- Shared resources support independent instances; changing an outfit, track or selection does not alter another instance or duplicate gameplay events.
- Visual ordering, picking, focus, text input and asynchronous replacement match the declared behavior on each selected executable backend.
- Unsupported features fail explicitly or use a documented separately tested reduced profile; Canvas is not represented as equivalent to the full mixed scene.
- Existing independent references validate new features; the old reduced-capability example is not a performance-equivalent baseline.

**Review responsibility:** rendering integrator with M2 and M3 maintainers. Asset authors can contribute independently once format and redistribution requirements are clear.

### M4.2 — Integrated lifecycle and budget qualification

**Result:** one scenario-bound acceptance report covering mixed behavior, resource/Host recovery, sustained operation, memory, startup and performance, including every unavailable or failed row.

**Start:** use M4.1's reviewed runnable scenario and selected M2/M3 capability implementations. Prepare the matrix and required device list before implementation finishes; freeze measured inputs and targets before each applicable collection.

**Scope:** retain the architecture plan's L workload: 100 scene enter/exit/cancellation/replacement cycles, ten actual graphics-loss/rebuild cycles per executable recovery backend, foreground/background and network faults, and a 30-minute sustained run. New mixed-content execution needs its own evidence; historical M1.5 duration results retain their original scope.

**Acceptance:**

- All selected M2/M3 feature rows are complete, including interaction during loading/replacement and restoration of the specified state after recovery.
- Resource-ready, fresh-generation display-ready and interactive-ready observations remain separate; old asynchronous results cannot publish into a new scene or generation.
- After cleanup, active owners, unfinished work and in-flight counts return to the declared baseline; retained caches remain within explicit bounds. Heap/reference trends support persistent-growth conclusions.
- The fixed M1 D60 workload must meet all original formal requirements. E20 met the CPU and preparation targets. Sparse and full-dirty pacing still requires qualification.
- The mixed X workload has reviewed content counts and applicable CPU/GPU, frame-time, memory, startup and interaction budgets before measurement. M1's original asset/bundle allowances do not automatically become allowances for a larger Spine/UI example.
- Actual selected-browser correctness, recovery and complete-window timing satisfy the frozen matrix. CPU submission time never substitutes for GPU time, physical VRAM, energy or thermal measurements.
- Failure results and interrupted runs remain visible; a short run or controlled port cannot replace a required sustained or physical-device row.

**Review responsibility:** rendering/performance maintainer and independent result reviewer; platform contributors supply identified devices and actual host observations. Existing collectors and scenario adapters are reused where applicable, without a new general acceptance framework.

### M4.3 — Core preview and contributor handoff

**Result:** an inspectable core preview, reproducible example delivery, capability matrix, API/migration notes and a concise contribution path backed by M4.1/M4.2 results.

**Start:** capability documentation, packaging design and migration compatibility notes can be prepared now. Final release qualification depends on M4.1/M4.2 and the required M1–M3 acceptance rows.

**Scope:** verify the chosen package/archive in a clean consumer, preserve optional-entry separation, link each capability to actual evidence, and document supported versions/hosts and remaining limitations. Changing `private` or a package version is not package-consumer acceptance. A public example site, if selected, needs its own actual deployment check.

**Acceptance:**

- A fresh contributor follows the documented pinned environment and runs the editable example without private repository paths or undocumented local artifacts.
- The selected distribution resolves its declared public entries and retains dependency/license notices; optional Spine/3D/tooling do not silently enter the minimal 2D route.
- Bundle and first-interaction measurements identify the actual artifact, content and network profile. The original M1 targets remain independently traceable.
- Capability pages distinguish designed, implemented, controlled-tested, actual-browser-tested and qualified-device scope; M1.2/D60 cannot be marked closed by documentation or CI.
- Migration notes map retained display/event/resource semantics, deliberate differences and unsupported legacy constructs. They do not claim automatic whole-project conversion.
- Independent review, source attribution, critical English comments, complete English/Chinese documentation and normal protected merge checks pass for the actual release candidate.

**Review responsibility:** release integrator and documentation/package contributors. New-contributor walkthroughs record whether a human completed them; an automated rehearsal does not close the human observation row.

## 5. Initial mixed profile: X-D60/1

This is a concrete proposed design freeze for implementation and qualification, not a measurement or a supported limit. Review it with M2/M3 before collection. If authorized content or a real interface constraint requires a change, publish the reason and a new scenario version before collecting its acceptance results; preserve the previous specification and failures. Do not lower content or enlarge budgets after seeing results to obtain a pass.

| Item | Initial specification |
| --- | --- |
| Host and surface | D60 hardware definition from the M1 plan; 1024 × 768 CSS/backing pixels, explicit render pixel ratio 1, foreground, release build, stable recorded window DPR and selected adapter. Qualify WebGPU and WebGL2 separately with the same scene semantics; pin actual browser/executable, OS, drivers and power conditions. Canvas has a separately labelled reduced example, not this full profile. |
| UI | 6,000 authored display nodes, 600 visible UI nodes including virtualized rows; eight nested clip levels in the stress region. A 50,000-record variable-height data list uses at most 48 live row containers for a 32-row reference viewport. Data records are not additional display nodes. Include CJK/English/RTL/emoji, focus and input actions from M3's admitted text fixture set. |
| Animation | Eight simultaneously visible independent Spine instances share one authorized multipage asset set; each has two active tracks and independently selected skins. Each fixture instance contains 120 bones, 96 slots and 2,000 weighted mesh vertices; these are fixture counts, not engine limits. Eighty visible sequence instances share their atlas with independent phases. M2's separate feature matrix still covers the complete selected Spine version. |
| 3D and composition | Two existing opaque indexed quads at distinct depths behind the UI; no new 3D material/character requirement. Exercise selected M2/M3 alpha blending and nested clips, one authored alpha-mask composition and one bounded offscreen blur group in the overlay; use M3.4's declared kernel and independent reference. Record exact scene, atlas/font and interaction fixtures, with authorized source and output hashes. |
| Update states | Static freezes animation and UI; sparse changes exactly 60 of the 6,000 authored UI nodes per admitted frame while the eight Spine and 80 sequence instances advance; full-dirty changes all 6,000 while the same animations advance. Predeclare changed properties and input sequence. These X states are separate from the unchanged original M1 U workload. |
| CPU and frame targets | Engine p95 ≤ 8 ms; preparation p95 ≤ 4 ms; frame interval p95/p99 ≤ 16.7/33.4 ms, with complete-window gap coverage. Record animation, layout and workload update separately; they are not hidden in a render-only number. GPU p95 ≤ 8 ms applies when actual timing is available; otherwise record UNMEASURED. Unavailable GPU timing alone does not block a scoped core preview unless the reviewed selected profile explicitly makes that measurement a required row. |
| Logical memory | Retained decoded/source data ≤ 128 MiB; ready image residence ≤ 32 MiB and 256 entries, including applicable glyph images and committed/staged replacements; reusable buffers/targets ≤ 32 MiB; in-flight upload ≤ 64 MiB; temporary CPU upload ≤ 32 MiB. These are separately accounted classes, not a claim of total physical RAM/VRAM. Existing stricter API limits remain unchanged. |
| Download and first interaction | All JavaScript required by X, including Spine and text-provider glue, ≤ 1.5 MiB gzip; required text-provider WASM and Unicode data ≤ 4.5 MiB compressed transfer; other first-interaction assets, including fonts, ≤ 6 MiB transferred. Total mandatory first-interaction transfer is ≤ 12 MiB. Cold-cache first interaction ≤ 15 s at 10 Mbit/s and 80 ms RTT; 12 MiB alone takes roughly 10.1 s at that rate. X must bind the adopted M3 CanvasKit/SkParagraph provider and its declared multilingual font profile, so its required modules/data/font initialization must complete before this marker. Optional loading separates this provider from basic applications; it does not remove required X bytes or work from measurement. These are proposed ceilings, not measured provider sizes. |
| Recovery and response | From observed loss to the correct fresh-generation frame: ≤ 2 s with retained CPU sources, ≤ 15 s for the same shaped reload. For the fixed 100-action input replay, event dispatch to the corresponding completed/read-back frame p95 ≤ 100 ms. This is software-observed response, not physical touch-to-photon or IME usability evidence. |

Freeze the source/build/content and two backend configurations before a qualification campaign. For each static/sparse/full-dirty state, use the established 30-second warm-up and five 60-second measured runs; report median per-run p95 and retain every run. Use identical inputs for any comparative baseline; do not compare against an older build missing Spine/UI features. The M1 relative-regression check remains on its original equivalent workload.

Record download bytes, cache state and actual traffic shaping; the first-interaction marker requires all declared content ready, a completed matching frame and enabled intended inputs. Memory collection includes overlapping old/new replacement and recovery generations. Verify cleanup and bounded residence through the L run; record heap/reference trends rather than summing overlapping logical ledgers into physical memory. Reuse existing sampling, response and lifecycle interfaces where available.

X-D60/1 uses explicit memory ceilings that partly coincide with M1 for a conservative initial target. Its scene and asset composition are different, so M1's memory or startup evidence cannot qualify X. Missing budget evidence stays OPEN; it cannot be replaced by fixture construction or functional success.

### Measurement ownership and exact spans

M4.1 owns the scene declaration; M4.2 owns measurement definitions and the independent result review. Keep the original M1 workload, collector span and failed results unchanged. X uses a separate whole-engine CPU measure: include engine input routing, animation advancement, queued engine event work, style/measure/layout, transforms/clips, capture, preparation/packing and synchronous upload/encoding/submission. Include scenario callback work occurring inside those intervals rather than subtracting guessed costs. Only the predeclared external fixture/application mutation generator is outside this measure, and its duration is reported separately. If engine work is deferred across tasks or workers, attribute all active CPU intervals to their logical update, avoid nested double-counting, and report worker CPU and elapsed readiness separately. Waiting for network/GPU is not CPU work; frame gaps, readiness and response still include their observable effects. An uninstrumented required phase leaves whole-engine acceptance OPEN.

Compute p95 from per-update whole-engine samples; report phase distributions for attribution, never sum phase p95 values. Preserve the X target of 8 ms and preparation target of 4 ms, and record their exact boundaries before collection. Freeze the changed properties, values, mutation order, animation clock and input schedule for static/sparse/full-dirty. The static state has frozen animation; warm animated performance is represented by the declared advancing states and cannot be inferred from static caching. Fix list viewport/minimum row height/overscan so the 32-row reference view plus any retained focused row stays within the 48-container total; count descendant UI nodes in the 600-visible-node allowance.

Correctness, performance and lifecycle runs may use different instrumentation and schedules, but final acceptance uses the same qualified source/artifact identities and complete selected scene semantics. Reduced development fixtures are explicitly labelled and cannot replace X or required L rows. Discover cost and correctness risks on the first executable mixed slice; retain final combined acceptance after all required features are present. Do not compare builds with different feature coverage as an optimization pair.

Keep portable owned-allocation/cache counters, replacement peaks and cleanup trends distinct from optional browser/process heap or physical GPU observations. Account for retained old/new generations and provider scratch/storage once in their declared classes; do not add overlapping JS/Wasm/asset ledgers into a fictitious physical total. Unavailable physical measurements remain unmeasured. Proposed X ceilings remain targets until the integrated workload establishes them.

### Mobile touch qualification: X-MTouch/1

Mobile touch is a required M3/M4 deliverable. X-D60/1 remains unchanged and cannot establish phone support. X-MTouch/1 is the mobile interaction profile of the same M4.1 editable project, not another engine, benchmark framework or work package. M4.1 owns its scene/actions, M3.3 owns input/host contracts, M3.4 owns gesture/control outcomes, M4.2 owns physical-device collection and independent result review, and M4.3 publishes the qualified combinations. No developer is assigned a device they have not volunteered to test.

| Required row | Predeclared setup and pass condition |
| --- | --- |
| Devices and hosts | At least one physical Android phone running Chrome and one physical iPhone running Safari; each must support the required two simultaneous contacts and a 60 Hz test configuration. Name model/SoC/RAM, OS build, exact browser version, screen refresh, power/thermal condition and tester before collection. WebGL2 is required on both. WebGPU is a separate row on each device where mobile WebGPU support is claimed; an unavailable API is recorded as unavailable and cannot earn that claim. Emulators, desktop touch emulation and synthetic events do not close either phone row. |
| Fixed mobile scene | Retain X-D60/1's source assets, eight Spine/80 sequence instances, bounded 3D background, text provider, nested clips, mask/blur and 50,000 list records. Use 360 × 640 portrait and 640 × 360 landscape logical surfaces at render pixel ratio 2, with an explicit fit/letterbox mapping to the actual viewport and safe area. Mobile layout has an eight-row reference viewport and at most 24 live row containers including retained focus; visible UI nodes are capped at 600, with actual counts frozen per orientation. Record the complete scene/hash, hit regions, skin/font inputs, gesture thresholds, capacities and action schedule before collection. It is a mobile layout variant, not a performance-equivalent pair with X-D60/1. |
| Independent contacts | A real finger holds movement while another performs 20 action presses; repeat with the hands exchanged. Each press produces exactly one action, movement remains continuous until release/cancel, and action release cannot stop the other contact. Exercise two-finger pan/pinch/rotation with fingers lifted/replaced and a third contact refused by the occupied recognizer without stealing existing ownership. Five-contact core admission has separate controlled coverage; record actual device maximum observed rather than inferring it. |
| UI arbitration and geometry | Perform 20 repetitions each of scroll-versus-tap, nested scroll boundary handoff, modal opening with contacts active, and pinch interruption. No unintended click, scene activation through blocking UI, ownership leak or post-cancel jump is allowed. Verify authored hit regions and expected action logs against committed clips at fixed portrait/landscape landmarks; record mapping/letterboxing/safe-area offsets and visual evidence. Mouse/keyboard desktop regressions remain required separately. |
| Interruptions and editing | Distribute 100 lifecycle cycles across background/foreground, supported system interruption, surface close/reopen, disabled/disposed targets and viewport rotation/keyboard resize. Zero held actions or active captures remain after termination; no new action occurs until fresh down. Exercise actual CJK composition commit/cancel, native selection and mobile keyboard opening/closing in the scrolling form; record keyboard/IME identity. System-reserved edge gestures are documented platform behavior; any contact cancellation they produce must clean up correctly. Simulated interruption is labelled controlled and cannot replace a required actual host case. |
| Response, sustained operation and budgets | Record a fixed 100-action real-touch schedule with event-dispatch-to-corresponding-completed-frame p95 ≤ 100 ms; include routing and game callbacks, identify the completion observation method, and retain every sample. This is software response, not physical touch-to-photon. For advancing animation plus scripted scroll/interaction, use 30 s warm-up and five 60 s timing windows on each required device/backend: whole-engine CPU p95 ≤ 8 ms, preparation p95 ≤ 4 ms and frame-interval p95/p99 ≤ 16.7/33.4 ms, reported with the existing per-run and median rules. Preserve the complete 30-minute sustained run, X transfer/logical-memory ceilings and required recoverable-backend loss cases from M4.2. These are proposed mobile targets, not desktop-derived results; record throttling and all failed runs without shrinking the scene or relaxing budgets afterward. |

The action fixture declares its expected game/control state, cancellation reason and viewport/layout revision per step; avoid storing personal text or persistent device identifiers. Reuse the existing event, frame, lifecycle and evidence interfaces. Keep human execution, controlled state-machine results, real browser outcomes and timing samples separate. Physical touch-to-photon, energy, thermal sensor and GPU timing results stay UNMEASURED without a suitable instrument/API; they cannot be inferred from software timings. The declared whole-engine CPU, frame and software-response rows remain required.

Both complete phone-profile rows remain OPEN. The bounded Android component/lifecycle observations in the [device report](android-device-validation.md) are credited separately; they do not complete this mixed profile or the required human-input/IME/iPhone rows. Missing devices, licensed content or actual keyboard evidence block the corresponding required qualification and M3/M4 closure; they do not block independent code contributions or a clearly scoped desktop experimental preview. M4.3 may claim only the exact host/device/backend combinations actually qualified. Native SDK, WeChat/Douyin/Instant Games/Discord/Telegram adapters remain separately scoped future host deliveries; this core touch contract creates no support claim for them.

## 6. Performance and external boundaries

For the original M1 D60 workload, retain Engine p95 ≤ 8 ms, preparation p95 ≤ 4 ms, frame-interval p95/p99 ≤ 16.7/33.4 ms and the fixed relative-regression criterion. The Engine span includes capture and synchronous Host work, excluding workload update. GPU p95 ≤ 8 ms is separate and remains unmeasured without real GPU evidence.

Schema 6's Host span contains preparation, packing, encoding and submission. A five-run median Host p95 ≤ 4 ms establishes a sufficient preparation upper bound. A larger Host span means the bound is unestablished, not that pure preparation is proven to exceed 4 ms. Any direct measurement alternative must cover the original required preparation work and be reviewed before collection.

The M1 startup/recovery targets remain: application JavaScript ≤ 1 MiB gzip excluding optional Spine/assets; fixed-scene assets ≤ 4 MiB; first interaction ≤ 5 s at 10 Mbit/s and 80 ms RTT; retained-source recovery ≤ 2 s, shaped reload ≤ 5 s. They are tied to that fixture and do not certify an arbitrary M4 application.

| Open dependency | Coordinating role | Evidence that resolves it | Work that can proceed |
| --- | --- | --- | --- |
| M1.2 sparse/full-dirty pacing and conditional GPU timing | Rendering/performance maintainer | Meet the wall-gap targets in a formal source-bound test of the original fixed workload. Record GPU timing independently when available. | M2/M3 correctness, M4 scenario and distribution preparation |
| Selected-version Spine content/runtime authorization | Animation maintainer and rights holder | Exact version, redistribution conditions, lawful fixtures and required notices; nonredistributable content kept out of public artifacts | Procedural scene/UI and documented import contracts |
| Required phone/browser/host rows | Platform maintainer and device contributor | Named hardware/OS/browser or actual SDK version, frozen workload and actual result; shared CPU CI is insufficient | Independent desktop implementation and qualification |
| Human onboarding and IME/accessibility checks | Community/UI maintainer and participating tester | Recorded actual walkthrough and declared input/accessibility matrix | Automated rehearsal and deterministic input checks |

Required rows are selected before collection. An unavailable required row remains OPEN and blocks its declared support/release claim; it is not silently reclassified as optional. Separate future platforms outside the selected M4 profile do not block unrelated desktop development. Roles identify coordination needs, not an assignment to a particular volunteer.

### KYS cached-layer comparison — 2026-11-12

The opt-in [WebGL2 layer cache](webgl2-executor-contract.md#cached-2d-layers) was paired with the existing CPU Canvas chunk bake on the same Edge 157.0.4341.46 foreground browser and RTX 5090 Laptop GPU (D3D11). Each lane used the same engine build, scene inputs, 640 × 360 viewport and camera schedule. There were three alternating pairs of 120 completed frames per scene. Warm p95 is the median of the three per-run p95 values. Cold wall time includes asset preparation and network work. Uploads are host-observed bytes; residency is logical RGBA8 storage.

| Observation | Gao Sheng Inn, Canvas → GPU cache | Dense battle, Canvas → GPU cache |
| --- | ---: | ---: |
| Warm completed frame interval p95 | 13.7 → 13.7 ms | 14.0 → 14.2 ms |
| Warm submission-to-completion p95 | 10.6 → 10.4 ms | 10.9 → 10.7 ms |
| Cold start wall time, median | 272.7 → 419.1 ms | 611.6 → 763.3 ms |
| Cold texture uploads | 4,513,792 → 1,368,064 B | 3,059,712 → 700,416 B |
| Warm camera texture uploads | 0 → 0 B | 262,144 → 0 B |
| Warm logical texture residence | 4,513,792 → 9,756,672 B | 3,846,144 → 9,875,456 B |

Camera motion rebuilt zero cached chunks. One inn ground edit rebuilt 1 of 32 chunks and reused the other 31. The CPU path rebuilt all 32. Median edit wall time fell from 36.5 to 7.8 ms, and uploads fell from 3,145,728 B to 0 B. Five paired color readbacks and both post-restoration captures were byte-identical. The cache rebuilt explicitly after each real WebGL2 context loss. The layer targets themselves account for 8 MiB at the inn and 8.75 MiB in battle.

The desktop observations support selective use for local edits and upload reduction. They show similar warm frame intervals and higher cold cost and residence. GPU timer queries and physical GPU memory were unmeasured. The KYS fixture and its media remain private. This comparison is supplementary to [#92](https://github.com/cnedwin/Egret_rebuild/issues/92), whose fixed X profile and device rows remain open.

### Mixed-scene frame-time diagnostic · 2026-11-14

The Windows and Fold7 runs used the full-dirty `/2` workload from [#255](https://github.com/cnedwin/Egret_rebuild/pull/255), source tree `b42e46ce`. Each backend ran 5 seconds of warm-up and three 8-second windows. Each value is the median of the three per-window percentiles. Both layers drew; the interval marks application frame completion after the SharedFrame2D overlay completed and World3D submitted. No scripted input or loss ran in this timing probe.

| Device and profile | Backend | App interval p95 / p99 (ms) | Animation elapsed p95 (ms) | Mixed Host elapsed p95 (ms) |
| --- | --- | ---: | ---: | ---: |
| Windows Edge, X-D60/2 | WebGPU | 23.9 / 26.0 | 7.1 | 8.5 |
| Windows Edge, X-D60/2 | WebGL2 | 28.0 / 31.5 | 7.3 | 9.6 |
| Fold7 Chrome, X-MTouch/2 portrait | WebGPU | 63.1 / 82.2 | 24.6 | 22.2 |
| Fold7 Chrome, X-MTouch/2 portrait | WebGL2 | 82.4 / 89.0 | 37.6 | 28.4 |

Windows used Windows 11 build 26300, Core Ultra 9 275HX and Edge 157.0.4341.46. The RTX 5090 Laptop was listed first with NVIDIA driver 32.0.16.2101. Logical and backing dimensions were 1024 × 768, render ratio 1 and observed DPR 1.0000000298023224. Fold7 used Android 17, Chrome 157.0.8103.78 and Adreno 830, with a 360 × 640 logical surface, render ratio 2, backing size 720 × 1280 and observed DPR 2.625. The Fold7 diagnostic used the phone's current display mode. A fixed 60 Hz configuration was not established.

The p95 intervals in this probe exceeded the 16.7 ms formal target on all four rows. Fold7 also exceeded the 33.4 ms p99 target. The short full-dirty probe did not execute the formal schedule. Whole-engine active CPU, pure preparation and GPU execution time remain unmeasured. The synchronous Host span includes both submissions and cannot isolate preparation. The completion mark does not measure GPU execution or display scanout. Formal [#92](https://github.com/cnedwin/Egret_rebuild/issues/92) stays open, with the original workload requirements, thresholds and historical results preserved.

#### Windows partial renderer-thread CPU

A separate instrumented Edge run on X-D60/2 full-dirty used the same 5-second warm-up and three 8-second windows. Chromium trace thread-clock deltas yielded 1,190 WebGPU and 1,026 WebGL2 complete frame samples. Each value below is the median of three per-window p95s.

| Backend | Tracked renderer CPU (ms) | Animation (ms) | Capture (ms) | World3D submit (ms) | SharedFrame2D Host (ms) | Marked 2D preparation (ms) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| WebGPU | 17.123 | 6.923 | 2.228 | 0.142 | 7.970 | 7.418 |
| WebGL2 | 16.004 | 6.784 | 2.075 | 0.089 | 7.494 | 7.024 |

The tracked total sums nonoverlapping synchronous spans per frame and includes a marked view-update segment. The preparation marker is nested inside the overlay Host span and is counted once. Input, deferred and worker CPU, the full asynchronous UI path and GPU execution lie outside this capture. External fixture mutation was recorded separately. These are partial renderer CPU measurements, with whole-engine CPU, complete preparation and GPU still open for formal qualification.

#### Fold7 induced loss and profiling

On the physical Fold7 in X-MTouch/2 static portrait, Chrome 157 completed ten real induced losses per backend, alternating five background and five overlay losses. WebGL2 used the browser's context-loss/restore extension. WebGPU destroyed the owned devices and recorded loss notifications and replacement configuration. Both layers reached generation 6, the app reached epoch 11, and each cycle completed a matching new-epoch overlay frame after background submission. The Studio then closed all eight actors and reported zero pending font/cache jobs and editor/caller leases. The device's wake settings, prior tabs and owned transport/lease cleanup were verified. This row covers controlled, retained-source recovery. Recovery latency, sustained lifecycle, network faults and iPhone acceptance remain separate.

A separate X-MTouch/2 full-dirty portrait WebGL2 profiler capture sampled for 12.318 seconds. V8 self sample time was 2,689 ms in `createSharedGeometry2D`, 565 ms in its conversion mapper and 533 ms in `copySpineDraws`. These values locate work inside the sampled interval and do not establish whole-engine active CPU or per-frame budgets.

#### Controlled immutable-geometry comparison

The candidate changes how the shared geometry constructor fills its owned numeric arrays. The comparison used the same full-dirty `/2` profiles on the build from `caaadd46`, serving either the original or candidate geometry module, with 5 seconds of warm-up and three 8-second windows per backend. This is a separate before/after comparison. Values are the medians of the per-window percentiles.

| Device and profile | Backend | App interval p95 (ms) | App interval p99 (ms) | Animation elapsed p95 (ms) |
| --- | --- | ---: | ---: | ---: |
| Windows Edge, X-D60/2 | WebGPU | 24.7 → 21.1 | 27.9 → 23.1 | 7.8 → 3.8 |
| Windows Edge, X-D60/2 | WebGL2 | 28.2 → 24.3 | 29.2 → 25.7 | 7.3 → 3.3 |
| Fold7 Chrome, X-MTouch/2 portrait | WebGPU | 69.2 → 54.6 | 77.0 → 63.2 | 27.0 → 12.0 |
| Fold7 Chrome, X-MTouch/2 portrait | WebGL2 | 80.2 → 61.0 | 86.2 → 67.0 | 32.5 → 14.0 |

Each before/after pair contained 380 recorded response identities. After aligning the generated font run directory names, 378 response lengths and SHA-256 hashes matched, including the font configuration, manifest and font payloads. The other two responses were the geometry module under test and the root configuration that points to the generated font directory. The root configuration digest was reproduced for all four runs. Normalizing its run directory name yields the same configuration. The fixture definitions and example source hashes matched, and the reports recorded no source errors.

The observed app interval p95 improved in all four rows and remained above 16.7 ms. Fold7 p99 remained above 33.4 ms. The probe covers application completion and animation elapsed time. Whole-engine active CPU, full preparation, GPU time, 60 Hz Fold7 timing and the complete [#92](https://github.com/cnedwin/Egret_rebuild/issues/92) schedule remain open.

The candidate passed 55 focused contract, Spine and recovery tests. The current Spine browser collector passed 22 fixed cases and rejected eight assigned negative controls per backend in Windows Edge. The older shared-WebGPU collector stopped before browser launch because its import map still references the retired scene3d entry.

#### Lifecycle and foreground follow-up

The candidate completed ten actual loss/rebuild cycles per backend in Windows Edge. Each backend also completed 25 palette replacement/restore cases, 25 in-flight cancel/retry cases, and 25 real local HTTP 503/retry cases with closure checks. Windows minimization did not produce a document visibility transition, so the 25 required background cases per backend remain open. A Windows WebGPU five-window timing run is excluded from qualification because the OS reported another foreground window in 272 of 330 observations.

The first Fold7 WebGPU sustained run ended after 292.6 seconds when the debugger connection failed. The second recorded 1,800.6 seconds in the foreground with 89 observations and 32,932 completed application frames during the sample span. JS heap readings ranged from 97.4 to 188 MB. The app closed all eight actors and released its wake lock, and the final controller confirmed the original tabs and removal of the owned tab. The browser cleanup receipt also recorded a target-inventory mismatch and a redundant close refusal. The overall run remains incomplete with the sustained-window evidence preserved. WebGL2 soak, complete memory and startup budgets, and the formal device matrix remain open. [#92](https://github.com/cnedwin/Egret_rebuild/issues/92)

#### Fold7 full-dirty geometry diagnosis, 18 November 2026

The X-MTouch/2 portrait scene ran on Galaxy Z Fold7 Chrome 157 at 360 × 640 logical pixels, DPR 2 and an OS-verified 60 Hz. Both versions used the [Outfit Studio import-map fix](https://github.com/cnedwin/Egret_rebuild/pull/376). A is the original 2D preparation path. B skips repeated normalization for a validated triangle after its winding is known. Each run used 5 s of warm-up and three 8 s foreground windows. The table gives the median of the three window percentiles of the interval between completed application frames, in milliseconds.

| Backend | Metric | A1 | B1 | B2 | A2 |
| --- | --- | ---: | ---: | ---: | ---: |
| WebGPU | p95 | 52.6 | 55.3 | 51.6 | 51.3 |
| WebGPU | p99 | 57.4 | 63.6 | 58.0 | 61.1 |
| WebGL2 | p95 | 55.4 | 58.5 | 56.3 | 53.9 |
| WebGL2 | p99 | 61.7 | 68.7 | 65.0 | 62.1 |

Across 436 response identities, the only changed module was `prepareSharedDraws2D.js` after normalizing the generated font-config directory. Candidate p95 rose in both orders on both backends, so the engine keeps A. The device's orientation, refresh-rate settings and USB wake setting were restored after collection.

An instrumented baseline separated synchronous World3D submission from the SharedFrame2D overlay. Median window p95 for background / overlay / asynchronous completion was 0.4 / 17.8 / 13.6 ms on WebGPU (615 samples) and 0.3 / 20.0 / 11.2 ms on WebGL2 (557 samples). The collector flagged the intentionally instrumented response at its final file comparison. A separate audit checked the served and original hashes and all three windows. The completion span includes scheduling and host work. GPU execution and presentation remain unmeasured.

A separate structural check loaded the same eight actors and original project assets in Node. At the authored 1/60 s step, 84 transitions covered two full trim cycles. Comparing adjacent draws of each actor in order yielded 0 equivalent geometries across 1,428 draws (559,104 triangles). None of the 1,428 draws had an identical position array in the corresponding slot of the preceding frame. The comparison also covered UVs, light and dark colors and indices. Reusing the preceding complete geometry by content would produce no hits here. The full five-window device matrix, 16.7/33.4 ms frame targets and sustained lifecycle remain open in [#92](https://github.com/cnedwin/Egret_rebuild/issues/92).

#### Fold7 scene lifecycle and restored images, 22 November 2026

Chrome 157 on a Galaxy Z Fold7 (Adreno 830) exercised the static portrait X-MTouch/2 scene on the original build. Each fresh document loaded 6,000 authored nodes, 600 visible nodes, eight Spine actors and 80 animation sequences. Both canvas layers used the selected hardware backend. [Frozen scene and source](https://github.com/cnedwin/Egret_rebuild/tree/c1570b0878d1be8716d06320206f51a62f9e3f32/examples/outfit-studio)

| Fresh scene and operation | WebGPU | WebGL2 |
| --- | ---: | ---: |
| Change the selected actor’s palette and restore it | 25 | 25 |
| Cancel the project import while its manifest request is held, retry and restore the original | 25 | 25 |
| Return a real local HTTP 503, retry and restore the original project | 25 | 25 |
| Go to Android Home and return to the same Chrome document | 25 | 25 |

Each of the 200 documents received one explicit close. Two reads confirmed that all eight actors, both render owners and the UI scope had closed. The font and paragraph caches reported zero charged bytes, pending work and leases. Canceled and failed imports preserved the current project until a retry committed. Every Home round trip recorded the Android launcher and trusted hidden and visible events in the returning page. The file selections were automated and the HTTP refusal came from the local server.

An initial WebGPU Home attempt recorded a hidden document, but the observer could not identify the active launcher. After resolving the actual Home component on the active display, the case was repeated. Only the fully observed round trip counts in the table.

The #255 build already completed ten real losses per backend, five on each canvas. The current build adds the missing visual comparison: one background loss and one overlay loss per backend with the authored pose paused. WebGPU destroyed the owned device, and WebGL2 used the context-loss extension. After each recovery a frame completed in the new generation. The full composed crop and the isolated background matched their own pre-loss RGBA images exactly, and all 589 sampled foreground RGBA values matched. These checks measure the recovered image; recovery latency has its own budget.

The previous WebGL2 foreground run covered 1,800.06 seconds and 30,313 completed frames, with confirmed cleanup. The historical WebGPU foreground interval of 1,800.6 seconds retains its outer cleanup exception. Frame budgets, human input, other devices and #55 keep their separate acceptance records. [Fold7 sustained-run receipt](https://github.com/cnedwin/Egret_rebuild/issues/92#issuecomment-7080168183)

## 7. Connection to the all-in-one creation platform

The longer-term platform combines coding, debugging, main canvas, UI/animation editing, 3D scenes/VFX, worlds/characters and target publication. Visual, code and natural-language editing should share project identity, versioned changes, diagnostics, preview and undo. Compatible editor surfaces may be combined after their workflows are evaluated.

M4 supplies an editable integration project and explicit ownership/diagnostic boundaries for that future platform. Reuse the existing project transaction kernel; do not put model clients, MCP servers, Skills, credentials or token accounting in Runtime/graphics. External Agent harnesses may later call the same project services and receive bounded task results; they do not own authoritative project state.

User-selected model API connections, Skill/MCP integration, a plugin marketplace, visible token usage and configurable spending limits remain creator-platform requirements. M4 documents their interface needs and examples; it does not choose vendors, implement billing, build editor shells or claim natural-language game creation is complete.

Likewise, `packages/project/src/legacy-res-plan.ts` and related planners remain bounded migration prerequisites. Complete legacy migration still requires original-version baselines, deterministic conversion, bounded Agent repair, behavioral/visual comparison, continued editing and publication under the [migration requirements](legacy-project-migration.md).

## 8. Community execution and closure

Keep parent #58 with three linked work packages. Each package has one specification, shared interface decisions and one acceptance summary; several reviewable PRs are allowed without turning every helper or collector into a task.

The design-stage entry is open for interface, scenario, documentation and asset-provenance feedback. Implementation begins after the corresponding interfaces are reviewed. Contributors can take a complete package or a bounded contribution within it with the maintainer; dependency and owner status remain readable in Issues and Milestones. Projects access was restored on 2026-10-21; maintain those same Issues and statuses in the existing board.

M4 closes only when M4.1–M4.3 and all required prerequisite/profile rows pass. Experimental publication with explicit limitations may precede closure. Full 3D, native/minigame platform delivery, the integrated AI workbench and complete migration keep their own subsequent product plans.
