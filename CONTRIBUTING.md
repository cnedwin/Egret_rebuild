# Contribution guide

English | [简体中文](CONTRIBUTING.zh-CN.md)

Egret welcomes contributions to the engine, examples, tools, design and documentation. Start with the [capability overview](knowledge-base/en/docs/core-progress.md) and the contract for the subsystem being changed. The public repository is [cnedwin/Egret_rebuild](https://github.com/cnedwin/Egret_rebuild).

## Contributions you can make now

- Improve display, resource, animation, input and host behavior through documented public contracts and meaningful regressions.
- Develop the creation, project-editing and migration workflows in the engineering plan.
- Supply authorized game/UI/animation samples and real-host or target-device verification.
- Improve documentation, translation and reproducibility, with sources supporting technical conclusions.

Use the [RFC template](knowledge-base/en/templates/rfc-proposal.md) for changes that need a design discussion and the [ADR template](knowledge-base/en/templates/adr-decision-record.md) for reviewed decisions.

## Submission and review

Keep each contribution focused. Explain the problem, resulting behavior, affected contracts and compatibility, sources and verification. Include reproduction steps for a bug and explain any remaining limitations. Public API changes require synchronized specifications and appropriate regressions.

Use Issues and PRs for repository contributions. A proposal's recorded status changes only after review; a draft or successful build is not a completed product feature. Maintain technical discussion around the problem, evidence and tradeoffs.

A change that readers should hear of adds its changelog entry as a file, `changes/<name>.json`, rather than editing the two changelogs: `{ "date": "YYYY-MM-DD", "en": { "title", "body" }, "zh": { "title", "body" } }`. Two pull requests then never write the same lines. An entry that deprecates or removes public API also lists it under `deprecated` or `removed`, and one that changes the default of a public name lists it under `changed`; see [versions and deprecation](knowledge-base/en/docs/version-and-deprecation-policy.md). For new engine APIs and behaviour, explain the change in a topic card and update its link in `llms.txt`. List the topic ids for mechanisms without new names in `changes/*.json` under `guide`. Run `node tools/check-agent-names.mjs` after building. Before an engine tag, run it with `--release vX.Y.Z` to check the version summary against the previous stable release. See [guide checks](knowledge-base/en/docs/version-and-deprecation-policy.md#names-an-agent-can-learn). `node tools/changelog.mjs` checks the waiting entries, and the tests run it; `node tools/changelog.mjs --fold` moves them into both changelogs, newest first, in a change of its own.

## Reproducing existing core checks

Use Node.js 26.7.0, pnpm 11.25.0 and TypeScript 7.0.2. From the repository root:

    pnpm setup:dev
    pnpm check:quick
    pnpm example:browser

The sources under `packages/*/src`, `packages/*/web` and `packages/*/rendering`, and the scripts, tests and workbench sources of Egret Wing under `Wing/`, are laid out by a formatter. Install the formatter once with `npm ci --ignore-scripts --prefix tools/format`, and run `node tools/format.mjs` before committing a change to them. The `Source layout` workflow fails a pull request in which a file is not laid out as the formatter lays it out, and so does `tests/repository/format.test.mjs` where the formatter is installed. The formatter has a lockfile of its own, so the workspace lockfile is as its checks have it. `biome.json` holds the settings: two spaces, lines of at most 120 characters, and the quotes each file already used.

During development, use `node tools/check-incremental.mjs --base origin/main` for affected behavioral feedback. Before pushing, review sources, both reading editions and critical English comments. The commit hook checks text bytes; the push hook runs `node tools/check-push.mjs --committed` on the clean committed snapshot, including one build and three shared fixture/type baseline controls before publication checks. For early local feedback on those prerequisites, run `node tools/check-test-baselines.mjs`. Code and other full-risk changes require `pnpm check:merge` / integrated CI. Admitted reading-only changes run the protected Windows documentation checks. Independent review and applicable actual-browser evidence remain required before merge. See the delivery tiers in the [engineering plan](knowledge-base/en/docs/architecture-and-engineering-plan.md).

The full Windows route runs as parallel jobs on the same candidate: one job runs `node tools/prepush.mjs --integrated --no-tests`, and four `windows tests` jobs each run one quarter of the test files through `node tools/test.mjs --shard=<index>/4`. Together they execute exactly what `pnpm check:merge` executes locally; no test file is omitted, and the final check requires every job. Each job keeps a 60-minute execution limit. This is an execution budget, not a development iteration target or a waiver: every required check must finish successfully before merge.

## Engineering and API policies

Follow the [project structure](knowledge-base/en/docs/engineering-architecture-and-project-structure.md), [API conventions](knowledge-base/en/docs/public-api-design-and-naming.md) and [quality policy](knowledge-base/en/docs/code-standards-and-quality-gates.md). Preserve package boundaries, explicit resource ownership and the DOM/Node-free core. Use the [path and raw-byte policy](knowledge-base/en/docs/repository-identity-and-line-endings.md) for exact identities and canonical first-party text.

## Sources, AI, and public content

Keep native test apps, compiled player libraries and build-kit archives in local build directories. CI may build and verify them in temporary storage. Publish small receipts and checksums for those tests. Fetch full games from their demo repository at a recorded commit.

First-party code and documentation use Apache-2.0. Keep third-party notices and asset attribution. Record implementation materials, dependencies, AI assistance and review using the [origin record](knowledge-base/en/templates/implementation-origin-record.md). Contributors remain responsible for the submitted behavior, source rights and verification.

Public documents describe the project in a coherent, neutral voice: purpose, constraints, reasoning, contracts and results. Cite relevant work without presenting the product as a response to a conversation or a sequence of instructions. Retain substantive decision history and sources in their records. Do not attribute unrecorded thoughts to individuals.

Exclude credentials, private configuration, unauthorized original projects and unedited private discussions. Research and dependency use follow the [implementation policy](knowledge-base/en/docs/independent-implementation-and-dependency-policy.md).

## Bilingual checks and push hook

Maintain complete English and Chinese readings. Keep knowledge-base editions in en/ and Cns/, default repository readings in English, and Chinese companions in .zh-CN.md. Review meaning in both languages before refreshing current identities and registry views. Critical code comments are English. See the [bilingual checks](knowledge-base/en/docs/bilingual-documentation-and-prepush-checks.md) and [layout policy](knowledge-base/en/docs/documentation-layout.md).

## Browser gates and publication inventory

The prepush checks do not start a browser. Select the documented Canvas/WebGPU gates according to the change and retain their actual environments and results. Earlier results can be reused only for explicitly compared unchanged identities. Source publication, browser behavior, target-device performance and remote CI have separate records.

Private execution, dependency caches and generated files are excluded from the public inventory. Raw evidence, historical source identities and upstream legal originals retain their provenance. [The publication guide](PUBLICATION.md) describes remote delivery.

## M0 onboarding and collaboration

Use the [getting-started guide](knowledge-base/en/docs/getting-started.md) for current environment, contribution responsibilities and review boundaries. Install pinned PowerShell 7.6.5. Drafts may use one language; maintainers help complete both editions and current metadata. Final publication and Main integration still require full gates.

Choose a small task from the [open issues](https://github.com/cnedwin/Egret_rebuild/issues) and check the [public board](https://github.com/users/cnedwin/projects/2) for its status. Each available item must identify where to start, the expected result, the checks to run and a reviewer. For blocked work, record the dependency and the next step. Maintainers review the evidence before marking work complete. Issue and PR labels alone cannot establish acceptance.

[Issue #52](https://github.com/cnedwin/Egret_rebuild/issues/52) invites a first-time contributor to try the public instructions on Windows from their own fork. Use the [newcomer checklist](knowledge-base/en/docs/getting-started.md#rehearse-the-first-contribution) to record the results in a draft PR and link it from the issue.

Classify review scope using the [architecture plan](knowledge-base/en/docs/architecture-and-engineering-plan.md): wording-only changes need content/link/bilingual review; setup/CI/verification changes need clean-environment and refusal-path evidence; rendering/resource/animation changes additionally need affected actual-browser checks. These review additions do not replace the mandatory complete merge gate. No external-fork, human or device result may be inferred from maintainer-account CI.
