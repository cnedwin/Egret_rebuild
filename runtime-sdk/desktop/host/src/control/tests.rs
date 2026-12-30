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

fn session(lines: &str) -> (Control, Replies) {
    let (tx, rx) = mpsc::sync_channel(32);
    read(io::Cursor::new(lines.as_bytes()), tx).unwrap();
    let sink = Replies::default();
    let mut c = Control::new(PathBuf::new(), rx, Box::new(sink.clone()));
    assert_eq!(c.poll(0, true).unwrap(), Action::Run);
    c.completed(1, || panic!("capture before record")).unwrap();
    (c, sink)
}

#[test]
fn commands_are_sequential_and_advance_acknowledges_only_completed_frames() {
    let (mut c, sink) = session("1\tadvance\t2\n2\tinspect\t\n3\tresume\t\n4\tpause\t\n5\tstop\t\n");
    assert_eq!(c.poll(1, true).unwrap(), Action::Run);
    c.completed(2, || unreachable!()).unwrap();
    assert_eq!(sink.all().len(), 1);
    assert_eq!(c.poll(2, true).unwrap(), Action::Run);
    c.completed(3, || unreachable!()).unwrap();
    assert_eq!(c.poll(3, true).unwrap(), Action::Inspect(2));
    c.inspect(2, 3, "{\"frames\":3}\n").unwrap();
    assert_eq!(c.poll(3, true).unwrap(), Action::Run);
    c.completed(4, || unreachable!()).unwrap();
    assert_eq!(c.poll(4, true).unwrap(), Action::Wait);
    assert_eq!(c.poll(4, true).unwrap(), Action::Stop);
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
    assert_eq!(c.poll(1, false).unwrap(), Action::Wait);
    tx.send(parse("1\tadvance\t2")).unwrap();
    assert_eq!(c.poll(1, false).unwrap(), Action::Run);
    c.interrupt(1, "Window hidden").unwrap();
    assert_eq!(c.poll(1, false).unwrap(), Action::Wait);
    drop(tx);
    assert_eq!(c.poll(1, false).unwrap(), Action::Stop);
    let rows = sink.all();
    assert_eq!(rows.len(), 2);
    assert_eq!(rows[1].get("ok").unwrap().as_bool(), Some(false));
}

#[test]
fn partial_eof_oversized_lines_and_invalid_requests_cannot_execute() {
    let lines = format!("{}\n1\tadvance\t3601\n2\trecord\t0\n3\tscreenshot\t../escape.png\n4\ttap\t3:5\r\n5\tadvance\t20",
        "x".repeat(MAX_LINE + 20));
    let (mut c, sink) = session(&lines);
    for _ in 0..5 { assert_eq!(c.poll(1, true).unwrap(), Action::Wait); }
    assert_eq!(c.poll(1, true).unwrap(), Action::Stop);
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
    for headless in [true, true] { assert_eq!(c.poll(1, headless).unwrap(), Action::Wait); }
    assert_eq!(c.resizes(), [((480.0, 240.0), Some(1.5))]);
    c.window_scale(2.0);
    for _ in 0..3 { assert_eq!(c.poll(1, false).unwrap(), Action::Wait); }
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
    assert_eq!(c.poll(1, true).unwrap(), Action::Shot(7));
    c.shot(7, 1, rgba()).unwrap();
    c.shot(7, 1, Ok((1, 1, vec![255; 4]))).unwrap();
    assert_eq!(c.poll(1, true).unwrap(), Action::Wait);
    for frame in 2..=5 {
        assert_eq!(c.poll(frame - 1, true).unwrap(), Action::Run);
        c.completed(frame, || { assert!(frame == 2 || frame == 4); rgba() }).unwrap();
    }
    assert_eq!(c.poll(5, true).unwrap(), Action::Wait);
    assert_eq!(c.poll(5, true).unwrap(), Action::Wait);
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
