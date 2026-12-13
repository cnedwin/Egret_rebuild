---
name: egret-migrate
description: Diagnose, convert, verify, and upgrade classic Egret 5 Web 2D games to Egret 7.2.4 using the local Egret Migrate CLI.
---

# Egret 5 → Egret 7 Agent Migration & Experience Synthesis

Read the installed English or Chinese Egret Migrate guide for the selected CLI version. Resolve the source folder and a fresh output folder.

Start by checking environment readiness with `egret-migrate doctor` (which auto-discovers `egret2d.mjs` / `@egret/2d`, `esbuild`, `playwright`, and `qrcode-generator` from local or workspace `node_modules`, and checks whether `egret2d.mjs` includes `--with migrate-full` optional subsystems). When an original browser release exists, play a complete route first and record how to reach it, the input that changes the outcome, the visible result, and what persists after reopening.

For the Egret 5.0.14 EraserSanGuoSha lobby, follow the installed guide's `--profile eraser-lobby` route with the unmodified repository root. Compare two browser sessions on the original server. Record the actual selected room, join action and server-confirmed match start. For a playable two-seat table choose `--profile eraser-table`, compare per-seat moves and HP through the server's winner announcement and next deal, and report disconnection behavior separately.

## Prepare a classic project with Migrate 1.1.0

- Check `adapters` in `gap-report` for modules and repeated calls needing host work. Resolve them before strict conversion. For semantic checks use the original `lib/typescript.js` from a separate `typescript@5.9.3` installation. The CLI verifies its SHA-256 before loading.
- If a supported 5.0.15, 5.1 or 5.2 project lacks `manifest.json`, pass `--auto-source-order` with `--typescript` to `gap-report`, `inspect` and `convert`. Check `sourceOrderPlan.ordered` against actual startup. For a cycle or ambiguous order, switch to an explicit `--source-order <order.json>`.
- Test inline skin parts before stage entry and creation callbacks after entry. With `--typescript`, use anonymous EXML literals or same-file constants for recognized EUI `.skinName` assignments. Adapt interpolated or fetched XML separately.
- Review `issues.assets` before opting into `--allow-legacy-srgb` on `gap-report` and `convert`. Only recognized historical sRGB profiles qualify. Re-export other unsupported profiles, compare colors and retain `resourceTransforms`. Rebuilds and upgrades keep recorded order inference, strict checks and historical sRGB approval.

## Convert and verify

1. Run `egret-migrate doctor [--cwd <workspace>] [--engine <egret2d.mjs>]` and `egret-migrate gap-report --source <old-project> [--merge-manifests] [--auto-bones] [--max-sources 4095]`.
   - `gap-report` requires **no proprietary Egret 5 compiler**: it scans all TypeScript sources, EXML skins, `.res.json` manifests, and DragonBones triples, reporting exact `file:line:column`, `suggestedAction`, and `egret7Equivalent` entries for any non-ported host or shader APIs (such as `egret.Geolocation`, `egret.Video`, or `egret.CustomFilter`), plus auto-discovered `--bones` triples (`discoveredBones`).
   - Run `egret-migrate inspect --source <old-project>` (adding `--merge-manifests`, `--extra-assets <json>`, `--auto-bones`, or `--max-sources <1..4095>` when needed) and check `routes.web.status` and `routes.web.apiReview` separately. A lexical scan cannot establish complete behavior.
2. Run `egret-migrate convert --source <old-project> --out <new-project>` (passing `--engine`/`--engine-version`/`--esbuild` explicitly or letting zero-config discovery resolve them, plus `--merge-manifests`, `--extra-assets`, `--bones` or `--auto-bones`, `--max-sources`, and optional `--preset classic-parity`).
   - Conversion automatically rewrites `const enum` declarations and injects `egret.registerClass(...)` metadata for `getDefinitionByName` / `egret.is` reflection, converts multi-page/text/XML/JSON BMFonts, `.res.json` & spritesheet `scale9grid` and rotated frames, `particle.GravityParticleSystem`, supported EUI controls & layouts, multi-filter chains (`ColorMatrixFilter`, `BlurFilter`, `GlowFilter`, `DropShadowFilter`), and DragonBones curves/events/fades/tints without loading legacy runtimes.
   - If TypeScript compilation or skin parsing reports an error, follow the exact `src/*.ts:line` or `*.exml:line:column` span in the error payload to repair an editable copy. Retry `convert` after a failed first conversion. Only use `egret-migrate rebuild --source <editable-copy> --out <new-build>` on a completed conversion with `conversion.json`.
3. For dynamic EUI screens, replace bound models, switch states in both directions, mutate `ArrayCollection`s, test `Scroller` inertia and virtual `List`/`TileLayout` rows, and verify DragonBones `EventObject` callbacks, crossfades, and slot attachments.
4. Run `egret-migrate verify --converted <new-project> --scenario <scenario.mjs> --out <evidence-dir>` (include `--old <working-old-index.html>` for side-by-side baseline comparison, or omit `--old` when verifying a source-only project through the five ordered gameplay checkpoints: `first-action`, `round-finished`, `restart`, `first-action-after-restart`, `save-restored`).
5. Synthesize an upgraded Egret 7 player experience with `egret-migrate upgrade --source <verified-project> --out <upgraded-project> --preset hd-smooth|pixel-crisp|mobile-ergonomic` (preserving the exact `projectId` save namespace while unlocking WebGPU-first `backend: 'auto'`, DPR 2× HiDPI crispness or integer pixel scaling, hardware texture sampling, static layer caching, 44px ergonomic mobile touch targets, and live DOM ARIA semantics projection for assistive tools and browser agents), then re-verify with `egret-migrate verify` and optionally launch LAN/QR mobile testing via `egret-migrate preview --run <evidence-dir> --address <LAN-IPv4>`.

Query `egret-migrate compatibility --source-version 5.2.7 --symbol eui.TextInput` with the actual version and API. Check the required modules and host features. For alias-heavy sources pass `--typescript <trusted typescript@5.9.3 lib/typescript.js>` to gap-report, inspect and convert. Read diagnostics and selected script findings separately. Repeat the flag for rebuild and upgrade. Strict API checks persist. Verify TabBar and ViewStack selection after inserting or removing a page. Compare the unmodified project and each adapted copy separately. Retain the full browser inventory, including `legacy-layout.json` when present. Report external SDKs, source edits and the last verified gameplay step.

For a 7.2.4 target, confirm the exact bundle and its optional ports. Use `convert --strict-api` to stop on reported API or engine gaps. To update an earlier conversion, use `upgrade --engine <egret2d.mjs> --engine-version 7.2.4` with the source and a fresh output directory. Omit visual flags to preserve its settings. Check project ID, both digests and live saves. Capture one named picture per checkpoint in the shared scenario. Review `comparison.json` and use `verify --old <index.html> --max-changed <0..1>` only with a reviewed threshold. Report untested or missing functionality.

A successful migration delivers an editable Egret 7 project, a zero-dependency Web build, verified gameplay checkpoints, and optional Egret 7 experience upgrades. If a dependency, source, permission, or external server is unavailable, retain existing artifacts and report the exact stopping point. Keep sources and reports local unless the user authorizes distribution.

For an unfamiliar project with native targets, also inspect `routes.web.nextAction`, `routes.android.nextAction`, and `routes.hostUsage` from `egret-migrate inspect`. See [the two-route intake](../README.md#inspect-both-routes-before-choosing-a-target).
