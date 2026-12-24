// SPDX-License-Identifier: Apache-2.0
//! The 2D renderer: a wgpu port of runtime-sdk/ios/app/MetalProject2D.m and the
//! EGR2 quad path in MetalFrame.m. The shared Rust decoder validates every packet
//! and owns the page table; this module only uploads, binds and draws.
use crate::ffi::*;
use crate::gpu::elapsed_ms;
use crate::mips::{full_chain, Mips};
use crate::pipelines::Library;
use crate::shader2d::{Shaders, FILTER, WINDOW_BYTES};
use crate::world3d::{self, World3D};
use std::collections::HashMap;
use std::hash::{DefaultHasher, Hasher};
use std::sync::Arc;
use std::time::Instant;

/// Stage, plane and page format. Blending happens in linear light, exactly
/// like the Metal host's BGRA8Unorm_sRGB drawable.
pub const STAGE_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Rgba8UnormSrgb;
const DRAW_RECORD: u64 = 256;
const CLIP_RECORD: u64 = 512;
const MAX_CLIPS: usize = 8;
/// What pages may take together, which is what one frame of a game may need of them.
pub const TEXTURE_LIMIT: u64 = 1024 * 1024 * 1024;
/// The largest page: 4096 pixels on each side.
const PAGE_BYTES: usize = 4 * 4096 * 4096;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum Blend {
    Normal,
    Add,
    Multiply,
    Screen,
    /// Leaves the plane of a group with less of what it holds, colour and alpha alike.
    Erase,
    Replace,
}

fn blend_state(blend: Blend) -> Option<wgpu::BlendState> {
    use wgpu::{BlendComponent, BlendFactor as F, BlendOperation as Op};
    let component = |src, dst| BlendComponent { src_factor: src, dst_factor: dst, operation: Op::Add };
    let alpha = |add: bool| component(F::One, if add { F::One } else { F::OneMinusSrcAlpha });
    match blend {
        Blend::Replace => None,
        Blend::Normal => Some(wgpu::BlendState { color: component(F::One, F::OneMinusSrcAlpha), alpha: alpha(false) }),
        Blend::Add => Some(wgpu::BlendState { color: component(F::One, F::One), alpha: alpha(true) }),
        Blend::Multiply => Some(wgpu::BlendState { color: component(F::Dst, F::OneMinusSrcAlpha), alpha: alpha(false) }),
        Blend::Screen => Some(wgpu::BlendState { color: component(F::One, F::OneMinusSrc), alpha: alpha(false) }),
        Blend::Erase => {
            let left = component(F::Zero, F::OneMinusSrcAlpha);
            Some(wgpu::BlendState { color: left, alpha: left })
        }
    }
}

pub fn linear(code: u8) -> f64 {
    let c = code as f64 / 255.0;
    if c <= 0.04045 { c / 12.92 } else { ((c + 0.055) / 1.055).powf(2.4) }
}

pub struct Page {
    pub texture: wgpu::Texture,
    bind: wgpu::BindGroup,
    view: wgpu::TextureView,
    bytes: u64,
    /// Every level of the sRGB texture, for a page World3D samples as colour.
    pub world_color: Option<wgpu::TextureView>,
    /// A linear copy with every level, for a page World3D samples as data
    /// (normal, metal-roughness and occlusion maps).
    pub world_data: Option<(wgpu::Texture, wgpu::TextureView)>,
    /// Distinct for every upload; the white page is 0.
    pub serial: u64,
}

/// The bytes a page holds: its base level, every level below it when
/// mipmapped, as the Metal host counts them.
fn page_bytes(width: u32, height: u32, mipmapped: bool) -> u64 {
    let (mut w, mut h, mut total) = (width as u64, height as u64, 0);
    loop {
        total += w * h * 4;
        if !mipmapped || (w == 1 && h == 1) {
            return total;
        }
        w = (w / 2).max(1);
        h = (h / 2).max(1);
    }
}

/// A HUD the composable packet carries at its end, in a form the desktop
/// host does not draw yet (coded UI or retained layers).
fn tail_hud(packet: &[u8], minimum: usize, magic: &[u8; 4]) -> bool {
    if packet.len() < 172 || &packet[..4] != b"E3DB" {
        return false;
    }
    let hud = u32::from_le_bytes([packet[8], packet[9], packet[10], packet[11]]) as usize;
    hud >= minimum && hud <= packet.len() - 172 && &packet[packet.len() - hud..packet.len() - hud + 4] == magic
}

/// A device buffer that only grows. Contents are rewritten every frame.
struct GrowBuffer {
    buffer: Option<wgpu::Buffer>,
    capacity: u64,
    usage: wgpu::BufferUsages,
    label: &'static str,
}

impl GrowBuffer {
    fn new(label: &'static str, usage: wgpu::BufferUsages) -> Self {
        Self { buffer: None, capacity: 0, usage: usage | wgpu::BufferUsages::COPY_DST, label }
    }
    /// Returns true when a new (zero-filled) buffer replaced the old one.
    fn ensure(&mut self, device: &wgpu::Device, size: u64) -> bool {
        let size = size.max(4);
        if self.buffer.is_some() && self.capacity >= size {
            return false;
        }
        let capacity = size.next_power_of_two().max(64 * 1024);
        self.buffer = Some(device.create_buffer(&wgpu::BufferDescriptor {
            label: Some(self.label), size: capacity, usage: self.usage, mapped_at_creation: false,
        }));
        self.capacity = capacity;
        true
    }
    fn get(&self) -> &wgpu::Buffer {
        self.buffer.as_ref().expect("buffer allocated before use")
    }
}

struct Plane {
    texture: wgpu::Texture,
    view: wgpu::TextureView,
}

/// Plan of one isolated effect group exit, made before any pass is recorded.
struct ExitPlan {
    empty: bool,
    /// What lies behind the group is copied first.
    is_copied: bool,
    blur: bool,
    glow: bool,
    blur_h: u32,
    blur_v: u32,
    spread_h: u32,
    composite: u32,
    clips: u32,
    mask: Option<u32>,
    scissor: [u32; 4],
    filters: Vec<FilterPlan>,
}

/// A custom shader over the plane of a group.
struct FilterPlan {
    pipeline: wgpu::RenderPipeline,
    record: u32,
    window: u32,
    textures: [u32; 4],
    screen: bool,
}

enum Step {
    Skip,
    Enter,
    Exit(ExitPlan),
    Draw { draw: u32, clips: u32 },
    Shader { pipeline: wgpu::RenderPipeline, draw: u32, clips: u32, window: u32, textures: [u32; 4], screen: bool },
}

/// Counters of the most recent frame.
#[derive(Clone, Copy, Debug, Default)]
pub struct FrameStats {
    pub draws: u32,
    pub passes: u32,
    pub vertices: u32,
    pub uniform_bytes: u64,
}

pub struct Renderer2D {
    device: wgpu::Device,
    queue: wgpu::Queue,
    decoder: *mut EgretFrame2D,
    pages: HashMap<u32, Page>,
    resident_bytes: u64,
    peak_bytes: u64,
    codes_bind: wgpu::BindGroup,
    uniform_layout: wgpu::BindGroupLayout,
    page_layout: wgpu::BindGroupLayout,
    filter_layout: wgpu::BindGroupLayout,
    project_pipeline_layout: wgpu::PipelineLayout,
    project_module: wgpu::ShaderModule,
    draw_pipelines: [Option<wgpu::RenderPipeline>; 5],
    tint_pipelines: [Option<wgpu::RenderPipeline>; 5],
    quad_pipeline: wgpu::RenderPipeline,
    filter_pipeline: wgpu::RenderPipeline,
    composite_pipeline: wgpu::RenderPipeline,
    arena: Vec<u8>,
    arena_buffer: GrowBuffer,
    arena_bind: Option<wgpu::BindGroup>,
    vertices: GrowBuffer,
    indices: GrowBuffer,
    lights: GrowBuffer,
    darks: GrowBuffer,
    white_lights: GrowBuffer,
    white_count: u64,
    zero_darks: GrowBuffer,
    planes: Vec<Plane>,
    plane_size: (u32, u32),
    /// Planes are copied from where a custom shader reads what is drawn already.
    planes_copy: bool,
    /// What is drawn already, as such a shader reads it.
    screen: Option<Plane>,
    shaders: Shaders,
    shader_layouts: ShaderLayouts,
    shader_vertices: GrowBuffer,
    shader_indices: GrowBuffer,
    shader_rows: GrowBuffer,
    shader_rows_bind: Option<wgpu::BindGroup>,
    format: wgpu::TextureFormat,
    uniform_alignment: u64,
    pub stats: FrameStats,
    /// Milliseconds to create each pipeline, in creation order. The back end
    /// compiles shaders here; the tinted ones are made on first use.
    pub pipeline_ms: Vec<(&'static str, f64)>,
    /// When asked for, a digest of every page upload, release and packet in
    /// order, with the bytes it covers. Runs of one build given the same
    /// inputs have the same digest on any GPU.
    digest: Option<(DefaultHasher, u64)>,
    /// Mipmaps of World3D pages, once World3D is enabled.
    mips: Option<Mips>,
    /// The World3D pipelines, built ahead of play; they outlive the renderer.
    library: Option<Arc<Library>>,
    /// The World3D renderer and its shared decoder, made with the first
    /// World3D packet or geometry batch.
    world: Option<World3D>,
    world_decoder: *mut EgretWorld3D,
    /// The adapter runs the World3D shaders (storage buffers in vertex shaders).
    world_supported: bool,
    serial: u64,
    /// The frame id of the World3D packet encoded last, until the host says
    /// whether it was submitted.
    world_frame: Option<u32>,
    confirmed_frame: i64,
    world_status: i32,
}

const VERTEX_ATTRIBUTES: [wgpu::VertexAttribute; 3] = wgpu::vertex_attr_array![0 => Float32x2, 1 => Float32x2, 2 => Unorm8x4];
const LIGHT_ATTRIBUTES: [wgpu::VertexAttribute; 1] = wgpu::vertex_attr_array![3 => Float32x4];
const DARK_ATTRIBUTES: [wgpu::VertexAttribute; 1] = wgpu::vertex_attr_array![4 => Float32x3];

fn vertex_layout() -> wgpu::VertexBufferLayout<'static> {
    wgpu::VertexBufferLayout { array_stride: 20, step_mode: wgpu::VertexStepMode::Vertex, attributes: &VERTEX_ATTRIBUTES }
}
fn light_layout() -> wgpu::VertexBufferLayout<'static> {
    wgpu::VertexBufferLayout { array_stride: 16, step_mode: wgpu::VertexStepMode::Vertex, attributes: &LIGHT_ATTRIBUTES }
}
fn dark_layout() -> wgpu::VertexBufferLayout<'static> {
    wgpu::VertexBufferLayout { array_stride: 12, step_mode: wgpu::VertexStepMode::Vertex, attributes: &DARK_ATTRIBUTES }
}

fn texture_entry(binding: u32) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding,
        visibility: wgpu::ShaderStages::FRAGMENT,
        ty: wgpu::BindingType::Texture {
            sample_type: wgpu::TextureSampleType::Float { filterable: false },
            view_dimension: wgpu::TextureViewDimension::D2,
            multisampled: false,
        },
        count: None,
    }
}

fn uniform_entry(binding: u32, size: u64) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding,
        visibility: wgpu::ShaderStages::VERTEX_FRAGMENT,
        ty: wgpu::BindingType::Buffer {
            ty: wgpu::BufferBindingType::Uniform,
            has_dynamic_offset: true,
            min_binding_size: wgpu::BufferSize::new(size),
        },
        count: None,
    }
}

/// What the pipelines of custom shaders are given: the rows of parameters, and the page of a draw or the plane of a filter,
/// then four extra pictures, then what is drawn already.
pub struct ShaderLayouts {
    pub pipeline: wgpu::PipelineLayout,
    rows: wgpu::BindGroupLayout,
    pictures: wgpu::BindGroupLayout,
}

pub fn shader_layouts(device: &wgpu::Device) -> ShaderLayouts {
    let layout = |label, entries: &[wgpu::BindGroupLayoutEntry]| device.create_bind_group_layout(
        &wgpu::BindGroupLayoutDescriptor { label: Some(label), entries });
    let codes = layout("premultiplied codes", &[texture_entry(0)]);
    let uniforms = layout("frame uniforms", &[uniform_entry(0, DRAW_RECORD), uniform_entry(1, CLIP_RECORD)]);
    // A vertex function asks for the size of its picture, the first of them.
    let mut entries = std::array::from_fn::<_, 6, _>(|i| texture_entry(i as u32));
    entries[0].visibility |= wgpu::ShaderStages::VERTEX;
    let pictures = layout("shader pictures", &entries);
    let rows = layout("shader rows", &[uniform_entry(0, WINDOW_BYTES)]);
    let pipeline = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
        label: Some("custom shaders"), bind_group_layouts: &[Some(&codes), Some(&uniforms), Some(&pictures), Some(&rows)],
        immediate_size: 0,
    });
    ShaderLayouts { pipeline, rows, pictures }
}

/// The blend of a custom shader, by the number that the scene has for it.
pub fn shader_blend(blend: usize) -> Option<wgpu::BlendState> {
    blend_state([Blend::Normal, Blend::Add, Blend::Multiply, Blend::Screen, Blend::Erase, Blend::Replace][blend])
}

pub fn shader_source(name: &str) -> String {
    let common = include_str!("shaders/common.wgsl");
    let body = match name {
        "project" => include_str!("shaders/project.wgsl"),
        "quad" => include_str!("shaders/quad.wgsl"),
        "filter" => include_str!("shaders/filter.wgsl"),
        "present" => include_str!("shaders/present.wgsl"),
        "post" => include_str!("shaders/post.wgsl"),
        _ => unreachable!(),
    };
    format!("{common}\n{body}")
}

fn create_pipeline(device: &wgpu::Device, layout: &wgpu::PipelineLayout, module: &wgpu::ShaderModule,
    vertex: &str, fragment: &str, buffers: &[Option<wgpu::VertexBufferLayout>], blend: Blend,
    format: wgpu::TextureFormat) -> wgpu::RenderPipeline {
    device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
        label: Some(fragment),
        layout: Some(layout),
        vertex: wgpu::VertexState {
            module, entry_point: Some(vertex), compilation_options: Default::default(), buffers,
        },
        primitive: wgpu::PrimitiveState::default(),
        depth_stencil: None,
        multisample: wgpu::MultisampleState::default(),
        fragment: Some(wgpu::FragmentState {
            module, entry_point: Some(fragment), compilation_options: Default::default(),
            targets: &[Some(wgpu::ColorTargetState { format, blend: blend_state(blend), write_mask: wgpu::ColorWrites::ALL })],
        }),
        multiview_mask: None,
        cache: None,
    })
}

fn put<T: Copy>(arena: &mut [u8], at: usize, value: T) {
    let size = std::mem::size_of::<T>();
    let bytes = unsafe { std::slice::from_raw_parts(&value as *const T as *const u8, size) };
    arena[at..at + size].copy_from_slice(bytes);
}

impl Renderer2D {
    /// `format` is the stage format: pipelines and effect planes follow it,
    /// pages stay 8-bit sRGB.
    /// `shader_threads` build custom shaders. With none they are built where they are asked for, as offscreen runs do.
    pub fn new(device: wgpu::Device, queue: wgpu::Queue, format: wgpu::TextureFormat, shader_threads: usize) -> Self {
        let decoder = unsafe { egret_frame2d_create() };
        assert!(!decoder.is_null(), "decoder allocation");
        let codes_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("premultiplied codes"), entries: &[texture_entry(0)],
        });
        let uniform_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("frame uniforms"), entries: &[uniform_entry(0, DRAW_RECORD), uniform_entry(1, CLIP_RECORD)],
        });
        let page_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("page"), entries: &[texture_entry(0)],
        });
        let filter_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("effect inputs"), entries: &[texture_entry(0), texture_entry(1), texture_entry(2)],
        });
        // The process-lifetime 256 x 256 table: column = straight code, row = alpha.
        let codes = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("premultiplied codes"),
            size: wgpu::Extent3d { width: 256, height: 256, depth_or_array_layers: 1 },
            mip_level_count: 1, sample_count: 1, dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::R8Unorm,
            usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
            view_formats: &[],
            texture_binding_view_dimension: None,
        });
        let table = unsafe { std::slice::from_raw_parts(egret_frame2d_premultiplied_codes(), 256 * 256) };
        queue.write_texture(codes.as_image_copy(), table,
            wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(256), rows_per_image: Some(256) },
            wgpu::Extent3d { width: 256, height: 256, depth_or_array_layers: 1 });
        let codes_view = codes.create_view(&Default::default());
        let codes_bind = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("premultiplied codes"), layout: &codes_layout,
            entries: &[wgpu::BindGroupEntry { binding: 0, resource: wgpu::BindingResource::TextureView(&codes_view) }],
        });
        let project_pipeline_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("project"), bind_group_layouts: &[Some(&codes_layout), Some(&uniform_layout), Some(&page_layout)],
            immediate_size: 0,
        });
        let filter_pipeline_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("filter"), bind_group_layouts: &[Some(&codes_layout), Some(&uniform_layout), Some(&filter_layout)],
            immediate_size: 0,
        });
        let module = |name: &str| device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some(name), source: wgpu::ShaderSource::Wgsl(shader_source(name).into()),
        });
        let mut pipeline_ms = Vec::new();
        let started = Instant::now();
        let project_module = module("project");
        let quad_module = module("quad");
        let filter_module = module("filter");
        pipeline_ms.push(("modules", elapsed_ms(started)));
        let geometry = [Some(vertex_layout()), Some(light_layout())];
        let mut timed = |name: &'static str, create: &dyn Fn() -> wgpu::RenderPipeline| {
            let started = Instant::now();
            let pipeline = create();
            pipeline_ms.push((name, elapsed_ms(started)));
            pipeline
        };
        let normal = timed("normal", &|| create_pipeline(&device, &project_pipeline_layout, &project_module,
            "project_vertex", "project_fragment", &geometry, Blend::Normal, format));
        let add = timed("add", &|| create_pipeline(&device, &project_pipeline_layout, &project_module,
            "project_vertex", "project_fragment", &geometry, Blend::Add, format));
        let multiply = timed("multiply", &|| create_pipeline(&device, &project_pipeline_layout, &project_module,
            "project_vertex", "project_fragment", &geometry, Blend::Multiply, format));
        let quad_pipeline = timed("quad", &|| create_pipeline(&device, &project_pipeline_layout, &quad_module,
            "quad_vertex", "quad_fragment", &[Some(vertex_layout())], Blend::Normal, format));
        let filter_pipeline = timed("filter", &|| create_pipeline(&device, &filter_pipeline_layout, &filter_module,
            "filter_vertex", "filter_fragment", &[], Blend::Replace, format));
        let composite_pipeline = timed("composite", &|| create_pipeline(&device, &filter_pipeline_layout, &filter_module,
            "filter_vertex", "filter_fragment", &[], Blend::Normal, format));
        let shader_layouts = shader_layouts(&device);
        let shaders = Shaders::new(device.clone(), format, shader_layouts.pipeline.clone(), shader_threads);
        let uniform_alignment = (device.limits().min_uniform_buffer_offset_alignment as u64).max(256);
        let mut renderer = Self {
            device, queue, decoder, pages: HashMap::new(), resident_bytes: 0, peak_bytes: 0, codes_bind, uniform_layout,
            page_layout, filter_layout, project_pipeline_layout, project_module,
            draw_pipelines: [Some(normal), Some(add), Some(multiply), None, None],
            tint_pipelines: [None, None, None, None, None],
            quad_pipeline, filter_pipeline, composite_pipeline,
            arena: Vec::new(),
            arena_buffer: GrowBuffer::new("frame uniforms", wgpu::BufferUsages::UNIFORM),
            arena_bind: None,
            vertices: GrowBuffer::new("vertices", wgpu::BufferUsages::VERTEX),
            indices: GrowBuffer::new("indices", wgpu::BufferUsages::INDEX),
            lights: GrowBuffer::new("lights", wgpu::BufferUsages::VERTEX),
            darks: GrowBuffer::new("darks", wgpu::BufferUsages::VERTEX),
            white_lights: GrowBuffer::new("white lights", wgpu::BufferUsages::VERTEX),
            white_count: 0,
            zero_darks: GrowBuffer::new("zero darks", wgpu::BufferUsages::VERTEX),
            planes: Vec::new(), plane_size: (0, 0), planes_copy: false, screen: None, shaders, shader_layouts,
            shader_vertices: GrowBuffer::new("shader vertices", wgpu::BufferUsages::VERTEX),
            shader_indices: GrowBuffer::new("shader indices", wgpu::BufferUsages::INDEX),
            shader_rows: GrowBuffer::new("shader rows", wgpu::BufferUsages::UNIFORM), shader_rows_bind: None,
            uniform_alignment, stats: FrameStats::default(), pipeline_ms, digest: None, format,
            mips: None, library: None, world: None, world_decoder: std::ptr::null_mut(), world_supported: false, serial: 0, world_frame: None,
            confirmed_frame: -1, world_status: 0,
        };
        renderer.insert_solid();
        renderer
    }

    /// Slot 0 is the opaque white page untextured draws sample, as in the
    /// Metal host. It is host-owned and never registered with the decoder.
    fn insert_solid(&mut self) {
        let texture = self.device.create_texture(&wgpu::TextureDescriptor {
            label: Some("solid page"),
            size: wgpu::Extent3d { width: 1, height: 1, depth_or_array_layers: 1 },
            mip_level_count: 1, sample_count: 1, dimension: wgpu::TextureDimension::D2, format: STAGE_FORMAT,
            usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST | wgpu::TextureUsages::COPY_SRC,
            view_formats: &[],
            texture_binding_view_dimension: None,
        });
        self.queue.write_texture(texture.as_image_copy(), &[255, 255, 255, 255],
            wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(4), rows_per_image: Some(1) },
            wgpu::Extent3d { width: 1, height: 1, depth_or_array_layers: 1 });
        let view = texture.create_view(&Default::default());
        let bind = self.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("solid page"), layout: &self.page_layout,
            entries: &[wgpu::BindGroupEntry { binding: 0, resource: wgpu::BindingResource::TextureView(&view) }],
        });
        // World3D samples slot 0 for a material without a map: white as
        // colour and as data.
        let data = self.device.create_texture(&wgpu::TextureDescriptor {
            label: Some("solid data page"),
            size: wgpu::Extent3d { width: 1, height: 1, depth_or_array_layers: 1 },
            mip_level_count: 1, sample_count: 1, dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba8Unorm,
            usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST | wgpu::TextureUsages::COPY_SRC,
            view_formats: &[],
            texture_binding_view_dimension: None,
        });
        self.queue.write_texture(data.as_image_copy(), &[255, 255, 255, 255],
            wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(4), rows_per_image: Some(1) },
            wgpu::Extent3d { width: 1, height: 1, depth_or_array_layers: 1 });
        let data_view = data.create_view(&Default::default());
        let world_color = Some(texture.create_view(&Default::default()));
        self.pages.insert(0, Page { texture, bind, view, bytes: 0, world_color, world_data: Some((data, data_view)), serial: 0 });
    }

    /// Admit World3D packets: the adapter runs storage buffers in vertex
    /// shaders. The library may already be building their pipelines.
    pub fn enable_world(&mut self, library: Arc<Library>) {
        self.world_supported = true;
        self.mips = Some(Mips::new(&self.device, library.clone()));
        self.library = Some(library);
    }

    /// How the World3D pipelines were built, as JSON, once World3D is enabled.
    pub fn pipeline_report(&self) -> Option<String> {
        self.library.as_ref().map(|library| library.describe())
    }

    pub fn world_supported(&self) -> bool { self.world_supported }
    pub fn shaders(&mut self) -> &mut Shaders { &mut self.shaders }
    pub fn shaders_timing(&self) -> crate::shader2d::Timing { self.shaders.timing() }

    /// Registers the shaders that a renderer on another device had, under the same numbers.
    pub fn adopt_shaders(&mut self, descriptions: Vec<(u32, String)>) -> Result<(), String> {
        descriptions.iter().try_for_each(|(number, text)| self.shaders.register(*number, text))
    }

    pub fn device(&self) -> &wgpu::Device { &self.device }
    pub fn queue(&self) -> &wgpu::Queue { &self.queue }
    pub fn resident_bytes(&self) -> u64 { self.resident_bytes }
    pub fn peak_bytes(&self) -> u64 { self.peak_bytes }
    pub fn page_count(&self) -> usize { self.pages.len().saturating_sub(1) }
    pub fn plane_bytes(&self) -> u64 {
        let texel = self.format.block_copy_size(None).unwrap_or(4) as u64;
        (self.planes.len() + usize::from(self.screen.is_some())) as u64 * self.plane_size.0 as u64 * self.plane_size.1 as u64 * texel
    }

    /// Admit a straight sRGB RGBA8 page. The previous texture stays alive in
    /// earlier submissions until the GPU retires them.
    /// Keep a digest of the inputs from here on.
    pub fn digest_inputs(&mut self) {
        self.digest.get_or_insert_with(|| (DefaultHasher::new(), 0));
    }

    /// The digest of the inputs so far, and the bytes it covers.
    pub fn input_digest(&self) -> Option<(u64, u64)> {
        self.digest.as_ref().map(|(hasher, bytes)| (hasher.finish(), *bytes))
    }

    fn fold(&mut self, kind: u8, values: &[u32], bytes: &[u8]) {
        if let Some((hasher, count)) = self.digest.as_mut() {
            hasher.write_u8(kind);
            for value in values {
                hasher.write_u32(*value);
            }
            hasher.write_usize(bytes.len());
            hasher.write(bytes);
            *count += bytes.len() as u64;
        }
    }

    /// `world_color` keeps every level of the sRGB texture for World3D
    /// colour sampling; `world_data` adds a linear copy with every level for
    /// World3D data maps. Both count against the residency limit. False
    /// where the graphics card has no memory for it, and the game then does
    /// with less.
    pub fn upload(&mut self, slot: u32, width: u32, height: u32, rgba: &[u8], world_color: bool, world_data: bool) -> bool {
        if world_color || world_data {
            self.fold(1, &[slot, width, height, world_color as u32, world_data as u32], rgba);
        } else {
            self.fold(1, &[slot, width, height], rgba);
        }
        if slot == 0 || slot > 255 || width == 0 || width > 16384 || height == 0 || height > 16384
            || (width as usize) * (height as usize) * 4 != rgba.len() || rgba.len() > PAGE_BYTES {
            return false;
        }
        if (world_color || world_data) && !self.world_supported {
            return false;
        }
        let limit = self.device.limits().max_texture_dimension_2d;
        if width > limit || height > limit {
            return false;
        }
        let bytes = page_bytes(width, height, world_color) + if world_data { page_bytes(width, height, true) } else { 0 };
        let previous = self.pages.get(&slot).map_or(0, |page| page.bytes);
        if self.resident_bytes - previous + bytes > TEXTURE_LIMIT {
            return false;
        }
        let levels = if world_color { full_chain(width, height) } else { 1 };
        let mut usage = wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST | wgpu::TextureUsages::COPY_SRC;
        if levels > 1 {
            usage |= wgpu::TextureUsages::RENDER_ATTACHMENT;
        }
        let size = wgpu::Extent3d { width, height, depth_or_array_layers: 1 };
        let Some(texture) = filled_texture(&self.device, &self.queue, &wgpu::TextureDescriptor {
            label: Some("page"), size, mip_level_count: levels, sample_count: 1, dimension: wgpu::TextureDimension::D2,
            format: STAGE_FORMAT, usage, view_formats: &[], texture_binding_view_dimension: None,
        }, rgba) else { return false };
        let data = if world_data {
            let data_levels = full_chain(width, height);
            let mut usage = wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST | wgpu::TextureUsages::COPY_SRC;
            if data_levels > 1 {
                usage |= wgpu::TextureUsages::RENDER_ATTACHMENT;
            }
            let Some(data) = filled_texture(&self.device, &self.queue, &wgpu::TextureDescriptor {
                label: Some("data page"), size, mip_level_count: data_levels, sample_count: 1,
                dimension: wgpu::TextureDimension::D2, format: wgpu::TextureFormat::Rgba8Unorm, usage, view_formats: &[],
                texture_binding_view_dimension: None,
            }, rgba) else { return false };
            Some(data)
        } else {
            None
        };
        // World3D pages are admitted only with World3D, which brings mipmaps.
        let leveled = levels > 1 || data.as_ref().is_some_and(|data| data.mip_level_count() > 1);
        if let (true, Some(mips)) = (leveled, self.mips.as_ref()) {
            // The levels are drawn now, before any frame can sample them.
            let mut encoder = self.device.create_command_encoder(&wgpu::CommandEncoderDescriptor { label: Some("page levels") });
            if levels > 1 {
                mips.generate(&self.device, &mut encoder, &texture, 0);
            }
            if let Some(data) = data.as_ref().filter(|data| data.mip_level_count() > 1) {
                mips.generate(&self.device, &mut encoder, data, 0);
            }
            self.queue.submit([encoder.finish()]);
        }
        if unsafe { egret_frame2d_page(self.decoder, slot, width, height) } != 0 {
            return false;
        }
        let view = texture.create_view(&wgpu::TextureViewDescriptor { mip_level_count: Some(1), ..Default::default() });
        let bind = self.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("page"), layout: &self.page_layout,
            entries: &[wgpu::BindGroupEntry { binding: 0, resource: wgpu::BindingResource::TextureView(&view) }],
        });
        let world_color = world_color.then(|| texture.create_view(&Default::default()));
        let world_data = data.map(|data| {
            let view = data.create_view(&Default::default());
            (data, view)
        });
        self.serial += 1;
        self.resident_bytes = self.resident_bytes - previous + bytes;
        self.peak_bytes = self.peak_bytes.max(self.resident_bytes);
        self.pages.insert(slot, Page { texture, bind, view, bytes, world_color, world_data, serial: self.serial });
        if let Some(world) = self.world.as_mut() {
            world.invalidate_page(slot);
        }
        true
    }

    pub fn release(&mut self, slot: u32) -> bool {
        self.fold(2, &[slot], &[]);
        if slot == 0 || slot > 255 {
            return false;
        }
        let Some(bytes) = self.pages.get(&slot).map(|page| page.bytes) else { return true };
        if unsafe { egret_frame2d_page(self.decoder, slot, 0, 0) } != 0 {
            return false;
        }
        self.pages.remove(&slot);
        self.resident_bytes -= bytes;
        if let Some(world) = self.world.as_mut() {
            world.invalidate_page(slot);
        }
        true
    }

    pub fn release_all(&mut self) {
        let slots: Vec<u32> = self.pages.keys().copied().filter(|slot| *slot != 0).collect();
        for slot in slots {
            self.release(slot);
        }
        self.planes.clear();
        self.screen = None;
        self.reset_world();
    }

    fn reserve(&mut self, size: u64) -> u32 {
        let at = (self.arena.len() as u64).div_ceil(self.uniform_alignment) * self.uniform_alignment;
        self.arena.resize((at + size) as usize, 0);
        at as u32
    }

    fn clip_record(&mut self, clips: &[AffineClip2D], logical: [f32; 2], width: u32, height: u32) -> Result<u32, String> {
        if clips.len() > MAX_CLIPS {
            return Err("too many affine clips".into());
        }
        let at = self.reserve(CLIP_RECORD) as usize;
        put(&mut self.arena, at, clips.len() as u32);
        if !clips.is_empty() {
            put(&mut self.arena, at + 8, [logical[0] / width as f32, logical[1] / height as f32]);
        }
        for (index, clip) in clips.iter().enumerate() {
            let row = at + 16 + index * 48;
            let i = clip.inverse;
            let r = clip.rect;
            put(&mut self.arena, row, [i[0], i[1], i[2], i[3]]);
            put(&mut self.arena, row + 16, [i[4], i[5], r[0], r[1]]);
            put(&mut self.arena, row + 32, [r[2], r[3], 0.0f32, 0.0f32]);
        }
        Ok(at as u32)
    }

    fn filter_record(&mut self, base: &[u8; 192], operation: i32, radius: i32) -> u32 {
        let at = self.reserve(DRAW_RECORD) as usize;
        self.arena[at..at + 192].copy_from_slice(base);
        put(&mut self.arena, at, operation);
        put(&mut self.arena, at + 4, radius);
        at as u32
    }

    fn plane(&self, label: &str, width: u32, height: u32, usage: wgpu::TextureUsages) -> Plane {
        let texture = self.device.create_texture(&wgpu::TextureDescriptor {
            label: Some(label),
            size: wgpu::Extent3d { width, height, depth_or_array_layers: 1 },
            mip_level_count: 1, sample_count: 1, dimension: wgpu::TextureDimension::D2, format: self.format,
            usage: usage | wgpu::TextureUsages::TEXTURE_BINDING,
            view_formats: &[],
            texture_binding_view_dimension: None,
        });
        let view = texture.create_view(&Default::default());
        Plane { texture, view }
    }

    /// `copies` tells that a custom shader of this frame reads what is drawn already.
    fn prepare_planes(&mut self, count: usize, width: u32, height: u32, copies: bool) {
        if self.plane_size != (width, height) || (copies && !self.planes_copy) {
            self.planes_copy = copies;
            self.screen = None;
            self.planes.clear();
            self.plane_size = (width, height);
        }
        self.planes.truncate(count);
        while self.planes.len() < count {
            let copy = if self.planes_copy { wgpu::TextureUsages::COPY_SRC } else { wgpu::TextureUsages::empty() };
            let plane = self.plane("effect plane", width, height, wgpu::TextureUsages::RENDER_ATTACHMENT | copy);
            self.planes.push(plane);
        }
        if copies && self.screen.is_none() {
            self.screen = Some(self.plane("screen of a shader", width, height, wgpu::TextureUsages::COPY_DST));
        }
    }

    /// The record of a draw or a filter of a custom shader: `S2DFrame` in custom.wgsl.
    fn shader_record(&mut self, frame: &ShaderFrame2D, shader: &ShaderUse2D, linear_filter: bool, logical: [f32; 2],
        width: u32, height: u32) -> u32 {
        let at = self.reserve(DRAW_RECORD) as usize;
        put(&mut self.arena, at, logical);
        put(&mut self.arena, at + 8, [width as f32, height as f32]);
        put(&mut self.arena, at + 16, frame.time);
        put(&mut self.arena, at + 20, [shader.flags | if linear_filter { POLICY_LINEAR } else { 0 }, shader.row, 0]);
        put(&mut self.arena, at + 32, shader.bounds);
        at as u32
    }

    /// The vertices and indices of all draws with custom shaders, and the rows of parameters in windows.
    fn upload_shader_frame(&mut self, frame: &ShaderFrame2D) {
        let (vertices, indices, rows) = unsafe { (slice(frame.vertices, frame.vertex_count), slice(frame.indices, frame.index_count),
            slice(frame.vectors, frame.vector_count)) };
        Self::write_lane(&self.device, &self.queue, &mut self.shader_vertices, as_bytes(vertices));
        Self::write_lane(&self.device, &self.queue, &mut self.shader_indices, as_bytes(indices));
        // The last window is bound to its end too.
        let bytes = (rows.len() as u64 * 16).div_ceil(WINDOW_BYTES).max(1) * WINDOW_BYTES;
        if self.shader_rows.ensure(&self.device, bytes) || self.shader_rows_bind.is_none() {
            self.shader_rows_bind = Some(self.device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some("shader rows"), layout: &self.shader_layouts.rows,
                entries: &[wgpu::BindGroupEntry { binding: 0, resource: wgpu::BindingResource::Buffer(wgpu::BufferBinding {
                    buffer: self.shader_rows.get(), offset: 0, size: wgpu::BufferSize::new(WINDOW_BYTES) }) }],
            }));
        }
        if !rows.is_empty() {
            self.queue.write_buffer(self.shader_rows.get(), 0, as_bytes(rows));
        }
        self.stats.uniform_bytes += rows.len() as u64 * 16;
    }

    /// The pictures of a draw or a filter: its own, the extra ones, and what is drawn already where it reads that.
    fn shader_pictures(&self, source: &wgpu::TextureView, textures: &[u32; 4], screen: bool) -> Result<wgpu::BindGroup, String> {
        let white = &self.pages.get(&0).ok_or("missing solid page")?.view;
        let mut views = [source, white, white, white, white, white];
        for (view, slot) in views[1..5].iter_mut().zip(textures) {
            *view = &self.pages.get(slot).ok_or("missing picture of a shader")?.view;
        }
        if screen {
            views[5] = &self.screen.as_ref().ok_or("missing screen of a shader")?.view;
        }
        Ok(self.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("shader pictures"), layout: &self.shader_layouts.pictures,
            entries: &std::array::from_fn::<_, 6, _>(|i| wgpu::BindGroupEntry { binding: i as u32,
                resource: wgpu::BindingResource::TextureView(views[i]) }),
        }))
    }

    /// Copies what is drawn on a target or a plane, for the shaders that read it.
    fn copy_screen(&self, from: &wgpu::TextureView, encoder: &mut wgpu::CommandEncoder) -> Result<(), String> {
        let to = &self.screen.as_ref().ok_or("missing screen of a shader")?.texture;
        encoder.copy_texture_to_texture(from.texture().as_image_copy(), to.as_image_copy(), to.size());
        Ok(())
    }

    /// Runs the filters of a group one after the other over its plane, which each replaces.
    fn run_filters(&mut self, filters: &[FilterPlan], depth: usize, encoder: &mut wgpu::CommandEncoder) -> Result<(), String> {
        for filter in filters {
            if depth + 1 >= self.planes.len() {
                return Err("missing effect scratch plane".into());
            }
            let pictures = self.shader_pictures(&self.planes[depth].view, &filter.textures, filter.screen)?;
            let mut pass = Self::begin(encoder, &self.planes[depth + 1].view, wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT));
            pass.set_pipeline(&filter.pipeline);
            pass.set_bind_group(0, &self.codes_bind, &[]);
            pass.set_bind_group(1, self.arena_bind.as_ref().unwrap(), &[filter.record, 0]);
            pass.set_bind_group(2, &pictures, &[]);
            pass.set_bind_group(3, self.shader_rows_bind.as_ref().unwrap(), &[filter.window]);
            pass.draw(0..6, 0..1);
            drop(pass);
            self.planes.swap(depth, depth + 1);
            self.stats.passes += 1;
            self.stats.draws += 1;
        }
        Ok(())
    }

    fn upload_arena(&mut self) {
        let replaced = self.arena_buffer.ensure(&self.device, self.arena.len() as u64 + CLIP_RECORD);
        if replaced || self.arena_bind.is_none() {
            let buffer = self.arena_buffer.get();
            self.arena_bind = Some(self.device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some("frame uniforms"), layout: &self.uniform_layout,
                entries: &[
                    wgpu::BindGroupEntry { binding: 0, resource: wgpu::BindingResource::Buffer(wgpu::BufferBinding {
                        buffer, offset: 0, size: wgpu::BufferSize::new(DRAW_RECORD) }) },
                    wgpu::BindGroupEntry { binding: 1, resource: wgpu::BindingResource::Buffer(wgpu::BufferBinding {
                        buffer, offset: 0, size: wgpu::BufferSize::new(CLIP_RECORD) }) },
                ],
            }));
        }
        let padded = (self.arena.len() + 3) & !3;
        self.arena.resize(padded, 0);
        self.queue.write_buffer(self.arena_buffer.get(), 0, &self.arena);
        self.stats.uniform_bytes = self.arena.len() as u64;
    }

    fn write_lane(device: &wgpu::Device, queue: &wgpu::Queue, lane: &mut GrowBuffer, bytes: &[u8]) {
        lane.ensure(device, bytes.len() as u64);
        if !bytes.is_empty() {
            queue.write_buffer(lane.get(), 0, bytes);
        }
    }

    fn white_lights(&mut self, count: u64) {
        let replaced = self.white_lights.ensure(&self.device, count.max(1) * 16);
        if replaced {
            self.white_count = 0;
        }
        if self.white_count < count {
            let total = self.white_lights.capacity / 16;
            let white: Vec<f32> = vec![1.0; (total * 4) as usize];
            self.queue.write_buffer(self.white_lights.get(), 0, as_bytes(&white));
            self.white_count = total;
        }
    }

    fn pipeline(&mut self, two_color: bool, blend: Blend) -> &wgpu::RenderPipeline {
        let index = blend as usize;
        let (vertex, fragment) = if two_color { ("tint_vertex", "tint_fragment") } else { ("project_vertex", "project_fragment") };
        let missing = if two_color { self.tint_pipelines[index].is_none() } else { self.draw_pipelines[index].is_none() };
        if missing {
            let buffers: Vec<Option<wgpu::VertexBufferLayout>> = if two_color {
                vec![Some(vertex_layout()), Some(light_layout()), Some(dark_layout())]
            } else {
                vec![Some(vertex_layout()), Some(light_layout())]
            };
            let started = Instant::now();
            let created = create_pipeline(&self.device, &self.project_pipeline_layout, &self.project_module, vertex,
                fragment, &buffers, blend, self.format);
            let names = if two_color { ["tint", "tintAdd", "tintMultiply", "tintScreen", "tintErase"] }
                else { ["normal", "add", "multiply", "screen", "erase"] };
            self.pipeline_ms.push((names[index], elapsed_ms(started)));
            if two_color { self.tint_pipelines[index] = Some(created) } else { self.draw_pipelines[index] = Some(created) }
        }
        if two_color { self.tint_pipelines[index].as_ref().unwrap() } else { self.draw_pipelines[index].as_ref().unwrap() }
    }

    /// Decode and record one standalone 2D packet into `target`.
    pub fn encode(&mut self, packet: &[u8], target: &wgpu::TextureView, width: u32, height: u32,
        encoder: &mut wgpu::CommandEncoder) -> Result<(), String> {
        self.fold(3, &[width, height], packet);
        self.stats = FrameStats::default();
        self.world_frame = None;
        self.world_status = 0;
        if packet.len() >= 3 && &packet[..3] == b"E3D" {
            return self.encode_world(packet, target, width, height, encoder);
        }
        // Staged geometry belongs to the World3D frame that follows it.
        self.discard_world_batches();
        if packet.len() >= 4 && &packet[..4] == b"EGR2" {
            return self.encode_quads(packet, target, width, height, encoder);
        }
        if packet.len() >= 4 && (&packet[..4] == b"CBR1" || &packet[..4] == b"LFR1") {
            return Err("coded or retained-layer UI is not admitted by the desktop host yet".into());
        }
        self.encode_project(packet, target, width, height, encoder)
    }

    fn begin<'a>(encoder: &mut wgpu::CommandEncoder, view: &wgpu::TextureView, load: wgpu::LoadOp<wgpu::Color>)
        -> wgpu::RenderPass<'static> {
        encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: None,
            color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                view, depth_slice: None, resolve_target: None,
                ops: wgpu::Operations { load, store: wgpu::StoreOp::Store },
            })],
            depth_stencil_attachment: None,
            timestamp_writes: None,
            occlusion_query_set: None,
            multiview_mask: None,
        }).forget_lifetime()
    }

    fn encode_quads(&mut self, packet: &[u8], target: &wgpu::TextureView, width: u32, height: u32,
        encoder: &mut wgpu::CommandEncoder) -> Result<(), String> {
        let mut scene = Decoded2D::default();
        let status = unsafe { egret_frame2d_decode(self.decoder, packet.as_ptr(), packet.len(), width, height, &mut scene) };
        if status != 0 {
            return Err(format!("EGR2 decode refused the packet (status {status})"));
        }
        self.record_quads(&scene, target, width, height, encoder, false)
    }

    /// Record decoded quads; over a World3D scene they load what it drew.
    fn record_quads(&mut self, scene: &Decoded2D, target: &wgpu::TextureView, width: u32, height: u32,
        encoder: &mut wgpu::CommandEncoder, load_existing: bool) -> Result<(), String> {
        let vertices = unsafe { slice(scene.vertices, scene.vertex_count) };
        let draws = unsafe { slice(scene.draws, scene.draw_count) };
        self.arena.clear();
        let zero_clips = self.clip_record(&[], scene.logical_size, width, height)?;
        let mut records = Vec::with_capacity(draws.len());
        for draw in draws {
            let at = self.reserve(DRAW_RECORD) as usize;
            put(&mut self.arena, at, draw.region);
            put(&mut self.arena, at + 16, scene.logical_size);
            put(&mut self.arena, at + 24, draw.opacity);
            records.push(at as u32);
        }
        self.upload_arena();
        Self::write_lane(&self.device, &self.queue, &mut self.vertices, as_bytes(vertices));
        let clear = wgpu::Color { r: linear(scene.clear_rgba[0]), g: linear(scene.clear_rgba[1]),
            b: linear(scene.clear_rgba[2]), a: 1.0 };
        let mut pass = Self::begin(encoder, target, if load_existing { wgpu::LoadOp::Load } else { wgpu::LoadOp::Clear(clear) });
        self.stats.passes = 1;
        self.stats.vertices = vertices.len() as u32;
        pass.set_pipeline(&self.quad_pipeline);
        pass.set_bind_group(0, &self.codes_bind, &[]);
        pass.set_vertex_buffer(0, self.vertices.get().slice(..));
        let arena = self.arena_bind.as_ref().unwrap();
        for (draw, record) in draws.iter().zip(records) {
            let Some(rect) = scissor(draw.scissor, width, height) else { continue };
            let page = self.pages.get(&draw.page).ok_or("missing EGR2 page")?;
            pass.set_bind_group(1, arena, &[record, zero_clips]);
            pass.set_bind_group(2, &page.bind, &[]);
            pass.set_scissor_rect(rect[0], rect[1], rect[2], rect[3]);
            pass.draw(draw.first..draw.first + draw.count, 0..1);
            self.stats.draws += 1;
        }
        Ok(())
    }

    fn encode_project(&mut self, packet: &[u8], target: &wgpu::TextureView, width: u32, height: u32,
        encoder: &mut wgpu::CommandEncoder) -> Result<(), String> {
        let mut scene = ProjectFrame2D::default();
        let status = unsafe {
            egret_frame2d_decode_project(self.decoder, packet.as_ptr(), packet.len(), width, height, &mut scene)
        };
        if status != 0 {
            return Err(format!("project decode refused the packet (status {status})"));
        }
        self.record_project(&scene, target, width, height, encoder, false)
    }

    /// Record a decoded project frame; a World3D HUD loads what the world drew.
    fn record_project(&mut self, scene: &ProjectFrame2D, target: &wgpu::TextureView, width: u32, height: u32,
        encoder: &mut wgpu::CommandEncoder, load_existing: bool) -> Result<(), String> {
        let vertices = unsafe { slice(scene.vertices, scene.vertex_count) };
        let indices = unsafe { slice(scene.indices, scene.index_count) };
        let lights = unsafe { slice(scene.lights, if scene.lights.is_null() { 0 } else { scene.vertex_count }) };
        let commands = unsafe { slice(scene.commands, scene.command_count) };
        let effects = unsafe { slice(scene.effects, scene.effect_count) };
        let mut dark_count = 0usize;
        let dark_source = unsafe { egret_frame2d_get_vertex_darks(self.decoder, &mut dark_count) };
        if !dark_source.is_null() && dark_count != scene.vertex_count {
            return Err("invalid decoded vertex dark lane".into());
        }
        let darks = unsafe { slice(dark_source, dark_count) };
        let tint_modes = unsafe { egret_frame2d_project_tint_modes(self.decoder) };
        let two_color = tint_modes & 2 != 0;
        let shader_frame = unsafe { egret_frame2d_get_shader_frame(self.decoder).as_ref() };
        let programs = shader_frame.map_or(&[][..], |frame| unsafe { slice(frame.programs, frame.program_count) });
        self.prepare_planes(scene.auxiliary_count as usize, width, height, shader_frame.is_some_and(|frame| frame.reads_screen != 0));

        // Plan every uniform record first, then upload once and record passes.
        self.arena.clear();
        let zero_clips = self.clip_record(&[], scene.logical_size, width, height)?;
        let mut steps = Vec::with_capacity(commands.len());
        // The draws before which what is drawn so far is copied, in their order.
        let mut copies: Vec<usize> = Vec::new();
        let mut last_clips: (*const AffineClip2D, usize, u32) = (std::ptr::null(), usize::MAX, zero_clips);
        for (index, command) in commands.iter().enumerate() {
            match command.kind {
                KIND_ENTER => steps.push(Step::Enter),
                KIND_EXIT => {
                    let effect_index = command.first as usize;
                    let effect = effects.get(effect_index).ok_or("invalid effect index")?;
                    let mask = unsafe { egret_frame2d_get_effect_mask(self.decoder, effect_index).as_ref() };
                    let mut count = 0usize;
                    let source = unsafe { egret_frame2d_get_effect_clips(self.decoder, effect_index, &mut count) };
                    let effect_clips = unsafe { slice(source, count) };
                    let clips = self.clip_record(effect_clips, scene.logical_size, width, height)?;
                    let mut base = [0u8; 192];
                    put(&mut base, 8, effect.shift);
                    put(&mut base, 16, [effect.has_matrix, effect.has_glow, effect.inner, effect.knockout,
                        effect.outline, effect.glow_rgb]);
                    put(&mut base, 40, [effect.strength, effect.alpha]);
                    put(&mut base, 48, effect.matrix);
                    if let Some(mask) = mask {
                        if !self.pages.contains_key(&mask.page) {
                            return Err("missing resident effect mask page".into());
                        }
                        put(&mut base, 128, 1u32);
                        put(&mut base, 136, [scene.logical_size[0] / width as f32, scene.logical_size[1] / height as f32]);
                        let i = mask.inverse;
                        put(&mut base, 144, [i[0], i[1], i[2], i[3]]);
                        put(&mut base, 160, [i[4], i[5], 0.0, 0.0]);
                        put(&mut base, 176, mask.rect);
                    }
                    let empty = effect.scissor[2] == 0 || effect.scissor[3] == 0;
                    let mut is_copied = false;
                    let blur_h = self.filter_record(&base, 0, effect.blur_radius[0]);
                    let blur_v = self.filter_record(&base, 1, effect.blur_radius[1]);
                    let spread_h = self.filter_record(&base, 2, effect.spread_radius[0]);
                    let composite = self.filter_record(&base, 3, effect.spread_radius[1]);
                    let mut filters = Vec::new();
                    if let Some(frame) = shader_frame {
                        let mut count = 0usize;
                        let uses = unsafe { egret_frame2d_get_effect_shaders(self.decoder, effect_index, &mut count) };
                        for shader in unsafe { slice(uses, count) } {
                            let program = programs.get(shader.program as usize).ok_or("invalid shader of an effect")?;
                            is_copied |= shader.copies != 0;
                            // Without its program the group stays as it was before this filter.
                            let Some(pipeline) = self.shaders.pipeline(program.number, FILTER) else { continue };
                            filters.push(FilterPlan { pipeline, record: self.shader_record(frame, shader, true, scene.logical_size, width, height),
                                window: shader.window * 16, textures: shader.textures, screen: program.flags & SHADER_SCREEN != 0 });
                        }
                    }
                    steps.push(Step::Exit(ExitPlan {
                        filters, is_copied, empty, blur: effect.blur_radius[0] != 0 || effect.blur_radius[1] != 0,
                        glow: effect.has_glow != 0, blur_h, blur_v, spread_h, composite, clips,
                        mask: mask.map(|mask| mask.page), scissor: effect.scissor,
                    }));
                    last_clips = (std::ptr::null(), usize::MAX, zero_clips);
                }
                _ => {
                    let shader = if command.kind == KIND_SHADER {
                        let shader = unsafe { egret_frame2d_get_command_shader(self.decoder, index).as_ref() }.ok_or("missing shader of a draw")?;
                        if shader.copies != 0 {
                            copies.push(index);
                        }
                        Some(shader)
                    } else {
                        None
                    };
                    if command.scissor[2] == 0 || command.scissor[3] == 0 {
                        steps.push(Step::Skip);
                        continue;
                    }
                    let mut count = 0usize;
                    let clip_set = unsafe { egret_frame2d_get_command_clips(self.decoder, index, &mut count) };
                    let clips = if clip_set == last_clips.0 && count == last_clips.1 {
                        last_clips.2
                    } else {
                        let record = self.clip_record(unsafe { slice(clip_set, count) }, scene.logical_size, width, height)?;
                        last_clips = (clip_set, count, record);
                        record
                    };
                    if let Some(shader) = shader {
                        let frame = shader_frame.ok_or("missing shader frame")?;
                        let program = programs.get(shader.program as usize).ok_or("invalid shader of a draw")?;
                        let blend = match blend_of(command.policy) {
                            Blend::Add => 1, Blend::Multiply => 2, Blend::Screen => 3, Blend::Erase => 4, _ => 0,
                        };
                        // What a program that cannot be used would colour is not there. The rest of the frame is.
                        steps.push(match self.shaders.pipeline(program.number, blend) {
                            Some(pipeline) => Step::Shader { pipeline, clips, window: shader.window * 16, textures: shader.textures,
                                screen: program.flags & SHADER_SCREEN != 0,
                                draw: self.shader_record(frame, shader, command.policy & POLICY_LINEAR != 0, scene.logical_size, width, height) },
                            None => Step::Skip,
                        });
                        continue;
                    }
                    let at = self.reserve(DRAW_RECORD) as usize;
                    put(&mut self.arena, at, command.region);
                    put(&mut self.arena, at + 16, command.logical_trim);
                    let tint = unsafe { egret_frame2d_get_command_tint(self.decoder, index).as_ref() };
                    let (light, dark) = tint.map_or(([1.0f32; 4], [0.0f32; 3]), |tint| (tint.light, tint.dark));
                    put(&mut self.arena, at + 32, light);
                    put(&mut self.arena, at + 48, dark);
                    put(&mut self.arena, at + 64, scene.logical_size);
                    put(&mut self.arena, at + 72, command.opacity);
                    put(&mut self.arena, at + 76, command.turn);
                    put(&mut self.arena, at + 80, command.policy & POLICY_LINEAR);
                    steps.push(Step::Draw { draw: at as u32, clips });
                }
            }
        }
        self.upload_arena();
        if let Some(frame) = shader_frame {
            self.upload_shader_frame(frame);
        }

        Self::write_lane(&self.device, &self.queue, &mut self.vertices, as_bytes(vertices));
        Self::write_lane(&self.device, &self.queue, &mut self.indices, as_bytes(indices));
        let lit = !lights.is_empty();
        if lit {
            Self::write_lane(&self.device, &self.queue, &mut self.lights, as_bytes(lights));
        } else {
            self.white_lights(vertices.len() as u64);
        }
        if two_color {
            if darks.is_empty() {
                self.zero_darks.ensure(&self.device, vertices.len().max(1) as u64 * 12);
            } else {
                Self::write_lane(&self.device, &self.queue, &mut self.darks, as_bytes(darks));
            }
        }
        // Compile every blend used by this frame before any pass is recorded.
        for command in commands {
            if command.kind == KIND_ARRAYS || command.kind == KIND_INDEXED {
                self.pipeline(two_color, blend_of(command.policy));
            }
        }
        self.stats.vertices = (vertices.len() + shader_frame.map_or(0, |frame| frame.vertex_count)) as u32;

        let alpha = scene.clear_rgba[3] as f64 / 255.0;
        let clear = wgpu::Color { r: linear(scene.clear_rgba[0]) * alpha, g: linear(scene.clear_rgba[1]) * alpha,
            b: linear(scene.clear_rgba[2]) * alpha, a: alpha };
        let mut pass = Some(Self::begin(encoder, target, if load_existing { wgpu::LoadOp::Load } else { wgpu::LoadOp::Clear(clear) }));
        self.stats.passes = 1;
        let mut bind = true;
        let mut depth = 0usize;
        for (index, step) in steps.iter().enumerate() {
            if copies.binary_search(&index).is_ok() {
                pass = None;
                let current = if depth > 0 { self.planes[depth - 1].view.clone() } else { target.clone() };
                self.copy_screen(&current, encoder)?;
                pass = Some(Self::begin(encoder, &current, wgpu::LoadOp::Load));
                self.stats.passes += 1;
                bind = true;
            }
            match step {
                Step::Skip => {}
                Step::Enter => {
                    pass = None;
                    let plane = self.planes.get(depth).ok_or("missing isolated effect plane")?;
                    pass = Some(Self::begin(encoder, &plane.view, wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT)));
                    self.stats.passes += 1;
                    depth += 1;
                    bind = true;
                }
                Step::Exit(plan) => {
                    pass = None;
                    depth = depth.checked_sub(1).ok_or("unbalanced effect exit")?;
                    pass = Some(self.exit_group(plan, depth, target, width, height, encoder)?);
                    bind = true;
                }
                Step::Draw { draw, clips } => {
                    let command = &commands[index];
                    let Some(rect) = scissor(command.scissor, width, height) else { continue };
                    let page = self.pages.get(&command.page).ok_or("missing project page")?;
                    let pipeline = if two_color { &self.tint_pipelines } else { &self.draw_pipelines }
                        [blend_of(command.policy) as usize].as_ref().ok_or("pipeline")?;
                    let current = pass.as_mut().ok_or("no render pass")?;
                    if bind {
                        current.set_bind_group(0, &self.codes_bind, &[]);
                        current.set_vertex_buffer(0, self.vertices.get().slice(..));
                        let light_lane = if lit { self.lights.get() } else { self.white_lights.get() };
                        current.set_vertex_buffer(1, light_lane.slice(..));
                        if two_color {
                            let dark_lane = if darks.is_empty() { self.zero_darks.get() } else { self.darks.get() };
                            current.set_vertex_buffer(2, dark_lane.slice(..));
                        }
                        if !indices.is_empty() {
                            current.set_index_buffer(self.indices.get().slice(..), wgpu::IndexFormat::Uint32);
                        }
                        bind = false;
                    }
                    current.set_pipeline(pipeline);
                    current.set_bind_group(1, self.arena_bind.as_ref().unwrap(), &[*draw, *clips]);
                    current.set_bind_group(2, &page.bind, &[]);
                    current.set_scissor_rect(rect[0], rect[1], rect[2], rect[3]);
                    if command.kind == KIND_INDEXED {
                        current.draw_indexed(command.first..command.first + command.count, 0, 0..1);
                    } else {
                        current.draw(command.first..command.first + command.count, 0..1);
                    }
                    self.stats.draws += 1;
                }
                Step::Shader { pipeline, draw, clips, window, textures, screen } => {
                    let command = &commands[index];
                    let Some(rect) = scissor(command.scissor, width, height) else { continue };
                    let page = self.pages.get(&command.page).ok_or("missing project page")?;
                    let pictures = self.shader_pictures(&page.view, textures, *screen)?;
                    let current = pass.as_mut().ok_or("no render pass")?;
                    current.set_pipeline(pipeline);
                    current.set_bind_group(0, &self.codes_bind, &[]);
                    current.set_bind_group(1, self.arena_bind.as_ref().unwrap(), &[*draw, *clips]);
                    current.set_bind_group(2, &pictures, &[]);
                    current.set_bind_group(3, self.shader_rows_bind.as_ref().unwrap(), &[*window]);
                    current.set_vertex_buffer(0, self.shader_vertices.get().slice(..));
                    current.set_index_buffer(self.shader_indices.get().slice(..), wgpu::IndexFormat::Uint32);
                    current.set_scissor_rect(rect[0], rect[1], rect[2], rect[3]);
                    current.draw_indexed(command.first..command.first + command.count, 0, 0..1);
                    // The lanes of the other draws are bound again.
                    bind = true;
                    self.stats.draws += 1;
                }
            }
        }
        drop(pass);
        if depth != 0 {
            return Err("unbalanced effect groups".into());
        }
        Ok(())
    }

    fn filter_bind(&self, content: &wgpu::TextureView, spread: &wgpu::TextureView, mask: &wgpu::TextureView) -> wgpu::BindGroup {
        self.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("effect inputs"), layout: &self.filter_layout,
            entries: &[
                wgpu::BindGroupEntry { binding: 0, resource: wgpu::BindingResource::TextureView(content) },
                wgpu::BindGroupEntry { binding: 1, resource: wgpu::BindingResource::TextureView(spread) },
                wgpu::BindGroupEntry { binding: 2, resource: wgpu::BindingResource::TextureView(mask) },
            ],
        })
    }

    fn apply(&mut self, record: u32, zero_clips: u32, from: usize, to: usize, encoder: &mut wgpu::CommandEncoder) {
        let source = &self.planes[from].view;
        let bind = self.filter_bind(source, source, source);
        let mut pass = Self::begin(encoder, &self.planes[to].view, wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT));
        pass.set_pipeline(&self.filter_pipeline);
        pass.set_bind_group(0, &self.codes_bind, &[]);
        pass.set_bind_group(1, self.arena_bind.as_ref().unwrap(), &[record, zero_clips]);
        pass.set_bind_group(2, &bind, &[]);
        pass.draw(0..3, 0..1);
        self.stats.passes += 1;
        self.stats.draws += 1;
    }

    fn exit_group(&mut self, plan: &ExitPlan, depth: usize, target: &wgpu::TextureView, width: u32, height: u32,
        encoder: &mut wgpu::CommandEncoder) -> Result<wgpu::RenderPass<'static>, String> {
        let zero_clips = 0;
        if plan.is_copied {
            // A filter sees what is behind its group. Draws after it may read that copy too.
            let behind = if depth > 0 { &self.planes[depth - 1].view } else { target };
            self.copy_screen(behind, encoder)?;
        }
        if plan.empty {
            let parent = if depth > 0 { self.planes[depth - 1].view.clone() } else { target.clone() };
            self.stats.passes += 1;
            return Ok(Self::begin(encoder, &parent, wgpu::LoadOp::Load));
        }
        if depth + 1 >= self.planes.len() && (plan.blur || plan.glow) {
            return Err("missing effect scratch plane".into());
        }
        self.run_filters(&plan.filters, depth, encoder)?;
        if plan.blur {
            self.apply(plan.blur_h, zero_clips, depth, depth + 1, encoder);
            self.apply(plan.blur_v, zero_clips, depth + 1, depth, encoder);
        }
        let mut spread = depth;
        if plan.glow {
            spread = depth + 1;
            self.apply(plan.spread_h, zero_clips, depth, spread, encoder);
        }
        let mask_view = match plan.mask {
            Some(slot) => self.pages.get(&slot).ok_or("missing resident effect mask page")?.view.clone(),
            None => self.planes[depth].view.clone(),
        };
        let bind = self.filter_bind(&self.planes[depth].view, &self.planes[spread].view, &mask_view);
        let parent = if depth > 0 { self.planes[depth - 1].view.clone() } else { target.clone() };
        let mut pass = Self::begin(encoder, &parent, wgpu::LoadOp::Load);
        self.stats.passes += 1;
        if let Some(rect) = scissor(plan.scissor, width, height) {
            pass.set_scissor_rect(rect[0], rect[1], rect[2], rect[3]);
            pass.set_pipeline(&self.composite_pipeline);
            pass.set_bind_group(0, &self.codes_bind, &[]);
            pass.set_bind_group(1, self.arena_bind.as_ref().unwrap(), &[plan.composite, plan.clips]);
            pass.set_bind_group(2, &bind, &[]);
            pass.draw(0..3, 0..1);
            self.stats.draws += 1;
        }
        Ok(pass)
    }
}

impl Renderer2D {
    fn world_parts(&mut self) -> Result<(), String> {
        if !self.world_supported {
            return Err("World3D needs storage buffers in vertex shaders, which this adapter does not offer".into());
        }
        if self.world_decoder.is_null() {
            self.world_decoder = unsafe { egret_world3d_create() };
            if self.world_decoder.is_null() {
                return Err("World3D decoder allocation failed".into());
            }
        }
        if self.world.is_none() {
            let library = self.library.clone().ok_or("World3D was enabled without its pipelines")?;
            self.world = Some(World3D::new(&self.device, &self.queue, library));
        }
        Ok(())
    }

    /// Decode a composable World3D packet, draw the world into `target` and
    /// its HUD over it, as MetalFrame does on iOS.
    fn encode_world(&mut self, packet: &[u8], target: &wgpu::TextureView, width: u32, height: u32,
        encoder: &mut wgpu::CommandEncoder) -> Result<(), String> {
        if packet.len() < 8 {
            return Err("short World3D packet".into());
        }
        self.world_frame = Some(u32::from_le_bytes([packet[4], packet[5], packet[6], packet[7]]));
        self.world_parts()?;
        if packet[3] != b'B' {
            return Err("only composable World3D packets are admitted by the desktop host".into());
        }
        if tail_hud(packet, 48, b"CBR1") || tail_hud(packet, 120, b"LFR2") {
            return Err("coded or retained-layer World3D HUDs are not admitted by the desktop host yet".into());
        }
        let mut decoded = Decoded3D::default();
        let status = unsafe {
            egret_world3d_decode_composable_metal_resident(self.world_decoder, self.decoder, std::ptr::null(), packet.as_ptr(),
                packet.len(), width, height, &mut decoded)
        };
        if status != 0 {
            self.world_status = status;
            return Err(format!("World3D decode refused the packet (status {status})"));
        }
        let mut layered = 0usize;
        unsafe { egret_world3d_get_layered_hud(self.world_decoder, &mut layered) };
        if layered != 0 {
            return Err("retained-layer World3D HUDs are not admitted by the desktop host yet".into());
        }
        // A registered page may lack the World3D views it is sampled through.
        let d = self.world_decoder as *const EgretWorld3D;
        let draws = unsafe { slice(decoded.draws, decoded.draw_count) };
        for (i, draw) in draws.iter().enumerate() {
            let material = unsafe { egret_world3d_get_material(d, i).as_ref() };
            let maps = unsafe { egret_world3d_get_surface_maps(d, i).as_ref() };
            let color = |slot: u32| self.pages.get(&slot).is_some_and(|page| page.world_color.is_some());
            let data = |slot: u32| self.pages.get(&slot).is_some_and(|page| page.world_data.is_some());
            let ready = material.is_some_and(|m| color(draw.page) && data(m.normal_page) && data(m.metal_rough_page))
                && maps.is_none_or(|m| color(m.emissive_page) && data(m.occlusion_page));
            if !ready {
                self.world_status = 2;
                return Err("Required World3D texture usage was not prepared".into());
            }
        }
        // Rust has checked the streamed header; a reset draws only what this
        // transaction defines.
        let flags = packet[160];
        let clear = wgpu::Color { r: linear(decoded.clear_rgba[0]), g: linear(decoded.clear_rgba[1]),
            b: linear(decoded.clear_rgba[2]), a: 1.0 };
        let frame = world3d::Frame {
            decoder: self.world_decoder, world: &decoded, delta: flags & 1 == 0, streamed: true, retain_hidden: flags & 2 != 0,
            target, format: self.format, width, height, clear, pages: &self.pages,
        };
        let mips = self.mips.as_ref().ok_or("missing World3D mipmaps")?;
        let world = self.world.as_mut().ok_or("missing World3D renderer")?;
        world.encode(&frame, mips, encoder)?;
        // The world and every HUD effect share this submission: the HUD
        // loads, not clears, what the world drew.
        match unsafe { egret_world3d_get_project_hud(d).as_ref() } {
            Some(hud) => self.record_project(hud, target, width, height, encoder, true),
            None => self.record_quads(&decoded.hud, target, width, height, encoder, true),
        }
    }

    /// Upload the meshes of one streamed World3D geometry batch.
    pub fn stage_world_batch(&mut self, batch: &[u8]) -> Result<(), String> {
        self.world_parts()?;
        let mut geometries: *const Geometry3D = std::ptr::null();
        let mut count = 0usize;
        let status = unsafe { egret_world3d_stage_batch(self.world_decoder, batch.as_ptr(), batch.len(), &mut geometries, &mut count) };
        if status != 0 {
            self.discard_world_batches();
            return Err(format!("World3D geometry batch refused (status {status})"));
        }
        let staged = self.world.as_mut().ok_or("missing World3D renderer")?.stage(unsafe { slice(geometries, count) });
        if staged.is_err() {
            self.discard_world_batches();
        }
        staged
    }

    pub fn discard_world_batches(&mut self) {
        if !self.world_decoder.is_null() {
            unsafe { egret_world3d_discard_batches(self.world_decoder) };
        }
        if let Some(world) = self.world.as_mut() {
            world.discard_batches();
        }
    }

    /// The id of the last World3D frame the host submitted, or -1.
    pub fn confirmed_frame(&self) -> i64 {
        self.confirmed_frame
    }

    /// The decoder status of the last refused World3D packet: 4 asks for the
    /// full frame, 2 for a page World3D cannot sample yet.
    pub fn world_status(&self) -> i32 {
        self.world_status
    }

    /// The host submitted the frame encoded last (`accepted`) or dropped it.
    pub fn finish_frame(&mut self, accepted: bool) {
        match self.world_frame.take() {
            Some(frame) => {
                if !self.world_decoder.is_null() {
                    unsafe { egret_world3d_finish_resident(self.world_decoder, accepted as u32) };
                }
                if let Some(world) = self.world.as_mut() {
                    world.finish(accepted);
                }
                if accepted {
                    self.confirmed_frame = frame as i64;
                }
            }
            None => {
                if accepted && (self.world.is_some() || self.confirmed_frame >= 0) {
                    self.reset_world();
                }
            }
        }
    }

    /// Let go of every resident World3D mesh, instance row and target.
    pub fn reset_world(&mut self) {
        if !self.world_decoder.is_null() {
            unsafe { egret_world3d_reset_resident(self.world_decoder) };
        }
        self.confirmed_frame = -1;
        self.world = None;
        self.world_frame = None;
    }

    /// The World3D counters of the last accepted frame, as JSON.
    pub fn world_report(&self) -> Option<String> {
        self.world.as_ref().map(World3D::describe)
    }
}

impl Drop for Renderer2D {
    fn drop(&mut self) {
        if let Some(library) = self.library.as_ref() {
            library.stop();
        }
        self.world = None;
        if !self.world_decoder.is_null() {
            unsafe { egret_world3d_destroy(self.world_decoder) };
        }
        unsafe { egret_frame2d_destroy(self.decoder) };
    }
}

fn blend_of(policy: u32) -> Blend {
    if policy & POLICY_ERASE != 0 {
        Blend::Erase
    } else if policy & POLICY_SCREEN != 0 {
        Blend::Screen
    } else if policy & POLICY_MULTIPLY != 0 {
        Blend::Multiply
    } else if policy & POLICY_ADD != 0 {
        Blend::Add
    } else {
        Blend::Normal
    }
}

/// Clamp a decoded physical scissor to the attachment; None when empty.
fn scissor(rect: [u32; 4], width: u32, height: u32) -> Option<[u32; 4]> {
    let x = rect[0].min(width);
    let y = rect[1].min(height);
    let w = rect[2].min(width - x);
    let h = rect[3].min(height - y);
    if w == 0 || h == 0 { None } else { Some([x, y, w, h]) }
}

pub fn as_bytes<T: Copy>(values: &[T]) -> &[u8] {
    unsafe { std::slice::from_raw_parts(values.as_ptr() as *const u8, std::mem::size_of_val(values)) }
}

/// Copy a finished RGBA8 texture back to the CPU, row by row.
pub fn read_texture(device: &wgpu::Device, queue: &wgpu::Queue, texture: &wgpu::Texture) -> Vec<u8> {
    let width = texture.width();
    let height = texture.height();
    let row = (width * 4).div_ceil(256) * 256;
    let buffer = device.create_buffer(&wgpu::BufferDescriptor {
        label: Some("readback"), size: row as u64 * height as u64,
        usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ, mapped_at_creation: false,
    });
    let mut encoder = device.create_command_encoder(&Default::default());
    encoder.copy_texture_to_buffer(texture.as_image_copy(), wgpu::TexelCopyBufferInfo {
        buffer: &buffer,
        layout: wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(row), rows_per_image: Some(height) },
    }, wgpu::Extent3d { width, height, depth_or_array_layers: 1 });
    queue.submit([encoder.finish()]);
    let slice = buffer.slice(..);
    slice.map_async(wgpu::MapMode::Read, |_| {});
    let _ = device.poll(wgpu::PollType::Wait { submission_index: None, timeout: None });
    let data = slice.get_mapped_range().expect("mapped readback");
    let mut pixels = Vec::with_capacity((width * height * 4) as usize);
    for y in 0..height as usize {
        let start = y * row as usize;
        pixels.extend_from_slice(&data[start..start + width as usize * 4]);
    }
    drop(data);
    buffer.unmap();
    pixels
}

#[allow(dead_code)]
pub fn plane_texture(plane: &wgpu::Texture) -> &wgpu::Texture { plane }

#[allow(dead_code)]
fn _unused(planes: &[Plane]) -> usize { planes.iter().map(|plane| plane.texture.width() as usize).sum() }

/// A texture with its first level, or nothing where the graphics card has no
/// memory for it or takes none of this size.
fn filled_texture(device: &wgpu::Device, queue: &wgpu::Queue, descriptor: &wgpu::TextureDescriptor, rgba: &[u8]) -> Option<wgpu::Texture> {
    // Each step is asked for by itself: to write to a texture that is not there is a mistake, which ends the player.
    let is_done = |step: &dyn Fn()| {
        let memory = device.push_error_scope(wgpu::ErrorFilter::OutOfMemory);
        let size = device.push_error_scope(wgpu::ErrorFilter::Validation);
        step();
        // The scopes end in the order in which they lie in each other.
        let size = pollster::block_on(size.pop());
        pollster::block_on(memory.pop()).is_none() && size.is_none()
    };
    let made = std::cell::OnceCell::new();
    if !is_done(&|| { let _ = made.set(device.create_texture(descriptor)); }) {
        return None;
    }
    let texture = made.into_inner()?;
    is_done(&|| queue.write_texture(texture.as_image_copy(), rgba, wgpu::TexelCopyBufferLayout {
        offset: 0, bytes_per_row: Some(descriptor.size.width * 4), rows_per_image: Some(descriptor.size.height),
    }, descriptor.size)).then_some(texture)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_page_that_the_card_refuses_leaves_the_player_alive() {
        // A runner without a graphics card has nothing to refuse a page.
        let Ok((gpu, _)) = crate::gpu::open(crate::gpu::BackendChoice::Auto, true, crate::gpu::ShaderCompiler::Auto,
            wgpu::PowerPreference::None, None) else { return };
        let page = |width: u32| {
            let rgba = vec![255; width as usize * 4];
            filled_texture(&gpu.device, &gpu.queue, &wgpu::TextureDescriptor {
                label: Some("page"), size: wgpu::Extent3d { width, height: 1, depth_or_array_layers: 1 }, mip_level_count: 1,
                sample_count: 1, dimension: wgpu::TextureDimension::D2, format: STAGE_FORMAT,
                usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST, view_formats: &[],
                texture_binding_view_dimension: None,
            }, &rgba)
        };
        // No test can fill a card, and one that is refused for its size takes the same way.
        assert!(page(gpu.device.limits().max_texture_dimension_2d + 1).is_none());
        assert!(page(16).is_some());
    }
}
