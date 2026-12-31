// SPDX-License-Identifier: Apache-2.0
//! A temporary Windows loading card. The game's window owns the swapchain.
//! Give the card its own paint surface and retire it on the first real present.
use std::ffi::c_void;
use std::ptr::{null, null_mut};
use windows::core::{w, PCWSTR};
use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, RECT, WPARAM};
use windows::Win32::UI::WindowsAndMessaging::{
    CreateWindowExW, DestroyWindow, GetClientRect, GetWindowTextW, GetWindowThreadProcessId, SetWindowPos,
    SystemParametersInfoW, HTTRANSPARENT, MA_NOACTIVATE, SPI_GETHIGHCONTRAST, SWP_NOACTIVATE, SWP_NOZORDER,
    SWP_SHOWWINDOW, WINDOW_STYLE, WM_ERASEBKGND, WM_MOUSEACTIVATE, WM_NCDESTROY, WM_NCHITTEST, WM_PAINT,
    WM_PRINTCLIENT, WS_CHILD, WS_DISABLED, WS_EX_NOACTIVATE, WS_EX_NOPARENTNOTIFY,
};
use winit::raw_window_handle::{HasWindowHandle, RawWindowHandle};
use winit::window::Window;

// Keep the extra Win32 surface local to this module. No Rust object or pointer
// is passed to a window procedure. Its only data is the current DPI.
type Handle = *mut c_void;
type Procedure = unsafe extern "system" fn(HWND, u32, WPARAM, LPARAM, usize, usize) -> LRESULT;

#[link(name = "comctl32")]
extern "system" {
    fn SetWindowSubclass(window: HWND, procedure: Procedure, id: usize, data: usize) -> i32;
    fn GetWindowSubclass(window: HWND, procedure: Procedure, id: usize, data: *mut usize) -> i32;
    fn RemoveWindowSubclass(window: HWND, procedure: Procedure, id: usize) -> i32;
    fn DefSubclassProc(window: HWND, message: u32, w: WPARAM, l: LPARAM) -> LRESULT;
}

#[repr(C)]
#[derive(Default)]
struct Paint {
    dc: Handle,
    erase: i32,
    area: RECT,
    restore: i32,
    update: i32,
    reserved: [u8; 32],
}

#[repr(C)]
struct Contrast {
    size: u32,
    flags: u32,
    scheme: *mut u16,
}

#[link(name = "kernel32")]
extern "system" {
    fn GetCurrentThreadId() -> u32;
}

#[link(name = "user32")]
extern "system" {
    fn BeginPaint(window: HWND, paint: *mut Paint) -> Handle;
    fn EndPaint(window: HWND, paint: *const Paint) -> i32;
    fn RedrawWindow(window: HWND, area: *const RECT, region: Handle, flags: u32) -> i32;
    fn FillRect(dc: Handle, area: *const RECT, brush: Handle) -> i32;
    fn DrawTextW(dc: Handle, text: *const u16, count: i32, area: *mut RECT, flags: u32) -> i32;
    fn GetSysColor(index: i32) -> u32;
}

#[link(name = "gdi32")]
extern "system" {
    fn GetStockObject(index: i32) -> Handle;
    fn SetDCBrushColor(dc: Handle, color: u32) -> u32;
    fn SetTextColor(dc: Handle, color: u32) -> u32;
    fn SetBkMode(dc: Handle, mode: i32) -> i32;
    fn CreateFontW(height: i32, width: i32, angle: i32, orientation: i32, weight: i32,
        italic: u32, underline: u32, strike: u32, charset: u32, precision: u32,
        clip: u32, quality: u32, pitch: u32, face: *const u16) -> Handle;
    fn SelectObject(dc: Handle, object: Handle) -> Handle;
    fn DeleteObject(object: Handle) -> i32;
}

fn caption(title: &str, languages: &str) -> Vec<u16> {
    // Keep the control's name readable even with accelerators, line breaks or
    // embedded zeroes. Bound by whole characters, including surrogate pairs.
    let title: String = title.trim().chars().filter(|c| !c.is_control()).take(128).collect();
    let name = if title.is_empty() { "Egret" } else { &title };
    let chinese = languages.split([',', '-']).next().is_some_and(|tag| tag.eq_ignore_ascii_case("zh"));
    let loading = if chinese { "正在加载…" } else { "Loading…" };
    format!("{name}\n{loading}\0").encode_utf16().collect()
}

fn dpi(window: &Window) -> usize {
    (window.scale_factor() * 96.0).round().clamp(48.0, 960.0) as usize
}

fn handle(window: &Window) -> Option<HWND> {
    let RawWindowHandle::Win32(raw) = window.window_handle().ok()?.as_raw() else { return None };
    let hwnd = HWND(raw.hwnd.get() as _);
    // The parent, child, message loop and destruction all belong to one thread.
    unsafe { (GetWindowThreadProcessId(hwnd, None) == GetCurrentThreadId()).then_some(hwnd) }
}

fn extent(parent: HWND) -> Option<(i32, i32)> {
    let mut area = RECT::default();
    unsafe { GetClientRect(parent, &mut area).ok()?; }
    (area.right > 0 && area.bottom > 0).then_some((area.right, area.bottom))
}

pub(super) struct Splash {
    parent: HWND,
    child: HWND,
    // A unique subclass ID for the lifetime of this card. Windows destroys
    // children with their parent and may reuse a handle before Rust drops us.
    cookie: Box<u8>,
}

impl Splash {
    pub(super) fn new(window: &Window, title: &str) -> Option<Self> {
        let parent = handle(window)?;
        let (width, height) = extent(parent)?;
        let text = caption(title, &crate::languages::preferred());
        // STATIC provides the accessible name. Install the painter while the
        // child is still hidden. Leave activation and all input to the parent.
        const SS_NOPREFIX: WINDOW_STYLE = WINDOW_STYLE(0x80);
        unsafe {
            let child = CreateWindowExW(WS_EX_NOACTIVATE | WS_EX_NOPARENTNOTIFY, w!("STATIC"), PCWSTR(text.as_ptr()),
                WS_CHILD | WS_DISABLED | SS_NOPREFIX, 0, 0, width, height, Some(parent), None, None, None).ok()?;
            let card = Self { parent, child, cookie: Box::new(0) };
            if SetWindowSubclass(child, paint_message, card.id(), dpi(window)) == 0 {
                let _ = DestroyWindow(child);
                return None;
            }
            SetWindowPos(child, None, 0, 0, width, height, SWP_SHOWWINDOW | SWP_NOACTIVATE | SWP_NOZORDER).ok()?;
            Some(card)
        }
    }

    fn id(&self) -> usize {
        std::ptr::from_ref(self.cookie.as_ref()) as usize
    }

    fn present(&self) -> bool {
        let mut scale = 0;
        unsafe { GetWindowSubclass(self.child, paint_message, self.id(), &mut scale) != 0 }
    }

    pub(super) fn paint(&self) {
        // Paint synchronously before the window owner returns to loading.
        const INVALIDATE_NOERASE_UPDATENOW: u32 = 1 | 32 | 256;
        if self.present() {
            unsafe { RedrawWindow(self.child, null(), null_mut(), INVALIDATE_NOERASE_UPDATENOW); }
        }
    }

    pub(super) fn resize(&self, window: &Window) {
        if handle(window) != Some(self.parent) || !self.present() {
            return;
        }
        let Some((width, height)) = extent(self.parent) else { return };
        unsafe {
            SetWindowSubclass(self.child, paint_message, self.id(), dpi(window));
            let _ = SetWindowPos(self.child, None, 0, 0, width, height, SWP_NOACTIVATE | SWP_NOZORDER);
        }
        self.paint();
    }
}

impl Drop for Splash {
    fn drop(&mut self) {
        if self.present() {
            unsafe { let _ = DestroyWindow(self.child); }
        }
    }
}

unsafe extern "system" fn paint_message(window: HWND, message: u32, w: WPARAM, l: LPARAM, id: usize, scale: usize) -> LRESULT {
    match message {
        WM_NCHITTEST => return LRESULT(HTTRANSPARENT as isize),
        WM_MOUSEACTIVATE => return LRESULT(MA_NOACTIVATE as isize),
        // Always cover the invalid rectangle in WM_PAINT. Never let STATIC
        // erase it with a separate white background between repaints.
        WM_ERASEBKGND => return LRESULT(1),
        WM_PAINT => {
            let mut paint = Paint::default();
            let dc = BeginPaint(window, &mut paint);
            if !dc.is_null() {
                draw(window, dc, scale as i32);
                EndPaint(window, &paint);
            }
            return LRESULT(0);
        }
        WM_PRINTCLIENT if w.0 != 0 => {
            draw(window, w.0 as Handle, scale as i32);
            return LRESULT(0);
        }
        WM_NCDESTROY => { RemoveWindowSubclass(window, paint_message, id); }
        _ => {}
    }
    // Preserve default accessibility, text retrieval and lifetime messages.
    DefSubclassProc(window, message, w, l)
}

fn layout(width: i32, height: i32, scale: i32) -> (RECT, RECT, i32) {
    let unit = ((scale * 16 + 48) / 96).min((height / 7).max(1));
    let middle = height / 2;
    let pad = (2 * unit).min(width / 8);
    let title = RECT { left: pad, right: width - pad, top: middle - 3 * unit, bottom: middle };
    let status = RECT { top: middle + unit, bottom: middle + 3 * unit, ..title };
    (title, status, unit)
}

unsafe fn draw(window: HWND, dc: Handle, scale: i32) {
    let Some((width, height)) = extent(window) else { return };
    let mut contrast = Contrast { size: std::mem::size_of::<Contrast>() as u32, flags: 0, scheme: null_mut() };
    let system = SystemParametersInfoW(SPI_GETHIGHCONTRAST, contrast.size, Some(std::ptr::addr_of_mut!(contrast).cast()),
        Default::default()).is_ok() && contrast.flags & 1 != 0;
    // COLORREF uses 0x00BBGGRR. Respect the system palette in high contrast.
    let (background, title, status) = if system {
        (GetSysColor(5), GetSysColor(8), GetSysColor(8))
    } else {
        (0x201813, 0xf3f5f8, 0xb9c7de)
    };
    let area = RECT { left: 0, top: 0, right: width, bottom: height };
    let old_brush = SetDCBrushColor(dc, background);
    FillRect(dc, &area, GetStockObject(18)); // DC_BRUSH
    SetDCBrushColor(dc, old_brush);
    let mut text = [0u16; 288];
    let count = GetWindowTextW(window, &mut text).clamp(0, text.len() as i32) as usize;
    let mut lines = text[..count].split(|&unit| unit == 10);
    let (headline, note, unit) = layout(width, height, scale);
    let old_mode = SetBkMode(dc, 1); // TRANSPARENT
    let old_color = SetTextColor(dc, title);
    line(dc, lines.next().unwrap_or_default(), headline, 2 * unit, 600);
    SetTextColor(dc, status);
    line(dc, lines.next().unwrap_or_default(), note, unit, 400);
    SetTextColor(dc, old_color);
    SetBkMode(dc, old_mode);
}

unsafe fn line(dc: Handle, text: &[u16], mut area: RECT, height: i32, weight: i32) {
    // GDI font linking supplies missing glyphs for the game's language.
    let font = CreateFontW(-height, 0, 0, 0, weight, 0, 0, 0, 1, 0, 0, 0, 0, w!("Segoe UI").0);
    let previous = if font.is_null() { null_mut() } else { SelectObject(dc, font) };
    const CENTER_SINGLE_NOPREFIX_ELLIPSIS: u32 = 1 | 4 | 32 | 2048 | 32768;
    DrawTextW(dc, text.as_ptr(), text.len() as i32, &mut area, CENTER_SINGLE_NOPREFIX_ELLIPSIS);
    if !previous.is_null() {
        SelectObject(dc, previous);
    }
    if !font.is_null() {
        DeleteObject(font);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_static_control_keeps_a_bounded_two_line_name() {
        let name = |title, tags| String::from_utf16(&caption(title, tags)).unwrap();
        assert_eq!(name(" 江\n河\0 & 海 ", "zh-Hans,en-US"), "江河 & 海\n正在加载…\0");
        assert_eq!(name("", "en-US,zh"), "Egret\nLoading…\0");
        let long = "🌊".repeat(256);
        let label = name(&long, "");
        assert!(label.encode_utf16().count() <= 288);
        assert_eq!(label.lines().next().unwrap().chars().count(), 128);
    }

    #[test]
    fn both_lines_follow_the_client_size_and_monitor_scale() {
        for (width, height, dpi) in [(1920, 1080, 96), (1280, 720, 120), (640, 480, 192), (48, 24, 288)] {
            let (title, note, unit) = layout(width, height, dpi);
            assert!(title.left >= 0 && title.right <= width && title.left < title.right);
            assert!(title.top >= 0 && title.bottom < note.top && note.bottom <= height);
            assert_eq!(title.left + title.right, width);
            assert_eq!(title.bottom, height / 2);
            assert_eq!(note.bottom - note.top, 2 * unit);
        }
        assert_eq!(layout(1920, 1080, 120).2, 20);
    }
}
