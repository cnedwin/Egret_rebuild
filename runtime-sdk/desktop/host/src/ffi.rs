// SPDX-License-Identifier: Apache-2.0
//! Mirrors of the shared C ABI in `runtime-sdk/native/include`. The desktop
//! host links the same Rust decoder and save store that the iOS host uses.
#![allow(dead_code)]
use std::ffi::c_void;

#[repr(C)]
pub struct EgretFrame2D {
    _private: [u8; 0],
}

#[repr(C)]
pub struct EgretSaveStore {
    _private: [u8; 0],
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Default)]
pub struct Vertex2D {
    pub position: [f32; 2],
    pub uv: [f32; 2],
    pub color: [u8; 4],
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Default)]
pub struct Draw2D {
    pub page: u32,
    pub first: u32,
    pub count: u32,
    pub opacity: f32,
    pub region: [f32; 4],
    pub scissor: [u32; 4],
}

#[repr(C)]
#[derive(Clone, Copy, Debug)]
pub struct Decoded2D {
    pub logical_size: [f32; 2],
    pub clear_rgba: [u8; 4],
    pub vertices: *const Vertex2D,
    pub draws: *const Draw2D,
    pub vertex_count: usize,
    pub draw_count: usize,
}

impl Default for Decoded2D {
    fn default() -> Self {
        Self { logical_size: [0.0; 2], clear_rgba: [0; 4], vertices: std::ptr::null(), draws: std::ptr::null(),
            vertex_count: 0, draw_count: 0 }
    }
}

pub const KIND_ARRAYS: u32 = 0;
pub const KIND_INDEXED: u32 = 1;
pub const KIND_ENTER: u32 = 2;
pub const KIND_EXIT: u32 = 3;
pub const POLICY_MULTIPLY: u32 = 4;
pub const POLICY_ADD: u32 = 8;
pub const POLICY_LINEAR: u32 = 16;
pub const POLICY_SCREEN: u32 = 512;

#[repr(C)]
#[derive(Clone, Copy, Debug, Default)]
pub struct Command2D {
    pub kind: u32,
    pub page: u32,
    pub first: u32,
    pub count: u32,
    pub policy: u32,
    pub opacity: f32,
    pub region: [f32; 4],
    pub scissor: [u32; 4],
    pub logical_trim: [i32; 4],
    pub turn: i32,
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Default)]
pub struct Effect2D {
    pub scissor: [u32; 4],
    pub blur_radius: [i32; 2],
    pub spread_radius: [i32; 2],
    pub shift: [i32; 2],
    pub has_matrix: u32,
    pub has_glow: u32,
    pub inner: u32,
    pub knockout: u32,
    pub outline: u32,
    pub glow_rgb: u32,
    pub strength: f32,
    pub alpha: f32,
    pub matrix: [f32; 20],
}

#[repr(C)]
#[derive(Clone, Copy, Debug)]
pub struct ProjectFrame2D {
    pub logical_size: [f32; 2],
    pub clear_rgba: [u8; 4],
    pub auxiliary_count: u32,
    pub vertices: *const Vertex2D,
    pub lights: *const [f32; 4],
    pub indices: *const u32,
    pub commands: *const Command2D,
    pub effects: *const Effect2D,
    pub vertex_count: usize,
    pub index_count: usize,
    pub command_count: usize,
    pub effect_count: usize,
}

impl Default for ProjectFrame2D {
    fn default() -> Self {
        Self { logical_size: [0.0; 2], clear_rgba: [0; 4], auxiliary_count: 0, vertices: std::ptr::null(),
            lights: std::ptr::null(), indices: std::ptr::null(), commands: std::ptr::null(),
            effects: std::ptr::null(), vertex_count: 0, index_count: 0, command_count: 0, effect_count: 0 }
    }
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Default)]
pub struct EffectMask2D {
    pub page: u32,
    pub inverse: [f32; 6],
    pub rect: [f32; 4],
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Default)]
pub struct AffineClip2D {
    pub inverse: [f32; 6],
    pub rect: [f32; 4],
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Default)]
pub struct DarkColor2D {
    pub rgb: [f32; 3],
}

#[repr(C)]
#[derive(Clone, Copy, Debug)]
pub struct MaterialTint2D {
    pub light: [f32; 4],
    pub dark: [f32; 3],
}

pub type SaveSink = extern "C" fn(*mut c_void, *const u8, usize) -> i32;

extern "C" {
    pub fn egret_frame2d_create() -> *mut EgretFrame2D;
    pub fn egret_frame2d_destroy(decoder: *mut EgretFrame2D);
    pub fn egret_frame2d_page(decoder: *mut EgretFrame2D, slot: u32, width: u32, height: u32) -> i32;
    pub fn egret_frame2d_decode(decoder: *mut EgretFrame2D, packet: *const u8, length: usize, width: u32,
        height: u32, out: *mut Decoded2D) -> i32;
    pub fn egret_frame2d_decode_project(decoder: *mut EgretFrame2D, packet: *const u8, length: usize,
        width: u32, height: u32, out: *mut ProjectFrame2D) -> i32;
    pub fn egret_frame2d_project_mask_version() -> u32;
    pub fn egret_frame2d_get_effect_mask(decoder: *const EgretFrame2D, effect_index: usize) -> *const EffectMask2D;
    pub fn egret_frame2d_project_clip_version() -> u32;
    pub fn egret_frame2d_project_tint_version() -> u32;
    pub fn egret_frame2d_project_tint_modes(decoder: *const EgretFrame2D) -> u32;
    pub fn egret_frame2d_get_vertex_darks(decoder: *const EgretFrame2D, count: *mut usize) -> *const DarkColor2D;
    pub fn egret_frame2d_get_command_tint(decoder: *const EgretFrame2D, command_index: usize) -> *const MaterialTint2D;
    pub fn egret_frame2d_get_command_clips(decoder: *const EgretFrame2D, command_index: usize, count: *mut usize)
        -> *const AffineClip2D;
    pub fn egret_frame2d_get_effect_clips(decoder: *const EgretFrame2D, effect_index: usize, count: *mut usize)
        -> *const AffineClip2D;
    pub fn egret_frame2d_premultiplied_codes() -> *const u8;

    pub fn egret_save_open(directory: *const u8, length: usize) -> *mut EgretSaveStore;
    pub fn egret_save_destroy(store: *mut EgretSaveStore);
    pub fn egret_save_read(store: *mut EgretSaveStore, key: *const u8, key_length: usize, sink: Option<SaveSink>,
        context: *mut c_void) -> i32;
    pub fn egret_save_write(store: *mut EgretSaveStore, key: *const u8, key_length: usize, value: *const u8,
        length: usize) -> i32;
    pub fn egret_save_remove(store: *mut EgretSaveStore, key: *const u8, key_length: usize) -> i32;
}

/// Borrow a decoder-owned array for the current frame.
pub unsafe fn slice<'a, T>(data: *const T, count: usize) -> &'a [T] {
    if data.is_null() || count == 0 { &[] } else { std::slice::from_raw_parts(data, count) }
}
