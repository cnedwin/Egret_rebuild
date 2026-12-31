// SPDX-License-Identifier: Apache-2.0
//! Adapter selection in a fixed fallback order, the stage target and the
//! present pass that letterboxes the stage into the window.
use crate::render2d::shader_source;
use std::sync::{Arc, OnceLock};
use std::time::Instant;

pub fn elapsed_ms(since: Instant) -> f64 {
    since.elapsed().as_secs_f64() * 1000.0
}

/// How this build's GL back end reaches the driver. Windows builds made from
/// `runtime-sdk/desktop/host` set `cfg(windows_angle)` in `.cargo/config.toml`,
/// which replaces WGL with ANGLE over Direct3D 11.
pub const GL_PATH: &str = if cfg!(all(windows, windows_angle)) {
    "ANGLE (Direct3D 11)"
} else if cfg!(windows) {
    "WGL"
} else if cfg!(target_vendor = "apple") {
    "ANGLE"
} else {
    "EGL"
};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum BackendChoice {
    Auto,
    Dx12,
    Vulkan,
    Metal,
    Gl,
}

impl BackendChoice {
    pub fn parse(text: &str) -> Option<Self> {
        Some(match text {
            "auto" => Self::Auto,
            "dx12" => Self::Dx12,
            "vulkan" => Self::Vulkan,
            "metal" => Self::Metal,
            "gl" => Self::Gl,
            _ => return None,
        })
    }

    /// Hardware tiers tried in order. A software adapter is a separate, last tier.
    fn order(self) -> Vec<(wgpu::Backends, &'static str)> {
        match self {
            Self::Dx12 => vec![(wgpu::Backends::DX12, "dx12")],
            Self::Vulkan => vec![(wgpu::Backends::VULKAN, "vulkan")],
            Self::Metal => vec![(wgpu::Backends::METAL, "metal")],
            Self::Gl => vec![(wgpu::Backends::GL, "gl")],
            Self::Auto if cfg!(windows) => vec![
                (wgpu::Backends::DX12, "dx12"), (wgpu::Backends::VULKAN, "vulkan"), (wgpu::Backends::GL, "gl"),
            ],
            Self::Auto if cfg!(target_os = "macos") => vec![(wgpu::Backends::METAL, "metal")],
            Self::Auto => vec![(wgpu::Backends::VULKAN, "vulkan"), (wgpu::Backends::GL, "gl")],
        }
    }
}

/// Which compiler turns the HLSL that wgpu writes into Direct3D 12 bytecode.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ShaderCompiler {
    /// DXC when `dxcompiler.dll` sits beside the executable, as it does in a
    /// Steam build, or in a directory given with --library-dir; FXC
    /// otherwise.
    Auto,
    /// DXC from the same places; the device fails to open without it.
    Dxc,
    /// FXC, which every Windows installation has and which is much slower.
    Fxc,
}

impl ShaderCompiler {
    pub fn parse(text: &str) -> Option<Self> {
        Some(match text {
            "auto" => Self::Auto,
            "dxc" => Self::Dxc,
            "fxc" => Self::Fxc,
            _ => return None,
        })
    }

    /// The setting for wgpu, and its name for the run report.
    fn resolve(self) -> (wgpu::Dx12Compiler, &'static str) {
        match (self, crate::libraries::find("dxcompiler.dll")) {
            (Self::Fxc, _) | (Self::Auto, None) => (wgpu::Dx12Compiler::Fxc, "fxc"),
            (_, Some(path)) => (wgpu::Dx12Compiler::DynamicDxc { dxc_path: path.to_string_lossy().into_owned() }, "dxc"),
            (Self::Dxc, None) => (wgpu::Dx12Compiler::default_dynamic_dxc(), "dxc"),
        }
    }
}

/// Whether the hardware encodes sRGB when this format is written.
pub fn is_srgb(format: wgpu::TextureFormat) -> bool {
    format.remove_srgb_suffix() != format
}

/// Milliseconds spent opening the graphics device, for the run report.
#[derive(Clone, Copy, Debug, Default)]
pub struct OpenTimes {
    /// The instance of the chosen tier, which loads its libraries and, for
    /// Direct3D 12, the shader compiler.
    pub instance: f64,
    pub surface: f64,
    pub adapter: f64,
    pub device: f64,
    /// Every tier tried, the failed ones included.
    pub total: f64,
}

pub struct Gpu {
    pub instance: wgpu::Instance,
    pub adapter: wgpu::Adapter,
    pub device: wgpu::Device,
    pub queue: wgpu::Queue,
    pub info: wgpu::AdapterInfo,
    pub software: bool,
    pub attempts: Vec<String>,
    pub times: OpenTimes,
    /// "dxc" or "fxc" on Direct3D 12.
    pub dx12_compiler: Option<&'static str>,
    /// The device runs World3D: storage buffers in vertex shaders.
    pub world3d: bool,
    lost: Arc<OnceLock<String>>,
}

/// What a player reads when the driver took the graphics device away: after a
/// crash or an update of the driver, or when the GPU was removed. Every
/// texture, buffer and pipeline goes with a device, and nothing here makes
/// them again, so the game ends and says why.
pub const GPU_LOST: &str = "The graphics driver stopped or was changed, so the game cannot go on drawing. Start it again. \
Update the graphics driver if this happens often.";
pub const GPU_LOST_ZH: &str = "显卡驱动停止响应或刚刚更新过，游戏无法继续绘制。请重新启动游戏。如果经常出现，请更新显卡驱动。";

impl Gpu {
    /// The words for a device that is lost, with the reason of the driver.
    pub fn loss(&self) -> Option<String> {
        self.lost.get().map(|reason| format!("{GPU_LOST}\n\n{reason}"))
    }
}

/// World3D pulls vertices, instance rows and skin palettes from storage
/// buffers in the vertex shader. Direct3D 12, Vulkan and Metal offer that;
/// the GL compatibility tier draws 2D only.
fn world3d_capable(adapter: &wgpu::Adapter) -> bool {
    let available = adapter.limits();
    adapter.get_info().backend != wgpu::Backend::Gl
        && adapter.get_downlevel_capabilities().flags.contains(wgpu::DownlevelFlags::VERTEX_STORAGE)
        && available.max_storage_buffers_per_shader_stage >= 4
        && available.max_storage_buffers_in_vertex_stage >= 4
        && available.max_storage_buffers_in_fragment_stage >= 1
}

fn device_limits(adapter: &wgpu::Adapter) -> wgpu::Limits {
    let available = adapter.limits();
    let mut limits = wgpu::Limits::downlevel_webgl2_defaults();
    limits.max_texture_dimension_2d = available.max_texture_dimension_2d.min(16384);
    limits.max_texture_dimension_1d = limits.max_texture_dimension_1d.min(available.max_texture_dimension_1d);
    limits.min_uniform_buffer_offset_alignment = available.min_uniform_buffer_offset_alignment.max(256);
    if world3d_capable(adapter) {
        limits.max_storage_buffers_per_shader_stage = available.max_storage_buffers_per_shader_stage.min(8);
        limits.max_storage_buffers_in_vertex_stage = available.max_storage_buffers_in_vertex_stage.min(8);
        limits.max_storage_buffers_in_fragment_stage = available.max_storage_buffers_in_fragment_stage.min(8);
        limits.max_storage_buffer_binding_size = available.max_storage_buffer_binding_size;
        limits.max_buffer_size = available.max_buffer_size;
    }
    limits
}

type Opened = (Gpu, Option<wgpu::Surface<'static>>);

struct Target {
    instance: wgpu::Instance,
    surface: Option<wgpu::Surface<'static>>,
    compiler_name: &'static str,
    times: OpenTimes,
}

fn target(backends: wgpu::Backends, compiler: ShaderCompiler, window: Option<&Arc<winit::window::Window>>) -> Result<Target, String> {
    let mut times = OpenTimes::default();
    let started = Instant::now();
    let mut descriptor = wgpu::InstanceDescriptor::new_without_display_handle();
    descriptor.backends = backends;
    descriptor.flags = wgpu::InstanceFlags::from_build_config().with_env();
    descriptor.backend_options = wgpu::BackendOptions::from_env_or_default();
    let (shader_compiler, compiler_name) = compiler.resolve();
    descriptor.backend_options.dx12.shader_compiler = shader_compiler;
    let instance = wgpu::Instance::new(descriptor);
    times.instance = elapsed_ms(started);
    let started = Instant::now();
    let surface = match window {
        Some(window) => Some(instance.create_surface(window.clone()).map_err(|error| format!("surface: {error}"))?),
        None => None,
    };
    times.surface = elapsed_ms(started);
    Ok(Target { instance, surface, compiler_name, times })
}

fn select(target: Target, software: bool, power: wgpu::PowerPreference) -> Result<Opened, String> {
    let Target { instance, surface, compiler_name, mut times } = target;
    let started = Instant::now();
    let adapter = pollster::block_on(instance.request_adapter(&wgpu::RequestAdapterOptions {
        power_preference: power,
        force_fallback_adapter: software,
        compatible_surface: surface.as_ref(),
        apply_limit_buckets: false,
    })).map_err(|error| format!("adapter: {error}"))?;
    times.adapter = elapsed_ms(started);
    let info = adapter.get_info();
    let is_software = info.device_type == wgpu::DeviceType::Cpu;
    if is_software && !software {
        return Err(format!("adapter {} is a software rasterizer", info.name));
    }
    let started = Instant::now();
    let (device, queue) = pollster::block_on(adapter.request_device(&wgpu::DeviceDescriptor {
        label: Some("egret desktop"),
        required_features: wgpu::Features::empty(),
        required_limits: device_limits(&adapter),
        ..Default::default()
    })).map_err(|error| format!("device: {error}"))?;
    times.device = elapsed_ms(started);
    let lost = Arc::new(OnceLock::new());
    let heard = lost.clone();
    device.set_device_lost_callback(move |reason, message| {
        let _ = heard.set(format!("{reason:?}: {message}"));
    });
    let dx12_compiler = (info.backend == wgpu::Backend::Dx12).then_some(compiler_name);
    let world3d = world3d_capable(&adapter);
    Ok((Gpu { instance, adapter, device, queue, info, software: is_software, attempts: Vec::new(), times, dx12_compiler, world3d, lost },
        surface))
}

/// Open the first working hardware tier; fall back to a software adapter,
/// in the same order, only when `allow_software` is set. `power` picks
/// between a discrete and an integrated GPU where a machine has both.
pub fn open(choice: BackendChoice, allow_software: bool, compiler: ShaderCompiler, power: wgpu::PowerPreference,
    window: Option<&Arc<winit::window::Window>>) -> Result<(Gpu, Option<wgpu::Surface<'static>>), String> {
    remaining(choice, allow_software, compiler, power, window, None)
}

/// Create the surface on the HWND owner. Only adapter/device selection
/// for a native first tier is sent to a worker. GL stays on the UI thread.
#[cfg(windows)]
pub fn first_window(choice: BackendChoice, compiler: ShaderCompiler, power: wgpu::PowerPreference,
    window: &Arc<winit::window::Window>) -> Option<impl FnOnce() -> Result<Opened, String> + Send + 'static> {
    let (backend, name) = choice.order()[0];
    if !matches!(choice, BackendChoice::Auto | BackendChoice::Dx12 | BackendChoice::Vulkan) { return None; }
    let started = Instant::now();
    let prepared = target(backend, compiler, Some(window));
    Some(move || {
        let (mut gpu, surface) = select(prepared?, false, power)?;
        gpu.attempts.push(format!("{name}: ok"));
        gpu.times.total = elapsed_ms(started);
        Ok((gpu, surface))
    })
}

pub fn remaining(choice: BackendChoice, allow_software: bool, compiler: ShaderCompiler, power: wgpu::PowerPreference,
    window: Option<&Arc<winit::window::Window>>, failed: Option<(Instant, String)>) -> Result<Opened, String> {
    let started = failed.as_ref().map_or_else(Instant::now, |f| f.0);
    let mut first_failure = failed.map(|f| f.1);
    let mut attempts = Vec::new();
    let tiers = choice.order();
    let passes: &[bool] = if allow_software { &[false, true] } else { &[false] };
    for &software in passes {
        for &(backends, name) in &tiers {
            let label = if software { format!("{name} software") } else { name.to_string() };
            if let Some(error) = first_failure.take() {
                attempts.push(format!("{label}: {error}"));
                continue;
            }
            match target(backends, compiler, window).and_then(|target| select(target, software, power)) {
                Ok((mut gpu, surface)) => {
                    attempts.push(format!("{label}: ok"));
                    gpu.attempts = attempts;
                    gpu.times.total = elapsed_ms(started);
                    return Ok((gpu, surface));
                }
                Err(error) => attempts.push(format!("{label}: {error}")),
            }
        }
    }
    Err(format!("no usable graphics adapter ({})", attempts.join("; ")))
}

pub struct Stage {
    pub texture: wgpu::Texture,
    pub view: wgpu::TextureView,
    pub width: u32,
    pub height: u32,
}

impl Stage {
    pub fn new(device: &wgpu::Device, width: u32, height: u32, format: wgpu::TextureFormat) -> Self {
        let texture = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("stage"),
            size: wgpu::Extent3d { width, height, depth_or_array_layers: 1 },
            mip_level_count: 1, sample_count: 1, dimension: wgpu::TextureDimension::D2, format,
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::TEXTURE_BINDING
                | wgpu::TextureUsages::COPY_SRC,
            view_formats: &[],
            texture_binding_view_dimension: None,
        });
        let view = texture.create_view(&Default::default());
        Self { texture, view, width, height }
    }
}

/// Letterboxed placement of the stage inside a window, in physical pixels.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Viewport {
    pub x: u32,
    pub y: u32,
    pub width: u32,
    pub height: u32,
}

impl Viewport {
    pub fn whole((width, height): (u32, u32)) -> Self {
        Self { x: 0, y: 0, width, height }
    }
}

pub fn fit(stage: (u32, u32), window: (u32, u32)) -> Option<Viewport> {
    if stage.0 == 0 || stage.1 == 0 || window.0 == 0 || window.1 == 0 {
        return None;
    }
    let scale = (window.0 as f64 / stage.0 as f64).min(window.1 as f64 / stage.1 as f64);
    let width = ((stage.0 as f64 * scale).round() as u32).clamp(1, window.0);
    let height = ((stage.1 as f64 * scale).round() as u32).clamp(1, window.1);
    Some(Viewport { x: (window.0 - width) / 2, y: (window.1 - height) / 2, width, height })
}

pub struct Presenter {
    pipeline: wgpu::RenderPipeline,
    layout: wgpu::BindGroupLayout,
    uniform: wgpu::Buffer,
    bind: Option<(wgpu::BindGroup, wgpu::Texture)>,
    pub encode: bool,
}

impl Presenter {
    pub fn new(device: &wgpu::Device, format: wgpu::TextureFormat) -> Self {
        let layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("present"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0, visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Float { filterable: false },
                        view_dimension: wgpu::TextureViewDimension::D2, multisampled: false,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 1, visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Uniform, has_dynamic_offset: false,
                        min_binding_size: wgpu::BufferSize::new(16),
                    },
                    count: None,
                },
            ],
        });
        let pipeline_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("present"), bind_group_layouts: &[Some(&layout)], immediate_size: 0,
        });
        let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("present"), source: wgpu::ShaderSource::Wgsl(shader_source("present").into()),
        });
        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("present"),
            layout: Some(&pipeline_layout),
            vertex: wgpu::VertexState {
                module: &module, entry_point: Some("present_vertex"), compilation_options: Default::default(), buffers: &[],
            },
            primitive: wgpu::PrimitiveState::default(),
            depth_stencil: None,
            multisample: wgpu::MultisampleState::default(),
            fragment: Some(wgpu::FragmentState {
                module: &module, entry_point: Some("present_fragment"), compilation_options: Default::default(),
                targets: &[Some(wgpu::ColorTargetState { format, blend: None, write_mask: wgpu::ColorWrites::ALL })],
            }),
            multiview_mask: None,
            cache: None,
        });
        let uniform = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("present"), size: 16, usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        Self { pipeline, layout, uniform, bind: None, encode: !is_srgb(format) }
    }

    /// Draws the stage where it is in the window, with bars of the colour
    /// 0xRRGGBB beside it.
    pub fn record(&mut self, device: &wgpu::Device, queue: &wgpu::Queue, encoder: &mut wgpu::CommandEncoder,
        stage: &Stage, target: &wgpu::TextureView, target_size: (u32, u32), viewport: Viewport, bars: u32) {
        let rebuild = self.bind.as_ref().is_none_or(|(_, texture)| *texture != stage.texture);
        if rebuild {
            let bind = device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some("present"), layout: &self.layout,
                entries: &[
                    wgpu::BindGroupEntry { binding: 0, resource: wgpu::BindingResource::TextureView(&stage.view) },
                    wgpu::BindGroupEntry { binding: 1, resource: self.uniform.as_entire_binding() },
                ],
            });
            self.bind = Some((bind, stage.texture.clone()));
        }
        let mut data = [0u8; 16];
        data[0..4].copy_from_slice(&(viewport.x as f32).to_ne_bytes());
        data[4..8].copy_from_slice(&(viewport.y as f32).to_ne_bytes());
        data[8..12].copy_from_slice(&(self.encode as u32).to_ne_bytes());
        queue.write_buffer(&self.uniform, 0, &data);
        // An sRGB target encodes what it is cleared to, as what is drawn.
        let side = |shift: u32| {
            let code = (bars >> shift & 255) as u8;
            if self.encode { code as f64 / 255.0 } else { crate::render2d::linear(code) }
        };
        let bars = wgpu::Color { r: side(16), g: side(8), b: side(0), a: 1.0 };
        let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("present"),
            color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                view: target, depth_slice: None, resolve_target: None,
                ops: wgpu::Operations { load: wgpu::LoadOp::Clear(bars), store: wgpu::StoreOp::Store },
            })],
            depth_stencil_attachment: None,
            timestamp_writes: None,
            occlusion_query_set: None,
            multiview_mask: None,
        });
        // A surface texture acquired before a pending reconfiguration may be
        // smaller than the viewport; draw only the part inside it.
        let (x, y) = (viewport.x.min(target_size.0), viewport.y.min(target_size.1));
        let (width, height) = (viewport.width.min(target_size.0 - x), viewport.height.min(target_size.1 - y));
        if width == 0 || height == 0 {
            return;
        }
        pass.set_pipeline(&self.pipeline);
        pass.set_bind_group(0, &self.bind.as_ref().unwrap().0, &[]);
        pass.set_scissor_rect(x, y, width, height);
        pass.draw(0..3, 0..1);
    }
}

/// The swapchain format: an sRGB one, which the hardware encodes into, or a
/// plain 8-bit one, which the present shader encodes into. The GL backend
/// copies its swapchain into the window with a blit that turns sRGB
/// conversion off; under OpenGL ES (ANGLE on Windows) that only stops the
/// encoding on write, while an sRGB source is still decoded on read, and
/// the window shows linear values: too dark and too saturated. A linear
/// swapchain leaves that blit nothing to convert.
pub fn swapchain_format(formats: &[wgpu::TextureFormat], linear: bool) -> Option<wgpu::TextureFormat> {
    let wanted = |format: wgpu::TextureFormat| if linear {
        matches!(format, wgpu::TextureFormat::Rgba8Unorm | wgpu::TextureFormat::Bgra8Unorm)
    } else {
        is_srgb(format)
    };
    formats.iter().copied().find(|format| wanted(*format)).or_else(|| formats.first().copied())
}

/// The window's swapchain, linear or sRGB as `swapchain_format` picks; with
/// a linear one the present shader encodes sRGB itself.
pub fn surface_config(surface: &wgpu::Surface, adapter: &wgpu::Adapter, width: u32, height: u32, vsync: bool,
    linear: bool) -> Option<wgpu::SurfaceConfiguration> {
    let capabilities = surface.get_capabilities(adapter);
    let format = swapchain_format(&capabilities.formats, linear)?;
    let present_mode = if vsync {
        wgpu::PresentMode::Fifo
    } else if capabilities.present_modes.contains(&wgpu::PresentMode::Immediate) {
        wgpu::PresentMode::Immediate
    } else if capabilities.present_modes.contains(&wgpu::PresentMode::Mailbox) {
        wgpu::PresentMode::Mailbox
    } else {
        wgpu::PresentMode::Fifo
    };
    let alpha_mode = if capabilities.alpha_modes.contains(&wgpu::CompositeAlphaMode::Opaque) {
        wgpu::CompositeAlphaMode::Opaque
    } else {
        *capabilities.alpha_modes.first()?
    };
    let mut config = surface.get_default_config(adapter, width.max(1), height.max(1))?;
    config.format = format;
    config.present_mode = present_mode;
    config.alpha_mode = alpha_mode;
    config.desired_maximum_frame_latency = 2;
    Some(config)
}

#[cfg(test)]
mod lost_tests {
    use super::*;

    #[test]
    fn a_device_that_the_driver_takes_away_is_told_of() {
        // A machine without any GPU has nothing to lose.
        let Ok((gpu, _)) = open(BackendChoice::Auto, true, ShaderCompiler::Auto, wgpu::PowerPreference::None, None) else { return };
        assert_eq!(gpu.loss(), None);
        gpu.device.destroy();
        let _ = gpu.device.poll(wgpu::PollType::Poll);
        assert!(gpu.loss().is_some_and(|words| words.starts_with(GPU_LOST)));
    }
}
