// SPDX-License-Identifier: Apache-2.0
//! The text on the clipboard: that of the system for a game in a window, and
//! one of its own for a run without a window, which leaves the player's alone.
use winit::window::Window;

/// More text than this, in bytes, is cut off when it is read: a field of a
/// game takes no more.
const MOST: usize = 1 << 20;

enum Board {
    System(system::Board),
    Own(Option<String>),
}

pub struct Clipboard {
    board: Board,
    /// How often text was read from it and written to it, for the report.
    pub reads: u32,
    pub writes: u32,
}

impl Clipboard {
    /// The one of the system, for the window of a game.
    pub fn of(window: &Window) -> Self {
        Self { board: Board::System(system::Board::of(window)), reads: 0, writes: 0 }
    }

    /// One that no other program sees, with this text on it.
    pub fn own(text: Option<String>) -> Self {
        Self { board: Board::Own(text), reads: 0, writes: 0 }
    }

    /// The text on it, or none when it has something else or nothing.
    pub fn read(&mut self) -> Option<String> {
        let mut text = match &self.board {
            Board::System(board) => board.read(),
            Board::Own(text) => text.clone(),
        }?;
        self.reads += 1;
        text.truncate((0..=text.len().min(MOST)).rev().find(|&at| text.is_char_boundary(at)).unwrap_or(0));
        Some(text)
    }

    /// Puts text on it in place of what it has. False when it could not.
    pub fn write(&mut self, text: &str) -> bool {
        let is_written = match &mut self.board {
            Board::System(board) => board.write(text),
            Board::Own(kept) => {
                *kept = Some(text.to_string());
                true
            }
        };
        self.writes += u32::from(is_written);
        is_written
    }
}

#[cfg(target_os = "macos")]
mod system {
    use objc2::rc::autoreleasepool;
    use objc2_app_kit::{NSPasteboard, NSPasteboardTypeString};
    use objc2_foundation::NSString;
    use winit::window::Window;

    pub struct Board;

    impl Board {
        pub fn of(_window: &Window) -> Self {
            Self
        }
        pub fn read(&self) -> Option<String> {
            let board = unsafe { NSPasteboard::generalPasteboard() };
            read(&board)
        }
        pub fn write(&self, text: &str) -> bool {
            let board = unsafe { NSPasteboard::generalPasteboard() };
            write(&board, text)
        }
    }

    pub(super) fn read(board: &NSPasteboard) -> Option<String> {
        autoreleasepool(|_| unsafe { board.stringForType(NSPasteboardTypeString) }.map(|text| text.to_string()))
    }

    pub(super) fn write(board: &NSPasteboard, text: &str) -> bool {
        autoreleasepool(|_| unsafe {
            board.clearContents();
            board.setString_forType(&NSString::from_str(text), NSPasteboardTypeString)
        })
    }
}

#[cfg(windows)]
mod system {
    use std::time::Duration;
    use windows::Win32::Foundation::{GlobalFree, HANDLE, HGLOBAL, HWND};
    use windows::Win32::System::DataExchange::{CloseClipboard, EmptyClipboard, GetClipboardData, OpenClipboard, SetClipboardData};
    use windows::Win32::System::Memory::{GMEM_MOVEABLE, GlobalAlloc, GlobalLock, GlobalSize, GlobalUnlock};
    use winit::raw_window_handle::{HasWindowHandle, RawWindowHandle};
    use winit::window::Window;

    /// CF_UNICODETEXT: UTF-16 with a zero after it, and with CR LF for a new line.
    const TEXT: u32 = 13;

    pub struct Board {
        /// The window that owns what the game writes; without one Windows
        /// takes nothing.
        owner: Option<isize>,
    }

    /// The clipboard while it is open to this program alone.
    struct Open;

    impl Open {
        /// Another program may have it open for a moment.
        fn by(owner: Option<isize>) -> Option<Self> {
            let owner = owner.map(|window| HWND(window as *mut _));
            for _ in 0..20 {
                if unsafe { OpenClipboard(owner) }.is_ok() {
                    return Some(Self);
                }
                std::thread::sleep(Duration::from_millis(5));
            }
            None
        }
    }

    impl Drop for Open {
        fn drop(&mut self) {
            let _ = unsafe { CloseClipboard() };
        }
    }

    impl Board {
        pub fn of(window: &Window) -> Self {
            let owner = match window.window_handle().map(|handle| handle.as_raw()) {
                Ok(RawWindowHandle::Win32(handle)) => Some(handle.hwnd.get()),
                _ => None,
            };
            Self { owner }
        }

        pub fn read(&self) -> Option<String> {
            let _open = Open::by(self.owner)?;
            // SAFETY: the memory stays the clipboard's, and as it is while this has it open.
            unsafe {
                let memory = HGLOBAL(GetClipboardData(TEXT).ok()?.0);
                let units = GlobalLock(memory) as *const u16;
                if units.is_null() {
                    return None;
                }
                let units = std::slice::from_raw_parts(units, GlobalSize(memory) / 2);
                let end = units.iter().position(|unit| *unit == 0).unwrap_or(units.len());
                let text = String::from_utf16_lossy(&units[..end]);
                let _ = GlobalUnlock(memory);
                Some(text)
            }
        }

        pub fn write(&self, text: &str) -> bool {
            let text = text.replace("\r\n", "\n").replace('\n', "\r\n");
            let units: Vec<u16> = text.encode_utf16().chain([0]).collect();
            let Some(_open) = Open::by(self.owner) else { return false };
            // SAFETY: the memory has room for every unit, and is the system's once it was taken.
            unsafe {
                let Ok(memory) = GlobalAlloc(GMEM_MOVEABLE, units.len() * 2) else { return false };
                let place = GlobalLock(memory) as *mut u16;
                if !place.is_null() {
                    std::ptr::copy_nonoverlapping(units.as_ptr(), place, units.len());
                    let _ = GlobalUnlock(memory);
                    if EmptyClipboard().is_ok() && SetClipboardData(TEXT, Some(HANDLE(memory.0))).is_ok() {
                        return true;
                    }
                }
                let _ = GlobalFree(Some(memory));
                false
            }
        }
    }
}

#[cfg(not(any(target_os = "macos", windows)))]
mod system {
    use winit::window::Window;

    /// What the game copies can be pasted in the game.
    pub struct Board(Option<String>);

    impl Board {
        pub fn of(_window: &Window) -> Self {
            Self(None)
        }
        pub fn read(&self) -> Option<String> {
            self.0.clone()
        }
        pub fn write(&mut self, text: &str) -> bool {
            self.0 = Some(text.to_string());
            true
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_run_without_a_window_has_a_clipboard_of_its_own() {
        let mut clipboard = Clipboard::own(None);
        assert_eq!(clipboard.read(), None);
        assert!(clipboard.write("你好"));
        assert_eq!(clipboard.read().as_deref(), Some("你好"));
        assert_eq!((clipboard.reads, clipboard.writes), (1, 1));
        assert_eq!(Clipboard::own(Some("given".into())).read().as_deref(), Some("given"));
        // Too much of it is cut between two characters.
        let long = "你".repeat(MOST / 3 + 1);
        assert_eq!(Clipboard::own(Some(long)).read().map(|text| text.len()), Some(MOST / 3 * 3));
    }

    /// Asks AppKit itself, with a pasteboard that only this test knows of:
    /// `cargo test -- --ignored pasteboard`.
    #[cfg(target_os = "macos")]
    #[test]
    #[ignore = "asks the pasteboard server of the system"]
    fn a_pasteboard_gives_back_the_text_put_on_it() {
        let board = unsafe { objc2_app_kit::NSPasteboard::pasteboardWithUniqueName() };
        assert_eq!(system::read(&board), None);
        for text in ["one", "你好，😀\n两行", ""] {
            assert!(system::write(&board, text));
            assert_eq!(system::read(&board).as_deref(), Some(text));
        }
        let _: () = unsafe { objc2::msg_send![&board, releaseGlobally] };
    }
}
