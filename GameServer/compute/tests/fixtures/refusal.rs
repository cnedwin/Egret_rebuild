// SPDX-License-Identifier: Apache-2.0
#![no_std]

use core::sync::atomic::{AtomicI32, Ordering};

static BUFFER: [AtomicI32; 4] = [const { AtomicI32::new(0) }; 4];

#[panic_handler]
fn panic(_: &core::panic::PanicInfo<'_>) -> ! {
    core::arch::wasm32::unreachable()
}

// SAFETY: The two unmangled symbols uniquely implement the isolated guest ABI.
#[unsafe(no_mangle)]
pub extern "C" fn egret_buffer() -> u32 {
    if cfg!(bad_offset) {
        return u32::MAX;
    }
    BUFFER.as_ptr() as u32
}

// SAFETY: This is the only implementation of this export in the test guest.
#[unsafe(no_mangle)]
pub extern "C" fn egret_advance(count: u32) -> u32 {
    if cfg!(bad_count) {
        return count + 1;
    }
    if cfg!(bad_position) {
        BUFFER[0].store(1001, Ordering::Relaxed);
        return count;
    }
    loop {
        core::hint::spin_loop();
    }
}
