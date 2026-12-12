// SPDX-License-Identifier: Apache-2.0
#![no_std]

use core::sync::atomic::{AtomicI32, Ordering};

const MAX_ROWS: usize = 256;
// The host writes [x, y, dx, dy] as little-endian i32 values between calls.
// Atomic cells allow safe interior mutation without requesting shared memory.
static BUFFER: [AtomicI32; 4 * MAX_ROWS] = [const { AtomicI32::new(0) }; 4 * MAX_ROWS];

#[panic_handler]
fn panic(_: &core::panic::PanicInfo<'_>) -> ! {
    core::arch::wasm32::unreachable()
}

// SAFETY: This standalone guest defines each ABI export exactly once.
#[unsafe(no_mangle)]
pub extern "C" fn egret_buffer() -> u32 {
    BUFFER.as_ptr() as u32
}

// SAFETY: This is the only implementation of egret_advance in the module.
#[unsafe(no_mangle)]
pub extern "C" fn egret_advance(count: u32) -> u32 {
    if !(1..=MAX_ROWS).contains(&(count as usize)) {
        return 0;
    }
    for row in BUFFER.as_chunks::<4>().0.iter().take(count as usize) {
        for axis in 0..2 {
            let position = row[axis].load(Ordering::Relaxed);
            let direction = row[axis + 2].load(Ordering::Relaxed);
            let next = (position + 8 * direction).clamp(0, 1000);
            row[axis].store(next, Ordering::Relaxed);
        }
    }
    count
}
