// SPDX-License-Identifier: Apache-2.0
//! Process memory as the operating system counts it, for the run report.

/// Current and peak resident bytes, and the private (committed or
/// footprint) bytes where the platform reports them.
#[derive(Default, Clone, Copy)]
pub struct ProcessMemory {
    pub resident: Option<u64>,
    pub peak_resident: Option<u64>,
    pub private: Option<u64>,
}

#[cfg(target_os = "macos")]
pub fn process_memory() -> ProcessMemory {
    let mut info: libc::rusage_info_v2 = unsafe { std::mem::zeroed() };
    let ok = unsafe {
        libc::proc_pid_rusage(libc::getpid(), libc::RUSAGE_INFO_V2, &mut info as *mut _ as *mut libc::rusage_info_t)
    } == 0;
    let mut usage: libc::rusage = unsafe { std::mem::zeroed() };
    let peak = (unsafe { libc::getrusage(libc::RUSAGE_SELF, &mut usage) } == 0).then_some(usage.ru_maxrss as u64);
    ProcessMemory {
        resident: ok.then_some(info.ri_resident_size),
        peak_resident: peak,
        private: ok.then_some(info.ri_phys_footprint),
    }
}

#[cfg(all(unix, not(target_os = "macos")))]
pub fn process_memory() -> ProcessMemory {
    let page = unsafe { libc::sysconf(libc::_SC_PAGESIZE) }.max(1) as u64;
    let statm = std::fs::read_to_string("/proc/self/statm").ok();
    let field = |index: usize| statm.as_ref()?.split_whitespace().nth(index)?.parse::<u64>().ok();
    let mut usage: libc::rusage = unsafe { std::mem::zeroed() };
    // Linux reports the peak in KiB.
    let peak = (unsafe { libc::getrusage(libc::RUSAGE_SELF, &mut usage) } == 0).then_some(usage.ru_maxrss as u64 * 1024);
    ProcessMemory {
        resident: field(1).map(|pages| pages * page),
        peak_resident: peak,
        private: field(1).zip(field(2)).map(|(resident, shared)| resident.saturating_sub(shared) * page),
    }
}

#[cfg(windows)]
pub fn process_memory() -> ProcessMemory {
    #[repr(C)]
    #[derive(Default)]
    struct Counters {
        cb: u32,
        page_fault_count: u32,
        peak_working_set_size: usize,
        working_set_size: usize,
        quota_peak_paged_pool_usage: usize,
        quota_paged_pool_usage: usize,
        quota_peak_non_paged_pool_usage: usize,
        quota_non_paged_pool_usage: usize,
        pagefile_usage: usize,
        peak_pagefile_usage: usize,
        private_usage: usize,
    }
    #[link(name = "kernel32")]
    extern "system" {
        fn GetCurrentProcess() -> *mut std::ffi::c_void;
        fn K32GetProcessMemoryInfo(process: *mut std::ffi::c_void, counters: *mut Counters, cb: u32) -> i32;
    }
    let mut counters = Counters { cb: std::mem::size_of::<Counters>() as u32, ..Default::default() };
    let ok = unsafe { K32GetProcessMemoryInfo(GetCurrentProcess(), &mut counters, counters.cb) } != 0;
    ProcessMemory {
        resident: ok.then_some(counters.working_set_size as u64),
        peak_resident: ok.then_some(counters.peak_working_set_size as u64),
        private: ok.then_some(counters.private_usage as u64),
    }
}
