// SPDX-License-Identifier: Apache-2.0
use crate::save_store::SaveStore;
use std::{ffi::c_void, path::Path, ptr, slice, str};

const FAILED: i32 = 2;
type Sink = extern "C" fn(*mut c_void, *const u8, usize) -> i32;

// Pointers are borrowed for this call only. The caller supplies readable
// memory of the indicated length or a null pointer for an empty string.
unsafe fn text<'a>(bytes: *const u8, length: usize, max: usize) -> Option<&'a str> {
    if length == 0 {
        return Some("");
    }
    if bytes.is_null() || length > max {
        return None;
    }
    str::from_utf8(slice::from_raw_parts(bytes, length)).ok()
}

#[no_mangle]
pub unsafe extern "C" fn egret_save_open(dir: *const u8, length: usize) -> *mut SaveStore {
    crate::ffi_guard(ptr::null_mut(), || unsafe {
        text(dir, length, 4096)
            .and_then(|name| SaveStore::open(Path::new(name)).ok())
            .map_or(ptr::null_mut(), |store| Box::into_raw(Box::new(store)))
    })
}

#[no_mangle]
pub unsafe extern "C" fn egret_save_destroy(store: *mut SaveStore) {
    crate::ffi_guard((), || unsafe {
        if !store.is_null() {
            drop(Box::from_raw(store));
        }
    });
}

#[no_mangle]
pub unsafe extern "C" fn egret_save_read(
    store: *mut SaveStore,
    key: *const u8,
    length: usize,
    sink: Option<Sink>,
    context: *mut c_void,
) -> i32 {
    crate::ffi_guard(FAILED, || unsafe {
        let (Some(store), Some(key), Some(sink)) = (store.as_ref(), text(key, length, 768), sink)
        else {
            return FAILED;
        };
        match store.read(key) {
            Ok(Some(bytes)) => {
                if sink(context, bytes.as_ptr(), bytes.len()) == 0 {
                    0
                } else {
                    FAILED
                }
            }
            Ok(None) => 1,
            Err(_) => FAILED,
        }
    })
}

#[no_mangle]
pub unsafe extern "C" fn egret_save_write(
    store: *mut SaveStore,
    key: *const u8,
    key_length: usize,
    value: *const u8,
    length: usize,
) -> i32 {
    crate::ffi_guard(FAILED, || unsafe {
        let (Some(store), Some(key), Some(value)) = (
            store.as_ref(),
            text(key, key_length, 768),
            text(value, length, 1024 * 1024),
        ) else {
            return FAILED;
        };
        if store.write(key, value).is_ok() {
            0
        } else {
            FAILED
        }
    })
}

#[no_mangle]
pub unsafe extern "C" fn egret_save_remove(
    store: *mut SaveStore,
    key: *const u8,
    length: usize,
) -> i32 {
    crate::ffi_guard(FAILED, || unsafe {
        let (Some(store), Some(key)) = (store.as_ref(), text(key, length, 768)) else {
            return FAILED;
        };
        if store.remove(key).is_ok() {
            0
        } else {
            FAILED
        }
    })
}
