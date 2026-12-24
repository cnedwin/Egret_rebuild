// SPDX-License-Identifier: Apache-2.0
//! The iOS static decoder requires heap storage and scalar math, but no file
//! access. Keep the standard panic hook's on-device symbolizer out of this
//! library. The player uses its matching dSYM for offline crash diagnosis.
use alloc::{boxed::Box, vec::Vec};
use core::{
    alloc::{GlobalAlloc, Layout},
    cell::UnsafeCell,
    ffi::{c_int, c_void},
    marker::PhantomData,
    ops::{Deref, DerefMut},
    ptr,
    sync::atomic::{AtomicPtr, Ordering},
};

extern "C" {
    fn malloc(size: usize) -> *mut c_void;
    fn calloc(n: usize, size: usize) -> *mut c_void;
    fn realloc(ptr: *mut c_void, size: usize) -> *mut c_void;
    fn posix_memalign(out: *mut *mut c_void, alignment: usize, size: usize) -> c_int;
    fn free(ptr: *mut c_void);
    #[cfg(not(test))]
    fn abort() -> !;
    fn ceil(x: f64) -> f64;
    fn ceilf(x: f32) -> f32;
    fn floor(x: f64) -> f64;
    fn floorf(x: f32) -> f32;
    fn round(x: f64) -> f64;
    fn roundf(x: f32) -> f32;
    fn sqrt(x: f64) -> f64;
    fn sqrtf(x: f32) -> f32;
    fn truncf(x: f32) -> f32;
    fn pow(x: f64, exponent: f64) -> f64;
    fn powf(x: f32, exponent: f32) -> f32;
    fn expf(x: f32) -> f32;
    fn log10f(x: f32) -> f32;
    fn os_unfair_lock_lock(lock: *mut u32);
    fn os_unfair_lock_trylock(lock: *mut u32) -> bool;
    fn os_unfair_lock_unlock(lock: *mut u32);
}

#[cfg(not(test))]
#[panic_handler]
fn abort_on_panic(_: &core::panic::PanicInfo<'_>) -> ! {
    // SAFETY: libSystem abort never returns or unwinds into the C caller.
    unsafe { abort() }
}

#[cfg(not(test))]
#[global_allocator]
static HEAP: DarwinHeap = DarwinHeap;

struct DarwinHeap;
const BASIC_ALIGNMENT: usize = core::mem::align_of::<usize>();

// SAFETY: GlobalAlloc supplies a nonempty Layout with power-of-two alignment.
// libSystem malloc/calloc/realloc provide at least word alignment. A stronger
// alignment is also a valid multiple of sizeof(void*) for posix_memalign.
// All successful allocations, including aligned ones, are released with free.
unsafe impl GlobalAlloc for DarwinHeap {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        if layout.align() <= BASIC_ALIGNMENT {
            return unsafe { malloc(layout.size()).cast() };
        }
        let mut out = ptr::null_mut();
        if unsafe { posix_memalign(&mut out, layout.align(), layout.size()) } != 0 {
            return ptr::null_mut();
        }
        out.cast()
    }

    unsafe fn alloc_zeroed(&self, layout: Layout) -> *mut u8 {
        if layout.align() <= BASIC_ALIGNMENT {
            return unsafe { calloc(1, layout.size()).cast() };
        }
        let out = unsafe { self.alloc(layout) };
        if !out.is_null() {
            unsafe { out.write_bytes(0, layout.size()) };
        }
        out
    }

    unsafe fn realloc(&self, old: *mut u8, layout: Layout, size: usize) -> *mut u8 {
        if layout.align() <= BASIC_ALIGNMENT {
            return unsafe { realloc(old.cast(), size).cast() };
        }
        // SAFETY: the caller guarantees a valid new size at this alignment.
        // On allocation failure the original allocation still belongs to it.
        let new = unsafe { self.alloc(Layout::from_size_align_unchecked(size, layout.align())) };
        if !new.is_null() {
            unsafe {
                ptr::copy_nonoverlapping(old, new, size.min(layout.size()));
                self.dealloc(old, layout);
            }
        }
        new
    }

    unsafe fn dealloc(&self, ptr: *mut u8, _: Layout) {
        unsafe { free(ptr.cast()) };
    }
}

/// The C ABI borrows one immutable 64 KiB color table for the process lifetime.
pub(crate) fn shared_codes() -> &'static [u8] {
    static CODES: AtomicPtr<Vec<u8>> = AtomicPtr::new(ptr::null_mut());
    let mut table = CODES.load(Ordering::Acquire);
    if table.is_null() {
        let candidate = Box::into_raw(Box::new(crate::project_color::build_codes()));
        table = match CODES.compare_exchange(ptr::null_mut(), candidate, Ordering::AcqRel, Ordering::Acquire) {
            Ok(_) => candidate,
            Err(published) => {
                // SAFETY: the losing candidate was never published or borrowed.
                unsafe { drop(Box::from_raw(candidate)) };
                published
            }
        };
    }
    // SAFETY: the winning box is never changed, replaced or freed. Readers
    // either created its value or acquired the completed initialization.
    unsafe { &*table }
}

/// The lock of the audio mixer. A thread that waits for it lends its priority to the one that holds it, and the audio
/// callback only tries it.
pub(crate) struct Lock<T> {
    // An os_unfair_lock is 32 bits, and zero is OS_UNFAIR_LOCK_INIT.
    raw: UnsafeCell<u32>,
    value: UnsafeCell<T>,
}
// SAFETY: the value is reached through a guard only, which one thread at a time holds.
unsafe impl<T: Send> Send for Lock<T> {}
unsafe impl<T: Send> Sync for Lock<T> {}
/// The thread that took the lock gives it back, so a guard stays with it.
pub(crate) struct Held<'a, T>(&'a Lock<T>, PhantomData<*const ()>);
impl<T> Lock<T> {
    pub(crate) const fn new(value: T) -> Self {
        Self { raw: UnsafeCell::new(0), value: UnsafeCell::new(value) }
    }
    pub(crate) fn lock(&self) -> Held<'_, T> {
        // SAFETY: the lock lives as long as self, and is moved only while nobody borrows it.
        unsafe { os_unfair_lock_lock(self.raw.get()) };
        Held(self, PhantomData)
    }
    pub(crate) fn try_lock(&self) -> Option<Held<'_, T>> {
        // SAFETY: as above.
        unsafe { os_unfair_lock_trylock(self.raw.get()) }.then(|| Held(self, PhantomData))
    }
}
impl<T> Deref for Held<'_, T> {
    type Target = T;
    // SAFETY: this guard holds the lock.
    fn deref(&self) -> &T { unsafe { &*self.0.value.get() } }
}
impl<T> DerefMut for Held<'_, T> {
    // SAFETY: this guard holds the lock.
    fn deref_mut(&mut self) -> &mut T { unsafe { &mut *self.0.value.get() } }
}
impl<T> Drop for Held<'_, T> {
    // SAFETY: this thread took the lock with this guard.
    fn drop(&mut self) { unsafe { os_unfair_lock_unlock(self.0.raw.get()) } }
}

// SAFETY: these public libSystem math functions take scalars by value, have
// no pointer requirements and use the same C float and double ABI as Rust.
pub(crate) trait Float32 {
    fn ceil(self) -> f32;
    fn floor(self) -> f32;
    fn round(self) -> f32;
    fn sqrt(self) -> f32;
    fn fract(self) -> f32;
    fn exp(self) -> f32;
    fn log10(self) -> f32;
    fn powf(self, exponent: f32) -> f32;
}
impl Float32 for f32 {
    fn ceil(self) -> f32 { unsafe { ceilf(self) } }
    fn floor(self) -> f32 { unsafe { floorf(self) } }
    fn round(self) -> f32 { unsafe { roundf(self) } }
    fn sqrt(self) -> f32 { unsafe { sqrtf(self) } }
    fn fract(self) -> f32 { self - unsafe { truncf(self) } }
    fn exp(self) -> f32 { unsafe { expf(self) } }
    fn log10(self) -> f32 { unsafe { log10f(self) } }
    fn powf(self, exponent: f32) -> f32 { unsafe { powf(self, exponent) } }
}

pub(crate) trait Float64 {
    fn ceil(self) -> f64;
    fn floor(self) -> f64;
    fn round(self) -> f64;
    fn sqrt(self) -> f64;
    fn powf(self, exponent: f64) -> f64;
}
impl Float64 for f64 {
    fn ceil(self) -> f64 { unsafe { ceil(self) } }
    fn floor(self) -> f64 { unsafe { floor(self) } }
    fn round(self) -> f64 { unsafe { round(self) } }
    fn sqrt(self) -> f64 { unsafe { sqrt(self) } }
    fn powf(self, exponent: f64) -> f64 { unsafe { pow(self, exponent) } }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn native_heap_keeps_alignment_and_bytes_on_resize() {
        for align in [1, 8, 16, 64, 4096] {
            let original = Layout::from_size_align(103, align).unwrap();
            let grown = Layout::from_size_align(271, align).unwrap();
            // SAFETY: All layouts are nonempty and the matching allocation is still live.
            unsafe {
                let p = DarwinHeap.alloc_zeroed(original);
                assert!(!p.is_null());
                assert_eq!(p as usize % align, 0);
                assert_eq!(core::slice::from_raw_parts(p, 103), &[0; 103]);
                p.write_bytes(37, 103);
                let q = DarwinHeap.realloc(p, original, grown.size());
                assert!(!q.is_null());
                assert_eq!(q as usize % align, 0);
                assert_eq!(core::slice::from_raw_parts(q, 103), &[37; 103]);
                let smaller = Layout::from_size_align(41, align).unwrap();
                let r = DarwinHeap.realloc(q, grown, smaller.size());
                assert!(!r.is_null());
                assert_eq!(r as usize % align, 0);
                assert_eq!(core::slice::from_raw_parts(r, 41), &[37; 41]);
                DarwinHeap.dealloc(r, smaller);
            }
        }
    }

    #[test]
    fn shared_color_table_matches_every_std_code_across_readers() {
        let expected = crate::project_color::premultiplied_codes();
        let barrier = std::sync::Barrier::new(8);
        std::thread::scope(|scope| {
            let threads: Vec<_> = (0..8).map(|_| scope.spawn(|| {
                barrier.wait();
                let table = shared_codes();
                assert_eq!(table, expected);
                table.as_ptr() as usize
            })).collect();
            for handle in threads {
                assert_eq!(handle.join().unwrap(), shared_codes().as_ptr() as usize);
            }
        });
    }

    #[test]
    fn the_lock_lets_one_thread_at_a_time_to_its_value() {
        let lock = Lock::new(0);
        std::thread::scope(|scope| {
            for _ in 0..8 {
                scope.spawn(|| (0..10_000).for_each(|_| *lock.lock() += 1));
            }
        });
        let held = lock.lock();
        assert_eq!(*held, 80_000);
        std::thread::scope(|scope| scope.spawn(|| assert!(lock.try_lock().is_none())).join().unwrap());
        drop(held);
        assert!(lock.try_lock().is_some());
    }

    #[test]
    fn system_math_matches_std_on_color_and_geometry_boundaries() {
        for value in [-0.5f32, -0., 0., 0.125, 0.5, 1.5, 8., 255., 4096.] {
            assert_eq!(Float32::ceil(value).to_bits(), value.ceil().to_bits());
            assert_eq!(Float32::floor(value).to_bits(), value.floor().to_bits());
            assert_eq!(Float32::round(value).to_bits(), value.round().to_bits());
            assert_eq!(Float32::fract(value).to_bits(), value.fract().to_bits());
            assert_eq!(Float32::exp(value).to_bits(), value.exp().to_bits());
            assert_eq!(Float32::powf(10., value * 0.05), 10f32.powf(value * 0.05));
            if value > 0. {
                assert_eq!(Float32::log10(value).to_bits(), value.log10().to_bits());
            }
            let x = f64::from(value);
            assert_eq!(Float64::ceil(x).to_bits(), x.ceil().to_bits());
            assert_eq!(Float64::floor(x).to_bits(), x.floor().to_bits());
            assert_eq!(Float64::round(x).to_bits(), x.round().to_bits());
            if value >= 0. {
                assert_eq!(Float32::sqrt(value).to_bits(), value.sqrt().to_bits());
                assert_eq!(Float64::sqrt(x).to_bits(), x.sqrt().to_bits());
            }
        }
        for byte in 0..=255 {
            let x = f64::from(byte) / 255.;
            for exponent in [2.4, 1. / 2.4] {
                assert_eq!(Float64::powf(x, exponent), x.powf(exponent));
            }
        }
    }
}
