// SPDX-License-Identifier: Apache-2.0
//! Local build worker. The desktop starts it in a fresh, private directory.
//! It never elevates privileges and never accepts a shell command or reads game code.
use std::env;
use std::ffi::OsString;
use std::fs::{self, File, OpenOptions};
use std::io::{self, Read};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

fn require(ok: bool) -> io::Result<()> {
    if ok {
        Ok(())
    } else {
        Err(io::ErrorKind::InvalidInput.into())
    }
}

fn execute(program: OsString, args: impl Iterator<Item = OsString>) -> io::Result<()> {
    let path = Path::new(&program);
    require(path.is_absolute() && path.is_file())?;
    let mut command = Command::new(path);
    command
        .args(args)
        .stdin(Stdio::null())
        .stderr(Stdio::null());
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        command.process_group(0);
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
    }
    let mut child = command.spawn()?;
    let started = Instant::now();
    loop {
        if let Some(status) = child.try_wait()? {
            return require(status.success());
        }
        if started.elapsed() >= Duration::from_secs(1200) {
            #[cfg(unix)]
            let _ = Command::new("/bin/kill")
                .args(["-KILL", "--", &format!("-{}", child.id())])
                .status();
            #[cfg(windows)]
            if let Some(root) = env::var_os("SystemRoot") {
                let _ = Command::new(PathBuf::from(root).join("System32/taskkill.exe"))
                    .args(["/f", "/t", "/pid", &child.id().to_string()])
                    .status();
            }
            let _ = child.kill();
            let _ = child.wait();
            return Err(io::ErrorKind::TimedOut.into());
        }
        std::thread::sleep(Duration::from_millis(35));
    }
}

// No links or special files may escape the private staging tree, including inside an .app.
fn deliver(src: &Path, dst: &Path, depth: u8) -> io::Result<()> {
    require(depth < 32)?;
    let attr = src.symlink_metadata()?;
    require(!attr.is_symlink())?;
    if attr.is_dir() {
        fs::create_dir(dst)?;
        for item in fs::read_dir(src)? {
            let entry = item?;
            deliver(&entry.path(), &dst.join(entry.file_name()), depth + 1)?;
        }
        return Ok(());
    }
    require(attr.is_file())?;
    let mut input = File::open(src)?;
    let mut output = OpenOptions::new().write(true).create_new(true).open(dst)?;
    require(io::copy(&mut input, &mut output)? == attr.len())?;
    output.sync_all()?;
    fs::set_permissions(dst, attr.permissions())?;
    // Verify every byte after delivery with bounded memory even for large app bundles.
    let (mut a, mut b) = (File::open(src)?, File::open(dst)?);
    let (mut left, mut right) = ([0; 32768], [0; 32768]);
    loop {
        let count = a.read(&mut left)?;
        if count == 0 {
            return require(b.read(&mut right)? == 0);
        }
        b.read_exact(&mut right[..count])?;
        require(left[..count] == right[..count])?;
    }
}

fn publish(source: &Path, output: &Path) -> io::Result<()> {
    require(source.is_absolute() && output.is_absolute())?;
    require(
        source
            .canonicalize()?
            .starts_with(env::current_dir()?.canonicalize()?),
    )?;
    if source.extension().is_some_and(|x| x == "app") {
        require(source.is_dir() && source.join("Info.plist").is_file())?;
    } else if source.extension().is_some_and(|x| x == "xcarchive") {
        require(
            source.is_dir()
                && source.join("Info.plist").is_file()
                && source.join("Products/Applications/EgretPlayer.app/Info.plist").is_file(),
        )?;
    } else {
        require(matches!(
            source.extension().and_then(|x| x.to_str()),
            Some("apk" | "aab" | "ipa" | "hap")
        ))?;
        require(source.symlink_metadata()?.is_file())?;
        let mut magic = [0; 4];
        File::open(source)?.read_exact(&mut magic)?;
        require(magic == *b"PK\x03\x04")?;
    }
    deliver(source, output, 0)
}

fn main() -> io::Result<()> {
    let mut args = env::args_os().skip(1);
    let arg = |v: Option<OsString>| v.ok_or(io::ErrorKind::InvalidInput);
    match arg(args.next())?.to_str() {
        Some("exec") => execute(arg(args.next())?, args),
        Some("publish") => {
            let (source, output) = (
                PathBuf::from(arg(args.next())?),
                PathBuf::from(arg(args.next())?),
            );
            require(args.next().is_none())?;
            publish(&source, &output)
        }
        _ => Err(io::ErrorKind::InvalidInput.into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn verifies_bytes_and_never_replaces_an_existing_artifact() {
        let area = env::current_dir()
            .unwrap()
            .join(format!("worker-test-{}", std::process::id()));
        fs::create_dir(&area).unwrap();
        let source = area.join("game.apk");
        let dest = area.join("copy.apk");
        fs::write(&source, b"not an archive").unwrap();
        assert!(publish(&source, &dest).is_err());
        fs::write(&source, b"PK\x03\x04game").unwrap();
        publish(&source, &dest).unwrap();
        fs::write(&source, b"PK\x03\x04changed").unwrap();
        assert!(publish(&source, &dest).is_err());
        assert_eq!(fs::read(&dest).unwrap(), b"PK\x03\x04game");
        assert!(execute("relative".into(), std::iter::empty()).is_err());
        #[cfg(unix)]
        {
            let link = area.join("link.apk");
            std::os::unix::fs::symlink(&source, &link).unwrap();
            assert!(publish(&link, &area.join("linked.apk")).is_err());
        }
        let archive = area.join("Game.xcarchive");
        let app = archive.join("Products/Applications/EgretPlayer.app");
        fs::create_dir_all(&app).unwrap();
        fs::write(archive.join("Info.plist"), b"archive").unwrap();
        let destination = area.join("Copy.xcarchive");
        assert!(publish(&archive, &destination).is_err());
        fs::write(app.join("Info.plist"), b"app").unwrap();
        publish(&archive, &destination).unwrap();
        assert_eq!(
            fs::read(destination.join("Products/Applications/EgretPlayer.app/Info.plist")).unwrap(),
            b"app"
        );
        assert!(publish(&archive, &destination).is_err());
        fs::remove_dir_all(&area).unwrap();
    }
}
