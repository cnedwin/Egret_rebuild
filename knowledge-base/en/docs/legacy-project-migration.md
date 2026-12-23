# Legacy Project Migration

English | [简体中文](../../Cns/docs/旧工程迁移.md)

For classic 5.3 projects targeting Android, follow the ordered compiler, host integration and independent build steps. [Classic game to Android](classic-game-android.md)

Migration must carry an existing game into an independently editable Egret project while preserving its behavior, assets and publication path. R008 makes complete one-click migration a formal product deliverable: deterministic conversion and bounded Agent repair work together, followed by old/new comparison, continued editing and real target-platform publication.

Display order, coordinates, input, animation timing, resource ownership and persistent state all affect observable behavior. The first Egret Migrate CLI covers a bounded classic 5.2 Web 2D profile. It combines the existing RES analyzer, project transactions and browser verification in a package usable outside the engine checkout. Full-project acceptance across legacy formats and publication targets remains part of R008. [Egret Migrate guide](https://github.com/cnedwin/Egret_rebuild/tree/main/tools/egret-migrate) · [Core progress](core-progress.md)

Egret Migrate 0.2 adds static EUI/EXML skin compilation and uses the existing SpriteSheet implementation for classic RES atlas frames. DragonBones migration targets independent native bone data for the supported region-animation profile. It preserves original sources, uses the new display tree and clock at runtime, and diagnoses unsupported exports. Agent-assisted migration to separately licensed Spine data remains a possible subsequent conversion route. Full EUI state, binding and runtime-component compatibility, arbitrary DragonBones exports, and historical commercial game acceptance remain open.

Egret Migrate 0.3 extends the local CLI with property-chain bindings, state-dependent parts, project-defined item renderers and observable collections. During acceptance, replace both a property value and its owner, change rows above the selection, then close and reopen the view. The native animation route now also covers held poses, additive slots and bones that inherit rotation without inheriting scale. A historical 37-bone training asset provides a ten-clip reference. In the seven-item goods list, editing and replacing the last item preserved index 6 and the settled scroll offset of 224 on both versions. The old list briefly overscrolled to 242.94 and bounced back. The migrated list stopped at 224 and instantiated all seven rows. Complete commercial migrations still require a runnable old client, access to any required services, and representative gameplay and persistence checks. [CLI support and measured comparisons](https://github.com/cnedwin/Egret_rebuild/tree/main/tools/egret-migrate)

## Porting a game with its classic modules

Egret Migrate 1.5 adds `port` beside `convert`. It keeps the project's scripts, skins, resources and saves, and the Egret 5.1 to 5.4 modules the project was written against. The classic display tree, EUI, tweens, resource loading and DragonBones run as before. Egret 7 takes the canvas and draws what the stage shows. `compare` then plays the original and the port under one virtual clock, with the same random numbers, input and load order, and judges pictures, values, sounds and errors. [Port guide](https://github.com/cnedwin/Egret_rebuild/blob/main/tools/egret-migrate/PORT.md) · [Diagnostics](https://github.com/cnedwin/Egret_rebuild/blob/main/tools/egret-migrate/DIAGNOSTICS.md)

The reason is fidelity. `convert` replaces the classic interfaces with new ones on Egret 7 display objects. Compared with the original engine in a browser, those differ in layout, text, masks, skeletons and events in ways that no test without that engine had shown, and 386 of the 1,274 public members in the reference list have no counterpart. With the original modules these differences do not arise. The price is size: a port delivers the classic modules as well as Egret 7. `port.json` lists each of them with its size, as the architecture constraints below ask. `convert` remains the route for a supported project that will be edited further on Egret 7 display objects.

A port is a web game. The native players, the desktop host and mini-game packages have no page to run it in, and the game's code stays Egret 5 code. R008 stays open for those targets and for continued editing.

**Observed results.** Two original games were written on the classic engines for this check. The first is a portrait game on 5.4.1 with 43 source files and 52 skins. The second is a landscape game on 5.3.10 with 108 source files and 122 skins, and it uses 837 of the 1,274 public members in the reference list. Neither project was changed for its port. On an Apple M4 Pro with Microsoft Edge and WebGL 2, 31 pictures of the first game and 119 of the second were compared with the original at the design size, and again at phone sizes. No colour value differed by more than 4 of 255, and the logs of played sounds were equal. In the busiest battle of the first game the main thread worked 5.4 ms a frame instead of 1.4 ms, and both sides kept 60 frames a second. A storm in the second game puts a colour filter over the whole world. Reading that picture back takes too long, so the port let the classic renderer show about 80% of those frames.

Before each picture of a route through every panel, both games also lost their graphics devices and got them back. An original stays blank after that. The ports went on, and their pictures equalled those of originals that had lost nothing, except on the stamp editor of the second game. Some of its icons are render textures shown only inside filters and masks, and these stay empty until the game draws them again. In about two thirds of the 449 pictures the classic renderer was still showing the stage, because it takes over while Egret 7 recovers and stays longer after each further loss.

Of 14 public Egret 5 projects from 5.0.14 to 5.2.33, 13 could be ported. The other one lacks two of its libraries. Nine ports and the published build of a tenth project ran without their servers and were compared in 25 pictures each. Three of these repositories contain no engine modules, so both sides ran with the official 5.3.10 modules there. Eight were the same in every picture. One differed by 7 of 255 in four pixels of its first picture and was the same in the others. The last one asks for the canvas renderer and came within 7 of 255. Four ports could not be compared, because their originals show no picture here either: two are mini-games without a web page, one lacks a class and one waits for its platform. Phones and Windows were not measured. [Machine record](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/egret-migrate-port-20261223.json)

## Migrating a networked lobby

Egret Migrate 0.5 has a scoped import for the Egret 5.0.14 EraserSanGuoSha lobby and room. It keeps the original EUI business classes, EXML and Socket.IO browser library. Run the original server separately and verify both players against one authoritative room. Match entry is the boundary of this profile. The separate `eraser-table` profile retains the owner's match rules and card faces. Two desktop clients in each build followed the same five turns through settlement and the next deal. The original server closes the room when a seat disconnects; its Node 26 teardown failure is recorded in the CLI guide. [CLI instructions](https://github.com/cnedwin/Egret_rebuild/blob/main/tools/egret-migrate/README.md) · [Original client and server](https://github.com/EraserTeam/EraserSanGuoSha/tree/30c315bb7296efd0518eb0c31dd0e4d115742b69)

## Porting an existing multi-screen game

Choose a release with project source and a playable build. Record a route that changes game state, then repeat the actions on the migrated client. Include an incorrect move, a successful round, a scene transition and a saved game reopened in a fresh page. Choose animation checks from the scenes the player actually reaches.

The 0.4 reference is an archived Egret 5.1.7 idiom game. Its original release shows the first result panel before an answer is entered. The comparison therefore uses the second puzzle to verify the answer, explanation, next level and saved unlock. Both versions use the six original EXML files. The 400-icon map exercises a Group viewport and offscreen text ownership. A separate 1,000-item case checks renderer reuse in fixed-height lists. [Archived game source](https://github.com/Renxioayi/egret-crossword/tree/2a6baecd32e13140728b2b22abf416bff2f6331d) · [CLI workflow](https://github.com/cnedwin/Egret_rebuild/blob/main/tools/egret-migrate/README.md)

Of 13 selected game TypeScript files, 9 retain their original bytes. Project adapters in the other four cover startup, browser audio, the map-arrow tween and deferred question image names. The answer rules, random tile order, save keys and 420 question records are retained. The run covers one gameplay route. The remaining puzzles were checked for asset integrity only. The public regression fixtures are original. Historical game sources and assets stay in the local comparison.

**Observed results.** The archived build and migrated build each passed 19 automated pointer actions and eight checkpoints on Windows Chromium 157 (software WebGL2) and a Galaxy Z Fold7 (Android 17, Chrome 157, Adreno 830). Actions included removing a wrong tile, solving the second puzzle, entering the third and restoring the unlock and sound preference. Windows samples of the title background and the two question images matched pixel for pixel. Text baselines differ. In landscape the original phone host rotates its portrait canvas and the migrated host centers it with margins.

Opening the 400-icon map exposed repeated layout of the entire tree. In one instrumented Windows comparison of two migration builds, the same 1,685 attached nodes caused 2,936 root layouts before batching and 25 after it. On the Fold7 the first map-opening long task fell from 6,561 to 186 ms. The corresponding touch-dispatch acknowledgement fell from 6,572 to 204 ms. The remaining pause is visible. These are individual application/browser measurements, without a GPU presentation timestamp or a frame-time percentile.

[Knowledge base home](../README.md) · [Delivery plan](delivery-plan.md) · [Technical architecture](technical-architecture.md) · [Requirements](../../Cns/registry/需求.json) · [Hypotheses](../../Cns/registry/假设.json)

## Commitment and success conditions

R008 is a formal deliverable: import an original Egret project in one click, combine this with an Agent to convert it automatically to the new Egret, minimize manual changes and intervention, and achieve perfect execution after migration. Delivery must include usable migration tools, a complete independent new project, and a runnable target-platform build. Design descriptions, sample conversion scripts, or successful compilation cannot close the deliverable.

“Perfect execution” is the final objective. Migration success may be reported only within the published support matrix, when comparisons of behavior, visuals, state, resources, animation, and platforms across complete key workflows all meet agreed criteria. Successful startup is an intermediate check. Unknown, unsupported, and failed items must be listed explicitly; an Agent cannot silently delete or downgrade them. The migrated project must also remain open to further AI, visual, and code changes and pass subsequent publication and regression checks.

## Support scope and version matrix

First inventory Egret core, EUI/EXML, RES, DragonBones, frame animation, business TypeScript, build/publication configurations, platform interfaces, and native rendering interfaces for each sample. Register Egret3D, third-party libraries/SDKs, and custom engine branches separately. The initial lightweight-3D positioning cannot imply compatibility with legacy Egret3D.

The support matrix records verified, limited support, unsupported, and pending verification statuses and their evidence by “engine/tool version × module and extension versions × resource format × host/device version × new engine version.” Historical archives do not yet establish product or version completeness. Initial versions, target hosts, minimum devices, and resource boundaries await V001 inventory. Explain rejection reasons before conversion and retain original files, dependencies, and feasible handling paths. Record third-party authorization, external services, and platform test-configuration conditions separately.

## Complete migration workflow

1. **Import and preflight:** Generate a read-only original-project snapshot, version fingerprint, dependency/resource inventory, platform capability requirements, and risk report. Confirm that a baseline of legacy behavior can be obtained. If the old project cannot run, retain the blocking reason rather than inventing a consistency conclusion.
2. **Deterministic conversion:** Apply repeatable mappings under defined source, configuration, resource, and interface rules. Record rule versions, input/output digests, file diffs, and object correspondences. Repeated execution should produce explainably identical results.
3. **Agent repair:** Locate remaining issues from diagnostics and modify, build, run, and revalidate within published attempt, time, and cost budgets. Record every repair. On budget exhaustion or semantic uncertainty, leave a failure status and a human-handling entry point; do not falsely report success.
4. **Comparison and publication:** Run complete old/new workflows plus resource and platform tests. Output runnable builds, difference evidence, conversion logs, unresolved items, cost, and acceptance reports.
5. **Recovery and maintenance:** Retain the complete original project and output the new project independently. Support rollback, reruns, and tracing a specific AI change. Verify that rollback actually restores the project, resources, and necessary state, and add passing projects to the core-upgrade regression suite.

## Semantic, execution, and performance acceptance

| Comparison area | Behaviors that must be covered |
| --- | --- |
| Gameplay and interaction | Event order/propagation, input and hit testing, coordinates and scaling, layout, page changes, timers, asynchronous calls, and key business state |
| Visuals and animation | Layering, transparency blending, masks, fonts/text, skeletal attachments and draw order, constraints/clipping, animation events, and frame-animation timing |
| Resources and state | Loading/replacement/release, missing-resource and failure recovery, reference lifecycles, saving/restoration, and data formats that must be preserved |
| Platforms and sustained execution | Build/publication, foreground/background changes, input and screen adaptation, device/context recovery, third-party SDKs, cold start, first interaction, sustained frame time, and memory |

Screenshots or average FPS alone are insufficient. Fix business assertions, visual tolerances, sample times, and performance thresholds item by item; mark thresholds pending where no measurements exist. Use the same input replay, random seed, controllable clock, and network responses. Control nondeterministic time, networking, server state, and third-party SDKs in two groups: recording/test doubles and separate revalidation on real platforms, with coverage limits explained. Results from doubles must not establish real-service compatibility. Differences in events/coordinates/layout/numerics and resource lifecycles need explicit mappings; rerun affected workflows after repairs.

## Automation and cost definitions

H006 verifies low intervention and execution consistency. Fix and register the stratified sample population and support scope, and report the complete funnel: import, conversion, build, execution, comparative acceptance, and continued editing. The success-rate denominator is every project in the supported scope of this batch. Also report the overall rejection rate and reasons; do not show only successful cases.

“Zero-manual-intervention success” means no human source-code, configuration, or resource changes from import through acceptance, no expert repair, and completion of every agreed workflow. Necessary test configuration and observation/confirmation are recorded separately; labor cannot be hidden. Human intervention records counts, reasons, roles, active work minutes, and waiting time. AI cost records models/versions, calls and repair attempts, input/output and cache usage, fees, and tool runtime, including failed retries. Also report total cost/total time per successful project and their distributions. Compare against a manual-migration baseline on fixed tasks; target values will be set after V001 is established.

## Architecture constraints and delivery dependencies

Migration participates from core design onward in API, event, layout, animation, state, and storage semantics. The compatibility layer is independent and trimmable; prefer mapping projects to the new structure. Build reports state which legacy modules remain and their size/runtime costs; do not force all historical runtime code into every new work. Stable object identities, project/resource versions, and tool protocols jointly support later AI changes and recovery.

V001 establishes real samples, baselines, and matrices; V002 verifies rendering/runtime semantics; V003 provides diagnosable and recoverable AI engineering interfaces; V004 ensures resource and animation conversion; V005 completes the workbench and target-platform publication; V006 delivers tools and passes acceptance on real complete projects; V007 retains rules, evidence, and regression indexes. Passing legacy projects enter a fixed regression suite for every core upgrade. Revalidate before upgrades and record blocking failures or support-matrix changes.

## Evidence context

The October 8, 2026 requirements and engineering-plan cutoff recorded tools unimplemented and acceptance not run. Targeted static review of historical archives provided mechanism and version leads, without executing legacy builds or device tests. Archived source existence is not evidence of buildability or successful migration. Later core deliveries do not close R008/V006 or replace the complete-project support matrix.
