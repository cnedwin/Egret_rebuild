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

/// The process's video memory on one hardware adapter.
pub struct AdapterMemory {
    pub name: String,
    pub vendor: u32,
    pub device: u32,
    /// Bytes in the adapter's local segments: dedicated memory on a discrete
    /// GPU, the shared carve-out on an integrated one.
    pub local: u64,
    pub local_budget: u64,
    /// Bytes of system memory the adapter reaches over the bus.
    pub non_local: u64,
}

/// What the Windows video memory manager counts for this process on each
/// hardware adapter, whichever graphics API made the allocations.
#[cfg(windows)]
pub fn video_memory() -> Vec<AdapterMemory> {
    use windows::core::Interface;
    use windows::Win32::Graphics::Dxgi::{
        CreateDXGIFactory1, IDXGIAdapter3, IDXGIFactory1, DXGI_ADAPTER_FLAG_SOFTWARE, DXGI_MEMORY_SEGMENT_GROUP_LOCAL,
        DXGI_MEMORY_SEGMENT_GROUP_NON_LOCAL, DXGI_QUERY_VIDEO_MEMORY_INFO,
    };
    let mut adapters = Vec::new();
    let Ok(factory) = (unsafe { CreateDXGIFactory1::<IDXGIFactory1>() }) else { return adapters };
    for index in 0.. {
        let Ok(adapter) = (unsafe { factory.EnumAdapters1(index) }) else { break };
        let Ok(desc) = (unsafe { adapter.GetDesc1() }) else { continue };
        if desc.Flags & DXGI_ADAPTER_FLAG_SOFTWARE.0 as u32 != 0 {
            continue;
        }
        let Ok(adapter) = adapter.cast::<IDXGIAdapter3>() else { continue };
        let mut local = DXGI_QUERY_VIDEO_MEMORY_INFO::default();
        let mut non_local = DXGI_QUERY_VIDEO_MEMORY_INFO::default();
        if unsafe { adapter.QueryVideoMemoryInfo(0, DXGI_MEMORY_SEGMENT_GROUP_LOCAL, &mut local) }.is_err() {
            continue;
        }
        let _ = unsafe { adapter.QueryVideoMemoryInfo(0, DXGI_MEMORY_SEGMENT_GROUP_NON_LOCAL, &mut non_local) };
        let length = desc.Description.iter().position(|&unit| unit == 0).unwrap_or(desc.Description.len());
        adapters.push(AdapterMemory {
            name: String::from_utf16_lossy(&desc.Description[..length]),
            vendor: desc.VendorId,
            device: desc.DeviceId,
            local: local.CurrentUsage,
            local_budget: local.Budget,
            non_local: non_local.CurrentUsage,
        });
    }
    adapters
}

#[cfg(not(windows))]
pub fn video_memory() -> Vec<AdapterMemory> {
    Vec::new()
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
