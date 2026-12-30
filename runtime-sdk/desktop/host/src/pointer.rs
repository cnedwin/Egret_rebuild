// SPDX-License-Identifier: Apache-2.0
//! The mouse, as a page tells of it: where it is over the stage, each button
//! that goes down or up by its number there, and how far its wheel turned, in
//! the pixels of a page. Moves and turns are gathered for a frame, as a
//! browser gathers them.
use crate::js;
use winit::event::{MouseButton, MouseScrollDelta};
use winit::keyboard::ModifiersState;

/// Where the stage is shown in the window, in physical pixels.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Place {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

/// What the scene's `pointer` is told, at a place of the window.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Told {
    pub kind: &'static str,
    pub at: (f64, f64),
    /// The button that changed, or -1.
    pub button: i32,
    /// A bit for each button that is held.
    pub buttons: u32,
}

/// The number of a button in a page, and its bit among those that are held.
pub fn number_of(button: MouseButton) -> Option<(i32, u32)> {
    match button {
        MouseButton::Left => Some((0, 1)),
        MouseButton::Middle => Some((1, 4)),
        MouseButton::Right => Some((2, 2)),
        MouseButton::Back => Some((3, 8)),
        MouseButton::Forward => Some((4, 16)),
        MouseButton::Other(_) => None,
    }
}

/// The modifiers that are down, in the bits the scene reads them from.
pub fn held(modifiers: ModifiersState) -> u32 {
    u32::from(modifiers.shift_key()) | u32::from(modifiers.control_key()) << 1 | u32::from(modifiers.alt_key()) << 2
        | u32::from(modifiers.super_key()) << 3
}

#[derive(Default)]
pub struct Mouse {
    at: Option<(f64, f64)>,
    buttons: u32,
    moved: bool,
    /// It has left the window.
    gone: bool,
    turned: (f64, f64),
}

impl Mouse {
    /// A game may lock the pointer before the first absolute move.
    /// Give buttons and the wheel a position without making a move.
    pub fn anchor(&mut self, at: (f64, f64)) {
        self.at.get_or_insert(at);
    }

    pub fn moved(&mut self, at: (f64, f64)) {
        // Some systems say where it is before each press as well.
        self.moved |= self.at != Some(at) || self.gone;
        self.at = Some(at);
        self.gone = false;
    }

    fn told(&self, kind: &'static str, button: i32) -> Option<Told> {
        self.at.map(|at| Told { kind, at, button, buttons: self.buttons })
    }

    /// The move since the last time, which goes before anything else.
    pub fn take_move(&mut self) -> Option<Told> {
        if std::mem::take(&mut self.moved) { self.told("move", -1) } else { None }
    }

    /// A button goes down or up. A second press or a release of one that was
    /// not held says nothing.
    pub fn press(&mut self, button: MouseButton, down: bool) -> Option<Told> {
        let (number, bit) = number_of(button)?;
        if (self.buttons & bit != 0) == down {
            return None;
        }
        self.buttons ^= bit;
        self.told(if down { "down" } else { "up" }, number)
    }

    /// The mouse leaves the window. While it holds a button it is still told
    /// where it goes, and the release says where that was.
    pub fn leave(&mut self) -> Option<Told> {
        self.gone = true;
        if self.buttons != 0 { None } else { self.told("leave", -1) }
    }

    /// The window loses the focus, or the stage another shape: what is held
    /// is let go of without a release.
    pub fn cancel(&mut self) -> Option<Told> {
        if std::mem::take(&mut self.buttons) == 0 { None } else { self.told("cancel", -1) }
    }

    /// Whether the wheel turned since the last time.
    pub fn is_turned(&self) -> bool {
        self.turned != (0.0, 0.0)
    }

    pub fn turn(&mut self, by: (f64, f64)) {
        self.turned.0 += by.0;
        self.turned.1 += by.1;
    }

    /// Where the wheel was turned since the last time, and how far.
    pub fn take_turn(&mut self) -> Option<((f64, f64), (f64, f64))> {
        let by = std::mem::take(&mut self.turned);
        self.at.filter(|_| by != (0.0, 0.0)).map(|at| (at, by))
    }
}

/// How far a page scrolls by one notch of a wheel, across and down, in its own
/// pixels. Chromium has 40 on macOS, a third of a hundred for each line that
/// Windows is set to scroll, three unless changed, and 120 on Linux.
pub fn notch() -> (f64, f64) {
    #[cfg(windows)]
    {
        use windows::Win32::UI::WindowsAndMessaging::{SystemParametersInfoW, SPI_GETWHEELSCROLLCHARS, SPI_GETWHEELSCROLLLINES,
            SYSTEM_PARAMETERS_INFO_ACTION, SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS};
        let setting = |action: SYSTEM_PARAMETERS_INFO_ACTION| {
            let mut value = 3u32;
            // SAFETY: both settings are written to one u32, which outlives the call.
            let read = unsafe {
                SystemParametersInfoW(action, 0, Some(&mut value as *mut u32 as *mut core::ffi::c_void),
                    SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS(0))
            };
            // The largest number stands for a whole page.
            if read.is_ok() { value.min(24) as f64 } else { 3.0 }
        };
        (setting(SPI_GETWHEELSCROLLCHARS) * 100.0 / 3.0, setting(SPI_GETWHEELSCROLLLINES) * 100.0 / 3.0)
    }
    #[cfg(target_os = "macos")]
    {
        (40.0, 40.0)
    }
    #[cfg(not(any(windows, target_os = "macos")))]
    {
        (120.0, 120.0)
    }
}

/// How far a page would scroll, in physical pixels: down and to the right is
/// above zero, the other way about than winit tells it. With Shift a wheel
/// that turns up and down scrolls across; macOS does so by itself.
pub fn scrolled(delta: MouseScrollDelta, scale: f64, notch: (f64, f64), shift: bool) -> (f64, f64) {
    let (x, y) = match delta {
        MouseScrollDelta::LineDelta(x, y) if shift && x == 0.0 && !cfg!(target_os = "macos") => (y as f64 * notch.0 * scale, 0.0),
        MouseScrollDelta::LineDelta(x, y) => (x as f64 * notch.0 * scale, y as f64 * notch.1 * scale),
        MouseScrollDelta::PixelDelta(by) => (by.x, by.y),
    };
    if x.is_finite() && y.is_finite() { (0.0 - x, 0.0 - y) } else { (0.0, 0.0) }
}

/// Tells the scene of the mouse. True when the game heard of it.
pub fn tell(runtime: &mut js::Runtime, told: Told, place: Place, held: u32) -> Result<bool, String> {
    let (x, y) = (js::Arg::Number(told.at.0 - place.x), js::Arg::Number(told.at.1 - place.y));
    let (width, height) = (js::Arg::Number(place.width), js::Arg::Number(place.height));
    if runtime.scene_has("pointer") {
        let args = [js::Arg::Text(told.kind.into()), x, y, width, height, js::Arg::Number(told.button as f64),
            js::Arg::Number(told.buttons as f64), js::Arg::Number(held as f64)];
        return runtime.call_bool("EgretDesktopScene", "pointer", &args);
    }
    // A scene prepared before it had a mouse hears of the first button alone, as of a finger.
    let Some(kind) = as_finger(told) else { return Ok(false) };
    runtime.call_bool("EgretDesktopScene", "touch", &[js::Arg::Text(kind.into()), js::Arg::Number(1.0), x, y, width, height])
}

fn as_finger(told: Told) -> Option<&'static str> {
    match told.kind {
        "down" | "up" if told.button == 0 => Some(told.kind),
        "move" if told.buttons & 1 != 0 => Some("move"),
        "cancel" => Some("cancel"),
        _ => None,
    }
}

/// Tells the scene of the wheel. True when something scrolled.
pub fn tell_turn(runtime: &mut js::Runtime, at: (f64, f64), by: (f64, f64), place: Place, held: u32) -> Result<bool, String> {
    if !runtime.scene_has("wheel") {
        return Ok(false);
    }
    let args = [js::Arg::Number(at.0 - place.x), js::Arg::Number(at.1 - place.y), js::Arg::Number(place.width),
        js::Arg::Number(place.height), js::Arg::Number(by.0), js::Arg::Number(by.1), js::Arg::Number(held as f64)];
    runtime.call_bool("EgretDesktopScene", "wheel", &args)
}

/// A step of the mouse for a run without a window, at a place of the stage.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Step {
    Move(f64, f64),
    Press(f64, f64, MouseButton, bool),
    Leave,
    Turn(f64, f64, f64, f64),
}

fn finite(text: &str) -> Option<f64> {
    text.parse().ok().filter(|value: &f64| value.is_finite())
}

/// `FRAME:move|down|up:X:Y[:left|middle|right|back|forward]` or `FRAME:leave`.
pub fn parse_mouse(text: &str) -> Option<(u32, Step)> {
    let parts: Vec<&str> = text.split(':').collect();
    let frame = parts.first()?.parse().ok()?;
    if parts[1..] == ["leave"] {
        return Some((frame, Step::Leave));
    }
    let [_, kind, x, y, rest @ ..] = parts.as_slice() else { return None };
    let (x, y) = (finite(x)?, finite(y)?);
    let button = match rest {
        [] | ["left"] => MouseButton::Left,
        ["middle"] => MouseButton::Middle,
        ["right"] => MouseButton::Right,
        ["back"] => MouseButton::Back,
        ["forward"] => MouseButton::Forward,
        _ => return None,
    };
    match *kind {
        "move" if rest.is_empty() => Some((frame, Step::Move(x, y))),
        "down" => Some((frame, Step::Press(x, y, button, true))),
        "up" => Some((frame, Step::Press(x, y, button, false))),
        _ => None,
    }
}

/// `FRAME:X:Y:DX:DY`, by the pixels that a page would scroll.
pub fn parse_wheel(text: &str) -> Option<(u32, Step)> {
    let parts: Vec<&str> = text.split(':').collect();
    let [frame, x, y, dx, dy] = parts.as_slice() else { return None };
    Some((frame.parse().ok()?, Step::Turn(finite(x)?, finite(y)?, finite(dx)?, finite(dy)?)))
}

#[cfg(test)]
mod tests {
    use super::*;
    use winit::dpi::PhysicalPosition;

    fn told(kind: &'static str, at: (f64, f64), button: i32, buttons: u32) -> Option<Told> {
        Some(Told { kind, at, button, buttons })
    }

    #[test]
    fn a_mouse_tells_each_button_by_its_number_in_a_page() {
        let mut mouse = Mouse::default();
        // Nothing is told before it is known where the mouse is.
        assert_eq!(mouse.press(MouseButton::Left, true), None);
        assert_eq!(mouse.press(MouseButton::Left, false), None);
        mouse.moved((10.0, 20.0));
        mouse.moved((11.0, 21.0));
        assert_eq!(mouse.take_move(), told("move", (11.0, 21.0), -1, 0));
        assert_eq!(mouse.take_move(), None);
        assert_eq!(mouse.press(MouseButton::Right, true), told("down", (11.0, 21.0), 2, 2));
        assert_eq!(mouse.press(MouseButton::Right, true), None);
        assert_eq!(mouse.press(MouseButton::Middle, true), told("down", (11.0, 21.0), 1, 6));
        assert_eq!(mouse.press(MouseButton::Other(9), true), None);
        assert_eq!(mouse.press(MouseButton::Right, false), told("up", (11.0, 21.0), 2, 4));
        // Out of the window with a button down: it is told where it goes on.
        assert_eq!(mouse.leave(), None);
        mouse.moved((-4.0, 21.0));
        assert_eq!(mouse.take_move(), told("move", (-4.0, 21.0), -1, 4));
        assert_eq!(mouse.press(MouseButton::Middle, false), told("up", (-4.0, 21.0), 1, 0));
        // Where it was already is no move, unless it had left.
        mouse.moved((-4.0, 21.0));
        assert_eq!(mouse.take_move(), None);
        assert_eq!(mouse.leave(), told("leave", (-4.0, 21.0), -1, 0));
        mouse.moved((-4.0, 21.0));
        assert_eq!(mouse.take_move(), told("move", (-4.0, 21.0), -1, 0));
        mouse.moved((11.0, 21.0));
        assert_eq!(mouse.cancel(), None);
        assert_eq!(mouse.press(MouseButton::Back, true), told("down", (11.0, 21.0), 3, 8));
        assert_eq!(mouse.cancel(), told("cancel", (11.0, 21.0), -1, 0));
        assert_eq!(mouse.press(MouseButton::Back, false), None);
    }

    #[test]
    fn a_wheel_turns_as_far_as_in_a_page() {
        let lines = |x, y| MouseScrollDelta::LineDelta(x, y);
        assert_eq!(scrolled(lines(0.0, 1.0), 2.0, (30.0, 40.0), false), (0.0, -80.0));
        assert_eq!(scrolled(lines(-1.0, -2.0), 1.0, (30.0, 40.0), false), (30.0, 80.0));
        assert_eq!(scrolled(lines(0.0, f32::NAN), 1.0, (30.0, 40.0), false), (0.0, 0.0));
        // Two fingers on a trackpad move the content by as many pixels.
        assert_eq!(scrolled(MouseScrollDelta::PixelDelta(PhysicalPosition::new(3.0, -5.5)), 2.0, (30.0, 40.0), true), (-3.0, 5.5));
        let across = scrolled(lines(0.0, -1.0), 1.0, (30.0, 40.0), true);
        assert_eq!(across, if cfg!(target_os = "macos") { (0.0, 40.0) } else { (30.0, 0.0) });
        let (x, y) = notch();
        assert!(x > 0.0 && (30.0..=800.0).contains(&y), "{x} {y}");
        let mut mouse = Mouse::default();
        mouse.turn((1.0, 2.0));
        assert_eq!(mouse.take_turn(), None);
        mouse.moved((5.0, 6.0));
        mouse.turn((1.0, 2.0));
        mouse.turn((0.0, 3.0));
        assert_eq!(mouse.take_turn(), Some(((5.0, 6.0), (1.0, 5.0))));
        assert_eq!(mouse.take_turn(), None);
    }

    #[test]
    fn steps_of_the_mouse_are_written_with_their_frame() {
        assert_eq!(parse_mouse("3:move:10:20.5"), Some((3, Step::Move(10.0, 20.5))));
        assert_eq!(parse_mouse("3:down:10:20"), Some((3, Step::Press(10.0, 20.0, MouseButton::Left, true))));
        assert_eq!(parse_mouse("4:up:-1:20:right"), Some((4, Step::Press(-1.0, 20.0, MouseButton::Right, false))));
        assert_eq!(parse_mouse("5:leave"), Some((5, Step::Leave)));
        for bad in ["", "x:move:1:2", "3:move:1", "3:move:1:2:left", "3:down:1:2:wheel", "3:down:1:nan", "3:leave:1:2", "3:turn:1:2"] {
            assert_eq!(parse_mouse(bad), None, "{bad}");
        }
        assert_eq!(parse_wheel("7:1:2:0:-120"), Some((7, Step::Turn(1.0, 2.0, 0.0, -120.0))));
        for bad in ["7:1:2:0", "7:1:2:0:inf", "7:1:2:0:1:2"] {
            assert_eq!(parse_wheel(bad), None, "{bad}");
        }
    }

    #[test]
    fn a_scene_without_a_mouse_hears_of_its_first_button_as_of_a_finger() {
        let kind = |kind, button, buttons| as_finger(Told { kind, at: (0.0, 0.0), button, buttons });
        assert_eq!([kind("down", 0, 1), kind("move", -1, 1), kind("up", 0, 0), kind("cancel", -1, 0)],
            [Some("down"), Some("move"), Some("up"), Some("cancel")]);
        assert_eq!([kind("down", 2, 2), kind("move", -1, 2), kind("up", 2, 0), kind("move", -1, 0), kind("leave", -1, 0)], [None; 5]);
    }

    #[test]
    fn modifiers_have_a_bit_each() {
        assert_eq!(held(ModifiersState::empty()), 0);
        assert_eq!(held(ModifiersState::SHIFT | ModifiersState::ALT), 5);
        assert_eq!(held(ModifiersState::CONTROL | ModifiersState::SUPER), 10);
    }
}
