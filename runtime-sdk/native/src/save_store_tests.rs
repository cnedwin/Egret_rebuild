use super::*;
use std::process::Command;
use std::sync::atomic::{AtomicUsize, Ordering};

static NEXT: AtomicUsize = AtomicUsize::new(0);
struct Root(PathBuf);
impl Root {
    fn new() -> Self {
        let path = std::env::temp_dir().join(format!(
            "egret-save-{}-{}",
            std::process::id(),
            NEXT.fetch_add(1, Ordering::Relaxed)
        ));
        fs::create_dir(&path).unwrap();
        Self(path)
    }
}
impl Drop for Root {
    fn drop(&mut self) {
        fs::remove_dir_all(&self.0).unwrap();
    }
}

#[test]
fn exact_utf8_isolation_replace_and_remove() {
    let first = Root::new();
    let second = Root::new();
    let a = SaveStore::open(&first.0).unwrap();
    let b = SaveStore::open(&second.0).unwrap();
    let key = "../进度/\0🎮";
    assert_eq!(a.read(key).unwrap(), None);
    a.write(key, "\0第一关😀").unwrap();
    b.write(key, "another game").unwrap();
    assert_eq!(a.read(key).unwrap().unwrap(), "\0第一关😀".as_bytes());
    a.write(key, "").unwrap();
    assert_eq!(a.read(key).unwrap(), Some(vec![]));
    a.remove(key).unwrap();
    a.remove(key).unwrap();
    assert_eq!(a.read(key).unwrap(), None);
    assert_eq!(b.read(key).unwrap().unwrap(), b"another game");
}

#[test]
fn byte_limits_shared_prefix_and_corrupt_data() {
    let root = Root::new();
    let store = SaveStore::open(&root.0).unwrap();
    let key = "白".repeat(256);
    let value = "x".repeat(LIMIT);
    let location = store.location(&key, true).unwrap();
    assert!(
        location
            .strip_prefix(&store.directory)
            .unwrap()
            .as_os_str()
            .len()
            <= 51
    );
    store.write(&key, &value).unwrap();
    assert!(store.write(&key, &(value.clone() + "x")).is_err());
    assert_eq!(store.read(&key).unwrap().unwrap(), value.as_bytes());
    assert!(store.write(&"😀".repeat(129), "bad").is_err());
    let supplementary = "😀".repeat(128);
    store.write(&supplementary, "maximum").unwrap();
    assert_eq!(store.read(&supplementary).unwrap().unwrap(), b"maximum");
    store.remove(&supplementary).unwrap();
    assert!(store.remove("").is_err());
    let sibling = "白".repeat(255) + "鹭";
    store.write(&sibling, "next").unwrap();
    store.remove(&key).unwrap();
    assert_eq!(store.read(&sibling).unwrap().unwrap(), b"next");
    let path = store.location(&sibling, false).unwrap();
    let mut corrupt = fs::read(&path).unwrap();
    let value_offset = 2 + sibling.len();
    corrupt.truncate(value_offset);
    corrupt.extend_from_slice(&[0xc0, 0x80]);
    fs::write(&path, corrupt).unwrap();
    assert!(store.read(&sibling).is_err());
    OpenOptions::new()
        .write(true)
        .open(&path)
        .unwrap()
        .set_len((value_offset + LIMIT + 1) as u64)
        .unwrap();
    assert!(store.read(&sibling).is_err());
    // Repair the deliberately oversized external record before exercising normal deletion.
    OpenOptions::new()
        .write(true)
        .open(&path)
        .unwrap()
        .set_len(value_offset as u64)
        .unwrap();
    store.remove(&sibling).unwrap();
    assert_eq!(fs::read_dir(&store.directory).unwrap().count(), 1); // lock only
}

const CHILD_ROOT: &str = "EGRET_SAVE_CHILD_FIXTURE";

#[test]
fn colliding_long_keys_keep_separate_values_after_deletion_and_reopen() {
    let root = Root::new();
    let open = || {
        let mut store = SaveStore::open(&root.0).unwrap();
        store.test_bucket = Some(42);
        store
    };
    let a = "白".repeat(256);
    let b = "白".repeat(255) + "鹭";
    let store = open();
    store.write(&a, "first").unwrap();
    store.write(&b, "second").unwrap();
    store.remove(&a).unwrap();
    drop(store);
    let store = open();
    assert_eq!(store.read(&a).unwrap(), None);
    assert_eq!(store.read(&b).unwrap().unwrap(), b"second");
    store.write(&b, "updated").unwrap();
    store.write("third", "value").unwrap();
    assert_eq!(store.read(&b).unwrap().unwrap(), b"updated");
    assert_eq!(store.read("third").unwrap().unwrap(), b"value");
    let third = store.location("third", false).unwrap();
    fs::write(&third, [0xff, 0xff]).unwrap();
    assert!(store.write("fourth", "refused").is_err());
    assert!(store.read("fourth").is_err());
}
#[test]
fn real_process_exit_and_reopen_discards_uncommitted_journal() {
    if let Some(root) = std::env::var_os(CHILD_ROOT) {
        let store = SaveStore::open(Path::new(&root)).unwrap();
        store.write("stage", "已通关").unwrap();
        // Exit in the interval between staging bytes and replacing the live file.
        let _lock = store.lock().unwrap();
        fs::write(store.directory.join(JOURNAL), "incomplete candidate").unwrap();
        std::process::exit(74);
    }
    let root = Root::new();
    let child = Command::new(std::env::current_exe().unwrap())
        .args([
            "--exact",
            "save_store::tests::real_process_exit_and_reopen_discards_uncommitted_journal",
        ])
        .env(CHILD_ROOT, &root.0)
        .output()
        .unwrap();
    assert_eq!(child.status.code(), Some(74));
    let store = SaveStore::open(&root.0).unwrap();
    assert_eq!(store.read("stage").unwrap().unwrap(), "已通关".as_bytes());
    assert!(!store.directory.join(JOURNAL).exists());
    store.write("stage", "retry").unwrap();
    assert_eq!(store.read("stage").unwrap().unwrap(), b"retry");
}

#[test]
fn concurrent_sessions_never_mix_or_truncate_committed_values() {
    let root = Root::new();
    let a = "A".repeat(4096);
    let b = "白".repeat(2048);
    let first = SaveStore::open(&root.0).unwrap();
    let second = SaveStore::open(&root.0).unwrap();
    let reader = SaveStore::open(&root.0).unwrap();
    first.write("shared", &a).unwrap();
    std::thread::scope(|scope| {
        scope.spawn(|| {
            for _ in 0..12 {
                first.write("shared", &a).unwrap();
            }
        });
        scope.spawn(|| {
            for _ in 0..12 {
                second.write("shared", &b).unwrap();
            }
        });
        for _ in 0..32 {
            let seen = reader.read("shared").unwrap().unwrap();
            assert!(seen == a.as_bytes() || seen == b.as_bytes());
        }
    });
}

#[test]
fn ffi_distinguishes_missing_empty_invalid_utf8_and_failed_delivery() {
    use crate::save_ffi::*;
    use std::ffi::c_void;
    extern "C" fn copy(context: *mut c_void, bytes: *const u8, len: usize) -> i32 {
        unsafe {
            *context.cast::<Vec<u8>>() = std::slice::from_raw_parts(bytes, len).to_vec();
        }
        0
    }
    extern "C" fn reject(_: *mut c_void, _: *const u8, _: usize) -> i32 {
        1
    }
    let root = Root::new();
    let root_name = root.0.to_str().unwrap();
    let mut value = Vec::<u8>::new();
    let context = (&mut value as *mut Vec<u8>).cast();
    let key = "战绩".as_bytes();
    unsafe {
        let store = egret_save_open(root_name.as_ptr(), root_name.len());
        assert!(!store.is_null());
        assert_eq!(
            egret_save_read(store, key.as_ptr(), key.len(), Some(copy), context),
            1
        );
        assert_eq!(
            egret_save_write(store, key.as_ptr(), key.len(), std::ptr::null(), 0),
            0
        );
        assert_eq!(
            egret_save_read(store, key.as_ptr(), key.len(), Some(copy), context),
            0
        );
        assert!(value.is_empty());
        let bytes = "白\0鹭".as_bytes();
        assert_eq!(
            egret_save_write(store, key.as_ptr(), key.len(), bytes.as_ptr(), bytes.len()),
            0
        );
        assert_eq!(
            egret_save_write(store, key.as_ptr(), key.len(), [255u8].as_ptr(), 1),
            2
        );
        assert_eq!(
            egret_save_read(store, key.as_ptr(), key.len(), Some(reject), context),
            2
        );
        assert_eq!(
            egret_save_read(store, key.as_ptr(), key.len(), Some(copy), context),
            0
        );
        assert_eq!(value, bytes);
        assert_eq!(egret_save_remove(store, key.as_ptr(), key.len()), 0);
        assert_eq!(
            egret_save_read(store, key.as_ptr(), key.len(), Some(copy), context),
            1
        );
        egret_save_destroy(store);
    }
}

#[cfg(unix)]
#[test]
fn symlink_roots_keys_and_prefixes_do_not_escape() {
    use std::os::unix::fs::symlink;
    let root = Root::new();
    let outer = Root::new();
    let escaped = outer.0.join("foreign");
    fs::write(&escaped, "untouched").unwrap();
    symlink(&outer.0, root.0.join(DIRECTORY)).unwrap();
    assert!(SaveStore::open(&root.0).is_err());
    fs::remove_file(root.0.join(DIRECTORY)).unwrap();
    let store = SaveStore::open(&root.0).unwrap();
    let path = store.location("score", true).unwrap();
    symlink(&escaped, &path).unwrap();
    assert!(store.read("score").is_err());
    assert!(store.write("score", "wrong").is_err());
    assert!(store.remove("score").is_err());
    let long = "x".repeat(65);
    symlink(&outer.0, store.bucket(&long).unwrap()).unwrap();
    assert!(store.read(&long).is_err());
    assert!(store.write(&long, "wrong").is_err());
    assert_eq!(fs::read(&escaped).unwrap(), b"untouched");
}
