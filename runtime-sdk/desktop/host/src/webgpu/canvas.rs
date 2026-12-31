// SPDX-License-Identifier: Apache-2.0
//! The pictures that canvases draw into, and how the host shows and saves
//! them. A canvas keeps one texture and uses it for every frame.
use super::{answer, numbers, tables, whole, Reply, Texture, WebGpu};
use v8::{FunctionCallbackArguments as Args, PinScope, ReturnValue};

/// An encoder can update either or both visible canvases. Keep the generations
/// separate so replacing one cannot hide an outstanding write to the other.
#[derive(Clone, Copy, Default)]
pub(super) struct Targets([u64; 2]);

impl Targets {
    pub(super) fn include(&mut self, other: Self) {
        for (held, new) in self.0.iter_mut().zip(other.0) {
            *held = (*held).max(new);
        }
    }
}

/// The main canvas is slot zero. The only other slot is a full-window,
/// premultiplied overlay using the main device.
#[derive(Default)]
pub(super) struct WindowImage {
    current: Targets,
    pub(super) main_written: bool,
    pub(super) revision: u64,
}

impl WindowImage {
    fn replace(&mut self, slot: usize) {
        self.revision += 1;
        self.current.0[slot] = self.revision;
        if slot == 0 { self.main_written = false; }
    }

    pub(super) fn remove(&mut self, slot: usize) {
        if slot == 0 { self.main_written = false; }
        if std::mem::take(&mut self.current.0[slot]) != 0 {
            self.revision += 1;
        }
    }

    fn target(&self, slot: usize) -> Targets {
        let mut targets = Targets::default();
        targets.0[slot] = self.current.0[slot];
        targets
    }

    pub(super) fn submitted(&mut self, targets: Targets) {
        if targets.0[0] != 0 && targets.0[0] == self.current.0[0] { self.main_written = true; }
        if targets.0.iter().zip(self.current.0).any(|(&written, current)| written != 0 && written == current) {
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
        if gpu.canvases.len() >= 2 {
            return Err("only the main canvas and one overlay can use WebGPU".into());
        }
        gpu.canvases.push(Canvas::default());
        Ok(Reply::Id((gpu.canvases.len() - 1) as u32))
    });
}

fn canvas(gpu: &mut WebGpu, id: i64) -> Result<&mut Canvas, String> {
    usize::try_from(id).ok().and_then(|id| gpu.canvases.get_mut(id)).ok_or_else(|| "no such canvas".to_string())
}

/// Unconfiguring one surface leaves its sibling intact. Only a change of
/// the main device requires the overlay to be configured again as well.
fn configure(canvases: &mut [Canvas], image: &mut WindowImage, id: i64, next: Canvas) -> Result<(), String> {
    let slot = usize::try_from(id).ok().filter(|slot| *slot < canvases.len()).ok_or("no such canvas")?;
    if slot == 1 && next.device.is_some() && next.device != canvases[0].device {
        return Err("the overlay must use the device of the main canvas".into());
    }
    if slot == 0 && next.device.is_some() && canvases.get(1).is_some_and(|ui| ui.device.is_some() && ui.device != next.device) {
        canvases[1] = Canvas::default();
        image.remove(1);
    }
    canvases[slot] = next;
    image.remove(slot);
    Ok(())
}

/// Canvas, device, format, usage and the formats of other views.
pub fn call_configure(scope: &mut PinScope, args: Args, rv: ReturnValue) {
    answer(scope, rv, |scope, gpu| {
        let device = whole(scope, args.get(1));
        if gpu.device(device)?.is_lost() {
            return Err("the canvas device was lost".into());
        }
        let format = tables::at(tables::FORMATS, whole(scope, args.get(2)), "format")?;
        let usage = tables::texture_usage(whole(scope, args.get(3)) as u32)?;
        let formats: Result<Vec<_>, _> =
            numbers(scope, args.get(4)).iter().map(|index| tables::at(tables::FORMATS, *index as i64, "format")).collect();
        let next = Canvas { device: Some(device as u32), setting: Some((format, usage)), view_formats: formats?, shown: None, stale: false };
        configure(&mut gpu.canvases, &mut gpu.window_image, whole(scope, args.get(0)), next)?;
        #[cfg(egret_live_rays)]
        gpu.live_rays.keep_device(gpu.canvases[0].device);
        Ok(Reply::Nothing)
    });
}

pub fn call_unconfigure(scope: &mut PinScope, args: Args, rv: ReturnValue) {
    answer(scope, rv, |scope, gpu| {
        configure(&mut gpu.canvases, &mut gpu.window_image, whole(scope, args.get(0)), Canvas::default())?;
        #[cfg(egret_live_rays)]
        gpu.live_rays.keep_device(gpu.canvases[0].device);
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
                gpu.window_image.replace(id as usize);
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
    /// A view may still refer to the texture from before a resize.
    pub(super) fn current_canvas(&self, id: Option<u32>, texture: &wgpu::Texture) -> Option<u32> {
        id.filter(|&i| self.canvases[i as usize].shown.as_ref().is_some_and(|shown| &shown.texture == texture))
    }

    pub(super) fn window_target(&self, texture: &wgpu::Texture) -> Targets {
        self.canvases.iter().position(|canvas| canvas.shown.as_ref().is_some_and(|shown| &shown.texture == texture))
            .map(|slot| self.window_image.target(slot)).unwrap_or_default()
    }

    pub(super) fn overlay(&self) -> Option<&Shown> {
        let device = self.canvases.first()?.device?;
        let ui = self.canvases.get(1)?;
        if ui.device != Some(device) || self.devices.get(device as usize)?.is_lost() {
            return None;
        }
        ui.shown.as_ref()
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
        self.window_image.submitted(self.window_image.target(id as usize));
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
        if let Some(ui) = self.overlay() {
            // Use exactly the window compositor. A screenshot never alters the
            // last world frame, which may be reused across many UI updates.
            let format = wgpu::TextureFormat::Rgba8Unorm;
            let texture = device.create_texture(&wgpu::TextureDescriptor {
                label: Some("canvas capture"), size: shown.texture.size(), mip_level_count: 1, sample_count: 1,
                dimension: wgpu::TextureDimension::D2, format, usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC,
                view_formats: &[], texture_binding_view_dimension: None,
            });
            let mut encoder = device.create_command_encoder(&Default::default());
            let view = texture.create_view(&Default::default());
            Presenter::new(device, format).record(device, &mut encoder, shown, Some(ui), &view);
            queue.submit([encoder.finish()]);
            return Ok((texture.width(), texture.height(), crate::render2d::read_texture(device, queue, &texture)));
        }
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
    format: wgpu::TextureFormat,
    pipelines: [Option<wgpu::RenderPipeline>; 2],
    sampler: wgpu::Sampler,
    bind: Option<(wgpu::BindGroup, wgpu::Texture, Option<wgpu::Texture>)>,
}

/// A canvas holds colours encoded as sRGB, whatever its format says. An sRGB
/// window encodes what is written, so there they are decoded first.
const SHOW: &str = "
@group(0) @binding(0) var picture: texture_2d<f32>;
@group(0) @binding(1) var smooth_sampler: sampler;
@group(0) @binding(2) var overlay: texture_2d<f32>;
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
// Both layers store encoded colors. Composite before converting for an
// sRGB window. Sample each at the same UV even if their resolutions differ.
fn composited(at: vec2f) -> vec3f {
    let ui = textureSample(overlay, smooth_sampler, at);
    let world = textureSample(picture, smooth_sampler, at);
    return ui.rgb + world.rgb * (1.0 - ui.a);
}
@fragment fn encoded_layers(corner: Corner) -> @location(0) vec4f {
    return vec4f(composited(corner.at), 1.0);
}
@fragment fn linear_layers(corner: Corner) -> @location(0) vec4f {
    return vec4f(decoded(composited(corner.at)), 1.0);
}
";

impl Presenter {
    pub fn new(device: &wgpu::Device, format: wgpu::TextureFormat) -> Self {
        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("show canvas"), mag_filter: wgpu::FilterMode::Linear, min_filter: wgpu::FilterMode::Linear, ..Default::default()
        });
        Self { format, pipelines: [None, None], sampler, bind: None }
    }

    pub(super) fn format(&self) -> wgpu::TextureFormat {
        self.format
    }

    pub(super) fn prepare(&mut self, device: &wgpu::Device, layered: bool) {
        let format = self.format;
        self.pipelines[usize::from(layered)].get_or_insert_with(|| Self::pipeline(device, format, layered));
    }

    fn pipeline(device: &wgpu::Device, format: wgpu::TextureFormat, layered: bool) -> wgpu::RenderPipeline {
        let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("show canvas"), source: wgpu::ShaderSource::Wgsl(SHOW.into()),
        });
        let entry = match (crate::gpu::is_srgb(format), layered) {
            (false, false) => "encoded_window",
            (true, false) => "linear_window",
            (false, true) => "encoded_layers",
            (true, true) => "linear_layers",
        };
        device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("show canvas"), layout: None,
            vertex: wgpu::VertexState { module: &module, entry_point: Some("corner"), compilation_options: Default::default(), buffers: &[] },
            primitive: Default::default(), depth_stencil: None, multisample: Default::default(),
            fragment: Some(wgpu::FragmentState {
                module: &module, entry_point: Some(entry), compilation_options: Default::default(), targets: &[Some(format.into())],
            }),
            multiview_mask: None, cache: None,
        })
    }

    pub fn record(&mut self, device: &wgpu::Device, encoder: &mut wgpu::CommandEncoder, shown: &Shown,
        ui: Option<&Shown>, target: &wgpu::TextureView) {
        let format = self.format;
        let pipeline = self.pipelines[usize::from(ui.is_some())]
            .get_or_insert_with(|| Self::pipeline(device, format, ui.is_some()));
        let overlay = ui.map(|layer| &layer.texture);
        if self.bind.as_ref().is_none_or(|(_, texture, other)| *texture != shown.texture || other.as_ref() != overlay) {
            let entries = [
                wgpu::BindGroupEntry { binding: 0, resource: wgpu::BindingResource::TextureView(&shown.view) },
                wgpu::BindGroupEntry { binding: 1, resource: wgpu::BindingResource::Sampler(&self.sampler) },
                wgpu::BindGroupEntry { binding: 2, resource: wgpu::BindingResource::TextureView(&ui.unwrap_or(shown).view) },
            ];
            let group = device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some("show canvas"), layout: &pipeline.get_bind_group_layout(0),
                entries: &entries[..if ui.is_some() { 3 } else { 2 }],
            });
            self.bind = Some((group, shown.texture.clone(), overlay.cloned()));
        }
        let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("show canvas"),
            color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                view: target, depth_slice: None, resolve_target: None,
                ops: wgpu::Operations { load: wgpu::LoadOp::Clear(wgpu::Color::BLACK), store: wgpu::StoreOp::Store },
            })],
            ..Default::default()
        });
        if let Some((group, _, _)) = &self.bind {
            pass.set_pipeline(pipeline);
            pass.set_bind_group(0, group, &[]);
            pass.draw(0..3, 0..1);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{configure, Canvas, Targets, WindowImage};

    #[test]
    fn only_submissions_to_the_current_window_image_advance_it() {
        let mut image = WindowImage::default();
        image.replace(0);
        let old = image.target(0);
        image.submitted(old);
        assert_eq!(image.revision, 2);
        image.replace(0);
        image.submitted(old);
        image.submitted(Targets::default());
        assert_eq!(image.revision, 3);
        image.submitted(image.target(0));
        assert_eq!(image.revision, 4);
    }

    #[test]
    fn independent_world_and_overlay_submissions_keep_their_own_generation() {
        let mut image = WindowImage::default();
        image.replace(0);
        let world = image.target(0);
        image.replace(1);
        let ui = image.target(1);
        image.submitted(ui);
        image.submitted(ui);
        assert_eq!(image.revision, 4);
        assert!(!image.main_written);
        image.submitted(world);
        assert!(image.main_written);
        assert_eq!(image.revision, 5);
        let mut both = world;
        both.include(ui);
        image.replace(1);
        image.submitted(ui);
        assert_eq!(image.revision, 6);
        image.submitted(both);
        assert_eq!(image.revision, 7);
        image.replace(0);
        image.submitted(both);
        assert_eq!(image.revision, 8);
        let mut newer = image.target(1);
        newer.include(both);
        image.submitted(newer);
        assert_eq!(image.revision, 9);
        assert!(!image.main_written);
    }

    #[test]
    fn an_overlay_borrows_the_main_device_and_can_detach_without_erasing_the_world() {
        let mut surfaces = [Canvas::default(), Canvas::default()];
        let mut image = WindowImage::default();
        let on = |id| Canvas { device: Some(id), ..Canvas::default() };
        assert!(configure(&mut surfaces, &mut image, 1, on(3)).is_err());
        configure(&mut surfaces, &mut image, 0, on(3)).unwrap();
        image.replace(0);
        let world = image.target(0);
        assert!(configure(&mut surfaces, &mut image, 1, on(4)).is_err());
        configure(&mut surfaces, &mut image, 1, on(3)).unwrap();
        image.replace(1);
        let old_ui = image.target(1);
        configure(&mut surfaces, &mut image, 1, Canvas::default()).unwrap();
        image.submitted(old_ui);
        assert_eq!(image.revision, 3);
        image.submitted(world);
        assert_eq!(image.revision, 4);
        configure(&mut surfaces, &mut image, 1, on(3)).unwrap();
        image.replace(1);
        configure(&mut surfaces, &mut image, 0, on(3)).unwrap();
        assert_eq!(surfaces[1].device, Some(3));
        configure(&mut surfaces, &mut image, 0, on(4)).unwrap();
        assert_eq!(surfaces[1].device, None);
        assert!(configure(&mut surfaces, &mut image, 1, on(3)).is_err());
    }
}
