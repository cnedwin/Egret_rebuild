// SPDX-License-Identifier: Apache-2.0
//! Where the host finds the native libraries a game ships beside it: ANGLE's
//! libEGL.dll and libGLESv2.dll for the GL tier and dxcompiler.dll for
//! Direct3D 12.
//!
//! On Windows the host narrows the process's library search before it loads
//! any of them: its own directory, the directories given with --library-dir
//! and System32. The current directory and PATH are never searched, so
//! another program's copy of a library cannot stand in for the one the game
//! was tested with, and a library planted there cannot be loaded.

use std::path::{Path, PathBuf};
use std::sync::OnceLock;

/// The libraries a Windows build may ship beside the host.
pub const SHIPPED: [&str; 3] = ["libEGL.dll", "libGLESv2.dll", "dxcompiler.dll"];

static DIRS: OnceLock<Vec<PathBuf>> = OnceLock::new();

/// The host's own directory, where a shipped game keeps its libraries.
pub fn host_dir() -> Option<PathBuf> {
    std::env::current_exe().ok().and_then(|exe| exe.parent().map(Path::to_path_buf))
}

fn dirs() -> &'static [PathBuf] {
    DIRS.get().map_or(&[], Vec::as_slice)
}

/// The first of the host's directory and the given directories that holds
/// `name`, in that order.
pub fn find(name: &str) -> Option<PathBuf> {
    host_dir().into_iter().chain(dirs().iter().cloned()).map(|dir| dir.join(name)).find(|path| path.is_file())
}

/// Narrow the library search as the module documentation describes and add
/// each given directory to it. Call it once, before any graphics library
/// loads. Every given directory must exist.
#[cfg(windows)]
pub fn configure(given: Vec<PathBuf>) -> Result<(), String> {
    use std::os::windows::ffi::OsStrExt;
    #[link(name = "kernel32")]
    extern "system" {
        fn SetDefaultDllDirectories(flags: u32) -> i32;
        fn AddDllDirectory(directory: *const u16) -> *mut std::ffi::c_void;
    }
    // LOAD_LIBRARY_SEARCH_DEFAULT_DIRS: the application directory, the
    // directories added with AddDllDirectory and System32.
    const DEFAULT_DIRS: u32 = 0x0000_1000;
    if unsafe { SetDefaultDllDirectories(DEFAULT_DIRS) } == 0 {
        return Err(format!("SetDefaultDllDirectories: {}", std::io::Error::last_os_error()));
    }
    let mut absolute_dirs = Vec::with_capacity(given.len());
    for dir in given {
        let absolute = std::path::absolute(&dir).map_err(|error| format!("--library-dir {}: {error}", dir.display()))?;
        if !absolute.is_dir() {
            return Err(format!("--library-dir {}: not a directory", dir.display()));
        }
        let wide: Vec<u16> = absolute.as_os_str().encode_wide().chain(std::iter::once(0)).collect();
        if unsafe { AddDllDirectory(wide.as_ptr()) }.is_null() {
            return Err(format!("--library-dir {}: {}", dir.display(), std::io::Error::last_os_error()));
        }
        absolute_dirs.push(absolute);
    }
    DIRS.set(absolute_dirs).map_err(|_| "the library search was configured twice".to_string())
}

/// Other platforms load no shipped libraries, so they take no directories.
#[cfg(not(windows))]
pub fn configure(given: Vec<PathBuf>) -> Result<(), String> {
    match given.first() {
        Some(dir) => Err(format!("--library-dir {}: only a Windows build loads libraries from a directory", dir.display())),
        None => Ok(()),
    }
}

/// Where a loaded library came from, by kind of place and never by path:
/// "host" for the host's own directory, "library-dir" for a directory given
/// with --library-dir, "system" for System32 and "elsewhere" otherwise.
/// None when the library is not loaded.
#[cfg(windows)]
pub fn origin(name: &str) -> Option<&'static str> {
    use std::ffi::{OsStr, OsString};
    use std::os::windows::ffi::{OsStrExt, OsStringExt};
    #[link(name = "kernel32")]
    extern "system" {
        fn GetModuleHandleW(name: *const u16) -> *mut std::ffi::c_void;
        fn GetModuleFileNameW(module: *mut std::ffi::c_void, file: *mut u16, size: u32) -> u32;
        fn GetSystemDirectoryW(buffer: *mut u16, size: u32) -> u32;
    }
    let wide: Vec<u16> = OsStr::new(name).encode_wide().chain(std::iter::once(0)).collect();
    let module = unsafe { GetModuleHandleW(wide.as_ptr()) };
    if module.is_null() {
        return None;
    }
    let mut buffer = vec![0u16; 32_768];
    let length = unsafe { GetModuleFileNameW(module, buffer.as_mut_ptr(), buffer.len() as u32) } as usize;
    if length == 0 || length >= buffer.len() {
        return Some("elsewhere");
    }
    let file = PathBuf::from(OsString::from_wide(&buffer[..length]));
    let Some(loaded_dir) = file.parent() else { return Some("elsewhere") };
    let length = unsafe { GetSystemDirectoryW(buffer.as_mut_ptr(), buffer.len() as u32) } as usize;
    let system = (length > 0 && length < buffer.len()).then(|| PathBuf::from(OsString::from_wide(&buffer[..length])));
    // Windows compares file names without regard to case; this only sorts
    // a report entry and grants nothing.
    let key = |dir: &Path| std::path::absolute(dir).unwrap_or_else(|_| dir.to_path_buf())
        .to_string_lossy().trim_end_matches(['\\', '/']).to_lowercase();
    let loaded = key(loaded_dir);
    Some(if host_dir().is_some_and(|dir| key(&dir) == loaded) {
        "host"
    } else if dirs().iter().any(|dir| key(dir) == loaded) {
        "library-dir"
    } else if system.is_some_and(|dir| key(&dir) == loaded) {
        "system"
    } else {
        "elsewhere"
    })
}

#[cfg(not(windows))]
pub fn origin(_name: &str) -> Option<&'static str> {
    None
}
