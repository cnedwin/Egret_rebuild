// SPDX-License-Identifier: Apache-2.0
//! One bounded, target-owned mirror attachment in the current GLES generation.
use crate::gl::*;
use crate::world_frame::reflection::{ReflectionCache, ReflectionPlan};
use std::ptr;

#[derive(Default)]
pub(super) struct ReflectionTarget {
    texture: u32,
    framebuffer: u32,
    depth: u32,
    cache: ReflectionCache,
}
impl ReflectionTarget {
    /// Explicit retirement occurs on the current GL thread. Dropping after EGL loss
    /// intentionally does not attempt to delete names from the retired generation.
    pub unsafe fn destroy(&self) {
        if self.texture!=0 {glDeleteTextures(1,&self.texture);}
        if self.framebuffer!=0 {glDeleteFramebuffers(1,&self.framebuffer);}
        if self.depth!=0 {glDeleteRenderbuffers(1,&self.depth);}
    }

    pub unsafe fn trim(&mut self, plan:Option<&ReflectionPlan>) {
        if plan.is_none_or(|p|self.cache.needs_target(p.key)){
            self.destroy();
            *self=Self::default();
        }
    }

    unsafe fn allocate(&mut self,plan:&ReflectionPlan)->bool {
        if !self.cache.needs_target(plan.key){return true;}
        // No replacement overlap: old target content is invalidated before a new
        // identity is allocated, and the shared working-set budget charged it.
        self.trim(Some(plan));
        let [w,h]=plan.key.size;
        glActiveTexture(TEXTURE0+4);
        glGenTextures(1,&mut self.texture);
        if self.texture!=0 {
            glBindTexture(TEXTURE_2D,self.texture);
            for (parameter,value) in [(TEXTURE_MIN_FILTER,LINEAR_FILTER),(TEXTURE_MAG_FILTER,LINEAR_FILTER),
                (TEXTURE_WRAP_S,CLAMP_TO_EDGE),(TEXTURE_WRAP_T,CLAMP_TO_EDGE)] {
                glTexParameteri(TEXTURE_2D,parameter,value);
            }
            glTexImage2D(TEXTURE_2D,0,SRGB8_ALPHA8,w as i32,h as i32,0,RGBA,UNSIGNED_BYTE,ptr::null());
        }
        glGenFramebuffers(1,&mut self.framebuffer);
        glGenRenderbuffers(1,&mut self.depth);
        let ready=if self.texture!=0&&self.framebuffer!=0&&self.depth!=0 {
            glBindFramebuffer(FRAMEBUFFER,self.framebuffer);
            glFramebufferTexture2D(FRAMEBUFFER,COLOR_ATTACHMENT0,TEXTURE_2D,self.texture,0);
            glBindRenderbuffer(RENDERBUFFER,self.depth);
            glRenderbufferStorage(RENDERBUFFER,DEPTH_COMPONENT24,w as i32,h as i32);
            glFramebufferRenderbuffer(FRAMEBUFFER,DEPTH_ATTACHMENT,RENDERBUFFER,self.depth);
            glCheckFramebufferStatus(FRAMEBUFFER)==FRAMEBUFFER_COMPLETE
        }else{false};
        glBindFramebuffer(FRAMEBUFFER,0);
        glBindTexture(TEXTURE_2D,0);
        glActiveTexture(TEXTURE0);
        let error=glGetError();
        if ready&&error==0 {
            self.cache.allocated(plan.key);
            true
        }else{
            self.destroy();
            *self=Self::default();
            false
        }
    }

    pub unsafe fn begin_update(&mut self,plan:&ReflectionPlan,clear:[f32;4])->bool {
        if !plan.update||!self.allocate(plan)||!self.cache.begin_update(plan.key){return false;}
        let [w,h]=plan.key.size;
        glBindFramebuffer(FRAMEBUFFER,self.framebuffer);
        glViewport(0,0,w as i32,h as i32);
        glDisable(SCISSOR_TEST);
        glDepthMask(TRUE);
        glClearColor(clear[0],clear[1],clear[2],clear[3]);
        glClear(COLOR_BUFFER_BIT|DEPTH_BUFFER_BIT);
        true
    }

    pub fn drawn(&mut self,plan:&ReflectionPlan){self.cache.drawn(plan.key);}
    pub fn ready(&self,plan:&ReflectionPlan)->bool{
        if plan.update {self.cache.can_sample(plan.key)}else{self.cache.can_reuse(plan.key)}
    }
    pub fn texture(&self)->u32{self.texture}
    // Only the owner uses the attached target as a read framebuffer.
    pub(super) fn framebuffer(&self)->u32{self.framebuffer}
    pub fn commit(&mut self,plan:&ReflectionPlan){
        if plan.update {let _=self.cache.commit(plan.key);}
    }
}
