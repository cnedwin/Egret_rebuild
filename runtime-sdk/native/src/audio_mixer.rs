// SPDX-License-Identifier: Apache-2.0
use std::sync::{Arc, Mutex, MutexGuard, TryLockError};

const RATE: u64 = 48_000;
/// A place in a clip is counted in parts of a frame this fine beyond the
/// output rate, so a voice at any speed keeps its pitch and one at its own
/// speed is played exactly as it is stored.
const FINE: u64 = 4_096;
/// As many voices as the web player plays at once.
const MAX_VOICES: usize = 32;
/// Sounds a script made itself, held until it gives them back.
const MAX_STORED: usize = 1_024;
const MAX_STORED_BYTES: usize = 48 * 1024 * 1024;
#[cfg(not(feature = "desktop"))]
const MAX_ASSET_BYTES: usize = 16 * 1024 * 1024;
#[cfg(not(feature = "desktop"))]
const MAX_CACHE_BYTES: usize = 24 * 1024 * 1024;
// The desktop host decodes Ogg Vorbis and MP3 into this mixer, so whole
// pieces of music arrive as PCM: 128 MiB holds twelve minutes of 44.1 kHz
// stereo. A PC has the memory; the phone limits above stay as they are.
#[cfg(feature = "desktop")]
const MAX_ASSET_BYTES: usize = 128 * 1024 * 1024;
#[cfg(feature = "desktop")]
const MAX_CACHE_BYTES: usize = 256 * 1024 * 1024;

struct Clip {
    rate: u64,
    channels: usize,
    samples: Vec<i16>,
}

impl Clip {
    fn parse(bytes: &[u8]) -> Option<Self> {
        if bytes.len() < 12
            || bytes.len() > MAX_ASSET_BYTES
            || &bytes[..4] != b"RIFF"
            || &bytes[8..12] != b"WAVE"
        {
            return None;
        }
        let read32 = |i: usize| -> Option<u32> {
            Some(u32::from_le_bytes(bytes.get(i..i + 4)?.try_into().ok()?))
        };
        let read16 = |i: usize| -> Option<u16> {
            Some(u16::from_le_bytes(bytes.get(i..i + 2)?.try_into().ok()?))
        };
        let end = (read32(4)? as usize).checked_add(8)?;
        if end < 12 || end > bytes.len() {
            return None;
        }
        let (mut pos, mut format, mut samples) = (12, None, None);
        while pos < end {
            let tag = bytes.get(pos..pos + 4)?;
            let length = read32(pos + 4)? as usize;
            let first = pos + 8;
            let last = first.checked_add(length)?;
            if last > end {
                return None;
            }
            if tag == b"fmt " {
                if format.is_some() || length < 16 || read16(first)? != 1 {
                    return None;
                }
                let channels = read16(first + 2)? as usize;
                let rate = read32(first + 4)?;
                if !(1..=2).contains(&channels)
                    || !(8_000..=192_000).contains(&rate)
                    || read16(first + 14)? != 16
                    || read16(first + 12)? as usize != channels * 2
                    || read32(first + 8)? != rate * channels as u32 * 2
                {
                    return None;
                }
                format = Some((channels, rate as u64));
            } else if tag == b"data" {
                if samples.is_some() {
                    return None;
                }
                samples = Some(bytes.get(first..last)?);
            }
            pos = last.checked_add(length & 1)?;
            if pos > end {
                return None;
            }
        }
        let (channels, rate) = format?;
        let data = samples?;
        if data.is_empty() || data.len() % (channels * 2) != 0 {
            return None;
        }
        let samples = data
            .chunks_exact(2)
            .map(|v| i16::from_le_bytes([v[0], v[1]]))
            .collect();
        Some(Self {
            rate,
            channels,
            samples,
        })
    }
    fn frames(&self) -> u64 {
        (self.samples.len() / self.channels) as u64
    }
    fn sample(&self, index: u64, channel: usize) -> f32 {
        self.samples[index as usize * self.channels + channel.min(self.channels - 1)] as f32
    }
    fn bytes(&self) -> usize {
        self.samples.len() * 2
    }
}

/// A level that is moved in a straight line, so that a fade makes no steps.
struct Level {
    value: f32,
    target: f32,
    step: f32,
    left: u32,
}
impl Level {
    fn new(value: f32) -> Self {
        Self { value, target: value, step: 0.0, left: 0 }
    }
    fn set(&mut self, value: f32) {
        *self = Self::new(value);
    }
    fn fade(&mut self, value: f32, seconds: f32) {
        let frames = (seconds * RATE as f32).round() as u32;
        if frames == 0 || value == self.value {
            return self.set(value);
        }
        self.target = value;
        self.step = (value - self.value) / frames as f32;
        self.left = frames;
    }
    fn next(&mut self) -> f32 {
        let now = self.value;
        if self.left > 0 {
            self.left -= 1;
            self.value = if self.left == 0 { self.target } else { now + self.step };
        }
        now
    }
}

struct Voice {
    id: u32,
    first: u64,
    count: u64,
    repeat: bool,
    gain: Level,
    pan: f32,
    /// How fast it plays, speed and pitch together.
    speed: f64,
    /// Seconds into the range from which it is first heard.
    start: f64,
    step: u64,
    cursor: u64,
    alive: bool,
    playing: bool,
    /// Made, and waiting for the others that are to begin with it.
    held: bool,
    /// Those that begin together, until the last of them has its clip.
    group: u32,
    clip: Option<Arc<Clip>>,
}
impl Voice {
    fn step(&mut self) {
        if let Some(clip) = self.clip.as_ref() {
            self.step = (clip.rate as f64 * self.speed * FINE as f64).round() as u64;
        }
    }
    /// Seconds into the range it is heard at.
    fn position(&self) -> f64 {
        match self.clip.as_ref() {
            Some(clip) => self.cursor as f64 / (RATE * FINE) as f64 / clip.rate as f64,
            None => self.start,
        }
    }
    fn attach(&mut self, clip: Arc<Clip>) -> bool {
        if self.first >= clip.frames() {
            self.alive = false;
            return false;
        }
        let available = clip.frames() - self.first;
        if self.count == 0 {
            self.count = available;
        }
        if self.count > available {
            self.alive = false;
            return false;
        }
        if self.start > 0.0 {
            let place = (self.start * clip.rate as f64).round() as u64;
            // A loop goes on from its place in the round; what is over is not heard.
            if place >= self.count && !self.repeat {
                self.alive = false;
                return false;
            }
            self.cursor = place % self.count * RATE * FINE;
        }
        self.clip = Some(clip);
        self.step();
        true
    }
    fn next(&mut self) -> (f32, f32) {
        let Some(clip) = self.clip.as_ref() else {
            return (0.0, 0.0);
        };
        let index = self.cursor / (RATE * FINE);
        let next = if index + 1 < self.count {
            index + 1
        } else if self.repeat {
            0
        } else {
            index
        };
        let t = (self.cursor % (RATE * FINE)) as f32 / (RATE * FINE) as f32;
        let sample = |channel| {
            let a = clip.sample(self.first + index, channel);
            a + (clip.sample(self.first + next, channel) - a) * t
        };
        let gain = self.gain.next();
        let left = sample(0) * gain * (1.0 - self.pan.max(0.0));
        let right = sample(1) * gain * (1.0 + self.pan.min(0.0));
        self.cursor += self.step;
        let end = self.count * RATE * FINE;
        if self.cursor >= end {
            if self.repeat {
                self.cursor %= end;
            } else {
                self.alive = false;
            }
        }
        (left, right)
    }
}

/// Stereo-linked soft-knee compressor. It operates on the summed, mastered
/// PCM bus before the existing i16 saturation; no callback allocation or delay.
struct Dynamics {
    threshold:f32,knee:f32,ratio:f32,attack_coeff:f32,release_coeff:f32,reduction:f32,
}
impl Dynamics {
    fn new(threshold:f32,knee:f32,ratio:f32,attack:f32,release:f32)->Option<Self>{
        if !(-100.0..=0.0).contains(&threshold)||!(0.0..=40.0).contains(&knee)||!(1.0..=20.0).contains(&ratio)||
            !(0.0..=1.0).contains(&attack)||!(0.0..=1.0).contains(&release){return None;}
        let coeff=|seconds:f32|if seconds==0.0{0.0}else{(-1.0/(seconds*RATE as f32)).exp()};
        Some(Self{threshold,knee,ratio,attack_coeff:coeff(attack),release_coeff:coeff(release),reduction:0.0})
    }
    fn gain(&mut self,left:f32,right:f32)->f32{
        let level=20.0*(left.abs().max(right.abs())/32768.0).max(1.0e-9).log10();
        let offset=level-self.threshold;
        let target=if offset<=-self.knee*0.5{0.0}else if self.knee>0.0&&offset<self.knee*0.5{
            (1.0/self.ratio-1.0)*(offset+self.knee*0.5).powi(2)/(2.0*self.knee)
        }else{(1.0/self.ratio-1.0)*offset};
        let coeff=if target<self.reduction{self.attack_coeff}else{self.release_coeff};
        self.reduction=target+(self.reduction-target)*coeff;
        10.0f32.powf(self.reduction*0.05)
    }
}

/// Takes a lock that others hold for a moment only, or gives up after some microseconds. An audio callback must not wait
/// for them, and giving up at once would leave a gap in the sound.
fn briefly<T>(lock: &Mutex<T>) -> Option<MutexGuard<'_, T>> {
    for _ in 0..256 {
        match lock.try_lock() {
            Ok(guard) => return Some(guard),
            Err(TryLockError::Poisoned(poisoned)) => return Some(poisoned.into_inner()),
            Err(TryLockError::WouldBlock) => std::hint::spin_loop(),
        }
    }
    None
}

struct State {
    voices: Vec<Voice>,
    groups: u32,
    cache: Vec<(String, Arc<Clip>)>,
    stored: Vec<(String, Arc<Clip>)>,
    next: u32,
    active: bool,
    master: Level,
    dynamics:Option<Dynamics>,
    frames: u64,
    audible: u64,
    left_peak: u32,
    right_peak: u32,
}

#[repr(C)]
#[derive(Default)]
pub struct AudioStats {
    pub frames: u64,
    pub audible: u64,
    pub left_peak: u32,
    pub right_peak: u32,
    pub voices: u32,
    pub ready: u32,
    pub cache_bytes: u32,
}

/// How fast a voice may play, as on the web.
const SPEEDS: std::ops::RangeInclusive<f64> = 0.25..=4.0;
/// A place to start from, in seconds, at most a day.
const MAX_START: f64 = 86_400.0;
struct Request {
    first: u32,
    count: u32,
    repeat: bool,
    gain: f32,
    pan: f32,
    start: f64,
    speed: f64,
    playing: bool,
    held: bool,
}

pub struct Mixer(Mutex<State>);
impl Mixer {
    fn new() -> Self {
        Self(Mutex::new(State {
            voices: Vec::with_capacity(MAX_VOICES),
            groups: 0,
            cache: Vec::new(),
            stored: Vec::new(),
            next: 1,
            active: true,
            master: Level::new(1.0),
            dynamics:None,
            frames: 0,
            audible: 0,
            left_peak: 0,
            right_peak: 0,
        }))
    }
    fn state(&self) -> MutexGuard<'_, State> {
        self.0.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }
    fn reap_dead(voices: &mut Vec<Voice>, reaped: &mut Vec<Arc<Clip>>) {
        for voice in voices.iter_mut() {
            if !voice.alive {
                if let Some(clip) = voice.clip.take() {
                    reaped.push(clip);
                }
            }
        }
        voices.retain(|v| v.alive);
    }
    fn reserve(&self, first: u32, count: u32, repeat: bool, gain: f32, pan: f32) -> u32 {
        self.reserve_voice(Request { first, count, repeat, gain, pan, start: 0.0, speed: 1.0, playing: true, held: false })
    }
    #[cfg(any(test, target_os = "android"))]
    fn reserve_deferred(&self, first: u32, count: u32, repeat: bool, gain: f32, pan: f32) -> u32 {
        self.reserve_voice(Request { first, count, repeat, gain, pan, start: 0.0, speed: 1.0, playing: false, held: false })
    }
    fn reserve_voice(&self, request: Request) -> u32 {
        let Request { first, count, repeat, gain, pan, start, speed, playing, held } = request;
        if !(0.0..=1.0).contains(&gain) || !(-1.0..=1.0).contains(&pan) || !SPEEDS.contains(&speed)
            || !(0.0..=MAX_START).contains(&start)
        {
            return 0;
        }
        let mut reaped = Vec::new();
        let id = {
            let mut state = self.state();
            Self::reap_dead(&mut state.voices, &mut reaped);
            if !state.active || state.voices.len() >= MAX_VOICES || state.next > i32::MAX as u32 {
                0
            } else {
                let id = state.next;
                state.next += 1;
                state.voices.push(Voice {
                    id,
                    first: first.into(),
                    count: count.into(),
                    repeat,
                    gain: Level::new(gain),
                    pan,
                    speed,
                    start,
                    step: 0,
                    cursor: 0,
                    alive: true,
                    playing,
                    held,
                    group: 0,
                    clip: None,
                });
                id
            }
        };
        drop(reaped);
        id
    }
    fn cached(&self, id: u32, path: &str) -> u32 {
        let mut state = self.state();
        let Some(i) = state.voices.iter().position(|v| v.id == id && v.alive) else {
            return 2;
        };
        if let Some(clip) = state.stored.iter().find(|v| v.0 == path).map(|v| v.1.clone()) {
            return if state.voices[i].attach(clip) { 1 } else { 2 };
        }
        let Some(c) = state.cache.iter().position(|v| v.0 == path) else {
            return 0;
        };
        let entry = state.cache.remove(c);
        let result = state.voices[i].attach(entry.1.clone());
        state.cache.push(entry);
        if result {
            1
        } else {
            2
        }
    }
    fn load(&self, id: u32, path: &str, bytes: &[u8]) -> bool {
        let Some(clip) = Clip::parse(bytes).map(Arc::new) else {
            self.stop(id);
            return false;
        };
        let mut reaped = Vec::new();
        let mut evicted = Vec::new();
        let attached = (|| {
            let mut state = self.state();
            Self::reap_dead(&mut state.voices, &mut reaped);
            let Some(i) = state.voices.iter().position(|v| v.id == id) else {
                return false;
            };
            while state.cache.len() >= MAX_VOICES
                || state.cache.iter().map(|v| v.1.bytes()).sum::<usize>() + clip.bytes()
                    > MAX_CACHE_BYTES
            {
                let Some(c) = state
                    .cache
                    .iter()
                    .position(|v| Arc::strong_count(&v.1) == 1)
                else {
                    state.voices[i].alive = false;
                    return false;
                };
                evicted.push(state.cache.remove(c));
            }
            if !state.voices[i].attach(clip.clone()) {
                return false;
            }
            state.cache.push((path.to_owned(), clip.clone()));
            true
        })();
        drop((clip, reaped, evicted));
        attached
    }
    fn alive(&self, id: u32) -> bool {
        self.state()
            .voices
            .iter()
            .any(|v| v.id == id && v.alive)
    }
    fn update_voice(&self, id: u32, f: impl FnOnce(&mut Voice)) -> bool {
        let mut state = self.state();
        let Some(v) = state.voices.iter_mut().find(|v| v.id == id && v.alive) else {
            return false;
        };
        f(v);
        true
    }
    fn stop(&self, id: u32) -> bool {
        let mut released = None;
        let stopped = self.update_voice(id, |v| {
            v.alive = false;
            released = v.clip.take();
        });
        drop(released);
        stopped
    }
    #[cfg(any(test, target_os = "android"))]
    fn start(&self, id: u32) -> bool {
        let mut state = self.state();
        let Some(v) = state.voices.iter_mut().find(|v| v.id == id && v.alive && v.clip.is_some()) else {
            return false;
        };
        v.playing = true;
        true
    }
    fn gain(&self, id: u32, value: f32) -> bool {
        (0.0..=1.0).contains(&value) && self.update_voice(id, |v| v.gain.set(value))
    }
    fn master(&self, value: f32) -> bool {
        if !(0.0..=1.0).contains(&value) {
            return false;
        }
        self.state().master.set(value);
        true
    }
    /// Moves the level of a voice, or of the whole mix for voice 0, in a straight line.
    fn fade(&self, id: u32, value: f32, seconds: f32) -> bool {
        if !(0.0..=1.0).contains(&value) || !(0.0..=60.0).contains(&seconds) {
            return false;
        }
        if id == 0 {
            self.state().master.fade(value, seconds);
            return true;
        }
        self.update_voice(id, |v| v.gain.fade(value, seconds))
    }
    fn speed(&self, id: u32, value: f64) -> bool {
        SPEEDS.contains(&value) && self.update_voice(id, |v| {
            v.speed = value;
            v.step();
        })
    }
    fn pan(&self, id: u32, value: f32) -> bool {
        (-1.0..=1.0).contains(&value) && self.update_voice(id, |v| v.pan = value)
    }
    /// Seconds into the range a voice is heard at, or less than zero for one that has ended.
    fn position(&self, id: u32) -> f64 {
        self.state().voices.iter().find(|v| v.id == id && v.alive).map_or(-1.0, Voice::position)
    }
    /// Lets every voice that was made since be heard, all from the same frame: once the last of them has its clip.
    fn begin(&self) {
        let mut state = self.state();
        let group = state.groups.wrapping_add(1).max(1);
        state.groups = group;
        for voice in state.voices.iter_mut().filter(|voice| voice.held) {
            voice.held = false;
            voice.group = group;
        }
    }
    /// Keeps a sound a script made, under a name no packaged file has.
    fn store(&self, name: &str, bytes: &[u8]) -> bool {
        let Some(clip) = Clip::parse(bytes).map(Arc::new) else {
            return false;
        };
        let mut state = self.state();
        if state.stored.len() >= MAX_STORED || state.stored.iter().any(|v| v.0 == name)
            || state.stored.iter().map(|v| v.1.bytes()).sum::<usize>() + clip.bytes() > MAX_STORED_BYTES
        {
            return false;
        }
        state.stored.push((name.to_owned(), clip));
        true
    }
    /// Lets go of such a sound. A voice that plays it plays on.
    fn forget(&self, name: &str) -> bool {
        let mut state = self.state();
        let Some(i) = state.stored.iter().position(|v| v.0 == name) else {
            return false;
        };
        let clip = state.stored.swap_remove(i);
        drop(state);
        drop(clip);
        true
    }
    fn limiter(&self,threshold:f32,knee:f32,ratio:f32,attack:f32,release:f32)->bool{
        let Some(dynamics)=Dynamics::new(threshold,knee,ratio,attack,release)else{return false;};
        let mut state=self.state();
        if state.voices.iter().any(|voice|voice.alive&&voice.playing){return false;}
        state.dynamics=Some(dynamics);true
    }
    fn clear_limiter(&self)->bool{let mut state=self.state();if state.voices.iter().any(|voice|voice.alive&&voice.playing){return false;}state.dynamics=None;true}
    fn active(&self, value: bool) {
        self.state().active = value;
    }
    /// Retires what an output that ended has played. The sounds of a script stay, for it cannot make them again.
    fn clear(&self) {
        let retired = {
            let mut state = self.state();
            if let Some(dynamics) = state.dynamics.as_mut() {
                dynamics.reduction = 0.0;
            }
            (
                std::mem::take(&mut state.voices),
                std::mem::take(&mut state.cache),
            )
        };
        drop(retired);
    }
    // The realtime callback never waits on filesystem/control work and never allocates.
    // On rare lock contention it outputs silence without advancing voice positions.
    fn render(&self, output: &mut [i16]) {
        output.fill(0);
        let Some(mut state) = briefly(&self.0) else {
            return;
        };
        if !state.active {
            return;
        }
        for i in 0..state.voices.len() {
            let group = state.voices[i].group;
            let waits = |v: &Voice| v.group == group && v.alive && !(v.playing && v.clip.is_some());
            if group != 0 && !state.voices.iter().any(waits) {
                for voice in state.voices.iter_mut().filter(|v| v.group == group) {
                    voice.group = 0;
                }
            }
        }
        let (mut audible, mut lp, mut rp) = (0u64, 0u32, 0u32);
        for frame in output.chunks_exact_mut(2) {
            let (mut l, mut r) = (0.0f32, 0.0f32);
            for v in &mut state.voices {
                if v.alive && v.playing && !v.held && v.group == 0 {
                    let (a, b) = v.next();
                    l += a;
                    r += b;
                }
            }
            let master=state.master.next();
            l*=master;r*=master;
            let gain=state.dynamics.as_mut().map_or(1.0,|dynamics|dynamics.gain(l,r));
            frame[0] = (l*gain).round().clamp(-32768.0, 32767.0) as i16;
            frame[1] = (r*gain).round().clamp(-32768.0, 32767.0) as i16;
            let (a, b) = (
                frame[0].unsigned_abs() as u32,
                frame[1].unsigned_abs() as u32,
            );
            if a != 0 || b != 0 {
                audible += 1;
            }
            lp = lp.max(a);
            rp = rp.max(b);
        }
        state.frames += output.len() as u64 / 2;
        state.audible += audible;
        state.left_peak = lp;
        state.right_peak = rp;
    }
    fn stats(&self) -> AudioStats {
        let state = self.state();
        AudioStats {
            frames: state.frames,
            audible: state.audible,
            left_peak: state.left_peak,
            right_peak: state.right_peak,
            voices: state.voices.iter().filter(|v| v.alive).count() as u32,
            ready: state
                .voices
                .iter()
                .filter(|v| v.alive && v.clip.is_some())
                .count() as u32,
            cache_bytes: state.cache.iter().map(|v| v.1.bytes()).sum::<usize>() as u32,
        }
    }
}

#[repr(u32)]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
enum OutputState {
    Missing = 0,
    Ready = 1,
    Interrupted = 2,
    Terminal = 3,
}

struct Output {
    token: usize,
    mixer: Arc<Mixer>,
    state: OutputState,
}

// Each native renderer receives a non-reusable opaque token as callback user data.
// Registry retirement waits for an in-flight mix to leave the same short lock;
// delayed callbacks cannot dereference the closed host or change a later renderer.
struct OutputRegistry {
    next: usize,
    outputs: Vec<Output>,
}
impl OutputRegistry {
    fn new() -> Self {
        Self {
            next: 1,
            outputs: Vec::new(),
        }
    }
    fn register(&mut self, mixer: Arc<Mixer>) -> usize {
        if self.outputs.len() >= 16 {
            return 0;
        }
        let token = self.next;
        let Some(next) = token.checked_add(1) else {
            return 0;
        };
        self.next = next;
        self.outputs.push(Output {
            token,
            mixer,
            state: OutputState::Ready,
        });
        token
    }
    fn state(&self, token: usize) -> OutputState {
        self.outputs
            .iter()
            .find(|output| output.token == token)
            .map_or(OutputState::Missing, |output| output.state)
    }
    fn notify(&mut self, token: usize, state: OutputState) {
        if state == OutputState::Missing {
            return;
        }
        if let Some(output) = self.outputs.iter_mut().find(|output| output.token == token) {
            // A STOP or renderer error is terminal: a later RESUME belongs to
            // that retired output and cannot reactivate its voices.
            if output.state != OutputState::Terminal {
                output.state = state;
            }
        }
    }
    fn retire(&mut self, token: usize) -> Vec<Output> {
        let mut retired = Vec::new();
        let mut i = 0;
        while i < self.outputs.len() {
            if self.outputs[i].token == token {
                retired.push(self.outputs.remove(i));
            } else {
                i += 1;
            }
        }
        retired
    }
    fn render(&self, token: usize, data: &mut [i16]) {
        if let Some(output) = self
            .outputs
            .iter()
            .find(|output| output.token == token && output.state == OutputState::Ready)
        {
            output.mixer.render(data);
        } else {
            data.fill(0);
        }
    }
}

#[cfg(any(target_env = "ohos", target_os = "android", feature = "desktop"))]
mod ffi {
    use super::*;
    use std::{slice, sync::OnceLock};

    fn outputs() -> &'static Mutex<OutputRegistry> {
        static REGISTRY: OnceLock<Mutex<OutputRegistry>> = OnceLock::new();
        REGISTRY.get_or_init(|| Mutex::new(OutputRegistry::new()))
    }
    fn lock_outputs() -> MutexGuard<'static, OutputRegistry> {
        outputs()
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }
    #[unsafe(no_mangle)]
    pub extern "C" fn egret_audio_create() -> *mut Mixer {
        crate::ffi_guard(std::ptr::null_mut(), || {
            Arc::into_raw(Arc::new(Mixer::new())).cast_mut()
        })
    }
    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn egret_audio_destroy(m: *mut Mixer) {
        crate::ffi_guard((), || {
            if !m.is_null() {
                drop(unsafe { Arc::from_raw(m) });
            }
        });
    }
    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn egret_audio_reserve(
        m: *const Mixer,
        first: u32,
        count: u32,
        repeat: bool,
        gain: f32,
        pan: f32,
    ) -> u32 {
        crate::ffi_guard(0, || {
            unsafe { m.as_ref() }.map_or(0, |m| m.reserve(first, count, repeat, gain, pan))
        })
    }
    // Android commits a prepared voice only after checking its project-session identity.
    #[cfg(target_os = "android")]
    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn egret_audio_reserve_deferred(
        m: *const Mixer, first: u32, count: u32, repeat: bool, gain: f32, pan: f32,
    ) -> u32 {
        crate::ffi_guard(0, || {
            unsafe { m.as_ref() }.map_or(0, |m| m.reserve_deferred(first, count, repeat, gain, pan))
        })
    }
    #[cfg(target_os = "android")]
    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn egret_audio_start(m: *const Mixer, id: u32) -> bool {
        crate::ffi_guard(false, || unsafe { m.as_ref() }.is_some_and(|m| m.start(id)))
    }
    unsafe fn path<'a>(p: *const u8, n: usize) -> Option<&'a str> {
        if p.is_null() || n == 0 || n > 128 {
            return None;
        }
        std::str::from_utf8(unsafe { slice::from_raw_parts(p, n) }).ok()
    }
    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn egret_audio_cached(
        m: *const Mixer,
        id: u32,
        p: *const u8,
        n: usize,
    ) -> u32 {
        crate::ffi_guard(2, || match (unsafe { m.as_ref() }, unsafe { path(p, n) }) {
            (Some(m), Some(p)) => m.cached(id, p),
            _ => 2,
        })
    }
    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn egret_audio_load(
        m: *const Mixer,
        id: u32,
        p: *const u8,
        n: usize,
        data: *const u8,
        len: usize,
    ) -> bool {
        crate::ffi_guard(false, || {
            if data.is_null() || len == 0 || len > MAX_ASSET_BYTES {
                return false;
            }
            match (unsafe { m.as_ref() }, unsafe { path(p, n) }) {
                (Some(m), Some(p)) => m.load(id, p, unsafe { slice::from_raw_parts(data, len) }),
                _ => false,
            }
        })
    }
    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn egret_audio_alive(m: *const Mixer, id: u32) -> bool {
        crate::ffi_guard(false, || unsafe { m.as_ref() }.is_some_and(|m| m.alive(id)))
    }
    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn egret_audio_stop(m: *const Mixer, id: u32) -> bool {
        crate::ffi_guard(false, || unsafe { m.as_ref() }.is_some_and(|m| m.stop(id)))
    }
    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn egret_audio_gain(m: *const Mixer, id: u32, value: f32) -> bool {
        crate::ffi_guard(false, || {
            unsafe { m.as_ref() }.is_some_and(|m| m.gain(id, value))
        })
    }
    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn egret_audio_master(m: *const Mixer, value: f32) -> bool {
        crate::ffi_guard(false, || unsafe { m.as_ref() }.is_some_and(|m| m.master(value)))
    }
    /// Version 1: a voice with a speed and a place to start from, levels that move in a line, a speed and a pan that
    /// change while it plays, its place, and sounds a script made itself.
    #[unsafe(no_mangle)]
    pub extern "C" fn egret_audio_voice_version() -> u32 {
        1
    }
    /// Makes a voice that is heard once `egret_audio_begin` is called and its clip is there. `ready` is false for one
    /// that also waits for `egret_audio_start`.
    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn egret_audio_voice(
        m: *const Mixer, first: u32, count: u32, start: f64, repeat: bool, gain: f32, pan: f32, speed: f64, ready: bool,
    ) -> u32 {
        crate::ffi_guard(0, || {
            unsafe { m.as_ref() }.map_or(0, |m| {
                m.reserve_voice(Request { first, count, repeat, gain, pan, start, speed, playing: ready, held: true })
            })
        })
    }
    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn egret_audio_begin(m: *const Mixer) -> bool {
        crate::ffi_guard(false, || unsafe { m.as_ref() }.map(Mixer::begin).is_some())
    }
    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn egret_audio_fade(m: *const Mixer, id: u32, value: f32, seconds: f32) -> bool {
        crate::ffi_guard(false, || unsafe { m.as_ref() }.is_some_and(|m| m.fade(id, value, seconds)))
    }
    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn egret_audio_speed(m: *const Mixer, id: u32, value: f64) -> bool {
        crate::ffi_guard(false, || unsafe { m.as_ref() }.is_some_and(|m| m.speed(id, value)))
    }
    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn egret_audio_pan(m: *const Mixer, id: u32, value: f32) -> bool {
        crate::ffi_guard(false, || unsafe { m.as_ref() }.is_some_and(|m| m.pan(id, value)))
    }
    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn egret_audio_position(m: *const Mixer, id: u32) -> f64 {
        crate::ffi_guard(-1.0, || unsafe { m.as_ref() }.map_or(-1.0, |m| m.position(id)))
    }
    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn egret_audio_store(
        m: *const Mixer, name: *const u8, n: usize, data: *const u8, len: usize,
    ) -> bool {
        crate::ffi_guard(false, || {
            if data.is_null() || len == 0 || len > MAX_ASSET_BYTES {
                return false;
            }
            match (unsafe { m.as_ref() }, unsafe { path(name, n) }) {
                (Some(m), Some(name)) => m.store(name, unsafe { slice::from_raw_parts(data, len) }),
                _ => false,
            }
        })
    }
    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn egret_audio_forget(m: *const Mixer, name: *const u8, n: usize) -> bool {
        crate::ffi_guard(false, || match (unsafe { m.as_ref() }, unsafe { path(name, n) }) {
            (Some(m), Some(name)) => m.forget(name),
            _ => false,
        })
    }
    #[unsafe(no_mangle)]
    pub extern "C" fn egret_audio_limiter_version()->u32{1}
    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn egret_audio_configure_limiter(m:*const Mixer,enabled:bool,threshold:f32,knee:f32,ratio:f32,attack:f32,release:f32)->bool{
        crate::ffi_guard(false, || {
            unsafe{m.as_ref()}.is_some_and(|m|if enabled{m.limiter(threshold,knee,ratio,attack,release)}else{m.clear_limiter()})
        })
    }
    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn egret_audio_active(m: *const Mixer, value: bool) {
        crate::ffi_guard((), || {
            if let Some(m) = unsafe { m.as_ref() } {
                m.active(value);
            }
        });
    }
    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn egret_audio_clear(m: *const Mixer) {
        crate::ffi_guard((), || {
            if let Some(m) = unsafe { m.as_ref() } {
                m.clear();
            }
        });
    }
    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn egret_audio_output_open(m: *const Mixer) -> usize {
        crate::ffi_guard(0, || {
            if m.is_null() {
                return 0;
            }
            // The supplied handle owns an Arc previously returned by egret_audio_create.
            unsafe {
                Arc::increment_strong_count(m);
            }
            let mixer = unsafe { Arc::from_raw(m) };
            let token = lock_outputs().register(mixer);
            token
        })
    }
    #[unsafe(no_mangle)]
    pub extern "C" fn egret_audio_output_state(token: usize) -> u32 {
        crate::ffi_guard(0, || lock_outputs().state(token) as u32)
    }
    #[unsafe(no_mangle)]
    pub extern "C" fn egret_audio_output_notify(token: usize, state: u32) {
        crate::ffi_guard((), || {
            let state = match state {
                1 => OutputState::Ready,
                2 => OutputState::Interrupted,
                3 => OutputState::Terminal,
                _ => return,
            };
            lock_outputs().notify(token, state);
        });
    }
    #[unsafe(no_mangle)]
    pub extern "C" fn egret_audio_output_retire(token: usize) {
        crate::ffi_guard((), || {
            let retired = lock_outputs().retire(token);
            drop(retired);
        });
    }
    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn egret_audio_output_render(
        token: usize,
        data: *mut i16,
        values: usize,
    ) {
        crate::ffi_guard((), || {
            if data.is_null() || values == 0 || values > 262144 {
                return;
            }
            let output = unsafe { slice::from_raw_parts_mut(data, values) };
            // Never wait for output retirement, another callback, or host control.
            match briefly(outputs()) {
                Some(registry) => registry.render(token, output),
                None => output.fill(0),
            }
        });
    }
    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn egret_audio_stats(m: *const Mixer, out: *mut AudioStats) {
        crate::ffi_guard((), || {
            if let (Some(m), Some(out)) = (unsafe { m.as_ref() }, unsafe { out.as_mut() }) {
                *out = m.stats();
            }
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stereo_dynamics_preserves_default_pcm_and_applies_the_requested_curve() {
        assert!(Dynamics::new(f32::NAN,18.0,4.2,0.008,0.22).is_none());
        let plain=Mixer::new();let limited=Mixer::new();
        assert!(limited.limiter(-12.0,18.0,4.2,0.008,0.22));
        for m in [&plain,&limited]{
            for name in ["a","b"]{let id=m.reserve(0,0,true,1.0,0.0);assert!(m.load(id,name,&wav(&[20000],1,48000)));}
        }
        assert!(!limited.limiter(-8.0,4.0,2.0,0.0,0.0),"cannot silently change a live mix");
        let mut raw=vec![0i16;9600];let mut compressed=vec![0i16;9600];plain.render(&mut raw);limited.render(&mut compressed);
        assert!(raw.iter().all(|sample|*sample==32767));
        assert!(compressed.chunks_exact(2).all(|stereo|stereo[0]==stereo[1]));
        assert!((9000..17000).contains(compressed.last().unwrap()));
        let mut curve=Dynamics::new(-12.0,18.0,4.2,0.0,0.22).unwrap();
        let loud=curve.gain(40000.0,40000.0);let released=curve.gain(1000.0,1000.0);
        assert!(loud<0.5&&released>loud&&released<0.5);
        for _ in 0..48000{curve.gain(0.0,0.0);}
        assert!(curve.gain(1000.0,1000.0)>0.98);
    }

    #[test]
    fn terminal_output_cannot_be_resumed_or_poison_replacement() {
        let mut registry = OutputRegistry::new();
        let mixer = Arc::new(Mixer::new());
        let voice = mixer.reserve(0, 0, true, 1.0, 0.0);
        assert!(mixer.load(voice, "first", &wav(&[1000, 2000], 1, 48000)));
        let old = registry.register(mixer.clone());
        let mut output = [0; 2];
        registry.render(old, &mut output);
        assert_eq!(output, [1000, 1000]);
        registry.notify(old, OutputState::Interrupted);
        registry.render(old, &mut output);
        assert_eq!(output, [0, 0]);
        registry.notify(old, OutputState::Ready);
        registry.render(old, &mut output);
        assert_eq!(output, [2000, 2000]);
        registry.notify(old, OutputState::Terminal);
        registry.notify(old, OutputState::Ready);
        assert_eq!(registry.state(old), OutputState::Terminal);
        registry.render(old, &mut output);
        assert_eq!(output, [0, 0]);
        registry.retire(old);
        mixer.clear();
        assert!(!mixer.alive(voice));
        let next_voice = mixer.reserve(0, 0, true, 1.0, 0.0);
        assert!(mixer.load(next_voice, "next", &wav(&[3000, 4000], 1, 48000)));
        let next = registry.register(mixer.clone());
        assert_ne!(old, next);
        registry.notify(old, OutputState::Terminal);
        registry.notify(old, OutputState::Interrupted);
        registry.render(old, &mut output);
        assert_eq!(output, [0, 0]);
        assert_eq!(registry.state(old), OutputState::Missing);
        assert_eq!(registry.state(next), OutputState::Ready);
        registry.render(next, &mut output);
        assert_eq!(output, [3000, 3000]);
        assert!(mixer.alive(next_voice));
    }

    #[test]
    fn prepared_voice_waits_for_start_and_can_be_cancelled() {
        let mixer = Mixer::new();
        let id = mixer.reserve_deferred(0, 0, false, 0.5, 0.0);
        assert_ne!(id, 0);
        assert!(!mixer.start(id));
        assert!(mixer.load(id, "queued", &wav(&[1000, 2000], 1, 48000)));
        let mut output = [1; 4];
        mixer.render(&mut output);
        assert_eq!(output, [0; 4]);
        assert!(mixer.alive(id));
        assert!(mixer.gain(id, 1.0));
        assert!(mixer.start(id));
        mixer.render(&mut output);
        assert_eq!(output, [1000, 1000, 2000, 2000]);
        assert!(!mixer.alive(id));
        let cancelled = mixer.reserve_deferred(0, 0, true, 1.0, 0.0);
        assert_eq!(mixer.cached(cancelled, "queued"), 1);
        assert!(mixer.stop(cancelled));
        assert!(!mixer.start(cancelled));
        mixer.render(&mut output);
        assert_eq!(output, [0; 4]);
    }
    fn wav(samples: &[i16], channels: u16, rate: u32) -> Vec<u8> {
        let size = (samples.len() * 2) as u32;
        let mut data = b"RIFF".to_vec();
        data.extend((36 + size).to_le_bytes());
        data.extend(b"WAVEfmt ");
        data.extend(16u32.to_le_bytes());
        data.extend(1u16.to_le_bytes());
        data.extend(channels.to_le_bytes());
        data.extend(rate.to_le_bytes());
        data.extend((rate * channels as u32 * 2).to_le_bytes());
        data.extend((channels * 2).to_le_bytes());
        data.extend(16u16.to_le_bytes());
        data.extend(b"data");
        data.extend(size.to_le_bytes());
        for sample in samples {
            data.extend(sample.to_le_bytes());
        }
        data
    }

    #[test]
    fn exact_range_pan_loop_and_master() {
        let mixer = Mixer::new();
        let id = mixer.reserve(1, 2, true, 0.5, -1.0);
        assert_ne!(id, 0);
        assert!(mixer.load(id, "a", &wav(&[1000, 2000, 3000, 4000], 1, 48000)));
        assert!(mixer.master(0.5));
        let mut output = [0i16; 8];
        mixer.render(&mut output);
        assert_eq!(output, [500, 0, 750, 0, 500, 0, 750, 0]);
        let stats = mixer.stats();
        assert_eq!(
            (
                stats.frames,
                stats.audible,
                stats.left_peak,
                stats.right_peak
            ),
            (4, 4, 750, 0)
        );
        assert!(mixer.alive(id));
        mixer.active(false);
        mixer.render(&mut output);
        assert_eq!(output, [0; 8]);
        mixer.active(true);
        assert!(mixer.gain(id, 1.0));
        mixer.render(&mut output);
        assert_eq!(&output[..4], &[1000, 0, 1500, 0]);
        assert!(mixer.stop(id));
        assert!(!mixer.alive(id));
    }

    #[test]
    fn invalid_range_and_one_shot_resampling() {
        let mixer = Mixer::new();
        let data = wav(&[100, 200, 300], 1, 24000);
        let bad = mixer.reserve(3, 0, false, 1.0, 0.0);
        assert!(!mixer.load(bad, "a", &data));
        assert!(!mixer.alive(bad));
        let id = mixer.reserve(1, 2, false, 1.0, 0.0);
        assert!(mixer.load(id, "a", &data));
        let mut output = [0; 10];
        mixer.render(&mut output);
        assert_eq!(output, [200, 200, 250, 250, 300, 300, 300, 300, 0, 0]);
        assert!(!mixer.alive(id));
    }

    #[test]
    fn queued_voice_cancellation_and_budget() {
        let mixer = Mixer::new();
        let ids: Vec<_> = (0..MAX_VOICES)
            .map(|_| mixer.reserve(0, 0, false, 1.0, 0.0))
            .collect();
        assert!(ids.iter().all(|id| *id != 0));
        assert_eq!(mixer.reserve(0, 0, false, 1.0, 0.0), 0);
        assert!(mixer.stop(ids[0]));
        let next = mixer.reserve(0, 0, false, 1.0, 0.0);
        assert!(next > ids[MAX_VOICES - 1]);
        assert!(!mixer.load(ids[0], "late", &wav(&[100], 1, 48000)));
        assert!(mixer.load(next, "a", &wav(&[100], 1, 48000)));
        assert_eq!(mixer.cached(ids[1], "a"), 1);
        let stats = mixer.stats();
        assert_eq!((stats.ready, stats.cache_bytes), (2, 2));
        mixer.active(false);
        assert_eq!(mixer.reserve(0, 0, false, 1.0, 0.0), 0);
        let mut malformed = wav(&[100], 1, 48000);
        malformed[34] = 8;
        assert!(Clip::parse(&malformed).is_none());
        mixer.clear();
        assert_eq!((mixer.stats().voices, mixer.stats().cache_bytes), (0, 0));
    }

    /// A voice of the newer kind on a clip that is there: heard from the next `begin` on.
    fn voice(mixer: &Mixer, name: &str, start: f64, repeat: bool, speed: f64) -> u32 {
        let id = mixer.reserve_voice(Request {
            first: 0, count: 0, repeat, gain: 1.0, pan: 0.0, start, speed, playing: true, held: true,
        });
        assert_eq!(mixer.cached(id, name), 1);
        id
    }
    fn left(mixer: &Mixer, frames: usize) -> Vec<i16> {
        let mut output = vec![0; frames * 2];
        mixer.render(&mut output);
        output.chunks_exact(2).map(|frame| frame[0]).collect()
    }

    #[test]
    fn a_voice_plays_at_a_speed_and_changes_it_while_it_plays() {
        let mixer = Mixer::new();
        let ramp: Vec<i16> = (0..100).map(|n| n * 100).collect();
        assert!(mixer.store("pcm:1", &wav(&ramp, 1, 48000)));
        let fast = voice(&mixer, "pcm:1", 0.0, false, 2.0);
        mixer.begin();
        assert_eq!(left(&mixer, 4), [0, 200, 400, 600]);
        assert!(mixer.speed(fast, 0.5));
        assert_eq!(left(&mixer, 4), [800, 850, 900, 950]);
        assert!((mixer.position(fast) - 10.0 / 48000.0).abs() < 1e-9);
        // An octave down lasts twice as long: 90 frames are left.
        assert_eq!(left(&mixer, 180).last(), Some(&9900));
        assert!(!mixer.alive(fast));
        assert_eq!(mixer.position(fast), -1.0);
        for speed in [0.2, 4.1, f64::NAN] {
            assert!(!mixer.speed(fast, speed));
            let refused = Request { first: 0, count: 0, repeat: false, gain: 1.0, pan: 0.0, start: 0.0, speed, playing: true,
                held: true };
            assert_eq!(mixer.reserve_voice(refused), 0);
        }
    }

    #[test]
    fn a_loop_goes_on_from_its_place_round_all_of_it() {
        let mixer = Mixer::new();
        assert!(mixer.store("pcm:1", &wav(&[1000, 2000, 3000, 4000], 1, 48000)));
        voice(&mixer, "pcm:1", 2.0 / 48000.0, true, 1.0);
        mixer.begin();
        assert_eq!(left(&mixer, 7), [3000, 4000, 1000, 2000, 3000, 4000, 1000]);
        // A whole round further on is the same place; what is over is not heard. The sound outlives its voices.
        mixer.clear();
        voice(&mixer, "pcm:1", 6.0 / 48000.0, true, 1.0);
        mixer.begin();
        assert_eq!(left(&mixer, 2), [3000, 4000]);
        let over = mixer.reserve_voice(Request {
            first: 0, count: 0, repeat: false, gain: 1.0, pan: 0.0, start: 4.0 / 48000.0, speed: 1.0, playing: true, held: true,
        });
        assert_eq!(mixer.cached(over, "pcm:1"), 2);
        assert!(!mixer.alive(over));
    }

    #[test]
    fn voices_made_together_begin_on_the_same_frame() {
        let mixer = Mixer::new();
        assert!(mixer.store("pcm:1", &wav(&[1000, 2000, 3000], 1, 48000)));
        let first = voice(&mixer, "pcm:1", 0.0, false, 1.0);
        assert_eq!(left(&mixer, 2), [0, 0]);
        let second = voice(&mixer, "pcm:1", 0.0, false, 1.0);
        mixer.begin();
        assert_eq!(left(&mixer, 3), [2000, 4000, 6000]);
        assert!(!mixer.alive(first) && !mixer.alive(second));
        // One whose clip is still read holds the others back, and one that is given up does not.
        let made = |mixer: &Mixer| mixer.reserve_voice(Request {
            first: 0, count: 0, repeat: false, gain: 1.0, pan: 0.0, start: 0.0, speed: 1.0, playing: true, held: true,
        });
        let (ready, late) = (voice(&mixer, "pcm:1", 0.0, false, 1.0), made(&mixer));
        mixer.begin();
        let alone = voice(&mixer, "pcm:1", 2.0 / 48000.0, false, 1.0);
        mixer.begin();
        assert_eq!(left(&mixer, 2), [3000, 0]);
        assert!(!mixer.alive(alone) && mixer.alive(ready));
        assert_eq!(mixer.position(ready), 0.0);
        assert!(mixer.load(late, "a file", &wav(&[100, 200, 300], 1, 48000)));
        assert_eq!(left(&mixer, 3), [1100, 2200, 3300]);
        voice(&mixer, "pcm:1", 0.0, false, 1.0);
        let never = made(&mixer);
        mixer.begin();
        assert_eq!(left(&mixer, 1), [0]);
        assert!(mixer.stop(never));
        assert_eq!(left(&mixer, 1), [1000]);
    }

    #[test]
    fn levels_move_in_a_line_and_a_voice_moves_between_the_sides() {
        let mixer = Mixer::new();
        assert!(mixer.store("pcm:1", &wav(&[8000], 1, 48000)));
        let id = voice(&mixer, "pcm:1", 0.0, true, 1.0);
        mixer.begin();
        assert!(mixer.fade(id, 0.0, 4.0 / 48000.0));
        assert_eq!(left(&mixer, 6), [8000, 6000, 4000, 2000, 0, 0]);
        // A fade that is broken off goes on from where it is.
        assert!(mixer.fade(id, 1.0, 4.0 / 48000.0));
        assert_eq!(left(&mixer, 2), [0, 2000]);
        assert!(mixer.fade(id, 0.0, 2.0 / 48000.0));
        assert_eq!(left(&mixer, 3), [4000, 2000, 0]);
        assert!(mixer.gain(id, 1.0));
        // Voice 0 is the whole mix.
        assert!(mixer.fade(0, 0.5, 2.0 / 48000.0));
        assert_eq!(left(&mixer, 3), [8000, 6000, 4000]);
        assert!(mixer.pan(id, 1.0));
        let mut output = [1; 2];
        mixer.render(&mut output);
        assert_eq!(output, [0, 4000]);
        assert!(!mixer.pan(id, 1.5) && !mixer.fade(id, 2.0, 0.0) && !mixer.fade(id, 1.0, -1.0));
    }

    #[test]
    fn sounds_of_a_script_are_held_until_given_back() {
        let mixer = Mixer::new();
        let clip = wav(&[1000, 2000], 1, 48000);
        assert!(mixer.store("pcm:1", &clip));
        assert!(!mixer.store("pcm:1", &clip) && !mixer.store("pcm:2", b"RIFF"));
        let id = voice(&mixer, "pcm:1", 0.0, true, 1.0);
        mixer.begin();
        assert!(mixer.forget("pcm:1") && !mixer.forget("pcm:1"));
        assert_eq!(left(&mixer, 2), [1000, 2000]);
        let late = mixer.reserve(0, 0, false, 1.0, 0.0);
        assert_eq!(mixer.cached(late, "pcm:1"), 0);
        assert!(mixer.stop(id));
        let large = wav(&vec![0; 1 << 22], 1, 48000);
        let held = (0..MAX_STORED).take_while(|n| mixer.store(&format!("pcm:{n}"), &large)).count();
        assert_eq!(held, MAX_STORED_BYTES / (1 << 23));
        assert!(!mixer.store("pcm:more", &large));
        assert!(mixer.forget("pcm:0") && mixer.store("pcm:more", &large));
    }

    #[test]
    fn poisoned_mixer_mutex_recovers_for_control_and_realtime_render() {
        let mixer = Arc::new(Mixer::new());
        let id = mixer.reserve(0, 0, true, 1.0, 0.0);
        assert!(mixer.load(id, "tone", &wav(&[1200, -1200], 1, 48000)));
        let poisoner = mixer.clone();
        let _ = std::panic::catch_unwind(std::panic::AssertUnwindSafe(move || {
            let _guard = poisoner.0.lock().unwrap();
            panic!("simulated thread panic while holding mixer lock");
        }));
        assert!(mixer.0.is_poisoned());
        assert!(mixer.alive(id));
        let mut output = [0i16; 4];
        mixer.render(&mut output);
        assert_eq!(output, [1200, 1200, -1200, -1200]);
        assert!(mixer.stop(id));
        mixer.clear();
        assert_eq!(mixer.stats().voices, 0);
    }
}
