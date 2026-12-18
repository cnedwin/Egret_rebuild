# Agent collaboration agreement

English | [简体中文](AGENTS.zh-CN.md)

<!-- HYGIENE-0.45.1-POLICY-BEGIN -->
## Repository path and raw-byte hygiene

Use the shared `tools/lib/file-identity.mjs` helper for verification and delivery tools. Keep complete owner-relative logical paths in canonical POSIX spelling with authored case, and use explicit platform semantics for absolute physical path comparison and containment. A basename match, universal lowercasing or a lexical path match cannot authorize another file identity.

Write newly authored first-party text through `tools/write-repository-text.mjs --path <owner-relative-file>` or `knowledge-base/tools/Write-CanonicalText.ps1 -RelativePath <owner-relative-file> -Text <text>`. Author UTF-8 without BOM, LF and one final newline; preserve interior blank lines and Markdown hard-break spaces. Do not use `Environment.NewLine` to serialize repository text. Keep raw fingerprints byte-exact: never normalize EOL, BOM, Unicode or whitespace during hashing, and never run an authoring formatter over upstream/legal originals, raw receipts, sealed source snapshots or historical evidence. Refresh only reviewed current identities for files actually changed.

Enable both repository-local hooks with `git config --local core.hooksPath .githooks` and preserve their executable Git modes. The pre-commit hook checks working/untracked and staged text bytes. The pre-push hook runs `node tools/check-push.mjs --committed` on a clean committed snapshot for environment, source/publication, bilingual and knowledge-base structure. The protected Windows job runs `node tools/prepush.mjs --integrated` for code, tooling, policy and changes outside the documentation-only route. Admitted reading edits run byte, source, bilingual publication and knowledge-base checks. Independent source/result and bilingual review and applicable browser evidence remain merge requirements. Do not bypass hooks or weaken byte hygiene.

Use `-CheckOnly` when validating the knowledge base. Report source, saved execution, full local gates, actual push/PR/Main and remote CI separately, retaining earlier failures and pending cutoffs. Read the [repository policy](knowledge-base/en/docs/repository-identity-and-line-endings.md) and [bounded evidence](knowledge-base/en/docs/repository-hygiene-evidence.md).
When changing existing first-party text, serialize the complete new file through the canonical writer; appending canonical text to a legacy CRLF prefix still violates the authored-file policy. An unchanged legacy pin is exempt only while all original bytes remain identical; preserved originals, sealed evidence and legal/upstream files remain untouched.

<!-- HYGIENE-0.45.1-POLICY-END -->

This agreement applies across the repository, including shared knowledge-base experiments, tools, evidence, comments, Issues and PRs. Read [README](README.md), [CONTRIBUTING](CONTRIBUTING.md), [source records](source-origin.json) and the relevant specifications. Work within the user's existing authorization.

<!-- SP1A-DOC-0.34.0-BEGIN -->
## Spine import planning boundaries

- SP1-A uses the optional built `@egret/project/spine` entry only: two runtime values and eleven type-only names. Default project/engine entries remain separate; the first-party planner adds no runtime dependency, host access or SDK import.
- Follow the [import contract](knowledge-base/en/docs/spine-import-plan-contract.md). Preserve fixed limits, strict metadata descriptors, scanner-before-visitor precedence, exact original source spans and one-fatal refusal. Planning success does not verify animation, rendering, declared hashes or entitlement.
- Original programmatic fixtures and public behavior tests consume the emitted entry. Freeze actual unsuppressed compiler tuples; synthetic controls require a fresh complete baseline before each assigned mutant. Source, execution, third-party artifact inspection and final delivery retain separate status.
- Full R020/V020 requires a separately tested clock/asset/mesh adapter and the versioned feature matrix. Record official runtime attribution and applicable license conditions before distribution. Keep public documentation bilingual and exclude private prompts or personal absolute paths.
<!-- SP1A-DOC-0.34.0-END -->

## Architecture and implementation

- Implement Egret's core independently from its specifications. Retain familiar Egret domain names and follow the documented module, API and code conventions. Record research references, third-party dependencies, Egret adapters and first-party implementation separately, with sources and versions.
- Preserve the package DAG: engine depends on runtime/contracts; runtime depends only on contracts; contracts has no package dependencies. Preserve package exports, strict configuration and the DOM/Node-free core. Public examples and behavioral tests consume built artifacts through the `@egret/engine` public entry.
- The engine has two browser Host entries, both explicit: `@egret/engine/webgpu` and `@egret/engine/webgl2`. Neither is loaded by the root entry. The DOM-free rendering composite references contracts only; engine's exact external `robust-predicates` 3.0.3 import is restricted to rendering through the package root/public `orient2d`, under Unlicense, and is checked separately from the internal package DAG and project references.
- Private geometry unit tests may import built `engine/dist/rendering` helpers directly. This does not permit private imports in public behavior tests.
- For the adopted T1 fixtures, public controls also use built `@egret/engine/text`; `@egret/runtime/text` is limited to T02 entry identity/type/source checks. Private runtime imports in `tests/text/text-raster-private.test.mjs` are limited to `packages/runtime/dist/text/budget.js`, `packages/runtime/dist/text/request.js`, `packages/runtime/dist/text/plan.js` and `packages/runtime/dist/EgretError.js`, and must be reported as units.
- `tests/text/text-raster-allocation.test.mjs` and `tests/text/text-raster-materialization.test.mjs` are controlled construction/counter-fault units with genuine setup and restored intercepted state. `tests/text/text-raster-residency-audit.test.mjs` may append only its read-only `__textRetainedAudit` to the actual compiled `packages/runtime/dist/text/TextRasterCache.js` in memory, deregister its one-module load hook and preserve on-disk bytes. These fixtures add no product export, grant no arbitrary private import and do not replace public behavior controls; logical counters/retained-reference observations establish neither physical memory/GC nor fonts/renderer acceptance.
- When public behavior changes, update its specifications, source records and necessary regressions. Record actual environments, unverified items, counterexamples and repairs. Third-party research and historical tests do not replace independent product acceptance.

<!-- BRS-0.56.0-POLICY-BEGIN -->
## Bitmap resource replacement boundaries

- The built `@egret/engine` root adds `Engine.createBitmapResourceSlot(scope, bitmap)` and exactly two erased types, `BitmapResourceSlot` and `BitmapResourceSlotState`. Preserve the package DAG, DOM/Node-free core, private assembly authority and existing Host protocol. The slot borrows the initial live binding, owns only fresh acquired replacement leases and admits only the latest accepted intent. Follow the [selected specification](knowledge-base/en/docs/bitmap-resource-slot-spec.md), [evidence record](knowledge-base/en/docs/bitmap-resource-slot-evidence.md) and [public example](examples/bitmap-resource-slot/README.md).
- `tests/resources/bitmap-resource-slot-authority-unit.test.mjs`, `tests/resources/bitmap-binding-ticket-authority-unit.test.mjs` and `tests/resources/bitmap-resource-slot-authority-supplement.test.mjs` are bounded UNIT fixtures. They may construct a custom context from built public `@egret/runtime` contracts and genuine public runtime objects, and observe operations registered by that construction. Foreign-target controls use a genuine public Engine. This permission adds no private SDK imports, load hooks, prototype interception or product exports; ordinary public behavior fixtures and examples continue to use the public SDK.
- Run the dedicated strict and source-boundary obligations in `tools/evidence/bitmap-resource-slot-types.mjs` and `tools/evidence/bitmap-resource-slot-boundary.mjs` with the existing full checks. Freeze actual unsuppressed diagnostic tuples; each assigned type/policy mutation requires a fresh complete baseline and a separate observed refusal. Keep the exact selected public types, private capture/commit/cleanup bridge, source/emission identities and declared dependency boundaries.
<!-- BRS-0.56.0-POLICY-END -->

<!-- LL-0.55.0-POLICY-BEGIN -->
## Explicit local-layout boundaries

The optional built `@egret/engine/layout` entry provides only the pure `planLinearLayout` function and four erased interfaces. Keep the core DOM/Node-free and preserve default entries and the SDK Host protocol. Callers supply dimensions, filter membership explicitly and apply returned coordinates through existing display APIs; the planner does not write scenes or guarantee automatic EUI layout. Follow the [layout specification](knowledge-base/en/docs/local-linear-layout-spec.md) and separate source, focused/strict, full-code and actual browser acceptance in the [evidence record](knowledge-base/en/docs/local-linear-layout-evidence.md).
<!-- LL-0.55.0-POLICY-END -->

<!-- MI1-AGENT-POLICY-BEGIN -->
## Primary mouse input boundaries

- MI1 public use consumes built `@egret/engine` and optional `@egret/engine/web/input` only. The optional entry exports `createMouseInput`, `createBitmapButton` and nine erased contract types; default Engine/Canvas/WebGPU entries gain no input or Button API. Button consumers follow the [selected contract](knowledge-base/en/docs/bitmap-button-contract.md), borrowed-resource ownership and complete-route final picking. Runtime display assembly ports are not exposed through Engine, and the core remains DOM/Node-free. See the [contract](knowledge-base/en/docs/primary-mouse-input-contract.md) and [verification record](knowledge-base/evidence/primary-mouse-input-verification.json).
- `tests/input/mouse-input.test.mjs` and `tests/input/mouse-input-lifecycle.test.mjs` use genuine public SDK objects with controlled browser ports, without private product imports or copied picking/event algorithms. They do not establish real DOM/native acceptance; actual browser and controlled-unit results are recorded separately.
- `#egret-mouse-input` uses its exact package mapping from named browser input modules/declarations to core outputs. Shared verifiers allow only explicit fixed mappings and bounded closures, without wildcard/private-import permissions or new product exports. Every new policy mutant requires a fresh complete fixture baseline first; type negatives freeze actual unsuppressed diagnostics, and pending tables cannot be labeled PASS.
- MI1 evidence separates source, build/public interface, behavior/lifecycle, types, policy, native and final publication/delivery status while preserving failures and repairs. Public content excludes private prompts, delegation files, unedited conversations and personal absolute paths.
- MI1 retains HT1 admission: interactive objects must be attached to the genuine Engine Stage and have an explicit authored local `hitArea`; Graphics bounds or rendered pixels do not create a hit region. Event handlers read coordinates through `event.payload`.
<!-- MI1-AGENT-POLICY-END -->

## Public contributions and evidence

Write explanatory documents in a neutral project voice: user needs, constraints, design reasoning, interfaces and delivery. Keep conversational prompts, respondent roles and routine drafting history out of the narrative. Preserve technical decisions, dated evidence, sources and accurate AI attribution; never invent an individual's thoughts or promote unverified work.

Use professional, objective and friendly language. Explain changes through Egret's target scenarios, independent design, interfaces and reproducible results. Design records connect questions, options, evidence, counterexamples and conclusions. Technical comparisons identify material versions and test conditions; performance goals and measured results remain separate.

State the actual scope of AI assistance, source material and author review. Retain references and acknowledgements; distinguish mechanism research, experimental dependencies, product dependencies and development tools. Preserve third-party attribution, copyright, licenses, NOTICE files and asset provenance. First-party code and documentation remain Apache-2.0.

Use fixed tools and the lockfile; disable lifecycle scripts during installation. Explain the reasons and effects of changes to versions, dependencies, licenses or publication settings. Protect personal and business information, unauthorized original projects, credentials and private configuration; publish only necessary authorized summaries. Workbench scheduling and unedited chats remain outside release content.

Organizing evidence may change presentation and publishable scope, while preserving data, results, source identity, failures and revision history. Identify projection relationships without rewriting historical hashes. Registered status and version-bound verification determine acceptance. Browser results, Native SDKs, hosts, CI, target-device performance and complete migration have separate acceptance obligations.

## Documentation and verification

Public introductions are English first, followed by Chinese. Maintain complete reading editions in `knowledge-base/en/` and `knowledge-base/Cns/`, using English filenames in the English tree. Generate read-only English registry views from the authoritative Chinese records; IDs, statuses, numbers and sources must match. Shared experiment code, original evidence, historical source identities and upstream legal originals retain their provenance.

A change that readers should hear of adds its changelog entry as a file, `changes/<name>.json`, rather than editing the two changelogs: `{ "date": "YYYY-MM-DD", "en": { "title", "body" }, "zh": { "title", "body" } }`. Two pull requests then never write the same lines. `node tools/changelog.mjs` checks the waiting entries, and the tests run it; `node tools/changelog.mjs --fold` moves them into both changelogs, newest first, in a change of its own.

The published packages follow the [version and deprecation policy](knowledge-base/en/docs/version-and-deprecation-policy.md). A public entry, name or member is removed only after the base of the change marks it `@deprecated Since X.Y.Z.` with its replacement, and a changelog entry lists the deprecation under `deprecated` and the removal under `removed`. `node tools/check-api-compatibility.mjs` compares the built declarations with the base and refuses anything else; it runs in verify, the push hook and incremental feedback. Never deprecate and remove in one change.

A public name that a change adds, or whose default it changes and lists under `changed`, is named by a guide card or `llms.txt`, or listed with a one-line reason in `guide/api-name-waivers.json`; `node tools/check-agent-names.mjs` checks it, and the tests run it.

Before every GitHub push, review source attribution, public content, both language editions and critical English comments, then complete the committed push checks. The full integrated merge gate retains code/type/package boundaries, headless behavior and knowledge-base checks. Neither command launches a browser or certifies translation meaning. See the current delivery tiers in the engineering plan.

After cloning, contributors and CI must enable the same push hook with `git config --local core.hooksPath .githooks`. Fix failures instead of bypassing the hook. See the [bilingual policy](knowledge-base/en/docs/bilingual-documentation-and-prepush-checks.md) and [layout policy](knowledge-base/en/docs/documentation-layout.md).

Affected rendering changes additionally require the corresponding real-browser gates:

```text
node tools/browser-verify.mjs --suite shared-webgpu --playwright <installed-playwright-module> --output <private-output-directory>
```

Verification tools need at least the Node and Playwright versions that `tools/browser-tool-matrix.json` names, within the same major version; a newer release that does the job may be used, and every record states the versions that actually ran. Product dependencies (the lockfile, `packageManager`, TypeScript and the engine's `robust-predicates`) stay exactly pinned. Use the default browser launch without extra flags. Retained unchanged-build evidence requires explicit identity comparison; a fresh complete integrated prepush remains required for the merge candidate.

Discovery and registered inventory paths exclude private execution, dependency and generated trees case-insensitively on Windows; listings cannot override exclusions. Public AGENTS files remain valid. Only the two exact sealed Three r186 research build paths/hashes retain their documented exceptions.

## Test scope

While developing, run only the tests that a change selects: `node tools/check-incremental.mjs --base <base>` for the engine, whose `--explain` shows what it selects and why, and `node scripts/select-tests.mjs --base <base> --run` in `Wing/` for Wing. Run the complete local route (`node tools/prepush.mjs --integrated`, `node tools/test.mjs`) or the whole Wing suite (`npm test` in `Wing/`) only to reproduce a CI failure or when the user asks for it. The complete integrated check that a merge candidate needs is the protected CI job's run; it need not be repeated locally. The push hook and protected CI remain the complete gate; nothing in them is reduced. See [dependency-aware checks](knowledge-base/en/docs/dependency-aware-checks.md).

## Authorization

Pushes, releases, deployments and repository administration require actual user authorization. Existing authorization remains applicable to its scope; local generation or verification does not prove remote publication. This agreement grants no account permissions and expands no authorization for external publication, message sending or asset use.

<!-- SS1-PRIVILEGED-UNIT-POLICY-BEGIN -->
## SpriteSheet original-operation units

`tests/animation/spritesheet-fault.test.mjs` and `tests/animation/spritesheet-fault-child.mjs` form the isolated SS1 original-operation fault units. The child reads the identity of `packages/runtime/dist/Bitmap.js` and `packages/runtime/dist/spriteSheet.js` once, as built, and holds both to it for the whole run; it records no earlier identity. Its one-module load hook may replace the unique captured original-operation block in Bitmap in memory for counters and one assigned fault/callback. SpriteSheet loads through the public `@egret/engine` facade and its bytes remain unchanged. The sole direct private import is the child's Bitmap module before the public facade loads, to capture the genuine original class before temporarily replacing its `sourceRect` setter and `dispose` prototype method.

Each case requires a fresh genuine no-hook child baseline, a separate assigned child and another fresh no-hook child after restoration. Deregister the hook, restore exact prototype descriptors before ordinary caller/Scope/Engine cleanup, and verify source, emission, configuration, unit and permission bytes plus clone-owned package aliases before and after every child. Hook deregistration does not unload the module cache. Construction faults before a handle exists must not fabricate a Bitmap retirement; successful real construction followed by a crop/terminal failure uses only the captured original disposer, with the primary cause and secondary cleanup errors preserved. These units add no product export or dependency, permit no arbitrary private imports or private imports in ordinary examples/public behavior tests, and establish no physical OOM, GC, security or renderer acceptance.
<!-- SS1-PRIVILEGED-UNIT-POLICY-END -->

## M0 current metadata integration

Contributors edit content and isolated contributions/*.json declarations. A change never carries localization.json, knowledge-base/documentation-layout.json or source-origin.json: tools/prepush.mjs --integrated and CI run tools/contribution-metadata.mjs --merge, which requires all three exactly as the base has them and plans the metadata from the last ledger refresh without writing it. The ledgers are refreshed after merges by a change that carries nothing else: run tools/contribution-metadata.mjs --since-ledgers --write on a branch from current main, then --merge. Do not regenerate ledgers inside a feature or documentation change, and do not hand-merge a ledger conflict; regenerate the refresh. EGRET_METADATA_BASE selects the base for prepush; CI uses the PR base SHA. The generator is the narrowly authorized canonical authoring entry for localization.json, knowledge-base/documentation-layout.json and source-origin.json only. It preserves historical objects and refuses protected/private inputs. Do not refresh rows by hand. Between refreshes the ledgers on main describe an earlier state; checks derive the current inventory themselves. Full hooks and independent source/bilingual review remain mandatory. Current browser suites use tools/browser-verify.mjs; advanced/historical tools retain their separate acceptance domains. See the [contributor workflow](knowledge-base/en/docs/getting-started.md#contribution-metadata-and-browser-checks).

## M1.1 warm-submission units

The private buffer and binding helpers remain metadata-only; WebGPUHost is the sole submission, proof and cleanup authority. Follow the [contract](knowledge-base/en/docs/warm-submission-contract.md). Public signatures, cold-route error priority and logical admission remain unchanged. Do not publish a reusable allocation on a fence alone or treat idle retention as native destruction.

Only tests/rendering/webgpu-submission-buffer-private.test.mjs, tests/rendering/webgpu-submission-binding-private.test.mjs and the private binding-retention cases in tests/webgpu-submission-controls.test.mjs may import packages/engine/dist/web/webgpu/webgpuBufferPool.js and webgpuBindingCache.js directly. These are labelled UNIT cases, with no product export, arbitrary loader or public-example permission. Their synchronous prototype controls restore exact descriptors in finally.

tests/webgpu-submission-preparation.test.mjs and tests/webgpu-submission-precedence.test.mjs use genuine public SDK frames with controlled GPU ports. Their synchronous Float32Array/Uint8Array construction faults and crop counters restore original global descriptors; crop counting ends before native error-scope entry. They establish controlled operation order/counts, not physical OOM, total allocation or speed.

## M1.3 shared retention units

Only `tests/rendering/shared-retention-private.test.mjs` may directly import the built private `packages/engine/dist/web/webgpu/webgpuRetentionPool.js` helper. These labelled metadata UNIT cases use inert owned-resource ports to check the joint byte/count limits, exact compatibility, reservation order, genuine leases and terminal cleanup ownership. They invoke no native GPU methods, add no product export or loader interception, and establish no physical allocation or browser acceptance. Ordinary public behavior and examples continue to use public SDK entries.

The opt-in shared native collector uses only built public SDK entries for ordinary fixtures. Its eleven assigned controls may alter exactly one recorded engine emission in the collector's private served copy; never edit product files or change the numeric references. Require the reviewed unique source anchor and complete original/changed raw identities, a fresh healthy baseline, the assigned numerical failure and healthy restoration. Preserve raw RGBA, background captures and cleanup receipts. The current entry is `tools/browser-verify.mjs --suite shared-webgpu`; see the [shared contract](knowledge-base/en/docs/shared-render-profile-contract.md). Its four G cases draw through the public World3D entries `@egret/engine/world3d` and `@egret/engine/webgpu/world3d`, which only those cases load; the collector maps the public entries they bring in and admits `#egret-pointer-input` and `#egret-keyboard-input` only at their importers. These controls add no public private-helper access or general loader permission.

## M1.4 shared retention ledger units

Only `tests/rendering/shared-retention-ledger-private.test.mjs` may directly import the built private `packages/engine/dist/web/shared/sharedRetentionLedger.js` helper. These metadata UNIT cases use inert allocation identities to verify complete backend keys, authentic whole-allocation leases, joint retention limits, disjoint snapshots and distinct destroyed, context-invalidated and unknown settlements. The backend wrapper owns descriptor validation; the Host owns native proof and cleanup. Tests invoke no native methods, add no public export or loader interception, and establish neither physical memory nor browser recovery. Existing M1.3 private-unit permissions remain unchanged.

## M1.4 shared storage units

Only `tests/rendering/shared-storage-private.test.mjs` may directly import built private `packages/engine/dist/web/shared/sharedSubmissionStorage2D.js` and `packages/engine/dist/web/shared/prepareSharedSubmission2D.js`. These CPU UNIT cases use bounded synthetic already-prepared metadata for logical fees, concrete readback layouts, capacity and original WebGPU refusal order; genuine public ImageData2D supplies cold-page copy witnesses. The test may use property getters only on its own metadata to observe refusal before device/pending/source-copy reads. It adds no product export, global interception, loader hook or native access, and establishes neither public frame admission nor browser pixels or performance. Ordinary behavior tests and examples continue to consume public SDK entries.

## M1.4 WebGL2 option and arena units

Only `tests/rendering/shared-webgl2-private.test.mjs` may directly import built private `packages/engine/dist/web/webgl2/sharedWebGL2Options.js` and `packages/engine/dist/web/webgl2/sharedWebGL2Arena.js`. These CPU UNIT cases use inert canvas objects, getters on their own options, small typed payloads and bounded synthetic packed metadata to verify ordered snapshots, finite scalar domains, exact range arithmetic and pure pending-capacity checks. Numeric-only byte-length and pending-counter fixtures are arithmetic controls, not uploadable payloads or accepted public frames. The tests invoke no canvas or GL method, add no global interception, loader hook or public export, and establish neither native allocation nor public Host admission, recovery, pixels or performance. Public behavior tests and examples continue to use genuine public SDK values.

## M1.4 WebGL2 public behavior and source boundaries

WebGL2 uses only the explicit built entry `@egret/engine/webgl2`. It exports `createSharedWebGL2Host`, the original nine erased types and five additional types for host-owned cached 2D layers and their bounded effect. The root entry loads no WebGL2 module. No caller-supplied shader or native object is an SDK input.

`tests/rendering/shared-webgl2-controls.test.mjs` and `tests/fixtures/gl-shared-rendering.mjs` use built public SDK entries, genuine Engine captures and test-owned canvas, GL and event ports. Property getters, assigned failures, completion delays and reentrant callbacks are confined to those owned ports/options. Lookalike frames are refusal controls, never accepted fixtures. Apart from the exact clock control below, these units add no private product import, loader hook, global/prototype interception or test export. They establish controlled admission, command order, logical ownership and lifecycle outcomes; real browser pixels, native loss/restoration and performance require separate evidence. Existing option/arena, shared-storage and retention UNIT permissions remain unchanged.

Only the labelled monotonic-deadline controls in `tests/rendering/shared-webgl2-controls.test.mjs` may temporarily replace the full `globalThis.performance` descriptor with a test-owned monotonic clock to cross the unchanged 30-second Host sync deadline or configured restoration deadlines without a wall-clock wait, including distinct restoration attempts and duplicate-loss handling. Restore the exact original descriptor in `finally` before ordinary cleanup; keep the control scoped to the assigned case. This does not permit other global/prototype interception, a shorter product deadline, native fault simulation or a performance claim.

The source boundary fixes both public export maps, all source/emitted/declaration edges for nine WebGL2 modules, the Host's exact registry imports and its guarded scene import. Native capture is limited to the enumerated 68 methods and creation/deletion operations for eight resource kinds in `webgl2Native`; capture reads each named method and binds it to its owning context. Outside the capture, `preparePrograms` reads `getExtension` once between gates, by that name only, and asks it for `KHR_parallel_shader_compile`; a context without either keeps the one-by-one program path and is not refused. It grants no enumeration of a native context/prototype, computed dependency discovery, dynamic code construction or general interception. All retained WebGPU capture, closure and verifier quotas continue to apply independently. Source inspection and a raw-WebGL prerequisite do not establish SDK acceptance or recovery.

<!-- M14-NATIVE-PUBLIC-BEGIN -->
## M1.4 finite public native collectors

The opt-in `tools/verify-shared-webgl2.mjs` collector uses only built public SDK entries in its ordinary fixture; the current entry is `tools/browser-verify.mjs --suite shared-webgl2`. Its unchanged thirty-case scalar-reference matrix and eleven assigned controls run in 63 fresh contexts. The 2D cases use `createSharedWebGL2Host`; the four G cases draw through the public World3D entries `@egret/engine/world3d` and `@egret/engine/webgl2/world3d`, which only those cases load, and read back their SRGB8_ALPHA8 render target. The collector maps the public entries they bring in and admits `#egret-pointer-input` and `#egret-keyboard-input` only at their importers. Each control changes exactly one recorded engine emission in the collector's private served copy after verifying the unique source anchor, original/changed raw identities and unchanged literal import graph; require a fresh healthy baseline, its assigned numerical refusal and healthy restoration. N09 declares the World3D WebGL2 vertex colour flat in both shader stages. Renew a control's identities only as the current emission and `original.replace(from, to)` with a unique anchor; never change the numeric references. Preserve the shared catalog and oracle, raw RGBA, black/white captures and cleanup receipts. Each case reads the unmasked renderer and refuses a software rasterizer, as the WebGPU collector refuses a fallback adapter. The tool adds no product export, public private-helper import, native interception or general loader permission. Pixel acceptance, native recovery/depth/state checks, timing and delivery remain separate.

The separate `tools/verify-shared-webgl2-lifetime.mjs` fixture uses genuine public SDK values and its own canvas to set fixed dirty state and invoke the actual `WEBGL_lose_context` extension. Its four-context / six-readback / 24-point / 96-channel schedule covers immediate submissions, fixed depth/state, one restoration/replay and one close-before-restore race. It adds no private product import, interception or synthetic loss proof. Keep its exact zero-tolerance endpoints and cleanup observations; sustained M1.5 recovery and timing remain separate. Only L02 loads the public World3D entries after the 2D fixture starts. Close the shared Host safely before the renderer takes the same context. With depth cleared to 1, require blue on the far plane and opaque black beyond it. Keep the second pass with the strict D24 cutoff and all nine fixed depth samples. See the [lifetime checks](knowledge-base/en/docs/shared-webgl2-lifetime.md).
<!-- M14-NATIVE-PUBLIC-END -->

<!-- M15-MANIFEST-UNIT-BEGIN -->
## Resource identity hash unit

`tests/resources/resource-manifest-sha-unit.test.mjs` may import only the built private `packages/contracts/dist/resources/sha256.js` module to compare its UTF-8 SHA-256 output with standard literal vectors and independent Node/Web Crypto results. This bounded UNIT permission adds no public hash API, module hook, product mutation or broader private import. Manifest/project behavior fixtures use the built optional public resource entries. A hash match establishes the tested digest calculation, not actual resource-byte integrity, browser behavior or M1.5 acceptance.
<!-- M15-MANIFEST-UNIT-END -->

<!-- M15-FOCUSED-IO-BEGIN -->
## Resource manifest tool and controlled browser units

Only the dedicated child `tests/resources/resource-manifest-builder-io-child.mjs`, launched by `tests/resources/resource-manifest-builder-io-unit.test.mjs`, may temporarily replace the exact own descriptors of Node `fs.readFileSync`, `readSync`, `openSync`, `closeSync` and `fstatSync` and synchronize their built-in ESM exports. Observation and assigned refusal are restricted to the child's own allowlisted temporary fixture paths and captured file descriptors; every other call delegates unchanged. Exercise the real builder CLI once by ordinary module import, retain actual file bytes and independent Node crypto, restore every original descriptor and synchronized export in `finally`, and close owned handles. Only on those same child-owned fixture files, genuine unmodified ftruncateSync/writeSync may truncate or append bytes immediately after a real size observation, to exercise real short-read/growth refusal; never fabricate filesystem results. This tool-I/O UNIT verifies size-before-read and bounded chunking. It grants no private SDK import, preload, loader hook, prototype interception or native acceptance.

Only `tests/resources/manifest-byte-source.test.mjs`, `tests/resources/manifest-texture-provider.test.mjs` and `tests/resources/manifest-resource-diagnostics.test.mjs` may serially replace the complete own `globalThis.fetch` descriptor with their test-owned transport. Their pure `tests/resources/manifest-browser-fixtures.mjs` helper supplies owned response/body/reader objects and deferred operations, but changes no globals. Restore all original descriptor fields after owned work settles. These cases retain genuine built public SDK objects, actual unmodified Web Crypto and existing PNG ports. No crypto, clock, constructor or prototype interception, private SDK import, module hook or public test authority is added. Controlled transport/codec outcomes establish integrity, ordering, logical capacity and cleanup only; actual browser decoding, performance and device recovery require separate evidence.
Only MTP06 in `tests/resources/manifest-texture-provider.test.mjs` may temporarily observe the complete own `globalThis.setTimeout` data descriptor while constructing its genuine source. Forward every original timer call once with its original receiver and arguments, preserving the exact result or throw; do not replace callbacks, delays or the clock. Restore every original descriptor field in `finally` immediately after source construction. The source-captured observer may retain at most four registration records until owned work settles; this proves whole-job registration and cleanup ordering only, not timer precision or performance. No other timer, global or prototype interception is permitted.
<!-- M15-FOCUSED-IO-END -->

<!-- M15-HOST-CONTROLS-BEGIN -->
## Shared Host staging controls

The public behavior suites `tests/rendering/shared-frame-upload-webgl2.test.mjs`, `tests/rendering/shared-frame-upload-webgpu.test.mjs`, `tests/rendering/shared-device-session.test.mjs` and `tests/rendering/shared-host-resource-diagnostics.test.mjs` use genuine built SDK captures and the existing test-owned GL/GPU/canvas/event ports. Their pure helpers introduce no private product import, module hook, product export or scheduler interception. The GPU suites may use the existing fixture's serial replacement of the complete own `globalThis.navigator` descriptor and must restore every original field after owned work settles. No other global, constructor or prototype replacement is granted. The fixed ten-second held-stage expiry is exercised with elapsed time; native-write observations and ordinary scheduled markers establish controlled task boundaries without changing the product scheduler.

Controlled GPU staging keeps recovery omitted. Structural fixture devices cannot qualify opt-in recovery or native loss; every opt-in GPU generation must capture authenticated native device observations. Genuine recovery positives, actual loss ordering, pixels and timing remain separate browser evidence. Do not fabricate a native getter or add a product test bypass. GL extraction ports remain synchronous; a post-fence readback failure may distinguish submission completion from readback without inventing an asynchronous GL API. All source, controlled, native and delivery claims remain separate.
<!-- M15-HOST-CONTROLS-END -->

<!-- M15-NATIVE-RECOVERY-POLICY-BEGIN -->
## Resource recovery native observation boundaries

The optional fixed `tools/verify-resource-recovery.mjs` collector uses genuine built public SDK entries in isolated foreground browser contexts. Its seven cases cover two sustained resource/recovery scenes, manual borrowed-device recovery and four actual loss/close or restore/close races. Preserve the selected schedule, independent reference pixels, original readback and screenshot bytes, source identities, exact native completion and cleanup evidence. Unsupported capabilities and unresolved observations remain unexecuted or incomplete. Logical counters, native-issued calls, matched pixels, timing and physical memory are separate evidence domains. The cases use `createSharedWebGL2Host` and `createSharedWebGPUHost` with the catalog's 32 MiB READY limit; the B1 triangle left with scene3d, and World3D is not part of this suite. By default the collector launches a visible browser window. Setting `EGRET_GATE_HEADLESS=1`, which `tools/browser-verify.mjs` reads and the collector it starts inherits, opts into a headless launch that leaves the screen free; the receipt of such a run records `launch.headless: true` and passes only when the browser reports its hardware GPU process, and a receipt whose launch mode differs from the requested one is refused. On 2026-12-08 the first headless run on the reference machine did not complete, so the headed launch remains the verified default.

Only `tools/shared-rendering/resource-recovery-observations.mjs` may install the following finite observations in these isolated contexts before the Host captures native methods:

- Existing PNG ports forward the captured real Window `createImageBitmap` and Document `createElement('canvas')` operations with their original receivers and fixed arguments. Return the original decoder promise unchanged. The fixed cancellation arm may dispose only its captured genuine fixture ManifestAssetGroup after native decode invocation. No global decoder, fetch, crypto, bitmap or canvas descriptor is replaced.
- Owned automatic GPU acquisition may temporarily replace only the exact configurable own data descriptor of `GPUAdapter.prototype.requestDevice`. Forward the original receiver, arguments, return value and throw unchanged; observe its actual promise and the captured authentic `GPUDevice.prototype.lost` getter. Induce fixed generation loss only through captured real `GPUDevice.prototype.destroy`. No requestAdapter replacement, argument getter inspection, synthetic device/loss or extra adapter-description getter is permitted. Different real adapters on recovery are allowed; selected adapter descriptions remain unavailable and browser SystemInfo remains separate.
- Pressure may temporarily replace only the exact configurable own data descriptors of `WebGL2RenderingContext.prototype.texSubImage2D`, `WebGL2RenderingContext.prototype.deleteTexture`, `GPUQueue.prototype.writeTexture` and `GPUTexture.prototype.destroy`. Call each original once with identical receiver and arguments, preserving its exact result or throw. GPU destination texture identity is read only from an own data descriptor. GL observations do not infer the bound texture identity; no bindTexture or getParameter interceptor is permitted.
- Upload observations may retain only the actual Uint8Array view length and four leading bytes using captured intrinsic accessors, never argument arrays or backing stores. Fixed staged cancellation may abort only its captured fixture AbortController after an original upload returns. There is no arbitrary injected callback, scheduler/fence mutation or product observation hook.

Preflight every descriptor before any replacement. Bound pressure records to 16,384 rows and 4,096 object identities, PNG records to 8,192 rows and four original promises, and GPU acquisition to sixteen request/device/adapter identities and 256 events. Overflow or observation failure cannot replace an original call result; forward the call, retain incomplete status and make no complete-drain claim. Restore every original descriptor field only after actual original work has drained and the Host has closed. Unknown settlement or a collector deadline requires explicit incomplete cleanup and realm disposal; it never proves native retirement. These permissions add no private product import, SDK export, general interception authority or extension of the existing controlled unit permissions.
The fixed examples/spine-reset/verify-recovery.mjs collector may reuse only installOwnedRequestDeviceObservation from this module in its isolated contexts for the four declared owned-device loss cycles. It may also invoke the genuine WEBGL_lose_context extension on its own canvas and record trusted native events. The same original-call, bounded-record, drain and exact descriptor restoration obligations apply; PNG/pressure interception is not added to this collector. These routes prove only actual controlled device destruction/context loss, not spontaneous driver or phone recovery.

The fixed examples/animation-outfits/verify-recovery.mjs collector may reuse the same observer and native context extension in its own isolated contexts for two declared losses per backend: repaint the current outfit, then close during a second loss. The same observation bounds and cleanup apply.

<!-- M15-NATIVE-RECOVERY-POLICY-END -->

## M3 multi-contact input slice

The optional @egret/engine/input and @egret/engine/web/pointer entries follow [the multi-contact contract](knowledge-base/en/docs/multi-pointer-input.md). Preserve the old MI1 entry and genuine Engine/Scope/Stage authority; core state lives in the DOM-free runtime input module. Runtime-port unit schedules are distinct from genuine public Engine behavior and actual browser evidence.

Only tests/input/browser-pointer.test.mjs may install its declared test-owned WebIDL/Window/Document/Canvas/EventTarget/PointerEvent/CSS/rectangle ports in place of the corresponding complete global descriptors, with serial execution and exact restoration after genuine Engine cleanup. Assigned listener/capture failures and reentry occur only on those test-owned ports. No actual native prototype, private SDK import, product test export or physical-device proof is permitted. The browser example and actual collection use ordinary public SDK entries without native interception.

## M3.1 managed UI units

Only `tests/ui/ui-display-commit.test.mjs`, `tests/ui/ui-layout-unit.test.mjs` and `tests/ui/ui-height-index-unit.test.mjs` use the built optional `@egret/runtime/ui` assembly directly for bounded numeric and managed-publication UNIT cases. Runtime identity tests construct genuine public runtime objects with test-owned contexts; supplied array getters/Proxies are admission controls, never accepted Engine facades. No private module import, prototype/global interception or new test API is allowed. Public lifecycle, layout and list tests use genuine Engine/Scope and `@egret/engine/ui`. Unit results do not establish browser pixels, physical memory, phone input or performance.

For shared source/API/tool changes, the normal push entry builds and executes the three shared baseline controls before publication. The integrated merge entry reuses its build for the same controls and retains the complete gate. A missing/invalid fixture prerequisite is not an assigned mutation failure; preserve original results and repair the owner/dependency rather than weakening the expected refusal. See the engineering plan delivery tiers.

## Windows CI failure learning

For each distinct Windows CI failure, apply the repository [Egret Windows CI skill](skills/egret-windows-ci/SKILL.md) and [governance protocol](knowledge-base/en/docs/windows-ci-governance.md) before retry or acceptance. Retain exact candidate/job/raw evidence, verify the cause and owner, choose the smallest durable repair, record reused and required checks, and update the existing cause family or Skill when the lesson changes future decisions. Diagnostic signatures are not verified causes. Preserve source history, normal hooks, independent review and protected merge checks; incomplete external observations remain explicit.

## Native text editing units

Only tests/ui/ui-text-edit-state-unit.test.mjs consumes the built @egret/runtime/ui/editing entry as a labelled pure UNIT; ordinary UI behavior uses the built @egret/engine/ui/editing facade and genuine Engine/Scope/root values. Native browser cases use real input/textarea and admitted fonts. Controlled composition/paste events do not qualify physical IME or clipboard. No new private test import, native-prototype interception, touch implementation or default-entry expansion is permitted. See the paired native-text-editing contract.

## Text input over a canvas

The optional `@egret/engine/web/text-input` entry exports `createBrowserTextInput` and eight erased types. It imports nothing of the engine but the error type, and no other entry has it. Follow the [guide](knowledge-base/en/docs/text-input.md).

Only `tests/input/browser-text-input.test.mjs` may define its test-owned page stand-in under the seven global names `window`, `document`, `HTMLElement`, `HTMLCanvasElement`, `CSSStyleSheet`, `ResizeObserver` and `reportError`, and it restores every original descriptor after the file. The stand-in is the test's own objects; no native prototype is intercepted and no private product module is imported. These cases state what the entry adds to the page, where it places the field and which events end a session. They do not establish the behaviour of a real input method. `examples/text-input/verify.mjs` drives a composition through Chromium's protocol in a real page; a physical input method, a real phone, Safari and Firefox remain unchecked.

## Hover and wheel

The optional `@egret/engine/input/hover` entry exports `createHoverInput` and fifteen erased types. The optional `@egret/engine/web/hover` entry exports `createBrowserHoverInput` and two erased types. The browser module imports the logical entry and the error type and nothing private, and no other entry has either factory. Follow the [guide](knowledge-base/en/docs/pointer-hover.md).

Only `tests/input/browser-hover.test.mjs` may define its test-owned page stand-in under the global names `window`, `document` and `reportError`, and it restores them after each case. The stand-in is the test's own objects; no native prototype is intercepted. These cases state what the adapter does with the events it is given. `examples/pointer-hover/verify.mjs` drives a mouse, a pen, a finger and the wheel through Chromium's protocol in a real page; a person at a real mouse, pen or trackpad, hardware GPUs, WebGPU, Safari and Firefox remain unchecked.

## Semantics

The optional `@egret/engine/ui/semantics` entry exports `createUiSemantics`, `semanticBoundsOf`, `createUiListSemantics`, `semanticBoxOf` and nineteen erased types. The list helper and the box measure read a managed UI root through a structural type and import nothing of the UI entry. The optional `@egret/engine/web/semantics` entry exports `createBrowserSemantics` and two erased types. The tree imports the runtime and the engine's internal stage query helper alone, and touches no page. The browser module imports the tree entry for its types and the error type and nothing private, and no other entry has any of the five. Follow the [guide](knowledge-base/en/docs/ui-semantics.md).

Only `tests/web/browser-semantics.test.mjs` may define its test-owned page stand-in under the global names `window`, `document` and `reportError`, and it restores them after each case. The stand-in is the test's own objects; no native prototype is intercepted. These cases state what the projection writes and what it does with the events it is given. `examples/ui-controls/verify.mjs` reads the accessibility tree Chromium computes for a real page. No screen reader or other assistive technology, Safari or Firefox was run, and a passing tree is not a claim that the UI is usable with one.

## Authorized Android development sessions

When keeping an authorized phone awake is part of the task, hold one bounded USB-only wake lease across the entire development/test session, including coding gaps. Observe actual awake/unlocked state and recheck before every device input; page visibility is insufficient. Capture the exact original setting or absence, close owned phone cases before ending the outer lease, and restore the original setting at completion, cancellation or error while preserving unrelated external changes. Keep the existing shared phone lease and exact-target rules. Do not change security lock or bypass credentials; locked, disconnected or unknown state stops automated input. See the [device-session policy](knowledge-base/en/docs/android-native-text-editing.md#device-ownership-and-wake-policy).

## 2D cost units

`tests/display/display-container-add-child-at-verified.test.mjs` is a labelled UNIT. Its only private import is the built `packages/runtime/dist/displayTreeState.js`: it reads `captureChildInsertion` to observe whether a receiver's tree was walked, and calls `publishUiTree` with a container's current list to retire what indexed insertion remembers. Genuine public Engine, Scope and display objects supply every tree; the unit fabricates no malformed edge.

`tests/rendering/shared-frame-golden.test.mjs` is a CPU UNIT under the existing permission for built `engine/dist/rendering` helpers. It imports `prepareSharedDraws2D.js`, `packSharedDraws2D.js`, `preparedSharedBatches2D.js` and `preparedBatches2D.js`, drives them as a Host does on frames captured through the public Engine, and compares two recordings. The first holds the captured frame, the clipped geometry and the eleven values a vertex row has always had; it was recorded before draws of one page were batched across regions, from a build that reproduced the digests recorded before the capture and preparation paths were changed. The second holds the rows, uniform blocks and batches as they are uploaded; it was recorded with that batching, and again when a batch came to hold several pages, which changed the blocks and the batches and left the rows as they were. A change that alters a recorded value needs its own review; never refresh the digests to make a change pass. The digests establish equal CPU output, not GPU execution or speed.

`tests/rendering/shared-batching.test.mjs` is a CPU UNIT under the same permission. It imports the same four helpers and states, on frames captured through the public Engine, which draws share a batch, what the last two values of a vertex row and the rows of the region table hold, which pages a batch names for its texture units, and that batching refunds no logical charge. It establishes the CPU plan a Host executes, not GPU execution.

`tests/rendering/shared-prepared-retention.test.mjs` is a CPU UNIT under the same permission. It imports `prepareSharedDraws2D.js`, `packSharedDraws2D.js`, `preparedSharedBatches2D.js`, `preparedBatches2D.js` and `sharedPreparationRetention2D.js` and prepares, packs and batches every frame twice, without kept records and with them: the geometry, rows, batches, charges and refusals must be equal, for stated changes and for scenes changed at random. It also states which draws are found again, when a draw is kept without its geometry, when a packed record is given again, which rows of a kept batch are written, when a batch is joined anew, and the bound on what is kept. It establishes equal CPU output, not GPU execution.

`tests/rendering/shared-capture-retention.test.mjs` is a CPU UNIT. It builds and changes scenes through the public Engine and captures every frame twice: with the built private `packages/runtime/dist/sharedFrameCapture.js` collector that reads and writes no kept record, and through `captureSharedFrame`. Only this test may import that module. The two captures must be equal, refusals included, for stated changes and for scenes changed at random; the test also states which command records are given again, that nothing kept stands for a check, and that a node at rest is still checked and charged.

## Play touch control units

`tests/web/play-touch-removed-unit.test.mjs` is a labelled UNIT. Only this file may import the built private `packages/engine/dist/web/play/playTouch.js`. It drives `createPlayTouch` with a test-owned game whose sprites are genuine public Sprites on a genuine Engine Stage, plain pointer-event objects, and a test-owned port that records, in order, the keys held and let go and the places of the stick. It states that a button or fixed stick removed or ended, with a finger on it or not, lets its key or stick go through the port before it draws and is not written to once it has ended, and that a control off the stage takes no fresh touch. It adds no product export, loader hook or interception, and grants no private import elsewhere. It establishes the module's release order, not browser input: `examples/play/verify-touch-removed.mjs` checks the same removals through the public `play()` with Chromium protocol touches.

## Play picture and sound units

`tests/web/play-image-lease.test.mjs` is a labelled UNIT. Only this file may import the built private `packages/engine/dist/web/play/BrowserPlay.js`, for `createPlaySession`, which `play()` and the runtime SDK hosts share. It runs a Play session on a genuine `createBrowserGame` with test-owned GL ports, pumped by the test as a host pumps one; a local server gives the picture and a test-owned page stand-in decodes it, as the game texture cases of `tests/web/browser-game.test.mjs` do. It states, from the count of the server's requests, when the sprite that `game.image` gives lets go of the texture of its picture. It observes neither the browser's own fetch cache nor GPU textures.

`tests/web/play-sfx-loop-unit.test.mjs` is a labelled UNIT. Only this file may import the built private `packages/engine/dist/web/play/playAudio.js`. It drives `createPlayAudio` in a genuine Engine's scope with a test-owned mixer that makes each sound when the test says and records the voices it is asked to play. It states that a loop asked for before its effect is made starts once the effect is made, with the volume, pitch and pan of that moment, stays held while the game is paused, and does not start after a stop or a restart. It establishes what is asked of the mixer, not what a browser plays.

Neither file adds a product export, loader hook or interception, and neither grants a private import elsewhere.

## Shader variant census units

`tools/shader-variants/sources.mjs` is the only module that imports the built private shader generators, and it imports exactly these files:

- `packages/engine/dist/web/world3d/wgsl3D.js`, `post3D.js`, `shaders3D.js` and `materialWebGL23D.js`;
- `packages/engine/dist/web/webgpu/webgpuSharedPass.js` and `webgpuSharedResolvePass.js`;
- `packages/engine/dist/web/shared/sharedEffectShaders.js`;
- `packages/engine/dist/web/webgl2/sharedWebGL2Shaders.js`.

Materials, hooks and textures come from the public `@egret/engine/world3d` and `@egret/engine/webgpu/world3d` entries. Only the labelled UNIT `tests/rendering/shader-variant-lint.test.mjs` and the opt-in census `tools/verify-shader-variants.mjs` read the generators, through that module. They call the generators with flags and keep the sources and pipeline descriptors the generators return. They add no product export, loader hook or interception, and no other test or example gains a private import.

The UNIT lints every enumerated WGSL module headlessly. It refuses reserved words, keywords used as names and the other mistakes that `tools/shader-variants/wgsl-lint.mjs` names, and it checks the covering designs; it compiles nothing.

The census, `tools/browser-verify.mjs --suite shader-variants`, compiles every variant in headed Edge with the default flags. WGSL goes through `createShaderModule`, `getCompilationInfo`, a validation error scope and `createRenderPipelineAsync`; GLSL goes through compile, link and one draw. Its clauses state when the renderers set each flag:

- If a variant fails because a clause admits a row the renderer never builds, correct the clause and cite the code or contract that shows it.
- If a reachable variant fails, that is an engine bug. Never drop the variant to make the census pass.

Neither the UNIT nor the census establishes pixels, performance, other GPUs or other browsers. See the [census guide](knowledge-base/en/docs/shader-variant-census.md).

## Evidence lane

A check that compares a source or emitted file of a package with recorded bytes is evidence. It never decides whether a change may merge. `tools/lib/evidence-lane.mjs` lists these tools and test files; `tools/verify.mjs` and `tools/test.mjs` leave them out, and `node tools/evidence.mjs` runs them and reports which still hold. See the [evidence lane](knowledge-base/en/docs/evidence-lane.md).

- Do not add such a check to the merge sequence, and do not add a successor layer to an evidence tool so that it holds again. Renew the evidence as a separate reviewed act, or leave it stale.
- Public type behavior of the fourteen features whose replays became evidence is held by `tools/check-type-lanes.mjs` and `tests/types/type-lanes.json`. Run `--record` only when a public type was meant to change, and review every changed line.
- A stale evidence check is neither a failure nor a pass. Never report it as either.
- Hashes of files that are not product files (third-party notices, frozen compiler inputs, ledgers) keep their existing rules.

## Where evidence goes

- Write new machine evidence under `verification/`: runs on real devices, browsers and hardware in `verification/devices/`, publication and release records in `verification/releases/`, and feature verification records beside them. Write a new record for a new run; never edit an old one.
- `knowledge-base/evidence/` is the sealed archive of earlier evidence; `tools/contribution-metadata.mjs` refuses a new or changed file there. The top-level `docs/` directory is retired, and `tools/check-repository-hygiene.mjs` refuses a file there.
- Reading documents that explain evidence go to `knowledge-base/en/` and `knowledge-base/Cns/`. Results that a component's own script rewrites on every run, such as `runtime-sdk/measurements/` and the examples' `verification-summary.json`, stay beside the component. `verification/relocations.json` records the files moved out of `docs/` and within `verification/`.
