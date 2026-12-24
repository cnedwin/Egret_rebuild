// SPDX-License-Identifier: Apache-2.0
//! The custom 2D shaders of a game. The scene registers each program once under a number, as the text of its functions
//! with what the template has to know of it. Threads build the pipeline of its usual blend from then on, and one for each
//! other blend when a draw first has it, so no frame waits for a driver. Until one is there, and where a program is wrong,
//! the scene draws without it.
use crate::ffi::ShaderVertex2D;
use crate::json::{self, Value};
use std::collections::{BTreeMap, VecDeque};
use std::sync::{Arc, Condvar, Mutex};
use std::time::Instant;

/// The blends of a draw as the scene counts them, and what a filter does: it replaces a plane.
const NORMAL: usize = 0;
pub const FILTER: usize = 5;
pub const BLENDS: usize = 6;
/// The bytes of a window of parameters: 1024 vectors.
pub const WINDOW_BYTES: u64 = 16384;
/// What a program and its functions may take, and how many a scene has at once.
const MAX_TEXT: usize = 256 * 1024;
const MAX_PROGRAMS: usize = 512;

const TEMPLATE: &str = include_str!("shaders/custom.wgsl");
const COMMON: &str = include_str!("shaders/common.wgsl");

/// What the scene says of a program.
#[derive(Clone, Debug, PartialEq)]
pub struct Description {
    name: String,
    filters: bool,
    premultiplied: bool,
    applies_tint: bool,
    uses_local: bool,
    fragment: String,
    vertex: Option<String>,
    /// A bit for each extra picture: data, repeated, smooth.
    data: u32,
    repeat: u32,
    smooth: u32,
}

impl Description {
    pub fn parse(text: &str) -> Result<Self, String> {
        if text.len() > MAX_TEXT {
            return Err("a shader description is larger than 256 KiB".into());
        }
        let value = json::parse(text)?;
        let word = |key: &str| value.get(key).and_then(Value::as_str);
        let flag = |key: &str| value.get(key).and_then(Value::as_bool).unwrap_or(false);
        let one_of = |key: &str, yes: &str, no: &str| match word(key) {
            Some(found) if found == yes => Ok(true),
            Some(found) if found == no => Ok(false),
            _ => Err(format!("shader description: {key}")),
        };
        let mut made = Self {
            name: word("name").unwrap_or("shader").to_string(), filters: one_of("drawing", "offscreen", "direct")?,
            premultiplied: one_of("alpha", "premultiplied", "straight")?, applies_tint: flag("appliesTint"),
            uses_local: flag("usesLocal"), fragment: word("fragment").ok_or("shader description: fragment")?.to_string(),
            vertex: word("vertex").map(str::to_string), data: 0, repeat: 0, smooth: 0,
        };
        if made.vertex.is_some() && !made.uses_local {
            return Err("shader description: a vertex function needs the matrix of its node".into());
        }
        let textures = value.get("textures").and_then(Value::as_array).unwrap_or(&[]);
        if textures.len() > 4 {
            return Err("shader description: textures".into());
        }
        for (i, texture) in textures.iter().enumerate() {
            let is = |key: &str, wanted: &str| u32::from(texture.get(key).and_then(Value::as_str) == Some(wanted)) << i;
            made.data |= is("kind", "data");
            made.repeat |= is("wrap", "repeat");
            made.smooth |= is("filter", "linear");
        }
        Ok(made)
    }

    /// The whole module, and the first lines, from 0, of the fragment and of the vertex function in it.
    fn module(&self) -> (String, usize, Option<usize>) {
        let lines = |text: &str| text.bytes().filter(|byte| *byte == b'\n').count();
        let mut text = format!("{COMMON}\nconst S2D_HEAD = {}u;\nconst S2D_PREMULTIPLIED = {};\nconst S2D_TINTS = {};\n\
            const S2D_MOVES = {};\nconst S2D_FILTERS = {};\nconst S2D_DATA = {}u;\nconst S2D_REPEAT = {}u;\nconst S2D_SMOOTH = {}u;\n{TEMPLATE}\n",
            if self.uses_local { 2 } else { 0 }, self.premultiplied, self.applies_tint, self.vertex.is_some(), self.filters,
            self.data, self.repeat, self.smooth);
        let fragment = lines(&text);
        text.push_str(&self.fragment);
        text.push('\n');
        let vertex = self.vertex.as_ref().map(|source| {
            let at = lines(&text);
            text.push_str(source);
            at
        });
        if vertex.is_none() {
            text.push_str("fn s2d_vertex(position: vec2<f32>, uv: vec2<f32>) -> vec2<f32> { return position; }\n");
        }
        (text, fragment, vertex)
    }

    /// Where a line of the module, from 1, stands in the text of a function: its part and its line from 1.
    /// Neither for a line that is not of the author.
    fn place(&self, line: usize, fragment: usize, vertex: Option<usize>) -> (Option<&'static str>, Option<usize>) {
        let line = line.saturating_sub(1);
        match vertex {
            Some(start) if line >= start => (Some("vertex"), Some(line - start + 1)),
            _ if line >= fragment && (vertex.is_some() || line < fragment + self.fragment.lines().count()) => (Some("fragment"), Some(line - fragment + 1)),
            _ => (None, None),
        }
    }
}

/// Why a program cannot be used, and which function is to blame where that is known.
#[derive(Clone, Debug, PartialEq)]
struct Failure {
    stage: &'static str,
    part: Option<&'static str>,
    line: Option<usize>,
    log: String,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum State {
    Pending = 0,
    Ready = 1,
    Failed = 2,
}

#[derive(Default)]
struct Built {
    module: Option<wgpu::ShaderModule>,
    asked: [bool; BLENDS],
    pipelines: [Option<wgpu::RenderPipeline>; BLENDS],
    failure: Option<Failure>,
}

struct Program {
    text: String,
    description: Description,
    built: Mutex<Built>,
    changed: Condvar,
    /// Held while one of its pipelines is built, so that a second thread finds the module of the first.
    making: Mutex<()>,
}

/// What building took, for the report of a run.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Timing {
    /// None where each is built in the frame that asks for it.
    pub threads: usize,
    pub built: u32,
    pub build_ms: f64,
    pub longest_ms: f64,
    /// Those that a frame stood still for.
    pub waits: u32,
    pub wait_ms: f64,
}

/// What building a pipeline takes.
#[derive(Clone)]
struct Maker {
    device: wgpu::Device,
    format: wgpu::TextureFormat,
    layout: wgpu::PipelineLayout,
    timing: Arc<Mutex<Timing>>,
}

impl Maker {
    fn build(&self, program: &Program, blend: usize) {
        let _making = program.making.lock().unwrap();
        let mut built = program.built.lock().unwrap();
        if built.pipelines[blend].is_some() || built.failure.is_some() {
            return;
        }
        let module = built.module.clone();
        drop(built);
        let started = Instant::now();
        let result = module.map_or_else(|| self.module(&program.description), Ok)
            .and_then(|module| self.pipeline(&program.description, &module, blend).map(|pipeline| (module, pipeline)));
        let took = started.elapsed().as_secs_f64() * 1000.0;
        let mut timing = self.timing.lock().unwrap();
        timing.built += 1;
        timing.build_ms += took;
        timing.longest_ms = timing.longest_ms.max(took);
        drop(timing);
        built = program.built.lock().unwrap();
        match result {
            Ok((module, pipeline)) => {
                built.module = Some(module);
                built.pipelines[blend] = Some(pipeline);
            }
            Err(failure) => built.failure = Some(failure),
        }
        program.changed.notify_all();
    }

    fn module(&self, description: &Description) -> Result<wgpu::ShaderModule, Failure> {
        let (text, fragment, vertex) = description.module();
        let scope = self.device.push_error_scope(wgpu::ErrorFilter::Validation);
        let module = self.device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some(&description.name), source: wgpu::ShaderSource::Wgsl(text.into()),
        });
        let error = pollster::block_on(scope.pop());
        let Some(error) = error else { return Ok(module) };
        let info = pollster::block_on(module.get_compilation_info());
        let message = info.messages.iter().find(|message| message.message_type == wgpu::CompilationMessageType::Error);
        let (part, line) = message.and_then(|message| message.location)
            .map_or((None, None), |at| description.place(at.line_number as usize, fragment, vertex));
        Err(Failure { stage: "compile", part, line, log: short(message.map_or_else(|| error.to_string(), |message| message.message.clone())) })
    }

    fn pipeline(&self, description: &Description, module: &wgpu::ShaderModule, blend: usize) -> Result<wgpu::RenderPipeline, Failure> {
        use wgpu::VertexFormat as F;
        let attribute = |format, offset, shader_location| wgpu::VertexAttribute { format, offset, shader_location };
        let attributes = [attribute(F::Float32x2, 0, 0), attribute(F::Float32x2, 8, 1), attribute(F::Float32x4, 16, 2),
            attribute(F::Float32x3, 32, 3), attribute(F::Uint32, 44, 4), attribute(F::Float32x4, 48, 5), attribute(F::Sint32x4, 64, 6),
            attribute(F::Sint32, 80, 7)];
        let buffers = [Some(wgpu::VertexBufferLayout { array_stride: std::mem::size_of::<ShaderVertex2D>() as u64,
            step_mode: wgpu::VertexStepMode::Vertex, attributes: &attributes })];
        let (vertex, fragment, buffers): (_, _, &[_]) = if description.filters { ("s2d_filter_vertex", "s2d_filter_fragment", &[]) }
            else { ("s2d_draw_vertex", "s2d_draw_fragment", &buffers) };
        // A driver may refuse what the language allows, or have no memory for it. Neither may end the player.
        let memory = self.device.push_error_scope(wgpu::ErrorFilter::OutOfMemory);
        let internal = self.device.push_error_scope(wgpu::ErrorFilter::Internal);
        let wrong = self.device.push_error_scope(wgpu::ErrorFilter::Validation);
        let pipeline = self.device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some(&description.name), layout: Some(&self.layout),
            vertex: wgpu::VertexState { module, entry_point: Some(vertex), compilation_options: Default::default(), buffers },
            primitive: wgpu::PrimitiveState::default(), depth_stencil: None, multisample: wgpu::MultisampleState::default(),
            fragment: Some(wgpu::FragmentState {
                module, entry_point: Some(fragment), compilation_options: Default::default(),
                targets: &[Some(wgpu::ColorTargetState { format: self.format, blend: crate::render2d::shader_blend(blend),
                    write_mask: wgpu::ColorWrites::ALL })],
            }),
            multiview_mask: None, cache: None,
        });
        let wrong = pollster::block_on(wrong.pop());
        let internal = pollster::block_on(internal.pop());
        let memory = pollster::block_on(memory.pop());
        let failed = |stage, error: wgpu::Error| {
            let log = error.to_string();
            Failure { stage, part: part_of(&log), line: None, log: short(log) }
        };
        match (wrong.or(internal), memory) {
            (Some(error), _) => Err(failed("link", error)),
            (None, Some(error)) => Err(failed("device", error)),
            (None, None) => Ok(pipeline),
        }
    }
}

/// The function that a refused pipeline names by its stage, which wgpu writes as `ShaderStages(VERTEX)` or, with the parts
/// that such a set has, `ShaderStages { features_webgpu: ShaderStagesWebGPU(VERTEX), .. }`.
/// None where it names both or neither.
fn part_of(log: &str) -> Option<&'static str> {
    let mut stages = log.split("ShaderStages").skip(1).filter_map(|rest| rest.strip_prefix("WebGPU").unwrap_or(rest).strip_prefix('('))
        .filter_map(|rest| rest.split(')').next()).flat_map(|list| list.split('|')).map(str::trim);
    let first = stages.next()?;
    if stages.any(|stage| stage != first) { return None; }
    match first { "VERTEX" => Some("vertex"), "FRAGMENT" => Some("fragment"), _ => None }
}

fn short(mut log: String) -> String {
    if let Some((end, _)) = log.char_indices().nth(2000) {
        log.truncate(end);
    }
    log
}

/// What the threads have to build, in the order in which it was asked for.
#[derive(Default)]
struct Jobs {
    waiting: Mutex<(VecDeque<(Arc<Program>, usize)>, bool)>,
    changed: Condvar,
}

impl Jobs {
    fn add(&self, program: &Arc<Program>, blend: usize) {
        self.waiting.lock().unwrap().0.push_back((program.clone(), blend));
        self.changed.notify_one();
    }
    /// The next one, or None at the end of the scene.
    fn next(&self) -> Option<(Arc<Program>, usize)> {
        let mut waiting = self.changed.wait_while(self.waiting.lock().unwrap(), |(list, ended)| list.is_empty() && !*ended).unwrap();
        if waiting.1 { None } else { waiting.0.pop_front() }
    }
    fn end(&self) {
        self.waiting.lock().unwrap().1 = true;
        self.changed.notify_all();
    }
}

/// How many threads build the shaders of a game. OpenGL has one context, which one thread at a time can use.
pub fn build_threads(device: &wgpu::Device) -> usize {
    if device.adapter_info().backend == wgpu::Backend::Gl { return 1; }
    crate::pipelines::warm_threads(std::thread::available_parallelism().map_or(1, |n| n.get()))
}

/// The programs of a scene on one device.
pub struct Shaders {
    maker: Maker,
    programs: BTreeMap<u32, Arc<Program>>,
    jobs: Option<Arc<Jobs>>,
}

impl Drop for Shaders {
    fn drop(&mut self) {
        if let Some(jobs) = &self.jobs { jobs.end(); }
    }
}

impl Shaders {
    /// With no `threads` a pipeline is built where it is asked for, for runs whose frames have to be the same however fast
    /// the machine is.
    pub fn new(device: wgpu::Device, format: wgpu::TextureFormat, layout: wgpu::PipelineLayout, threads: usize) -> Self {
        let maker = Maker { device, format, layout, timing: Arc::default() };
        let list = Arc::new(Jobs::default());
        let started = (0..threads).filter(|index| {
            let (maker, jobs) = (maker.clone(), list.clone());
            std::thread::Builder::new().name(format!("egret-shaders-{index}")).spawn(move || {
                while let Some((program, blend)) = jobs.next() {
                    // One that was given back meanwhile is nobody's but this list's.
                    if Arc::strong_count(&program) > 1 {
                        maker.build(&program, blend);
                    }
                }
            }).is_ok()
        }).count();
        maker.timing.lock().unwrap().threads = started;
        Self { maker, programs: BTreeMap::new(), jobs: (started > 0).then_some(list) }
    }

    pub fn timing(&self) -> Timing { *self.maker.timing.lock().unwrap() }

    pub fn register(&mut self, number: u32, text: &str) -> Result<(), String> {
        if number == 0 || number > 65535 || self.programs.contains_key(&number) || self.programs.len() >= MAX_PROGRAMS {
            return Err("the number of a shader is taken, or there are too many".into());
        }
        let description = Description::parse(text)?;
        let usual = if description.filters { FILTER } else { NORMAL };
        let program = Arc::new(Program { text: text.to_string(), description, built: Mutex::default(), changed: Condvar::new(), making: Mutex::default() });
        if let Some(jobs) = &self.jobs {
            program.built.lock().unwrap().asked[usual] = true;
            jobs.add(&program, usual);
        }
        self.programs.insert(number, program);
        Ok(())
    }

    pub fn release(&mut self, number: u32) {
        self.programs.remove(&number);
    }

    /// Whether a program can draw with a blend. The first question has it built, where registering it did not.
    pub fn state(&self, number: u32, blend: usize) -> State {
        let Some(program) = self.programs.get(&number) else { return State::Failed };
        if blend >= BLENDS || (blend == FILTER) != program.description.filters {
            return State::Failed;
        }
        let mut built = program.built.lock().unwrap();
        if built.failure.is_none() && built.pipelines[blend].is_none() && !std::mem::replace(&mut built.asked[blend], true) {
            drop(built);
            match &self.jobs {
                Some(jobs) => {
                    jobs.add(program, blend);
                    return State::Pending;
                }
                None => self.maker.build(program, blend),
            }
            built = program.built.lock().unwrap();
        }
        if built.failure.is_some() { State::Failed } else if built.pipelines[blend].is_some() { State::Ready } else { State::Pending }
    }

    /// The pipeline of a program that a frame names. The scene names only those that are ready, so this waits after the
    /// graphics card was lost, where the same programs are built anew. None for one that cannot draw.
    pub fn pipeline(&self, number: u32, blend: usize) -> Option<wgpu::RenderPipeline> {
        if self.state(number, blend) == State::Failed {
            return None;
        }
        let program = self.programs.get(&number)?;
        let mut built = program.built.lock().unwrap();
        if built.pipelines[blend].is_none() && built.failure.is_none() {
            let started = Instant::now();
            built = program.changed.wait_while(built, |built| built.pipelines[blend].is_none() && built.failure.is_none()).unwrap();
            let mut timing = self.maker.timing.lock().unwrap();
            timing.waits += 1;
            timing.wait_ms += started.elapsed().as_secs_f64() * 1000.0;
        }
        built.pipelines[blend].clone()
    }

    /// What is wrong with a program, as JSON: `stage`, `log`, and where they are known `part` and `line` in the text of the function.
    pub fn log(&self, number: u32) -> String {
        let failure = self.programs.get(&number).and_then(|program| program.built.lock().unwrap().failure.clone())
            .unwrap_or(Failure { stage: "device", part: None, line: None, log: "no such shader".into() });
        let line = failure.line.map_or(String::new(), |line| format!(",\"line\":{line}"));
        let part = failure.part.map_or(String::new(), |part| format!(",\"part\":\"{part}\""));
        format!("{{\"stage\":\"{}\"{part}{line},\"log\":{}}}", failure.stage, json::quote(&failure.log))
    }

    /// Everything that is registered, to register it again on another device.
    pub fn descriptions(&self) -> Vec<(u32, String)> {
        self.programs.iter().map(|(number, program)| (*number, program.text.clone())).collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn described(fragment: &str, more: &str) -> String {
        format!("{{\"name\":\"t\",\"drawing\":\"direct\",\"alpha\":\"straight\",\"textures\":[],\"fragment\":{}{more}}}", json::quote(fragment))
    }
    fn shaders(threads: usize) -> Option<Shaders> {
        // A runner without a graphics card builds nothing.
        let (gpu, _) = crate::gpu::open(crate::gpu::BackendChoice::Auto, true, crate::gpu::ShaderCompiler::Auto,
            wgpu::PowerPreference::None, None).ok()?;
        let layout = crate::render2d::shader_layouts(&gpu.device).pipeline;
        Some(Shaders::new(gpu.device.clone(), wgpu::TextureFormat::Rgba8UnormSrgb, layout, threads))
    }
    const PLAIN: &str = "fn s2d_fragment(color: vec4f, uv: vec2f) -> vec4f { return color; }\n";

    #[test]
    fn a_line_of_the_module_is_found_in_the_text_of_its_function() {
        let one = Description::parse(&described("a\nb\nc\n", "")).unwrap();
        let (text, fragment, vertex) = one.module();
        assert_eq!((text.lines().nth(fragment), vertex), (Some("a"), None));
        assert_eq!(one.place(fragment + 2, fragment, vertex), (Some("fragment"), Some(2)));
        assert_eq!(one.place(3, fragment, vertex), (None, None));
        assert_eq!(one.place(fragment + 5, fragment, vertex), (None, None));
        let two = Description::parse(&described("a\n", ",\"usesLocal\":true,\"vertex\":\"v\\nw\"")).unwrap();
        let (text, fragment, vertex) = two.module();
        assert_eq!(text.lines().nth(vertex.unwrap()), Some("v"));
        assert_eq!(two.place(vertex.unwrap() + 2, fragment, vertex), (Some("vertex"), Some(2)));
        assert!(Description::parse(&described("a", ",\"vertex\":\"v\"")).is_err());
        assert!(Description::parse("{\"drawing\":\"direct\",\"alpha\":\"other\",\"fragment\":\"\"}").is_err());
    }

    #[test]
    fn every_blend_is_built_and_a_wrong_program_says_where() {
        let Some(mut shaders) = shaders(0) else { return };
        shaders.register(1, &described(PLAIN, "")).unwrap();
        assert!(shaders.register(1, &described(PLAIN, "")).is_err());
        for blend in 0..FILTER {
            assert_eq!(shaders.state(1, blend), State::Ready, "{blend}: {}", shaders.log(1));
        }
        assert_eq!(shaders.state(1, FILTER), State::Failed);
        shaders.register(2, &described("fn s2d_fragment(color: vec4f, uv: vec2f) -> vec4f {\n  return colour;\n}\n", "")).unwrap();
        assert_eq!(shaders.state(2, 0), State::Failed);
        let log = json::parse(&shaders.log(2)).unwrap();
        assert_eq!((log.get("line").and_then(Value::as_f64), log.get("stage").and_then(Value::as_str)), (Some(2.0), Some("compile")), "{log:?}");
        assert!(shaders.pipeline(2, 0).is_none() && shaders.pipeline(1, 0).is_some());
        shaders.release(1);
        assert!(shaders.pipeline(1, 0).is_none());
    }

    #[test]
    fn threads_build_from_the_registration_on_and_a_frame_that_needs_it_waits() {
        let Some(mut shaders) = shaders(2) else { return };
        let ready = |shaders: &Shaders, blend: usize| {
            let end = Instant::now() + std::time::Duration::from_secs(60);
            while shaders.programs[&9].built.lock().unwrap().pipelines[blend].is_none() {
                assert!(Instant::now() < end, "{}", shaders.log(9));
                std::thread::sleep(std::time::Duration::from_millis(1));
            }
        };
        shaders.register(9, &described(PLAIN, "")).unwrap();
        // Nobody asked for the usual blend, and it is built all the same.
        ready(&shaders, NORMAL);
        assert_eq!((shaders.state(9, NORMAL), shaders.timing().built, shaders.timing().waits), (State::Ready, 1, 0));
        // Another blend is built when a draw first has it, which goes on without the shader meanwhile.
        assert_eq!(shaders.state(9, 1), State::Pending);
        ready(&shaders, 1);
        assert_eq!((shaders.state(9, 1), shaders.timing().built, shaders.timing().waits), (State::Ready, 2, 0));
        // After the graphics card was lost a frame may name what is not built yet. It waits for that.
        assert!(shaders.pipeline(9, 2).is_some());
        assert_eq!((shaders.timing().built, shaders.descriptions().len()), (3, 1));
    }

    #[test]
    fn what_a_driver_refuses_is_told_of_the_function_that_it_names() {
        assert_eq!(part_of("Error matching ShaderStages(VERTEX) shader requirements against the pipeline"), Some("vertex"));
        assert_eq!(part_of("in ShaderStages { features_webgpu: ShaderStagesWebGPU(FRAGMENT), features_wgpu: ShaderStagesWGPU(0x0) }"), Some("fragment"));
        assert_eq!(part_of("Internal error in ShaderStages(FRAGMENT) shader: no vertex"), Some("fragment"));
        assert_eq!(part_of("Linkage failed for stage ShaderStages(VERTEX | FRAGMENT): x"), None);
        assert_eq!((part_of("Not enough memory left."), part_of("ShaderStages(COMPUTE)")), (None, None));
        // Rows and pictures that the vertex function cannot see: a layout as the player had once.
        let Some(mut shaders) = shaders(0) else { return };
        let device = shaders.maker.device.clone();
        let empty = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor { label: None, entries: &[] });
        shaders.maker.layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: None, bind_group_layouts: &[Some(&empty), Some(&empty), Some(&empty), Some(&empty)], immediate_size: 0 });
        let vertex = json::quote("fn s2d_vertex(position: vec2f, uv: vec2f) -> vec2f { return position + s2d_pixelSize(); }\n");
        shaders.register(3, &described(PLAIN, &format!(",\"usesLocal\":true,\"vertex\":{vertex}"))).unwrap();
        assert_eq!(shaders.state(3, NORMAL), State::Failed);
        let log = json::parse(&shaders.log(3)).unwrap();
        assert_eq!((log.get("stage").and_then(Value::as_str), log.get("part").and_then(Value::as_str)), (Some("link"), Some("vertex")), "{log:?}");
    }
}
