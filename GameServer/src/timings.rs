// SPDX-License-Identifier: Apache-2.0
//! Local, opt-in operator measurements. A record never owns game data.
//! One monotonic clock covers both the initial intent and a later ruling.
use serde::Serialize;
use serde_json::{Value, json};
use std::{
    cell::RefCell,
    collections::{VecDeque, hash_map::RandomState},
    hash::BuildHasher,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};

const HISTORY: usize = 8192;
const PAGE: usize = 256;

#[derive(Clone, Copy, Default, Serialize)]
#[serde(rename_all = "camelCase")]
struct Sample {
    at_us: u64,
    // Node-local random labels are only for joining one actor's observations.
    table: u64,
    seq: Option<u64>,
    intent_seq: Option<u64>,
    operation: &'static str,
    outcome: &'static str,
    input_bytes: usize,
    admission_us: u64,
    queue_us: u64,
    worker_wait_us: u64,
    worker_run_us: u64,
    persistence_us: Option<u64>,
    projection_us: u64,
    enqueue_us: u64,
    commits: u32,
    views: u32,
    dropped: u32,
    elapsed_us: u64,
}

// Socket encoding and writes happen downstream of the actor's final enqueue.
// Keep their cost out of the business acknowledgement time.
#[derive(Default, Serialize, Clone, Copy)]
#[serde(rename_all = "camelCase")]
struct Wire {
    messages: u64,
    failures: u64,
    bytes: u64,
    serialize_us: u64,
    write_us: u64,
}

#[derive(Default)]
struct History {
    seen: u64,
    not_admitted: u64,
    abandoned: u64,
    samples: VecDeque<Sample>,
}

pub struct Recorder {
    base: Instant,
    epoch: String,
    labels: RandomState,
    history: Mutex<History>,
    wire: Mutex<Wire>,
}

pub struct Arrival {
    recorder: Arc<Recorder>,
    ingress: Instant,
    ready: Instant,
    bytes: usize,
    stage: Stage,
}

enum Stage {
    Admission,
    Queued,
    Recorded,
}

impl Drop for Arrival {
    fn drop(&mut self) {
        // Retiring an actor can discard queued work before track() runs.
        // Count that independently from the history cursor's overwrite count.
        match self.stage {
            Stage::Admission => self.recorder.history.lock().unwrap().not_admitted += 1,
            Stage::Queued => self.recorder.history.lock().unwrap().abandoned += 1,
            Stage::Recorded => {}
        }
    }
}

fn micros(d: Duration) -> u64 {
    d.as_micros().min(u64::MAX as u128) as u64
}

impl Recorder {
    pub fn new() -> Arc<Self> {
        Arc::new(Self {
            base: Instant::now(),
            epoch: format!("{:032x}", rand::random::<u128>()),
            labels: RandomState::new(),
            history: Mutex::new(History {
                samples: VecDeque::with_capacity(HISTORY),
                ..History::default()
            }),
            wire: Mutex::default(),
        })
    }
    pub fn arrive(self: &Arc<Self>, bytes: usize) -> Arrival {
        let ingress = Instant::now();
        Arrival {
            recorder: self.clone(),
            ingress,
            ready: ingress,
            stage: Stage::Admission,
            bytes,
        }
    }
    pub fn wire(&self, bytes: usize, encoding: Duration, write: Duration, ok: bool) {
        let mut wire = self.wire.lock().unwrap();
        wire.messages += 1;
        wire.failures += u64::from(!ok);
        wire.bytes += bytes as u64;
        wire.serialize_us += micros(encoding);
        wire.write_us += micros(write);
    }
    fn append(&self, sample: Sample) {
        let mut h = self.history.lock().unwrap();
        if h.samples.len() == HISTORY {
            h.samples.pop_front();
        }
        h.seen += 1;
        h.samples.push_back(sample);
    }
    pub fn page(&self, after: u64) -> Value {
        let (seen, start, items, not_admitted, abandoned) = {
            let h = self.history.lock().unwrap();
            let discarded = h.seen - h.samples.len() as u64;
            let start = after.clamp(discarded, h.seen);
            let samples: Vec<_> = h
                .samples
                .iter()
                .skip((start - discarded) as usize)
                .take(PAGE)
                .copied()
                .collect();
            (h.seen, start, samples, h.not_admitted, h.abandoned)
        };
        let wire = *self.wire.lock().unwrap();
        json!({"epoch":self.epoch,"nowUs":micros(self.base.elapsed()),"used":seen,"notAdmitted":not_admitted,"abandoned":abandoned,"after":start + items.len() as u64,
          "lost":start.saturating_sub(after),"limit":HISTORY,"wire":wire,"samples":items})
    }
}

impl Arrival {
    pub fn refused(&mut self) {
        self.stage = Stage::Admission;
    }
    pub fn ready(mut self) -> Self {
        self.ready = Instant::now();
        self.stage = Stage::Queued;
        self
    }
}

// This is task-local across await points, never thread-local or shared across rooms.
tokio::task_local! { static CURRENT: RefCell<Sample>; }

pub async fn track<T>(
    arrival: Option<Arrival>,
    generation: &str,
    operation: &'static str,
    intent_seq: Option<u64>,
    work: impl Future<Output = T>,
) -> T {
    let Some(mut a) = arrival else {
        return work.await;
    };
    let sample = Sample {
        at_us: micros(a.ingress.duration_since(a.recorder.base)),
        table: a.recorder.labels.hash_one(generation) >> 11,
        operation,
        intent_seq,
        outcome: "unanswered",
        input_bytes: a.bytes,
        admission_us: micros(a.ready.duration_since(a.ingress)),
        queue_us: micros(a.ready.elapsed()),
        ..Sample::default()
    };
    CURRENT
        .scope(RefCell::new(sample), async {
            let result = work.await;
            let mut sample = CURRENT.with(|s| *s.borrow());
            sample.elapsed_us = micros(a.ingress.elapsed());
            a.recorder.append(sample);
            a.stage = Stage::Recorded;
            result
        })
        .await
}

fn edit(f: impl FnOnce(&mut Sample)) {
    let _ = CURRENT.try_with(|s| f(&mut s.borrow_mut()));
}

pub fn worker_wait(d: Duration) {
    edit(|s| s.worker_wait_us += micros(d));
}
pub fn worker_run(d: Duration) {
    edit(|s| s.worker_run_us += micros(d));
}
pub fn committed() {
    edit(|s| s.commits += 1);
}
pub fn persisted(d: Duration) {
    edit(|s| *s.persistence_us.get_or_insert(0) += micros(d));
}
pub fn measure() -> Option<Instant> {
    CURRENT.try_with(|_| Instant::now()).ok()
}
pub fn projected(at: Instant) {
    edit(|s| s.projection_us += micros(at.elapsed()));
}
pub fn delivered(at: Instant, view: bool, ok: bool) {
    edit(|s| {
        s.enqueue_us += micros(at.elapsed());
        s.views += u32::from(view && ok);
        s.dropped += u32::from(!ok);
    });
}
pub fn answer(seq: Option<u64>, accepted: bool, ok: bool) {
    edit(|s| {
        s.seq = seq;
        s.outcome = if !ok || s.dropped > 0 {
            "deliveryFailed"
        } else if !accepted {
            "refused"
        } else if s.operation == "read" {
            "read"
        } else if s.commits == 0 {
            "replayed"
        } else {
            "committed"
        };
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn omitted_requests_are_not_ring_overwrites() {
        let rec = Recorder::new();
        drop(rec.arrive(1));
        drop(rec.arrive(2).ready());
        let mut refused = rec.arrive(3).ready();
        refused.refused();
        drop(refused);
        let page = rec.page(0);
        assert_eq!(page["notAdmitted"], 2);
        assert_eq!(page["abandoned"], 1);
        assert_eq!(page["lost"], 0);
    }

    #[test]
    fn overwrites_are_counted_and_reads_are_bounded_non_destructive() {
        let recorder = Recorder::new();
        for _ in 0..HISTORY + 3 {
            recorder.append(Sample::default());
        }
        let page = recorder.page(0);
        assert_eq!(page["lost"], 3);
        assert_eq!(page["after"], PAGE + 3);
        assert_eq!(page["samples"].as_array().unwrap().len(), PAGE);
        let again = recorder.page(0);
        assert!(again["nowUs"].as_u64().unwrap() >= page["nowUs"].as_u64().unwrap());
        for field in ["epoch", "used", "after", "lost", "limit", "wire", "samples"] {
            assert_eq!(page[field], again[field], "{field}");
        }
        assert_eq!(recorder.page(3)["lost"], 0);
        assert_eq!(recorder.page(u64::MAX)["samples"], json!([]));
    }
}
