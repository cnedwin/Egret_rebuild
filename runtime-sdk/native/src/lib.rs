// SPDX-License-Identifier: Apache-2.0
//! GLES executor for EGR1 baseline, EGR2/EGR3 quads, and EGR4 indexed textured meshes.

mod chunk_base64;
mod texture_etc2;
#[cfg(any(test, target_env = "ohos"))]
mod save_store;
#[cfg(any(test, target_env = "ohos"))]
mod save_ffi;
#[cfg(any(test, target_env = "ohos", target_os = "android"))]
mod audio_mixer;
#[cfg(any(test, target_os = "android", target_os = "ios", all(target_os = "macos", feature = "metal-host-tests"), target_env = "ohos"))]
mod frame;
#[cfg(any(test, target_os = "ios", all(target_os = "macos", feature = "metal-host-tests")))]
mod frame_ffi;
#[cfg(any(target_os = "android", target_env = "ohos"))]
mod gl;
#[cfg(any(target_os = "android", target_env = "ohos"))]
mod gles;
#[cfg(any(test, target_os = "android", target_os = "ios", all(target_os = "macos", feature = "metal-host-tests"), target_env = "ohos"))]
mod project_color;
#[cfg(any(test, target_os = "android", target_os = "ios", all(target_os = "macos", feature = "metal-host-tests"), target_env = "ohos"))]
mod project_target_budget;
// Retained-layer wire/ownership contract is compiled ahead of opt-in GPU
// backends. It is not a host capability or renderer version on its own.
#[cfg(any(test, target_os = "android", target_os = "ios", all(target_os = "macos", feature = "metal-host-tests"), target_env = "ohos"))]
#[allow(dead_code)]
mod project_layers;
#[cfg(any(test, target_os = "android", target_os = "ios", all(target_os = "macos", feature = "metal-host-tests"), target_env = "ohos"))]
mod coded_color_frame;
#[cfg(any(test, target_os = "ios", all(target_os = "macos", feature = "metal-host-tests")))]
mod project_layer_ffi;
#[cfg(any(target_os = "android", target_env = "ohos"))]
mod project_gles;
#[cfg(any(test, target_os = "android", target_os = "ios", all(target_os = "macos", feature = "metal-host-tests"), target_env = "ohos"))]
mod world_frame;
#[cfg(any(test, target_os = "android", target_os = "ios", all(target_os = "macos", feature = "metal-host-tests"), target_env = "ohos"))]
mod world_post;
mod world_depth_post;
mod world_metal_source;
#[cfg(any(test, target_os = "android", target_os = "ios", all(target_os = "macos", feature = "metal-host-tests"), target_env = "ohos"))]
mod world_shader;
#[cfg(any(test, target_os = "ios", all(target_os = "macos", feature = "metal-host-tests")))]
mod world_ffi;
#[cfg(any(target_os = "android", target_env = "ohos"))]
mod world_gles;
#[cfg(test)]
mod world_instance_upload;
