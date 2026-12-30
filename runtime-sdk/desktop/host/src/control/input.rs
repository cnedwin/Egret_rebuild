// SPDX-License-Identifier: Apache-2.0
//! Scripted gestures use the same stage units and dispatch as the CLI. No
//! Win32 input is sent and no physical key or gamepad state is changed.
use crate::{js, pads, pointer, typing, Measure};
use winit::event::Ime;
use winit::keyboard::ModifiersState;

enum Input {
    Tap(f64, f64),
    Mouse(pointer::Step),
    Key(bool, String),
    Pad(pads::Step),
    Text(Vec<Ime>),
    Release,
}

fn parse(verb: &str, arg: &str) -> Option<Input> {
    let step = format!("0:{arg}");
    match verb {
        "tap" => {
            let (x, y) = arg.split_once(':')?;
            let (x, y) = (x.parse::<f64>().ok()?, y.parse::<f64>().ok()?);
            (x.is_finite() && y.is_finite()).then_some(Input::Tap(x, y))
        }
        "mouse" => Some(Input::Mouse(pointer::parse_mouse(&step)?.1)),
        "wheel" => Some(Input::Mouse(pointer::parse_wheel(&step)?.1)),
        "key" => {
            let (phase, code) = arg.split_once(':')?;
            let down = match phase { "down" => true, "up" => false, _ => return None };
            ((1..=64).contains(&code.len()) && code.chars().all(|ch| ch.is_ascii_alphanumeric()))
                .then(|| Input::Key(down, code.into()))
        }
        "pad" => Some(Input::Pad(pads::parse_step(&step)?)),
        "compose" | "commit" => Some(Input::Text(typing::parse_step(&step, verb == "commit")?.1)),
        "release" if arg.is_empty() => Some(Input::Release),
        _ => None,
    }
}

#[derive(Default)]
pub(super) struct Inputs {
    queued: Vec<Input>,
    mouse: pointer::Mouse,
    modifiers: ModifiersState,
    held: Vec<String>,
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
    pub(super) fn enqueue(&mut self, verb: &str, arg: &str) -> Result<(), &'static str> {
        let input = parse(verb, arg).ok_or("Unknown command or invalid argument")?;
        if matches!(input, Input::Release) {
            // A reset cancels gestures accepted while paused but not started.
            self.queued.clear();
        }
        if self.queued.len() >= 256 { return Err("Too many inputs for one frame"); }
        self.queued.push(input);
        Ok(())
    }

    fn key(&mut self, runtime: &mut js::Runtime, measure: &mut Measure, down: bool, code: &str) -> Result<(), String> {
        let repeat = self.held.iter().any(|key| key == code);
        if down && !repeat { self.held.push(code.into()); }
        if !down { self.held.retain(|key| key != code); }
        self.modifiers = self.held.iter().fold(ModifiersState::empty(), |bits, key| bits | crate::modifier_of(key));
        let key = crate::key_of_code(code);
        let key = if self.modifiers.shift_key() && key.len() == 1 { key.to_ascii_uppercase() } else { key };
        let sample = crate::key_sample(code, &key, self.modifiers, repeat && down);
        let phase = if down { "down" } else { "up" };
        let taken = runtime.call_bool("EgretDesktopScene", "keyEvent", &[js::Arg::Text(phase.into()), js::Arg::Json(sample)])?;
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
        let cancel = matches!(self.queued.first(), Some(Input::Release));
        while self.taps.first().is_some_and(|tap| cancel || measure.frames.saturating_sub(tap.start) >= 2) {
            let tap = self.taps.remove(0);
            tap.tell(if cancel { "cancel" } else { "up" }, runtime, measure, unit, place)?;
        }
        for event in std::mem::take(&mut self.queued) {
            match event {
                Input::Tap(x, y) => {
                    let mut id = 1;
                    while self.taps.iter().any(|tap| tap.id == id) { id += 1; }
                    let tap = Tap { id, start: measure.frames, x, y };
                    tap.tell("down", runtime, measure, unit, place)?;
                    self.taps.push(tap);
                }
                Input::Key(down, code) => self.key(runtime, measure, down, &code)?,
                Input::Mouse(step) => crate::step_mouse(runtime, &mut self.mouse, step, (unit, ratio), place,
                    pointer::held(self.modifiers), measure)?,
                Input::Pad(step) => {
                    pads::script(&mut self.pad, &[step], 0);
                    self.tell_pad(runtime, measure)?;
                }
                Input::Text(events) => self.text(runtime, measure, events)?,
                Input::Release => {
                    while let Some(code) = self.held.pop() {
                        self.key(runtime, measure, false, &code)?;
                    }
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
        for (verb, arg) in [("tap", "0:0"), ("mouse", "down:3:4:left"), ("wheel", "5:6:7:8"),
            ("key", "down:KeyW"), ("pad", "lx=-0.5"), ("compose", ""), ("commit", "一:二")] {
            inputs.enqueue(verb, arg).unwrap();
        }
        for (verb, arg) in [("tap", "NaN:0"), ("key", "down:!"), ("mouse", "move:2:inf"),
            ("pad", "lx=2"), ("commit", ""), ("release", "../bad")] {
            assert!(inputs.enqueue(verb, arg).is_err());
        }
        assert_eq!(inputs.queued.len(), 7);
        inputs.enqueue("release", "").unwrap();
        assert!(matches!(inputs.queued.as_slice(), [Input::Release]));
    }
}
