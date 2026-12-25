// SPDX-License-Identifier: Apache-2.0
//! The host owns a dedicated EGL context on its GL thread. Native names belong
//! to exactly one renderer/context generation. No GL deletion crosses generations.
use crate::frame::{self, Batch, Vertex, MAX_DIMENSION, MAX_FRAME_BYTES, PAGE_SLOTS};
use crate::gl::*;
use crate::{project_color::canonical_page, project_gles::ProjectPipeline};
#[path = "project_layer_gles.rs"]
mod retained_layers;
pub(crate) use retained_layers::LayerGpu;
use retained_layers::BakeTarget;
use crate::project_layers::{self,LayerDrawFrame,LayerError};
use std::{collections::BTreeMap, ffi::c_void, mem::{offset_of, size_of}, ptr, slice};

const INVALID: i32 = 1;
const MISSING_PAGE: i32 = 2;
const GPU_FAILURE: i32 = 3;
const MISSING_WORLD_BASE: i32 = 4;
const HOOK_COMPILE_FAILED:i32=5;
const MAX_PAGE_BYTES: usize = 64 * 1024 * 1024;
const MAX_RESIDENT_BYTES: usize = 256 * 1024 * 1024;
pub(crate) const VERTEX: &[u8] = b"#version 300 es\n\
layout(location=0) in vec2 position; layout(location=1) in vec2 texcoord;\n\
layout(location=2) in vec4 tint; layout(location=3) in vec4 light; uniform vec2 size; out vec2 uv; out vec4 color; out vec4 linearLight;\n\
void main(){ uv=texcoord; color=tint; linearLight=light; vec2 p=position/size;\n\
gl_Position=vec4(p.x*2.0-1.0,1.0-p.y*2.0,0.0,1.0); }\n\0";
const FRAGMENT: &[u8] = b"#version 300 es\nprecision highp float;\n\
uniform sampler2D page; in vec2 uv; in vec4 color; out vec4 pixel;\n\
void main(){pixel=texture(page,uv)*color;}\n\0";

// A derived cube belongs to the same EGL generation and immutable page owner
// as its source faces. The key includes actual slots; replacement is explicitly
// invalidated before a numeric GL texture name can be recycled.
#[derive(Clone, Copy, PartialEq, Eq)]
struct CubeKey {
    id: u32,
    version: u32,
    edge: u32,
    flags: u32,
    faces: [u32; 6],
}
impl CubeKey {
    fn payload(self) -> usize {
        let face_bytes = if self.flags & 2 != 0 {
            crate::world_frame::mip_bytes([self.edge, self.edge])
        } else { self.edge as usize * self.edge as usize * 4 };
        face_bytes * 6
    }
}
#[derive(Clone, Copy)]
struct EnvironmentCube { key: CubeKey, texture: u32 }
impl EnvironmentCube {
    unsafe fn create(key: CubeKey, sources: [u32; 6]) -> Option<Self> {
        let mut cube = 0;
        let mut framebuffers = [0; 2];
        let (mut read_previous, mut draw_previous) = (0, 0);
        glGetIntegerv(READ_FRAMEBUFFER_BINDING, &mut read_previous);
        glGetIntegerv(DRAW_FRAMEBUFFER_BINDING, &mut draw_previous);
        glGenTextures(1, &mut cube);
        glGenFramebuffers(2, framebuffers.as_mut_ptr());
        let [read, draw] = framebuffers;
        let complete = (|| {
            if cube == 0 || read == 0 || draw == 0 { return None; }
            glActiveTexture(TEXTURE0);
            glBindTexture(TEXTURE_CUBE_MAP, cube);
            let mag = if key.flags & 4 != 0 { LINEAR_FILTER } else { NEAREST };
            let min = match (key.flags & 2 != 0, key.flags & 8 != 0) {
                (true, true) => LINEAR_MIPMAP_LINEAR,
                (true, false) => NEAREST_MIPMAP_LINEAR,
                (false, true) => LINEAR_FILTER,
                (false, false) => NEAREST,
            };
            for pname in [TEXTURE_WRAP_S, TEXTURE_WRAP_T, TEXTURE_WRAP_R] {
                glTexParameteri(TEXTURE_CUBE_MAP, pname, CLAMP_TO_EDGE);
            }
            glTexParameteri(TEXTURE_CUBE_MAP, TEXTURE_MAG_FILTER, mag);
            glTexParameteri(TEXTURE_CUBE_MAP, TEXTURE_MIN_FILTER,
                if key.flags & 8 != 0 { LINEAR_FILTER } else { NEAREST });
            let internal = if key.flags & 1 != 0 { SRGB8_ALPHA8 } else { RGBA8 };
            let edge = key.edge as i32;
            // Allocate every face first: an incomplete cube must not be used as
            // the draw attachment on a driver requiring cube completeness.
            for face in 0..6 {
                glTexImage2D(TEXTURE_CUBE_MAP_POSITIVE_X + face, 0, internal, edge, edge, 0,
                    RGBA, UNSIGNED_BYTE, ptr::null());
            }
            glBindFramebuffer(READ_FRAMEBUFFER, read);
            glReadBuffer(COLOR_ATTACHMENT0);
            glBindFramebuffer(DRAW_FRAMEBUFFER, draw);
            glDrawBuffers(1, &COLOR_ATTACHMENT0);
            // Same-format GPU copies retain the source native orientation and
            // straight alpha. No CPU readback, decode, row flip or resampling.
            glDisable(SCISSOR_TEST);
            for (face, source) in sources.into_iter().enumerate() {
                glFramebufferTexture2D(READ_FRAMEBUFFER, COLOR_ATTACHMENT0, TEXTURE_2D, source, 0);
                glFramebufferTexture2D(DRAW_FRAMEBUFFER, COLOR_ATTACHMENT0,
                    TEXTURE_CUBE_MAP_POSITIVE_X + face as u32, cube, 0);
                if glCheckFramebufferStatus(READ_FRAMEBUFFER) != FRAMEBUFFER_COMPLETE ||
                    glCheckFramebufferStatus(DRAW_FRAMEBUFFER) != FRAMEBUFFER_COMPLETE { return None; }
                glBlitFramebuffer(0, 0, edge, edge, 0, 0, edge, edge,COLOR_BUFFER_BIT, NEAREST as u32);
            }
            glBindFramebuffer(READ_FRAMEBUFFER, read_previous as u32);
            glBindFramebuffer(DRAW_FRAMEBUFFER, draw_previous as u32);
            if key.flags & 2 != 0 { glGenerateMipmap(TEXTURE_CUBE_MAP); }
            glTexParameteri(TEXTURE_CUBE_MAP, TEXTURE_MIN_FILTER, min);
            if glGetError() != 0 { return None; }
            Some(())
        })();
        glBindFramebuffer(READ_FRAMEBUFFER, read_previous as u32);
        glBindFramebuffer(DRAW_FRAMEBUFFER, draw_previous as u32);
        glBindTexture(TEXTURE_CUBE_MAP, 0);
        glDeleteFramebuffers(2, framebuffers.as_ptr());
        if complete.is_none() {
            glDeleteTextures(1, &cube);
            return None;
        }
        Some(Self { key, texture: cube })
    }
    unsafe fn destroy(self) { glDeleteTextures(1, &self.texture); }
}

// The candidate may be sampled by the current submission, but only the final
// successful world + HUD resolve publishes it as the resident environment.
struct PendingEnvironment {
    texture: u32,
    staged: Option<EnvironmentCube>,
}
impl PendingEnvironment {
    fn existing(texture:u32) -> Self { Self { texture, staged:None } }
    unsafe fn commit(mut self,renderer:&mut EgretRenderer){
        if let Some(cube)=self.staged.take(){
            renderer.retire_environment_cube();
            renderer.resident_bytes+=cube.key.payload();
            renderer.environment_cube=Some(cube);
        }else if self.texture==0{
            renderer.retire_environment_cube();
        }
    }
}
impl Drop for PendingEnvironment {
    fn drop(&mut self) {
        if let Some(cube)=self.staged.take(){unsafe{cube.destroy();}}
    }
}
// A separate lazy vertex variant keeps old EGR1–7 programs and streams intact.
pub(crate) const TINT_VERTEX: &[u8] = b"#version 300 es\n\
layout(location=0) in vec2 position; layout(location=1) in vec2 texcoord;\n\
layout(location=2) in vec4 tint; layout(location=3) in vec4 light; layout(location=4) in vec3 dark;\n\
uniform vec2 size; out vec2 uv; out vec4 color; out vec4 linearLight; out vec3 vertexDark;\n\
void main(){uv=texcoord;color=tint;linearLight=light;vertexDark=dark;vec2 p=position/size;\n\
gl_Position=vec4(p.x*2.0-1.0,1.0-p.y*2.0,0.0,1.0);}\n\0";

pub struct EgretRenderer {
    program: u32,
    buffer: u32,
    vao: u32,
    logical_size: i32,
    texture_limit: u32,
    buffer_bytes: usize,
    index_buffer: u32,
    index_bytes: usize,
    textures: [u32; PAGE_SLOTS],
    /// See `code_sampler`.
    codes: u32,
    opaque_pages: [bool; PAGE_SLOTS],
    world_textures: [u32; PAGE_SLOTS],
    world_data_textures: [u32; PAGE_SLOTS],
    world_view_bytes:[[usize;2];PAGE_SLOTS],
    environment_cube: Option<EnvironmentCube>,
    project: Option<ProjectPipeline>,
    layers:LayerGpu,
    prewarm_pending: bool,
    presented_dimensions: [u32;4],
    world_uploads: crate::world_gles::WorldUploads,
    page_sizes: [[u32; 2]; PAGE_SLOTS],
    resident_bytes: usize,
    vertices: Vec<Vertex>,
    indices: Vec<u32>,
    lights: Vec<[f32; 4]>,
    light_buffer: u32,
    light_bytes: usize,
    light_enabled: bool,
    darks:Vec<frame::EgretDarkColor2D>,
    dark_buffer:u32,
    dark_bytes:usize,
    dark_enabled:bool,
    batches: Vec<Batch>,
}

unsafe fn shader(kind: u32, text: &[u8]) -> Option<u32> {
    let name = glCreateShader(kind);
    if name == 0 { return None; }
    glShaderSource(name, 1, &text.as_ptr().cast(), ptr::null());
    glCompileShader(name);
    let mut compiled = 0;
    glGetShaderiv(name, COMPILE_STATUS, &mut compiled);
    if compiled == 0 {
        glDeleteShader(name);
        return None;
    }
    Some(name)
}

/// Report the failed compiler stage without emitting trusted project source text.
pub(crate) unsafe fn link_program_diagnostic(vertex_source:&[u8],fragment_source:&[u8])->Result<u32,&'static str>{
    let vertex=shader(VERTEX_SHADER,vertex_source).ok_or("vertex compile")?;
    let Some(fragment)=shader(FRAGMENT_SHADER,fragment_source)else{glDeleteShader(vertex);return Err("fragment compile");};
    let program = glCreateProgram();
    if program != 0 {
        glAttachShader(program, vertex);
        glAttachShader(program, fragment);
        glLinkProgram(program);
    }
    glDeleteShader(vertex);
    glDeleteShader(fragment);
    if program == 0 { return Err("program allocation"); }
    let mut linked = 0;
    glGetProgramiv(program, LINK_STATUS, &mut linked);
    if linked == 0 {
        glDeleteProgram(program);
        return Err("program link");
    }
    Ok(program)
}
pub(crate) unsafe fn link_program(vertex_source:&[u8],fragment_source:&[u8])->Option<u32>{
    link_program_diagnostic(vertex_source,fragment_source).ok()
}

pub(crate) unsafe fn has_extension(wanted: &[u8]) -> bool {
    // The check on a computer draws all its cases once more as a phone without an extension does.
    #[cfg(feature = "gles-host-tests")]
    if std::env::var_os("EGRET_GLES_WITHOUT").is_some_and(|name| name.as_encoded_bytes() == wanted) { return false; }
    let mut count = 0;
    glGetIntegerv(NUM_EXTENSIONS, &mut count);
    (0..count.max(0) as u32).any(|i| {
        let name = glGetStringi(EXTENSIONS, i);
        !name.is_null() && std::ffi::CStr::from_ptr(name.cast()).to_bytes() == wanted
    })
}

/// A sampler that gives the codes of a page as they are, or 0 on a context that has none. A page has light that is
/// multiplied by alpha, stored as sRGB codes. With such a sampler the pages are sRGB textures, so the texture unit gives
/// their light and mixes it for a smooth read, and whoever wants the codes asks through this. The same work in a fragment
/// shader is up to fifteen powers for each pixel of each picture, which was most of a frame on some phones.
unsafe fn code_sampler() -> u32 {
    let mut name = 0;
    if !has_extension(b"GL_EXT_texture_sRGB_decode") { return 0; }
    glGenSamplers(1, &mut name);
    for (key, value) in [(TEXTURE_MIN_FILTER, NEAREST), (TEXTURE_MAG_FILTER, NEAREST), (TEXTURE_WRAP_S, CLAMP_TO_EDGE),
        (TEXTURE_WRAP_T, CLAMP_TO_EDGE), (TEXTURE_SRGB_DECODE, SKIP_DECODE)] {
        glSamplerParameteri(name, key, value);
    }
    name
}

/// A page. Its light is what it gives, where `is_light` is set, and else its codes.
unsafe fn texture(width: u32, height: u32, rgba: &[u8], is_light: bool) -> Option<u32> {
    let mut name = 0;
    glGenTextures(1, &mut name);
    if name == 0 { return None; }
    glBindTexture(TEXTURE_2D, name);
    let (format, filter) = if is_light { (SRGB8_ALPHA8, LINEAR_FILTER) } else { (RGBA8, NEAREST) };
    glTexParameteri(TEXTURE_2D, TEXTURE_MIN_FILTER, filter);
    glTexParameteri(TEXTURE_2D, TEXTURE_MAG_FILTER, filter);
    glTexParameteri(TEXTURE_2D, TEXTURE_WRAP_S, CLAMP_TO_EDGE);
    glTexParameteri(TEXTURE_2D, TEXTURE_WRAP_T, CLAMP_TO_EDGE);
    glTexImage2D(TEXTURE_2D, 0, format, width as i32, height as i32, 0, RGBA,
                 UNSIGNED_BYTE, rgba.as_ptr().cast());
    if glGetError() != 0 {
        glDeleteTextures(1, &name);
        return None;
    }
    Some(name)
}

impl EgretRenderer {
    unsafe fn create() -> Option<Self> {
        let program = link_program(VERTEX, FRAGMENT)?;
        let mut renderer = Self {
            program, buffer: 0, vao: 0, logical_size: -1, texture_limit: 0, buffer_bytes: 0,
            index_buffer: 0, index_bytes: 0,
            lights: Vec::new(), light_buffer: 0, light_bytes: 0, light_enabled: false,
            darks:Vec::new(),dark_buffer:0,dark_bytes:0,dark_enabled:false,
            opaque_pages: [true; PAGE_SLOTS], world_textures: [0; PAGE_SLOTS], world_data_textures: [0; PAGE_SLOTS], world_view_bytes:[[0;2];PAGE_SLOTS], environment_cube:None, project: None,layers:LayerGpu::default(),prewarm_pending:false,
            presented_dimensions: [0;4], world_uploads: Default::default(),
            textures: [0; PAGE_SLOTS], page_sizes: [[0; 2]; PAGE_SLOTS], resident_bytes: 0, codes: code_sampler(),
            vertices: Vec::new(), indices: Vec::new(), batches: Vec::new(),
        };
        glUseProgram(program);
        renderer.logical_size = glGetUniformLocation(program, b"size\0".as_ptr().cast());
        let page = glGetUniformLocation(program, b"page\0".as_ptr().cast());
        glUniform1i(page, 0);
        let mut limit = 0;
        glGetIntegerv(MAX_TEXTURE_SIZE, &mut limit);
        renderer.texture_limit = limit.max(0) as u32;
        glGenBuffers(1, &mut renderer.buffer);
        glGenVertexArrays(1, &mut renderer.vao);
        glBindVertexArray(renderer.vao);
        glBindBuffer(ARRAY_BUFFER, renderer.buffer);
        let stride = size_of::<Vertex>() as i32;
        for (index, count, ty, norm, offset) in [
            (0, 2, FLOAT, FALSE, offset_of!(Vertex, position)),
            (1, 2, FLOAT, FALSE, offset_of!(Vertex, uv)),
            (2, 4, UNSIGNED_BYTE, TRUE, offset_of!(Vertex, color)),
        ] {
            glEnableVertexAttribArray(index);
            glVertexAttribPointer(index, count, ty, norm, stride, offset as *const c_void);
        }
        glVertexAttrib4f(3, 1., 1., 1., 1.);
        glVertexAttrib4f(4,0.,0.,0.,0.);
        glActiveTexture(TEXTURE0);
        glDisable(DITHER);
        renderer.textures[0] = texture(1, 1, &[255; 4], renderer.codes != 0).unwrap_or(0);
        if renderer.logical_size < 0 || page < 0 || limit <= 0 || renderer.vao == 0
            || renderer.buffer == 0 || renderer.textures[0] == 0 || glGetError() != 0
        {
            renderer.delete_gl();
            return None;
        }
        Some(renderer)
    }

    unsafe fn delete_gl(&mut self) {
        self.world_uploads.clear();
        self.retire_environment_cube();
        if let Some(project) = &self.project { project.destroy(); }
        self.layers.destroy();
        glDeleteTextures(PAGE_SLOTS as i32, self.textures.as_ptr());
        glDeleteSamplers(1, &self.codes);
        glDeleteTextures(PAGE_SLOTS as i32, self.world_textures.as_ptr());
        glDeleteTextures(PAGE_SLOTS as i32, self.world_data_textures.as_ptr());
        glDeleteBuffers(1, &self.buffer);
        if self.index_buffer != 0 { glDeleteBuffers(1, &self.index_buffer); }
        if self.light_buffer != 0 { glDeleteBuffers(1, &self.light_buffer); }
        if self.dark_buffer!=0 {glDeleteBuffers(1,&self.dark_buffer);}
        glDeleteVertexArrays(1, &self.vao);
        glUseProgram(0);
        glDeleteProgram(self.program);
    }

    // Only colored meshes allocate this stream. Ordinary EGR1–4 frames retain
    // their original vertex layout and upload size, including after an EGR5 frame.
    unsafe fn upload_lights(&mut self) -> bool {
        let enabled = !self.lights.is_empty();
        if !enabled && !self.light_enabled { return true; }
        glBindVertexArray(self.vao);
        if !enabled {
            glDisableVertexAttribArray(3);
            glVertexAttrib4f(3, 1., 1., 1., 1.);
        } else {
            if self.light_buffer == 0 {
                glGenBuffers(1, &mut self.light_buffer);
                if self.light_buffer == 0 { return false; }
            }
            glBindBuffer(ARRAY_BUFFER, self.light_buffer);
            if !self.light_enabled {
                glEnableVertexAttribArray(3);
                glVertexAttribPointer(3, 4, FLOAT, FALSE, 0, ptr::null());
            }
            let bytes = self.lights.len() * size_of::<[f32; 4]>();
            if bytes > self.light_bytes {
                let capacity = bytes.next_power_of_two();
                glBufferData(ARRAY_BUFFER, capacity as isize, ptr::null(), DYNAMIC_DRAW);
                if glGetError() != 0 { return false; }
                self.light_bytes = capacity;
            }
            glBufferSubData(ARRAY_BUFFER, 0, bytes as isize, self.lights.as_ptr().cast());
        }
        self.light_enabled = enabled;
        true
    }

    // Nonzero authored dark coefficients are optional. Neutral and screen-only
    // frames never allocate/upload this stream, and a later legacy frame resets it.
    unsafe fn upload_darks(&mut self)->bool {
        let enabled=!self.darks.is_empty();
        if !enabled&&!self.dark_enabled{return true;}
        glBindVertexArray(self.vao);
        if !enabled {
            glDisableVertexAttribArray(4);glVertexAttrib4f(4,0.,0.,0.,0.);
        } else {
            if self.dark_buffer==0 {glGenBuffers(1,&mut self.dark_buffer);if self.dark_buffer==0{return false;}}
            glBindBuffer(ARRAY_BUFFER,self.dark_buffer);
            if !self.dark_enabled {glEnableVertexAttribArray(4);glVertexAttribPointer(4,3,FLOAT,FALSE,0,ptr::null());}
            let bytes=self.darks.len()*size_of::<frame::EgretDarkColor2D>();
            if bytes>self.dark_bytes {
                let capacity=bytes.next_power_of_two();glBufferData(ARRAY_BUFFER,capacity as isize,ptr::null(),DYNAMIC_DRAW);
                if glGetError()!=0{return false;}self.dark_bytes=capacity;
            }
            glBufferSubData(ARRAY_BUFFER,0,bytes as isize,self.darks.as_ptr().cast());
        }
        self.dark_enabled=enabled;true
    }

    unsafe fn upload_indices(&mut self) -> bool {
        if self.indices.is_empty() { return true; }
        frame::gles_mixed_indices(&mut self.batches, &mut self.indices);
        if self.index_buffer == 0 {
            glGenBuffers(1, &mut self.index_buffer);
            if self.index_buffer == 0 { return false; }
        }
        // Element buffer bindings belong to the VAO. The resolve pass has its own VAO.
        glBindVertexArray(self.vao);
        glBindBuffer(ELEMENT_ARRAY_BUFFER, self.index_buffer);
        let bytes = self.indices.len() * size_of::<u32>();
        if bytes > self.index_bytes {
            let capacity = bytes.next_power_of_two();
            glBufferData(ELEMENT_ARRAY_BUFFER, capacity as isize, ptr::null(), DYNAMIC_DRAW);
            if glGetError() != 0 { return false; }
            self.index_bytes = capacity;
        }
        glBufferSubData(ELEMENT_ARRAY_BUFFER, 0, bytes as isize, self.indices.as_ptr().cast());
        // The shared submission check observes upload and draw errors together.
        true
    }

    // Invalidating one immutable page version invalidates all derived GPU storage.
    unsafe fn release_world_view(&mut self, id: usize) {
        if self.environment_cube.is_some_and(|cube|cube.key.faces.contains(&(id as u32))) {
            self.retire_environment_cube();
        }
        for (role,slot) in [&mut self.world_textures[id], &mut self.world_data_textures[id]].into_iter().enumerate() {
            if *slot != 0 {
                glDeleteTextures(1, slot);
                *slot = 0;
                self.resident_bytes -= self.world_view_bytes[id][role];
                self.world_view_bytes[id][role]=0;
            }
        }
    }

    unsafe fn retire_environment_cube(&mut self) {
        if let Some(cube) = self.environment_cube.take() {
            cube.destroy();
            self.resident_bytes -= cube.key.payload();
        }
    }

    unsafe fn prepare_environment_cube(&self, frame:&crate::world_frame::WorldFrame<'_>) -> Result<PendingEnvironment,i32> {
        let Some(plan) = frame.ibl.as_ref() else { return Ok(PendingEnvironment::existing(0)); };
        let key = CubeKey { id:plan.cube_id, version:plan.cube_version, edge:plan.edge, flags:plan.flags, faces:plan.faces };
        let views = if key.flags & 1 != 0 { &self.world_textures } else { &self.world_data_textures };
        let mut sources = [0;6];
        for (i,slot) in key.faces.into_iter().enumerate() {
            let slot = slot as usize;
            // ETC2 pages deliberately do not expose an ordinary RGBA extent.
            // They cannot be silently converted to this first cube profile.
            if slot == 0 || slot >= PAGE_SLOTS || views[slot] == 0 { return Err(MISSING_PAGE); }
            if self.page_sizes[slot] != [key.edge, key.edge] { return Err(INVALID); }
            sources[i] = views[slot];
        }
        if let Some(cached) = self.environment_cube.filter(|cube|cube.key == key) {
            return Ok(PendingEnvironment::existing(cached.texture));
        }
        let charge=key.payload();
        // Retain the previous copy until the six new faces and mip chain are
        // confirmed. Derived payload consumes the same residency budget.
        if self.resident_bytes.checked_add(self.layers.ledger.resident_bytes()).and_then(|n|n.checked_add(charge)).is_none_or(|n|n>MAX_RESIDENT_BYTES) { return Err(INVALID); }
        let cube=EnvironmentCube::create(key,sources).ok_or(GPU_FAILURE)?;
        Ok(PendingEnvironment { texture:cube.texture,staged:Some(cube) })
    }

    unsafe fn upload_layer_geometry(&mut self,frame:LayerDrawFrame)->Option<frame::Header>{
        self.vertices=frame.vertices;self.indices=frame.indices;self.lights=frame.lights;self.darks=frame.darks;self.batches=frame.batches;
        if !self.upload_lights()||!self.upload_darks()||!self.upload_indices(){return None;}
        glBindBuffer(ARRAY_BUFFER,self.buffer);
        let size=self.vertices.len()*size_of::<Vertex>();
        if size>self.buffer_bytes{
            let capacity=size.next_power_of_two();
            glBufferData(ARRAY_BUFFER,capacity as isize,ptr::null(),DYNAMIC_DRAW);
            if glGetError()!=0{return None;}self.buffer_bytes=capacity;
        }
        if size!=0{glBufferSubData(ARRAY_BUFFER,0,size as isize,self.vertices.as_ptr().cast());}
        Some(frame.header)
    }

    unsafe fn bake_layer(&mut self,packet:&[u8])->i32{
        let bake=match project_layers::decode_bake(packet,&self.page_sizes){Ok(v)=>v,Err(e)=>return layer_status(e)};
        if bake.meta.size.iter().any(|n|*n>self.texture_limit){return INVALID;}
        let meta=match self.layers.ledger.begin(&bake,self.resident_bytes){Ok(v)=>v,Err(e)=>return layer_status(e)};
        if !self.layers.begin_gpu(){let _=self.layers.ledger.finish(meta.key,false);return GPU_FAILURE;}
        let candidate=BakeTarget::create(meta.size);
        let rendered=if let Some(target)=&candidate{
            let header=self.upload_layer_geometry(bake.frame);
            if self.project.is_none(){self.project=ProjectPipeline::create(self.codes);}
            match (header,self.project.as_mut()){
                (Some(header),Some(pipeline))=>pipeline.render(&header,meta.size,self.vao,&self.textures,&self.world_textures,&self.world_data_textures,
                    &self.batches,(&self.vertices,&self.indices),None,Default::default(),BTreeMap::new(),0,Some(target.framebuffer),None,false,&self.opaque_pages),
                _=>false
            }
        }else{false};
        // Explicit static bake acknowledgement means completion, not queued GL
        // work. The ordered owner context also completes earlier layer reads.
        glFinish();
        let error=glGetError();
        if let Some(target)=candidate{
            if rendered&&error==0{return if self.layers.publish(meta.key,target.into_texture()){0}else{GPU_FAILURE};}
            target.destroy();
        }
        let _=self.layers.ledger.finish(meta.key,false);
        GPU_FAILURE
    }

    unsafe fn present_layers(&mut self,packet:&[u8],physical:[u32;2])->i32{
        let present=match project_layers::decode_present(packet,&self.page_sizes,&self.layers.ledger,physical){
            Ok(v)=>v,Err(e)=>return layer_status(e)
        };
        let Some(header)=self.upload_layer_geometry(present.frame)else{return GPU_FAILURE;};
        if self.project.is_none(){self.project=ProjectPipeline::create(self.codes);}
        let Some(pipeline)=self.project.as_mut()else{return GPU_FAILURE;};
        let previous=self.layers.draw_calls;
        if pipeline.render(&header,physical,self.vao,&self.textures,&self.world_textures,&self.world_data_textures,
            &self.batches,(&self.vertices,&self.indices),None,Default::default(),BTreeMap::new(),0,None,Some((&mut self.layers,&present.placements)),false,&self.opaque_pages){
            0
        }else{self.layers.draw_calls=previous;GPU_FAILURE}
    }

    unsafe fn draw(&mut self, bytes: &[u8], width: u32, height: u32, portable: bool) -> i32 {
        if bytes.starts_with(b"LFR1"){return self.present_layers(bytes,[width,height]);}
        let mut instance_rows = BTreeMap::new();
        let world = if matches!(bytes.get(..4), Some(b"E3D1" | b"E3D2" | b"E3D3" | b"E3D4" | b"E3D5" | b"E3D6" | b"E3D7" | b"E3D8" | b"E3D9" | b"E3DA" | b"E3DB")) {
            let Some(mut scene) = crate::world_frame::WorldFrame::parse(bytes) else { return INVALID; };
            let world = self.project.as_ref().and_then(|p| p.world.as_ref());
            let inherit = scene.batches.is_none() || scene.base.is_some();
            if scene.batches.is_some() && !self.world_uploads.complete(&scene) { return INVALID; }
            let preceding = world.filter(|_| inherit);
            let prior = world.and_then(|w| w.confirmed);
            // A stale reuse key cannot authorize reading a target from another
            // generation. Request this same tick's full geometry + mirror refresh.
            if scene.format==crate::world_frame::COMPOSABLE_MAGIC && scene.reflection.as_ref().is_some_and(|plan| !plan.update && !world.is_some_and(|w|w.has_reflection_base(plan))) {return MISSING_WORLD_BASE;}
            let mesh_bytes = |id| self.world_uploads.mesh_bytes(id).or_else(|| preceding.and_then(|w| w.mesh_bytes(id)));
            let mesh_joints = |id| self.world_uploads.mesh_joints(id).or_else(|| preceding.and_then(|w| w.mesh_joints(id)));
            let confirmed = world.into_iter().flat_map(|w| w.mesh_sizes());
            if portable {
                if let Err(status) = scene.validate_portable_resident(prior, mesh_bytes, mesh_joints, confirmed) { return status; }
            } else {
                if let Err(error) = scene.validate_residency(prior, mesh_bytes, confirmed) {
                    return match error {
                        crate::world_frame::DeltaError::MissingBase => MISSING_WORLD_BASE,
                        crate::world_frame::DeltaError::OverBudget => INVALID,
                    };
                }
                if (scene.format == crate::world_frame::SKIN_MAGIC || scene.batches.is_some()) &&
                    !scene.valid_palettes(mesh_joints) { return INVALID; }
            }
            if matches!(scene.format,crate::world_frame::INSTANCED_MAGIC|crate::world_frame::MIXED_MAGIC|crate::world_frame::COMPOSABLE_MAGIC) {
                let empty=BTreeMap::new();
                // Geometry and instances must share the same confirmed predecessor.
                // Resolve and validate every active lane before allocating GPU names.
                let confirmed=world.map_or(&empty,|w|w.instance_rows());
                instance_rows=match crate::world_frame::resolve_instances(&scene,confirmed,scene.base.is_some()) {
                    Ok(rows)=>rows,
                    Err(crate::world_frame::InstanceError::MissingBase)=>return MISSING_WORLD_BASE,
                    Err(crate::world_frame::InstanceError::Invalid)=>return INVALID,
                };
            }
            if scene.depth_post.as_ref().is_some_and(|p|p.descriptor.flags&4!=0){return INVALID;}
            if scene.hook_profile {
                let existing=world.and_then(|pipeline|pipeline.hook_catalog());
                if scene.hook_catalog.as_ref().or(existing).is_some_and(|c|c.dialect!=0){return INVALID;}
                if existing.is_none()&&prior.is_some()&&scene.hook_catalog.is_some(){return INVALID;}
                if !scene.resolve_hooks(existing){return INVALID;}
            }
            if scene.fx.is_some() {
                let catalog=world.and_then(|pipeline|pipeline.shader_catalog());
                // Register the project catalog at its first opted-in World3D frame, not during later interaction.
                if catalog.is_none() && prior.is_some() && scene.fx.as_ref().is_some_and(|fx|fx.catalog.is_some()) { return INVALID; }
                if !scene.resolve_fragments(catalog) { return INVALID; }
            }
            if scene.draws.iter().any(|d| [d.page,d.emissive_page].into_iter().any(|p|p!=0 && self.world_textures[p]==0)
                || [d.metal_rough_page,d.normal_page,d.occlusion_page].into_iter().any(|p| p != 0 && self.world_data_textures[p] == 0)) {
                return MISSING_PAGE;
            }
            Some(scene)
        } else { None };
        let standalone_coded=bytes.starts_with(b"CBR1");
        let coded=standalone_coded||world.as_ref().is_some_and(|frame|frame.coded_hud);
        let hud=if standalone_coded{
            let Some(body)=crate::coded_color_frame::decode(bytes,255)else{return INVALID;};
            body
        }else{world.as_ref().map_or(bytes,|frame|frame.overlay)};
        let header = match frame::prepare_lit_frame(hud, &self.page_sizes, &mut self.vertices, &mut self.batches, &mut self.indices, &mut self.lights,&mut self.darks) {
            Ok(header) => header,
            Err(error) => return error as i32,
        };
        if !header.project && self.batches.iter().any(|b| !self.opaque_pages[b.page]) { return INVALID; }
        if coded&&!crate::coded_color_frame::normal_batches(&header,&self.batches){return INVALID;}
        // Resolve all retained HUD identities against this renderer generation before
        // GPU work. A stale layer cannot express a lost World3D predecessor.
        let retained=match world.as_ref().and_then(|scene|scene.layer_placements.as_ref()){
            Some(rows)=>match project_layers::validate_placements(rows,&self.layers.ledger,header.size,[width,height]){
                Ok(placements)=>Some(placements),
                Err(LayerError::MissingLayer|LayerError::MissingPage)=>return MISSING_PAGE,
                Err(_)=>return INVALID,
            },
            None=>None,
        };
        // Only a fully validated frame may create its derived cube. A valid
        // non-IBL frame retires that owned storage after successful submission.
        let environment = if let Some(scene)=&world {
            match self.prepare_environment_cube(scene) { Ok(texture)=>texture, Err(status)=>return status }
        } else { PendingEnvironment::existing(0) };
        if !self.upload_lights() || !self.upload_darks() { return GPU_FAILURE; }
        glBindBuffer(ARRAY_BUFFER, self.buffer);
        let size = self.vertices.len() * size_of::<Vertex>();
        if size > self.buffer_bytes {
            let capacity = size.next_power_of_two();
            glBufferData(ARRAY_BUFFER, capacity as isize, ptr::null(), DYNAMIC_DRAW);
            if glGetError() != 0 { return GPU_FAILURE; }
            self.buffer_bytes = capacity;
        }
        glViewport(0, 0, width as i32, height as i32);
        if header.project {
            if !self.upload_indices() { return GPU_FAILURE; }
            if self.project.is_none() { self.project = ProjectPipeline::create(self.codes); }
            let Some(pipeline) = &mut self.project else { return GPU_FAILURE; };
            if let Some(catalog)=world.as_ref().and_then(|f|f.hook_catalog.as_ref()){
                if !pipeline.prepare_hooks(catalog){return HOOK_COMPILE_FAILED;}
            }
            if size != 0 { glBufferSubData(ARRAY_BUFFER, 0, size as isize, self.vertices.as_ptr().cast()); }
            let previous=self.layers.draw_calls;
            let count=retained.as_ref().map_or(0,|placements|placements.len() as u32);
            return if pipeline.render(&header, [width, height], self.vao, &self.textures, &self.world_textures, &self.world_data_textures, &self.batches, (&self.vertices, &self.indices), world.as_ref(), self.world_uploads.take(), instance_rows,environment.texture,None,retained.as_deref().map(|placements|(&mut self.layers,placements)),coded,&self.opaque_pages) {
                environment.commit(self);
                self.layers.draw_calls=count;
                0
            } else {
                self.layers.draw_calls=previous;
                GPU_FAILURE
            };
        }
        let [r, g, b, a] = header.clear.map(|v| v as f32 / 255.0);
        glClearColor(r, g, b, a);
        glClear(COLOR_BUFFER_BIT);
        if size == 0 { environment.commit(self); return 0; }
        glUseProgram(self.program);
        glBindVertexArray(self.vao);
        glUniform2f(self.logical_size, header.size[0], header.size[1]);
        glBufferSubData(ARRAY_BUFFER, 0, size as isize, self.vertices.as_ptr().cast());
        // This path mixes the codes of its pictures.
        glBindSampler(0, self.codes);
        for batch in &self.batches {
            glBindTexture(TEXTURE_2D, self.textures[batch.page]);
            glDrawArrays(TRIANGLES, batch.first, batch.count);
        }
        glBindSampler(0, 0);
        // This acknowledges command recording, not GPU completion or presentation.
        environment.commit(self);
        0
    }
}

fn layer_status(error:LayerError)->i32{
    match error{LayerError::Invalid=>1,LayerError::MissingLayer|LayerError::MissingPage=>2,LayerError::Stale|LayerError::Pending=>3,LayerError::Budget=>4}
}
#[no_mangle]
pub extern "C" fn egret_renderer_project_layer_version()->u32{2}
#[no_mangle]
pub extern "C" fn egret_renderer_project_srgb_blend_version()->u32{1}
#[no_mangle]
pub unsafe extern "C" fn egret_renderer_bake_layer(ptr:*mut EgretRenderer,bytes:*const u8,length:usize)->i32{
    crate::ffi_guard(INVALID, || unsafe {
        let Some(renderer)=ptr.as_mut()else{return INVALID;};
        if bytes.is_null()||!(48..=MAX_FRAME_BYTES+24).contains(&length){return INVALID;}
        renderer.bake_layer(slice::from_raw_parts(bytes,length))
    })
}
#[no_mangle]
pub unsafe extern "C" fn egret_renderer_release_layer(ptr:*mut EgretRenderer,bytes:*const u8,length:usize)->i32{
    crate::ffi_guard(INVALID, || unsafe {
        let Some(renderer)=ptr.as_mut()else{return INVALID;};
        if bytes.is_null()||length!=16{return INVALID;}
        let key=match project_layers::decode_release(slice::from_raw_parts(bytes,length)){Ok(v)=>v,Err(e)=>return layer_status(e)};
        match renderer.layers.release(key){Ok(())=>0,Err(e)=>layer_status(e)}
    })
}
#[no_mangle]
pub unsafe extern "C" fn egret_renderer_layer_bytes(ptr:*const EgretRenderer)->usize{
    crate::ffi_guard(0, || unsafe { ptr.as_ref().map_or(0,|r|r.layers.ledger.resident_bytes()) })
}
#[no_mangle]
pub unsafe extern "C" fn egret_renderer_layer_count(ptr:*const EgretRenderer)->usize{
    crate::ffi_guard(0, || unsafe { ptr.as_ref().map_or(0,|r|r.layers.ledger.ready_count()) })
}
#[no_mangle]
pub unsafe extern "C" fn egret_renderer_layer_draw_calls(ptr:*const EgretRenderer)->u32{
    crate::ffi_guard(0, || unsafe { ptr.as_ref().map_or(0,|r|r.layers.draw_calls) })
}
#[no_mangle]
pub unsafe extern "C" fn egret_renderer_create() -> *mut EgretRenderer {
    crate::ffi_guard(ptr::null_mut(), || unsafe {
        EgretRenderer::create().map_or(ptr::null_mut(), |r| Box::into_raw(Box::new(r)))
    })
}

#[no_mangle]
pub extern "C" fn egret_renderer_world_program_prewarm_version()->u32{1}

/// Compiles material and shadow programs on the current renderer's GL thread.
/// A successful result is context-owned and never acknowledges a visible frame.
#[no_mangle]
pub unsafe extern "C" fn egret_renderer_prepare_world_programs(ptr:*mut EgretRenderer,bytes:*const u8,len:usize)->i32{
    crate::ffi_guard(-1, || unsafe {
        let Some(renderer)=ptr.as_mut()else{return -1;};
        if len>49_120 || (len!=0&&bytes.is_null()){return -1;}
        let catalog=if len==0{None}else{
            let Some(catalog)=crate::world_shader::hooks::HookCatalog::parse(core::slice::from_raw_parts(bytes,len))else{return -1;};
            if catalog.dialect!=0{return -1;}
            Some(catalog)
        };
        if renderer.project.is_none(){renderer.project=ProjectPipeline::create(renderer.codes);}
        let Some(project)=renderer.project.as_mut()else{return -1;};
        let Some(count)=project.prewarm_world_programs(catalog.as_ref())else{return -1;};
        // Loading UI is allowed to present before the first World3D frame. Only an
        // empty, explicitly prepared program owner may outlive those HUD-only draws.
        if project.world.as_ref().is_some_and(|world|world.confirmed.is_none()&&world.resident_bytes()==0&&world.instance_bytes()==0){
            renderer.prewarm_pending=true;
        }
        count as i32
    })
}

/// One step of building the custom 2D shaders that the scripts of the game asked for, on the thread of the context: before
/// each frame, and whenever `egret_shaders_pending` says that they wait. The renderer keeps a share of the list, so frames
/// find their programs in it. Gives how many are left, or -1 where the renderer has none of its own programs.
#[no_mangle]
pub unsafe extern "C" fn egret_renderer_build_shaders(ptr:*mut EgretRenderer,shaders:*const crate::project_shader_store::EgretShaders)->i32{
    crate::ffi_guard(-1, || unsafe {
        let (Some(renderer),Some(list))=(ptr.as_mut(),crate::project_shader_store::share(shaders)) else{return -1;};
        if renderer.project.is_none(){renderer.project=ProjectPipeline::create(renderer.codes);}
        renderer.project.as_mut().map_or(-1,|project|project.build_shaders(list) as i32)
    })
}

/// Gives a renderer the list without building anything of it: a frame that needs a program then waits for it.
#[no_mangle]
pub unsafe extern "C" fn egret_renderer_adopt_shaders(ptr:*mut EgretRenderer,shaders:*const crate::project_shader_store::EgretShaders)->i32{
    crate::ffi_guard(-1, || unsafe {
        let (Some(renderer),Some(list))=(ptr.as_mut(),crate::project_shader_store::share(shaders)) else{return -1;};
        if renderer.project.is_none(){renderer.project=ProjectPipeline::create(renderer.codes);}
        renderer.project.as_mut().map_or(-1,|project|{project.adopt_shaders(list);0})
    })
}

#[no_mangle]
pub unsafe extern "C" fn egret_renderer_world_program_count(ptr:*const EgretRenderer)->u32{
    crate::ffi_guard(0, || unsafe {
        ptr.as_ref().and_then(|renderer|renderer.project.as_ref()).map_or(0,|project|project.world_program_count() as u32)
    })
}

#[no_mangle]
pub unsafe extern "C" fn egret_renderer_destroy(ptr: *mut EgretRenderer) {
    crate::ffi_guard((), || unsafe {
        if !ptr.is_null() {
            let mut renderer = Box::from_raw(ptr);
            renderer.delete_gl();
        }
    });
}

#[no_mangle]
pub unsafe extern "C" fn egret_renderer_abandon(ptr: *mut EgretRenderer) {
    crate::ffi_guard((), || unsafe {
        if !ptr.is_null() {
            drop(Box::from_raw(ptr));
        }
    });
}

#[no_mangle]
pub unsafe extern "C" fn egret_renderer_upload(
    ptr: *mut EgretRenderer, page: u32, width: u32, height: u32, rgba: *const u8, length: usize,
) -> i32 {
    crate::ffi_guard(INVALID, || unsafe {
        let Some(renderer) = ptr.as_mut() else { return INVALID; };
        let index = page as usize;
        let limit = renderer.texture_limit.min(MAX_DIMENSION);
        if index == 0 || index >= PAGE_SLOTS || !(1..=limit).contains(&width)
            || !(1..=limit).contains(&height) || rgba.is_null() || length > MAX_PAGE_BYTES
            || u64::from(width) * u64::from(height) * 4 != length as u64
        {
            return INVALID;
        }
        let rgba = slice::from_raw_parts(rgba, length);
        // Peak resident bytes include both the old and replacement textures during allocation.
        if renderer.resident_bytes + renderer.layers.ledger.resident_bytes() + length > MAX_RESIDENT_BYTES { return INVALID; }
        let canonical = canonical_page(rgba);
        // Replace atomically. On a failed allocation the prior page remains drawable.
        let Some(name) = texture(width, height, canonical.as_deref().unwrap_or(rgba), renderer.codes != 0) else { return GPU_FAILURE; };
        renderer.opaque_pages[index] = canonical.is_none();
        renderer.release_world_view(index);
        let old = renderer.textures[index];
        renderer.textures[index] = name;
        glDeleteTextures(1, &old);
        renderer.resident_bytes += length;
        let [old_w, old_h] = renderer.page_sizes[index];
        renderer.resident_bytes -= old_w as usize * old_h as usize * 4;
        renderer.page_sizes[index] = [width, height];
        0
    })
}

/// GLES3 guarantees ETC2/EAC color and linear data formats. Independent from frame version.
#[no_mangle]
pub extern "C" fn egret_renderer_world_compressed_etc2_version()->u32{1}

unsafe fn etc2_texture(info:&crate::texture_etc2::EgretEtc2Info,packet:&[u8],linear:bool)->Option<u32>{
    let mut name=0;glGenTextures(1,&mut name);if name==0{return None;}
    glActiveTexture(TEXTURE0);glBindTexture(TEXTURE_2D,name);
    for (key,value) in [(TEXTURE_MAG_FILTER,LINEAR_FILTER),(TEXTURE_MIN_FILTER,LINEAR_MIPMAP_LINEAR),(TEXTURE_WRAP_S,REPEAT),(TEXTURE_WRAP_T,REPEAT)] {glTexParameteri(TEXTURE_2D,key,value);}
    // Upload every authored level unchanged. A world-only page has no RGBA
    // staging texture, alpha premultiplication or generated mip chain.
    let format=if linear{ETC2_RGBA8}else{ETC2_SRGBA8};
    for (level,(width,height,bytes)) in info.levels(packet).enumerate(){
        glCompressedTexImage2D(TEXTURE_2D,level as i32,format,width as i32,height as i32,0,bytes.len()as i32,bytes.as_ptr().cast());
    }
    if glGetError()!=0{glDeleteTextures(1,&name);return None;}
    Some(name)
}
#[no_mangle]
pub unsafe extern "C" fn egret_renderer_upload_etc2(ptr:*mut EgretRenderer,page:u32,packet:*const u8,length:usize)->i32{
    crate::ffi_guard(INVALID, || unsafe {
        let Some(renderer)=ptr.as_mut()else{return INVALID};let id=page as usize;
        if id==0||id>=PAGE_SLOTS||packet.is_null()||length>crate::texture_etc2::MAX_PACKET_BYTES{return INVALID;}
        let packet=slice::from_raw_parts(packet,length);let Some(info)=crate::texture_etc2::parse(packet)else{return INVALID};
        let charge=info.payload_bytes*(info.roles.count_ones()as usize);
        if info.width>renderer.texture_limit||info.height>renderer.texture_limit||renderer.resident_bytes+renderer.layers.ledger.resident_bytes()+charge>MAX_RESIDENT_BYTES{return INVALID;}
        let mut candidate=[0u32;2];
        for role in 0..2 {if info.roles&(1<<role)!=0 {
            match etc2_texture(&info,packet,role==1){Some(name)=>candidate[role]=name,None=>{glDeleteTextures(2,candidate.as_ptr());return GPU_FAILURE;}}
        }}
        // The old page and both world roles remain live until all allocations succeed.
        renderer.release_world_view(id);glDeleteTextures(1,&renderer.textures[id]);renderer.textures[id]=0;
        let [w,h]=renderer.page_sizes[id];renderer.resident_bytes-=w as usize*h as usize*4;renderer.page_sizes[id]=[0;2];
        renderer.world_textures[id]=candidate[0];renderer.world_data_textures[id]=candidate[1];
        renderer.world_view_bytes[id]=candidate.map(|n|if n==0{0}else{info.payload_bytes});
        renderer.resident_bytes+=charge;0
    })
}
/// Sum of committed page/mip payloads; excludes backend allocation overhead and transient work.
#[no_mangle]
pub unsafe extern "C" fn egret_renderer_texture_payload_bytes(ptr:*const EgretRenderer)->usize{
    crate::ffi_guard(0, || unsafe { ptr.as_ref().map_or(0,|r|r.resident_bytes) })
}

/// Prepare the native sRGB view from the original immutable bytes of a published page.
#[no_mangle]
pub unsafe extern "C" fn egret_renderer_prepare_world_page(
    ptr: *mut EgretRenderer, page: u32, rgba: *const u8, length: usize,
) -> i32 {
    crate::ffi_guard(INVALID, || unsafe { prepare_world_view(ptr, page, rgba, length, false) })
}

/// A glTF normal or metal/roughness map stores linear channel data.
#[no_mangle]
pub unsafe extern "C" fn egret_renderer_prepare_world_data_page(
    ptr: *mut EgretRenderer, page: u32, rgba: *const u8, length: usize,
) -> i32 {
    crate::ffi_guard(INVALID, || unsafe { prepare_world_view(ptr, page, rgba, length, true) })
}

unsafe fn prepare_world_view(
    ptr: *mut EgretRenderer, page: u32, rgba: *const u8, length: usize, linear_data: bool,
) -> i32 {
    let Some(renderer) = ptr.as_mut() else { return INVALID; };
    let id = page as usize;
    if id == 0 || id >= PAGE_SLOTS || rgba.is_null() { return INVALID; }
    if renderer.textures[id] == 0 { return MISSING_PAGE; }
    let [w, h] = renderer.page_sizes[id];
    if length != w as usize * h as usize * 4 { return INVALID; }
    let views = if linear_data { &mut renderer.world_data_textures } else { &mut renderer.world_textures };
    if views[id] != 0 { return 0; }
    let mip_bytes = crate::world_frame::mip_bytes([w, h]);
    if renderer.resident_bytes + renderer.layers.ledger.resident_bytes() + mip_bytes > MAX_RESIDENT_BYTES { return INVALID; }
    let mut name = 0;
    glGenTextures(1, &mut name);
    if name == 0 { return GPU_FAILURE; }
    glBindTexture(TEXTURE_2D, name);
    glTexParameteri(TEXTURE_2D, TEXTURE_MAG_FILTER, LINEAR_FILTER);
    glTexParameteri(TEXTURE_2D, TEXTURE_MIN_FILTER, LINEAR_MIPMAP_LINEAR);
    glTexParameteri(TEXTURE_2D, TEXTURE_WRAP_S, REPEAT);
    glTexParameteri(TEXTURE_2D, TEXTURE_WRAP_T, REPEAT);
    // glTF UVs address the first decoded row at v=0. SRGB8 decodes before filtering;
    // the shared 2D page retains its own premultiplication and atlas sampler.
    glTexImage2D(TEXTURE_2D, 0, if linear_data { RGBA8 } else { SRGB8_ALPHA8 }, w as i32, h as i32, 0, RGBA, UNSIGNED_BYTE, rgba.cast());
    glGenerateMipmap(TEXTURE_2D);
    if glGetError() != 0 {
        glDeleteTextures(1, &name);
        return GPU_FAILURE;
    }
    views[id] = name;
    renderer.world_view_bytes[id][usize::from(linear_data)]=mip_bytes;
    renderer.resident_bytes += mip_bytes;
    0
}

#[no_mangle]
pub unsafe extern "C" fn egret_renderer_release(ptr: *mut EgretRenderer, page: u32) -> i32 {
    crate::ffi_guard(INVALID, || unsafe {
        let Some(renderer) = ptr.as_mut() else { return INVALID; };
        let index = page as usize;
        if index == 0 || index >= PAGE_SLOTS { return INVALID; }
        let name = renderer.textures[index];
        if name == 0 && renderer.world_textures[index]==0 && renderer.world_data_textures[index]==0 { return MISSING_PAGE; }
        glDeleteTextures(1, &name);
        renderer.release_world_view(index);
        renderer.textures[index] = 0;
        let [w, h] = renderer.page_sizes[index];
        renderer.resident_bytes -= w as usize * h as usize * 4;
        renderer.page_sizes[index] = [0; 2];
        0
    })
}

/// SMP1 minimum LOD (v1), plus optional device-limited anisotropy (v2).
#[no_mangle]
pub extern "C" fn egret_renderer_world_adaptive_sampler_version()->u32{2}
/// Independent segmented E3G2 geometry stream; ordinary E3G1 limits remain unchanged.
#[no_mangle]
pub extern "C" fn egret_renderer_world_segmented_geometry_version()->u32{1}
/// Candidate definition payload; includes claimed bytes of unfinished meshes.
#[no_mangle]
pub unsafe extern "C" fn egret_renderer_world_staged_geometry_bytes(ptr:*const EgretRenderer)->usize{
    crate::ffi_guard(0, || unsafe { ptr.as_ref().map_or(0,|r|r.world_uploads.staged_payload_bytes()) })
}
/// Peak logical bytes of the single mesh assembly during the current transaction.
#[no_mangle]
pub unsafe extern "C" fn egret_renderer_world_geometry_assembly_peak(ptr:*const EgretRenderer)->usize{
    crate::ffi_guard(0, || unsafe { ptr.as_ref().map_or(0,|r|r.world_uploads.assembly_peak_bytes()) })
}

/// Committed logical vertex/index payload in the GL stores (not driver memory).
#[no_mangle]
pub unsafe extern "C" fn egret_renderer_world_geometry_bytes(ptr: *const EgretRenderer) -> usize {
    crate::ffi_guard(0, || unsafe {
        ptr.as_ref().and_then(|r| r.project.as_ref()).and_then(|p| p.world.as_ref()).map_or(0, |w| w.resident_bytes())
    })
}

/// Exact retained Rust vertex/index Vec capacity, excluding allocator overhead,
/// bridge recovery copies and driver-side bytes. Streamed mesh definitions retain none.
#[no_mangle]
pub unsafe extern "C" fn egret_renderer_world_cpu_geometry_bytes(ptr: *const EgretRenderer) -> usize {
    crate::ffi_guard(0, || unsafe {
        ptr.as_ref().and_then(|r| r.project.as_ref()).and_then(|p| p.world.as_ref()).map_or(0, |w| w.resident_cpu_geometry_bytes())
    })
}

/// Live segmented assembly capacity, not the logical admitted transaction size or its peak.
#[no_mangle]
pub unsafe extern "C" fn egret_renderer_world_geometry_assembly_cpu_bytes(ptr: *const EgretRenderer) -> usize {
    crate::ffi_guard(0, || unsafe { ptr.as_ref().map_or(0, |r| r.world_uploads.assembly_cpu_bytes()) })
}

/// Last accepted world target and physical HUD dimensions; zero before presentation.
/// A refused or staged packet cannot change this sample.
#[no_mangle]
pub unsafe extern "C" fn egret_renderer_presented_dimensions(ptr: *const EgretRenderer, out: *mut u32) {
    crate::ffi_guard((), || unsafe {
        if !out.is_null() {
            let sizes = ptr.as_ref().map_or([0;4], |r| r.presented_dimensions);
            ptr::copy_nonoverlapping(sizes.as_ptr(), out, sizes.len());
        }
    });
}

/// Accepted native instance stream bytes, separate from immutable mesh geometry.
#[no_mangle]
pub unsafe extern "C" fn egret_renderer_world_instance_bytes(ptr: *const EgretRenderer) -> usize {
    crate::ffi_guard(0, || unsafe {
        ptr.as_ref().and_then(|r|r.project.as_ref()).and_then(|p|p.world.as_ref()).map_or(0,|w|w.instance_bytes())
    })
}

#[no_mangle]
pub unsafe extern "C" fn egret_renderer_world_instance_upload_bytes(ptr: *const EgretRenderer) -> usize {
    crate::ffi_guard(0, || unsafe {
        ptr.as_ref().and_then(|r|r.project.as_ref()).and_then(|p|p.world.as_ref()).map_or(0,|w|w.instance_upload_bytes())
    })
}

#[no_mangle]
pub unsafe extern "C" fn egret_renderer_world_instance_copy_bytes(ptr: *const EgretRenderer) -> usize {
    crate::ffi_guard(0, || unsafe {
        ptr.as_ref().and_then(|r|r.project.as_ref()).and_then(|p|p.world.as_ref()).map_or(0,|w|w.instance_copy_bytes())
    })
}

#[no_mangle]
pub unsafe extern "C" fn egret_renderer_world_instanced_draw_calls(ptr: *const EgretRenderer) -> u32 {
    crate::ffi_guard(0, || unsafe {
        ptr.as_ref().and_then(|r|r.project.as_ref()).and_then(|p|p.world.as_ref()).map_or(0,|w|w.instance_draw_calls())
    })
}

/// Actual indexed calls and submitted triangles, including World3D shadow/reflection passes.
#[no_mangle]
pub unsafe extern "C" fn egret_renderer_world_draw_calls(ptr: *const EgretRenderer) -> u32 {
    crate::ffi_guard(0, || unsafe {
        ptr.as_ref().and_then(|r|r.project.as_ref()).and_then(|p|p.world.as_ref()).map_or(0,|w|w.draw_calls())
    })
}

#[no_mangle]
pub unsafe extern "C" fn egret_renderer_world_triangles(ptr: *const EgretRenderer) -> u64 {
    crate::ffi_guard(0, || unsafe {
        ptr.as_ref().and_then(|r|r.project.as_ref()).and_then(|p|p.world.as_ref()).map_or(0,|w|w.triangles())
    })
}

#[no_mangle]
pub unsafe extern "C" fn egret_renderer_world_instanced_triangles(ptr: *const EgretRenderer) -> u64 {
    crate::ffi_guard(0, || unsafe {
        ptr.as_ref().and_then(|r|r.project.as_ref()).and_then(|p|p.world.as_ref()).map_or(0,|w|w.instance_triangles())
    })
}

#[no_mangle]
pub unsafe extern "C" fn egret_renderer_draw(
    ptr: *mut EgretRenderer, bytes: *const u8, length: usize, width: u32, height: u32,
) -> i32 {
    crate::ffi_guard(INVALID, || unsafe { draw_packet(ptr, bytes, length, width, height, DrawProfile::Android) })
}

/// Preserve the standalone portable profile for callers with no delivery receipt.
#[no_mangle]
pub unsafe extern "C" fn egret_renderer_draw_portable(
    ptr: *mut EgretRenderer, bytes: *const u8, length: usize, width: u32, height: u32,
) -> i32 {
    crate::ffi_guard(INVALID, || unsafe { draw_packet(ptr, bytes, length, width, height, DrawProfile::PortableFull) })
}

#[no_mangle]
pub unsafe extern "C" fn egret_renderer_draw_portable_resident(
    ptr: *mut EgretRenderer, bytes: *const u8, length: usize, width: u32, height: u32,
) -> i32 {
    crate::ffi_guard(INVALID, || unsafe { draw_packet(ptr, bytes, length, width, height, DrawProfile::PortableResident) })
}

/// E3DA only extends the negotiated resident portable profile, not the legacy entry.
#[no_mangle]
pub unsafe extern "C" fn egret_renderer_draw_portable_mixed_resident(
    ptr:*mut EgretRenderer, bytes:*const u8, length:usize, width:u32, height:u32,
) -> i32 {
    crate::ffi_guard(INVALID, || unsafe { draw_packet(ptr,bytes,length,width,height,DrawProfile::PortableMixedResident) })
}

/// E3DB opt-in entry for portable hosts; older portable entries refuse the new protocol.
#[no_mangle]
pub unsafe extern "C" fn egret_renderer_draw_portable_composable_resident(
    ptr:*mut EgretRenderer, bytes:*const u8, length:usize, width:u32, height:u32,
) -> i32 {
    crate::ffi_guard(INVALID, || unsafe { draw_packet(ptr,bytes,length,width,height,DrawProfile::PortableComposableResident) })
}

/// Release only uploads from an interrupted VM-to-GPU transaction.
#[no_mangle]
pub unsafe extern "C" fn egret_renderer_discard_world_batches(renderer: *mut EgretRenderer) {
    crate::ffi_guard((), || unsafe {
        if let Some(renderer) = renderer.as_mut() { renderer.world_uploads.clear(); }
    });
}

#[derive(Clone, Copy, PartialEq)]
enum DrawProfile { Android, PortableFull, PortableResident, PortableMixedResident, PortableComposableResident }
impl DrawProfile {
    fn resident(self)->bool { matches!(self,Self::PortableResident|Self::PortableMixedResident|Self::PortableComposableResident) }
}

unsafe fn draw_packet(
    ptr: *mut EgretRenderer, bytes: *const u8, length: usize, width: u32, height: u32, profile: DrawProfile,
) -> i32 {
    let Some(renderer) = ptr.as_mut() else { return INVALID; };
    if bytes.is_null() || !(frame::HEADER_BYTES..=crate::world_frame::TEXTURED_LIMIT).contains(&length)
        || !(1..=MAX_DIMENSION).contains(&width) || !(1..=MAX_DIMENSION).contains(&height)
    {
        renderer.world_uploads.clear();
        return INVALID;
    }
    let frame = slice::from_raw_parts(bytes, length);
    let portable = profile != DrawProfile::Android;
    // Harmony's advanced host shares the project entry point with Android;
    // the compiled renderer must also admit E3D8 before reading its catalog.
    if frame.starts_with(b"E3D8") && crate::world_gles::egret_renderer_portable_world_version() < 9 {
        renderer.world_uploads.clear();
        return INVALID;
    }
    if portable {
        let allowed = match frame.get(..4) {
            Some(b"EGR2" | b"E3D1" | b"E3D2" | b"E3D5" | b"LFR1" | b"CBR1") => true,
            Some(b"E3D3" | b"E3D4" | b"E3D6" | b"E3G1" | b"E3D7" | b"E3D9") => profile.resident(),
            Some(b"E3DA") => matches!(profile, DrawProfile::PortableMixedResident | DrawProfile::PortableComposableResident),
            Some(b"E3DB" | b"E3G2") => profile==DrawProfile::PortableComposableResident,
            _ => false,
        };
        if !allowed { renderer.world_uploads.clear(); return INVALID; }
    }
    if frame.starts_with(b"E3G1") || frame.starts_with(b"E3G2") {
        use crate::world_frame::StageError;
        let result = renderer.world_uploads.stage(frame, |g| crate::world_gles::Mesh::upload(g, true), |m| m.destroy());
        if let Err(error) = result {
            return match error { StageError::Invalid => INVALID, StageError::Upload => GPU_FAILURE };
        }
        // glBufferData consumed the complete bytes before returning. Keep
        // only pending GL names and sizes; unfinished E3G2 assembly survives.
        renderer.world_uploads.release_completed_payload();
        // No framebuffer clear, draw, resolve or predecessor publication for a batch.
        return 0;
    }
    let resident = frame.starts_with(b"E3D7") || frame.starts_with(b"E3D8") || frame.starts_with(b"E3D9") || frame.starts_with(b"E3DA") || frame.starts_with(b"E3DB");
    if !resident { renderer.world_uploads.clear(); }
    if length > MAX_FRAME_BYTES && !frame::has_length(frame) && !matches!(frame.get(..4), Some(b"E3D2" | b"E3D4" | b"E3D5" | b"E3D6" | b"E3D7" | b"E3D8" | b"E3D9" | b"E3DA" | b"E3DB" | b"LFR1" | b"CBR1")) { return INVALID; }
    let result = renderer.draw(frame, width, height, portable);
    if result == 0 {
        let world_size = if matches!(frame.get(..4), Some(b"E3D1" | b"E3D2" | b"E3D3" | b"E3D4" | b"E3D5" | b"E3D6" | b"E3D7" | b"E3D8" | b"E3D9" | b"E3DA" | b"E3DB")) {
            renderer.project.as_ref().map_or([0;2], ProjectPipeline::accepted_world_size)
        } else { [0;2] };
        renderer.presented_dimensions=[world_size[0],world_size[1],width,height];
    }
    if result==0&&!matches!(frame.get(..4),Some(b"LFR1"|b"E3DB")){renderer.layers.draw_calls=0;}
    if resident && result != 0 {
        renderer.world_uploads.clear();
        return result; // Previously presented declared geometry is still the valid predecessor.
    }
    // A refused portable packet did not replace the last presented mesh set.
    // A GPU failure invalidates the generation and is handled by the host.
    if profile.resident() && result != 0 && result != GPU_FAILURE { return result; }
    if let Some(project) = &mut renderer.project {
        if result != 0 {
            if let Some(world) = &mut project.world { world.confirmed = None; }
        } else if !matches!(frame.get(..4), Some(b"E3D1" | b"E3D2" | b"E3D3" | b"E3D4" | b"E3D5" | b"E3D6" | b"E3D7" | b"E3D8" | b"E3D9" | b"E3DA" | b"E3DB")) {
            if !renderer.prewarm_pending{if let Some(retired) = project.world.take() { retired.destroy(); }}
        }else{
            renderer.prewarm_pending=false;
        }
    }
    result
}
