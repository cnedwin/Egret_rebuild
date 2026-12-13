// SPDX-License-Identifier: Apache-2.0
//! Context-owned immutable sampler objects for E3DB SMP1. A shared texture can
//! be sampled with two different states in the same draw without mutation.
use crate::gl::*;
use crate::world_frame::{WorldFrame, sampler_anisotropy};
use std::collections::{BTreeMap,BTreeSet};
use std::ffi::CStr;

const MIRRORED_REPEAT:i32=0x8370;
const NEAREST_MIPMAP_LINEAR:i32=0x2702;
const EXTENSIONS:u32=0x1f03;
const NUM_EXTENSIONS:u32=0x821d;
const MAX_ANISOTROPY:u32=0x84ff;
const TEXTURE_ANISOTROPY:u32=0x84fe;
const TEXTURE_MIN_LOD:u32=0x813a;
const UNITS:[u32;5]=[0,1,2,5,6];

#[derive(Default)]
pub(super) struct SamplerCache {
    names:BTreeMap<u32,u32>,
    max_anisotropy:Option<f32>,
}
impl SamplerCache {
    unsafe fn read_max_anisotropy()->f32 {
        let mut count=0;
        glGetIntegerv(NUM_EXTENSIONS,&mut count);
        if !(0..=4096).contains(&count){return 1.;}
        for i in 0..count as u32 {
            let name=glGetStringi(EXTENSIONS,i);
            if !name.is_null() && CStr::from_ptr(name.cast()).to_bytes()==b"GL_EXT_texture_filter_anisotropic" {
                let mut value=1.;
                glGetFloatv(MAX_ANISOTROPY,&mut value);
                return if value.is_finite() && value>=1. {value}else{1.};
            }
        }
        1.
    }
    pub unsafe fn prepare(&mut self,frame:&WorldFrame<'_>)->bool {
        let codes:BTreeSet<u32>=frame.draws.iter().flat_map(|d|d.sampler_codes).filter(|&code|code!=0).collect();
        if codes.len()>64{return false;}
        // Keep the independent mip clamp out of the optional anisotropic filtering extension.
        let maximum = if codes.iter().any(|code| code & 0x780 != 0) {
            *self.max_anisotropy.get_or_insert_with(|| Self::read_max_anisotropy())
        } else { 1. };
        // Refuse strict requests before allocating any sampler for this frame.
        if codes.iter().any(|&code| sampler_anisotropy(code, maximum).is_none()) { return false; }
        let mut staged=BTreeMap::new();
        let wraps=[REPEAT,CLAMP_TO_EDGE,MIRRORED_REPEAT];
        for &code in &codes {
            if self.names.contains_key(&code){continue;}
            let mut name=0;
            glGenSamplers(1,&mut name);
            if name==0 {break;}
            staged.insert(code,name);
            glSamplerParameteri(name,TEXTURE_WRAP_S,wraps[(code&3)as usize]);
            glSamplerParameteri(name,TEXTURE_WRAP_T,wraps[((code>>2)&3)as usize]);
            glSamplerParameteri(name,TEXTURE_MAG_FILTER,if code&16!=0{NEAREST}else{LINEAR_FILTER});
            glSamplerParameteri(name,TEXTURE_MIN_FILTER,match (code&32!=0,code&64!=0){
                (true,true)=>NEAREST,(true,false)=>NEAREST_MIPMAP_LINEAR,
                (false,true)=>LINEAR_FILTER,(false,false)=>LINEAR_MIPMAP_LINEAR
            });
            if let Some(value) = sampler_anisotropy(code, maximum).filter(|&value| value > 1.) {
                glSamplerParameterf(name, TEXTURE_ANISOTROPY, value);
            }
            let floor = (code >> 11) & 3;
            if floor != 0 { glSamplerParameterf(name, TEXTURE_MIN_LOD, floor as f32); }
        }
        if self.names.keys().filter(|code|codes.contains(code)).count()+staged.len()!=codes.len() ||
            (!staged.is_empty() && glGetError()!=0) {
            for name in staged.values(){glDeleteSamplers(1,name);}
            return false;
        }
        self.names.retain(|code,name|{
            if codes.contains(code){true}else{glDeleteSamplers(1,name);false}
        });
        self.names.extend(staged);
        true
    }
    pub unsafe fn destroy(&self){for name in self.names.values(){glDeleteSamplers(1,name);}}
    pub fn bindings(&self)->SamplerBindings<'_>{SamplerBindings{cache:self,bound:[0;5]}}
}
pub(super) struct SamplerBindings<'a>{
    cache:&'a SamplerCache,bound:[u32;5]
}
impl SamplerBindings<'_>{
    pub unsafe fn bind(&mut self,lane:usize,code:u32){
        // prepare() has admitted every nondefault code before drawing.
        let name=if code==0{0}else{self.cache.names[&code]};
        if name!=self.bound[lane]{glBindSampler(UNITS[lane],name);self.bound[lane]=name;}
    }
    pub unsafe fn bind_all(&mut self,codes:[u32;5]){
        for (lane,code) in codes.into_iter().enumerate(){self.bind(lane,code);}
    }
}
impl Drop for SamplerBindings<'_>{
    fn drop(&mut self){
        // Never let a world sampler leak into the shared HUD or another pass,
        // including if that draw fails and the candidate is retried.
        unsafe{for(lane,&name)in self.bound.iter().enumerate(){if name!=0{glBindSampler(UNITS[lane],0);}}}
    }
}
