// SPDX-License-Identifier: Apache-2.0
//! Native GLES linear scene and bounded dual-filter bloom pipeline.
use crate::{gl::*, gles::link_program, world_depth_post::WorldDepthPost, world_post::WorldPost};
use std::ptr;
const RGBA16F: i32 = 0x881a;
const HALF_FLOAT: u32 = 0x140b;
const VERTEX:&[u8]=b"#version 300 es\nout vec2 at;void main(){vec2 p=gl_VertexID==0?vec2(-1,-1):gl_VertexID==1?vec2(3,-1):vec2(-1,3);at=p*.5+.5;gl_Position=vec4(p,0,1);}\n\0";
const SCALE:&[u8]=b"#version 300 es\nprecision highp float;in vec2 at;uniform sampler2D source;out vec4 color;void main(){color=texture(source,at);}\n\0";
const DOWN: &[u8] = concat!(
    "#version 300 es\n",
    include_str!("world_post_down.frag"),
    "\0"
)
.as_bytes();
const COMPOSE: &[u8] = concat!(
    "#version 300 es\n",
    include_str!("world_post_compose.frag"),
    "\0"
)
.as_bytes();
const SSAO: &[u8] = concat!(
    "#version 300 es\n",
    include_str!("world_post_ssao.frag"),
    "\0"
)
.as_bytes();
const FXAA: &[u8] = concat!(
    "#version 300 es\n",
    include_str!("world_post_fxaa.frag"),
    "\0"
)
.as_bytes();

#[derive(Default)]
struct Target {
    color: u32,
    fb: u32,
    depth: u32,
    sampled_depth: bool,
    size: [u32; 2],
}
impl Target {
    unsafe fn allocate(
        size: [u32; 2],
        depth: bool,
        hdr: bool,
        sampled_depth: bool,
    ) -> Option<Self> {
        Self::allocate_color(size,depth,if hdr{RGBA16F}else{RGBA8},sampled_depth)
    }

    unsafe fn allocate_srgb(size:[u32;2])->Option<Self>{
        Self::allocate_color(size,false,SRGB8_ALPHA8 as i32,false)
    }

    unsafe fn allocate_color(size:[u32;2],depth:bool,format:i32,sampled_depth:bool)->Option<Self>{
        let mut t = Self {
            size,
            sampled_depth,
            ..Self::default()
        };
        let [w, h] = size;
        glGenTextures(1, &mut t.color);
        glBindTexture(TEXTURE_2D, t.color);
        glTexParameteri(TEXTURE_2D, TEXTURE_MIN_FILTER, LINEAR_FILTER);
        glTexParameteri(TEXTURE_2D, TEXTURE_MAG_FILTER, LINEAR_FILTER);
        glTexParameteri(TEXTURE_2D, TEXTURE_WRAP_S, CLAMP_TO_EDGE);
        glTexParameteri(TEXTURE_2D, TEXTURE_WRAP_T, CLAMP_TO_EDGE);
        glTexImage2D(
            TEXTURE_2D,
            0,
            format,
            w as i32,
            h as i32,
            0,
            RGBA,
            if format==RGBA16F { HALF_FLOAT } else { UNSIGNED_BYTE },
            ptr::null(),
        );
        glGenFramebuffers(1, &mut t.fb);
        glBindFramebuffer(FRAMEBUFFER, t.fb);
        glFramebufferTexture2D(FRAMEBUFFER, COLOR_ATTACHMENT0, TEXTURE_2D, t.color, 0);
        if sampled_depth {
            // The same depth tested by the world color pass becomes a read-only texture for post.
            glGenTextures(1, &mut t.depth);
            glBindTexture(TEXTURE_2D, t.depth);
            glTexParameteri(TEXTURE_2D, TEXTURE_MIN_FILTER, NEAREST as i32);
            glTexParameteri(TEXTURE_2D, TEXTURE_MAG_FILTER, NEAREST as i32);
            glTexParameteri(TEXTURE_2D, TEXTURE_WRAP_S, CLAMP_TO_EDGE);
            glTexParameteri(TEXTURE_2D, TEXTURE_WRAP_T, CLAMP_TO_EDGE);
            glTexImage2D(
                TEXTURE_2D,
                0,
                DEPTH_COMPONENT24 as i32,
                w as i32,
                h as i32,
                0,
                DEPTH_COMPONENT,
                UNSIGNED_INT,
                ptr::null(),
            );
            glFramebufferTexture2D(FRAMEBUFFER, DEPTH_ATTACHMENT, TEXTURE_2D, t.depth, 0);
        } else if depth {
            glGenRenderbuffers(1, &mut t.depth);
            glBindRenderbuffer(RENDERBUFFER, t.depth);
            glRenderbufferStorage(RENDERBUFFER, DEPTH_COMPONENT24, w as i32, h as i32);
            glFramebufferRenderbuffer(FRAMEBUFFER, DEPTH_ATTACHMENT, RENDERBUFFER, t.depth);
        }
        let complete = glCheckFramebufferStatus(FRAMEBUFFER) == FRAMEBUFFER_COMPLETE;
        let clean = glGetError() == 0;
        glBindFramebuffer(FRAMEBUFFER, 0);
        glBindTexture(TEXTURE_2D, 0);
        if complete && clean && t.color != 0 && t.fb != 0 && (!depth || t.depth != 0) {
            Some(t)
        } else {
            t.destroy();
            None
        }
    }
    unsafe fn release(&self) {
        if self.depth != 0 {
            if self.sampled_depth {
                glDeleteTextures(1, &self.depth);
            } else {
                glDeleteRenderbuffers(1, &self.depth);
            }
        }
        if self.fb != 0 {
            glDeleteFramebuffers(1, &self.fb);
        }
        if self.color != 0 {
            glDeleteTextures(1, &self.color);
        }
    }
    unsafe fn destroy(&mut self) {
        self.release();
        *self = Self::default();
    }
}
#[derive(Default)]
pub(super) struct PostPipeline {
    scene: Target,
    pyramid: Vec<Target>,
    ldr: Target,
    ao: Target,
    resolved: Target,
    scale:u32,
    scale_loc:i32,
    down: u32,
    compose: u32,
    fxaa: u32,
    down_locs: [i32; 3],
    compose_locs: [i32; 10],
    custom: Option<(String, u32, [i32; 10], [i32; 4])>,
    ssao_program: u32,
    ssao_locs: [i32; 4],
    fxaa_loc: i32,
}
impl PostPipeline {
    pub unsafe fn trim(
        &mut self,
        physical: [u32; 2],
        scaled:bool,
        plan: Option<&WorldPost>,
        depth: Option<&WorldDepthPost>,
    ) {
        if plan.is_none_or(|p| {
            self.scene.size != physical
                || self.pyramid.len() != p.effective_levels(physical) as usize
                || (self.ldr.fb != 0) != (p.flags & 2 != 0)
                || self.scene.sampled_depth != depth.is_some()
                || (self.resolved.fb != 0)!=scaled
                || (self.ao.fb != 0) != depth.is_some_and(|d| d.ssao_active())
        }) {
            self.scene.destroy();
            for t in &mut self.pyramid {
                t.destroy();
            }
            self.pyramid.clear();
            self.ldr.destroy();
            self.ao.destroy();
            self.resolved.destroy();
        }
    }
    pub unsafe fn destroy(&self) {
        self.scene.release();
        for level in &self.pyramid {
            level.release();
        }
        self.ldr.release();
        self.ao.release();
        self.resolved.release();
        if let Some((_, name, _, _)) = &self.custom {
            glDeleteProgram(*name);
        }
        for name in [self.down, self.compose, self.fxaa, self.ssao_program,self.scale] {
            if name != 0 {
                glDeleteProgram(name);
            }
        }
    }
    pub unsafe fn prepare(
        &mut self,
        physical: [u32; 2],
        scaled:bool,
        plan: &WorldPost,
        depth: Option<&WorldDepthPost>,
    ) -> bool {
        if self.down == 0 {
            let Some(n) = link_program(VERTEX, DOWN) else {
                return false;
            };
            self.down_locs = [b"source\0" as &[u8], b"bloom\0", b"mode\0"]
                .map(|u| glGetUniformLocation(n, u.as_ptr().cast()));
            if self.down_locs.contains(&-1) {
                glDeleteProgram(n);
                return false;
            }
            self.down = n;
        }
        if self.compose == 0 {
            let Some(n) = link_program(VERTEX, COMPOSE) else {
                return false;
            };
            self.compose_locs = compose_locations(n);
            if self.compose_locs[..8].contains(&-1) {
                glDeleteProgram(n);
                return false;
            }
            self.compose = n;
        }
        if depth.is_some_and(|d| d.ssao_active()) && self.ssao_program == 0 {
            let Some(name) = link_program(VERTEX, SSAO) else {
                return false;
            };
            self.ssao_locs = [
                b"depthTexture\0" as &[u8],
                b"uInverseProjection\0",
                b"aoParams\0",
                b"texel\0",
            ]
            .map(|u| glGetUniformLocation(name, u.as_ptr().cast()));
            if self.ssao_locs.contains(&-1) {
                glDeleteProgram(name);
                return false;
            }
            self.ssao_program = name;
        }
        if let Some(source) = depth.and_then(|d| d.source.as_ref()) {
            if !self
                .custom
                .as_ref()
                .is_some_and(|(previous, _, _, _)| previous == source)
            {
                let shader = format!(
                    "#version 300 es\n#define CUSTOM_POST\n{}\0",
                    include_str!("world_post_compose.frag")
                        .replace("/*__EGRET_CUSTOM_POST__*/", source)
                );
                let Some(name) = link_program(VERTEX, shader.as_bytes()) else {
                    return false;
                };
                let locs = compose_locations(name);
                if locs[3] < 0 || locs[4] < 0 {
                    glDeleteProgram(name);
                    return false;
                }
                let uniforms = [
                    b"uPostCustom[0]\0" as &[u8],
                    b"uPostCustom[1]\0",
                    b"uPostCustom[2]\0",
                    b"uPostCustom[3]\0",
                ]
                .map(|u| glGetUniformLocation(name, u.as_ptr().cast()));
                if let Some((_, old, _, _)) = self.custom.take() {
                    glDeleteProgram(old);
                }
                self.custom = Some((source.clone(), name, locs, uniforms));
            }
        }
        if plan.flags & 2 != 0 && self.fxaa == 0 {
            let Some(n) = link_program(VERTEX, FXAA) else {
                return false;
            };
            self.fxaa_loc = glGetUniformLocation(n, b"source\0".as_ptr().cast());
            if self.fxaa_loc < 0 {
                glDeleteProgram(n);
                return false;
            }
            self.fxaa = n;
        }
        if scaled && self.scale==0{
            let Some(name)=link_program(VERTEX,SCALE) else{return false;};
            self.scale_loc=glGetUniformLocation(name,b"source\0".as_ptr().cast());
            if self.scale_loc<0{glDeleteProgram(name);return false;}
            self.scale=name;
        }
        self.trim(physical,scaled,Some(plan),depth);
        if self.scene.fb != 0 {
            return true;
        }
        let Some(scene) = Target::allocate(physical, true, true, depth.is_some()) else {
            return false;
        };
        self.scene = scene;
        let [mut w, mut h] = physical;
        for _ in 0..plan.effective_levels(physical) {
            w /= 2;
            h /= 2;
            let Some(t) = Target::allocate([w, h], false, true, false) else {
                self.trim(physical,false,None,None);
                return false;
            };
            self.pyramid.push(t);
        }
        if plan.flags & 2 != 0 {
            let Some(t) = Target::allocate(physical, false, false, false) else {
                self.trim(physical,false,None,None);
                return false;
            };
            self.ldr = t;
        }
        if depth.is_some_and(|d| d.ssao_active()) {
            let Some(ao) = Target::allocate(physical, false, false, false) else {
                self.trim(physical,false,None,None);
                return false;
            };
            self.ao = ao;
        }
        if scaled {
            let Some(t)=Target::allocate_srgb(physical) else{self.trim(physical,false,None,None);return false;};
            self.resolved=t;
        }
        true
    }
    pub fn framebuffer(&self) -> u32 {
        self.scene.fb
    }
    pub unsafe fn resolve(
        &self,
        plan: &WorldPost,
        depth: Option<&WorldDepthPost>,
        target: u32,
        output:[u32;2],
        vao: u32,
    ) -> bool {
        glDisable(BLEND);
        glDisable(DEPTH_TEST);
        glDisable(SCISSOR_TEST);
        glDisable(CULL_FACE);
        glBindVertexArray(vao);
        if let Some(d) = depth.filter(|d| d.ssao_active()) {
            glBindFramebuffer(FRAMEBUFFER, self.ao.fb);
            glViewport(0, 0, self.ao.size[0] as i32, self.ao.size[1] as i32);
            glUseProgram(self.ssao_program);
            glActiveTexture(TEXTURE0);
            glBindTexture(TEXTURE_2D, self.scene.depth);
            glUniform1i(self.ssao_locs[0], 0);
            glUniformMatrix4fv(
                self.ssao_locs[1],
                1,
                0,
                d.descriptor.inverse_projection.as_ptr(),
            );
            let [r, i, b] = d.descriptor.ao;
            glUniform3f(self.ssao_locs[2], r, i, b);
            glUniform2f(
                self.ssao_locs[3],
                1. / self.ao.size[0] as f32,
                1. / self.ao.size[1] as f32,
            );
            glDrawArrays(TRIANGLES, 0, 3);
        }
        glUseProgram(self.down);
        glUniform1i(self.down_locs[0], 0);
        glUniform2f(self.down_locs[1], plan.threshold, plan.knee);
        let mut input = self.scene.color;
        for (index, level) in self.pyramid.iter().enumerate() {
            glBindFramebuffer(FRAMEBUFFER, level.fb);
            glViewport(0, 0, level.size[0] as i32, level.size[1] as i32);
            glActiveTexture(TEXTURE0);
            glBindTexture(TEXTURE_2D, input);
            glUniform1i(self.down_locs[2], i32::from(index == 0));
            glDrawArrays(TRIANGLES, 0, 3);
            input = level.color;
        }
        glEnable(BLEND);
        glBlendFunc(ONE, ONE);
        glUniform1i(self.down_locs[2], 2);
        for i in (1..self.pyramid.len()).rev() {
            let src = &self.pyramid[i];
            let dst = &self.pyramid[i - 1];
            glBindFramebuffer(FRAMEBUFFER, dst.fb);
            glViewport(0, 0, dst.size[0] as i32, dst.size[1] as i32);
            glBindTexture(TEXTURE_2D, src.color);
            glDrawArrays(TRIANGLES, 0, 3);
        }
        glDisable(BLEND);
        let use_fxaa = self.ldr.fb != 0;
        let final_scene=if self.resolved.fb!=0{self.resolved.fb}else{target};
        glBindFramebuffer(FRAMEBUFFER, if use_fxaa { self.ldr.fb } else { final_scene });
        glViewport(0, 0, self.scene.size[0] as i32, self.scene.size[1] as i32);
        let (program, locs, uniforms) = if depth.is_some_and(|d| d.source.is_some()) {
            let Some((_, name, locs, uniforms)) = self.custom.as_ref() else {
                return false;
            };
            (*name, *locs, *uniforms)
        } else {
            (self.compose, self.compose_locs, [-1; 4])
        };
        glUseProgram(program);
        glActiveTexture(TEXTURE0 + 2);
        glBindTexture(
            TEXTURE_2D,
            if self.scene.sampled_depth {
                self.scene.depth
            } else {
                0
            },
        );
        glUniform1i(locs[8], 2);
        glActiveTexture(TEXTURE0 + 3);
        glBindTexture(
            TEXTURE_2D,
            if self.ao.fb != 0 {
                self.ao.color
            } else {
                self.scene.color
            },
        );
        glUniform1i(locs[5], 3);
        glUniform1i(locs[6], i32::from(self.ao.fb != 0));
        glUniform2f(
            locs[7],
            1. / self.scene.size[0] as f32,
            1. / self.scene.size[1] as f32,
        );
        if let Some(d) = depth {
            glUniformMatrix4fv(locs[9], 1, 0, d.descriptor.inverse_projection.as_ptr());
            for (index, location) in uniforms.into_iter().enumerate() {
                let Some(&[a, b, c, e]) = d
                    .uniforms
                    .get(index * 4..index * 4 + 4)
                    .and_then(|slice| <&[f32; 4]>::try_from(slice).ok())
                else {
                    continue;
                };
                glUniform4f(location, a, b, c, e);
            }
        }
        glActiveTexture(TEXTURE0);
        glBindTexture(TEXTURE_2D, self.scene.color);
        glUniform1i(locs[0], 0);
        glActiveTexture(TEXTURE0 + 1);
        glBindTexture(
            TEXTURE_2D,
            self.pyramid.first().map_or(self.scene.color, |p| p.color),
        );
        glUniform1i(locs[1], 1);
        glUniform1f(
            locs[2],
            if self.pyramid.is_empty() {
                0.
            } else {
                plan.intensity / self.pyramid.len() as f32
            },
        );
        glUniform1i(locs[3], i32::from(use_fxaa));
        glUniform4f(
            locs[4],
            plan.exposure * plan.brightness,
            plan.vignette,
            plan.saturation,
            plan.contrast,
        );
        glDrawArrays(TRIANGLES, 0, 3);
        if use_fxaa {
            glBindFramebuffer(FRAMEBUFFER, final_scene);
            glUseProgram(self.fxaa);
            glActiveTexture(TEXTURE0);
            glBindTexture(TEXTURE_2D, self.ldr.color);
            glUniform1i(self.fxaa_loc, 0);
            glDrawArrays(TRIANGLES, 0, 3);
        }
        if self.resolved.fb!=0 {
            // Finish native-size post and FXAA before reading the sRGB scene
            // as linear color into the physical-resolution HUD attachment.
            glBindFramebuffer(FRAMEBUFFER,target);
            glViewport(0,0,output[0] as i32,output[1] as i32);
            glUseProgram(self.scale);
            glActiveTexture(TEXTURE0);
            glBindTexture(TEXTURE_2D,self.resolved.color);
            glUniform1i(self.scale_loc,0);
            glDrawArrays(TRIANGLES,0,3);
        }
        for i in 0..=3 {
            glActiveTexture(TEXTURE0 + i);
            glBindTexture(TEXTURE_2D, 0);
        }
        glActiveTexture(TEXTURE0);
        glGetError() == 0
    }
}

unsafe fn compose_locations(program: u32) -> [i32; 10] {
    [
        b"source\0" as &[u8],
        b"bloomTexture\0",
        b"bloomScale\0",
        b"encode\0",
        b"grading\0",
        b"aoTexture\0",
        b"aoEnabled\0",
        b"texel\0",
        b"depthTexture\0",
        b"uInverseProjection\0",
    ]
    .map(|u| glGetUniformLocation(program, u.as_ptr().cast()))
}
