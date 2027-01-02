// SPDX-License-Identifier: Apache-2.0
//! One writer per opted-in desktop save store. Only the writer touches
//! the transaction. The game thread never waits for space or for a reply.
use egret_runtime_native::DesktopSaveStore;
use std::path::PathBuf;
use std::sync::mpsc::{self, Receiver, SyncSender, TryRecvError};
use std::thread::{self, JoinHandle};
use std::time::Instant;

pub const MAX_PENDING: usize = 8;
pub const MAX_BYTES: usize = 8 * 1024 * 1024;
const LIMIT: usize = 1024 * 1024;

pub struct Job {
    pub key: String,
    pub value: String,
    pub expected: String,
}

impl Job {
    fn size(&self) -> usize {
        self.key.len() + self.value.len() + self.expected.len()
    }

    fn checked(&self) -> Option<Vec<(String, Option<String>)>> {
        use crate::json::Value;
        let Value::Array(rows) = crate::json::parse(&self.expected).ok()? else { return None };
        if rows.is_empty() || rows.len() > 8 { return None; }
        let mut out = Vec::new();
        for row in rows {
            let Value::Array(mut pair) = row else { return None };
            if pair.len() != 2 { return None; }
            let value = match pair.pop()? {
                Value::String(s) if s.len() <= LIMIT => Some(s),
                Value::Null => None,
                _ => return None,
            };
            let Value::String(key) = pair.pop()? else { return None };
            if !(1..=256).contains(&key.encode_utf16().count()) || out.iter().any(|(k, _)| k == &key) {
                return None;
            }
            out.push((key, value));
        }
        out.iter().any(|(k, _)| k == &self.key).then_some(out)
    }

    fn run(&self, store: Option<&DesktopSaveStore>, deadline: Instant) -> &'static str {
        let Some(expected) = self.checked() else { return "invalid" };
        let Some(store) = store else { return "failed" };
        match store.commit_checked_until(&self.key, &self.value, &expected, Some(deadline)) {
            Ok(true) => "saved",
            Ok(false) => "conflict",
            Err(_) => "failed",
        }
    }
}

struct Pending {
    id: u32,
    size: usize,
    began: Instant,
}

struct Done {
    status: &'static str,
    work_ms: f64,
}

pub struct Writer {
    send: Option<SyncSender<(Job, Instant)>>,
    replies: Receiver<Done>,
    handle: Option<JoinHandle<()>>,
    pending: std::collections::VecDeque<Pending>,
    bytes: usize,
    serial: u32,
    saved: u64,
    rejected: u64,
    max_work_ms: f64,
    max_reply_ms: f64,
    drain_ms: f64,
}

impl Writer {
    pub fn open(root: PathBuf) -> std::io::Result<Self> {
        let (send, jobs) = mpsc::sync_channel::<(Job, Instant)>(MAX_PENDING);
        let (tx, replies) = mpsc::channel();
        let handle = thread::Builder::new().name("egret-save".into()).spawn(move || {
            let mut store = None;
            while let Ok((job, deadline)) = jobs.recv() {
                let start = Instant::now();
                if store.is_none() { store = DesktopSaveStore::open_until(&root, Some(deadline)).ok(); }
                let status = job.run(store.as_ref(), deadline);
                let _ = tx.send(Done { status, work_ms: crate::ms(start.elapsed()) });
            }
        })?;
        Ok(Self {
            send: Some(send), replies, handle: Some(handle), pending: Default::default(),
            bytes: 0, serial: 0, saved: 0, rejected: 0, max_work_ms: 0.0, max_reply_ms: 0.0, drain_ms: 0.0,
        })
    }

    pub fn push(&mut self, job: Job) -> Result<u32, &'static str> {
        // A queued request gets no fresh lock timeout on dequeue or close.
        self.push_before(job, Instant::now() + crate::control::CLOSE_LIMIT)
    }

    fn push_before(&mut self, job: Job, deadline: Instant) -> Result<u32, &'static str> {
        let size = job.size();
        if job.value.len() > LIMIT || !(1..=256).contains(&job.key.encode_utf16().count()) || size > MAX_BYTES {
            return Err("invalid");
        }
        let send = self.send.as_ref().ok_or("failed")?;
        if self.pending.len() >= MAX_PENDING || self.bytes + size > MAX_BYTES {
            return Err("busy");
        }
        let began = Instant::now();
        send.try_send((job, deadline)).map_err(|_| "failed")?;
        self.serial = self.serial.wrapping_add(1).max(1);
        self.pending.push_back(Pending { id: self.serial, size, began });
        self.bytes += size;
        Ok(self.serial)
    }

    pub fn pop(&mut self) -> Option<(u32, &'static str)> {
        self.pending.front()?;
        let reply = match self.replies.try_recv() {
            Ok(done) => done,
            Err(TryRecvError::Empty) => return None,
            Err(TryRecvError::Disconnected) => Done { status: "failed", work_ms: 0.0 },
        };
        let item = self.pending.pop_front()?;
        self.bytes -= item.size;
        self.max_work_ms = self.max_work_ms.max(reply.work_ms);
        self.max_reply_ms = self.max_reply_ms.max(crate::ms(item.began.elapsed()));
        if reply.status == "saved" { self.saved += 1; } else { self.rejected += 1; }
        Some((item.id, reply.status))
    }

    pub fn pending(&self) -> bool { !self.pending.is_empty() }

    pub fn finish(&mut self) {
        let start = Instant::now();
        drop(self.send.take());
        if let Some(handle) = self.handle.take() {
            let _ = handle.join();
            self.drain_ms = crate::ms(start.elapsed());
        }
    }

    pub fn json(&self) -> String {
        format!(r#","saveCommits":{{"saved":{},"unsuccessful":{},"pending":{},"maxWorkMs":{:.4},"maxReplyMs":{:.4},"shutdownWaitMs":{:.4}}}"#,
            self.saved, self.rejected, self.pending.len(), self.max_work_ms, self.max_reply_ms, self.drain_ms)
    }
}

impl Drop for Writer {
    fn drop(&mut self) {
        // Normal shutdown must drain accepted transactions, even without a
        // further JS tick. No waits in the frame loop.
        self.finish();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::time::Duration;
    use std::sync::atomic::{AtomicUsize, Ordering};

    struct Root(PathBuf);
    impl Root {
        fn new() -> Self {
            static NEXT: AtomicUsize = AtomicUsize::new(0);
            let p = std::env::temp_dir().join(format!("egret-queue-{}-{}",
                std::process::id(), NEXT.fetch_add(1, Ordering::Relaxed)));
            fs::create_dir(&p).unwrap();
            Root(p)
        }
    }
    impl Drop for Root {
        fn drop(&mut self) {
            fs::remove_dir_all(&self.0).unwrap();
        }
    }

    fn step(prior: Option<&str>, value: &str) -> Job {
        let expected = prior.map_or_else(|| "null".to_owned(), crate::json::quote);
        Job { key: "slot".into(), value: value.into(), expected: format!(r#"[["slot",{expected}]]"#) }
    }

    fn reply(w: &mut Writer) -> (u32, &'static str) {
        let start = Instant::now();
        loop {
            if let Some(done) = w.pop() { return done; }
            assert!(start.elapsed() < Duration::from_secs(10));
            thread::sleep(Duration::from_millis(1));
        }
    }

    #[test]
    fn acknowledged_only_after_verification_and_stale_writers_fail_closed() {
        let dir = Root::new();
        let mut w = Writer::open(dir.0.clone()).unwrap();
        let db = DesktopSaveStore::open(&dir.0).unwrap();
        let first = w.push(step(None, "old")).unwrap();
        assert_eq!(reply(&mut w), (first, "saved"));
        assert_eq!(db.read("slot").unwrap().unwrap(), b"old");
        db.write("slot", "elsewhere").unwrap();
        let stale = w.push(step(Some("old"), "wrong")).unwrap();
        let dependent = w.push(step(Some("wrong"), "later")).unwrap();
        assert_eq!(reply(&mut w), (stale, "conflict"));
        assert_eq!(reply(&mut w), (dependent, "conflict"));
        assert_eq!(db.read("slot").unwrap().unwrap(), b"elsewhere");
        assert_eq!((w.saved, w.rejected, w.bytes), (1, 2, 0));
    }

    #[test]
    fn full_queue_does_not_block_or_acknowledge_a_held_lock_and_close_drains() {
        let dir = Root::new();
        let _db = DesktopSaveStore::open(&dir.0).unwrap();
        let lock = fs::OpenOptions::new().read(true).write(true)
            .open(dir.0.join("egret-project-saves-v1").join(".lock")).unwrap();
        lock.lock().unwrap();
        let mut w = Writer::open(dir.0.clone()).unwrap();
        for n in 0..MAX_PENDING {
            let prior = n.checked_sub(1).map(|i| i.to_string());
            w.push(step(prior.as_deref(), &n.to_string())).unwrap();
        }
        assert_eq!(w.push(step(None, "no space")), Err("busy"));
        assert_eq!(w.pop(), None);
        assert_eq!(w.pending.len(), MAX_PENDING);
        drop(lock);
        w.finish();
        assert_eq!(w.push(step(None, "closed, not busy")), Err("failed"));
        drop(w);
        let reopened = DesktopSaveStore::open(&dir.0).unwrap();
        assert_eq!(reopened.read("slot").unwrap().unwrap(), (MAX_PENDING - 1).to_string().as_bytes());
    }

    #[test]
    fn lock_expiry_before_open_or_commit_fails_without_overwriting_the_slot() {
        let dir = Root::new();
        let db = DesktopSaveStore::open(&dir.0).unwrap();
        db.write("slot", "old").unwrap();
        for warm in [false, true] {
            let mut w = Writer::open(dir.0.clone()).unwrap();
            if warm {
                let id = w.push(step(Some("old"), "old")).unwrap();
                assert_eq!(reply(&mut w), (id, "saved"));
            }
            let lock = fs::OpenOptions::new().read(true).write(true)
                .open(dir.0.join("egret-project-saves-v1").join(".lock")).unwrap();
            lock.lock().unwrap();
            let deadline = Instant::now() + Duration::from_millis(50);
            let one = w.push_before(step(Some("old"), "new"), deadline).unwrap();
            let two = w.push_before(step(Some("new"), "later"), deadline).unwrap();
            // Release the lock even if a regression makes finish block forever.
            let (done, wait) = mpsc::channel();
            let guard = thread::spawn(move || {
                let result = wait.recv_timeout(Duration::from_secs(10));
                drop(lock);
                result
            });
            w.finish();
            done.send(()).unwrap();
            guard.join().unwrap().unwrap();
            assert_eq!(w.pop(), Some((one, "failed")));
            assert_eq!(w.pop(), Some((two, "failed")));
            assert_eq!(w.push(step(None, "sealed")), Err("failed"));
            assert!(!w.pending());
            assert_eq!(db.read("slot").unwrap().unwrap(), b"old");
        }
    }

    #[test]
    fn rejected_requests_do_not_consume_space_or_modify_data() {
        let dir = Root::new();
        let mut w = Writer::open(dir.0.clone()).unwrap();
        assert_eq!(w.push(step(None, &"x".repeat(LIMIT+1))), Err("invalid"));
        for text in ["[]", "null", "[1]", r#"[["slot",true]]"#,
            r#"[["other",null]]"#, r#"[["slot",null],["slot",""]]"#] {
            let id = w.push(Job { expected: text.into(), ..step(None, "oops") }).unwrap();
            assert_eq!(reply(&mut w), (id, "invalid"));
        }
        assert_eq!(w.bytes, 0);
        let db = DesktopSaveStore::open(&dir.0).unwrap();
        assert_eq!(db.read("slot").unwrap(), None);
    }
}
