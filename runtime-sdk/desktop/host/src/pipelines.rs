// SPDX-License-Identifier: Apache-2.0
//! The render pipelines of World3D and of the mipmaps of its pages, built
//! ahead of play.
//!
//! A frame that needs a pipeline nobody has built waits while the driver
//! compiles it: on a machine's first run, after a driver update, and on every
//! run where the back end keeps no cache, such as the shaders compiled for
//! D3D12. Playing a World3D game for the first time then stalls a few hundred
//! milliseconds on the frame its scene first draws. The host opens this
//! library as soon as it knows the stage format, before the script loads, and
//! builds every pipeline a frame can ask for on background threads, the
//! likeliest first. The render thread takes a pipeline that is ready, waits
//! for one a background thread is building, and builds one that nobody has
//! started.
//!
//! The library outlives the World3D renderer, which is let go whenever a
//! frame draws no world, so a game that returns to a 2D menu and then plays
//! again does not compile its pipelines again.
use std::collections::{HashMap, HashSet, VecDeque};
use std::hash::Hash;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Condvar, Mutex, MutexGuard};
use std::time::{Duration, Instant};

/// The linear scene a World3D post chain reads, and its bloom pyramid.
pub const HDR_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Rgba16Float;
/// Planar reflections and their scene copies, as on iOS.
pub const MIRROR_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Rgba8UnormSrgb;
/// The display-encoded intermediate FXAA reads, and the occlusion target.
pub const LDR_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Rgba8Unorm;
pub const DEPTH_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Depth32Float;
/// The formats of World3D pages and of the environment cube, whose levels
/// the mip pipelines draw.
const MIP_FORMATS: [wgpu::TextureFormat; 2] = [wgpu::TextureFormat::Rgba8UnormSrgb, wgpu::TextureFormat::Rgba8Unorm];
pub const PARAMS_SIZE: u64 = 480;
pub const EXTRA_SIZE: u64 = 224;
pub const LIGHTING_SIZE: u64 = 352;
pub const SHADOW_SIZE: u64 = 448;
pub const SKY_SIZE: u64 = 80;
pub const DOWN_SIZE: u64 = 32;
pub const AO_SIZE: u64 = 96;
pub const COMPOSE_SIZE: u64 = 48;

#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub enum Variant {
    Base,
    Water,
    Thin,
}

#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub struct ColorKey {
    pub variant: Variant,
    pub format: wgpu::TextureFormat,
    /// 0 opaque, 1 alpha, 2 additive.
    pub blend: u8,
    pub depth_write: bool,
    pub cull: bool,
    pub clockwise: bool,
}

#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub enum PostKind {
    Ao,
    Down,
    Up,
    Compose,
    Fxaa,
}

const POST_KINDS: [PostKind; 5] = [PostKind::Ao, PostKind::Down, PostKind::Up, PostKind::Compose, PostKind::Fxaa];

/// One pipeline of the library.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub enum Key {
    Color(ColorKey),
    Shadow,
    Sky(wgpu::TextureFormat),
    Post(PostKind, wgpu::TextureFormat),
    Mip(wgpu::TextureFormat),
}

/// Every pipeline a World3D frame can ask for on a stage of this format, the
/// likeliest first: the lit surfaces, shadow, mipmaps, post chain and sky of
/// the main pass; then water, thin glass and the mirror pass; and last the
/// mirrored windings and the depth writes a material seldom asks for.
pub fn plan(stage: wgpu::TextureFormat) -> Vec<Key> {
    let mut seen = HashSet::new();
    let mut keys = Vec::new();
    let mut push = |key: Key| {
        if seen.insert(key) {
            keys.push(key);
        }
    };
    let color = |variant, format, blend: u8, depth_write, cull, clockwise| {
        Key::Color(ColorKey { variant, format, blend, depth_write, cull, clockwise })
    };
    // A main pass draws into the linear scene of a World3D post chain, or
    // straight onto the stage.
    let mains = [HDR_FORMAT, stage];
    for format in mains {
        for blend in 0..3u8 {
            for cull in [true, false] {
                push(color(Variant::Base, format, blend, blend == 0, cull, false));
            }
        }
    }
    push(Key::Shadow);
    for format in MIP_FORMATS {
        push(Key::Mip(format));
    }
    for (kind, format) in [(PostKind::Down, HDR_FORMAT), (PostKind::Up, HDR_FORMAT), (PostKind::Compose, LDR_FORMAT),
        (PostKind::Fxaa, stage), (PostKind::Compose, stage), (PostKind::Ao, LDR_FORMAT)] {
        push(Key::Post(kind, format));
    }
    for format in mains {
        push(Key::Sky(format));
    }
    // Water draws only in the linear main pass; thin glass in either pass.
    for cull in [true, false] {
        push(color(Variant::Water, HDR_FORMAT, 0, true, cull, false));
    }
    for format in [HDR_FORMAT, stage, MIRROR_FORMAT] {
        for cull in [true, false] {
            push(color(Variant::Thin, format, 1, false, cull, false));
        }
    }
    for blend in 0..3u8 {
        for cull in [true, false] {
            push(color(Variant::Base, MIRROR_FORMAT, blend, blend == 0, cull, false));
        }
    }
    push(Key::Sky(MIRROR_FORMAT));
    for (variant, formats, blends) in [
        (Variant::Base, &[HDR_FORMAT, stage, MIRROR_FORMAT][..], &[0u8, 1, 2][..]),
        (Variant::Water, &[HDR_FORMAT][..], &[0u8][..]),
        (Variant::Thin, &[HDR_FORMAT, stage, MIRROR_FORMAT][..], &[1u8][..]),
    ] {
        for &format in formats {
            for &blend in blends {
                for depth_write in [true, false] {
                    for cull in [true, false] {
                        for clockwise in [false, true] {
                            push(color(variant, format, blend, depth_write, cull, clockwise));
                        }
                    }
                }
            }
        }
    }
    keys
}

/// How the render thread came by a pipeline.
#[derive(Clone, Copy, Debug, PartialEq)]
enum Obtained {
    Ready,
    Waited(Duration),
    Built(Duration),
}

/// Values built once per key by whichever thread asks first. A thread that
/// asks for a key another thread is building waits for it; a build that
/// panics gives its key back, so the next asker builds it and the panic is
/// not lost behind a wait that never ends.
struct Slots<K, V> {
    map: Mutex<HashMap<K, Option<V>>>,
    built: Condvar,
}

/// Holds a claimed key until its value is in; dropped unfinished, it gives
/// the key back.
struct Claim<'a, K: Copy + Eq + Hash, V> {
    slots: &'a Slots<K, V>,
    key: K,
    done: bool,
}

impl<K: Copy + Eq + Hash, V> Drop for Claim<'_, K, V> {
    fn drop(&mut self) {
        if !self.done {
            self.slots.lock().remove(&self.key);
            self.slots.built.notify_all();
        }
    }
}

impl<K: Copy + Eq + Hash, V> Slots<K, V> {
    fn new() -> Self {
        Self { map: Mutex::new(HashMap::new()), built: Condvar::new() }
    }

    fn lock(&self) -> MutexGuard<'_, HashMap<K, Option<V>>> {
        self.map.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }
}

impl<K: Copy + Eq + Hash, V: Clone> Slots<K, V> {
    fn finish(&self, mut claim: Claim<'_, K, V>, value: V) {
        self.lock().insert(claim.key, Some(value));
        claim.done = true;
        self.built.notify_all();
    }

    /// The value of `key`: ready, waited for, or built here by `build`.
    fn get(&self, key: K, build: impl FnOnce() -> V) -> (V, Obtained) {
        let mut map = self.lock();
        let mut waiting: Option<Instant> = None;
        loop {
            match map.get(&key) {
                Some(Some(value)) => {
                    let value = value.clone();
                    return (value, waiting.map_or(Obtained::Ready, |since| Obtained::Waited(since.elapsed())));
                }
                Some(None) => {
                    waiting.get_or_insert_with(Instant::now);
                    map = self.built.wait(map).unwrap_or_else(|poisoned| poisoned.into_inner());
                }
                None => {
                    map.insert(key, None);
                    drop(map);
                    let claim = Claim { slots: self, key, done: false };
                    let started = Instant::now();
                    let value = build();
                    let took = started.elapsed();
                    self.finish(claim, value.clone());
                    return (value, Obtained::Built(took));
                }
            }
        }
    }

    /// Build `key` here unless a thread has started it; the time it took.
    fn build_ahead(&self, key: K, build: impl FnOnce() -> V) -> Option<Duration> {
        {
            let mut map = self.lock();
            if map.contains_key(&key) {
                return None;
            }
            map.insert(key, None);
        }
        let claim = Claim { slots: self, key, done: false };
        let started = Instant::now();
        let value = build();
        let took = started.elapsed();
        self.finish(claim, value);
        Some(took)
    }

    fn ready(&self) -> usize {
        self.lock().values().filter(|value| value.is_some()).count()
    }
}

#[derive(Default)]
struct Counters {
    /// Built by a background thread.
    ahead: u32,
    /// Built by the render thread, which nobody had started.
    on_demand: u32,
    on_demand_ms: f64,
    /// Asked for while a background thread was building it.
    waits: u32,
    wait_ms: f64,
    build_ms: f64,
    max_ms: f64,
    /// When the background threads finished the plan, from the library's opening.
    done_ms: Option<f64>,
}

/// The bind group layouts World3D and the mipmaps bind, and the pipeline
/// layouts their pipelines are built with.
pub struct Layouts {
    pub pass: wgpu::BindGroupLayout,
    pub draw: wgpu::BindGroupLayout,
    pub resource: wgpu::BindGroupLayout,
    pub sky: wgpu::BindGroupLayout,
    pub post: HashMap<PostKind, wgpu::BindGroupLayout>,
    pub mip: wgpu::BindGroupLayout,
    world: wgpu::PipelineLayout,
    sky_pipeline: wgpu::PipelineLayout,
    post_pipeline: HashMap<PostKind, wgpu::PipelineLayout>,
    mip_pipeline: wgpu::PipelineLayout,
}

pub struct Library {
    device: wgpu::Device,
    pub layouts: Layouts,
    /// Shader modules, made by whichever thread first needs them.
    modules: Slots<u8, wgpu::ShaderModule>,
    pipelines: Slots<Key, wgpu::RenderPipeline>,
    counters: Mutex<Counters>,
    stop: AtomicBool,
    opened: Instant,
    planned: usize,
    threads: usize,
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

/// Background threads for a machine with this many hardware threads: a
/// quarter of them, one to four, so the script and the render thread keep
/// their cores.
pub fn warm_threads(parallelism: usize) -> usize {
    (parallelism / 4).clamp(1, 4)
}

const MODULE_BASE: u8 = 0;
const MODULE_WATER: u8 = 1;
const MODULE_THIN: u8 = 2;
const MODULE_POST: u8 = 3;
const MODULE_MIP: u8 = 4;

impl Library {
    /// Make the layouts and, with `ahead`, start building every pipeline a
    /// stage of this format can ask for.
    pub fn open(device: &wgpu::Device, stage: wgpu::TextureFormat, ahead: bool) -> Arc<Self> {
        use wgpu::ShaderStages as Stage;
        use wgpu::TextureViewDimension as Dim;
        let filtering = wgpu::SamplerBindingType::Filtering;
        let pass = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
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
        let draw = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("world draw records"),
            entries: &[uniform_entry(0, PARAMS_SIZE, true, Stage::VERTEX_FRAGMENT),
                uniform_entry(1, EXTRA_SIZE, true, Stage::VERTEX_FRAGMENT)],
        });
        let resource = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("world draw resources"),
            entries: &[
                storage_entry(0, Stage::VERTEX), storage_entry(1, Stage::VERTEX), storage_entry(2, Stage::VERTEX),
                texture_entry(3, Dim::D2), texture_entry(4, Dim::D2), texture_entry(5, Dim::D2), texture_entry(6, Dim::D2),
                texture_entry(7, Dim::D2),
                sampler_entry(8, filtering), sampler_entry(9, filtering), sampler_entry(10, filtering),
                sampler_entry(11, filtering), sampler_entry(12, filtering),
            ],
        });
        let world = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("world"), bind_group_layouts: &[Some(&pass), Some(&draw), Some(&resource)], immediate_size: 0,
        });
        let sky = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("world sky"),
            entries: &[uniform_entry(0, SKY_SIZE, false, Stage::VERTEX_FRAGMENT), texture_entry(1, Dim::Cube),
                sampler_entry(2, filtering)],
        });
        let sky_pipeline = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("world sky"), bind_group_layouts: &[Some(&sky)], immediate_size: 0,
        });
        let mut post = HashMap::new();
        let mut post_pipeline = HashMap::new();
        for kind in POST_KINDS {
            let entries = match kind {
                PostKind::Ao => vec![depth_entry(9), uniform_entry(10, AO_SIZE, false, Stage::FRAGMENT)],
                PostKind::Down => vec![texture_entry(3, Dim::D2), sampler_entry(4, filtering),
                    uniform_entry(5, DOWN_SIZE, false, Stage::FRAGMENT)],
                PostKind::Up => vec![texture_entry(3, Dim::D2), sampler_entry(4, filtering)],
                PostKind::Compose => vec![texture_entry(3, Dim::D2), sampler_entry(4, filtering), texture_entry(6, Dim::D2),
                    texture_entry(7, Dim::D2), uniform_entry(8, COMPOSE_SIZE, false, Stage::FRAGMENT)],
                PostKind::Fxaa => vec![texture_entry(3, Dim::D2), sampler_entry(4, filtering)],
            };
            let layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor { label: Some("world post"), entries: &entries });
            post_pipeline.insert(kind, device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
                label: Some("world post"), bind_group_layouts: &[Some(&layout)], immediate_size: 0,
            }));
            post.insert(kind, layout);
        }
        let mip = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("mip source"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0, visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Float { filterable: true },
                        view_dimension: wgpu::TextureViewDimension::D2, multisampled: false,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 1, visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering), count: None,
                },
            ],
        });
        let mip_pipeline = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("mips"), bind_group_layouts: &[Some(&mip)], immediate_size: 0,
        });
        let keys = if ahead { plan(stage) } else { Vec::new() };
        let threads = if ahead { warm_threads(std::thread::available_parallelism().map_or(1, |n| n.get())) } else { 0 };
        let library = Arc::new(Self {
            device: device.clone(),
            layouts: Layouts { pass, draw, resource, sky, post, mip, world, sky_pipeline, post_pipeline, mip_pipeline },
            modules: Slots::new(),
            pipelines: Slots::new(),
            counters: Mutex::new(Counters::default()),
            stop: AtomicBool::new(false),
            opened: Instant::now(),
            planned: keys.len(),
            threads,
        });
        if !keys.is_empty() {
            library.warm(keys);
        }
        library
    }

    fn warm(self: &Arc<Self>, keys: Vec<Key>) {
        let queue = Arc::new(Mutex::new(VecDeque::from(keys)));
        let running = Arc::new(Mutex::new(self.threads));
        for index in 0..self.threads {
            let (library, pending, remaining) = (self.clone(), queue.clone(), running.clone());
            let spawned = std::thread::Builder::new().name(format!("egret-pipelines-{index}")).spawn(move || {
                while !library.stop.load(Ordering::Relaxed) {
                    let Some(key) = pending.lock().unwrap_or_else(|poisoned| poisoned.into_inner()).pop_front() else { break };
                    if let Some(took) = library.pipelines.build_ahead(key, || library.build(key)) {
                        let mut counters = library.counters();
                        counters.ahead += 1;
                        counters.build_ms += ms(took);
                        counters.max_ms = counters.max_ms.max(ms(took));
                    }
                }
                let mut remaining = remaining.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
                *remaining -= 1;
                if *remaining == 0 && !library.stop.load(Ordering::Relaxed) {
                    library.counters().done_ms = Some(ms(library.opened.elapsed()));
                }
            });
            if let Err(error) = spawned {
                // The render thread builds what no background thread does.
                eprintln!("egret: cannot start a pipeline thread: {error}");
                *running.lock().unwrap_or_else(|poisoned| poisoned.into_inner()) -= 1;
            }
        }
    }

    /// Let the background threads end after the pipeline each is building.
    pub fn stop(&self) {
        self.stop.store(true, Ordering::Relaxed);
    }

    fn counters(&self) -> MutexGuard<'_, Counters> {
        self.counters.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    /// The pipeline of `key`, built or waited for here when it is not ready.
    pub fn get(&self, key: Key) -> wgpu::RenderPipeline {
        let (pipeline, obtained) = self.pipelines.get(key, || self.build(key));
        match obtained {
            Obtained::Ready => {}
            Obtained::Waited(took) => {
                let mut counters = self.counters();
                counters.waits += 1;
                counters.wait_ms += ms(took);
            }
            Obtained::Built(took) => {
                let mut counters = self.counters();
                counters.on_demand += 1;
                counters.on_demand_ms += ms(took);
                counters.build_ms += ms(took);
                counters.max_ms = counters.max_ms.max(ms(took));
            }
        }
        pipeline
    }

    fn module(&self, id: u8) -> wgpu::ShaderModule {
        self.modules.get(id, || {
            let (label, source) = match id {
                MODULE_BASE => ("world", variant_source(include_str!("shaders/world.wgsl"), Variant::Base)),
                MODULE_WATER => ("world water", variant_source(include_str!("shaders/world.wgsl"), Variant::Water)),
                MODULE_THIN => ("world thin glass", variant_source(include_str!("shaders/world.wgsl"), Variant::Thin)),
                MODULE_POST => ("world post", include_str!("shaders/world_post.wgsl").to_string()),
                _ => ("mips", crate::mips::SHADER.to_string()),
            };
            self.device.create_shader_module(wgpu::ShaderModuleDescriptor { label: Some(label), source: wgpu::ShaderSource::Wgsl(source.into()) })
        }).0
    }

    fn build(&self, key: Key) -> wgpu::RenderPipeline {
        match key {
            Key::Color(key) => self.color(key),
            Key::Shadow => self.shadow(),
            Key::Sky(format) => self.sky(format),
            Key::Post(kind, format) => self.post(kind, format),
            Key::Mip(format) => self.mip(format),
        }
    }

    fn color(&self, key: ColorKey) -> wgpu::RenderPipeline {
        use wgpu::{BlendComponent, BlendFactor as F, BlendOperation as Op};
        let component = |src, dst| BlendComponent { src_factor: src, dst_factor: dst, operation: Op::Add };
        let blend = match key.blend {
            0 => None,
            1 => Some(wgpu::BlendState { color: component(F::SrcAlpha, F::OneMinusSrcAlpha), alpha: component(F::One, F::OneMinusSrcAlpha) }),
            _ => Some(wgpu::BlendState { color: component(F::SrcAlpha, F::One), alpha: component(F::Zero, F::One) }),
        };
        let module = self.module(match key.variant {
            Variant::Base => MODULE_BASE,
            Variant::Water => MODULE_WATER,
            Variant::Thin => MODULE_THIN,
        });
        self.device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("world surface"),
            layout: Some(&self.layouts.world),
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
        })
    }

    fn shadow(&self) -> wgpu::RenderPipeline {
        let module = self.module(MODULE_BASE);
        self.device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("world shadow"),
            layout: Some(&self.layouts.world),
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
        })
    }

    fn sky(&self, format: wgpu::TextureFormat) -> wgpu::RenderPipeline {
        let module = self.module(MODULE_POST);
        self.device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("world sky"),
            layout: Some(&self.layouts.sky_pipeline),
            vertex: wgpu::VertexState {
                module: &module, entry_point: Some("worldSkyVertex"), compilation_options: Default::default(), buffers: &[],
            },
            primitive: wgpu::PrimitiveState::default(),
            depth_stencil: Some(wgpu::DepthStencilState {
                format: DEPTH_FORMAT, depth_write_enabled: Some(false), depth_compare: Some(wgpu::CompareFunction::LessEqual),
                stencil: Default::default(), bias: Default::default(),
            }),
            multisample: Default::default(),
            fragment: Some(wgpu::FragmentState {
                module: &module, entry_point: Some("worldSkyFragment"), compilation_options: Default::default(),
                targets: &[Some(wgpu::ColorTargetState { format, blend: None, write_mask: wgpu::ColorWrites::ALL })],
            }),
            multiview_mask: None,
            cache: None,
        })
    }

    fn post(&self, kind: PostKind, format: wgpu::TextureFormat) -> wgpu::RenderPipeline {
        let fragment = match kind {
            PostKind::Ao => "worldPostAo",
            PostKind::Down => "worldPostDown",
            PostKind::Up => "worldPostUp",
            PostKind::Compose => "worldPostCompose",
            PostKind::Fxaa => "worldPostFxaa",
        };
        let one = wgpu::BlendComponent { src_factor: wgpu::BlendFactor::One, dst_factor: wgpu::BlendFactor::One, operation: wgpu::BlendOperation::Add };
        let blend = (kind == PostKind::Up).then_some(wgpu::BlendState { color: one, alpha: one });
        let module = self.module(MODULE_POST);
        self.device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some(fragment),
            layout: Some(&self.layouts.post_pipeline[&kind]),
            vertex: wgpu::VertexState {
                module: &module, entry_point: Some("worldPostVertex"), compilation_options: Default::default(), buffers: &[],
            },
            primitive: wgpu::PrimitiveState::default(),
            depth_stencil: None,
            multisample: Default::default(),
            fragment: Some(wgpu::FragmentState {
                module: &module, entry_point: Some(fragment), compilation_options: Default::default(),
                targets: &[Some(wgpu::ColorTargetState { format, blend, write_mask: wgpu::ColorWrites::ALL })],
            }),
            multiview_mask: None,
            cache: None,
        })
    }

    fn mip(&self, format: wgpu::TextureFormat) -> wgpu::RenderPipeline {
        let module = self.module(MODULE_MIP);
        self.device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("mip level"),
            layout: Some(&self.layouts.mip_pipeline),
            vertex: wgpu::VertexState {
                module: &module, entry_point: Some("mipVertex"), compilation_options: Default::default(), buffers: &[],
            },
            primitive: wgpu::PrimitiveState::default(),
            depth_stencil: None,
            multisample: wgpu::MultisampleState::default(),
            fragment: Some(wgpu::FragmentState {
                module: &module, entry_point: Some("mipFragment"), compilation_options: Default::default(),
                targets: &[Some(wgpu::ColorTargetState { format, blend: None, write_mask: wgpu::ColorWrites::ALL })],
            }),
            multiview_mask: None,
            cache: None,
        })
    }

    /// A JSON object for the run report: how the pipelines were come by.
    pub fn describe(&self) -> String {
        let counters = self.counters();
        format!("{{\"ahead\":{},\"threads\":{},\"planned\":{},\"built\":{},\"builtAhead\":{},\"builtOnDemand\":{},\
            \"onDemandMs\":{:.3},\"waits\":{},\"waitMs\":{:.3},\"buildMs\":{:.3},\"maxBuildMs\":{:.3},\"doneMs\":{}}}",
            self.planned > 0, self.threads, self.planned, self.pipelines.ready(), counters.ahead, counters.on_demand,
            counters.on_demand_ms, counters.waits, counters.wait_ms, counters.build_ms, counters.max_ms,
            counters.done_ms.map_or("null".to_string(), |done| format!("{done:.3}")))
    }
}

fn ms(duration: Duration) -> f64 {
    duration.as_secs_f64() * 1000.0
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc;

    /// Every key a frame can ask for, by the rules World3D::encode follows:
    /// water only in the linear main pass and only opaque, thin glass only
    /// alpha-blended, the sky in each pass's format, the post chain in the
    /// formats of its targets, and mipmaps of colour and data pages.
    fn reachable(stage: wgpu::TextureFormat) -> HashSet<Key> {
        let mut keys = HashSet::new();
        let passes = [HDR_FORMAT, stage, MIRROR_FORMAT];
        for format in passes {
            for depth_write in [true, false] {
                for cull in [true, false] {
                    for clockwise in [true, false] {
                        for blend in 0..3u8 {
                            keys.insert(Key::Color(ColorKey { variant: Variant::Base, format, blend, depth_write, cull, clockwise }));
                        }
                        keys.insert(Key::Color(ColorKey { variant: Variant::Thin, format, blend: 1, depth_write, cull, clockwise }));
                        if format == HDR_FORMAT {
                            keys.insert(Key::Color(ColorKey { variant: Variant::Water, format, blend: 0, depth_write, cull, clockwise }));
                        }
                    }
                }
            }
            keys.insert(Key::Sky(format));
        }
        keys.insert(Key::Shadow);
        for (kind, format) in [(PostKind::Ao, LDR_FORMAT), (PostKind::Down, HDR_FORMAT), (PostKind::Up, HDR_FORMAT),
            (PostKind::Compose, LDR_FORMAT), (PostKind::Compose, stage), (PostKind::Fxaa, stage)] {
            keys.insert(Key::Post(kind, format));
        }
        for format in MIP_FORMATS {
            keys.insert(Key::Mip(format));
        }
        keys
    }

    #[test]
    fn the_plan_builds_every_reachable_pipeline_once_the_lit_surface_first() {
        for stage in [HDR_FORMAT, wgpu::TextureFormat::Rgba8UnormSrgb] {
            let keys = plan(stage);
            let set: HashSet<Key> = keys.iter().copied().collect();
            assert_eq!(set.len(), keys.len(), "no pipeline twice");
            assert_eq!(set, reachable(stage));
            assert_eq!(keys[0], Key::Color(ColorKey { variant: Variant::Base, format: HDR_FORMAT, blend: 0, depth_write: true,
                cull: true, clockwise: false }));
            let at = |key: Key| keys.iter().position(|k| *k == key).unwrap();
            // Shadow, mipmaps and the post chain come before the mirror
            // pass and the mirrored windings.
            assert!(at(Key::Shadow) < 16 && at(Key::Mip(LDR_FORMAT)) < 16 && at(Key::Post(PostKind::Down, HDR_FORMAT)) < 20);
            let first_clockwise = keys.iter().position(|k| matches!(k, Key::Color(c) if c.clockwise)).unwrap();
            assert!(at(Key::Sky(MIRROR_FORMAT)) < first_clockwise);
        }
        // With the host's post chain the stage is the linear scene's format.
        assert_eq!(plan(HDR_FORMAT).len(), 83);
    }

    #[test]
    fn warm_threads_leave_most_cores_to_the_game() {
        assert_eq!(warm_threads(1), 1);
        assert_eq!(warm_threads(8), 2);
        assert_eq!(warm_threads(14), 3);
        assert_eq!(warm_threads(64), 4);
    }

    #[test]
    fn a_value_is_built_once_and_then_ready() {
        let slots: Slots<u32, u32> = Slots::new();
        let (value, obtained) = slots.get(1, || 7);
        assert_eq!(value, 7);
        assert!(matches!(obtained, Obtained::Built(_)));
        let (value, obtained) = slots.get(1, || panic!("built twice"));
        assert_eq!((value, obtained), (7, Obtained::Ready));
        assert_eq!(slots.build_ahead(1, || panic!("built twice")), None);
    }

    #[test]
    fn the_render_thread_waits_for_a_value_another_thread_is_building() {
        let slots: Arc<Slots<u32, u32>> = Arc::new(Slots::new());
        let (started, building) = mpsc::channel();
        let (release, released) = mpsc::channel::<()>();
        let worker = {
            let slots = slots.clone();
            std::thread::spawn(move || slots.build_ahead(5, || {
                started.send(()).unwrap();
                released.recv().unwrap();
                std::thread::sleep(Duration::from_millis(20));
                42
            }))
        };
        building.recv().unwrap();
        release.send(()).unwrap();
        let (value, obtained) = slots.get(5, || panic!("the render thread built a value the worker was building"));
        assert_eq!(value, 42);
        assert!(matches!(obtained, Obtained::Waited(took) if took >= Duration::from_millis(10)), "{obtained:?}");
        assert!(worker.join().unwrap().is_some());
    }

    #[test]
    fn a_build_that_panics_gives_its_key_back() {
        let slots: Arc<Slots<u32, u32>> = Arc::new(Slots::new());
        let worker = {
            let slots = slots.clone();
            std::thread::spawn(move || slots.build_ahead(3, || panic!("the driver refused")))
        };
        assert!(worker.join().is_err());
        let (value, obtained) = slots.get(3, || 9);
        assert_eq!(value, 9);
        assert!(matches!(obtained, Obtained::Built(_)));
    }
}
