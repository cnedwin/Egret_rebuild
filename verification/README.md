# Verification evidence

[简体中文](README.zh-CN.md)

This directory holds the machine evidence written today: the JSON records, screenshots and receipts of checks that people and agents run and record once. Reading documents that explain the evidence live in [knowledge-base/en](../knowledge-base/en/README.md) and [knowledge-base/Cns](../knowledge-base/Cns/README.md).

| Where | What |
|---|---|
| `devices/` | Runs on real phones, browsers and desktop hardware: iPhone, Android, Fold7, macOS Safari, Windows and laptop GPUs. |
| `releases/` | Publication and release audits, export manifests and the history of earlier versions, including a sealed source snapshot. |
| the other files and folders | Feature verification records, such as headless, paragraph, Spine content and atlas pages. |
| `relocations.json` | Each file moved here from `docs/` or reorganized within this directory, with its earlier path and identity. |

Evidence keeps its bytes. Once a record is written, a later run writes a new record instead of editing the old one. A path recorded inside an older record may name a place a file has since left; `relocations.json` gives its new place.

**What goes elsewhere**
- `knowledge-base/evidence/` is the sealed archive of the earlier evidence. The repository's metadata check refuses new or changed files there.
- Results that a component's own script rewrites on every run stay beside the component, for example `runtime-sdk/measurements/` and the `verification-summary.json` files of the examples.
- The top-level `docs/` directory is retired, and the repository hygiene check refuses a file there.
