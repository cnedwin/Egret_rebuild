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

Docker Compose 5.8.1 parsed the [configuration](compose.yaml) and rejected each of four missing secrets. A fresh PostgreSQL instance accepted [initialization](init.sql) with the restricted application role. The Dockerfile source subset built in release mode on macOS. Three native server processes using the runtime file subset passed the [gateway smoke test](../tests/compose.mjs). This machine had no Docker Engine. Container startup and remote CI require their own results. These checks cover a single host with a working database. This run excluded primary failover, machine outages and cross-region latency. See the later [single-host PostgreSQL drill](postgres-failover.md).

## Combined faults on the two-game build

On 2026-12-12, the M3 tests used the two-game Rust host and rules from M1 commit `766fd0c7` with the test-only [room campaign](../src/cluster/campaign.rs) and [process tests](../tests/cluster.test.mjs). The third game had yet to be integrated. The host, clients, rule workers and PostgreSQL 16.16 shared one arm64 Mac running macOS 27.2.1, Rust 1.100.0 debug builds and Node.js 26.7.0. PostgreSQL used loopback with `fsync` and `synchronous_commit` on. The [test commands](README.md#cross-check-a-match-after-a-failure) separate controlled room failures from process crashes.

### 10,000 controlled room failures

Four test lanes ran one-point quizzes with seeds 42–10041 in 776.79 seconds. Each lane used real room commands, TypeScript workers and PostgreSQL. Both players queued the same buzz ID before dispatch. Each player went first in half of each fault group. The room denied spectator input, the losing buzz and the wrong player's answer.

- In 5,000 games the owner released its lease before writing the answer. It sent no success. The next owner resumed at sequence 3 and accepted a new answer after rejecting the stale one.
- In 5,000 games the answer committed before the test discarded the reply queue. The replacement restored sequence 4. A retry returned the original receipt.
- All old-owner write and refusal attempts failed. A temporary table keyed by room accepted the first simulated delivery and ignored the second. External consumers still need their own idempotency check.

The [read-only SQL summary](cluster-summary.sql) found 10,000 rooms at epoch 2 and sequence 4, 40,000 events, 30,000 successful commands and 20,000 stored refusals. Each player won 5,000 times. There were 10,000 matching one-point awards and 10,000 pending outbox rows. All 50,000 final views matched their seat and winner. Each player view carried its own last choice. All spectator views omitted that field and allowed no action. These runs controlled the handoff in one Rust process.

### Process and receipt checks

All seven process tests passed with `EGS_PG_AUDIT=1`. In the combined quiz, isolating the owner from PostgreSQL held the room at sequence 11. A relay then dropped 625 bytes of replies from the replacement's gateway. The test killed both gateway and owner after a spectator saw victory. The next owner returned the original answer receipt. Sequence 12, one point, 11 accepted commands and five persisted refusals matched the database.

The 20 Hz dribble checkpoint at sequence 12 and the first restored view both showed tick 8 and (228, 500). Independently replaying 35 later events reproduced the final state at tick 48 and (868, 500). The reader rejected four altered copies with a wrong seat, missing receipt, double award or shifted ball. The server saves a full snapshot on every commit. Lower snapshot frequencies and severe backlogs need separate checks.

In a separate [100-crash sample](recovery-m3.json) during the room campaign, all recoveries succeeded. Owners a, b and c were killed 38, 28 and 34 times. Recovery took **4,179 ms at P95**, 4,190 ms at P99 and at most 4,193 ms, with a minimum of 3,303 ms. The timing and nearest-rank method match the earlier sample. `attempt` counts connection attempts through the successful one. Each row excludes credentials, player commands and room IDs.

The following SHA-256 values identify the tested artifacts and exported data. These results cover that build on one machine with a healthy database. Newer builds and database failover need separate checks.

```text
egs                    d760bcd68b0e2e216e6bb17d910b932ae195bd44bdd776081607c194481d2223
cluster.test.mjs       834f93083e79894ef6b3a68fd4e4a20b52e2f66352935d221bf1d92cc159ef29
cluster-audit.mjs      0b326b1800a71d85141e11cfa7531c55b9ccff72f6891583dfbcb3ce54f687d4
room.rs                b829f5a9fef5e23c4ba5de0e3421a6148f8a44100d9156295036917f0a8e0105
campaign.rs            d1ed85c2b77db972133043296e84c5228fc305a6152709d92076d43c8d956a3b
egs (Rust test)        52a0fac271748a975fe80476613d7360c9fce8a0f8109dcf821e62e081fdb1cb
cluster-summary.sql    4408fc991442fa30c38caacc1bf4873394ebc8d5162c466c5a56563b3d6d5997
recovery-m3.json       9c89e161cbf0b426815098292af8124bf94413d28e5b529a13bfde5b8958abfb
```

## Retest with all three games

On 12 December 2026 the same Mac ran the campaign against the Rust host and rules from `6e457265` with the test module enabled and `model-http` compiled. No live model was configured. The four lanes completed 10,000 quizzes in 830.178 s. The SQL summary found 5,000 transfers before the final write, 5,000 lost replies after commit, 40,000 events, 30,000 accepted commands, 20,000 stored refusals and 50,000 consistent final views. Each room had one point, one result and one pending delivery. A pending row does not prove external payment.

The [initial process run](recovery-precheck.json) recovered all 100 owners. Its two SQL audit tests failed because the local database URL included a query string. A negative control then exposed an unchecked extra refusal. The final audit checks the entire refusal set. With a query-free loopback URL the seven process scenarios and the 100-crash run passed, 108 test results including the parent. In the [new sample](recovery-current.json), owners a, b and c were killed 35, 28 and 37 times. P95 was 4,189 ms, P99 was 4,228 ms and the maximum was 4,229 ms. Both runs overlapped the in-process campaign.

Eleven successes and five durable refusals matched the quiz log and receipts. After withholding the final reply, the committed and restored sequence stayed at 12. Dribble resumed at tick 8 with the ball at (228, 500). Replaying 25 later events from the captured checkpoint matched the three views and the final tick 48 at (868, 500). Event counts depend on how many ticks are coalesced. See the independent [database promotion](postgres-failover.md) for the limits of the failover exercise.

SHA-256 values for the measured debug executable, campaign, corrected audit and final samples follow.

~~~text
3678b0bab539b8e8a31904f82f047a353b3b94fc02a7448fa10e4106c786c95c  egs
80a7f6e4a582bead269ed8bbb094e25990e8b8ec42d69b036c18eba85664d92e  src/cluster/campaign.rs
3b910553549c5eb609d6e0dacf42a89a9fa638dad35f7be643b149b0df3bc434  tests/cluster.test.mjs
ea9dad1e09ef4c6cce0a92100ead4ce91ff1a9d1c2b31e4017d7b24dcab2d770  deploy/cluster-audit.mjs
0c022d856a732594f10c118fd425ec32254e18488cbc3e20eff261e9e451059f  deploy/recovery-current.json
~~~
