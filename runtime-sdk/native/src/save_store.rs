// SPDX-License-Identifier: Apache-2.0
//! App-private UTF-8 saves. All writes are synchronous and replace the last
//! committed value atomically. One filesystem lock protects the crash journal
//! across independent sessions and processes in the same app container.
use std::fs::{self, DirBuilder, File, OpenOptions};
use std::io::{self, ErrorKind, Read, Write};
use std::path::{Path, PathBuf};

const LIMIT: usize = 1024 * 1024;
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

pub struct SaveStore {
    directory: PathBuf,
}

impl SaveStore {
    pub fn open(files: &Path) -> io::Result<Self> {
        if !files.is_absolute() || !fs::symlink_metadata(files)?.is_dir() {
            return Err(bad_data());
        }
        let directory = files.canonicalize()?.join(DIRECTORY);
        ensure_directory(&directory, true)?;
        let store = Self { directory };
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

    fn location(&self, key: &str, create: bool) -> io::Result<PathBuf> {
        ensure_directory(&self.directory, false)?;
        if key.is_empty() || key.encode_utf16().count() > 256 {
            return Err(bad_data());
        }
        // Injective UTF-8 encoding avoids collisions and keeps path separators,
        // NUL, Unicode normalization and reserved filesystem names out of paths.
        // Each component stays below vendor filesystem filename limits.
        let mut path = self.directory.clone();
        let mut parts = key.as_bytes().chunks(64).peekable();
        while let Some(bytes) = parts.next() {
            use std::fmt::Write as _;
            let mut name = String::with_capacity(1 + bytes.len() * 2);
            name.push(if parts.peek().is_some() { 'd' } else { 'v' });
            for byte in bytes {
                write!(name, "{byte:02x}").expect("writing to a String");
            }
            path.push(name);
            if parts.peek().is_some() {
                ensure_directory(&path, create)?;
            }
        }
        Ok(path)
    }

    pub fn read(&self, key: &str) -> io::Result<Option<Vec<u8>>> {
        let read = || -> io::Result<Vec<u8>> {
            let path = self.location(key, false)?;
            regular(&path)?;
            let mut bytes = Vec::new();
            let file = File::open(path)?;
            if file.metadata()?.len() > LIMIT as u64 {
                return Err(bad_data());
            }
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
            // Long keys can share prefix directories. Remove only empty owners.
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
