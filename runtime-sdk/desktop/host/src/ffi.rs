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
/// Draws indices of the shader frame, with a custom shader.
pub const KIND_SHADER: u32 = 4;
pub const POLICY_MULTIPLY: u32 = 4;
pub const POLICY_ADD: u32 = 8;
pub const POLICY_LINEAR: u32 = 16;
pub const POLICY_SCREEN: u32 = 512;
pub const POLICY_ERASE: u32 = 4096;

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

#[repr(C)]
#[derive(Clone, Copy, Debug, Default)]
pub struct ShaderVertex2D {
    pub position: [f32; 2],
    pub uv: [f32; 2],
    pub light: [f32; 4],
    pub dark: [f32; 3],
    pub row: u32,
    pub region: [f32; 4],
    pub logical_trim: [i32; 4],
    pub turn: i32,
}

pub const SHADER_SCREEN: u32 = 4;

#[repr(C)]
#[derive(Clone, Copy, Debug, Default)]
pub struct ShaderProgram2D {
    pub number: u32,
    pub stride: u32,
    pub flags: u32,
    pub textures: u32,
    pub columns: u32,
    pub rows: u32,
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Default)]
pub struct ShaderUse2D {
    pub program: u32,
    pub window: u32,
    pub row: u32,
    pub textures: [u32; 4],
    pub flags: u32,
    pub copies: u32,
    pub bounds: [f32; 4],
}

#[repr(C)]
#[derive(Clone, Copy, Debug)]
pub struct ShaderFrame2D {
    pub time: f32,
    pub reads_screen: u32,
    pub vertices: *const ShaderVertex2D,
    pub indices: *const u32,
    pub vectors: *const [f32; 4],
    pub programs: *const ShaderProgram2D,
    pub vertex_count: usize,
    pub index_count: usize,
    pub vector_count: usize,
    pub program_count: usize,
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
    pub fn egret_frame2d_project_shader_version() -> u32;
    pub fn egret_frame2d_get_shader_frame(decoder: *const EgretFrame2D) -> *const ShaderFrame2D;
    pub fn egret_frame2d_get_command_shader(decoder: *const EgretFrame2D, command_index: usize) -> *const ShaderUse2D;
    pub fn egret_frame2d_get_effect_shaders(decoder: *const EgretFrame2D, effect_index: usize, count: *mut usize)
        -> *const ShaderUse2D;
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

// World3D: mirrors of `runtime-sdk/native/include/egret_world3d.h`.

#[repr(C)]
pub struct EgretWorld3D {
    _private: [u8; 0],
}

#[repr(C)]
pub struct EgretLayerCache2D {
    _private: [u8; 0],
}

#[repr(C)]
#[derive(Clone, Copy, Debug)]
pub struct Geometry3D {
    pub id: u32,
    pub stride: u32,
    pub vertices: *const u8,
    pub indices: *const u8,
    pub vertex_bytes: usize,
    pub index_bytes: usize,
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Default)]
pub struct Material3D {
    pub vertex_colors: u32,
    pub normal_page: u32,
    pub metal_rough_page: u32,
    pub normal_scale: [f32; 2],
    pub emissive: [f32; 3],
}

#[repr(C)]
#[derive(Clone, Copy, Debug)]
pub struct Lighting3D {
    pub fog_density: f32,
    pub fog_color: [f32; 3],
    pub fill_direction: [f32; 3],
    pub fill_color: [f32; 3],
    pub point_count: u32,
    /// xyz, range, linear rgb; unused rows are zero.
    pub points: [[f32; 7]; 8],
}

#[repr(C)]
#[derive(Clone, Copy, Debug)]
pub struct TiledLights3D {
    pub tiles_x: u32,
    pub tiles_y: u32,
    pub tile_size: u32,
    pub tiled_count: u32,
    pub direct_count: u32,
    pub direct: [[f32; 7]; 8],
    pub texels: *const f32,
    pub float_count: usize,
    pub revision: u64,
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Ibl3D {
    pub cube_id: u32,
    pub cube_version: u32,
    pub edge: u32,
    pub flags: u32,
    pub scene_intensity: f32,
    pub faces: [u32; 6],
}

#[repr(C)]
#[derive(Clone, Copy, Debug)]
pub struct Shadow3D {
    pub map_size: u32,
    pub matrix: [f32; 16],
    pub bias: f32,
    pub normal_bias: f32,
    pub radius: f32,
}

#[repr(C)]
#[derive(Clone, Copy, Debug)]
pub struct AdvancedShadow3D {
    pub kind: u32,
    pub atlas_size: u32,
    pub tile_count: u32,
    pub main_point_index: u32,
    pub mirror_point_index: u32,
    pub camera_near: f32,
    pub cascade_splits: [f32; 4],
    pub view_depth_plane: [f32; 4],
    pub blend: f32,
}

#[repr(C)]
#[derive(Clone, Copy, Debug)]
pub struct AdvancedShadowTile3D {
    pub matrix: [f32; 16],
    pub bias: f32,
    pub normal_bias: f32,
    pub radius_pixels: f32,
}

#[repr(C)]
#[derive(Clone, Copy, Debug)]
pub struct Water3D {
    pub opaque_count: u32,
    pub row_count: u32,
    pub mirror_tone: u32,
    pub mirror_exposure: f32,
    pub view: [f32; 16],
    pub inverse_projection: [f32; 16],
}

#[repr(C)]
#[derive(Clone, Copy, Debug)]
pub struct WaterDraw3D {
    pub transmission: f32,
    pub ior: f32,
    pub thickness: f32,
    pub attenuation_distance: f32,
    pub softness: f32,
    pub attenuation: [f32; 3],
    pub uniforms: [f32; 16],
}

#[repr(C)]
#[derive(Clone, Copy, Debug)]
pub struct ThinTransmission3D {
    pub main_opaque_count: u32,
    pub mirror_opaque_count: u32,
    pub row_count: u32,
    pub main_samples: u32,
    pub mirror_samples: u32,
}

#[repr(C)]
#[derive(Clone, Copy, Debug)]
pub struct ThinTransmissionDraw3D {
    pub transmission: f32,
    pub ior: f32,
}

#[repr(C)]
#[derive(Clone, Copy, Debug)]
pub struct Billboard3D {
    pub rotation: f32,
    pub flags: u32,
}

#[repr(C)]
#[derive(Clone, Copy, Debug)]
pub struct SurfaceMaps3D {
    pub emissive_page: u32,
    pub occlusion_page: u32,
    pub occlusion_strength: f32,
}

#[repr(C)]
#[derive(Clone, Copy, Debug)]
pub struct Reflection3D {
    pub target_id: u32,
    pub target_version: u32,
    pub width: u32,
    pub height: u32,
    pub content_frame: u32,
    pub update: u32,
    pub shadows: u32,
    pub main_count: u32,
    pub view_projection: [f32; 16],
    pub eye: [f32; 3],
    pub mirror_count: u32,
    pub receiver_count: u32,
}

#[repr(C)]
#[derive(Clone, Copy, Debug)]
pub struct ReflectionReceiver3D {
    pub draw_index: u32,
    pub strength: f32,
    pub distortion: f32,
}

#[repr(C)]
#[derive(Clone, Copy, Debug)]
pub struct Draw3D {
    pub geometry: u32,
    pub page: u32,
    pub double_sided: u32,
    pub world: [f32; 16],
    pub albedo: [f32; 3],
    pub roughness: f32,
    pub metallic: f32,
}

#[repr(C)]
#[derive(Clone, Copy, Debug)]
pub struct Instance3D {
    pub group_id: u32,
    pub count: u32,
    pub matrix_start: u32,
    pub matrix_count: u32,
    pub color_start: u32,
    pub color_count: u32,
    pub matrices: *const f32,
    pub colors: *const f32,
}

#[repr(C)]
#[derive(Clone, Copy, Debug)]
pub struct Decoded3D {
    pub clear_rgba: [u8; 4],
    pub view_projection: [f32; 16],
    pub eye: [f32; 3],
    pub to_sun: [f32; 3],
    pub sun: [f32; 3],
    pub sky: [f32; 3],
    pub ground: [f32; 3],
    pub ambient: [f32; 3],
    pub geometries: *const Geometry3D,
    pub draws: *const Draw3D,
    pub geometry_count: usize,
    pub draw_count: usize,
    pub hud: Decoded2D,
}

impl Default for Decoded3D {
    fn default() -> Self {
        Self { clear_rgba: [0; 4], view_projection: [0.0; 16], eye: [0.0; 3], to_sun: [0.0; 3], sun: [0.0; 3],
            sky: [0.0; 3], ground: [0.0; 3], ambient: [0.0; 3], geometries: std::ptr::null(), draws: std::ptr::null(),
            geometry_count: 0, draw_count: 0, hud: Decoded2D::default() }
    }
}

#[repr(C)]
#[derive(Clone, Copy, Debug)]
pub struct WorldPost3D {
    pub flags: u32,
    pub levels: u32,
    pub exposure: f32,
    pub threshold: f32,
    pub knee: f32,
    pub intensity: f32,
    pub vignette: f32,
    pub brightness: f32,
    pub contrast: f32,
    pub saturation: f32,
}

#[repr(C)]
#[derive(Clone, Copy, Debug)]
pub struct DepthPost3D {
    pub flags: u32,
    pub inverse_projection: [f32; 16],
    pub ao: [f32; 3],
}

#[repr(C)]
#[derive(Clone, Copy, Debug)]
pub struct Sky3D {
    pub intensity: f32,
    pub has_mirror: u32,
    pub main_inverse: [f32; 16],
    pub mirror_inverse: [f32; 16],
}

impl Default for Sky3D {
    fn default() -> Self {
        Self { intensity: 0.0, has_mirror: 0, main_inverse: [0.0; 16], mirror_inverse: [0.0; 16] }
    }
}

extern "C" {
    pub fn egret_world3d_instancing_version() -> u32;
    pub fn egret_world3d_mixed_materials_version() -> u32;
    pub fn egret_world3d_composable_version() -> u32;
    pub fn egret_world3d_adaptive_sampler_version() -> u32;
    pub fn egret_world3d_segmented_geometry_version() -> u32;
    pub fn egret_world3d_create() -> *mut EgretWorld3D;
    pub fn egret_world3d_destroy(world: *mut EgretWorld3D);
    pub fn egret_world3d_stage_batch(world: *mut EgretWorld3D, packet: *const u8, length: usize,
        geometries: *mut *const Geometry3D, count: *mut usize) -> i32;
    pub fn egret_world3d_discard_batches(world: *mut EgretWorld3D);
    pub fn egret_world3d_decode_composable_metal_resident(world: *mut EgretWorld3D, pages: *mut EgretFrame2D,
        cache: *const EgretLayerCache2D, packet: *const u8, length: usize, width: u32, height: u32,
        out: *mut Decoded3D) -> i32;
    pub fn egret_world3d_get_material(world: *const EgretWorld3D, draw: usize) -> *const Material3D;
    pub fn egret_world3d_get_blend(world: *const EgretWorld3D, draw: usize, opacity: *mut f32) -> i32;
    pub fn egret_world3d_get_material_modes(world: *const EgretWorld3D, draw: usize, cutoff: *mut f32) -> i32;
    pub fn egret_world3d_get_project_hud(world: *const EgretWorld3D) -> *const ProjectFrame2D;
    pub fn egret_world3d_get_layered_hud(world: *const EgretWorld3D, count: *mut usize) -> *const c_void;
    pub fn egret_world3d_get_lighting(world: *const EgretWorld3D) -> *const Lighting3D;
    pub fn egret_world3d_get_tiled_lights(world: *const EgretWorld3D, mirror: u32) -> *const TiledLights3D;
    pub fn egret_world3d_get_shadow(world: *const EgretWorld3D) -> *const Shadow3D;
    pub fn egret_world3d_get_advanced_shadow(world: *const EgretWorld3D) -> *const AdvancedShadow3D;
    pub fn egret_world3d_get_advanced_shadow_tile(world: *const EgretWorld3D, slot: usize) -> *const AdvancedShadowTile3D;
    pub fn egret_world3d_get_advanced_shadow_mask(world: *const EgretWorld3D, draw: usize) -> i32;
    pub fn egret_world3d_get_uv_transform(world: *const EgretWorld3D, draw: usize) -> *const f32;
    pub fn egret_world3d_get_billboard(world: *const EgretWorld3D, draw: usize) -> *const Billboard3D;
    pub fn egret_world3d_get_billboard_basis(world: *const EgretWorld3D, mirror: u32) -> *const f32;
    pub fn egret_world3d_get_depth_write(world: *const EgretWorld3D, draw: usize) -> i32;
    pub fn egret_world3d_get_draw_shadow(world: *const EgretWorld3D, draw: usize) -> i32;
    pub fn egret_world3d_get_post(world: *const EgretWorld3D) -> *const WorldPost3D;
    pub fn egret_world3d_get_metal_hook_count(world: *const EgretWorld3D) -> usize;
    pub fn egret_world3d_get_metal_post_source(world: *const EgretWorld3D, length: *mut usize) -> *const u8;
    pub fn egret_world3d_get_depth_post(world: *const EgretWorld3D) -> *const DepthPost3D;
    pub fn egret_world3d_get_surface_maps(world: *const EgretWorld3D, draw: usize) -> *const SurfaceMaps3D;
    pub fn egret_world3d_get_reflection(world: *const EgretWorld3D) -> *const Reflection3D;
    pub fn egret_world3d_get_reflection_draw(world: *const EgretWorld3D, ordinal: usize) -> u32;
    pub fn egret_world3d_get_reflection_receiver(world: *const EgretWorld3D, ordinal: usize)
        -> *const ReflectionReceiver3D;
    pub fn egret_world3d_get_samplers(world: *const EgretWorld3D, draw: usize) -> *const u32;
    pub fn egret_world3d_get_linear_fog(world: *const EgretWorld3D, near_far: *mut f32) -> i32;
    pub fn egret_world3d_get_sky(world: *const EgretWorld3D, sky: *mut Sky3D) -> i32;
    pub fn egret_world3d_get_draw_fog(world: *const EgretWorld3D, draw: usize) -> i32;
    pub fn egret_world3d_get_water(world: *const EgretWorld3D) -> *const Water3D;
    pub fn egret_world3d_get_water_draw(world: *const EgretWorld3D, draw: usize) -> *const WaterDraw3D;
    pub fn egret_world3d_get_thin_transmission(world: *const EgretWorld3D) -> *const ThinTransmission3D;
    pub fn egret_world3d_get_thin_transmission_draw(world: *const EgretWorld3D, draw: usize)
        -> *const ThinTransmissionDraw3D;
    pub fn egret_world3d_finish_resident(world: *mut EgretWorld3D, accepted: u32);
    pub fn egret_world3d_reset_resident(world: *mut EgretWorld3D);
    pub fn egret_world3d_instance_row_limit(world: *const EgretWorld3D) -> u32;
    pub fn egret_world3d_get_ibl(world: *const EgretWorld3D) -> *const Ibl3D;
    pub fn egret_world3d_get_ibl_material(world: *const EgretWorld3D, draw: usize, intensity: *mut f32,
        flags: *mut u32) -> i32;
    pub fn egret_world3d_get_instances(world: *const EgretWorld3D, draw: usize) -> *const Instance3D;
    pub fn egret_world3d_get_palette(world: *const EgretWorld3D, draw: usize, count: *mut usize) -> *const f32;
}

/// Borrow a decoder-owned array for the current frame.
pub unsafe fn slice<'a, T>(data: *const T, count: usize) -> &'a [T] {
    if data.is_null() || count == 0 { &[] } else { std::slice::from_raw_parts(data, count) }
}
