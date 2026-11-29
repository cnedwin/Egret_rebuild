# SnowTemple's complete gameplay diagnostic on HarmonyOS

[简体中文](../../Cns/docs/harmonyos-snowtemple-diagnostic.md)

This is an extension to the [normal installed game's touch, background and save verification](harmonyos-snowtemple-device.md), not a replacement for it. On 2026-11-30, a distinct development-signed arm64 diagnostic HAP (version code 24, 34,880,233 bytes) ran on the physical HUAWEI Pura 70 Ultra, HarmonyOS 7.0.0.111, using engine commit `a462cbce` and the pinned [SnowTemple game source `8b7db2a3`](https://github.com/cnedwin/PortedGamesEgret/tree/8b7db2a36a58499020aa93fe11bbedb29f96dffe/SnowTemple).

The original game's deterministic test player issued the same production logical touch controls as the normal game, with seed 4. It did not directly assign hero HP, change rules, bypass menus or write save progress. The diagnostic isolated its own saves; no external touch was required during the route.

| Route | Actual outcome |
| --- | --- |
| First chapter tier | Both yard parties, gate, both Lu Qian phases, boss HP 0, grade 乙; unlock tier 2 |
| Second chapter tier | Both yard parties, gate, both Lu Qian phases, boss HP 0, grade 甲; unlock tier 3 |
| Temple rematch | Original earned tier-2 loadout, both boss phases, boss HP 0; no additional progress or grade |
| Fodder Yard survival | Reached wave 10; terminal defeat and recorded best wave 10 |

The application reported 28 milestones, 28,073 gameplay advances, 30,298 scene captures and 8,596 logical down/up pairs, 11,160 moves, no canceled or manually injected contacts. The interval between the test app's ready and terminal timestamps was 515,966 ms (8 min 35.966 s), including diagnostic screenshot holds. It is not an FPS or GPU-timing measurement. A terminal screenshot separately shows **守到第10拨** (reached wave ten), 245 in-game seconds and 52 defeated opponents.

The explicitly generated local test app wrote its own diagnostic receipt through the existing private-save API. A test-only observer mirrored only that terminal receipt after a successful write, as 32 bounded UTF-8 hex log chunks. It was not present in the normal package. The observer did not read private app files. The selected app log was reconstructed independently, checking byte length and FNV-1a; the two exported JSON receipts were byte-identical. The existing `check-full-playtest.mjs` checker passed, including both two-phase clears, retained rematch loadout, unchanged rematch progress, survival and balanced touch contacts. [Complete de-identified receipt, source and artifact fingerprints](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/measurements/harmonyos-snowtemple-playtest-v24.json)

To repeat the same gameplay diagnostic, first prepare the actual game as in [the HarmonyOS dialogue guide](harmonyos-snowtemple-audio.md). Create a **separate** QA project with the original test player:

```sh
node runtime-sdk/examples/snowtemple/prepare-full-playtest.mjs /path/to/prepared-normal-game /path/to/SnowTemple /path/to/new-qa-game
node runtime-sdk/harmonyos/prepare.mjs --project /path/to/new-qa-game --esbuild /path/to/esbuild --out /path/to/new-harmony-qa
```

Use a development signature and the official tooling. Install the diagnostic build on the approved device and allow the route to finish at its normal game clock. The diagnostic project's own receipt is named `snow-temple-device-playtest`; collect only that explicitly emitted test value using a local development-only evidence sink, never by changing application sandbox permissions. Run the existing checker against the extracted terminal JSON:

```sh
node runtime-sdk/examples/snowtemple/check-full-playtest.mjs /path/to/terminal-receipt.json
```

The two-tier diagnostic plus survival acceptance does not certify human input, physical multi-finger gestures, forced device loss, native resource counters, audio listening, power/thermal conditions, complete visual parity with the browser's higher-quality effects, or other phone models. The normal production entry stays free of the test player and receipt observer.
