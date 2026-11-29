# Bitmap region: bounded CPU evidence

[简体中文](../../Cns/docs/bitmap-region-evidence.md) · [Region contract](bitmap-region-contract.md) · [Compact record](../../evidence/bitmap-region-cpu.json)

The first-party `Bitmap.sourceRect` implementation passed the existing build, **113/113 focused CPU checks** and the selected type checks. Independent review of the three changed sources and saved CPU observations recorded **PASS_SOURCE_AND_SAVED_CPU_EVIDENCE**, with no actionable P1/P2 findings in that scope. This is a local **0.19.0** engineering increment; package **0.0.0** and protocol **1.0** remain unchanged.

## Fresh opaque browser observation — 2026-10-10

A separately bound native attempt completed **8 captures, 256 pixels and 1024 exact channel comparisons** across Canvas and WebGPU. It renders red/green/blue crops with the same atlas lease, then replays a saved red frame on a distinct Host after Bitmap, lease, Texture and origin Engine retirement. Independent saved-source/artifact review reported zero actionable P1/P2; browser/server/context closure and external Job/process/EOF receipts agree. The selected [public record](../../evidence/bitmap-region-native.json) includes exact raw bytes and the original source identities.

The earlier incomplete Canvas-only attempt remains preserved. Only the exact Canvas readback advisory is allowed; other warning/error messages stay fatal. This observation is the fixed 8×4 DPR1 opaque subset on Node 24.19.0, Playwright 1.62.1 and Edge 154.0.4258.62, with no added browser flags. It exercises the internal sampler and intrinsic Bitmap crop setter; it does **not** certify the subsequent public SequencePlayer, full A2, alpha precision, hardware acceleration, phones or performance. The CPU history and source table below retain their original checkpoint identities.

## Observed checks

The build exited zero and its project-format check covered **21 definitions**. The focused Node.js **v24.19.0** run used `--test-isolation=none`; 113 checks passed with zero failures, cancellations, skips or todos. The schedule includes B01–B23 in `tests/display/bitmap-region.test.mjs` and the existing texture, saved-frame, integration, type-shape, oracle and CPU sequence suites.

The type command exited zero, admitted the positive fixture and checked **76 expected negative diagnostics**: **43 core + 5 web + 28 project**. The new member's negative fixtures produced TS2322 for string width, TS2322 for null reset and TS2540 for assigning readonly x. Expected negative diagnostics are successful refusal evidence, not compiler defects.

These observations exercise absolute crop containment, immutable owned metadata, shared lease/crop mutation protection, read/error ordering, reset and same-lease replacement, saved-crop capture, accounting and ownership. A full-atlas CPU sample can select a crop without acquiring or releasing an asset on every sample. This does not establish visible animated output.

## Preserved RED history

Before implementation, the fixed region suite registered **23 failing groups**. B01 reached a real capture mismatch: it requested x=2/width=1 but captured the original x=0/width=6. The absent-setter and cleanup consequences do **not** establish 23 independently reached behavioral counterexamples. The positive type fixture separately produced **3 TS2339** missing-member diagnostics. Both failures were retained before the passing successor.

## Bound source identities

| Source | Bytes | SHA-256 |
| --- | ---: | --- |
| `packages/runtime/src/Bitmap.ts` | 7397 | `21b209ee6809e8645e2920b3680eac0eb91f481edf9ad07f961b638624ebfffe` |
| `packages/runtime/src/frameCapture.ts` | 5066 | `23ebe914a57f165ecd210fa31d28ae4681508b684ec68895d3bbfb58a81f9fa1` |
| `packages/runtime/src/imageFrameBudget.ts` | 1968 | `591700c47a2ec78a5a2e11b9b380386e6d79fd0bc09a5d37c0a637bbc4d5b19e` |

Capture changes its saved crop to the authenticated Bitmap selection; the runtime image budget's algorithm is unchanged and its authority comment was updated. The saved commands own their crop and immutable image values, while Bitmap keeps a borrowed lease. Source/code review, saved CPU execution and browser pixels are separate evidence classes. Document integration did not rerun the checks.

At the historical CPU cutoff, this record contained no successor complete prepush; a fresh prepush was required before any push. Visible region-sequence browser validation was **UNRUN** at that cutoff. Prior texture collection and bounded B1 browser results retain their own case/source scope; neither proves an animated Bitmap sequence. No clock/player, decoder, skeleton, Native SDK, phone/performance, full A2 or complete migration is accepted. R008/V006 and V003 retain their wider obligations.
