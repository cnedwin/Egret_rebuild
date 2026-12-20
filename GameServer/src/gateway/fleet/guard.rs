// SPDX-License-Identifier: Apache-2.0
//! A local admission brake. It is consulted only for new routes and growth,
//! never for credentials of a live or already reserved room.
use super::host_pressure::Reading;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::time::{Duration, Instant};

#[derive(Clone, Copy, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Policy {
    pub revision: u64,
    pub automatic: bool,
    cpu: u8,
    memory: u8,
    #[serde(rename = "minFreeMiB")]
    min_free_mib: u64,
}
impl Default for Policy {
    fn default() -> Self {
        Self {
            revision: 1,
            automatic: true,
            cpu: 80,
            memory: 85,
            min_free_mib: 512,
        }
    }
}
impl Policy {
    pub fn valid(&self) -> bool {
        (50..=95).contains(&self.cpu)
            && (50..=95).contains(&self.memory)
            && (128..=1_048_576).contains(&self.min_free_mib)
    }
}

#[derive(Default)]
pub(super) struct Guard {
    pub policy: Policy,
    sample: Option<(Instant, Reading)>,
    last_start: Option<Instant>,
    hot: u8,
    cool: u8,
    blocked: Option<&'static str>,
}

impl Guard {
    // High CPU needs three consecutive samples. A shortage of memory is
    // immediate. Returning below a lower watermark avoids flapping.
    pub fn after_start(&mut self) {
        self.last_start = Some(Instant::now());
    }
    #[cfg(test)]
    fn record(&mut self, reading: Option<Reading>) {
        self.record_at(Instant::now(), reading);
    }
    pub fn record_at(&mut self, at: Instant, reading: Option<Reading>) {
        self.sample = reading.map(|r| (at, r));
        let Some(r) = reading else {
            self.hot = 0;
            self.cool = 0;
            return;
        };
        let p = self.policy;
        let low = r.memory_percent >= p.memory || r.available_mib < p.min_free_mib;
        let busy = r.cpu_percent >= p.cpu;
        self.hot = if busy { self.hot.saturating_add(1) } else { 0 };
        if low || self.hot >= 3 {
            self.blocked = Some(if low { "memory" } else { "cpu" });
        }
        let cool = r.cpu_percent <= p.cpu - 5
            && r.memory_percent <= p.memory - 3
            && r.available_mib >= p.min_free_mib + p.min_free_mib / 10;
        self.cool = if cool { self.cool.saturating_add(1) } else { 0 };
        if self.cool >= 5 {
            self.blocked = None;
        }
    }
    pub fn reason(&self) -> Option<&'static str> {
        match self.sample {
            None => Some("no_sample"),
            Some((at, _)) if at.elapsed() > Duration::from_secs(6) => Some("stale_sample"),
            _ => self.blocked,
        }
    }
    pub fn may_grow(&self) -> bool {
        self.reason().is_none()
            && self.hot == 0
            && self
                .sample
                .is_some_and(|(at, _)| self.last_start.is_none_or(|started| at > started))
    }
    pub fn configure(&mut self, mut next: Policy) -> bool {
        if !next.valid() || next.revision != self.policy.revision {
            return false;
        }
        next.revision += 1;
        // A settings change is neither a fresh measurement nor an extra
        // vote towards recovery. Enforce a newly tightened reserve at once.
        if self.policy.cpu != next.cpu
            || self.policy.memory != next.memory
            || self.policy.min_free_mib != next.min_free_mib
        {
            self.cool = 0;
            if let Some((_, r)) = self.sample {
                if r.memory_percent >= next.memory || r.available_mib < next.min_free_mib {
                    self.blocked = Some("memory");
                }
                if r.cpu_percent >= next.cpu {
                    self.hot = self.hot.max(1);
                }
            }
        }
        self.policy = next;
        true
    }
    pub fn report(&self) -> Value {
        let sample = self.sample.map(|(at, r)| {
            json!({"cpu":r.cpu_percent,"memory":r.memory_percent,
            "freeMiB":r.available_mib,"ageMs":at.elapsed().as_millis()})
        });
        json!({"policy":self.policy,"host":sample,"blocked":self.reason(),"canGrow":self.may_grow()})
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn sample(cpu_percent: u8, available_mib: u64) -> Option<Reading> {
        Some(Reading {
            cpu_percent,
            memory_percent: 32,
            available_mib,
        })
    }
    #[test]
    fn keep_a_reserve_and_require_a_quiet_period_before_reopening() {
        let mut g = Guard::default();
        assert!(!g.may_grow());
        g.record(sample(89, 2048));
        assert!(g.reason().is_none() && !g.may_grow());
        g.record(sample(80, 2048));
        g.record(sample(90, 2048));
        assert_eq!(g.reason(), Some("cpu"));
        for _ in 0..4 {
            g.record(sample(15, 2048));
        }
        assert!(!g.may_grow());
        g.record(sample(15, 2048));
        assert!(g.may_grow());
        g.record(sample(10, 500));
        assert_eq!(g.reason(), Some("memory"));
        g.record(None);
        assert!(!g.may_grow());
        g.record(sample(10, 2048));
        assert_eq!(g.reason(), Some("memory"));
    }
    #[test]
    fn growth_requires_a_measurement_taken_after_the_previous_start() {
        let mut g = Guard::default();
        let before = Instant::now();
        g.record_at(before, sample(19, 2048));
        assert!(g.may_grow());
        g.after_start();
        g.record_at(before, sample(19, 2048));
        assert!(!g.may_grow());
        assert!(g.reason().is_none());
        g.record_at(before - Duration::from_secs(7), sample(10, 2048));
        assert_eq!(g.reason(), Some("stale_sample"));
    }
    #[test]
    fn compare_and_set_and_refuse_unbounded_limits() {
        let mut g = Guard::default();
        assert_eq!(g.report()["policy"]["minFreeMiB"], 512);
        g.record(sample(10, 2048));
        let p = g.policy;
        assert!(!g.configure(Policy { cpu: 100, ..p }));
        assert!(g.configure(Policy {
            automatic: false,
            ..p
        }));
        assert!(!g.configure(p));
        assert!(!g.policy.automatic);
        assert!(g.may_grow());
        assert!(g.configure(Policy {
            min_free_mib: 4096,
            ..g.policy
        }));
        assert_eq!(g.reason(), Some("memory"));
    }
}
