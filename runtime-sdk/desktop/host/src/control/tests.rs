// SPDX-License-Identifier: Apache-2.0
//! Control tests deliberately use a byte stream and tiny CPU images. No
//! desktop window, renderer, sound device or stdin reader is required.
use super::*;
use std::cell::RefCell;
use std::rc::Rc;

#[derive(Clone, Default)]
struct Replies(Rc<RefCell<Vec<u8>>>);

impl Write for Replies {
    fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
        self.0.borrow_mut().extend_from_slice(bytes);
        Ok(bytes.len())
    }
    fn flush(&mut self) -> io::Result<()> { Ok(()) }
}

impl Replies {
    fn all(&self) -> Vec<json::Value> {
        String::from_utf8(self.0.borrow().clone()).unwrap().lines().map(|line| {
            json::parse(line.strip_prefix("EGRET_CONTROL ").unwrap()).unwrap()
        }).collect()
    }
}

fn scene_for_close(source: &str) -> js::Runtime {
    let empty = std::env::temp_dir().join(format!("egret-empty-close-{}", std::process::id()));
    let assets = crate::assets::Assets::open(&empty).unwrap();
    let mut state = js::HostState::new(assets, None, false, true);
    state.virtual_ms = Some(100.0);
    let mut runtime = js::Runtime::new(state, None);
    runtime.run_script("scene.js", source).unwrap();
    runtime
}

#[test]
fn closing_a_fixed_clock_scene_waits_for_save_without_drawing_another_frame() {
    let mut runtime = scene_for_close(r#"
        let calls = 0;
        globalThis.EgretDesktopScene = {close() {
            calls++;
            return new Promise(resolve => {
                globalThis.EgretRuntimeTasks = {fire(id) { resolve([id, calls]); }};
                EgretDesktop.schedule(7, 2);
            });
        }};
    "#);
    close_headless(&mut runtime, |_| Ok(())).unwrap();
    assert_eq!(runtime.state.borrow().closed.as_deref(), Some("[7,1]"));
}

#[test]
fn a_rejected_dispose_is_a_failed_close() {
    let mut runtime = scene_for_close(r#"
        globalThis.EgretDesktopScene = {async close() { throw Error("save failed"); }};
    "#);
    let error = close_headless(&mut runtime, |_| Ok(())).unwrap_err();
    assert!(error.contains("save failed"), "{error}");
}

#[test]
fn a_throwing_window_save_reports_the_error() {
    let mut runtime = scene_for_close(r#"
        globalThis.EgretDesktopScene = {close() { throw Error("window save failed"); }};
    "#);
    let error = begin_window_close(&mut runtime, &mut None).unwrap_err();
    assert!(error.contains("window save failed"), "{error}");
}

#[test]
fn a_second_close_cannot_finish_or_extend_a_pending_window_save() {
    let mut runtime = scene_for_close(r#"
        let calls = 0;
        globalThis.EgretDesktopScene = {close() {
            if (++calls !== 1) throw Error("repeated close");
            return new Promise(() => {});
        }};
    "#);
    let mut started = None;
    begin_window_close(&mut runtime, &mut started).unwrap();
    let first = started.unwrap();
    begin_window_close(&mut runtime, &mut started).unwrap();
    assert_eq!(started, Some(first));
    runtime.pump();
    assert!(runtime.state.borrow().closed.is_none());
    assert_eq!(window_close_complete(false, std::time::Duration::ZERO, true), Ok(false));
    assert_eq!(window_close_complete(false, CLOSE_LIMIT, true).unwrap_err(), CLOSE_TIMEOUT);
    assert_eq!(window_close_complete(true, CLOSE_LIMIT, true), Ok(true));
    assert_eq!(window_close_complete(false, CLOSE_LIMIT, false), Ok(true));
}

fn at(frames: u32) -> Measure {
    Measure { frames, ..Measure::default() }
}

fn session(lines: &str) -> (Control, Replies) {
    let (tx, rx) = mpsc::sync_channel(32);
    read(io::Cursor::new(lines.as_bytes()), tx).unwrap();
    let sink = Replies::default();
    let mut c = Control::new(PathBuf::new(), rx, Box::new(sink.clone()));
    assert_eq!(c.poll(&mut at(0), true).unwrap(), Action::Run);
    c.completed(1, || panic!("capture before record")).unwrap();
    (c, sink)
}

#[test]
fn commands_are_sequential_and_advance_acknowledges_only_completed_frames() {
    let (mut c, sink) = session("1\tadvance\t2\n2\tinspect\t\n3\tresume\t\n4\tpause\t\n5\tstop\t\n");
    assert_eq!(c.poll(&mut at(1), true).unwrap(), Action::Run);
    c.completed(2, || unreachable!()).unwrap();
    assert_eq!(sink.all().len(), 1);
    assert_eq!(c.poll(&mut at(2), true).unwrap(), Action::Run);
    c.completed(3, || unreachable!()).unwrap();
    assert_eq!(c.poll(&mut at(3), true).unwrap(), Action::Inspect(2));
    c.inspect(2, 3, "{\"frames\":3}\n").unwrap();
    assert_eq!(c.poll(&mut at(3), true).unwrap(), Action::Run);
    c.completed(4, || unreachable!()).unwrap();
    assert_eq!(c.poll(&mut at(4), true).unwrap(), Action::Wait);
    assert_eq!(c.poll(&mut at(4), true).unwrap(), Action::Stop);
    let all = sink.all();
    assert_eq!(all.len(), 6);
    for (id, (frame, paused)) in [(1, true), (3, true), (3, true), (3, false), (4, true), (4, true)].into_iter().enumerate() {
        let response = &all[id];
        assert_eq!(response.get("id").unwrap().as_f64(), Some(id as f64));
        assert_eq!(response.get("frame").unwrap().as_f64(), Some(frame as f64));
        assert_eq!(response.get("paused").unwrap().as_bool(), Some(paused));
        assert_eq!(response.get("ok").unwrap().as_bool(), Some(true));
    }
    assert!(all[2].get("report").unwrap().get("frames").is_some());
    assert!(all[2].get("metrics").unwrap().get("sampleMs").is_some());
}

#[test]
fn window_pause_is_nonblocking_and_hidden_steps_can_be_interrupted() {
    let (tx, rx) = mpsc::sync_channel(4);
    let sink = Replies::default();
    let mut c = Control::new(PathBuf::new(), rx, Box::new(sink.clone()));
    c.completed(1, || unreachable!()).unwrap();
    assert_eq!(c.poll(&mut at(1), false).unwrap(), Action::Wait);
    tx.send(parse("1\tadvance\t2")).unwrap();
    assert_eq!(c.poll(&mut at(1), false).unwrap(), Action::Run);
    c.interrupt(1, "Window hidden").unwrap();
    assert_eq!(c.poll(&mut at(1), false).unwrap(), Action::Wait);
    drop(tx);
    assert_eq!(c.poll(&mut at(1), false).unwrap(), Action::Stop);
    let rows = sink.all();
    assert_eq!(rows.len(), 2);
    assert_eq!(rows[1].get("ok").unwrap().as_bool(), Some(false));
}

#[test]
fn partial_eof_oversized_lines_and_invalid_requests_cannot_execute() {
    let lines = format!("{}\n1\tadvance\t3601\n2\trecord\t0\n3\tscreenshot\t../escape.png\n4\ttap\t3:5\r\n5\tadvance\t20",
        "x".repeat(MAX_LINE + 20));
    let (mut c, sink) = session(&lines);
    for _ in 0..5 { assert_eq!(c.poll(&mut at(1), true).unwrap(), Action::Wait); }
    assert_eq!(c.poll(&mut at(1), true).unwrap(), Action::Stop);
    let rows = sink.all();
    assert_eq!(rows.len(), 6);
    assert!(rows[1..5].iter().all(|r| r.get("ok").unwrap().as_bool() == Some(false)));
    assert_eq!(rows[5].get("ok").unwrap().as_bool(), Some(true));
    for bad in ["7\tstop", "0\tstop\t", "+7\tstop\t", "1\tstop\t\ta", "9007199254740992\tstop\t"] {
        assert!(parse(bad).is_err());
    }
}

#[test]
fn controlled_resize_bounds_physical_size_and_respects_the_window_scale() {
    let (mut c, sink) = session("1\tresize\t480:240:1.5\n2\tresize\t8192:8192\n3\tresize\t800:450:1.5\n4\tresize\t5000:1500\n5\tresize\t800:450\n");
    for headless in [true, true] { assert_eq!(c.poll(&mut at(1), headless).unwrap(), Action::Wait); }
    assert_eq!(c.resizes(), [((480.0, 240.0), Some(1.5))]);
    c.window_scale(2.0);
    for _ in 0..3 { assert_eq!(c.poll(&mut at(1), false).unwrap(), Action::Wait); }
    assert_eq!(c.resizes(), [((800.0, 450.0), None)]);
    let all = sink.all();
    assert_eq!(all.iter().map(|r| r.get("ok").unwrap().as_bool().unwrap()).collect::<Vec<_>>(),
        [true, true, false, false, false, true]);
}

#[test]
fn screenshots_never_overwrite_and_recording_samples_only_completed_frames() {
    let (mut c, sink) = session("7\tscreenshot\t\n8\trecord\t2\n9\tadvance\t4\n10\tendRecord\t\n11\tendRecord\t\n");
    let dir = std::env::temp_dir().join(format!("egret-cpu-record-{}-{}", std::process::id(),
        std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()));
    std::fs::create_dir(&dir).unwrap();
    c.dir = dir.clone();
    let rgba = || Ok((1, 1, vec![0, 40, 80, 255]));
    assert_eq!(c.poll(&mut at(1), true).unwrap(), Action::Shot(7));
    c.shot(7, 1, rgba()).unwrap();
    c.shot(7, 1, Ok((1, 1, vec![255; 4]))).unwrap();
    assert_eq!(c.poll(&mut at(1), true).unwrap(), Action::Wait);
    for frame in 2..=5 {
        assert_eq!(c.poll(&mut at(frame - 1), true).unwrap(), Action::Run);
        c.completed(frame, || { assert!(frame == 2 || frame == 4); rgba() }).unwrap();
    }
    assert_eq!(c.poll(&mut at(5), true).unwrap(), Action::Wait);
    assert_eq!(c.poll(&mut at(5), true).unwrap(), Action::Wait);
    let rows = sink.all();
    assert_eq!(rows[2].get("ok").unwrap().as_bool(), Some(false));
    assert_eq!(rows[5].get("count").unwrap().as_f64(), Some(2.0));
    assert_eq!(rows[5].get("truncated").unwrap().as_bool(), Some(false));
    assert_eq!(rows[6].get("ok").unwrap().as_bool(), Some(false));
    let screenshot = std::fs::read(dir.join("shot-7.png")).unwrap();
    assert_eq!(&screenshot[..8], b"\x89PNG\r\n\x1a\n");
    for name in ["record-8-0.png", "record-8-1.png", "shot-7.png"] {
        assert_eq!(std::fs::read(dir.join(name)).unwrap(), screenshot);
        std::fs::remove_file(dir.join(name)).unwrap();
    }
    std::fs::remove_dir(dir).unwrap();
}

fn key_report(measure: &Measure) -> json::Value {
    let fields = measure.control_keys.fields();
    assert!(!fields.contains("KeyA") && !fields.contains("ShiftLeft"));
    json::parse(&format!("{{{fields}}}")).unwrap()
}

fn inject(control: &mut Control, runtime: &mut js::Runtime, measure: &mut Measure) {
    let place = pointer::Place { x: 0.0, y: 0.0, width: 320.0, height: 200.0 };
    control.inject(runtime, measure, ((1.0, 1.0), 1.0), place).unwrap();
}

#[test]
fn control_keys_distinguish_queue_dispatch_default_action_and_application_acknowledgement() {
    let mut runtime = scene_for_close(r#"
        globalThis.EgretWebGPUHost = { initialFocus: false };
        globalThis.performance = { now: () => 0 };
        globalThis.clearTimeout = () => {};
        globalThis.AbortSignal = class {};
    "#);
    runtime.run_script("page.js", include_str!("../webgpu/page.js")).unwrap();
    runtime.run_script("listen.js", r#"
        if (document.hasFocus()) throw Error('background launch');
        EgretPage.focused(true);
        window.addEventListener('keydown', event => {
            if (event.code === 'KeyA' || event.code === 'KeyC') event.preventDefault();
            if (event.code === 'KeyB' || event.code === 'KeyC') event.egretConsume();
            if (event.code === 'KeyD') Promise.resolve().then(() => event.egretConsume());
        });
    "#).unwrap();
    let (mut c, sink) = session("11\tkeyFocused\tdown:KeyA\n12\tkeyFocused\tdown:KeyB\n13\tkey\tdown:KeyC\n14\tkey\tdown:KeyD\n");
    let mut measure = at(7);
    measure.control_keys.observe(true, false);
    for _ in 0..4 { assert_eq!(c.poll(&mut measure, false).unwrap(), Action::Wait); }
    assert_eq!(measure.keys_sent, 0);
    let replies = sink.all();
    for (i, reply) in replies[1..].iter().enumerate() {
        assert_eq!(reply.get("queued"), Some(&json::Value::Bool(true)));
        assert_eq!(reply.get("keyId").unwrap().as_f64(), Some(11.0 + i as f64));
        assert_eq!(reply.get("taken"), None);
    }
    inject(&mut c, &mut runtime, &mut measure);
    assert_eq!((measure.keys_sent, measure.keys_taken), (4, 2));
    let report = key_report(&measure);
    let recent = report.get("controlKeys").unwrap().get("recent").unwrap().as_array().unwrap();
    assert_eq!(recent.len(), 4);
    for (i, row) in recent.iter().enumerate() {
        assert_eq!(row.get("id").unwrap().as_f64(), Some(11.0 + i as f64));
        assert_eq!(row.get("frame").unwrap().as_f64(), Some(8.0));
        assert_eq!(row.get("status").unwrap().as_str(), Some("delivered"));
        assert_eq!(row.get("focusedOnly").unwrap().as_bool(), Some(i < 2));
        assert_eq!(row.get("taken").unwrap().as_bool(), Some(i == 0 || i == 2));
        assert_eq!(row.get("consumed").unwrap(), &if i == 1 || i == 2 { json::Value::Bool(true) } else { json::Value::Null });
    }
}

#[test]
fn control_keys_do_not_cross_blur_or_leave_repeats_modifiers_or_unpaired_releases() {
    let mut runtime = scene_for_close(r#"
        const log = [];
        globalThis.EgretDesktopScene = {keyEvent(phase, sample) {
            log.push([phase, sample.repeat, sample.shiftKey]);
            return phase === 'down';
        }};
    "#);
    let (mut c, sink) = session(concat!(
        "1\tkeyFocused\tdown:KeyA\n2\tkeyFocused\tdown:ShiftLeft\n3\tkeyFocused\tdown:ShiftLeft\n",
        "4\tkeyFocused\tdown:KeyA\n5\tkeyFocused\tup:ShiftLeft\n6\tkeyFocused\tdown:KeyA\n",
        "7\tkeyFocused\tup:KeyA\n8\tkeyFocused\tdown:KeyA\n9\trelease\t\n",
        "10\tkeyFocused\tdown:KeyA\n11\tkeyFocused\tdown:KeyA\n"));
    let mut measure = at(1);
    measure.control_keys.observe(false, false);
    c.poll(&mut measure, false).unwrap();
    assert_eq!(sink.all()[1].get("queued").unwrap().as_bool(), Some(false));
    measure.control_keys.observe(true, false);
    for _ in 0..2 { c.poll(&mut measure, false).unwrap(); }
    inject(&mut c, &mut runtime, &mut measure);
    measure.frames += 1;
    c.poll(&mut measure, false).unwrap();
    measure.control_keys.observe(false, false);
    c.blur(&mut runtime, &mut measure).unwrap();
    c.blur(&mut runtime, &mut measure).unwrap();
    measure.control_keys.observe(true, false);
    for _ in 0..3 { c.poll(&mut measure, false).unwrap(); }
    inject(&mut c, &mut runtime, &mut measure);
    for _ in 0..2 { c.poll(&mut measure, false).unwrap(); }
    // Even a brief visibility change between enqueue and dispatch invalidates a guarded key.
    c.poll(&mut measure, false).unwrap();
    measure.control_keys.observe(true, true);
    c.poll(&mut measure, false).unwrap();
    measure.control_keys.observe(true, false);
    inject(&mut c, &mut runtime, &mut measure);
    runtime.run_script("releases.js", r#"
        const wanted = [['down',false,true], ['down',true,true], ['up',false,false], ['down',false,false], ['up',false,false]];
        if (JSON.stringify(log) !== JSON.stringify(wanted)) throw Error(JSON.stringify(log));
    "#).unwrap();
    let report = key_report(&measure);
    let recent = report.get("controlKeys").unwrap().get("recent").unwrap().as_array().unwrap();
    assert_eq!(recent.len(), 10);
    for (id, status) in [(1, "blocked"), (4, "blocked"), (5, "blocked"), (6, "delivered"),
        (7, "delivered"), (8, "cancelled"), (10, "blocked"), (11, "blocked")] {
        let row = recent.iter().find(|row| row.get("id").unwrap().as_f64() == Some(id as f64)).unwrap();
        assert_eq!(row.get("status").unwrap().as_str(), Some(status));
        assert_eq!(row.get("consumed"), Some(&json::Value::Null));
    }
}

#[test]
fn control_keys_preserve_ordinary_replay_without_claiming_focus_and_bound_history() {
    let mut runtime = scene_for_close("globalThis.EgretDesktopScene = {keyEvent() { return true; }};");
    let (mut c, sink) = session("17\tkeyFocused\tdown:KeyA\n18\tkey\tdown:KeyA\n19\tkey\tup:KeyA\n");
    let mut measure = at(1);
    for _ in 0..3 { c.poll(&mut measure, true).unwrap(); }
    inject(&mut c, &mut runtime, &mut measure);
    assert_eq!(sink.all()[1].get("ok").unwrap().as_bool(), Some(false));
    assert_eq!(measure.keys_taken, 2);
    let report = key_report(&measure);
    assert_eq!(report.get("inputFocus"), Some(&json::Value::Null));
    measure.control_keys.observe(false, false);
    for id in 20..=275 {
        c.input.enqueue(id, "key", "down:KeyA", &mut measure).unwrap();
    }
    inject(&mut c, &mut runtime, &mut measure);
    let report = key_report(&measure);
    let history = report.get("controlKeys").unwrap();
    let recent = history.get("recent").unwrap().as_array().unwrap();
    assert_eq!(history.get("dropped").unwrap().as_f64(), Some(3.0));
    assert_eq!(recent.len(), 256);
    assert_eq!(recent[0].get("id").unwrap().as_f64(), Some(20.0));
    assert_eq!(recent[255].get("focused").unwrap().as_bool(), Some(false));
}

#[test]
fn physical_press_after_refocus_requires_a_new_press_before_repeats_or_release() {
    use crate::accept_key;
    assert!(!accept_key(true, false, false, false, false));
    assert!(!accept_key(true, false, true, false, true));
    assert!(!accept_key(true, true, false, false, true));
    assert!(!accept_key(false, false, false, false, true));
    assert!(accept_key(true, false, false, false, true));
    assert!(accept_key(true, true, false, true, true));
    assert!(accept_key(false, false, true, true, true));
}

#[test]
fn control_keys_mark_a_failed_dispatch_and_cancel_the_rest_even_after_a_non_key_failure() {
    for failing_key in [true, false] {
        let mut runtime = scene_for_close(r#"
            globalThis.EgretDesktopScene = {
                keyEvent(phase, sample) {
                    if (sample.code === 'KeyB') throw Error('key failed');
                    return true;
                },
                touch() { throw Error('tap failed'); }
            };
        "#);
        let (mut c, _) = session("");
        let mut measure = at(4);
        measure.control_keys.observe(true, false);
        c.input.enqueue(1, "key", "down:KeyA", &mut measure).unwrap();
        let (verb, arg) = if failing_key { ("keyFocused", "down:KeyB") } else { ("tap", "1:2") };
        c.input.enqueue(2, verb, arg, &mut measure).unwrap();
        c.input.enqueue(3, "keyFocused", "down:KeyC", &mut measure).unwrap();
        c.input.enqueue(4, "key", "up:KeyA", &mut measure).unwrap();
        let place = pointer::Place { x: 0.0, y: 0.0, width: 320.0, height: 200.0 };
        let error = c.inject(&mut runtime, &mut measure, ((1.0, 1.0), 1.0), place).unwrap_err();
        assert!(error.contains(if failing_key { "key failed" } else { "tap failed" }), "{error}");
        c.cancel(&mut measure);
        let report = key_report(&measure);
        let recent = report.get("controlKeys").unwrap().get("recent").unwrap().as_array().unwrap();
        assert_eq!(recent.len(), if failing_key { 4 } else { 3 });
        assert_eq!(recent[0].get("status").unwrap().as_str(), Some("delivered"));
        if failing_key {
            assert_eq!(recent[1].get("status").unwrap().as_str(), Some("failed"));
            assert_eq!(recent[1].get("frame").unwrap().as_f64(), Some(5.0));
            assert_eq!(recent[1].get("taken"), Some(&json::Value::Null));
            assert_eq!(recent[1].get("consumed"), Some(&json::Value::Null));
        }
        for (i, row) in recent[recent.len()-2..].iter().enumerate() {
            assert_eq!(row.get("id").unwrap().as_f64(), Some(3.0 + i as f64));
            assert_eq!(row.get("status").unwrap().as_str(), Some("cancelled"));
            assert_eq!(row.get("frame").unwrap().as_f64(), Some(4.0));
        }
    }
}

#[test]
fn control_keys_drop_background_holds_and_release_invalidated_ups_on_restore() {
    let mut runtime = scene_for_close(r#"
        const log = [];
        globalThis.EgretDesktopScene = {keyEvent(phase, sample) {
            log.push([phase, sample.code, sample.repeat, sample.shiftKey]);
            return false;
        }};
    "#);
    let (mut c, _) = session("");
    let mut measure = at(1);
    measure.control_keys.observe(false, false);
    c.input.enqueue(1, "key", "down:ShiftLeft", &mut measure).unwrap();
    c.input.enqueue(2, "key", "down:KeyA", &mut measure).unwrap();
    inject(&mut c, &mut runtime, &mut measure);
    measure.control_keys.observe(true, false);
    c.regain(&mut runtime, &mut measure).unwrap();
    c.input.enqueue(3, "keyFocused", "down:KeyA", &mut measure).unwrap();
    inject(&mut c, &mut runtime, &mut measure);
    c.input.enqueue(4, "keyFocused", "up:KeyA", &mut measure).unwrap();
    // Simulate a hidden and restored window with no intervening blur.
    measure.control_keys.observe(true, true);
    measure.control_keys.observe(true, false);
    inject(&mut c, &mut runtime, &mut measure);
    c.input.enqueue(5, "keyFocused", "down:KeyA", &mut measure).unwrap();
    inject(&mut c, &mut runtime, &mut measure);
    runtime.run_script("fresh.js", r#"
        const wanted = [['down','ShiftLeft',false,true], ['down','KeyA',false,true], ['up','KeyA',false,true],
            ['up','ShiftLeft',false,false], ['down','KeyA',false,false], ['up','KeyA',false,false], ['down','KeyA',false,false]];
        if (JSON.stringify(log) !== JSON.stringify(wanted)) throw Error(JSON.stringify(log));
    "#).unwrap();
    let report = key_report(&measure);
    let recent = report.get("controlKeys").unwrap().get("recent").unwrap().as_array().unwrap();
    assert_eq!(recent.len(), 5);
    assert_eq!(recent[3].get("status").unwrap().as_str(), Some("blocked"));
    assert_eq!(recent[4].get("status").unwrap().as_str(), Some("delivered"));
}

#[test]
fn control_keys_release_to_the_previous_owner_after_focus_or_visibility_changes() {
    let mut runtime = scene_for_close(r#"
        globalThis.EgretWebGPUHost = { initialFocus: true, canvasDevice: () => ({}) };
        globalThis.performance = { now: () => 0 };
        globalThis.clearTimeout = () => {};
        globalThis.AbortSignal = class {};
    "#);
    runtime.run_script("page.js", include_str!("../webgpu/page.js")).unwrap();
    runtime.run_script("listen.js", r#"
        const main = document.querySelector('canvas'), ui = document.openEgretOverlay().canvas, log = [];
        const note = name => log.push([name, document.hasFocus(), document.hidden]);
        window.addEventListener('keyup', e => note('window:' + e.code));
        ui.addEventListener('keyup', e => note('editor:' + e.code));
        window.addEventListener('blur', () => note('blur'));
        document.addEventListener('visibilitychange', () => note('visibility'));
    "#).unwrap();
    let (mut c, _) = session("");
    let mut measure = at(1);
    measure.control_keys.observe(true, false);
    c.input.enqueue(1, "keyFocused", "down:KeyA", &mut measure).unwrap();
    inject(&mut c, &mut runtime, &mut measure);
    runtime.run_script("editor.js", "ui.focus(); ui.setTextInput({x: 1, y: 2, width: 2, height: 16});").unwrap();
    c.input.enqueue(2, "keyFocused", "down:Enter", &mut measure).unwrap();
    inject(&mut c, &mut runtime, &mut measure);
    measure.control_keys.observe(false, false);
    runtime.call_void("EgretPage", "beginBlur", &[]).unwrap();
    c.blur(&mut runtime, &mut measure).unwrap();
    runtime.run_script("restore.js", "EgretPage.focused(false); EgretPage.focused(false); EgretPage.focused(true); main.focus();").unwrap();
    measure.control_keys.observe(true, false);
    c.input.enqueue(3, "keyFocused", "down:KeyA", &mut measure).unwrap();
    inject(&mut c, &mut runtime, &mut measure);
    measure.control_keys.observe(true, true);
    runtime.call_void("EgretPage", "beginHide", &[]).unwrap();
    c.blur(&mut runtime, &mut measure).unwrap();
    runtime.run_script("check.js", r#"
        EgretDesktopScene.pause(); EgretDesktopScene.pause(); EgretDesktopScene.resume();
        const wanted = [['editor:Enter',false,false], ['window:KeyA',false,false], ['blur',false,false],
            ['window:KeyA',false,true], ['visibility',false,true], ['visibility',true,false]];
        if (JSON.stringify(log) !== JSON.stringify(wanted)) throw Error(JSON.stringify(log));
    "#).unwrap();
}
