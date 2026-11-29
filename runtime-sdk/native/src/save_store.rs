// SPDX-License-Identifier: Apache-2.0
//! App-private UTF-8 saves. All writes are synchronous and replace the last
//! committed value atomically. One filesystem lock protects the crash journal
//! across independent sessions and processes in the same app container.
use std::fs::{self, DirBuilder, File, OpenOptions};
use std::io::{self, ErrorKind, Read, Write};
use std::path::{Path, PathBuf};

const LIMIT: usize = 1024 * 1024;
const MAX_KEY_BYTES: usize = 3 * 256;
const DIRECTORY: &str = "egret-project-saves-v1";
const JOURNAL: &str = ".next";
const LOCK: &str = ".lock";

fn bad_data() -> io::Error {
    io::Error::new(ErrorKind::InvalidData, "invalid native save input")
}

#[cfg(test)]
#[path = "save_store_tests.rs"]
mod tests;

fn sync_directory(path: &Path) -> io::Result<()> {
    #[cfg(unix)]
    {
        File::open(path)?.sync_all()
    }
    #[cfg(not(unix))]
    {
        let _ = path;
        Ok(())
    }
}

fn ensure_directory(path: &Path, create: bool) -> io::Result<()> {
    if create {
        #[cfg(unix)]
        let result = {
            use std::os::unix::fs::DirBuilderExt;
            DirBuilder::new().mode(0o700).create(path)
        };
        #[cfg(not(unix))]
        let result = DirBuilder::new().create(path);
        match result {
            Ok(()) => sync_directory(path.parent().ok_or_else(bad_data)?)?,
            Err(e) if e.kind() == ErrorKind::AlreadyExists => (),
            Err(e) => return Err(e),
        }
    }
    if !fs::symlink_metadata(path)?.is_dir() {
        return Err(bad_data());
    }
    Ok(())
}

fn regular(path: &Path) -> io::Result<()> {
    if fs::symlink_metadata(path)?.is_file() {
        Ok(())
    } else {
        Err(bad_data())
    }
}

fn private_file() -> OpenOptions {
    let mut options = OpenOptions::new();
    options.read(true).write(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    options
}

fn stored_key(file: &mut File) -> io::Result<Vec<u8>> {
    let mut prefix = [0; 2];
    file.read_exact(&mut prefix)?;
    let len = usize::from(u16::from_le_bytes(prefix));
    if !(1..=MAX_KEY_BYTES).contains(&len) {
        return Err(bad_data());
    }
    let mut name = vec![0; len];
    file.read_exact(&mut name)?;
    if std::str::from_utf8(&name)
        .map_err(|_| bad_data())?
        .encode_utf16()
        .count()
        > 256
    {
        return Err(bad_data());
    }
    Ok(name)
}

pub struct SaveStore {
    directory: PathBuf,
    #[cfg(test)]
    test_bucket: Option<u128>,
}

impl SaveStore {
    pub fn open(files: &Path) -> io::Result<Self> {
        if !files.is_absolute() || !fs::symlink_metadata(files)?.is_dir() {
            return Err(bad_data());
        }
        let directory = files.canonicalize()?.join(DIRECTORY);
        ensure_directory(&directory, true)?;
        let store = Self {
            directory,
            #[cfg(test)]
            test_bucket: None,
        };
        let _lock = store.lock()?;
        store.clear_journal()?;
        Ok(store)
    }

    fn lock(&self) -> io::Result<File> {
        ensure_directory(&self.directory, false)?;
        let path = self.directory.join(LOCK);
        let file = match private_file().create_new(true).open(&path) {
            Ok(created) => created,
            Err(e) if e.kind() == ErrorKind::AlreadyExists => {
                regular(&path)?;
                private_file().open(path)?
            }
            Err(e) => return Err(e),
        };
        file.lock()?;
        Ok(file)
    }

    fn clear_journal(&self) -> io::Result<()> {
        match fs::remove_file(self.directory.join(JOURNAL)) {
            Ok(()) => sync_directory(&self.directory),
            Err(e) if e.kind() == ErrorKind::NotFound => Ok(()),
            Err(e) => Err(e),
        }
    }

    fn bucket(&self, key: &str) -> io::Result<PathBuf> {
        if key.is_empty() || key.encode_utf16().count() > 256 {
            return Err(bad_data());
        }
        // FNV-1a 128 only selects a directory. The exact stored UTF-8 key proves
        // identity, including when different keys route to the same directory.
        let hash = key
            .bytes()
            .fold(0x6c62272e07bb014262b821756295c58du128, |h, b| {
                (h ^ u128::from(b)).wrapping_mul(0x0000000001000000000000000000013b)
            });
        #[cfg(test)]
        let hash = self.test_bucket.unwrap_or(hash);
        Ok(self.directory.join(format!("k{hash:032x}")))
    }

    // Callers hold the process lock. The single root journal is never present
    // inside a bucket. Search all occupied slots before selecting a new one.
    fn find(&self, key: &str, create: bool) -> io::Result<(PathBuf, Option<File>)> {
        let bucket = self.bucket(key)?;
        ensure_directory(&bucket, create)?;
        let mut next_slot = 0u64;
        for entry in fs::read_dir(&bucket)? {
            let entry = entry?;
            let name = entry.file_name().into_string().map_err(|_| bad_data())?;
            let digits = name.strip_prefix('v').ok_or_else(bad_data)?;
            if digits.len() != 16
                || !digits
                    .bytes()
                    .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
            {
                return Err(bad_data());
            }
            let slot = u64::from_str_radix(digits, 16).map_err(|_| bad_data())?;
            let path = entry.path();
            regular(&path)?;
            let mut file = File::open(&path)?;
            if stored_key(&mut file)? == key.as_bytes() {
                return Ok((path, Some(file)));
            }
            next_slot = next_slot.max(slot.checked_add(1).ok_or_else(bad_data)?);
        }
        Ok((bucket.join(format!("v{next_slot:016x}")), None))
    }

    fn location(&self, key: &str, create: bool) -> io::Result<PathBuf> {
        self.find(key, create).map(|(path, _)| path)
    }

    pub fn read(&self, key: &str) -> io::Result<Option<Vec<u8>>> {
        let _lock = self.lock()?;
        let read = || -> io::Result<Vec<u8>> {
            // Read the value from the same verified handle, already positioned after its key.
            let (_, file) = self.find(key, false)?;
            let file = file.ok_or_else(|| io::Error::from(ErrorKind::NotFound))?;
            // The owner can still delete or replace a damaged value without reading it.
            if file.metadata()?.len() > (2 + key.len() + LIMIT) as u64 {
                return Err(bad_data());
            }
            let mut bytes = Vec::new();
            file.take((LIMIT + 1) as u64).read_to_end(&mut bytes)?;
            if bytes.len() > LIMIT || std::str::from_utf8(&bytes).is_err() {
                return Err(bad_data());
            }
            Ok(bytes)
        };
        match read() {
            Ok(bytes) => Ok(Some(bytes)),
            Err(e) if e.kind() == ErrorKind::NotFound => Ok(None),
            Err(e) => Err(e),
        }
    }

    pub fn write(&self, key: &str, value: &str) -> io::Result<()> {
        if value.len() > LIMIT {
            return Err(bad_data());
        }
        let _lock = self.lock()?;
        let dest = self.location(key, true)?;
        match regular(&dest) {
            Ok(()) => (),
            Err(e) if e.kind() == ErrorKind::NotFound => (),
            Err(e) => return Err(e),
        }
        self.clear_journal()?;
        let next = self.directory.join(JOURNAL);
        let commit = || -> io::Result<()> {
            let mut file = private_file().create_new(true).open(&next)?;
            file.write_all(&(key.len() as u16).to_le_bytes())?;
            file.write_all(key.as_bytes())?;
            file.write_all(value.as_bytes())?;
            file.sync_all()?;
            drop(file);
            fs::rename(&next, &dest)?;
            let owner = dest.parent().ok_or_else(bad_data)?;
            sync_directory(owner)?;
            if owner != self.directory {
                sync_directory(&self.directory)?;
            }
            Ok(())
        };
        let result = commit();
        if result.is_err() {
            let _ = self.clear_journal();
        }
        result
    }

    pub fn remove(&self, key: &str) -> io::Result<()> {
        let _lock = self.lock()?;
        let remove = || -> io::Result<()> {
            let path = self.location(key, false)?;
            regular(&path)?;
            fs::remove_file(&path)?;
            let mut parent = path.parent().ok_or_else(bad_data)?;
            sync_directory(parent)?;
            // Hash collisions share one directory. Remove it only after the final entry.
            while parent != self.directory {
                match fs::remove_dir(parent) {
                    Ok(()) => {
                        parent = parent.parent().ok_or_else(bad_data)?;
                        sync_directory(parent)?;
                    }
                    Err(e) if e.kind() == ErrorKind::DirectoryNotEmpty => break,
                    Err(e) => return Err(e),
                }
            }
            Ok(())
        };
        match remove() {
            Err(e) if e.kind() == ErrorKind::NotFound => Ok(()),
            result => result,
        }
    }
}
