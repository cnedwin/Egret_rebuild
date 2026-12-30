// SPDX-License-Identifier: Apache-2.0
//! The queue, command encoders and render passes. What a pass records comes
//! as words that `webgpu.js` wrote into shared memory, some thousand draws in
//! one call: a call into the host for each would cost more than the draw.
use super::canvas::Targets;
use super::resources::range;
use super::{answer, label, numbers, real, tables, whole, with_data, Encoder, Payload, Reply, WebGpu};
use crate::gpu::elapsed_ms;
use std::time::Instant;
use v8::{FunctionCallbackArguments as Args, PinScope, ReturnValue};

/// Room for about ten thousand draws, each with a bind group that has an
/// offset; a longer pass comes in several parts.
const STREAM_BYTES: usize = 512 * 1024;

// ---- Queue ----------------------------------------------------------------------------

/// Device, buffer, offset, data and the bytes of it to write.
pub fn call_write_buffer(scope: &mut PinScope, args: Args, rv: ReturnValue) {
    answer(scope, rv, |scope, gpu| {
        let started = Instant::now();
        let offset = real(scope, args.get(2)) as u64;
        let (from, size) = (whole(scope, args.get(4)), whole(scope, args.get(5)));
        let buffer = gpu.buffers.find(whole(scope, args.get(1)), "GPUBuffer")?;
        let queue = &gpu.device(whole(scope, args.get(0)))?.queue;
        let written = with_data(args.get(3), from, size, |bytes| {
            queue.write_buffer(buffer, offset, bytes);
            bytes.len() as u64
        })?;
        gpu.work.written += written;
        gpu.work.write_ms += elapsed_ms(started);
        Ok(Reply::Nothing)
    });
}

/// Six numbers: the texture, its level, a corner of it and an aspect.
fn place<'a>(gpu: &'a WebGpu, spec: &[f64]) -> Result<wgpu::TexelCopyTextureInfo<'a>, String> {
    Ok(wgpu::TexelCopyTextureInfo {
        texture: &gpu.textures.find(spec[0] as i64, "GPUTexture")?.texture, mip_level: spec[1] as u32,
        origin: wgpu::Origin3d { x: spec[2] as u32, y: spec[3] as u32, z: spec[4] as u32 },
        aspect: tables::at(tables::ASPECTS, spec[5] as i64, "aspect")?,
    })
}

fn layout(offset: f64, row: f64, rows: f64) -> wgpu::TexelCopyBufferLayout {
    let count = |value: f64| (value >= 0.0).then_some(value as u32);
    wgpu::TexelCopyBufferLayout { offset: offset as u64, bytes_per_row: count(row), rows_per_image: count(rows) }
}

fn extent(spec: &[f64]) -> wgpu::Extent3d {
    wgpu::Extent3d { width: spec[0] as u32, height: spec[1] as u32, depth_or_array_layers: spec[2] as u32 }
}

impl WebGpu {
    /// A copy into the picture of a canvas counts as its first use, and one
    /// out of it has to find it empty.
    fn touch(&mut self, texture: f64) {
        let Some(texture) = self.textures.find(texture as i64, "").ok() else { return };
        if let Some(canvas) = self.current_canvas(texture.canvas, &texture.texture) {
            self.clear_canvas(canvas);
        }
    }
}

/// Device, where to, the data, its layout and the size.
pub fn call_write_texture(scope: &mut PinScope, args: Args, rv: ReturnValue) {
    answer(scope, rv, |scope, gpu| {
        let started = Instant::now();
        let target = numbers(scope, args.get(1));
        let spec = numbers(scope, args.get(3));
        gpu.touch(target[0]);
        let queue = &gpu.device(whole(scope, args.get(0)))?.queue;
        let place = place(gpu, &target)?;
        let window_image = gpu.window_target(place.texture);
        let written = with_data(args.get(2), 0, -1, |bytes| {
            queue.write_texture(place, bytes, layout(spec[0], spec[1], spec[2]), extent(&spec[3..]));
            bytes.len() as u64
        })?;
        gpu.window_image.submitted(window_image);
        gpu.work.written += written;
        gpu.work.write_ms += elapsed_ms(started);
        Ok(Reply::Nothing)
    });
}

/// Puts a decoded picture into a texture of four bytes a pixel: device,
/// where to, the pixels, then the picture's width, the corner to start from,
/// whether its rows are turned over, and the size.
pub fn call_write_picture(scope: &mut PinScope, args: Args, rv: ReturnValue) {
    answer(scope, rv, |scope, gpu| {
        let started = Instant::now();
        let target = numbers(scope, args.get(1));
        let [width, x, y, turned, across, down] = numbers(scope, args.get(3))[..] else { return Err("a picture".into()) };
        gpu.touch(target[0]);
        let queue = &gpu.device(whole(scope, args.get(0)))?.queue;
        let place = place(gpu, &target)?;
        let window_image = gpu.window_target(place.texture);
        let swap = match place.texture.format().remove_srgb_suffix() {
            wgpu::TextureFormat::Rgba8Unorm => false,
            wgpu::TextureFormat::Bgra8Unorm => true,
            format => return Err(format!("a picture cannot be copied into a texture of {format:?} in this host")),
        };
        let (stride, row) = (width as usize * 4, across as usize * 4);
        let size = wgpu::Extent3d { width: across as u32, height: down as u32, depth_or_array_layers: 1 };
        let written = with_data(args.get(2), 0, -1, |bytes| {
            if turned == 0.0 && !swap {
                let from = (y as usize * stride + x as usize * 4) as f64;
                queue.write_texture(place, bytes, layout(from, stride as f64, -1.0), size);
            } else {
                let mut pixels = Vec::with_capacity(row * down as usize);
                for line in 0..down as usize {
                    let line = y as usize + if turned != 0.0 { down as usize - 1 - line } else { line };
                    pixels.extend_from_slice(&bytes[line * stride + x as usize * 4..][..row]);
                }
                if swap {
                    pixels.chunks_exact_mut(4).for_each(|pixel| pixel.swap(0, 2));
                }
                queue.write_texture(place, &pixels, layout(0.0, row as f64, -1.0), size);
            }
            (row * down as usize) as u64
        })?;
        gpu.window_image.submitted(window_image);
        gpu.work.written += written;
        gpu.work.write_ms += elapsed_ms(started);
        Ok(Reply::Nothing)
    });
}

pub fn call_submit(scope: &mut PinScope, args: Args, rv: ReturnValue) {
    answer(scope, rv, |scope, gpu| {
        let started = Instant::now();
        let ids = numbers(scope, args.get(1));
        // A command buffer may target one or both canvases. Count the
        // submission only if at least one write still targets a live image.
        let mut window_image = Targets::default();
        let commands: Vec<_> = ids.iter().filter_map(|id| gpu.commands.take(*id as i64)).map(|(commands, target)| {
            window_image.include(target);
            commands
        }).collect();
        gpu.device(whole(scope, args.get(0)))?.queue.submit(commands);
        gpu.window_image.submitted(window_image);
        gpu.work.submits += 1;
        gpu.work.submit_ms += elapsed_ms(started);
        Ok(Reply::Nothing)
    });
}

pub fn call_work_done(scope: &mut PinScope, args: Args, rv: ReturnValue) {
    answer(scope, rv, |scope, gpu| {
        let ticket = whole(scope, args.get(1)) as u32;
        let inbox = gpu.inbox.clone();
        let entry = gpu.device(whole(scope, args.get(0)))?;
        if entry.is_lost() {
            // Nothing asks a lost device what it has finished.
            inbox.settle(ticket, Ok(Payload::Nothing));
        } else {
            entry.queue.on_submitted_work_done(move || inbox.settle(ticket, Ok(Payload::Nothing)));
        }
        Ok(Reply::Nothing)
    });
}

// ---- Encoders ---------------------------------------------------------------------------

pub fn call_encoder(scope: &mut PinScope, args: Args, rv: ReturnValue) {
    answer(scope, rv, |scope, gpu| {
        let name = label(scope, args.get(1));
        let device = whole(scope, args.get(0));
        let encoder = gpu.device(device)?.device.create_command_encoder(&wgpu::CommandEncoderDescriptor { label: name.as_deref() });
        Ok(Reply::Id(gpu.encoders.insert(Encoder { encoder: encoder.into(), window_image: Targets::default().into() })))
    });
}

pub fn call_finish(scope: &mut PinScope, args: Args, rv: ReturnValue) {
    answer(scope, rv, |scope, gpu| {
        let started = Instant::now();
        let encoder = gpu.encoders.take(whole(scope, args.get(0))).ok_or("the GPUCommandEncoder was finished")?;
        let commands = encoder.encoder.into_inner().finish();
        gpu.work.submit_ms += elapsed_ms(started);
        Ok(Reply::Id(gpu.commands.insert((commands, encoder.window_image.get()))))
    });
}

/// Encoder, twelve numbers for the source and the target, and the size.
pub fn call_copy_texture(scope: &mut PinScope, args: Args, rv: ReturnValue) {
    answer(scope, rv, |scope, gpu| {
        let spec = numbers(scope, args.get(1));
        gpu.touch(spec[0]);
        gpu.touch(spec[6]);
        let (source, target) = (place(gpu, &spec[..6])?, place(gpu, &spec[6..12])?);
        let encoder = gpu.encoders.find(whole(scope, args.get(0)), "GPUCommandEncoder")?;
        let window_image = gpu.window_target(target.texture);
        encoder.encoder.borrow_mut().copy_texture_to_texture(source, target, extent(&spec[12..]));
        let mut writes = encoder.window_image.get();
        writes.include(window_image);
        encoder.window_image.set(writes);
        Ok(Reply::Nothing)
    });
}

/// Encoder, the source, then the buffer, its layout and the size.
pub fn call_copy_texture_to_buffer(scope: &mut PinScope, args: Args, rv: ReturnValue) {
    answer(scope, rv, |scope, gpu| {
        let spec = numbers(scope, args.get(1));
        gpu.touch(spec[0]);
        let source = place(gpu, &spec[..6])?;
        let buffer = gpu.buffers.find(spec[6] as i64, "GPUBuffer")?;
        let target = wgpu::TexelCopyBufferInfo { buffer, layout: layout(spec[7], spec[8], spec[9]) };
        encoder_of(gpu, whole(scope, args.get(0)), |encoder| encoder.copy_texture_to_buffer(source, target, extent(&spec[10..])))
    });
}

fn encoder_of(gpu: &WebGpu, id: i64, work: impl FnOnce(&mut wgpu::CommandEncoder)) -> super::Answer {
    work(&mut gpu.encoders.find(id, "GPUCommandEncoder")?.encoder.borrow_mut());
    Ok(Reply::Nothing)
}

pub fn call_copy_buffer(scope: &mut PinScope, args: Args, rv: ReturnValue) {
    answer(scope, rv, |scope, gpu| {
        let [from, from_offset, to, to_offset, size] = numbers(scope, args.get(1))[..] else { return Err("a copy".into()) };
        let source = gpu.buffers.find(from as i64, "GPUBuffer")?;
        let target = gpu.buffers.find(to as i64, "GPUBuffer")?;
        encoder_of(gpu, whole(scope, args.get(0)),
            |encoder| encoder.copy_buffer_to_buffer(source, from_offset as u64, target, to_offset as u64, size as u64))
    });
}

pub fn call_resolve_queries(scope: &mut PinScope, args: Args, rv: ReturnValue) {
    answer(scope, rv, |scope, gpu| {
        let [set, first, count, to, offset] = numbers(scope, args.get(1))[..] else { return Err("queries".into()) };
        let set = gpu.query_sets.find(set as i64, "GPUQuerySet")?;
        let target = gpu.buffers.find(to as i64, "GPUBuffer")?;
        let (first, count) = (first as u32, count as u32);
        encoder_of(gpu, whole(scope, args.get(0)), |encoder| encoder.resolve_query_set(set, first..first + count, target, offset as u64))
    });
}

// ---- Passes -------------------------------------------------------------------------------

/// Encoder; eight numbers for each colour: its view or -1, what it resolves to
/// or -1, whether it is cleared, whether it is kept, and the colour it is
/// cleared to; for the depth its view, whether it is cleared, kept, only read
/// and what it is cleared to; for times the query set and two places, or -1.
pub fn call_begin_pass(scope: &mut PinScope, args: Args, rv: ReturnValue) {
    answer(scope, rv, |scope, gpu| {
        let started = Instant::now();
        let id = whole(scope, args.get(0));
        let (mut colors, depth, times) = (numbers(scope, args.get(1)), numbers(scope, args.get(2)), numbers(scope, args.get(3)));
        let name = label(scope, args.get(4));
        // The picture of a canvas starts a frame empty, though its texture is
        // the one of the frame before.
        let mut window_image = Targets::default();
        for color in colors.chunks_exact_mut(8) {
            for (at, resolved) in [(0, false), (1, true)] {
                if color[at] < 0.0 { continue; }
                let view = gpu.views.find(color[at] as i64, "GPUTextureView")?;
                let canvas = gpu.current_canvas(view.canvas, view.view.texture());
                if canvas.is_some() && (resolved || color[3] != 0.0) {
                    window_image.include(gpu.window_target(view.view.texture()));
                }
                if canvas.is_some_and(|canvas| gpu.start_canvas(canvas)) && !resolved && color[2] == 0.0 {
                    color[2] = 1.0;
                    color[4..].fill(0.0);
                }
            }
        }
        let view = |id: f64| gpu.views.find(id as i64, "GPUTextureView").map(|view| &view.view);
        let mut attachments = Vec::with_capacity(colors.len() / 8);
        for color in colors.chunks_exact(8) {
            attachments.push(if color[0] < 0.0 { None } else {
                Some(wgpu::RenderPassColorAttachment {
                    view: view(color[0])?, depth_slice: None,
                    resolve_target: if color[1] < 0.0 { None } else { Some(view(color[1])?) },
                    ops: wgpu::Operations {
                        load: if color[2] == 0.0 { wgpu::LoadOp::Load } else {
                            wgpu::LoadOp::Clear(wgpu::Color { r: color[4], g: color[5], b: color[6], a: color[7] })
                        },
                        store: store(color[3]),
                    },
                })
            });
        }
        let depth_stencil_attachment = match depth[..] {
            [id, clear, kept, only_read, value] => Some(wgpu::RenderPassDepthStencilAttachment {
                view: view(id)?,
                depth_ops: (only_read == 0.0).then(|| wgpu::Operations {
                    load: if clear == 0.0 { wgpu::LoadOp::Load } else { wgpu::LoadOp::Clear(value as f32) }, store: store(kept),
                }),
                stencil_ops: None,
            }),
            _ => None,
        };
        let timestamp_writes = match times[..] {
            [set, begin, end] => Some(wgpu::RenderPassTimestampWrites {
                query_set: gpu.query_sets.find(set as i64, "GPUQuerySet")?,
                beginning_of_pass_write_index: (begin >= 0.0).then_some(begin as u32),
                end_of_pass_write_index: (end >= 0.0).then_some(end as u32),
            }),
            _ => None,
        };
        let encoder = gpu.encoders.find(id, "GPUCommandEncoder")?;
        let pass = encoder.encoder.borrow_mut().begin_render_pass(&wgpu::RenderPassDescriptor {
            label: name.as_deref(), color_attachments: &attachments, depth_stencil_attachment, timestamp_writes,
            occlusion_query_set: None, multiview_mask: None,
        }).forget_lifetime();
        let mut writes = encoder.window_image.get();
        writes.include(window_image);
        encoder.window_image.set(writes);
        gpu.work.passes += 1;
        gpu.work.pass_ms += elapsed_ms(started);
        Ok(Reply::Id(gpu.passes.insert(pass)))
    });
}

fn store(kept: f64) -> wgpu::StoreOp {
    if kept == 0.0 { wgpu::StoreOp::Discard } else { wgpu::StoreOp::Store }
}

pub fn call_end_pass(scope: &mut PinScope, args: Args, rv: ReturnValue) {
    answer(scope, rv, |scope, gpu| {
        let started = Instant::now();
        gpu.passes.take(whole(scope, args.get(0)));
        gpu.work.pass_ms += elapsed_ms(started);
        Ok(Reply::Nothing)
    });
}

/// The memory that the script writes the words of passes into.
pub fn call_stream(scope: &mut PinScope, _args: Args, mut rv: ReturnValue) {
    let shared = scope.get_slot::<super::Shared>().expect("WebGPU state").clone();
    let store = v8::ArrayBuffer::new_backing_store(scope, STREAM_BYTES).make_shared();
    let buffer = v8::ArrayBuffer::with_backing_store(scope, &store);
    shared.borrow_mut().stream = Some(store);
    rv.set(buffer.into());
}

/// Runs the first words of the stream in a pass.
pub fn call_replay(scope: &mut PinScope, args: Args, rv: ReturnValue) {
    answer(scope, rv, |scope, gpu| {
        let started = Instant::now();
        let (id, count) = (whole(scope, args.get(0)), whole(scope, args.get(1)) as usize);
        let stream = gpu.stream.clone().ok_or("no command stream")?;
        let data = stream.data().ok_or("no command stream")?.as_ptr() as *const u32;
        if count * 4 > stream.byte_length() {
            return Err("the command stream is shorter than said".into());
        }
        // SAFETY: V8 aligns the memory of its buffers to at least 8 bytes, the
        // count is within it, and no script runs while the words are read.
        let words = unsafe { std::slice::from_raw_parts(data, count) };
        let mut pass = gpu.passes.take(id).ok_or("the GPURenderPassEncoder has ended")?;
        let outcome = replay(gpu, &mut pass, words);
        // The number stays with the pass: it was the last to be let go of.
        gpu.passes.insert(pass);
        gpu.work.draws += outcome?;
        gpu.work.words += count as u32;
        gpu.work.replay_ms += elapsed_ms(started);
        Ok(Reply::Nothing)
    });
}

const REST: u32 = u32::MAX;

/// The first word of a command has its kind in the lowest byte, then a small
/// number and a count. `webgpu.js` writes them, so what does not fit here is
/// a fault of this binding and not of a script.
fn replay(gpu: &WebGpu, pass: &mut wgpu::RenderPass<'static>, words: &[u32]) -> Result<u32, String> {
    let (mut at, mut draws) = (0, 0);
    let slice = |buffer: &wgpu::Buffer, offset: u32, size: u32| {
        range(buffer, offset as u64, if size == REST { buffer.size().saturating_sub(offset as u64) } else { size as u64 })
    };
    while at < words.len() {
        let (kind, slot, count) = (words[at] & 255, words[at] >> 8 & 255, (words[at] >> 16) as usize);
        let rest = &words[at + 1..];
        at += 1 + match (kind, rest) {
            (1, [id, ..]) => {
                pass.set_pipeline(gpu.pipeline(*id as i64)?);
                1
            }
            (2, [id, offsets @ ..]) if offsets.len() >= count => {
                let group = if *id == REST { None } else { Some(gpu.groups.find(*id as i64, "GPUBindGroup")?) };
                pass.set_bind_group(slot, group, &offsets[..count]);
                1 + count
            }
            (3, [id, offset, size, ..]) => {
                let buffer = gpu.buffers.find(*id as i64, "GPUBuffer")?;
                pass.set_vertex_buffer(slot, buffer.slice(slice(buffer, *offset, *size)?));
                3
            }
            (4, [id, offset, size, ..]) => {
                let buffer = gpu.buffers.find(*id as i64, "GPUBuffer")?;
                let format = tables::at(tables::INDEX_FORMATS, slot as i64, "index format")?;
                pass.set_index_buffer(buffer.slice(slice(buffer, *offset, *size)?), format);
                3
            }
            (5, [vertices, instances, first, first_instance, ..]) => {
                pass.draw(*first..first.saturating_add(*vertices), *first_instance..first_instance.saturating_add(*instances));
                draws += 1;
                4
            }
            (6, [indices, instances, first, base, first_instance, ..]) => {
                pass.draw_indexed(*first..first.saturating_add(*indices), *base as i32,
                    *first_instance..first_instance.saturating_add(*instances));
                draws += 1;
                5
            }
            (7, [x, y, width, height, near, far, ..]) => {
                let real = f32::from_bits;
                pass.set_viewport(real(*x), real(*y), real(*width), real(*height), real(*near), real(*far));
                6
            }
            (8, [x, y, width, height, ..]) => {
                pass.set_scissor_rect(*x, *y, *width, *height);
                4
            }
            _ => return Err(format!("command {kind} at word {at} of the stream is broken")),
        };
    }
    Ok(draws)
}
