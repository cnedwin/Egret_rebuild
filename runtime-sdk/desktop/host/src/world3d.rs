// SPDX-License-Identifier: Apache-2.0
//! World3D on the desktop: a wgpu port of runtime-sdk/ios/app/MetalWorld.m.
//! The shared Rust decoder validates each composable E3DB packet and decides
//! what stays resident; this module uploads meshes and instance rows, draws
//! the shadow atlas, the mirror and main passes, the sky and the World3D post
//! chain, and keeps what a frame made only when the host accepts that frame.
//!
//! The shaders are WGSL ports of World.metal: world.wgsl for the surfaces and
//! world_post.wgsl for the sky and the post chain. Every surface and shadow
//! pipeline shares one layout: group 0 holds what a pass shares, group 1 the
//! per-draw uniform records at dynamic offsets, and group 2 the mesh, the
//! instance rows, the material pages and their samplers. A frame is planned
//! first, its records are uploaded once, and then its passes are recorded.
use crate::ffi::*;
use crate::mips::{full_chain, Mips};
use crate::render2d::Page;
use std::collections::HashMap;
use std::rc::Rc;
use wgpu::util::DeviceExt;

/// The linear scene a World3D post chain reads, and its bloom pyramid.
const HDR_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Rgba16Float;
/// Planar reflections and their scene copies, as on iOS.
const MIRROR_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Rgba8UnormSrgb;
/// The display-encoded intermediate FXAA reads, and the occlusion target.
const LDR_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Rgba8Unorm;
const DEPTH_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Depth32Float;
const PARAMS_SIZE: u64 = 480;
const EXTRA_SIZE: u64 = 224;
const LIGHTING_SIZE: u64 = 352;
const SHADOW_SIZE: u64 = 448;
const SKY_SIZE: u64 = 80;
const DOWN_SIZE: u64 = 32;
const AO_SIZE: u64 = 96;
const COMPOSE_SIZE: u64 = 48;
const MAX_JOINTS: usize = 56;
const MAX_SAMPLERS: usize = 65;
/// Trilinear material samplers filter with at least this anisotropy on the
/// PC, above what a game asks for on phones and the web.
const PC_ANISOTROPY: u16 = 16;
/// The PC host draws shadow maps this many times the size the game asks for;
/// the filter keeps the same reach in the light's space with more taps.
const PC_SHADOW_BOOST: u32 = 2;
/// The PC host draws the mirror image up to this many times the size the
/// game asks for, about as sharp as the stage it is seen in.
const PC_REFLECTION_BOOST: u32 = 4;
/// The largest boosted shadow atlas edge.
const PC_SHADOW_LIMIT: u32 = 8192;

#[repr(C)]
#[derive(Clone, Copy, Default)]
struct WorldParams {
    view_projection: [f32; 16],
    model: [f32; 16],
    eye: [f32; 4],
    to_sun: [f32; 4],
    sun: [f32; 4],
    sky: [f32; 4],
    ground: [f32; 4],
    ambient: [f32; 4],
    albedo_roughness: [f32; 4],
    emissive: [f32; 4],
    environment: [f32; 4],
    uv_row0: [f32; 4],
    uv_row1: [f32; 4],
    billboard_right: [f32; 4],
    billboard_up: [f32; 4],
    billboard_back: [f32; 4],
    billboard_state: [f32; 4],
    mirror_tone: [f32; 4],
    normal_scale: [f32; 2],
    reflection_factors: [f32; 2],
    metallic: f32,
    blend_opacity: f32,
    alpha_cutoff: f32,
    occlusion_strength: f32,
    stride: u32,
    skinned: u32,
    tint: u32,
    metal_map: u32,
    normal_map: u32,
    instanced: u32,
    instance_colors: u32,
    material_modes: u32,
    fog_enabled: u32,
    shadow_receiver: u32,
    emissive_map: u32,
    occlusion_map: u32,
    scene_linear: u32,
    mirror_pass: u32,
    palette_start: u32,
    reserved: u32,
}

#[repr(C)]
#[derive(Clone, Copy, Default)]
struct WorldLighting {
    fog_color_density: [f32; 4],
    fill_direction: [f32; 4],
    fill_color: [f32; 4],
    point_at: [[f32; 4]; 8],
    point_color: [[f32; 4]; 8],
    tiled_grid: [u32; 4],
    linear_fog: [f32; 4],
    point_count: u32,
    reserved: [u32; 3],
}

#[repr(C)]
#[derive(Clone, Copy, Default)]
struct WorldShadow {
    matrices: [[f32; 16]; 4],
    factors: [[f32; 4]; 4],
    rects: [[f32; 4]; 4],
    splits: [f32; 4],
    view_depth_plane: [f32; 4],
    selection: [f32; 4],
    info: [u32; 4],
}

#[repr(C)]
#[derive(Clone, Copy, Default)]
struct WorldWater {
    view: [f32; 16],
    inverse_projection: [f32; 16],
    refraction: [f32; 4],
    attenuation: [f32; 4],
    uniforms: [f32; 16],
}

#[repr(C)]
#[derive(Clone, Copy, Default)]
struct SkyParams {
    inverse_view_projection: [f32; 16],
    output: [f32; 4],
}

#[repr(C)]
#[derive(Clone, Copy, Default)]
struct DownParams {
    bloom: [f32; 4],
    extract: u32,
    reserved: [u32; 3],
}

#[repr(C)]
#[derive(Clone, Copy, Default)]
struct AoParams {
    inverse_projection: [f32; 16],
    ao: [f32; 4],
    texel: [f32; 2],
    reserved: [f32; 2],
}

#[repr(C)]
#[derive(Clone, Copy, Default)]
struct ComposeParams {
    grading: [f32; 4],
    finish: [f32; 2],
    levels: u32,
    encode_display: u32,
    texel: [f32; 2],
    ao_enabled: u32,
    reserved: u32,
}

const _: () = {
    assert!(std::mem::size_of::<WorldParams>() == PARAMS_SIZE as usize);
    assert!(std::mem::size_of::<WorldLighting>() == LIGHTING_SIZE as usize);
    assert!(std::mem::size_of::<WorldShadow>() == SHADOW_SIZE as usize);
    assert!(std::mem::size_of::<WorldWater>() == EXTRA_SIZE as usize);
    assert!(std::mem::size_of::<SkyParams>() == SKY_SIZE as usize);
    assert!(std::mem::size_of::<DownParams>() == DOWN_SIZE as usize);
    assert!(std::mem::size_of::<AoParams>() == AO_SIZE as usize);
    assert!(std::mem::size_of::<ComposeParams>() == COMPOSE_SIZE as usize);
};

fn bytes_of<T: Copy>(value: &T) -> &[u8] {
    unsafe { std::slice::from_raw_parts(value as *const T as *const u8, std::mem::size_of::<T>()) }
}

fn direction(value: [f32; 3]) -> [f32; 4] {
    [value[0], value[1], value[2], 0.0]
}

fn determinant(m: &[f32; 16]) -> f32 {
    let (a, b, c) = ([m[0], m[1], m[2]], [m[4], m[5], m[6]], [m[8], m[9], m[10]]);
    a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])
}

/// A uniform arena for one frame: every record starts on the device's
/// uniform offset alignment.
struct Arena {
    bytes: Vec<u8>,
    alignment: u64,
}

impl Arena {
    fn record<T: Copy>(&mut self, value: &T) -> u32 {
        let at = (self.bytes.len() as u64).div_ceil(self.alignment) * self.alignment;
        self.bytes.resize(at as usize, 0);
        self.bytes.extend_from_slice(bytes_of(value));
        at as u32
    }
    fn finish(&mut self) {
        // Every binding at any record may read its full declared size.
        let end = (self.bytes.len() as u64).div_ceil(self.alignment) * self.alignment + PARAMS_SIZE;
        self.bytes.resize(end as usize, 0);
    }
}

/// A device buffer that only grows.
struct Lane {
    buffer: Option<wgpu::Buffer>,
    usage: wgpu::BufferUsages,
    label: &'static str,
}

impl Lane {
    fn new(label: &'static str, usage: wgpu::BufferUsages) -> Self {
        Self { buffer: None, usage: usage | wgpu::BufferUsages::COPY_DST, label }
    }
    fn write(&mut self, device: &wgpu::Device, queue: &wgpu::Queue, bytes: &[u8]) -> wgpu::Buffer {
        let size = (bytes.len() as u64).max(256).next_multiple_of(4);
        if self.buffer.as_ref().is_none_or(|buffer| buffer.size() < size) {
            self.buffer = Some(device.create_buffer(&wgpu::BufferDescriptor {
                label: Some(self.label), size: size.next_power_of_two(), usage: self.usage, mapped_at_creation: false,
            }));
        }
        let buffer = self.buffer.clone().unwrap();
        if !bytes.is_empty() {
            queue.write_buffer(&buffer, 0, bytes);
        }
        buffer
    }
}

struct Target {
    texture: wgpu::Texture,
    view: wgpu::TextureView,
    width: u32,
    height: u32,
}

fn target(device: &wgpu::Device, label: &'static str, width: u32, height: u32, format: wgpu::TextureFormat,
    usage: wgpu::TextureUsages) -> Target {
    let texture = device.create_texture(&wgpu::TextureDescriptor {
        label: Some(label),
        size: wgpu::Extent3d { width, height, depth_or_array_layers: 1 },
        mip_level_count: 1, sample_count: 1, dimension: wgpu::TextureDimension::D2, format, usage,
        view_formats: &[],
        texture_binding_view_dimension: None,
    });
    let view = texture.create_view(&Default::default());
    Target { texture, view, width, height }
}

const ATTACHMENT: wgpu::TextureUsages = wgpu::TextureUsages::RENDER_ATTACHMENT.union(wgpu::TextureUsages::TEXTURE_BINDING)
    .union(wgpu::TextureUsages::COPY_SRC);
const COPY: wgpu::TextureUsages = wgpu::TextureUsages::TEXTURE_BINDING.union(wgpu::TextureUsages::COPY_DST);

struct Mesh {
    vertices: wgpu::Buffer,
    indices: wgpu::Buffer,
    /// Bytes per vertex.
    stride: u32,
    index_count: u32,
    vertex_bytes: Box<[u8]>,
    index_bytes: Box<[u8]>,
    serial: u64,
}

struct Instances {
    matrices: wgpu::Buffer,
    colors: Option<wgpu::Buffer>,
    count: u32,
    serial: u64,
}

struct Environment {
    view: wgpu::TextureView,
    sampler: wgpu::Sampler,
    descriptor: Ibl3D,
    levels: u32,
}

struct Reflection {
    color: Target,
    depth: Target,
    id: u32,
    version: u32,
}

struct PostTargets {
    scene: Target,
    ldr: Option<Target>,
    ao: Option<Target>,
    pyramid: Vec<Target>,
}

#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
enum Variant {
    Base,
    Water,
    Thin,
}

#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
struct ColorKey {
    variant: Variant,
    format: wgpu::TextureFormat,
    /// 0 opaque, 1 alpha, 2 additive.
    blend: u8,
    depth_write: bool,
    cull: bool,
    clockwise: bool,
}

#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
enum PostKind {
    Ao,
    Down,
    Up,
    Compose,
    Fxaa,
}

#[derive(Clone, Copy, PartialEq, Eq, Hash)]
struct ResourceKey {
    mesh: u64,
    instances: u64,
    pages: [u64; 5],
    samplers: [u32; 5],
}

/// What a draw records, after planning.
struct DrawStep {
    key: ColorKey,
    params: u32,
    extra: u32,
    resources: usize,
    mesh: Rc<Mesh>,
    instances: u32,
    sky_before: bool,
}

/// One main or mirror pass phase: the opaque prefix of a scene-copy pass,
/// its suffix, or a whole pass.
struct PassStep {
    mirror: bool,
    suffix: bool,
    linear: bool,
    format: wgpu::TextureFormat,
    lights: u32,
    shadow: u32,
    tiles: Option<wgpu::Buffer>,
    sky: Option<u32>,
    sky_after: bool,
    store_depth: bool,
    draws: Vec<DrawStep>,
    /// After a prefix: copy its color, and with water its depth, for the suffix.
    snapshot: Option<bool>,
}

struct ShadowTile {
    viewport: Option<[u32; 4]>,
    draws: Vec<(u32, usize, Rc<Mesh>, u32)>,
}

/// Counters of the most recent accepted World3D frame.
#[derive(Clone, Copy, Debug, Default)]
pub struct WorldStats {
    pub draws: u32,
    pub shadow_draws: u32,
    pub shadow_tiles: u32,
    pub sky_draws: u32,
    pub instanced_draws: u32,
    pub passes: u32,
    pub post_passes: u32,
    pub meshes: u32,
    pub instance_groups: u32,
    pub uploaded_geometry_bytes: u64,
    pub uploaded_instance_bytes: u64,
}

/// One World3D frame to encode.
pub struct Frame<'a> {
    pub decoder: *mut EgretWorld3D,
    pub world: &'a Decoded3D,
    pub delta: bool,
    pub streamed: bool,
    pub retain_hidden: bool,
    pub target: &'a wgpu::TextureView,
    pub format: wgpu::TextureFormat,
    pub width: u32,
    pub height: u32,
    pub clear: wgpu::Color,
    pub pages: &'a HashMap<u32, Page>,
}

fn color_view(pages: &HashMap<u32, Page>, slot: u32) -> Option<&wgpu::TextureView> {
    pages.get(&slot)?.world_color.as_ref()
}

fn data_view(pages: &HashMap<u32, Page>, slot: u32) -> Option<&wgpu::TextureView> {
    pages.get(&slot)?.world_data.as_ref().map(|(_, view)| view)
}

fn failure(reason: &str) -> String {
    format!("World3D: {reason}")
}

/// UVT1 and BIL1 state for one draw. Every draw sets all of it, so no draw
/// inherits a transformed UV or another sprite's rotation; a shadow caster
/// passes no camera basis, and a billboard cannot cast.
fn surface_state(params: &mut WorldParams, decoder: *const EgretWorld3D, draw: usize, axes: *const f32) -> bool {
    let uv = unsafe { egret_world3d_get_uv_transform(decoder, draw) };
    if uv.is_null() {
        params.uv_row0 = [0.0; 4];
        params.uv_row1 = [0.0; 4];
    } else {
        let uv = unsafe { std::slice::from_raw_parts(uv, 6) };
        params.uv_row0 = [uv[0], uv[1], uv[2], 1.0];
        params.uv_row1 = [uv[3], uv[4], uv[5], 0.0];
    }
    params.billboard_state = [0.0; 4];
    params.billboard_right = [0.0; 4];
    params.billboard_up = [0.0; 4];
    params.billboard_back = [0.0; 4];
    let Some(billboard) = (unsafe { egret_world3d_get_billboard(decoder, draw).as_ref() }) else { return true };
    if axes.is_null() {
        return false;
    }
    let axes = unsafe { std::slice::from_raw_parts(axes, 9) };
    params.billboard_state = [1.0, billboard.rotation, if billboard.flags & 1 != 0 { 1.0 } else { 0.0 }, 0.0];
    params.billboard_right = [axes[0], axes[1], axes[2], 0.0];
    params.billboard_up = [axes[3], axes[4], axes[5], 0.0];
    params.billboard_back = [axes[6], axes[7], axes[8], 0.0];
    true
}

fn sampler_for(device: &wgpu::Device, code: u32) -> wgpu::Sampler {
    let wrap = |bits: u32| match bits & 3 {
        0 => wgpu::AddressMode::Repeat,
        2 => wgpu::AddressMode::MirrorRepeat,
        _ => wgpu::AddressMode::ClampToEdge,
    };
    let filter = |nearest: bool| if nearest { wgpu::FilterMode::Nearest } else { wgpu::FilterMode::Linear };
    let mag = filter(code & 16 != 0);
    let min = filter(code & 32 != 0);
    let mipmapped = code & 64 == 0;
    // Without mipmaps only the base level is read. A maximum LOD of 0.25
    // keeps the magnification test of the unclamped footprint, as ANGLE does.
    let (mipmap_filter, lod_min_clamp, lod_max_clamp) = if mipmapped {
        (wgpu::MipmapFilterMode::Linear, ((code >> 11) as f32).min(32.0), 32.0)
    } else {
        (wgpu::MipmapFilterMode::Nearest, 0.0, 0.25)
    };
    let authored = (((code >> 7) & 15) + 1) as u16;
    let trilinear = mipmapped && mag == wgpu::FilterMode::Linear && min == wgpu::FilterMode::Linear;
    let anisotropy_clamp = if trilinear { authored.max(PC_ANISOTROPY) } else { 1 };
    device.create_sampler(&wgpu::SamplerDescriptor {
        label: Some("world material"),
        address_mode_u: wrap(code),
        address_mode_v: wrap(code >> 2),
        address_mode_w: wgpu::AddressMode::ClampToEdge,
        mag_filter: mag,
        min_filter: min,
        mipmap_filter,
        lod_min_clamp,
        lod_max_clamp,
        anisotropy_clamp,
        ..Default::default()
    })
}

fn texture_entry(binding: u32, dimension: wgpu::TextureViewDimension) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding, visibility: wgpu::ShaderStages::FRAGMENT,
        ty: wgpu::BindingType::Texture {
            sample_type: wgpu::TextureSampleType::Float { filterable: true }, view_dimension: dimension, multisampled: false,
        },
        count: None,
    }
}

fn depth_entry(binding: u32) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding, visibility: wgpu::ShaderStages::FRAGMENT,
        ty: wgpu::BindingType::Texture {
            sample_type: wgpu::TextureSampleType::Depth, view_dimension: wgpu::TextureViewDimension::D2, multisampled: false,
        },
        count: None,
    }
}

fn sampler_entry(binding: u32, kind: wgpu::SamplerBindingType) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry { binding, visibility: wgpu::ShaderStages::FRAGMENT, ty: wgpu::BindingType::Sampler(kind), count: None }
}

fn uniform_entry(binding: u32, size: u64, dynamic: bool, visibility: wgpu::ShaderStages) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding, visibility,
        ty: wgpu::BindingType::Buffer {
            ty: wgpu::BufferBindingType::Uniform, has_dynamic_offset: dynamic, min_binding_size: wgpu::BufferSize::new(size),
        },
        count: None,
    }
}

fn storage_entry(binding: u32, visibility: wgpu::ShaderStages) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding, visibility,
        ty: wgpu::BindingType::Buffer {
            ty: wgpu::BufferBindingType::Storage { read_only: true }, has_dynamic_offset: false, min_binding_size: None,
        },
        count: None,
    }
}

fn uniform_at(buffer: &wgpu::Buffer, offset: u32, size: u64) -> wgpu::BindingResource<'_> {
    wgpu::BindingResource::Buffer(wgpu::BufferBinding { buffer, offset: offset as u64, size: wgpu::BufferSize::new(size) })
}

/// Variant lines between `//#if NAME` and `//#endif` stay only in that family.
fn variant_source(source: &str, variant: Variant) -> String {
    let defined = match variant {
        Variant::Base => "",
        Variant::Water => "WATER",
        Variant::Thin => "THIN",
    };
    let mut out = String::with_capacity(source.len());
    let mut keep: Vec<bool> = Vec::new();
    for line in source.lines() {
        let trimmed = line.trim_start();
        if let Some(name) = trimmed.strip_prefix("//#if ") {
            keep.push(name.trim() == defined);
        } else if trimmed.starts_with("//#endif") {
            keep.pop();
        } else if keep.iter().all(|on| *on) {
            out.push_str(line);
        }
        out.push('\n');
    }
    out
}

pub struct World3D {
    device: wgpu::Device,
    queue: wgpu::Queue,
    alignment: u64,
    modules: HashMap<Variant, wgpu::ShaderModule>,
    post_module: wgpu::ShaderModule,
    pass_layout: wgpu::BindGroupLayout,
    draw_layout: wgpu::BindGroupLayout,
    resource_layout: wgpu::BindGroupLayout,
    world_layout: wgpu::PipelineLayout,
    sky_layout: wgpu::BindGroupLayout,
    sky_pipeline_layout: wgpu::PipelineLayout,
    post_layouts: HashMap<PostKind, (wgpu::BindGroupLayout, wgpu::PipelineLayout)>,
    pipelines: HashMap<ColorKey, wgpu::RenderPipeline>,
    shadow_pipeline: Option<wgpu::RenderPipeline>,
    sky_pipelines: HashMap<wgpu::TextureFormat, wgpu::RenderPipeline>,
    post_pipelines: HashMap<(PostKind, wgpu::TextureFormat), wgpu::RenderPipeline>,
    samplers: HashMap<u32, wgpu::Sampler>,
    compare: wgpu::Sampler,
    linear_clamp: wgpu::Sampler,
    identity: wgpu::Buffer,
    white: wgpu::Buffer,
    empty_shadow: Target,
    empty_environment: wgpu::TextureView,
    empty_environment_sampler: wgpu::Sampler,
    arena_lane: Lane,
    bones_lane: Lane,
    depth: Option<Target>,
    shadow_depth: Option<Target>,
    reflection: Option<Reflection>,
    reflection_valid: bool,
    reflection_content_frame: u32,
    pending_reflection: Option<u32>,
    environment: Option<Environment>,
    pending_environment: Option<Environment>,
    pending_environment_removal: bool,
    post: Option<PostTargets>,
    water_color: Option<Target>,
    water_depth: Option<Target>,
    mirror_copy: Option<Target>,
    tiled_main: Option<(wgpu::Buffer, u64)>,
    tiled_mirror: Option<(wgpu::Buffer, u64)>,
    meshes: HashMap<u32, Rc<Mesh>>,
    pending_meshes: Option<HashMap<u32, Rc<Mesh>>>,
    staged: HashMap<u32, Rc<Mesh>>,
    staged_upload: u64,
    instances: HashMap<u32, Rc<Instances>>,
    pending_instances: Option<HashMap<u32, Rc<Instances>>>,
    /// Draw resource groups used by the previous frame, kept for the next.
    resources: HashMap<ResourceKey, wgpu::BindGroup>,
    serial: u64,
    pending_stats: WorldStats,
    pub stats: WorldStats,
}

const IDENTITY: [f32; 16] = [1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0];

/// Pack one draw's skin palette into the frame's palette buffer; draws that
/// share a pose share its rows.
fn palette(decoder: *const EgretWorld3D, draw: usize, mesh: &Mesh, bones: &mut Vec<f32>,
    starts: &mut HashMap<(usize, usize), u32>) -> Result<Option<u32>, String> {
    if mesh.stride != 68 {
        return Ok(None);
    }
    let mut joints = 0usize;
    let pose = unsafe { egret_world3d_get_palette(decoder, draw, &mut joints) };
    if pose.is_null() {
        return Ok(None);
    }
    if joints == 0 || joints > MAX_JOINTS {
        return Err(failure("invalid skeleton size"));
    }
    if let Some(start) = starts.get(&(pose as usize, joints)) {
        return Ok(Some(*start));
    }
    let start = (bones.len() / 16) as u32;
    bones.extend_from_slice(unsafe { std::slice::from_raw_parts(pose, joints * 16) });
    starts.insert((pose as usize, joints), start);
    Ok(Some(start))
}

impl World3D {
    pub fn new(device: &wgpu::Device, queue: &wgpu::Queue) -> Self {
        use wgpu::ShaderStages as Stage;
        use wgpu::TextureViewDimension as Dim;
        let alignment = (device.limits().min_uniform_buffer_offset_alignment as u64).max(256);
        let filtering = wgpu::SamplerBindingType::Filtering;
        let pass_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("world pass"),
            entries: &[
                uniform_entry(0, LIGHTING_SIZE, false, Stage::FRAGMENT),
                uniform_entry(1, SHADOW_SIZE, false, Stage::FRAGMENT),
                storage_entry(2, Stage::FRAGMENT),
                storage_entry(3, Stage::VERTEX),
                depth_entry(4),
                sampler_entry(5, wgpu::SamplerBindingType::Comparison),
                texture_entry(6, Dim::D2),
                texture_entry(7, Dim::Cube),
                sampler_entry(8, filtering),
                sampler_entry(9, filtering),
                texture_entry(10, Dim::D2),
                depth_entry(11),
            ],
        });
        let draw_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("world draw records"),
            entries: &[uniform_entry(0, PARAMS_SIZE, true, Stage::VERTEX_FRAGMENT),
                uniform_entry(1, EXTRA_SIZE, true, Stage::VERTEX_FRAGMENT)],
        });
        let resource_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("world draw resources"),
            entries: &[
                storage_entry(0, Stage::VERTEX), storage_entry(1, Stage::VERTEX), storage_entry(2, Stage::VERTEX),
                texture_entry(3, Dim::D2), texture_entry(4, Dim::D2), texture_entry(5, Dim::D2), texture_entry(6, Dim::D2),
                texture_entry(7, Dim::D2),
                sampler_entry(8, filtering), sampler_entry(9, filtering), sampler_entry(10, filtering),
                sampler_entry(11, filtering), sampler_entry(12, filtering),
            ],
        });
        let world_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("world"), bind_group_layouts: &[Some(&pass_layout), Some(&draw_layout), Some(&resource_layout)],
            immediate_size: 0,
        });
        let sky_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("world sky"),
            entries: &[uniform_entry(0, SKY_SIZE, false, Stage::VERTEX_FRAGMENT), texture_entry(1, Dim::Cube),
                sampler_entry(2, filtering)],
        });
        let sky_pipeline_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("world sky"), bind_group_layouts: &[Some(&sky_layout)], immediate_size: 0,
        });
        let mut post_layouts = HashMap::new();
        let post_entries: [(PostKind, Vec<wgpu::BindGroupLayoutEntry>); 5] = [
            (PostKind::Ao, vec![depth_entry(9), uniform_entry(10, AO_SIZE, false, Stage::FRAGMENT)]),
            (PostKind::Down, vec![texture_entry(3, Dim::D2), sampler_entry(4, filtering),
                uniform_entry(5, DOWN_SIZE, false, Stage::FRAGMENT)]),
            (PostKind::Up, vec![texture_entry(3, Dim::D2), sampler_entry(4, filtering)]),
            (PostKind::Compose, vec![texture_entry(3, Dim::D2), sampler_entry(4, filtering), texture_entry(6, Dim::D2),
                texture_entry(7, Dim::D2), uniform_entry(8, COMPOSE_SIZE, false, Stage::FRAGMENT)]),
            (PostKind::Fxaa, vec![texture_entry(3, Dim::D2), sampler_entry(4, filtering)]),
        ];
        for (kind, entries) in post_entries {
            let layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor { label: Some("world post"), entries: &entries });
            let pipeline_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
                label: Some("world post"), bind_group_layouts: &[Some(&layout)], immediate_size: 0,
            });
            post_layouts.insert(kind, (layout, pipeline_layout));
        }
        let post_module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("world post"), source: wgpu::ShaderSource::Wgsl(include_str!("shaders/world_post.wgsl").into()),
        });
        let clamp = wgpu::AddressMode::ClampToEdge;
        let compare = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("world shadow compare"), address_mode_u: clamp, address_mode_v: clamp, address_mode_w: clamp,
            mag_filter: wgpu::FilterMode::Linear, min_filter: wgpu::FilterMode::Linear,
            compare: Some(wgpu::CompareFunction::LessEqual), ..Default::default()
        });
        let linear_clamp = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("world linear clamp"), address_mode_u: clamp, address_mode_v: clamp, address_mode_w: clamp,
            mag_filter: wgpu::FilterMode::Linear, min_filter: wgpu::FilterMode::Linear, ..Default::default()
        });
        let identity = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("world identity row"), contents: crate::render2d::as_bytes(&IDENTITY), usage: wgpu::BufferUsages::STORAGE,
        });
        let white = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("world white row"), contents: crate::render2d::as_bytes(&[1.0f32; 16]), usage: wgpu::BufferUsages::STORAGE,
        });
        let empty_shadow = target(device, "world empty shadow", 1, 1, DEPTH_FORMAT, wgpu::TextureUsages::TEXTURE_BINDING);
        // The shared surface function always has a cube binding, even
        // without indirect light: bind a renderer-owned black cube.
        let cube = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("world empty environment"),
            size: wgpu::Extent3d { width: 1, height: 1, depth_or_array_layers: 6 },
            mip_level_count: 1, sample_count: 1, dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba8Unorm, usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
            view_formats: &[], texture_binding_view_dimension: None,
        });
        queue.write_texture(cube.as_image_copy(), &[0u8, 0, 0, 255].repeat(6),
            wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(4), rows_per_image: Some(1) },
            wgpu::Extent3d { width: 1, height: 1, depth_or_array_layers: 6 });
        let empty_environment = cube.create_view(&wgpu::TextureViewDescriptor {
            dimension: Some(wgpu::TextureViewDimension::Cube), ..Default::default()
        });
        let empty_environment_sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("world empty environment"), address_mode_u: clamp, address_mode_v: clamp, address_mode_w: clamp,
            ..Default::default()
        });
        let mut world = Self {
            device: device.clone(), queue: queue.clone(), alignment, modules: HashMap::new(), post_module, pass_layout,
            draw_layout, resource_layout, world_layout, sky_layout, sky_pipeline_layout, post_layouts,
            pipelines: HashMap::new(), shadow_pipeline: None, sky_pipelines: HashMap::new(), post_pipelines: HashMap::new(),
            samplers: HashMap::new(), compare, linear_clamp, identity, white, empty_shadow, empty_environment,
            empty_environment_sampler,
            arena_lane: Lane::new("world records", wgpu::BufferUsages::UNIFORM),
            bones_lane: Lane::new("world skin palettes", wgpu::BufferUsages::STORAGE),
            depth: None, shadow_depth: None, reflection: None, reflection_valid: false, reflection_content_frame: 0,
            pending_reflection: None, environment: None, pending_environment: None, pending_environment_removal: false,
            post: None, water_color: None, water_depth: None, mirror_copy: None, tiled_main: None, tiled_mirror: None,
            meshes: HashMap::new(), pending_meshes: None, staged: HashMap::new(), staged_upload: 0,
            instances: HashMap::new(), pending_instances: None, resources: HashMap::new(), serial: 0,
            pending_stats: WorldStats::default(), stats: WorldStats::default(),
        };
        // The base surface family compiles up front, like the Metal host's.
        world.ensure_color(ColorKey { variant: Variant::Base, format: HDR_FORMAT, blend: 0, depth_write: true, cull: true,
            clockwise: false });
        world
    }

    fn module(&mut self, variant: Variant) -> wgpu::ShaderModule {
        if let Some(module) = self.modules.get(&variant) {
            return module.clone();
        }
        let source = variant_source(include_str!("shaders/world.wgsl"), variant);
        let module = self.device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("world"), source: wgpu::ShaderSource::Wgsl(source.into()),
        });
        self.modules.insert(variant, module.clone());
        module
    }

    fn ensure_color(&mut self, key: ColorKey) {
        if self.pipelines.contains_key(&key) {
            return;
        }
        use wgpu::{BlendComponent, BlendFactor as F, BlendOperation as Op};
        let component = |src, dst| BlendComponent { src_factor: src, dst_factor: dst, operation: Op::Add };
        let blend = match key.blend {
            0 => None,
            1 => Some(wgpu::BlendState { color: component(F::SrcAlpha, F::OneMinusSrcAlpha), alpha: component(F::One, F::OneMinusSrcAlpha) }),
            _ => Some(wgpu::BlendState { color: component(F::SrcAlpha, F::One), alpha: component(F::Zero, F::One) }),
        };
        let module = self.module(key.variant);
        let pipeline = self.device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("world surface"),
            layout: Some(&self.world_layout),
            vertex: wgpu::VertexState { module: &module, entry_point: Some("worldVertex"), compilation_options: Default::default(), buffers: &[] },
            primitive: wgpu::PrimitiveState {
                front_face: if key.clockwise { wgpu::FrontFace::Cw } else { wgpu::FrontFace::Ccw },
                cull_mode: key.cull.then_some(wgpu::Face::Back),
                ..Default::default()
            },
            depth_stencil: Some(wgpu::DepthStencilState {
                format: DEPTH_FORMAT, depth_write_enabled: Some(key.depth_write),
                depth_compare: Some(wgpu::CompareFunction::LessEqual), stencil: Default::default(), bias: Default::default(),
            }),
            multisample: Default::default(),
            fragment: Some(wgpu::FragmentState {
                module: &module, entry_point: Some("worldFragment"), compilation_options: Default::default(),
                targets: &[Some(wgpu::ColorTargetState { format: key.format, blend, write_mask: wgpu::ColorWrites::ALL })],
            }),
            multiview_mask: None,
            cache: None,
        });
        self.pipelines.insert(key, pipeline);
    }

    fn ensure_shadow(&mut self) {
        if self.shadow_pipeline.is_some() {
            return;
        }
        let module = self.module(Variant::Base);
        self.shadow_pipeline = Some(self.device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("world shadow"),
            layout: Some(&self.world_layout),
            vertex: wgpu::VertexState { module: &module, entry_point: Some("worldVertex"), compilation_options: Default::default(), buffers: &[] },
            primitive: wgpu::PrimitiveState::default(),
            // Float depth takes a small constant offset plus slope scaling;
            // receivers apply the authored normal and constant biases.
            depth_stencil: Some(wgpu::DepthStencilState {
                format: DEPTH_FORMAT, depth_write_enabled: Some(true), depth_compare: Some(wgpu::CompareFunction::LessEqual),
                stencil: Default::default(),
                bias: wgpu::DepthBiasState { constant: 4, slope_scale: 1.5, clamp: 0.0 },
            }),
            multisample: Default::default(),
            fragment: Some(wgpu::FragmentState {
                module: &module, entry_point: Some("worldShadowFragment"), compilation_options: Default::default(), targets: &[],
            }),
            multiview_mask: None,
            cache: None,
        }));
    }

    fn ensure_sky(&mut self, format: wgpu::TextureFormat) {
        if self.sky_pipelines.contains_key(&format) {
            return;
        }
        let pipeline = self.device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("world sky"),
            layout: Some(&self.sky_pipeline_layout),
            vertex: wgpu::VertexState {
                module: &self.post_module, entry_point: Some("worldSkyVertex"), compilation_options: Default::default(), buffers: &[],
            },
            primitive: wgpu::PrimitiveState::default(),
            depth_stencil: Some(wgpu::DepthStencilState {
                format: DEPTH_FORMAT, depth_write_enabled: Some(false), depth_compare: Some(wgpu::CompareFunction::LessEqual),
                stencil: Default::default(), bias: Default::default(),
            }),
            multisample: Default::default(),
            fragment: Some(wgpu::FragmentState {
                module: &self.post_module, entry_point: Some("worldSkyFragment"), compilation_options: Default::default(),
                targets: &[Some(wgpu::ColorTargetState { format, blend: None, write_mask: wgpu::ColorWrites::ALL })],
            }),
            multiview_mask: None,
            cache: None,
        });
        self.sky_pipelines.insert(format, pipeline);
    }

    fn ensure_post(&mut self, kind: PostKind, format: wgpu::TextureFormat) {
        if self.post_pipelines.contains_key(&(kind, format)) {
            return;
        }
        let fragment = match kind {
            PostKind::Ao => "worldPostAo",
            PostKind::Down => "worldPostDown",
            PostKind::Up => "worldPostUp",
            PostKind::Compose => "worldPostCompose",
            PostKind::Fxaa => "worldPostFxaa",
        };
        let one = wgpu::BlendComponent { src_factor: wgpu::BlendFactor::One, dst_factor: wgpu::BlendFactor::One, operation: wgpu::BlendOperation::Add };
        let blend = (kind == PostKind::Up).then_some(wgpu::BlendState { color: one, alpha: one });
        let pipeline = self.device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some(fragment),
            layout: Some(&self.post_layouts[&kind].1),
            vertex: wgpu::VertexState {
                module: &self.post_module, entry_point: Some("worldPostVertex"), compilation_options: Default::default(), buffers: &[],
            },
            primitive: wgpu::PrimitiveState::default(),
            depth_stencil: None,
            multisample: Default::default(),
            fragment: Some(wgpu::FragmentState {
                module: &self.post_module, entry_point: Some(fragment), compilation_options: Default::default(),
                targets: &[Some(wgpu::ColorTargetState { format, blend, write_mask: wgpu::ColorWrites::ALL })],
            }),
            multiview_mask: None,
            cache: None,
        });
        self.post_pipelines.insert((kind, format), pipeline);
    }

    fn mesh_for(&mut self, geometry: &Geometry3D, uploaded: &mut u64) -> Result<Rc<Mesh>, String> {
        let vertices = unsafe { slice(geometry.vertices, geometry.vertex_bytes) };
        let indices = unsafe { slice(geometry.indices, geometry.index_bytes) };
        if let Some(mesh) = self.meshes.get(&geometry.id) {
            if mesh.stride == geometry.stride && *mesh.vertex_bytes == *vertices && *mesh.index_bytes == *indices {
                return Ok(mesh.clone());
            }
        }
        if vertices.is_empty() || indices.is_empty() || vertices.len() % 4 != 0 || indices.len() % 4 != 0
            || geometry.stride < 12 || geometry.stride % 4 != 0 {
            return Err(failure("cannot allocate an indexed mesh"));
        }
        let vertex_buffer = self.device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("world mesh vertices"), contents: vertices, usage: wgpu::BufferUsages::STORAGE,
        });
        let index_buffer = self.device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("world mesh indices"), contents: indices, usage: wgpu::BufferUsages::INDEX,
        });
        *uploaded += (vertices.len() + indices.len()) as u64;
        self.serial += 1;
        Ok(Rc::new(Mesh {
            vertices: vertex_buffer, indices: index_buffer, stride: geometry.stride, index_count: (indices.len() / 4) as u32,
            vertex_bytes: vertices.into(), index_bytes: indices.into(), serial: self.serial,
        }))
    }

    /// Upload the meshes of one streamed geometry batch for the next frame.
    pub fn stage(&mut self, geometries: &[Geometry3D]) -> Result<(), String> {
        let mut uploaded = 0;
        for geometry in geometries {
            let mesh = self.mesh_for(geometry, &mut uploaded)?;
            self.staged.insert(geometry.id, mesh);
        }
        self.staged_upload += uploaded;
        Ok(())
    }

    pub fn discard_batches(&mut self) {
        self.staged.clear();
        self.staged_upload = 0;
    }

    /// Keep acknowledged instance rows immutable: a new lane copies the
    /// retained ranges on the GPU and uploads only the changed rows. The flag
    /// is set when the acknowledged lane is kept as it is.
    #[allow(clippy::too_many_arguments)]
    fn instance_lane(&mut self, old: Option<&wgpu::Buffer>, values: *const f32, count: u32, stride: u64, maximum: u32,
        start: u32, changed: u32, encoder: &mut wgpu::CommandEncoder, uploaded: &mut u64) -> Result<(wgpu::Buffer, bool), String> {
        if values.is_null() || count == 0 || count > maximum || start > count || changed > count - start {
            return Err(failure("invalid instance lane"));
        }
        let length = count as u64 * stride;
        let offset = start as u64 * stride;
        let patch = changed as u64 * stride;
        // Shrink to the exact active capacity even when no row changes.
        if patch == 0 {
            if let Some(old) = old.filter(|old| old.size() == length) {
                return Ok((old.clone(), true));
            }
        }
        let suffix = length - offset - patch;
        if (offset != 0 && old.is_none_or(|old| old.size() < offset)) || (suffix != 0 && old.is_none_or(|old| old.size() < length)) {
            return Err(failure("an instance lane needs its acknowledged predecessor"));
        }
        let next = self.device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("world instance rows"), size: length,
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::COPY_SRC,
            mapped_at_creation: false,
        });
        if let Some(old) = old {
            if offset != 0 {
                encoder.copy_buffer_to_buffer(old, 0, &next, 0, offset);
            }
            if suffix != 0 {
                encoder.copy_buffer_to_buffer(old, offset + patch, &next, offset + patch, suffix);
            }
        }
        if patch != 0 {
            let rows = unsafe { std::slice::from_raw_parts((values as *const u8).add(offset as usize), patch as usize) };
            self.queue.write_buffer(&next, offset, rows);
        }
        *uploaded += patch;
        Ok((next, false))
    }

    fn prepare_post(&mut self, post: Option<&WorldPost3D>, depth_post: Option<&DepthPost3D>, width: u32, height: u32) {
        let Some(post) = post else {
            self.post = None;
            return;
        };
        let ao = depth_post.is_some_and(|depth| depth.flags & 1 != 0 && depth.ao[1] > 0.0);
        let (mut w, mut h, mut levels) = (width, height, 0u32);
        if post.intensity > 0.0 {
            while levels < post.levels && w >= 4 && h >= 4 {
                w /= 2;
                h /= 2;
                levels += 1;
            }
        }
        let fxaa = post.flags & 2 != 0;
        if self.post.as_ref().is_some_and(|targets| targets.scene.width == width && targets.scene.height == height
            && targets.pyramid.len() == levels as usize && targets.ldr.is_some() == fxaa && targets.ao.is_some() == ao) {
            return;
        }
        self.post = None;
        let device = &self.device;
        let scene = target(device, "world post scene", width, height, HDR_FORMAT, ATTACHMENT);
        let ldr = fxaa.then(|| target(device, "world post display", width, height, LDR_FORMAT, ATTACHMENT));
        let ao = ao.then(|| target(device, "world post occlusion", width, height, LDR_FORMAT, ATTACHMENT));
        let (mut w, mut h) = (width, height);
        let pyramid = (0..levels).map(|_| {
            w /= 2;
            h /= 2;
            target(device, "world post bloom", w, h, HDR_FORMAT, ATTACHMENT)
        }).collect();
        self.post = Some(PostTargets { scene, ldr, ao, pyramid });
    }

    pub fn invalidate_page(&mut self, slot: u32) {
        let uses = |environment: &Option<Environment>| environment.as_ref().is_some_and(|e| e.descriptor.faces.contains(&slot));
        if uses(&self.environment) || uses(&self.pending_environment) {
            self.environment = None;
            self.pending_environment = None;
            self.pending_environment_removal = false;
        }
    }

    fn prepare_environment(&mut self, ibl: Option<&Ibl3D>, pages: &HashMap<u32, Page>, mips: &mut Mips,
        encoder: &mut wgpu::CommandEncoder) -> Result<(), String> {
        let Some(ibl) = ibl else {
            self.pending_environment_removal = true;
            return Ok(());
        };
        // Every page publication or release invalidates the cube, so an
        // equal descriptor needs no lookup and no copy.
        if self.environment.as_ref().is_some_and(|environment| environment.descriptor == *ibl) {
            return Ok(());
        }
        let edge = ibl.edge;
        if edge == 0 || edge > 1024 || !edge.is_power_of_two() {
            return Err(failure("invalid environment cube edge"));
        }
        let color = ibl.flags & 1 != 0;
        let mipmapped = ibl.flags & 2 != 0;
        let format = if color { wgpu::TextureFormat::Rgba8UnormSrgb } else { wgpu::TextureFormat::Rgba8Unorm };
        let mut sources = Vec::with_capacity(6);
        for face in ibl.faces {
            let page = pages.get(&face);
            let source = if color {
                page.filter(|page| page.world_color.is_some()).map(|page| &page.texture)
            } else {
                page.and_then(|page| page.world_data.as_ref()).map(|(texture, _)| texture)
            };
            let Some(source) = source.filter(|texture| texture.format() == format && texture.width() == edge && texture.height() == edge)
            else {
                return Err(failure("an environment face page is missing or has another role or size"));
            };
            sources.push(source);
        }
        let levels = if mipmapped { full_chain(edge, edge) } else { 1 };
        let cube = self.device.create_texture(&wgpu::TextureDescriptor {
            label: Some("world environment"),
            size: wgpu::Extent3d { width: edge, height: edge, depth_or_array_layers: 6 },
            mip_level_count: levels, sample_count: 1, dimension: wgpu::TextureDimension::D2, format,
            usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST | wgpu::TextureUsages::RENDER_ATTACHMENT,
            view_formats: &[], texture_binding_view_dimension: None,
        });
        // Faces in +X, -X, +Y, -Y, +Z, -Z order, the rows as uploaded.
        for (face, source) in sources.into_iter().enumerate() {
            encoder.copy_texture_to_texture(source.as_image_copy(), wgpu::TexelCopyTextureInfo {
                texture: &cube, mip_level: 0, origin: wgpu::Origin3d { x: 0, y: 0, z: face as u32 }, aspect: wgpu::TextureAspect::All,
            }, wgpu::Extent3d { width: edge, height: edge, depth_or_array_layers: 1 });
        }
        if levels > 1 {
            for face in 0..6 {
                mips.generate(&self.device, encoder, &cube, face);
            }
        }
        let filter = |linear: bool| if linear { wgpu::FilterMode::Linear } else { wgpu::FilterMode::Nearest };
        let clamp = wgpu::AddressMode::ClampToEdge;
        let sampler = self.device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("world environment"), address_mode_u: clamp, address_mode_v: clamp, address_mode_w: clamp,
            mag_filter: filter(ibl.flags & 4 != 0), min_filter: filter(ibl.flags & 8 != 0),
            // The web's nearest spatial sampling with mipmaps also interpolates levels.
            mipmap_filter: if mipmapped { wgpu::MipmapFilterMode::Linear } else { wgpu::MipmapFilterMode::Nearest },
            ..Default::default()
        });
        let view = cube.create_view(&wgpu::TextureViewDescriptor {
            label: Some("world environment"), dimension: Some(wgpu::TextureViewDimension::Cube), ..Default::default()
        });
        self.pending_environment = Some(Environment { view, sampler, descriptor: *ibl, levels });
        Ok(())
    }

    /// Publish what the last encoded frame made only when it was accepted.
    pub fn finish(&mut self, accepted: bool) {
        if self.pending_environment_removal && accepted {
            self.environment = None;
            self.pending_environment = None;
        }
        self.pending_environment_removal = false;
        if let Some(environment) = self.pending_environment.take() {
            if accepted {
                self.environment = Some(environment);
            }
        }
        if let Some(frame) = self.pending_reflection.take() {
            self.reflection_valid = accepted;
            if accepted {
                self.reflection_content_frame = frame;
            }
        }
        let meshes = self.pending_meshes.take();
        let instances = self.pending_instances.take();
        if accepted {
            if let Some(meshes) = meshes {
                self.meshes = meshes;
            }
            if let Some(instances) = instances {
                self.instances = instances;
            }
            self.stats = self.pending_stats;
            self.stats.meshes = self.meshes.len() as u32;
            self.stats.instance_groups = self.instances.len() as u32;
        }
        self.discard_batches();
    }

    /// A JSON object of the counters for the run report.
    pub fn describe(&self) -> String {
        let s = &self.stats;
        format!("{{\"draws\":{},\"shadowDraws\":{},\"shadowTiles\":{},\"skyDraws\":{},\"instancedDraws\":{},\"passes\":{},\
            \"postPasses\":{},\"meshes\":{},\"instanceGroups\":{},\"uploadedGeometryBytes\":{},\"uploadedInstanceBytes\":{},\
            \"environment\":{},\"reflection\":{},\"post\":{},\"pipelines\":{},\"shadowSize\":{},\"reflectionSize\":{}}}",
            s.draws, s.shadow_draws, s.shadow_tiles, s.sky_draws, s.instanced_draws, s.passes, s.post_passes, s.meshes,
            s.instance_groups, s.uploaded_geometry_bytes, s.uploaded_instance_bytes, self.environment.is_some(),
            self.reflection.is_some(), self.post.is_some(), self.pipelines.len() + self.sky_pipelines.len() + self.post_pipelines.len(),
            self.shadow_depth.as_ref().map_or(0, |t| t.width),
            self.reflection.as_ref().map_or("null".into(), |r| format!("[{},{}]", r.color.width, r.color.height)))
    }
}

impl World3D {
    fn resource_group(&self, mesh: &Mesh, instance: Option<&Instances>, views: [&wgpu::TextureView; 5], codes: [u32; 5])
        -> wgpu::BindGroup {
        let matrices = instance.map_or(&self.identity, |x| &x.matrices);
        let colors = instance.and_then(|x| x.colors.as_ref()).unwrap_or(&self.white);
        let mut entries = vec![
            wgpu::BindGroupEntry { binding: 0, resource: mesh.vertices.as_entire_binding() },
            wgpu::BindGroupEntry { binding: 1, resource: matrices.as_entire_binding() },
            wgpu::BindGroupEntry { binding: 2, resource: colors.as_entire_binding() },
        ];
        for (lane, view) in views.into_iter().enumerate() {
            entries.push(wgpu::BindGroupEntry { binding: 3 + lane as u32, resource: wgpu::BindingResource::TextureView(view) });
        }
        for (lane, code) in codes.iter().enumerate() {
            entries.push(wgpu::BindGroupEntry { binding: 8 + lane as u32, resource: wgpu::BindingResource::Sampler(&self.samplers[code]) });
        }
        self.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("world draw resources"), layout: &self.resource_layout, entries: &entries,
        })
    }

    fn post_group(&self, kind: PostKind, entries: &[wgpu::BindGroupEntry]) -> wgpu::BindGroup {
        self.device.create_bind_group(&wgpu::BindGroupDescriptor { label: Some("world post"), layout: &self.post_layouts[&kind].0, entries })
    }

    fn post_pass(&self, encoder: &mut wgpu::CommandEncoder, view: &wgpu::TextureView, load: bool, kind: PostKind,
        format: wgpu::TextureFormat, group: &wgpu::BindGroup) {
        let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("world post"),
            color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                view, depth_slice: None, resolve_target: None,
                ops: wgpu::Operations {
                    load: if load { wgpu::LoadOp::Load } else { wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT) },
                    store: wgpu::StoreOp::Store,
                },
            })],
            depth_stencil_attachment: None, timestamp_writes: None, occlusion_query_set: None, multiview_mask: None,
        });
        pass.set_pipeline(&self.post_pipelines[&(kind, format)]);
        pass.set_bind_group(0, group, &[]);
        pass.draw(0..3, 0..1);
    }

    /// Plan and record one decoded composable frame: environment and instance
    /// copies, the shadow atlas, the mirror pass, the main pass (split at the
    /// opaque boundary when water or thin glass reads the scene), the sky and
    /// the World3D post chain. What the frame makes is kept only when `finish`
    /// reports it accepted.
    pub fn encode(&mut self, frame: &Frame, mips: &mut Mips, encoder: &mut wgpu::CommandEncoder) -> Result<(), String> {
        let device = self.device.clone();
        let queue = self.queue.clone();
        let d = frame.decoder as *const EgretWorld3D;
        let world = frame.world;
        let draws = unsafe { slice(world.draws, world.draw_count) };
        let geometries = unsafe { slice(world.geometries, world.geometry_count) };
        let (width, height) = (frame.width, frame.height);
        let post = unsafe { egret_world3d_get_post(d).as_ref() };
        let scene_linear = post.is_some();
        let depth_post = unsafe { egret_world3d_get_depth_post(d).as_ref() };
        if depth_post.is_some_and(|depth| depth.flags & 6 != 0) {
            return Err(failure("authored depth post shaders are not supported by the desktop host"));
        }
        let mut post_source = 0usize;
        if unsafe { egret_world3d_get_metal_hook_count(d) } != 0
            || (!unsafe { egret_world3d_get_metal_post_source(d, &mut post_source) }.is_null() && post_source != 0) {
            return Err(failure("authored shader hooks are not supported by the desktop host"));
        }
        let water = unsafe { egret_world3d_get_water(d).as_ref() };
        let water_active = water.is_some_and(|w| w.row_count > 0);
        let thin = unsafe { egret_world3d_get_thin_transmission(d).as_ref() };
        let thin_main = thin.is_some_and(|t| t.main_samples != 0);
        let thin_mirror = thin.is_some_and(|t| t.mirror_samples != 0);
        let main_copy = water_active || thin_main;
        if main_copy && !scene_linear {
            return Err(failure("main scene transmission requires a readable HDR scene"));
        }
        if let (true, true, Some(w), Some(t)) = (water_active, thin_main, water, thin) {
            if w.opaque_count != t.main_opaque_count {
                return Err(failure("scene-copy opaque boundaries differ"));
            }
        }
        if self.water_color.as_ref().is_some_and(|c| !main_copy || c.width != width || c.height != height) {
            self.water_color = None;
            self.water_depth = None;
        }
        if !water_active {
            self.water_depth = None;
        }
        let sample_depth = water_active || depth_post.is_some_and(|p| p.flags & 4 != 0 || (p.flags & 1 != 0 && p.ao[1] > 0.0));
        // The mirror camera keeps its aspect at the larger size, and every
        // lookup of the mirror image is normalized.
        let requested_reflection = unsafe { egret_world3d_get_reflection(d).as_ref() };
        let reflection_boost = requested_reflection.map_or(1, |r| {
            let largest = r.width.max(r.height).max(1);
            let fits = (device.limits().max_texture_dimension_2d / largest).max(1);
            (width.max(height) / largest).clamp(1, PC_REFLECTION_BOOST).min(fits)
        });
        let boosted = requested_reflection
            .map(|r| Reflection3D { width: r.width * reflection_boost, height: r.height * reflection_boost, ..*r });
        let reflection = boosted.as_ref();
        if reflection.is_none() || unsafe { egret_world3d_get_tiled_lights(d, 1) }.is_null() {
            self.tiled_mirror = None;
        }
        if self.mirror_copy.as_ref().is_some_and(|c| !thin_mirror || reflection.is_none_or(|r| c.width != r.width || c.height != r.height)) {
            self.mirror_copy = None;
        }
        if thin_mirror && reflection.is_none() {
            return Err(failure("thin glass in the mirror needs a reflection"));
        }
        // Trim every mismatched owner before allocating the admitted layout.
        if self.reflection.as_ref().is_some_and(|t| reflection.is_none_or(|r| t.id != r.target_id
            || t.version != r.target_version || t.color.width != r.width || t.color.height != r.height)) {
            self.reflection = None;
            self.reflection_valid = false;
        }
        if self.depth.as_ref().is_some_and(|t| t.width != width || t.height != height) {
            self.depth = None;
        }
        let shadow = unsafe { egret_world3d_get_shadow(d).as_ref() };
        let advanced = unsafe { egret_world3d_get_advanced_shadow(d).as_ref() };
        if advanced.is_some_and(|a| a.tile_count > 4 || a.atlas_size == 0) || shadow.is_some_and(|s| s.map_size == 0) {
            return Err(failure("invalid shadow atlas"));
        }
        let requested_shadow = advanced.map(|a| a.atlas_size).or(shadow.map(|s| s.map_size)).unwrap_or(0);
        let shadow_limit = device.limits().max_texture_dimension_2d.min(PC_SHADOW_LIMIT);
        let shadow_boost = if requested_shadow == 0 { 1 } else { (shadow_limit / requested_shadow).clamp(1, PC_SHADOW_BOOST) };
        let shadow_size = requested_shadow * shadow_boost;
        if self.shadow_depth.as_ref().is_some_and(|t| t.width != shadow_size) {
            self.shadow_depth = None;
        }
        let ibl = unsafe { egret_world3d_get_ibl(d).as_ref() };
        let mut fog_range = [0f32; 2];
        let mut sky = Sky3D::default();
        let fog_mode = unsafe { egret_world3d_get_linear_fog(d, fog_range.as_mut_ptr()) };
        let sky_mode = unsafe { egret_world3d_get_sky(d, &mut sky) };
        let mirror_refresh = reflection.is_some_and(|r| r.update != 0);
        if fog_mode < 0 || sky_mode < 0 || (sky_mode != 0 && (ibl.is_none() || (mirror_refresh && sky.has_mirror == 0))) {
            return Err(failure("invalid fog or sky descriptor"));
        }
        self.prepare_post(post, depth_post, width, height);
        if main_copy {
            if self.water_color.is_none() {
                self.water_color = Some(target(&device, "world scene copy", width, height, HDR_FORMAT, COPY));
            }
            if water_active && self.water_depth.is_none() {
                self.water_depth = Some(target(&device, "world scene depth copy", width, height, DEPTH_FORMAT, COPY));
            }
        }
        if let (true, Some(r)) = (thin_mirror && mirror_refresh, reflection) {
            if r.width == 0 || r.height == 0 {
                return Err(failure("invalid mirror scene copy"));
            }
            if self.mirror_copy.is_none() {
                self.mirror_copy = Some(target(&device, "world mirror scene copy", r.width, r.height, MIRROR_FORMAT, COPY));
            }
        }
        self.prepare_environment(ibl, frame.pages, mips, encoder)?;
        if self.depth.is_none() {
            self.depth = Some(target(&device, "world depth", width, height, DEPTH_FORMAT, ATTACHMENT));
        }

        // Replacements are prepared apart and published by `finish`.
        let mut next: HashMap<u32, Rc<Mesh>> = if frame.delta && frame.retain_hidden {
            self.meshes.clone()
        } else {
            HashMap::with_capacity(geometries.len())
        };
        let mut uploaded = 0u64;
        if frame.streamed {
            next.extend(self.staged.iter().map(|(id, mesh)| (*id, mesh.clone())));
            uploaded += self.staged_upload;
        }
        for geometry in geometries {
            let mesh = self.mesh_for(geometry, &mut uploaded)?;
            next.insert(geometry.id, mesh);
        }
        for draw in draws {
            if !next.contains_key(&draw.geometry) && frame.delta {
                if let Some(mesh) = self.meshes.get(&draw.geometry) {
                    next.insert(draw.geometry, mesh.clone());
                }
            }
            if !next.contains_key(&draw.geometry) {
                return Err(failure("missing geometry"));
            }
        }
        let mut next_instances: HashMap<u32, Rc<Instances>> = HashMap::new();
        let row_limit = unsafe { egret_world3d_instance_row_limit(d) };
        let total_limit = if row_limit == 16384 { 24576 } else { 8192 };
        let (mut rows, mut instance_upload) = (0u32, 0u64);
        for i in 0..draws.len() {
            let Some(group) = (unsafe { egret_world3d_get_instances(d, i).as_ref() }) else { continue };
            if next_instances.contains_key(&group.group_id) {
                continue;
            }
            if group.count > row_limit || group.count > total_limit - rows {
                return Err(failure("instance allocation exceeds the decoded budget"));
            }
            rows += group.count;
            let old = if frame.delta { self.instances.get(&group.group_id).cloned() } else { None };
            let (matrices, kept_matrices) = self.instance_lane(old.as_ref().map(|o| &o.matrices), group.matrices, group.count, 64,
                row_limit, group.matrix_start, group.matrix_count, encoder, &mut instance_upload)?;
            let (colors, kept_colors) = if group.colors.is_null() {
                (None, old.as_ref().is_none_or(|o| o.colors.is_none()))
            } else {
                let (colors, kept) = self.instance_lane(old.as_ref().and_then(|o| o.colors.as_ref()), group.colors, group.count,
                    16, row_limit, group.color_start, group.color_count, encoder, &mut instance_upload)?;
                (Some(colors), kept)
            };
            let serial = match old {
                Some(old) if kept_matrices && kept_colors => old.serial,
                _ => {
                    self.serial += 1;
                    self.serial
                }
            };
            next_instances.insert(group.group_id, Rc::new(Instances { matrices, colors, count: group.count, serial }));
        }

        // The same page may be sampled differently by two materials: make
        // exactly this frame's bounded sampler set.
        let mut codes = std::collections::HashSet::from([0u32]);
        let mut sampler_rows = Vec::with_capacity(draws.len());
        for i in 0..draws.len() {
            let row = unsafe { egret_world3d_get_samplers(d, i) };
            if row.is_null() {
                return Err(failure("missing sampler row"));
            }
            let row = unsafe { std::ptr::read(row as *const [u32; 5]) };
            codes.extend(row);
            sampler_rows.push(row);
        }
        if codes.len() > MAX_SAMPLERS {
            return Err(failure("sampler budget exceeded"));
        }
        self.samplers.retain(|code, _| codes.contains(code));
        for code in &codes {
            if !self.samplers.contains_key(code) {
                self.samplers.insert(*code, sampler_for(&device, *code));
            }
        }

        // Skin palettes of every draw, shared by the shadow, mirror and main passes.
        let mut bones: Vec<f32> = IDENTITY.to_vec();
        let mut starts = HashMap::new();
        let mut skins = Vec::with_capacity(draws.len());
        for (i, draw) in draws.iter().enumerate() {
            skins.push(palette(d, i, &next[&draw.geometry], &mut bones, &mut starts)?);
        }

        // One resource group per distinct mesh, instance rows, pages and samplers.
        let pages = frame.pages;
        let mut kept = std::mem::take(&mut self.resources);
        let mut groups: Vec<wgpu::BindGroup> = Vec::new();
        let mut group_of: HashMap<ResourceKey, usize> = HashMap::new();
        let mut resources = Vec::with_capacity(draws.len());
        let mut materials = Vec::with_capacity(draws.len());
        let mut instance_of = Vec::with_capacity(draws.len());
        for (i, draw) in draws.iter().enumerate() {
            let material = unsafe { egret_world3d_get_material(d, i).as_ref() }.ok_or_else(|| failure("missing material"))?;
            let maps = unsafe { egret_world3d_get_surface_maps(d, i).as_ref() };
            let slots = [draw.page, material.metal_rough_page, material.normal_page, maps.map_or(0, |m| m.emissive_page),
                maps.map_or(0, |m| m.occlusion_page)];
            let views = [color_view(pages, slots[0]), data_view(pages, slots[1]), data_view(pages, slots[2]),
                color_view(pages, slots[3]), data_view(pages, slots[4])];
            let (Some(base), Some(metal), Some(normal), Some(emission), Some(occlusion)) = (views[0], views[1], views[2], views[3], views[4])
            else {
                return Err(failure("a material page was not prepared for World3D sampling"));
            };
            let instance = unsafe { egret_world3d_get_instances(d, i).as_ref() }.map(|group| next_instances[&group.group_id].clone());
            let mesh = &next[&draw.geometry];
            let key = ResourceKey {
                mesh: mesh.serial,
                instances: instance.as_ref().map_or(0, |x| x.serial),
                pages: slots.map(|slot| pages[&slot].serial),
                samplers: sampler_rows[i],
            };
            let index = match group_of.get(&key) {
                Some(index) => *index,
                None => {
                    let group = kept.remove(&key).unwrap_or_else(|| {
                        self.resource_group(mesh, instance.as_deref(), [base, metal, normal, emission, occlusion], sampler_rows[i])
                    });
                    groups.push(group);
                    group_of.insert(key, groups.len() - 1);
                    groups.len() - 1
                }
            };
            resources.push(index);
            materials.push(material);
            instance_of.push(instance);
        }
        drop(kept);

        let light = unsafe { egret_world3d_get_lighting(d).as_ref() };
        let environment_levels = self.pending_environment.as_ref().or(self.environment.as_ref()).map_or(1, |e| e.levels);
        let mut arena = Arena { bytes: Vec::with_capacity(64 * 1024), alignment: self.alignment };
        arena.record(&WorldParams::default());
        let mut stats = WorldStats { uploaded_geometry_bytes: uploaded, uploaded_instance_bytes: instance_upload, ..Default::default() };

        // The shadow atlas, cleared once; advanced tiles take its quarters.
        let tile_count = advanced.map_or(if shadow.is_some() { 1 } else { 0 }, |a| a.tile_count);
        if shadow_size == 0 {
            self.shadow_depth = None;
        } else if self.shadow_depth.is_none() {
            self.shadow_depth = Some(target(&device, "world shadow atlas", shadow_size, shadow_size, DEPTH_FORMAT,
                wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::TEXTURE_BINDING));
        }
        let mut shadow_tiles = Vec::new();
        for tile in 0..tile_count {
            let (matrix, viewport) = match advanced {
                Some(_) => {
                    let descriptor = unsafe { egret_world3d_get_advanced_shadow_tile(d, tile as usize).as_ref() }
                        .ok_or_else(|| failure("missing shadow atlas tile"))?;
                    let edge = shadow_size / 2;
                    (descriptor.matrix, Some([(tile & 1) * edge, (tile >> 1) * edge, edge, edge]))
                }
                None => (shadow.map(|s| s.matrix).ok_or_else(|| failure("missing shadow matrix"))?, None),
            };
            let mut steps = Vec::new();
            for (i, draw) in draws.iter().enumerate() {
                let mask = unsafe {
                    if advanced.is_some() { egret_world3d_get_advanced_shadow_mask(d, i) } else { egret_world3d_get_draw_shadow(d, i) }
                };
                if mask < 0 {
                    return Err(failure("missing shadow caster policy"));
                }
                if mask as u32 & (1u32 << tile) == 0 {
                    continue;
                }
                let mesh = next[&draw.geometry].clone();
                let mut p = WorldParams { view_projection: matrix, ..Default::default() };
                let modes = unsafe { egret_world3d_get_material_modes(d, i, &mut p.alpha_cutoff) };
                if modes < 0 {
                    return Err(failure("missing shadow alpha mode"));
                }
                p.material_modes = modes as u32;
                p.tint = materials[i].vertex_colors;
                p.stride = mesh.stride / 4;
                p.model = draw.world;
                if !surface_state(&mut p, d, i, std::ptr::null()) {
                    return Err(failure("a billboard cannot cast a shadow"));
                }
                p.skinned = skins[i].is_some() as u32;
                p.palette_start = skins[i].unwrap_or(0);
                let instance = &instance_of[i];
                p.instanced = instance.is_some() as u32;
                p.instance_colors = instance.as_ref().is_some_and(|x| x.colors.is_some()) as u32;
                steps.push((arena.record(&p), resources[i], mesh, instance.as_ref().map_or(1, |x| x.count)));
                stats.shadow_draws += 1;
                if instance.is_some() {
                    stats.instanced_draws += 1;
                }
            }
            shadow_tiles.push(ShadowTile { viewport, draws: steps });
        }
        stats.shadow_tiles = tile_count;

        // The decoder charged both reflection planes. Reuse a target only for
        // its exact identity, size and confirmed content.
        match reflection {
            None => {
                self.reflection = None;
                self.reflection_valid = false;
            }
            Some(r) => {
                let same = self.reflection.as_ref().is_some_and(|t| t.id == r.target_id && t.version == r.target_version
                    && t.color.width == r.width && t.color.height == r.height);
                if !same {
                    self.reflection = None;
                    self.reflection_valid = false;
                    if r.update == 0 {
                        return Err(failure("the reflection target is not resident"));
                    }
                    if r.width == 0 || r.height == 0 {
                        return Err(failure("invalid reflection target"));
                    }
                    self.reflection = Some(Reflection {
                        color: target(&device, "world reflection", r.width, r.height, MIRROR_FORMAT, ATTACHMENT),
                        depth: target(&device, "world reflection depth", r.width, r.height, DEPTH_FORMAT, wgpu::TextureUsages::RENDER_ATTACHMENT),
                        id: r.target_id,
                        version: r.target_version,
                    });
                }
                if r.update != 0 {
                    // A failed frame must never let a partly written target be sampled.
                    self.reflection_valid = false;
                    self.pending_reflection = Some(r.content_frame);
                } else if !self.reflection_valid || self.reflection_content_frame != r.content_frame {
                    return Err(failure("the reflection content is not confirmed"));
                }
            }
        }

        let passes = if mirror_refresh { 2 } else { 1 };
        let mut plans: Vec<PassStep> = Vec::new();
        for pass_index in 0..passes {
            let mirror = passes == 2 && pass_index == 0;
            // Water partitions the main draw order although its wire policy
            // is opaque: keep a real store, copy and load before the suffix.
            let copy_pass = if mirror { thin_mirror } else { main_copy };
            let opaque_end = (if !copy_pass {
                0
            } else if mirror {
                thin.map_or(0, |t| t.mirror_opaque_count)
            } else if water_active {
                water.map_or(0, |w| w.opaque_count)
            } else {
                thin.map_or(0, |t| t.main_opaque_count)
            }) as usize;
            let linear = scene_linear && !mirror;
            let format = if mirror { MIRROR_FORMAT } else if linear { HDR_FORMAT } else { frame.format };
            let mut base = WorldParams::default();
            let (view_projection, eye) = match (mirror, reflection) {
                (true, Some(r)) => (r.view_projection, r.eye),
                _ => (world.view_projection, world.eye),
            };
            base.view_projection = view_projection;
            base.eye = direction(eye);
            base.mirror_pass = mirror as u32;
            base.mirror_tone = [water.map_or(0.0, |w| w.mirror_tone as f32), water.map_or(1.0, |w| w.mirror_exposure), 0.0, 0.0];
            base.scene_linear = linear as u32;
            base.to_sun = direction(world.to_sun);
            base.sun = direction(world.sun);
            base.sky = direction(world.sky);
            base.ground = direction(world.ground);
            base.ambient = direction(world.ambient);
            let axes = unsafe { egret_world3d_get_billboard_basis(d, mirror as u32) };

            let mut lights = WorldLighting::default();
            let tiled = unsafe { egret_world3d_get_tiled_lights(d, mirror as u32).as_ref() };
            if let Some(light) = light {
                lights.fog_color_density = [light.fog_color[0], light.fog_color[1], light.fog_color[2], light.fog_density];
                if fog_mode != 0 {
                    lights.linear_fog = [fog_range[0], fog_range[1], 1.0, 0.0];
                }
                lights.fill_direction = direction(light.fill_direction);
                lights.fill_color = direction(light.fill_color);
                let (count, points) = match tiled {
                    Some(t) => (t.direct_count, &t.direct),
                    None => (light.point_count, &light.points),
                };
                if count > 8 {
                    return Err(failure("invalid point light count"));
                }
                lights.point_count = count;
                for (k, point) in points.iter().take(count as usize).enumerate() {
                    lights.point_at[k] = [point[0], point[1], point[2], point[3]];
                    lights.point_color[k] = [point[4], point[5], point[6], 0.0];
                }
            }
            let tiles = match tiled.filter(|t| t.tiled_count != 0) {
                Some(t) => {
                    if t.tiled_count > 256 || t.float_count != 512 * 17 * 4 || t.texels.is_null() || t.tiles_x == 0
                        || t.tiles_y == 0 || t.tile_size == 0 {
                        return Err(failure("invalid tiled light descriptor"));
                    }
                    // The mirror's tiles are cut at the size the game asked for.
                    let tile_size = t.tile_size * if mirror { reflection_boost } else { 1 };
                    lights.tiled_grid = [t.tiles_x, t.tiles_y, tile_size, t.tiled_count];
                    // The queue may still read the previous table: a new
                    // revision gets a new buffer.
                    let slot = if mirror { &mut self.tiled_mirror } else { &mut self.tiled_main };
                    if slot.as_ref().is_none_or(|(_, revision)| *revision != t.revision) {
                        let texels = unsafe { slice(t.texels, t.float_count) };
                        let buffer = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
                            label: Some("world tiled lights"), contents: crate::render2d::as_bytes(texels),
                            usage: wgpu::BufferUsages::STORAGE,
                        });
                        *slot = Some((buffer, t.revision));
                    }
                    slot.as_ref().map(|(buffer, _)| buffer.clone())
                }
                None => {
                    if mirror { self.tiled_mirror = None } else { self.tiled_main = None }
                    None
                }
            };
            let mut receiver_shadow = WorldShadow::default();
            if let Some(s) = shadow {
                receiver_shadow.matrices[0] = s.matrix;
                receiver_shadow.factors[0] = [s.bias, s.normal_bias, s.radius / s.map_size as f32, 1.0];
                receiver_shadow.rects[0] = [0.0, 0.0, 1.0, 1.0];
                receiver_shadow.info = [0, 1, u32::MAX, shadow_boost];
            } else if let Some(a) = advanced {
                receiver_shadow.info = [a.kind, a.tile_count, if mirror { a.mirror_point_index } else { a.main_point_index },
                    shadow_boost];
                receiver_shadow.splits = a.cascade_splits;
                receiver_shadow.view_depth_plane = a.view_depth_plane;
                receiver_shadow.selection[0] = a.blend;
                for k in 0..a.tile_count as usize {
                    let tile = unsafe { egret_world3d_get_advanced_shadow_tile(d, k).as_ref() }
                        .ok_or_else(|| failure("missing shadow receiver tile"))?;
                    receiver_shadow.matrices[k] = tile.matrix;
                    receiver_shadow.factors[k] = [tile.bias, tile.normal_bias, tile.radius_pixels / a.atlas_size as f32, 1.0];
                    receiver_shadow.rects[k] = [(k & 1) as f32 * 0.5, (k >> 1) as f32 * 0.5, 0.5, 0.5];
                }
            }
            let lights_offset = arena.record(&lights);
            let shadow_offset = arena.record(&receiver_shadow);
            let sky_offset = (sky_mode != 0).then(|| {
                // Direct World3D tone maps with ACES at exposure 1; HDR and the
                // untoned mirror leave linear colour to their target.
                let (mut tone, mut exposure) = (if !mirror && !linear { 2.0 } else { 0.0 }, 1.0);
                if let (true, Some(w)) = (mirror, water.filter(|w| w.mirror_tone != 0)) {
                    tone = if w.mirror_tone == 1 { 2.0 } else { 1.0 };
                    exposure = w.mirror_exposure;
                }
                arena.record(&SkyParams {
                    inverse_view_projection: if mirror { sky.mirror_inverse } else { sky.main_inverse },
                    output: [sky.intensity, tone, exposure, 0.0],
                })
            });
            let draw_count = match (mirror, reflection) {
                (true, Some(r)) => r.mirror_count as usize,
                (false, Some(r)) => r.main_count as usize,
                _ => draws.len(),
            };
            if copy_pass && opaque_end > draw_count {
                return Err(failure("invalid opaque scene-copy boundary"));
            }
            let phases = if copy_pass { 2 } else { 1 };
            for phase in 0..phases {
                let suffix = phase > 0;
                let first = if suffix { opaque_end } else { 0 };
                let last = if copy_pass && !suffix { opaque_end } else { draw_count };
                let mut steps = Vec::new();
                let mut receiver = 0usize;
                let mut sky_drawn = suffix;
                for ordinal in first..last {
                    let i = if mirror { (unsafe { egret_world3d_get_reflection_draw(d, ordinal) }) as usize } else { ordinal };
                    if i >= draws.len() {
                        return Err(failure("invalid mirror draw index"));
                    }
                    let draw = &draws[i];
                    let policy = unsafe { egret_world3d_get_draw_shadow(d, i) };
                    if policy < 0 {
                        return Err(failure("missing shadow draw policy"));
                    }
                    if !mirror && policy & 8 != 0 {
                        continue;
                    }
                    let mut params = base;
                    params.shadow_receiver = ((shadow.is_some() || advanced.is_some()) && policy & 2 != 0
                        && (!mirror || reflection.is_some_and(|r| r.shadows != 0))) as u32;
                    if let (false, Some(r)) = (mirror, reflection) {
                        while receiver < r.receiver_count as usize {
                            let row = unsafe { egret_world3d_get_reflection_receiver(d, receiver).as_ref() }
                                .ok_or_else(|| failure("missing reflection receiver"))?;
                            if row.draw_index as usize > i {
                                break;
                            }
                            receiver += 1;
                            if row.draw_index as usize == i {
                                params.reflection_factors = [row.strength, row.distortion];
                                break;
                            }
                        }
                    }
                    let mut opacity = 1.0f32;
                    let blend = unsafe { egret_world3d_get_blend(d, i, &mut opacity) };
                    if blend < 0 {
                        return Err(failure("missing blend descriptor"));
                    }
                    let sky_before = sky_mode != 0 && !sky_drawn && blend != 0;
                    if sky_before {
                        sky_drawn = true;
                        stats.sky_draws += 1;
                    }
                    let modes = unsafe { egret_world3d_get_material_modes(d, i, &mut params.alpha_cutoff) };
                    if modes < 0 {
                        return Err(failure("missing material modes"));
                    }
                    params.material_modes = modes as u32;
                    if let Some(ibl) = ibl {
                        let (mut strength, mut flags) = (0f32, 0u32);
                        if unsafe { egret_world3d_get_ibl_material(d, i, &mut strength, &mut flags) } != 0 {
                            return Err(failure("missing environment material descriptor"));
                        }
                        params.environment = [ibl.scene_intensity * strength, (environment_levels - 1) as f32,
                            if flags & 1 != 0 { 1.0 } else { 0.0 }, 0.0];
                    }
                    params.fog_enabled = (light.is_some() && unsafe { egret_world3d_get_draw_fog(d, i) } == 1) as u32;
                    let next_blend: u8 = if blend == 0 { 0 } else if modes & 4 != 0 { 2 } else { 1 };
                    let water_row = unsafe { egret_world3d_get_water_draw(d, i).as_ref() };
                    let thin_row = unsafe { egret_world3d_get_thin_transmission_draw(d, i).as_ref() };
                    if water_row.is_some() && (!water_active || mirror || !suffix || !linear || next_blend != 0) {
                        return Err(failure("invalid water draw policy"));
                    }
                    if thin_row.is_some() && (!copy_pass || !suffix || water_row.is_some() || next_blend != 1
                        || !(if mirror { thin_mirror } else { thin_main })) {
                        return Err(failure("invalid thin glass draw policy"));
                    }
                    let (variant, blend_key, extra) = match (water_row, water, thin_row) {
                        (Some(row), Some(w), _) => (Variant::Water, 0, arena.record(&WorldWater {
                            view: w.view,
                            inverse_projection: w.inverse_projection,
                            refraction: [row.transmission, row.ior, row.thickness, row.attenuation_distance],
                            attenuation: [row.attenuation[0], row.attenuation[1], row.attenuation[2], row.softness],
                            uniforms: row.uniforms,
                        })),
                        (_, _, Some(row)) => {
                            let copy = (if mirror { self.mirror_copy.as_ref() } else { self.water_color.as_ref() })
                                .ok_or_else(|| failure("missing thin glass scene copy"))?;
                            (Variant::Thin, 1, arena.record(&[row.transmission, copy.width as f32, copy.height as f32, 0.0f32]))
                        }
                        _ => (Variant::Base, next_blend, 0),
                    };
                    let depth_write = unsafe { egret_world3d_get_depth_write(d, i) };
                    if depth_write < 0 {
                        return Err(failure("missing depth-write descriptor"));
                    }
                    params.blend_opacity = if next_blend != 0 { opacity } else { -1.0 };
                    let mesh = next[&draw.geometry].clone();
                    let material = materials[i];
                    params.tint = material.vertex_colors;
                    params.metal_map = (material.metal_rough_page != 0) as u32;
                    params.normal_map = (material.normal_page != 0) as u32;
                    params.normal_scale = material.normal_scale;
                    params.emissive = direction(material.emissive);
                    let maps = unsafe { egret_world3d_get_surface_maps(d, i).as_ref() };
                    params.emissive_map = maps.is_some_and(|m| m.emissive_page != 0) as u32;
                    params.occlusion_map = maps.is_some_and(|m| m.occlusion_page != 0) as u32;
                    params.occlusion_strength = maps.map_or(0.0, |m| m.occlusion_strength);
                    params.model = draw.world;
                    if !surface_state(&mut params, d, i, axes) {
                        return Err(failure("missing camera basis for a billboard draw"));
                    }
                    params.albedo_roughness = [draw.albedo[0], draw.albedo[1], draw.albedo[2], draw.roughness];
                    params.metallic = draw.metallic;
                    params.stride = mesh.stride / 4;
                    params.skinned = skins[i].is_some() as u32;
                    params.palette_start = skins[i].unwrap_or(0);
                    let instance = &instance_of[i];
                    params.instanced = instance.is_some() as u32;
                    params.instance_colors = instance.as_ref().is_some_and(|x| x.colors.is_some()) as u32;
                    let key = ColorKey {
                        variant, format, blend: blend_key, depth_write: depth_write != 0, cull: draw.double_sided == 0,
                        clockwise: params.skinned == 0 && determinant(&draw.world) < 0.0,
                    };
                    let instances = instance.as_ref().map_or(1, |x| x.count);
                    stats.draws += 1;
                    if instance.is_some() {
                        stats.instanced_draws += 1;
                    }
                    steps.push(DrawStep { key, params: arena.record(&params), extra, resources: resources[i], mesh, instances, sky_before });
                }
                let sky_after = sky_mode != 0 && !sky_drawn;
                if sky_after {
                    stats.sky_draws += 1;
                }
                plans.push(PassStep {
                    mirror, suffix, linear, format, lights: lights_offset, shadow: shadow_offset, tiles: tiles.clone(),
                    sky: sky_offset, sky_after, store_depth: (copy_pass && !suffix) || (linear && sample_depth), draws: steps,
                    snapshot: (copy_pass && !suffix).then_some(!mirror && water_active),
                });
            }
        }

        let mut post_records = None;
        if let (Some(post), Some(targets)) = (post, self.post.as_ref()) {
            let texel = [1.0 / width as f32, 1.0 / height as f32];
            let ao = match (&targets.ao, depth_post) {
                (Some(_), Some(depth)) => Some(arena.record(&AoParams {
                    inverse_projection: depth.inverse_projection, ao: [depth.ao[0], depth.ao[1], depth.ao[2], 0.0], texel, reserved: [0.0; 2],
                })),
                _ => None,
            };
            let down: Vec<u32> = (0..targets.pyramid.len()).map(|level| arena.record(&DownParams {
                bloom: [post.threshold, post.knee.min(1.0), 0.0, 0.0], extract: (level == 0) as u32, reserved: [0; 3],
            })).collect();
            let compose = arena.record(&ComposeParams {
                grading: [post.exposure, post.vignette, post.brightness, post.contrast],
                finish: [post.saturation, post.intensity],
                levels: targets.pyramid.len() as u32,
                encode_display: targets.ldr.is_some() as u32,
                texel,
                ao_enabled: targets.ao.is_some() as u32,
                reserved: 0,
            });
            let levels = targets.pyramid.len() as u32;
            stats.post_passes = ao.is_some() as u32 + levels + levels.saturating_sub(1) + 1 + targets.ldr.is_some() as u32;
            post_records = Some((ao, down, compose, targets.ldr.is_some(), levels));
        }
        stats.passes = plans.len() as u32;

        // Every pipeline before any pass is recorded.
        let keys: std::collections::HashSet<ColorKey> = plans.iter().flat_map(|plan| plan.draws.iter().map(|step| step.key)).collect();
        for key in keys {
            self.ensure_color(key);
        }
        if !shadow_tiles.is_empty() {
            self.ensure_shadow();
        }
        if sky_mode != 0 {
            for plan in &plans {
                self.ensure_sky(plan.format);
            }
        }
        if let Some((ao, _, _, ldr, levels)) = &post_records {
            if ao.is_some() {
                self.ensure_post(PostKind::Ao, LDR_FORMAT);
            }
            if *levels > 0 {
                self.ensure_post(PostKind::Down, HDR_FORMAT);
                self.ensure_post(PostKind::Up, HDR_FORMAT);
            }
            self.ensure_post(PostKind::Compose, if *ldr { LDR_FORMAT } else { frame.format });
            if *ldr {
                self.ensure_post(PostKind::Fxaa, frame.format);
            }
        }

        arena.finish();
        let arena_buffer = self.arena_lane.write(&device, &queue, &arena.bytes);
        let bones_buffer = self.bones_lane.write(&device, &queue, crate::render2d::as_bytes(&bones));
        let records = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("world draw records"), layout: &self.draw_layout,
            entries: &[
                wgpu::BindGroupEntry { binding: 0, resource: uniform_at(&arena_buffer, 0, PARAMS_SIZE) },
                wgpu::BindGroupEntry { binding: 1, resource: uniform_at(&arena_buffer, 0, EXTRA_SIZE) },
            ],
        });
        let page0 = color_view(pages, 0).ok_or_else(|| failure("the white page is missing"))?;
        let environment = ibl.and(self.pending_environment.as_ref().or(self.environment.as_ref()));
        let (environment_view, environment_sampler) = match environment {
            Some(e) => (&e.view, &e.sampler),
            None => (&self.empty_environment, &self.empty_environment_sampler),
        };
        let empty = &self.empty_shadow.view;
        let pass_group = |lights: u32, shadow: u32, tiles: Option<&wgpu::Buffer>, shadow_view: &wgpu::TextureView,
            mirror_view: &wgpu::TextureView, copy_color: &wgpu::TextureView, copy_depth: &wgpu::TextureView| {
            use wgpu::BindingResource as R;
            let entry = |binding, resource| wgpu::BindGroupEntry { binding, resource };
            device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some("world pass"), layout: &self.pass_layout,
                entries: &[
                    entry(0, uniform_at(&arena_buffer, lights, LIGHTING_SIZE)),
                    entry(1, uniform_at(&arena_buffer, shadow, SHADOW_SIZE)),
                    entry(2, tiles.unwrap_or(&self.white).as_entire_binding()),
                    entry(3, bones_buffer.as_entire_binding()),
                    entry(4, R::TextureView(shadow_view)),
                    entry(5, R::Sampler(&self.compare)),
                    entry(6, R::TextureView(mirror_view)),
                    entry(7, R::TextureView(environment_view)),
                    entry(8, R::Sampler(environment_sampler)),
                    entry(9, R::Sampler(&self.linear_clamp)),
                    entry(10, R::TextureView(copy_color)),
                    entry(11, R::TextureView(copy_depth)),
                ],
            })
        };

        if !shadow_tiles.is_empty() {
            let atlas = self.shadow_depth.as_ref().ok_or_else(|| failure("missing shadow atlas"))?;
            let pipeline = self.shadow_pipeline.as_ref().ok_or_else(|| failure("missing shadow pipeline"))?;
            // The atlas is the attachment here, so the pass binds the empty map.
            let group = pass_group(0, 0, None, empty, page0, page0, empty);
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("world shadow atlas"),
                color_attachments: &[],
                depth_stencil_attachment: Some(wgpu::RenderPassDepthStencilAttachment {
                    view: &atlas.view,
                    depth_ops: Some(wgpu::Operations { load: wgpu::LoadOp::Clear(1.0), store: wgpu::StoreOp::Store }),
                    stencil_ops: None,
                }),
                timestamp_writes: None, occlusion_query_set: None, multiview_mask: None,
            });
            pass.set_pipeline(pipeline);
            pass.set_bind_group(0, &group, &[]);
            for tile in &shadow_tiles {
                if let Some([x, y, w, h]) = tile.viewport {
                    pass.set_viewport(x as f32, y as f32, w as f32, h as f32, 0.0, 1.0);
                    pass.set_scissor_rect(x, y, w, h);
                }
                for (params, resources, mesh, instances) in &tile.draws {
                    pass.set_bind_group(1, &records, &[*params, 0]);
                    pass.set_bind_group(2, &groups[*resources], &[]);
                    pass.set_index_buffer(mesh.indices.slice(..), wgpu::IndexFormat::Uint32);
                    pass.draw_indexed(0..mesh.index_count, 0, 0..*instances);
                }
            }
        }

        let depth = self.depth.as_ref().ok_or_else(|| failure("missing depth target"))?;
        let shadow_view = self.shadow_depth.as_ref().map_or(empty, |t| &t.view);
        for plan in &plans {
            let (color, depth_view) = if plan.mirror {
                let r = self.reflection.as_ref().ok_or_else(|| failure("missing reflection target"))?;
                (&r.color.view, &r.depth.view)
            } else if plan.linear {
                (&self.post.as_ref().ok_or_else(|| failure("missing post scene"))?.scene.view, &depth.view)
            } else {
                (frame.target, &depth.view)
            };
            // The mirror pass binds the fallback, never the texture it renders into.
            let mirror_view = match (&self.reflection, plan.mirror) {
                (Some(r), false) => &r.color.view,
                _ => page0,
            };
            let (copy_color, copy_depth) = if plan.mirror {
                (self.mirror_copy.as_ref().map_or(page0, |t| &t.view), empty)
            } else {
                (self.water_color.as_ref().map_or(page0, |t| &t.view), self.water_depth.as_ref().map_or(empty, |t| &t.view))
            };
            let group = pass_group(plan.lights, plan.shadow, plan.tiles.as_ref(), shadow_view, mirror_view, copy_color, copy_depth);
            let sky_group = plan.sky.map(|offset| device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some("world sky"), layout: &self.sky_layout,
                entries: &[
                    wgpu::BindGroupEntry { binding: 0, resource: uniform_at(&arena_buffer, offset, SKY_SIZE) },
                    wgpu::BindGroupEntry { binding: 1, resource: wgpu::BindingResource::TextureView(environment_view) },
                    wgpu::BindGroupEntry { binding: 2, resource: wgpu::BindingResource::Sampler(environment_sampler) },
                ],
            }));
            {
                let load = |clear: wgpu::Color| if plan.suffix { wgpu::LoadOp::Load } else { wgpu::LoadOp::Clear(clear) };
                let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                    label: Some(if plan.mirror { "world mirror" } else { "world scene" }),
                    color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                        view: color, depth_slice: None, resolve_target: None,
                        ops: wgpu::Operations { load: load(frame.clear), store: wgpu::StoreOp::Store },
                    })],
                    depth_stencil_attachment: Some(wgpu::RenderPassDepthStencilAttachment {
                        view: depth_view,
                        depth_ops: Some(wgpu::Operations {
                            load: if plan.suffix { wgpu::LoadOp::Load } else { wgpu::LoadOp::Clear(1.0) },
                            store: if plan.store_depth { wgpu::StoreOp::Store } else { wgpu::StoreOp::Discard },
                        }),
                        stencil_ops: None,
                    }),
                    timestamp_writes: None, occlusion_query_set: None, multiview_mask: None,
                });
                let draw_sky = |pass: &mut wgpu::RenderPass<'_>| {
                    if let Some(sky_group) = &sky_group {
                        pass.set_pipeline(&self.sky_pipelines[&plan.format]);
                        pass.set_bind_group(0, sky_group, &[]);
                        pass.draw(0..3, 0..1);
                        pass.set_bind_group(0, &group, &[]);
                    }
                };
                pass.set_bind_group(0, &group, &[]);
                let mut current = None;
                for step in &plan.draws {
                    if step.sky_before {
                        draw_sky(&mut pass);
                        current = None;
                    }
                    if current != Some(step.key) {
                        pass.set_pipeline(&self.pipelines[&step.key]);
                        current = Some(step.key);
                    }
                    pass.set_bind_group(1, &records, &[step.params, step.extra]);
                    pass.set_bind_group(2, &groups[step.resources], &[]);
                    pass.set_index_buffer(step.mesh.indices.slice(..), wgpu::IndexFormat::Uint32);
                    pass.draw_indexed(0..step.mesh.index_count, 0, 0..step.instances);
                }
                if plan.sky_after {
                    draw_sky(&mut pass);
                }
            }
            if let Some(water) = plan.snapshot {
                let source = if plan.mirror {
                    self.reflection.as_ref().map(|r| &r.color)
                } else {
                    self.post.as_ref().map(|p| &p.scene)
                };
                let copy = if plan.mirror { self.mirror_copy.as_ref() } else { self.water_color.as_ref() };
                let (Some(source), Some(copy)) = (source, copy) else { return Err(failure("missing scene copy")) };
                if source.width != copy.width || source.height != copy.height {
                    return Err(failure("scene-copy sources do not match the view"));
                }
                let extent = wgpu::Extent3d { width: copy.width, height: copy.height, depth_or_array_layers: 1 };
                encoder.copy_texture_to_texture(source.texture.as_image_copy(), copy.texture.as_image_copy(), extent);
                if water {
                    let copy_depth = self.water_depth.as_ref().filter(|t| t.width == depth.width && t.height == depth.height)
                        .ok_or_else(|| failure("the water depth copy does not match the view"))?;
                    encoder.copy_texture_to_texture(depth.texture.as_image_copy(), copy_depth.texture.as_image_copy(),
                        wgpu::Extent3d { width: depth.width, height: depth.height, depth_or_array_layers: 1 });
                }
            }
        }

        if let (Some((ao, down, compose, _, _)), Some(targets)) = (&post_records, self.post.as_ref()) {
            use wgpu::BindingResource as R;
            let entry = |binding, resource| wgpu::BindGroupEntry { binding, resource };
            if let (Some(record), Some(ao_target)) = (ao, &targets.ao) {
                let group = self.post_group(PostKind::Ao, &[entry(9, R::TextureView(&depth.view)),
                    entry(10, uniform_at(&arena_buffer, *record, AO_SIZE))]);
                self.post_pass(encoder, &ao_target.view, false, PostKind::Ao, LDR_FORMAT, &group);
            }
            let mut input = &targets.scene.view;
            for (level, record) in targets.pyramid.iter().zip(down) {
                let group = self.post_group(PostKind::Down, &[entry(3, R::TextureView(input)), entry(4, R::Sampler(&self.linear_clamp)),
                    entry(5, uniform_at(&arena_buffer, *record, DOWN_SIZE))]);
                self.post_pass(encoder, &level.view, false, PostKind::Down, HDR_FORMAT, &group);
                input = &level.view;
            }
            // Refine each larger level additively; source and destination never alias.
            for n in (2..=targets.pyramid.len()).rev() {
                let group = self.post_group(PostKind::Up, &[entry(3, R::TextureView(&targets.pyramid[n - 1].view)),
                    entry(4, R::Sampler(&self.linear_clamp))]);
                self.post_pass(encoder, &targets.pyramid[n - 2].view, true, PostKind::Up, HDR_FORMAT, &group);
            }
            let bloom = targets.pyramid.first().map_or(&targets.scene.view, |level| &level.view);
            let occlusion = targets.ao.as_ref().map_or(&targets.scene.view, |t| &t.view);
            let group = self.post_group(PostKind::Compose, &[entry(3, R::TextureView(&targets.scene.view)),
                entry(4, R::Sampler(&self.linear_clamp)), entry(6, R::TextureView(bloom)), entry(7, R::TextureView(occlusion)),
                entry(8, uniform_at(&arena_buffer, *compose, COMPOSE_SIZE))]);
            match &targets.ldr {
                Some(ldr) => {
                    self.post_pass(encoder, &ldr.view, false, PostKind::Compose, LDR_FORMAT, &group);
                    let group = self.post_group(PostKind::Fxaa, &[entry(3, R::TextureView(&ldr.view)), entry(4, R::Sampler(&self.linear_clamp))]);
                    self.post_pass(encoder, frame.target, false, PostKind::Fxaa, frame.format, &group);
                }
                None => self.post_pass(encoder, frame.target, false, PostKind::Compose, frame.format, &group),
            }
        }

        self.resources = group_of.into_iter().map(|(key, index)| (key, groups[index].clone())).collect();
        self.pending_meshes = Some(next);
        self.pending_instances = Some(next_instances);
        self.pending_stats = stats;
        Ok(())
    }
}
