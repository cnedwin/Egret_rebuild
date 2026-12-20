// SPDX-License-Identifier: Apache-2.0
//! The PC post chain. The game draws into a half-float stage, still blended
//! in linear light, where additive light may pass one. The chain finds what
//! stays bright once the frame is averaged over a few logical pixels, raising
//! the threshold inside wide bright areas so that they glow at their edges,
//! blurs it through a pyramid, screens that glow over the stage, grades it
//! and writes the sRGB image that is presented and captured. With the chain
//! off the stage keeps its 8-bit sRGB format and no pixel changes.
//!
//! A supersampled stage has twice the output's pixels in each direction. The
//! composite reads it at each output pixel's centre, the shared corner of
//! two-by-two stage pixels, where one bilinear tap is their average in linear
//! light; with the chain off, `Resolve` does only that.
use crate::gpu::{elapsed_ms, Stage};
use crate::json;
use crate::render2d::{shader_source, STAGE_FORMAT};
use std::time::Instant;
use wgpu::util::DeviceExt;

/// The stage format while the chain is on.
pub const HDR_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Rgba16Float;

const LEVEL_UNIFORM: u64 = 32;
const LOOK_UNIFORM: u64 = 48;

/// What the chain does to a frame. A scene may set any field in the `post`
/// object of desktop-scene.json; `--post-look` overrides it for one run.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Look {
    /// Linear level of the largest channel from which an averaged texel glows.
    pub threshold: f32,
    /// Width of the soft knee below the threshold.
    pub knee: f32,
    /// How far the threshold rises toward the brightness averaged four times
    /// wider: at 1 a uniformly bright area glows only at its edges, at 0 the
    /// threshold is fixed.
    pub surround: f32,
    /// Strength of the glow.
    pub bloom: f32,
    /// How much each smaller, wider level adds as the glow is rebuilt.
    pub scatter: f32,
    /// Half-size levels below the one the threshold reads.
    pub levels: u32,
    /// Logical pixels averaged into one texel before the threshold, so that
    /// thin strokes such as text do not glow.
    pub footprint: f32,
    pub exposure: f32,
    pub contrast: f32,
    pub saturation: f32,
    /// Warm highlights and cool shadows; negative values reverse them.
    pub warmth: f32,
    /// How much the frame's corners darken.
    pub vignette: f32,
    /// Film grain that changes every frame; zero leaves only the dither.
    pub grain: f32,
}

impl Default for Look {
    fn default() -> Self {
        Look { threshold: 0.35, knee: 0.2, surround: 1.0, bloom: 1.2, scatter: 0.55, levels: 3, footprint: 4.0,
            exposure: 1.0, contrast: 1.06, saturation: 1.08, warmth: 0.6, vignette: 0.3, grain: 0.0 }
    }
}

impl Look {
    /// Apply the fields of a JSON object. Unknown names and values out of
    /// range are refused, so that a mistyped field is not silently ignored.
    pub fn merge(&mut self, value: &json::Value) -> Result<(), String> {
        let json::Value::Object(fields) = value else { return Err("post: expected an object".into()) };
        for (name, value) in fields {
            let number = value.as_f64().ok_or_else(|| format!("post.{name}: expected a number"))?;
            let (slot, low, high): (&mut f32, f64, f64) = match name.as_str() {
                "threshold" => (&mut self.threshold, 0.0, 16.0),
                "knee" => (&mut self.knee, 0.001, 4.0),
                "surround" => (&mut self.surround, 0.0, 1.0),
                "bloom" => (&mut self.bloom, 0.0, 8.0),
                "scatter" => (&mut self.scatter, 0.0, 1.0),
                "footprint" => (&mut self.footprint, 1.0, 64.0),
                "exposure" => (&mut self.exposure, 0.05, 8.0),
                "contrast" => (&mut self.contrast, 0.5, 2.0),
                "saturation" => (&mut self.saturation, 0.0, 2.0),
                "warmth" => (&mut self.warmth, -4.0, 4.0),
                "vignette" => (&mut self.vignette, 0.0, 1.0),
                "grain" => (&mut self.grain, 0.0, 4.0),
                "levels" => {
                    if number.fract() != 0.0 || !(0.0..=8.0).contains(&number) {
                        return Err(format!("post.levels: expected a whole number from 0 to 8, got {number}"));
                    }
                    self.levels = number as u32;
                    continue;
                }
                _ => return Err(format!("post.{name}: unknown field")),
            };
            if !(low..=high).contains(&number) {
                return Err(format!("post.{name}: expected {low} to {high}, got {number}"));
            }
            *slot = number as f32;
        }
        Ok(())
    }

    pub fn to_json(&self) -> String {
        format!("{{\"threshold\":{},\"knee\":{},\"surround\":{},\"bloom\":{},\"scatter\":{},\"levels\":{},\
            \"footprint\":{},\"exposure\":{},\"contrast\":{},\"saturation\":{},\"warmth\":{},\"vignette\":{},\
            \"grain\":{}}}",
            self.threshold, self.knee, self.surround, self.bloom, self.scatter, self.levels, self.footprint,
            self.exposure, self.contrast, self.saturation, self.warmth, self.vignette, self.grain)
    }
}

/// Whether the adapter can render, blend and filter the half-float stage.
pub fn supported(adapter: &wgpu::Adapter) -> bool {
    let features = adapter.get_texture_format_features(HDR_FORMAT);
    features.allowed_usages.contains(wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::TEXTURE_BINDING)
        && features.flags.contains(wgpu::TextureFormatFeatureFlags::FILTERABLE | wgpu::TextureFormatFeatureFlags::BLENDABLE)
}

#[derive(Clone, Copy, PartialEq)]
enum Kind {
    DownBox,
    DownBright,
    DownBlur,
    UpMix,
    UpReplace,
}

struct Level {
    view: wgpu::TextureView,
    width: u32,
    height: u32,
}

struct Pass {
    kind: Kind,
    target: wgpu::TextureView,
    bind: wgpu::BindGroup,
}

struct Chain {
    stage: wgpu::Texture,
    density: f64,
    factor: u32,
    bright: usize,
    levels: Vec<Level>,
    passes: Vec<Pass>,
    composite_bind: wgpu::BindGroup,
    output: Stage,
    bytes: u64,
}

pub struct Post {
    pub look: Look,
    level_layout: wgpu::BindGroupLayout,
    bright_layout: wgpu::BindGroupLayout,
    composite_layout: wgpu::BindGroupLayout,
    sampler: wgpu::Sampler,
    down_box: wgpu::RenderPipeline,
    down_bright: wgpu::RenderPipeline,
    down_blur: wgpu::RenderPipeline,
    up_mix: wgpu::RenderPipeline,
    up_replace: wgpu::RenderPipeline,
    composite: wgpu::RenderPipeline,
    look_buffer: wgpu::Buffer,
    chain: Option<Chain>,
    frame: u32,
    pub pipeline_ms: f64,
}

fn texture_entry(binding: u32) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding, visibility: wgpu::ShaderStages::FRAGMENT,
        ty: wgpu::BindingType::Texture {
            sample_type: wgpu::TextureSampleType::Float { filterable: true },
            view_dimension: wgpu::TextureViewDimension::D2, multisampled: false,
        },
        count: None,
    }
}

fn uniform_entry(binding: u32, size: u64) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding, visibility: wgpu::ShaderStages::FRAGMENT,
        ty: wgpu::BindingType::Buffer {
            ty: wgpu::BufferBindingType::Uniform, has_dynamic_offset: false, min_binding_size: wgpu::BufferSize::new(size),
        },
        count: None,
    }
}

fn sampler_entry(binding: u32) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding, visibility: wgpu::ShaderStages::FRAGMENT,
        ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering), count: None,
    }
}

fn pipeline(device: &wgpu::Device, layout: &wgpu::BindGroupLayout, module: &wgpu::ShaderModule, fragment: &str,
    format: wgpu::TextureFormat, blend: Option<wgpu::BlendState>) -> wgpu::RenderPipeline {
    let pipeline_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
        label: Some("post"), bind_group_layouts: &[Some(layout)], immediate_size: 0,
    });
    device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
        label: Some(fragment),
        layout: Some(&pipeline_layout),
        vertex: wgpu::VertexState {
            module, entry_point: Some("post_vertex"), compilation_options: Default::default(), buffers: &[],
        },
        primitive: wgpu::PrimitiveState::default(),
        depth_stencil: None,
        multisample: wgpu::MultisampleState::default(),
        fragment: Some(wgpu::FragmentState {
            module, entry_point: Some(fragment), compilation_options: Default::default(),
            targets: &[Some(wgpu::ColorTargetState { format, blend, write_mask: wgpu::ColorWrites::ALL })],
        }),
        multiview_mask: None,
        cache: None,
    })
}

fn linear_sampler(device: &wgpu::Device) -> wgpu::Sampler {
    device.create_sampler(&wgpu::SamplerDescriptor {
        label: Some("post"),
        address_mode_u: wgpu::AddressMode::ClampToEdge,
        address_mode_v: wgpu::AddressMode::ClampToEdge,
        address_mode_w: wgpu::AddressMode::ClampToEdge,
        mag_filter: wgpu::FilterMode::Linear,
        min_filter: wgpu::FilterMode::Linear,
        mipmap_filter: wgpu::MipmapFilterMode::Nearest,
        ..Default::default()
    })
}

fn put(data: &mut [u8], at: usize, value: f32) {
    data[at..at + 4].copy_from_slice(&value.to_ne_bytes());
}

impl Post {
    pub fn new(device: &wgpu::Device, look: Look) -> Self {
        let started = Instant::now();
        let level_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("post level"),
            entries: &[texture_entry(0), sampler_entry(1), uniform_entry(2, LEVEL_UNIFORM)],
        });
        let bright_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("post threshold"),
            entries: &[texture_entry(0), sampler_entry(1), uniform_entry(2, LEVEL_UNIFORM), texture_entry(3)],
        });
        let composite_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("post composite"),
            entries: &[texture_entry(0), sampler_entry(1), texture_entry(3), uniform_entry(4, LOOK_UNIFORM)],
        });
        let sampler = linear_sampler(device);
        let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("post"), source: wgpu::ShaderSource::Wgsl(shader_source("post").into()),
        });
        // Mix the tented smaller level into the wider one by the blend constant.
        let mix = wgpu::BlendComponent {
            src_factor: wgpu::BlendFactor::Constant, dst_factor: wgpu::BlendFactor::OneMinusConstant,
            operation: wgpu::BlendOperation::Add,
        };
        let mix = Some(wgpu::BlendState { color: mix, alpha: mix });
        let down_box = pipeline(device, &level_layout, &module, "post_down_box", HDR_FORMAT, None);
        let down_bright = pipeline(device, &bright_layout, &module, "post_down_bright", HDR_FORMAT, None);
        let down_blur = pipeline(device, &level_layout, &module, "post_down_blur", HDR_FORMAT, None);
        let up_mix = pipeline(device, &level_layout, &module, "post_up", HDR_FORMAT, mix);
        let up_replace = pipeline(device, &level_layout, &module, "post_up", HDR_FORMAT, None);
        let composite = pipeline(device, &composite_layout, &module, "post_composite", STAGE_FORMAT, None);
        let look_buffer = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("post look"), size: LOOK_UNIFORM, usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        Post {
            look, level_layout, bright_layout, composite_layout, sampler, down_box, down_bright, down_blur, up_mix, up_replace, composite,
            look_buffer, chain: None, frame: 0, pipeline_ms: elapsed_ms(started),
        }
    }

    /// The graded image of the last encoded frame, for presenting and capture.
    pub fn output(&self) -> Option<&Stage> {
        self.chain.as_ref().map(|chain| &chain.output)
    }

    /// Bytes held by the pyramid and the output image.
    pub fn bytes(&self) -> u64 {
        self.chain.as_ref().map_or(0, |chain| chain.bytes)
    }

    pub fn describe(&self) -> String {
        let (bright, levels) = self.chain.as_ref().map_or((0, String::new()), |chain| (chain.bright,
            chain.levels.iter().map(|level| format!("[{},{}]", level.width, level.height)).collect::<Vec<_>>().join(",")));
        format!("{{\"on\":true,\"look\":{},\"thresholdLevel\":{},\"levels\":[{}],\"bytes\":{},\"pipelineMs\":{:.3}}}",
            self.look.to_json(), bright, levels, self.bytes(), self.pipeline_ms)
    }

    /// `density` is stage pixels per logical pixel; it chooses the level the
    /// threshold reads, so the glow keeps its size in logical pixels. The
    /// output is the stage divided by the supersampling `factor`.
    fn build(&self, device: &wgpu::Device, stage: &Stage, density: f64, factor: u32) -> Chain {
        let look = self.look;
        let bright = ((look.footprint as f64 * density).max(2.0).log2().round() as usize).clamp(1, 8);
        let mut sizes: Vec<(u32, u32)> = Vec::new();
        let (mut width, mut height) = (stage.width, stage.height);
        for index in 0..bright + look.levels as usize {
            // Below the threshold level, stop before a level under four texels.
            if index >= bright && (width < 4 || height < 4) {
                break;
            }
            width = (width / 2).max(1);
            height = (height / 2).max(1);
            sizes.push((width, height));
        }
        let mut bytes = 0;
        let mut texture = |(width, height): (u32, u32)| {
            let texture = device.create_texture(&wgpu::TextureDescriptor {
                label: Some("post level"),
                size: wgpu::Extent3d { width, height, depth_or_array_layers: 1 },
                mip_level_count: 1, sample_count: 1, dimension: wgpu::TextureDimension::D2, format: HDR_FORMAT,
                usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::TEXTURE_BINDING,
                view_formats: &[],
                texture_binding_view_dimension: None,
            });
            bytes += width as u64 * height as u64 * 8;
            Level { view: texture.create_view(&Default::default()), width, height }
        };
        let levels: Vec<Level> = sizes.iter().map(|&size| texture(size)).collect();
        // The plain average at the threshold level and the same frame averaged
        // two and four times wider.
        let half = |(width, height): (u32, u32)| ((width / 2).max(1), (height / 2).max(1));
        let plain = texture(sizes[bright - 1]);
        let wide = texture(half(sizes[bright - 1]));
        let wider = texture(half((wide.width, wide.height)));
        let bind = |source: &Level, target: &Level, second: Option<&Level>| {
            let mut data = [0u8; LEVEL_UNIFORM as usize];
            put(&mut data, 0, 1.0 / source.width as f32);
            put(&mut data, 4, 1.0 / source.height as f32);
            put(&mut data, 8, 1.0 / target.width as f32);
            put(&mut data, 12, 1.0 / target.height as f32);
            put(&mut data, 16, look.threshold);
            put(&mut data, 20, look.knee);
            put(&mut data, 24, 1.0);
            put(&mut data, 28, look.surround);
            let buffer = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
                label: Some("post level"), contents: &data, usage: wgpu::BufferUsages::UNIFORM,
            });
            let mut entries = vec![
                wgpu::BindGroupEntry { binding: 0, resource: wgpu::BindingResource::TextureView(&source.view) },
                wgpu::BindGroupEntry { binding: 1, resource: wgpu::BindingResource::Sampler(&self.sampler) },
                wgpu::BindGroupEntry { binding: 2, resource: buffer.as_entire_binding() },
            ];
            if let Some(second) = second {
                entries.push(wgpu::BindGroupEntry { binding: 3, resource: wgpu::BindingResource::TextureView(&second.view) });
            }
            device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some("post level"), layout: if second.is_some() { &self.bright_layout } else { &self.level_layout },
                entries: &entries,
            })
        };
        let whole = Level { view: stage.view.clone(), width: stage.width, height: stage.height };
        let mut passes = Vec::new();
        let mut pass = |kind: Kind, source: &Level, target: &Level, second: Option<&Level>| {
            passes.push(Pass { kind, target: target.view.clone(), bind: bind(source, target, second) });
        };
        // Average down to the threshold level, and wider for the surround.
        for index in 0..bright - 1 {
            pass(Kind::DownBox, if index == 0 { &whole } else { &levels[index - 1] }, &levels[index], None);
        }
        pass(Kind::DownBox, if bright == 1 { &whole } else { &levels[bright - 2] }, &plain, None);
        pass(Kind::DownBox, &plain, &wide, None);
        pass(Kind::DownBox, &wide, &wider, None);
        pass(Kind::DownBright, &plain, &levels[bright - 1], Some(&wider));
        // Blur down from the threshold level...
        for index in bright..levels.len() {
            pass(Kind::DownBlur, &levels[index - 1], &levels[index], None);
        }
        // ...rebuild the glow from the smallest level up to the threshold level...
        for index in (bright..levels.len()).rev() {
            pass(Kind::UpMix, &levels[index], &levels[index - 1], None);
        }
        // ...and carry it up through the averaged levels to half the stage.
        for index in (1..bright).rev() {
            pass(Kind::UpReplace, &levels[index], &levels[index - 1], None);
        }
        let output = Stage::new(device, stage.width / factor, stage.height / factor, STAGE_FORMAT);
        bytes += output.width as u64 * output.height as u64 * 4;
        let composite_bind = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("post composite"), layout: &self.composite_layout,
            entries: &[
                wgpu::BindGroupEntry { binding: 0, resource: wgpu::BindingResource::TextureView(&levels[0].view) },
                wgpu::BindGroupEntry { binding: 1, resource: wgpu::BindingResource::Sampler(&self.sampler) },
                wgpu::BindGroupEntry { binding: 3, resource: wgpu::BindingResource::TextureView(&stage.view) },
                wgpu::BindGroupEntry { binding: 4, resource: self.look_buffer.as_entire_binding() },
            ],
        });
        Chain { stage: stage.texture.clone(), density, factor, bright, levels, passes, composite_bind, output, bytes }
    }

    /// Record the chain after the stage pass; the result is `output()`.
    pub fn encode(&mut self, device: &wgpu::Device, queue: &wgpu::Queue, encoder: &mut wgpu::CommandEncoder,
        stage: &Stage, density: f64, factor: u32) {
        if self.chain.as_ref().is_none_or(|chain| chain.stage != stage.texture || chain.density != density
            || chain.factor != factor) {
            self.chain = None;
            self.chain = Some(self.build(device, stage, density, factor));
        }
        let chain = self.chain.as_ref().unwrap();
        let look = self.look;
        let mut data = [0u8; LOOK_UNIFORM as usize];
        put(&mut data, 0, 1.0 / chain.output.width as f32);
        put(&mut data, 4, 1.0 / chain.output.height as f32);
        put(&mut data, 8, look.exposure);
        put(&mut data, 12, look.bloom);
        put(&mut data, 16, look.contrast);
        put(&mut data, 20, look.saturation);
        put(&mut data, 24, look.warmth);
        put(&mut data, 28, look.vignette);
        put(&mut data, 32, look.grain);
        data[36..40].copy_from_slice(&self.frame.to_ne_bytes());
        queue.write_buffer(&self.look_buffer, 0, &data);
        self.frame = self.frame.wrapping_add(1);
        let scatter = look.scatter as f64;
        let attachment = |view, load| wgpu::RenderPassColorAttachment {
            view, depth_slice: None, resolve_target: None, ops: wgpu::Operations { load, store: wgpu::StoreOp::Store },
        };
        for pass in &chain.passes {
            let (pipeline, load) = match pass.kind {
                Kind::DownBox => (&self.down_box, wgpu::LoadOp::Clear(wgpu::Color::BLACK)),
                Kind::DownBright => (&self.down_bright, wgpu::LoadOp::Clear(wgpu::Color::BLACK)),
                Kind::DownBlur => (&self.down_blur, wgpu::LoadOp::Clear(wgpu::Color::BLACK)),
                Kind::UpMix => (&self.up_mix, wgpu::LoadOp::Load),
                Kind::UpReplace => (&self.up_replace, wgpu::LoadOp::Clear(wgpu::Color::BLACK)),
            };
            let mut render = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("post"),
                color_attachments: &[Some(attachment(&pass.target, load))],
                depth_stencil_attachment: None, timestamp_writes: None, occlusion_query_set: None, multiview_mask: None,
            });
            render.set_pipeline(pipeline);
            render.set_bind_group(0, &pass.bind, &[]);
            if pass.kind == Kind::UpMix {
                render.set_blend_constant(wgpu::Color { r: scatter, g: scatter, b: scatter, a: scatter });
            }
            render.draw(0..3, 0..1);
        }
        let mut render = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("post composite"),
            color_attachments: &[Some(attachment(&chain.output.view, wgpu::LoadOp::Clear(wgpu::Color::BLACK)))],
            depth_stencil_attachment: None, timestamp_writes: None, occlusion_query_set: None, multiview_mask: None,
        });
        render.set_pipeline(&self.composite);
        render.set_bind_group(0, &chain.composite_bind, &[]);
        render.draw(0..3, 0..1);
    }
}

/// Averages a supersampled stage down to the image presented and captured
/// when the post chain is off.
pub struct Resolve {
    layout: wgpu::BindGroupLayout,
    sampler: wgpu::Sampler,
    pipeline: wgpu::RenderPipeline,
    target: Option<(wgpu::Texture, u32, wgpu::BindGroup, Stage)>,
}

impl Resolve {
    pub fn new(device: &wgpu::Device) -> Self {
        let layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("post resolve"),
            entries: &[texture_entry(0), sampler_entry(1), uniform_entry(2, LEVEL_UNIFORM)],
        });
        let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("post"), source: wgpu::ShaderSource::Wgsl(shader_source("post").into()),
        });
        let pipeline = pipeline(device, &layout, &module, "post_resolve", STAGE_FORMAT, None);
        Resolve { layout, sampler: linear_sampler(device), pipeline, target: None }
    }

    /// The averaged image of the last encoded frame.
    pub fn output(&self) -> Option<&Stage> {
        self.target.as_ref().map(|(_, _, _, output)| output)
    }

    pub fn bytes(&self) -> u64 {
        self.output().map_or(0, |output| output.width as u64 * output.height as u64 * 4)
    }

    pub fn encode(&mut self, device: &wgpu::Device, encoder: &mut wgpu::CommandEncoder, stage: &Stage, factor: u32) {
        if self.target.as_ref().is_none_or(|(texture, built, _, _)| *texture != stage.texture || *built != factor) {
            self.target = None;
            let output = Stage::new(device, stage.width / factor, stage.height / factor, STAGE_FORMAT);
            let mut data = [0u8; LEVEL_UNIFORM as usize];
            put(&mut data, 0, 1.0 / stage.width as f32);
            put(&mut data, 4, 1.0 / stage.height as f32);
            put(&mut data, 8, 1.0 / output.width as f32);
            put(&mut data, 12, 1.0 / output.height as f32);
            let buffer = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
                label: Some("post resolve"), contents: &data, usage: wgpu::BufferUsages::UNIFORM,
            });
            let bind = device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some("post resolve"), layout: &self.layout,
                entries: &[
                    wgpu::BindGroupEntry { binding: 0, resource: wgpu::BindingResource::TextureView(&stage.view) },
                    wgpu::BindGroupEntry { binding: 1, resource: wgpu::BindingResource::Sampler(&self.sampler) },
                    wgpu::BindGroupEntry { binding: 2, resource: buffer.as_entire_binding() },
                ],
            });
            self.target = Some((stage.texture.clone(), factor, bind, output));
        }
        let (_, _, bind, output) = self.target.as_ref().unwrap();
        let mut render = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("post resolve"),
            color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                view: &output.view, depth_slice: None, resolve_target: None,
                ops: wgpu::Operations { load: wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT), store: wgpu::StoreOp::Store },
            })],
            depth_stencil_attachment: None, timestamp_writes: None, occlusion_query_set: None, multiview_mask: None,
        });
        render.set_pipeline(&self.pipeline);
        render.set_bind_group(0, bind, &[]);
        render.draw(0..3, 0..1);
    }
}
