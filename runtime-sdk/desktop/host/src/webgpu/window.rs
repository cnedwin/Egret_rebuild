// SPDX-License-Identifier: Apache-2.0
//! A window for a scene with the browser renderer. The canvas fills it, and
//! the display sets the pace of the frames, as it does for a page.
use super::canvas::Presenter;
use super::run::{tell_key, Session};
use crate::{control, gpu, icon, js, pads, pointer, typing, Measure, Options, SceneFile};
use std::cell::{Cell, RefCell};
use std::rc::Rc;
use std::sync::Arc;
use std::time::{Duration, Instant};
use winit::application::ApplicationHandler;
use winit::event::{DeviceEvent, DeviceId, ElementState, WindowEvent};
use winit::event_loop::{ActiveEventLoop, ControlFlow, EventLoop, EventLoopProxy};
use winit::keyboard::{ModifiersState, PhysicalKey};
use winit::window::{CursorGrabMode, CursorIcon, Fullscreen, Window, WindowId};

/// The page keeps the pointer in one place. While the system holds it,
/// only raw device deltas turn the camera. Combine them between deliveries.
#[derive(Default)]
struct MouseLock {
    active: Cell<bool>,
    loading: Cell<bool>,
    motion: Cell<(f64, f64)>,
}

impl MouseLock {
    fn moved(&self, by: (f64, f64)) {
        if self.active.get() && by.0.is_finite() && by.1.is_finite() {
            let (x, y) = self.motion.get();
            self.motion.set((x + by.0, y + by.1));
        }
    }

    fn change(&self, active: bool) {
        self.active.set(active);
        self.motion.take();
    }

    fn release(&self, window: &Window, visible: bool) {
        if self.active.get() {
            self.change(false);
            let _ = window.set_cursor_grab(CursorGrabMode::None);
            window.set_cursor_visible(visible);
        }
    }
}

/// Only a window session installs this slot. A headless page cannot grab the mouse or change a window.
struct PageWindow(Arc<Window>, Rc<MouseLock>);

// Do not change the monitor's video mode. Leaving is allowed even if
// focus moved elsewhere while the compositor was switching the window.
fn change_fullscreen(enter: bool, focused: bool, visible: Option<bool>, apply: impl FnOnce(Option<Fullscreen>)) -> bool {
    if enter && (!focused || visible == Some(false)) {
        return false;
    }
    apply(enter.then_some(Fullscreen::Borderless(None)));
    true
}

/// With no argument read the window's state. A compositor may apply a request later.
pub(super) fn call_fullscreen(scope: &mut v8::PinScope, args: v8::FunctionCallbackArguments, mut rv: v8::ReturnValue) {
    let Some(PageWindow(window, lock)) = scope.get_slot::<PageWindow>() else { return };
    if args.length() == 0 {
        return rv.set_bool(window.fullscreen().is_some());
    }
    rv.set_bool(change_fullscreen(args.get(0).is_true(), !lock.loading.get() && control::foreground(window), window.is_visible(), |mode| window.set_fullscreen(mode)));
}

pub(super) fn call_pointer_lock(scope: &mut v8::PinScope, args: v8::FunctionCallbackArguments, mut rv: v8::ReturnValue) {
    let Some(PageWindow(window, lock)) = scope.get_slot::<PageWindow>() else { return };
    if !args.get(0).is_true() {
        let host = scope.get_slot::<Rc<RefCell<js::HostState>>>().expect("host state");
        lock.release(window, host.borrow().cursor.as_deref() != Some("none"));
    } else if !lock.active.get() {
        // Some systems (notably X11) offer confinement only. Raw motion still
        // comes from the device there, even at the edge of the window.
        if lock.loading.get() || !control::foreground(window) || window.is_visible() == Some(false)
            || window.set_cursor_grab(CursorGrabMode::Locked)
                .or_else(|_| window.set_cursor_grab(CursorGrabMode::Confined)).is_err()
        {
            return rv.set_bool(false);
        }
        window.set_cursor_visible(false);
        lock.change(true);
    }
    rv.set_bool(true);
}

/// Calls to queue.present, not GPU completion or monitor scanout. Retain a
/// bounded tail of frame numbers, even for a game that never stops.
#[derive(Default)]
pub(super) struct Presents {
    calls: u64,
    fresh: u64,
    before_ready: u64,
    seen: Option<u64>,
    source: Option<u32>,
    changed: bool,
    recent: std::collections::VecDeque<Presentation>,
}

struct Presentation {
    call: u64,
    frame: Option<u32>,
    source: Option<u32>,
    repeated: bool,
}

impl Presents {
    /// Note the source before acquiring the surface. If acquisition fails,
    /// a later present can still show this frame for the first time.
    fn observe(&mut self, revision: u64, frame: Option<u32>) {
        if self.seen != Some(revision) {
            self.seen = Some(revision);
            self.source = frame;
            self.changed = true;
        }
    }

    fn presented(&mut self, frame: Option<u32>) {
        self.calls += 1;
        self.before_ready += u64::from(frame.is_none());
        let repeated = !std::mem::take(&mut self.changed);
        self.fresh += u64::from(!repeated);
        if self.recent.len() == 256 {
            self.recent.pop_front();
        }
        self.recent.push_back(Presentation { call: self.calls, frame, source: self.source, repeated });
    }

    pub(super) fn json(&self) -> String {
        let number = |value: Option<u32>| value.map_or_else(|| "null".to_string(), |n| n.to_string());
        let recent = self.recent.iter().map(|entry| format!(
            r#"{{"call":{},"frame":{},"sourceFrame":{},"repeated":{}}}"#,
            entry.call, number(entry.frame), number(entry.source), entry.repeated
        )).collect::<Vec<_>>().join(",");
        format!(r#"{{"calls":{},"fresh":{},"repeats":{},"beforeReady":{},"recent":[{}]}}"#,
            self.calls, self.fresh, self.calls - self.fresh, self.before_ready, recent)
    }
}

/// The page gives cursor coordinates in CSS pixels. One of those occupies
/// exactly scale_factor physical pixels, even on a fractional-DPI display.
fn caret_area(field: typing::Field, density: f64) -> ((i32, i32), (u32, u32)) {
    field.seen(pointer::Place { x: 0.0, y: 0.0, width: density, height: density }, (1, 1))
}

/// An ordinary key already carries its text. Some Mac input methods give
/// different text for that same keystroke, or a whole string instead.
fn direct_text(typed: Option<String>, key: &str) -> Option<String> {
    typed.filter(|text| *text != key || text.chars().nth(1).is_some())
}

// Windows sends no coordinates with a button event. Keep the latest position
// for the first click, without forwarding any gesture from the loading card.
fn loading_pointer(mouse: &mut pointer::Mouse, position: Option<(f64, f64)>) {
    *mouse = pointer::Mouse::default();
    if let Some(at) = position { mouse.anchor(at); }
}

fn needs_configuration(previous: Option<(u32, u32)>, size: (u32, u32), new_device: bool) -> bool {
    new_device || previous != Some(size)
}

#[cfg(windows)]
mod splash;

#[cfg(any(windows, test))]
fn card_expired(ready_for_ms: f64) -> bool {
    ready_for_ms >= 3000.0
}

fn can_reveal(presented: bool, expired: bool, hidden: bool, closing: bool) -> bool {
    (presented || expired) && !hidden && !closing
}

type Opened = (gpu::Gpu, Option<wgpu::Surface<'static>>);

#[cfg(windows)]
struct Opening {
    started: Instant,
    result: std::sync::mpsc::Receiver<Result<Opened, String>>,
    source: Option<js::Prepared>,
    cancelled: bool,
}

struct App {
    #[cfg(windows)]
    opening: Option<Opening>,
    options: Options,
    control: Option<control::Control>,
    scene: SceneFile,
    process_start: Instant,
    /// The least time between two frames, for a scene with a frame rate of
    /// its own or a window without vertical sync.
    interval: Option<Duration>,
    next_frame: Instant,
    window: Option<Arc<Window>>,
    gpu: Option<gpu::Gpu>,
    surface: Option<wgpu::Surface<'static>>,
    config: Option<wgpu::SurfaceConfiguration>,
    /// The device that the window was set up with, and what draws into it.
    presenter: Option<(wgpu::Device, Presenter)>,
    session: Option<Session>,
    ready: bool,
    mouse: pointer::Mouse,
    lock: Rc<MouseLock>,
    notch: (f64, f64),
    keys_down: Vec<String>,
    modifiers: ModifiersState,
    method: typing::Method,
    caret: Option<((i32, i32), (u32, u32))>,
    pads: pads::Pads,
    focused: bool,
    occluded: bool,
    minimized: bool,
    paused: bool,
    closing: Option<Instant>,
    /// When to show a window that has nothing to show yet.
    reveal: Option<Instant>,
    #[cfg(windows)]
    splash: Option<splash::Splash>,
    proxy: EventLoopProxy<()>,
    measure: Measure,
    failure: Option<String>,
    ended: bool,
}

pub fn run_window(options: Options, scene: SceneFile, process_start: Instant) -> i32 {
    let control = match control::Control::open(&options) {
        Ok(control) => control,
        Err(error) => {
            eprintln!("egret: {error}");
            return 1;
        }
    };
    let event_loop = match EventLoop::new() {
        Ok(event_loop) => event_loop,
        Err(error) => {
            eprintln!("egret: event loop: {error}");
            return 1;
        }
    };
    let pads = pads::Pads::open();
    let measure = Measure {
        pad_reader: Some(if pads.reading() { "gilrs" } else { "none" }), pad_error: pads.error.clone(), ..Measure::default()
    };
    let paced = scene.frame_rate_set.then(|| Duration::from_secs_f64(1.0 / scene.frame_rate));
    let mut app = App {
        #[cfg(windows)]
        opening: None,
        options, control, scene, process_start, interval: paced, next_frame: Instant::now(), window: None, gpu: None, surface: None, config: None,
        presenter: None, session: None, ready: false, mouse: pointer::Mouse::default(), lock: Rc::default(), notch: pointer::notch(), keys_down: Vec::new(),
        method: typing::Method::default(), caret: None,
        modifiers: ModifiersState::empty(), pads, focused: false, occluded: false, minimized: false, paused: false, closing: None, reveal: None,
        #[cfg(windows)]
        splash: None,
        proxy: event_loop.create_proxy(), measure, failure: None, ended: false,
    };
    if let Err(error) = event_loop.run_app(&mut app) {
        eprintln!("egret: {error}");
        app.failure.get_or_insert(error.to_string());
    }
    let failure = app.failure.take();
    let (dialog, title) = (app.options.dialog, app.scene.title.take().unwrap_or_else(|| "Egret".into()));
    drop(app);
    match failure {
        Some(failure) => {
            if dialog {
                crate::show_failure(&failure, &title);
            }
            1
        }
        None => 0,
    }
}

impl App {
    fn fail(&mut self, event_loop: &ActiveEventLoop, error: String) {
        eprintln!("egret: {error}");
        self.failure.get_or_insert(error);
        self.end(event_loop);
    }

    fn request_close(&mut self, event_loop: &ActiveEventLoop) {
        #[cfg(windows)]
        if let Some(job) = self.opening.as_mut() {
            job.cancelled = true;
            if let Some(window) = &self.window { window.set_visible(false); }
            drop(self.splash.take());
            return;
        }
        self.unlock();
        let Some(session) = self.session.as_mut() else { return self.end(event_loop) };
        if let Err(error) = control::begin_window_close(&mut session.runtime, &mut self.closing) {
            if self.control.is_some() { self.fail(event_loop, error); } else { self.end(event_loop); }
        }
    }

    fn end(&mut self, event_loop: &ActiveEventLoop) {
        event_loop.exit();
        if std::mem::replace(&mut self.ended, true) {
            return;
        }
        if let Some(window) = self.window.as_ref() {
            self.lock.release(window, true);
        }
        #[cfg(windows)]
        drop(self.splash.take());
        if let Some(ctl) = self.control.as_mut() {
            self.measure.control_keys.observe(self.focused, self.paused);
            ctl.cancel(&mut self.measure);
        }
        if let Some(session) = self.session.as_mut() {
            if let Err(error) = session.finish_saves() { self.failure.get_or_insert(error); }
        }
        self.measure.webgpu = self.session.as_ref().map(Session::describe);
        let shown = self.session.as_ref().and_then(|session| session.page.shown_size());
        let text = crate::report(&self.options, self.gpu.as_ref(), self.session.as_mut().map(|session| &mut session.runtime),
            &self.measure, self.scene.size, shown, self.failure.as_deref());
        crate::finish(&self.options, text);
    }

    /// The window in points, and the pixels of a point.
    fn size(&self) -> Option<((f64, f64), f64)> {
        let window = self.window.as_ref()?;
        let (size, ratio) = (window.inner_size(), window.scale_factor());
        (size.width > 0 && size.height > 0).then_some(((size.width as f64 / ratio, size.height as f64 / ratio), ratio))
    }

    /// The whole window, while the scene hears of the mouse.
    fn place(&self) -> Option<pointer::Place> {
        let size = self.window.as_ref()?.inner_size();
        (self.ready && !self.lock.loading.get() && !self.paused && self.closing.is_none() && size.width > 0 && size.height > 0)
            .then_some(pointer::Place { x: 0.0, y: 0.0, width: size.width as f64, height: size.height as f64 })
    }

    fn resized(&mut self, event_loop: &ActiveEventLoop) {
        if !cfg!(windows) || self.minimized { self.config = None; }
        #[cfg(windows)]
        if let (Some(card), Some(window)) = (&self.splash, &self.window) {
            card.resize(window);
        }
        let Some((size, ratio)) = self.size() else { return };
        if let Some(session) = self.session.as_mut() {
            if let Err(error) = session.page.resize(&mut session.runtime, size, ratio) {
                self.fail(event_loop, error);
            }
        }
    }

    fn tell_mouse(&mut self, told: Option<pointer::Told>) {
        let (Some(told), Some(place), Some(session)) = (told, self.place(), self.session.as_mut()) else { return };
        let heard = pointer::tell(&mut session.runtime, told, place, pointer::held(self.modifiers)).unwrap_or(false);
        self.measure.mouse_sent += 1;
        self.measure.mouse_heard += u32::from(heard);
    }

    /// Where the mouse went and how far its wheel turned since the last time.
    fn flush_mouse(&mut self) {
        let (x, y) = self.lock.motion.take();
        if x != 0.0 || y != 0.0 {
            if let Some(session) = self.session.as_mut() {
                let args = [js::Arg::Number(x), js::Arg::Number(y), js::Arg::Number(pointer::held(self.modifiers) as f64)];
                let heard = session.runtime.call_bool("EgretDesktopScene", "motion", &args).unwrap_or(false);
                self.measure.mouse_sent += 1;
                self.measure.mouse_heard += u32::from(heard);
            }
        }
        let moved = self.mouse.take_move();
        self.tell_mouse(moved);
        let Some((at, by)) = self.mouse.take_turn() else { return };
        let (Some(place), Some(session)) = (self.place(), self.session.as_mut()) else { return };
        let taken = pointer::tell_turn(&mut session.runtime, at, by, place, pointer::held(self.modifiers)).unwrap_or(false);
        self.measure.wheel_sent += 1;
        self.measure.wheel_taken += u32::from(taken);
    }

    /// No field is active until a scene asks for input on the main canvas.
    fn guide_typing(&mut self) {
        let (Some(session), Some(window)) = (self.session.as_ref(), self.window.as_ref()) else { return };
        let field = session.runtime.state.borrow().field.filter(|_| {
            self.ready && !self.lock.loading.get() && self.focused && !self.paused && self.closing.is_none()
        });
        let was_active = self.method.types();
        if field.is_none() && !was_active {
            return;
        }
        if self.method.follow(field.map(|field| field.id)) {
            if was_active {
                window.set_ime_allowed(false);
                typing::forget();
                let _ = typing::direct::take();
            }
            if field.is_some() {
                typing::direct::listen("WinitView");
                window.set_ime_allowed(true);
            }
            self.caret = None;
        }
        let caret = field.map(|field| caret_area(field, window.scale_factor()));
        if self.caret != caret {
            self.caret = caret;
            if let Some((corner, size)) = caret {
                window.set_ime_cursor_area(winit::dpi::PhysicalPosition::<i32>::from(corner), winit::dpi::PhysicalSize::<u32>::from(size));
            }
        }
    }

    fn tell_typing(&mut self, told: Option<typing::Told>) {
        if let Some(session) = self.session.as_mut().filter(|_| self.focused && !self.paused && self.closing.is_none()) {
            let _ = crate::tell_typing(&mut session.runtime, &self.method, told, &mut self.measure);
        }
    }

    fn settle_typing(&mut self) {
        let told = self.method.settle();
        self.tell_typing(told);
    }

    fn key(&mut self, code: String, key: &str, down: bool, repeat: bool, synthetic: bool) {
        let typed = if down && self.method.types() { direct_text(typing::direct::take(), key) } else { None };
        let held = self.keys_down.iter().position(|held| *held == code);
        // On focus winit presses the keys already held, which the game never
        // saw go down. Only a key the scene holds is released.
        if !crate::accept_key(down, repeat, synthetic, held.is_some(), self.focused)
            || !self.ready || self.paused || self.closing.is_some() {
            return;
        }
        if down && code == "Escape" {
            self.unlock();
        }
        self.flush_mouse();
        if self.method.types() {
            self.settle_typing();
        }
        match (down, held) {
            (true, None) => self.keys_down.push(code.clone()),
            (false, Some(at)) => {
                self.keys_down.swap_remove(at);
            }
            _ => {}
        }
        self.send_key(&code, if typed.is_some() { "Process" } else { key }, down, repeat);
        if let Some(text) = typed {
            self.tell_typing(Some(typing::Told::Typed(text)));
        }
    }

    fn send_key(&mut self, code: &str, key: &str, down: bool, repeat: bool) {
        let Some(session) = self.session.as_mut() else { return };
        let taken = tell_key(&mut session.runtime, code, key, self.modifiers, down, repeat).unwrap_or(false);
        self.measure.keys_sent += 1;
        self.measure.keys_taken += u32::from(taken);
    }

    // Free the system cursor even when the page can no longer reply.
    fn unlock(&self) {
        if let Some(window) = self.window.as_ref() {
            let visible = self.session.as_ref().is_none_or(|session| session.runtime.state.borrow().cursor.as_deref() != Some("none"));
            self.lock.release(window, visible);
        }
    }

    /// A window that loses focus never hears the releases of the keys held.
    fn release_input(&mut self) {
        self.unlock();
        self.modifiers = ModifiersState::empty();
        if let (Some(ctl), Some(session)) = (self.control.as_mut(), self.session.as_mut()) {
            let _ = ctl.blur(&mut session.runtime, &mut self.measure);
        }
        self.flush_mouse();
        let cancelled = self.mouse.cancel();
        self.tell_mouse(cancelled);
        let left = self.mouse.leave();
        self.tell_mouse(left);
        for code in std::mem::take(&mut self.keys_down) {
            self.send_key(&code, &crate::key_of_code(&code), false, false);
        }
    }

    fn focus(&mut self, focused: bool) {
        if self.focused == focused { return; }
        self.focused = focused;
        self.pads.changed = true;
        if self.control.is_some() {
            self.measure.control_keys.observe(focused, self.paused);
        }
        if focused {
            if let (Some(ctl), Some(session)) = (self.control.as_mut(), self.session.as_mut()) {
                let _ = ctl.regain(&mut session.runtime, &mut self.measure);
            }
            self.notch = pointer::notch();
        } else {
            // Keep the page's key owners until the synthetic releases arrive,
            // but do not let those handlers observe a still-focused document.
            if let Some(session) = self.session.as_mut() {
                let _ = session.runtime.call_void("EgretPage", "beginBlur", &[]);
            }
            self.release_input();
        }
        if let Some(session) = self.session.as_mut() {
            let _ = session.runtime.call_void("EgretPage", "focused", &[js::Arg::Bool(focused)]);
        }
        self.guide_typing();
    }

    fn send_pads(&mut self) {
        self.pads.poll();
        if !self.pads.changed || !self.pads.reading() {
            return;
        }
        self.pads.changed = false;
        let pads = self.pads.read();
        self.measure.pad_most = self.pads.most;
        let json = pads::to_json(&pads, !self.focused);
        let Some(session) = self.session.as_mut() else { return };
        if session.runtime.call_void("EgretDesktopScene", "gamepads", &[js::Arg::Json(json)]).is_ok() {
            self.measure.pad_updates += 1;
        }
    }

    /// Rests the game while its window cannot be seen.
    fn update_hidden(&mut self) {
        let hidden = self.occluded || self.minimized;
        if !self.ready || hidden == self.paused {
            return;
        }
        if self.control.is_some() { self.measure.control_keys.observe(self.focused, hidden); }
        if hidden {
            // A minimize can precede the native focus notification.
            if let Some(session) = self.session.as_mut() {
                let _ = session.runtime.call_void("EgretPage", "beginHide", &[]);
            }
            self.release_input();
        }
        let Some(session) = self.session.as_mut() else { return };
        if session.runtime.call_void("EgretDesktopScene", if hidden { "pause" } else { "resume" }, &[]).is_ok() {
            self.paused = hidden;
            session.runtime.state.borrow().audio.set_active(!hidden);
            self.pads.changed = true;
            self.next_frame = Instant::now();
        }
    }

    fn show_cursor(&mut self) {
        let (Some(session), Some(window)) = (self.session.as_ref(), self.window.as_ref()) else { return };
        let mut state = session.runtime.state.borrow_mut();
        if std::mem::take(&mut state.cursor_asked) {
            let name = state.cursor.as_deref().unwrap_or("auto");
            window.set_cursor_visible(!self.lock.active.get() && name != "none");
            window.set_cursor(name.parse::<CursorIcon>().unwrap_or_default());
        }
    }

    /// With a configured canvas, use loading time for surface setup. Only
    /// the draw path may acquire, submit or count a frame.
    /// Recheck the actual page device and dimensions on every presentation.
    fn present(&mut self, prepare_only: bool) -> Result<bool, String> {
        let (Some(window), Some(gpu), Some(surface), Some(session)) =
            (self.window.as_ref(), self.gpu.as_mut(), self.surface.as_ref(), self.session.as_mut()) else { return Ok(false) };
        if !prepare_only {
            session.page.take_over(gpu);
        }
        let size = window.inner_size();
        let frame = self.ready.then(|| self.measure.frames + 1);
        {
            let state = session.page.state.borrow();
            let canvas = state.canvases.first();
            let id = canvas.and_then(|c| c.device);
            let Some(entry) = id.and_then(|i| state.devices.get(i as usize)).filter(|d| !d.is_lost()) else {
                self.presenter = None;
                self.config = None;
                return Ok(false);
            };
            let other = self.presenter.as_ref().is_none_or(|(device, _)| *device != entry.device);
            if !prepare_only {
                // Acquiring a current texture or writing the overlay alone does not fill the window.
                if self.lock.loading.get() && !state.window_image.main_written { return Ok(false); }
                if !session.page.is_drawn() {
                    if other || self.measure.frames != 0 {
                        self.presenter = None;
                        self.config = None;
                    }
                    return Ok(false);
                }
                session.page.window_presents.as_mut().expect("window session").observe(state.window_image.revision, frame);
            }
            if size.width == 0 || size.height == 0 {
                self.config = None;
                return Ok(false);
            }
            let configured = self.config.as_ref().map(|c| (c.width, c.height));
            if needs_configuration(configured, (size.width, size.height), other) {
                let started = Instant::now();
                let linear = self.options.linear_swapchain.unwrap_or(true);
                let Some(adapter) = entry.adapter.as_ref() else { return Ok(false) };
                let Some(config) = gpu::surface_config(surface, adapter, size.width, size.height, self.options.vsync, linear) else {
                    if prepare_only { return Ok(false); }
                    return Err("the window takes no picture of this GPU".into());
                };
                surface.configure(&entry.device, &config);
                if prepare_only || self.measure.frames < 2 {
                    let name = if prepare_only { "prepareSurface" } else { "firstSurface" };
                    Self::accumulate(&mut self.measure.phases, name, started);
                }
                self.measure.swapchain = Some(format!("{{\"format\":{},\"mode\":{}}}",
                    crate::json::quote(&format!("{:?}", config.format)), crate::json::quote(&format!("{:?}", config.present_mode))));
                if other || self.presenter.as_ref().is_some_and(|(_, p)| p.format() != config.format) {
                    let mut presenter = Presenter::new(&entry.device, config.format);
                    if prepare_only {
                        let started = Instant::now();
                        presenter.prepare(&entry.device, state.canvases.get(1).is_some_and(|ui| ui.device == id));
                        Self::accumulate(&mut self.measure.phases, "preparePipeline", started);
                    }
                    self.presenter = Some((entry.device.clone(), presenter));
                }
                self.config = Some(config);
            }
        }
        if prepare_only { return Ok(false); }
        let texture = match surface.get_current_texture() {
            wgpu::CurrentSurfaceTexture::Success(texture) => texture,
            wgpu::CurrentSurfaceTexture::Suboptimal(texture) => {
                self.config = None;
                texture
            }
            wgpu::CurrentSurfaceTexture::Outdated | wgpu::CurrentSurfaceTexture::Lost => {
                self.config = None;
                return Ok(false);
            }
            _ => return Ok(false),
        };
        let view = texture.texture.create_view(&Default::default());
        let mut encoder = gpu.device.create_command_encoder(&Default::default());
        if let Some((_, presenter)) = self.presenter.as_mut() {
            session.page.record(presenter, &mut encoder, &view);
        }
        gpu.queue.submit([encoder.finish()]);
        gpu.queue.present(texture);
        if self.measure.window.is_none() {
            self.measure.phases.push(("firstPresent", crate::ms(self.process_start.elapsed())));
        }
        session.page.window_presents.as_mut().expect("window session").presented(frame);
        self.measure.window = Some(((size.width, size.height), gpu::Viewport::whole((size.width, size.height))));
        Ok(true)
    }

    fn draw(&mut self, event_loop: &ActiveEventLoop) -> Result<(), String> {
        self.flush_mouse();
        if !self.lock.loading.get() { self.send_pads(); }
        let started = Instant::now();
        if self.ready && self.measure.frames == 0 {
            if let Some(ready) = self.measure.ready_ms {
                self.measure.phases.push(("readyToDraw", crate::ms(started - self.process_start) - ready));
            }
        } else if !self.ready {
            if let Some(last) = self.measure.last_frame {
                let gap = crate::ms(started - last);
                if let Some((_, max)) = self.measure.phases.iter_mut().find(|(key, _)| *key == "loadingGapMax") {
                    *max = max.max(gap);
                } else {
                    self.measure.phases.push(("loadingGapMax", gap));
                }
            }
        }
        if let (Some(last), true) = (self.measure.last_frame.replace(started), self.ready) {
            self.measure.interval.push(crate::ms(started - last));
        }
        let size = self.control.as_ref().and_then(|_| self.size());
        let Some(session) = self.session.as_mut() else { return Ok(()) };
        if let (true, Some(ctl), Some(((w, h), ratio))) = (self.ready, self.control.as_mut(), size) {
            let place = pointer::Place { x: 0.0, y: 0.0, width: w * ratio, height: h * ratio };
            ctl.inject(&mut session.runtime, &mut self.measure, ((ratio, ratio), ratio), place)?;
        }
        // None in reveal means set_visible has returned. This is not scan-out.
        session.frame(&mut self.measure, Some(self.reveal.is_none()))?;
        let presented = self.present(false)?;
        #[cfg(windows)]
        if presented && self.lock.loading.get() { self.retire_card(); }
        if !presented {
            self.next_frame = self.next_frame.max(started + Duration::from_millis(8));
        }
        self.show_cursor();
        if !self.ready {
            return Ok(());
        }
        self.measure.frames += 1;
        if self.measure.first_frame_ms.is_none() {
            self.measure.first_frame_ms = Some(crate::ms(self.process_start.elapsed()));
            self.measure.phases.push(("firstFrame", gpu::elapsed_ms(started)));
        }
        if self.reveal.is_some() && can_reveal(presented, false, self.paused || self.minimized, self.closing.is_some()) {
            let reveal_start = Instant::now();
            self.show_window();
            self.measure.phases.push(("revealCost", gpu::elapsed_ms(reveal_start)));
        }
        if let (Some(ctl), Some(session)) = (self.control.as_mut(), self.session.as_ref()) {
            ctl.completed(self.measure.frames, || session.page.control_picture())?;
        }
        if self.options.frames.is_some_and(|frames| self.measure.frames >= frames) {
            if let (Some(path), Some(session)) = (&self.options.screenshot, self.session.as_ref()) {
                let (width, height, pixels) = session.page.picture()?;
                crate::write_png(path, width, height, &pixels)?;
            }
            self.end(event_loop);
        }
        Ok(())
    }

    #[cfg(windows)]
    fn retire_card(&mut self) {
        drop(self.splash.take());
        self.lock.loading.set(false);
        self.pads.changed = true;
        self.measure.phases.push(("loadingCardEnd", crate::ms(self.process_start.elapsed())));
    }

    fn show_window(&mut self) {
        if let (Some(_), Some(window)) = (self.reveal.take(), self.window.as_ref()) {
            self.measure.phases.push(("beforeReveal", crate::ms(self.process_start.elapsed())));
            window.set_visible(true);
            self.measure.phases.push(("afterReveal", crate::ms(self.process_start.elapsed())));
            // Window state only. Do not label this a scan-out or even a compositor timestamp.
            if window.is_visible() == Some(true) && window.is_minimized() == Some(false) {
                self.measure.phases.push(("visibleFlag", crate::ms(self.process_start.elapsed())));
            }
        }
    }

    fn open(&mut self, event_loop: &ActiveEventLoop) -> Result<(), String> {
        let started = Instant::now();
        let monitor = event_loop.primary_monitor().or_else(|| event_loop.available_monitors().next());
        let size = crate::opening_size(self.scene.size.unwrap_or((1280, 720)), monitor.map(|monitor| (monitor.size(), monitor.scale_factor())),
            self.options.scale.max(1.0));
        let title = self.scene.title.as_deref().unwrap_or("Egret");
        // Show the window with a native loading card or its first game picture.
        let attributes = Window::default_attributes().with_title(title).with_visible(false).with_inner_size(size);
        let attributes = if self.control.is_some() { attributes.with_active(false) } else { attributes };
        let window = Arc::new(event_loop.create_window(attributes).map_err(|error| format!("window: {error}"))?);
        icon::show_on(&window, self.scene.icon.as_deref());
        self.reveal = Some(Instant::now() + Duration::from_secs(3));
        self.window = Some(window.clone());
        self.measure.phases.push(("window", gpu::elapsed_ms(started)));
        // Never block the HWND owner waiting for a driver. It may need
        // synchronous window messages while selecting the adapter.
        #[cfg(windows)]
        let began = Instant::now();
        #[cfg(windows)]
        if let Some(select) = gpu::first_window(self.options.backend, self.options.compiler, self.options.power, &window) {
            let (tx, result) = std::sync::mpsc::channel();
            let proxy = self.proxy.clone();
            let worker = std::thread::Builder::new().name("egret-adapter".into()).spawn(move || {
                let opened = std::panic::catch_unwind(std::panic::AssertUnwindSafe(select))
                    .unwrap_or_else(|_| Err("the graphics worker stopped during initialization".into()));
                let _ = tx.send(opened);
                let _ = proxy.send_event(());
            });
            if worker.is_ok() {
                if self.control.is_none() {
                    if let Some(card) = splash::Splash::new(&window, title) {
                        self.show_window();
                        card.paint();
                        self.measure.phases.push(("loadingCard", crate::ms(self.process_start.elapsed())));
                        self.lock.loading.set(true);
                        self.splash = Some(card);
                    }
                }
                let started = Instant::now();
                // If speculative parsing fails, preserve the normal bootstrap and error order.
                let source = crate::read_script(&self.options, "scene.js")
                    .and_then(|text| js::Prepared::parse(&text, self.options.v8_flags.as_deref())).ok();
                self.measure.phases.push(("parallelParse", gpu::elapsed_ms(started)));
                self.opening = Some(Opening { started: began, result, source, cancelled: false });
                return Ok(());
            }
        }
        let opened = gpu::open(self.options.backend, self.options.software, self.options.compiler, self.options.power, Some(&window))?;
        self.start_session(opened, None)
    }

    fn start_session(&mut self, (gpu, surface): Opened, prepared: Option<js::Prepared>) -> Result<(), String> {
        let window = self.window.as_ref().ok_or("window closed")?.clone();
        self.measure.phases.push(("gpuOpen", gpu.times.total));
        eprintln!("egret: {:?} adapter {} ({:?})", gpu.info.backend, gpu.info.name, gpu.info.device_type);
        let started = Instant::now();
        let (size, ratio) = self.size().unwrap_or(((1280.0, 720.0), 1.0));
        let gpu = self.gpu.insert(gpu);
        self.surface = surface;
        // A window opened in the background may never receive an initial
        // Focused(false). Give the host and the scene the same snapshot.
        let mut session = Session::open(&self.options, &self.scene, gpu, size, ratio, prepared, |runtime| {
            self.focused = control::foreground(&window);
            if self.control.is_some() {
                self.measure.control_keys.attach(&window);
                self.measure.control_keys.observe(self.focused, self.paused);
            }
            runtime.with_global(|scope, _| {
                scope.set_slot(PageWindow(window, self.lock.clone()));
            });
            self.focused
        })?;
        session.page.window_presents = Some(Presents::default());
        let proxy = self.proxy.clone();
        session.page.set_waker(Box::new(move || {
            let _ = proxy.send_event(());
        }));
        self.session = Some(session);
        self.measure.phases.push(("runtime", gpu::elapsed_ms(started)));
        Ok(())
    }

    /// Keep pumping native events while the developer has paused the game.
    /// A background window accepts local requests without requesting focus.
    fn control_turn(&mut self, event_loop: &ActiveEventLoop) -> Result<bool, String> {
        let (Some(ctl), Some(session)) = (self.control.as_mut(), self.session.as_mut()) else { return Ok(true) };
        let frame = self.measure.frames;
        if let Some(window) = &self.window { ctl.window_scale(window.scale_factor()); }
        match ctl.poll(&mut self.measure, false)? {
            control::Action::Run if self.paused => ctl.interrupt(frame, "The window is hidden")?,
            control::Action::Run => {
                if let (Some(window), Some(gpu), Some(((width, height), _))) =
                    (&self.window, &self.gpu, ctl.resizes().last().copied()) {
                    // The window can move to a different monitor while paused.
                    let ratio = window.scale_factor();
                    let size = ((width * ratio).round() as u32, (height * ratio).round() as u32);
                    let limits = gpu.device.limits();
                    if !crate::control_extent(size, limits.max_texture_dimension_2d.min(8192), limits.max_buffer_size) {
                        ctl.interrupt(frame, "Requested size exceeds the current display limit")?;
                    } else if window.request_inner_size(winit::dpi::PhysicalSize::new(size.0, size.1)).is_some() {
                        self.resized(event_loop);
                    }
                    // Let native resize messages run before taking a step.
                } else {
                    return Ok(true);
                }
            }
            control::Action::Wait => {}
            control::Action::Stop => {
                self.request_close(event_loop);
                event_loop.set_control_flow(ControlFlow::Poll);
                return Ok(false);
            }
            control::Action::Inspect(id) => {
                self.measure.webgpu = Some(session.describe());
                let text = crate::report(&self.options, self.gpu.as_ref(), Some(&mut session.runtime), &self.measure,
                    self.scene.size, session.page.shown_size(), None);
                ctl.inspect(id, frame, &text)?;
            }
            control::Action::Shot(id) => ctl.shot(id, frame, session.page.control_picture())?,
        }
        self.guide_typing();
        event_loop.set_control_flow(ControlFlow::WaitUntil(Instant::now() + Duration::from_millis(8)));
        Ok(false)
    }

    fn accumulate(phases: &mut Vec<(&'static str, f64)>, name: &'static str, since: Instant) {
        let value = gpu::elapsed_ms(since);
        if let Some(p) = phases.iter_mut().find(|p| p.0 == name) {
            p.1 += value;
        } else {
            phases.push((name, value));
        }
    }

    fn step(&mut self, event_loop: &ActiveEventLoop) -> Result<(), String> {
        #[cfg(windows)]
        if let Some(job) = self.opening.as_ref() {
            use std::sync::mpsc::TryRecvError;
            // Clear the pending wait even on cancellation or a parse error.
            event_loop.set_control_flow(ControlFlow::Poll);
            let opened = match job.result.try_recv() {
                Ok(result) => result,
                Err(TryRecvError::Empty) => {
                    // A user event wakes us promptly. Keep a deadline too:
                    // boot failure can leave a hidden HWND with no further events.
                    event_loop.set_control_flow(ControlFlow::WaitUntil(Instant::now() + Duration::from_millis(16)));
                    return Ok(());
                }
                Err(TryRecvError::Disconnected) => return Err("the graphics worker exited".into()),
            };
            let job = self.opening.take().expect("pending adapter");
            if job.cancelled {
                self.end(event_loop);
                return Ok(());
            }
            let opened = opened.or_else(|error| gpu::remaining(self.options.backend, self.options.software, self.options.compiler,
                self.options.power, self.window.as_ref(), Some((job.started, error))))?;
            self.start_session(opened, job.source)?;
        }
        if let Some(window) = self.window.as_ref() {
            self.focus(control::foreground(window));
        }
        let Some(session) = self.session.as_mut() else { return Ok(()) };
        session.turn()?;
        if let Some(asked) = self.closing {
            let closed = session.runtime.state.borrow().closed.is_some();
            if control::window_close_complete(closed, asked.elapsed(), self.control.is_some())? {
                self.end(event_loop);
            }
            event_loop.set_control_flow(ControlFlow::WaitUntil(Instant::now() + Duration::from_millis(5)));
            return Ok(());
        }
        if !self.ready && session.runtime.state.borrow().ready.is_some() {
            self.ready = true;
            self.pads.changed = true;
            self.measure.ready_ms = Some(crate::ms(self.process_start.elapsed()));
            session.report_ready();
            if self.reveal.is_none() { self.update_hidden(); }
        }
        if self.method.types() {
            self.settle_typing();
        }
        // A Mac may insert text without a key. Drain it even after the field closes.
        if let Some(text) = typing::direct::take() {
            self.tell_typing(Some(typing::Told::Typed(text)));
        }
        if self.reveal.is_some_and(|due| Instant::now() >= due)
            && can_reveal(false, true, self.paused || self.minimized, self.closing.is_some()) {
            self.show_window();
        }
        // A game may be waiting for a key before drawing anything.
        #[cfg(windows)]
        if self.lock.loading.get() && self.measure.ready_ms.is_some_and(|ms| card_expired(crate::ms(self.process_start.elapsed()) - ms)) {
            self.retire_card();
        }
        if self.ready && self.control.is_some() && !self.control_turn(event_loop)? {
            return Ok(());
        }
        #[cfg(windows)]
        if !self.ready && self.control.is_none() && self.config.is_none() && !self.paused && !self.minimized && !self.ended {
            self.present(true)?;
        }
        let now = Instant::now();
        if !self.paused && now >= self.next_frame {
            // Until it is shown a window is not held to the pace of the display.
            let least = self.interval.or((self.reveal.is_some() || !self.options.vsync && !self.ready).then_some(Duration::from_millis(8)));
            self.next_frame = now + least.unwrap_or(Duration::ZERO);
            self.draw(event_loop)?;
        }
        self.guide_typing();
        event_loop.set_control_flow(if self.paused {
            let timer = self.session.as_ref().and_then(|session| {
                let state = session.runtime.state.borrow();
                state.next_timer().map(|due| state.start + Duration::from_millis(due))
            });
            let rest = Instant::now() + Duration::from_millis(250);
            ControlFlow::WaitUntil(timer.map_or(rest, |timer| timer.min(rest)))
        } else {
            ControlFlow::WaitUntil(self.next_frame)
        });
        Ok(())
    }
}

impl ApplicationHandler for App {
    fn resumed(&mut self, event_loop: &ActiveEventLoop) {
        if self.window.is_none() {
            if let Err(error) = self.open(event_loop) {
                self.fail(event_loop, error);
            }
        }
    }

    fn device_event(&mut self, _event_loop: &ActiveEventLoop, _id: DeviceId, event: DeviceEvent) {
        if self.focused && !self.paused && !self.ended && self.closing.is_none() {
            if let DeviceEvent::MouseMotion { delta } = event {
                self.lock.moved(delta);
            }
        }
    }

    fn window_event(&mut self, event_loop: &ActiveEventLoop, _id: WindowId, event: WindowEvent) {
        if self.ended {
            return;
        }
        if self.lock.loading.get() || !self.ready {
            match &event {
                WindowEvent::CursorMoved { position, .. } => return loading_pointer(&mut self.mouse, Some((position.x, position.y))),
                WindowEvent::CursorLeft { .. } => return loading_pointer(&mut self.mouse, None),
                WindowEvent::MouseInput { .. } | WindowEvent::MouseWheel { .. } | WindowEvent::Ime(_) | WindowEvent::KeyboardInput { .. } => return,
                _ => {}
            }
        }
        if self.lock.active.get() && matches!(event, WindowEvent::MouseInput { .. } | WindowEvent::MouseWheel { .. }) {
            if let Some(place) = self.place() {
                self.mouse.anchor((place.width * 0.5, place.height * 0.5));
            }
        }
        match event {
            WindowEvent::CloseRequested => self.request_close(event_loop),
            WindowEvent::Resized(size) => {
                self.minimized = size.width == 0 || size.height == 0;
                self.resized(event_loop);
                self.update_hidden();
            }
            WindowEvent::ScaleFactorChanged { .. } => self.resized(event_loop),
            WindowEvent::ModifiersChanged(modifiers) => {
                self.flush_mouse();
                // On Windows this can precede Focused(true). Keep the
                // current physical modifiers, never the previous press list.
                self.modifiers = modifiers.state();
            }
            WindowEvent::CursorMoved { .. } | WindowEvent::CursorLeft { .. } if self.lock.active.get() => {}
            WindowEvent::CursorMoved { position, .. } => {
                // The wheel turned where the mouse was.
                if self.mouse.is_turned() {
                    self.flush_mouse();
                }
                self.mouse.moved((position.x, position.y));
            }
            WindowEvent::CursorLeft { .. } => {
                self.flush_mouse();
                let left = self.mouse.leave();
                self.tell_mouse(left);
            }
            WindowEvent::MouseInput { state, button, .. } => {
                self.flush_mouse();
                let told = self.mouse.press(button, state == ElementState::Pressed);
                self.tell_mouse(told);
            }
            WindowEvent::MouseWheel { delta, .. } => {
                let scale = self.window.as_ref().map_or(1.0, |window| window.scale_factor());
                self.mouse.turn(pointer::scrolled(delta, scale, self.notch, self.modifiers.shift_key()));
            }
            WindowEvent::Focused(focused) => self.focus(focused && self.window.as_ref().is_some_and(|w| control::foreground(w))),
            WindowEvent::Ime(event) if self.focused && self.method.types() => {
                let told = self.method.hear(event);
                self.tell_typing(told);
            }
            WindowEvent::KeyboardInput { event, is_synthetic, .. } => {
                if self.focused && !self.window.as_ref().is_some_and(|w| control::foreground(w)) {
                    self.focus(false);
                }
                if let PhysicalKey::Code(code) = event.physical_key {
                    self.key(crate::dom_code(code), &crate::dom_key(&event.logical_key), event.state == ElementState::Pressed, event.repeat, is_synthetic);
                }
            }
            WindowEvent::Occluded(occluded) => {
                self.occluded = occluded;
                self.update_hidden();
            }
            _ => {}
        }
    }

    fn about_to_wait(&mut self, event_loop: &ActiveEventLoop) {
        if self.ended {
            return;
        }
        if let Err(error) = self.step(event_loop) {
            self.fail(event_loop, error);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{can_reveal, caret_area, change_fullscreen, direct_text, needs_configuration, Fullscreen, MouseLock, Presents};

    #[test]
    fn the_first_click_keeps_the_last_position_but_no_press_from_loading() {
        use winit::event::MouseButton::Left;
        let mut mouse = crate::pointer::Mouse::default();
        super::loading_pointer(&mut mouse, Some((1.0, 2.0)));
        super::loading_pointer(&mut mouse, Some((3.0, 4.0)));
        assert!(mouse.take_move().is_none());
        assert!(mouse.press(Left, false).is_none());
        assert_eq!(mouse.press(Left, true).unwrap().at, (3.0, 4.0));
        super::loading_pointer(&mut mouse, None);
        assert!(mouse.press(Left, false).is_none());
    }

    #[test]
    fn a_game_waiting_for_input_can_retire_the_loading_card_without_a_submission() {
        assert!(!super::card_expired(2999.9));
        assert!(super::card_expired(3000.0));
    }

    #[test]
    fn a_resize_notification_is_not_always_a_new_surface() {
        let size = (1920, 1080);
        assert!(!needs_configuration(Some(size), size, false));
        assert!(needs_configuration(Some(size), (1280, 720), false));
        assert!(needs_configuration(Some(size), size, true));
        assert!(needs_configuration(None, size, false));
    }

    #[test]
    fn a_ready_callback_without_a_picture_does_not_show_a_blank_window() {
        assert!(!can_reveal(false, false, false, false));
        assert!(can_reveal(true, false, false, false));
        assert!(can_reveal(false, true, false, false));
        assert!(!can_reveal(true, true, true, false));
        assert!(!can_reveal(true, true, false, true));
    }

    #[test]
    fn a_canvas_uses_css_caret_units_and_never_types_an_ordinary_key_twice() {
        let field = crate::typing::Field { id: 1, x: 20.0, y: 11.0, width: 1.0, height: 16.0 };
        assert_eq!(caret_area(field, 1.5), ((30, 17), (2, 24)));
        assert_eq!(direct_text(Some("n".into()), "n"), None);
        assert_eq!(direct_text(Some("，".into()), ","), Some("，".into()));
        assert_eq!(direct_text(Some("你好".into()), "Process"), Some("你好".into()));
    }

    #[test]
    fn present_counts_exclude_skips_and_keep_the_source_across_a_missed_surface() {
        let mut log = Presents::default();
        log.observe(1, None);
        log.presented(None);
        log.observe(1, Some(1));
        log.presented(Some(1));
        log.observe(2, Some(2));
        // No present on the second game frame.
        log.observe(2, Some(3));
        log.presented(Some(3));
        let report = crate::json::parse(&log.json()).unwrap();
        let counts = ["calls", "fresh", "repeats", "beforeReady"].map(|key| report.get(key).unwrap().as_f64().unwrap() as u32);
        assert_eq!(counts, [3, 2, 1, 1]);
        let tail = report.get("recent").unwrap().as_array().unwrap();
        assert_eq!(tail[0].get("frame"), Some(&crate::json::Value::Null));
        assert_eq!(tail[1].get("repeated").unwrap().as_bool(), Some(true));
        assert_eq!(tail[2].get("frame").unwrap().as_f64(), Some(3.0));
        assert_eq!(tail[2].get("sourceFrame").unwrap().as_f64(), Some(2.0));
        for frame in 4..=400 {
            log.observe(2, Some(frame));
            log.presented(Some(frame));
        }
        assert_eq!((log.calls, log.fresh, log.recent.len()), (400, 2, 256));
        assert_eq!(log.recent.front().unwrap().call, 145);
        assert_eq!(log.recent.back().unwrap().source, Some(2));
    }

    #[test]
    fn fullscreen_stays_on_the_current_monitor_and_exit_never_needs_focus() {
        for (focused, visible) in [(false, Some(true)), (true, Some(false))] {
            assert!(!change_fullscreen(true, focused, visible, |_| panic!("background entry")));
        }
        assert!(change_fullscreen(true, true, None, |mode| assert!(matches!(mode, Some(Fullscreen::Borderless(None))))));
        assert!(change_fullscreen(false, false, Some(false), |mode| assert!(mode.is_none())));
    }

    #[test]
    fn only_locked_device_motion_reaches_the_next_frame() {
        let mut mouse = crate::pointer::Mouse::default();
        mouse.anchor((320.0, 180.0));
        assert!(mouse.take_move().is_none());
        assert!(mouse.press(winit::event::MouseButton::Left, true).is_some());
        let lock = MouseLock::default();
        lock.moved((10.0, 5.0));
        assert_eq!(lock.motion.take(), (0.0, 0.0));
        lock.change(true);
        lock.moved((2.5, -1.0));
        lock.moved((1.0, 2.25));
        lock.moved((f64::NAN, 0.0));
        assert_eq!(lock.motion.take(), (3.5, 1.25));
        assert_eq!(lock.motion.take(), (0.0, 0.0));
        lock.moved((50.0, 30.0));
        lock.change(false);
        lock.change(true);
        assert_eq!(lock.motion.take(), (0.0, 0.0));
    }
}
