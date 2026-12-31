// SPDX-License-Identifier: Apache-2.0
//! Scripted gestures use the same stage units and dispatch as the CLI. No
//! Win32 input is sent and no physical key or gamepad state is changed.
use super::keys::Request;
use crate::{js, pads, pointer, typing, Measure};
use std::collections::VecDeque;
use winit::event::Ime;
use winit::keyboard::ModifiersState;

enum Input {
    Tap(f64, f64),
    Mouse(pointer::Step),
    Key(Request, String),
    Pad(pads::Step),
    Text(Vec<Ime>),
    Release,
}

fn parse(id: u64, verb: &str, arg: &str, changes: u64) -> Option<Input> {
    let step = format!("0:{arg}");
    match verb {
        "tap" => {
            let (x, y) = arg.split_once(':')?;
            let (x, y) = (x.parse::<f64>().ok()?, y.parse::<f64>().ok()?);
            (x.is_finite() && y.is_finite()).then_some(Input::Tap(x, y))
        }
        "mouse" => Some(Input::Mouse(pointer::parse_mouse(&step)?.1)),
        "wheel" => Some(Input::Mouse(pointer::parse_wheel(&step)?.1)),
        "key" | "keyFocused" => {
            let (phase, code) = arg.split_once(':')?;
            let down = match phase { "down" => true, "up" => false, _ => return None };
            ((1..=64).contains(&code.len()) && code.chars().all(|ch| ch.is_ascii_alphanumeric()))
                .then(|| Input::Key(Request { id, down, generation: (verb == "keyFocused").then_some(changes) }, code.into()))
        }
        "pad" => Some(Input::Pad(pads::parse_step(&step)?)),
        "compose" | "commit" => Some(Input::Text(typing::parse_step(&step, verb == "commit")?.1)),
        "release" if arg.is_empty() => Some(Input::Release),
        _ => None,
    }
}

#[derive(Default)]
pub(super) struct Inputs {
    queued: VecDeque<Input>,
    mouse: pointer::Mouse,
    modifiers: ModifiersState,
    held: Vec<String>,
    held_generation: u64,
    method: typing::Method,
    pad: Option<pads::Pad>,
    taps: Vec<Tap>,
}

struct Tap {
    id: u32,
    start: u32,
    x: f64,
    y: f64,
}

impl Tap {
    fn tell(&self, phase: &str, runtime: &mut js::Runtime, measure: &mut Measure,
        unit: (f64, f64), place: pointer::Place) -> Result<(), String> {
        let args = [js::Arg::Text(phase.into()), js::Arg::Number(self.id as f64), js::Arg::Number(self.x * unit.0),
            js::Arg::Number(self.y * unit.1), js::Arg::Number(place.width), js::Arg::Number(place.height)];
        measure.taps_sent += 1;
        measure.taps_accepted += u32::from(runtime.call_bool("EgretDesktopScene", "touch", &args)?);
        Ok(())
    }
}

impl Inputs {
    pub(super) fn enqueue(&mut self, id: u64, verb: &str, arg: &str, measure: &mut Measure) -> Result<(), &'static str> {
        let input = parse(id, verb, arg, measure.control_keys.changes).ok_or("Unknown command or invalid argument")?;
        if let Input::Key(request, _) = &input {
            if !measure.control_keys.permits(*request) {
                measure.control_keys.record(*request, measure.frames, "blocked", None, false);
                return Err("The key needs a visible, focused player window");
            }
        }
        if matches!(input, Input::Release) {
            // A reset cancels gestures accepted while paused but not started.
            self.cancel(measure);
        }
        if self.queued.len() >= 256 { return Err("Too many inputs for one frame"); }
        self.queued.push_back(input);
        Ok(())
    }

    pub(super) fn cancel(&mut self, measure: &mut Measure) {
        for event in self.queued.drain(..) {
            if let Input::Key(request, _) = event {
                measure.control_keys.record(request, measure.frames, "cancelled", None, false);
            }
        }
    }

    /// A blur while paused must not defer guarded presses to the next focus.
    /// Keep ordinary scripted replay available to a visible background window.
    pub(super) fn blur(&mut self, runtime: &mut js::Runtime, measure: &mut Measure) -> Result<(), String> {
        self.queued.retain(|event| {
            if let Input::Key(request, _) = event {
                if request.generation.is_some() {
                    measure.control_keys.record(*request, measure.frames, "blocked", None, false);
                    return false;
                }
            }
            true
        });
        self.release_keys(runtime, measure)
    }

    pub(super) fn release_keys(&mut self, runtime: &mut js::Runtime, measure: &mut Measure) -> Result<(), String> {
        while let Some(code) = self.held.pop() {
            self.key(runtime, measure, false, &code, None)?;
        }
        Ok(())
    }

    fn key(&mut self, runtime: &mut js::Runtime, measure: &mut Measure, down: bool, code: &str, request: Option<Request>) -> Result<(), String> {
        let repeat = self.held.iter().any(|key| key == code);
        if let Some(request) = request {
            if !measure.control_keys.permits(request) || (request.generation.is_some() && !down && !repeat) {
                measure.control_keys.record(request, measure.frames, "blocked", None, false);
                return Ok(());
            }
        }
        if down && !repeat {
            self.held_generation = measure.control_keys.changes;
            self.held.push(code.into());
        }
        if !down { self.held.retain(|key| key != code); }
        self.modifiers = self.held.iter().fold(ModifiersState::empty(), |bits, key| bits | crate::modifier_of(key));
        let key = crate::key_of_code(code);
        let key = if self.modifiers.shift_key() && key.len() == 1 { key.to_ascii_uppercase() } else { key };
        let sample = crate::key_sample(code, &key, self.modifiers, repeat && down);
        let phase = if down { "down" } else { "up" };
        let args = [js::Arg::Text(phase.into()), js::Arg::Json(sample)];
        let taken = if let Some(request) = request {
            let (taken, consumed) = runtime.control_key(&args).inspect_err(|_| {
                measure.control_keys.record(request, measure.frames.saturating_add(1), "failed", None, false);
            })?;
            measure.control_keys.record(request, measure.frames.saturating_add(1), "delivered", Some(taken), consumed);
            taken
        } else {
            runtime.call_bool("EgretDesktopScene", "keyEvent", &args)?
        };
        measure.keys_sent += 1;
        measure.keys_taken += u32::from(taken);
        Ok(())
    }

    fn text(&mut self, runtime: &mut js::Runtime, measure: &mut Measure, events: Vec<Ime>) -> Result<(), String> {
        self.method.follow(runtime.state.borrow().field.map(|field| field.id));
        for event in events {
            let told = self.method.hear(event);
            crate::tell_typing(runtime, &self.method, told, measure)?;
        }
        let told = self.method.settle();
        crate::tell_typing(runtime, &self.method, told, measure)
    }

    fn tell_pad(&self, runtime: &mut js::Runtime, measure: &mut Measure) -> Result<(), String> {
        runtime.call_void("EgretDesktopScene", "gamepads", &[js::Arg::Json(pads::to_json(self.pad.as_slice(), false))])?;
        measure.pad_updates += 1;
        measure.pad_most = measure.pad_most.max(1);
        measure.pad_reader = Some("script");
        Ok(())
    }

    pub(super) fn dispatch(&mut self, runtime: &mut js::Runtime, measure: &mut Measure,
        (unit, ratio): ((f64, f64), f64), place: pointer::Place) -> Result<(), String> {
        let cancel = matches!(self.queued.front(), Some(Input::Release));
        while self.taps.first().is_some_and(|tap| cancel || measure.frames.saturating_sub(tap.start) >= 2) {
            let tap = self.taps.remove(0);
            tap.tell(if cancel { "cancel" } else { "up" }, runtime, measure, unit, place)?;
        }
        // Keep the unstarted tail for cancellation if any dispatch fails.
        loop {
            // A visibility change can invalidate an up without a blur event.
            // Clear the old press and its modifiers even on an otherwise idle step.
            if !self.held.is_empty() || matches!(self.queued.front(), Some(Input::Key(..))) {
                measure.control_keys.refresh();
                if !self.held.is_empty() && measure.control_keys.retired(self.held_generation) {
                    self.release_keys(runtime, measure)?;
                    measure.control_keys.refresh();
                }
            }
            let Some(event) = self.queued.pop_front() else { break };
            match event {
                Input::Tap(x, y) => {
                    let mut id = 1;
                    while self.taps.iter().any(|tap| tap.id == id) { id += 1; }
                    let tap = Tap { id, start: measure.frames, x, y };
                    tap.tell("down", runtime, measure, unit, place)?;
                    self.taps.push(tap);
                }
                Input::Key(request, code) => self.key(runtime, measure, request.down, &code, Some(request))?,
                Input::Mouse(step) => crate::step_mouse(runtime, &mut self.mouse, step, (unit, ratio), place,
                    pointer::held(self.modifiers), measure)?,
                Input::Pad(step) => {
                    pads::script(&mut self.pad, &[step], 0);
                    self.tell_pad(runtime, measure)?;
                }
                Input::Text(events) => self.text(runtime, measure, events)?,
                Input::Release => {
                    self.release_keys(runtime, measure)?;
                    if let Some(cancel) = self.mouse.cancel() {
                        let heard = pointer::tell(runtime, cancel, place, 0)?;
                        measure.mouse_sent += 1;
                        measure.mouse_heard += u32::from(heard);
                    }
                    self.mouse = pointer::Mouse::default();
                    self.text(runtime, measure, vec![Ime::Preedit(String::new(), None)])?;
                    if let Some(pad) = self.pad.as_mut() {
                        pad.buttons.fill((false, 0.0));
                        pad.axes.fill(0.0);
                        self.tell_pad(runtime, measure)?;
                    }
                }
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn input_commands_reuse_checked_script_fields_and_release_cancels_unstarted_gestures() {
        let mut inputs = Inputs::default();
        let mut measure = Measure::default();
        for (verb, arg) in [("tap", "0:0"), ("mouse", "down:3:4:left"), ("wheel", "5:6:7:8"),
            ("key", "down:KeyW"), ("pad", "lx=-0.5"), ("compose", ""), ("commit", "一:二")] {
            inputs.enqueue(1, verb, arg, &mut measure).unwrap();
        }
        for (verb, arg) in [("tap", "NaN:0"), ("key", "down:!"), ("mouse", "move:2:inf"),
            ("pad", "lx=2"), ("commit", ""), ("release", "../bad")] {
            assert!(inputs.enqueue(1, verb, arg, &mut measure).is_err());
        }
        assert_eq!(inputs.queued.len(), 7);
        inputs.enqueue(1, "release", "", &mut measure).unwrap();
        assert_eq!(inputs.queued.len(), 1);
        assert!(matches!(inputs.queued.front(), Some(Input::Release)));
    }
}
