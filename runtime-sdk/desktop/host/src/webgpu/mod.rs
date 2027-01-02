// SPDX-License-Identifier: Apache-2.0
//! WebGPU for a scene that brings the browser renderer of World3D, in place of
//! the host's own renderer. A scene asks for it with `"renderer": "webgpu"` in
//! desktop-scene.json, a run with `--renderer webgpu`.
//!
//! The script side (`webgpu.js`) has the classes of WebGPU, checks what a
//! script gives them and keeps each native object as a number. What a render
//! pass records crosses in one block of words, not call by call. `page.js`
//! has the parts of a page that the renderer and the game's input need.
//! Only what the engine uses is here; anything else says that it is missing.
mod asset_range;
mod canvas;
mod encode;
mod jobs;
#[cfg(egret_live_rays)]
mod live_rays;
mod resources;
mod run;
mod tables;
mod window;
mod worker;

pub use run::run_headless;
pub use window::run_window;

use crate::gpu;
use crate::js;
use std::cell::{Cell, RefCell};
use std::rc::Rc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Instant;

const WEBGPU: &str = include_str!("webgpu.js");
const PAGE: &str = include_str!("page.js");

/// On loss, drop the native reference immediately but reserve its number until the
/// script wrapper is collected. Its eventual finalizer must never touch a newer object.
enum Slot<T, Owner> {
    Live(T, Owner),
    Retired,
    Free,
}

/// Native objects by number. A number is given again only after its object was
/// let go of, which is once no script holds the object that carries it.
pub struct Slab<T, Owner = ()> {
    items: Vec<Slot<T, Owner>>,
    free: Vec<u32>,
    live: usize,
}

impl<T> Slab<T> {
    fn insert(&mut self, item: T) -> u32 {
        self.insert_for((), item)
    }
    fn retire_where(&mut self, matches: impl Fn(&T) -> bool) -> usize {
        self.retire_matching(|item, _| matches(item))
    }
}

// Only device-owned resources need an extra word per live slot. The plain
// slabs (including passes and commands) still have a zero-sized owner.
impl<T> Slab<T, u32> {
    fn retire_device(&mut self, device: u32) -> usize {
        self.retire_matching(|_, owner| *owner == device)
    }
    fn owner(&self, id: i64) -> Option<u32> {
        match self.items.get(usize::try_from(id).ok()?)? {
            Slot::Live(_, device) => Some(*device),
            _ => None,
        }
    }
    // A job can outlive the script's device. Never publish a new live slot
    // for a pipeline that completed after its owner's loss.
    fn complete(&mut self, device: u32, lost: bool, item: T) -> Option<u32> {
        (!lost).then(|| self.insert_for(device, item))
    }
}

impl<T, Owner> Slab<T, Owner> {
    fn new() -> Self {
        Self { items: Vec::new(), free: Vec::new(), live: 0 }
    }
    fn insert_for(&mut self, owner: Owner, item: T) -> u32 {
        self.live += 1;
        match self.free.pop() {
            Some(id) => {
                self.items[id as usize] = Slot::Live(item, owner);
                id
            }
            None => {
                self.items.push(Slot::Live(item, owner));
                (self.items.len() - 1) as u32
            }
        }
    }
    fn get(&self, id: u32) -> Option<&T> {
        match self.items.get(id as usize)? {
            Slot::Live(item, _) => Some(item),
            _ => None,
        }
    }
    fn retired(&self, id: i64) -> bool {
        matches!(usize::try_from(id).ok().and_then(|index| self.items.get(index)), Some(Slot::Retired))
    }
    fn retire_matching(&mut self, matches: impl Fn(&T, &Owner) -> bool) -> usize {
        let before = self.live;
        for slot in &mut self.items {
            if let Slot::Live(item, owner) = slot {
                if matches(item, owner) {
                    *slot = Slot::Retired;
                    self.live -= 1;
                }
            }
        }
        before - self.live
    }
    fn find(&self, id: i64, what: &str) -> Result<&T, String> {
        u32::try_from(id).ok().and_then(|id| self.get(id)).ok_or_else(|| format!("the {what} was let go of"))
    }
    fn take(&mut self, id: i64) -> Option<T> {
        let id = u32::try_from(id).ok()?;
        let slot = self.items.get_mut(id as usize)?;
        let old = std::mem::replace(slot, Slot::Free);
        match old {
            Slot::Free => None,
            Slot::Retired => {
                self.free.push(id);
                None
            }
            Slot::Live(item, _) => {
                self.free.push(id);
                self.live -= 1;
                Some(item)
            }
        }
    }
}

/// What a script waits for, and what it is told without asking.
enum Event {
    Worker { id: u32, result: Result<Vec<u8>, String> },
    Settled { ticket: u32, outcome: Result<Payload, String> },
    Uncaptured { device: u32, kind: &'static str, message: String },
    Lost { device: u32, reason: &'static str, message: String },
}

enum Payload {
    Nothing,
    Bytes(Vec<u8>),
    AssetRange { size: u64, start: u64, bytes: Vec<u8> },
    Picture(crate::images::Image),
    Pipeline { device: u32, pipeline: wgpu::RenderPipeline },
}

type Waker = Box<dyn Fn() + Send>;

/// Where threads and wgpu leave events until the loop collects them.
#[derive(Clone, Default)]
struct Inbox {
    events: Arc<Mutex<Vec<Event>>>,
    waker: Arc<Mutex<Option<Waker>>>,
}

impl Inbox {
    fn push(&self, event: Event) {
        if let Ok(mut events) = self.events.lock() {
            events.push(event);
        }
        if let Some(wake) = self.waker.lock().ok().as_deref().and_then(Option::as_ref) {
            wake();
        }
    }
    fn settle(&self, ticket: u32, outcome: Result<Payload, String>) {
        self.push(Event::Settled { ticket, outcome });
    }
    fn take(&self) -> Vec<Event> {
        self.events.lock().map_or_else(|_| Vec::new(), |mut events| std::mem::take(&mut *events))
    }
}

struct Device {
    // Surface capabilities belong to this device's adapter, including after recovery.
    adapter: Option<wgpu::Adapter>,
    device: wgpu::Device,
    queue: wgpu::Queue,
    scopes: Vec<resources::Scope>,
    lost: Arc<AtomicBool>,
}

impl Device {
    fn is_lost(&self) -> bool {
        self.lost.load(Ordering::Acquire)
    }
}

impl Drop for Device {
    /// A script may leave scopes open. wgpu ends the program unless the last
    /// that was opened goes first.
    fn drop(&mut self) {
        while self.scopes.pop().is_some() {}
    }
}

/// Work that crossed from the script, since the last frame ended.
#[derive(Clone, Copy, Default)]
pub struct Work {
    /// Calls into the host, and the words of passes that came with them.
    calls: u32,
    words: u32,
    draws: u32,
    passes: u32,
    submits: u32,
    written: u64,
    /// Milliseconds in the host, in all and by what they went to.
    native_ms: f64,
    replay_ms: f64,
    pass_ms: f64,
    submit_ms: f64,
    write_ms: f64,
}

struct Texture {
    device: u32,
    texture: wgpu::Texture,
    /// The canvas whose picture this is.
    canvas: Option<u32>,
}

struct View {
    device: u32,
    view: wgpu::TextureView,
    canvas: Option<u32>,
}

struct Encoder {
    /// In a cell, since a pass begins while the views it draws into are read.
    encoder: RefCell<wgpu::CommandEncoder>,
    /// The window surfaces these commands update, if any.
    window_image: Cell<canvas::Targets>,
}

pub struct WebGpu {
    #[cfg(egret_live_rays)]
    live_rays: live_rays::State,
    instance: wgpu::Instance,
    power: wgpu::PowerPreference,
    software: bool,
    /// The GPU's clock counts nanoseconds, as WebGPU says. Where it does not,
    /// a script is told that it cannot measure the GPU.
    counts_nanoseconds: bool,
    /// The adapter that the host opened, until a script asks for one.
    opened: Option<wgpu::Adapter>,
    adapters: Slab<wgpu::Adapter>,
    /// Devices destroyed before their final submissions finished.
    draining: Vec<(wgpu::Device, wgpu::Queue)>,
    devices: Vec<Device>,
    /// The first device that was lost, in whose place later ones go.
    gone: Option<(wgpu::Device, wgpu::Queue)>,
    buffers: Slab<wgpu::Buffer, u32>,
    textures: Slab<Texture>,
    views: Slab<View>,
    samplers: Slab<wgpu::Sampler, u32>,
    group_layouts: Slab<wgpu::BindGroupLayout, u32>,
    pipeline_layouts: Slab<wgpu::PipelineLayout, u32>,
    groups: Slab<wgpu::BindGroup, u32>,
    modules: Slab<wgpu::ShaderModule, u32>,
    pipelines: Slab<resources::Pipeline, u32>,
    query_sets: Slab<wgpu::QuerySet, u32>,
    encoders: Slab<Encoder>,
    commands: Slab<(wgpu::CommandBuffer, canvas::Targets)>,
    window_image: canvas::WindowImage,
    passes: Slab<wgpu::RenderPass<'static>>,
    canvases: Vec<canvas::Canvas>,
    stream: Option<v8::SharedRef<v8::BackingStore>>,
    inbox: Inbox,
    jobs: jobs::Jobs,
    work: Work,
    pipelines_built: u32,
    /// Milliseconds that the script stood still for pipelines.
    pipeline_wait_ms: Cell<f64>,
    /// What was wrong in the last shader that did not compile.
    shader_error: String,
}

type Shared = Rc<RefCell<WebGpu>>;

impl WebGpu {
    fn device(&self, id: i64) -> Result<&Device, String> {
        usize::try_from(id).ok().and_then(|id| self.devices.get(id)).ok_or_else(|| "no such GPUDevice".to_string())
    }

    /// The device that draws the picture of the page's canvas, if any.
    fn shown_device(&self) -> Option<(&wgpu::Device, &wgpu::Queue)> {
        let canvas = self.canvases.first()?;
        let entry = self.devices.get(canvas.device? as usize)?;
        Some((&entry.device, &entry.queue))
    }

    /// Lets the GPU's finished work call back. Asked through wgpu-core, which
    /// returns an error of a lost device where wgpu would end the program.
    fn poll(&mut self) {
        self.draining.retain(|(device, _)| Self::still_busy(device));
        for entry in &self.devices {
            if entry.is_lost() {
                continue;
            }
            if let Some(core) = entry.device.as_core() {
                let _ = core.poll(wgpu::wgt::PollType::Poll);
            }
        }
    }

    fn wait(&self) {
        for entry in &self.devices {
            if !entry.is_lost() {
                if let Some(core) = entry.device.as_core() {
                    let _ = core.poll(wgpu::wgt::PollType::Wait { submission_index: None, timeout: None });
                }
            }
        }
    }

    // wgpu's destroy marks the device invalid. Poll once its queue is empty so
    // wgpu can release GPU allocations. Never wait on or keep retrying a failed device.
    fn still_busy(device: &wgpu::Device) -> bool {
        device.as_core().is_some_and(|core| {
            core.poll(wgpu::wgt::PollType::Poll).is_ok_and(|status| !status.is_queue_empty())
        })
    }

    /// Lets go of a device whose loss the script hears of now. Its number
    /// stays, for calls that have to do nothing, but a device holds some MiB
    /// and a queue of the driver, so all lost ones share the first.
    fn retire(&mut self, id: u32) -> i64 {
        #[cfg(egret_live_rays)]
        self.live_rays.retire(id);
        let Some(entry) = self.devices.get_mut(id as usize) else { return 0 };
        entry.adapter = None;
        entry.scopes.iter_mut().rev().for_each(resources::Scope::close);
        if Self::still_busy(&entry.device) {
            self.draining.push((entry.device.clone(), entry.queue.clone()));
        }
        // Drop dependants too, including a pipeline still being built. An
        // outstanding job holds its own reference only until it completes.
        let large = self.pipelines.retire_device(id) + self.modules.retire_device(id);
        let small = self.groups.retire_device(id) + self.pipeline_layouts.retire_device(id)
            + self.group_layouts.retire_device(id) + self.samplers.retire_device(id)
            + self.views.retire_where(|view| view.device == id);
        self.buffers.retire_device(id);
        self.query_sets.retire_device(id);
        self.textures.retire_where(|texture| texture.device == id);
        for (slot, canvas) in self.canvases.iter_mut().enumerate() {
            if canvas.device == Some(id) {
                canvas.shown = None;
                self.window_image.remove(slot);
            }
        }
        match &self.gone {
            Some((device, queue)) => (entry.device, entry.queue) = (device.clone(), queue.clone()),
            None => self.gone = Some((entry.device.clone(), entry.queue.clone())),
        }
        small as i64 * SMALL + large as i64 * LARGE
    }

    /// Takes every device away, as a driver does that stopped.
    fn lose_devices(&mut self) {
        #[cfg(egret_live_rays)]
        self.live_rays.keep_device(None);
        for entry in &self.devices {
            if !entry.is_lost() {
                entry.device.set_device_lost_callback(|_, _| {});
                entry.device.destroy();
            }
        }
        for (id, entry) in self.devices.iter().enumerate() {
            if !entry.lost.swap(true, Ordering::AcqRel) {
                let message = "the device was taken away on request".to_string();
                self.inbox.push(Event::Lost { device: id as u32, reason: "unknown", message });
            }
        }
    }

    fn json(&self) -> String {
        let live = [("buffers", self.buffers.live), ("textures", self.textures.live), ("views", self.views.live),
            ("samplers", self.samplers.live), ("bindGroupLayouts", self.group_layouts.live),
            ("pipelineLayouts", self.pipeline_layouts.live), ("bindGroups", self.groups.live), ("shaderModules", self.modules.live),
            ("pipelines", self.pipelines.live), ("querySets", self.query_sets.live), ("encoders", self.encoders.live),
            ("commandBuffers", self.commands.live), ("passes", self.passes.live)];
        let live: Vec<String> = live.iter().map(|(name, count)| format!("\"{name}\":{count}")).collect();
        format!("\"devices\":{},\"drainingDevices\":{},\"liveAdapters\":{},\"pipelinesBuilt\":{},\"pipelineWaitMs\":{:.3},\"live\":{{{}}}",
            self.devices.len(), self.draining.len(), self.adapters.live, self.pipelines_built, self.pipeline_wait_ms.get(), live.join(","))
    }
}

/// What a call into the host answers with.
enum Reply {
    #[cfg(egret_live_rays)]
    GpuMs(f64),
    Nothing,
    Null,
    Id(u32),
    Texts(Vec<String>),
    Bytes(Vec<u8>),
}

type Answer = Result<Reply, String>;

fn throw(scope: &mut v8::PinScope, message: &str) {
    let text = v8::String::new(scope, message).unwrap_or_else(|| v8::String::empty(scope));
    let error = v8::Exception::type_error(scope, text);
    scope.throw_exception(error);
}

/// Runs one call into the host: `work` may read the arguments, which the
/// script side has made plain, so that reading them runs no script.
fn answer(scope: &mut v8::PinScope, mut rv: v8::ReturnValue, work: impl FnOnce(&mut v8::PinScope, &mut WebGpu) -> Answer) {
    let shared = scope.get_slot::<Shared>().expect("WebGPU state").clone();
    let started = Instant::now();
    let reply = {
        let mut state = shared.borrow_mut();
        let reply = work(scope, &mut state);
        state.work.calls += 1;
        state.work.native_ms += gpu::elapsed_ms(started);
        reply
    };
    match reply {
        Ok(Reply::Nothing) => {}
        Ok(Reply::Null) => rv.set_null(),
        Ok(Reply::Id(id)) => rv.set_uint32(id),
        #[cfg(egret_live_rays)]
        Ok(Reply::GpuMs(ms)) => rv.set_double(ms),
        Ok(Reply::Texts(texts)) => {
            let values: Vec<v8::Local<v8::Value>> = texts.iter().map(|text| text_of(scope, text)).collect();
            rv.set(v8::Array::new_with_elements(scope, &values).into());
        }
        Ok(Reply::Bytes(bytes)) => rv.set(buffer_of(scope, bytes).into()),
        Err(message) => throw(scope, &message),
    }
}

fn text_of<'s>(scope: &mut v8::PinScope<'s, '_>, text: &str) -> v8::Local<'s, v8::Value> {
    v8::String::new(scope, text).unwrap_or_else(|| v8::String::empty(scope)).into()
}

fn buffer_of<'s>(scope: &mut v8::PinScope<'s, '_>, bytes: Vec<u8>) -> v8::Local<'s, v8::ArrayBuffer> {
    let store = v8::ArrayBuffer::new_backing_store_from_vec(bytes).make_shared();
    v8::ArrayBuffer::with_backing_store(scope, &store)
}

/// A number, or -1 where the script gave none.
fn whole(scope: &mut v8::PinScope, value: v8::Local<v8::Value>) -> i64 {
    if value.is_number() { value.integer_value(scope).unwrap_or(-1) } else { -1 }
}

fn real(scope: &mut v8::PinScope, value: v8::Local<v8::Value>) -> f64 {
    if value.is_number() { value.number_value(scope).unwrap_or(0.0) } else { 0.0 }
}

fn label(scope: &mut v8::PinScope, value: v8::Local<v8::Value>) -> Option<String> {
    value.is_string().then(|| value.to_rust_string_lossy(scope)).filter(|text| !text.is_empty())
}

/// The numbers of an array that the script side made.
fn numbers(scope: &mut v8::PinScope, value: v8::Local<v8::Value>) -> Vec<f64> {
    let Ok(array) = v8::Local::<v8::Array>::try_from(value) else { return Vec::new() };
    (0..array.length()).map(|index| array.get_index(scope, index).map_or(0.0, |value| real(scope, value))).collect()
}

/// The bytes of an ArrayBuffer or of a view on one, from `offset` on.
fn with_data<R>(value: v8::Local<v8::Value>, offset: i64, size: i64, f: impl FnOnce(&[u8]) -> R) -> Result<R, String> {
    let (data, length) = if let Ok(view) = v8::Local::<v8::ArrayBufferView>::try_from(value) {
        (view.data() as *const u8, view.byte_length())
    } else if let Ok(buffer) = v8::Local::<v8::ArrayBuffer>::try_from(value) {
        (buffer.data().map_or(std::ptr::null(), |data| data.as_ptr() as *const u8), buffer.byte_length())
    } else {
        return Err("the data is neither an ArrayBuffer nor a view of one".into());
    };
    let start = usize::try_from(offset).unwrap_or(0);
    let count = if size < 0 { length.saturating_sub(start) } else { size as usize };
    if start.checked_add(count).is_none_or(|end| end > length) {
        return Err(format!("{count} bytes from {start} are not within data of {length} bytes"));
    }
    // SAFETY: the range is within the buffer, and no script runs before `f` returns.
    let bytes = if count == 0 { &[][..] } else { unsafe { std::slice::from_raw_parts(data.add(start), count) } };
    Ok(f(bytes))
}

// ---- Loop, files and pictures ---------------------------------------------------

/// Gives the script what has happened since it last asked: a flat list of
/// kind, number, outcome and value for each event, or nothing.
fn call_events(scope: &mut v8::PinScope, _args: v8::FunctionCallbackArguments, mut rv: v8::ReturnValue) {
    let shared = scope.get_slot::<Shared>().expect("WebGPU state").clone();
    let events = {
        let mut state = shared.borrow_mut();
        state.poll();
        state.inbox.take()
    };
    if events.is_empty() {
        return;
    }
    let mut values: Vec<v8::Local<v8::Value>> = Vec::with_capacity(events.len() * 4);
    for event in events {
        let (kind, number, outcome, value): (i32, u32, v8::Local<v8::Value>, v8::Local<v8::Value>) = match event {
            Event::Settled { ticket, outcome } => {
                let mut done = outcome.is_ok();
                let value = match outcome {
                    Ok(Payload::Nothing) => v8::undefined(scope).into(),
                    Ok(Payload::Bytes(bytes)) => buffer_of(scope, bytes).into(),
                    Ok(Payload::AssetRange { size, start, bytes }) => {
                        let parts = [v8::Number::new(scope, size as f64).into(), v8::Number::new(scope, start as f64).into(),
                            buffer_of(scope, bytes).into()];
                        v8::Array::new_with_elements(scope, &parts).into()
                    }
                    Ok(Payload::Picture(picture)) => {
                        let (width, height) = (picture.width, picture.height);
                        let parts = [v8::Number::new(scope, width as f64).into(), v8::Number::new(scope, height as f64).into(),
                            buffer_of(scope, picture.pixels).into()];
                        v8::Array::new_with_elements(scope, &parts).into()
                    }
                    Ok(Payload::Pipeline { device, pipeline }) => {
                        let mut state = shared.borrow_mut();
                        let lost = state.devices[device as usize].is_lost();
                        if let Some(id) = state.pipelines.complete(device, lost, resources::Pipeline::Built(pipeline)) {
                            state.pipelines_built += 1;
                            drop(state);
                            scope.adjust_amount_of_external_allocated_memory(LARGE);
                            v8::Number::new(scope, id as f64).into()
                        } else {
                            done = false;
                            text_of(scope, "internal\nThe device was lost while building the pipeline")
                        }
                    }
                    Err(message) => text_of(scope, &message),
                };
                (0, ticket, v8::Boolean::new(scope, done).into(), value)
            }
            Event::Worker { id, result } => worker::event(scope, id, result),
            Event::Uncaptured { device, kind, message } => {
                let message = shared.borrow().explain(message);
                (1, device, text_of(scope, kind), text_of(scope, &message))
            }
            Event::Lost { device, reason, message } => {
                let freed = shared.borrow_mut().retire(device);
                if freed > 0 {
                    scope.adjust_amount_of_external_allocated_memory(-freed);
                }
                (2, device, text_of(scope, reason), text_of(scope, &message))
            }
        };
        values.push(v8::Number::new(scope, kind as f64).into());
        values.push(v8::Number::new(scope, number as f64).into());
        values.push(outcome);
        values.push(value);
    }
    rv.set(v8::Array::new_with_elements(scope, &values).into());
}

/// Reads a file that the scene packs, beside the frames.
fn call_read_asset(scope: &mut v8::PinScope, args: v8::FunctionCallbackArguments, rv: v8::ReturnValue) {
    let host = scope.get_slot::<Rc<RefCell<js::HostState>>>().expect("host state").clone();
    let name = args.get(0).to_rust_string_lossy(scope);
    let found = host.borrow().assets.locate(&name);
    answer(scope, rv, |scope, gpu| {
        let ticket = whole(scope, args.get(1)) as u32;
        let inbox = gpu.inbox.clone();
        let Some((path, size)) = found else {
            inbox.settle(ticket, Err("NotFoundError".into()));
            return Ok(Reply::Nothing);
        };
        let range = args.get(2).is_string().then(|| args.get(2).to_rust_string_lossy(scope));
        gpu.jobs.run(move || {
            let result = match range {
                Some(header) => std::fs::File::open(path)
                    .and_then(|file| asset_range::read(file, size, &header))
                    .map(|(start, bytes)| Payload::AssetRange { size, start, bytes }),
                None => std::fs::read(path).map(Payload::Bytes),
            };
            inbox.settle(ticket, result.map_err(|error| error.to_string()));
        });
        Ok(Reply::Nothing)
    });
}

/// Decodes a PNG or JPEG picture beside the frames, its rows turned over if asked.
fn call_decode_picture(scope: &mut v8::PinScope, args: v8::FunctionCallbackArguments, rv: v8::ReturnValue) {
    answer(scope, rv, |scope, gpu| {
        let ticket = whole(scope, args.get(1)) as u32;
        let turned = args.get(2).is_true();
        let bytes = with_data(args.get(0), 0, -1, <[u8]>::to_vec)?;
        let inbox = gpu.inbox.clone();
        gpu.jobs.run(move || {
            let picture = crate::images::decode(&bytes).map(|mut picture| {
                if turned {
                    turn_over(&mut picture.pixels, picture.width as usize * 4);
                }
                Payload::Picture(picture)
            });
            inbox.settle(ticket, picture.ok_or_else(|| crate::images::REFUSED.into()));
        });
        Ok(Reply::Nothing)
    });
}

/// The rows of a picture from the last to the first.
fn turn_over(pixels: &mut [u8], row: usize) {
    let rows = if row == 0 { 0 } else { pixels.len() / row };
    for above in 0..rows / 2 {
        let (head, tail) = pixels.split_at_mut((rows - 1 - above) * row);
        head[above * row..(above + 1) * row].swap_with_slice(&mut tail[..row]);
    }
}

fn call_utf8_decode(scope: &mut v8::PinScope, args: v8::FunctionCallbackArguments, mut rv: v8::ReturnValue) {
    match with_data(args.get(0), 0, -1, |bytes| match std::str::from_utf8(bytes) {
        Ok(text) => Some(text.to_string()),
        Err(_) if args.get(1).is_true() => None,
        Err(_) => Some(String::from_utf8_lossy(bytes).into_owned()),
    }) {
        Ok(Some(text)) => rv.set(text_of(scope, &text)),
        Ok(None) => throw(scope, "The encoded data was not valid."),
        Err(message) => throw(scope, &message),
    }
}

fn call_utf8_encode(scope: &mut v8::PinScope, args: v8::FunctionCallbackArguments, mut rv: v8::ReturnValue) {
    let text = args.get(0).to_rust_string_lossy(scope);
    rv.set(buffer_of(scope, text.into_bytes()).into());
}

fn call_release(scope: &mut v8::PinScope, args: v8::FunctionCallbackArguments, rv: v8::ReturnValue) {
    let mut freed = 0;
    answer(scope, rv, |scope, gpu| {
        let (kind, id) = (whole(scope, args.get(0)), whole(scope, args.get(1)));
        freed = gpu.release(kind, id);
        Ok(Reply::Nothing)
    });
    if freed > 0 {
        scope.adjust_amount_of_external_allocated_memory(-freed);
    }
}

/// Bytes that V8 is told an object holds outside its heap. The objects of
/// WebGPU without a `destroy()` go only when the heap is collected, and the
/// heap alone would hardly ever ask for that.
const SMALL: i64 = 2 * 1024;
const LARGE: i64 = 32 * 1024;

impl WebGpu {
    /// Lets go of a native object that no script holds any longer, and says
    /// how many bytes V8 was told it had.
    fn release(&mut self, kind: i64, id: i64) -> i64 {
        match kind {
            0 => self.buffers.take(id).map_or(0, |_| 0),
            1 => self.textures.take(id).map_or(0, |_| 0),
            2 => self.views.take(id).map_or(0, |_| SMALL),
            3 => self.samplers.take(id).map_or(0, |_| SMALL),
            4 => self.group_layouts.take(id).map_or(0, |_| SMALL),
            5 => self.pipeline_layouts.take(id).map_or(0, |_| SMALL),
            6 => self.groups.take(id).map_or(0, |_| SMALL),
            7 => self.modules.take(id).map_or(0, |_| LARGE),
            8 => self.pipelines.take(id).map_or(0, |_| LARGE),
            9 => self.query_sets.take(id).map_or(0, |_| 0),
            10 => self.encoders.take(id).map_or(0, |_| 0),
            11 => self.commands.take(id).map_or(0, |_| 0),
            12 => self.passes.take(id).map_or(0, |_| 0),
            13 => self.adapters.take(id).map_or(0, |_| 0),
            _ => 0,
        }
    }
}

/// Promises that were refused while nothing waited for them.
type Rejections = Rc<RefCell<Vec<(v8::Global<v8::Promise>, String)>>>;

unsafe extern "C" fn note_rejection(message: v8::PromiseRejectMessage) {
    v8::callback_scope!(unsafe scope, &message);
    let Some(rejections) = scope.get_slot::<Rejections>().cloned() else { return };
    let promise = message.get_promise();
    match message.get_event() {
        v8::PromiseRejectEvent::PromiseRejectWithNoHandler => {
            let value = message.get_value();
            let error = value.and_then(|value| v8::Local::<v8::Object>::try_from(value).ok());
            let stack = error.and_then(|error| {
                let key = v8::String::new(scope, "stack")?;
                error.get(scope, key.into()).filter(|stack| stack.is_string())
            });
            let text = stack.or(value).map_or_else(String::new, |value| value.to_rust_string_lossy(scope));
            let promise = v8::Global::new(scope, promise);
            rejections.borrow_mut().push((promise, text));
        }
        v8::PromiseRejectEvent::PromiseHandlerAddedAfterReject => {
            rejections.borrow_mut().retain(|(kept, _)| v8::Local::new(scope, kept) != promise);
        }
        _ => {}
    }
}

// ---- Install ----------------------------------------------------------------------

/// The names of a table, in its order.
fn names<T>(table: &[(&'static str, T)]) -> Vec<&'static str> {
    table.iter().map(|(name, _)| *name).collect()
}

/// What the loops of the host do with a page: they own the state beside V8.
pub struct Page {
    state: Shared,
    window_presents: Option<window::Presents>,
}

impl Page {
    /// Gives the runtime WebGPU and the page around it. `size` is the window
    /// in points of the screen and `density` the pixels of a point.
    /// `search` is what a page has after the `?` of its address.
    pub fn install(runtime: &mut js::Runtime, gpu: &gpu::Gpu, power: wgpu::PowerPreference, size: (f64, f64), density: f64,
        search: &str, focused: bool) -> Result<Self, String> {
        let state: Shared = Rc::new(RefCell::new(WebGpu {
            #[cfg(egret_live_rays)]
            live_rays: live_rays::State::new(&gpu.device),
            instance: gpu.instance.clone(), power, software: gpu.software,
            counts_nanoseconds: gpu.queue.get_timestamp_period() == 1.0, opened: Some(gpu.adapter.clone()),
            adapters: Slab::new(), draining: Vec::new(), devices: Vec::new(), gone: None, buffers: Slab::new(), textures: Slab::new(), views: Slab::new(),
            samplers: Slab::new(), group_layouts: Slab::new(), pipeline_layouts: Slab::new(), groups: Slab::new(),
            modules: Slab::new(), pipelines: Slab::new(), query_sets: Slab::new(), encoders: Slab::new(), commands: Slab::new(),
            window_image: canvas::WindowImage::default(),
            passes: Slab::new(), canvases: Vec::new(), stream: None, inbox: Inbox::default(), jobs: jobs::Jobs::new(),
            work: Work::default(), pipelines_built: 0, pipeline_wait_ms: Cell::new(0.0), shader_error: String::new(),
        }));
        let commits = runtime.state.borrow().virtual_ms.is_none();
        let (kept, search) = (state.clone(), search.to_string());
        runtime.with_global(move |scope, global| {
            scope.set_slot(kept);
            scope.set_slot(Rejections::default());
            scope.set_promise_reject_callback(note_rejection);
            let native = v8::Object::new(scope);
            let inbox = scope.get_slot::<Shared>().unwrap().borrow().inbox.clone();
            worker::install(scope, native, inbox);
            macro_rules! install {
                ($($name:literal => $callback:path),* $(,)?) => {$({
                    let function = v8::Function::new(scope, $callback).expect("WebGPU function");
                    let key = v8::String::new(scope, $name).unwrap();
                    native.set(scope, key.into(), function.into());
                })*};
            }
            if commits { install!("queueCommit" => js::queue_commit); }
            #[cfg(egret_live_rays)]
            install!(
                "liveProbe" => live_rays::probe, "liveOpen" => live_rays::open,
                "liveFrame" => live_rays::frame, "liveClose" => live_rays::close,
            );
            install!(
                "pointerLock" => window::call_pointer_lock, "fullscreen" => window::call_fullscreen,
                "events" => call_events, "readAsset" => call_read_asset, "decodePicture" => call_decode_picture,
                "utf8Decode" => call_utf8_decode, "utf8Encode" => call_utf8_encode, "release" => call_release,
                "adapter" => resources::call_adapter, "adapterFeatures" => resources::call_adapter_features,
                "adapterLimits" => resources::call_adapter_limits, "adapterInfo" => resources::call_adapter_info,
                "device" => resources::call_device, "deviceFeatures" => resources::call_device_features,
                "deviceLimits" => resources::call_device_limits, "destroyDevice" => resources::call_destroy_device,
                "pushScope" => resources::call_push_scope, "popScope" => resources::call_pop_scope,
                "buffer" => resources::call_buffer, "destroyBuffer" => resources::call_destroy_buffer,
                "mapBuffer" => resources::call_map_buffer, "mappedRange" => resources::call_mapped_range,
                "unmapBuffer" => resources::call_unmap_buffer,
                "texture" => resources::call_texture, "destroyTexture" => resources::call_destroy_texture,
                "view" => resources::call_view, "sampler" => resources::call_sampler,
                "groupLayout" => resources::call_group_layout, "pipelineLayout" => resources::call_pipeline_layout,
                "group" => resources::call_group, "module" => resources::call_module, "moduleMessages" => resources::call_module_messages, "pipeline" => resources::call_pipeline,
                "pipelineGroupLayout" => resources::call_pipeline_group_layout, "querySet" => resources::call_query_set,
                "destroyQuerySet" => resources::call_destroy_query_set,
                "writeBuffer" => encode::call_write_buffer, "writeTexture" => encode::call_write_texture, "writePicture" => encode::call_write_picture,
                "submit" => encode::call_submit, "workDone" => encode::call_work_done, "encoder" => encode::call_encoder,
                "finish" => encode::call_finish, "beginPass" => encode::call_begin_pass, "endPass" => encode::call_end_pass,
                "stream" => encode::call_stream, "replay" => encode::call_replay,
                "copyTexture" => encode::call_copy_texture, "copyTextureToBuffer" => encode::call_copy_texture_to_buffer,
                "copyBuffer" => encode::call_copy_buffer, "resolveQueries" => encode::call_resolve_queries,
                "canvas" => canvas::call_canvas, "configureCanvas" => canvas::call_configure,
                "unconfigureCanvas" => canvas::call_unconfigure, "canvasTexture" => canvas::call_texture,
            );
            let tables = v8::Object::new(scope);
            let mut table = |name: &str, entries: Vec<&'static str>| {
                let values: Vec<v8::Local<v8::Value>> = entries.iter().map(|entry| text_of(scope, entry)).collect();
                let array = v8::Array::new_with_elements(scope, &values);
                let key = v8::String::new(scope, name).unwrap();
                tables.set(scope, key.into(), array.into());
            };
            table("formats", names(tables::FORMATS));
            table("dimensions", names(tables::DIMENSIONS));
            table("viewDimensions", names(tables::VIEW_DIMENSIONS));
            table("aspects", names(tables::ASPECTS));
            table("addressModes", names(tables::ADDRESS_MODES));
            table("filters", names(tables::FILTERS));
            table("compares", names(tables::COMPARES));
            table("bufferTypes", names(tables::BUFFER_TYPES));
            table("samplerTypes", names(tables::SAMPLER_TYPES));
            table("sampleTypes", names(tables::SAMPLE_TYPES));
            table("topologies", names(tables::TOPOLOGIES));
            table("indexFormats", names(tables::INDEX_FORMATS));
            table("frontFaces", names(tables::FRONT_FACES));
            table("cullModes", names(tables::CULL_MODES));
            table("stepModes", names(tables::STEP_MODES));
            table("vertexFormats", names(tables::VERTEX_FORMATS));
            table("blendFactors", names(tables::BLEND_FACTORS));
            table("blendOperations", names(tables::BLEND_OPERATIONS));
            table("errorFilters", names(tables::ERROR_FILTERS));
            table("features", names(tables::FEATURES));
            let key = v8::String::new(scope, "tables").unwrap();
            native.set(scope, key.into(), tables.into());
            let platform = text_of(scope, if cfg!(target_os = "macos") { "MacIntel" } else if cfg!(windows) { "Win32" } else { "Linux x86_64" });
            let search = text_of(scope, &search);
            let processors = std::thread::available_parallelism().map_or(1, |count| count.get());
            let processors = v8::Number::new(scope, processors as f64).into();
            let focus = v8::Boolean::new(scope, focused).into();
            for (name, value) in [("platform", platform), ("search", search), ("processors", processors), ("initialFocus", focus)] {
                let key = v8::String::new(scope, name).unwrap();
                native.set(scope, key.into(), value);
            }
            let key = v8::String::new(scope, "EgretWebGPUHost").unwrap();
            global.set(scope, key.into(), native.into());
        });
        runtime.run_script("page.js", PAGE)?;
        runtime.run_script("canvas2d.js", include_str!("canvas2d.js"))?;
        #[cfg(egret_live_rays)]
        runtime.run_script("live_rays.js", include_str!("live_rays.js"))?;
        runtime.run_script("webgpu.js", WEBGPU)?;
        let page = Self { state, window_presents: None };
        page.resize(runtime, size, density)?;
        Ok(page)
    }

    /// Tells the page the size of the window and the pixels of a point.
    pub fn resize(&self, runtime: &mut js::Runtime, size: (f64, f64), density: f64) -> Result<(), String> {
        runtime.call_void("EgretPage", "resize", &[js::Arg::Number(size.0), js::Arg::Number(size.1), js::Arg::Number(density)])
    }

    /// Delivers what threads and the GPU have finished, and lets V8 run its
    /// own tasks, among them the clean-up after a collection.
    pub fn turn(&self, runtime: &mut js::Runtime) -> Result<bool, String> {
        runtime.run_platform_tasks();
        let mut ran = runtime.call_bool("EgretPage", "turn", &[])?;
        ran |= Self::deliver_saves(runtime)?;
        Ok(ran)
    }

    pub(super) fn deliver_saves(runtime: &mut js::Runtime) -> Result<bool, String> {
        let mut ran = false;
        for _ in 0..crate::save_queue::MAX_PENDING {
            let reply = runtime.state.borrow_mut().save.as_mut()
                .and_then(|store| store.writer.as_mut()).and_then(|w| w.pop());
            let Some((id, status)) = reply else { break };
            // Release the host-state borrow before any promise continuation.
            runtime.call_void("EgretPage", "saveResult", &[js::Arg::Number(id as f64), js::Arg::Text(status.into())])?;
            ran = true;
        }
        // The final receipts have no later turn to log a rejected promise.
        // Said as a browser says it: the game goes on.
        let refused = runtime.with_global(|scope, _| {
            scope.get_slot::<Rejections>().map_or_else(Vec::new, |rejections| std::mem::take(&mut *rejections.borrow_mut()))
        });
        for (_, text) in refused {
            eprintln!("[js] Uncaught (in promise) {text}");
        }
        Ok(ran)
    }

    /// Whether a script waits for the GPU or for a thread.
    pub fn is_waiting(&self, runtime: &mut js::Runtime) -> bool {
        runtime.call_bool("EgretPage", "waiting", &[]).unwrap_or(false)
    }

    /// Runs the callbacks of one frame, after which the canvas has its picture.
    pub fn frame(&self, runtime: &mut js::Runtime) -> Result<bool, String> {
        let now = runtime.state.borrow().now_ms();
        runtime.call_bool("EgretPage", "frame", &[js::Arg::Number(now)])
    }
}

impl Page {
    /// What crossed into the host since this was asked last.
    pub fn take_work(&self) -> Work {
        std::mem::take(&mut self.state.borrow_mut().work)
    }

    pub fn wait(&self) {
        self.state.borrow().wait();
    }

    pub fn lose_devices(&self) {
        self.state.borrow_mut().lose_devices();
    }

    /// Puts the script's device in the place of the one that the host opened
    /// to find the adapter, which then goes.
    pub fn take_over(&self, gpu: &mut gpu::Gpu) {
        if let Some((device, queue)) = self.state.borrow().shown_device() {
            (gpu.device, gpu.queue) = (device.clone(), queue.clone());
        }
    }

    /// The picture of the canvas, once the script has drawn one.
    pub fn picture(&self) -> Result<(u32, u32, Vec<u8>), String> {
        self.state.borrow().picture()
    }

    /// Read the most recent composite without starting a second frame.
    /// Bound the control channel's readback before allocating any GPU staging.
    pub(super) fn control_picture(&self) -> Result<(u32, u32, Vec<u8>), String> {
        let (w, h) = self.shown_size().ok_or("No window image is available")?;
        let state = self.state.borrow();
        let (device, _) = state.shown_device().ok_or("No presentation device")?;
        let limits = device.limits();
        if !crate::control_extent((w, h), limits.max_texture_dimension_2d.min(8192), limits.max_buffer_size) {
            return Err("The window is too large for a control picture".into());
        }
        drop(state);
        self.picture()
    }

    /// Whether there is a picture to show. A lost device has none: it can
    /// neither set up a window nor draw into one.
    pub fn is_drawn(&self) -> bool {
        let state = self.state.borrow();
        state.canvases.first().is_some_and(|canvas| {
            canvas.shown.is_some() && canvas.device.is_some_and(|device| !state.devices[device as usize].is_lost())
        })
    }

    /// Draws the canvas over a window of the same device.
    pub fn record(&self, presenter: &mut canvas::Presenter, encoder: &mut wgpu::CommandEncoder, target: &wgpu::TextureView) {
        let state = self.state.borrow();
        let shown = state.canvases.first().and_then(|canvas| canvas.shown.as_ref());
        if let (Some((device, _)), Some(world)) = (state.shown_device(), shown) {
            presenter.record(device, encoder, world, state.overlay(), target);
        }
    }

    pub fn shown_size(&self) -> Option<(u32, u32)> {
        let state = self.state.borrow();
        let shown = state.canvases.first()?.shown.as_ref()?;
        Some((shown.texture.width(), shown.texture.height()))
    }

    pub fn json(&self) -> String {
        let mut fields = self.state.borrow().json();
        if let Some(presents) = &self.window_presents {
            fields.push_str(",\"windowPresents\":");
            fields.push_str(&presents.json());
        }
        fields
    }

    /// Wakes the loop of a window that rests when a thread has finished.
    pub fn set_waker(&self, waker: Waker) {
        if let Ok(mut slot) = self.state.borrow().inbox.waker.lock() {
            *slot = Some(waker);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_number_is_given_again_after_it_was_let_go_of() {
        let mut slab = Slab::new();
        let (first, second) = (slab.insert("a"), slab.insert("b"));
        assert_eq!((slab.live, slab.get(first), slab.get(second)), (2, Some(&"a"), Some(&"b")));
        assert_eq!(slab.take(first as i64), Some("a"));
        assert_eq!((slab.take(first as i64), slab.take(-1), slab.take(99)), (None, None, None));
        assert!(slab.find(first as i64, "thing").is_err());
        assert_eq!(slab.insert("c"), first);
        assert_eq!(slab.live, 2);
    }

    #[test]
    fn retired_views_drop_their_owner_but_keep_their_number_until_finalization() {
        let mut slab = Slab::new();
        let lost = Rc::new(1);
        let stale = slab.insert(lost.clone());
        let other = slab.insert(Rc::new(2));
        assert_eq!(slab.retire_where(|owner| **owner == 1), 1);
        assert_eq!(Rc::strong_count(&lost), 1);
        assert_eq!(slab.retire_where(|owner| **owner == 1), 0);
        assert_eq!(slab.live, 1);
        assert!(slab.retired(stale as i64));
        assert!(slab.find(stale as i64, "view").is_err());
        let next = slab.insert(Rc::new(3));
        assert_ne!(next, stale);
        // A late finalizer frees just the number. Do not charge the release a second time.
        assert!(slab.take(stale as i64).is_none());
        assert!(!slab.retired(stale as i64));
        assert!(slab.take(stale as i64).is_none());
        assert_eq!(slab.live, 2);
        assert_eq!(slab.get(other).map(|owner| **owner), Some(2));
        assert_eq!(slab.get(next).map(|owner| **owner), Some(3));
        assert_eq!(slab.insert(Rc::new(4)), stale);
        assert_ne!(slab.insert(Rc::new(5)), stale);
        assert_eq!(slab.live, 4);
    }

    #[test]
    fn retiring_one_owner_drops_only_its_items_across_recovery_and_late_cleanup() {
        let mut pool = Slab::<Rc<u32>, u32>::new();
        let survivor = pool.insert_for(0, Rc::new(0));
        let mut stale = Vec::new();
        for device in 1..=8 {
            let object = Rc::new(device);
            let number = pool.insert_for(device, object.clone());
            assert_eq!(pool.owner(number.into()), Some(device));
            assert_eq!(pool.retire_device(device), 1);
            assert_eq!(pool.retire_device(device), 0);
            assert_eq!(Rc::strong_count(&object), 1);
            assert_eq!(pool.live, 1);
            assert_eq!(pool.owner(number.into()), None);
            stale.push(number);
        }
        let new = pool.insert_for(9, Rc::new(9));
        assert!(!stale.contains(&new));
        for id in stale {
            assert!(pool.retired(id.into()));
            assert!(pool.take(id.into()).is_none());
            assert!(!pool.retired(id.into()));
            // Only the delivery of the stale wrapper's cleanup unlocks the slot.
            assert_eq!(pool.insert_for(10, Rc::new(10)), id);
            assert_eq!(pool.retire_device(1), 0);
            assert_eq!(pool.owner(id.into()), Some(10));
        }
        assert_eq!(pool.live, 10);
        assert_eq!(pool.owner(survivor.into()), Some(0));
        assert_eq!(pool.owner(new.into()), Some(9));
    }

    #[test]
    fn late_pipeline_result_does_not_repopulate_a_retired_pool() {
        let mut pool = Slab::<Rc<u32>, u32>::new();
        let late = Rc::new(1);
        assert_eq!(pool.complete(1, true, late.clone()), None);
        assert_eq!(Rc::strong_count(&late), 1);
        assert_eq!(pool.live, 0);
        let id = pool.complete(2, false, Rc::new(2)).unwrap();
        assert_eq!(pool.owner(id.into()), Some(2));
        assert_eq!(pool.retire_device(2), 1);
        assert_eq!(pool.complete(2, true, late.clone()), None);
        assert!(pool.retired(id.into()));
        assert_eq!(pool.live, 0);
    }

    #[test]
    fn a_picture_is_turned_over_by_its_rows() {
        let mut three = vec![1, 1, 2, 2, 3, 3];
        turn_over(&mut three, 2);
        assert_eq!(three, [3, 3, 2, 2, 1, 1]);
        let mut two = vec![1, 2];
        turn_over(&mut two, 1);
        assert_eq!(two, [2, 1]);
        turn_over(&mut [], 0);
    }
}
