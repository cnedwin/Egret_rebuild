// SPDX-License-Identifier: Apache-2.0
//! Opt-in, process-local development control. Only the reader thread blocks on
//! stdin. Rendering, dispatch, capture and replies stay on the player's thread.
mod capture;
mod input;
mod keys;
pub(crate) use keys::{foreground, KeyHistory};
mod profile;
#[cfg(test)]
mod tests;

use crate::{js, json, pointer, Measure, Options};
use std::io::{self, BufRead, Read, Write};
use std::path::PathBuf;
use std::sync::mpsc::{self, Receiver, TryRecvError};

const MAX_LINE: usize = 16 * 1024;
pub(crate) const CLOSE_LIMIT: std::time::Duration = std::time::Duration::from_secs(3);
pub(crate) const CLOSE_TIMEOUT: &str = "The scene did not finish closing within 3 seconds";

pub(crate) fn begin_close(runtime: &mut js::Runtime) -> Result<(), String> {
    runtime.run_script("close.js",
        "Promise.resolve(EgretDesktopScene.close()).then(x=>EgretDesktop.closed(x),e=>EgretDesktop.fail(String(e)))")
}

/// A second system close must neither acknowledge an incomplete save nor
/// restart its deadline. Both window hosts wait on the original operation.
pub(crate) fn begin_window_close(runtime: &mut js::Runtime,
    started: &mut Option<std::time::Instant>) -> Result<(), String> {
    if started.is_some() { return Ok(()); }
    *started = Some(std::time::Instant::now());
    begin_close(runtime)
}

pub(crate) fn window_close_complete(closed: bool, elapsed: std::time::Duration,
    controlled: bool) -> Result<bool, String> {
    if closed { return Ok(true); }
    if elapsed < CLOSE_LIMIT { return Ok(false); }
    if controlled { Err(CLOSE_TIMEOUT.into()) } else { Ok(true) }
}

/// A controlled stop, including EOF, must give the scene its save/dispose
/// turn. Do not request another animation frame or mix more audio. A fixed
/// clock normally moves only on frames, so let disposal timers run in real time.
pub(crate) fn close_headless(runtime: &mut js::Runtime,
    drain: impl Fn(&mut js::Runtime) -> Result<(), String>) -> Result<(), String> {
    if !runtime.scene_has("close") { return Ok(()); }
    let started = std::time::Instant::now();
    let virtual_start = runtime.state.borrow().virtual_ms;
    begin_close(runtime)?;
    loop {
        {
            let state = runtime.state.borrow();
            if let Some(error) = &state.failure { return Err(error.clone()); }
            if state.closed.is_some() { return Ok(()); }
        }
        let elapsed = started.elapsed();
        if elapsed >= CLOSE_LIMIT { return Err(CLOSE_TIMEOUT.into()); }
        if let Some(start) = virtual_start {
            runtime.state.borrow_mut().virtual_ms = Some(start + elapsed.as_secs_f64() * 1000.0);
        }
        runtime.pump();
        drain(runtime)?;
        std::thread::sleep(std::time::Duration::from_millis(2));
    }
}
type Image = Result<(u32, u32, Vec<u8>), String>;
type Resize = ((f64, f64), Option<f64>);

#[derive(Debug, PartialEq)]
pub(crate) enum Action {
    Run,
    Wait,
    Stop,
    Inspect(u64),
    Shot(u64),
}

struct Command {
    id: u64,
    verb: String,
    arg: String,
}

type Message = Result<Command, (u64, &'static str)>;

fn positive<T: std::str::FromStr + PartialOrd + Default>(text: &str, max: T) -> Option<T> {
    if !text.bytes().all(|b| b.is_ascii_digit()) { return None; }
    text.parse().ok().filter(|v| *v > T::default() && *v <= max)
}

fn fits(width: f64, height: f64, scale: f64) -> bool {
    let (w, h) = ((width * scale).ceil(), (height * scale).ceil());
    w >= 1.0 && h >= 1.0 && w.max(h) <= 8192.0 && w * h <= crate::SUPERSAMPLED_PIXELS as f64
}

fn parse(line: &str) -> Message {
    let mut fields = line.split('\t');
    let id = positive(fields.next().unwrap_or(""), 9_007_199_254_740_991_u64).ok_or((0, "Expected a positive request id"))?;
    match (fields.next(), fields.next(), fields.next()) {
        (Some(verb), Some(arg), None) if !verb.is_empty() && !line.contains(['\r', '\n', '\0']) =>
            Ok(Command { id, verb: verb.to_owned(), arg: arg.to_owned() }),
        _ => Err((id, "Expected id, command and argument separated by tabs")),
    }
}

fn read(mut stream: impl BufRead, tx: mpsc::SyncSender<Message>) -> io::Result<()> {
    let mut line = Vec::new();
    loop {
        line.clear();
        if stream.by_ref().take(MAX_LINE as u64 + 1).read_until(b'\n', &mut line)? == 0 { return Ok(()); }
        let whole = line.last() == Some(&b'\n');
        let message = if line.len() > MAX_LINE {
            if !whole { stream.skip_until(b'\n')?; }
            Err((0, "Control line too long"))
        } else if !whole {
            // A disconnected sender's partial request must never take effect.
            return Ok(());
        } else {
            line.pop();
            if line.last() == Some(&b'\r') { line.pop(); }
            std::str::from_utf8(&line).map_err(|_| (0, "Expected UTF-8")).and_then(parse)
        };
        if tx.send(message).is_err() { return Ok(()); }
    }
}

pub(crate) struct Control {
    dir: PathBuf,
    rx: Receiver<Message>,
    started: bool,
    paused: bool,
    advance: Option<(u64, u32)>,
    recording: Option<capture::Recording>,
    input: input::Inputs,
    resizes: Vec<Resize>,
    density: f64,
    profile: profile::Sampler,
    out: Box<dyn Write>,
}

impl Control {
    pub(crate) fn open(options: &Options) -> Result<Option<Self>, String> {
        let Some(dir) = &options.control_dir else { return Ok(None) };
        let meta = dir.symlink_metadata().map_err(|e| format!("control directory: {e}"))?;
        if !meta.is_dir() || meta.is_symlink() {
            return Err("Control needs an existing directory of its own".into());
        }
        let dir = dir.canonicalize().map_err(|e| format!("control directory: {e}"))?;
        // A bounded inbox avoids unbounded allocation while an advance runs.
        let (tx, rx) = mpsc::sync_channel(16);
        std::thread::Builder::new().name("egret-control".into()).spawn(move || {
            if let Err(error) = read(io::stdin().lock(), tx) {
                eprintln!("egret: control input: {error}");
            }
        }).map_err(|e| format!("control input: {e}"))?;
        let mut control = Self::new(dir, rx, Box::new(io::stdout()));
        control.density = options.scale;
        Ok(Some(control))
    }

    fn new(dir: PathBuf, rx: Receiver<Message>, out: Box<dyn Write>) -> Self {
        Self { dir, rx, out, started: false, paused: true, advance: None, recording: None,
            density: 1.0, input: input::Inputs::default(), resizes: Vec::new(), profile: profile::Sampler::new() }
    }

    fn reply(&mut self, id: u64, frame: u32, extra: &str) -> Result<(), String> {
        let text = format!("EGRET_CONTROL {{\"id\":{id},\"frame\":{frame},\"paused\":{}{extra}}}\n", self.paused);
        self.out.write_all(text.as_bytes()).and_then(|_| self.out.flush()).map_err(|e| format!("control output: {e}"))
    }

    fn ok(&mut self, id: u64, frame: u32) -> Result<(), String> {
        self.reply(id, frame, ",\"ok\":true")
    }

    fn fail(&mut self, id: u64, frame: u32, reason: &str) -> Result<(), String> {
        self.reply(id, frame, &format!(",\"ok\":false,\"error\":{}", json::quote(reason)))
    }

    fn next(&self) -> Action {
        if self.paused { Action::Wait } else { Action::Run }
    }

    /// A headless run can sleep on its inbox when paused. Window callers
    /// must keep dispatching native messages and checking for input.
    pub(crate) fn poll(&mut self, measure: &mut Measure, headless: bool) -> Result<Action, String> {
        let frame = measure.frames;
        if !self.started || self.advance.is_some() { return Ok(Action::Run); }
        let message = if headless && self.paused {
            self.rx.recv().map_err(|_| TryRecvError::Disconnected)
        } else {
            self.rx.try_recv()
        };
        let Command { id, verb, arg } = match message {
            Err(TryRecvError::Disconnected) => {
                self.input.cancel(measure);
                return Ok(Action::Stop);
            }
            Err(TryRecvError::Empty) => return Ok(self.next()),
            Ok(Err((id, reason))) => {
                self.fail(id, frame, reason)?;
                return Ok(self.next());
            }
            Ok(Ok(command)) => command,
        };
        measure.control_keys.refresh();
        let result = match verb.as_str() {
            "stop" if arg.is_empty() => {
                self.input.cancel(measure);
                self.ok(id, frame)?;
                return Ok(Action::Stop);
            }
            "inspect" if arg.is_empty() => return Ok(Action::Inspect(id)),
            "screenshot" if arg.is_empty() => return Ok(Action::Shot(id)),
            "pause" | "resume" if arg.is_empty() => {
                self.paused = verb == "pause";
                Ok(())
            }
            "advance" => match positive::<u32>(&arg, 3600) {
                Some(count) => {
                    self.advance = Some((id, count));
                    self.paused = false;
                    return Ok(Action::Run);
                }
                None => Err("advance needs 1 to 3600 frames"),
            },
            "record" if self.recording.is_some() => Err("A recording is already open"),
            "record" => match positive::<u32>(&arg, 600) {
                Some(interval) => {
                    self.recording = Some(capture::Recording::new(id, interval));
                    Ok(())
                }
                None => Err("record needs an interval of 1 to 600 frames"),
            },
            "endRecord" if arg.is_empty() => match self.recording.take() {
                Some(record) => {
                    self.reply(id, frame, &record.summary())?;
                    return Ok(self.next());
                }
                None => Err("No recording is open"),
            },
            "resize" => match crate::parse_resize(&format!("0:{arg}")) {
                Some((_, (w, h), scale)) if w >= 1.0 && h >= 1.0 && (headless || scale.is_none()) &&
                    fits(w, h, scale.unwrap_or(self.density)) && self.resizes.len() < 32 => {
                    self.density = scale.unwrap_or(self.density);
                    self.resizes.push(((w, h), scale));
                    Ok(())
                }
                _ => Err("Expected a visible size; only headless accepts a pixel ratio"),
            },
            _ => self.input.enqueue(id, &verb, &arg, measure),
        };
        if matches!(verb.as_str(), "key" | "keyFocused") {
            let ok = result.is_ok();
            let error = result.err().map_or_else(String::new, |why| format!(",\"error\":{}", json::quote(why)));
            self.reply(id, frame, &format!(",\"ok\":{ok},\"keyId\":{id},\"queued\":{ok}{error}"))?;
            return Ok(self.next());
        }
        match result {
            Ok(()) => self.ok(id, frame)?,
            Err(message) => self.fail(id, frame, message)?,
        }
        Ok(self.next())
    }

    pub(crate) fn blur(&mut self, runtime: &mut js::Runtime, measure: &mut Measure) -> Result<(), String> {
        self.input.blur(runtime, measure)
    }

    /// End a background replay's held keys before the page gains focus.
    pub(crate) fn regain(&mut self, runtime: &mut js::Runtime, measure: &mut Measure) -> Result<(), String> {
        self.input.release_keys(runtime, measure)
    }

    pub(crate) fn cancel(&mut self, measure: &mut Measure) {
        self.input.cancel(measure);
    }

    pub(crate) fn window_scale(&mut self, density: f64) {
        self.density = density;
    }

    pub(crate) fn resizes(&mut self) -> Vec<Resize> {
        std::mem::take(&mut self.resizes)
    }

    pub(crate) fn inject(&mut self, runtime: &mut js::Runtime, measure: &mut Measure,
        scale: ((f64, f64), f64), place: pointer::Place) -> Result<(), String> {
        let result = self.input.dispatch(runtime, measure, scale, place);
        if result.is_err() { self.input.cancel(measure); }
        result
    }

    pub(crate) fn inspect(&mut self, id: u64, frame: u32, report: &str) -> Result<(), String> {
        let metrics = self.profile.sample();
        self.reply(id, frame, &format!(",\"ok\":true,\"report\":{},\"metrics\":{}", report.trim(), metrics.trim()))
    }

    pub(crate) fn shot(&mut self, id: u64, frame: u32, image: Image) -> Result<(), String> {
        let file = format!("shot-{id}.png");
        match capture::save(&self.dir, &file, image, None) {
            Ok(_) => self.reply(id, frame, &format!(",\"ok\":true,\"file\":\"{file}\"")),
            Err(message) => self.fail(id, frame, &message),
        }
    }

    pub(crate) fn interrupt(&mut self, frame: u32, reason: &str) -> Result<(), String> {
        if let Some((id, _)) = self.advance.take() {
            self.paused = true;
            self.fail(id, frame, reason)?;
        }
        Ok(())
    }

    pub(crate) fn completed(&mut self, frame: u32, picture: impl FnOnce() -> Image) -> Result<(), String> {
        if !self.started {
            self.started = true;
            return self.ok(0, frame);
        }
        if let Some(recording) = &mut self.recording {
            recording.frame(&self.dir, picture);
        }
        if let Some((id, remaining)) = self.advance {
            if remaining == 1 {
                self.advance = None;
                self.paused = true;
                self.ok(id, frame)?;
            } else {
                self.advance = Some((id, remaining - 1));
            }
        }
        Ok(())
    }
}
