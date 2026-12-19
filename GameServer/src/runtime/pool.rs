// SPDX-License-Identifier: Apache-2.0
//! Share only pure, reviewed rules. The authoritative state travels with each
//! request. One permit owns both directions of one child pipe until completion.
use super::{LIMIT, Rules};
use anyhow::{Context, Result, ensure};
use serde_json::Value;
use std::{path::Path, process::Stdio, sync::Arc};
use tempfile::TempDir;
use tokio::{
    io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader},
    process::{Child, ChildStdout, Command},
    sync::{Mutex, Semaphore},
    time::{Duration, timeout},
};

// Rules::load hashes all ordered paths and their original bytes, including
// worker.mjs. Review changes for cross-room state before updating a pin.
// Reviewed for the rules fault answer: a process whose rules threw is retired.
const STOCK: &str = "4bf4e9bf621f1a207f7d362bcda5427603cef1abd069d13f23a58c1f70f76f3f";
// The same rules beside the worker.mjs that projects created with EGS 0.4.3
// or earlier carry, pooled as in 0.4. When rules throw, that worker ends its
// process without answering; the pool drops it, and the room is suspended for
// recovery as in 0.4 instead of refusing the command with RULES_FAILED.
const STOCK_04: &str = "6f9f6591678cf5875a8fba34e68704eab049a0fc42f3f5ba473324bd5ea91a3a";

impl Rules {
    /// Only a running server opts into pooling. Simulations and replay each
    /// start a private process even when using the built-in source snapshot.
    pub fn configure_workers(&mut self, count: Option<usize>) -> Result<usize> {
        let count = count.unwrap_or_else(|| {
            std::thread::available_parallelism()
                .map_or(1, usize::from)
                .min(4)
        });
        ensure!(count <= 64, "Expected 0 to 64 rule workers");
        if count == 0 || (self.hash != STOCK && self.hash != STOCK_04) {
            self.pool = None;
            return Ok(0);
        }
        self.pool = Some(Arc::new(Pool::new(self.dir.clone(), count)));
        Ok(count)
    }

    pub fn load_sample(&self) -> Load {
        *self.load.0.lock().unwrap()
    }

    pub fn spawn(&self) -> Result<Worker> {
        if let Some(pool) = &self.pool {
            return Ok(Worker(pool.clone(), self.load.clone()));
        }
        // This executor belongs to exactly one caller. A custom module can
        // never be reached from the server pool or from another room.
        let mut private = Pool::new(self.dir.clone(), 1);
        private
            .idle
            .get_mut()
            .push(Process::spawn(self.directory())?);
        Ok(Worker(Arc::new(private), self.load.clone()))
    }
}

pub(super) struct Pool {
    idle: Mutex<Vec<Process>>,
    slots: Semaphore,
    dir: Arc<TempDir>,
}

impl Pool {
    fn new(dir: Arc<TempDir>, count: usize) -> Self {
        Self {
            idle: Mutex::new(Vec::with_capacity(count)),
            slots: Semaphore::new(count),
            dir,
        }
    }
}

// Aggregate across both private workers and shared slots owned by this ruleset.
// The timer includes waiting for a slot. Cancellation is a failed exchange.
#[derive(Default, Clone, Copy)]
pub struct Load {
    pub queued: u64,
    pub busy: u64,
    pub calls: u64,
    pub failures: u64,
    pub total_us: u64,
    pub max_us: u64,
}

#[derive(Default)]
pub(super) struct Meter(std::sync::Mutex<Load>);

struct Exchange<'a> {
    load: &'a Meter,
    start: std::time::Instant,
    executing: bool,
    success: bool,
}

impl Meter {
    fn queued(&self) -> Exchange<'_> {
        self.0.lock().unwrap().queued += 1;
        Exchange {
            load: self,
            start: std::time::Instant::now(),
            executing: false,
            success: false,
        }
    }
}

impl Exchange<'_> {
    fn acquired(&mut self) {
        let mut load = self.load.0.lock().unwrap();
        load.queued -= 1;
        load.busy += 1;
        self.executing = true;
    }
}

impl Drop for Exchange<'_> {
    fn drop(&mut self) {
        let us = self.start.elapsed().as_micros() as u64;
        let mut load = self.load.0.lock().unwrap();
        if self.executing {
            load.busy -= 1;
        } else {
            load.queued -= 1;
        }
        load.calls += 1;
        load.failures += u64::from(!self.success);
        load.total_us = load.total_us.saturating_add(us);
        load.max_us = load.max_us.max(us);
    }
}

pub struct Worker(Arc<Pool>, Arc<Meter>);

impl Worker {
    pub(super) async fn exchange(&mut self, request: Value) -> Result<Value> {
        let mut bytes = serde_json::to_vec(&request)?;
        ensure!(bytes.len() <= LIMIT, "Request limit");
        bytes.push(b'\n');
        // Keep the original execution deadline. A queued room gets time to
        // replace a stalled child, subject to the overall limit in step().
        let mut call = self.1.queued();
        let _permit = self.0.slots.acquire().await?;
        call.acquired();
        let result = timeout(Duration::from_secs(2), self.0.run(bytes))
            .await
            .context("Rule deadline")?;
        call.success = result.is_ok();
        result
    }
}

impl Pool {
    async fn run(&self, bytes: Vec<u8>) -> Result<Value> {
        // Never hold the idle-list lock across process creation or pipe I/O.
        let mut process = loop {
            let candidate = self.idle.lock().await.pop();
            let Some(mut candidate) = candidate else {
                break Process::spawn(self.dir.path())?;
            };
            if candidate.child.try_wait()?.is_none() {
                break candidate;
            }
        };
        // Cancellation, timeout, malformed JSON or EOF drops the owned child
        // with kill_on_drop before releasing the slot. Never replay an input.
        let result = process.request(bytes).await?;
        // A process whose rules threw may hold partial module state. Retire it
        // instead of handing it to the next input.
        if !super::faulted(&result) {
            self.idle.lock().await.push(process);
        }
        Ok(result)
    }
}

struct Process {
    child: Child,
    output: BufReader<ChildStdout>,
}

impl Process {
    fn spawn(dir: &Path) -> Result<Self> {
        let mut command = Command::new("node");
        command.env_clear();
        for key in ["PATH", "SystemRoot", "WINDIR"] {
            if let Some(value) = std::env::var_os(key) {
                command.env(key, value);
            }
        }
        let mut child = command
            .current_dir(dir)
            .args([
                "--permission",
                "--max-old-space-size=64",
                "--disallow-code-generation-from-strings",
            ])
            // Node resolves this against the child's private rules directory.
            // Windows verbatim paths from canonicalize() fail Node's permission check.
            .arg("--allow-fs-read=.")
            .arg("worker.mjs")
            .kill_on_drop(true)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .context("Node.js 26.7.0 is required for TypeScript rules")?;
        let output = BufReader::new(child.stdout.take().unwrap());
        Ok(Self { child, output })
    }

    async fn request(&mut self, mut bytes: Vec<u8>) -> Result<Value> {
        self.child
            .stdin
            .as_mut()
            .context("Worker closed")?
            .write_all(&bytes)
            .await?;
        bytes.clear();
        (&mut self.output)
            .take(LIMIT as u64)
            .read_until(b'\n', &mut bytes)
            .await?;
        ensure!(
            bytes.last() == Some(&b'\n'),
            "Rules closed or exceeded output limit"
        );
        Ok(serde_json::from_slice(&bytes)?)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::runtime::{Input, Settings};
    use serde_json::json;

    fn stock() -> Result<Rules> {
        Rules::load(Path::new(env!("CARGO_MANIFEST_DIR")))
    }

    #[tokio::test]
    async fn worker_can_import_its_rules_but_cannot_read_siblings() -> Result<()> {
        let root = tempfile::tempdir()?;
        let dir = root.path().join("rules worker");
        std::fs::create_dir(&dir)?;
        std::fs::write(root.path().join("private.txt"), "outside")?;
        std::fs::write(dir.join("rule.ts"), "export const value: number = 7;")?;
        std::fs::write(
            dir.join("worker.mjs"),
            r#"
            import { value } from './rule.ts';
            import { readFileSync } from 'node:fs';
            process.stdin.once('data', () => {
                try {
                    readFileSync('../private.txt');
                    console.log('null');
                } catch (error) {
                    console.log(JSON.stringify([value, error.code]));
                }
            });
        "#,
        )?;
        let reply = Process::spawn(&dir)?.request(b"{}".to_vec()).await?;
        ensure!(
            reply == json!([7, "ERR_ACCESS_DENIED"]),
            "Unexpected rule read scope"
        );
        Ok(())
    }

    #[tokio::test]
    async fn only_servers_running_the_reviewed_bytes_share_an_executor() -> Result<()> {
        let mut rules = stock()?;
        ensure!(
            rules.hash == STOCK,
            "Review the complete built-in rules before updating STOCK"
        );
        ensure!(rules.pool.is_none());
        ensure!(rules.configure_workers(Some(65)).is_err());
        ensure!(rules.configure_workers(Some(1))? == 1);
        let mut one = rules.spawn()?;
        let mut two = rules.spawn()?;
        ensure!(Arc::ptr_eq(&one.0, &two.0));
        ensure!(one.0.idle.lock().await.is_empty());
        let mut other = stock()?;
        other.configure_workers(None)?;
        ensure!(!Arc::ptr_eq(&one.0, &other.spawn()?.0));
        let init = Input::new("system", "init", json!({}));
        let settings = Settings::new("dribble", 42, json!({}), &rules)?;
        let frame = one.step(&settings, None, &init, 1, 0).await?;
        let first = one.0.idle.lock().await[0].child.id().unwrap();
        ensure!(two.step(&settings, None, &init, 1, 0).await? == frame);
        {
            let mut idle = two.0.idle.lock().await;
            ensure!(idle.len() == 1 && idle[0].child.id() == Some(first));
            idle[0].child.kill().await?;
        }
        ensure!(one.step(&settings, None, &init, 1, 0).await? == frame);
        ensure!(one.0.idle.lock().await[0].child.id() != Some(first));
        Ok(())
    }

    // Only the unit fixture constructs a pool around a synthetic worker.
    // The product accepts the pinned complete rule set exclusively.
    fn fixture() -> Result<Rules> {
        let root = tempfile::tempdir()?;
        std::fs::create_dir(root.path().join("rules"))?;
        std::fs::write(root.path().join("rules/index.ts"), "export {};\n")?;
        std::fs::write(
            root.path().join("worker.mjs"),
            r#"import { createInterface } from 'node:readline';
let count = 0;
for await (const line of createInterface({input: process.stdin})) {
  const { tag, input } = JSON.parse(line);
  if (input?.type === 'check') { console.log('{"error":"INVALID_STATE"}'); continue; }
  if (tag === 'exit') process.exit(1);
  if (tag === 'fault') { console.log('{"fault":true}'); continue; }
  if (tag === 'invalid') { console.log('!'); continue; }
  if (tag === 'slow' || input?.type === 'slow') await new Promise(r => setTimeout(r, 3000));
  console.log(JSON.stringify({ tag, count: ++count }));
}
"#,
        )?;
        Rules::load(root.path())
    }

    #[tokio::test]
    async fn a_process_whose_rules_threw_never_answers_again() -> Result<()> {
        let rules = fixture()?;
        let mut one = rules.spawn()?;
        ensure!(one.exchange(json!({})).await?["count"] == 1);
        ensure!(crate::runtime::faulted(
            &one.exchange(json!({"tag":"fault"})).await?
        ));
        // A fresh process answers the next input with fresh module state.
        ensure!(one.exchange(json!({})).await?["count"] == 1);
        Ok(())
    }

    #[tokio::test]
    async fn custom_rule_modules_keep_their_state_private() -> Result<()> {
        let mut rules = fixture()?;
        ensure!(rules.configure_workers(None)? == 0);
        ensure!(rules.configure_workers(Some(4))? == 0);
        let mut one = rules.spawn()?;
        let mut two = rules.spawn()?;
        ensure!(one.exchange(json!({})).await?["count"] == 1);
        ensure!(one.exchange(json!({})).await?["count"] == 2);
        ensure!(two.exchange(json!({})).await?["count"] == 1);
        Ok(())
    }

    #[tokio::test]
    async fn a_busy_worker_neither_blocks_other_slots_nor_exceeds_capacity() -> Result<()> {
        let mut rules = fixture()?;
        let pool = Arc::new(Pool::new(rules.dir.clone(), 2));
        rules.pool = Some(pool.clone());
        let mut one = rules.spawn()?;
        let mut two = rules.spawn()?;
        let mut three = rules.spawn()?;
        let mut slow = Box::pin(one.exchange(json!({"tag":"slow"})));
        tokio::select! {
            biased;
            _ = &mut slow => anyhow::bail!("Slow request should be pending"),
            _ = tokio::task::yield_now() => {}
        }
        ensure!(pool.slots.available_permits() == 1);
        ensure!(rules.load_sample().busy == 1);
        let check = json!({"tag":"check"});
        ensure!(timeout(Duration::from_secs(2), two.exchange(check.clone())).await??["count"] == 1);
        let held = pool.slots.try_acquire()?;
        ensure!(
            timeout(Duration::from_millis(50), three.exchange(check.clone()))
                .await
                .is_err()
        );
        drop(held);
        ensure!(three.exchange(check).await? == json!({"tag":"check","count":2}));
        drop(slow);
        ensure!(pool.slots.available_permits() == 2);
        let load = rules.load_sample();
        ensure!(load.busy == 0 && load.queued == 0 && load.failures == 2 && load.calls == 4);
        ensure!(pool.idle.lock().await.len() == 1);
        Ok(())
    }

    #[tokio::test]
    async fn a_failed_or_cancelled_exchange_never_returns_its_pipe() -> Result<()> {
        let mut rules = fixture()?;
        rules.pool = Some(Arc::new(Pool::new(rules.dir.clone(), 1)));
        let mut one = rules.spawn()?;
        let mut two = rules.spawn()?;
        let check = json!({"tag":"check"});
        let expected = json!({"tag":"check","count":1});
        ensure!(one.exchange(check.clone()).await? == expected);
        for tag in ["exit", "invalid"] {
            ensure!(one.exchange(json!({"tag":tag})).await.is_err());
            ensure!(two.exchange(check.clone()).await? == expected);
        }
        // The child is warm. Drop the in-flight request before it can respond.
        let lost = timeout(
            Duration::from_millis(50),
            one.exchange(json!({"tag":"slow"})),
        )
        .await;
        ensure!(lost.is_err());
        ensure!(two.exchange(check.clone()).await? == expected);
        let settings = Settings::new("buzzer", 42, json!({}), &rules)?;
        let slow = Input::new("system", "slow", json!({}));
        let queued = Input::new("system", "check", json!({}));
        let (lost, next) = tokio::join!(biased;
            one.step(&settings, None, &slow, 1, 0),
            two.step(&settings, None, &queued, 1, 0),
        );
        ensure!(lost.unwrap_err().to_string() == "Rule deadline");
        ensure!(next? == Err("INVALID_STATE".to_owned()));
        ensure!(two.exchange(check).await? == expected);
        Ok(())
    }

    // The worker.mjs that projects created with EGS 0.4.3 or earlier carry.
    const WORKER_04: &str = r#"// SPDX-License-Identifier: Apache-2.0
// A fresh worker owns a single room. The host alone advances time and commits state.
import { createInterface } from 'node:readline';
import { once } from 'node:events';

const forbid = () => { throw new Error('Use the game clock and seed supplied by the host'); };
Object.defineProperty(Math, 'random', { value: forbid, writable: false, configurable: false });
Object.defineProperty(globalThis, 'Date', { get: forbid, configurable: false });
const { evaluate } = await import('./rules/index.ts');
const input = createInterface({ input: process.stdin, crlfDelay: Infinity });
for await (const line of input) {
  const request = JSON.parse(line);
  const result = evaluate(request);
  if (!process.stdout.write(JSON.stringify(result) + '\n')) await once(process.stdout, 'drain');
}
"#;

    // The built-in rules beside that worker.
    fn previous() -> Result<Rules> {
        let current = stock()?;
        std::fs::write(current.directory().join("worker.mjs"), WORKER_04)?;
        Rules::load(current.directory())
    }

    #[tokio::test]
    async fn built_in_rules_beside_the_04_worker_still_share_an_executor() -> Result<()> {
        let mut rules = previous()?;
        ensure!(
            rules.hash == STOCK_04,
            "Expected the 0.4 worker byte for byte"
        );
        ensure!(
            rules.configure_workers(Some(2))? == 2,
            "The built-in rules lost the pool"
        );
        let mut one = rules.spawn()?;
        let mut two = rules.spawn()?;
        ensure!(Arc::ptr_eq(&one.0, &two.0));
        let init = Input::new("system", "init", json!({}));
        let settings = Settings::new("dribble", 42, json!({}), &rules)?;
        let frame = one.step(&settings, None, &init, 1, 0).await?;
        ensure!(frame.is_ok() && two.step(&settings, None, &init, 1, 0).await? == frame);
        // Both inputs went through one process, which is idle again.
        ensure!(one.0.idle.lock().await.len() == 1);
        Ok(())
    }

    #[tokio::test]
    async fn a_04_worker_ends_its_process_when_rules_throw() -> Result<()> {
        let root = tempfile::tempdir()?;
        std::fs::create_dir(root.path().join("rules"))?;
        std::fs::write(
            root.path().join("rules/index.ts"),
            r"let count = 0;
export function evaluate(request: { tag?: string }) {
  if (request.tag === 'fault') throw new Error('Rules fault');
  return { count: ++count };
}
",
        )?;
        std::fs::write(root.path().join("worker.mjs"), WORKER_04)?;
        let mut rules = Rules::load(root.path())?;
        rules.pool = Some(Arc::new(Pool::new(rules.dir.clone(), 1)));
        let mut one = rules.spawn()?;
        ensure!(one.exchange(json!({})).await?["count"] == 1);
        ensure!(one.exchange(json!({})).await?["count"] == 2);
        // The process ends without an answer, and the pool drops it.
        let error = one.exchange(json!({"tag":"fault"})).await.unwrap_err();
        ensure!(error.to_string() == "Rules closed or exceeded output limit");
        ensure!(one.0.idle.lock().await.is_empty());
        // A fresh process answers the next input with fresh module state.
        ensure!(one.exchange(json!({})).await?["count"] == 1);
        Ok(())
    }
}
