// SPDX-License-Identifier: Apache-2.0
//! Mipmaps for World3D pages and the environment cube, where the Metal host
//! uses its blit encoder. Each level is drawn from the one above with one
//! bilinear tap at the shared corner of four texels, which for even sizes is
//! their average; an sRGB view averages in linear light.
use std::collections::HashMap;

const SHADER: &str = r#"
struct Varyings {
    @builtin(position) position: vec4<f32>,
    @location(0) at: vec2<f32>,
}

@vertex
fn mipVertex(@builtin(vertex_index) index: u32) -> Varyings {
    var corner = vec2<f32>(-1.0, -1.0);
    if (index == 1u) {
        corner = vec2<f32>(3.0, -1.0);
    } else if (index == 2u) {
        corner = vec2<f32>(-1.0, 3.0);
    }
    var out: Varyings;
    out.position = vec4<f32>(corner, 0.0, 1.0);
    out.at = vec2<f32>(corner.x * 0.5 + 0.5, 0.5 - corner.y * 0.5);
    return out;
}

@group(0) @binding(0) var source: texture_2d<f32>;
@group(0) @binding(1) var linearClamp: sampler;

@fragment
fn mipFragment(in: Varyings) -> @location(0) vec4<f32> {
    return textureSampleLevel(source, linearClamp, in.at, 0.0);
}
"#;

pub struct Mips {
    layout: wgpu::BindGroupLayout,
    pipeline_layout: wgpu::PipelineLayout,
    module: wgpu::ShaderModule,
    sampler: wgpu::Sampler,
    pipelines: HashMap<wgpu::TextureFormat, wgpu::RenderPipeline>,
}

impl Mips {
    pub fn new(device: &wgpu::Device) -> Self {
        let layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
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
        let pipeline_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("mips"), bind_group_layouts: &[Some(&layout)], immediate_size: 0,
        });
        let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("mips"), source: wgpu::ShaderSource::Wgsl(SHADER.into()),
        });
        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("mips"),
            address_mode_u: wgpu::AddressMode::ClampToEdge,
            address_mode_v: wgpu::AddressMode::ClampToEdge,
            address_mode_w: wgpu::AddressMode::ClampToEdge,
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            mipmap_filter: wgpu::MipmapFilterMode::Nearest,
            ..Default::default()
        });
        Self { layout, pipeline_layout, module, sampler, pipelines: HashMap::new() }
    }

    fn pipeline(&mut self, device: &wgpu::Device, format: wgpu::TextureFormat) -> wgpu::RenderPipeline {
        self.pipelines.entry(format).or_insert_with(|| device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("mip level"),
            layout: Some(&self.pipeline_layout),
            vertex: wgpu::VertexState {
                module: &self.module, entry_point: Some("mipVertex"), compilation_options: Default::default(), buffers: &[],
            },
            primitive: wgpu::PrimitiveState::default(),
            depth_stencil: None,
            multisample: wgpu::MultisampleState::default(),
            fragment: Some(wgpu::FragmentState {
                module: &self.module, entry_point: Some("mipFragment"), compilation_options: Default::default(),
                targets: &[Some(wgpu::ColorTargetState { format, blend: None, write_mask: wgpu::ColorWrites::ALL })],
            }),
            multiview_mask: None,
            cache: None,
        })).clone()
    }

    /// Record every level below the first of one array layer of `texture`.
    /// The texture needs TEXTURE_BINDING and RENDER_ATTACHMENT.
    pub fn generate(&mut self, device: &wgpu::Device, encoder: &mut wgpu::CommandEncoder, texture: &wgpu::Texture, layer: u32) {
        let pipeline = self.pipeline(device, texture.format());
        let level = |mip: u32| texture.create_view(&wgpu::TextureViewDescriptor {
            label: Some("mip level"),
            dimension: Some(wgpu::TextureViewDimension::D2),
            base_mip_level: mip, mip_level_count: Some(1),
            base_array_layer: layer, array_layer_count: Some(1),
            ..Default::default()
        });
        for mip in 1..texture.mip_level_count() {
            let source = level(mip - 1);
            let destination = level(mip);
            let bind = device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some("mip source"), layout: &self.layout,
                entries: &[
                    wgpu::BindGroupEntry { binding: 0, resource: wgpu::BindingResource::TextureView(&source) },
                    wgpu::BindGroupEntry { binding: 1, resource: wgpu::BindingResource::Sampler(&self.sampler) },
                ],
            });
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("mip level"),
                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                    view: &destination, depth_slice: None, resolve_target: None,
                    ops: wgpu::Operations { load: wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT), store: wgpu::StoreOp::Store },
                })],
                depth_stencil_attachment: None, timestamp_writes: None, occlusion_query_set: None, multiview_mask: None,
            });
            pass.set_pipeline(&pipeline);
            pass.set_bind_group(0, &bind, &[]);
            pass.draw(0..3, 0..1);
        }
    }
}

/// The number of levels of a full chain down to one texel.
pub fn full_chain(width: u32, height: u32) -> u32 {
    32 - width.max(height).max(1).leading_zeros()
}
