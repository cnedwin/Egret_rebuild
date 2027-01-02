// SPDX-License-Identifier: Apache-2.0
//! The V8 isolate and the native bridge. The bridge exposes the same operation
//! names as the iOS JavaScriptCore bridge (GameHost.m), so the shared
//! runtime-sdk/project scene runs unchanged.
use crate::assets::Assets;
use crate::audio::Audio;
use crate::clipboard::Clipboard;
use crate::images;
use crate::render2d::Renderer2D;
use crate::room::Room;
use crate::save::SaveStore;
use crate::text::TextRaster;
use crate::typing::Field;
use std::cell::RefCell;
use std::cmp::Reverse;
use std::collections::{BinaryHeap, HashMap};
use std::rc::Rc;
use std::time::Instant;

/// Put before the engine's list of missing capabilities when a game needs
/// World3D on a device that cannot draw it.
pub const WORLD3D_NEEDED: &str = "This game draws 3D scenes with World3D, which needs Direct3D 12 or Vulkan \
    (Metal on macOS). The graphics back end in use cannot draw them; on the GL compatibility tier only 2D games run. \
    Updating the graphics driver may make Direct3D 12 or Vulkan available.";
/// The same, for the dialog of a player whose system is in Chinese.
pub const WORLD3D_NEEDED_ZH: &str = "这个游戏用 World3D 绘制 3D 场景，需要 Direct3D 12 或 Vulkan（macOS 上为 Metal）。\
    当前使用的图形接口画不了这些场景；GL 兼容档只能运行 2D 游戏。更新显卡驱动后也许就能使用 Direct3D 12 或 Vulkan。";

/// Says first what a player can do when a game needs World3D that the device
/// in use cannot draw, then gives the engine's message unchanged.
pub fn explain_failure(message: String, world3d: bool) -> String {
    if world3d || !message.contains("unsupported capabilities: world3d") {
        return message;
    }
    format!("{WORLD3D_NEEDED}\n\n{message}")
}

pub struct HostState {
    pub start: Instant,
    timers: BinaryHeap<Reverse<(u64, u64, i32)>>,
    timer_generation: HashMap<i32, u64>,
    timer_sequence: u64,
    pub ready: Option<(u32, u32)>,
    pub failure: Option<String>,
    pub closed: Option<String>,
    pub renderer: Option<Renderer2D>,
    /// Bytes of pictures that stay on the graphics card between frames.
    pub texture_budget: u64,
    pub assets: Assets,
    pub save: Option<SaveStore>,
    pub audio: Audio,
    pub text: TextRaster,
    pub diagnostics: bool,
    pub logs: Vec<String>,
    /// A fixed-step clock in milliseconds, advanced by the headless loop, in
    /// place of wall time: the same inputs then draw the same frames.
    pub virtual_ms: Option<f64>,
    /// Raster pixels per logical pixel for game text, fixed before the game
    /// starts; the other native hosts use two.
    pub text_density: f64,
    /// The GPU draws World3D, so the scene may declare it.
    pub world3d: bool,
    /// The RSDK player network, when the prepared scene lists its origins.
    pub network: Option<crate::net::Network>,
    /// The scene's network mailbox holds requests or cancellations to collect.
    pub network_wake: bool,
    /// The shape the game last asked the mouse to have, by its name in CSS,
    /// and whether the window has yet to show it.
    pub cursor: Option<String>,
    pub cursor_asked: bool,
    /// The text field that the input method of the system types in, or none.
    pub field: Option<Field>,
    pub clipboard: Clipboard,
    /// What the window has for a game that fills it, or none for a game that
    /// is shown as it was designed, with bars.
    pub room: Option<Room>,
}

impl HostState {
    /// `inline_audio` loads sound clips on the spot instead of on a worker
    /// thread, as offscreen runs do so that the same inputs give the same mix.
    pub fn new(assets: Assets, save: Option<SaveStore>, diagnostics: bool, inline_audio: bool) -> Self {
        Self {
            start: Instant::now(), timers: BinaryHeap::new(), timer_generation: HashMap::new(), timer_sequence: 0,
            ready: None, failure: None, closed: None, renderer: None, assets, save, audio: Audio::new(inline_audio),
            text: TextRaster::new(), diagnostics, logs: Vec::new(), virtual_ms: None, text_density: 2.0, world3d: false,
            network: None, network_wake: false, cursor: None, cursor_asked: false, field: None,
            clipboard: Clipboard::own(None), room: None,
            texture_budget: crate::memory::texture_budget(crate::memory::physical_memory()),
        }
    }
    pub fn now_ms(&self) -> f64 {
        self.virtual_ms.unwrap_or_else(|| self.start.elapsed().as_secs_f64() * 1000.0)
    }
    /// Whole milliseconds on the timer clock.
    pub fn clock_ms(&self) -> u64 {
        self.now_ms() as u64
    }
    fn fail(&mut self, message: String) {
        if self.failure.is_none() {
            let message = explain_failure(message, self.world3d);
            eprintln!("egret: {message}");
            self.failure = Some(message);
        }
    }
    /// The earliest timer deadline in milliseconds since start.
    pub fn next_timer(&self) -> Option<u64> {
        self.timers.peek().map(|Reverse((due, _, _))| *due)
    }
    fn take_due(&mut self, now: u64) -> Option<i32> {
        while let Some(Reverse((due, sequence, id))) = self.timers.peek().copied() {
            if due > now {
                return None;
            }
            self.timers.pop();
            if self.timer_generation.get(&id) == Some(&sequence) {
                self.timer_generation.remove(&id);
                return Some(id);
            }
        }
        None
    }
}

type Shared = Rc<RefCell<HostState>>;

/// The stack (or message) of the exception caught by a TryCatch scope.
macro_rules! exception_text {
    ($tc:expr) => {{
        let caught = $tc.stack_trace().or_else(|| $tc.exception());
        match caught {
            Some(value) => value.to_rust_string_lossy($tc),
            None => String::from("JavaScript execution terminated"),
        }
    }};
}

fn shared(scope: &mut v8::PinScope) -> Shared {
    scope.get_slot::<Shared>().expect("host state slot").clone()
}

fn number(scope: &mut v8::PinScope, args: &v8::FunctionCallbackArguments, index: i32) -> Option<f64> {
    let value = args.get(index);
    if !value.is_number() {
        return None;
    }
    value.number_value(scope).filter(|n| n.is_finite())
}

fn integer(scope: &mut v8::PinScope, args: &v8::FunctionCallbackArguments, index: i32) -> Option<i64> {
    number(scope, args, index).filter(|n| n.fract() == 0.0 && n.abs() <= 9007199254740991.0).map(|n| n as i64)
}

fn string(scope: &mut v8::PinScope, args: &v8::FunctionCallbackArguments, index: i32) -> Option<String> {
    let value = args.get(index);
    if !value.is_string() {
        return None;
    }
    Some(value.to_rust_string_lossy(scope))
}

/// UTF-16 length of a JS string argument, for host limits stated in code units.
fn utf16_length(scope: &mut v8::PinScope, args: &v8::FunctionCallbackArguments, index: i32) -> Option<usize> {
    let value = args.get(index);
    if !value.is_string() {
        return None;
    }
    let text = value.to_string(scope)?;
    Some(text.length())
}

/// Borrow the bytes of an ArrayBuffer or ArrayBufferView argument.
fn with_bytes<R>(value: v8::Local<v8::Value>, limit: usize, f: impl FnOnce(&[u8]) -> R) -> Option<R> {
    if let Ok(buffer) = v8::Local::<v8::ArrayBuffer>::try_from(value) {
        let length = buffer.byte_length();
        if length > limit {
            return None;
        }
        let bytes = match buffer.data() {
            Some(data) if length > 0 => unsafe { std::slice::from_raw_parts(data.as_ptr() as *const u8, length) },
            _ => &[],
        };
        return Some(f(bytes));
    }
    if let Ok(view) = v8::Local::<v8::ArrayBufferView>::try_from(value) {
        let length = view.byte_length();
        if length > limit {
            return None;
        }
        let data = view.data();
        let bytes = if data.is_null() || length == 0 { &[][..] } else {
            unsafe { std::slice::from_raw_parts(data as *const u8, length) }
        };
        return Some(f(bytes));
    }
    None
}

fn uint8_array<'s>(scope: &mut v8::PinScope<'s, '_>, bytes: Vec<u8>) -> v8::Local<'s, v8::Value> {
    let length = bytes.len();
    let store = v8::ArrayBuffer::new_backing_store_from_vec(bytes).make_shared();
    let buffer = v8::ArrayBuffer::with_backing_store(scope, &store);
    v8::Uint8Array::new(scope, buffer, 0, length).expect("Uint8Array").into()
}

fn js_string<'s>(scope: &mut v8::PinScope<'s, '_>, text: &str) -> v8::Local<'s, v8::Value> {
    v8::String::new(scope, text).expect("string").into()
}

fn set_property(scope: &mut v8::PinScope, object: v8::Local<v8::Object>, name: &str, value: v8::Local<v8::Value>) {
    let key = v8::String::new(scope, name).expect("key");
    object.set(scope, key.into(), value);
}

fn parse_json<'s>(scope: &mut v8::PinScope<'s, '_>, text: &str) -> Option<v8::Local<'s, v8::Value>> {
    let source = v8::String::new(scope, text)?;
    v8::json::parse(scope, source)
}

// ---- Bridge operations --------------------------------------------------------

fn bridge_now(scope: &mut v8::PinScope, _args: v8::FunctionCallbackArguments, mut rv: v8::ReturnValue) {
    let state = shared(scope);
    let now = state.borrow().now_ms();
    rv.set_double(now);
}

fn bridge_text_density(scope: &mut v8::PinScope, _args: v8::FunctionCallbackArguments, mut rv: v8::ReturnValue) {
    let state = shared(scope);
    let density = state.borrow().text_density;
    rv.set_double(density);
}

fn bridge_schedule(scope: &mut v8::PinScope, args: v8::FunctionCallbackArguments, _rv: v8::ReturnValue) {
    let (Some(id), Some(delay)) = (integer(scope, &args, 0), integer(scope, &args, 1)) else { return };
    let state = shared(scope);
    let mut state = state.borrow_mut();
    let due = state.clock_ms() + delay.clamp(0, 0x7fffffff) as u64;
    state.timer_sequence += 1;
    let sequence = state.timer_sequence;
    state.timer_generation.insert(id as i32, sequence);
    state.timers.push(Reverse((due, sequence, id as i32)));
}

fn bridge_cancel(scope: &mut v8::PinScope, args: v8::FunctionCallbackArguments, _rv: v8::ReturnValue) {
    let Some(id) = integer(scope, &args, 0) else { return };
    shared(scope).borrow_mut().timer_generation.remove(&(id as i32));
}

fn bridge_ready(scope: &mut v8::PinScope, args: v8::FunctionCallbackArguments, _rv: v8::ReturnValue) {
    let (Some(width), Some(height)) = (integer(scope, &args, 0), integer(scope, &args, 1)) else {
        shared(scope).borrow_mut().fail("Invalid game dimensions".into());
        return;
    };
    let state = shared(scope);
    let mut state = state.borrow_mut();
    if !(1..=16384).contains(&width) || !(1..=16384).contains(&height) {
        state.fail("Invalid game dimensions".into());
        return;
    }
    state.ready = Some((width as u32, height as u32));
}

fn bridge_fail(scope: &mut v8::PinScope, args: v8::FunctionCallbackArguments, _rv: v8::ReturnValue) {
    let message = args.get(0).to_rust_string_lossy(scope);
    shared(scope).borrow_mut().fail(message);
}

fn bridge_closed(scope: &mut v8::PinScope, args: v8::FunctionCallbackArguments, _rv: v8::ReturnValue) {
    let value = args.get(0);
    let text = if value.is_undefined() { "undefined".to_string() } else {
        v8::json::stringify(scope, value).map(|text| text.to_rust_string_lossy(scope)).unwrap_or_default()
    };
    shared(scope).borrow_mut().closed = Some(text);
}

fn bridge_log(scope: &mut v8::PinScope, args: v8::FunctionCallbackArguments, _rv: v8::ReturnValue) {
    let mut parts = Vec::new();
    for index in 0..args.length() {
        parts.push(args.get(index).to_rust_string_lossy(scope));
    }
    let line = parts.join(" ");
    eprintln!("[js] {line}");
    let state = shared(scope);
    let mut state = state.borrow_mut();
    if state.logs.len() < 1000 {
        state.logs.push(line);
    }
}

fn bridge_upload(scope: &mut v8::PinScope, args: v8::FunctionCallbackArguments, mut rv: v8::ReturnValue) {
    let (Some(slot), Some(width), Some(height)) = (integer(scope, &args, 0), integer(scope, &args, 1), integer(scope, &args, 2))
    else { return rv.set_bool(false) };
    let state = shared(scope);
    let mut state = state.borrow_mut();
    let Some(renderer) = state.renderer.as_mut() else { return rv.set_bool(false) };
    if slot < 0 || width < 0 || height < 0 {
        return rv.set_bool(false);
    }
    // World3D pages also keep every level: an sRGB colour view, a linear data copy.
    let (world_color, world_data) = (args.get(4).is_true(), args.get(5).is_true());
    let accepted = with_bytes(args.get(3), 64 * 1024 * 1024,
        |pixels| renderer.upload(slot as u32, width as u32, height as u32, pixels, world_color, world_data)).unwrap_or(false);
    rv.set_bool(accepted);
}

/// How much of pictures stays on the graphics card between frames.
fn bridge_texture_budget(scope: &mut v8::PinScope, _args: v8::FunctionCallbackArguments, mut rv: v8::ReturnValue) {
    let state = shared(scope);
    let budget = state.borrow().texture_budget;
    rv.set_double(budget as f64);
}
/// How much one frame may need.
fn bridge_texture_limit(_scope: &mut v8::PinScope, _args: v8::FunctionCallbackArguments, mut rv: v8::ReturnValue) {
    rv.set_double(crate::render2d::TEXTURE_LIMIT as f64);
}

fn bridge_release(scope: &mut v8::PinScope, args: v8::FunctionCallbackArguments, mut rv: v8::ReturnValue) {
    let Some(slot) = integer(scope, &args, 0) else { return rv.set_bool(false) };
    let state = shared(scope);
    let mut state = state.borrow_mut();
    let accepted = (0..=255).contains(&slot) && state.renderer.as_mut().is_some_and(|renderer| renderer.release(slot as u32));
    rv.set_bool(accepted);
}

fn bridge_decode_image(scope: &mut v8::PinScope, args: v8::FunctionCallbackArguments, mut rv: v8::ReturnValue) {
    let decoded = with_bytes(args.get(0), 16 * 1024 * 1024, images::decode).flatten();
    let Some(image) = decoded else { return rv.set_null() };
    let object = v8::Object::new(scope);
    let width = v8::Number::new(scope, image.width as f64).into();
    let height = v8::Number::new(scope, image.height as f64).into();
    let pixels = uint8_array(scope, image.pixels);
    set_property(scope, object, "width", width);
    set_property(scope, object, "height", height);
    set_property(scope, object, "pixels", pixels);
    rv.set(object.into());
}

fn bridge_set_cursor(scope: &mut v8::PinScope, args: v8::FunctionCallbackArguments, _rv: v8::ReturnValue) {
    let Some(name) = string(scope, &args, 0).filter(|name| name.len() <= 32) else { return };
    let state = shared(scope);
    let mut state = state.borrow_mut();
    state.cursor = Some(name);
    state.cursor_asked = true;
}

fn bridge_text_input_version(_scope: &mut v8::PinScope, _args: v8::FunctionCallbackArguments, mut rv: v8::ReturnValue) {
    rv.set_uint32(1);
}
/// The modifier of the shortcuts of this system, as a key event names it.
fn bridge_command_key(scope: &mut v8::PinScope, _args: v8::FunctionCallbackArguments, mut rv: v8::ReturnValue) {
    rv.set(js_string(scope, if cfg!(target_os = "macos") { "metaKey" } else { "ctrlKey" }));
}
/// The text field that is typed in and the place of its caret, or with 0 none.
fn bridge_text_input(scope: &mut v8::PinScope, args: v8::FunctionCallbackArguments, _rv: v8::ReturnValue) {
    let id = integer(scope, &args, 0).and_then(|id| i32::try_from(id).ok()).filter(|id| *id > 0);
    let mut side = |index| number(scope, &args, index);
    let field = id.zip(side(1)).zip(side(2)).zip(side(3)).zip(side(4))
        .map(|((((id, x), y), width), height)| Field { id, x, y, width, height });
    shared(scope).borrow_mut().field = field;
}
fn bridge_clipboard_read(scope: &mut v8::PinScope, _args: v8::FunctionCallbackArguments, mut rv: v8::ReturnValue) {
    let text = shared(scope).borrow_mut().clipboard.read();
    if let Some(text) = text {
        rv.set(js_string(scope, &text));
    }
}
fn bridge_clipboard_write(scope: &mut v8::PinScope, args: v8::FunctionCallbackArguments, mut rv: v8::ReturnValue) {
    let text = string(scope, &args, 0);
    let is_written = text.is_some_and(|text| shared(scope).borrow_mut().clipboard.write(&text));
    rv.set_bool(is_written);
}

fn bridge_viewport_version(scope: &mut v8::PinScope, _args: v8::FunctionCallbackArguments, mut rv: v8::ReturnValue) {
    rv.set_uint32(shared(scope).borrow().room.is_some() as u32);
}
fn bridge_viewport(scope: &mut v8::PinScope, _args: v8::FunctionCallbackArguments, mut rv: v8::ReturnValue) {
    let text = shared(scope).borrow().room.as_ref().map_or("null".to_string(), Room::json);
    rv.set(js_string(scope, &text));
}
/// Tells whether the game keeps clear of what covers the edges of a screen,
/// which nothing does in a window, then the colour around it and its shape.
fn bridge_fill_view(scope: &mut v8::PinScope, args: v8::FunctionCallbackArguments, _rv: v8::ReturnValue) {
    let bars = integer(scope, &args, 1).and_then(|color| u32::try_from(color).ok()).unwrap_or(0);
    let shape = number(scope, &args, 2).unwrap_or(0.0);
    if let Some(room) = shared(scope).borrow_mut().room.as_mut() {
        room.fill(shape, bars);
    }
}

fn bridge_network_version(scope: &mut v8::PinScope, _args: v8::FunctionCallbackArguments, mut rv: v8::ReturnValue) {
    rv.set_uint32(shared(scope).borrow().network.is_some() as u32);
}
/// Only a mark: the next pump collects the mailbox, outside this call.
fn bridge_network_wake(scope: &mut v8::PinScope, _args: v8::FunctionCallbackArguments, _rv: v8::ReturnValue) {
    shared(scope).borrow_mut().network_wake = true;
}
fn bridge_network_close(scope: &mut v8::PinScope, _args: v8::FunctionCallbackArguments, _rv: v8::ReturnValue) {
    if let Some(network) = shared(scope).borrow_mut().network.as_mut() {
        network.close();
    }
}
fn bridge_mask_version(_scope: &mut v8::PinScope, _args: v8::FunctionCallbackArguments, mut rv: v8::ReturnValue) {
    rv.set_uint32(unsafe { crate::ffi::egret_frame2d_project_mask_version() });
}
fn bridge_clip_version(_scope: &mut v8::PinScope, _args: v8::FunctionCallbackArguments, mut rv: v8::ReturnValue) {
    // This host implements EGR7's per-draw and final-effect affine coverage.
    rv.set_uint32(unsafe { crate::ffi::egret_frame2d_project_clip_version() }.min(1));
}
fn bridge_tint_version(_scope: &mut v8::PinScope, _args: v8::FunctionCallbackArguments, mut rv: v8::ReturnValue) {
    // Version 2 draws the erasers of a group.
    rv.set_uint32(unsafe { crate::ffi::egret_frame2d_project_tint_version() }.min(2));
}
/// World3D versions are 0 on a GPU that does not draw World3D: the GL
/// compatibility tier then declares 2D only.
fn world_version(scope: &mut v8::PinScope, version: u32) -> u32 {
    if shared(scope).borrow().world3d { version } else { 0 }
}
fn bridge_world_instancing(scope: &mut v8::PinScope, _args: v8::FunctionCallbackArguments, mut rv: v8::ReturnValue) {
    let version = unsafe { crate::ffi::egret_world3d_instancing_version() };
    rv.set_uint32(world_version(scope, version));
}
fn bridge_world_mixed(scope: &mut v8::PinScope, _args: v8::FunctionCallbackArguments, mut rv: v8::ReturnValue) {
    let version = unsafe { crate::ffi::egret_world3d_mixed_materials_version() };
    rv.set_uint32(world_version(scope, version));
}
fn bridge_world_composable(scope: &mut v8::PinScope, _args: v8::FunctionCallbackArguments, mut rv: v8::ReturnValue) {
    // The renderer implements composable features through thin transmission.
    let version = unsafe { crate::ffi::egret_world3d_composable_version() }.min(20);
    rv.set_uint32(world_version(scope, version));
}
fn bridge_world_samplers(scope: &mut v8::PinScope, _args: v8::FunctionCallbackArguments, mut rv: v8::ReturnValue) {
    let version = unsafe { crate::ffi::egret_world3d_adaptive_sampler_version() };
    rv.set_uint32(world_version(scope, version));
}
fn bridge_world_segments(scope: &mut v8::PinScope, _args: v8::FunctionCallbackArguments, mut rv: v8::ReturnValue) {
    let version = unsafe { crate::ffi::egret_world3d_segmented_geometry_version() };
    rv.set_uint32(world_version(scope, version));
}
fn bridge_frame_version(_scope: &mut v8::PinScope, _args: v8::FunctionCallbackArguments, mut rv: v8::ReturnValue) {
    let tint = unsafe { crate::ffi::egret_frame2d_project_tint_version() };
    let clip = unsafe { crate::ffi::egret_frame2d_project_clip_version() };
    let shader = unsafe { crate::ffi::egret_frame2d_project_shader_version() };
    rv.set_uint32(if shader >= 1 { 9 } else if tint >= 1 { 8 } else if clip >= 1 { 7 } else { 6 });
}

/// Version 1 draws objects and filters with custom shaders, which the scene registers in the language of `shader2dLanguage`.
fn bridge_shader_version(_scope: &mut v8::PinScope, _args: v8::FunctionCallbackArguments, mut rv: v8::ReturnValue) {
    rv.set_uint32(unsafe { crate::ffi::egret_frame2d_project_shader_version() }.min(1));
}
fn bridge_shader_language(scope: &mut v8::PinScope, _args: v8::FunctionCallbackArguments, mut rv: v8::ReturnValue) {
    rv.set(v8::String::new(scope, "wgsl").unwrap().into());
}
/// `shader2d(number, description)`: the description is what `portable-shaders.mjs` writes.
fn bridge_shader(scope: &mut v8::PinScope, args: v8::FunctionCallbackArguments, mut rv: v8::ReturnValue) {
    let (Some(number), Some(text)) = (integer(scope, &args, 0), string(scope, &args, 1)) else { return rv.set_bool(false) };
    let state = shared(scope);
    let mut state = state.borrow_mut();
    let result = state.renderer.as_mut().map(|renderer| renderer.shaders().register(number as u32, &text));
    if let Some(Err(error)) = &result {
        eprintln!("egret: {error}");
    }
    rv.set_bool(matches!(result, Some(Ok(()))));
}
/// `shader2dState(number, blend)`: 0 while it is built, which the first question begins, 1 when it draws, 2 when it cannot.
fn bridge_shader_state(scope: &mut v8::PinScope, args: v8::FunctionCallbackArguments, mut rv: v8::ReturnValue) {
    let (Some(number), Some(blend)) = (integer(scope, &args, 0), integer(scope, &args, 1)) else { return rv.set_uint32(2) };
    let state = shared(scope);
    let mut state = state.borrow_mut();
    rv.set_uint32(state.renderer.as_mut().map_or(2, |renderer| renderer.shaders().state(number as u32, blend as usize) as u32));
}
fn bridge_shader_log(scope: &mut v8::PinScope, args: v8::FunctionCallbackArguments, mut rv: v8::ReturnValue) {
    let number = integer(scope, &args, 0).unwrap_or(0);
    let state = shared(scope);
    let log = state.borrow_mut().renderer.as_mut().map_or("{}".to_string(), |renderer| renderer.shaders().log(number as u32));
    if let Some(log) = v8::String::new(scope, &log) {
        rv.set(log.into());
    }
}
fn bridge_shader_release(scope: &mut v8::PinScope, args: v8::FunctionCallbackArguments, _rv: v8::ReturnValue) {
    let number = integer(scope, &args, 0).unwrap_or(0);
    if let Some(renderer) = shared(scope).borrow_mut().renderer.as_mut() {
        renderer.shaders().release(number as u32);
    }
}

fn read_start(scope: &mut v8::PinScope, args: &v8::FunctionCallbackArguments, format: &str, range: bool) -> bool {
    let (Some(id), Some(path)) = (integer(scope, args, 0), string(scope, args, 1)) else { return false };
    let range = if range {
        let (Some(offset), Some(length)) = (integer(scope, args, 2), integer(scope, args, 3)) else { return false };
        Some((offset, length))
    } else {
        None
    };
    if !(1..=0x7fffffff).contains(&id) {
        return false;
    }
    shared(scope).borrow_mut().assets.start(id as i32, &path, format, range)
}

fn bridge_read_text(scope: &mut v8::PinScope, args: v8::FunctionCallbackArguments, mut rv: v8::ReturnValue) {
    let accepted = read_start(scope, &args, "text", false);
    rv.set_bool(accepted);
}
fn bridge_read_bytes(scope: &mut v8::PinScope, args: v8::FunctionCallbackArguments, mut rv: v8::ReturnValue) {
    let accepted = read_start(scope, &args, "bytes", false);
    rv.set_bool(accepted);
}
fn bridge_open_chunks(scope: &mut v8::PinScope, args: v8::FunctionCallbackArguments, mut rv: v8::ReturnValue) {
    let accepted = read_start(scope, &args, "chunks", false);
    rv.set_bool(accepted);
}
fn bridge_open_range_chunks(scope: &mut v8::PinScope, args: v8::FunctionCallbackArguments, mut rv: v8::ReturnValue) {
    let accepted = read_start(scope, &args, "chunks", true);
    rv.set_bool(accepted);
}
fn bridge_next_chunk(scope: &mut v8::PinScope, args: v8::FunctionCallbackArguments, mut rv: v8::ReturnValue) {
    let Some(id) = integer(scope, &args, 0) else { return rv.set_bool(false) };
    let accepted = shared(scope).borrow_mut().assets.next(id as i32);
    rv.set_bool(accepted);
}
fn bridge_take_text(scope: &mut v8::PinScope, args: v8::FunctionCallbackArguments, mut rv: v8::ReturnValue) {
    let Some(id) = integer(scope, &args, 0) else { return rv.set_undefined() };
    let text = shared(scope).borrow_mut().assets.take_text(id as i32);
    match text {
        Some(text) => {
            let value = js_string(scope, &text);
            rv.set(value);
        }
        None => rv.set_undefined(),
    }
}
fn bridge_take_bytes(scope: &mut v8::PinScope, args: v8::FunctionCallbackArguments, mut rv: v8::ReturnValue) {
    let Some(id) = integer(scope, &args, 0) else { return rv.set_undefined() };
    let bytes = shared(scope).borrow_mut().assets.take_bytes(id as i32);
    match bytes {
        Some(bytes) => {
            let value = uint8_array(scope, bytes);
            rv.set(value);
        }
        None => rv.set_undefined(),
    }
}
fn bridge_cancel_read(scope: &mut v8::PinScope, args: v8::FunctionCallbackArguments, _rv: v8::ReturnValue) {
    if let Some(id) = integer(scope, &args, 0) {
        shared(scope).borrow_mut().assets.cancel(id as i32);
    }
}

fn bridge_languages(scope: &mut v8::PinScope, _args: v8::FunctionCallbackArguments, mut rv: v8::ReturnValue) {
    let value = js_string(scope, &crate::languages::preferred());
    rv.set(value);
}
pub(crate) fn queue_commit(scope: &mut v8::PinScope, args: v8::FunctionCallbackArguments, mut rv: v8::ReturnValue) {
    let submit = || {
        let mut text = |i, limit| {
            utf16_length(scope, &args, i).filter(|n| *n <= limit).ok_or("invalid")?;
            string(scope, &args, i).ok_or("invalid")
        };
        let job = crate::save_queue::Job {
            key: text(0, 256)?,
            value: text(1, 1024 * 1024)?,
            expected: text(2, crate::save_queue::MAX_BYTES)?,
        };
        let state = shared(scope);
        let mut state = state.borrow_mut();
        let store = state.save.as_mut().ok_or("failed")?;
        store.enqueue(job)
    };
    let mut submit = submit;
    match submit() {
        Ok(id) => rv.set_uint32(id),
        Err(reason) => rv.set(js_string(scope, reason).into()),
    }
}

fn bridge_save_read(scope: &mut v8::PinScope, args: v8::FunctionCallbackArguments, mut rv: v8::ReturnValue) {
    let _save = egret_runtime_native::save_timing::start(egret_runtime_native::save_timing::Part::Read);
    let units = utf16_length(scope, &args, 0);
    let key = string(scope, &args, 0);
    let state = shared(scope);
    let reply = match (key, units, state.borrow().save.as_ref()) {
        (Some(key), Some(units), Some(store)) if (1..=256).contains(&units) => store.read(&key),
        _ => "{\"error\":\"read-refused\"}".to_string(),
    };
    let value = js_string(scope, &reply);
    rv.set(value);
}
fn bridge_save_write(scope: &mut v8::PinScope, args: v8::FunctionCallbackArguments, mut rv: v8::ReturnValue) {
    let _save = egret_runtime_native::save_timing::start(egret_runtime_native::save_timing::Part::Write);
    let key_units = utf16_length(scope, &args, 0);
    let value_units = utf16_length(scope, &args, 1);
    let key = string(scope, &args, 0);
    let value = string(scope, &args, 1);
    let state = shared(scope);
    let accepted = match (key, key_units, value, value_units, state.borrow().save.as_ref()) {
        (Some(key), Some(key_units), Some(value), Some(value_units), Some(store))
            if (1..=256).contains(&key_units) && value_units <= 1024 * 1024 => store.write(&key, &value),
        _ => false,
    };
    rv.set_bool(accepted);
}
fn bridge_save_remove(scope: &mut v8::PinScope, args: v8::FunctionCallbackArguments, mut rv: v8::ReturnValue) {
    let _save = egret_runtime_native::save_timing::start(egret_runtime_native::save_timing::Part::Remove);
    let units = utf16_length(scope, &args, 0);
    let key = string(scope, &args, 0);
    let state = shared(scope);
    let accepted = match (key, units, state.borrow().save.as_ref()) {
        (Some(key), Some(units), Some(store)) if (1..=256).contains(&units) => store.remove(&key),
        _ => false,
    };
    rv.set_bool(accepted);
}

/// A voice id from the scene: a positive 32-bit integer.
fn voice_id(scope: &mut v8::PinScope, args: &v8::FunctionCallbackArguments) -> Option<i32> {
    integer(scope, args, 0).and_then(|id| i32::try_from(id).ok()).filter(|&id| id > 0)
}
/// A level in [0, 1] or a pan in [-1, 1], as the mixer takes them.
fn unit(scope: &mut v8::PinScope, args: &v8::FunctionCallbackArguments, index: i32, low: f64) -> Option<f32> {
    number(scope, args, index).filter(|value| (low..=1.0).contains(value)).map(|value| value as f32)
}

fn bridge_audio_play(scope: &mut v8::PinScope, args: v8::FunctionCallbackArguments, mut rv: v8::ReturnValue) {
    let path = string(scope, &args, 0).filter(|path| (1..=512).contains(&path.len()));
    let first = integer(scope, &args, 1).and_then(|value| u32::try_from(value).ok());
    let count = integer(scope, &args, 2).and_then(|value| u32::try_from(value).ok());
    let looped = args.get(3).boolean_value(scope);
    let (gain, pan) = (unit(scope, &args, 4, 0.0), unit(scope, &args, 5, -1.0));
    let (Some(path), Some(first), Some(count), Some(gain), Some(pan)) = (path, first, count, gain, pan) else {
        return rv.set_int32(0);
    };
    let state = shared(scope);
    let mut state = state.borrow_mut();
    let file = state.assets.locate(&path);
    let voice = state.audio.play(file, &path, first, count, looped, gain, pan);
    rv.set_int32(voice);
}
fn bridge_audio_gain(scope: &mut v8::PinScope, args: v8::FunctionCallbackArguments, mut rv: v8::ReturnValue) {
    let (Some(voice), Some(value)) = (voice_id(scope, &args), unit(scope, &args, 1, 0.0)) else { return rv.set_bool(false) };
    let changed = shared(scope).borrow().audio.gain(voice, value);
    rv.set_bool(changed);
}
fn bridge_audio_stop(scope: &mut v8::PinScope, args: v8::FunctionCallbackArguments, mut rv: v8::ReturnValue) {
    let Some(voice) = voice_id(scope, &args) else { return rv.set_bool(false) };
    let stopped = shared(scope).borrow().audio.stop(voice);
    rv.set_bool(stopped);
}
fn bridge_audio_alive(scope: &mut v8::PinScope, args: v8::FunctionCallbackArguments, mut rv: v8::ReturnValue) {
    let Some(voice) = voice_id(scope, &args) else { return rv.set_bool(false) };
    let alive = shared(scope).borrow().audio.alive(voice);
    rv.set_bool(alive);
}
fn bridge_audio_master(scope: &mut v8::PinScope, args: v8::FunctionCallbackArguments, mut rv: v8::ReturnValue) {
    let Some(value) = unit(scope, &args, 0, 0.0) else { return rv.set_bool(false) };
    let changed = shared(scope).borrow().audio.master(value);
    rv.set_bool(changed);
}
/// Version 1 of voices with a speed and a place to start from.
fn bridge_audio_voice_version(_scope: &mut v8::PinScope, _args: v8::FunctionCallbackArguments, mut rv: v8::ReturnValue) {
    rv.set_int32(1);
}
fn bridge_audio_voice(scope: &mut v8::PinScope, args: v8::FunctionCallbackArguments, mut rv: v8::ReturnValue) {
    let path = string(scope, &args, 0).filter(|path| (1..=128).contains(&path.len()));
    let first = integer(scope, &args, 1).and_then(|value| u32::try_from(value).ok());
    let count = integer(scope, &args, 2).and_then(|value| u32::try_from(value).ok());
    let start = number(scope, &args, 3);
    let looped = args.get(4).boolean_value(scope);
    let (gain, pan) = (unit(scope, &args, 5, 0.0), unit(scope, &args, 6, -1.0));
    let speed = number(scope, &args, 7);
    let (Some(path), Some(first), Some(count), Some(start), Some(gain), Some(pan), Some(speed)) =
        (path, first, count, start, gain, pan, speed) else {
        return rv.set_int32(0);
    };
    let state = shared(scope);
    let mut state = state.borrow_mut();
    let file = state.assets.locate(&path);
    let voice = state.audio.voice(file, &path, crate::audio::Cue { first, count, start, looped, gain, pan, speed });
    rv.set_int32(voice);
}
fn bridge_audio_voice_begin(scope: &mut v8::PinScope, _args: v8::FunctionCallbackArguments, mut rv: v8::ReturnValue) {
    let begun = shared(scope).borrow().audio.begin();
    rv.set_bool(begun);
}
fn bridge_audio_voice_gain(scope: &mut v8::PinScope, args: v8::FunctionCallbackArguments, mut rv: v8::ReturnValue) {
    let voice = integer(scope, &args, 0).and_then(|id| u32::try_from(id).ok());
    let (value, seconds) = (unit(scope, &args, 1, 0.0), number(scope, &args, 2));
    let (Some(voice), Some(value), Some(seconds)) = (voice, value, seconds) else { return rv.set_bool(false) };
    let changed = shared(scope).borrow().audio.fade(voice, value, seconds as f32);
    rv.set_bool(changed);
}
fn bridge_audio_voice_rate(scope: &mut v8::PinScope, args: v8::FunctionCallbackArguments, mut rv: v8::ReturnValue) {
    let (Some(voice), Some(value)) = (voice_id(scope, &args), number(scope, &args, 1)) else { return rv.set_bool(false) };
    let changed = shared(scope).borrow().audio.speed(voice as u32, value);
    rv.set_bool(changed);
}
fn bridge_audio_voice_pan(scope: &mut v8::PinScope, args: v8::FunctionCallbackArguments, mut rv: v8::ReturnValue) {
    let (Some(voice), Some(value)) = (voice_id(scope, &args), unit(scope, &args, 1, -1.0)) else { return rv.set_bool(false) };
    let changed = shared(scope).borrow().audio.pan(voice as u32, value);
    rv.set_bool(changed);
}
fn bridge_audio_voice_position(scope: &mut v8::PinScope, args: v8::FunctionCallbackArguments, mut rv: v8::ReturnValue) {
    let Some(voice) = voice_id(scope, &args) else { return rv.set_double(-1.0) };
    let place = shared(scope).borrow().audio.position(voice as u32);
    rv.set_double(place);
}
/// A sound the game made itself, by its name and the bytes of a WAV file.
fn bridge_audio_store(scope: &mut v8::PinScope, args: v8::FunctionCallbackArguments, mut rv: v8::ReturnValue) {
    let Some(name) = string(scope, &args, 0).filter(|name| name.len() <= 128) else { return rv.set_bool(false) };
    let state = shared(scope);
    let stored = with_bytes(args.get(1), 16 << 20, |wave| state.borrow_mut().audio.store(&name, wave));
    rv.set_bool(stored == Some(true));
}
fn bridge_audio_forget(scope: &mut v8::PinScope, args: v8::FunctionCallbackArguments, mut rv: v8::ReturnValue) {
    let Some(name) = string(scope, &args, 0).filter(|name| name.len() <= 128) else { return rv.set_bool(false) };
    let forgotten = shared(scope).borrow().audio.forget(&name);
    rv.set_bool(forgotten);
}
/// The mixer's stereo-linked limiter: on with its five settings, or off.
fn bridge_audio_limiter(scope: &mut v8::PinScope, args: v8::FunctionCallbackArguments, mut rv: v8::ReturnValue) {
    let enabled = args.get(0).boolean_value(scope);
    let mut settings = [0f32; 5];
    for (index, slot) in settings.iter_mut().enumerate() {
        let Some(value) = number(scope, &args, index as i32 + 1).filter(|value| value.is_finite()) else {
            return rv.set_bool(false);
        };
        *slot = value as f32;
    }
    let changed = shared(scope).borrow().audio.limiter(enabled, settings);
    rv.set_bool(changed);
}

fn bridge_request_script_group(_scope: &mut v8::PinScope, _args: v8::FunctionCallbackArguments, mut rv: v8::ReturnValue) {
    rv.set_bool(false);
}

fn bridge_rasterize_glyphs(scope: &mut v8::PinScope, args: v8::FunctionCallbackArguments, mut rv: v8::ReturnValue) {
    let (Some(characters), Some(cell), Some(size)) = (string(scope, &args, 0), integer(scope, &args, 1), integer(scope, &args, 2))
    else { return rv.set_bool(false) };
    let Ok(buffer) = v8::Local::<v8::ArrayBuffer>::try_from(args.get(3)) else { return rv.set_bool(false) };
    let length = buffer.byte_length();
    let Some(data) = buffer.data() else { return rv.set_bool(false) };
    let target = unsafe { std::slice::from_raw_parts_mut(data.as_ptr() as *mut u8, length) };
    let state = shared(scope);
    let accepted = state.borrow_mut().text.rasterize_glyphs(&characters, cell as i32, size as i32, target);
    rv.set_bool(accepted);
}

fn bridge_measure_runs(scope: &mut v8::PinScope, args: v8::FunctionCallbackArguments, mut rv: v8::ReturnValue) {
    let Some(json) = string(scope, &args, 0) else { return rv.set_null() };
    let state = shared(scope);
    let reply = state.borrow_mut().text.measure_runs(&json);
    match reply.and_then(|reply| parse_json(scope, &reply)) {
        Some(value) => rv.set(value),
        None => rv.set_null(),
    }
}

fn bridge_measure_ink_runs(scope: &mut v8::PinScope, args: v8::FunctionCallbackArguments, mut rv: v8::ReturnValue) {
    let Some(json) = string(scope, &args, 0) else { return rv.set_null() };
    let state = shared(scope);
    let reply = state.borrow_mut().text.measure_ink_runs(&json);
    match reply.and_then(|reply| parse_json(scope, &reply)) {
        Some(value) => rv.set(value),
        None => rv.set_null(),
    }
}

fn bridge_draw_runs(scope: &mut v8::PinScope, args: v8::FunctionCallbackArguments, mut rv: v8::ReturnValue) {
    let (Some(width), Some(height), Some(json)) = (integer(scope, &args, 0), integer(scope, &args, 1), string(scope, &args, 2))
    else { return rv.set_null() };
    if !(1..=4096).contains(&width) || !(1..=4096).contains(&height) {
        return rv.set_null();
    }
    let state = shared(scope);
    let pixels = state.borrow_mut().text.draw_runs(width as u32, height as u32, &json);
    let Some(pixels) = pixels else { return rv.set_null() };
    let object = v8::Object::new(scope);
    let width = v8::Number::new(scope, width as f64).into();
    let height = v8::Number::new(scope, height as f64).into();
    let pixels = uint8_array(scope, pixels);
    set_property(scope, object, "width", width);
    set_property(scope, object, "height", height);
    set_property(scope, object, "pixels", pixels);
    rv.set(object.into());
}

fn bridge_grapheme_ends(scope: &mut v8::PinScope, args: v8::FunctionCallbackArguments, mut rv: v8::ReturnValue) {
    let value = args.get(0);
    if !value.is_string() {
        return rv.set_null();
    }
    let Some(text) = value.to_string(scope) else { return rv.set_null() };
    let length = text.length();
    let mut units = vec![0u16; length];
    text.write_v2(scope, 0, &mut units, v8::WriteFlags::empty());
    let Some(ends) = crate::text::grapheme_ends(&units) else { return rv.set_null() };
    let values: Vec<v8::Local<v8::Value>> = ends.iter().map(|end| v8::Number::new(scope, *end as f64).into()).collect();
    let array = v8::Array::new_with_elements(scope, &values);
    rv.set(array.into());
}

// ---- Runtime --------------------------------------------------------------------

pub enum Arg {
    Number(f64),
    Text(String),
    Bool(bool),
    /// A JSON text passed to JavaScript as the parsed value.
    Json(String),
}

pub struct Runtime {
    prepared: Option<v8::Global<v8::UnboundScript>>,
    isolate: v8::OwnedIsolate,
    context: v8::Global<v8::Context>,
    pub state: Shared,
    pub packet: Vec<u8>,
}

static V8_INIT: std::sync::Once = std::sync::Once::new();

/// A 4 MiB young-generation limit keeps the committed heap near what the game
/// uses (about 50 MiB instead of 120 MiB for a Wing template over 1800
/// frames) at no measurable frame cost. Caller flags follow and win.
const DEFAULT_V8_FLAGS: &str = "--max-semi-space-size=4";

pub fn initialize_v8(flags: Option<&str>) {
    V8_INIT.call_once(|| {
        v8::V8::set_flags_from_string(DEFAULT_V8_FLAGS);
        if let Some(flags) = flags {
            v8::V8::set_flags_from_string(flags);
        }
        let platform = v8::new_default_platform(0, false).make_shared();
        v8::V8::initialize_platform(platform);
        v8::V8::initialize();
    });
}

/// Parse the game on the page thread while Windows opens the adapter.
pub struct Prepared {
    script: v8::Global<v8::UnboundScript>,
    isolate: v8::OwnedIsolate,
}

impl Prepared {
    #[cfg(windows)]
    pub fn parse(source: &str, flags: Option<&str>) -> Result<Self, String> {
        initialize_v8(flags);
        let mut isolate = v8::Isolate::new(v8::CreateParams::default());
        let script = {
            v8::scope!(let scope, &mut isolate);
            let context = v8::Context::new(scope, Default::default());
            let scope = &mut v8::ContextScope::new(scope, context);
            v8::tc_scope!(let tc, scope);
            let code = v8::String::new(tc, source).ok_or("script source too large")?;
            let resource = v8::String::new(tc, "scene.js").unwrap().into();
            let origin = v8::ScriptOrigin::new(tc, resource, 0, 0, false, 0, None, false, false, false, None);
            let Some(script) = v8::Script::compile(tc, code, Some(&origin)) else {
                return Err(format!("scene.js: {}", exception_text!(tc)));
            };
            let unbound = script.get_unbound_script(tc);
            v8::Global::new(tc, unbound)
        };
        Ok(Self { script, isolate })
    }

    pub fn install(self, state: HostState) -> Runtime {
        let mut runtime = Runtime::attach(state, self.isolate);
        runtime.prepared = Some(self.script);
        runtime
    }
}

impl Runtime {
    pub fn new(state: HostState, v8_flags: Option<&str>) -> Self {
        initialize_v8(v8_flags);
        Self::attach(state, v8::Isolate::new(v8::CreateParams::default()))
    }

    fn attach(state: HostState, mut isolate: v8::OwnedIsolate) -> Self {
        isolate.set_microtasks_policy(v8::MicrotasksPolicy::Explicit);
        let state = Rc::new(RefCell::new(state));
        isolate.set_slot(state.clone());
        let context = {
            v8::scope!(let scope, &mut isolate);
            let context = v8::Context::new(scope, Default::default());
            let scope = &mut v8::ContextScope::new(scope, context);
            let bridge = v8::Object::new(scope);
            // V8 callbacks must be zero-sized function items, so each one is
            // registered through the macro rather than a table of pointers.
            macro_rules! install {
                ($($name:literal => $callback:ident),* $(,)?) => {$({
                    let function = v8::Function::new(scope, $callback).expect("bridge function");
                    let key = v8::String::new(scope, $name).unwrap();
                    bridge.set(scope, key.into(), function.into());
                })*};
            }
            install!(
                "now" => bridge_now, "schedule" => bridge_schedule, "cancel" => bridge_cancel,
                "ready" => bridge_ready, "fail" => bridge_fail, "failure" => bridge_fail, "closed" => bridge_closed,
                "log" => bridge_log, "upload" => bridge_upload, "release" => bridge_release,
                "decodeImage" => bridge_decode_image,
                "textureBudget" => bridge_texture_budget, "textureLimit" => bridge_texture_limit,
                "projectMaskVersion" => bridge_mask_version, "projectClipVersion" => bridge_clip_version,
                "projectTintVersion" => bridge_tint_version, "projectShaderVersion" => bridge_shader_version,
                "shader2dLanguage" => bridge_shader_language, "shader2d" => bridge_shader, "shader2dState" => bridge_shader_state,
                "shader2dLog" => bridge_shader_log, "releaseShader2d" => bridge_shader_release,
                "projectFrameVersion" => bridge_frame_version,
                "worldInstancingVersion" => bridge_world_instancing, "worldMixedMaterialsVersion" => bridge_world_mixed,
                "worldComposableVersion" => bridge_world_composable, "worldAdaptiveSamplerVersion" => bridge_world_samplers,
                "worldSegmentedGeometryVersion" => bridge_world_segments,
                "readText" => bridge_read_text, "readBytes" => bridge_read_bytes, "openChunks" => bridge_open_chunks,
                "openRangeChunks" => bridge_open_range_chunks, "nextChunk" => bridge_next_chunk,
                "takeTextResult" => bridge_take_text, "takeBytesResult" => bridge_take_bytes,
                "cancelReadText" => bridge_cancel_read,
                "languages" => bridge_languages,
                "saveRead" => bridge_save_read, "saveWrite" => bridge_save_write, "saveRemove" => bridge_save_remove,
                "audioPlay" => bridge_audio_play, "audioGain" => bridge_audio_gain, "audioStop" => bridge_audio_stop,
                "audioAlive" => bridge_audio_alive, "audioMaster" => bridge_audio_master,
                "audioLimiter" => bridge_audio_limiter,
                "audioVoiceVersion" => bridge_audio_voice_version, "audioVoice" => bridge_audio_voice,
                "audioVoiceBegin" => bridge_audio_voice_begin, "audioVoiceGain" => bridge_audio_voice_gain,
                "audioVoiceRate" => bridge_audio_voice_rate, "audioVoicePan" => bridge_audio_voice_pan,
                "audioVoicePosition" => bridge_audio_voice_position,
                "audioStore" => bridge_audio_store, "audioForget" => bridge_audio_forget,
                "requestScriptGroup" => bridge_request_script_group,
                "rasterizeGlyphs" => bridge_rasterize_glyphs, "measureTextRuns" => bridge_measure_runs,
                "measureTextInkRuns" => bridge_measure_ink_runs, "drawTextRuns" => bridge_draw_runs,
                "textGraphemeEnds" => bridge_grapheme_ends, "textDensity" => bridge_text_density,
                "networkVersion" => bridge_network_version, "networkWake" => bridge_network_wake,
                "networkClose" => bridge_network_close, "setCursor" => bridge_set_cursor,
                "textInputVersion" => bridge_text_input_version, "textInput" => bridge_text_input,
                "commandKey" => bridge_command_key, "clipboardRead" => bridge_clipboard_read,
                "clipboardWrite" => bridge_clipboard_write,
                "projectViewportVersion" => bridge_viewport_version, "projectViewport" => bridge_viewport,
                "fillView" => bridge_fill_view,
            );
            let diagnostics = v8::Boolean::new(scope, state.borrow().diagnostics);
            set_property(scope, bridge, "diagnostics", diagnostics.into());
            let global = context.global(scope);
            for name in ["EgretNativePlayer", "EgretDesktop"] {
                let key = v8::String::new(scope, name).unwrap();
                global.set(scope, key.into(), bridge.into());
            }
            v8::Global::new(scope, context)
        };
        Self { prepared: None, isolate, context, state, packet: Vec::new() }
    }

    fn report(&self, message: String) -> String {
        self.state.borrow_mut().fail(message.clone());
        message
    }

    /// Bind only after the bootstrap, the WebGPU bridge and the real window
    /// have been installed. Parsing alone never runs game code.
    pub fn run_prepared(&mut self) -> Option<Result<(), String>> {
        let script = self.prepared.take()?;
        let result = {
            v8::scope!(let scope, &mut self.isolate);
            let context = v8::Local::new(scope, &self.context);
            let scope = &mut v8::ContextScope::new(scope, context);
            v8::tc_scope!(let tc, scope);
            let bound = v8::Local::new(tc, &script).bind_to_current_context(tc);
            match bound.run(tc) {
                Some(_) => Ok(()),
                None => Err(exception_text!(tc)),
            }
        };
        self.checkpoint();
        Some(result.map_err(|message| self.report(format!("scene.js: {message}"))))
    }

    /// Evaluate a classic script, then drain the microtask queue.
    pub fn run_script(&mut self, name: &str, source: &str) -> Result<(), String> {
        let result = {
            v8::scope!(let scope, &mut self.isolate);
            let context = v8::Local::new(scope, &self.context);
            let scope = &mut v8::ContextScope::new(scope, context);
            v8::tc_scope!(let tc, scope);
            let code = v8::String::new(tc, source).ok_or("script source too large")?;
            let resource = v8::String::new(tc, name).unwrap().into();
            let origin = v8::ScriptOrigin::new(tc, resource, 0, 0, false, 0, None, false, false, false, None);
            match v8::Script::compile(tc, code, Some(&origin)).and_then(|script| script.run(tc)) {
                Some(_) => Ok(()),
                None => Err(exception_text!(tc)),
            }
        };
        self.checkpoint();
        result.map_err(|message| self.report(format!("{name}: {message}")))
    }

    /// Runs `work` with the global object, to give scripts more than the bridge.
    pub fn with_global<R>(&mut self, work: impl FnOnce(&mut v8::PinScope, v8::Local<v8::Object>) -> R) -> R {
        v8::scope!(let scope, &mut self.isolate);
        let context = v8::Local::new(scope, &self.context);
        let scope = &mut v8::ContextScope::new(scope, context);
        let global = context.global(scope);
        work(scope, global)
    }

    /// Runs the tasks that V8 left for this thread, such as telling a
    /// FinalizationRegistry what was collected.
    pub fn run_platform_tasks(&mut self) {
        let platform = v8::V8::get_current_platform();
        while v8::Platform::pump_message_loop(&platform, &self.isolate, false) {}
        self.checkpoint();
    }

    pub fn checkpoint(&mut self) {
        v8::scope!(let scope, &mut self.isolate);
        let context = v8::Local::new(scope, &self.context);
        let scope = &mut v8::ContextScope::new(scope, context);
        scope.perform_microtask_checkpoint();
    }

    /// Call a method of `globalThis[object]`. `extract` sees the returned value.
    fn call<R>(&mut self, object: &str, method: &str, args: &[Arg],
        extract: impl FnOnce(&mut v8::PinScope, v8::Local<v8::Value>) -> R) -> Result<R, String> {
        let result = {
            v8::scope!(let scope, &mut self.isolate);
            let context = v8::Local::new(scope, &self.context);
            let scope = &mut v8::ContextScope::new(scope, context);
            v8::tc_scope!(let tc, scope);
            let global = context.global(tc);
            let key = v8::String::new(tc, object).unwrap();
            let target = global.get(tc, key.into()).and_then(|value| v8::Local::<v8::Object>::try_from(value).ok());
            match target {
                None => Err(format!("{object} is not installed")),
                Some(target) => {
                    let key = v8::String::new(tc, method).unwrap();
                    let function = target.get(tc, key.into()).and_then(|value| v8::Local::<v8::Function>::try_from(value).ok());
                    match function {
                        None => Err(format!("{object}.{method} is not a function")),
                        Some(function) => {
                            let values: Vec<v8::Local<v8::Value>> = args.iter().map(|arg| match arg {
                                Arg::Number(n) => v8::Number::new(tc, *n).into(),
                                Arg::Text(text) => v8::String::new(tc, text).unwrap().into(),
                                Arg::Bool(b) => v8::Boolean::new(tc, *b).into(),
                                Arg::Json(text) => parse_json(tc, text).unwrap_or_else(|| v8::undefined(tc).into()),
                            }).collect();
                            match function.call(tc, target.into(), &values) {
                                Some(value) => Ok(extract(tc, value)),
                                None => Err(exception_text!(tc)),
                            }
                        }
                    }
                }
            }
        };
        let _checkpoint = egret_runtime_native::save_timing::start(egret_runtime_native::save_timing::Part::Checkpoint);
        self.checkpoint();
        result.map_err(|message| self.report(format!("{object}.{method}: {message}")))
    }

    /// Whether the scene has a method. One that was prepared for an older
    /// host has fewer of them, which is no failure.
    pub fn scene_has(&mut self, method: &str) -> bool {
        v8::scope!(let scope, &mut self.isolate);
        let context = v8::Local::new(scope, &self.context);
        let scope = &mut v8::ContextScope::new(scope, context);
        let global = context.global(scope);
        let key = v8::String::new(scope, "EgretDesktopScene").unwrap();
        let scene = global.get(scope, key.into()).and_then(|value| v8::Local::<v8::Object>::try_from(value).ok());
        let key = v8::String::new(scope, method).unwrap();
        scene.and_then(|scene| scene.get(scope, key.into())).is_some_and(|value| value.is_function())
    }

    pub fn call_bool(&mut self, object: &str, method: &str, args: &[Arg]) -> Result<bool, String> {
        self.call(object, method, args, |_, value| value.is_true())
    }

    /// Keep cancellation of the platform's default action separate from
    /// explicit application acknowledgement. Older scenes only report the former.
    pub fn control_key(&mut self, args: &[Arg]) -> Result<(bool, bool), String> {
        if !self.scene_has("controlKey") {
            return self.call_bool("EgretDesktopScene", "keyEvent", args).map(|taken| (taken, false));
        }
        let flags = self.call("EgretDesktopScene", "controlKey", args, |scope, value| {
            if value.is_uint32() { value.uint32_value(scope) } else { None }
        })?;
        match flags {
            Some(bits @ 0..=3) => Ok((bits & 1 != 0, bits & 2 != 0)),
            _ => Err("Invalid control key receipt".into()),
        }
    }

    pub fn call_void(&mut self, object: &str, method: &str, args: &[Arg]) -> Result<(), String> {
        self.call(object, method, args, |_, _| ())
    }

    /// Capture one frame packet into `self.packet`.
    pub fn frame(&mut self, index: u32, epoch: u32, confirmed: i64) -> Result<(), String> {
        let mut packet = std::mem::take(&mut self.packet);
        packet.clear();
        let result = self.call("EgretDesktopScene", "frame",
            &[Arg::Number(index as f64), Arg::Number(epoch as f64), Arg::Number(confirmed as f64)],
            |_, value| with_bytes(value, 2 * 1024 * 1024, |bytes| packet.extend_from_slice(bytes)).is_some());
        self.packet = packet;
        match result {
            Ok(true) => Ok(()),
            Ok(false) => Err(self.report("frame did not return a packet within 2 MiB".into())),
            Err(error) => Err(error),
        }
    }

    /// Call a scene method that returns at most `limit` bytes: a World3D
    /// geometry batch or a recovered full frame.
    pub fn scene_bytes(&mut self, method: &str, args: &[Arg], limit: usize) -> Result<Vec<u8>, String> {
        let mut bytes = Vec::new();
        let returned = self.call("EgretDesktopScene", method, args,
            |_, value| with_bytes(value, limit, |data| bytes.extend_from_slice(data)).is_some())?;
        if returned { Ok(bytes) } else { Err(self.report(format!("{method} did not return bytes within {limit}"))) }
    }

    /// Fire due timers and deliver asset completions. Returns true if any JS ran.
    pub fn pump(&mut self) -> bool {
        self.pump_with_timers(None)
    }

    /// Dispatch at most one live timer due on the current clock. A callback
    /// may schedule another timer, but only the caller can take it.
    pub fn fire_due_timer(&mut self, timed: Option<&mut dyn FnMut(i32, f64)>) -> Result<bool, String> {
        let now = self.state.borrow().clock_ms();
        let due = self.state.borrow_mut().take_due(now);
        let Some(id) = due else { return Ok(false) };
        let start = timed.as_ref().map(|_| Instant::now());
        let result = self.call_void("EgretRuntimeTasks", "fire", &[Arg::Number(id as f64)]);
        if let (Some(callback), Some(start)) = (timed, start) {
            callback(id, crate::ms(start.elapsed()));
        }
        result.map(|_| true)
    }

    /// Observe timer callbacks, including their promise continuations, only when profiling.
    pub fn pump_with_timers(&mut self, mut timed: Option<&mut dyn FnMut(i32, f64)>) -> bool {
        let mut ran = false;
        loop {
            let result = match timed.as_mut() {
                Some(callback) => self.fire_due_timer(Some(&mut **callback)),
                None => self.fire_due_timer(None),
            };
            match result {
                Ok(true) => ran = true,
                Ok(false) => break,
                Err(_) => return true, // call_void recorded the failure
            }
        }
        loop {
            let completion = self.state.borrow_mut().assets.next_completion();
            let Some((id, status)) = completion else { break };
            ran = true;
            if self.call_void("EgretDesktopScene", "textResult", &[Arg::Number(id as f64), Arg::Text(status)]).is_err() {
                return ran;
            }
        }
        if self.state.borrow().network.is_some() {
            ran |= self.pump_network();
        }
        self.state.borrow_mut().audio.settle();
        ran
    }

    /// Hand the scene's network requests to the provider and its replies to
    /// the scene until neither side has more, so a read of a packet that is
    /// already queued is answered within this pump.
    fn pump_network(&mut self) -> bool {
        let mut ran = false;
        for _ in 0..64 {
            if std::mem::take(&mut self.state.borrow_mut().network_wake) {
                ran = true;
                let jobs = self.call("EgretDesktopScene", "networkRequests", &[],
                    |scope, value| value.is_string().then(|| value.to_rust_string_lossy(scope)));
                let Ok(jobs) = jobs else { return ran };
                let mut state = self.state.borrow_mut();
                if let (Some(jobs), Some(network)) = (jobs, state.network.as_mut()) {
                    if let Err(error) = network.dispatch(&jobs) {
                        eprintln!("egret: network mailbox: {error}");
                    }
                }
            }
            let replies = {
                let mut state = self.state.borrow_mut();
                let Some(network) = state.network.as_mut() else { return ran };
                network.poll();
                network.take_replies()
            };
            if replies.is_empty() && !self.state.borrow().network_wake {
                break;
            }
            for (id, ok, text) in replies {
                ran = true;
                let args = [Arg::Number(id as f64), Arg::Bool(ok), Arg::Text(text)];
                if self.call_void("EgretDesktopScene", "networkResult", &args).is_err() {
                    return ran;
                }
            }
        }
        ran
    }

    /// Used, committed and physical heap bytes, then malloced and external bytes.
    pub fn heap(&mut self) -> [usize; 5] {
        let s = self.isolate.get_heap_statistics();
        [s.used_heap_size(), s.total_heap_size(), s.total_physical_size(), s.malloced_memory(), s.external_memory()]
    }
}

#[cfg(test)]
#[test]
fn idle_timer_can_schedule_a_second_callback_for_the_original_deadline() {
    let assets = Assets::open(std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("src").as_path()).unwrap();
    let mut state = HostState::new(assets, None, false, true);
    state.virtual_ms = Some(100.0);
    let mut runtime = Runtime::new(state, None);
    runtime.run_script("setup.js", r#"
        globalThis.events = [];
        globalThis.EgretRuntimeTasks = {
            fire(id) {
                events.push(id);
                if (id === 1) {
                    EgretDesktop.schedule(2, 5);
                    EgretDesktop.schedule(3, 11);
                }
            }
        };
        EgretDesktop.schedule(1, 0);
    "#).unwrap();
    assert!(runtime.fire_due_timer(None).unwrap());
    runtime.state.borrow_mut().virtual_ms = Some(104.0);
    assert!(!runtime.pump());
    runtime.state.borrow_mut().virtual_ms = Some(110.0);
    assert!(runtime.pump());
    runtime.run_script("deadline.js", "if (events.join() !== '1,2') throw Error('timer order')").unwrap();
    assert_eq!(runtime.state.borrow().next_timer(), Some(111));
}

#[cfg(test)]
#[test]
fn one_due_timer_respects_cancellation_order_microtasks_and_future_deadlines() {
    // Freeze just the timer queue's clock to avoid any dependency on test machine speed.
    let assets = Assets::open(std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("src").as_path()).unwrap();
    let mut state = HostState::new(assets, None, false, true);
    state.virtual_ms = Some(10.0);
    let mut runtime = Runtime::new(state, None);
    runtime.run_script("timer.js", r#"
        globalThis.seen = [];
        globalThis.EgretRuntimeTasks = {
            fire(id) {
                seen.push(id);
                if (id === 2) {
                    EgretDesktop.schedule(5, 0);
                    Promise.resolve().then(() => EgretDesktop.cancel(3));
                }
                if (id === 9) throw Error('timer exception');
            }
        };
        EgretDesktop.schedule(1, 0);
        EgretDesktop.cancel(1);
        EgretDesktop.schedule(2, 0);
        EgretDesktop.schedule(3, 0);
        EgretDesktop.schedule(4, 0);
        EgretDesktop.schedule(9, 1);
    "#).unwrap();
    let mut timed = Vec::new();
    assert!(runtime.fire_due_timer(Some(&mut |id, ms| timed.push((id, ms)))).unwrap());
    assert_eq!(timed.len(), 1);
    assert_eq!(timed[0].0, 2);
    assert!(timed[0].1.is_finite() && timed[0].1 >= 0.0);
    runtime.run_script("one.js", "if (seen.join() !== '2') throw Error('more than one')").unwrap();
    assert!(runtime.pump());
    runtime.run_script("rest.js", "if (seen.join() !== '2,4,5') throw Error('order')").unwrap();
    assert!(!runtime.fire_due_timer(None).unwrap());
    runtime.state.borrow_mut().virtual_ms = Some(11.0);
    assert!(runtime.fire_due_timer(None).unwrap_err().contains("timer exception"));
    assert!(runtime.state.borrow().failure.is_some());
}
