// SPDX-License-Identifier: Apache-2.0
//! Owner-local immutable copy of the opaque world. The color target is never sampled while writable.
use crate::gl::*;
use std::ptr;
const RGBA16F:i32=0x881a;
const HALF_FLOAT:u32=0x140b;

#[derive(Default)]
pub(super) struct WaterTarget{
    pub(super) color:u32,pub(super) depth:u32,framebuffer:u32,
    key:Option<([u32;2],bool)>,
}
impl WaterTarget{
    pub(super) unsafe fn destroy(&self){
        glDeleteFramebuffers(1,&self.framebuffer);glDeleteTextures(1,&self.color);glDeleteTextures(1,&self.depth);
    }
    pub(super) unsafe fn trim(&mut self,key:Option<([u32;2],bool)>){
        if self.key!=key{self.destroy();*self=Self::default();}
    }
    pub(super) unsafe fn prepare(&mut self,size:[u32;2],hdr:bool)->bool{
        if self.key==Some((size,hdr)){return true;}
        self.trim(None);let [w,h]=size;
        let mut candidate=Self::default();
        glGenTextures(1,&mut candidate.color);glGenTextures(1,&mut candidate.depth);glGenFramebuffers(1,&mut candidate.framebuffer);
        glActiveTexture(TEXTURE0+9);glBindSampler(9,0);glBindTexture(TEXTURE_2D,candidate.color);
        for parameter in [TEXTURE_MIN_FILTER,TEXTURE_MAG_FILTER]{glTexParameteri(TEXTURE_2D,parameter,LINEAR_FILTER);}
        for parameter in [TEXTURE_WRAP_S,TEXTURE_WRAP_T]{glTexParameteri(TEXTURE_2D,parameter,CLAMP_TO_EDGE);}
        glTexImage2D(TEXTURE_2D,0,if hdr{RGBA16F}else{SRGB8_ALPHA8},w as i32,h as i32,0,RGBA,if hdr{HALF_FLOAT}else{UNSIGNED_BYTE},ptr::null());
        glActiveTexture(TEXTURE0+10);glBindSampler(10,0);glBindTexture(TEXTURE_2D,candidate.depth);
        for parameter in [TEXTURE_MIN_FILTER,TEXTURE_MAG_FILTER]{glTexParameteri(TEXTURE_2D,parameter,NEAREST as i32);}
        for parameter in [TEXTURE_WRAP_S,TEXTURE_WRAP_T]{glTexParameteri(TEXTURE_2D,parameter,CLAMP_TO_EDGE);}
        glTexImage2D(TEXTURE_2D,0,DEPTH_COMPONENT24 as i32,w as i32,h as i32,0,DEPTH_COMPONENT,UNSIGNED_INT,ptr::null());
        glBindFramebuffer(FRAMEBUFFER,candidate.framebuffer);
        glFramebufferTexture2D(FRAMEBUFFER,COLOR_ATTACHMENT0,TEXTURE_2D,candidate.color,0);
        glFramebufferTexture2D(FRAMEBUFFER,DEPTH_ATTACHMENT,TEXTURE_2D,candidate.depth,0);
        let complete=glCheckFramebufferStatus(FRAMEBUFFER)==FRAMEBUFFER_COMPLETE;
        glBindTexture(TEXTURE_2D,0);glActiveTexture(TEXTURE0+9);glBindTexture(TEXTURE_2D,0);glActiveTexture(TEXTURE0);glBindFramebuffer(FRAMEBUFFER,0);
        let clean=glGetError()==0;
        if !complete||!clean||candidate.color==0||candidate.depth==0||candidate.framebuffer==0{candidate.destroy();return false;}
        candidate.key=Some((size,hdr));*self=candidate;true
    }
    pub(super) unsafe fn snapshot(&self,source:u32,size:[u32;2])->bool{
        if source==self.framebuffer||self.key.is_none_or(|key|key.0!=size){return false;}
        // Hardware color and depth blit once, with exactly the same format and size. No readback or fence.
        let [w,h]=size.map(|n|n as i32);
        glDisable(SCISSOR_TEST);
        glBindFramebuffer(READ_FRAMEBUFFER,source);glBindFramebuffer(DRAW_FRAMEBUFFER,self.framebuffer);
        glBlitFramebuffer(0,0,w,h,0,0,w,h,COLOR_BUFFER_BIT|DEPTH_BUFFER_BIT,NEAREST as u32);
        glBindFramebuffer(FRAMEBUFFER,source);
        glViewport(0,0,w,h);
        glActiveTexture(TEXTURE0+9);glBindSampler(9,0);glBindTexture(TEXTURE_2D,self.color);
        glActiveTexture(TEXTURE0+10);glBindSampler(10,0);glBindTexture(TEXTURE_2D,self.depth);
        glActiveTexture(TEXTURE0);true
    }
    pub(super) unsafe fn unbind(){
        for slot in [9,10]{glActiveTexture(TEXTURE0+slot);glBindTexture(TEXTURE_2D,0);glBindSampler(slot,0);}
        glActiveTexture(TEXTURE0);
    }
}
