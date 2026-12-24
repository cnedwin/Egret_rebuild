// SPDX-License-Identifier: Apache-2.0
//! Context-owned render targets for isolated project subtrees. Each active group owns its
//! color target until exit; a filter can then borrow the following (now inactive) slot.
use crate::{
    frame::{self, ProjectEffect},
    gl::*,
    gles::link_program,
    project_color::decode_srgb,
};
use std::ptr;
use super::AffineUniforms;
use crate::frame::EgretAffineClip2D;

const SHADER: &[u8] = concat!(
    "#version 300 es\n",
    include_str!("project_effect.frag"),
    "\0"
)
.as_bytes();

const AFFINE_SHADER: &[u8] = concat!("#version 300 es\n#define EGRET_AFFINE_CLIP\n",include_str!("project_affine_clip.frag"),include_str!("project_effect.frag"),"\0").as_bytes();

#[derive(Clone, Copy)]
pub(super) struct Target {
    pub framebuffer: u32,
    pub texture: u32,
}

impl Target {
    pub(super) unsafe fn create([w, h]: [u32; 2]) -> Option<Self> {
        let mut t = Self {
            framebuffer: 0,
            texture: 0,
        };
        glGenTextures(1, &mut t.texture);
        glBindTexture(TEXTURE_2D, t.texture);
        glTexParameteri(TEXTURE_2D, TEXTURE_MIN_FILTER, NEAREST);
        glTexParameteri(TEXTURE_2D, TEXTURE_MAG_FILTER, NEAREST);
        glTexImage2D(
            TEXTURE_2D,
            0,
            SRGB8_ALPHA8,
            w as i32,
            h as i32,
            0,
            RGBA,
            UNSIGNED_BYTE,
            ptr::null(),
        );
        glGenFramebuffers(1, &mut t.framebuffer);
        glBindFramebuffer(FRAMEBUFFER, t.framebuffer);
        glFramebufferTexture2D(FRAMEBUFFER, COLOR_ATTACHMENT0, TEXTURE_2D, t.texture, 0);
        let complete = glCheckFramebufferStatus(FRAMEBUFFER) == FRAMEBUFFER_COMPLETE;
        let error = glGetError();
        glBindFramebuffer(FRAMEBUFFER, 0);
        glBindTexture(TEXTURE_2D, 0);
        if error != 0 || !complete || t.framebuffer == 0 || t.texture == 0 {
            t.destroy();
            return None;
        }
        Some(t)
    }

    pub(super) unsafe fn destroy(&self) {
        glDeleteFramebuffers(1, &self.framebuffer);
        glDeleteTextures(1, &self.texture);
    }
}

struct Program {
    name: u32,
    operation: i32,
    radius: i32,
    shift: i32,
    outline: i32,
    has_matrix: i32,
    matrix: i32,
    bias: i32,
    has_glow: i32,
    glow_color: i32,
    strength: i32,
    inner: i32,
    knockout: i32,
    has_mask: i32,
    mask_inverse: i32,
    mask_translate: i32,
    mask_rect: i32,
    stage_scale: i32,
    affine: Option<AffineUniforms>,
}

impl Program {
    unsafe fn create(affine: bool) -> Option<Self> {
        let name = link_program(super::RESOLVE_VERTEX, if affine {AFFINE_SHADER} else {SHADER})?;
        let affine_uniforms=if affine {
            let Some(uniforms)=AffineUniforms::locate(name) else {glDeleteProgram(name);return None;};
            Some(uniforms)
        } else {None};
        let uniform = |label: &[u8]| glGetUniformLocation(name, label.as_ptr().cast());
        let p = Self {
            name,
            operation: uniform(b"operation\0"),
            radius: uniform(b"radius\0"),
            shift: uniform(b"shift\0"),
            outline: uniform(b"outline\0"),
            has_matrix: uniform(b"hasMatrix\0"),
            matrix: uniform(b"colorMatrix\0"),
            bias: uniform(b"bias\0"),
            has_glow: uniform(b"hasGlow\0"),
            glow_color: uniform(b"glowColor\0"),
            strength: uniform(b"strength\0"),
            inner: uniform(b"inner\0"),
            knockout: uniform(b"knockout\0"),
            has_mask: uniform(b"hasMask\0"),
            mask_inverse: uniform(b"maskInverse\0"),
            mask_translate: uniform(b"maskTranslate\0"),
            mask_rect: uniform(b"maskRect\0"),
            stage_scale: uniform(b"stageScale\0"),
            affine: affine_uniforms,
        };
        let content = uniform(b"content\0");
        let spread = uniform(b"spreadImage\0");
        let mask = uniform(b"maskImage\0");
        if [
            p.operation,
            p.radius,
            p.shift,
            p.outline,
            p.has_matrix,
            p.matrix,
            p.bias,
            p.has_glow,
            p.glow_color,
            p.strength,
            p.inner,
            p.knockout,
            p.has_mask, p.mask_inverse, p.mask_translate, p.mask_rect, p.stage_scale,
            content,
            spread, mask,
        ]
        .contains(&-1)
        {
            glDeleteProgram(name);
            return None;
        }
        glUseProgram(name);
        glUniform1i(content, 0);
        glUniform1i(spread, 1);
        glUniform1i(mask, 2);
        if glGetError() != 0 {
            glDeleteProgram(name);
            return None;
        }
        Some(p)
    }

    unsafe fn pass(&self, op: i32, radius: i32, target: u32, source: u32, spread: u32, mask: u32) {
        glBindFramebuffer(FRAMEBUFFER, target);
        // Never leave a destination image bound to an active sampler, even for a branch
        // of the shader which does not sample that unit.
        glActiveTexture(TEXTURE0 + 2);
        glBindTexture(TEXTURE_2D, mask);
        glActiveTexture(TEXTURE0 + 1);
        glBindTexture(TEXTURE_2D, spread);
        glActiveTexture(TEXTURE0);
        glBindTexture(TEXTURE_2D, source);
        glUniform1i(self.operation, op);
        glUniform1i(self.radius, radius);
        glDrawArrays(TRIANGLES, 0, 3);
    }
}

#[derive(Default)]
pub(super) struct Effects {
    program: Option<Program>,
    affine_program: Option<Program>,
    targets: Vec<Target>,
}

impl Effects {
    pub unsafe fn destroy(&self) {
        for t in &self.targets {
            t.destroy();
        }
        for p in [&self.program,&self.affine_program].into_iter().flatten() {glDeleteProgram(p.name);}
    }

    pub unsafe fn trim(&mut self, count: usize) {
        while self.targets.len() > count {
            if let Some(t) = self.targets.pop() {
                t.destroy();
            }
        }
    }

    pub unsafe fn prepare(&mut self, size: [u32; 2], required: usize, affine: bool) -> bool {
        if required == 0 {
            return true;
        }
        if self.program.is_none() {
            self.program = Program::create(false);
        }
        if self.program.is_none() {return false;}
        if affine && self.affine_program.is_none(){self.affine_program=Program::create(true);}
        if affine && self.affine_program.is_none(){return false;}
        while self.targets.len() < required {
            let Some(t) = Target::create(size) else {
                return false;
            };
            self.targets.push(t);
        }
        true
    }

    pub unsafe fn enter(&self, depth: usize) {
        glBindFramebuffer(FRAMEBUFFER, self.targets[depth].framebuffer);
        glDisable(SCISSOR_TEST);
        glClearColor(0., 0., 0., 0.);
        glClear(COLOR_BUFFER_BIT);
        glEnable(SCISSOR_TEST);
    }

    /// The plane that the draws of a group go to. It may be the last one.
    pub fn framebuffer(&self, depth: usize) -> u32 { self.targets[depth].framebuffer }
    /// The plane of a group and the one after it, which a shader over the group is drawn to.
    pub fn planes(&self, depth: usize) -> (Target, Target) { (self.targets[depth], self.targets[depth + 1]) }
    /// What a shader made of the plane of a group takes its place.
    pub fn replace(&mut self, depth: usize) { self.targets.swap(depth, depth + 1); }

    pub unsafe fn composite(
        &self,
        group: &ProjectEffect,
        depth: usize,
        base: u32,
        physical: [u32; 2],
        logical: [f32; 2],
        fullscreen_vao: u32,
        mask_texture: Option<u32>,
        clip_rects: &[EgretAffineClip2D],
    ) {
        let parent = if depth == 0 {
            base
        } else {
            self.targets[depth - 1].framebuffer
        };
        let source = self.targets[depth].texture;
        let clip = frame::scissor(group.clip, logical, physical);
        if clip[2] == 0 || clip[3] == 0 {
            glBindFramebuffer(FRAMEBUFFER, parent);
            return;
        }
        let Some(p) = (if clip_rects.is_empty() {
            &self.program
        } else {
            &self.affine_program
        })
        .as_ref() else {
            glBindFramebuffer(FRAMEBUFFER, parent);
            return;
        };
        glUseProgram(p.name);
        glBindVertexArray(fullscreen_vao);
        glDisable(SCISSOR_TEST);
        glDisable(BLEND);
        let kernel = group.kernel(logical, physical);
        if group.blur > 0. {
            let scratch = self.targets[depth + 1];
            p.pass(
                0,
                kernel.blur[0],
                scratch.framebuffer,
                source,
                source,
                source,
            );
            p.pass(
                1,
                kernel.blur[1],
                self.targets[depth].framebuffer,
                scratch.texture,
                scratch.texture,
                scratch.texture,
            );
        }
        let mut alpha_texture = source;
        let mut vertical_radius = 0;
        glUniform1i(p.has_glow, i32::from(group.glow.is_some()));
        if let Some(glow) = &group.glow {
            let scratch = self.targets[depth + 1];
            glUniform1i(p.outline, i32::from(glow.outline));
            glUniform2i(p.shift, kernel.shift[0], -kernel.shift[1]);
            p.pass(2, kernel.spread[0], scratch.framebuffer, source, source, source);
            alpha_texture = scratch.texture;
            vertical_radius = kernel.spread[1];
            let channel = |at: u32| decode_srgb((glow.color >> at) as u8) as f32;
            glUniform4f(
                p.glow_color,
                channel(16),
                channel(8),
                channel(0),
                glow.alpha,
            );
            glUniform1f(p.strength, glow.strength);
            glUniform1i(p.knockout, i32::from(glow.knockout));
            glUniform1i(p.inner, i32::from(glow.inner));
        }
        glUniform1i(p.has_matrix, i32::from(group.matrix.is_some()));
        if let Some(m) = &group.matrix {
            let column_major: [f32; 16] = std::array::from_fn(|i| m[(i % 4) * 5 + i / 4]);
            glUniformMatrix4fv(p.matrix, 1, FALSE, column_major.as_ptr());
            glUniform4f(p.bias, m[4] / 255., m[9] / 255., m[14] / 255., m[19] / 255.);
        }
        glUniform1i(p.has_mask, i32::from(group.mask.is_some()));
        if let Some(mask) = &group.mask {
            let [a,b,c,d,tx,ty] = mask.inverse;
            let [x,y,w,h] = mask.rect;
            glUniform4f(p.mask_inverse, a,b,c,d);
            glUniform2f(p.mask_translate, tx,ty);
            glUniform4f(p.mask_rect, x,y,w,h);
            glUniform2f(p.stage_scale, logical[0]/physical[0] as f32, logical[1]/physical[1] as f32);
        }
        glEnable(SCISSOR_TEST);
        glScissor(clip[0], clip[1], clip[2], clip[3]);
        glEnable(BLEND);
        glBlendFunc(ONE, ONE_MINUS_SRC_ALPHA);
        if let Some(affine)=&p.affine {affine.stage(logical,physical);affine.bind(clip_rects);}
        p.pass(3, vertical_radius, parent, source, alpha_texture, mask_texture.unwrap_or(source));
        glActiveTexture(TEXTURE0 + 2);
        glBindTexture(TEXTURE_2D, 0);
        glActiveTexture(TEXTURE0 + 1);
        glBindTexture(TEXTURE_2D, 0);
        glActiveTexture(TEXTURE0);
        glBindTexture(TEXTURE_2D, 0);
    }
}
