// SPDX-License-Identifier: Apache-2.0
//! Copy an unpublished project into a private, fresh staging directory.
use std::env;
use std::fs;
use std::io;
use std::path::Path;

fn copy_tree(root: &Path, source: &Path, target: &Path) -> io::Result<()> {
    fs::create_dir(target)?;
    for entry in fs::read_dir(source)? {
        let entry = entry?;
        let name = entry.file_name();
        let from = entry.path();
        let relative = from.strip_prefix(root);
        if relative == Ok(Path::new(".wing/backups"))
            || relative == Ok(Path::new(".wing/film"))
            || relative == Ok(Path::new(".wing/scratch"))
            || relative == Ok(Path::new(".wing/studio"))
            || relative == Ok(Path::new(".git"))
            || relative == Ok(Path::new("node_modules"))
        {
            continue;
        }
        let to = target.join(name);
        let kind = entry.file_type()?;
        if kind.is_dir() {
            copy_tree(root, &from, &to)?;
        } else if kind.is_file() {
            fs::copy(from, to)?;
        }
    }
    Ok(())
}

fn duplicate(source: &Path, target: &Path) -> io::Result<()> {
    let invalid = || io::Error::new(io::ErrorKind::InvalidInput, "invalid copy destination");
    if !source.is_absolute() || !target.is_absolute() || target.file_name().is_none() {
        return Err(invalid());
    }
    let root = source.canonicalize()?;
    let parent = target.parent().ok_or_else(invalid)?.canonicalize()?;
    if parent.starts_with(&root) {
        return Err(invalid());
    }
    copy_tree(&root, &root, target)
}

fn main() -> io::Result<()> {
    let args: Vec<_> = env::args_os().skip(1).collect();
    if args.len() != 2 {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "expected source and staging path",
        ));
    }
    duplicate(Path::new(&args[0]), Path::new(&args[1]))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn private_copy_preserves_assets_and_excludes_history() -> io::Result<()> {
        let home = env::temp_dir().join(format!("wing-copy-test-{}", std::process::id()));
        fs::create_dir(&home)?;
        let source = home.join("灯");
        let target = home.join("copy");
        fs::create_dir_all(source.join(".wing/film"))?;
        fs::create_dir_all(source.join("art/backups"))?;
        fs::create_dir_all(source.join(".wing/backups"))?;
        fs::write(source.join("art/cast.png"), [0, 255])?;
        #[cfg(unix)]
        std::os::unix::fs::symlink(&home, source.join("loop"))?;
        assert!(duplicate(&source, &source.join("nested")).is_err());
        duplicate(&source, &target)?;
        assert!(!target.join("loop").exists());
        assert!(!target.join(".wing/film").exists());
        assert!(target.join("art/backups").is_dir());
        assert!(!target.join(".wing/backups").exists());
        fs::write(source.join("art/cast.png"), [1])?;
        assert!(duplicate(&source, &target).is_err());
        assert_eq!(fs::read(target.join("art/cast.png"))?, [0, 255]);
        fs::remove_dir_all(home)
    }
}
