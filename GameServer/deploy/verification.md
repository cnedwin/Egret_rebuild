# Local recovery verification

English | [简体中文](verification.zh-CN.md) · [Deployment](README.md)

On 2026-12-12, one arm64 Mac running macOS 27.2.1 hosted the EGS processes, clients and a healthy PostgreSQL 16.16 instance on loopback. The tests used Rust 1.100.0 debug builds and Node.js 26.7.0. The database clock controls a four-second lease. Each active owner attempts renewal once per second.

## 100 process crashes

All 100 runs recovered. The measured time from sending `SIGKILL` to observing the next correct answer and score was **4,196 ms at P95**, 4,219 ms at P99 and 4,239 ms at worst. The minimum was 3,106 ms. The P95 target in the [design](../docs/design.md) is ten seconds.

Each trial started three independent EGS processes and a new quiz room. Up to three trials ran concurrently. The owner was selected randomly by placing the first player connection on that node. After player one secured the buzz through a separate gateway, the test waited a random 0–999 ms and killed the owner. Nodes `a`, `b` and `c` were killed 36, 36 and 28 times respectively. The client retried through the third node with a 200 ms delay after each refusal. It checked the match ID, higher epoch, holder and original receipt before submitting a new answer. Timing includes these checks and the score update.

[Sample data](recovery.json) follows the test report order. Each row holds the owner, requested delay (`jitter`) and elapsed recovery time rounded up to milliseconds (`ms`). The nearest-rank calculation uses the sorted 95th, 99th and 100th values.

```sh
node --input-type=module <<'JS'
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const rows = JSON.parse(readFileSync('GameServer/deploy/recovery.json', 'utf8'));
assert.equal(rows.length, 100);
const times = rows.map(row => row.ms).sort((a, b) => a - b);
console.log({ p95: times[94], p99: times[98], max: times[99] });
JS
```

The timing run used a fixed intermediate binary and test script. It predates durable rejection receipts and the dribble regression. These SHA-256 digests identify that run and its published data. The final candidate needs a separate ordinary end-to-end run before commit. The figures above apply only to the measured build.

```text
egs              8e6dda1734afffdf8ef992dad11c1140384fb61a67b2e8db55a286bf241fd083
cluster.test.mjs ec61b8d330c62a2bef4703c203d5490fa302e7663248b8889ef391199053e39f
recovery.json    d6fbd78fcbe213d4bd7594ea0849cf4ff21f10c9bcead1f3d1fc38997233855d
```

## PostgreSQL checks

All seven [storage tests](../storage/tests.rs) passed against a real database.

| Case | Observation |
| --- | --- |
| Competing claims | One creator won. A new owner recovered the saved state and rejected writes from the previous epoch. |
| Concurrent final writes | Retrying after a lost receipt produced one result, one point and one pending outbox entry. |
| Expiry while blocked | A write that outlived its lease in the row lock queue failed. The same process had to obtain a higher epoch. |
| Corrupt state | A modified snapshot or a gap in the event log blocked recovery. |
| Settlement failure | A failed result insert rolled back the sequence number, snapshot and event. |
| Slow transaction | A second operation made progress within 500 ms while another session was held for 800 ms. |
| Lost backend | The node reconnected. A separate loop forced 100 lease expiries through SQL, checked event order and rejected stale writes. |

The SQL expiry loop is independent of the 100 real process kills. An early run passed five checks and failed the two connection tests. Sharing one session delayed independent work. Reusing a failed session could surface a closed connection on the following request. The adapter now allows up to four sessions per node and discards a session after an error.

## Process tests and repairs

The first four [process tests](../tests/cluster.test.mjs) passed on a subsequent debug build with SHA-256 `b4a950b4110f16212195a5403ad058c68551477b327895121a5eb871709da156`. After adding a two-version rollout, all five passed on build `e040eff0c3f43c9975fbb713b8f01f9aef1462b4dbd174065af9d602936630cf` (SHA-256).

- **Quiz.** Losing the gateway kept the owner epoch. Losing the owner preserved the buzz and its original receipt across takeover. An earlier binary returned `STALE_EPOCH` for a previously rejected buzz. Storing rejection receipts separately restored the original `BUZZ_TAKEN` response, including epoch and sequence. Changing the command while reusing its ID returned `COMMAND_CONFLICT`.
- **Database connection.** Cutting only the owner's TCP relay prevented a success acknowledgement. A different process resumed at the committed sequence. The old node could route to it after reconnection. The initial test incorrectly read the sequence from an error frame. It now saves the last view before disconnection.
- **Rollback.** A changed seed blocked reopening and export. Restoring the original settings reopened the same match. An early run lacked the export command. After its implementation, exported replays verified both games through completion.
- **Two-version rollout.** `egs new` and `egs build` produced two temporary packages with the same rules hash and different `game.json` targets, five points and three points. Two nodes loaded them with `--project`. Once the old owner exited and its lease expired, the canary could neither claim nor export the original room. Routing new rooms back to the first build restored the five-point target while the existing canary room kept its three-point target. The original room resumed at one point, returned the original answer receipt and progressed to two points. Export verified the original rules hash and full configuration. The test explicitly selected each admission node.
- **Dribble.** During 20 Hz simulation, the last checkpoint and first recovered view were both at tick 8 with the ball at (228, 500). Both players and the spectator saw victory at tick 48 and (868, 500). Neither the tick count nor horizontal progress regressed.

## Reproduce

Run from the repository root with `EGS_TEST_DATABASE_URL` set privately to a disposable PostgreSQL database on `127.0.0.1`. The last command generates a new randomized sample.

```sh
cargo build --locked --manifest-path GameServer/Cargo.toml --bin egs
cargo test --locked --manifest-path GameServer/Cargo.toml --bin egs cluster::tests -- --ignored
node --test GameServer/tests/cluster.test.mjs
EGS_RECOVERY_SAMPLES=100 node --test --test-name-pattern="measure recovery" GameServer/tests/cluster.test.mjs
```

Docker Compose 5.8.1 parsed the [configuration](compose.yaml) and rejected each of four missing secrets. A fresh PostgreSQL instance accepted [initialization](init.sql) with the restricted application role. The Dockerfile source subset built in release mode on macOS. Three native server processes using the runtime file subset passed the [gateway smoke test](../tests/compose.mjs). This machine had no Docker Engine. Container startup and remote CI require their own results. These checks cover a single host with a working database. PostgreSQL primary failover, machine outages and cross-region latency remain unmeasured.
