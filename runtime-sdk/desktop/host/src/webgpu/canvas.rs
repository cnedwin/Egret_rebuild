// SPDX-License-Identifier: Apache-2.0
//! The pictures that canvases draw into, and how the host shows and saves
//! them. A canvas keeps one texture and uses it for every frame.
use super::{answer, numbers, tables, whole, Reply, Texture, WebGpu};
use v8::{FunctionCallbackArguments as Args, PinScope, ReturnValue};

/// Changes to the window's canvas, not to off-screen targets. Each replacement
/// has a new number so a late submission to the old texture cannot update it.
#[derive(Default)]
pub(super) struct WindowImage {
    allocation: u64,
    pub(super) revision: u64,
}

impl WindowImage {
    fn replace(&mut self) {
        self.allocation += 1;
        self.revision += 1;
    }

    pub(super) fn submitted(&mut self, allocation: u64) {
        if allocation != 0 && allocation == self.allocation {
            self.revision += 1;
        }
    }
}

pub struct Shown {
    pub texture: wgpu::Texture,
    view: wgpu::TextureView,
}

#[derive(Default)]
pub struct Canvas {
    pub device: Option<u32>,
    /// The format and the usages that the script asked for.
    setting: Option<(wgpu::TextureFormat, wgpu::TextureUsages)>,
    view_formats: Vec<wgpu::TextureFormat>,
    pub shown: Option<Shown>,
    /// The script has the texture of this frame and nothing has drawn into it
    /// yet, so what is in it is the frame before.
    stale: bool,
}

pub fn call_canvas(scope: &mut PinScope, _args: Args, rv: ReturnValue) {
    answer(scope, rv, |_, gpu| {
        gpu.canvases.push(Canvas::default());
        Ok(Reply::Id((gpu.canvases.len() - 1) as u32))
    });
}

fn canvas(gpu: &mut WebGpu, id: i64) -> Result<&mut Canvas, String> {
    usize::try_from(id).ok().and_then(|id| gpu.canvases.get_mut(id)).ok_or_else(|| "no such canvas".to_string())
}

/// Canvas, device, format, usage and the formats of other views.
pub fn call_configure(scope: &mut PinScope, args: Args, rv: ReturnValue) {
    answer(scope, rv, |scope, gpu| {
        let device = whole(scope, args.get(1));
        gpu.device(device)?;
        let format = tables::at(tables::FORMATS, whole(scope, args.get(2)), "format")?;
        let usage = tables::texture_usage(whole(scope, args.get(3)) as u32)?;
        let formats: Result<Vec<_>, _> =
            numbers(scope, args.get(4)).iter().map(|index| tables::at(tables::FORMATS, *index as i64, "format")).collect();
        let canvas = canvas(gpu, whole(scope, args.get(0)))?;
        *canvas = Canvas { device: Some(device as u32), setting: Some((format, usage)), view_formats: formats?, shown: None, stale: false };
        Ok(Reply::Nothing)
    });
}

pub fn call_unconfigure(scope: &mut PinScope, args: Args, rv: ReturnValue) {
    answer(scope, rv, |scope, gpu| {
        *canvas(gpu, whole(scope, args.get(0)))? = Canvas::default();
        Ok(Reply::Nothing)
    });
}

/// The texture of the frame that begins: canvas, width and height.
pub fn call_texture(scope: &mut PinScope, args: Args, rv: ReturnValue) {
    answer(scope, rv, |scope, gpu| {
        let id = whole(scope, args.get(0));
        let (width, height) = (whole(scope, args.get(1)) as u32, whole(scope, args.get(2)) as u32);
        let entry = canvas(gpu, id)?;
        let (Some(device), Some((format, usage))) = (entry.device, entry.setting) else { return Err("the canvas is not configured".into()) };
        let formats = entry.view_formats.clone();
        let kept = entry.shown.take().filter(|shown| (shown.texture.width(), shown.texture.height()) == (width, height));
        let shown = match kept {
            Some(shown) => shown,
            None => {
                let texture = gpu.device(device as i64)?.device.create_texture(&wgpu::TextureDescriptor {
                    label: Some("canvas"), size: wgpu::Extent3d { width, height, depth_or_array_layers: 1 },
                    mip_level_count: 1, sample_count: 1, dimension: wgpu::TextureDimension::D2, format,
                    // The host draws it into the window and copies it into a file.
                    usage: usage | wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_SRC
                        | wgpu::TextureUsages::RENDER_ATTACHMENT,
                    view_formats: &formats, texture_binding_view_dimension: None,
                });
                let view = texture.create_view(&Default::default());
                if id == 0 {
                    gpu.window_image.replace();
                }
                Shown { texture, view }
            }
        };
        let texture = shown.texture.clone();
        let entry = canvas(gpu, id)?;
        entry.shown = Some(shown);
        entry.stale = true;
        Ok(Reply::Id(gpu.textures.insert(Texture { device, texture, canvas: Some(id as u32) })))
    });
}

impl WebGpu {
    pub(super) fn window_target(&self, texture: &wgpu::Texture) -> u64 {
        match self.canvases.first().and_then(|canvas| canvas.shown.as_ref()) {
            Some(shown) if &shown.texture == texture => self.window_image.allocation,
            _ => 0,
        }
    }

    /// Whether what a pass is about to draw into still has the frame before.
    /// After this it has not: the pass clears it or draws over all of it.
    pub fn start_canvas(&mut self, id: u32) -> bool {
        self.canvases.get_mut(id as usize).is_some_and(|canvas| std::mem::take(&mut canvas.stale))
    }

    /// Empties the picture of a canvas that is used other than by drawing.
    pub fn clear_canvas(&mut self, id: u32) {
        if !self.start_canvas(id) {
            return;
        }
        let canvas = &self.canvases[id as usize];
        let (Some(shown), Some(entry)) = (&canvas.shown, canvas.device.and_then(|device| self.devices.get(device as usize))) else { return };
        let mut encoder = entry.device.create_command_encoder(&Default::default());
        encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("empty canvas"),
            color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                view: &shown.view, depth_slice: None, resolve_target: None,
                ops: wgpu::Operations { load: wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT), store: wgpu::StoreOp::Store },
            })],
            ..Default::default()
        });
        entry.queue.submit([encoder.finish()]);
        if id == 0 {
            self.window_image.submitted(self.window_image.allocation);
        }
    }

    /// The picture of the page's canvas as rows of RGBA.
    pub fn picture(&self) -> Result<(u32, u32, Vec<u8>), String> {
        let (device, queue) = self.shown_device().ok_or("nothing was drawn: the scene has not configured its canvas for WebGPU. Scenes that webgpu/prepare.mjs packs do so")?;
        // A retired device no longer holds the picture. Keep the reason for the caller.
        if self.canvases[0].device.is_some_and(|device| self.devices[device as usize].is_lost()) {
            return Err("the GPU device was lost, and the scene has not drawn with another since".into());
        }
        let shown = self.canvases.first().and_then(|canvas| canvas.shown.as_ref()).ok_or("the game has not drawn on its canvas")?;
        let swap = match shown.texture.format().remove_srgb_suffix() {
            wgpu::TextureFormat::Rgba8Unorm => false,
            wgpu::TextureFormat::Bgra8Unorm => true,
            format => return Err(format!("a canvas of {format:?} cannot be saved as a picture")),
        };
        let mut pixels = crate::render2d::read_texture(device, queue, &shown.texture);
        for pixel in pixels.chunks_exact_mut(4) {
            if swap {
                pixel.swap(0, 2);
            }
            // Behind the canvas is black, over which its colours are already weighed.
            pixel[3] = 255;
        }
        Ok((shown.texture.width(), shown.texture.height(), pixels))
    }
}

/// Draws the canvas over the whole window, larger or smaller where the two
/// differ in size.
pub struct Presenter {
    pipeline: wgpu::RenderPipeline,
    sampler: wgpu::Sampler,
    bind: Option<(wgpu::BindGroup, wgpu::Texture)>,
}

/// A canvas holds colours encoded as sRGB, whatever its format says. An sRGB
/// window encodes what is written, so there they are decoded first.
const SHOW: &str = "
@group(0) @binding(0) var picture: texture_2d<f32>;
@group(0) @binding(1) var smooth_sampler: sampler;
struct Corner { @builtin(position) place: vec4f, @location(0) at: vec2f }
@vertex fn corner(@builtin(vertex_index) index: u32) -> Corner {
    let at = vec2f(f32(index << 1u & 2u), f32(index & 2u));
    return Corner(vec4f(at * vec2f(2.0, -2.0) + vec2f(-1.0, 1.0), 0.0, 1.0), at);
}
fn decoded(color: vec3f) -> vec3f {
    return select(pow((color + 0.055) / 1.055, vec3f(2.4)), color / 12.92, color <= vec3f(0.04045));
}
@fragment fn encoded_window(corner: Corner) -> @location(0) vec4f {
    return vec4f(textureSample(picture, smooth_sampler, corner.at).rgb, 1.0);
}
@fragment fn linear_window(corner: Corner) -> @location(0) vec4f {
    return vec4f(decoded(textureSample(picture, smooth_sampler, corner.at).rgb), 1.0);
}
";

impl Presenter {
    pub fn new(device: &wgpu::Device, format: wgpu::TextureFormat) -> Self {
        let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("show canvas"), source: wgpu::ShaderSource::Wgsl(SHOW.into()),
        });
        let entry = if crate::gpu::is_srgb(format) { "linear_window" } else { "encoded_window" };
        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("show canvas"), layout: None,
            vertex: wgpu::VertexState { module: &module, entry_point: Some("corner"), compilation_options: Default::default(), buffers: &[] },
            primitive: Default::default(), depth_stencil: None, multisample: Default::default(),
            fragment: Some(wgpu::FragmentState {
                module: &module, entry_point: Some(entry), compilation_options: Default::default(), targets: &[Some(format.into())],
            }),
            multiview_mask: None, cache: None,
        });
        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("show canvas"), mag_filter: wgpu::FilterMode::Linear, min_filter: wgpu::FilterMode::Linear, ..Default::default()
        });
        Self { pipeline, sampler, bind: None }
    }

    pub fn record(&mut self, device: &wgpu::Device, encoder: &mut wgpu::CommandEncoder, shown: Option<&Shown>, target: &wgpu::TextureView) {
        if let Some(shown) = shown.filter(|shown| self.bind.as_ref().is_none_or(|(_, texture)| *texture != shown.texture)) {
            let group = device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some("show canvas"), layout: &self.pipeline.get_bind_group_layout(0),
                entries: &[
                    wgpu::BindGroupEntry { binding: 0, resource: wgpu::BindingResource::TextureView(&shown.view) },
                    wgpu::BindGroupEntry { binding: 1, resource: wgpu::BindingResource::Sampler(&self.sampler) },
                ],
            });
            self.bind = Some((group, shown.texture.clone()));
        }
        let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("show canvas"),
            color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                view: target, depth_slice: None, resolve_target: None,
                ops: wgpu::Operations { load: wgpu::LoadOp::Clear(wgpu::Color::BLACK), store: wgpu::StoreOp::Store },
            })],
            ..Default::default()
        });
        if let (Some(_), Some((group, _))) = (shown, &self.bind) {
            pass.set_pipeline(&self.pipeline);
            pass.set_bind_group(0, group, &[]);
            pass.draw(0..3, 0..1);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::WindowImage;

    #[test]
    fn only_submissions_to_the_current_window_image_advance_it() {
        let mut image = WindowImage::default();
        image.replace();
        let old = image.allocation;
        image.submitted(old);
        assert_eq!(image.revision, 2);
        image.replace();
        image.submitted(old);
        image.submitted(0);
        assert_eq!(image.revision, 3);
        image.submitted(image.allocation);
        assert_eq!(image.revision, 4);
    }
}
