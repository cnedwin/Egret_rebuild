# Engineering plan

English | [简体中文](../../Cns/docs/工程规划.md)

Implementation status reviewed on November 30, 2026 against main [d0b183fa](https://github.com/cnedwin/Egret_rebuild/commit/d0b183fa12103e6d9213e7a0474f51a82f2cb9e3). The implementation review preceded the same-day [7.0.4 GitHub release](https://github.com/cnedwin/Egret_rebuild/releases/tag/v7.0.4); registry availability is independent.

**Host delivery.** Android supports locally signed arm64 APK/AAB builds, original Egret 5.3 and selected Egret 7 scenes, including bounded transparency, custom GLSL fragment and planar reflection profiles. iOS has Metal simulator and development-signed iPhone evidence; HarmonyOS has unsigned OpenHarmony Release HAP builds and development-signed Pura 70 Ultra gameplay evidence. None of these establishes full browser parity, the Top 20 device matrix or store distribution. The next native priorities are a unified game entry/capability diagnostic and native instanced rendering, with independent game handoff and actual device evidence. The WeChat exporter still needs DevTools and physical client acceptance. [Android build](android-migration-build-kit.md) · [RSDK matrix](runtime-sdk.md)

The next phase turns existing components into a usable core workflow. Preserve the eleven M2–M4 packages, their public contracts and current contributor ownership. [Core capabilities](core-progress.md) states what exists; the [architecture plan](architecture-and-engineering-plan.md) defines authority and gates; the [M2–M4 roadmap](m2-m4-delivery-plan.md) retains complete milestone acceptance.

Use [the device follow-up](https://github.com/cnedwin/Egret_rebuild/issues/289) for remaining hardware and engine work. Reuse the iPhone PNG evidence in [#342](https://github.com/cnedwin/Egret_rebuild/pull/342). [#55](https://github.com/cnedwin/Egret_rebuild/issues/55) accepted the fixed desktop D60 workload; mixed-scene performance and lifecycle remain under [#92](https://github.com/cnedwin/Egret_rebuild/issues/92).

## Earlier M3.4 layer implementation checkpoint

The delivered [popup/modal layers and focus](ui-layers.md) use the native editor and the existing paragraph, font and root lifetimes. The form supports details, draft rename and return. Remaining controls and semantics stay in #90.

## Earlier M3.3 native editing checkpoint

The native single/multiline increment uses the existing optional editing entries and [form](https://github.com/cnedwin/Egret_rebuild/blob/main/examples/text-editing/README.md). The [contract](native-text-editing.md) retains source/session, row-retention, paired-font and publication authority. Final desktop checks cover 21 fixed plus eight responsive cases per shared backend; the [Android report](android-native-text-editing.md) separates actual keyboard observations, predecessor reuse and final-source lifecycle. Terminal composition teardown and responsive view-Scope retirement are corrected. Other IMEs/devices, clipboard, accessibility and full #89 acceptance remain OPEN; no new work package or touch assignment. Later batches retain their dependencies and are not started by this increment.

## Current position

M0’s engineering foundation is available; independent human onboarding, rights and device qualification stay in #52 and #54. M1 is accepted for the fixed D60 workload in [#55](https://github.com/cnedwin/Egret_rebuild/issues/55) ([#560](https://github.com/cnedwin/Egret_rebuild/pull/560)). The 15 pairs and 30 foreground windows measured weighted frame-gap p95 of 4.3 / 4.3 / 9.8 ms for static/sparse/full-dirty against 16.7 ms, enclosing preparation/submission p95 of 0.8 / 1.0 / 3.2 ms against 4 ms, and full-dirty Engine CPU p95 of 5.1 ms. Separate GPU and lifecycle observations and prior E20 failures remain in the [M1.2 evidence](incremental-frame-preparation-evidence.md). Mixed workloads and other devices have separate exit criteria. M2 remains scoped; M3.1 accepted the variable-height fixture (#87); M4.1 accepted the selected Outfit Studio mixed routes (#91). M2/M3/M4 parent milestones retain separate open acceptance.

The running Outfit Studio can open an exported project through its existing edit transaction. [#204](https://github.com/cnedwin/Egret_rebuild/pull/204) delivered that route and [#236](https://github.com/cnedwin/Egret_rebuild/pull/236) covered palette round trip and cancellation. Outfit Studio opens an exported project and handles cancellation and retry. X-D60/2 and X-MTouch/2 combine a World3D background with a shared 2D foreground; [#91](https://github.com/cnedwin/Egret_rebuild/issues/91) accepted six Windows/Fold7 backend/orientation combinations in [#543](https://github.com/cnedwin/Egret_rebuild/pull/543). [#92](https://github.com/cnedwin/Egret_rebuild/issues/92) owns remaining fixed performance, human-input and lifecycle measurement; [#93](https://github.com/cnedwin/Egret_rebuild/issues/93) owns release consumption and independent contributor handoff. Earlier mixed results on the retired scene3d Host remain historical.

The existing Windows and Android checks cover selected SharedFrame2D, World3D and native text paths. Under [#89](https://github.com/cnedwin/Egret_rebuild/issues/89) and [#90](https://github.com/cnedwin/Egret_rebuild/issues/90), verify the remaining IME and assistive-technology paths and the latest controls on the target devices. The X-D60/2 and X-MTouch/2 checks cover both backends on Windows and Fold7. Fold7's final loss and project-open cases ran in landscape, with additional OS portrait alignment, pixels and input. An earlier candidate ran the full portrait cases. Hand off the reviewed workload for formal measurement. [Current hardware verification](core-progress.md#current-graphics-and-device-verification--2026-11-14)

## Next capability batch

These are coherent increments within existing Issues, not new work-package IDs, personnel assignments or automatic authorization to implement them.

| Order / existing owner | Deliverable and actual entry points | Dependencies | Exit for the increment |
| --- | --- | --- | --- |
| M1 performance #55 (accepted) | Preserve the fixed D60 receipt; changes to the SharedFrame2D protocol require reviewed equivalent workloads. | Frozen authored inputs, prior TEXTURED campaign and foreground machine. | D60 passed; do not infer mixed/device acceptance. Preserve separate GPU results, failed earlier rows and regression criteria. |
| Content and animation #83–#86 | Use the merged atlas, JSON and binary Spine producers. Qualify target variants, references, playback preservation and integrated replacement. | Authorized Editor exports and independent references for the advertised profile. | Reproduce the build, replay and selected state across replacement. Measure cancellation, resources and recovery. |
| Join selected features #88–#90 | Verify remaining browser/other-host IME, text references, controls and semantic projection. Reuse #87 and #91 accepted work. | Existing editor, rendering and animation contracts. | Preserve stable IDs, animation, resource failure/retry and compatible input; separate human and device results. |
| Mixed qualification #92 | Continue fixed-scene measurements and the formal X/L/device campaign. | #55 and #91 accepted; relevant remaining M2/M3 behavior, actual devices and references still required. | Qualify startup, CPU/GPU, frame intervals, memory, lifecycle and recovery; retain failed rows and unmeasured fields. |
| Preview handoff #93 | The [clean consumer](clean-consumer.md) has Node and software WebGL2 evidence as well as scoped Windows/Fold7 dual-backend evidence for the earlier archive. The new versioned archive tooling has a clean local Node install. Publish and verify the selected release archive on the target hardware and browsers, and measure first interaction. | Complete handoff depends on #91 and #92. | Record verified combinations, build/startup evidence and remaining qualification. |

The table gives dependency order, not calendar duration. One public interface/file has one active writer; separate branches/worktrees allow independent packages to advance while CI checks a frozen candidate. Integrate the next candidate with current main before its own delivery. Formal performance runs remain free of competing local load.

## Contracts that the next batch must preserve

### Native editing and committed UI

The engine model owns committed value/revision and UTF-16 source selection. A real focusable native input/textarea owns active composition, selection and editing geometry; there must not be a duplicate visible editable value or semantic node. beforeinput/input/composition events enter one ordered stream, with no double commit or mid-composition rewrite.

Activation retains source selection and a stable control/scroll anchor. Deactivation settles composition according to an explicit policy, prepares matching paragraph/layout, then commits the affected UI domain. Native and CanvasKit line breaks may differ: declare font-specific reflow/anchor tolerances. Do not guess character widths.

M3.3 also owns browser font registration/readiness and cleanup for the active native editor. CanvasKit registration does not register a CSS FontFace. Reuse the admitted font resource identity and leases, declare fallback and reflow behavior, and retire superseded registrations when their sessions drain; do not create another asset manager or assume identical native/CanvasKit line breaks.

Virtual-list retention counts the active/focused/composing row within the existing live-container cap. Retain it within a bound or transfer focus before recycling. Late fonts, superseded programmatic values, viewport/keyboard changes, blur, cancellation, disposal and callback errors cannot revive old sessions or mix layout revisions. Mouse/touch routing remains with its existing owner.

The complete first increment includes ordinary single/multiline editing, selection, paste, emoji deletion, undo/redo and programmatic conflict behavior. Test representative CJK, RTL and combining text; distinguish controlled event schedules, actual browser operations and true IME/hardware observations. Unsupported native transforms/clips are explicit capability restrictions.

### One mixed reference and early budget intake

M4.1 grows one project from current public APIs. It does not create a second asset manager, renderer or time loop per subsystem. Reuse existing content and independent fixtures; persist authored stable IDs/declarations through project transactions where applicable, keeping native objects and transient playback out of saved data.

The first integration can use a declared development subset. The X-D60/2 and X-MTouch/2 qualification keeps the original X-D60/1 and X-MTouch/1 full scene semantics, quantities, devices and targets, with the revised renderer composition identified separately. A 20-Spine/200-sequence component example does not prove the mixed eight-Spine/80-sequence profile with complex UI.

Before expanding the full scene, identify actual required JS, provider WASM/Unicode data, fonts and other assets; measure the cold ready path and separately account source, provider, raster, Host and in-flight residence. Current paragraphs use CanvasKit/SkParagraph, not a second standalone ICU/HarfBuzz/FreeType implementation. Existing raw payload figures are not compressed transfer results.

M3.2 and M4.1 own this intake; M4.2 owns formal measurement. Preserve the published X ceilings and original failures. If a real provider/content constraint requires a changed profile, publish a reasoned versioned successor before collecting its acceptance; keep the original target record. Do not remove languages, postpone required initialization past first-interactive, or enlarge limits merely to obtain a pass.

### Animation compatibility and publication

M2.1 owns exact artifact/source/runtime identities, fixture rights and variant admission. M2.2 owns semantic advancement, independent instance state, failure and bounded seek/replay. Retain the planned physics segment, history, seek/event budgets and refusal rules until an explicitly reviewed compatible contract supersedes them.

M2.3 owns copied ordered geometry and exact alpha/color/sampling. Failed drawing preserves its last owned visual without pretending committed animation events were rolled back. M2.4 owns resource/instance candidate preparation, compatibility policy, CPU commit and Host-generation integration.

A sequence controller can carry position, loop, rate, pause state and marker numbering across ContentLoader clips with identical ordered frame boundaries. Compatible Spine replacement [defines that mapping](spine-reset-slot.md#keeping-the-playback): each carried animation by name, length and event schedule, each selected skin by name. An asset that cannot continue the playback is refused before publication, and a mix in progress is carried on from where it stands. Independent instances and the global clock keep running, with resource, instance and device generations checked separately.

## Retain, change and defer

| Decision | Concrete scope |
| --- | --- |
| Retain | Scope/events, AssetManager/leases, display semantics, explicit clocks, current public entries, shared backend executors and completion/generation authority; current paragraph/font/theme/layout results; independent references and failed records |
| Extend | Native edit state/host bridge and UI retention; current content producer/provider profiles; Spine replay/compatible replacement; complete controls/semantics; one mixed example |
| Refactor only for a demonstrated need | Shared frame preparation, provider/raster keys or native/storage paths required by a selected capability or measured bottleneck. Keep ordinary old-API consumers and saved-frame behavior. |
| Keep historical | Spine/3D/text research programs and original evidence. They inform mechanisms but do not replace current product adapters or full-feature references. |
| Advance as separate product lines | Unified 2D/3D project authoring and broader asset compatibility, mini-game/native/desktop hosts, integrated visual/Agent creation and complete migration. |

## Larger product sequence

| Product line | Entry supplied by this core | Next complete outcome and acceptance |
| --- | --- | --- |
| Lightweight 3D | [Optional World3D](world3d.md) provides glTF, materials, character animation, effects and separate entries for both backends. The retired [authored scene3d prototype](authored-scene3d.md) preserves the earlier bounded 3D/2D composition evidence. | Connect authored projects, resource ownership and recovery, and broaden asset and device coverage. Qualify with actual imports, pixels, events and device budgets. |
| Platform Runtime and publishing | Explicit host/capability/input/resource contracts | Select actual browser/mini-game/native priorities, then one complete startup/play/pause/storage/update/debug/package loop per chosen host. Native language/VM/graphics selection has its own measured boundary. |
| Creation and Agent platform | Stable project transactions, artifacts, diagnostics and editable examples | Shared code/visual/natural-language changes, preview, conflict/undo, user-selected model APIs, Skill/MCP/plugins, visible token costs/limits and real target publication. Validate actual new-creator task completion. |
| Legacy migration | Preserved display/event/resource semantics and bounded RES/MovieClip planners | Authorized old baseline → deterministic conversion → bounded Agent repair → equivalent old/new replay → continued editing/publication/update within a declared support matrix. Compilation/startup alone cannot pass. |

Inventory, rights and interface work can proceed before full M4 external qualification. New implementation in these product lines requires a separately selected complete scope; this review does not start them or rename the M2–M4 program.

## Development and delivery rhythm

Concentrate implementation and example integration for one coherent behavior increment. Then run the affected type/behavior tests and required real-browser checks together, fix actual failures and obtain one independent source/results/bilingual review. Avoid repeated unrelated historical matrices.

Normal commit/push hooks and the complete final merge gate remain mandatory. Use focused local feedback; the unchanged final-candidate Windows integrated gate and portable CPU jobs qualify merge under the existing GitHub Actions-bound rule. Exact input comparison permits reuse of earlier browser/device evidence; code changes invalidate their affected scope.

Milestone performance, sustained lifecycle and real-device/IME/accessibility campaigns are separate from ordinary merge feedback. They run when their actual prerequisites and claims exist, not after every wording edit. A failed required row stays open. For each Windows failure, use the existing [governance and Skill](windows-ci-governance.md); no new maintenance project is introduced.

## Community handoff

Issues #83–#93 retain outcomes, entry files, dependencies, responsibility and full acceptance. Project 2 is the workflow status; labels describe capability/contribution type. In Progress includes delivered slices with remaining work, Ready refers to a stated startable contribution, and Blocked identifies the missing prerequisite. None assigns a volunteer.

Contributors can take a bounded PR inside a package, supply lawful reference assets, reproduce a bug, improve translations or perform the independent newcomer flow. Maintainers coordinate shared interfaces and derived current metadata. Preserve contributor attribution, comments and original evidence.

The [delivery plan](delivery-plan.md) maps this engineering sequence to the full product obligations. Earlier task estimates, research comparisons and preview cutoffs remain in the [previous engineering plan](https://github.com/cnedwin/Egret_rebuild/blob/f869b3733366d1fea0c71adba2cdc3ea03fe7ba1/knowledge-base/en/docs/engineering-plan.md) and subsystem records. This plan commits no staffing, cost, dates, platform entitlement or measured performance.
