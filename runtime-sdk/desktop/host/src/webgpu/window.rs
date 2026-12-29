// SPDX-License-Identifier: Apache-2.0
//! A window for a scene with the browser renderer. The canvas fills it, and
//! the display sets the pace of the frames, as it does for a page.
use super::canvas::Presenter;
use super::run::{tell_key, Session};
use crate::{gpu, icon, js, pads, pointer, Measure, Options, SceneFile};
use std::sync::Arc;
use std::time::{Duration, Instant};
use winit::application::ApplicationHandler;
use winit::event::{ElementState, WindowEvent};
use winit::event_loop::{ActiveEventLoop, ControlFlow, EventLoop, EventLoopProxy};
use winit::keyboard::{ModifiersState, PhysicalKey};
use winit::window::{CursorIcon, Window, WindowId};

struct App {
    options: Options,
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
    notch: (f64, f64),
    keys_down: Vec<String>,
    modifiers: ModifiersState,
    pads: pads::Pads,
    focused: bool,
    occluded: bool,
    minimized: bool,
    paused: bool,
    closing: Option<Instant>,
    /// When to show a window that has nothing to show yet.
    reveal: Option<Instant>,
    proxy: EventLoopProxy<()>,
    measure: Measure,
    failure: Option<String>,
    ended: bool,
}

pub fn run_window(options: Options, scene: SceneFile, process_start: Instant) -> i32 {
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
        options, scene, process_start, interval: paced, next_frame: Instant::now(), window: None, gpu: None, surface: None, config: None,
        presenter: None, session: None, ready: false, mouse: pointer::Mouse::default(), notch: pointer::notch(), keys_down: Vec::new(),
        modifiers: ModifiersState::empty(), pads, focused: true, occluded: false, minimized: false, paused: false, closing: None, reveal: None,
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

    fn end(&mut self, event_loop: &ActiveEventLoop) {
        event_loop.exit();
        if std::mem::replace(&mut self.ended, true) {
            return;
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
        (self.ready && !self.paused && self.closing.is_none() && size.width > 0 && size.height > 0)
            .then_some(pointer::Place { x: 0.0, y: 0.0, width: size.width as f64, height: size.height as f64 })
    }

    fn resized(&mut self, event_loop: &ActiveEventLoop) {
        self.config = None;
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
        let moved = self.mouse.take_move();
        self.tell_mouse(moved);
        let Some((at, by)) = self.mouse.take_turn() else { return };
        let (Some(place), Some(session)) = (self.place(), self.session.as_mut()) else { return };
        let taken = pointer::tell_turn(&mut session.runtime, at, by, place, pointer::held(self.modifiers)).unwrap_or(false);
        self.measure.wheel_sent += 1;
        self.measure.wheel_taken += u32::from(taken);
    }

    fn key(&mut self, code: String, key: &str, down: bool, repeat: bool, synthetic: bool) {
        let held = self.keys_down.iter().position(|held| *held == code);
        // On focus winit presses the keys already held, which the game never
        // saw go down. Only a key the scene holds is released.
        if (down && synthetic) || (!down && held.is_none()) || !self.ready || self.paused {
            return;
        }
        self.flush_mouse();
        match (down, held) {
            (true, None) => self.keys_down.push(code.clone()),
            (false, Some(at)) => {
                self.keys_down.swap_remove(at);
            }
            _ => {}
        }
        self.send_key(&code, key, down, repeat);
    }

    fn send_key(&mut self, code: &str, key: &str, down: bool, repeat: bool) {
        let Some(session) = self.session.as_mut() else { return };
        let taken = tell_key(&mut session.runtime, code, key, self.modifiers, down, repeat).unwrap_or(false);
        self.measure.keys_sent += 1;
        self.measure.keys_taken += u32::from(taken);
    }

    /// A window that loses focus never hears the releases of the keys held.
    fn release_input(&mut self) {
        self.flush_mouse();
        let cancelled = self.mouse.cancel();
        self.tell_mouse(cancelled);
        let left = self.mouse.leave();
        self.tell_mouse(left);
        for code in std::mem::take(&mut self.keys_down) {
            self.send_key(&code, &crate::key_of_code(&code), false, false);
        }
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
        if hidden {
            self.release_input();
        }
        let Some(session) = self.session.as_mut() else { return };
        if session.runtime.call_void("EgretDesktopScene", if hidden { "pause" } else { "resume" }, &[]).is_ok() {
            self.paused = hidden;
            self.pads.changed = true;
            self.next_frame = Instant::now();
        }
    }

    fn show_cursor(&mut self) {
        let (Some(session), Some(window)) = (self.session.as_ref(), self.window.as_ref()) else { return };
        let mut state = session.runtime.state.borrow_mut();
        if std::mem::take(&mut state.cursor_asked) {
            let name = state.cursor.as_deref().unwrap_or("auto");
            window.set_cursor_visible(name != "none");
            window.set_cursor(name.parse::<CursorIcon>().unwrap_or_default());
        }
    }

    /// Shows the canvas. The window belongs to the device that draws the
    /// canvas, which may be another after a device was lost. False if the
    /// window took nothing, and so did not hold the loop to its display.
    fn present(&mut self) -> Result<bool, String> {
        let (Some(window), Some(gpu), Some(surface), Some(session)) =
            (self.window.as_ref(), self.gpu.as_mut(), self.surface.as_ref(), self.session.as_ref()) else { return Ok(false) };
        session.page.take_over(gpu);
        if !session.page.is_drawn() {
            return Ok(false);
        }
        let size = window.inner_size();
        let other = self.presenter.as_ref().is_none_or(|(device, _)| *device != gpu.device);
        if self.config.is_none() || other {
            if size.width == 0 || size.height == 0 {
                return Ok(false);
            }
            let linear = self.options.linear_swapchain.unwrap_or(true);
            let config = gpu::surface_config(surface, &gpu.adapter, size.width, size.height, self.options.vsync, linear)
                .ok_or("the window takes no picture of this GPU")?;
            surface.configure(&gpu.device, &config);
            self.measure.swapchain = Some(format!("{{\"format\":{},\"mode\":{}}}",
                crate::json::quote(&format!("{:?}", config.format)), crate::json::quote(&format!("{:?}", config.present_mode))));
            if other || self.config.as_ref().is_some_and(|before| before.format != config.format) {
                self.presenter = Some((gpu.device.clone(), Presenter::new(&gpu.device, config.format)));
            }
            self.config = Some(config);
        }
        let texture = match surface.get_current_texture() {
            wgpu::CurrentSurfaceTexture::Success(texture) | wgpu::CurrentSurfaceTexture::Suboptimal(texture) => texture,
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
        self.measure.window = Some(((size.width, size.height), gpu::Viewport::whole((size.width, size.height))));
        Ok(true)
    }

    fn draw(&mut self, event_loop: &ActiveEventLoop) -> Result<(), String> {
        self.flush_mouse();
        self.send_pads();
        let started = Instant::now();
        if let (Some(last), true) = (self.measure.last_frame.replace(started), self.ready) {
            self.measure.interval.push(crate::ms(started - last));
        }
        let Some(session) = self.session.as_mut() else { return Ok(()) };
        session.frame(&mut self.measure)?;
        if !self.present()? {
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
            self.show_window();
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

    fn show_window(&mut self) {
        if let (Some(_), Some(window)) = (self.reveal.take(), self.window.as_ref()) {
            window.set_visible(true);
        }
    }

    fn open(&mut self, event_loop: &ActiveEventLoop) -> Result<(), String> {
        let started = Instant::now();
        let monitor = event_loop.primary_monitor().or_else(|| event_loop.available_monitors().next());
        let size = crate::opening_size(self.scene.size.unwrap_or((1280, 720)), monitor.map(|monitor| (monitor.size(), monitor.scale_factor())),
            self.options.scale.max(1.0));
        let title = self.scene.title.as_deref().unwrap_or("Egret");
        // Hidden until there is something to see.
        let attributes = Window::default_attributes().with_title(title).with_visible(false).with_inner_size(size);
        let window = Arc::new(event_loop.create_window(attributes).map_err(|error| format!("window: {error}"))?);
        icon::show_on(&window, self.scene.icon.as_deref());
        self.reveal = Some(Instant::now() + Duration::from_secs(3));
        self.window = Some(window.clone());
        self.measure.phases.push(("window", gpu::elapsed_ms(started)));
        let started = Instant::now();
        let (gpu, surface) = gpu::open(self.options.backend, self.options.software, self.options.compiler, self.options.power, Some(&window))?;
        self.measure.phases.push(("gpuOpen", gpu::elapsed_ms(started)));
        eprintln!("egret: {:?} adapter {} ({:?})", gpu.info.backend, gpu.info.name, gpu.info.device_type);
        let started = Instant::now();
        let (size, ratio) = self.size().unwrap_or(((1280.0, 720.0), 1.0));
        let gpu = self.gpu.insert(gpu);
        self.surface = surface;
        let session = Session::open(&self.options, &self.scene, gpu, size, ratio)?;
        let proxy = self.proxy.clone();
        session.page.set_waker(Box::new(move || {
            let _ = proxy.send_event(());
        }));
        self.session = Some(session);
        self.measure.phases.push(("runtime", gpu::elapsed_ms(started)));
        Ok(())
    }

    fn step(&mut self, event_loop: &ActiveEventLoop) -> Result<(), String> {
        let Some(session) = self.session.as_mut() else { return Ok(()) };
        session.turn()?;
        if let Some(asked) = self.closing {
            if session.runtime.state.borrow().closed.is_some() || asked.elapsed() > Duration::from_secs(3) {
                self.end(event_loop);
            }
            event_loop.set_control_flow(ControlFlow::WaitUntil(Instant::now() + Duration::from_millis(5)));
            return Ok(());
        }
        if !self.ready && session.runtime.state.borrow().ready.is_some() {
            self.ready = true;
            self.pads.changed = true;
            self.measure.ready_ms = Some(crate::ms(self.process_start.elapsed()));
        }
        if self.reveal.is_some_and(|due| Instant::now() >= due) {
            self.show_window();
        }
        let now = Instant::now();
        if !self.paused && now >= self.next_frame {
            // Until it is shown a window is not held to the pace of the display.
            let least = self.interval.or((self.reveal.is_some() || !self.options.vsync && !self.ready).then_some(Duration::from_millis(8)));
            self.next_frame = now + least.unwrap_or(Duration::ZERO);
            self.draw(event_loop)?;
        }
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

    fn window_event(&mut self, event_loop: &ActiveEventLoop, _id: WindowId, event: WindowEvent) {
        if self.ended {
            return;
        }
        match event {
            WindowEvent::CloseRequested => {
                let Some(session) = self.session.as_mut().filter(|_| self.closing.is_none()) else { return self.end(event_loop) };
                self.closing = Some(Instant::now());
                let script = "EgretDesktopScene.close().then(x=>EgretDesktop.closed(x),e=>EgretDesktop.fail(String(e)))";
                if session.runtime.run_script("close.js", script).is_err() {
                    self.end(event_loop);
                }
            }
            WindowEvent::Resized(size) => {
                self.minimized = size.width == 0 || size.height == 0;
                self.resized(event_loop);
                self.update_hidden();
            }
            WindowEvent::ScaleFactorChanged { .. } => self.resized(event_loop),
            WindowEvent::ModifiersChanged(modifiers) => {
                self.flush_mouse();
                self.modifiers = modifiers.state();
            }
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
            WindowEvent::Focused(focused) => {
                self.focused = focused;
                self.pads.changed = true;
                if focused {
                    self.notch = pointer::notch();
                } else {
                    self.release_input();
                }
                if let Some(session) = self.session.as_mut() {
                    let _ = session.runtime.call_void("EgretPage", "focused", &[js::Arg::Bool(focused)]);
                }
            }
            WindowEvent::KeyboardInput { event, is_synthetic, .. } => {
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
