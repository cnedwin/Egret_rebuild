// SPDX-License-Identifier: Apache-2.0
//! A scene with the browser renderer, from its start through its frames, and
//! the loop of a run without a window.
use super::{Page, Work};

#[path = "before.rs"]
mod before;
#[path = "dispatch.rs"]
mod dispatch;
use crate::{control, gpu, js, pads, pointer, typing, Measure, Options, SceneFile};
use std::time::{Duration, Instant};
use winit::keyboard::ModifiersState;

/// How long a scene may load before the run gives up on it.
const START: Duration = Duration::from_secs(120);

/// What crossing into the host cost, frame by frame.
#[derive(Default)]
struct Costs {
    native: Vec<f64>,
    replay: Vec<f64>,
    pass: Vec<f64>,
    submit: Vec<f64>,
    write: Vec<f64>,
    calls: Vec<f64>,
    draws: Vec<f64>,
    passes: Vec<f64>,
    last: Work,
}

impl Costs {
    fn add(&mut self, work: Work) {
        self.native.push(work.native_ms);
        self.replay.push(work.replay_ms);
        self.pass.push(work.pass_ms);
        self.submit.push(work.submit_ms);
        self.write.push(work.write_ms);
        self.calls.push(work.calls as f64);
        self.draws.push(work.draws as f64);
        self.passes.push(work.passes as f64);
        self.last = work;
    }

    fn json(&self) -> String {
        let last = &self.last;
        let parts = [("nativeMs", &self.native), ("replayMs", &self.replay), ("passMs", &self.pass), ("submitMs", &self.submit),
            ("writeMs", &self.write), ("calls", &self.calls), ("draws", &self.draws), ("passes", &self.passes)];
        let parts: Vec<String> = parts.iter().map(|(name, values)| format!("\"{name}\":{}", crate::summary(values))).collect();
        format!("{},\"lastFrame\":{{\"calls\":{},\"words\":{},\"draws\":{},\"passes\":{},\"submits\":{},\"writtenBytes\":{}}}",
            parts.join(","), last.calls, last.words, last.draws, last.passes, last.submits, last.written)
    }
}

/// The script of a scene and the page it runs in.
pub struct Session {
    pub runtime: js::Runtime,
    pub page: Page,
    costs: Costs,
    before: Option<Box<before::BeforeFrames>>,
}

impl Session {
    /// Attach the real window and read its focus before any scene code runs.
    /// A headless session has no window and accepts scripted input from the start.
    pub fn open(options: &Options, scene: &SceneFile, gpu: &gpu::Gpu, size: (f64, f64), density: f64,
        prepared: Option<js::Prepared>, attach: impl FnOnce(&mut js::Runtime) -> bool) -> Result<Self, String> {
        let mut runtime = crate::open_runtime(options, 2.0, false, None, prepared)?;
        // Arm the same mixer as the 2D player before a scene can start its first voice.
        if let Some(path) = options.audio_out.as_deref() {
            runtime.state.borrow_mut().audio.capture_to(path);
        }
        let search = options.search.as_deref().or(scene.search.as_deref()).unwrap_or("");
        let focused = attach(&mut runtime);
        let page = Page::install(&mut runtime, gpu, options.power, size, density, search, focused)?;
        crate::run_scene(options, &mut runtime)?;
        // A paused control loop can inspect a frame indefinitely. In a window its
        // injection also comes after the boundary. Keep its existing report.
        let before = (options.report.is_some() && options.control_dir.is_none()).then(Box::default);
        Ok(Self { runtime, page, costs: Costs::default(), before })
    }

    /// Runs due timers and delivers what has finished. True if a script ran.
    pub fn turn(&mut self) -> Result<bool, String> {
        let ran = if let Some(report) = self.before.as_mut() {
            let start = Instant::now();
            let t = &mut report.pending;
            let ran = self.runtime.pump_with_timers(Some(&mut |id, ms| t.timer(id, ms)));
            let fired = Instant::now();
            t.pump_ms += crate::ms(fired - start);
            let page = self.page.turn(&mut self.runtime)?;
            t.page_ms += gpu::elapsed_ms(fired);
            ran | page
        } else {
            self.runtime.pump() | self.page.turn(&mut self.runtime)?
        };
        match &self.runtime.state.borrow().failure {
            Some(failure) => Err(failure.clone()),
            None => Ok(ran),
        }
    }

    /// Keep work in the same start-to-start interval as the normal turn.
    /// Do not pump completions, network, audio or V8 platform jobs here.
    fn one_timer_before_sleep(&mut self) -> Result<(), String> {
        if let Some(report) = self.before.as_mut() {
            let start = Instant::now();
            let t = &mut report.pending;
            let result = self.runtime.fire_due_timer(Some(&mut |id, ms| {
                t.timer(id, ms);
                t.before_sleep_id = Some(id);
            }));
            t.pump_ms += gpu::elapsed_ms(start);
            result?;
        } else {
            self.runtime.fire_due_timer(None)?;
        }
        match &self.runtime.state.borrow().failure {
            Some(failure) => Err(failure.clone()),
            None => Ok(()),
        }
    }

    /// Loading may already have run any number of uncounted animation frames.
    /// Keep the original interval clock, but start a fresh sample of bridge work.
    pub(super) fn report_ready(&mut self) {
        if let Some(report) = self.before.as_mut() {
            self.page.take_work();
            report.ready(self.page.state.borrow().pipeline_wait_ms.get());
        }
    }

    /// Runs one frame of the page and notes what it took.
    pub fn frame(&mut self, measure: &mut Measure, shown: Option<bool>) -> Result<(), String> {
        let preceding = self.page.take_work();
        if let Some(report) = self.before.as_mut() {
            report.record(measure, preceding, self.page.state.borrow().pipeline_wait_ms.get(), shown);
        }
        let started = Instant::now();
        self.page.frame(&mut self.runtime)?;
        measure.capture.push(gpu::elapsed_ms(started));
        self.costs.add(self.page.take_work());
        if let Some(report) = self.before.as_mut() {
            report.pipeline_start = self.page.state.borrow().pipeline_wait_ms.get();
        }
        match &self.runtime.state.borrow().failure {
            Some(failure) => Err(failure.clone()),
            None => Ok(()),
        }
    }

    /// One step of the loop until the scene says that it is ready. A clock
    /// that goes by frames stands still while the scene waits for a file, a
    /// picture or a pipeline, so that loading takes no time of the game.
    fn load(&mut self, interval_ms: f64) -> Result<Option<(u32, u32)>, String> {
        let ran = self.turn()?;
        if let Some(size) = self.runtime.state.borrow().ready {
            return Ok(Some(size));
        }
        let waits = self.page.is_waiting(&mut self.runtime);
        let clock = self.runtime.state.borrow().virtual_ms;
        match clock {
            Some(now) if !waits => {
                self.runtime.state.borrow_mut().virtual_ms = Some(now + interval_ms);
                self.page.frame(&mut self.runtime)?;
            }
            Some(_) => {}
            None => {
                self.page.frame(&mut self.runtime)?;
            }
        }
        if !ran {
            std::thread::sleep(Duration::from_millis(1));
        }
        Ok(None)
    }

    // Only after the final frame. Seal the sender, drain and deliver the
    // final receipts before taking a report. A normal frame never joins.
    pub fn finish_saves(&mut self) -> Result<(), String> {
        finish_receipts(&mut self.runtime)
    }

    pub fn describe(&self) -> String {
        let extra = self.before.as_ref().map_or_else(String::new, |report| report.json());
        let commits = self.runtime.state.borrow().save.as_ref().and_then(|s| s.writer.as_ref())
            .map_or_else(String::new, |w| w.json());
        format!("{{{},{}{}{}}}", self.page.json(), self.costs.json(), extra, commits)
    }
}

fn finish_receipts(runtime: &mut js::Runtime) -> Result<(), String> {
    if let Some(writer) = runtime.state.borrow_mut().save.as_mut().and_then(|s| s.writer.as_mut()) {
        writer.finish();
    } else {
        return Ok(());
    }
    Page::deliver_saves(runtime)?;
    // A receipt continuation can call EgretDesktop.fail without throwing.
    // No subsequent turn will observe the error on either exit path.
    match &runtime.state.borrow().failure {
        Some(failure) => Err(failure.clone()),
        None => Ok(()),
    }
}

#[cfg(test)]
#[test]
fn final_save_receipt_reports_an_explicit_failure_but_allows_a_handled_conflict() {
    let root = std::env::temp_dir().join(format!("egret-last-receipt-{}", std::process::id()));
    std::fs::create_dir(&root).unwrap();
    for fail in [false, true] {
        let mut store = crate::save::SaveStore::open(&root).unwrap();
        assert!(store.write("slot", "original"));
        store.enqueue(crate::save_queue::Job {
            key: "slot".into(), value: "wrong".into(), expected: r#"[["slot",null]]"#.into(),
        }).unwrap();
        assert!(!store.write("slot", "overtake"));
        assert!(!store.remove("slot"));
        assert_eq!(store.read("slot"), r#"{"error":"save-pending"}"#);
        let assets = crate::assets::Assets::open(&std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("src")).unwrap();
        let mut runtime = js::Runtime::new(js::HostState::new(assets, Some(store), false, true), None);
        runtime.run_script("receipt.js", r#"
            globalThis.EgretPage = {saveResult(id, status) {
                Promise.resolve().then(() => {
                    globalThis.lastResult = status;
                    if (globalThis.failOnConflict) EgretDesktop.fail("last receipt");
                });
            }};
        "#).unwrap();
        if fail {
            runtime.run_script("fail.js", "globalThis.failOnConflict = true").unwrap();
        }
        let result = finish_receipts(&mut runtime);
        if fail {
            assert!(result.unwrap_err().contains("last receipt"));
        } else {
            result.unwrap();
        }
        runtime.run_script("check.js", "if (lastResult !== 'conflict') throw Error(lastResult)").unwrap();
        assert_eq!(runtime.state.borrow().save.as_ref().unwrap().read("slot"), r#"{"value":"original"}"#);
    }
    std::fs::remove_dir_all(root).unwrap();
}

/// Only device selection leaves the page thread. A scoped worker also joins if
/// reading or parsing the script unwinds. Failure to spawn keeps startup serial.
#[cfg(any(windows, test))]
fn open_beside_script<T: Send, S>(select: impl FnOnce() -> Result<T, String> + Send + Copy,
    prepare: impl FnOnce() -> Option<S>) -> Result<(T, Option<S>), String> {
    std::thread::scope(|scope| {
        let builder = std::thread::Builder::new().name("egret-adapter".into());
        let Ok(worker) = builder.spawn_scoped(scope, select) else {
            return select().map(|gpu| (gpu, None));
        };
        let script = prepare();
        let opened = worker.join().unwrap_or_else(|_| Err("the graphics worker stopped during initialization".into()));
        opened.map(|gpu| (gpu, script))
    })
}

#[cfg(test)]
#[test]
fn headless_parse_stays_on_the_calling_thread() {
    use std::{rc::Rc, thread};
    let owner = thread::current().id();
    let source = Rc::new(7);
    let (adapter, prepared) = open_beside_script(|| Ok(thread::current().id()), || {
        assert_eq!(thread::current().id(), owner);
        Some(source.clone())
    }).unwrap();
    assert_ne!(adapter, owner);
    assert!(Rc::ptr_eq(&source, &prepared.unwrap()));
    let failure = open_beside_script(|| Err::<(), _>("no adapter".to_owned()), || None::<()>);
    assert_eq!(failure.unwrap_err(), "no adapter");
    assert_eq!(open_beside_script(|| Ok(3), || None::<()>).unwrap(), (3, None));
}

pub fn run_headless(options: Options, scene: SceneFile, process_start: Instant) -> i32 {
    let mut measure = Measure::default();
    let (backend, software, compiler, power) = (options.backend, options.software, options.compiler, options.power);
    let select = move || {
        let started = Instant::now();
        gpu::open(backend, software, compiler, power, None).map(|(gpu, _)| (gpu, gpu::elapsed_ms(started)))
    };
    let serial = || select().map(|opened| (opened, None::<js::Prepared>));
    #[cfg(not(windows))]
    let opened = serial();
    // Auto may reach GL. Keep its entire tier order on the original thread.
    #[cfg(windows)]
    let opened = if matches!(backend, gpu::BackendChoice::Dx12 | gpu::BackendChoice::Vulkan) {
        open_beside_script(select, || {
            let started = Instant::now();
            // This parse is speculative. On refusal, let the ordinary scene
            // loader report errors after the adapter, prelude and bootstrap.
            let prepared = crate::read_script(&options, "scene.js")
                .and_then(|text| js::Prepared::parse(&text, options.v8_flags.as_deref())).ok();
            measure.phases.push(("parallelParse", gpu::elapsed_ms(started)));
            prepared
        })
    } else {
        serial()
    };
    let ((mut gpu, open_ms), prepared) = match opened {
        Ok(result) => result,
        Err(error) => {
            crate::finish(&options, crate::report(&options, None, None, &measure, None, None, Some(&error)));
            return 1;
        }
    };
    measure.phases.push(("gpuOpen", open_ms));
    eprintln!("egret: {:?} adapter {} ({:?})", gpu.info.backend, gpu.info.name, gpu.info.device_type);
    let size = scene.size.unwrap_or((960, 540));
    let started = Instant::now();
    let mut session = match Session::open(&options, &scene, &gpu, (size.0 as f64, size.1 as f64), options.scale, prepared, |_| true) {
        Ok(session) => session,
        Err(error) => {
            crate::finish(&options, crate::report(&options, Some(&gpu), None, &measure, None, None, Some(&error)));
            return 1;
        }
    };
    measure.phases.push(("runtime", gpu::elapsed_ms(started)));
    let failure = frames(&options, &mut session, &mut gpu, &mut measure, size, scene.frame_rate, process_start).err();
    let failure = failure.or(session.finish_saves().err());
    measure.webgpu = Some(session.describe());
    let stage = session.page.shown_size();
    let text = crate::report(&options, Some(&gpu), Some(&mut session.runtime), &measure, Some(size), stage, failure.as_deref());
    crate::finish(&options, text);
    if failure.is_some() { 1 } else { 0 }
}

/// Only the ordinary headless clock has an idle slot. Leave sub-millisecond
/// margins alone. Even a single JS callback can overrun the deadline.
fn can_use_idle_slot(index: u32, paced: bool, fixed: bool, controlled: bool, remaining: Duration) -> bool {
    index > 0 && paced && !fixed && !controlled && remaining >= Duration::from_millis(1)
}

#[cfg(test)]
#[test]
fn idle_timer_requires_a_regular_paced_gap_and_a_previous_frame() {
    let idle = Duration::from_millis(6);
    assert!(can_use_idle_slot(1, true, false, false, idle));
    assert!(!can_use_idle_slot(0, true, false, false, idle));
    assert!(!can_use_idle_slot(1, false, false, false, idle));
    assert!(!can_use_idle_slot(1, true, true, false, idle));
    assert!(!can_use_idle_slot(1, true, false, true, idle));
    assert!(!can_use_idle_slot(1, true, false, false, Duration::from_micros(999)));
    assert!(!can_use_idle_slot(2, true, false, false, Duration::ZERO));
}

fn frames(options: &Options, session: &mut Session, gpu: &mut gpu::Gpu, measure: &mut Measure, size: (u32, u32), frame_rate: f64,
    process_start: Instant) -> Result<(), String> {
    let interval = Duration::from_secs_f64(1.0 / frame_rate);
    let since_start = || process_start.elapsed().as_secs_f64() * 1000.0;
    let started = Instant::now();
    while session.load(interval.as_secs_f64() * 1000.0)?.is_none() {
        if started.elapsed() > START {
            return Err(format!("the scene did not become ready within {} seconds", START.as_secs()));
        }
    }
    session.page.take_over(gpu);
    measure.phases.push(("sceneReady", gpu::elapsed_ms(started)));
    measure.ready_ms = Some(since_start());
    session.report_ready();
    measure.virtual_ready_ms = session.runtime.state.borrow().virtual_ms;
    let scene_size = Some(size);
    let (mut size, mut density) = ((size.0 as f64, size.1 as f64), options.scale);
    let (mut mouse, mut modifiers, mut pad) = (pointer::Mouse::default(), ModifiersState::empty(), None);
    let mut method = typing::Method::default();
    if !options.pad_steps.is_empty() {
        measure.pad_reader = Some("script");
    }
    // While a control request is pending the next frame has not started.
    // Inspecting the previous one must not take an audio capture or advance
    // either the virtual clock or the queued input.
    let mut controller = control::Control::open(options)?;
    let limit = options.frames.unwrap_or(if controller.is_some() { u32::MAX } else { 120 });
    let mut next = Instant::now();
    'frames: for index in 0..limit {
        if let Some(ctl) = controller.as_mut() {
            loop {
                match ctl.poll(measure, true)? {
                    control::Action::Run => break,
                    control::Action::Wait => continue,
                    control::Action::Stop => break 'frames,
                    control::Action::Inspect(id) => {
                        let window = ((size.0 * density).round() as u32, (size.1 * density).round() as u32);
                        measure.window = Some((window, gpu::Viewport::whole(window)));
                        measure.webgpu = Some(session.describe());
                        let text = crate::report(options, Some(gpu), Some(&mut session.runtime), measure,
                            scene_size, session.page.shown_size(), None);
                        ctl.inspect(id, measure.frames, &text)?;
                    }
                    control::Action::Shot(id) => ctl.shot(id, measure.frames, session.page.control_picture())?,
                }
            }
            // Do not rush through frames to catch up after a pause.
            next = next.max(Instant::now());
        }
        if options.paced {
            let mut now = Instant::now();
            if can_use_idle_slot(index, options.paced, options.fixed_step, controller.is_some(), next.saturating_duration_since(now)) {
                session.one_timer_before_sleep()?;
                // If the callback overran, keep the original deadline and the full gap.
                now = Instant::now();
            }
            if next > now {
                std::thread::sleep(next - now);
                if let Some(report) = session.before.as_mut() {
                    report.pending.sleep_ms += gpu::elapsed_ms(now);
                }
            }
            next += interval;
        }
        // The same inputs draw the same frames only if what was asked of a
        // thread is there by the same frame.
        let clock = session.runtime.state.borrow().virtual_ms;
        session.turn()?;
        if let Some(now) = clock {
            let asked = Instant::now();
            while session.page.is_waiting(&mut session.runtime) && asked.elapsed() < Duration::from_secs(10) {
                if !session.turn()? {
                    std::thread::sleep(Duration::from_micros(200));
                }
            }
            // Waiting before frame i remains inside interval i-1. Do not subtract it from elapsed time.
            if options.report.is_some() { measure.replay_barrier.push(gpu::elapsed_ms(asked)); }
            session.runtime.state.borrow_mut().virtual_ms = Some(now + interval.as_secs_f64() * 1000.0);
            session.turn()?;
        }
        for &(_, points, pixels) in options.resizes.iter().filter(|(at, ..)| *at == index) {
            (size, density) = (points, pixels.unwrap_or(density));
            session.page.resize(&mut session.runtime, size, density)?;
            eprintln!("egret: window at frame {index} {size:?} by {density}");
        }
        if let Some(ctl) = controller.as_mut() {
            for (points, pixels) in ctl.resizes() {
                (size, density) = (points, pixels.unwrap_or(density));
                session.page.resize(&mut session.runtime, size, density)?;
            }
            let place = pointer::Place { x: 0.0, y: 0.0, width: size.0 * density, height: size.1 * density };
            ctl.inject(&mut session.runtime, measure, ((density, density), density), place)?;
        }
        let input_start = session.before.as_ref().map(|_| Instant::now());
        input(options, session, measure, index, (size, density), (&mut mouse, &mut modifiers, &mut pad, &mut method))?;
        if let (Some(start), Some(report)) = (input_start, session.before.as_mut()) {
            report.pending.dispatch.get_or_insert_default().input_ms = gpu::elapsed_ms(start);
        }
        if options.lose_device == Some(index) {
            eprintln!("egret: frame {index} takes the GPU device away");
            session.page.lose_devices();
        }
        // Loading turns do not advance the recording. Keep fractional samples across frame boundaries.
        let audio_start = session.before.as_ref().map(|_| Instant::now());
        session.runtime.state.borrow_mut().audio.advance(1.0 / frame_rate);
        let frame_start = Instant::now();
        if let (Some(start), Some(report)) = (audio_start, session.before.as_mut()) {
            report.pending.dispatch.get_or_insert_default().audio_ms = crate::ms(frame_start - start);
        }
        if let Some(last) = measure.last_frame.replace(frame_start) {
            measure.interval.push(crate::ms(frame_start - last));
        }
        session.frame(measure, None)?;
        let waited = Instant::now();
        session.page.wait();
        measure.gpu.push(gpu::elapsed_ms(waited));
        measure.frames += 1;
        if let Some(ctl) = controller.as_mut() {
            ctl.completed(measure.frames, || session.page.control_picture())?;
        }
        if measure.first_frame_ms.is_none() {
            measure.first_frame_ms = Some(since_start());
            measure.phases.push(("firstFrame", gpu::elapsed_ms(frame_start)));
        }
    }
    let window = ((size.0 * density).round() as u32, (size.1 * density).round() as u32);
    measure.window = Some((window, gpu::Viewport::whole(window)));
    session.page.take_over(gpu);
    if let Some(path) = &options.screenshot {
        let (width, height, pixels) = session.page.picture()?;
        crate::write_png(path, width, height, &pixels)?;
    }
    let close = if controller.is_some() {
        control::close_headless(&mut session.runtime, |runtime| session.page.turn(runtime).map(|_| ()))
    } else { Ok(()) };
    let audio = session.runtime.state.borrow_mut().audio.finish();
    close.and(audio)
}

/// What the command line has the player do in this frame.
fn input(options: &Options, session: &mut Session, measure: &mut Measure, index: u32, (size, density): ((f64, f64), f64),
    (mouse, modifiers, pad, method): (&mut pointer::Mouse, &mut ModifiersState, &mut Option<pads::Pad>, &mut typing::Method)) -> Result<(), String> {
    let runtime = &mut session.runtime;
    let place = pointer::Place { x: 0.0, y: 0.0, width: size.0 * density, height: size.1 * density };
    for &(at, x, y) in &options.taps {
        let phase = if index == at { "down" } else if index == at + 2 { "up" } else { continue };
        let args = [js::Arg::Text(phase.into()), js::Arg::Number(1.0), js::Arg::Number(x), js::Arg::Number(y),
            js::Arg::Number(size.0), js::Arg::Number(size.1)];
        measure.taps_sent += 1;
        measure.taps_accepted += u32::from(runtime.call_bool("EgretDesktopScene", "touch", &args)?);
    }
    for (_, step) in options.mouse_steps.iter().filter(|(at, _)| *at == index) {
        crate::step_mouse(runtime, mouse, *step, ((density, density), density), place, pointer::held(*modifiers), measure)?;
    }
    let mut keys = options.keys.iter().filter(|(at, ..)| *at == index).peekable();
    if keys.peek().is_some() {
        let send = |mut sample: Option<&mut dispatch::Dispatch>| -> Result<(), String> {
            for (_, down, code) in keys {
                modifiers.set(crate::modifier_of(code), *down);
                let key = crate::key_of_code(code);
                let key = if modifiers.shift_key() && key.len() == 1 { key.to_ascii_uppercase() } else { key };
                let start = sample.as_ref().map(|_| Instant::now());
                let taken = tell_key(runtime, code, &key, *modifiers, *down, false)?;
                let logged = sample.as_ref().map(|_| Instant::now());
                eprintln!("egret: key {} {code} at frame {index} taken={taken}", if *down { "down" } else { "up" });
                if let (Some(s), Some(begin), Some(log)) = (sample.as_deref_mut(), start, logged) {
                    s.key_ms += crate::ms(log - begin);
                    s.log_ms += gpu::elapsed_ms(log);
                    if *down { s.downs += 1; } else { s.ups += 1; }
                }
                measure.keys_sent += 1;
                measure.keys_taken += u32::from(taken);
            }
            Ok(())
        };
        if let Some(report) = session.before.as_mut() {
            let sample = report.pending.dispatch.get_or_insert_default();
            let (result, costs) = egret_runtime_native::save_timing::collect(|| send(Some(sample)));
            sample.storage = costs;
            result?;
        } else {
            send(None)?;
        }
    }
    for (_, events) in options.typing_steps.iter().filter(|(at, _)| *at == index) {
        method.follow(runtime.state.borrow().field.map(|field| field.id));
        for event in events {
            let told = method.hear(event.clone());
            crate::tell_typing(runtime, method, told, measure)?;
        }
        let told = method.settle();
        crate::tell_typing(runtime, method, told, measure)?;
    }
    if pads::script(pad, &options.pad_steps, index) {
        runtime.call_void("EgretDesktopScene", "gamepads", &[js::Arg::Json(pads::to_json(pad.as_slice(), false))])?;
        measure.pad_updates += 1;
        measure.pad_most = 1;
    }
    Ok(())
}

pub fn tell_key(runtime: &mut js::Runtime, code: &str, key: &str, modifiers: ModifiersState, down: bool, repeat: bool) -> Result<bool, String> {
    let sample = crate::key_sample(code, key, modifiers, repeat);
    let phase = if down { "down" } else { "up" };
    runtime.call_bool("EgretDesktopScene", "keyEvent", &[js::Arg::Text(phase.into()), js::Arg::Json(sample)])
}
