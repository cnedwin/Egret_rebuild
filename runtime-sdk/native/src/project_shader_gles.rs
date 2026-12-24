// SPDX-License-Identifier: Apache-2.0
//! Draws the custom 2D shaders of a game: their programs on this context, what their draws and filters are given, and the
//! copy of what is drawn already for those that read it. One GL program does every blend, which is state of the context.
use super::AffineUniforms;
use crate::frame::{Batch, EgretAffineClip2D, EgretShaderUse2D, EgretShaderVertex2D, Header, ShaderFrame, LINEAR, PAGE_SLOTS};
use crate::gl::*;
use crate::project_shader_store::{EgretShaders, Program};
use std::{collections::BTreeMap, ffi::c_void, mem::{offset_of, size_of}, ptr, sync::Arc};

/// A uniform buffer is bound a window at a time: 1024 vectors, which every GLES 3 device takes, and which is a multiple of
/// every alignment that one may ask for.
const WINDOW_BYTES: usize = 16384;
/// Added to the flags of a use where the picture is read smoothly: S2D_LINEAR of the template.
const SMOOTH: i32 = 16;
/// Texture units: the picture, the extra ones, and what is drawn already.
const EXTRAS: u32 = 1;
const CANVAS: u32 = 5;
/// How many programs a driver has at once, of which it is given one in a step, and how many are finished in one step.
const AT_ONCE: usize = 4;
const FINISHED: usize = 2;
/// A driver that does not tell when it is done is not asked before so many steps. Many of those build on threads all the
/// same, and to ask one of them sooner is to wait for it.
const PATIENCE: usize = 4;

struct Uniforms {
    logical: i32,
    physical: i32,
    clock: i32,
    bounds: i32,
    flags: i32,
    filter_row: i32,
    veiled: [i32; 4],
    affine: Option<AffineUniforms>,
}

/// A program on this context: given to the driver, linked with the places of its uniforms, or ready after a first draw.
struct Built {
    source: Arc<Program>,
    name: u32,
    stages: [u32; 2],
    /// The first line of the author's function in each of the two.
    lines: [usize; 2],
    uniforms: Option<Uniforms>,
    has_drawn: bool,
    /// The steps since the driver has it.
    steps: usize,
}

unsafe fn log_of(length: unsafe extern "C" fn(u32, u32, *mut i32), read: unsafe extern "C" fn(u32, i32, *mut i32, *mut std::ffi::c_char), name: u32) -> String {
    let mut size = 0;
    length(name, INFO_LOG_LENGTH, &mut size);
    let mut bytes = vec![0u8; size.clamp(0, 16384) as usize];
    if !bytes.is_empty() { read(name, bytes.len() as i32, &mut size, bytes.as_mut_ptr().cast()); }
    String::from_utf8_lossy(&bytes).into_owned()
}

impl Built {
    /// Gives both stages to the driver and asks nothing of it, so one that has threads builds them on those.
    unsafe fn start(source: Arc<Program>, light_pages: bool) -> Self {
        let sources = source.description.sources(light_pages);
        let stage = |kind, text: &str| {
            let name = glCreateShader(kind);
            let length = text.len() as i32;
            glShaderSource(name, 1, &text.as_ptr().cast(), &length);
            glCompileShader(name);
            name
        };
        let stages = [stage(VERTEX_SHADER, &sources.vertex.0), stage(FRAGMENT_SHADER, &sources.fragment.0)];
        let name = glCreateProgram();
        for shader in stages { glAttachShader(name, shader); }
        glLinkProgram(name);
        Self { source, name, stages, lines: [sources.vertex.1, sources.fragment.1], uniforms: None, has_drawn: false, steps: 0 }
    }

    unsafe fn is_done(&self) -> bool {
        let mut done = 0;
        glGetProgramiv(self.name, COMPLETION_STATUS, &mut done);
        done != 0
    }

    /// Waits for the driver, and says whether the program is linked. Where it is not, its source has the reason.
    unsafe fn finish(&mut self) -> bool {
        let mut linked = 0;
        glGetProgramiv(self.name, LINK_STATUS, &mut linked);
        if linked != 0 { self.uniforms = self.locate(); }
        let error = glGetError();
        if self.uniforms.is_some() && error == 0 {
            // Its first draw is still to come.
        } else if linked == 0 && error == 0 && self.name != 0 {
            let wrong = self.stages.iter().position(|stage| {
                let mut compiled = 0;
                glGetShaderiv(*stage, COMPILE_STATUS, &mut compiled);
                compiled == 0
            });
            match wrong {
                Some(i) => self.source.refused("compile", Some(["vertex", "fragment"][i]), self.lines[i], &log_of(glGetShaderiv, glGetShaderInfoLog, self.stages[i])),
                None => self.source.refused("link", None, 0, &log_of(glGetProgramiv, glGetProgramInfoLog, self.name)),
            }
        } else {
            self.source.refused("device", None, 0, &format!("GL error {error:#x}"));
        }
        for stage in std::mem::take(&mut self.stages) { glDeleteShader(stage); }
        self.uniforms.is_some() && error == 0
    }

    unsafe fn locate(&self) -> Option<Uniforms> {
        let at = |name: &str| glGetUniformLocation(self.name, format!("{name}\0").as_ptr().cast());
        // The clips are read by every draw. Of the others a driver keeps those that the function needs.
        let affine = if self.source.description.filters { None } else { Some(AffineUniforms::locate(self.name)?) };
        glUseProgram(self.name);
        for (name, unit) in [("s2d_page", 0), ("s2d_plane", 0), ("s2d_canvas", CANVAS as i32)] { glUniform1i(at(name), unit); }
        for i in 0..4 { glUniform1i(at(&format!("s2d_extra{i}")), EXTRAS as i32 + i); }
        let block = glGetUniformBlockIndex(self.name, c"S2DRows".as_ptr());
        if block != INVALID_INDEX { glUniformBlockBinding(self.name, block, 0); }
        glUseProgram(0);
        Some(Uniforms {
            logical: at("s2d_logical"), physical: at("s2d_physical"), clock: at("s2d_clock"), bounds: at("s2d_bounds"), flags: at("s2d_flags"),
            filter_row: at("s2d_filterRow"), veiled: std::array::from_fn(|i| at(&format!("s2d_veiled{i}"))), affine,
        })
    }

    unsafe fn delete(&self) {
        for stage in self.stages { glDeleteShader(stage); }
        glDeleteProgram(self.name);
    }
}

/// What every draw of a frame has.
pub(super) struct Surroundings<'a> {
    pub frame: &'a ShaderFrame,
    pub header: &'a Header,
    pub physical: [u32; 2],
    pub pages: &'a [u32; PAGE_SLOTS],
    /// The pages whose pixels are all opaque.
    pub opaque: &'a [bool; PAGE_SLOTS],
}

/// What a draw with a custom shader has left bound besides its page.
#[derive(Clone, Copy, PartialEq)]
pub(super) struct Bound { shader: EgretShaderUse2D, smooth: bool, clip: u32 }

#[derive(Default)]
pub(super) struct Shaders {
    list: Option<Arc<EgretShaders>>,
    programs: BTreeMap<u32, Built>,
    /// Whether the driver builds on its own threads and tells when it is done.
    parallel: Option<bool>,
    vao: u32,
    /// Vertices, indices and rows, with the bytes that each has.
    buffers: [u32; 3],
    bytes: [usize; 3],
    /// The sampler that gives the codes of a page which gives light, or 0 where a page gives its codes.
    codes: u32,
    /// For extra pictures: held at the edge or repeated, and either of them nearest or smooth. The first four give codes, for
    /// data, and the others what the page gives.
    samplers: [u32; 8],
    screen: [u32; 2],
    screen_size: [u32; 2],
}

impl Shaders {
    pub fn new(codes: u32) -> Self { Self { codes, ..Self::default() } }

    /// Takes the list of a game in the place of that of another one.
    pub unsafe fn adopt(&mut self, list: Arc<EgretShaders>) {
        if self.list.as_ref().is_some_and(|before| Arc::ptr_eq(before, &list)) { return; }
        for (_, built) in std::mem::take(&mut self.programs) { built.delete(); }
        self.list = Some(list);
    }

    /// One step of building what the scripts asked for, for each frame and for each time that they wait: a program is given
    /// to the driver, those that are done are finished, and one that is linked draws for the first time before the scripts
    /// hear that it is ready. `quads` is the vertex array of the filters. Gives how many are left.
    pub unsafe fn build(&mut self, list: Arc<EgretShaders>, quads: u32) -> usize {
        self.adopt(list.clone());
        // A number may be given again to another program after the first was given back.
        self.programs.retain(|number, built| {
            let kept = list.get(*number).is_some_and(|program| Arc::ptr_eq(&program, &built.source));
            if !kept { built.delete(); }
            kept
        });
        let parallel = *self.parallel.get_or_insert_with(|| crate::gles::has_extension(b"GL_KHR_parallel_shader_compile"));
        if let Some(number) = self.programs.iter().find(|(_, built)| built.uniforms.is_some() && !built.has_drawn).map(|(number, _)| *number) {
            self.draw_first(number, quads);
        }
        let mut finished = 0;
        self.programs.retain(|_, built| {
            if built.uniforms.is_some() || finished == FINISHED { return true; }
            built.steps += 1;
            if if parallel { !built.is_done() } else { built.steps < PATIENCE } { return true; }
            finished += 1;
            let draws = built.finish();
            if !draws { built.delete(); }
            draws
        });
        let mut waiting = self.programs.values().filter(|built| built.uniforms.is_none()).count();
        let mut left = waiting + self.programs.values().filter(|built| built.uniforms.is_some() && !built.has_drawn).count();
        // To take a source costs a driver some milliseconds even where it builds on threads.
        let room = AT_ONCE.min(waiting + 1);
        for program in list.all() {
            if self.programs.contains_key(&program.number) || !program.is_wanted() { continue; }
            left += 1;
            if waiting < room {
                waiting += 1;
                self.programs.insert(program.number, Built::start(program, self.codes != 0));
            }
        }
        left
    }

    /// Has the programs of a frame ready. The scripts name only those that are, so this builds them after a context was
    /// lost, and only then does a frame wait. What cannot be built is not drawn.
    unsafe fn complete(&mut self, frame: &ShaderFrame) {
        let Some(list) = &self.list else { return };
        for program in &frame.programs {
            if self.programs.contains_key(&program.number) { continue; }
            if let Some(source) = list.get(program.number).filter(|source| source.is_wanted()) {
                self.programs.insert(program.number, Built::start(source, self.codes != 0));
            }
        }
        for program in &frame.programs {
            let Some(built) = self.programs.get_mut(&program.number).filter(|built| built.uniforms.is_none()) else { continue };
            if built.finish() {
                // The frame that waits is its first draw.
                built.has_drawn = true;
                built.source.succeeded();
            } else {
                built.delete();
                self.programs.remove(&program.number);
            }
        }
    }

    /// Has a program draw where nobody sees it. Many a driver compiles once more when it first draws, for the blend, the
    /// target and the vertices that it then has, and a frame of the game would stand still for that.
    unsafe fn draw_first(&mut self, number: u32, quads: u32) {
        const SIZE: i32 = 4;
        let corner = |x: f32, y: f32| EgretShaderVertex2D { position: [x, y], ..std::mem::zeroed() };
        let corners = [corner(0., 0.), corner(2. * SIZE as f32, 0.), corner(0., 2. * SIZE as f32)];
        let filters = self.programs.get(&number).is_some_and(|built| built.source.description.filters);
        // Without what a draw needs the program is ready all the same, and its first frame does the rest.
        if let Some(target) = self.create().then(|| super::effects::Target::create([SIZE as u32; 2])).flatten() {
            glBindVertexArray(self.vao);
            let has_buffers = self.write(0, ARRAY_BUFFER, corners.as_ptr().cast(), size_of_val(&corners), size_of_val(&corners))
                && self.write(1, ELEMENT_ARRAY_BUFFER, [0u32, 1, 2].as_ptr().cast(), 12, 12)
                && self.write(2, UNIFORM_BUFFER, ptr::null(), 0, WINDOW_BYTES);
            if let Some((built, uniforms)) = self.programs.get(&number).filter(|_| has_buffers).and_then(|built| Some((built, built.uniforms.as_ref()?))) {
                glBindFramebuffer(FRAMEBUFFER, target.framebuffer);
                glViewport(0, 0, SIZE, SIZE);
                glDisable(SCISSOR_TEST);
                glUseProgram(built.name);
                for place in [uniforms.logical, uniforms.physical] { glUniform2f(place, SIZE as f32, SIZE as f32); }
                glUniform4f(uniforms.bounds, 0., 0., SIZE as f32, SIZE as f32);
                glBindBufferRange(UNIFORM_BUFFER, 0, self.buffers[2], 0, WINDOW_BYTES as isize);
                if let Some(affine) = &uniforms.affine {
                    affine.stage([SIZE as f32; 2], [SIZE as u32; 2]);
                    affine.bind(&[]);
                }
                if filters {
                    glDisable(BLEND);
                    glBindVertexArray(quads);
                    glDrawArrays(TRIANGLES, 0, 6);
                } else {
                    glEnable(BLEND);
                    super::blend(0);
                    glDrawElements(TRIANGLES, 3, UNSIGNED_INT, ptr::null());
                }
                glFlush();
            }
            glBindFramebuffer(FRAMEBUFFER, 0);
            target.destroy();
        }
        glBindVertexArray(0);
        glUseProgram(0);
        while glGetError() != 0 {}
        if let Some(built) = self.programs.get_mut(&number) {
            built.has_drawn = true;
            built.source.succeeded();
        }
    }

    unsafe fn create(&mut self) -> bool {
        if self.vao != 0 { return true; }
        glGenVertexArrays(1, &mut self.vao);
        glGenBuffers(3, self.buffers.as_mut_ptr());
        glGenSamplers(8, self.samplers.as_mut_ptr());
        for (i, sampler) in self.samplers.into_iter().enumerate() {
            let (wrap, filter) = (if i & 1 != 0 { REPEAT } else { CLAMP_TO_EDGE }, if i & 2 != 0 { LINEAR_FILTER } else { NEAREST });
            for (key, value) in [(TEXTURE_WRAP_S, wrap), (TEXTURE_WRAP_T, wrap), (TEXTURE_MIN_FILTER, filter), (TEXTURE_MAG_FILTER, filter)] {
                glSamplerParameteri(sampler, key, value);
            }
            if self.codes != 0 && i < 4 { glSamplerParameteri(sampler, TEXTURE_SRGB_DECODE, SKIP_DECODE); }
        }
        glBindVertexArray(self.vao);
        glBindBuffer(ARRAY_BUFFER, self.buffers[0]);
        glBindBuffer(ELEMENT_ARRAY_BUFFER, self.buffers[1]);
        let stride = size_of::<EgretShaderVertex2D>() as i32;
        for (place, count, offset) in [(0, 2, offset_of!(EgretShaderVertex2D, position)), (1, 2, offset_of!(EgretShaderVertex2D, uv)),
            (2, 4, offset_of!(EgretShaderVertex2D, light)), (3, 3, offset_of!(EgretShaderVertex2D, dark)), (5, 4, offset_of!(EgretShaderVertex2D, region))] {
            glEnableVertexAttribArray(place);
            glVertexAttribPointer(place, count, FLOAT, FALSE, stride, offset as *const c_void);
        }
        for (place, count, offset) in [(4, 1, offset_of!(EgretShaderVertex2D, row)), (6, 4, offset_of!(EgretShaderVertex2D, logical_trim)),
            (7, 1, offset_of!(EgretShaderVertex2D, turn))] {
            glEnableVertexAttribArray(place);
            glVertexAttribIPointer(place, count, INT, stride, offset as *const c_void);
        }
        self.vao != 0 && glGetError() == 0
    }

    unsafe fn write(&mut self, lane: usize, target: u32, data: *const c_void, bytes: usize, room: usize) -> bool {
        glBindBuffer(target, self.buffers[lane]);
        if room > self.bytes[lane] {
            let capacity = room.next_power_of_two();
            glBufferData(target, capacity as isize, ptr::null(), DYNAMIC_DRAW);
            if glGetError() != 0 { return false; }
            self.bytes[lane] = capacity;
        }
        if bytes != 0 { glBufferSubData(target, 0, bytes as isize, data); }
        true
    }

    /// Everything that the draws and filters of a frame need before the first of them. Without a list the host does not
    /// know of custom shaders, and the frame is refused.
    pub unsafe fn prepare(&mut self, frame: Option<&ShaderFrame>, physical: [u32; 2]) -> bool {
        let reads_screen = frame.is_some_and(ShaderFrame::reads_screen);
        if self.screen_size != [0; 2] && (!reads_screen || self.screen_size != physical) { self.trim(); }
        let Some(frame) = frame else { return true };
        if self.list.is_none() || !self.create() { return false; }
        self.complete(frame);
        // The element buffer belongs to the vertex array.
        glBindVertexArray(self.vao);
        // The last window is bound to its end too.
        let rows = frame.vectors.len() * 16;
        if !self.write(0, ARRAY_BUFFER, frame.vertices.as_ptr().cast(), std::mem::size_of_val(&frame.vertices[..]), std::mem::size_of_val(&frame.vertices[..]))
            || !self.write(1, ELEMENT_ARRAY_BUFFER, frame.indices.as_ptr().cast(), frame.indices.len() * 4, frame.indices.len() * 4)
            || !self.write(2, UNIFORM_BUFFER, frame.vectors.as_ptr().cast(), rows, rows.div_ceil(WINDOW_BYTES).max(1) * WINDOW_BYTES) {
            return false;
        }
        !reads_screen || self.screen_size == physical || self.create_screen(physical)
    }

    unsafe fn create_screen(&mut self, size: [u32; 2]) -> bool {
        let Some(target) = super::effects::Target::create(size) else { return false };
        self.screen = [target.framebuffer, target.texture];
        self.screen_size = size;
        true
    }

    unsafe fn trim(&mut self) {
        glDeleteFramebuffers(1, &self.screen[0]);
        glDeleteTextures(1, &self.screen[1]);
        self.screen = [0; 2];
        self.screen_size = [0; 2];
    }

    pub unsafe fn destroy(&self) {
        for built in self.programs.values() { built.delete(); }
        glDeleteVertexArrays(1, &self.vao);
        glDeleteBuffers(3, self.buffers.as_ptr());
        glDeleteSamplers(8, self.samplers.as_ptr());
        glDeleteFramebuffers(1, &self.screen[0]);
        glDeleteTextures(1, &self.screen[1]);
    }

    /// Copies what a target has by now, for the programs that read it from here on, and leaves the target bound.
    pub unsafe fn copy_screen(&self, from: u32) {
        let [w, h] = self.screen_size.map(|size| size as i32);
        glDisable(SCISSOR_TEST);
        glBindFramebuffer(FRAMEBUFFER, from);
        glBindFramebuffer(DRAW_FRAMEBUFFER, self.screen[0]);
        glBlitFramebuffer(0, 0, w, h, 0, 0, w, h, COLOR_BUFFER_BIT, NEAREST as u32);
        glBindFramebuffer(FRAMEBUFFER, from);
    }

    /// Binds a program with what a use of it says. None where it cannot draw.
    unsafe fn begin(&self, around: &Surroundings<'_>, shader: &EgretShaderUse2D, flags: i32) -> Option<&Uniforms> {
        let program = around.frame.programs.get(shader.program as usize)?;
        let built = self.programs.get(&program.number)?;
        let uniforms = built.uniforms.as_ref()?;
        let description = &built.source.description;
        if description.uses_screen {
            glActiveTexture(TEXTURE0 + CANVAS);
            glBindTexture(TEXTURE_2D, self.screen[1]);
        }
        // A filter reads a plane, whose light its program wants.
        if !description.filters { glBindSampler(0, self.codes); }
        glUseProgram(built.name);
        glUniform2f(uniforms.logical, around.header.size[0], around.header.size[1]);
        glUniform2f(uniforms.physical, around.physical[0] as f32, around.physical[1] as f32);
        glUniform1f(uniforms.clock, around.frame.time);
        glUniform1i(uniforms.flags, shader.flags as i32 | flags);
        for (i, (texture, slot)) in description.textures.iter().zip(shader.textures).enumerate() {
            let unit = EXTRAS + i as u32;
            glActiveTexture(TEXTURE0 + unit);
            glBindTexture(TEXTURE_2D, around.pages[slot as usize]);
            if texture.data || self.codes != 0 {
                glBindSampler(unit, self.samplers[usize::from(texture.repeat) + 2 * usize::from(texture.smooth) + 4 * usize::from(!texture.data)]);
            }
            if texture.data { glUniform1i(uniforms.veiled[i], i32::from(!around.opaque[slot as usize])); }
        }
        if program.stride != 0 { glBindBufferRange(UNIFORM_BUFFER, 0, self.buffers[2], shader.window as isize * 16, WINDOW_BYTES as isize); }
        glActiveTexture(TEXTURE0);
        Some(uniforms)
    }

    /// The units above the first are nobody's between two draws: a target that is still bound to one could not be drawn to.
    unsafe fn end(&self, around: &Surroundings<'_>, shader: &EgretShaderUse2D) {
        let textures = around.frame.programs[shader.program as usize].textures;
        for unit in (EXTRAS..EXTRAS + textures).chain(self.screen_size.iter().any(|size| *size != 0).then_some(CANVAS)) {
            glBindSampler(unit, 0);
            glActiveTexture(TEXTURE0 + unit);
            glBindTexture(TEXTURE_2D, 0);
        }
        glBindSampler(0, 0);
        glActiveTexture(TEXTURE0);
    }

    /// Draws a batch into the target that is bound. The blend is set already. `bound` is what the draw before it has left
    /// bound: a crowd whose pictures are on several pages is as many draws of one program, and only the page is new to
    /// each. What is bound stays so until `leave`.
    pub unsafe fn draw(&self, around: &Surroundings<'_>, batch: &Batch, shader: &EgretShaderUse2D, scissor: [i32; 4], clips: &[EgretAffineClip2D], bound: &mut Option<Bound>) {
        let next = Bound { shader: *shader, smooth: batch.policy & LINEAR != 0, clip: batch.clip_id };
        if *bound != Some(next) {
            self.leave(around, bound);
            let Some(uniforms) = self.begin(around, shader, if next.smooth { SMOOTH } else { 0 }) else { return };
            if let Some(affine) = &uniforms.affine {
                affine.stage(around.header.size, around.physical);
                affine.bind(clips);
            }
            glEnable(SCISSOR_TEST);
            glBindVertexArray(self.vao);
            *bound = Some(next);
        }
        glScissor(scissor[0], scissor[1], scissor[2], scissor[3]);
        glBindTexture(TEXTURE_2D, around.pages[batch.page]);
        glDrawElements(TRIANGLES, batch.count, UNSIGNED_INT, (batch.first as usize * 4) as *const c_void);
    }

    /// Ends a run of draws with one use of a program.
    pub unsafe fn leave(&self, around: &Surroundings<'_>, bound: &mut Option<Bound>) {
        if let Some(bound) = bound.take() { self.end(around, &bound.shader); }
    }

    /// Draws what a filter makes of a plane into another one. False where it cannot, and the plane stays as it is.
    pub unsafe fn filter(&self, around: &Surroundings<'_>, shader: &EgretShaderUse2D, plane: u32, into: u32, vao: u32) -> bool {
        let Some(uniforms) = self.begin(around, shader, SMOOTH) else { return false };
        let [left, top, width, height] = shader.bounds;
        glUniform4f(uniforms.bounds, left, top, width, height);
        glUniform1i(uniforms.filter_row, shader.row as i32);
        glDisable(SCISSOR_TEST);
        glDisable(BLEND);
        glBindFramebuffer(FRAMEBUFFER, into);
        glClearColor(0., 0., 0., 0.);
        glClear(COLOR_BUFFER_BIT);
        glBindTexture(TEXTURE_2D, plane);
        glBindVertexArray(vao);
        glDrawArrays(TRIANGLES, 0, 6);
        self.end(around, shader);
        glBindTexture(TEXTURE_2D, 0);
        true
    }
}
