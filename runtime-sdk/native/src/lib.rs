// SPDX-License-Identifier: Apache-2.0
//! GLES executor for EGR1 baseline, EGR2/EGR3 quads, and EGR4 indexed textured meshes.

#![cfg_attr(all(target_os = "ios", panic = "abort", not(test)), no_std)]

#[cfg_attr(all(target_os = "ios", panic = "abort", not(test)), macro_use)]
extern crate alloc;

#[cfg(any(all(target_os = "ios", panic = "abort", not(test)), all(target_vendor = "apple", test)))]
mod ios_runtime;

mod chunk_base64;
#[cfg(any(test, target_os = "android", target_env = "ohos", feature = "desktop", feature = "gles-host-tests"))]
pub mod json;
#[cfg(any(test, target_os = "android", target_env = "ohos", feature = "gles-host-tests"))]
pub mod project_shader_store;
mod texture_etc2;
#[cfg(any(test, target_env = "ohos", feature = "desktop"))]
mod save_store;
#[cfg(feature = "desktop")]
pub use save_store::SaveStore as DesktopSaveStore;
#[cfg(feature = "desktop")]
pub mod save_timing;
#[cfg(any(test, target_env = "ohos", feature = "desktop"))]
mod save_ffi;
#[cfg(any(test, target_env = "ohos", target_os = "android", target_os = "ios", feature = "desktop", all(target_os = "macos", feature = "metal-host-tests")))]
mod audio_mixer;
#[cfg(any(test, target_os = "android", target_os = "ios", all(target_os = "macos", feature = "metal-host-tests"), feature = "desktop", feature = "gles-host-tests", target_env = "ohos"))]
mod frame;
#[cfg(any(test, target_os = "ios", all(target_os = "macos", feature = "metal-host-tests"), feature = "desktop"))]
mod frame_ffi;
#[cfg(any(target_os = "android", target_env = "ohos", feature = "gles-host-tests"))]
mod gl;
#[cfg(any(target_os = "android", target_env = "ohos", feature = "gles-host-tests"))]
mod gles;
#[cfg(any(test, target_os = "android", target_os = "ios", all(target_os = "macos", feature = "metal-host-tests"), feature = "desktop", feature = "gles-host-tests", target_env = "ohos"))]
mod project_color;
#[cfg(any(test, target_os = "android", target_os = "ios", all(target_os = "macos", feature = "metal-host-tests"), feature = "desktop", feature = "gles-host-tests", target_env = "ohos"))]
mod project_target_budget;
// Retained-layer wire/ownership contract is compiled ahead of opt-in GPU
// backends. It is not a host capability or renderer version on its own.
#[cfg(any(test, target_os = "android", target_os = "ios", all(target_os = "macos", feature = "metal-host-tests"), feature = "desktop", feature = "gles-host-tests", target_env = "ohos"))]
#[allow(dead_code)]
mod project_layers;
#[cfg(any(test, target_os = "android", target_os = "ios", all(target_os = "macos", feature = "metal-host-tests"), feature = "desktop", feature = "gles-host-tests", target_env = "ohos"))]
mod coded_color_frame;
#[cfg(any(test, target_os = "ios", all(target_os = "macos", feature = "metal-host-tests"), feature = "desktop"))]
mod project_layer_ffi;
#[cfg(any(target_os = "android", target_env = "ohos", feature = "gles-host-tests"))]
mod project_gles;
#[cfg(any(test, target_os = "android", target_os = "ios", all(target_os = "macos", feature = "metal-host-tests"), feature = "desktop", feature = "gles-host-tests", target_env = "ohos"))]
mod world_frame;
#[cfg(any(test, target_os = "android", target_os = "ios", all(target_os = "macos", feature = "metal-host-tests"), feature = "desktop", feature = "gles-host-tests", target_env = "ohos"))]
mod world_post;
mod world_depth_post;
mod world_metal_source;
#[cfg(any(test, target_os = "android", target_os = "ios", all(target_os = "macos", feature = "metal-host-tests"), feature = "desktop", feature = "gles-host-tests", target_env = "ohos"))]
mod world_shader;
#[cfg(any(test, target_os = "ios", all(target_os = "macos", feature = "metal-host-tests"), feature = "desktop"))]
mod world_ffi;
#[cfg(any(target_os = "android", target_env = "ohos", feature = "gles-host-tests"))]
mod world_gles;
#[cfg(test)]
mod world_instance_upload;

/// Catch unwinding panics at `extern "C"` boundaries and return a deterministic error sentinel.
#[inline]
#[allow(dead_code)]
pub(crate) fn ffi_guard<T>(fallback: T, body: impl FnOnce() -> T) -> T {
    // The iOS player aborts on panic, so there is no unwinding to catch.
    #[cfg(all(target_os = "ios", panic = "abort", not(test)))]
    {
        let result = body();
        drop(fallback);
        result
    }
    #[cfg(not(all(target_os = "ios", panic = "abort", not(test))))]
    {
        std::panic::catch_unwind(std::panic::AssertUnwindSafe(body)).unwrap_or(fallback)
    }
}

#[cfg(test)]
mod ffi_guard_tests {
    use super::ffi_guard;

    #[test]
    fn ffi_guard_preserves_normal_results_and_converts_panics_to_sentinels() {
        assert_eq!(ffi_guard(-1, || 42), 42);
        assert_eq!(ffi_guard(1, || -> i32 { panic!("simulated ffi fault") }), 1);
        assert!(ffi_guard(std::ptr::null_mut::<u8>(), || -> *mut u8 {
            panic!("simulated allocation fault")
        })
        .is_null());
    }
}
