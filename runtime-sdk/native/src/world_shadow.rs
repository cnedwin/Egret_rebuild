// SPDX-License-Identifier: Apache-2.0
//! A legacy directional tile or bounded SHD2 atlas. All GPU names belong to the current EGL generation.
use super::{Mesh, PendingMeshes, PendingInstances,HookGpuProgram,UvTransformUniforms};
use crate::world_shader::{hooks::HookProgram, linked_shadow_programs};
use crate::{gl::*, gles::{link_program,link_program_diagnostic}, world_frame::{Draw,WorldFrame}};
use std::{collections::BTreeMap, ptr};

const VERTEX: &[u8] = b"#version 300 es
layout(location=0) in vec3 position;
layout(location=2) in vec2 texcoord;
layout(location=3) in vec4 joints;
layout(location=4) in vec4 weights;
layout(location=5) in vec4 vertexColor;
uniform mat4 lightMatrix, model, bones[56];
uniform bool skinned, useVertexColor;
uniform bool useUvTransform;
uniform vec3 uvTransformRow0,uvTransformRow1;
out highp vec2 uv;
out highp float alpha;
void main() {
    mat4 transform = model;
    if (skinned) {
        ivec4 j = ivec4(joints);
        transform = (bones[j.x]*weights.x + bones[j.y]*weights.y +
                     bones[j.z]*weights.z + bones[j.w]*weights.w) * model;
    }
    uv=useUvTransform ? vec2(dot(uvTransformRow0,vec3(texcoord,1.0)),dot(uvTransformRow1,vec3(texcoord,1.0))) : texcoord;
    alpha=useVertexColor ? vertexColor.a : 1.0;
    gl_Position = lightMatrix * transform * vec4(position, 1.);
}\0";
// A separate rigid instance program leaves the existing skeletal shadow path
// unchanged and uses exactly the same local placement as the color pass.
const INSTANCE_VERTEX: &[u8] = b"#version 300 es
layout(location=0) in vec3 position;
layout(location=2) in vec2 texcoord;
layout(location=5) in vec4 vertexColor;
layout(location=8) in mat4 instanceMatrix;
layout(location=12) in vec4 instanceColor;
uniform mat4 lightMatrix, model;
uniform bool useVertexColor;
uniform bool useUvTransform;
uniform vec3 uvTransformRow0,uvTransformRow1;
out highp vec2 uv;
out highp float alpha;
void main() {
    uv=useUvTransform ? vec2(dot(uvTransformRow0,vec3(texcoord,1.0)),dot(uvTransformRow1,vec3(texcoord,1.0))) : texcoord;
    alpha=(useVertexColor ? vertexColor.a : 1.0)*instanceColor.a;
    gl_Position = lightMatrix * model * instanceMatrix * vec4(position,1.0);
}
\0";
const FRAGMENT: &[u8] = b"#version 300 es\nprecision highp float;
in highp vec2 uv;
in highp float alpha;
uniform highp sampler2D baseMap;
uniform bool hasMap;
uniform float alphaCutoff;
void main() {
    // Match the color-pass cutout before depth writes, including vertex/instance tint.
    if (alphaCutoff >= 0.0 && alpha * (hasMap ? texture(baseMap,uv).a : 1.0) < alphaCutoff) discard;
}\0";

#[derive(Default)]
struct MaskUniforms { cutoff:i32, has_map:i32, vertex_color:i32,uv_transform:UvTransformUniforms }
impl MaskUniforms {
    unsafe fn locate(program:u32) -> Option<Self> {
        let loc=|s:&[u8]|glGetUniformLocation(program,s.as_ptr().cast());
        let state=Self {cutoff:loc(b"alphaCutoff\0"),has_map:loc(b"hasMap\0"),vertex_color:loc(b"useVertexColor\0"),uv_transform:UvTransformUniforms::locate(program)};
        let map=loc(b"baseMap\0");
        if [state.cutoff,state.has_map,state.vertex_color,map].contains(&-1)||!state.uv_transform.valid(){return None;}
        glUseProgram(program);glUniform1i(map,0);
        Some(state)
    }
    unsafe fn bind(&self,draw:&Draw,white:u32,pages:&[u32;crate::frame::PAGE_SLOTS],affine:Option<&[f32;6]>) {
        self.uv_transform.bind(affine);
        glUniform1f(self.cutoff,draw.alpha_cutoff.unwrap_or(-1.));
        glUniform1i(self.vertex_color,i32::from(draw.vertex_colors));
        glUniform1i(self.has_map,i32::from(draw.alpha_cutoff.is_some() && draw.page!=0));
        if draw.alpha_cutoff.is_some() {glBindTexture(TEXTURE_2D,if draw.page==0 {white}else{pages[draw.page]});}
    }
}

// Use the exact color-pass vertex transform and trusted custom vertex hook. The
// browser depth pass intentionally does not execute custom normal/fragment
// code; only the established alpha-mask test may discard depth fragments.
const HOOK_FRAGMENT:&[u8]=b"#version 300 es\nprecision highp float;\nin highp vec2 uv;\nin highp vec4 tint;\nuniform highp sampler2D baseMap;\nuniform bool hasMap;\nuniform float alphaCutoff;\nvoid main(){if(alphaCutoff>=0.0 && tint.a*(hasMap?texture(baseMap,uv).a:1.0)<alphaCutoff)discard;}\0";
pub(super) struct ShadowHookProgram{program:u32,matrix:i32,model:i32,bones:i32,skin:i32,custom:[i32;4],mask:MaskUniforms}
impl ShadowHookProgram{
    pub(super) unsafe fn create(h:&HookProgram,instanced:bool)->Option<Self>{
        let mut source=String::from("#version 300 es\n#define EGRET_SKIN_FRAME\n#define EGRET_CUSTOM_VERTEX\n");
        if instanced{source.push_str("#define EGRET_INSTANCE_FRAME\n");}
        source.push_str(&include_str!("world_standard.vert").replace("/*EGRET_VERTEX_HOOK*/",&h.vertex));source.push('\0');
        let program=match link_program_diagnostic(source.as_bytes(),HOOK_FRAGMENT){Ok(program)=>program,Err(stage)=>{eprintln!("Egret trusted GLSL program {} shadow instance={instanced} failed at {stage}",h.id);return None;}};
        let loc=|s:&[u8]|glGetUniformLocation(program,s.as_ptr().cast());
        let matrix=loc(b"viewProjection\0");let model=loc(b"model\0");let bones=loc(b"bones[0]\0");let skin=loc(b"skinned\0");
        let Some(mask)=MaskUniforms::locate(program)else{glDeleteProgram(program);return None;};
        if matrix<0||model<0{glDeleteProgram(program);return None;}
        // A BIL1 draw cannot cast. The reused Standard vertex source keeps
        // the camera-facing branch disabled in this separate depth program.
        glUniform3f(loc(b"billboardState\0"),0.,0.,0.);
        Some(Self{program,matrix,model,bones,skin,custom:std::array::from_fn(|i|loc(format!("uCustom[{i}]\0").as_bytes())),mask})
    }
    pub(super) unsafe fn destroy(&self){glDeleteProgram(self.program);}
}

pub(super) struct ShadowMap {
    pub texture: u32,
    framebuffer: u32,
    size: u32,
    program: u32,
    matrix: i32,
    model: i32,
    bones: i32,
    skin: i32,
    instance_program: u32,
    instance_matrix: i32,
    instance_model: i32,
    mask: MaskUniforms,
    instance_mask: MaskUniforms,
}

impl Default for ShadowMap {
    fn default() -> Self {
        Self { texture: 0, framebuffer: 0, size: 0, program: 0, matrix: -1, model: -1, bones: -1, skin: -1, instance_program:0, instance_matrix:-1, instance_model:-1, mask:Default::default(),instance_mask:Default::default() }
    }
}

impl ShadowMap {
    // Preserve any existing target; size zero compiles without allocating a depth image.
    pub(super) unsafe fn prewarm_programs(&mut self) -> bool {
        self.prepare(self.size) && self.prepare_instances()
    }
    pub(super) fn program_count(&self) -> usize {
        linked_shadow_programs([self.program, self.instance_program]).count()
    }
    pub unsafe fn trim(&mut self, size: u32) {
        if size == self.size { return; }
        glDeleteTextures(1, &self.texture);
        glDeleteFramebuffers(1, &self.framebuffer);
        self.texture = 0;
        self.framebuffer = 0;
        self.size = 0;
    }

    pub unsafe fn destroy(&self) {
        glDeleteTextures(1, &self.texture);
        glDeleteFramebuffers(1, &self.framebuffer);
        // Both variants are lazy. Android's emulator can latch INVALID_VALUE
        // for glDeleteProgram(0) on the GL thread across EGL recreation.
        for name in linked_shadow_programs([self.program, self.instance_program]) {
            glDeleteProgram(name);
        }
    }

    unsafe fn prepare(&mut self, size: u32) -> bool {
        if self.program == 0 {
            let Some(program) = link_program(VERTEX, FRAGMENT) else { return false; };
            let loc = |s: &[u8]| glGetUniformLocation(program, s.as_ptr().cast());
            self.matrix = loc(b"lightMatrix\0");
            self.model = loc(b"model\0");
            self.bones = loc(b"bones[0]\0");
            self.skin = loc(b"skinned\0");
            if [self.matrix,self.model,self.bones,self.skin].contains(&-1) {
                glDeleteProgram(program);
                return false;
            }
            let Some(mask)=MaskUniforms::locate(program) else {glDeleteProgram(program);return false;};
            self.mask=mask;
            self.program = program;
        }
        if self.size == size { return true; }
        self.trim(size);
        let (mut texture, mut framebuffer) = (0,0);
        glGenTextures(1, &mut texture);
        glBindTexture(TEXTURE_2D, texture);
        for (key, value) in [(TEXTURE_MIN_FILTER, LINEAR_FILTER), (TEXTURE_MAG_FILTER, LINEAR_FILTER),
            (TEXTURE_WRAP_S, CLAMP_TO_EDGE), (TEXTURE_WRAP_T, CLAMP_TO_EDGE),
            (TEXTURE_COMPARE_MODE, COMPARE_REF_TO_TEXTURE), (TEXTURE_COMPARE_FUNC, LEQUAL as i32)] {
            glTexParameteri(TEXTURE_2D, key, value);
        }
        glTexImage2D(TEXTURE_2D, 0, DEPTH_COMPONENT24 as i32, size as i32, size as i32,
            0, DEPTH_COMPONENT, UNSIGNED_INT, ptr::null());
        glGenFramebuffers(1, &mut framebuffer);
        glBindFramebuffer(FRAMEBUFFER, framebuffer);
        glFramebufferTexture2D(FRAMEBUFFER, DEPTH_ATTACHMENT, TEXTURE_2D, texture, 0);
        glDrawBuffers(1, &0);
        glReadBuffer(0);
        let complete = glCheckFramebufferStatus(FRAMEBUFFER) == FRAMEBUFFER_COMPLETE;
        glBindTexture(TEXTURE_2D, 0);
        if texture == 0 || framebuffer == 0 || !complete || glGetError() != 0 {
            glDeleteTextures(1, &texture);
            glDeleteFramebuffers(1, &framebuffer);
            return false;
        }
        self.size = size;
        self.texture = texture;
        self.framebuffer = framebuffer;
        true
    }

    unsafe fn prepare_instances(&mut self) -> bool {
        if self.instance_program!=0 {return true;}
        let Some(program)=link_program(INSTANCE_VERTEX,FRAGMENT) else {return false;};
        let matrix=glGetUniformLocation(program,b"lightMatrix\0".as_ptr().cast());
        let model=glGetUniformLocation(program,b"model\0".as_ptr().cast());
        if matrix<0 || model<0 {glDeleteProgram(program);return false;}
        let Some(mask)=MaskUniforms::locate(program) else {glDeleteProgram(program);return false;};
        self.instance_mask=mask;
        self.instance_program=program;
        self.instance_matrix=matrix;
        self.instance_model=model;
        true
    }
    pub(super) unsafe fn render(&mut self, frame: &WorldFrame<'_>, meshes: &BTreeMap<u32, Mesh>, pending: &PendingMeshes, instances:&mut PendingInstances, white:u32,pages:&[u32;crate::frame::PAGE_SLOTS],samplers:&super::SamplerCache,hooks:&[HookGpuProgram]) -> bool {
        let mut sampling=samplers.bindings();
        let size = frame.shadow_target_size();
        // The attached depth texture must not remain bound as an input sampler.
        glActiveTexture(TEXTURE0+3);
        glBindTexture(TEXTURE_2D,0);
        glBindSampler(3,0);
        glActiveTexture(TEXTURE0);
        if !self.prepare(size) { return false; }
        if frame.draws.iter().any(|d|d.instance_group!=0 && d.lighting_policy&1!=0) && !self.prepare_instances(){return false;}
        glBindTexture(TEXTURE_2D,white);
        glBindFramebuffer(FRAMEBUFFER, self.framebuffer);
        glViewport(0, 0, size as i32, size as i32);
        glDisable(SCISSOR_TEST);
        glDisable(CULL_FACE);
        glDisable(BLEND);
        glEnable(DEPTH_TEST);
        glDepthMask(TRUE);
        glDepthFunc(LEQUAL);
        glClear(DEPTH_BUFFER_BIT);
        glEnable(POLYGON_OFFSET_FILL);
        glPolygonOffset(1.5, 4.);
        // One full depth clear and bounded slots. Every tile uses its own light
        // transform and caster mask; never replay a main or mirror color list.
        let count = frame.advanced_shadow.as_ref().map_or(1, |plan| plan.tiles.len());
        let mut complete = true;
        for tile in 0..count {
            let matrix = if let Some(plan) = &frame.advanced_shadow {
                let edge = (size / 2) as i32;
                let x = ((tile & 1) as i32) * edge;
                let y = ((tile >> 1) as i32) * edge;
                glViewport(x, y, edge, edge);
                glEnable(SCISSOR_TEST);
                glScissor(x, y, edge, edge);
                &plan.tiles[tile].matrix
            } else {
                &frame.lighting.shadow_matrix
            };
            let mut active_program=0;
            let mut last_pose = None;
            for (draw_index,d) in frame.draws.iter().enumerate().filter(|(index,draw)|{
                frame.advanced_shadow.as_ref().map_or(draw.lighting_policy&1!=0, |plan|plan.draws[*index].casts_in(tile))
            }) {
                sampling.bind(0,d.sampler_codes[0]);
                let affine=frame.uv_transforms.as_ref().and_then(|plan|plan.transform(draw_index));
                let Some(mesh) = pending.0.get(&d.geometry).or_else(||meshes.get(&d.geometry)) else { complete=false; break; };
                let hook=frame.hook_draws.binary_search_by_key(&draw_index,|h|h.draw).ok().map(|i|&frame.hook_draws[i]);
                if let Some((h,p))=hook.and_then(|h|hooks.get((h.id-1)as usize).and_then(|entry|entry.shadow[h.variant>>1].as_ref()).map(|p|(h,p))){
                    if active_program!=p.program{glUseProgram(p.program);glUniformMatrix4fv(p.matrix,1,FALSE,matrix.as_ptr());active_program=p.program;last_pose=None;}
                    if d.instance_group==0{
                        glUniform1i(p.skin,i32::from(d.palette.is_some()));
                        if let Some(index)=d.palette{if last_pose!=Some(index){let pose=&frame.palettes[index];glUniformMatrix4fv(p.bones,pose.len()as i32,FALSE,pose.as_ptr().cast());last_pose=Some(index);}}
                    }
                    for (i,&location) in p.custom.iter().enumerate(){if location>=0{let v=&h.uniforms[4*i..4*i+4];glUniform4f(location,v[0],v[1],v[2],v[3]);}}
                    p.mask.bind(d,white,pages,affine);glUniformMatrix4fv(p.model,1,FALSE,d.world.as_ptr());
                    if d.instance_group!=0{let Some(group)=instances.group(d.instance_group).copied()else{complete=false;break;};group.draw(mesh);instances.record_draw(mesh,Some(group));}
                    else{glBindVertexArray(mesh.vao);glDrawElements(TRIANGLES,mesh.geometry.index_count() as i32,UNSIGNED_INT,ptr::null());instances.record_draw(mesh,None);}
                    continue;
                }
                if d.instance_group!=0 {
                    let Some(group)=instances.group(d.instance_group).copied() else {complete=false;break;};
                    if active_program!=self.instance_program {
                        glUseProgram(self.instance_program);
                        glUniformMatrix4fv(self.instance_matrix,1,FALSE,matrix.as_ptr());
                        active_program=self.instance_program;
                    }
                    self.instance_mask.bind(d,white,pages,affine);
                    glUniformMatrix4fv(self.instance_model,1,FALSE,d.world.as_ptr());
                    group.draw(mesh);
                    instances.record_draw(mesh,Some(group));
                    continue;
                }
                if active_program!=self.program {
                    glUseProgram(self.program);
                    glUniformMatrix4fv(self.matrix,1,FALSE,matrix.as_ptr());
                    active_program=self.program;
                    last_pose=None;
                }
                glUniform1i(self.skin, i32::from(d.palette.is_some()));
                if let Some(index) = d.palette {
                    if last_pose != Some(index) {
                        let pose = &frame.palettes[index];
                        glUniformMatrix4fv(self.bones, pose.len() as i32, FALSE, pose.as_ptr().cast());
                        last_pose = Some(index);
                    }
                }
                self.mask.bind(d,white,pages,affine);
                glUniformMatrix4fv(self.model, 1, FALSE, d.world.as_ptr());
                glBindVertexArray(mesh.vao);
                glDrawElements(TRIANGLES, mesh.geometry.index_count() as i32, UNSIGNED_INT, ptr::null());
                instances.record_draw(mesh,None);
            }
            if !complete { break; }
        }
        glDisable(SCISSOR_TEST);
        glDisable(POLYGON_OFFSET_FILL);
        complete
    }
}
