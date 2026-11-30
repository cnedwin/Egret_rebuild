// SPDX-License-Identifier: Apache-2.0
//! Native GLES linear scene and bounded dual-filter bloom pipeline.
use crate::{gl::*, gles::link_program, world_post::WorldPost};
use std::ptr;
const RGBA16F: i32 = 0x881a;
const HALF_FLOAT: u32 = 0x140b;
const VERTEX:&[u8]=b"#version 300 es\nout vec2 at;void main(){vec2 p=gl_VertexID==0?vec2(-1,-1):gl_VertexID==1?vec2(3,-1):vec2(-1,3);at=p*.5+.5;gl_Position=vec4(p,0,1);}\n\0";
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
    size: [u32; 2],
}
impl Target {
    unsafe fn allocate(size: [u32; 2], depth: bool, hdr: bool) -> Option<Self> {
        let mut t = Self {
            size,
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
            if hdr { RGBA16F } else { RGBA8 },
            w as i32,
            h as i32,
            0,
            RGBA,
            if hdr { HALF_FLOAT } else { UNSIGNED_BYTE },
            ptr::null(),
        );
        glGenFramebuffers(1, &mut t.fb);
        glBindFramebuffer(FRAMEBUFFER, t.fb);
        glFramebufferTexture2D(FRAMEBUFFER, COLOR_ATTACHMENT0, TEXTURE_2D, t.color, 0);
        if depth {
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
            glDeleteRenderbuffers(1, &self.depth);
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
    down: u32,
    compose: u32,
    fxaa: u32,
    down_locs: [i32; 3],
    compose_locs: [i32; 5],
    fxaa_loc: i32,
}
impl PostPipeline {
    pub unsafe fn trim(&mut self, physical: [u32; 2], plan: Option<&WorldPost>) {
        if plan.is_none_or(|p| {
            self.scene.size != physical
                || self.pyramid.len() != p.effective_levels(physical) as usize
                || (self.ldr.fb != 0) != (p.flags & 2 != 0)
        }) {
            self.scene.destroy();
            for t in &mut self.pyramid {
                t.destroy();
            }
            self.pyramid.clear();
            self.ldr.destroy();
        }
    }
    pub unsafe fn destroy(&self) {
        self.scene.release();
        for level in &self.pyramid {
            level.release();
        }
        self.ldr.release();
        for name in [self.down, self.compose, self.fxaa] {
            if name != 0 {
                glDeleteProgram(name);
            }
        }
    }
    pub unsafe fn prepare(&mut self, physical: [u32; 2], plan: &WorldPost) -> bool {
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
            self.compose_locs = [
                b"source\0" as &[u8],
                b"bloomTexture\0",
                b"bloomScale\0",
                b"encode\0",
                b"grading\0",
            ]
            .map(|u| glGetUniformLocation(n, u.as_ptr().cast()));
            if self.compose_locs.contains(&-1) {
                glDeleteProgram(n);
                return false;
            }
            self.compose = n;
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
        self.trim(physical, Some(plan));
        if self.scene.fb != 0 {
            return true;
        }
        let Some(scene) = Target::allocate(physical, true, true) else {
            return false;
        };
        self.scene = scene;
        let [mut w, mut h] = physical;
        for _ in 0..plan.effective_levels(physical) {
            w /= 2;
            h /= 2;
            let Some(t) = Target::allocate([w, h], false, true) else {
                self.trim(physical, None);
                return false;
            };
            self.pyramid.push(t);
        }
        if plan.flags & 2 != 0 {
            let Some(t) = Target::allocate(physical, false, false) else {
                self.trim(physical, None);
                return false;
            };
            self.ldr = t;
        }
        true
    }
    pub fn framebuffer(&self) -> u32 {
        self.scene.fb
    }
    pub unsafe fn resolve(&self, plan: &WorldPost, target: u32, vao: u32) -> bool {
        glDisable(BLEND);
        glDisable(DEPTH_TEST);
        glDisable(SCISSOR_TEST);
        glDisable(CULL_FACE);
        glBindVertexArray(vao);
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
        glBindFramebuffer(FRAMEBUFFER, if use_fxaa { self.ldr.fb } else { target });
        glViewport(0, 0, self.scene.size[0] as i32, self.scene.size[1] as i32);
        glUseProgram(self.compose);
        glActiveTexture(TEXTURE0);
        glBindTexture(TEXTURE_2D, self.scene.color);
        glUniform1i(self.compose_locs[0], 0);
        glActiveTexture(TEXTURE0 + 1);
        glBindTexture(
            TEXTURE_2D,
            self.pyramid.first().map_or(self.scene.color, |p| p.color),
        );
        glUniform1i(self.compose_locs[1], 1);
        glUniform1f(
            self.compose_locs[2],
            if self.pyramid.is_empty() {
                0.
            } else {
                plan.intensity / self.pyramid.len() as f32
            },
        );
        glUniform1i(self.compose_locs[3], i32::from(use_fxaa));
        glUniform4f(
            self.compose_locs[4],
            plan.exposure * plan.brightness,
            plan.vignette,
            plan.saturation,
            plan.contrast,
        );
        glDrawArrays(TRIANGLES, 0, 3);
        if use_fxaa {
            glBindFramebuffer(FRAMEBUFFER, target);
            glUseProgram(self.fxaa);
            glActiveTexture(TEXTURE0);
            glBindTexture(TEXTURE_2D, self.ldr.color);
            glUniform1i(self.fxaa_loc, 0);
            glDrawArrays(TRIANGLES, 0, 3);
        }
        for i in 0..=1 {
            glActiveTexture(TEXTURE0 + i);
            glBindTexture(TEXTURE_2D, 0);
        }
        glActiveTexture(TEXTURE0);
        glGetError() == 0
    }
}
