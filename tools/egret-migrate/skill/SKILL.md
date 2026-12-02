---
name: egret-migrate
description: Diagnose, convert, verify, and upgrade classic Egret 5 Web 2D games to Egret 7.0 using the local Egret Migrate CLI.
---

# Egret 5 → Egret 7 Agent Migration & Experience Synthesis

Read the installed English or Chinese Egret Migrate guide for the selected CLI version. Resolve the source folder and a fresh output folder.

Start by checking environment readiness with `egret-migrate doctor` (which auto-discovers `egret2d.mjs` / `@egret/2d`, `esbuild`, `playwright`, and `qrcode-generator` from local or workspace `node_modules`, and checks whether `egret2d.mjs` includes `--with migrate-full` optional subsystems). When an original browser release exists, play a complete route first and record how to reach it, the input that changes the outcome, the visible result, and what persists after reopening.

For the Egret 5.0.14 EraserSanGuoSha lobby, follow the installed guide's `--profile eraser-lobby` route with the unmodified repository root. Compare two browser sessions on the original server. Record the actual selected room, join action and server-confirmed match start. For a playable two-seat table choose `--profile eraser-table`, compare per-seat moves and HP through the server's winner announcement and next deal, and report disconnection behavior separately.

1. Run `egret-migrate doctor [--cwd <workspace>] [--engine <egret2d.mjs>]` and `egret-migrate gap-report --source <old-project> [--merge-manifests] [--auto-bones] [--max-sources 4095]`.
   - `gap-report` requires **no proprietary Egret 5 compiler**: in one pass it scans all TypeScript sources, EXML skins, `.res.json` manifests, and DragonBones triples, reporting exact `file:line:column`, `suggestedAction`, and `egret7Equivalent` entries for any non-ported host or shader APIs (such as `egret.Geolocation`, `egret.Video`, or `egret.CustomFilter`), plus auto-discovered `--bones` triples (`discoveredBones`).
   - Run `egret-migrate inspect --source <old-project>` (adding `--merge-manifests`, `--extra-assets <json>`, `--auto-bones`, or `--max-sources <1..4095>` when needed) and confirm `conversion.status` is `eligible`.
2. Run `egret-migrate convert --source <old-project> --out <new-project>` (passing `--engine`/`--engine-version`/`--esbuild` explicitly or letting zero-config discovery resolve them, plus `--merge-manifests`, `--extra-assets`, `--bones` or `--auto-bones`, `--max-sources`, and optional `--preset classic-parity`).
   - Conversion automatically rewrites `const enum` declarations and injects `egret.registerClass(...)` metadata for `getDefinitionByName` / `egret.is` reflection, converts multi-page/text/XML/JSON BMFonts, `.res.json` & spritesheet `scale9grid` and rotated frames, `particle.GravityParticleSystem`, full EUI controls & layouts, multi-filter chains (`ColorMatrixFilter`, `BlurFilter`, `GlowFilter`, `DropShadowFilter`), and DragonBones curves/events/fades/tints without loading legacy runtimes.
   - If TypeScript compilation or skin parsing reports an error, follow the exact `src/*.ts:line` or `*.exml:line:column` span in the error payload to make the minimal repair in an editable copy, and rebuild with `egret-migrate rebuild --source <editable-copy> --out <new-build>`.
3. For dynamic EUI screens, replace bound models, switch states in both directions, mutate `ArrayCollection`s, test `Scroller` inertia and virtual `List`/`TileLayout` rows, and verify DragonBones `EventObject` callbacks, crossfades, and slot attachments.
4. Run `egret-migrate verify --converted <new-project> --scenario <scenario.mjs> --out <evidence-dir>` (include `--old <working-old-index.html>` for side-by-side baseline comparison, or omit `--old` when verifying a source-only project through the five ordered gameplay checkpoints: `first-action`, `round-finished`, `restart`, `first-action-after-restart`, `save-restored`).
5. Synthesize an upgraded Egret 7 player experience with `egret-migrate upgrade --source <verified-project> --out <upgraded-project> --preset hd-smooth|pixel-crisp|mobile-ergonomic` (preserving the exact `projectId` save namespace while unlocking WebGPU-first `backend: 'auto'`, DPR 2× HiDPI crispness or integer pixel scaling, hardware texture sampling, static layer caching, 44px ergonomic mobile touch targets, and live DOM ARIA semantics projection for assistive tools and browser agents), then re-verify with `egret-migrate verify` and optionally launch LAN/QR mobile testing via `egret-migrate preview --run <evidence-dir> --address <LAN-IPv4>`.

A successful migration delivers an editable Egret 7 project, a zero-dependency Web build, verified gameplay checkpoints, and optional Egret 7 experience upgrades. If a dependency, source, permission, or external server is unavailable, retain existing artifacts and report the exact stopping point. Keep sources and reports local unless the user authorizes distribution.

For an unfamiliar project with native targets, also inspect `routes.web.nextAction`, `routes.android.nextAction`, and `routes.hostUsage` from `egret-migrate inspect`. See [the two-route intake](../README.md#inspect-both-routes-before-choosing-a-target).
