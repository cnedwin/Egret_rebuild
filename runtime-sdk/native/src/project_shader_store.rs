// SPDX-License-Identifier: Apache-2.0
//! The custom 2D shaders of a game on a GLES host. The thread of the scripts registers each program once under a number and
//! asks whether it draws; the thread of the GL context builds what was asked for and writes down what came of it. The list
//! belongs to the game and not to a context, so a new context builds from it whatever the last one had.
use crate::json::{self, Value};
use std::collections::BTreeMap;
use std::sync::{atomic::{AtomicBool, Ordering}, Arc, Mutex};

/// The blend under which the scene asks for a filter. The others are those of a draw, and one GL program does them all.
const FILTER: u32 = 5;
const MAX_TEXT: usize = 256 * 1024;
const MAX_PROGRAMS: usize = 512;
/// What a driver says of a program is kept this far.
const MAX_LOG: usize = 2000;

const TEMPLATE: &str = include_str!("project_shader.glsl");
const TEXTURE: &str = include_str!("project_shader_texture.glsl");
const CLIPS: &str = include_str!("project_affine_clip.frag");
const HEAD: &str = "#version 300 es\nprecision highp float;\nprecision highp int;\nprecision highp sampler2D;\n";

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub(crate) struct Texture {
    pub data: bool,
    pub repeat: bool,
    pub smooth: bool,
}

/// What the scene says of a program.
#[derive(Debug, PartialEq)]
pub(crate) struct Description {
    pub filters: bool,
    premultiplied: bool,
    applies_tint: bool,
    uses_local: bool,
    has_rows: bool,
    pub uses_screen: bool,
    pub textures: Vec<Texture>,
    fragment: String,
    vertex: Option<String>,
    /// The bridge functions that each of the two calls.
    calls: [Vec<String>; 2],
}

/// The two stages for the driver, each with the first line, from 1, of the author's function in it.
pub(crate) struct Sources {
    pub vertex: (String, usize),
    pub fragment: (String, usize),
}

fn lines(text: &str) -> usize { text.bytes().filter(|byte| *byte == b'\n').count() }

impl Description {
    pub fn parse(text: &str) -> Result<Self, String> {
        if text.len() > MAX_TEXT { return Err("a shader description is larger than 256 KiB".into()); }
        let value = json::parse(text)?;
        let word = |key: &str| value.get(key).and_then(Value::as_str);
        let flag = |key: &str| value.get(key).and_then(Value::as_bool).unwrap_or(false);
        let one_of = |key: &str, yes: &str, no: &str| match word(key) {
            Some(found) if found == yes => Ok(true),
            Some(found) if found == no => Ok(false),
            _ => Err(format!("shader description: {key}")),
        };
        let calls = |key: &str| value.get(key).and_then(Value::as_array).unwrap_or(&[]).iter()
            .filter_map(Value::as_str).map(str::to_string).collect::<Vec<_>>();
        let listed = value.get("textures").and_then(Value::as_array).unwrap_or(&[]);
        if listed.len() > 4 { return Err("shader description: textures".into()); }
        let is = |texture: &Value, key: &str, wanted: &str| texture.get(key).and_then(Value::as_str) == Some(wanted);
        let made = Self {
            filters: one_of("drawing", "offscreen", "direct")?, premultiplied: one_of("alpha", "premultiplied", "straight")?,
            applies_tint: flag("appliesTint"), uses_local: flag("usesLocal"), uses_screen: flag("usesScreen"),
            has_rows: flag("usesLocal") || value.get("rowVectors").and_then(Value::as_f64).unwrap_or(0.) > 0.,
            textures: listed.iter().map(|texture| Texture { data: is(texture, "kind", "data"), repeat: is(texture, "wrap", "repeat"),
                smooth: is(texture, "filter", "linear") }).collect(),
            fragment: word("fragment").ok_or("shader description: fragment")?.to_string(), vertex: word("vertex").map(str::to_string),
            calls: [calls("bridge"), calls("vertexBridge")],
        };
        if made.vertex.is_some() && (!made.uses_local || made.filters) {
            return Err("shader description: a vertex function needs the matrix of its node".into());
        }
        Ok(made)
    }

    /// `light_pages` is for a context whose pages give light: see `code_sampler` in gles.rs.
    pub fn sources(&self, light_pages: bool) -> Sources {
        let stage = |is_vertex: bool, function: &str| {
            let mut text = String::from(HEAD);
            let mut define = |name: &str, on: bool| if on { text.push_str(&format!("#define {name}\n")); };
            define("S2D_VERTEX", is_vertex);
            define("S2D_PREMULTIPLIED", self.premultiplied);
            define("S2D_TINTS", self.applies_tint);
            define("S2D_FILTERS", self.filters);
            define("S2D_MOVES", self.vertex.is_some());
            define("S2D_ROWS", self.has_rows);
            define("S2D_LIGHT_PAGES", light_pages);
            for name in &self.calls[usize::from(is_vertex)] {
                if let Some(name) = name.strip_prefix("s2d_") { define(&format!("S2D_USES_{}", name.to_ascii_uppercase()), true); }
            }
            text.push_str(&format!("#define S2D_HEAD {}\n", if self.uses_local { 2 } else { 0 }));
            for (i, texture) in self.textures.iter().enumerate() {
                let Texture { data, repeat, smooth } = *texture;
                text.push_str(&format!("#define S2D_DATA{i} {}\n#define S2D_REPEAT{i} {}\n#define S2D_SMOOTH{i} {}\n",
                    u8::from(data), u8::from(repeat), u8::from(smooth)));
            }
            let line = lines(&text) + 1;
            text.push_str(function);
            text.push('\n');
            if !is_vertex && !self.filters { text.push_str(CLIPS); }
            text.push_str(TEMPLATE);
            // The reads of extra pictures. A vertex function has none.
            for i in 0..self.textures.len() {
                if !is_vertex && self.calls[0].iter().any(|name| *name == format!("s2d_texture{i}")) { text.push_str(&TEXTURE.replace('@', &i.to_string())); }
            }
            (text, line)
        };
        Sources { vertex: stage(true, self.vertex.as_deref().unwrap_or("")), fragment: stage(false, &self.fragment) }
    }

    /// What a driver says of a stage, with the line in the text of the author's function where it is one of that.
    /// `part` is None where a driver refuses both stages together, and then there is no line either.
    fn failure(&self, stage: &'static str, part: Option<&'static str>, first: usize, log: &str) -> Failure {
        let count = match part { None => 0, Some("vertex") => self.vertex.as_deref().unwrap_or("").lines().count(), _ => self.fragment.lines().count() };
        let line = log_line(log).and_then(|line| line.checked_sub(first)).filter(|line| *line < count).map(|line| line + 1);
        let mut log = log.trim_matches(|c: char| c == '\0' || c.is_whitespace()).to_string();
        if let Some((end, _)) = log.char_indices().nth(MAX_LOG) { log.truncate(end); }
        Failure { stage, part, line, log }
    }
}

/// The line of the first message of a driver: `ERROR: 0:12: ...`, or `0:12(3): ...` and `0:12: L0001: ...` of others.
fn log_line(log: &str) -> Option<usize> {
    log.match_indices("0:").find_map(|(at, _)| {
        if log[..at].ends_with(|c: char| c.is_ascii_digit()) { return None; }
        let digits: String = log[at + 2..].chars().take_while(char::is_ascii_digit).collect();
        digits.parse().ok()
    })
}

/// Why a program cannot be used.
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct Failure {
    pub stage: &'static str,
    pub part: Option<&'static str>,
    pub line: Option<usize>,
    pub log: String,
}

#[derive(Clone, Debug, PartialEq)]
enum State { Pending, Ready, Failed(Failure) }

pub(crate) struct Program {
    pub number: u32,
    pub description: Description,
    asked: AtomicBool,
    state: Mutex<State>,
}

impl Program {
    /// Whether a context is to have it: somebody asked, and it was not refused.
    pub fn is_wanted(&self) -> bool {
        self.asked.load(Ordering::Acquire) && !matches!(*self.state.lock().unwrap(), State::Failed(_))
    }
    pub fn succeeded(&self) { *self.state.lock().unwrap() = State::Ready; }
    pub fn failed(&self, failure: Failure) { *self.state.lock().unwrap() = State::Failed(failure); }
    pub fn refused(&self, stage: &'static str, part: Option<&'static str>, first: usize, log: &str) {
        self.failed(self.description.failure(stage, part, first, log));
    }
}

/// The programs of one game.
#[derive(Default)]
pub struct EgretShaders {
    programs: Mutex<BTreeMap<u32, Arc<Program>>>,
}

impl EgretShaders {
    fn register(&self, number: u32, text: &str) -> bool {
        let Ok(description) = Description::parse(text) else { return false };
        let mut programs = self.programs.lock().unwrap();
        if number == 0 || number > 65535 || programs.contains_key(&number) || programs.len() >= MAX_PROGRAMS { return false; }
        programs.insert(number, Arc::new(Program { number, description, asked: AtomicBool::new(false), state: Mutex::new(State::Pending) }));
        true
    }

    pub(crate) fn get(&self, number: u32) -> Option<Arc<Program>> { self.programs.lock().unwrap().get(&number).cloned() }
    pub(crate) fn all(&self) -> Vec<Arc<Program>> { self.programs.lock().unwrap().values().cloned().collect() }

    /// 0 while it is built, which the first question begins, 1 when it draws, 2 when it cannot.
    fn state(&self, number: u32, blend: u32) -> u32 {
        let Some(program) = self.get(number) else { return 2 };
        if blend > FILTER || (blend == FILTER) != program.description.filters { return 2; }
        program.asked.store(true, Ordering::Release);
        let state = program.state.lock().unwrap();
        match *state { State::Pending => 0, State::Ready => 1, State::Failed(_) => 2 }
    }

    /// What is wrong with a program, as JSON: `stage`, `part`, `line` in the text of the function, and `log`.
    fn log(&self, number: u32) -> String {
        let failure = self.get(number).and_then(|program| match &*program.state.lock().unwrap() {
            State::Failed(failure) => Some(failure.clone()), _ => None,
        }).unwrap_or(Failure { stage: "device", part: None, line: None, log: "no such shader".into() });
        let line = failure.line.map_or(String::new(), |line| format!(",\"line\":{line}"));
        let part = failure.part.map_or(String::new(), |part| format!(",\"part\":\"{part}\""));
        format!("{{\"stage\":\"{}\"{part}{line},\"log\":{}}}", failure.stage, json::quote(&failure.log))
    }
}

/// Takes one share of a list, which the host has another one of until it destroys it.
///
/// # Safety
/// `shaders` is null or came from `egret_shaders_create` and was not destroyed.
#[cfg_attr(not(any(target_os = "android", target_env = "ohos", feature = "gles-host-tests")), allow(dead_code))]
pub(crate) unsafe fn share(shaders: *const EgretShaders) -> Option<Arc<EgretShaders>> {
    if shaders.is_null() { return None; }
    Arc::increment_strong_count(shaders);
    Some(Arc::from_raw(shaders))
}

/// The list of one game, for the thread of its scripts. Any thread may use it until it is destroyed.
#[no_mangle]
pub extern "C" fn egret_shaders_create() -> *const EgretShaders {
    crate::ffi_guard(std::ptr::null(), || Arc::into_raw(Arc::new(EgretShaders::default())))
}
/// # Safety
/// `shaders` came from `egret_shaders_create`, and nobody uses it any more. A renderer that has it keeps its own share.
#[no_mangle]
pub unsafe extern "C" fn egret_shaders_destroy(shaders: *const EgretShaders) {
    crate::ffi_guard((), || if !shaders.is_null() { drop(unsafe { Arc::from_raw(shaders) }); });
}
/// Takes a description as `portable-shaders.mjs` writes it, in UTF-8. 1 where it was taken.
/// # Safety
/// `shaders` is null or live; `text` has `length` bytes.
#[no_mangle]
pub unsafe extern "C" fn egret_shaders_register(shaders: *const EgretShaders, number: u32, text: *const u8, length: usize) -> i32 {
    crate::ffi_guard(0, || unsafe {
        let Some(shaders) = shaders.as_ref() else { return 0 };
        if text.is_null() || length > MAX_TEXT { return 0; }
        std::str::from_utf8(std::slice::from_raw_parts(text, length)).map_or(0, |text| i32::from(shaders.register(number, text)))
    })
}
/// # Safety
/// `shaders` is null or live.
#[no_mangle]
pub unsafe extern "C" fn egret_shaders_state(shaders: *const EgretShaders, number: u32, blend: u32) -> u32 {
    crate::ffi_guard(2, || unsafe { shaders.as_ref().map_or(2, |shaders| shaders.state(number, blend)) })
}
/// Whether somebody asked for a program that no context has built: the host then calls `egret_renderer_build_shaders`.
/// # Safety
/// `shaders` is null or live.
#[no_mangle]
pub unsafe extern "C" fn egret_shaders_pending(shaders: *const EgretShaders) -> i32 {
    crate::ffi_guard(0, || unsafe {
        shaders.as_ref().map_or(0, |shaders| i32::from(shaders.all().iter()
            .any(|program| program.asked.load(Ordering::Acquire) && *program.state.lock().unwrap() == State::Pending)))
    })
}
/// Writes what is wrong with a program as JSON and gives its bytes, or how many there are where `capacity` is too small.
/// # Safety
/// `shaders` is null or live; `out` has room for `capacity` bytes.
#[no_mangle]
pub unsafe extern "C" fn egret_shaders_log(shaders: *const EgretShaders, number: u32, out: *mut u8, capacity: usize) -> usize {
    crate::ffi_guard(0, || unsafe {
        let Some(shaders) = shaders.as_ref() else { return 0 };
        let log = shaders.log(number);
        if !out.is_null() && log.len() <= capacity { std::ptr::copy_nonoverlapping(log.as_ptr(), out, log.len()); }
        log.len()
    })
}
/// # Safety
/// `shaders` is null or live.
#[no_mangle]
pub unsafe extern "C" fn egret_shaders_release(shaders: *const EgretShaders, number: u32) {
    crate::ffi_guard((), || unsafe {
        if let Some(shaders) = shaders.as_ref() { shaders.programs.lock().unwrap().remove(&number); }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn described(fragment: &str, more: &str) -> String {
        format!("{{\"name\":\"t\",\"drawing\":\"direct\",\"alpha\":\"straight\",\"textures\":[],\"fragment\":{}{more}}}", json::quote(fragment))
    }

    #[test]
    fn a_line_of_the_driver_is_found_in_the_function_of_the_author() {
        let one = Description::parse(&described("a\nb\nc\n", ",\"usesLocal\":true,\"vertex\":\"v\\nw\"")).unwrap();
        let Sources { vertex, fragment } = one.sources(false);
        assert_eq!(fragment.0.lines().nth(fragment.1 - 1), Some("a"));
        assert_eq!(vertex.0.lines().nth(vertex.1 - 1), Some("v"));
        let at = |line: usize| format!("ERROR: 0:{line}: 'x' : undeclared identifier\n\0");
        let said = |part, first, line| one.failure("compile", Some(part), first, &at(line)).line;
        assert_eq!(said("fragment", fragment.1, fragment.1 + 1), Some(2));
        assert_eq!(said("vertex", vertex.1, vertex.1 + 1), Some(2));
        assert_eq!((said("fragment", fragment.1, fragment.1 + 3), said("fragment", fragment.1, 1)), (None, None));
        assert_eq!([log_line("0:7(3): error"), log_line("0:19: L0001: x"), log_line("ERROR: 10:7 x"), log_line("no line")], [Some(7), Some(19), None, None]);
        let joined = one.failure("link", None, 1, "ERROR: 0:1: bad\0");
        assert_eq!((joined.part, joined.line, joined.log.as_str()), (None, None, "ERROR: 0:1: bad"));
        assert!(Description::parse(&described("a", ",\"vertex\":\"v\"")).is_err());
        assert!(Description::parse("{\"drawing\":\"direct\",\"alpha\":\"other\",\"fragment\":\"\"}").is_err());
    }

    #[test]
    fn a_program_has_only_what_it_calls() {
        let plain = Description::parse(&described("f", "")).unwrap().sources(false);
        for absent in ["#define S2D_ROWS", "#define S2D_USES_", "s2d_extra"] { assert!(!plain.fragment.0.contains(absent), "{absent}"); }
        let more = "{\"drawing\":\"offscreen\",\"alpha\":\"premultiplied\",\"rowVectors\":1,\"bridge\":[\"s2d_param\",\"s2d_texture1\"],\"fragment\":\"f\",\
            \"textures\":[{\"kind\":\"data\"},{\"kind\":\"color\",\"wrap\":\"repeat\",\"filter\":\"linear\"}]}";
        let Sources { vertex, fragment } = Description::parse(more).unwrap().sources(false);
        for present in ["#define S2D_ROWS\n", "#define S2D_USES_PARAM\n", "#define S2D_FILTERS\n", "#define S2D_REPEAT1 1\n", "s2d_extra1;", "#if S2D_DATA1 == 1"] {
            assert!(fragment.0.contains(present), "{present}");
        }
        assert!(!fragment.0.contains("s2d_extra0;") && !fragment.0.contains("affineClipCount;") && !vertex.0.contains("#define S2D_USES_PARAM"));
    }

    #[test]
    fn the_scripts_ask_and_the_context_answers() {
        let shaders = egret_shaders_create();
        let text = described("f", "");
        unsafe {
            assert_eq!(egret_shaders_register(shaders, 7, text.as_ptr(), text.len()), 1);
            assert_eq!(egret_shaders_register(shaders, 7, text.as_ptr(), text.len()), 0);
            assert_eq!(egret_shaders_register(shaders, 8, b"{}".as_ptr(), 2), 0);
            assert_eq!(egret_shaders_pending(shaders), 0);
            assert_eq!([egret_shaders_state(shaders, 7, 5), egret_shaders_state(shaders, 8, 0), egret_shaders_pending(shaders) as u32], [2, 2, 0]);
            assert_eq!([egret_shaders_state(shaders, 7, 3), egret_shaders_pending(shaders) as u32], [0, 1]);
            let shared = share(shaders).unwrap();
            let program = shared.get(7).unwrap();
            assert!(program.is_wanted());
            program.succeeded();
            assert_eq!([egret_shaders_state(shaders, 7, 0), egret_shaders_pending(shaders) as u32], [1, 0]);
            program.refused("compile", Some("fragment"), 1, "ERROR: 0:1: \"no\"");
            assert!(!program.is_wanted());
            let mut log = [0u8; 256];
            let length = egret_shaders_log(shaders, 7, log.as_mut_ptr(), log.len());
            let said = json::parse(std::str::from_utf8(&log[..length]).unwrap()).unwrap();
            assert_eq!((said.get("line").and_then(Value::as_f64), said.get("log").and_then(Value::as_str)), (Some(1.), Some("ERROR: 0:1: \"no\"")));
            egret_shaders_release(shaders, 7);
            assert_eq!(egret_shaders_state(shaders, 7, 0), 2);
            egret_shaders_destroy(shaders);
            assert!(shared.all().is_empty());
        }
    }
}
