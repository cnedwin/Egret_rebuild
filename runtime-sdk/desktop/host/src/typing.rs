// SPDX-License-Identifier: Apache-2.0
//! The input method of the system, which types in the text field of a game
//! that draws the field itself: where its caret is, the words that the method
//! still holds, and those it gives.
use crate::js;
use crate::pointer::Place;
use winit::event::Ime;

/// The text field that is typed in, as the scene tells of it: a number, which
/// is another when the input method is to forget what it holds, and the place
/// of the caret on the stage.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Field {
    pub id: i32,
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

impl Field {
    /// The caret in the window, in physical pixels: its corner and its size.
    pub fn seen(&self, stage: Place, logical: (u32, u32)) -> ((i32, i32), (u32, u32)) {
        let (across, down) = (stage.width / logical.0.max(1) as f64, stage.height / logical.1.max(1) as f64);
        let corner = (stage.x + self.x * across, stage.y + self.y * down);
        let size = (self.width * across, self.height * down);
        ((corner.0.round() as i32, corner.1.round() as i32), ((size.0.round() as u32).max(1), (size.1.round() as u32).max(1)))
    }
}

/// What the scene's `compose` is told.
#[derive(Clone, Debug, PartialEq)]
pub enum Told {
    /// The words that are held now, and the part of them the method is about,
    /// in UTF-16 units. No words are those it gave up.
    Held(String, usize, usize),
    /// Words that are typed, in place of those held.
    Typed(String),
}

/// What the method does to the field it types in.
#[derive(Default)]
pub struct Method {
    id: Option<i32>,
    /// It has begun to type in this field.
    begun: bool,
    holds: bool,
    /// The words held are gone. What comes next may be others in their place.
    let_go: bool,
}

impl Method {
    /// Follows the field that the scene has now. True when it is another.
    pub fn follow(&mut self, id: Option<i32>) -> bool {
        let is_other = self.id != id;
        if is_other {
            *self = Self { id, ..Self::default() };
        }
        is_other
    }

    pub fn types(&self) -> bool {
        self.id.is_some()
    }

    /// What the scene is told of an event. Every system empties the words held
    /// before it gives those typed: that is kept until the next event tells
    /// whether they were given up instead.
    pub fn hear(&mut self, event: Ime) -> Option<Told> {
        match event {
            Ime::Enabled => self.begun = true,
            Ime::Disabled => self.let_go = self.holds,
            Ime::Preedit(text, _) if text.is_empty() => self.let_go = self.holds,
            Ime::Preedit(text, about) => {
                let (from, to) = about.unwrap_or((text.len(), text.len()));
                (self.begun, self.holds, self.let_go) = (true, true, false);
                let (from, to) = (units(&text, from), units(&text, to));
                return Some(Told::Held(text, from, to));
            }
            // As it is switched off, the method of Windows types what it held
            // for the field before. The scene has had those words.
            Ime::Commit(_) if !self.begun => {}
            Ime::Commit(text) => {
                (self.holds, self.let_go) = (false, false);
                return Some(Told::Typed(text));
            }
        }
        None
    }

    /// Once nothing follows, or something else does: words let go are given up.
    pub fn settle(&mut self) -> Option<Told> {
        if !std::mem::take(&mut self.let_go) {
            return None;
        }
        self.holds = false;
        Some(Told::Held(String::new(), 0, 0))
    }

    /// Gives the scene what it is told. False when no field is typed in.
    pub fn tell(&self, runtime: &mut js::Runtime, told: Told) -> Result<bool, String> {
        let Some(id) = self.id else { return Ok(false) };
        let (kind, text, from, to) = match told {
            Told::Held(text, from, to) => ("held", text, from, to),
            Told::Typed(text) => ("typed", text, 0, 0),
        };
        runtime.call_bool("EgretDesktopScene", "compose", &[js::Arg::Number(id as f64), js::Arg::Text(kind.into()),
            js::Arg::Text(text), js::Arg::Number(from as f64), js::Arg::Number(to as f64)])
    }
}

/// A place in a text by its bytes, by its UTF-16 units. One inside of a
/// character is where that begins.
fn units(text: &str, at: usize) -> usize {
    let mut at = at.min(text.len());
    while !text.is_char_boundary(at) {
        at -= 1;
    }
    text[..at].encode_utf16().count()
}

/// A step of a run without a window, `FRAME:TEXT`: the words an input method
/// holds from that frame on, none when it gives them up, or with `types` the
/// words it types.
pub fn parse_step(value: &str, types: bool) -> Option<(u32, Vec<Ime>)> {
    let (frame, text) = value.split_once(':').filter(|(_, text)| text.len() <= 4096)?;
    let let_go = Ime::Preedit(String::new(), None);
    let events = match (types, text.is_empty()) {
        (true, true) => return None,
        (true, false) => vec![Ime::Enabled, let_go, Ime::Commit(text.into())],
        (false, true) => vec![let_go],
        (false, false) => vec![Ime::Preedit(text.into(), Some((text.len(), text.len())))],
    };
    Some((frame.parse().ok()?, events))
}

/// Has the input method of the system forget what it still holds, once winit
/// no longer lets it type.
#[cfg(target_os = "macos")]
pub fn forget() {
    let main = objc2_foundation::MainThreadMarker::new();
    if let Some(context) = main.and_then(|main| unsafe { objc2_app_kit::NSTextInputContext::currentInputContext(main) }) {
        context.discardMarkedText();
    }
}

#[cfg(not(target_os = "macos"))]
pub fn forget() {}

/// What a Mac types without holding it before: the wide punctuation of a
/// Chinese input method, emoji from the character viewer, and dictation. winit
/// tells of the key alone, which is that of a Latin keyboard, or of nothing.
#[cfg(target_os = "macos")]
pub mod direct {
    use objc2::runtime::{AnyClass, AnyObject, Bool, Imp, Sel};
    use objc2::{msg_send, sel, ClassType};
    use objc2_foundation::{NSAttributedString, NSRange, NSString};
    use std::cell::RefCell;
    use std::sync::OnceLock;

    type InsertText = unsafe extern "C" fn(&AnyObject, Sel, &AnyObject, NSRange);
    static INSERT_TEXT: OnceLock<InsertText> = OnceLock::new();
    thread_local! {
        static TYPED: RefCell<String> = const { RefCell::new(String::new()) };
    }

    /// Listens to what is typed in the views of a class, once the first of
    /// them has been made. False when the class has no text typed in it.
    pub fn listen(class: &str) -> bool {
        let Some(method) = AnyClass::get(class).and_then(|class| class.instance_method(sel!(insertText:replacementRange:)))
        else {
            return false;
        };
        // SAFETY: both are what the method of this name takes and gives back.
        let own = INSERT_TEXT.get_or_init(|| unsafe { std::mem::transmute::<Imp, InsertText>(method.implementation()) });
        if !std::ptr::fn_addr_eq(*own, insert_text as InsertText) {
            unsafe { method.set_implementation(std::mem::transmute::<InsertText, Imp>(insert_text)) };
        }
        true
    }

    unsafe extern "C" fn insert_text(view: &AnyObject, command: Sel, text: &AnyObject, range: NSRange) {
        // SAFETY: AppKit gives a string, or one with attributes.
        unsafe {
            let holds: Bool = msg_send![view, hasMarkedText];
            let has_attributes: Bool = msg_send![text, isKindOfClass: NSAttributedString::class()];
            let words = if has_attributes.as_bool() {
                (*(text as *const AnyObject).cast::<NSAttributedString>()).string().to_string()
            } else {
                (*(text as *const AnyObject).cast::<NSString>()).to_string()
            };
            if !holds.as_bool() && !words.chars().next().is_some_and(char::is_control) {
                TYPED.with_borrow_mut(|typed| typed.push_str(&words));
            }
            if let Some(own) = INSERT_TEXT.get() {
                own(view, command, text, range);
            }
        }
    }

    /// The text that was typed so since the last time, if any.
    pub fn take() -> Option<String> {
        Some(TYPED.take()).filter(|typed| !typed.is_empty())
    }
}

#[cfg(not(target_os = "macos"))]
pub mod direct {
    pub fn listen(_class: &str) -> bool {
        false
    }
    pub fn take() -> Option<String> {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn method() -> Method {
        let mut method = Method::default();
        assert!(method.follow(Some(1)));
        method
    }

    #[test]
    fn words_are_held_until_others_are_typed() {
        let mut method = method();
        assert!(method.types() && !method.follow(Some(1)));
        assert_eq!(method.hear(Ime::Enabled), None);
        assert_eq!(method.hear(Ime::Preedit("ni".into(), Some((2, 2)))), Some(Told::Held("ni".into(), 2, 2)));
        // Places are told in the units of a script.
        assert_eq!(method.hear(Ime::Preedit("你😀好".into(), Some((3, 10)))), Some(Told::Held("你😀好".into(), 1, 4)));
        assert_eq!(method.hear(Ime::Preedit("你好".into(), Some((4, 99)))), Some(Told::Held("你好".into(), 1, 2)));
        assert_eq!(method.hear(Ime::Preedit("你好".into(), None)), Some(Told::Held("你好".into(), 2, 2)));
        // They are emptied before the others come, which is no loss of them.
        assert_eq!(method.hear(Ime::Preedit(String::new(), None)), None);
        assert_eq!(method.hear(Ime::Commit("你好".into())), Some(Told::Typed("你好".into())));
        assert_eq!(method.settle(), None);
        // Windows ends each composition so.
        assert_eq!(method.hear(Ime::Disabled), None);
        assert_eq!(method.settle(), None);
    }

    #[test]
    fn words_that_are_given_up_are_taken_away() {
        let mut method = method();
        let gone = Some(Told::Held(String::new(), 0, 0));
        for last in [Ime::Preedit(String::new(), None), Ime::Disabled] {
            method.hear(Ime::Preedit("ni".into(), None));
            assert_eq!(method.hear(last), None);
            assert_eq!(method.settle(), gone);
            assert_eq!(method.settle(), None);
        }
        // Japanese and Korean go on with other words at once.
        method.hear(Ime::Preedit("ni".into(), None));
        method.hear(Ime::Preedit(String::new(), None));
        assert_eq!(method.hear(Ime::Preedit("hao".into(), None)), Some(Told::Held("hao".into(), 3, 3)));
        assert_eq!(method.settle(), None);
        // Another field knows nothing of them.
        method.hear(Ime::Preedit(String::new(), None));
        assert!(method.follow(Some(2)));
        assert_eq!(method.settle(), None);
        assert!(method.follow(None) && !method.types());
    }

    #[test]
    fn words_held_for_the_field_before_are_not_typed_in_another() {
        let mut method = method();
        method.hear(Ime::Enabled);
        method.hear(Ime::Preedit("ni".into(), None));
        assert!(method.follow(Some(2)));
        for late in [Ime::Preedit(String::new(), None), Ime::Commit("ni".into()), Ime::Disabled] {
            assert_eq!((method.hear(late), method.settle()), (None, None));
        }
        // Wide punctuation is typed without being held first.
        method.hear(Ime::Enabled);
        assert_eq!(method.hear(Ime::Commit("，".into())), Some(Told::Typed("，".into())));
    }

    #[test]
    fn the_caret_is_told_in_pixels_of_the_window() {
        let field = Field { id: 1, x: 210.0, y: 486.0, width: 1.0, height: 26.0 };
        let stage = Place { x: 100.0, y: 0.0, width: 360.0, height: 640.0 };
        assert_eq!(field.seen(stage, (720, 1280)), ((205, 243), (1, 13)));
        assert_eq!(field.seen(Place { x: 0.0, y: 0.0, width: 1440.0, height: 2560.0 }, (720, 1280)), ((420, 972), (2, 52)));
    }

    #[test]
    fn a_step_of_a_run_names_a_frame_and_words() {
        assert_eq!(parse_step("12:ni:hao", false), Some((12, vec![Ime::Preedit("ni:hao".into(), Some((6, 6)))])));
        assert_eq!(parse_step("12:", false), Some((12, vec![Ime::Preedit(String::new(), None)])));
        assert_eq!(parse_step("12:你", true),
            Some((12, vec![Ime::Enabled, Ime::Preedit(String::new(), None), Ime::Commit("你".into())])));
        assert_eq!(parse_step("12:", true), None);
        assert_eq!(parse_step("12", false), None);
        assert_eq!(parse_step("x:ni", false), None);
    }

    /// A class with the two methods of a view that matter here, which counts
    /// what its own code is given.
    #[cfg(target_os = "macos")]
    #[test]
    fn a_mac_types_what_no_key_has() {
        use objc2::rc::Retained;
        use objc2::runtime::{AnyClass, AnyObject, Bool, ClassBuilder, Sel};
        use objc2::{class, msg_send, msg_send_id, sel};
        use objc2_foundation::{NSAttributedString, NSRange, NSString};
        use std::sync::atomic::{AtomicBool, AtomicU32, Ordering::Relaxed};
        static HOLDS: AtomicBool = AtomicBool::new(false);
        static HEARD: AtomicU32 = AtomicU32::new(0);
        extern "C" fn has_marked_text(_: &AnyObject, _: Sel) -> Bool {
            Bool::new(HOLDS.load(Relaxed))
        }
        extern "C" fn insert_text(_: &AnyObject, _: Sel, _: &AnyObject, range: NSRange) {
            assert_eq!((range.location, range.length), (7, 0));
            HEARD.fetch_add(1, Relaxed);
        }
        let mut builder = ClassBuilder::new("EgretTypingTest", class!(NSObject)).unwrap();
        unsafe {
            builder.add_method(sel!(hasMarkedText), has_marked_text as extern "C" fn(_, _) -> _);
            builder.add_method(sel!(insertText:replacementRange:), insert_text as extern "C" fn(_, _, _, _));
        }
        let class: &AnyClass = builder.register();
        assert!(!direct::listen("EgretNoSuchView"));
        assert!(direct::listen("EgretTypingTest") && direct::listen("EgretTypingTest"));
        let view: Retained<AnyObject> = unsafe { msg_send_id![class, new] };
        let range = NSRange { location: 7, length: 0 };
        let give = |text: &AnyObject| unsafe {
            let _: () = msg_send![&view, insertText: text, replacementRange: range];
        };
        assert_eq!(direct::take(), None);
        give(&NSString::from_str("，"));
        give(&NSAttributedString::from_nsstring(&NSString::from_str("……")));
        assert_eq!(direct::take().as_deref(), Some("，……"));
        assert_eq!(direct::take(), None);
        // Words that were held are told by winit, and a control is a key.
        HOLDS.store(true, Relaxed);
        give(&NSString::from_str("你好"));
        HOLDS.store(false, Relaxed);
        give(&NSString::from_str("\r"));
        assert_eq!(direct::take(), None);
        assert_eq!(HEARD.load(Relaxed), 4);
    }
}
