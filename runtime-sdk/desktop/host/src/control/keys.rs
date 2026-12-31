// SPDX-License-Identifier: Apache-2.0
//! Window input observations for the private developer channel. Never keep
//! the text, key codes or native window handles in a receipt.
use std::collections::VecDeque;
use std::sync::{Arc, Weak};
use winit::window::Window;

/// A focus event can still be in the message queue while a script is running.
/// On Windows also check the foreground HWND immediately before delivery.
/// Do not activate the window, and do not inspect any other process.
pub(crate) fn foreground(window: &Window) -> bool {
    if !window.has_focus() { return false; }
    #[cfg(windows)]
    {
        use windows::Win32::UI::WindowsAndMessaging::GetForegroundWindow;
        use winit::raw_window_handle::{HasWindowHandle, RawWindowHandle};
        let Ok(handle) = window.window_handle() else { return false };
        let RawWindowHandle::Win32(raw) = handle.as_raw() else { return false };
        // The HWND is only compared by value, never dereferenced.
        unsafe { GetForegroundWindow().0 as isize == raw.hwnd.get() }
    }
    #[cfg(not(windows))]
    true
}

#[derive(Clone, Copy)]
pub(super) struct Request {
    pub id: u64,
    pub down: bool,
    /// Requests for a focused window cannot survive a blur and refocus.
    pub generation: Option<u64>,
}

impl Request {
    pub fn phase(self) -> &'static str {
        if self.down { "down" } else { "up" }
    }
}

struct Receipt {
    request: Request,
    frame: u32,
    focused: Option<bool>,
    status: &'static str,
    taken: Option<bool>,
    consumed: bool,
}

fn boolean(value: Option<bool>) -> &'static str {
    match value {
        Some(true) => "true",
        Some(false) => "false",
        None => "null",
    }
}

impl Receipt {
    fn json(&self) -> String {
        let request = self.request;
        format!(concat!("{{\"id\":{},\"frame\":{},\"phase\":\"{}\",\"focusedOnly\":{},",
            "\"focused\":{},\"status\":\"{}\",\"taken\":{},\"consumed\":{}}}"),
            request.id, self.frame, request.phase(), request.generation.is_some(),
            boolean(self.focused), self.status, boolean(self.taken), if self.consumed { "true" } else { "null" })
    }
}

const KEEP: usize = 256;

#[derive(Default)]
pub(crate) struct KeyHistory {
    window: Weak<Window>,
    // The host and page must agree with the OS; a foreground window whose
    // focus message has not reached the player is not ready for input yet.
    page: Option<(bool, bool)>,
    current: Option<(bool, bool)>,
    pub(super) changes: u64,
    recent: VecDeque<Receipt>,
    dropped: u64,
}

impl KeyHistory {
    pub(crate) fn attach(&mut self, window: &Arc<Window>) {
        self.window = Arc::downgrade(window);
    }

    pub(crate) fn observe(&mut self, focused: bool, hidden: bool) {
        self.page = Some((focused, hidden));
        self.refresh();
    }

    pub(super) fn refresh(&mut self) {
        let Some((mut focused, mut hidden)) = self.page else { return };
        if let Some(window) = self.window.upgrade() {
            focused &= foreground(&window);
            hidden |= window.is_visible() == Some(false) || window.is_minimized() == Some(true);
        }
        let next = (focused, hidden);
        if self.current.replace(next).is_some_and(|old| old != next) {
            self.changes += 1;
        }
    }

    /// An OS observation alone can block a press, but the page must see
    /// the transition before any synthesized release runs its listeners.
    pub(super) fn retired(&self, generation: u64) -> bool {
        self.page == self.current && generation != self.changes
    }

    pub(super) fn permits(&self, request: Request) -> bool {
        request.generation.is_none_or(|n| self.current == Some((true, false)) && n == self.changes)
    }

    pub(super) fn record(&mut self, request: Request, frame: u32, status: &'static str, taken: Option<bool>, consumed: bool) {
        if self.recent.len() == KEEP {
            self.recent.pop_front();
            self.dropped += 1;
        }
        self.recent.push_back(Receipt { request, frame, focused: self.current.map(|(focused, _)| focused),
            status, taken, consumed });
    }

    pub(crate) fn fields(&self) -> String {
        let focus = self.current.map_or_else(|| "null".into(), |(focused, hidden)| {
            format!("{{\"focused\":{focused},\"hidden\":{hidden},\"changes\":{}}}", self.changes)
        });
        let recent = self.recent.iter().map(Receipt::json).collect::<Vec<_>>().join(",");
        format!("\"inputFocus\":{focus},\"controlKeys\":{{\"recent\":[{recent}],\"dropped\":{}}}", self.dropped)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_native_blur_blocks_a_new_press_before_scripted_releases_are_safe() {
        let mut history = KeyHistory::default();
        history.observe(true, false);
        let request = Request { id: 1, down: true, generation: Some(0) };
        assert!(history.permits(request));
        // The previous handler was running when the OS moved focus.
        history.current = Some((false, false));
        history.changes = 1;
        assert!(!history.permits(request));
        assert!(!history.retired(0));
        history.observe(false, false);
        assert!(history.retired(0));
        history.observe(true, false);
        assert!(!history.permits(request));
    }
}
