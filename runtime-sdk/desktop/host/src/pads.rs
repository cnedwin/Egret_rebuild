// SPDX-License-Identifier: Apache-2.0
//! Gamepads for the scene, in the W3C standard layout that Play reads through
//! `navigator.getGamepads`. gilrs reads them: Windows.Gaming.Input on
//! Windows, evdev through udev on Linux and IOKit on macOS. A headless run
//! takes a scripted pad instead.

use crate::json;
use gilrs::{Axis, Button, Gilrs, MappingSource};

/// The standard layout's buttons in W3C order, with the names that `--pad`
/// and Play's `pad:` keys give them. gilrs calls a shoulder button a trigger
/// and a trigger a second trigger.
pub const BUTTONS: [(Button, &str); 17] = [
    (Button::South, "a"), (Button::East, "b"), (Button::West, "x"), (Button::North, "y"),
    (Button::LeftTrigger, "l1"), (Button::RightTrigger, "r1"), (Button::LeftTrigger2, "l2"),
    (Button::RightTrigger2, "r2"), (Button::Select, "select"), (Button::Start, "start"),
    (Button::LeftThumb, "l3"), (Button::RightThumb, "r3"), (Button::DPadUp, "up"),
    (Button::DPadDown, "down"), (Button::DPadLeft, "left"), (Button::DPadRight, "right"),
    (Button::Mode, "home"),
];
/// The standard layout's axes in W3C order: the left stick's x and y, then
/// the right stick's, y down.
pub const AXES: [&str; 4] = ["lx", "ly", "rx", "ry"];
/// The scene is told of eight pads at most; Play reads the first.
const MOST: usize = 8;

/// One pad as the scene is told of it.
#[derive(Clone, Debug, PartialEq)]
pub struct Pad {
    pub index: usize,
    pub id: String,
    pub standard: bool,
    pub buttons: [(bool, f32); 17],
    pub axes: [f32; 4],
}

impl Pad {
    fn at_rest(&self) -> Pad {
        Pad { buttons: [(false, 0.0); 17], axes: [0.0; 4], ..self.clone() }
    }
}

/// A finite value within `low..=1`, and never negative zero, which JSON
/// would carry as `-0`.
fn bounded(value: f32, low: f32) -> f32 {
    if value.is_finite() && value != 0.0 { value.clamp(low, 1.0) } else { 0.0 }
}

/// gilrs gives a stick's y up; the web gives it down.
fn down(y: f32) -> f32 {
    bounded(-y, -1.0)
}

/// The pads as the JSON array the scene's `gamepads` takes. At rest, as for a
/// window without focus, each pad keeps its place with nothing held.
pub fn to_json(pads: &[Pad], at_rest: bool) -> String {
    let items: Vec<String> = pads.iter().map(|pad| {
        let pad = if at_rest { pad.at_rest() } else { pad.clone() };
        let buttons: Vec<String> = pad.buttons.iter()
            .map(|(pressed, value)| format!("[{},{}]", u8::from(*pressed), bounded(*value, 0.0))).collect();
        let axes: Vec<String> = pad.axes.iter().map(|axis| bounded(*axis, -1.0).to_string()).collect();
        format!("{{\"index\":{},\"id\":{},\"mapping\":{},\"buttons\":[{}],\"axes\":[{}]}}", pad.index, json::quote(&pad.id),
            if pad.standard { "\"standard\"" } else { "\"\"" }, buttons.join(","), axes.join(","))
    }).collect();
    format!("[{}]", items.join(","))
}

/// The pads of the computer, through gilrs.
pub struct Pads {
    gilrs: Option<Gilrs>,
    /// Why gilrs did not start, for the report.
    pub error: Option<String>,
    /// Set when the scene's pads are out of date.
    pub changed: bool,
    /// The most pads connected at once, for the report.
    pub most: usize,
}

impl Pads {
    pub fn open() -> Pads {
        match Gilrs::new() {
            Ok(gilrs) => Pads { gilrs: Some(gilrs), error: None, changed: true, most: 0 },
            Err(error) => Pads { gilrs: None, error: Some(error.to_string()), changed: false, most: 0 },
        }
    }

    pub fn reading(&self) -> bool {
        self.gilrs.is_some()
    }

    /// Takes the events since the last call: gilrs changes its pads' state
    /// only as their events are taken.
    pub fn poll(&mut self) {
        let Some(gilrs) = self.gilrs.as_mut() else { return };
        while gilrs.next_event().is_some() {
            self.changed = true;
        }
    }

    /// The connected pads, in the standard layout where gilrs maps them.
    pub fn read(&mut self) -> Vec<Pad> {
        let Some(gilrs) = self.gilrs.as_ref() else { return Vec::new() };
        let pads: Vec<Pad> = gilrs.gamepads().filter(|(id, _)| usize::from(*id) < 32).take(MOST).map(|(id, gamepad)| {
            let mut buttons = [(false, 0.0); 17];
            for (slot, (button, _)) in BUTTONS.iter().enumerate() {
                if let Some(data) = gamepad.button_data(*button) {
                    buttons[slot] = (data.is_pressed(), bounded(data.value(), 0.0));
                }
            }
            let axis = |axis: Axis| bounded(gamepad.value(axis), -1.0);
            let name: String = gamepad.name().chars().filter(|c| !c.is_control()).take(120).collect();
            let label = match (gamepad.vendor_id(), gamepad.product_id()) {
                (Some(vendor), Some(product)) => format!("{name} (Vendor: {vendor:04x} Product: {product:04x})"),
                _ => name,
            };
            Pad {
                index: usize::from(id), id: label, standard: gamepad.mapping_source() != MappingSource::None, buttons,
                axes: [axis(Axis::LeftStickX), down(gamepad.value(Axis::LeftStickY)), axis(Axis::RightStickX),
                    down(gamepad.value(Axis::RightStickY))],
            }
        }).collect();
        self.most = self.most.max(pads.len());
        pads
    }
}

/// A step of a scripted pad: at a frame, a button or an axis takes a value.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Step {
    pub frame: u32,
    pub control: Control,
    pub value: f32,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Control {
    Button(usize),
    Axis(usize),
}

/// `FRAME:CONTROL=VALUE`, as `--pad` takes it: a standard button's name and a
/// value from 0 to 1, or `lx`, `ly`, `rx` or `ry` and one from -1 to 1.
pub fn parse_step(text: &str) -> Option<Step> {
    let (frame, rest) = text.split_once(':')?;
    let (name, value) = rest.split_once('=')?;
    let frame = frame.parse().ok()?;
    let value: f32 = value.parse().ok().filter(|value: &f32| value.is_finite())?;
    let control = match BUTTONS.iter().position(|(_, button)| *button == name) {
        Some(slot) => (0.0..=1.0).contains(&value).then_some(Control::Button(slot))?,
        None => Control::Axis(AXES.iter().position(|axis| *axis == name).filter(|_| (-1.0..=1.0).contains(&value))?),
    };
    Some(Step { frame, control, value })
}

/// Applies a frame's steps to the scripted pad, which a first step connects.
/// True when it changed. A button is pressed from half way.
pub fn script(pad: &mut Option<Pad>, steps: &[Step], frame: u32) -> bool {
    let mut changed = false;
    for step in steps.iter().filter(|step| step.frame == frame) {
        let pad = pad.get_or_insert_with(|| Pad {
            index: 0, id: "Egret scripted pad".into(), standard: true, buttons: [(false, 0.0); 17], axes: [0.0; 4],
        });
        match step.control {
            Control::Button(slot) => pad.buttons[slot] = (step.value >= 0.5, step.value),
            Control::Axis(slot) => pad.axes[slot] = step.value,
        }
        changed = true;
    }
    changed
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_layout_is_the_web_standard_one() {
        let names: Vec<&str> = BUTTONS.iter().map(|(_, name)| *name).collect();
        assert_eq!(names, ["a", "b", "x", "y", "l1", "r1", "l2", "r2", "select", "start", "l3", "r3", "up", "down",
            "left", "right", "home"]);
        // Up on a gilrs stick is up on the screen: y down on the web.
        assert_eq!(down(1.0), -1.0);
        assert_eq!(down(-0.25), 0.25);
        assert_eq!(down(0.0).to_string(), "0");
        assert_eq!(down(f32::NAN), 0.0);
        assert_eq!(bounded(1.5, 0.0), 1.0);
        assert_eq!(bounded(-0.5, 0.0), 0.0);
    }

    #[test]
    fn pads_are_sent_as_the_scene_reads_them() {
        let mut pad = None;
        let steps = [parse_step("3:a=1").unwrap(), parse_step("3:lx=-0.5").unwrap(), parse_step("4:a=0").unwrap()];
        assert!(!script(&mut pad, &steps, 2));
        assert!(pad.is_none());
        assert!(script(&mut pad, &steps, 3));
        let json = to_json(pad.as_slice(), false);
        assert!(json.starts_with("[{\"index\":0,\"id\":\"Egret scripted pad\",\"mapping\":\"standard\",\"buttons\":[[1,1],[0,0],"));
        assert!(json.ends_with("\"axes\":[-0.5,0,0,0]}]"));
        assert!(to_json(pad.as_slice(), true).contains("\"buttons\":[[0,0],[0,0],"));
        assert!(to_json(pad.as_slice(), true).ends_with("\"axes\":[0,0,0,0]}]"));
        assert!(script(&mut pad, &steps, 4));
        assert_eq!(pad.as_ref().unwrap().buttons[0], (false, 0.0));
        assert_eq!(to_json(&[], false), "[]");
        let named = Pad { index: 2, id: "Pad \"8\"".into(), standard: false, buttons: [(false, 0.0); 17], axes: [0.0; 4] };
        assert!(to_json(&[named], false).starts_with("[{\"index\":2,\"id\":\"Pad \\\"8\\\"\",\"mapping\":\"\","));
    }

    #[test]
    fn scripted_steps_name_a_control_and_a_value_in_its_range() {
        assert_eq!(parse_step("70:r2=0.75"), Some(Step { frame: 70, control: Control::Button(7), value: 0.75 }));
        assert_eq!(parse_step("0:ry=-1"), Some(Step { frame: 0, control: Control::Axis(3), value: -1.0 }));
        for refused in ["70:a", "a=1", "x:a=1", "70:q=1", "70:a=2", "70:a=-0.5", "70:lx=1.5", "70:lx=NaN", "70:a=inf"] {
            assert_eq!(parse_step(refused), None, "{refused}");
        }
    }
}
