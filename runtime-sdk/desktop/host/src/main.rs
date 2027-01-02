// SPDX-License-Identifier: Apache-2.0
//! egret-desktop: the native Windows, Linux and macOS host for Egret 7
//! runtime-sdk games. The game's JavaScript runs in V8, the shared Rust
//! decoder validates each frame packet, and wgpu draws it with Direct3D 12,
//! Vulkan, Metal or OpenGL.
extern crate egret_runtime_native;

mod assets;
mod audio;
mod clipboard;
mod control;
mod ffi;
mod fixtures;
mod gpu;
mod icon;
mod images;
mod js;
use egret_runtime_native::json;
mod languages;
mod libraries;
mod memory;
mod mips;
mod net;
mod pads;
mod pipelines;
mod pointer;
mod post;
mod render2d;
mod room;
mod save;
mod save_queue;
mod shader2d;
mod text;
mod typing;
mod webgpu;
mod world3d;

use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, Instant};
use winit::application::ApplicationHandler;
use winit::dpi::{PhysicalPosition, PhysicalSize};
use winit::event::{ElementState, Ime, WindowEvent};
use winit::event_loop::{ActiveEventLoop, ControlFlow, EventLoop, EventLoopProxy};
use winit::keyboard::ModifiersState;
use winit::window::{CursorIcon, Window, WindowId};

/// A fixed-step run's own Date and Math.random(), shared with the browser
/// comparison page.
const FIXED_STEP: &str = include_str!("../../fixed-step.js");
const PRELUDE: &str = "(() => {\n  const log = (...values) => globalThis.EgretDesktop.log(...values.map(String));\n  globalThis.console = Object.freeze({log, info: log, warn: log, error: log, debug: log});\n})();\n";

/// Read by the NVIDIA Optimus and AMD switchable-graphics drivers of hybrid
/// laptops: a nonzero value asks them to run this program, including its GL
/// and Vulkan contexts, on the discrete GPU. `build.rs` exports both names
/// from the executable.
#[cfg(windows)]
#[no_mangle]
#[used]
#[allow(non_upper_case_globals)]
pub static NvOptimusEnablement: u32 = 1;
#[cfg(windows)]
#[no_mangle]
#[used]
#[allow(non_upper_case_globals)]
pub static AmdPowerXpressRequestHighPerformance: u32 = 1;

struct Options {
    scene: PathBuf,
    backend: gpu::BackendChoice,
    compiler: gpu::ShaderCompiler,
    /// Windows: directories searched for the shipped libraries after the
    /// host's own, in place of PATH.
    library_dirs: Vec<PathBuf>,
    software: bool,
    headless: bool,
    frames: Option<u32>,
    screenshot: Option<PathBuf>,
    report: Option<PathBuf>,
    /// Private output directory for a development session on stdin/stdout.
    control_dir: Option<PathBuf>,
    save_dir: Option<PathBuf>,
    /// MiB of pictures to keep on the graphics card, in place of what goes
    /// with the memory of the computer.
    texture_budget: Option<u64>,
    scale: f64,
    vsync: bool,
    paced: bool,
    diagnostics: bool,
    check_fixtures: Option<PathBuf>,
    /// Headless taps: frame index and logical point, pressed for two frames.
    taps: Vec<(u32, f64, f64)>,
    /// Headless: the steps of a mouse and its wheel, by frame.
    mouse_steps: Vec<(u32, pointer::Step)>,
    /// Headless keys: frame index, pressed or released, and the key's code.
    keys: Vec<(u32, bool, String)>,
    /// Headless: what an input method does, by frame.
    typing_steps: Vec<(u32, Vec<Ime>)>,
    /// Headless: the text on the clipboard of the run at its start.
    clipboard: Option<String>,
    /// Headless: the size the window takes in a frame, in points of the
    /// screen, and the pixels of a point where they are others than before.
    resizes: Vec<(u32, (f64, f64), Option<f64>)>,
    /// Headless: the steps of a scripted pad.
    pad_steps: Vec<pads::Step>,
    /// Headless: write the sound mix here, one frame interval per frame.
    audio_out: Option<PathBuf>,
    v8_flags: Option<String>,
    /// Headless only: advance the game clock exactly one frame interval per frame.
    fixed_step: bool,
    /// The PC post chain; on unless `--post off` or the scene turns it off.
    post: bool,
    /// JSON fields applied over the scene's post look, for this run only.
    post_look: Option<String>,
    /// Stage pixels per output pixel in each direction, over the scene's.
    supersample: Option<Supersample>,
    /// The discrete GPU by default; `--power low` asks for the integrated one.
    power: wgpu::PowerPreference,
    /// The window's swapchain: linear, with the present shader encoding
    /// sRGB, or sRGB. `None` picks linear on the GL backend only.
    linear_swapchain: Option<bool>,
    /// On Windows a window run that fails shows why in a dialog, unless
    /// `--no-dialog`: scripted runs read the report instead.
    dialog: bool,
    /// Development only: certificate authorities in PEM that loopback
    /// origins, and they alone, are checked against.
    test_ca: Option<PathBuf>,
    /// Build every World3D pipeline on background threads from the start;
    /// `--warm-pipelines off` builds each on the render thread when a frame
    /// first needs it.
    warm_pipelines: bool,
    /// `--shader-build threads` builds custom shaders beside the frames, as a
    /// window does, and `inline` where a frame first asks, as offscreen runs
    /// do so that their frames are the same however fast the machine is.
    shader_threads: Option<bool>,
    /// `--renderer webgpu` gives the script WebGPU and a page, though the
    /// scene does not ask for them.
    webgpu: bool,
    /// What a page of the scene has after the `?` of its address, in place of
    /// what the scene says.
    search: Option<String>,
    /// Headless: the frame before which the script loses its GPU device.
    lose_device: Option<u32>,
}

fn usage() -> ! {
    eprintln!("usage: egret-desktop --scene <dir> [--backend auto|dx12|vulkan|metal|gl] [--allow-software]\n\
        \x20      [--dx12-compiler auto|dxc|fxc] [--library-dir <dir> ...] [--headless] [--frames N]\n\
        \x20      [--screenshot out.png] [--report out.json] [--control-dir <dir>] [--save-dir <dir>] [--scale S] [--no-vsync] [--unpaced]\n\
        \x20      [--diagnostics] [--post on|off] [--post-look JSON] [--supersample 1|2|auto] [--power high|low]\n\
        \x20      [--swapchain auto|srgb|linear] [--no-dialog] [--test-ca ca.pem] [--warm-pipelines on|off] [--shader-build threads|inline]\n\
        \x20      [--texture-budget MIB] [--renderer auto|webgpu] [--search ?NAME=VALUE] [--lose-device FRAME]   (headless)\n\
        \x20      [--tap FRAME:X:Y ...]   (headless, logical coordinates) [--fixed-step] [--v8-flags \"...\"]\n\
        \x20      [--mouse FRAME:move|down|up:X:Y[:left|middle|right|back|forward] ...] [--mouse FRAME:leave ...]\n\
        \x20      [--wheel FRAME:X:Y:DX:DY ...]   (headless, logical coordinates)\n\
        \x20      [--key FRAME:down|up:CODE ...] [--pad FRAME:CONTROL=VALUE ...] [--audio-out mix.wav]   (headless)\n\
        \x20      [--compose FRAME:TEXT ...] [--commit FRAME:TEXT ...] [--clipboard TEXT]   (headless)\n\
        \x20      [--resize FRAME:WIDTH:HEIGHT[:PIXELS_PER_POINT] ...]   (headless)\n\
        \x20      egret-desktop --check-fixtures <dir> [--backend ...] [--dx12-compiler ...] [--library-dir <dir> ...]\n\
        \x20      [--allow-software]");
    std::process::exit(2)
}

fn parse_options() -> Options {
    let mut options = Options {
        scene: PathBuf::new(), backend: gpu::BackendChoice::Auto, compiler: gpu::ShaderCompiler::Auto, library_dirs: Vec::new(),
        software: false, headless: false, frames: None, screenshot: None, report: None, control_dir: None, save_dir: None, texture_budget: None, scale: 1.0, vsync: true,
        paced: true, diagnostics: false, check_fixtures: None, taps: Vec::new(), mouse_steps: Vec::new(), keys: Vec::new(),
        typing_steps: Vec::new(), clipboard: None, resizes: Vec::new(), pad_steps: Vec::new(), audio_out: None,
        v8_flags: None, fixed_step: false,
        post: true, post_look: None, supersample: None, power: wgpu::PowerPreference::HighPerformance,
        linear_swapchain: None, dialog: true, test_ca: None, warm_pipelines: true, shader_threads: None,
        webgpu: false, search: None, lose_device: None,
    };
    let mut args = std::env::args().skip(1);
    let mut scene = None;
    while let Some(arg) = args.next() {
        let mut value = || args.next().unwrap_or_else(|| usage());
        match arg.as_str() {
            "--scene" => scene = Some(PathBuf::from(value())),
            "--backend" => options.backend = gpu::BackendChoice::parse(&value()).unwrap_or_else(|| usage()),
            "--dx12-compiler" => options.compiler = gpu::ShaderCompiler::parse(&value()).unwrap_or_else(|| usage()),
            "--library-dir" => options.library_dirs.push(PathBuf::from(value())),
            "--allow-software" => options.software = true,
            "--headless" => options.headless = true,
            "--frames" => options.frames = Some(value().parse().unwrap_or_else(|_| usage())),
            "--screenshot" => options.screenshot = Some(PathBuf::from(value())),
            "--report" => options.report = Some(PathBuf::from(value())),
            "--control-dir" if options.control_dir.is_none() => options.control_dir = Some(PathBuf::from(value())),
            // The shared save store takes an absolute folder.
            "--save-dir" => options.save_dir = Some(std::path::absolute(value()).unwrap_or_else(|_| usage())),
            "--test-ca" => options.test_ca = Some(PathBuf::from(value())),
            "--scale" => options.scale = value().parse().ok().filter(|s: &f64| *s > 0.0 && *s <= 8.0).unwrap_or_else(|| usage()),
            "--no-vsync" => options.vsync = false,
            "--texture-budget" => options.texture_budget = Some(value().parse().ok().filter(|mib| (64..=1024).contains(mib)).unwrap_or_else(|| usage())),
            "--no-dialog" => options.dialog = false,
            "--unpaced" => options.paced = false,
            "--diagnostics" => options.diagnostics = true,
            "--check-fixtures" => options.check_fixtures = Some(PathBuf::from(value())),
            "--v8-flags" => options.v8_flags = Some(value()),
            "--fixed-step" => options.fixed_step = true,
            "--post" => options.post = match value().as_str() { "on" => true, "off" => false, _ => usage() },
            "--warm-pipelines" => options.warm_pipelines = match value().as_str() { "on" => true, "off" => false, _ => usage() },
            "--shader-build" => options.shader_threads = Some(match value().as_str() { "threads" => true, "inline" => false, _ => usage() }),
            "--post-look" => options.post_look = Some(value()),
            "--renderer" => options.webgpu = match value().as_str() { "auto" => false, "webgpu" => true, _ => usage() },
            "--search" => options.search = Some(Some(value()).filter(|search| search.starts_with('?')).unwrap_or_else(|| usage())),
            "--lose-device" => options.lose_device = Some(value().parse().unwrap_or_else(|_| usage())),
            "--supersample" => options.supersample = Some(match value().as_str() {
                "1" => Supersample::Fixed(1),
                "2" => Supersample::Fixed(2),
                "auto" => Supersample::Auto,
                _ => usage(),
            }),
            "--power" => options.power = match value().as_str() {
                "high" => wgpu::PowerPreference::HighPerformance,
                "low" => wgpu::PowerPreference::LowPower,
                _ => usage(),
            },
            "--swapchain" => options.linear_swapchain = match value().as_str() {
                "auto" => None,
                "srgb" => Some(false),
                "linear" => Some(true),
                _ => usage(),
            },
            "--tap" => {
                let value = value();
                let parts: Vec<&str> = value.split(':').collect();
                let tap = (parts.len() == 3).then(|| Some((parts[0].parse().ok()?, parts[1].parse().ok()?, parts[2].parse().ok()?)))
                    .flatten().filter(|(_, x, y): &(u32, f64, f64)| x.is_finite() && y.is_finite());
                options.taps.push(tap.unwrap_or_else(|| usage()));
            }
            "--mouse" => options.mouse_steps.push(pointer::parse_mouse(&value()).unwrap_or_else(|| usage())),
            "--wheel" => options.mouse_steps.push(pointer::parse_wheel(&value()).unwrap_or_else(|| usage())),
            "--key" => {
                let value = value();
                let mut parts = value.splitn(3, ':');
                let key = (|| {
                    let frame = parts.next()?.parse().ok()?;
                    let down = match parts.next()? {
                        "down" => true,
                        "up" => false,
                        _ => return None,
                    };
                    let code = parts.next().filter(|code| (1..=64).contains(&code.len()) && code.chars().all(|c| c.is_ascii_alphanumeric()))?;
                    Some((frame, down, code.to_string()))
                })();
                options.keys.push(key.unwrap_or_else(|| usage()));
            }
            "--compose" => options.typing_steps.push(typing::parse_step(&value(), false).unwrap_or_else(|| usage())),
            "--commit" => options.typing_steps.push(typing::parse_step(&value(), true).unwrap_or_else(|| usage())),
            "--clipboard" => options.clipboard = Some(value()),
            "--resize" => options.resizes.push(parse_resize(&value()).unwrap_or_else(|| usage())),
            "--pad" => options.pad_steps.push(pads::parse_step(&value()).unwrap_or_else(|| usage())),
            "--audio-out" => options.audio_out = Some(PathBuf::from(value())),
            _ => usage(),
        }
    }
    if options.control_dir.is_some() {
        options.dialog = false;
    }
    if options.check_fixtures.is_some() {
        options.headless = true;
        return options;
    }
    options.scene = scene.unwrap_or_else(|| {
        let dir = std::env::current_exe().ok().and_then(|exe| exe.parent().map(Path::to_path_buf)).unwrap_or_else(|| usage());
        shipped_scene(&dir)
    });
    if options.headless && options.frames.is_none() && options.control_dir.is_none() {
        options.frames = Some(120);
    }
    // A window plays its sound on the output device.
    if (options.audio_out.is_some() || options.lose_device.is_some()) && !options.headless {
        usage();
    }
    options
}

/// `FRAME:WIDTH:HEIGHT[:PIXELS_PER_POINT]`. A side of 0 is that of a window
/// which is minimised.
fn parse_resize(text: &str) -> Option<(u32, (f64, f64), Option<f64>)> {
    let mut parts = text.split(':');
    let frame = parts.next()?.parse().ok()?;
    let mut side = || parts.next()?.parse().ok().filter(|side: &f64| (0.0..=8192.0).contains(side));
    let size = (side()?, side()?);
    let ratio = match parts.next() {
        Some(ratio) => Some(ratio.parse().ok().filter(|ratio: &f64| (0.25..=8.0).contains(ratio))?),
        None => None,
    };
    parts.next().is_none().then_some((frame, size, ratio))
}

/// The folder a game's saves go in: named by the identifier the scene was
/// prepared with, as a shipped game's is, so that two games never share
/// one; otherwise by the scene's directory.
/// Where a shipped game keeps its scene: beside the executable, or in the
/// Resources folder of the macOS bundle whose MacOS folder holds it.
fn shipped_scene(exe_dir: &Path) -> PathBuf {
    let beside = exe_dir.join("scene");
    let bundled = exe_dir.parent().map(|contents| contents.join("Resources").join("scene"));
    match bundled {
        Some(bundled) if cfg!(target_os = "macos") && !beside.is_dir() && bundled.is_dir()
            && exe_dir.file_name().is_some_and(|name| name == "MacOS") => bundled,
        _ => beside,
    }
}

fn default_save_dir(scene: &Path) -> PathBuf {
    let name = read_scene_file(scene).id.unwrap_or_else(|| {
        let canonical = scene.canonicalize().unwrap_or_else(|_| scene.to_path_buf());
        canonical.file_name().and_then(|n| n.to_str()).unwrap_or("game").chars()
            .map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.' { c } else { '_' }).collect()
    });
    let home = std::env::var_os("HOME").map(PathBuf::from).unwrap_or_else(|| PathBuf::from("."));
    let base = if cfg!(windows) {
        std::env::var_os("APPDATA").map(PathBuf::from).unwrap_or_else(|| PathBuf::from("."))
    } else if cfg!(target_os = "macos") {
        home.join("Library").join("Application Support")
    } else {
        std::env::var_os("XDG_DATA_HOME").map(PathBuf::from).unwrap_or_else(|| home.join(".local").join("share"))
    };
    base.join("Egret").join(name).join("saves")
}

struct SceneFile {
    frame_rate: f64,
    /// The scene names its frame rate, rather than having the usual one.
    frame_rate_set: bool,
    /// The scene's `post` value: false, or an object of look fields.
    post: Option<json::Value>,
    /// The scene's `supersample` value.
    supersample: Option<json::Value>,
    /// The game's identifier, such as `com.example.kite`, which names its
    /// save folder.
    id: Option<String>,
    /// The game's name, for its window and its failure dialog.
    title: Option<String>,
    /// The scene's icon, a PNG the window shows where the executable has none.
    icon: Option<PathBuf>,
    /// The size a game was designed in, if it fills whatever window it has.
    fills: Option<(u32, u32)>,
    /// The scene brings the browser renderer: its script has WebGPU and a
    /// page, which opens with this size and this query.
    webgpu: bool,
    size: Option<(u32, u32)>,
    search: Option<String>,
}

/// A file name of the scene's folder that its icon may have.
fn valid_icon_name(name: &str) -> bool {
    (5..=64).contains(&name.len()) && name.ends_with(".png") && !name.starts_with('.')
        && name.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
}

/// An identifier the save folder can be named by on every system.
fn valid_id(id: &str) -> bool {
    (1..=128).contains(&id.len()) && !id.starts_with('.') && !id.contains("..")
        && id.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
}

fn read_scene_file(scene: &Path) -> SceneFile {
    let text = std::fs::read_to_string(scene.join("desktop-scene.json")).unwrap_or_default();
    let value = json::parse(&text).unwrap_or(json::Value::Null);
    let frame_rate = value.get("frameRate").and_then(|v| v.as_f64()).filter(|r| (1.0..=240.0).contains(r));
    let id = value.get("id").and_then(|v| v.as_str()).filter(|id| valid_id(id)).map(str::to_string);
    let title = value.get("title").and_then(|v| v.as_str()).map(str::trim)
        .filter(|title| (1..=128).contains(&title.chars().count()) && !title.chars().any(char::is_control))
        .map(str::to_string);
    let icon = value.get("icon").and_then(|v| v.as_str()).filter(|name| valid_icon_name(name)).map(|name| scene.join(name));
    let side = |name: &str| value.get(name).and_then(|v| v.as_f64()).filter(|side| (1.0..=4096.0).contains(side)).map(|side| side as u32);
    let size = side("width").zip(side("height"));
    let fills = if matches!(value.get("dynamicViewport"), Some(json::Value::Bool(true))) { size } else { None };
    let webgpu = value.get("renderer").and_then(|v| v.as_str()) == Some("webgpu");
    let search = value.get("search").and_then(|v| v.as_str()).map(str::to_string);
    SceneFile { frame_rate: frame_rate.unwrap_or(60.0), frame_rate_set: frame_rate.is_some(), post: value.get("post").cloned(), supersample: value.get("supersample").cloned(), id, title, icon, fills,
        webgpu, size, search }
}

/// The size a window opens with, in pixels: that of the game, smaller on a
/// monitor that has no room for it. The monitor is given by its size and the
/// pixels in one of its points.
fn opening_size((width, height): (u32, u32), monitor: Option<(PhysicalSize<u32>, f64)>, scale: f64) -> PhysicalSize<u32> {
    let (width, height) = (width as f64, height as f64);
    let fit = monitor.map_or(1.0, |(size, ratio)| {
        (0.85 * size.width as f64 / width).min(0.85 * size.height as f64 / height).min(scale * ratio)
    });
    PhysicalSize::new((width * fit).round() as u32, (height * fit).round() as u32)
}

/// Where the stage is in a window of this size: all over it for a game that
/// fills it, and else as large as the window can hold it.
fn place_stage(runtime: &js::Runtime, logical: (u32, u32), window: (u32, u32), ratio: f64) -> Option<gpu::Viewport> {
    match runtime.state.borrow_mut().room.as_mut() {
        Some(room) => {
            room.measure(window, ratio);
            Some(room.place())
        }
        None => gpu::fit(logical, window),
    }
}

/// How far the stage is supersampled in each direction.
#[derive(Clone, Copy, PartialEq, Debug)]
enum Supersample {
    /// One or two, as the command line or the scene asks.
    Fixed(u32),
    /// Two, falling back to one in a window whose frames cannot keep up.
    Auto,
}

impl Supersample {
    /// The factor a run starts with.
    fn factor(self) -> u32 {
        match self {
            Supersample::Fixed(factor) => factor,
            Supersample::Auto => 2,
        }
    }

    fn name(self) -> &'static str {
        match self {
            Supersample::Fixed(1) => "1",
            Supersample::Fixed(_) => "2",
            Supersample::Auto => "auto",
        }
    }
}

/// The supersampling `--supersample` or else the scene asks for; automatic
/// when neither says.
fn supersample(options: &Options, scene: &SceneFile) -> Result<Supersample, String> {
    if let Some(mode) = options.supersample {
        return Ok(mode);
    }
    match &scene.supersample {
        None => Ok(Supersample::Auto),
        Some(value) if value.as_str() == Some("auto") => Ok(Supersample::Auto),
        Some(value) => match value.as_f64() {
            Some(n) if n == 1.0 || n == 2.0 => Ok(Supersample::Fixed(n as u32)),
            _ => Err("desktop-scene.json: supersample: expected 1, 2 or \"auto\"".into()),
        },
    }
}

/// Raster pixels per logical pixel for game text, fixed before the game
/// starts from the stage density it will first have. Without supersampling
/// text keeps the density two of the other native hosts; with it, text
/// follows the stage up to three, in quarter steps.
fn text_density(factor: u32, density: f64) -> f64 {
    if factor < 2 {
        return 2.0;
    }
    ((factor as f64 * density * 4.0).round() / 4.0).clamp(2.0, 3.0)
}

/// The most pixels of a supersampled stage: those of a 4K window of 3840 by
/// 2400, doubled in each direction. Up to there the working set of the renderer
/// has room for the planes of a 3D frame with post effects of its own.
const SUPERSAMPLED_PIXELS: u64 = 4 * 3840 * 2400;

/// The supersampling factor the device can hold for an output size: the
/// requested one unless the stage would pass the largest texture, or have
/// more pixels than the renderer has room for.
fn stage_factor(requested: u32, output: (u32, u32), limit: u32) -> u32 {
    let (width, height) = (output.0.saturating_mul(requested), output.1.saturating_mul(requested));
    let fits = width <= limit && height <= limit && u64::from(width) * u64::from(height) <= SUPERSAMPLED_PIXELS;
    if fits { requested } else { 1 }
}

/// Window frames drawn before automatic supersampling starts to sample them,
/// past start-up uploads and the first resize, and the frames it samples.
const ADAPT_SKIP: u32 = 60;
const ADAPT_SAMPLES: usize = 90;

/// Whether automatic supersampling should fall back to one: frames come later
/// than the scene or the display expects while the CPU part of a frame stays
/// small, so the GPU or presentation is what holds them back.
fn falls_behind(intervals: &[f64], cpu: &[f64], expected_ms: f64) -> bool {
    !intervals.is_empty() && !cpu.is_empty() && median(intervals) > expected_ms * 1.2 && median(cpu) < expected_ms * 0.5
}

fn median(values: &[f64]) -> f64 {
    let mut sorted = values.to_vec();
    sorted.sort_by(f64::total_cmp);
    sorted[sorted.len() / 2]
}

fn ms(duration: Duration) -> f64 {
    duration.as_secs_f64() * 1000.0
}

/// Frame intervals and the CPU part of each frame, sampled in a window for
/// automatic supersampling.
#[derive(Default)]
struct Adapt {
    seen: u32,
    intervals: Vec<f64>,
    cpu: Vec<f64>,
}

/// Where a window frame's time went, in milliseconds.
#[derive(Clone, Copy, Default)]
struct FrameParts {
    /// The script's frame: game logic and capture.
    script: f64,
    /// Decoding the packet and recording the passes.
    record: f64,
    /// Waiting for the window's next image.
    acquire: f64,
    submit: f64,
    /// Presenting, and polling the device once.
    present: f64,
}

impl FrameParts {
    fn cpu(&self) -> f64 {
        self.script + self.record
    }

    fn json(&self) -> String {
        format!("{{\"script\":{:.2},\"record\":{:.2},\"acquire\":{:.2},\"submit\":{:.2},\"present\":{:.2}}}",
            self.script, self.record, self.acquire, self.submit, self.present)
    }
}

/// A frame that starts this many milliseconds after the one before is
/// reported with where the time went; the report keeps the first few.
const STALL_MS: f64 = 100.0;
const MAX_STALLS: usize = 16;

/// The post look for this run, or None when the chain is off.
fn post_look(options: &Options, scene: &SceneFile) -> Result<Option<post::Look>, String> {
    if !options.post || matches!(scene.post, Some(json::Value::Bool(false))) {
        return Ok(None);
    }
    let mut look = post::Look::default();
    match &scene.post {
        None | Some(json::Value::Bool(true)) => {}
        Some(value) => look.merge(value).map_err(|error| format!("desktop-scene.json: {error}"))?,
    }
    if let Some(text) = &options.post_look {
        let value = json::parse(text).map_err(|error| format!("--post-look: {error}"))?;
        look.merge(&value).map_err(|error| format!("--post-look: {error}"))?;
    }
    Ok(Some(look))
}

/// Build the post chain when the look asks for it and the adapter can render
/// the half-float stage. The returned format is the stage's.
fn open_post(look: Option<post::Look>, gpu: &gpu::Gpu, measure: &mut Measure) -> (Option<post::Post>, wgpu::TextureFormat) {
    match look {
        Some(look) if post::supported(&gpu.adapter) => (Some(post::Post::new(&gpu.device, look)), post::HDR_FORMAT),
        Some(_) => {
            eprintln!("egret: post chain off: the adapter cannot render, blend and filter {:?}", post::HDR_FORMAT);
            measure.post = Some("{\"on\":false,\"reason\":\"unsupported\"}".into());
            (None, render2d::STAGE_FORMAT)
        }
        None => {
            measure.post = Some("{\"on\":false,\"reason\":\"off\"}".into());
            (None, render2d::STAGE_FORMAT)
        }
    }
}

/// The World3D pipeline library when the GPU draws World3D. With `ahead` its
/// background threads start building every pipeline at once, while the
/// script loads.
fn open_pipelines(gpu: &gpu::Gpu, format: wgpu::TextureFormat, ahead: bool, measure: &mut Measure)
    -> Option<Arc<pipelines::Library>> {
    if !gpu.world3d {
        return None;
    }
    let started = Instant::now();
    let library = pipelines::Library::open(&gpu.device, format, ahead);
    measure.phases.push(("pipelines", gpu::elapsed_ms(started)));
    Some(library)
}

fn shader_threads(options: &Options, gpu: &gpu::Gpu, windowed: bool) -> usize {
    if options.shader_threads.unwrap_or(windowed) { shader2d::build_threads(&gpu.device) } else { 0 }
}

/// The script engine with the services of the host, before the scene runs.
/// `world3d` says the GPU draws World3D; the scene then declares it. A game
/// that fills the window has `room`.
fn open_runtime(options: &Options, text_density: f64, world3d: bool, room: Option<room::Room>, prepared: Option<js::Prepared>) -> Result<js::Runtime, String> {
    let assets = assets::Assets::open(&options.scene)?;
    let save_dir = options.save_dir.clone().unwrap_or_else(|| default_save_dir(&options.scene));
    let save = save::SaveStore::open(&save_dir);
    if save.is_none() {
        eprintln!("egret: saves are unavailable in {}", save_dir.display());
    }
    let mut state = js::HostState::new(assets, save, options.diagnostics, options.headless);
    if let Some(mib) = options.texture_budget {
        state.texture_budget = mib * 1024 * 1024;
    }
    if options.headless && options.fixed_step {
        state.virtual_ms = Some(0.0);
    }
    if !options.headless {
        state.audio.open_device();
    }
    state.clipboard = clipboard::Clipboard::own(options.clipboard.clone());
    state.text_density = text_density;
    state.world3d = world3d;
    state.room = room;
    if let Some(profile) = net::Profile::read(&options.scene)? {
        state.network = Some(net::Network::start(profile, net::Tls::new(options.test_ca.as_deref())?)?);
    }
    let mut runtime = match prepared {
        Some(script) => script.install(state),
        None => js::Runtime::new(state, options.v8_flags.as_deref()),
    };
    runtime.run_script("prelude.js", PRELUDE)?;
    if options.headless && options.fixed_step {
        runtime.run_script("fixed-step.js", FIXED_STEP)?;
    }
    runtime.run_script("bootstrap.js", &read_script(options, "bootstrap.js")?)?;
    Ok(runtime)
}

fn read_script(options: &Options, name: &str) -> Result<String, String> {
    std::fs::read_to_string(options.scene.join(name)).map_err(|error| format!("{name}: {error}"))
}

fn run_scene(options: &Options, runtime: &mut js::Runtime) -> Result<(), String> {
    if let Some(result) = runtime.run_prepared() { return result; }
    runtime.run_script("scene.js", &read_script(options, "scene.js")?)
}

fn load_runtime(options: &Options, text_density: f64, world3d: bool, room: Option<room::Room>) -> Result<js::Runtime, String> {
    let mut runtime = open_runtime(options, text_density, world3d, room, None)?;
    run_scene(options, &mut runtime)?;
    Ok(runtime)
}

/// Pump timers and asset completions until the scene reports its stage size.
fn wait_ready(runtime: &mut js::Runtime, timeout: Duration) -> Result<(u32, u32), String> {
    let deadline = Instant::now() + timeout;
    loop {
        let ran = runtime.pump();
        {
            let state = runtime.state.borrow();
            if let Some(failure) = &state.failure {
                return Err(failure.clone());
            }
            if let Some(size) = state.ready {
                return Ok(size);
            }
        }
        if Instant::now() > deadline {
            return Err("the scene did not become ready".into());
        }
        if !ran && !runtime.state.borrow().assets.has_completions() {
            let mut state = runtime.state.borrow_mut();
            // A fixed-step clock does not move by itself: jump to the next
            // timer, unless a network reply is due, which comes in wall time.
            let waiting = state.network.as_ref().is_some_and(|network| network.busy());
            match state.virtual_ms {
                Some(now) if !waiting => {
                    state.virtual_ms = Some(state.next_timer().map_or(now + 1.0, |due| (due as f64).max(now + 1.0)));
                }
                _ => {
                    drop(state);
                    std::thread::sleep(Duration::from_millis(1));
                }
            }
        }
    }
}

fn publish(runtime: &mut js::Runtime, fresh: bool) -> Result<(), String> {
    if runtime.call_bool("EgretDesktopScene", "publish", &[js::Arg::Bool(fresh)])? {
        Ok(())
    } else {
        Err("could not publish the scene atlas".into())
    }
}

#[derive(Default)]
struct Measure {
    ready_ms: Option<f64>,
    published_ms: Option<f64>,
    first_frame_ms: Option<f64>,
    capture: Vec<f64>,
    encode: Vec<f64>,
    gpu: Vec<f64>,
    interval: Vec<f64>,
    replay_barrier: Vec<f64>,
    last_frame: Option<Instant>,
    frames: u32,
    /// Injected headless touches the scene accepted, of those sent.
    taps_accepted: u32,
    taps_sent: u32,
    /// What the scene was told of the mouse and of its wheel, how much of
    /// the first the game heard, and what scrolled something.
    mouse_sent: u32,
    mouse_heard: u32,
    wheel_sent: u32,
    wheel_taken: u32,
    /// Keys sent to the scene, and those a listener took: Play takes the
    /// arrows, Space, Tab and the keys a game claims.
    keys_sent: u32,
    keys_taken: u32,
    control_keys: control::KeyHistory,
    /// What the scene was told of an input method, and what a field took.
    typing_sent: u32,
    typing_heard: u32,
    /// How pads were read, why gilrs did not start, the most connected at
    /// once and the updates the scene was given.
    pad_reader: Option<&'static str>,
    pad_error: Option<String>,
    pad_most: usize,
    pad_updates: u32,
    /// Start-up steps in the order they ran, in milliseconds each.
    phases: Vec<(&'static str, f64)>,
    present_pipeline_ms: Option<f64>,
    /// The fixed-step clock when the scene became ready, for runs that
    /// replay the same frames elsewhere.
    virtual_ready_ms: Option<f64>,
    /// The report's `post` value, as JSON.
    post: Option<String>,
    /// The supersampling factor of the stage last built, and the size of the
    /// image it is averaged down to.
    supersample: Option<(u32, (u32, u32))>,
    text_density: Option<f64>,
    /// Bytes of the stage texture and of the averaged image when the post
    /// chain is off; the chain reports its own.
    stage_bytes: Option<u64>,
    /// How the factor was chosen: "auto", "1" or "2".
    supersample_mode: Option<&'static str>,
    /// The report's `supersampleFallback` value, as JSON, once automatic
    /// supersampling in a window has fallen back to one.
    fallback: Option<String>,
    /// Frames that started more than STALL_MS after the one before, as JSON
    /// objects.
    stalls: Vec<String>,
    /// The size of the window and where the stage is in it.
    window: Option<((u32, u32), gpu::Viewport)>,
    /// The report's `swapchain` value, as JSON: the window's format and
    /// whether the surface or the present shader encodes sRGB.
    swapchain: Option<String>,
    /// The report's `webgpu` value, as JSON, of a scene that brings the
    /// browser renderer.
    webgpu: Option<String>,
}

fn texel_bytes(format: wgpu::TextureFormat) -> u64 {
    if format == wgpu::TextureFormat::Rgba16Float { 8 } else { 4 }
}

fn stage_bytes(stage: &gpu::Stage, format: wgpu::TextureFormat, output: (u32, u32), resolved: bool) -> u64 {
    stage.width as u64 * stage.height as u64 * texel_bytes(format)
        + if resolved { output.0 as u64 * output.1 as u64 * 4 } else { 0 }
}

/// A JSON object of named milliseconds, in the given order.
fn timings(entries: &[(&str, f64)]) -> String {
    let fields: Vec<String> = entries.iter().map(|(name, ms)| format!("{}:{ms:.3}", json::quote(name))).collect();
    format!("{{{}}}", fields.join(","))
}

fn summary(values: &[f64]) -> String {
    if values.is_empty() {
        return "null".into();
    }
    let mut sorted = values.to_vec();
    sorted.sort_by(|a, b| a.partial_cmp(b).unwrap());
    let at = |p: f64| sorted[((sorted.len() - 1) as f64 * p).round() as usize];
    let mean = sorted.iter().sum::<f64>() / sorted.len() as f64;
    // The sample index of the maximum tells a start-up stall from a later hitch.
    let max_at = values.iter().enumerate().fold(0, |best, (index, value)| if *value > values[best] { index } else { best });
    format!("{{\"count\":{},\"mean\":{:.4},\"p50\":{:.4},\"p95\":{:.4},\"p99\":{:.4},\"max\":{:.4},\"maxAt\":{}}}",
        sorted.len(), mean, at(0.5), at(0.95), at(0.99), sorted[sorted.len() - 1], max_at)
}

fn optional(value: Option<f64>) -> String {
    value.map_or("null".into(), |v| format!("{v:.3}"))
}

fn report(options: &Options, gpu: Option<&gpu::Gpu>, runtime: Option<&mut js::Runtime>, measure: &Measure,
    logical: Option<(u32, u32)>, stage: Option<(u32, u32)>, failure: Option<&str>) -> String {
    let mut fields = vec![
        format!("\"host\":{}", json::quote(concat!("egret-desktop ", env!("CARGO_PKG_VERSION")))),
        format!("\"mode\":{}", json::quote(if options.headless { "headless" } else { "window" })),
    ];
    if let Some(gpu) = gpu {
        let info = &gpu.info;
        fields.push(format!("\"backend\":{}", json::quote(&format!("{:?}", info.backend))));
        fields.push(format!("\"adapter\":{}", json::quote(&info.name)));
        fields.push(format!("\"deviceType\":{}", json::quote(&format!("{:?}", info.device_type))));
        fields.push(format!("\"driver\":{}", json::quote(&info.driver)));
        fields.push(format!("\"driverInfo\":{}", json::quote(&info.driver_info)));
        fields.push(format!("\"software\":{}", gpu.software));
        let attempts: Vec<String> = gpu.attempts.iter().map(|a| json::quote(a)).collect();
        fields.push(format!("\"attempts\":[{}]", attempts.join(",")));
        if let Some(compiler) = gpu.dx12_compiler {
            fields.push(format!("\"dx12Compiler\":{}", json::quote(compiler)));
        }
        if info.backend == wgpu::Backend::Gl {
            fields.push(format!("\"glPath\":{}", json::quote(gpu::GL_PATH)));
        }
        let times = gpu.times;
        fields.push(format!("\"gpuOpenMs\":{}", timings(&[("instance", times.instance), ("surface", times.surface),
            ("adapter", times.adapter), ("device", times.device), ("allTiers", times.total)])));
        if let Some(allocator) = gpu.device.generate_allocator_report() {
            fields.push(format!("\"gpuAllocatedBytes\":{}", allocator.total_allocated_bytes));
            fields.push(format!("\"gpuReservedBytes\":{}", allocator.total_reserved_bytes));
        }
    }
    // Where the shipped libraries came from, by kind of place, also when no
    // adapter opened; Windows only.
    let origins: Vec<String> = libraries::SHIPPED.iter()
        .map(|name| format!("{}:{}", json::quote(name), libraries::origin(name).map_or("null".into(), json::quote)))
        .collect();
    fields.push(format!("\"libraries\":{}", if cfg!(windows) { format!("{{{}}}", origins.join(",")) } else { "null".into() }));
    if let Some((w, h)) = logical {
        fields.push(format!("\"logical\":[{w},{h}]"));
    }
    if let Some((w, h)) = stage {
        fields.push(format!("\"stage\":[{w},{h}]"));
    }
    if let Some((factor, (w, h))) = measure.supersample {
        fields.push(format!("\"supersample\":{factor},\"output\":[{w},{h}]"));
    }
    if let Some(((width, height), place)) = measure.window {
        fields.push(format!("\"window\":[{width},{height}],\"place\":[{},{},{},{}]", place.x, place.y, place.width, place.height));
    }
    if let Some(density) = measure.text_density {
        fields.push(format!("\"textDensity\":{density}"));
    }
    if let Some(bytes) = measure.stage_bytes {
        fields.push(format!("\"stageBytes\":{bytes}"));
    }
    if let Some(mode) = measure.supersample_mode {
        fields.push(format!("\"supersampleMode\":{}", json::quote(mode)));
    }
    if let Some(fallback) = &measure.fallback {
        fields.push(format!("\"supersampleFallback\":{fallback}"));
    }
    if let Some(swapchain) = &measure.swapchain {
        fields.push(format!("\"swapchain\":{swapchain}"));
    }
    if let Some(webgpu) = &measure.webgpu {
        fields.push(format!("\"webgpu\":{webgpu}"));
    }
    fields.push(format!("\"post\":{}", measure.post.as_deref().unwrap_or("null")));
    fields.push(format!("\"frames\":{}", measure.frames));
    fields.push(format!("\"readyMs\":{}", optional(measure.ready_ms)));
    fields.push(format!("\"publishedMs\":{}", optional(measure.published_ms)));
    fields.push(format!("\"firstFrameMs\":{}", optional(measure.first_frame_ms)));
    fields.push(format!("\"startupMs\":{}", timings(&measure.phases)));
    fields.push(format!("\"captureMs\":{}", summary(&measure.capture)));
    fields.push(format!("\"encodeMs\":{}", summary(&measure.encode)));
    fields.push(format!("\"gpuWaitMs\":{}", summary(&measure.gpu)));
    fields.push(format!("\"intervalMs\":{}", summary(&measure.interval)));
    if !measure.replay_barrier.is_empty() {
        fields.push(format!("\"fixedStepWaitMs\":{}", summary(&measure.replay_barrier)));
    }
    // Keep a bounded, unfiltered prefix for startup comparisons. The summary covers the full run.
    if measure.webgpu.is_some() && options.report.is_some() {
        let prefix = measure.interval.iter().take(8192).map(|ms| format!("{ms:.6}")).collect::<Vec<_>>();
        fields.push(format!("\"frameIntervalsMs\":[{}]", prefix.join(",")));
    }
    fields.push(format!("\"stalls\":[{}]", measure.stalls.join(",")));
    fields.push(format!("\"fixedStep\":{}", options.headless && options.fixed_step));
    if let Some(ms) = measure.virtual_ready_ms {
        fields.push(format!("\"virtualReadyMs\":{ms:.3}"));
    }
    fields.push(format!("\"taps\":{{\"sent\":{},\"accepted\":{}}}", measure.taps_sent, measure.taps_accepted));
    fields.push(format!("\"mouse\":{{\"sent\":{},\"heard\":{}}}", measure.mouse_sent, measure.mouse_heard));
    fields.push(format!("\"wheel\":{{\"sent\":{},\"taken\":{}}}", measure.wheel_sent, measure.wheel_taken));
    if options.control_dir.is_some() { fields.push(measure.control_keys.fields()); }
    fields.push(format!("\"keys\":{{\"sent\":{},\"taken\":{}}}", measure.keys_sent, measure.keys_taken));
    fields.push(format!("\"typing\":{{\"sent\":{},\"heard\":{}}}", measure.typing_sent, measure.typing_heard));
    fields.push(format!("\"gamepads\":{{\"reader\":{},\"error\":{},\"most\":{},\"updates\":{}}}",
        measure.pad_reader.map_or("null".to_string(), json::quote),
        measure.pad_error.as_deref().map_or("null".to_string(), json::quote), measure.pad_most, measure.pad_updates));
    if let Some(runtime) = runtime {
        let heap = runtime.heap();
        fields.push(format!("\"v8HeapUsedBytes\":{}", heap[0]));
        fields.push(format!("\"v8HeapCommittedBytes\":{}", heap[1]));
        fields.push(format!("\"v8HeapPhysicalBytes\":{}", heap[2]));
        fields.push(format!("\"v8MallocedBytes\":{}", heap[3]));
        fields.push(format!("\"v8ExternalBytes\":{}", heap[4]));
        let state = runtime.state.borrow();
        if let Some(renderer) = state.renderer.as_ref() {
            let stats = renderer.stats;
            fields.push(format!("\"pageBytes\":{}", renderer.resident_bytes()));
            fields.push(format!("\"peakPageBytes\":{}", renderer.peak_bytes()));
            fields.push(format!("\"textureBudgetBytes\":{}", state.texture_budget));
            fields.push(format!("\"pageCount\":{}", renderer.page_count()));
            fields.push(format!("\"planeBytes\":{}", renderer.plane_bytes()));
            if let Some((digest, bytes)) = renderer.input_digest() {
                fields.push(format!("\"inputDigest\":\"{digest:016x}\",\"inputBytes\":{bytes}"));
            }
            fields.push(format!("\"world3d\":{{\"supported\":{},\"confirmedFrame\":{},\"lastFrame\":{}}}",
                renderer.world_supported(), renderer.confirmed_frame(), renderer.world_report().as_deref().unwrap_or("null")));
            fields.push(format!("\"lastFrame\":{{\"draws\":{},\"passes\":{},\"vertices\":{},\"uniformBytes\":{}}}",
                stats.draws, stats.passes, stats.vertices, stats.uniform_bytes));
            let mut pipelines = renderer.pipeline_ms.clone();
            pipelines.extend(measure.present_pipeline_ms.map(|ms| ("present", ms)));
            fields.push(format!("\"pipelineMs\":{}", timings(&pipelines)));
            if let Some(world_pipelines) = renderer.pipeline_report() {
                fields.push(format!("\"worldPipelines\":{world_pipelines}"));
            }
            let shaders = renderer.shaders_timing();
            if shaders.built > 0 {
                fields.push(format!("\"shaderPipelines\":{{\"threads\":{},\"built\":{},\"buildMs\":{:.2},\"longestMs\":{:.2},\"waits\":{},\"waitMs\":{:.2}}}",
                    shaders.threads, shaders.built, shaders.build_ms, shaders.longest_ms, shaders.waits, shaders.wait_ms));
            }
        }
        fields.push(format!("\"viewport\":{}", state.room.as_ref().map_or("null".into(), room::Room::json)));
        fields.push(format!("\"jsLogLines\":{}", state.logs.len()));
        fields.push(format!("\"cursor\":{}", state.cursor.as_deref().map_or("null".into(), json::quote)));
        fields.push(format!("\"textField\":{}",
            state.field.map_or("null".into(), |field| format!("[{},{},{},{}]", field.x, field.y, field.width, field.height))));
        fields.push(format!("\"clipboard\":{{\"reads\":{},\"writes\":{}}}", state.clipboard.reads, state.clipboard.writes));
        fields.push(format!("\"audio\":{}", state.audio.describe()));
        if let Some(network) = state.network.as_ref() {
            fields.push(format!("\"network\":{}", network.report()));
        }
        fields.push(format!("\"fontLoadMs\":{}", optional(state.text.load_ms)));
    }
    let memory = memory::process_memory();
    let bytes = |value: Option<u64>| value.map_or("null".to_string(), |value| value.to_string());
    fields.push(format!("\"processResidentBytes\":{}", bytes(memory.resident)));
    fields.push(format!("\"processPeakResidentBytes\":{}", bytes(memory.peak_resident)));
    fields.push(format!("\"processPrivateBytes\":{}", bytes(memory.private)));
    // The video memory manager's count for this process on each adapter,
    // whichever graphics API allocated it; Windows only.
    let video: Vec<String> = memory::video_memory().iter().map(|adapter| format!(
        "{{\"adapter\":{},\"vendorId\":{},\"deviceId\":{},\"localBytes\":{},\"localBudgetBytes\":{},\"nonLocalBytes\":{}}}",
        json::quote(&adapter.name), adapter.vendor, adapter.device, adapter.local, adapter.local_budget, adapter.non_local))
        .collect();
    fields.push(format!("\"videoMemory\":{}", if cfg!(windows) { format!("[{}]", video.join(",")) } else { "null".into() }));
    fields.push(format!("\"failure\":{}", failure.map_or("null".into(), json::quote)));
    format!("{{{}}}\n", fields.join(","))
}

fn write_png(path: &Path, width: u32, height: u32, rgba: &[u8]) -> Result<(), String> {
    let file = std::fs::File::create(path).map_err(|error| format!("{}: {error}", path.display()))?;
    let mut encoder = png::Encoder::new(std::io::BufWriter::new(file), width, height);
    encoder.set_color(png::ColorType::Rgba);
    encoder.set_depth(png::BitDepth::Eight);
    encoder.set_source_srgb(png::SrgbRenderingIntent::Perceptual);
    let mut writer = encoder.write_header().map_err(|error| error.to_string())?;
    writer.write_image_data(rgba).map_err(|error| error.to_string())
}

/// The header length of a streamed World3D packet, or 0, as GameHost.m reads it.
fn stream_header(packet: &[u8]) -> usize {
    if packet.len() < 4 || &packet[..3] != b"E3D" {
        return 0;
    }
    match packet[3] {
        b'7' => 176,
        b'9' | b'A' | b'B' => 184,
        _ => 0,
    }
}

fn word(bytes: &[u8], at: usize) -> u32 {
    u32::from_le_bytes([bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]])
}

fn with_renderer<R>(runtime: &js::Runtime, f: impl FnOnce(&mut render2d::Renderer2D) -> R) -> Result<R, String> {
    let mut state = runtime.state.borrow_mut();
    Ok(f(state.renderer.as_mut().ok_or("renderer unavailable")?))
}

/// Stage the geometry batches a streamed World3D packet names, then decode
/// and record the packet. A refused packet is dropped at once.
fn deliver(runtime: &mut js::Runtime, epoch: u32, packet: &[u8], stage: &gpu::Stage,
    encoder: &mut wgpu::CommandEncoder) -> Result<(), String> {
    let header = stream_header(packet);
    if header != 0 {
        let segmented = packet.len() >= 172 && packet[3] == b'B' && word(packet, 160) & 4 != 0;
        if packet.len() < header || word(packet, 160) > if segmented { 7 } else { 3 }
            || word(packet, 168) > if segmented { 128 } else { 64 } {
            with_renderer(runtime, |renderer| renderer.discard_world_batches())?;
            return Err("Invalid World3D stream envelope".into());
        }
        let (frame, count) = (word(packet, 4), word(packet, 168));
        let magic: &[u8; 4] = if segmented { b"E3G2" } else { b"E3G1" };
        for ordinal in 0..count {
            let staged = runtime.scene_bytes("worldGeometryBatch",
                &[js::Arg::Number(epoch as f64), js::Arg::Number(frame as f64), js::Arg::Number(ordinal as f64)], 2 * 1024 * 1024)
                .and_then(|batch| {
                    if batch.len() < if segmented { 36 } else { 24 } || &batch[..4] != magic || word(&batch, 4) != frame
                        || word(&batch, 8) != ordinal || word(&batch, 12) != count {
                        return Err("Invalid World3D geometry batch".into());
                    }
                    with_renderer(runtime, |renderer| renderer.stage_world_batch(&batch))?
                });
            if let Err(error) = staged {
                with_renderer(runtime, |renderer| renderer.discard_world_batches())?;
                return Err(error);
            }
        }
    }
    let result = with_renderer(runtime, |renderer| {
        let result = renderer.encode(packet, &stage.view, stage.width, stage.height, encoder);
        if result.is_err() {
            renderer.finish_frame(false);
        }
        result
    })?;
    result
}

/// Capture one packet, decode it and record the stage pass into `encoder`.
/// A World3D delta the decoder cannot apply is replaced by the full frame
/// the scene recovers, as on iOS.
fn capture_and_encode(runtime: &mut js::Runtime, index: u32, epoch: u32, stage: &gpu::Stage,
    encoder: &mut wgpu::CommandEncoder, measure: &mut Measure) -> Result<(), String> {
    let started = Instant::now();
    let confirmed = with_renderer(runtime, |renderer| renderer.confirmed_frame())?;
    runtime.frame(index, epoch, confirmed)?;
    let captured = Instant::now();
    let packet = std::mem::take(&mut runtime.packet);
    let mut result = deliver(runtime, epoch, &packet, stage, encoder);
    if result.is_err() && packet.len() >= 8 && with_renderer(runtime, |renderer| renderer.world_status())? == 4 {
        let frame = word(&packet, 4);
        result = runtime.scene_bytes("recoverWorldFrame", &[js::Arg::Number(epoch as f64), js::Arg::Number(frame as f64)],
            2 * 1024 * 1024).and_then(|full| {
            let header = stream_header(&packet);
            let same = full.len() >= 8 && full[..4] == packet[..4] && word(&full, 4) == frame;
            let envelope = header == 0 || (full.len() >= header && packet.len() >= header
                && word(&full, 160) == (1 | word(&packet, 160)) && word(&full, 164) == 0);
            if !same || !envelope {
                return Err("Recovery returned the wrong World3D frame".into());
            }
            deliver(runtime, epoch, &full, stage, encoder)
        });
    }
    runtime.packet = packet;
    if let Err(error) = result {
        runtime.state.borrow_mut().failure.get_or_insert(error.clone());
        return Err(error);
    }
    measure.capture.push((captured - started).as_secs_f64() * 1000.0);
    measure.encode.push(captured.elapsed().as_secs_f64() * 1000.0);
    Ok(())
}

fn screenshot(path: &Path, device: &wgpu::Device, queue: &wgpu::Queue, stage: &gpu::Stage) -> Result<(), String> {
    let pixels = render2d::read_texture(device, queue, &stage.texture);
    write_png(path, stage.width, stage.height, &pixels)
}

fn finish(options: &Options, text: String) {
    match &options.report {
        Some(path) => {
            if let Err(error) = std::fs::write(path, &text) {
                eprintln!("egret: cannot write {}: {error}", path.display());
            }
        }
        None => print!("{text}"),
    }
}

/// The player control channel samples the completed output, never a new
/// simulation tick. Keep the resolve and the bars of a fitted game.
fn shown_stage<'a>(stage: &'a gpu::Stage, post: &'a Option<post::Post>, resolve: &'a Option<post::Resolve>,
    factor: u32) -> &'a gpu::Stage {
    post.as_ref().and_then(|post| post.output())
        .or_else(|| resolve.as_ref().filter(|_| factor > 1).and_then(|resolve| resolve.output())).unwrap_or(stage)
}

/// A copy row is padded even when the game uses only one pixel in it.
fn control_extent((width, height): (u32, u32), side: u32, bytes: u64) -> bool {
    width > 0 && height > 0 && width.max(height) <= side &&
        u64::from(width) * u64::from(height) <= SUPERSAMPLED_PIXELS &&
        (u64::from(width) * 4).div_ceil(256) * 256 * u64::from(height) <= bytes
}

fn controlled_picture(gpu: &gpu::Gpu, runtime: &js::Runtime, shown: &gpu::Stage, window: (u32, u32),
    place: gpu::Viewport) -> Result<(u32, u32, Vec<u8>), String> {
    let (width, height) = window;
    let limits = gpu.device.limits();
    if !control_extent(window, limits.max_texture_dimension_2d, limits.max_buffer_size) {
        return Err("The window is too large for a control picture".into());
    }
    if (shown.width, shown.height) != (place.width, place.height) {
        return Err("Wait for the next complete frame after resizing".into());
    }
    let with_bars;
    let picture = if place == gpu::Viewport::whole(window) {
        shown
    } else {
        let bars = runtime.state.borrow().room.as_ref().map_or(0, |room| room.bars);
        with_bars = window_picture(gpu, shown, window, place, bars);
        &with_bars
    };
    Ok((width, height, render2d::read_texture(&gpu.device, &gpu.queue, &picture.texture)))
}

/// The same logical stage coordinates as scripted headless input. The
/// window's bars lie outside that space, regardless of supersampling.
fn control_input(ctl: &mut control::Control, runtime: &mut js::Runtime, measure: &mut Measure,
    size: (u32, u32), viewport: gpu::Viewport, ratio: f64) -> Result<(), String> {
    let place = pointer::Place { x: 0.0, y: 0.0, width: viewport.width as f64, height: viewport.height as f64 };
    let unit = (place.width / size.0.max(1) as f64, place.height / size.1.max(1) as f64);
    ctl.inject(runtime, measure, (unit, ratio), place)
}

fn run_headless(options: Options, process_start: Instant) -> i32 {
    let scene_file = read_scene_file(&options.scene);
    let interval = Duration::from_secs_f64(1.0 / scene_file.frame_rate);
    let mut measure = Measure::default();
    let (look, mode) = match post_look(&options, &scene_file).and_then(|look| Ok((look, supersample(&options, &scene_file)?))) {
        Ok(chosen) => chosen,
        Err(error) => {
            finish(&options, report(&options, None, None, &measure, None, None, Some(&error)));
            return 1;
        }
    };
    // Offscreen runs keep the factor they start with, so that the same
    // inputs draw the same frames.
    let factor = mode.factor();
    measure.supersample_mode = Some(mode.name());
    let density = text_density(factor, options.scale);
    measure.text_density = Some(density);
    // The GPU opens first: the scene declares World3D only when it draws.
    let started = Instant::now();
    let (gpu, _) = match gpu::open(options.backend, options.software, options.compiler, options.power, None) {
        Ok(opened) => opened,
        Err(error) => {
            finish(&options, report(&options, None, None, &measure, None, None, Some(&error)));
            return 1;
        }
    };
    measure.phases.push(("gpuOpen", gpu::elapsed_ms(started)));
    eprintln!("egret: {:?} adapter {} ({:?})", gpu.info.backend, gpu.info.name, gpu.info.device_type);
    let (mut post, format) = open_post(look, &gpu, &mut measure);
    let library = open_pipelines(&gpu, format, options.warm_pipelines, &mut measure);
    let started = Instant::now();
    let scaled = |(width, height): (u32, u32)|
        (((width as f64) * options.scale).round() as u32, ((height as f64) * options.scale).round() as u32);
    let room = scene_file.fills.map(|design| room::Room::new(scaled(design), options.scale));
    let mut runtime = match load_runtime(&options, density, gpu.world3d, room) {
        Ok(runtime) => runtime,
        Err(error) => {
            finish(&options, report(&options, Some(&gpu), None, &measure, None, None, Some(&error)));
            return 1;
        }
    };
    measure.phases.push(("runtime", gpu::elapsed_ms(started)));
    if let Some(path) = options.audio_out.as_deref() {
        runtime.state.borrow_mut().audio.capture_to(path);
    }
    let started = Instant::now();
    let mut renderer = render2d::Renderer2D::new(gpu.device.clone(), gpu.queue.clone(), format, shader_threads(&options, &gpu, false));
    if let Some(library) = library {
        renderer.enable_world(library);
    }
    // The report's input digest tells a run whose inputs changed from one
    // whose GPU drew the same inputs differently.
    renderer.digest_inputs();
    runtime.state.borrow_mut().renderer = Some(renderer);
    measure.phases.push(("renderer", gpu::elapsed_ms(started)));
    let mut logical = None;
    let mut stage_size = None;
    let outcome = (|| -> Result<(), String> {
        let started = Instant::now();
        let mut size = wait_ready(&mut runtime, Duration::from_secs(30))?;
        measure.phases.push(("sceneReady", gpu::elapsed_ms(started)));
        logical = Some(size);
        measure.ready_ms = Some(process_start.elapsed().as_secs_f64() * 1000.0);
        measure.virtual_ready_ms = runtime.state.borrow().virtual_ms;
        let (mut window, mut ratio) = (scaled(scene_file.fills.unwrap_or(size)), options.scale);
        let mut place = runtime.state.borrow().room.as_ref().map_or(gpu::Viewport::whole(window), room::Room::place);
        let resolves = post.is_none();
        let mut open_stage = |place: gpu::Viewport, measure: &mut Measure| {
            let output = (place.width, place.height);
            let factor = stage_factor(factor, output, gpu.device.limits().max_texture_dimension_2d);
            let stage = gpu::Stage::new(&gpu.device, output.0 * factor, output.1 * factor, format);
            stage_size = Some((stage.width, stage.height));
            measure.supersample = Some((factor, output));
            measure.stage_bytes = Some(stage_bytes(&stage, format, output, resolves && factor > 1));
            (stage, factor)
        };
        let (mut stage, mut factor) = open_stage(place, &mut measure);
        let mut resolve = (resolves && factor > 1).then(|| post::Resolve::new(&gpu.device));
        let started = Instant::now();
        publish(&mut runtime, true)?;
        measure.phases.push(("publish", gpu::elapsed_ms(started)));
        measure.published_ms = Some(process_start.elapsed().as_secs_f64() * 1000.0);
        let mut control = control::Control::open(&options)?;
        let frames = options.frames.unwrap_or(if control.is_some() { u32::MAX } else { 120 });
        let mut pad = None;
        let (mut mouse, mut modifiers) = (pointer::Mouse::default(), ModifiersState::empty());
        let (mut method, mut field) = (typing::Method::default(), None);
        if !options.pad_steps.is_empty() {
            measure.pad_reader = Some("script");
        }
        let mut next = Instant::now();
        // Where the frame before spent its time, for a stall's record.
        let mut previous: Option<String> = None;
        'frames: for index in 0..frames {
            if let Some(ctl) = control.as_mut() {
                loop {
                    match ctl.poll(&mut measure, true)? {
                        control::Action::Run => break,
                        control::Action::Wait => continue,
                        control::Action::Stop => break 'frames,
                        control::Action::Inspect(id) => {
                            measure.window = Some((window, place));
                            measure.post = post.as_ref().map(|value| value.describe());
                            let text = report(&options, Some(&gpu), Some(&mut runtime), &measure, Some(size),
                                Some((stage.width, stage.height)), None);
                            ctl.inspect(id, measure.frames, &text)?;
                        }
                        control::Action::Shot(id) => {
                            let picture = if measure.frames == 0 {
                                Err("The first frame has not completed".into())
                            } else {
                                controlled_picture(&gpu, &runtime, shown_stage(&stage, &post, &resolve, factor), window, place)
                            };
                            ctl.shot(id, measure.frames, picture)?;
                        }
                    }
                }
                // A pause is not a request to catch up to the wall clock.
                next = next.max(Instant::now());
            }
            if options.paced {
                let now = Instant::now();
                if next > now {
                    std::thread::sleep(next - now);
                }
                next += interval;
            }
            let pump_start = Instant::now();
            let virtual_ms = runtime.state.borrow().virtual_ms;
            if let Some(now) = virtual_ms {
                runtime.state.borrow_mut().virtual_ms = Some(now + 1000.0 / scene_file.frame_rate);
            }
            runtime.pump();
            if let Some(failure) = runtime.state.borrow().failure.clone() {
                return Err(failure);
            }
            let pumped = Instant::now();
            if let Some(ctl) = control.as_mut() {
                control_input(ctl, &mut runtime, &mut measure, size, place, ratio)?;
            }
            // Pixels of the window to a unit of the stage.
            let unit = (place.width as f64 / size.0 as f64, place.height as f64 / size.1 as f64);
            for &(at, x, y) in &options.taps {
                let phase = if index == at { "down" } else if index == at + 2 { "up" } else { continue };
                let args = [js::Arg::Text(phase.into()), js::Arg::Number(1.0), js::Arg::Number(x * unit.0),
                    js::Arg::Number(y * unit.1), js::Arg::Number(place.width as f64), js::Arg::Number(place.height as f64)];
                let accepted = runtime.call_bool("EgretDesktopScene", "touch", &args)?;
                eprintln!("egret: tap {phase} at frame {index} ({x}, {y}) accepted={accepted}");
                measure.taps_sent += 1;
                measure.taps_accepted += accepted as u32;
            }
            for (at, step) in &options.mouse_steps {
                if *at == index {
                    let place = pointer::Place { x: 0.0, y: 0.0, width: place.width as f64, height: place.height as f64 };
                    step_mouse(&mut runtime, &mut mouse, *step, (unit, ratio), place, pointer::held(modifiers), &mut measure)?;
                }
            }
            for (at, down, code) in &options.keys {
                if *at != index {
                    continue;
                }
                let phase = if *down { "down" } else { "up" };
                // A modifier holds for the keys, the mouse and the wheel until it is let go of.
                modifiers.set(modifier_of(code), *down);
                let key = key_of_code(code);
                let key = if modifiers.shift_key() && key.len() == 1 { key.to_ascii_uppercase() } else { key };
                let sample = key_sample(code, &key, modifiers, false);
                let taken = runtime.call_bool("EgretDesktopScene", "keyEvent", &[js::Arg::Text(phase.into()), js::Arg::Json(sample)])?;
                eprintln!("egret: key {phase} {code} at frame {index} taken={taken}");
                measure.keys_sent += 1;
                measure.keys_taken += u32::from(taken);
            }
            for (_, events) in options.typing_steps.iter().filter(|(at, _)| *at == index) {
                for event in events {
                    let told = method.hear(event.clone());
                    tell_typing(&mut runtime, &method, told, &mut measure)?;
                }
                let told = method.settle();
                tell_typing(&mut runtime, &method, told, &mut measure)?;
                eprintln!("egret: input method at frame {index} heard={}", measure.typing_heard);
            }
            if pads::script(&mut pad, &options.pad_steps, index) {
                runtime.call_void("EgretDesktopScene", "gamepads", &[js::Arg::Json(pads::to_json(pad.as_slice(), false))])?;
                measure.pad_updates += 1;
                measure.pad_most = 1;
            }
            // What was pressed above was pressed on the stage before it.
            let scripted = options.resizes.iter().filter(|(at, ..)| *at == index).map(|&(_, wh, ratio)| (wh, ratio));
            let requested = control.as_mut().into_iter().flat_map(|ctl| ctl.resizes());
            for ((width, height), pixels) in scripted.chain(requested) {
                ratio = pixels.unwrap_or(ratio);
                let asked = ((width * ratio).round() as u32, (height * ratio).round() as u32);
                if let Some(next) = place_stage(&runtime, size, asked, ratio).filter(|_| asked.0 > 0 && asked.1 > 0) {
                    (window, place) = (asked, next);
                    (stage, factor) = open_stage(place, &mut measure);
                }
                eprintln!("egret: window at frame {index} {asked:?} by {ratio}, stage {place:?}");
            }
            runtime.state.borrow_mut().audio.advance(1.0 / scene_file.frame_rate);
            let frame_start = Instant::now();
            if let Some(last) = measure.last_frame.replace(frame_start) {
                let interval = ms(frame_start - last);
                measure.interval.push(interval);
                if let (true, Some(previous)) = (interval > STALL_MS && measure.stalls.len() < MAX_STALLS, previous.as_ref()) {
                    // Timers and asset results run in the pump; the input
                    // handlers run after it.
                    measure.stalls.push(format!(
                        "{{\"frame\":{index},\"intervalMs\":{interval:.2},\"previous\":{previous},\"pumpMs\":{:.2},\"inputMs\":{:.2}}}",
                        ms(pumped - pump_start), ms(frame_start - pumped)));
                }
            }
            let mut encoder = gpu.device.create_command_encoder(&Default::default());
            capture_and_encode(&mut runtime, index, 1, &stage, &mut encoder, &mut measure)?;
            size = runtime.state.borrow().ready.unwrap_or(size);
            logical = Some(size);
            let now = runtime.state.borrow().field;
            if now != field {
                field = now;
                method.follow(field.map(|field| field.id));
                eprintln!("egret: text field at frame {index} {field:?}");
            }
            let encoded = Instant::now();
            if let Some(post) = post.as_mut() {
                let density = (place.height * factor) as f64 / size.1 as f64;
                post.encode(&gpu.device, &gpu.queue, &mut encoder, &stage, density, factor);
            } else if factor > 1 {
                let resolve = resolve.get_or_insert_with(|| post::Resolve::new(&gpu.device));
                resolve.encode(&gpu.device, &mut encoder, &stage, factor);
            }
            let recorded = Instant::now();
            gpu.queue.submit([encoder.finish()]);
            with_renderer(&runtime, |renderer| renderer.finish_frame(true))?;
            let waited = Instant::now();
            let _ = gpu.device.poll(wgpu::PollType::Wait { submission_index: None, timeout: None });
            measure.gpu.push(waited.elapsed().as_secs_f64() * 1000.0);
            previous = Some(format!("{{\"script\":{:.2},\"record\":{:.2},\"post\":{:.2},\"submit\":{:.2},\"gpuWait\":{:.2}}}",
                measure.capture.last().copied().unwrap_or(0.0), measure.encode.last().copied().unwrap_or(0.0),
                ms(recorded - encoded), ms(waited - recorded), measure.gpu.last().copied().unwrap_or(0.0)));
            measure.frames += 1;
            if measure.first_frame_ms.is_none() {
                measure.first_frame_ms = Some(process_start.elapsed().as_secs_f64() * 1000.0);
                measure.phases.push(("firstFrame", gpu::elapsed_ms(frame_start)));
            }
            if let Some(ctl) = control.as_mut() {
                ctl.completed(measure.frames, || {
                    controlled_picture(&gpu, &runtime, shown_stage(&stage, &post, &resolve, factor), window, place)
                })?;
            }
        }
        measure.window = Some((window, place));
        if let Some(path) = &options.screenshot {
            let shown = shown_stage(&stage, &post, &resolve, factor);
            if place == gpu::Viewport::whole(window) {
                screenshot(path, &gpu.device, &gpu.queue, shown)?;
            } else {
                let bars = runtime.state.borrow().room.as_ref().map_or(0, |room| room.bars);
                screenshot(path, &gpu.device, &gpu.queue, &window_picture(&gpu, shown, window, place, bars))?;
            }
        }
        let close = if control.is_some() {
            control::close_headless(&mut runtime, |_| Ok(()))
        } else { Ok(()) };
        let audio = runtime.state.borrow_mut().audio.finish();
        close.and(audio)
    })();
    if let Some(post) = post.as_ref() {
        measure.post = Some(post.describe());
    }
    let failure = outcome.err();
    let text = report(&options, Some(&gpu), Some(&mut runtime), &measure, logical, stage_size, failure.as_deref());
    finish(&options, text);
    // Release pages while the decoder and device are still alive.
    if let Some(renderer) = runtime.state.borrow_mut().renderer.as_mut() {
        renderer.release_all();
    }
    if failure.is_some() { 1 } else { 0 }
}

/// What a window shows around a stage that does not fill it, and the stage.
fn window_picture(gpu: &gpu::Gpu, shown: &gpu::Stage, window: (u32, u32), place: gpu::Viewport, bars: u32) -> gpu::Stage {
    let picture = gpu::Stage::new(&gpu.device, window.0, window.1, render2d::STAGE_FORMAT);
    let mut encoder = gpu.device.create_command_encoder(&Default::default());
    gpu::Presenter::new(&gpu.device, render2d::STAGE_FORMAT)
        .record(&gpu.device, &gpu.queue, &mut encoder, shown, &picture.view, window, place, bars);
    gpu.queue.submit([encoder.finish()]);
    picture
}

/// Tells the scene what the mouse of a run without a window does. The scale is
/// how many pixels there are to a unit of the stage and to a point.
fn step_mouse(runtime: &mut js::Runtime, mouse: &mut pointer::Mouse, step: pointer::Step, (unit, ratio): ((f64, f64), f64),
    place: pointer::Place, held: u32, measure: &mut Measure) -> Result<(), String> {
    use pointer::Step;
    let mut told = Vec::new();
    match step {
        Step::Move(x, y) | Step::Press(x, y, ..) | Step::Turn(x, y, ..) => {
            mouse.moved((x * unit.0, y * unit.1));
            told.extend(mouse.take_move());
        }
        Step::Leave => told.extend(mouse.leave()),
    }
    if let Step::Press(_, _, button, down) = step {
        told.extend(mouse.press(button, down));
    }
    for told in told {
        let heard = pointer::tell(runtime, told, place, held)?;
        eprintln!("egret: mouse {} ({}, {}) button={} buttons={} heard={heard}", told.kind, told.at.0, told.at.1, told.button, told.buttons);
        measure.mouse_sent += 1;
        measure.mouse_heard += u32::from(heard);
    }
    if let Step::Turn(_, _, dx, dy) = step {
        mouse.turn((dx * ratio, dy * ratio));
    }
    if let Some((at, by)) = mouse.take_turn() {
        let taken = pointer::tell_turn(runtime, at, by, place, held)?;
        eprintln!("egret: wheel ({}, {}) at ({}, {}) taken={taken}", by.0, by.1, at.0, at.1);
        measure.wheel_sent += 1;
        measure.wheel_taken += u32::from(taken);
    }
    Ok(())
}

/// Gives the scene what an input method did, if anything.
fn tell_typing(runtime: &mut js::Runtime, method: &typing::Method, told: Option<typing::Told>, measure: &mut Measure)
    -> Result<(), String> {
    let Some(told) = told.filter(|_| method.types()) else { return Ok(()) };
    measure.typing_sent += 1;
    measure.typing_heard += u32::from(method.tell(runtime, told)?);
    Ok(())
}

struct App {
    options: Options,
    control: Option<control::Control>,
    /// A resize invalidates a paused shot until this surface gets a frame.
    control_drawn: bool,
    /// The window's title: the game's name, or Egret.
    title: String,
    /// The scene's icon.
    icon: Option<PathBuf>,
    /// The design of a game that fills the window.
    fills: Option<(u32, u32)>,
    process_start: Instant,
    frame_interval: Duration,
    runtime: Option<js::Runtime>,
    window: Option<Arc<Window>>,
    gpu: Option<gpu::Gpu>,
    surface: Option<wgpu::Surface<'static>>,
    config: Option<wgpu::SurfaceConfiguration>,
    presenter: Option<gpu::Presenter>,
    stage: Option<gpu::Stage>,
    /// The look for the post chain, or None when it is off.
    look: Option<post::Look>,
    post: Option<post::Post>,
    stage_format: wgpu::TextureFormat,
    /// The supersampling factor in use, and the one the current stage has.
    factor: u32,
    stage_factor: u32,
    /// Frames sampled until automatic supersampling decides.
    adapt: Option<Adapt>,
    /// Where the last frame's time went, and when it ended.
    parts: Option<(FrameParts, Instant)>,
    /// Milliseconds spent on script tasks since the last frame ended.
    pump_ms: f64,
    /// Averages a supersampled stage when the post chain is off.
    resolve: Option<post::Resolve>,
    viewport: Option<gpu::Viewport>,
    logical: Option<(u32, u32)>,
    published: bool,
    epoch: u32,
    tick: u32,
    next_frame: Instant,
    mouse: pointer::Mouse,
    /// How far a page scrolls by one notch of the wheel.
    notch: (f64, f64),
    /// The codes of the keys the scene was told went down and not up.
    keys_down: Vec<String>,
    /// The input method, and where it was told last that the caret is.
    method: typing::Method,
    caret: Option<((i32, i32), (u32, u32))>,
    focused: bool,
    pads: pads::Pads,
    paused: bool,
    /// Hidden behind other windows, as the platform reports it.
    occluded: bool,
    /// Minimised. Windows reports this only as a zero-sized resize and
    /// sends no occlusion event.
    minimized: bool,
    modifiers: winit::keyboard::ModifiersState,
    closing: Option<Instant>,
    measure: Measure,
    failure: Option<String>,
    exit_code: i32,
    /// When to show a window still hidden because the game has not given its
    /// size yet.
    reveal: Option<Instant>,
    /// Wakes the loop when a network event arrives while it waits.
    proxy: EventLoopProxy<()>,
    /// Set once the report is written and the pages are released. Windows
    /// still delivers events after `exit()` is requested; they must not
    /// draw or report again.
    ended: bool,
}

impl App {
    /// Keep in-band control responsive while the operating system has
    /// paused drawing. A closed or minimised surface cannot finish a step.
    fn poll_control(&mut self) -> Result<control::Action, String> {
        use control::Action;
        let Some(ctl) = self.control.as_mut() else { return Ok(Action::Run) };
        let frame = self.measure.frames;
        let ratio = self.window.as_ref().map_or(1.0, |window| window.scale_factor());
        ctl.window_scale(ratio);
        match ctl.poll(&mut self.measure, false)? {
            Action::Run => {
                if self.paused {
                    ctl.interrupt(frame, "The window is hidden")?;
                    return Ok(Action::Wait);
                }
                if let (Some(window), Some(gpu)) = (self.window.as_ref(), self.gpu.as_ref()) {
                    // A paused game may move to a different monitor between
                    // accepting the command and applying it on the next step.
                    if let Some(((width, height), _)) = ctl.resizes().last().copied() {
                        let size = ((width * ratio).round() as u32, (height * ratio).round() as u32);
                        let limits = gpu.device.limits();
                        if !control_extent(size, limits.max_texture_dimension_2d.min(8192), limits.max_buffer_size) {
                            ctl.interrupt(frame, "Requested size exceeds the current display limit")?;
                            return Ok(Action::Wait);
                        }
                        if window.request_inner_size(PhysicalSize::new(size.0, size.1)).is_some() {
                            self.configure();
                            self.layout();
                        }
                        // Dispatch native resize messages before consuming a step.
                        return Ok(Action::Wait);
                    }
                }
                Ok(Action::Run)
            }
            Action::Stop => Ok(Action::Stop),
            Action::Wait => Ok(Action::Wait),
            Action::Inspect(id) => {
                self.measure.post = self.post.as_ref().map(|value| value.describe());
                let text = report(&self.options, self.gpu.as_ref(), self.runtime.as_mut(), &self.measure,
                    self.logical, self.stage.as_ref().map(|s| (s.width, s.height)), self.failure.as_deref());
                ctl.inspect(id, frame, &text)?;
                Ok(Action::Wait)
            }
            Action::Shot(id) => {
                let picture = match (self.gpu.as_ref(), self.runtime.as_ref(), self.stage.as_ref(), self.measure.window) {
                    (Some(gpu), Some(runtime), Some(stage), Some((window, viewport))) if self.control_drawn =>
                        controlled_picture(gpu, runtime, shown_stage(stage, &self.post, &self.resolve, self.stage_factor),
                            window, viewport),
                    _ => Err("No finished frame at this window size".into()),
                };
                ctl.shot(id, frame, picture)?;
                Ok(Action::Wait)
            }
        }
    }

    fn request_close(&mut self, event_loop: &ActiveEventLoop) {
        if self.closing.is_none() {
            self.cancel_touches();
            if let Some(runtime) = self.runtime.as_mut() {
                if !runtime.scene_has("close") { return self.end(event_loop); }
                if let Err(error) = control::begin_window_close(runtime, &mut self.closing) {
                    if self.control.is_some() { self.fail(event_loop, error); } else { self.end(event_loop); }
                }
            } else {
                self.end(event_loop);
            }
        }
    }

    fn fail(&mut self, event_loop: &ActiveEventLoop, error: String) {
        if self.ended {
            return;
        }
        eprintln!("egret: {error}");
        if self.failure.is_none() {
            self.failure = Some(error);
        }
        self.exit_code = 1;
        self.end(event_loop);
    }

    fn end(&mut self, event_loop: &ActiveEventLoop) {
        if self.ended {
            return event_loop.exit();
        }
        self.ended = true;
        if let Some(ctl) = self.control.as_mut() {
            self.measure.control_keys.observe(self.focused, self.paused);
            ctl.cancel(&mut self.measure);
        }
        if let Some(post) = self.post.as_ref() {
            self.measure.post = Some(post.describe());
        }
        let text = report(&self.options, self.gpu.as_ref(), self.runtime.as_mut(), &self.measure, self.logical,
            self.stage.as_ref().map(|s| (s.width, s.height)), self.failure.as_deref());
        finish(&self.options, text);
        if let Some(runtime) = self.runtime.as_mut() {
            if let Some(renderer) = runtime.state.borrow_mut().renderer.as_mut() {
                renderer.release_all();
            }
        }
        event_loop.exit();
    }

    /// Where the stage is in the window, while the scene hears of the mouse.
    fn stage_place(&self) -> Option<pointer::Place> {
        let place = |v: gpu::Viewport| pointer::Place { x: v.x as f64, y: v.y as f64, width: v.width as f64, height: v.height as f64 };
        self.viewport.filter(|_| self.published && !self.paused && self.closing.is_none()).map(place)
    }

    fn tell_mouse(&mut self, told: Option<pointer::Told>) {
        let (Some(told), Some(place), Some(runtime)) = (told, self.stage_place(), self.runtime.as_mut()) else { return };
        let heard = pointer::tell(runtime, told, place, pointer::held(self.modifiers)).unwrap_or(false);
        self.measure.mouse_sent += 1;
        self.measure.mouse_heard += u32::from(heard);
    }

    /// Tells the scene where the mouse went and how far its wheel was turned
    /// since the last time: once a frame, and before anything that comes
    /// after them.
    fn flush_mouse(&mut self) {
        let moved = self.mouse.take_move();
        self.tell_mouse(moved);
        let Some((at, by)) = self.mouse.take_turn() else { return };
        let (Some(place), Some(runtime)) = (self.stage_place(), self.runtime.as_mut()) else { return };
        let taken = pointer::tell_turn(runtime, at, by, place, pointer::held(self.modifiers)).unwrap_or(false);
        self.measure.wheel_sent += 1;
        self.measure.wheel_taken += u32::from(taken);
    }

    /// Gives the window the shape of the mouse that the game asked for.
    fn show_cursor(&mut self) {
        let (Some(runtime), Some(window)) = (self.runtime.as_ref(), self.window.as_ref()) else { return };
        let mut state = runtime.state.borrow_mut();
        if !std::mem::take(&mut state.cursor_asked) {
            return;
        }
        let name = state.cursor.as_deref().unwrap_or("auto");
        window.set_cursor_visible(name != "none");
        window.set_cursor(name.parse::<CursorIcon>().unwrap_or_default());
    }

    /// Has the input method of the system type in the text field that the
    /// game has open, where its caret is. A password is typed without one.
    fn guide_typing(&mut self) {
        let (Some(runtime), Some(window), Some(place), Some(logical)) =
            (self.runtime.as_ref(), self.window.as_ref(), self.stage_place(), self.logical) else { return };
        let field = runtime.state.borrow().field.filter(|_| self.focused);
        let typed = self.method.types();
        if self.method.follow(field.map(|field| field.id)) {
            if typed {
                window.set_ime_allowed(false);
                typing::forget();
            }
            window.set_ime_allowed(field.is_some());
            self.caret = None;
        }
        let caret = field.map(|field| field.seen(place, logical));
        if self.caret != caret {
            self.caret = caret;
            if let Some((corner, size)) = caret {
                window.set_ime_cursor_area(PhysicalPosition::<i32>::from(corner), PhysicalSize::<u32>::from(size));
            }
        }
    }

    fn tell_typing(&mut self, told: Option<typing::Told>) {
        if let Some(runtime) = self.runtime.as_mut().filter(|_| self.focused && self.published && !self.paused) {
            let _ = tell_typing(runtime, &self.method, told, &mut self.measure);
        }
    }

    /// Words that the input method let go of are gone before anything else
    /// happens.
    fn settle_typing(&mut self) {
        let told = self.method.settle();
        self.tell_typing(told);
    }

    fn cancel_touches(&mut self) {
        self.mouse.cancel();
        if let Some(runtime) = self.runtime.as_mut() {
            if self.published {
                let _ = runtime.call_void("EgretDesktopScene", "cancelTouches", &[]);
            }
        }
    }

    /// Find where the stage is in the window; a new place retires contacts
    /// and the stage.
    fn layout(&mut self) {
        let (Some(window), Some(runtime), Some(logical)) = (self.window.as_ref(), self.runtime.as_ref(), self.logical) else {
            return;
        };
        // Lay out in the configured surface, not the requested window size:
        // after a resize request the window may report its new size before
        // the surface has been reconfigured for it.
        let size = self.config.as_ref().map(|config| (config.width, config.height)).unwrap_or_else(|| {
            let size = window.inner_size();
            (size.width, size.height)
        });
        let viewport = place_stage(runtime, logical, size, window.scale_factor());
        self.measure.window = viewport.map(|place| (size, place));
        if viewport != self.viewport {
            self.viewport = viewport;
            self.control_drawn = false;
            self.cancel_touches();
            self.stage = None;
        }
        let (Some(gpu), Some(viewport)) = (self.gpu.as_ref(), self.viewport) else { return };
        if self.stage.is_none() {
            let output = (viewport.width, viewport.height);
            let factor = stage_factor(self.factor, output, gpu.device.limits().max_texture_dimension_2d);
            self.stage = Some(gpu::Stage::new(&gpu.device, output.0 * factor, output.1 * factor, self.stage_format));
            self.stage_factor = factor;
            self.measure.supersample = Some((factor, output));
            if self.post.is_none() && factor > 1 && self.resolve.is_none() {
                self.resolve = Some(post::Resolve::new(&gpu.device));
            }
            let resolved = self.post.is_none() && factor > 1;
            self.measure.stage_bytes = self.stage.as_ref().map(|stage| stage_bytes(stage, self.stage_format, output, resolved));
        }
    }

    /// Pause the game while its window cannot be seen, and resume it after.
    fn update_hidden(&mut self) {
        let hidden = self.occluded || self.minimized;
        if let Some(runtime) = self.runtime.as_mut() {
            if self.published && hidden != self.paused {
                if let Some(ctl) = self.control.as_mut() {
                    self.measure.control_keys.observe(self.focused, hidden);
                    if hidden { let _ = ctl.blur(runtime, &mut self.measure); }
                }
                let method = if hidden { "pause" } else { "resume" };
                if runtime.call_void("EgretDesktopScene", method, &[]).is_ok() {
                    self.paused = hidden;
                    runtime.state.borrow().audio.set_active(!hidden);
                    self.next_frame = Instant::now();
                    // A paused game lets go of its keys and of the mouse; a
                    // resumed one is told of the pads again.
                    self.keys_down.clear();
                    self.modifiers = ModifiersState::empty();
                    self.mouse.cancel();
                    self.pads.changed = true;
                }
            }
        }
    }

    fn configure(&mut self) {
        let (Some(window), Some(gpu), Some(surface)) = (self.window.as_ref(), self.gpu.as_ref(), self.surface.as_ref()) else {
            return;
        };
        let size = window.inner_size();
        if size.width == 0 || size.height == 0 {
            return;
        }
        let config = match self.config.take() {
            Some(mut config) => {
                config.width = size.width;
                config.height = size.height;
                config
            }
            None => {
                let linear = self.options.linear_swapchain.unwrap_or(gpu.info.backend == wgpu::Backend::Gl);
                match gpu::surface_config(surface, &gpu.adapter, size.width, size.height, self.options.vsync, linear) {
                    Some(config) => config,
                    None => return,
                }
            }
        };
        surface.configure(&gpu.device, &config);
        self.measure.swapchain = Some(format!("{{\"format\":{},\"encode\":{}}}",
            json::quote(&format!("{:?}", config.format)),
            json::quote(if gpu::is_srgb(config.format) { "surface" } else { "shader" })));
        if self.presenter.as_ref().is_none_or(|presenter| presenter.encode == gpu::is_srgb(config.format)) {
            let started = Instant::now();
            self.presenter = Some(gpu::Presenter::new(&gpu.device, config.format));
            self.measure.present_pipeline_ms.get_or_insert(gpu::elapsed_ms(started));
        }
        self.config = Some(config);
    }

    /// Once enough frames are sampled, let automatic supersampling fall back
    /// to one if they could not keep up. The stage is rebuilt for the next
    /// frame; text keeps the density it started with.
    fn adapt_supersampling(&mut self) {
        if self.adapt.as_ref().is_none_or(|adapt| adapt.intervals.len() < ADAPT_SAMPLES) {
            return;
        }
        let Some(adapt) = self.adapt.take() else { return };
        let refresh = self.window.as_ref().and_then(|window| window.current_monitor())
            .and_then(|monitor| monitor.refresh_rate_millihertz())
            .filter(|_| self.options.vsync)
            .map_or(0.0, |millihertz| 1_000_000.0 / millihertz as f64);
        let expected = ms(self.frame_interval).max(refresh);
        if self.stage_factor > 1 && falls_behind(&adapt.intervals, &adapt.cpu, expected) {
            let (interval, cpu) = (median(&adapt.intervals), median(&adapt.cpu));
            eprintln!("egret: supersampling falls back to 1: frames took {interval:.1} ms against {expected:.1} ms");
            self.measure.fallback = Some(format!(
                "{{\"frame\":{},\"intervalMs\":{interval:.2},\"cpuMs\":{cpu:.2},\"expectedMs\":{expected:.2}}}", self.tick));
            self.factor = 1;
            self.stage = None;
            self.resolve = None;
        }
    }

    fn draw(&mut self, event_loop: &ActiveEventLoop) {
        if !self.published || self.paused || self.closing.is_some() {
            return;
        }
        self.adapt_supersampling();
        self.layout();
        let (Some(runtime), Some(gpu), Some(surface), Some(stage), Some(viewport), Some(logical)) =
            (self.runtime.as_mut(), self.gpu.as_ref(), self.surface.as_ref(), self.stage.as_ref(), self.viewport,
            self.logical) else {
            return;
        };
        if let Some(loss) = gpu.loss() {
            return self.fail(event_loop, loss);
        }
        if let Some(ctl) = self.control.as_mut() {
            let ratio = self.window.as_ref().map_or(1.0, |window| window.scale_factor());
            if let Err(error) = control_input(ctl, runtime, &mut self.measure, logical, viewport, ratio) {
                return self.fail(event_loop, error);
            }
        }
        let frame_start = Instant::now();
        let mut encoder = gpu.device.create_command_encoder(&Default::default());
        let index = self.tick;
        if let Err(error) = capture_and_encode(runtime, index, self.epoch, stage, &mut encoder, &mut self.measure) {
            return self.fail(event_loop, error);
        }
        // The stage of a game that fills the window has another size since the
        // window has.
        let logical = runtime.state.borrow().ready.unwrap_or(logical);
        self.logical = Some(logical);
        let script = self.measure.capture.last().copied().unwrap_or(0.0);
        self.tick += 1;
        let factor = self.stage_factor;
        if let Some(post) = self.post.as_mut() {
            let density = (viewport.height * factor) as f64 / logical.1.max(1) as f64;
            post.encode(&gpu.device, &gpu.queue, &mut encoder, stage, density, factor);
        } else if let (Some(resolve), true) = (self.resolve.as_mut(), factor > 1) {
            resolve.encode(&gpu.device, &mut encoder, stage, factor);
        }
        let shown = shown_stage(stage, &self.post, &self.resolve, factor);
        let recorded = Instant::now();
        let texture = match surface.get_current_texture() {
            wgpu::CurrentSurfaceTexture::Success(texture) | wgpu::CurrentSurfaceTexture::Suboptimal(texture) => Some(texture),
            wgpu::CurrentSurfaceTexture::Outdated | wgpu::CurrentSurfaceTexture::Lost => {
                self.config.as_ref().map(|config| surface.configure(&gpu.device, config));
                None
            }
            _ => None,
        };
        let acquired = Instant::now();
        if let Some(texture) = texture.as_ref() {
            let view = texture.texture.create_view(&Default::default());
            if let Some(presenter) = self.presenter.as_mut() {
                let target = (texture.texture.width(), texture.texture.height());
                let bars = runtime.state.borrow().room.as_ref().map_or(0, |room| room.bars);
                presenter.record(&gpu.device, &gpu.queue, &mut encoder, shown, &view, target, viewport, bars);
            }
        }
        gpu.queue.submit([encoder.finish()]);
        if let Some(renderer) = runtime.state.borrow_mut().renderer.as_mut() {
            renderer.finish_frame(true);
        }
        let submitted = Instant::now();
        if let Some(texture) = texture {
            gpu.queue.present(texture);
        }
        let _ = gpu.device.poll(wgpu::PollType::Poll);
        let ended = Instant::now();
        let parts = FrameParts {
            script,
            record: (ms(recorded - frame_start) - script).max(0.0),
            acquire: ms(acquired - recorded),
            submit: ms(submitted - acquired),
            present: ms(ended - submitted),
        };
        if let Some(last) = self.measure.last_frame.replace(frame_start) {
            let interval = ms(frame_start - last);
            self.measure.interval.push(interval);
            if let Some((previous, previous_end)) = self.parts {
                if interval > STALL_MS && self.measure.stalls.len() < MAX_STALLS {
                    self.measure.stalls.push(format!(
                        "{{\"frame\":{index},\"intervalMs\":{interval:.2},\"previous\":{},\"betweenMs\":{:.2},\"pumpMs\":{:.2}}}",
                        previous.json(), ms(frame_start - previous_end), self.pump_ms));
                }
                if let Some(adapt) = self.adapt.as_mut() {
                    adapt.seen += 1;
                    if adapt.seen > ADAPT_SKIP {
                        adapt.intervals.push(interval);
                        adapt.cpu.push(previous.cpu());
                    }
                }
            }
        }
        self.parts = Some((parts, ended));
        self.pump_ms = 0.0;
        self.measure.frames += 1;
        if self.measure.first_frame_ms.is_none() {
            self.measure.first_frame_ms = Some(self.process_start.elapsed().as_secs_f64() * 1000.0);
            self.measure.phases.push(("firstFrame", gpu::elapsed_ms(frame_start)));
        }
        if let Some(ctl) = self.control.as_mut() {
            self.control_drawn = true;
            let window = self.measure.window.map_or((viewport.width, viewport.height), |(size, _)| size);
            if let Err(error) = ctl.completed(self.measure.frames, || controlled_picture(gpu, runtime, shown, window, viewport)) {
                return self.fail(event_loop, error);
            }
        }
        if self.reveal.take().is_some() {
            if let Some(window) = self.window.as_ref() {
                window.set_visible(true);
            }
        }
        if self.options.frames.is_some_and(|frames| self.measure.frames >= frames) {
            if let Some(path) = self.options.screenshot.clone() {
                if let Err(error) = screenshot(&path, &gpu.device, &gpu.queue, shown) {
                    return self.fail(event_loop, error);
                }
            }
            self.end(event_loop);
        }
    }

    fn key(&mut self, event: &winit::event::KeyEvent, synthetic: bool) {
        let winit::keyboard::PhysicalKey::Code(code) = event.physical_key else { return };
        let code = dom_code(code);
        let down = event.state == ElementState::Pressed;
        let mut key = dom_key(&event.logical_key);
        // An input method may type something else than what is on the key.
        let typed = if down { typing::direct::take() } else { None };
        let typed = typed.filter(|text| *text != key || text.chars().nth(1).is_some());
        if typed.is_some() {
            key = "Process".to_string();
        }
        let held = self.keys_down.iter().position(|held| *held == code);
        // On focus winit presses the keys already held, which the game never
        // saw go down. Only a key the scene holds is released.
        if !accept_key(down, event.repeat, synthetic, held.is_some(), self.focused)
            || !self.published || self.paused || self.closing.is_some() {
            return;
        }
        self.flush_mouse();
        self.settle_typing();
        match (down, held) {
            (true, None) => self.keys_down.push(code.clone()),
            (false, Some(at)) => {
                self.keys_down.swap_remove(at);
            }
            _ => {}
        }
        self.send_key(&code, &key, down, event.repeat);
        self.tell_typing(typed.map(typing::Told::Typed));
    }

    fn send_key(&mut self, code: &str, key: &str, down: bool, repeat: bool) {
        let Some(runtime) = self.runtime.as_mut() else { return };
        let phase = if down { "down" } else { "up" };
        let sample = key_sample(code, key, self.modifiers, repeat);
        let taken = runtime.call_bool("EgretDesktopScene", "keyEvent", &[js::Arg::Text(phase.into()), js::Arg::Json(sample)])
            .unwrap_or(false);
        self.measure.keys_sent += 1;
        self.measure.keys_taken += u32::from(taken);
    }

    /// A window that loses focus never hears the releases of the keys held:
    /// let go of every key the scene holds.
    fn release_keys(&mut self) {
        for code in std::mem::take(&mut self.keys_down) {
            self.send_key(&code, &key_of_code(&code), false, false);
        }
    }

    fn focus(&mut self, focused: bool) {
        if self.focused == focused { return; }
        self.focused = focused;
        self.pads.changed = true;
        if self.control.is_some() {
            self.measure.control_keys.observe(focused, self.paused);
        }
        if focused {
            if let (Some(ctl), Some(runtime)) = (self.control.as_mut(), self.runtime.as_mut()) {
                let _ = ctl.regain(runtime, &mut self.measure);
            }
            self.notch = pointer::notch();
        } else {
            self.modifiers = ModifiersState::empty();
            self.flush_mouse();
            let cancelled = self.mouse.cancel();
            self.tell_mouse(cancelled);
            let left = self.mouse.leave();
            self.tell_mouse(left);
            self.release_keys();
            if let (Some(ctl), Some(runtime)) = (self.control.as_mut(), self.runtime.as_mut()) {
                let _ = ctl.blur(runtime, &mut self.measure);
            }
        }
        self.guide_typing();
    }

    /// Gives the scene the pads as they are now, at rest without focus, as a
    /// browser gives a page in the background none of their presses.
    fn send_pads(&mut self) {
        self.pads.changed = false;
        if !self.pads.reading() {
            return;
        }
        let pads = self.pads.read();
        self.measure.pad_most = self.pads.most;
        let json = pads::to_json(&pads, !self.focused);
        let Some(runtime) = self.runtime.as_mut() else { return };
        if runtime.call_void("EgretDesktopScene", "gamepads", &[js::Arg::Json(json)]).is_ok() {
            self.measure.pad_updates += 1;
        }
    }
}

/// A key already held when focus returns must not start a new action. Ignore
/// both the synthetic press and subsequent auto-repeats until a fresh press.
fn accept_key(down: bool, repeat: bool, synthetic: bool, held: bool, focused: bool) -> bool {
    focused && if down { !synthetic && (!repeat || held) } else { held }
}

/// The DOM `code` of a key: winit names its key codes as the web does, but
/// for the logo keys.
fn dom_code(code: winit::keyboard::KeyCode) -> String {
    match format!("{code:?}").as_str() {
        "SuperLeft" => "MetaLeft".to_string(),
        "SuperRight" => "MetaRight".to_string(),
        other => other.to_string(),
    }
}

/// A key as the scene's `keyEvent` takes it.
fn key_sample(code: &str, key: &str, modifiers: winit::keyboard::ModifiersState, repeat: bool) -> String {
    format!("{{\"code\":{},\"key\":{},\"shiftKey\":{},\"altKey\":{},\"ctrlKey\":{},\"metaKey\":{},\"repeat\":{}}}",
        json::quote(code), json::quote(key), modifiers.shift_key(), modifiers.alt_key(), modifiers.control_key(),
        modifiers.super_key(), repeat)
}

/// The modifier that a key is, or none.
fn modifier_of(code: &str) -> ModifiersState {
    match code {
        "ShiftLeft" | "ShiftRight" => ModifiersState::SHIFT,
        "ControlLeft" | "ControlRight" => ModifiersState::CONTROL,
        "AltLeft" | "AltRight" => ModifiersState::ALT,
        "MetaLeft" | "MetaRight" => ModifiersState::SUPER,
        _ => ModifiersState::empty(),
    }
}

/// The DOM `key` of a scripted key and of a release on losing focus: the
/// unshifted text of a letter, a digit or Space, a modifier's name, or else
/// the code itself, as for the arrows, Enter and Escape.
fn key_of_code(code: &str) -> String {
    if let Some(letter) = code.strip_prefix("Key").filter(|rest| rest.len() == 1) {
        return letter.to_ascii_lowercase();
    }
    if let Some(digit) = code.strip_prefix("Digit").filter(|rest| rest.len() == 1) {
        return digit.to_string();
    }
    match code {
        "Space" => " ",
        "ShiftLeft" | "ShiftRight" => "Shift",
        "ControlLeft" | "ControlRight" => "Control",
        "AltLeft" | "AltRight" => "Alt",
        "MetaLeft" | "MetaRight" => "Meta",
        other => other,
    }
    .to_string()
}

/// The DOM `key` value of a key: the text it types, or the name the web
/// gives it. Keyboard input refuses a sample without one.
fn dom_key(key: &winit::keyboard::Key) -> String {
    use winit::keyboard::{Key, NamedKey};
    let value = match key {
        Key::Character(text) => text.to_string(),
        Key::Named(NamedKey::Space) => " ".to_string(),
        Key::Named(NamedKey::Super) => "Meta".to_string(),
        Key::Named(named) => format!("{named:?}"),
        Key::Dead(_) => "Dead".to_string(),
        Key::Unidentified(_) => "Unidentified".to_string(),
    };
    let units = value.encode_utf16().count();
    if units == 0 || units > 128 { "Unidentified".to_string() } else { value }
}

impl ApplicationHandler for App {
    fn resumed(&mut self, event_loop: &ActiveEventLoop) {
        if self.window.is_some() {
            return;
        }
        // Hidden until the game gives its size, so that the window opens once,
        // at that size. A game that fills the window is made for the size that
        // it has from the start.
        let attributes = Window::default_attributes().with_title(self.title.as_str()).with_visible(false);
        let attributes = if self.control.is_some() { attributes.with_active(false) } else { attributes };
        let attributes = match self.fills {
            Some(design) => {
                let monitor = event_loop.primary_monitor().or_else(|| event_loop.available_monitors().next());
                attributes.with_inner_size(opening_size(design, monitor.map(|monitor| (monitor.size(), monitor.scale_factor())),
                    self.options.scale.max(1.0)))
            }
            None => attributes.with_inner_size(winit::dpi::LogicalSize::new(960.0, 640.0)),
        };
        let started = Instant::now();
        let window = match event_loop.create_window(attributes) {
            Ok(window) => Arc::new(window),
            Err(error) => return self.fail(event_loop, format!("window: {error}")),
        };
        self.focused = control::foreground(&window);
        if self.control.is_some() {
            self.measure.control_keys.attach(&window);
            self.measure.control_keys.observe(self.focused, self.paused);
        }
        icon::show_on(&window, self.icon.as_deref());
        self.reveal = Some(Instant::now() + Duration::from_secs(3));
        self.measure.phases.push(("window", gpu::elapsed_ms(started)));
        let started = Instant::now();
        match gpu::open(self.options.backend, self.options.software, self.options.compiler, self.options.power,
            Some(&window)) {
            Ok((gpu, surface)) => {
                self.measure.phases.push(("gpuOpen", gpu::elapsed_ms(started)));
                eprintln!("egret: {:?} adapter {} ({:?})", gpu.info.backend, gpu.info.name, gpu.info.device_type);
                let (post, format) = open_post(self.look, &gpu, &mut self.measure);
                self.post = post;
                self.stage_format = format;
                let library = open_pipelines(&gpu, format, self.options.warm_pipelines, &mut self.measure);
                // The game's text is drawn at the density the stage will
                // first have, so the script starts once the window knows its
                // monitor's scale.
                let density = text_density(self.factor, self.options.scale.max(1.0) * window.scale_factor());
                self.measure.text_density = Some(density);
                let started = Instant::now();
                let size = window.inner_size();
                let room = self.fills.map(|_| room::Room::new((size.width, size.height), window.scale_factor()));
                let runtime = match load_runtime(&self.options, density, gpu.world3d, room) {
                    Ok(runtime) => runtime,
                    Err(error) => {
                        self.window = Some(window);
                        return self.fail(event_loop, error);
                    }
                };
                self.measure.phases.push(("runtime", gpu::elapsed_ms(started)));
                if let Some(network) = runtime.state.borrow().network.as_ref() {
                    let proxy = self.proxy.clone();
                    network.set_waker(Box::new(move || {
                        let _ = proxy.send_event(());
                    }));
                }
                let started = Instant::now();
                let mut renderer = render2d::Renderer2D::new(gpu.device.clone(), gpu.queue.clone(), format, shader_threads(&self.options, &gpu, true));
                if let Some(library) = library {
                    renderer.enable_world(library);
                }
                runtime.state.borrow_mut().renderer = Some(renderer);
                self.measure.phases.push(("renderer", gpu::elapsed_ms(started)));
                runtime.state.borrow_mut().clipboard = clipboard::Clipboard::of(&window);
                typing::direct::listen("WinitView");
                self.runtime = Some(runtime);
                self.gpu = Some(gpu);
                self.surface = surface;
            }
            Err(error) => {
                self.window = Some(window);
                return self.fail(event_loop, error);
            }
        }
        self.window = Some(window);
        let started = Instant::now();
        self.configure();
        self.measure.phases.push(("surface", gpu::elapsed_ms(started)));
    }

    fn window_event(&mut self, event_loop: &ActiveEventLoop, _id: WindowId, event: WindowEvent) {
        if self.ended {
            return;
        }
        match event {
            WindowEvent::CloseRequested => {
                self.request_close(event_loop);
            }
            WindowEvent::Resized(size) => {
                self.minimized = size.width == 0 || size.height == 0;
                self.configure();
                self.layout();
                self.update_hidden();
            }
            WindowEvent::ScaleFactorChanged { .. } => {
                self.configure();
                self.layout();
            }
            WindowEvent::ModifiersChanged(modifiers) => {
                self.flush_mouse();
                // On Windows this can precede Focused(true). Keep the
                // current physical modifiers, never the previous press list.
                self.modifiers = modifiers.state();
            }
            WindowEvent::CursorMoved { position, .. } => {
                // The wheel turned where the mouse was.
                if self.mouse.is_turned() {
                    self.flush_mouse();
                }
                self.mouse.moved((position.x, position.y));
            }
            WindowEvent::CursorLeft { .. } => {
                self.flush_mouse();
                let left = self.mouse.leave();
                self.tell_mouse(left);
            }
            WindowEvent::MouseInput { state, button, .. } => {
                self.flush_mouse();
                self.settle_typing();
                let told = self.mouse.press(button, state == ElementState::Pressed);
                self.tell_mouse(told);
            }
            WindowEvent::MouseWheel { delta, .. } => {
                let scale = self.window.as_ref().map_or(1.0, |window| window.scale_factor());
                self.mouse.turn(pointer::scrolled(delta, scale, self.notch, self.modifiers.shift_key()));
            }
            WindowEvent::Focused(focused) => self.focus(focused && self.window.as_ref().is_some_and(|w| control::foreground(w))),
            WindowEvent::KeyboardInput { event, is_synthetic, .. } => {
                if self.focused && !self.window.as_ref().is_some_and(|w| control::foreground(w)) {
                    self.focus(false);
                }
                self.key(&event, is_synthetic);
            }
            WindowEvent::Ime(event) if self.focused => {
                let told = self.method.hear(event);
                self.tell_typing(told);
            }
            WindowEvent::Occluded(occluded) => {
                self.occluded = occluded;
                self.update_hidden();
            }
            WindowEvent::RedrawRequested => {}
            _ => {}
        }
    }

    fn about_to_wait(&mut self, event_loop: &ActiveEventLoop) {
        if self.ended {
            return;
        }
        if let Some(window) = self.window.as_ref() {
            self.focus(control::foreground(window));
        }
        let Some(runtime) = self.runtime.as_mut() else { return };
        let started = Instant::now();
        runtime.pump();
        self.pump_ms += ms(started.elapsed());
        let (failure, ready, closed) = {
            let state = runtime.state.borrow();
            (state.failure.clone(), state.ready, state.closed.clone())
        };
        if let Some(failure) = failure {
            return self.fail(event_loop, failure);
        }
        if let Some(started) = self.closing {
            match control::window_close_complete(closed.is_some(), started.elapsed(), self.control.is_some()) {
                Ok(true) => return self.end(event_loop),
                Err(error) => return self.fail(event_loop, error),
                Ok(false) => {}
            }
            event_loop.set_control_flow(ControlFlow::WaitUntil(Instant::now() + Duration::from_millis(5)));
            return;
        }
        // A game slow to start or to draw its first frame still shows its window.
        if self.reveal.is_some_and(|due| Instant::now() >= due) {
            self.reveal = None;
            if let Some(window) = self.window.as_ref() {
                window.set_visible(true);
            }
        }
        if !self.published {
            if let (Some(size), Some(_)) = (ready, self.gpu.as_ref()) {
                self.logical = Some(size);
                self.measure.ready_ms = Some(self.process_start.elapsed().as_secs_f64() * 1000.0);
                if let Some(window) = self.window.as_ref() {
                    if self.fills.is_none() {
                        let monitor = window.current_monitor().map(|monitor| (monitor.size(), window.scale_factor()));
                        let _ = window.request_inner_size(opening_size(size, monitor, self.options.scale.max(1.0)));
                    }
                    // Shown once its first frame is presented: building the
                    // pipelines can take a third of a second, during which
                    // a shown window would be white.
                    if self.reveal.is_some() {
                        self.reveal = Some(Instant::now() + Duration::from_millis(1500));
                    }
                }
                self.layout();
                let runtime = self.runtime.as_mut().unwrap();
                let started = Instant::now();
                if let Err(error) = publish(runtime, true) {
                    return self.fail(event_loop, error);
                }
                self.measure.phases.push(("publish", gpu::elapsed_ms(started)));
                self.published = true;
                self.measure.published_ms = Some(self.process_start.elapsed().as_secs_f64() * 1000.0);
                self.next_frame = Instant::now();
            }
        }
        // Emoji from the character viewer and dictation come without a key.
        self.settle_typing();
        self.tell_typing(typing::direct::take().map(typing::Told::Typed));
        self.pads.poll();
        if self.published && !self.paused && self.pads.changed {
            self.send_pads();
        }
        let mut running = self.published && !self.paused;
        if self.published && self.control.is_some() {
            match self.poll_control() {
                Ok(control::Action::Run) => {}
                Ok(control::Action::Stop) => {
                    self.request_close(event_loop);
                    event_loop.set_control_flow(ControlFlow::Poll);
                    return;
                }
                Ok(_) => running = false,
                Err(error) => return self.fail(event_loop, error),
            }
        }
        let now = Instant::now();
        if running && now >= self.next_frame {
            self.next_frame += self.frame_interval;
            if now > self.next_frame + self.frame_interval * 4 {
                self.next_frame = now + self.frame_interval;
            }
            self.flush_mouse();
            self.draw(event_loop);
            self.show_cursor();
            self.guide_typing();
        }
        let Some(runtime) = self.runtime.as_ref() else { return };
        let state = runtime.state.borrow();
        if state.assets.has_completions() {
            event_loop.set_control_flow(ControlFlow::Poll);
            return;
        }
        let mut wake = if running { Some(self.next_frame) } else { None };
        if self.control.is_some() {
            let inbox = Instant::now() + Duration::from_millis(10);
            wake = Some(wake.map_or(inbox, |w| w.min(inbox)));
        }
        if let Some(due) = state.next_timer() {
            let at = state.start + Duration::from_millis(due);
            wake = Some(wake.map_or(at, |w| w.min(at)));
        }
        if let Some(at) = self.reveal {
            wake = Some(wake.map_or(at, |w| w.min(at)));
        }
        event_loop.set_control_flow(match wake {
            Some(at) => ControlFlow::WaitUntil(at),
            None => ControlFlow::WaitUntil(Instant::now() + Duration::from_millis(50)),
        });
    }
}

fn main() {
    let process_start = Instant::now();
    let options = parse_options();
    // Before any graphics library loads.
    if let Err(error) = libraries::configure(options.library_dirs.clone()) {
        eprintln!("egret: library search: {error}");
        std::process::exit(2);
    }
    if let Some(dir) = options.check_fixtures.as_ref() {
        let code = match gpu::open(options.backend, options.software, options.compiler, options.power, None) {
            Ok((gpu, _)) => {
                println!("{:?} adapter {} ({:?})", gpu.info.backend, gpu.info.name, gpu.info.device_type);
                match fixtures::run(dir, &gpu.device, &gpu.queue, options.shader_threads == Some(false)) {
                    Ok(summary) => {
                        println!("{summary}");
                        0
                    }
                    Err(error) => {
                        eprintln!("egret: fixture check failed: {error}");
                        1
                    }
                }
            }
            Err(error) => {
                eprintln!("egret: {error}");
                1
            }
        };
        std::process::exit(code);
    }
    let scene_file = read_scene_file(&options.scene);
    if options.webgpu || scene_file.webgpu {
        std::process::exit(if options.headless { webgpu::run_headless(options, scene_file, process_start) }
            else { webgpu::run_window(options, scene_file, process_start) });
    }
    if options.headless {
        std::process::exit(run_headless(options, process_start));
    }
    let (look, mode) = post_look(&options, &scene_file).and_then(|look| Ok((look, supersample(&options, &scene_file)?)))
        .unwrap_or_else(|error| {
            eprintln!("egret: {error}");
            std::process::exit(1)
        });
    let frame_rate = scene_file.frame_rate;
    let title = scene_file.title.clone().unwrap_or_else(|| "Egret".to_string());
    let icon = scene_file.icon.clone();
    let fills = scene_file.fills;
    let event_loop = EventLoop::new().unwrap_or_else(|error| {
        eprintln!("egret: event loop: {error}");
        std::process::exit(1)
    });
    let pads = pads::Pads::open();
    let (pad_reader, pad_error) = (Some(if pads.reading() { "gilrs" } else { "none" }), pads.error.clone());
    let control = control::Control::open(&options).unwrap_or_else(|error| {
        eprintln!("egret: {error}");
        std::process::exit(1)
    });
    let mut app = App {
        control, control_drawn: false,
        options, title, icon, fills, process_start, frame_interval: Duration::from_secs_f64(1.0 / frame_rate), runtime: None,
        window: None, gpu: None, surface: None, config: None, presenter: None, stage: None, look, post: None,
        stage_format: render2d::STAGE_FORMAT, factor: mode.factor(), stage_factor: 1,
        adapt: (mode == Supersample::Auto).then(Adapt::default), parts: None, pump_ms: 0.0, resolve: None,
        viewport: None, logical: None, published: false, epoch: 1, tick: 0, next_frame: Instant::now(),
        mouse: pointer::Mouse::default(), notch: pointer::notch(), keys_down: Vec::new(),
        method: typing::Method::default(), caret: None, focused: false, pads, paused: false, occluded: false, minimized: false,
        modifiers: Default::default(),
        closing: None, measure: Measure { supersample_mode: Some(mode.name()), pad_reader, pad_error, ..Measure::default() },
        failure: None, exit_code: 0, ended: false, reveal: None, proxy: event_loop.create_proxy(),
    };
    if let Err(error) = event_loop.run_app(&mut app) {
        eprintln!("egret: {error}");
        app.exit_code = 1;
    }
    let code = app.exit_code;
    let failure = app.failure.take().filter(|_| app.options.dialog);
    let title = std::mem::take(&mut app.title);
    drop(app);
    if let Some(failure) = failure {
        show_failure(&failure, &title);
    }
    std::process::exit(code);
}

/// A player who starts the game from Steam or a shortcut has no console, so a
/// window run that fails says why in a dialog, after its window has closed.
/// Other systems keep the reason in standard error and the run report.
#[cfg(windows)]
fn show_failure(message: &str, title: &str) {
    use windows::core::PCWSTR;
    use windows::Win32::UI::WindowsAndMessaging::{MessageBoxW, MB_ICONERROR, MB_OK, MB_SETFOREGROUND, MB_TOPMOST};
    use windows::Win32::Globalization::GetUserDefaultUILanguage;
    // SAFETY: no arguments; reads the user's display language.
    let chinese = unsafe { GetUserDefaultUILanguage() } & 0x3ff == 0x04;
    let text = dialog_text(message, chinese);
    let wide = |text: &str| text.encode_utf16().chain(std::iter::once(0)).collect::<Vec<u16>>();
    let (text, title) = (wide(&text), wide(title));
    // SAFETY: both strings end in NUL and outlive the call.
    unsafe {
        let _ = MessageBoxW(None, PCWSTR(text.as_ptr()), PCWSTR(title.as_ptr()),
            MB_OK | MB_ICONERROR | MB_SETFOREGROUND | MB_TOPMOST);
    }
}

#[cfg(not(windows))]
fn show_failure(_message: &str, _title: &str) {}

/// What a failure dialog says: the explanation in Chinese for a player whose
/// system is in Chinese, then the error without the script's stack, which
/// stays in standard error and the report.
#[cfg_attr(not(any(windows, test)), allow(dead_code))]
fn dialog_text(message: &str, chinese: bool) -> String {
    let message = match message.strip_prefix(js::WORLD3D_NEEDED) {
        Some(rest) if chinese => format!("{}{rest}", js::WORLD3D_NEEDED_ZH),
        _ => match message.strip_prefix(gpu::GPU_LOST) {
            Some(rest) if chinese => format!("{}{rest}", gpu::GPU_LOST_ZH),
            _ => message.to_string(),
        },
    };
    let lines: Vec<&str> = message.lines().filter(|line| !line.trim_start().starts_with("at ")).collect();
    let text = lines.join("\n");
    let mut short: String = text.trim_end().chars().take(1200).collect();
    if short.len() < text.trim_end().len() {
        short.push('\u{2026}');
    }
    short
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn control_pictures_fit_the_device_the_pixel_budget_and_padded_rows() {
        assert!(control_extent((3840, 2160), 8192, 256 << 20));
        assert!(!control_extent((0, 240), 8192, 256 << 20));
        assert!(!control_extent((8193, 1), 8192, 256 << 20));
        assert!(!control_extent((8192, 8192), 8192, 256 << 20));
        assert!(control_extent((65, 2), 256, 1024));
        assert!(!control_extent((65, 2), 256, 1023));
        assert!(!control_extent((u32::MAX, u32::MAX), u32::MAX, u64::MAX));
    }

    #[test]
    fn a_shipped_game_finds_its_scene_beside_it_or_in_its_bundle() {
        let dir = std::env::temp_dir().join(format!("egret-shipped-scene-{}", std::process::id()));
        let macos = dir.join("Kite.app").join("Contents").join("MacOS");
        std::fs::create_dir_all(&macos).unwrap();
        // Nothing found: the folder beside the executable is named.
        assert_eq!(shipped_scene(&macos), macos.join("scene"));
        let resources = dir.join("Kite.app").join("Contents").join("Resources").join("scene");
        std::fs::create_dir_all(&resources).unwrap();
        if cfg!(target_os = "macos") {
            assert_eq!(shipped_scene(&macos), resources);
        } else {
            assert_eq!(shipped_scene(&macos), macos.join("scene"));
        }
        // A scene beside the executable comes first.
        std::fs::create_dir_all(macos.join("scene")).unwrap();
        assert_eq!(shipped_scene(&macos), macos.join("scene"));
        // Only a folder named MacOS is taken for a bundle's.
        let plain = dir.join("Game");
        std::fs::create_dir_all(dir.join("Resources").join("scene")).unwrap();
        std::fs::create_dir_all(&plain).unwrap();
        assert_eq!(shipped_scene(&plain), plain.join("scene"));
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_shipped_game_names_its_save_folder_and_window_from_its_scene() {
        let dir = std::env::temp_dir().join(format!("egret-scene-identity-{}", std::process::id()));
        let scene = dir.join("scene");
        std::fs::create_dir_all(&scene).unwrap();
        let write = |text: &str| std::fs::write(scene.join("desktop-scene.json"), text).unwrap();
        write(r#"{"schemaVersion":1,"id":"com.example.kite","title":"  Kitewake 风筝  "}"#);
        let file = read_scene_file(&scene);
        assert_eq!(file.id.as_deref(), Some("com.example.kite"));
        assert_eq!(file.title.as_deref(), Some("Kitewake 风筝"));
        assert!(default_save_dir(&scene).ends_with(Path::new("Egret").join("com.example.kite").join("saves")));
        // An identifier a folder cannot safely carry, or a title with control
        // characters, is left out: the scene's directory names the folder.
        for bad in [r#"{"id":"../up"}"#, r#"{"id":".hidden"}"#, r#"{"id":"a b"}"#, r#"{"id":""}"#] {
            write(bad);
            assert_eq!(read_scene_file(&scene).id, None, "{bad}");
            assert!(default_save_dir(&scene).ends_with(Path::new("Egret").join("scene").join("saves")));
        }
        write(r#"{"title":"two\nlines"}"#);
        assert_eq!(read_scene_file(&scene).title, None);
        write(&format!(r#"{{"id":"{}"}}"#, "a".repeat(129)));
        assert_eq!(read_scene_file(&scene).id, None);
        // The icon is a PNG file of the scene's own folder, named plainly.
        write(r#"{"icon":"desktop-icon.png"}"#);
        assert_eq!(read_scene_file(&scene).icon, Some(scene.join("desktop-icon.png")));
        for bad in [r#"{"icon":"../icon.png"}"#, r#"{"icon":"sub/icon.png"}"#, r#"{"icon":".png"}"#, r#"{"icon":"icon.jpg"}"#,
            r#"{"icon":"C:icon.png"}"#, r#"{"icon":7}"#] {
            write(bad);
            assert_eq!(read_scene_file(&scene).icon, None, "{bad}");
        }
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_game_that_fills_the_window_says_the_size_that_it_was_designed_in() {
        let dir = std::env::temp_dir().join(format!("egret-fills-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        for (text, fills) in [
            ("{\"dynamicViewport\":true,\"width\":720,\"height\":1280}", Some((720, 1280))),
            ("{\"dynamicViewport\":false,\"width\":720,\"height\":1280}", None),
            ("{\"width\":720,\"height\":1280}", None),
            ("{\"dynamicViewport\":true,\"width\":720}", None),
            ("{\"dynamicViewport\":true,\"width\":0,\"height\":5000}", None),
        ] {
            std::fs::write(dir.join("desktop-scene.json"), text).unwrap();
            assert_eq!(read_scene_file(&dir).fills, fills, "{text}");
        }
        std::fs::remove_file(dir.join("desktop-scene.json")).unwrap();
        std::fs::remove_dir(&dir).unwrap();
    }

    #[test]
    fn a_window_opens_as_large_as_the_game_or_as_the_monitor_has_room_for() {
        let monitor = |width, height, ratio| Some((PhysicalSize::new(width, height), ratio));
        let open = |design, monitor, scale| <(u32, u32)>::from(opening_size(design, monitor, scale));
        // Two pixels to the point, as the game asks for one unit in a point.
        assert_eq!(open((1280, 720), monitor(5120, 2880, 2.0), 1.0), (2560, 1440));
        assert_eq!(open((1280, 720), monitor(5120, 2880, 2.0), 1.5), (3840, 2160));
        assert_eq!(open((720, 1280), monitor(1920, 1080, 1.0), 1.0), (516, 918));
        assert_eq!(open((720, 1280), None, 1.0), (720, 1280));
    }

    #[test]
    fn a_run_without_a_window_is_given_the_sizes_of_one() {
        assert_eq!(parse_resize("30:1000:500.5"), Some((30, (1000.0, 500.5), None)));
        assert_eq!(parse_resize("0:0:0:1.25"), Some((0, (0.0, 0.0), Some(1.25))));
        for text in ["", "3", "3:100", "3:-1:100", "3:100:100:0", "3:100:100:2:1", "a:100:100", "3:NaN:100", "3:9000:100"] {
            assert_eq!(parse_resize(text), None, "{text}");
        }
    }

    #[test]
    fn a_failure_dialog_leaves_the_stack_out_and_speaks_the_player_s_language() {
        let failure = js::explain_failure(
            "NotSupportedError: Shared game requires unsupported capabilities: world3d\n    at start (game.js:1:2)\n    at run (game.js:3:4)".into(),
            false);
        let english = dialog_text(&failure, false);
        assert!(english.starts_with(js::WORLD3D_NEEDED));
        assert!(english.ends_with("unsupported capabilities: world3d"), "{english}");
        let chinese = dialog_text(&failure, true);
        assert!(chinese.starts_with(js::WORLD3D_NEEDED_ZH));
        assert!(!chinese.contains("game.js"));
        assert_eq!(dialog_text(&format!("{}\n\nUnknown: removed", gpu::GPU_LOST), true),
            format!("{}\n\nUnknown: removed", gpu::GPU_LOST_ZH));
        // Other failures keep their words, in either language.
        assert_eq!(dialog_text("window: no display", true), "window: no display");
    }

    #[test]
    fn a_game_that_needs_world3d_says_which_graphics_it_needs() {
        let refused = "NotSupportedError: Shared game requires unsupported capabilities: world3d, world3d.skinning";
        let explained = js::explain_failure(refused.to_string(), false);
        assert!(explained.starts_with("This game draws 3D scenes"), "{explained}");
        assert!(explained.ends_with(refused));
        // A device that draws World3D, and any other failure, keep the message as it is.
        assert_eq!(js::explain_failure(refused.to_string(), true), refused);
        assert_eq!(js::explain_failure("SyntaxError: x".to_string(), false), "SyntaxError: x");
    }

    #[test]
    fn automatic_supersampling_falls_back_only_when_the_gpu_holds_frames_back() {
        let slow = vec![25.0; ADAPT_SAMPLES];
        let steady = vec![16.7; ADAPT_SAMPLES];
        let light = vec![3.0; ADAPT_SAMPLES];
        let heavy = vec![12.0; ADAPT_SAMPLES];
        assert!(falls_behind(&slow, &light, 16.667));
        assert!(!falls_behind(&steady, &light, 16.667));
        // Frames the script holds back gain nothing from a smaller stage.
        assert!(!falls_behind(&slow, &heavy, 16.667));
        // A display slower than the scene sets the pace it is measured by.
        assert!(!falls_behind(&vec![33.3; ADAPT_SAMPLES], &light, 33.333));
        assert!(!falls_behind(&[], &[], 16.667));
    }

    #[test]
    fn a_few_long_frames_do_not_decide() {
        let mut intervals = vec![16.7; ADAPT_SAMPLES];
        for interval in intervals.iter_mut().take(ADAPT_SAMPLES / 3) {
            *interval = 2000.0;
        }
        assert!(!falls_behind(&intervals, &vec![2.0; ADAPT_SAMPLES], 16.667));
    }

    #[test]
    fn key_samples_carry_the_dom_key() {
        use winit::keyboard::{Key, NamedKey, NativeKey};
        assert_eq!(dom_key(&Key::Character("a".into())), "a");
        assert_eq!(dom_key(&Key::Character("A".into())), "A");
        assert_eq!(dom_key(&Key::Named(NamedKey::Space)), " ");
        assert_eq!(dom_key(&Key::Named(NamedKey::Super)), "Meta");
        assert_eq!(dom_key(&Key::Named(NamedKey::ArrowLeft)), "ArrowLeft");
        assert_eq!(dom_key(&Key::Named(NamedKey::Enter)), "Enter");
        assert_eq!(dom_key(&Key::Named(NamedKey::Escape)), "Escape");
        assert_eq!(dom_key(&Key::Named(NamedKey::Shift)), "Shift");
        assert_eq!(dom_key(&Key::Named(NamedKey::PrintScreen)), "PrintScreen");
        assert_eq!(dom_key(&Key::Named(NamedKey::F5)), "F5");
        assert_eq!(dom_key(&Key::Dead(Some('^'))), "Dead");
        assert_eq!(dom_key(&Key::Unidentified(NativeKey::Unidentified)), "Unidentified");
        assert_eq!(dom_key(&Key::Character("".into())), "Unidentified");
        assert_eq!(dom_key(&Key::Character("x".repeat(129).as_str().into())), "Unidentified");
    }

    #[test]
    fn scripted_keys_and_releases_carry_a_dom_key() {
        assert_eq!(dom_code(winit::keyboard::KeyCode::SuperLeft), "MetaLeft");
        assert_eq!(dom_code(winit::keyboard::KeyCode::KeyW), "KeyW");
        assert_eq!(dom_code(winit::keyboard::KeyCode::ArrowRight), "ArrowRight");
        assert_eq!(key_of_code("KeyW"), "w");
        assert_eq!(key_of_code("Digit7"), "7");
        assert_eq!(key_of_code("Space"), " ");
        assert_eq!(key_of_code("ShiftRight"), "Shift");
        assert_eq!(key_of_code("ArrowRight"), "ArrowRight");
        assert_eq!(key_of_code("KeyAB"), "KeyAB");
        let shift = winit::keyboard::ModifiersState::SHIFT;
        assert_eq!(key_sample("KeyD", "D", shift, true),
            "{\"code\":\"KeyD\",\"key\":\"D\",\"shiftKey\":true,\"altKey\":false,\"ctrlKey\":false,\"metaKey\":false,\"repeat\":true}");
    }

    #[test]
    fn the_gl_swapchain_is_linear() {
        use wgpu::TextureFormat::*;
        // The order wgpu's GL backend lists them in when EGL has sRGB surfaces.
        let gl = [Rgba8Unorm, Bgra8Unorm, Rgba8UnormSrgb, Bgra8UnormSrgb, Rgba16Float];
        assert_eq!(gpu::swapchain_format(&gl, true), Some(Rgba8Unorm));
        assert_eq!(gpu::swapchain_format(&gl, false), Some(Rgba8UnormSrgb));
        let d3d12 = [Bgra8UnormSrgb, Bgra8Unorm, Rgba8UnormSrgb, Rgba8Unorm, Rgb10a2Unorm, Rgba16Float];
        assert_eq!(gpu::swapchain_format(&d3d12, false), Some(Bgra8UnormSrgb));
        assert_eq!(gpu::swapchain_format(&d3d12, true), Some(Bgra8Unorm));
        assert_eq!(gpu::swapchain_format(&[Rgba16Float], true), Some(Rgba16Float));
        assert_eq!(gpu::swapchain_format(&[], false), None);
    }

    #[test]
    fn supersample_values() {
        assert_eq!(Supersample::Auto.factor(), 2);
        assert_eq!(Supersample::Fixed(1).factor(), 1);
        assert_eq!(Supersample::Fixed(1).name(), "1");
        assert_eq!(Supersample::Auto.name(), "auto");
        assert_eq!(text_density(Supersample::Auto.factor(), 1.5), 3.0);
        assert_eq!(text_density(1, 1.5), 2.0);
    }

    #[test]
    fn a_stage_is_supersampled_while_the_device_and_the_renderer_have_room() {
        // Windows over the whole of a laptop, and of a 4K display of either shape.
        for output in [(1, 1), (3456, 2234), (3840, 2160), (3840, 2400), (2160, 3840)] {
            assert_eq!(stage_factor(2, output, 16384), 2);
            assert_eq!(stage_factor(1, output, 16384), 1);
        }
        // Those of a 5K, a 6K and an 8K display, which are as fine without it, and one past the largest texture.
        for output in [(5120, 2880), (6016, 3384), (7680, 4320), (8193, 100), (u32::MAX, u32::MAX)] {
            assert_eq!(stage_factor(2, output, 16384), 1);
        }
        assert_eq!(stage_factor(2, (3840, 2160), 4096), 1);
    }
}
