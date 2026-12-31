// SPDX-License-Identifier: Apache-2.0
//! Adapters, devices and what a device makes. The script side passes plain
//! numbers, texts and flat arrays, in the order that is read here.
use crate::gpu::elapsed_ms;
use super::{answer, label, numbers, real, tables, whole, Answer, Device, Event, Payload, Reply, Slab, Texture, View, WebGpu,
    LARGE, SMALL};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, OnceLock};
use std::time::Instant;
use v8::{FunctionCallbackArguments as Args, PinScope, ReturnValue};

// ---- Adapters and devices -----------------------------------------------------------

/// An adapter's number, or null without one. The first is the adapter that the
/// host opened. After it each is asked for anew, since a lost device may have
/// taken its adapter with it.
pub fn call_adapter(scope: &mut PinScope, _args: Args, rv: ReturnValue) {
    answer(scope, rv, |_, gpu| {
        let adapter = gpu.opened.take().or_else(|| {
            pollster::block_on(gpu.instance.request_adapter(&wgpu::RequestAdapterOptions {
                power_preference: gpu.power, force_fallback_adapter: false, compatible_surface: None, apply_limit_buckets: false,
            })).ok().filter(|adapter| gpu.software || adapter.get_info().device_type != wgpu::DeviceType::Cpu)
        });
        let Some(adapter) = adapter else { return Ok(Reply::Null) };
        Ok(Reply::Id(gpu.adapters.insert(adapter)))
    });
}

fn adapter(gpu: &WebGpu, id: i64) -> Result<&wgpu::Adapter, String> {
    u32::try_from(id).ok().and_then(|id| gpu.adapters.get(id)).ok_or_else(|| "no such GPUAdapter".to_string())
}

fn features(have: wgpu::Features) -> Reply {
    Reply::Texts(tables::FEATURES.iter().filter(|(_, feature)| have.contains(*feature)).map(|(name, _)| name.to_string()).collect())
}

/// Names and values, one after the other, as texts.
fn limits(limits: &wgpu::Limits) -> Reply {
    Reply::Texts(tables::limits(limits).into_iter().flat_map(|(name, value)| [name.to_string(), value.to_string()]).collect())
}

pub fn call_adapter_features(scope: &mut PinScope, args: Args, rv: ReturnValue) {
    answer(scope, rv, |scope, gpu| {
        let mut have = adapter(gpu, whole(scope, args.get(0)))?.features();
        have.set(wgpu::Features::TIMESTAMP_QUERY, have.contains(wgpu::Features::TIMESTAMP_QUERY) && gpu.counts_nanoseconds);
        Ok(features(have))
    });
}

pub fn call_adapter_limits(scope: &mut PinScope, args: Args, rv: ReturnValue) {
    answer(scope, rv, |scope, gpu| Ok(limits(&adapter(gpu, whole(scope, args.get(0)))?.limits())));
}

pub fn call_adapter_info(scope: &mut PinScope, args: Args, rv: ReturnValue) {
    answer(scope, rv, |scope, gpu| {
        let info = adapter(gpu, whole(scope, args.get(0)))?.get_info();
        let vendor = match info.vendor {
            0x106b => "apple",
            0x10de => "nvidia",
            0x1002 | 0x1022 => "amd",
            0x8086 => "intel",
            0x5143 => "qualcomm",
            _ if info.backend == wgpu::Backend::Metal => "apple",
            _ => "",
        };
        let software = info.device_type == wgpu::DeviceType::Cpu;
        Ok(Reply::Texts(vec![vendor.into(), info.name, format!("{:?}", info.backend), software.to_string()]))
    });
}

/// Opens a device: the adapter, the names of features, then names and values
/// of limits. A device has the default limits of WebGPU and what is asked for
/// above them.
pub fn call_device(scope: &mut PinScope, args: Args, rv: ReturnValue) {
    answer(scope, rv, |scope, gpu| {
        let id = whole(scope, args.get(0));
        let mut wanted = wgpu::Features::empty();
        for index in numbers(scope, args.get(1)) {
            wanted |= tables::at(tables::FEATURES, index as i64, "feature")?;
        }
        let mut limits = wgpu::Limits::default();
        let values = numbers(scope, args.get(3));
        let names = v8::Local::<v8::Array>::try_from(args.get(2)).map_err(|_| "limits by name")?;
        for (index, value) in values.iter().enumerate() {
            let name = names.get_index(scope, index as u32).map(|name| name.to_rust_string_lossy(scope)).unwrap_or_default();
            if !tables::set_limit(&mut limits, &name, *value) {
                return Err(format!("there is no limit {name}"));
            }
        }
        let adapter = adapter(gpu, id)?.clone();
        let name = label(scope, args.get(4));
        let (device, queue) = pollster::block_on(adapter.request_device(&wgpu::DeviceDescriptor {
            label: name.as_deref(), required_features: wanted, required_limits: limits, ..Default::default()
        })).map_err(|error| error.to_string())?;
        let id = gpu.devices.len() as u32;
        let lost = Arc::new(AtomicBool::new(false));
        let (heard, inbox) = (lost.clone(), gpu.inbox.clone());
        device.set_device_lost_callback(move |reason, message| {
            if !heard.swap(true, Ordering::AcqRel) {
                let reason = if reason == wgpu::DeviceLostReason::Destroyed { "destroyed" } else { "unknown" };
                inbox.push(Event::Lost { device: id, reason, message });
            }
        });
        let (gone, inbox) = (lost.clone(), gpu.inbox.clone());
        device.on_uncaptured_error(Arc::new(move |error| {
            // wgpu says that what a lost device makes is invalid. A page hears of the loss alone.
            if !gone.load(Ordering::Acquire) {
                let (kind, message) = words(error);
                inbox.push(Event::Uncaptured { device: id, kind, message });
            }
        }));
        gpu.devices.push(Device { adapter: Some(adapter), device, queue, scopes: Vec::new(), lost });
        Ok(Reply::Id(id))
    });
}

pub fn call_device_features(scope: &mut PinScope, args: Args, rv: ReturnValue) {
    answer(scope, rv, |scope, gpu| Ok(features(gpu.device(whole(scope, args.get(0)))?.device.features())));
}

pub fn call_device_limits(scope: &mut PinScope, args: Args, rv: ReturnValue) {
    answer(scope, rv, |scope, gpu| Ok(limits(&gpu.device(whole(scope, args.get(0)))?.device.limits())));
}

pub fn call_destroy_device(scope: &mut PinScope, args: Args, rv: ReturnValue) {
    answer(scope, rv, |scope, gpu| {
        let entry = gpu.device(whole(scope, args.get(0)))?;
        entry.device.destroy();
        // Notify the script now. The last nonblocking poll happens during retirement.
        if let Some(inbox) = (!entry.lost.swap(true, Ordering::AcqRel)).then_some(&gpu.inbox) {
            let device = whole(scope, args.get(0)) as u32;
            inbox.push(Event::Lost { device, reason: "destroyed", message: "Device was destroyed.".into() });
        }
        Ok(Reply::Nothing)
    });
}

/// An error's kind as a script tells it apart, and its words.
pub fn words(error: wgpu::Error) -> (&'static str, String) {
    match error {
        wgpu::Error::OutOfMemory { source } => ("out-of-memory", source.to_string()),
        wgpu::Error::Validation { description, .. } => ("validation", description),
        wgpu::Error::Internal { description, .. } => ("internal", description),
    }
}

pub fn call_push_scope(scope: &mut PinScope, args: Args, rv: ReturnValue) {
    answer(scope, rv, |scope, gpu| {
        let filter = tables::at(tables::ERROR_FILTERS, whole(scope, args.get(1)), "error filter")?;
        gpu.device(whole(scope, args.get(0)))?;
        let entry = &mut gpu.devices[whole(scope, args.get(0)) as usize];
        // Lost devices share one, and wgpu ends the program where scopes of two owners mix.
        let guard = (!entry.is_lost()).then(|| entry.device.push_error_scope(filter));
        entry.scopes.push(Scope { guard, kind: tables::ERROR_FILTERS[whole(scope, args.get(1)) as usize].0, building: Vec::new() });
        Ok(Reply::Nothing)
    });
}

/// Null where a scope caught nothing, its error as a kind and words, or
/// nothing at all where no scope was open.
pub fn call_pop_scope(scope: &mut PinScope, args: Args, rv: ReturnValue) {
    answer(scope, rv, |scope, gpu| {
        gpu.device(whole(scope, args.get(0)))?;
        let device = whole(scope, args.get(0));
        let Some(Scope { guard, kind, building }) = gpu.devices[device as usize].scopes.pop() else { return Ok(Reply::Nothing) };
        let Some(guard) = guard else { return Ok(Reply::Null) };
        let mut caught = pollster::block_on(guard.pop()).map(words);
        for (error, message) in building.iter().filter_map(|building| building.wait().1.clone()) {
            if error == kind && caught.is_none() {
                caught = Some((error, message));
            } else if error != kind {
                gpu.inbox.push(Event::Uncaptured { device: device as u32, kind: error, message });
            }
        }
        Ok(caught.map_or(Reply::Null, |(kind, message)| Reply::Texts(vec![kind.into(), gpu.explain(message)])))
    });
}

// ---- Buffers ----------------------------------------------------------------------------

pub fn call_buffer(scope: &mut PinScope, args: Args, rv: ReturnValue) {
    answer(scope, rv, |scope, gpu| {
        let name = label(scope, args.get(3));
        let usage = tables::buffer_usage(whole(scope, args.get(2)) as u32)?;
        let size = real(scope, args.get(1)) as u64;
        let owner = whole(scope, args.get(0));
        let buffer = gpu.device(owner)?.device
            .create_buffer(&wgpu::BufferDescriptor { label: name.as_deref(), size, usage, mapped_at_creation: false });
        Ok(Reply::Id(gpu.buffers.insert_for(owner as u32, buffer)))
    });
}

pub fn call_destroy_buffer(scope: &mut PinScope, args: Args, rv: ReturnValue) {
    answer(scope, rv, |scope, gpu| {
        let id = whole(scope, args.get(0));
        if !gpu.buffers.retired(id) {
            gpu.buffers.find(id, "GPUBuffer")?.destroy();
        }
        Ok(Reply::Nothing)
    });
}

/// Maps a range of a buffer for reading; the ticket settles once the GPU is
/// done with it.
pub fn call_map_buffer(scope: &mut PinScope, args: Args, rv: ReturnValue) {
    answer(scope, rv, |scope, gpu| {
        let (offset, size) = (real(scope, args.get(1)) as u64, real(scope, args.get(2)) as u64);
        let ticket = whole(scope, args.get(3)) as u32;
        let buffer = gpu.buffers.find(whole(scope, args.get(0)), "GPUBuffer")?;
        let slice = buffer.slice(range(buffer, offset, size)?);
        let inbox = gpu.inbox.clone();
        slice.map_async(wgpu::MapMode::Read, move |result| {
            inbox.settle(ticket, result.map(|()| Payload::Nothing)
                .map_err(|_| "the buffer could not be mapped: it was unmapped, destroyed or lost first, or was not made with MAP_READ".into()));
        });
        Ok(Reply::Nothing)
    });
}

/// A copy of what is mapped. Reading only, so nothing has to go back.
pub fn call_mapped_range(scope: &mut PinScope, args: Args, rv: ReturnValue) {
    answer(scope, rv, |scope, gpu| {
        let (offset, size) = (real(scope, args.get(1)) as u64, real(scope, args.get(2)) as u64);
        let buffer = gpu.buffers.find(whole(scope, args.get(0)), "GPUBuffer")?;
        let view = buffer.slice(range(buffer, offset, size)?).get_mapped_range().map_err(|error| error.to_string())?;
        Ok(Reply::Bytes(view.to_vec()))
    });
}

pub fn call_unmap_buffer(scope: &mut PinScope, args: Args, rv: ReturnValue) {
    answer(scope, rv, |scope, gpu| {
        let id = whole(scope, args.get(0));
        if !gpu.buffers.retired(id) {
            gpu.buffers.find(id, "GPUBuffer")?.unmap();
        }
        Ok(Reply::Nothing)
    });
}

/// wgpu ends the program at a slice beyond a buffer, so none is made.
pub fn range(buffer: &wgpu::Buffer, offset: u64, size: u64) -> Result<std::ops::Range<u64>, String> {
    match offset.checked_add(size) {
        Some(end) if end <= buffer.size() => Ok(offset..end),
        _ => Err(format!("{size} bytes from {offset} are not within a buffer of {}", buffer.size())),
    }
}

// ---- Textures, views and samplers ---------------------------------------------------------

pub fn call_texture(scope: &mut PinScope, args: Args, rv: ReturnValue) {
    answer(scope, rv, |scope, gpu| {
        let name = label(scope, args.get(2));
        let spec = numbers(scope, args.get(1));
        let [width, height, layers, levels, samples, dimension, format, usage] = spec[..8] else { return Err("texture".into()) };
        let formats: Result<Vec<_>, _> = spec[8..].iter().map(|index| tables::at(tables::FORMATS, *index as i64, "format")).collect();
        let device = whole(scope, args.get(0));
        let texture = gpu.device(device)?.device.create_texture(&wgpu::TextureDescriptor {
            label: name.as_deref(),
            size: wgpu::Extent3d { width: width as u32, height: height as u32, depth_or_array_layers: layers as u32 },
            mip_level_count: levels as u32, sample_count: samples as u32,
            dimension: tables::at(tables::DIMENSIONS, dimension as i64, "texture dimension")?,
            format: tables::at(tables::FORMATS, format as i64, "format")?, usage: tables::texture_usage(usage as u32)?,
            view_formats: &formats?, texture_binding_view_dimension: None,
        });
        Ok(Reply::Id(gpu.textures.insert(Texture { device: device as u32, texture, canvas: None })))
    });
}

pub fn call_destroy_texture(scope: &mut PinScope, args: Args, rv: ReturnValue) {
    answer(scope, rv, |scope, gpu| {
        let id = whole(scope, args.get(0));
        if gpu.textures.retired(id) {
            return Ok(Reply::Nothing);
        }
        let texture = gpu.textures.find(id, "GPUTexture")?;
        texture.texture.destroy();
        // The next frame of a canvas then needs another.
        if let Some(canvas) = gpu.current_canvas(texture.canvas, &texture.texture) {
            gpu.canvases[canvas as usize].shown = None;
            gpu.window_image.remove(canvas as usize);
        }
        Ok(Reply::Nothing)
    });
}

pub fn call_view(scope: &mut PinScope, args: Args, rv: ReturnValue) {
    answer(scope, rv, |scope, gpu| {
        let name = label(scope, args.get(2));
        let spec = numbers(scope, args.get(1));
        let [format, dimension, aspect, level, levels, layer, layers] = spec[..] else { return Err("texture view".into()) };
        let count = |value: f64| (value >= 0.0).then_some(value as u32);
        let source = gpu.textures.find(whole(scope, args.get(0)), "GPUTexture")?;
        let view = source.texture.create_view(&wgpu::TextureViewDescriptor {
            label: name.as_deref(),
            format: if format < 0.0 { None } else { Some(tables::at(tables::FORMATS, format as i64, "format")?) },
            dimension: if dimension < 0.0 { None } else { Some(tables::at(tables::VIEW_DIMENSIONS, dimension as i64, "view dimension")?) },
            aspect: tables::at(tables::ASPECTS, aspect as i64, "aspect")?,
            base_mip_level: level as u32, mip_level_count: count(levels), base_array_layer: layer as u32, array_layer_count: count(layers),
            ..Default::default()
        });
        let (device, canvas) = (source.device, source.canvas);
        scope.adjust_amount_of_external_allocated_memory(SMALL);
        Ok(Reply::Id(gpu.views.insert(View { device, view, canvas })))
    });
}

pub fn call_sampler(scope: &mut PinScope, args: Args, rv: ReturnValue) {
    answer(scope, rv, |scope, gpu| {
        let name = label(scope, args.get(2));
        let spec = numbers(scope, args.get(1));
        let [u, v, w, mag, min, mipmap, compare, anisotropy, low, high] = spec[..] else { return Err("sampler".into()) };
        let address = |index: f64| tables::at(tables::ADDRESS_MODES, index as i64, "address mode");
        let filter = |index: f64| tables::at(tables::FILTERS, index as i64, "filter");
        let owner = whole(scope, args.get(0));
        let sampler = gpu.device(owner)?.device.create_sampler(&wgpu::SamplerDescriptor {
            label: name.as_deref(), address_mode_u: address(u)?, address_mode_v: address(v)?, address_mode_w: address(w)?,
            mag_filter: filter(mag)?, min_filter: filter(min)?,
            mipmap_filter: if filter(mipmap)? == wgpu::FilterMode::Linear { wgpu::MipmapFilterMode::Linear } else { wgpu::MipmapFilterMode::Nearest },
            lod_min_clamp: low as f32, lod_max_clamp: high as f32,
            compare: if compare < 0.0 { None } else { Some(tables::at(tables::COMPARES, compare as i64, "comparison")?) },
            anisotropy_clamp: anisotropy as u16, border_color: None,
        });
        scope.adjust_amount_of_external_allocated_memory(SMALL);
        Ok(Reply::Id(gpu.samplers.insert_for(owner as u32, sampler)))
    });
}

pub fn call_query_set(scope: &mut PinScope, args: Args, rv: ReturnValue) {
    answer(scope, rv, |scope, gpu| {
        let name = label(scope, args.get(2));
        let count = whole(scope, args.get(1)) as u32;
        let owner = whole(scope, args.get(0));
        let set = gpu.device(owner)?.device
            .create_query_set(&wgpu::QuerySetDescriptor { label: name.as_deref(), ty: wgpu::QueryType::Timestamp, count });
        Ok(Reply::Id(gpu.query_sets.insert_for(owner as u32, set)))
    });
}

/// wgpu has no call to destroy a query set: it goes with its last user.
pub fn call_destroy_query_set(scope: &mut PinScope, args: Args, rv: ReturnValue) {
    answer(scope, rv, |scope, gpu| {
        gpu.query_sets.take(whole(scope, args.get(0)));
        Ok(Reply::Nothing)
    });
}

// ---- Bindings -------------------------------------------------------------------------------

/// Six numbers for each entry: its binding, its stages, what it is and three
/// that go with that.
pub fn call_group_layout(scope: &mut PinScope, args: Args, rv: ReturnValue) {
    answer(scope, rv, |scope, gpu| {
        let name = label(scope, args.get(2));
        let mut entries = Vec::new();
        for entry in numbers(scope, args.get(1)).chunks_exact(6) {
            let ty = match entry[2] as i64 {
                0 => wgpu::BindingType::Buffer {
                    ty: tables::at(tables::BUFFER_TYPES, entry[3] as i64, "buffer type")?,
                    has_dynamic_offset: entry[4] != 0.0, min_binding_size: wgpu::BufferSize::new(entry[5] as u64),
                },
                1 => wgpu::BindingType::Sampler(tables::at(tables::SAMPLER_TYPES, entry[3] as i64, "sampler type")?),
                _ => {
                    let multisampled = entry[5] != 0.0;
                    let sample_type = tables::at(tables::SAMPLE_TYPES, entry[3] as i64, "sample type")?;
                    wgpu::BindingType::Texture {
                        sample_type, multisampled,
                        view_dimension: tables::at(tables::VIEW_DIMENSIONS, entry[4] as i64, "view dimension")?,
                    }
                }
            };
            entries.push(wgpu::BindGroupLayoutEntry {
                binding: entry[0] as u32, visibility: tables::stages(entry[1] as u32)?, ty, count: None,
            });
        }
        let owner = whole(scope, args.get(0));
        let layout = gpu.device(owner)?.device
            .create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor { label: name.as_deref(), entries: &entries });
        scope.adjust_amount_of_external_allocated_memory(SMALL);
        Ok(Reply::Id(gpu.group_layouts.insert_for(owner as u32, layout)))
    });
}

pub fn call_pipeline_layout(scope: &mut PinScope, args: Args, rv: ReturnValue) {
    answer(scope, rv, |scope, gpu| {
        let name = label(scope, args.get(2));
        let mut layouts = Vec::new();
        for id in numbers(scope, args.get(1)) {
            layouts.push(if id < 0.0 { None } else { Some(gpu.group_layouts.find(id as i64, "GPUBindGroupLayout")?) });
        }
        let owner = whole(scope, args.get(0));
        let layout = gpu.device(owner)?.device
            .create_pipeline_layout(&wgpu::PipelineLayoutDescriptor { label: name.as_deref(), bind_group_layouts: &layouts, immediate_size: 0 });
        scope.adjust_amount_of_external_allocated_memory(SMALL);
        Ok(Reply::Id(gpu.pipeline_layouts.insert_for(owner as u32, layout)))
    });
}

/// Five numbers for each entry: its binding, what it is, that object, and the
/// offset and size of a buffer.
pub fn call_group(scope: &mut PinScope, args: Args, rv: ReturnValue) {
    answer(scope, rv, |scope, gpu| {
        let name = label(scope, args.get(3));
        let specs = numbers(scope, args.get(2));
        for entry in specs.chunks_exact(5).filter(|entry| entry[1] == 2.0) {
            let view = gpu.views.find(entry[2] as i64, "GPUTextureView")?;
            if let Some(canvas) = gpu.current_canvas(view.canvas, view.view.texture()) {
                gpu.clear_canvas(canvas);
            }
        }
        let mut entries = Vec::new();
        for entry in specs.chunks_exact(5) {
            let id = entry[2] as i64;
            let resource = match entry[1] as i64 {
                0 => {
                    let buffer = gpu.buffers.find(id, "GPUBuffer")?;
                    wgpu::BindingResource::Buffer(wgpu::BufferBinding {
                        buffer, offset: entry[3] as u64, size: if entry[4] < 0.0 { None } else { wgpu::BufferSize::new(entry[4] as u64) },
                    })
                }
                1 => wgpu::BindingResource::Sampler(gpu.samplers.find(id, "GPUSampler")?),
                _ => wgpu::BindingResource::TextureView(&gpu.views.find(id, "GPUTextureView")?.view),
            };
            entries.push(wgpu::BindGroupEntry { binding: entry[0] as u32, resource });
        }
        let layout = gpu.group_layouts.find(whole(scope, args.get(1)), "GPUBindGroupLayout")?;
        let owner = whole(scope, args.get(0));
        let group = gpu.device(owner)?.device
            .create_bind_group(&wgpu::BindGroupDescriptor { label: name.as_deref(), layout, entries: &entries });
        scope.adjust_amount_of_external_allocated_memory(SMALL);
        Ok(Reply::Id(gpu.groups.insert_for(owner as u32, group)))
    });
}

// ---- Shaders and pipelines --------------------------------------------------------------------

pub fn call_module(scope: &mut PinScope, args: Args, rv: ReturnValue) {
    answer(scope, rv, |scope, gpu| {
        let name = label(scope, args.get(2));
        let code = args.get(1).to_rust_string_lossy(scope);
        let owner = whole(scope, args.get(0));
        let module = gpu.device(owner)?.device
            .create_shader_module(wgpu::ShaderModuleDescriptor { label: name.as_deref(), source: wgpu::ShaderSource::Wgsl(code.into()) });
        scope.adjust_amount_of_external_allocated_memory(LARGE);
        let info = pollster::block_on(module.get_compilation_info());
        if let Some(error) = info.messages.iter().find(|message| message.message_type == wgpu::CompilationMessageType::Error) {
            let line = error.location.map_or(String::new(), |place| format!("line {}: ", place.line_number));
            gpu.shader_error = format!("{line}{}", error.message.trim());
        }
        Ok(Reply::Id(gpu.modules.insert_for(owner as u32, module)))
    });
}

/// Six words for each message: its kind, line, column, offset, length and text.
pub fn call_module_messages(scope: &mut PinScope, args: Args, rv: ReturnValue) {
    answer(scope, rv, |scope, gpu| {
        let module = gpu.modules.get(whole(scope, args.get(0)) as u32).ok_or("the shader module is gone")?;
        let info = pollster::block_on(module.get_compilation_info());
        Ok(Reply::Texts(info.messages.iter().flat_map(|message| {
            let kind = match message.message_type {
                wgpu::CompilationMessageType::Error => "error",
                wgpu::CompilationMessageType::Warning => "warning",
                wgpu::CompilationMessageType::Info => "info",
            };
            let place = message.location.map_or([0; 4], |place| [place.line_number, place.line_position, place.offset, place.length]);
            [kind.to_string()].into_iter().chain(place.map(|number| number.to_string())).chain([message.message.clone()])
        }).collect()))
    });
}

impl WebGpu {
    /// wgpu says of a wrong shader only that it is wrong.
    pub fn explain(&self, message: String) -> String {
        message.replace("Concrete error is available via `get_compilation_info`", &self.shader_error)
    }
}

struct Buffers {
    stride: u64,
    step: wgpu::VertexStepMode,
    attributes: Vec<wgpu::VertexAttribute>,
}

/// A pipeline to build, on this thread or beside the frames.
struct Spec {
    label: Option<String>,
    layout: Option<wgpu::PipelineLayout>,
    vertex: (wgpu::ShaderModule, Option<String>),
    buffers: Vec<Option<Buffers>>,
    primitive: wgpu::PrimitiveState,
    depth: Option<wgpu::DepthStencilState>,
    multisample: wgpu::MultisampleState,
    fragment: Option<(wgpu::ShaderModule, Option<String>, Vec<Option<wgpu::ColorTargetState>>)>,
}

impl Spec {
    /// The values are those of `pipelineSpec` in webgpu.js.
    fn read(scope: &mut PinScope, gpu: &WebGpu, value: v8::Local<v8::Value>) -> Result<Self, String> {
        let values = v8::Local::<v8::Array>::try_from(value).map_err(|_| "a pipeline")?;
        let item = |index: u32| values.get_index(scope, index).unwrap();
        let [layout, module, entry, buffers, primitive, depth, multisample, fragment, fragment_entry, targets, name] =
            [item(0), item(1), item(2), item(3), item(4), item(5), item(6), item(7), item(8), item(9), item(10)];
        let modules = |id: i64, modules: &Slab<wgpu::ShaderModule, u32>| modules.find(id, "GPUShaderModule").cloned();
        let layout = match whole(scope, layout) {
            id if id < 0 => None,
            id => Some(gpu.pipeline_layouts.find(id, "GPUPipelineLayout")?.clone()),
        };
        let vertex = (modules(whole(scope, module), &gpu.modules)?, label(scope, entry));
        // A stride of -1 is an empty slot; else the stride, the step mode, the
        // count of attributes and three numbers for each.
        let flat = numbers(scope, buffers);
        let (mut at, mut buffers) = (0, Vec::new());
        while at < flat.len() {
            if flat[at] < 0.0 {
                buffers.push(None);
                at += 1;
                continue;
            }
            let count = flat[at + 2] as usize;
            let mut attributes = Vec::with_capacity(count);
            for attribute in flat[at + 3..at + 3 + count * 3].chunks_exact(3) {
                attributes.push(wgpu::VertexAttribute {
                    format: tables::at(tables::VERTEX_FORMATS, attribute[0] as i64, "vertex format")?,
                    offset: attribute[1] as u64, shader_location: attribute[2] as u32,
                });
            }
            buffers.push(Some(Buffers {
                stride: flat[at] as u64, step: tables::at(tables::STEP_MODES, flat[at + 1] as i64, "step mode")?, attributes,
            }));
            at += 3 + count * 3;
        }
        let [topology, strip, front, cull, unclipped] = numbers(scope, primitive)[..] else { return Err("a primitive state".into()) };
        let primitive = wgpu::PrimitiveState {
            topology: tables::at(tables::TOPOLOGIES, topology as i64, "topology")?,
            strip_index_format: if strip < 0.0 { None } else { Some(tables::at(tables::INDEX_FORMATS, strip as i64, "index format")?) },
            front_face: tables::at(tables::FRONT_FACES, front as i64, "front face")?,
            cull_mode: tables::at(tables::CULL_MODES, cull as i64, "cull mode")?,
            unclipped_depth: unclipped != 0.0, ..Default::default()
        };
        let depth = match numbers(scope, depth)[..] {
            [] => None,
            [format, write, compare, constant, slope, clamp] => Some(wgpu::DepthStencilState {
                format: tables::at(tables::FORMATS, format as i64, "format")?,
                depth_write_enabled: (write >= 0.0).then_some(write != 0.0),
                depth_compare: if compare < 0.0 { None } else { Some(tables::at(tables::COMPARES, compare as i64, "comparison")?) },
                stencil: wgpu::StencilState::default(),
                bias: wgpu::DepthBiasState { constant: constant as i32, slope_scale: slope as f32, clamp: clamp as f32 },
            }),
            _ => return Err("a depth state".into()),
        };
        let [count, mask, coverage] = numbers(scope, multisample)[..] else { return Err("a multisample state".into()) };
        let multisample = wgpu::MultisampleState { count: count as u32, mask: mask as u64, alpha_to_coverage_enabled: coverage != 0.0 };
        let fragment = match whole(scope, fragment) {
            id if id < 0 => None,
            id => {
                let mut states = Vec::new();
                // A format of -1 is an empty slot; else the format, the write
                // mask and the blending: its colour and alpha, or -1.
                for target in numbers(scope, targets).chunks_exact(8) {
                    if target[0] < 0.0 {
                        states.push(None);
                        continue;
                    }
                    let part = |at: usize| -> Result<wgpu::BlendComponent, String> {
                        Ok(wgpu::BlendComponent {
                            operation: tables::at(tables::BLEND_OPERATIONS, target[at] as i64, "blend operation")?,
                            src_factor: tables::at(tables::BLEND_FACTORS, target[at + 1] as i64, "blend factor")?,
                            dst_factor: tables::at(tables::BLEND_FACTORS, target[at + 2] as i64, "blend factor")?,
                        })
                    };
                    states.push(Some(wgpu::ColorTargetState {
                        format: tables::at(tables::FORMATS, target[0] as i64, "format")?,
                        blend: if target[2] < 0.0 { None } else { Some(wgpu::BlendState { color: part(2)?, alpha: part(5)? }) },
                        write_mask: wgpu::ColorWrites::from_bits(target[1] as u32).ok_or("a color write mask")?,
                    }));
                }
                Some((modules(id, &gpu.modules)?, label(scope, fragment_entry), states))
            }
        };
        Ok(Self { label: label(scope, name), layout, vertex, buffers, primitive, depth, multisample, fragment })
    }

    fn build(&self, device: &wgpu::Device) -> wgpu::RenderPipeline {
        let buffers: Vec<_> = self.buffers.iter().map(|buffer| buffer.as_ref().map(|buffer| wgpu::VertexBufferLayout {
            array_stride: buffer.stride, step_mode: buffer.step, attributes: &buffer.attributes,
        })).collect();
        device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: self.label.as_deref(), layout: self.layout.as_ref(),
            vertex: wgpu::VertexState {
                module: &self.vertex.0, entry_point: self.vertex.1.as_deref(), compilation_options: Default::default(), buffers: &buffers,
            },
            primitive: self.primitive, depth_stencil: self.depth.clone(), multisample: self.multisample,
            fragment: self.fragment.as_ref().map(|(module, entry, targets)| wgpu::FragmentState {
                module, entry_point: entry.as_deref(), compilation_options: Default::default(), targets,
            }),
            multiview_mask: None, cache: None,
        })
    }
}

/// The error of a pipeline, by its kind and in words.
type Wrong = Option<(&'static str, String)>;

/// A pipeline that a thread builds.
#[derive(Default)]
pub struct Building {
    done: OnceLock<(wgpu::RenderPipeline, Wrong)>,
}

impl Building {
    fn wait(&self) -> &(wgpu::RenderPipeline, Wrong) {
        self.done.wait()
    }
}

pub enum Pipeline {
    Built(wgpu::RenderPipeline),
    Building(Arc<Building>),
}

/// An error scope that a script opened, and the pipelines that build for it.
pub struct Scope {
    /// None on a lost device, which has no errors.
    guard: Option<wgpu::ErrorScopeGuard>,
    kind: &'static str,
    building: Vec<Arc<Building>>,
}

impl Scope {
    pub fn close(&mut self) {
        self.guard = None;
        // popErrorScope on a lost device still sees an empty scope. Do not
        // let a wrapper that never pops hold the worker's finished pipeline.
        self.building.clear();
    }
}

impl WebGpu {
    /// The pipeline of a number, once its thread is done with it.
    pub fn pipeline(&self, id: i64) -> Result<&wgpu::RenderPipeline, String> {
        Ok(match self.pipelines.find(id, "GPURenderPipeline")? {
            Pipeline::Built(pipeline) => pipeline,
            Pipeline::Building(building) => match building.done.get() {
                Some((pipeline, _)) => pipeline,
                None => {
                    let started = Instant::now();
                    let (pipeline, _) = building.wait();
                    self.pipeline_wait_ms.set(self.pipeline_wait_ms.get() + elapsed_ms(started));
                    pipeline
                }
            },
        })
    }
}

/// Builds a pipeline on a thread. Answers with its number, which waits for
/// the thread where it is used, or later with a ticket.
pub fn call_pipeline(scope: &mut PinScope, args: Args, rv: ReturnValue) {
    answer(scope, rv, |scope, gpu| -> Answer {
        let spec = Spec::read(scope, gpu, args.get(1))?;
        let id = whole(scope, args.get(0));
        let (device, lost) = (gpu.device(id)?.device.clone(), gpu.device(id)?.lost.clone());
        let (ticket, inbox) = (whole(scope, args.get(2)), gpu.inbox.clone());
        let build = move || {
            // Scopes belong to the thread that opened them.
            let scopes = [wgpu::ErrorFilter::Validation, wgpu::ErrorFilter::Internal, wgpu::ErrorFilter::OutOfMemory]
                .map(|filter| device.push_error_scope(filter));
            let pipeline = spec.build(&device);
            // Every scope is closed before the thread takes other work.
            let errors: Vec<_> = scopes.into_iter().rev().filter_map(|scope| pollster::block_on(scope.pop())).map(words).collect();
            (pipeline, errors.into_iter().next())
        };
        if ticket >= 0 {
            gpu.jobs.run(move || inbox.settle(ticket as u32, match build() {
                (pipeline, None) => Ok(Payload::Pipeline { device: id as u32, pipeline }),
                (_, Some((kind, message))) => Err(format!("{kind}\n{message}")),
            }));
            return Ok(Reply::Nothing);
        }
        // Async jobs are charged only when a successful result gets a slot.
        scope.adjust_amount_of_external_allocated_memory(LARGE);
        let building = Arc::new(Building::default());
        // What can be wrong with a pipeline is hardly ever anything else.
        let scope = gpu.devices[id as usize].scopes.iter_mut().rev().find(|scope| scope.kind == "validation");
        let scoped = scope.map(|scope| scope.building.push(building.clone())).is_some();
        let made = building.clone();
        gpu.jobs.run(move || {
            let (pipeline, wrong) = build();
            if let (false, Some((kind, message))) = (scoped || lost.load(Ordering::Acquire), &wrong) {
                inbox.push(Event::Uncaptured { device: id as u32, kind, message: message.clone() });
            }
            let _ = made.done.set((pipeline, wrong));
        });
        gpu.pipelines_built += 1;
        Ok(Reply::Id(gpu.pipelines.insert_for(id as u32, Pipeline::Building(building))))
    });
}

pub fn call_pipeline_group_layout(scope: &mut PinScope, args: Args, rv: ReturnValue) {
    answer(scope, rv, |scope, gpu| {
        let index = whole(scope, args.get(1)) as u32;
        let pipeline = whole(scope, args.get(0));
        let owner = gpu.pipelines.owner(pipeline).ok_or("the GPURenderPipeline was let go of")?;
        let layout = gpu.pipeline(pipeline)?.get_bind_group_layout(index);
        scope.adjust_amount_of_external_allocated_memory(SMALL);
        Ok(Reply::Id(gpu.group_layouts.insert_for(owner, layout)))
    });
}
