// SPDX-License-Identifier: Apache-2.0
//! Saves use the shared Rust store (runtime-sdk/native/src/save_store.rs): key
//! strings never become paths and every write is an atomic replacement.
use crate::ffi::*;
use std::ffi::c_void;
use std::path::Path;

pub struct SaveStore {
    store: *mut EgretSaveStore,
}

extern "C" fn collect(context: *mut c_void, bytes: *const u8, length: usize) -> i32 {
    let target = unsafe { &mut *(context as *mut Vec<u8>) };
    target.clear();
    if length > 0 {
        target.extend_from_slice(unsafe { std::slice::from_raw_parts(bytes, length) });
    }
    0
}

impl SaveStore {
    pub fn open(directory: &Path) -> Option<Self> {
        std::fs::create_dir_all(directory).ok()?;
        let name = directory.to_str()?;
        let store = unsafe { egret_save_open(name.as_ptr(), name.len()) };
        (!store.is_null()).then_some(Self { store })
    }

    /// The same JSON reply contract as the iOS bridge's saveRead.
    pub fn read(&self, key: &str) -> String {
        let mut bytes: Vec<u8> = Vec::new();
        let status = unsafe {
            egret_save_read(self.store, key.as_ptr(), key.len(), Some(collect), &mut bytes as *mut Vec<u8> as *mut c_void)
        };
        match status {
            0 => match String::from_utf8(bytes) {
                Ok(value) if value.len() <= 1024 * 1024 => format!("{{\"value\":{}}}", crate::json::quote(&value)),
                Ok(_) => "{\"error\":\"read-refused\"}".into(),
                Err(_) => "{\"error\":\"invalid-text\"}".into(),
            },
            1 => "{\"value\":null}".into(),
            _ => "{\"error\":\"read-failed\"}".into(),
        }
    }

    pub fn write(&self, key: &str, value: &str) -> bool {
        value.len() <= 1024 * 1024
            && unsafe { egret_save_write(self.store, key.as_ptr(), key.len(), value.as_ptr(), value.len()) } == 0
    }

    pub fn remove(&self, key: &str) -> bool {
        unsafe { egret_save_remove(self.store, key.as_ptr(), key.len()) == 0 }
    }
}

impl Drop for SaveStore {
    fn drop(&mut self) {
        unsafe { egret_save_destroy(self.store) };
    }
}
