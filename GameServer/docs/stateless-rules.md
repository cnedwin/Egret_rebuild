# Sharing custom rule processes on a standalone server

This guide covers standalone hosts. For four-seat tables with PostgreSQL and Fleet, follow the [dedicated mesh procedure](../deploy/README.md). The wire ID differs from the business ID.

[简体中文](stateless-rules.zh-CN.md)

Use this option when memory is constrained and an operator has reviewed the rules. Rust still owns room state. Creating a fresh JS context and module graph per call saves processes at the cost of more work per command. Keep a private process per room for rules that depend on persistent module state, require other Node APIs or have an uncertain trust level.

## Approval and rollback

1. Review the current `worker.mjs` and the complete ruleset in a controlled environment. Approve only trusted, synchronous, deterministic pure functions. State must come from the request and leave in the result. Forbid retained player data, background tasks, external I/O and cross-room caches. Audit each seat projection separately for disclosures to opponents and spectators.
2. Run `egs --project GAME inspect` and record the reviewed `rulesHash`. For a verified deployment, the same field is in `manifest.json`. It covers paths and bytes of `worker.mjs` and all `.ts` files under `rules/` outside `tests/` directories, even unused modules. Copy all 64 lowercase hex digits. A single-file digest, `sourceId` or the `buildHash` from `/healthz` will fail. Review the configuration and runtime separately.
3. Store the approved digest independently of the live directory. Never automatically approve whatever hash is present on startup. Configure distinct `EGS_SECRET` and `EGS_ADMIN_KEY` as usual. Here `APPROVED_RULES_HASH` is an example operator-managed PowerShell environment variable.

```powershell
egs --project GAME serve --rule-workers 4 --stateless-rules-sha256 $env:APPROVED_RULES_HASH
```

| Startup conditions | Outcome |
| --- | --- |
| Custom rules without a pin, even with a valid worker count | Private per room, `ruleWorkers=0` |
| Custom rules with the exact pin, current official worker and explicit count 1–64 | Standalone `serve` only, up to N children created on demand |
| Pin supplied with missing or invalid count, mismatched hash, modified or old worker | Startup fails before listening |
| Pin supplied with `dev`, `--discover`, `--peer`, or `EGS_DATABASE_URL` set | Startup fails |

Automatic pooling for current and legacy stock projects is unchanged. Explicit approval always requires the current official worker. Current stock with valid approval still uses its original pool. Simulations and replay stay private. To revert a custom project, remove the pin and restart, optionally specifying `--rule-workers 0`. Plan a maintenance window because standalone in-memory rooms do not survive restart.

## Execution and monitoring

- Use Node.js 26.7.0. Only static sources, pre-evaluation compilation data and process resources are shared. This mode disables the V8 compilation cache that retained old contexts during testing. It uses experimental VM modules. Contexts isolate accidental state reuse. They cannot secure hostile code or enforce the contents of seat projections.
- Supported rules use erasable TypeScript, relative static imports ending in `.ts` inside the snapshot, and `import { inflateRawSync } from 'node:zlib'`. The supported byte path is `inflateRawSync(Buffer.from(data, 'base64')).toString('utf8')`, with a 16 MiB output cap per inflation. The optional `maxOutputLength` may narrow that cap. `Buffer.byteLength` handles UTF-8 strings and byte views. A direct loopback child may use `EGS_MANAGED_CHILD=1` for stdin shutdown. Other Node built-ins, dynamic imports, the full Buffer API and async rules are unsupported. Use the supplied clock and seed. `Date` and `Math.random` are disabled.
- Existing child permissions, 64 MiB V8 old-space budget and 256 KiB request/response limits apply. Each permit owns both pipes of one child. Execution has 2 seconds within a 3-second total including queue time. In-flight cancellation, deadline, exception, broken pipe or invalid JSON discards the child without retry. Cancellation in the queue leaves active pipes untouched.
- An ordinary player command that throws receives `RULES_FAILED`. An identical retry receives the same receipt and a later call can start a fresh child. Execution timeout suspends the affected room. Other rooms can proceed. Standalone rooms have no durable recovery guarantee.
- Check `ruleWorkers` on `/healthz`. Inspect `rulesBusy`, `rulesQueued`, `ruleCalls`, `ruleFailures` and `ruleLatencyUs` on the authenticated `/v1/admin/capacity` endpoint. A fault sentinel completes a pipe exchange successfully, so `ruleFailures` does not count every rule exception.

## Same-host results for 64 rooms

2026-12-20, Windows x64, Core Ultra 9 275HX, Node 26.7.0, Rust release build. Three sequential pairs, private first in each pair. Both modes used identical custom rules, 64 independent rooms, two players and one spectator per room, and 192 live WebSockets. Each room ran 4 warm-up commands and 64 timed commands. Players alternated seats and reused command IDs across rooms. Each round waited for all receipts and views and checked room, match, accumulated state and per-seat privacy. Timing includes local client validation and excludes startup, input compression and memory sampling. The command-driven phase had no ticking, bots or database.

| Median of three runs | Private per room | Four shared workers |
| --- | ---: | ---: |
| Observed Node children | 64 | 4 |
| Warm private bytes (MiB) | 2046.1 | 195.2 |
| End private bytes (MiB) | 2131.7 | 230.2 |
| End working set (MiB) | 4695.5 | 399.0 |
| Accepted commands/s | 9849.2 | 5590.6 |
| Timed commands / failed exchanges per run | 4096 / 0 | 4096 / 0 |

End private bytes fell **89.2%** and throughput fell **43.2%**. Individual rates were 9719.6, 9849.2 and 10497.3 commands/s privately and 5590.6, 5508.9 and 5635.4 pooled. Memory sums cover this EGS server and its direct Node children only. Working sets may double-count shared pages. These samples do not measure peaks. This short synthetic workload cannot predict production capacity or long-term stability.

## Reproduction

Run in the directory containing `GameServer/` with the Windows toolchain available. The existing export test also needs the adjacent Wing browser asset and repository notices. The standalone behavior and benchmark scripts run without those resources.

```powershell
$env:CARGO_TARGET_DIR = Join-Path (Get-Location) 'target'
$env:EGS_BIN = Join-Path $env:CARGO_TARGET_DIR 'release/egs.exe'
cargo test --offline --locked --manifest-path GameServer/Cargo.toml
cargo build --release --offline --locked --manifest-path GameServer/Cargo.toml
node --test GameServer/tests/stateless.test.mjs
1..3 | ForEach-Object { node GameServer/tests/stateless-bench.mjs }
```

The behavior test deliberately triggers `Room probe-1 suspended: Rule deadline`. The separate 64-room benchmark injects no faults. Windows memory sampling requires PowerShell and CIM.
