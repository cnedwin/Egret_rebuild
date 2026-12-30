// SPDX-License-Identifier: Apache-2.0
//! Process-local measurements for opt-in development sessions. Clocks and
//! memory have different units. An absent OS counter is never a zero reading.
use std::time::Instant;

pub(super) struct Sampler {
    when: Instant,
    cpu: Option<f64>,
    #[cfg(windows)]
    gpu: Option<win::Gpu>,
}

fn percent(previous: Option<f64>, current: Option<f64>, seconds: f64) -> Option<f64> {
    let used = current? - previous?;
    (seconds >= 0.010 && used >= 0.0).then(|| used * 100.0 / seconds)
}

impl Sampler {
    pub(super) fn new() -> Self {
        Self {
            #[cfg(windows)]
            gpu: win::Gpu::open(),
            when: Instant::now(),
            cpu: cpu_seconds(),
        }
    }

    pub(super) fn sample(&mut self) -> String {
        let now = Instant::now();
        let elapsed = now.duration_since(self.when).as_secs_f64();
        let cpu = cpu_seconds();
        let used = percent(self.cpu, cpu, elapsed);
        self.cpu = cpu;
        self.when = now;
        let cores = std::thread::available_parallelism().ok().map(usize::from);
        let normalized = used.zip(cores).map(|(s, n)| s / n as f64);
        #[cfg(windows)]
        let reading = self.gpu.as_mut().and_then(win::Gpu::read);
        #[cfg(not(windows))]
        let reading: Option<(f64, f64)> = None;
        let num = |x: Option<f64>| x.map(|v| format!("{v:.3}")).unwrap_or_else(|| "null".to_string());
        format!(concat!(
            "{{\"sampleMs\":{:.3},\"logicalCpus\":{},\"cpuCorePercent\":{},\"cpuPercent\":{},",
            "\"gpuEnginePercent\":{},\"gpuSampleMs\":{}}}"
        ), elapsed * 1000.0, num(cores.map(|x| x as f64)), num(used), num(normalized),
        num(reading.map(|x| x.0)), num(reading.map(|x| x.1)))
    }
}

#[cfg(unix)]
fn cpu_seconds() -> Option<f64> {
    // SAFETY: getrusage initializes a writable rusage on success.
    let mut usage: libc::rusage = unsafe { std::mem::zeroed() };
    if unsafe { libc::getrusage(libc::RUSAGE_SELF, &mut usage) } != 0 { return None; }
    let seconds = |v: libc::timeval| v.tv_sec as f64 + v.tv_usec as f64 * 1e-6;
    Some(seconds(usage.ru_utime) + seconds(usage.ru_stime))
}

#[cfg(windows)]
use win::cpu_seconds;
#[cfg(windows)]
mod win {
    use std::{ptr, time::Instant};

    #[repr(C)]
    #[derive(Default)]
    struct Time { low: u32, high: u32 }

    #[link(name="kernel32")]
    extern "system" {
        fn GetCurrentProcess() -> *mut std::ffi::c_void;
        fn GetProcessTimes(process: *mut std::ffi::c_void, created: *mut Time, exited: *mut Time, kernel: *mut Time, user: *mut Time) -> i32;
    }

    pub(super) fn cpu_seconds() -> Option<f64> {
        let (mut created, mut exited, mut kernel, mut user) = (Time::default(), Time::default(), Time::default(), Time::default());
        // SAFETY: process is the current process pseudo-handle, valid for this call.
        if unsafe { GetProcessTimes(GetCurrentProcess(), &mut created, &mut exited, &mut kernel, &mut user) } == 0 {
            return None;
        }
        let ticks = |v: Time| (u64::from(v.high) << 32) | u64::from(v.low);
        Some((ticks(kernel) + ticks(user)) as f64 * 1e-7)
    }

    // PDH_FMT_COUNTERVALUE_ITEM_W for PDH_FMT_DOUBLE. Windows stores the
    // item array and its UTF-16 names together in a caller-owned buffer.
    #[repr(C)]
    struct Item { name: *const u16, status: u32, value: f64 }
    const DOUBLE: u32 = 0x200;
    const MORE: u32 = 0x800007d2;
    #[link(name="pdh")]
    extern "system" {
        fn PdhOpenQueryW(source: *const u16, data: usize, query: *mut isize) -> u32;
        fn PdhAddEnglishCounterW(query: isize, path: *const u16, data: usize, counter: *mut isize) -> u32;
        fn PdhCollectQueryData(query: isize) -> u32;
        fn PdhGetFormattedCounterArrayW(counter: isize, format: u32, size: *mut u32, count: *mut u32, items: *mut Item) -> u32;
        fn PdhCloseQuery(query: isize) -> u32;
    }

    pub(super) struct Gpu { query: isize, counter: isize, last: Instant, prefix: Vec<u16> }
    impl Drop for Gpu {
        fn drop(&mut self) {
            // SAFETY: exactly one owner per successful open, including add-counter failures.
            unsafe { PdhCloseQuery(self.query); }
        }
    }

    impl Gpu {
        pub(super) fn open() -> Option<Self> {
            let mut query = 0;
            // SAFETY: null requests live local counters. Strings remain alive through the calls.
            if unsafe { PdhOpenQueryW(ptr::null(), 0, &mut query) } != 0 { return None; }
            let prefix = format!("pid_{}_", std::process::id()).encode_utf16().collect();
            let mut gpu = Self { query, counter: 0, last: Instant::now(), prefix };
            let path: Vec<_> = r"\GPU Engine(*)\Utilization Percentage".encode_utf16().chain([0]).collect();
            if unsafe { PdhAddEnglishCounterW(query, path.as_ptr(), 0, &mut gpu.counter) } != 0 { return None; }
            // A rate needs two observations. No data at startup can be normal.
            unsafe { PdhCollectQueryData(query); }
            Some(gpu)
        }

        pub(super) fn read(&mut self) -> Option<(f64, f64)> {
            let now = Instant::now();
            let ms = now.duration_since(self.last).as_secs_f64() * 1000.0;
            if ms < 250.0 { return None; }
            self.last = now;
            let (mut bytes, mut count) = (0u32, 0u32);
            // SAFETY: the first call asks for byte size, the second fills aligned storage.
            // A changing instance list can outgrow the buffer. Discard such a sample.
            if unsafe { PdhCollectQueryData(self.query) } != 0 { return None; }
            let size = unsafe { PdhGetFormattedCounterArrayW(self.counter, DOUBLE, &mut bytes, &mut count, ptr::null_mut()) };
            if size != MORE || bytes == 0 || bytes > 16 * 1024 * 1024 { return None; }
            let capacity = bytes as usize;
            let mut buffer = vec![0u64; capacity.div_ceil(8)];
            let start = buffer.as_mut_ptr().cast::<Item>();
            if unsafe { PdhGetFormattedCounterArrayW(self.counter, DOUBLE, &mut bytes, &mut count, start) } != 0
                || bytes as usize > capacity || count as usize > capacity / std::mem::size_of::<Item>() { return None; }
            let mut busiest: Option<f64> = None;
            for index in 0..count as usize {
                // SAFETY: each array entry fits the successful query's buffer. Bound the
                // comparison to this process's exact prefix. Never publish instance names.
                let item = unsafe { &*start.add(index) };
                if item.status > 1 || !(0.0..=100.0).contains(&item.value) { continue; }
                let offset = (item.name as usize).checked_sub(start as usize)?;
                if offset % 2 != 0 || offset > capacity || self.prefix.len() * 2 > capacity - offset { continue; }
                let name = unsafe { std::slice::from_raw_parts(item.name, self.prefix.len()) };
                if name == self.prefix { busiest = Some(busiest.unwrap_or(0.0).max(item.value)); }
            }
            busiest.map(|v| (v, ms))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::percent;

    #[test]
    fn rates_preserve_missing_samples_and_parallel_cpu_time() {
        assert_eq!(percent(None, Some(1.0), 1.0), None);
        assert_eq!(percent(Some(1.0), Some(0.0), 1.0), None);
        assert_eq!(percent(Some(1.0), Some(2.0), 0.001), None);
        assert_eq!(percent(Some(1.0), Some(1.0), 1.0), Some(0.0));
        assert_eq!(percent(Some(1.0), Some(4.0), 1.5), Some(200.0));
    }
}
