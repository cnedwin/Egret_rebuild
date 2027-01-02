// SPDX-License-Identifier: Apache-2.0
//! Scoped, per-thread diagnostics for synchronous desktop input. No save
//! names, values, paths or key codes. Neither persistence nor order changes.
use std::cell::Cell;
use std::time::Instant;

#[derive(Clone, Copy, Default)]
pub struct Cost {
    pub count: u32,
    pub ms: f64,
    pub max_ms: f64,
}

#[derive(Clone, Copy, Default)]
pub struct Sample {
    pub read: Cost,
    pub write: Cost,
    pub remove: Cost,
    pub lock_ms: f64,
    pub find_ms: f64,
    pub create_ms: f64,
    pub data_ms: f64,
    pub sync_ms: f64,
    pub close_ms: f64,
    pub rename_ms: f64,
    pub checkpoint_ms: f64,
}

thread_local! {
    static CURRENT: Cell<Option<Sample>> = const { Cell::new(None) };
}

/// Run a batch of key events on the host thread. Restore an outer scope
/// even when the caller returns an error or unwinds.
pub fn collect<T>(run: impl FnOnce() -> T) -> (T, Sample) {
    struct Restore(Option<Sample>);
    impl Drop for Restore {
        fn drop(&mut self) {
            CURRENT.set(self.0);
        }
    }
    let _restore = Restore(CURRENT.replace(Some(Sample::default())));
    (run(), CURRENT.get().unwrap_or_default())
}

#[derive(Clone, Copy)]
pub enum Part {
    Read, Write, Remove, Lock, Find, Create, Data, Sync, Close, Rename, Checkpoint,
}

#[must_use]
pub struct Timer(Option<(Instant, Part)>);

pub fn start(part: Part) -> Timer {
    Timer(CURRENT.with(|c| c.get().map(|_| (Instant::now(), part))))
}

impl Drop for Timer {
    fn drop(&mut self) {
        let Some((start, part)) = self.0 else { return };
        let ms = start.elapsed().as_secs_f64() * 1000.0;
        let Some(mut s) = CURRENT.get() else { return };
        let add = |v: &mut Cost| {
            v.count = v.count.saturating_add(1);
            v.ms += ms;
            v.max_ms = v.max_ms.max(ms);
        };
        match part {
            Part::Read => add(&mut s.read),
            Part::Write => add(&mut s.write),
            Part::Remove => add(&mut s.remove),
            Part::Lock => s.lock_ms += ms,
            Part::Find => s.find_ms += ms,
            Part::Create => s.create_ms += ms,
            Part::Data => s.data_ms += ms,
            Part::Sync => s.sync_ms += ms,
            Part::Close => s.close_ms += ms,
            Part::Rename => s.rename_ms += ms,
            Part::Checkpoint => s.checkpoint_ms += ms,
        }
        CURRENT.set(Some(s));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn no_leaks_between_scopes_or_threads() {
        let (_, outer) = collect(|| {
            let _write = start(Part::Write);
            let (_, inner) = collect(|| drop(start(Part::Read)));
            assert_eq!(inner.read.count, 1);
            std::thread::spawn(|| assert!(CURRENT.get().is_none())).join().unwrap();
        });
        assert_eq!((outer.read.count, outer.write.count), (0, 1));
        assert!(CURRENT.get().is_none());
        let (err, empty) = collect(|| Err::<(), _>("failed"));
        assert!(err.is_err());
        assert_eq!(empty.write.count, 0);
        assert!(CURRENT.get().is_none());
    }
}
