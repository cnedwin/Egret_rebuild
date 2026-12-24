// SPDX-License-Identifier: Apache-2.0
//! Sound for the desktop host. The mixer is the one `runtime-sdk/native`
//! gives the Android and HarmonyOS players: 32 voices, ranges of 16-bit PCM
//! clips resampled to 48 kHz, speed, gain, pan, a master level and an optional
//! limiter, for packaged files and for sounds the game makes itself. Two
//! worker threads read packaged clips and turn Ogg Vorbis and MP3 into PCM, one
//! of them only the long ones, so a long piece of music never holds an effect
//! back, and music and effects share the mixer and its limiter. The system's
//! output device plays the mix. An offscreen run loads clips on the spot and
//! can write the mix to a WAV file, one frame interval at a time, so the same
//! inputs give the same bytes.
use std::collections::HashSet;
use std::ffi::c_void;
use std::path::{Path, PathBuf};
use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::Arc;
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

/// The mixer's output rate.
pub const RATE: u32 = 48_000;
/// An offscreen capture keeps at most twenty minutes of the mix.
const CAPTURE_FRAMES: usize = 20 * 60 * RATE as usize;
/// `egret_audio_output_render` takes at most this many values at a time.
const RENDER_VALUES: usize = 131_072;
/// An Ogg Vorbis or MP3 file of more bytes takes long enough to decode that an
/// effect behind it would be heard late.
const LONG_BYTES: u64 = 256 * 1024;

#[repr(C)]
#[derive(Default, Clone, Copy)]
struct Stats {
    frames: u64,
    audible: u64,
    left_peak: u32,
    right_peak: u32,
    voices: u32,
    ready: u32,
    cache_bytes: u32,
}

unsafe extern "C" {
    fn egret_audio_create() -> *mut c_void;
    fn egret_audio_destroy(mixer: *mut c_void);
    fn egret_audio_reserve(mixer: *const c_void, first: u32, count: u32, repeat: bool, gain: f32, pan: f32) -> u32;
    fn egret_audio_cached(mixer: *const c_void, id: u32, path: *const u8, length: usize) -> u32;
    fn egret_audio_load(mixer: *const c_void, id: u32, path: *const u8, length: usize, data: *const u8, bytes: usize) -> bool;
    fn egret_audio_alive(mixer: *const c_void, id: u32) -> bool;
    fn egret_audio_stop(mixer: *const c_void, id: u32) -> bool;
    fn egret_audio_gain(mixer: *const c_void, id: u32, value: f32) -> bool;
    fn egret_audio_master(mixer: *const c_void, value: f32) -> bool;
    fn egret_audio_voice(mixer: *const c_void, first: u32, count: u32, start: f64, repeat: bool, gain: f32, pan: f32,
        speed: f64, ready: bool) -> u32;
    fn egret_audio_begin(mixer: *const c_void) -> bool;
    fn egret_audio_fade(mixer: *const c_void, id: u32, value: f32, seconds: f32) -> bool;
    fn egret_audio_speed(mixer: *const c_void, id: u32, value: f64) -> bool;
    fn egret_audio_pan(mixer: *const c_void, id: u32, value: f32) -> bool;
    fn egret_audio_position(mixer: *const c_void, id: u32) -> f64;
    fn egret_audio_store(mixer: *const c_void, name: *const u8, length: usize, data: *const u8, bytes: usize) -> bool;
    fn egret_audio_forget(mixer: *const c_void, name: *const u8, length: usize) -> bool;
    fn egret_audio_configure_limiter(mixer: *const c_void, enabled: bool, threshold: f32, knee: f32, ratio: f32,
        attack: f32, release: f32) -> bool;
    fn egret_audio_active(mixer: *const c_void, value: bool);
    fn egret_audio_output_open(mixer: *const c_void) -> usize;
    fn egret_audio_output_retire(token: usize);
    fn egret_audio_output_render(token: usize, data: *mut i16, values: usize);
    fn egret_audio_stats(mixer: *const c_void, out: *mut Stats);
}

/// The mixer, shared by the script thread, the worker and the output
/// callback. Its own lock guards every call, as on the phone players.
struct Mixer(*mut c_void);
// SAFETY: the mixer is an `Arc<Mutex<..>>` behind a C ABI made for calls
// from the script, worker and realtime threads at once.
unsafe impl Send for Mixer {}
unsafe impl Sync for Mixer {}
impl Mixer {
    fn get(&self) -> *const c_void {
        self.0
    }
    fn alive(&self, id: u32) -> bool {
        unsafe { egret_audio_alive(self.0, id) }
    }
    fn stop(&self, id: u32) -> bool {
        unsafe { egret_audio_stop(self.0, id) }
    }
}
impl Drop for Mixer {
    fn drop(&mut self) {
        unsafe { egret_audio_destroy(self.0) }
    }
}

/// An output registered with the mixer: a device callback or the capture.
/// The mixer renders only through a registered output.
struct Output(usize);
impl Output {
    fn render(&self, values: &mut [i16]) {
        for part in values.chunks_mut(RENDER_VALUES) {
            unsafe { egret_audio_output_render(self.0, part.as_mut_ptr(), part.len()) }
        }
    }
}
impl Drop for Output {
    fn drop(&mut self) {
        unsafe { egret_audio_output_retire(self.0) }
    }
}

/// What a device callback writes: the mixer's 48 kHz stereo, spread over
/// the device's channels and, for a device that will not run at 48 kHz,
/// stepped to its rate. It allocates nothing once made.
pub struct Feed {
    output: Output,
    channels: usize,
    /// Mixer frames per device frame.
    step: f64,
    /// Mixer frames rendered ahead, and the next one to read.
    block: Vec<i16>,
    next: usize,
    /// The two mixer frames the device's position lies between.
    previous: [f32; 2],
    current: [f32; 2],
    position: f64,
}

impl Feed {
    const BLOCK_FRAMES: usize = 2_048;

    fn new(output: Output, rate: u32, channels: usize) -> Self {
        Self { output, channels: channels.max(1), step: f64::from(RATE) / f64::from(rate.max(1)),
            block: vec![0; Self::BLOCK_FRAMES * 2], next: Self::BLOCK_FRAMES, previous: [0.0; 2], current: [0.0; 2],
            position: 1.0 }
    }

    fn pull(&mut self) -> [f32; 2] {
        if self.next == Self::BLOCK_FRAMES {
            self.output.render(&mut self.block);
            self.next = 0;
        }
        let frame = [f32::from(self.block[self.next * 2]), f32::from(self.block[self.next * 2 + 1])];
        self.next += 1;
        frame
    }

    /// The next device frame, left and right, as 16-bit levels.
    fn frame(&mut self) -> [f32; 2] {
        if self.step == 1.0 {
            return self.pull();
        }
        self.position += self.step;
        while self.position >= 1.0 {
            self.previous = self.current;
            self.current = self.pull();
            self.position -= 1.0;
        }
        let t = self.position as f32;
        [self.previous[0] + (self.current[0] - self.previous[0]) * t,
            self.previous[1] + (self.current[1] - self.previous[1]) * t]
    }

    /// Fill interleaved device frames: one channel gets both sides, two or
    /// more get left and right first and silence after.
    pub fn fill<T: Copy>(&mut self, out: &mut [T], silence: T, convert: impl Fn(f32) -> T) {
        let channels = self.channels;
        for frame in out.chunks_mut(channels) {
            let [left, right] = self.frame();
            if channels == 1 {
                frame[0] = convert((left + right) * 0.5);
                continue;
            }
            for (index, slot) in frame.iter_mut().enumerate() {
                *slot = match index {
                    0 => convert(left),
                    1 => convert(right),
                    _ => silence,
                };
            }
        }
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum Kind {
    Wave,
    Vorbis,
    Mp3,
}

fn kind_of(path: &str) -> Option<Kind> {
    let lower = path.to_ascii_lowercase();
    if lower.ends_with(".wav") {
        Some(Kind::Wave)
    } else if lower.ends_with(".ogg") || lower.ends_with(".oga") {
        Some(Kind::Vorbis)
    } else if lower.ends_with(".mp3") {
        Some(Kind::Mp3)
    } else {
        None
    }
}

/// Decoded 16-bit PCM, interleaved.
pub struct Pcm {
    pub rate: u32,
    pub channels: u16,
    pub samples: Vec<i16>,
}

impl Pcm {
    /// The RIFF bytes the mixer reads: PCM, 16 bits, one or two channels.
    fn wave(&self) -> Vec<u8> {
        wave(self.rate, self.channels, &self.samples)
    }
}

fn wave(rate: u32, channels: u16, samples: &[i16]) -> Vec<u8> {
    let data = samples.len() * 2;
    let mut out = Vec::with_capacity(44 + data);
    out.extend_from_slice(b"RIFF");
    out.extend_from_slice(&((36 + data) as u32).to_le_bytes());
    out.extend_from_slice(b"WAVEfmt ");
    out.extend_from_slice(&16u32.to_le_bytes());
    out.extend_from_slice(&1u16.to_le_bytes());
    out.extend_from_slice(&channels.to_le_bytes());
    out.extend_from_slice(&rate.to_le_bytes());
    out.extend_from_slice(&(rate * u32::from(channels) * 2).to_le_bytes());
    out.extend_from_slice(&(channels * 2).to_le_bytes());
    out.extend_from_slice(&16u16.to_le_bytes());
    out.extend_from_slice(b"data");
    out.extend_from_slice(&(data as u32).to_le_bytes());
    for sample in samples {
        out.extend_from_slice(&sample.to_le_bytes());
    }
    out
}

/// Fold more than two channels, in the Vorbis order, into the stereo the
/// mixer plays, at the ITU-R BS.775 levels: centre and surrounds 3 dB down,
/// the low-frequency channel left out. A clip that would then clip is turned
/// down as a whole. Past eight channels there is no set layout, and the
/// first two are kept.
fn downmix(channels: usize, samples: &[i16]) -> Vec<i16> {
    const H: f32 = std::f32::consts::FRAC_1_SQRT_2;
    let weights: &[(f32, f32)] = match channels {
        3 => &[(1.0, 0.0), (H, H), (0.0, 1.0)],
        4 => &[(1.0, 0.0), (0.0, 1.0), (H, 0.0), (0.0, H)],
        5 => &[(1.0, 0.0), (H, H), (0.0, 1.0), (H, 0.0), (0.0, H)],
        6 => &[(1.0, 0.0), (H, H), (0.0, 1.0), (H, 0.0), (0.0, H), (0.0, 0.0)],
        7 => &[(1.0, 0.0), (H, H), (0.0, 1.0), (H, 0.0), (0.0, H), (0.5, 0.5), (0.0, 0.0)],
        8 => &[(1.0, 0.0), (H, H), (0.0, 1.0), (H, 0.0), (0.0, H), (H, 0.0), (0.0, H), (0.0, 0.0)],
        _ => &[(1.0, 0.0), (0.0, 1.0)],
    };
    let mix = |frame: &[i16]| frame.iter().zip(weights).fold((0f32, 0f32), |(left, right), (&sample, &(l, r))| {
        (left + f32::from(sample) * l, right + f32::from(sample) * r)
    });
    let peak = samples.chunks_exact(channels).map(mix).fold(0f32, |peak, (l, r)| peak.max(l.abs()).max(r.abs()));
    let scale = if peak > 32_767.0 { 32_767.0 / peak } else { 1.0 };
    samples.chunks_exact(channels).flat_map(|frame| {
        let (left, right) = mix(frame);
        [(left * scale).round() as i16, (right * scale).round() as i16]
    }).collect()
}

/// Decoded music is brought to the mixer's rate once, here, with a
/// Kaiser-windowed sinc, so the mixer plays it sample for sample instead of
/// stepping between samples in a straight line as it does for WAV clips.
mod resample {
    use super::RATE;

    /// Taps on each side of the output point when the rate goes up.
    const HALF: usize = 24;
    /// The window's shape: about 75 dB of rejection past the cutoff.
    const BETA: f64 = 7.5;

    fn bessel_i0(x: f64) -> f64 {
        let (mut sum, mut term, mut k) = (1.0, 1.0, 1.0);
        while term > sum * 1e-12 {
            term *= (x / (2.0 * k)) * (x / (2.0 * k));
            sum += term;
            k += 1.0;
        }
        sum
    }

    fn gcd(a: u32, b: u32) -> u32 {
        if b == 0 { a } else { gcd(b, a % b) }
    }

    /// The sum of products, in eight lanes the compiler can vectorize.
    fn dot(a: &[f32], b: &[f32]) -> f32 {
        let mut lanes = [0f32; 8];
        let (x, y) = (a.chunks_exact(8), b.chunks_exact(8));
        let (rest_x, rest_y) = (x.remainder(), y.remainder());
        for (x, y) in x.zip(y) {
            for k in 0..8 {
                lanes[k] += x[k] * y[k];
            }
        }
        lanes.iter().sum::<f32>() + rest_x.iter().zip(rest_y).map(|(x, y)| x * y).sum::<f32>()
    }

    /// Interleaved 16-bit samples at `rate`, at the mixer's rate.
    pub fn to_mixer_rate(rate: u32, channels: usize, samples: &[i16]) -> Vec<i16> {
        if rate == RATE || rate == 0 || channels == 0 {
            return samples.to_vec();
        }
        let g = gcd(RATE, rate);
        let (up, down) = ((RATE / g) as usize, (rate / g) as usize);
        // Below the lower of the two Nyquist frequencies, as a fraction of
        // the input's; the filter widens as the rate goes down.
        let scale = (up as f64 / down as f64).min(1.0);
        let cutoff = 0.92 * scale;
        let half = (HALF as f64 / scale).ceil() as usize;
        let taps = 2 * half;
        let norm = bessel_i0(BETA);
        let mut table = vec![0f32; up * taps];
        for phase in 0..up {
            let frac = phase as f64 / up as f64;
            for k in 0..taps {
                // Input samples between this tap and the output point.
                let x = k as f64 - (half as f64 - 1.0) - frac;
                let t = x / half as f64;
                let window = if t.abs() >= 1.0 { 0.0 } else { bessel_i0(BETA * (1.0 - t * t).sqrt()) / norm };
                let arg = std::f64::consts::PI * cutoff * x;
                let sinc = if arg.abs() < 1e-9 { 1.0 } else { arg.sin() / arg };
                table[phase * taps + k] = (cutoff * sinc * window) as f32;
            }
        }
        let frames = samples.len() / channels;
        let lanes: Vec<Vec<f32>> = (0..channels).map(|channel| {
            let mut lane = vec![0f32; frames + taps];
            for frame in 0..frames {
                lane[half + frame] = f32::from(samples[frame * channels + channel]);
            }
            lane
        }).collect();
        let out_frames = (frames as u64 * up as u64).div_ceil(down as u64) as usize;
        let mut out = Vec::with_capacity(out_frames * channels);
        for n in 0..out_frames {
            let position = n * down;
            let (index, phase) = (position / up, position % up);
            let filter = &table[phase * taps..][..taps];
            for lane in &lanes {
                let value = dot(filter, &lane[index + 1..][..taps]);
                out.push(value.round().clamp(-32768.0, 32767.0) as i16);
            }
        }
        out
    }
}

/// Whole Ogg Vorbis and MP3 files, as 16-bit PCM.
mod decode {
    use super::{downmix, Pcm, RATE};
    use std::io::Cursor;

    /// The formats this build reads, for the run report.
    pub const FORMATS: &[&str] = &["wav", "ogg", "mp3"];
    /// Interleaved stereo samples at the mixer's rate a decoded clip may
    /// reach: about ten minutes, under the mixer's largest clip.
    const MOST: u64 = 60 << 20;
    const TOO_LONG: &str = "longer than about ten minutes of sound";

    /// Interleaved samples at `rate` that stay under [`MOST`] at the mixer's rate.
    fn most(rate: u32, channels: usize) -> u64 {
        MOST / 2 * u64::from(rate) / u64::from(RATE) * channels as u64
    }

    fn finish(rate: u32, channels: usize, samples: Vec<i16>) -> Result<Pcm, String> {
        if channels == 0 || samples.len() < channels {
            return Err("no sound in the file".into());
        }
        if !(8_000..=192_000).contains(&rate) {
            return Err(format!("a rate of {rate} Hz"));
        }
        if channels > 2 {
            return Ok(Pcm { rate, channels: 2, samples: downmix(channels, &samples) });
        }
        Ok(Pcm { rate, channels: channels as u16, samples })
    }

    /// Ogg Vorbis, whole.
    pub fn vorbis(bytes: &[u8]) -> Result<Pcm, String> {
        let mut reader = lewton::inside_ogg::OggStreamReader::new(Cursor::new(bytes))
            .map_err(|error| format!("Ogg Vorbis: {error}"))?;
        let (rate, channels) = (reader.ident_hdr.audio_sample_rate, usize::from(reader.ident_hdr.audio_channels));
        let most = most(rate, channels);
        let mut samples = Vec::new();
        while let Some(packet) = reader.read_dec_packet_itl().map_err(|error| format!("Ogg Vorbis: {error}"))? {
            // A chained stream may change its layout; a clip has one.
            if reader.ident_hdr.audio_sample_rate != rate || usize::from(reader.ident_hdr.audio_channels) != channels {
                return Err("Ogg Vorbis: the stream changes its rate or channels".into());
            }
            samples.extend_from_slice(&packet);
            if samples.len() as u64 > most {
                return Err(TOO_LONG.into());
            }
        }
        finish(rate, channels, samples)
    }

    /// MPEG audio, whole: encoder delay and padding trimmed when the file
    /// says how much there is.
    pub fn mp3(bytes: &[u8]) -> Result<Pcm, String> {
        let mut reader = nanomp3::SliceReader::<i16>::new(bytes);
        let channels = usize::from(reader.channels().ok_or_else(|| "MP3: no sound in the file".to_string())?.num());
        let rate = reader.sample_rate();
        let most = most(rate, channels);
        let expected = reader.total_samples().map(|frames| frames.saturating_mul(channels as u64));
        if expected.is_some_and(|samples| samples > most) {
            return Err(TOO_LONG.into());
        }
        let mut samples = Vec::with_capacity(expected.unwrap_or(0) as usize);
        let mut block = vec![0i16; 16_384];
        loop {
            let count = reader.read(&mut block).map_err(|error| format!("MP3: {error}"))?;
            if count == 0 {
                break;
            }
            samples.extend_from_slice(&block[..count]);
            if samples.len() as u64 > most {
                return Err(TOO_LONG.into());
            }
        }
        finish(rate, channels, samples)
    }
}

/// The system's default output device, playing the mix through a [`Feed`].
/// A stream on the default device follows the system to a new default
/// device where the platform allows it; a device that goes away is opened
/// again from [`Audio::settle`].
mod device {
    use super::{Feed, Output, RATE};
    use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
    use cpal::{ErrorKind, SampleFormat};
    use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
    use std::sync::Arc;

    pub struct Device {
        _stream: cpal::Stream,
        /// What kind of device it is and how it is attached; never its
        /// name, which may be a person's.
        pub kind: String,
        pub rate: u32,
        pub channels: u16,
        pub format: String,
        /// Device frames written, and whether the device went away.
        pub frames: Arc<AtomicU64>,
        pub lost: Arc<AtomicBool>,
    }

    pub fn open(output: Output) -> Result<Device, String> {
        let host = cpal::default_host();
        let device = host.default_output_device().ok_or_else(|| "no output device".to_string())?;
        let kind = device.description().map_or_else(|_| "unknown".to_string(), |description| {
            format!("{:?}/{:?}", description.device_type(), description.interface_type()).to_ascii_lowercase()
        });
        let default = device.default_output_config().map_err(|error| error.to_string())?;
        // The mixer's 48 kHz in the device's own format and channels, when
        // the device offers it; otherwise its own rate.
        let chosen = device.supported_output_configs().ok().and_then(|mut configs| configs.find(|range| {
            range.channels() == default.channels() && range.sample_format() == default.sample_format()
                && (range.min_sample_rate()..=range.max_sample_rate()).contains(&RATE)
        })).map_or(default, |range| range.with_sample_rate(RATE));
        let format = chosen.sample_format();
        let config = chosen.config();
        let (rate, channels) = (config.sample_rate, config.channels);
        let mut feed = Feed::new(output, rate, usize::from(channels));
        let (frames, lost) = (Arc::new(AtomicU64::new(0)), Arc::new(AtomicBool::new(false)));
        let (written, gone) = (frames.clone(), lost.clone());
        let width = u64::from(channels.max(1));
        let failed = move |error: cpal::Error| match error.kind() {
            // Rerouted or late: the stream goes on.
            ErrorKind::DeviceChanged | ErrorKind::Xrun => {}
            _ => gone.store(true, Ordering::Relaxed),
        };
        let stream = match format {
            SampleFormat::F32 => device.build_output_stream::<f32, _, _>(config, move |data, _| {
                feed.fill(data, 0.0, |value| value / 32_768.0);
                written.fetch_add(data.len() as u64 / width, Ordering::Relaxed);
            }, failed, None),
            SampleFormat::I16 => device.build_output_stream::<i16, _, _>(config, move |data, _| {
                feed.fill(data, 0, |value| value.round().clamp(-32_768.0, 32_767.0) as i16);
                written.fetch_add(data.len() as u64 / width, Ordering::Relaxed);
            }, failed, None),
            SampleFormat::I32 => device.build_output_stream::<i32, _, _>(config, move |data, _| {
                feed.fill(data, 0, |value| (f64::from(value) * 65_536.0).round().clamp(-2_147_483_648.0, 2_147_483_647.0) as i32);
                written.fetch_add(data.len() as u64 / width, Ordering::Relaxed);
            }, failed, None),
            SampleFormat::U16 => device.build_output_stream::<u16, _, _>(config, move |data, _| {
                feed.fill(data, 32_768, |value| (value + 32_768.0).round().clamp(0.0, 65_535.0) as u16);
                written.fetch_add(data.len() as u64 / width, Ordering::Relaxed);
            }, failed, None),
            other => return Err(format!("the device takes {other} samples")),
        }.map_err(|error| error.to_string())?;
        stream.play().map_err(|error| error.to_string())?;
        Ok(Device { _stream: stream, kind, rate, channels, format: format.to_string(), frames, lost })
    }
}

/// One packaged clip for the worker: the voice that waits for it, its
/// logical path, which is also the mixer's cache key, and its file.
struct Job {
    id: u32,
    path: String,
    file: PathBuf,
    bytes: u64,
    kind: Kind,
}

enum Outcome {
    Loaded(Kind, f64),
    Cached,
    Gone,
    Failed(String),
}

/// A finished job, as a worker sends it back.
struct Done {
    path: String,
    outcome: Outcome,
}

fn run(mixer: &Mixer, job: &Job) -> Outcome {
    let m = mixer.get();
    if !mixer.alive(job.id) {
        return Outcome::Gone;
    }
    match unsafe { egret_audio_cached(m, job.id, job.path.as_ptr(), job.path.len()) } {
        1 => return Outcome::Cached,
        2 => return Outcome::Gone,
        _ => {}
    }
    let started = Instant::now();
    let failed = |reason: String| {
        mixer.stop(job.id);
        Outcome::Failed(format!("{}: {reason}", job.path))
    };
    let bytes = match std::fs::read(&job.file) {
        Ok(bytes) if bytes.len() as u64 == job.bytes => bytes,
        Ok(_) => return failed("the file changed size".into()),
        Err(error) => return failed(error.to_string()),
    };
    let decoded = match job.kind {
        Kind::Wave => Ok(None),
        Kind::Vorbis => decode::vorbis(&bytes).map(Some),
        Kind::Mp3 => decode::mp3(&bytes).map(Some),
    };
    let wave = match decoded {
        Ok(None) => bytes,
        Ok(Some(pcm)) => {
            let samples = resample::to_mixer_rate(pcm.rate, usize::from(pcm.channels), &pcm.samples);
            Pcm { rate: RATE, channels: pcm.channels, samples }.wave()
        }
        Err(error) => return failed(error),
    };
    if !mixer.alive(job.id) {
        return Outcome::Gone;
    }
    if unsafe { egret_audio_load(m, job.id, job.path.as_ptr(), job.path.len(), wave.as_ptr(), wave.len()) } {
        Outcome::Loaded(job.kind, started.elapsed().as_secs_f64() * 1000.0)
    } else {
        Outcome::Failed(format!("{}: the mixer refused the clip (16-bit PCM, one or two channels, its range)", job.path))
    }
}

#[derive(Default)]
struct Tally {
    played: u32,
    refused: u32,
    waves: u32,
    vorbis: u32,
    mp3: u32,
    cached: u32,
    /// Sounds the game made itself.
    stored: u32,
    failed: u32,
    last_failure: Option<String>,
    decode_ms: f64,
}

impl Tally {
    /// Count an outcome; a clip that failed is remembered, so that the scene
    /// cannot ask for the same broken file every frame.
    fn count(&mut self, done: Done, failed: &mut HashSet<String>) {
        match done.outcome {
            Outcome::Loaded(kind, ms) => {
                match kind {
                    Kind::Wave => self.waves += 1,
                    Kind::Vorbis => self.vorbis += 1,
                    Kind::Mp3 => self.mp3 += 1,
                }
                self.decode_ms += ms;
            }
            Outcome::Cached => self.cached += 1,
            Outcome::Gone => {}
            Outcome::Failed(reason) => {
                eprintln!("egret: sound {reason}");
                self.failed += 1;
                self.last_failure = Some(reason);
                failed.insert(done.path);
            }
        }
    }
}

struct Capture {
    path: PathBuf,
    output: Output,
    samples: Vec<i16>,
    owed: f64,
    truncated: bool,
    /// Frames with a sample other than zero, and each side's largest level.
    audible: u64,
    peak: [u16; 2],
}

/// What a voice plays of its clip, from which place, how loud, where and how fast.
#[derive(Clone, Copy)]
pub struct Cue {
    pub first: u32,
    pub count: u32,
    /// Seconds into the range.
    pub start: f64,
    pub looped: bool,
    pub gain: f32,
    pub pan: f32,
    pub speed: f64,
}

/// The name of a sound the game made itself: no path of a package holds a colon.
fn is_made(path: &str) -> bool {
    path.starts_with("pcm:")
}

pub struct Audio {
    /// The output device of a window, before the mixer it plays.
    device: Option<device::Device>,
    /// When to try a lost device again, and how often it has been opened.
    retry: Option<Instant>,
    opened: u32,
    mixer: Arc<Mixer>,
    /// Clips that are soon read, then long pieces; empty when clips load on the spot.
    queues: Vec<Sender<Job>>,
    done: Option<Receiver<Done>>,
    workers: Vec<JoinHandle<()>>,
    /// Clips that could not be loaded; the scene's later requests are refused.
    failed: HashSet<String>,
    tally: Tally,
    capture: Option<Capture>,
    output: &'static str,
    error: Option<String>,
}

impl Audio {
    /// A mixer whose clips load on a worker thread, or on the spot when
    /// `inline`, as offscreen runs do so that the same inputs give the same mix.
    pub fn new(inline: bool) -> Self {
        let mixer = Arc::new(Mixer(unsafe { egret_audio_create() }));
        let mut audio = Self { device: None, retry: None, opened: 0, mixer: mixer.clone(), queues: Vec::new(), done: None,
            workers: Vec::new(),
            failed: HashSet::new(), tally: Tally::default(), capture: None, output: "none", error: None };
        if mixer.get().is_null() {
            audio.error = Some("the mixer could not be created".into());
            return audio;
        }
        if inline {
            return audio;
        }
        let (finished, done) = mpsc::channel::<Done>();
        for name in ["egret-sound", "egret-sound-long"] {
            let (jobs, queue) = mpsc::channel::<Job>();
            let (mixer, finished) = (mixer.clone(), finished.clone());
            let spawned = std::thread::Builder::new().name(name.into()).spawn(move || {
                while let Ok(job) = queue.recv() {
                    let outcome = run(&mixer, &job);
                    if finished.send(Done { path: job.path, outcome }).is_err() {
                        break;
                    }
                }
            });
            match spawned {
                Ok(worker) => {
                    audio.queues.push(jobs);
                    audio.workers.push(worker);
                }
                Err(error) => {
                    // Load on the spot instead; the workers started so far end.
                    audio.error = Some(format!("a sound worker could not start: {error}"));
                    audio.queues.clear();
                    break;
                }
            }
        }
        if !audio.queues.is_empty() {
            audio.done = Some(done);
        }
        audio
    }

    /// Start a voice for a packaged clip: a range of a WAV bank, or a whole
    /// Ogg Vorbis or MP3 file. The voice is silent until its clip is loaded.
    #[allow(clippy::too_many_arguments)]
    pub fn play(&mut self, file: Option<(PathBuf, u64)>, path: &str, first: u32, count: u32, looped: bool, gain: f32,
        pan: f32) -> i32 {
        let m = self.mixer.get();
        let (Some((file, bytes)), Some(kind), false, false) = (file, kind_of(path), m.is_null(), self.failed.contains(path))
        else {
            self.tally.refused += 1;
            return 0;
        };
        // Compressed files come whole; the scene never seeks into one.
        if kind != Kind::Wave && (first != 0 || count != 0) {
            self.tally.refused += 1;
            return 0;
        }
        let id = unsafe { egret_audio_reserve(m, first, count, looped, gain, pan) };
        self.load(id, Job { id, path: path.to_string(), file, bytes, kind })
    }

    /// Make a voice that goes from any place at any speed, for a packaged
    /// clip or a sound the game made itself. It is heard from the next
    /// `begin` on, once its clip is loaded.
    pub fn voice(&mut self, file: Option<(PathBuf, u64)>, path: &str, cue: Cue) -> i32 {
        let m = self.mixer.get();
        let kind = if is_made(path) { Some(Kind::Wave) } else { kind_of(path) };
        let whole = kind == Some(Kind::Wave) || (cue.first == 0 && cue.count == 0);
        let (Some(kind), true, false, false) = (kind, whole, m.is_null(), self.failed.contains(path)) else {
            self.tally.refused += 1;
            return 0;
        };
        if !is_made(path) && file.is_none() {
            self.tally.refused += 1;
            return 0;
        }
        let Cue { first, count, start, looped, gain, pan, speed } = cue;
        let id = unsafe { egret_audio_voice(m, first, count, start, looped, gain, pan, speed, true) };
        if let (Some((file, bytes)), false) = (file, is_made(path)) {
            return self.load(id, Job { id, path: path.to_string(), file, bytes, kind });
        }
        if id == 0 || unsafe { egret_audio_cached(m, id, path.as_ptr(), path.len()) } != 1 {
            self.mixer.stop(id);
            self.tally.refused += 1;
            return 0;
        }
        self.tally.played += 1;
        id as i32
    }

    /// Queue the clip of a new voice, or load it on the spot. One the mixer
    /// holds already is there at once.
    fn load(&mut self, id: u32, job: Job) -> i32 {
        if id == 0 || id > i32::MAX as u32 {
            self.tally.refused += 1;
            return 0;
        }
        let held = unsafe { egret_audio_cached(self.mixer.get(), id, job.path.as_ptr(), job.path.len()) };
        if held != 0 {
            self.tally.cached += u32::from(held == 1);
            self.tally.played += 1;
            return id as i32;
        }
        match self.queues.get(usize::from(job.kind != Kind::Wave && job.bytes > LONG_BYTES)) {
            Some(queue) => {
                if queue.send(job).is_err() {
                    self.mixer.stop(id);
                    self.tally.refused += 1;
                    return 0;
                }
            }
            None => {
                let outcome = run(&self.mixer, &job);
                self.tally.count(Done { path: job.path, outcome }, &mut self.failed);
            }
        }
        self.tally.played += 1;
        id as i32
    }

    pub fn gain(&self, id: i32, value: f32) -> bool {
        u32::try_from(id).is_ok_and(|id| unsafe { egret_audio_gain(self.mixer.get(), id, value) })
    }

    pub fn stop(&self, id: i32) -> bool {
        u32::try_from(id).is_ok_and(|id| self.mixer.stop(id))
    }

    pub fn alive(&self, id: i32) -> bool {
        u32::try_from(id).is_ok_and(|id| self.mixer.alive(id))
    }

    pub fn master(&self, value: f32) -> bool {
        unsafe { egret_audio_master(self.mixer.get(), value) }
    }

    /// Let the voices made since the last call be heard, all that have their
    /// clips from the same frame. Loops wait for one another.
    pub fn begin(&self) -> bool {
        unsafe { egret_audio_begin(self.mixer.get()) }
    }

    /// Move the level of a voice in a line; voice 0 is the whole mix.
    pub fn fade(&self, id: u32, value: f32, seconds: f32) -> bool {
        unsafe { egret_audio_fade(self.mixer.get(), id, value, seconds) }
    }

    pub fn speed(&self, id: u32, value: f64) -> bool {
        unsafe { egret_audio_speed(self.mixer.get(), id, value) }
    }

    pub fn pan(&self, id: u32, value: f32) -> bool {
        unsafe { egret_audio_pan(self.mixer.get(), id, value) }
    }

    /// Seconds into its range a voice is heard at; below zero once it has ended.
    pub fn position(&self, id: u32) -> f64 {
        unsafe { egret_audio_position(self.mixer.get(), id) }
    }

    /// Keep a sound the game made, as the bytes of a 16-bit PCM WAV file.
    pub fn store(&mut self, name: &str, wave: &[u8]) -> bool {
        let stored = is_made(name)
            && unsafe { egret_audio_store(self.mixer.get(), name.as_ptr(), name.len(), wave.as_ptr(), wave.len()) };
        self.tally.stored += u32::from(stored);
        stored
    }

    pub fn forget(&self, name: &str) -> bool {
        unsafe { egret_audio_forget(self.mixer.get(), name.as_ptr(), name.len()) }
    }

    pub fn limiter(&self, enabled: bool, settings: [f32; 5]) -> bool {
        let [threshold, knee, ratio, attack, release] = settings;
        unsafe { egret_audio_configure_limiter(self.mixer.get(), enabled, threshold, knee, ratio, attack, release) }
    }

    /// A hidden window's game is paused: its voices hold their places and the
    /// output is silent until it shows again.
    pub fn set_active(&self, active: bool) {
        unsafe { egret_audio_active(self.mixer.get(), active) }
    }

    /// A window's sound: play the mix on the system's default output device.
    /// Without one the game runs on, silent, and the report says why.
    pub fn open_device(&mut self) {
        self.retry = None;
        let m = self.mixer.get();
        if m.is_null() {
            return;
        }
        let token = unsafe { egret_audio_output_open(m) };
        if token == 0 {
            self.error = Some("the mixer has no room for another output".into());
            return;
        }
        match device::open(Output(token)) {
            Ok(device) => {
                self.device = Some(device);
                self.output = "device";
                self.opened += 1;
                self.error = None;
            }
            Err(error) => {
                eprintln!("egret: no sound output: {error}");
                self.output = "none";
                self.error = Some(error);
                self.retry = Some(Instant::now() + Duration::from_secs(2));
            }
        }
    }

    /// Count the clips the workers have finished, and open a device that
    /// went away again, at most every two seconds.
    pub fn settle(&mut self) {
        while let Some(done) = self.done.as_ref().and_then(|done| done.try_recv().ok()) {
            self.tally.count(done, &mut self.failed);
        }
        if self.device.as_ref().is_some_and(|device| device.lost.load(std::sync::atomic::Ordering::Relaxed)) {
            self.device = None;
            self.output = "none";
            self.error = Some("the output device went away".into());
            self.retry = Some(Instant::now());
        }
        if self.retry.is_some_and(|at| Instant::now() >= at) {
            self.open_device();
        }
    }

    /// Offscreen: keep the mix in memory and write it to `path` at the end.
    pub fn capture_to(&mut self, path: &Path) {
        let token = unsafe { egret_audio_output_open(self.mixer.get()) };
        if token == 0 {
            self.error = Some("the mixer has no room for another output".into());
            return;
        }
        self.output = "capture";
        self.capture = Some(Capture { path: path.to_path_buf(), output: Output(token), samples: Vec::new(), owed: 0.0,
            truncated: false, audible: 0, peak: [0; 2] });
    }

    /// Offscreen: render the mix of one frame interval into the capture.
    pub fn advance(&mut self, seconds: f64) {
        self.settle();
        let Some(capture) = self.capture.as_mut() else { return };
        capture.owed += seconds * f64::from(RATE);
        let frames = capture.owed.floor() as usize;
        capture.owed -= frames as f64;
        let held = capture.samples.len() / 2;
        let frames = frames.min(CAPTURE_FRAMES.saturating_sub(held));
        if frames == 0 {
            capture.truncated = true;
            return;
        }
        let start = capture.samples.len();
        capture.samples.resize(start + frames * 2, 0);
        capture.output.render(&mut capture.samples[start..]);
        for frame in capture.samples[start..].chunks_exact(2) {
            let (left, right) = (frame[0].unsigned_abs(), frame[1].unsigned_abs());
            capture.audible += u64::from(left != 0 || right != 0);
            capture.peak = [capture.peak[0].max(left), capture.peak[1].max(right)];
        }
    }

    /// Write the capture, if there is one.
    pub fn finish(&mut self) -> Result<(), String> {
        self.settle();
        let Some(capture) = self.capture.as_ref() else { return Ok(()) };
        std::fs::write(&capture.path, wave(RATE, 2, &capture.samples))
            .map_err(|error| format!("{}: {error}", capture.path.display()))
    }

    /// The run report's `audio` object.
    pub fn describe(&self) -> String {
        let mut stats = Stats::default();
        if !self.mixer.get().is_null() {
            unsafe { egret_audio_stats(self.mixer.get(), &mut stats) };
        }
        let t = &self.tally;
        let quote = |text: &Option<String>| text.as_deref().map_or("null".to_string(), crate::json::quote);
        let capture = self.capture.as_ref().map_or("null".to_string(), |capture| {
            format!("{{\"frames\":{},\"audibleFrames\":{},\"peak\":[{},{}],\"truncated\":{}}}",
                capture.samples.len() / 2, capture.audible, capture.peak[0], capture.peak[1], capture.truncated)
        });
        let formats: Vec<String> = decode::FORMATS.iter().map(|name| crate::json::quote(name)).collect();
        let device = self.device.as_ref().map_or("null".to_string(), |device| {
            format!("{{\"kind\":{},\"rate\":{},\"channels\":{},\"format\":{},\"frames\":{},\"opened\":{}}}",
                crate::json::quote(&device.kind), device.rate, device.channels, crate::json::quote(&device.format),
                device.frames.load(std::sync::atomic::Ordering::Relaxed), self.opened)
        });
        format!("{{\"output\":{},\"error\":{},\"rate\":{RATE},\"formats\":[{}],\"played\":{},\"refused\":{},\
            \"loaded\":{{\"wav\":{},\"vorbis\":{},\"mp3\":{}}},\"cached\":{},\"stored\":{},\"failed\":{},\"lastFailure\":{},\
            \"decodeMs\":{:.3},\"mixedFrames\":{},\"audibleFrames\":{},\"voices\":{},\"cacheBytes\":{},\
            \"device\":{device},\"capture\":{capture}}}",
            crate::json::quote(self.output), quote(&self.error), formats.join(","), t.played, t.refused, t.waves,
            t.vorbis, t.mp3, t.cached, t.stored, t.failed, quote(&t.last_failure), t.decode_ms, stats.frames, stats.audible,
            stats.voices, stats.cache_bytes)
    }
}

impl Drop for Audio {
    fn drop(&mut self) {
        // Stop the device and retire the outputs, then let the workers finish
        // their jobs and end; the mixer goes with the last of them.
        self.device = None;
        self.capture = None;
        self.queues.clear();
        for worker in self.workers.drain(..) {
            let _ = worker.join();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The mixer's outputs share one registry whose render never waits for
    /// its lock, as a device callback must not: a render that meets another
    /// test opening or retiring an output is silent and the voices hold.
    /// The tests that render through an output take turns.
    static OUTPUTS: std::sync::Mutex<()> = std::sync::Mutex::new(());

    fn turn() -> std::sync::MutexGuard<'static, ()> {
        OUTPUTS.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    fn tone(rate: u32, channels: u16, frames: usize) -> Vec<u8> {
        let samples = (0..frames * channels as usize).map(|i| ((i % 64) as i16 - 32) * 512).collect();
        Pcm { rate, channels, samples }.wave()
    }

    #[test]
    fn clips_are_named_by_their_extension() {
        assert_eq!(kind_of("assets/hit.WAV"), Some(Kind::Wave));
        assert_eq!(kind_of("music/fog.ogg"), Some(Kind::Vorbis));
        assert_eq!(kind_of("music/fog.mp3"), Some(Kind::Mp3));
        assert_eq!(kind_of("music/fog.m4a"), None);
    }

    #[test]
    fn music_comes_to_the_mixer_rate_without_losing_its_tone() {
        for (rate, hz) in [(44_100u32, 1_000.0f64), (22_050, 440.0), (96_000, 5_000.0), (32_000, 12_000.0)] {
            let frames = rate as usize / 2;
            let sine = |at: f64| (2.0 * std::f64::consts::PI * hz * at).sin() * 16_000.0;
            let samples: Vec<i16> = (0..frames)
                .flat_map(|n| { let v = sine(n as f64 / f64::from(rate)).round() as i16; [v, -v] }).collect();
            let out = resample::to_mixer_rate(rate, 2, &samples);
            assert_eq!(out.len(), (frames * 48_000).div_ceil(rate as usize) * 2, "{rate}");
            // Away from the edges, every sample lies on the same tone at 48 kHz.
            let worst = (2_400..out.len() / 2 - 2_400).map(|n| {
                let want = sine(n as f64 / 48_000.0);
                (f64::from(out[n * 2]) - want).abs().max((f64::from(out[n * 2 + 1]) + want).abs())
            }).fold(0.0, f64::max);
            assert!(worst < 40.0, "{rate} Hz input: off by {worst}");
        }
        assert_eq!(resample::to_mixer_rate(48_000, 1, &[1, 2, 3]), vec![1, 2, 3]);
    }

    #[test]
    fn a_device_feed_spreads_and_steps_the_mix() {
        let _turn = turn();
        let dir = std::env::temp_dir().join(format!("egret-feed-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let clip = dir.join("ramp.wav");
        // Left rises and right falls by 8 each frame, at the mixer's rate.
        let samples: Vec<i16> = (0..4_800).flat_map(|n: i16| [n * 4, -(n * 4)]).collect();
        let bytes = Pcm { rate: RATE, channels: 2, samples }.wave();
        std::fs::write(&clip, &bytes).unwrap();
        let mut audio = Audio::new(true);
        let open = |audio: &Audio| Output(unsafe { egret_audio_output_open(audio.mixer.get()) });
        assert!(audio.play(Some((clip.clone(), bytes.len() as u64)), "ramp.wav", 0, 0, false, 1.0, 0.0) > 0);
        // Four channels at 48 kHz: the mix as it is, then two silent channels.
        let mut feed = Feed::new(open(&audio), RATE, 4);
        let mut out = vec![0f32; 4 * 64];
        feed.fill(&mut out, 0.0, |value| value / 32_768.0);
        let left: Vec<f32> = out.chunks(4).map(|frame| frame[0] * 32_768.0).collect();
        assert!(out.chunks(4).all(|frame| frame[2] == 0.0 && frame[3] == 0.0));
        assert!(out.chunks(4).all(|frame| (frame[0] + frame[1]).abs() < 1e-3));
        assert!(left.windows(2).skip(4).all(|pair| (pair[1] - pair[0] - 4.0).abs() < 1.5), "{left:?}");
        drop(feed);
        // One channel at 24 kHz: two mixer frames per device frame, and the
        // two sides averaged; panned hard left, the ramp keeps only its left.
        assert!(audio.play(Some((clip, bytes.len() as u64)), "ramp.wav", 0, 0, false, 1.0, -1.0) > 0);
        let mut feed = Feed::new(open(&audio), 24_000, 1);
        let mut out = vec![0i16; 32];
        feed.fill(&mut out, 0, |value| value.round() as i16);
        assert!(out[0] > 0 && out.windows(2).all(|pair| pair[1] - pair[0] == 4), "{out:?}");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn surround_folds_into_stereo_in_the_vorbis_order() {
        // Left, centre, right, two surrounds and the low-frequency channel.
        assert_eq!(downmix(6, &[1_000, 1_000, -1_000, 0, 0, 30_000]), vec![1_707, -293]);
        assert_eq!(downmix(3, &[0, 2_000, 0]), vec![1_414, 1_414]);
        assert_eq!(downmix(4, &[100, 200, 1_000, 2_000]), vec![807, 1_614]);
        // Too loud once folded: the whole clip is turned down to fit.
        assert_eq!(downmix(5, &[30_000, 20_000, 0, 0, 0, 1_000, 1_000, 0, 0, 0]), vec![32_767, 10_498, 1_267, 525]);
        assert_eq!(downmix(9, &[1, 2, 3, 4, 5, 6, 7, 8, 9]), vec![1, 2]);
    }

    /// A packaged Ogg Vorbis or MP3 of a template game, when this checkout has one.
    fn template_clip(extension: &str) -> Option<Vec<u8>> {
        let games = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../Wing/games");
        let mut found: Vec<PathBuf> = std::fs::read_dir(&games).ok()?.flatten()
            .filter_map(|game| std::fs::read_dir(game.path().join("assets")).ok())
            .flat_map(|files| files.flatten().map(|file| file.path()))
            .filter(|file| file.extension().is_some_and(|ext| ext.eq_ignore_ascii_case(extension))).collect();
        found.sort_by_key(|file| std::fs::metadata(file).map_or(u64::MAX, |meta| meta.len()));
        std::fs::read(found.first()?).ok()
    }

    #[test]
    fn template_music_decodes_and_comes_to_the_mixer() {
        for (extension, decode) in [("ogg", decode::vorbis as fn(&[u8]) -> Result<Pcm, String>), ("mp3", decode::mp3)] {
            let Some(bytes) = template_clip(extension) else { continue };
            let pcm = decode(&bytes).unwrap_or_else(|error| panic!("{extension}: {error}"));
            assert!((1..=2).contains(&pcm.channels) && pcm.rate >= 8_000, "{extension}");
            let frames = pcm.samples.len() / usize::from(pcm.channels);
            assert!(frames > pcm.rate as usize / 10, "{extension}: {frames} frames");
            assert!(pcm.samples.iter().any(|&sample| sample.unsigned_abs() > 1_000), "{extension} is silent");
        }
        assert!(decode::vorbis(b"OggS but not really").is_err());
        assert!(decode::mp3(&[0u8; 4_096]).is_err());
    }

    fn cue(start: f64, speed: f64) -> Cue {
        Cue { first: 0, count: 0, start, looped: false, gain: 1.0, pan: 0.0, speed }
    }
    /// The tone at `hz` in a mix, as a share of a full wave.
    fn power(samples: &[i16], hz: f64) -> f64 {
        let (mut re, mut im) = (0.0, 0.0);
        for (n, frame) in samples.chunks_exact(2).enumerate() {
            let turn = 2.0 * std::f64::consts::PI * hz * n as f64 / f64::from(RATE);
            re += f64::from(frame[0]) * turn.cos();
            im += f64::from(frame[0]) * turn.sin();
        }
        (re * re + im * im).sqrt() * 2.0 / (samples.len() / 2) as f64 / 32_768.0
    }

    #[test]
    fn a_sound_the_game_makes_plays_at_any_pitch() {
        let _turn = turn();
        let mut audio = Audio::new(true);
        let output = Output(unsafe { egret_audio_output_open(audio.mixer.get()) });
        let sine: Vec<i16> = (0..22_050)
            .map(|n| ((f64::from(n) * 2.0 * std::f64::consts::PI * 500.0 / 22_050.0).sin() * 16_384.0) as i16).collect();
        let made = Pcm { rate: 22_050, channels: 1, samples: sine }.wave();
        assert!(audio.store("pcm:1", &made) && !audio.store("made.wav", &made));
        assert_eq!(audio.voice(None, "pcm:2", cue(0.0, 1.0)), 0);
        for (speed, hz) in [(1.0, 500.0), (1.5, 750.0), (0.5, 250.0)] {
            let id = audio.voice(None, "pcm:1", cue(0.0, speed));
            assert!(id > 0 && audio.begin());
            let mut mix = vec![0i16; 2 * RATE as usize / 5];
            output.render(&mut mix);
            assert!((power(&mix, hz) - 0.5).abs() < 0.02, "{speed}: {}", power(&mix, hz));
            assert!((audio.position(id as u32) - 0.2 * speed).abs() < 1e-3, "{speed}");
            assert!(audio.stop(id));
        }
        assert!(audio.forget("pcm:1"));
        assert_eq!(audio.voice(None, "pcm:1", cue(0.0, 1.0)), 0);
    }

    #[test]
    fn compressed_music_starts_at_a_place_in_it() {
        let _turn = turn();
        for extension in ["ogg", "mp3"] {
            let Some(bytes) = template_clip(extension) else { continue };
            let dir = std::env::temp_dir().join(format!("egret-place-{extension}-{}", std::process::id()));
            std::fs::create_dir_all(&dir).unwrap();
            let (file, name) = (dir.join("clip"), format!("clip.{extension}"));
            std::fs::write(&file, &bytes).unwrap();
            let file = Some((file, bytes.len() as u64));
            let mut audio = Audio::new(true);
            let output = Output(unsafe { egret_audio_output_open(audio.mixer.get()) });
            let mut heard = |start: f64, frames: usize| {
                let id = audio.voice(file.clone(), &name, cue(start, 1.0));
                assert!(id > 0 && audio.begin(), "{extension}");
                let mut mix = vec![0i16; 2 * frames];
                output.render(&mut mix);
                audio.stop(id);
                mix
            };
            let whole = heard(0.0, 9_600);
            // What is heard from 50 ms on is the same sound without its first 50 ms.
            assert_eq!(heard(0.05, 7_200), whole[2 * 2_400..], "{extension}");
            std::fs::remove_dir_all(&dir).unwrap();
        }
    }

    // Break caught: a click that is heard only once the music, asked for at the same time, is decoded.
    #[test]
    fn a_long_piece_of_music_holds_no_effect_back() {
        let _turn = turn();
        let Some(song) = template_clip("ogg") else { return };
        let dir = std::env::temp_dir().join(format!("egret-late-music-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let put = |name: &str, bytes: &[u8]| {
            std::fs::write(dir.join(name), bytes).unwrap();
            Some((dir.join(name), bytes.len() as u64))
        };
        let (click, known, music) = (put("click.wav", &tone(24_000, 1, 2_400)), put("known.ogg", &song), put("music.ogg", &song));
        let mut audio = Audio::new(false);
        let output = Output(unsafe { egret_audio_output_open(audio.mixer.get()) });
        let mut mix = vec![0i16; 2 * 4_800];
        let mut heard = |audio: &Audio, id: i32, wait: bool| {
            let (from, late) = (audio.position(id as u32), Instant::now() + Duration::from_secs(20));
            loop {
                output.render(&mut mix);
                let moved = audio.position(id as u32) != from;
                if moved || !wait || Instant::now() > late {
                    return moved;
                }
                std::thread::sleep(Duration::from_millis(1));
            }
        };
        // Both effects were heard before.
        for (file, name) in [(&click, "click.wav"), (&known, "known.ogg")] {
            let id = audio.voice(file.clone(), name, cue(0.0, 1.0));
            assert!(audio.begin() && heard(&audio, id, true));
            audio.stop(id);
        }
        let music = audio.voice(music, "music.ogg", Cue { looped: true, ..cue(0.0, 1.0) });
        for (file, name) in [(&click, "click.wav"), (&known, "known.ogg")] {
            let id = audio.voice(file.clone(), name, cue(0.0, 1.0));
            assert!(audio.begin() && heard(&audio, id, false), "{name}");
            audio.stop(id);
        }
        assert!(heard(&audio, music, true) && audio.stop(music));
        drop(audio);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_wave_bank_plays_through_the_capture_and_loops_until_stopped() {
        let _turn = turn();
        let dir = std::env::temp_dir().join(format!("egret-sound-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let bank = dir.join("bank.wav");
        let bytes = tone(24_000, 1, 2_400);
        std::fs::write(&bank, &bytes).unwrap();
        let mut audio = Audio::new(true);
        audio.capture_to(&dir.join("mix.wav"));
        let file = Some((bank.clone(), bytes.len() as u64));
        let once = audio.play(file.clone(), "bank.wav", 0, 1_200, false, 1.0, 0.0);
        let looped = audio.play(file.clone(), "bank.wav", 1_200, 1_200, true, 0.5, -1.0);
        assert!(once > 0 && looped > once);
        assert_eq!(audio.play(file.clone(), "bank.m4a", 0, 0, false, 1.0, 0.0), 0);
        assert_eq!(audio.play(None, "missing.wav", 0, 0, false, 1.0, 0.0), 0);
        // Ogg and MP3 come whole.
        assert_eq!(audio.play(file.clone(), "bank.ogg", 10, 0, false, 1.0, 0.0), 0);
        // A clip that failed once is not tried again.
        let broken = dir.join("broken.wav");
        std::fs::write(&broken, b"RIFF").unwrap();
        let broken = Some((broken, 4));
        assert!(audio.play(broken.clone(), "broken.wav", 0, 0, false, 1.0, 0.0) > 0);
        assert_eq!(audio.play(broken, "broken.wav", 0, 0, false, 1.0, 0.0), 0);
        audio.advance(0.1);
        assert!(!audio.alive(once), "a 50 ms one-shot ends within 100 ms");
        assert!(audio.alive(looped));
        assert!(audio.stop(looped) && !audio.alive(looped));
        audio.finish().unwrap();
        let mix = std::fs::read(dir.join("mix.wav")).unwrap();
        assert_eq!(&mix[..4], b"RIFF");
        assert_eq!(mix.len(), 44 + 4_800 * 4);
        let report = audio.describe();
        assert!(report.contains("\"played\":3,\"refused\":4"), "{report}");
        assert!(report.contains("\"loaded\":{\"wav\":1,\"vorbis\":0,\"mp3\":0},\"cached\":1,\"stored\":0,\"failed\":1"), "{report}");
        assert!(report.contains("\"capture\":{\"frames\":4800,\"audibleFrames\":"), "{report}");
        assert!(report.ends_with("\"truncated\":false}}"), "{report}");
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
