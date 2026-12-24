// SPDX-License-Identifier: Apache-2.0
//! Composite into a linear-light sRGB attachment and resolve to the window's
//! premultiplied display bytes. The EGR1 benchmark retains its direct path.
use crate::{frame::{Batch, Header, EgretMaterialTint2D,PAGE_SLOTS, MULTIPLY, ADD, LINEAR,SCREEN,ERASE}, gl::*, gles::{link_program, VERTEX,TINT_VERTEX}, project_color::decode_srgb};
use crate::{world_frame::{WorldFrame,InstanceRows}, world_gles::{WorldPipeline,PendingMeshes,PendingInstances}};
use std::collections::BTreeMap;
use std::ptr;
use crate::gles::LayerGpu;
use crate::project_layers::PhysicalPlacement;

#[path = "project_effects.rs"]
mod effects;
use effects::{Effects, Part};
#[path = "project_affine_gles.rs"]
mod affine;
use affine::AffineUniforms;
#[path = "project_shader_gles.rs"]
mod shaders;
use shaders::{Shaders, Surroundings};
#[path = "world_post_gles.rs"]
mod post;
use post::PostPipeline;

const DRAW: &[u8] = concat!("#version 300 es\n", include_str!("project_draw.frag"), "\0").as_bytes();
const ATLAS_DRAW: &[u8] = concat!("#version 300 es\n#define EGRET_MAPPED_ATLAS\n", include_str!("project_draw.frag"), "\0").as_bytes();
const CODED_DRAW: &[u8] = concat!("#version 300 es\n#define EGRET_CODED_COLOR\n", include_str!("project_draw.frag"), "\0").as_bytes();
const CODED_ATLAS_DRAW: &[u8] = concat!("#version 300 es\n#define EGRET_CODED_COLOR\n#define EGRET_MAPPED_ATLAS\n", include_str!("project_draw.frag"), "\0").as_bytes();
const AFFINE_DRAW: &[u8] = concat!("#version 300 es\n#define EGRET_AFFINE_CLIP\n", include_str!("project_affine_clip.frag"), include_str!("project_draw.frag"), "\0").as_bytes();
const AFFINE_ATLAS_DRAW: &[u8] = concat!("#version 300 es\n#define EGRET_AFFINE_CLIP\n#define EGRET_MAPPED_ATLAS\n", include_str!("project_affine_clip.frag"), include_str!("project_draw.frag"), "\0").as_bytes();
const TINT_DRAW: &[u8]=concat!("#version 300 es\n#define EGRET_SPINE_TINT\n",include_str!("project_draw.frag"),"\0").as_bytes();
const TINT_ATLAS_DRAW: &[u8]=concat!("#version 300 es\n#define EGRET_SPINE_TINT\n#define EGRET_MAPPED_ATLAS\n",include_str!("project_draw.frag"),"\0").as_bytes();
const TINT_AFFINE_DRAW: &[u8]=concat!("#version 300 es\n#define EGRET_SPINE_TINT\n#define EGRET_AFFINE_CLIP\n",include_str!("project_affine_clip.frag"),include_str!("project_draw.frag"),"\0").as_bytes();
const TINT_AFFINE_ATLAS_DRAW: &[u8]=concat!("#version 300 es\n#define EGRET_SPINE_TINT\n#define EGRET_AFFINE_CLIP\n#define EGRET_MAPPED_ATLAS\n",include_str!("project_affine_clip.frag"),include_str!("project_draw.frag"),"\0").as_bytes();
const RESOLVE_VERTEX: &[u8] = b"#version 300 es\n\
void main(){ vec2 p=gl_VertexID==0 ? vec2(-1,-1) : (gl_VertexID==1 ? vec2(3,-1) : vec2(-1,3));\n\
gl_Position=vec4(p,0,1); }\n\0";
const RESOLVE: &[u8] = b"#version 300 es\n\
#ifdef EGRET_LIGHT_PAGES\n\
#define READ textureLod(working,gl_FragCoord.xy/vec2(textureSize(working,0)),0.0)\n\
#else\n\
#define READ texelFetch(working,ivec2(gl_FragCoord.xy),0)\n\
#endif\n\
precision highp float;\n\
uniform highp sampler2D working; uniform bool srgbWindow; out vec4 pixel;\n\
vec3 encoded(vec3 x){return mix(12.92*x,1.055*pow(x,vec3(1.0/2.4))-0.055,greaterThan(x,vec3(0.0031308)));}\n\
vec3 decoded(vec3 x){return mix(x/12.92,pow((x+0.055)/1.055,vec3(2.4)),greaterThan(x,vec3(0.04045)));}\n\
void main(){vec4 p=READ;vec3 c=p.rgb;\n\
#ifdef EGRET_LIGHT_PAGES\n\
// These are codes. A window is opaque nearly everywhere, and there they are what it shows.\n\
if(p.a<1.0)c=p.a>0.0 ? p.a*encoded(clamp(decoded(c)/p.a,0.0,1.0)) : vec3(0);\n\
#else\n\
c=p.a>0.0 ? p.a*encoded(clamp(c/p.a,0.0,1.0)) : vec3(0);\n\
#endif\n\
pixel=vec4(srgbWindow ? decoded(c) : c,p.a);}\n\0";

const CODED_TRANSFER: &[u8] = b"#version 300 es\nprecision highp float;\n\
uniform highp sampler2D working;uniform bool toCode;uniform bool srgbWindow;out vec4 pixel;\n\
vec3 encoded(vec3 x){return mix(12.92*x,1.055*pow(x,vec3(1.0/2.4))-0.055,greaterThan(x,vec3(0.0031308)));}\n\
vec3 decoded(vec3 x){return mix(x/12.92,pow((x+0.055)/1.055,vec3(2.4)),greaterThan(x,vec3(0.04045)));}\n\
void main(){vec4 p=texelFetch(working,ivec2(gl_FragCoord.xy),0);\n\
vec3 c=toCode ? (p.a>0.0 ? p.a*encoded(clamp(p.rgb/p.a,0.0,1.0)) : vec3(0.0)) : p.rgb;\n\
pixel=vec4(!toCode && srgbWindow ? decoded(c) : c,p.a);}\n\0";

/// A fragment stage for a context whose pages give light: see `code_sampler` in gles.rs.
fn for_light_pages(source: &[u8]) -> Vec<u8> {
    let line = source.iter().position(|byte| *byte == b'\n').map_or(0, |at| at + 1);
    [&source[..line], b"#define EGRET_LIGHT_PAGES\n", &source[line..]].concat()
}
unsafe fn link_reader(vertex: &[u8], fragment: &[u8], light_pages: bool) -> Option<u32> {
    if light_pages { link_program(vertex, &for_light_pages(fragment)) } else { link_program(vertex, fragment) }
}

/// One opt-in owner-local display-code attachment. The linear world and
/// output targets retain their existing lifetime; a mode change retires the
/// extra plane instead of retaining uncharged GPU memory.
struct CodedOutput {
    program:u32,to_code:i32,srgb_window:i32,
    framebuffer:u32,texture:u32,size:[u32;2],
}
impl CodedOutput {
    unsafe fn create()->Option<Self>{
        let program=link_program(RESOLVE_VERTEX,CODED_TRANSFER)?;
        let to_code=glGetUniformLocation(program,b"toCode\0".as_ptr().cast());
        let srgb_window=glGetUniformLocation(program,b"srgbWindow\0".as_ptr().cast());
        if to_code<0||srgb_window<0{glDeleteProgram(program);return None;}
        Some(Self{program,to_code,srgb_window,framebuffer:0,texture:0,size:[0;2]})
    }
    unsafe fn trim(&mut self){
        glDeleteFramebuffers(1,&self.framebuffer);glDeleteTextures(1,&self.texture);
        self.framebuffer=0;self.texture=0;self.size=[0;2];
    }
    unsafe fn destroy(&self){
        glDeleteFramebuffers(1,&self.framebuffer);glDeleteTextures(1,&self.texture);glDeleteProgram(self.program);
    }
    unsafe fn prepare(&mut self,size:[u32;2])->bool{
        if self.size==size&&self.framebuffer!=0{return true;}
        // The previous plane is not a presentation or recovery base. Retire
        // it before allocating a differently sized plane within the budget.
        self.trim();
        glActiveTexture(TEXTURE0);glBindSampler(0,0);
        glGenTextures(1,&mut self.texture);glBindTexture(TEXTURE_2D,self.texture);
        for (key,value) in [(TEXTURE_MIN_FILTER,NEAREST),(TEXTURE_MAG_FILTER,NEAREST),(TEXTURE_WRAP_S,CLAMP_TO_EDGE),(TEXTURE_WRAP_T,CLAMP_TO_EDGE)]{
            glTexParameteri(TEXTURE_2D,key,value);
        }
        glTexImage2D(TEXTURE_2D,0,RGBA8,size[0] as i32,size[1] as i32,0,RGBA,UNSIGNED_BYTE,ptr::null());
        glGenFramebuffers(1,&mut self.framebuffer);glBindFramebuffer(FRAMEBUFFER,self.framebuffer);
        glFramebufferTexture2D(FRAMEBUFFER,COLOR_ATTACHMENT0,TEXTURE_2D,self.texture,0);
        let complete=glCheckFramebufferStatus(FRAMEBUFFER)==FRAMEBUFFER_COMPLETE;
        glBindFramebuffer(FRAMEBUFFER,0);
        if self.framebuffer==0||self.texture==0||!complete||glGetError()!=0{self.trim();return false;}
        self.size=size;true
    }
    unsafe fn transfer(&self,source:u32,vao:u32,to_code:bool,srgb_window:bool){
        glDisable(BLEND);glDisable(SCISSOR_TEST);glDisable(DEPTH_TEST);glDisable(CULL_FACE);
        glActiveTexture(TEXTURE0);glBindSampler(0,0);
        glUseProgram(self.program);glBindVertexArray(vao);
        glUniform1i(self.to_code,i32::from(to_code));glUniform1i(self.srgb_window,i32::from(srgb_window));
        glBindTexture(TEXTURE_2D,source);glDrawArrays(TRIANGLES,0,3);
    }
}

struct DrawProgram {
    name: u32,
    size: i32,
    opacity: i32,
    linear_filter: i32,
    region: i32,
    logical_trim: i32,
    turn: i32,
    affine: Option<AffineUniforms>,
    tint:Option<[i32;2]>,
}

impl DrawProgram {
    unsafe fn create(mapped: bool, affine: bool, tint:bool,coded:bool,light_pages:bool) -> Option<Self> {
        let fragment = match (mapped,affine,tint,coded) {
            (false,false,false,false)=>DRAW,(true,false,false,false)=>ATLAS_DRAW,(false,true,false,false)=>AFFINE_DRAW,(true,true,false,false)=>AFFINE_ATLAS_DRAW,
            (false,false,true,false)=>TINT_DRAW,(true,false,true,false)=>TINT_ATLAS_DRAW,(false,true,true,false)=>TINT_AFFINE_DRAW,(true,true,true,false)=>TINT_AFFINE_ATLAS_DRAW,
            (false,false,false,true)=>CODED_DRAW,(true,false,false,true)=>CODED_ATLAS_DRAW,_=>return None,
        };
        let name = link_reader(if tint{TINT_VERTEX}else{VERTEX},fragment,light_pages)?;
        let affine_uniforms = if affine {
            let Some(uniforms) = AffineUniforms::locate(name) else {glDeleteProgram(name); return None;};
            Some(uniforms)
        } else {None};
        let location = |uniform: &[u8]| glGetUniformLocation(name, uniform.as_ptr().cast());
        let tint_uniforms=if tint {
            let v=[location(b"materialLight\0"),location(b"materialDark\0")];
            if v.contains(&-1){glDeleteProgram(name);return None;}Some(v)
        }else{None};
        let program = Self {
            linear_filter: location(b"linearFilter\0"),
            name, size: location(b"size\0"), opacity: location(b"opacity\0"), region: location(b"region\0"),
            logical_trim: if mapped { location(b"logicalTrim\0") } else { -1 },
            turn: if mapped { location(b"quarterTurn\0") } else { -1 },
            affine: affine_uniforms,
            tint:tint_uniforms,
        };
        if program.linear_filter < 0 || program.size < 0 || program.opacity < 0 || program.region < 0
            || (mapped && (program.logical_trim < 0 || program.turn < 0)) {
            glDeleteProgram(name);
            return None;
        }
        Some(program)
    }
}

pub(crate) struct ProjectPipeline {
    draw: DrawProgram,
    mapped_draw: Option<DrawProgram>,
    affine_draw: Option<DrawProgram>,
    affine_mapped_draw: Option<DrawProgram>,
    tint_draws:[Option<DrawProgram>;4],
    coded_draw:Option<DrawProgram>,
    coded_mapped_draw:Option<DrawProgram>,
    coded_output:Option<CodedOutput>,
    srgb_window:bool,
    /// The sampler that gives the codes of a page which gives light, or 0.
    codes: u32,
    resolve: u32,
    resolve_vao: u32,
    target: u32,
    target_texture: u32,
    depth: u32,
    pub(super) world: Option<WorldPipeline>,
    physical: [u32; 2],
    accepted_world_size: [u32; 2],
    effects: Effects,
    shaders: Shaders,
    post: PostPipeline,
}

impl ProjectPipeline {
    pub(crate) unsafe fn create(codes: u32) -> Option<Self> {
        let draw = DrawProgram::create(false,false,false,false,codes!=0)?;
        let Some(resolve) = link_reader(RESOLVE_VERTEX, RESOLVE, codes!=0) else {
            glDeleteProgram(draw.name);
            return None;
        };
        let mut p = Self {
            draw, mapped_draw: None, affine_draw:None, affine_mapped_draw:None,tint_draws:Default::default(),coded_draw:None,coded_mapped_draw:None,coded_output:None,srgb_window:false,codes,resolve,
            resolve_vao: 0, target: 0, target_texture: 0, depth: 0, world: None, physical: [0; 2], accepted_world_size: [0; 2], effects: Effects::default(), shaders: Shaders::new(codes), post:PostPipeline::default(),
        };
        glGenVertexArrays(1, &mut p.resolve_vao);
        glUseProgram(resolve);
        let srgb_window = glGetUniformLocation(resolve, b"srgbWindow\0".as_ptr().cast());
        let mut encoding = 0;
        glBindFramebuffer(FRAMEBUFFER, 0);
        glGetFramebufferAttachmentParameteriv(FRAMEBUFFER, BACK, FRAMEBUFFER_ATTACHMENT_COLOR_ENCODING, &mut encoding);
        p.srgb_window=encoding==SRGB;
        glUniform1i(srgb_window, i32::from(p.srgb_window));
        // Both linked sampler uniforms default to texture unit zero.
        if srgb_window < 0 || p.resolve_vao == 0 || glGetError() != 0 {
            p.destroy();
            return None;
        }
        Some(p)
    }

    pub(crate) unsafe fn destroy(&self) {
        self.effects.destroy();
        self.shaders.destroy();
        self.post.destroy();
        if let Some(world) = &self.world { world.destroy(); }
        glDeleteRenderbuffers(1, &self.depth);
        glDeleteFramebuffers(1, &self.target);
        glDeleteTextures(1, &self.target_texture);
        glDeleteVertexArrays(1, &self.resolve_vao);
        glDeleteProgram(self.draw.name);
        for draw in [&self.mapped_draw,&self.affine_draw,&self.affine_mapped_draw,&self.coded_draw,&self.coded_mapped_draw].into_iter().chain(self.tint_draws.iter()).flatten() { glDeleteProgram(draw.name); }
        if let Some(output)=&self.coded_output{output.destroy();}
        glDeleteProgram(self.resolve);
    }

    unsafe fn resize(&mut self, physical: [u32; 2], with_depth: bool) -> bool {
        if self.physical == physical && with_depth == (self.depth != 0) { return true; }
        let [w, h] = physical;
        if u64::from(w)*u64::from(h)*(if with_depth { 8 } else { 4 }) > 64*1024*1024 { return false; }
        let (mut target, mut tex, mut depth) = (0, 0, 0);
        glGenTextures(1, &mut tex);
        glBindTexture(TEXTURE_2D, tex);
        glTexParameteri(TEXTURE_2D, TEXTURE_MIN_FILTER, NEAREST);
        glTexParameteri(TEXTURE_2D, TEXTURE_MAG_FILTER, NEAREST);
        glTexImage2D(TEXTURE_2D, 0, SRGB8_ALPHA8, w as i32, h as i32, 0, RGBA, UNSIGNED_BYTE, ptr::null());
        glGenFramebuffers(1, &mut target);
        glBindFramebuffer(FRAMEBUFFER, target);
        glFramebufferTexture2D(FRAMEBUFFER, COLOR_ATTACHMENT0, TEXTURE_2D, tex, 0);
        // Only a World3D target needs depth. Replacement is transactional so a
        // failed resize cannot discard the preceding valid framebuffer.
        if with_depth {
            glGenRenderbuffers(1, &mut depth);
            glBindRenderbuffer(RENDERBUFFER, depth);
            glRenderbufferStorage(RENDERBUFFER, DEPTH_COMPONENT24, w as i32, h as i32);
            glFramebufferRenderbuffer(FRAMEBUFFER, DEPTH_ATTACHMENT, RENDERBUFFER, depth);
        }
        let complete = glCheckFramebufferStatus(FRAMEBUFFER) == FRAMEBUFFER_COMPLETE;
        glBindFramebuffer(FRAMEBUFFER, 0);
        let error = glGetError();
        if tex == 0 || target == 0 || (with_depth && depth == 0) || !complete || error != 0 {
            glDeleteRenderbuffers(1, &depth);
            glDeleteFramebuffers(1, &target);
            glDeleteTextures(1, &tex);
            return false;
        }
        glDeleteFramebuffers(1, &self.target);
        glDeleteTextures(1, &self.target_texture);
        glDeleteRenderbuffers(1, &self.depth);
        self.depth = depth;
        self.target = target;
        self.target_texture = tex;
        self.physical = physical;
        true
    }

    /// The first source-bearing frame admits every declared program before the visible draw.
    pub(crate) unsafe fn prepare_hooks(&mut self,catalog:&crate::world_shader::hooks::HookCatalog)->bool{
        if self.world.is_none(){self.world=Some(WorldPipeline::create());}
        self.world.as_mut().is_some_and(|world|world.admit_hooks(catalog))
    }

    pub(crate) unsafe fn prewarm_world_programs(&mut self,catalog:Option<&crate::world_shader::hooks::HookCatalog>)->Option<usize>{
        if self.world.is_none(){self.world=Some(WorldPipeline::create());}
        self.world.as_mut()?.prewarm_programs(catalog)
    }
    /// Builds some of the custom 2D shaders that the scripts of the game asked for, and gives how many are left.
    pub(crate) unsafe fn build_shaders(&mut self,list:std::sync::Arc<crate::project_shader_store::EgretShaders>)->usize{self.shaders.build(list,self.resolve_vao)}
    pub(crate) unsafe fn adopt_shaders(&mut self,list:std::sync::Arc<crate::project_shader_store::EgretShaders>){self.shaders.adopt(list)}
    pub(crate) fn world_program_count(&self)->usize{self.world.as_ref().map_or(0,WorldPipeline::program_count)}
    pub(crate) fn accepted_world_size(&self) -> [u32;2] { self.accepted_world_size }

    pub(crate) unsafe fn render(&mut self, header: &Header, physical: [u32; 2], vao: u32,
                                pages: &[u32; PAGE_SLOTS], world_pages: &[u32; PAGE_SLOTS], data_pages: &[u32; PAGE_SLOTS], batches: &[Batch], (vertices, indices): (&[crate::frame::Vertex], &[u32]), world: Option<&WorldFrame<'_>>,
                                mut pending: PendingMeshes, instance_rows:BTreeMap<u32,InstanceRows>, environment:u32,bake_target:Option<u32>,
                                retained:Option<(&mut LayerGpu,&[PhysicalPlacement])>,coded:bool,opaque:&[bool;PAGE_SLOTS]) -> bool {
        let mut pending_instances=PendingInstances::default();
        let shadow_size = world.map_or(0, WorldFrame::shadow_target_size);
        let mirror=world.and_then(|scene|scene.reflection.as_ref());
        let post=world.and_then(|scene|scene.post.as_ref());
        let depth_post=world.and_then(|scene|scene.depth_post.as_ref());
        let explicit = world.and_then(|scene| scene.scene_scale.as_ref());
        let admit = |extent| {
            let water_bytes = world.map_or(Some(0), |scene| scene.scene_readback_bytes(extent, post.is_some()))?;
            crate::project_target_budget::capacity_with_scene_readback(
                physical, extent, world.is_some(), shadow_size, mirror.map(|plan| plan.key.size),
                post, depth_post.is_some_and(|p| p.ssao_active()), &header.effects, batches,
                usize::from(coded), water_bytes,
            )
        };
        // Keep the physical HUD. Only the post pipeline can resolve a smaller
        // 3D target; explicit RSL1 dimensions and numbered legacy profiles are exact.
        let plan = if let Some(scale) = explicit {
            scale.target(physical).and_then(|size| admit(size).map(|budget| (size, budget)))
        } else if post.is_some() && world.is_some_and(|scene| scene.format == crate::world_frame::COMPOSABLE_MAGIC) {
            crate::project_target_budget::fit_target(physical, admit)
        } else if bake_target.is_some() {
            Some((physical, (0, 0)))
        } else {
            admit(physical).map(|budget| (physical, budget))
        };
        let Some((world_size, (required, maximum))) = plan else { return false; };
        let scaled = world_size != physical;
        let main_copy=world.is_some_and(|scene|scene.water.as_ref().is_some_and(|p|!p.rows.is_empty())||scene.thin_transmission.as_ref().is_some_and(|p|p.main_samples()));
        let mirror_copy=world.filter(|scene|scene.thin_transmission.as_ref().is_some_and(|p|p.mirror_samples())).and_then(|scene|scene.reflection.as_ref()).map(|p|p.key.size);
        // Static layers and the HUD that is mixed by its codes have no custom shaders: the scene draws those without them.
        if header.shaders.is_some()&&(coded||bake_target.is_some()){return false;}
        // A bake uses its own transparent GPU target and never mutates the
        // active window/effect/world targets or resolves to the window.
        if coded&&(bake_target.is_some()||retained.is_some()||!crate::coded_color_frame::normal_batches(header,batches)){return false;}
        if bake_target.is_some()&&(world.is_some()||retained.is_some()||!header.effects.is_empty()){return false;}
        if bake_target.is_none(){
        // The new working-set admission excludes any disabled or old-sized
        // coded attachment. Retire it before allocating other effect targets.
        if let Some(output)=&mut self.coded_output{if output.framebuffer!=0&&(!coded||output.size!=physical){output.trim();}}
        if let Some(pipeline) = &mut self.world { pipeline.trim_targets(shadow_size,mirror);pipeline.trim_water(main_copy.then_some((world_size,post.is_some())),mirror_copy); }
        if self.physical != physical { self.effects.trim(0); }
        else { self.effects.trim(maximum); }
        self.post.trim(world_size,scaled,post,depth_post);
        if !self.resize(physical, world.is_some()&&post.is_none()) || !self.effects.prepare(physical,required,header.effects.iter().any(|group|group.clip_id!=0)) { return false; }
        // The copy of what is drawn already is one more plane, which the budget of the working set does not count: a frame that
        // reads it is drawn, whatever its groups take.
        if !self.shaders.prepare(header.shaders.as_ref(),physical){return false;}
        if let Some(plan)=post { if !self.post.prepare(world_size,scaled,plan,depth_post) {return false;} }
        if world.is_some() && self.world.is_none() { self.world = Some(WorldPipeline::create()); }
        if coded{
            if self.coded_output.is_none(){self.coded_output=CodedOutput::create();}
            if !self.coded_output.as_mut().is_some_and(|output|output.prepare(physical)){return false;}
        }
        }
        // Old axis-only packets use unchanged shader programs. Only a frame
        // with an affinely clipped draw needs the corresponding lazy variant.
        let affine = !header.clip_sets.is_empty() && batches.iter().any(|batch|batch.clip_id!=0);
        let draw = if coded {
            let cached=if header.mapped{&mut self.coded_mapped_draw}else{&mut self.coded_draw};
            if cached.is_none(){*cached=DrawProgram::create(header.mapped,false,false,true,self.codes!=0);}
            let Some(draw)=cached.as_ref()else{return false;};
            draw
        }else if header.two_color {
            let cached=&mut self.tint_draws[usize::from(header.mapped)+2*usize::from(affine)];
            if cached.is_none(){*cached=DrawProgram::create(header.mapped,affine,true,false,self.codes!=0);}
            let Some(draw)=cached.as_ref()else{return false;};draw
        } else if affine || header.mapped {
            let cached = match (header.mapped,affine) {
                (true,true)=>&mut self.affine_mapped_draw,(false,true)=>&mut self.affine_draw,
                (true,false)=>&mut self.mapped_draw,(false,false)=>unreachable!(),
            };
            if cached.is_none() { *cached=DrawProgram::create(header.mapped,affine,false,false,self.codes!=0); }
            let Some(draw)=cached.as_ref() else {return false;};
            draw
        } else { &self.draw };
        let coded_output=self.coded_output.as_ref().filter(|_|coded);
        let color_target=bake_target.unwrap_or_else(||if let Some(output)=coded_output.filter(|_|world.is_none()){output.framebuffer}else if post.is_some(){self.post.framebuffer()}else{self.target});
        glBindFramebuffer(FRAMEBUFFER,color_target);
        if bake_target.is_some()||retained.is_some()||coded{glDisable(DEPTH_TEST);glDisable(CULL_FACE);glActiveTexture(TEXTURE0);glBindSampler(0,0);}
        glDisable(SCISSOR_TEST);
        let [r, g, b, a] = world.map_or(header.clear, |scene| scene.clear);
        let alpha = f32::from(a)/255.;
        if coded&&world.is_none(){glClearColor(f32::from(r)/255.*alpha,f32::from(g)/255.*alpha,f32::from(b)/255.*alpha,alpha);}
        else{glClearColor(decode_srgb(r) as f32 * alpha, decode_srgb(g) as f32 * alpha, decode_srgb(b) as f32 * alpha, alpha);}
        if let Some(scene) = world {
            let Some(pipeline) = &mut self.world else { return false; };
            glViewport(0,0,world_size[0] as i32,world_size[1] as i32);
            glDepthMask(TRUE);
            glClear(COLOR_BUFFER_BIT | DEPTH_BUFFER_BIT);
            let rendered = pipeline.draw(scene, pages[0], world_pages, data_pages, &mut pending, &instance_rows, &mut pending_instances,color_target,world_size,environment);
            // Even a refused/missing draw must not leak its blend and depth
            // writes into the HUD or the next clear of this reusable target.
            glDepthMask(TRUE);
            glDisable(DEPTH_TEST);
            glDisable(BLEND);
            glFrontFace(CCW);
            glDisable(CULL_FACE);
            if !rendered { return false; }
            if let Some(plan)=post { if !self.post.resolve(plan,depth_post,self.target,physical,self.resolve_vao){return false;} }
        } else {
            glClear(COLOR_BUFFER_BIT);
        }
        glViewport(0,0,physical[0] as i32,physical[1] as i32);
        if let Some(output)=coded_output.filter(|_|world.is_some()){
            // The resolved world has an sRGB color attachment whose sample is
            // linear. Convert it once into display codes before UI blending.
            glBindFramebuffer(FRAMEBUFFER,output.framebuffer);
            output.transfer(self.target_texture,self.resolve_vao,true,false);
        }
        if let Some((layers,placements))=retained{
            // World post-processing resolves into the physical HUD target before
            // these premultiplied layers (and before all dynamic overlay draws).
            if world.is_some(){glBindFramebuffer(FRAMEBUFFER,self.target);}
            if !layers.composite(placements,physical){return false;}
        }
        glUseProgram(draw.name);
        glBindVertexArray(vao);
        glUniform2f(draw.size, header.size[0], header.size[1]);
        if let Some(uniforms)=&draw.affine { uniforms.stage(header.size,physical); }
        let mut last_clip = None;
        let mut last_tint:Option<Option<EgretMaterialTint2D>>=None;
        glEnable(BLEND);
        let mut last_policy = None;
        glEnable(SCISSOR_TEST);
        let mut depth=0usize;
        // What every open group has drawn so far, the innermost last.
        let mut parts:Vec<Part>=Vec::new();
        let around=header.shaders.as_ref().map(|frame|Surroundings{frame,header,physical,pages,opaque});
        // A draw or a filter with a custom shader has left its own program and vertices bound.
        let mut is_left=false;
        let mut bound=None;
        for batch in batches {
            if let Some(around)=around.as_ref().filter(|_|bound.is_some()&&batch.shader.is_none()){self.shaders.leave(around,&mut bound);}
            if batch.policy==crate::frame::EFFECT_ENTER {
                self.effects.enter(depth);
                parts.push(Part::NONE);
                depth+=1;
                continue;
            }
            if batch.policy==crate::frame::EFFECT_EXIT {
                depth-=1;
                let group=&header.effects[batch.first as usize];
                let [_,_,w,h]=crate::frame::scissor(group.clip,header.size,physical);
                let mut part=parts.pop().unwrap_or(Part::NONE);
                if let Some(around)=&around{
                    // What a filter reads behind its group is what lies there by now. The copy is made for draws after it too.
                    let behind=if depth==0{self.target}else{self.effects.framebuffer(depth-1)};
                    for shader in &group.shaders{
                        if shader.copies!=0{self.shaders.copy_screen(behind);}
                        if w==0||h==0{continue;}
                        let (plane,into)=self.effects.planes(depth);
                        if self.shaders.filter(around,shader,plane.texture,into.framebuffer,self.resolve_vao){
                            self.effects.replace(depth);
                            let [left,top,width,height]=shader.bounds;
                            part=Part::around([[left,top],[left+width,top+height]].into_iter(),header.size,physical);
                        }
                    }
                }
                let drawn=self.effects.composite(group,depth,self.target,physical,header.size,self.resolve_vao,group.mask.map(|mask|pages[mask.page]),clip_rows(header,group.clip_id),part);
                if let Some(outer)=parts.last_mut(){*outer=outer.join(drawn);}
                glUseProgram(draw.name);
                glBindVertexArray(vao);
                last_policy=None;
                is_left=false;
                continue;
            }
            let [x, y, w, h] = batch.scissor(header.size, physical);
            if let (Some(shader),Some(around))=(&batch.shader,&around){
                if shader.copies!=0{
                    self.shaders.leave(around,&mut bound);
                    self.shaders.copy_screen(if depth==0{self.target}else{self.effects.framebuffer(depth-1)});
                }
                if w==0||h==0{continue;}
                // A function of the author may move the corners.
                if let Some(part)=parts.last_mut(){*part=part.join(Part::of([x,y,w,h]));}
                if !is_left||last_policy!=Some(batch.policy){blend(batch.policy);last_policy=Some(batch.policy);}
                self.shaders.draw(around,batch,shader,[x,y,w,h],clip_rows(header,batch.clip_id),&mut bound);
                is_left=true;
                continue;
            }
            if w == 0 || h == 0 { continue; }
            if let Some(part)=parts.last_mut() {
                let range=batch.first as usize..(batch.first+batch.count) as usize;
                let drawn=if batch.indexed {
                    Part::around(indices[range].iter().map(|&i|vertices[i as usize].position),header.size,physical)
                } else {
                    Part::around(vertices[range].iter().map(|vertex|vertex.position),header.size,physical)
                };
                *part=part.join(drawn.within(Part::of([x,y,w,h])));
            }
            if is_left{
                glUseProgram(draw.name);
                glBindVertexArray(vao);
                last_policy=None;
                is_left=false;
            }
            if last_policy != Some(batch.policy) {
                blend(batch.policy);
                glUniform1i(draw.linear_filter, i32::from(batch.policy & LINEAR != 0));
                last_policy = Some(batch.policy);
            }
            glScissor(x, y, w, h);
            if let Some(uniforms)=&draw.affine {
                if last_clip!=Some(batch.clip_id) {
                    uniforms.bind(clip_rows(header,batch.clip_id));
                    last_clip=Some(batch.clip_id);
                }
            }
            if let Some([light,dark])=draw.tint {
                if last_tint!=Some(batch.tint) {
                    let tint=batch.tint.unwrap_or_default();
                    glUniform4f(light,tint.light[0],tint.light[1],tint.light[2],tint.light[3]);
                    glUniform3f(dark,tint.dark[0],tint.dark[1],tint.dark[2]);
                    last_tint=Some(batch.tint);
                }
            }
            glUniform1f(draw.opacity, batch.opacity);
            let [u0, v0, u1, v1] = batch.region;
            glUniform4f(draw.region, u0, v0, u1, v1);
            if header.mapped {
                if let Some(mapping) = batch.mapping {
                    glUniform4i(draw.logical_trim, mapping.logical[0], mapping.logical[1], mapping.trim[0], mapping.trim[1]);
                    glUniform1i(draw.turn, mapping.turn);
                } else {
                    glUniform1i(draw.turn, -1);
                }
            }
            glBindTexture(TEXTURE_2D, pages[batch.page]);
            if batch.indexed {
                let offset = batch.first as usize * std::mem::size_of::<u32>();
                glDrawElements(TRIANGLES, batch.count, UNSIGNED_INT, offset as *const _);
            } else {
                glDrawArrays(TRIANGLES, batch.first, batch.count);
            }
        }
        if let Some(around)=&around{self.shaders.leave(around,&mut bound);}
        glDisable(SCISSOR_TEST);
        glDisable(BLEND);
        glBindFramebuffer(FRAMEBUFFER, 0);
        if bake_target.is_some(){return glGetError()==0;}
        if let Some(output)=coded_output{
            output.transfer(output.texture,self.resolve_vao,false,self.srgb_window);
        }else{
            glUseProgram(self.resolve);
            glBindVertexArray(self.resolve_vao);
            glBindSampler(0, self.codes);
            glBindTexture(TEXTURE_2D, self.target_texture);
            glDrawArrays(TRIANGLES, 0, 3);
            glBindSampler(0, 0);
        }
        if glGetError() != 0 { return false; }
        if let (Some(scene), Some(pipeline)) = (world, self.world.as_mut()) {
            pipeline.commit(scene, &mut pending, instance_rows, &mut pending_instances);
        }
        self.accepted_world_size = if world.is_some() { world_size } else { [0;2] };
        true
    }
}

/// How a draw is mixed with what lies under it.
unsafe fn blend(policy:u32) {
    match policy & (MULTIPLY | ADD | SCREEN | ERASE) {
        MULTIPLY => glBlendFuncSeparate(DST_COLOR, ONE_MINUS_SRC_ALPHA, ONE, ONE_MINUS_SRC_ALPHA),
        ADD => glBlendFunc(ONE, ONE),
        SCREEN => glBlendFuncSeparate(ONE,ONE_MINUS_SRC_COLOR,ONE,ONE_MINUS_SRC_ALPHA),
        ERASE => glBlendFunc(ZERO, ONE_MINUS_SRC_ALPHA),
        _ => glBlendFunc(ONE, ONE_MINUS_SRC_ALPHA),
    }
}

/// A zero clip ID is the legacy axis path. Every nonzero ID is validated by the frame decoder.
fn clip_rows(header:&Header,id:u32)->&[crate::frame::EgretAffineClip2D] {
    if id==0 {&[]} else {&header.clip_sets[id as usize-1]}
}
