// SPDX-License-Identifier: Apache-2.0
//! Blocking Linux sampler for one Fleet supervisor. Keep one instance across calls.
//! None means unknown, including warm-up. Never authorize growth from a missing sample.
//! Percentages round up, free MiB round down. CPU counts idle + iowait as idle.
//!
//! Supports unified v2 at /sys/fs/cgroup. Each visible ancestor's usage includes
//! other workloads sharing that budget. Hidden ancestors, cpusets, affinity, memory.high
//! and reclaimable cache inside memory.current are not modeled. Reads are not atomic.
//! Hybrid/v1 layouts and inaccessible required files fail closed.

#[derive(Clone, Copy, Debug)]
pub(super) struct Reading {
    pub(super) cpu_percent: u8,
    pub(super) memory_percent: u8,
    pub(super) available_mib: u64,
}

#[derive(Default)]
pub(super) struct HostPressure {
    #[cfg(target_os = "linux")]
    previous: Option<(std::time::Instant, linux::Snapshot)>,
}

impl HostPressure {
    #[cfg(target_os = "linux")]
    pub(super) fn sample(&mut self) -> Option<Reading> {
        // Drop the baseline on a failed read, so recovery needs two fresh snapshots.
        let old = self.previous.take();
        let current = linux::snapshot(|path| std::fs::read_to_string(path))?;
        let now = std::time::Instant::now();
        let result = old.and_then(|(at, previous)| {
            let elapsed = now.checked_duration_since(at)?;
            if elapsed > std::time::Duration::from_secs(6) {
                return None;
            }
            current.since(&previous, elapsed.as_micros())
        });
        self.previous = Some((now, current));
        result
    }

    #[cfg(not(target_os = "linux"))]
    pub(super) fn sample(&mut self) -> Option<Reading> {
        None
    }
}

#[cfg(any(target_os = "linux", test))]
mod linux {
    use super::Reading;
    use std::io::{self, ErrorKind};

    const ROOT: &str = "/sys/fs/cgroup";
    const GROUP: &str = "/proc/self/cgroup";

    struct Cpu {
        quota: u64,
        period: u64,
        usage: u64,
    }

    pub(super) struct Snapshot {
        ticks: [u64; 8],
        group: String,
        // Root first. Keep unlimited levels so a quota cannot shift between ancestors.
        cpus: Vec<Option<Cpu>>,
        memory_percent: u8,
        available: u64,
    }

    fn percent(used: u128, total: u128) -> Option<u8> {
        if total == 0 {
            return None;
        }
        Some(used.min(total).checked_mul(100)?.div_ceil(total) as u8)
    }

    impl Snapshot {
        pub(super) fn since(&self, old: &Self, micros: u128) -> Option<Reading> {
            if micros == 0 || self.group != old.group || self.cpus.len() != old.cpus.len() {
                return None;
            }
            // guest and guest_nice are already included in user and nice.
            let (mut busy, mut total) = (0u128, 0u128);
            for (i, &tick) in self.ticks.iter().enumerate() {
                let delta = u128::from(tick.checked_sub(old.ticks[i])?);
                total += delta;
                if i != 3 && i != 4 {
                    busy += delta;
                }
            }
            let mut cpu_percent = percent(busy, total)?;
            for (new, prior) in self.cpus.iter().zip(&old.cpus) {
                match (new, prior) {
                    (None, None) => continue,
                    (Some(a), Some(b)) if (a.quota, a.period) == (b.quota, b.period) => {
                        let used = u128::from(a.usage.checked_sub(b.usage)?);
                        let budget = micros.checked_mul(u128::from(a.quota))?;
                        cpu_percent =
                            cpu_percent.max(percent(used * u128::from(a.period), budget)?);
                    }
                    _ => return None, // Quota changed. Start a new interval.
                }
            }
            Some(Reading {
                cpu_percent,
                memory_percent: self.memory_percent,
                available_mib: self.available / (1024 * 1024),
            })
        }
    }

    fn field<'a>(text: &'a str, name: &str) -> Option<&'a str> {
        let mut values = text.lines().filter_map(|line| {
            let (key, value) = line.split_once(char::is_whitespace)?;
            (key == name).then_some(value.trim())
        });
        let value = values.next()?;
        values.next().is_none().then_some(value)
    }

    fn number(text: &str) -> Option<u64> {
        text.trim().parse().ok()
    }

    fn cpu_limit(text: &str) -> Option<Option<(u64, u64)>> {
        let mut parts = text.split_ascii_whitespace();
        let quota = parts.next()?;
        let period = number(parts.next()?)?;
        if parts.next().is_some() || period == 0 {
            return None;
        }
        if quota == "max" {
            return Some(None);
        }
        let quota = number(quota)?;
        (quota != 0).then_some(Some((quota, period)))
    }

    pub(super) fn snapshot(read: impl Fn(&str) -> io::Result<String>) -> Option<Snapshot> {
        let stat = read("/proc/stat").ok()?;
        let mut fields = stat.lines().next()?.split_ascii_whitespace();
        if fields.next()? != "cpu" {
            return None;
        }
        let mut ticks = [0; 8];
        for tick in &mut ticks {
            *tick = number(fields.next()?)?;
        }
        let info = read("/proc/meminfo").ok()?;
        let bytes = |key| number(field(&info, key)?.strip_suffix("kB")?)?.checked_mul(1024);
        let total = bytes("MemTotal:")?;
        let mut available = bytes("MemAvailable:")?;
        let mut memory_percent = percent(total.checked_sub(available)?.into(), total.into())?;

        let group = read(GROUP).ok()?;
        let path = group
            .strip_suffix('\n')
            .unwrap_or(&group)
            .strip_prefix("0::/")?;
        if path.contains('\n') || path.contains("\\012") || path.ends_with('/') {
            return None;
        }
        let mut dir = ROOT.to_owned();
        let mut cpus = Vec::new();
        for part in std::iter::once(None).chain(path.split_terminator('/').map(Some)) {
            if let Some(part) = part {
                if matches!(part, "" | "." | "..") {
                    return None;
                }
                dir.push('/');
                dir.push_str(part);
            }
            let file = |name: &str| read(&format!("{dir}/{name}"));
            let controllers = file("cgroup.controllers").ok()?;
            // The global root has no .max files. A namespace root can have both.
            // Below it a controller may be disabled. Never ignore permission errors.
            let limit = |name: &str, sibling: &str| match file(&format!("{name}.max")) {
                Ok(value) => Some(Some(value)),
                Err(e) if e.kind() == ErrorKind::NotFound => {
                    let enabled = controllers.split_ascii_whitespace().any(|c| c == name);
                    let global = dir == ROOT
                        && matches!(file(sibling), Err(e) if e.kind() == ErrorKind::NotFound);
                    (!enabled || global).then_some(None)
                }
                Err(_) => None,
            };
            let quota = match limit("cpu", "cpu.weight")? {
                Some(text) => cpu_limit(&text)?,
                None => None,
            };
            cpus.push(match quota {
                Some((quota, period)) => {
                    let stat = file("cpu.stat").ok()?;
                    let usage = number(field(&stat, "usage_usec")?)?;
                    Some(Cpu {
                        quota,
                        period,
                        usage,
                    })
                }
                None => None,
            });
            let Some(text) = limit("memory", "memory.current")? else {
                continue;
            };
            if text.trim() != "max" {
                let max = number(&text)?;
                let used = number(&file("memory.current").ok()?)?;
                available = available.min(max.saturating_sub(used));
                memory_percent = memory_percent.max(if max == 0 {
                    100
                } else {
                    percent(used.into(), max.into())?
                });
            }
        }
        if read(GROUP).ok()? != group {
            return None;
        }
        Some(Snapshot {
            ticks,
            group,
            cpus,
            memory_percent,
            available,
        })
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        // A synthetic unified hierarchy. No clock, filesystem or Linux kernel required.
        fn sample(files: &[(&str, &str)]) -> Option<Snapshot> {
            snapshot(|path| {
                if let Some((_, value)) = files.iter().find(|(p, _)| *p == path) {
                    return Ok((*value).to_owned());
                }
                let value = match path {
                    GROUP => "0::/pool/node\n",
                    "/proc/stat" => "cpu 10 0 0 90 0 0 0 0 5 0",
                    "/proc/meminfo" => "MemTotal: 8192 kB\nMemAvailable: 6144 kB",
                    "/sys/fs/cgroup/cgroup.controllers"
                    | "/sys/fs/cgroup/pool/cgroup.controllers"
                    | "/sys/fs/cgroup/pool/node/cgroup.controllers" => "cpu memory",
                    "/sys/fs/cgroup/pool/cpu.max" => "50000 100000",
                    "/sys/fs/cgroup/pool/cpu.stat" => "usage_usec 1000",
                    "/sys/fs/cgroup/pool/memory.max" => "4194304",
                    "/sys/fs/cgroup/pool/memory.current" => "3145728",
                    "/sys/fs/cgroup/pool/node/cpu.max" => "max 100000",
                    "/sys/fs/cgroup/pool/node/memory.max" => "max",
                    _ => return Err(ErrorKind::NotFound.into()),
                };
                Ok(value.to_owned())
            })
        }

        const NEXT: (&str, &str) = ("/proc/stat", "cpu 30 0 0 170 0 0 0 0 25 0");

        #[test]
        fn parent_quota_and_host_compete() {
            let old = sample(&[]).unwrap();
            let cur =
                sample(&[NEXT, ("/sys/fs/cgroup/pool/cpu.stat", "usage_usec 401000")]).unwrap();
            let r = cur.since(&old, 1_000_000).unwrap();
            assert_eq!(
                (r.cpu_percent, r.memory_percent, r.available_mib),
                (80, 75, 1)
            );
            let cur = sample(&[
                NEXT,
                ("/proc/meminfo", "MemTotal: 8192 kB\nMemAvailable: 512 kB"),
            ])
            .unwrap();
            let r = cur.since(&old, 1_000_000).unwrap();
            assert_eq!(
                (r.cpu_percent, r.memory_percent, r.available_mib),
                (20, 94, 0)
            );
        }

        #[test]
        fn global_root_can_use_host_counters_alone() {
            let root = (GROUP, "0::/\n");
            let old = sample(&[root]).unwrap();
            let cur = sample(&[root, NEXT]).unwrap();
            let r = cur.since(&old, 1_000_000).unwrap();
            assert_eq!(
                (r.cpu_percent, r.memory_percent, r.available_mib),
                (20, 25, 6)
            );
            // A visible memory controller without its limit is not the global root.
            assert!(sample(&[root, ("/sys/fs/cgroup/memory.current", "1024")]).is_none());
        }

        #[test]
        fn namespace_root_and_child_can_bind_different_resources() {
            let pair = |stat, usage| {
                sample(&[
                    ("/sys/fs/cgroup/cpu.max", "100000 100000"),
                    ("/sys/fs/cgroup/cpu.stat", usage),
                    ("/sys/fs/cgroup/pool/node/memory.max", "512"),
                    ("/sys/fs/cgroup/pool/node/memory.current", "513"),
                    stat,
                ])
                .unwrap()
            };
            let old = pair(("/proc/stat", "cpu 0 0 0 0 0 0 0 0"), "usage_usec 0");
            let cur = pair(NEXT, "usage_usec 2000000");
            let r = cur.since(&old, 1_000_000).unwrap();
            assert_eq!(
                (r.cpu_percent, r.memory_percent, r.available_mib),
                (100, 100, 0)
            );
        }

        #[test]
        fn unknown_or_changed_is_not_idle() {
            let old = sample(&[]).unwrap();
            assert!(old.since(&old, 1_000_000).is_none());
            assert!(sample(&[NEXT]).unwrap().since(&old, 0).is_none());
            for change in [
                ("/proc/stat", "cpu 9 0 0 200 0 0 0 0"),
                ("/sys/fs/cgroup/pool/cpu.stat", "usage_usec 0"),
                ("/sys/fs/cgroup/pool/cpu.max", "max 100000"),
                (GROUP, "0::/"),
            ] {
                let cur = sample(&[change, NEXT]).unwrap();
                assert!(cur.since(&old, 1_000_000).is_none());
            }
            for bad in [
                (GROUP, "0::/../pool"),
                ("/proc/stat", "cpu 1 2"),
                ("/proc/meminfo", "MemTotal: 8192 kB"),
                ("/sys/fs/cgroup/pool/cpu.max", "1 0"),
                ("/sys/fs/cgroup/pool/cpu.stat", "user_usec 99"),
                ("/sys/fs/cgroup/pool/node/memory.max", "1024"), // No memory.current.
            ] {
                assert!(sample(&[bad]).is_none());
            }
        }
    }
}
