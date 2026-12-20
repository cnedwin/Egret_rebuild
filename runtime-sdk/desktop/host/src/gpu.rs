// SPDX-License-Identifier: Apache-2.0
//! Adapter selection in a fixed fallback order, the stage target and the
//! present pass that letterboxes the stage into the window.
use crate::render2d::{shader_source, STAGE_FORMAT};
use std::sync::Arc;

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

/// Whether the hardware encodes sRGB when this format is written.
pub fn is_srgb(format: wgpu::TextureFormat) -> bool {
    format.remove_srgb_suffix() != format
}

pub struct Gpu {
    pub instance: wgpu::Instance,
    pub adapter: wgpu::Adapter,
    pub device: wgpu::Device,
    pub queue: wgpu::Queue,
    pub info: wgpu::AdapterInfo,
    pub software: bool,
    pub attempts: Vec<String>,
}

fn device_limits(adapter: &wgpu::Adapter) -> wgpu::Limits {
    let available = adapter.limits();
    let mut limits = wgpu::Limits::downlevel_webgl2_defaults();
    limits.max_texture_dimension_2d = available.max_texture_dimension_2d.min(16384);
    limits.max_texture_dimension_1d = limits.max_texture_dimension_1d.min(available.max_texture_dimension_1d);
    limits.min_uniform_buffer_offset_alignment = available.min_uniform_buffer_offset_alignment.max(256);
    limits
}

fn try_tier(backends: wgpu::Backends, software: bool, window: Option<&Arc<winit::window::Window>>)
    -> Result<(Gpu, Option<wgpu::Surface<'static>>), String> {
    let mut descriptor = wgpu::InstanceDescriptor::new_without_display_handle();
    descriptor.backends = backends;
    descriptor.flags = wgpu::InstanceFlags::from_build_config().with_env();
    descriptor.backend_options = wgpu::BackendOptions::from_env_or_default();
    let instance = wgpu::Instance::new(descriptor);
    let surface = match window {
        Some(window) => Some(instance.create_surface(window.clone()).map_err(|error| format!("surface: {error}"))?),
        None => None,
    };
    let adapter = pollster::block_on(instance.request_adapter(&wgpu::RequestAdapterOptions {
        power_preference: wgpu::PowerPreference::HighPerformance,
        force_fallback_adapter: software,
        compatible_surface: surface.as_ref(),
        apply_limit_buckets: false,
    })).map_err(|error| format!("adapter: {error}"))?;
    let info = adapter.get_info();
    let is_software = info.device_type == wgpu::DeviceType::Cpu;
    if is_software && !software {
        return Err(format!("adapter {} is a software rasterizer", info.name));
    }
    let (device, queue) = pollster::block_on(adapter.request_device(&wgpu::DeviceDescriptor {
        label: Some("egret desktop"),
        required_features: wgpu::Features::empty(),
        required_limits: device_limits(&adapter),
        ..Default::default()
    })).map_err(|error| format!("device: {error}"))?;
    Ok((Gpu { instance, adapter, device, queue, info, software: is_software, attempts: Vec::new() }, surface))
}

/// Open the first working hardware tier; fall back to a software adapter only
/// when `allow_software` is set.
pub fn open(choice: BackendChoice, allow_software: bool, window: Option<&Arc<winit::window::Window>>)
    -> Result<(Gpu, Option<wgpu::Surface<'static>>), String> {
    let mut attempts = Vec::new();
    for (backends, name) in choice.order() {
        match try_tier(backends, false, window) {
            Ok((mut gpu, surface)) => {
                attempts.push(format!("{name}: ok"));
                gpu.attempts = attempts;
                return Ok((gpu, surface));
            }
            Err(error) => attempts.push(format!("{name}: {error}")),
        }
    }
    if allow_software {
        for (backends, name) in choice.order() {
            match try_tier(backends, true, window) {
                Ok((mut gpu, surface)) => {
                    attempts.push(format!("{name} software: ok"));
                    gpu.attempts = attempts;
                    return Ok((gpu, surface));
                }
                Err(error) => attempts.push(format!("{name} software: {error}")),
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
    pub fn new(device: &wgpu::Device, width: u32, height: u32) -> Self {
        let texture = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("stage"),
            size: wgpu::Extent3d { width, height, depth_or_array_layers: 1 },
            mip_level_count: 1, sample_count: 1, dimension: wgpu::TextureDimension::D2, format: STAGE_FORMAT,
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

    pub fn record(&mut self, device: &wgpu::Device, queue: &wgpu::Queue, encoder: &mut wgpu::CommandEncoder,
        stage: &Stage, target: &wgpu::TextureView, target_size: (u32, u32), viewport: Viewport) {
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
        let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("present"),
            color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                view: target, depth_slice: None, resolve_target: None,
                ops: wgpu::Operations { load: wgpu::LoadOp::Clear(wgpu::Color::BLACK), store: wgpu::StoreOp::Store },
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

/// Pick an sRGB swapchain format when the surface has one; otherwise the
/// present shader encodes sRGB itself.
pub fn surface_config(surface: &wgpu::Surface, adapter: &wgpu::Adapter, width: u32, height: u32, vsync: bool)
    -> Option<wgpu::SurfaceConfiguration> {
    let capabilities = surface.get_capabilities(adapter);
    let format = capabilities.formats.iter().copied().find(|format| is_srgb(*format))
        .or_else(|| capabilities.formats.first().copied())?;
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
