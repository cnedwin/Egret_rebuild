// SPDX-License-Identifier: Apache-2.0
//! The text on the clipboard of an X server. The server keeps none: whoever
//! copied last is asked for it, so a thread answers for what the game copied.
//! Where there is no server, the game has a clipboard of its own.
use std::error::Error;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};
use winit::window::Window;
use x11rb::connection::{Connection, RequestConnection as _};
use x11rb::protocol::xproto::{
    AtomEnum, ConnectionExt as _, CreateWindowAux, EventMask, GetPropertyReply, PropMode, Property, SelectionNotifyEvent,
    SelectionRequestEvent, WindowClass, SELECTION_NOTIFY_EVENT,
};
use x11rb::protocol::Event;
use x11rb::rust_connection::RustConnection;
use x11rb::wrapper::ConnectionExt as _;
use x11rb::{COPY_DEPTH_FROM_PARENT, COPY_FROM_PARENT, CURRENT_TIME, NONE};

/// How long another program may take for each part of its text.
const WAIT: Duration = Duration::from_millis(500);
/// More of it than this, in bytes, is left out.
const MOST: usize = 1 << 20;

x11rb::atom_manager! {
    Names: NamesCookie {
        CLIPBOARD, TARGETS, INCR, UTF8_STRING,
        UTF8_MIME: b"text/plain;charset=utf-8",
        EGRET_CLIPBOARD,
    }
}

type Kept = Mutex<Option<String>>;

pub struct Board {
    /// What the game copied, until another program copies something.
    kept: Arc<Kept>,
    /// Answers for it, from the first time that the game copies.
    line: Option<Arc<Line>>,
}

impl Board {
    pub fn of(_window: &Window) -> Self {
        Self { kept: Arc::default(), line: None }
    }

    pub fn read(&self) -> Option<String> {
        let kept = lock(&self.kept).clone();
        kept.or_else(|| Line::open().ok()?.ask().ok()?)
    }

    pub fn write(&mut self, text: &str) -> bool {
        if self.line.is_none() {
            self.line = Line::open().ok().map(Arc::new);
            if let Some(line) = self.line.clone() {
                let kept = self.kept.clone();
                std::thread::spawn(move || line.answer(&kept));
            }
        }
        // Held until the claim is on its way, so that news from before of what
        // another program copied does not take this text away.
        let mut kept = lock(&self.kept);
        *kept = Some(text.to_string());
        self.line.as_ref().is_none_or(|line| line.claim().is_ok())
    }
}

fn lock(kept: &Kept) -> MutexGuard<'_, Option<String>> {
    kept.lock().unwrap_or_else(PoisonError::into_inner)
}

/// A connection to the server, with a window that is never shown.
struct Line {
    server: RustConnection,
    window: u32,
    names: Names,
}

impl Line {
    fn open() -> Result<Self, Box<dyn Error>> {
        let (server, screen) = x11rb::connect(None)?;
        let root = server.setup().roots.get(screen).ok_or("no screen")?.root;
        let window = server.generate_id()?;
        let looks = CreateWindowAux::new().event_mask(EventMask::PROPERTY_CHANGE);
        server.create_window(COPY_DEPTH_FROM_PARENT, window, root, 0, 0, 1, 1, 0, WindowClass::INPUT_ONLY, COPY_FROM_PARENT, &looks)?;
        let names = Names::new(&server)?.reply()?;
        Ok(Self { server, window, names })
    }

    fn claim(&self) -> Result<(), Box<dyn Error>> {
        self.server.set_selection_owner(self.window, self.names.CLIPBOARD, CURRENT_TIME)?;
        Ok(self.server.flush()?)
    }

    fn is_owner(&self) -> Result<bool, Box<dyn Error>> {
        Ok(self.server.get_selection_owner(self.names.CLIPBOARD)?.reply()?.owner == self.window)
    }

    /// Gives other programs what the game copied. A program may be gone
    /// before it has its text, and the next one is answered all the same.
    fn answer(&self, kept: &Kept) {
        while let Ok(event) = self.server.wait_for_event() {
            match event {
                Event::SelectionRequest(asked) => {
                    let text = lock(kept).clone();
                    let _ = self.give(&asked, text.as_deref());
                }
                Event::SelectionClear(_) => {
                    let mut kept = lock(kept);
                    if !self.is_owner().unwrap_or(false) {
                        *kept = None;
                    }
                }
                _ => {}
            }
        }
    }

    fn give(&self, asked: &SelectionRequestEvent, text: Option<&str>) -> Result<(), Box<dyn Error>> {
        let (server, names) = (&self.server, &self.names);
        // A program that names no property reads the one named as the target.
        let mut property = if asked.property == NONE { asked.target } else { asked.property };
        match text {
            Some(_) if asked.target == names.TARGETS => {
                let targets = [names.TARGETS, names.UTF8_STRING, names.UTF8_MIME];
                server.change_property32(PropMode::REPLACE, asked.requestor, property, AtomEnum::ATOM, &targets)?;
            }
            Some(text) if (asked.target == names.UTF8_STRING || asked.target == names.UTF8_MIME)
                && text.len() + 64 <= server.maximum_request_bytes() => {
                server.change_property8(PropMode::REPLACE, asked.requestor, property, asked.target, text.as_bytes())?;
            }
            _ => property = NONE,
        }
        server.send_event(false, asked.requestor, EventMask::NO_EVENT, SelectionNotifyEvent {
            response_type: SELECTION_NOTIFY_EVENT, sequence: 0, time: asked.time, requestor: asked.requestor,
            selection: asked.selection, target: asked.target, property,
        })?;
        Ok(server.flush()?)
    }

    /// The text of the program that copied last, or none when it has a
    /// picture, or does not answer.
    fn ask(&self) -> Result<Option<String>, Box<dyn Error>> {
        let names = &self.names;
        self.server.convert_selection(self.window, names.CLIPBOARD, names.UTF8_STRING, names.EGRET_CLIPBOARD, CURRENT_TIME)?;
        loop {
            match self.next()? {
                Some(Event::SelectionNotify(told)) if told.property != NONE => break,
                Some(Event::SelectionNotify(_)) | None => return Ok(None),
                _ => {}
            }
        }
        let whole = self.take()?;
        let mut bytes = whole.value;
        if whole.type_ == names.INCR {
            // A long text comes in parts, each once the one before was taken,
            // and an empty one after the last.
            bytes.clear();
            while bytes.len() < MOST {
                match self.next()? {
                    Some(Event::PropertyNotify(told)) if told.atom == names.EGRET_CLIPBOARD && told.state == Property::NEW_VALUE => {
                        let part = self.take()?.value;
                        if part.is_empty() {
                            break;
                        }
                        bytes.extend(part);
                    }
                    None => return Ok(None),
                    _ => {}
                }
            }
        }
        Ok(Some(String::from_utf8_lossy(&bytes).into_owned()))
    }

    fn take(&self) -> Result<GetPropertyReply, Box<dyn Error>> {
        let most = (MOST / 4) as u32;
        Ok(self.server.get_property(true, self.window, self.names.EGRET_CLIPBOARD, AtomEnum::ANY, 0, most)?.reply()?)
    }

    fn next(&self) -> Result<Option<Event>, Box<dyn Error>> {
        self.server.flush()?;
        let end = Instant::now() + WAIT;
        loop {
            let event = self.server.poll_for_event()?;
            if event.is_some() || Instant::now() >= end {
                return Ok(event);
            }
            std::thread::sleep(Duration::from_millis(1));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Takes the clipboard of the X server that DISPLAY names, so give it one
    /// of its own: `xvfb-run cargo test -- --ignored x_server`.
    #[test]
    #[ignore = "takes the clipboard of an X server"]
    fn two_programs_pass_text_on_through_an_x_server() {
        let program = || Board { kept: Arc::default(), line: None };
        let (mut one, mut two) = (program(), program());
        let long = "long ".repeat(100_000);
        for text in ["one", "你好，😀\n两行", &long] {
            assert!(one.write(text));
            assert!(one.line.is_some(), "no X server");
            assert_eq!(two.read().as_deref(), Some(text));
        }
        assert!(two.write("theirs"));
        // The first program hears that its text is no longer the last one.
        let end = Instant::now() + Duration::from_secs(5);
        while one.read().as_deref() != Some("theirs") {
            assert!(Instant::now() < end, "still has its own text");
            std::thread::sleep(Duration::from_millis(10));
        }
    }
}
