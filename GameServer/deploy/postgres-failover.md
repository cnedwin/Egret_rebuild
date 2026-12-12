# PostgreSQL failover on one host

English | [简体中文](postgres-failover.zh-CN.md) · [Deployment](README.md) · [Process recovery](verification.md)

The [opt-in drill](postgres-failover.mjs) keeps one EGS process alive while a physical PostgreSQL standby takes over. One quiz has already recorded its award. In the other, player 1 holds the buzzer at four points. This checks whether an old result survives a database switch and whether the next winning command commits on the new primary.

## Reproduce the drill

Use a non-root POSIX account, Node.js 26.7.0, Rust 1.100.0 and a PostgreSQL 16 installation with `pg_config` on `PATH`, plus `initdb`, `postgres`, `pg_basebackup`, `pg_ctl` and `psql`. From the checkout root, select the local PostgreSQL bin directory and build the locked debug server.

```sh
export EGS_PG_BIN="$(pg_config --bindir)"
export CARGO_TARGET_DIR="$PWD/work/cargo-target"
cargo build --locked --manifest-path GameServer/Cargo.toml
EGS_BIN="$CARGO_TARGET_DIR/debug/egs" node GameServer/deploy/postgres-failover.mjs
```

The tool creates both data directories in private temporary storage. It uses random loopback ports, SCRAM authentication and a separate EGS database role. It ignores existing database URLs. Set `EGS_PG_SKIP_PORT` to exclude a specific listening port. Keep the exit status and summary. The tool discards credentials and cluster files on normal shutdown. If it cannot verify process exit it retains the private directory for inspection.

## What the drill verifies

1. Start a primary with `synchronous_standby_names=*` and use `pg_basebackup -R` to create a streaming standby. EGS sets `synchronous_commit=on`. Confirm that the replication connection is synchronous.
2. Play through four WebSocket sessions. After the last acknowledgement, sample the primary's flushed WAL position. Wait for the standby to replay through that position. Compare the two servers' room snapshots, event logs, winners, results and outbox counts.
3. Request a fast primary shutdown. Wait for the old sockets to close, promote the standby and verify that it has left recovery. Read the same records directly on the promoted server. After both old room leases expire, redirect the local TCP relay to that server.
4. Rejoin both rooms with the original tickets. Check both seat views, match identities and increased epochs. Resend all 21 accepted commands and compare each reply with its original receipt. Verify the EGS connection in `pg_stat_activity` and check that retries left the durable records unchanged.
5. Answer the outstanding question and retry the identical command. Verify the new event under the new epoch, the original log prefix and one result and outbox entry per room.

## Local result

The server and client test helpers came from `6e45726504a0b1f30a701a82cb83495aed39c810`. The drill ran on macOS 27.2.1 arm64 with PostgreSQL 16.16, Node.js 26.7.0 and Rust 1.100.0. In one verified run the standby replayed through `0/305CF78`. Both rooms moved from epoch 1 to 2. All 21 receipts matched.

| Room | Sequence before → after | Winner | Award points | Outbox rows |
| --- | --- | --- | --- | --- |
| Completed | 12 → 12 | p1 | 1 | 1 |
| Match point | 11 → 12 | p1 | 1 | 1 |

A separate interruption check sent `SIGTERM` to the drill runner during EGS startup with both database processes running. It exited with status 1 as expected. Process and directory checks after the interruption and the successful rerun found no remaining EGS service, PostgreSQL servers or new temporary cluster directory.

This controlled promotion uses a single host and an explicit routing change. It measures neither automatic failure detection nor cross-host recovery time. The promoted server handles the final write without a second standby. An outbox entry establishes a pending delivery only. External payment, split-brain prevention and rejoining the former primary need separate checks. See the [process and network drills](verification.md) for their own samples.
