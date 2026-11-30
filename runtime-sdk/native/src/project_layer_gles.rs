// SPDX-License-Identifier: Apache-2.0
//! Real context-owned retained layer textures. No source page leases or CPU
//! readback survive a completed bake. Only explicit replacement/release waits.
use crate::{gles::link_program,gl::*,project_layers::{LayerKey,LayerLedger,LayerError,PhysicalPlacement}};
use std::{collections::BTreeMap,ptr};

const LAYER_VERTEX:&[u8]=b"#version 300 es\n\
uniform vec4 rectangle; uniform vec2 stageSize;\n\
void main(){const vec2 corners[6]=vec2[6](vec2(0,0),vec2(0,1),vec2(1,0),vec2(1,0),vec2(0,1),vec2(1,1));\n\
vec2 p=(rectangle.xy+rectangle.zw*corners[gl_VertexID])/stageSize;gl_Position=vec4(p.x*2.-1.,1.-2.*p.y,0,1);}\n\0";
const LAYER_FRAGMENT:&[u8]=b"#version 300 es\nprecision highp float;precision highp int;\n\
uniform highp sampler2D retained;uniform vec4 rectangle;uniform vec2 stageSize;uniform bool hasLight;\n\
uniform vec4 lightBounds;uniform vec3 multiplyColor,addColor;out vec4 pixel;\n\
void main(){vec2 point=vec2(gl_FragCoord.x,stageSize.y-gl_FragCoord.y);\n\
vec2 uv=(point-rectangle.xy)/rectangle.zw;ivec2 size=textureSize(retained,0);\n\
ivec2 at=clamp(ivec2(floor(uv*vec2(size))),ivec2(0),size-1);at.y=size.y-1-at.y;\n\
vec4 p=texelFetch(retained,at,0);\n\
if(hasLight&&all(greaterThanEqual(point,lightBounds.xy))&&all(lessThan(point,lightBounds.zw)))\n\
p.rgb=min(p.rgb*multiplyColor+p.a*addColor,vec3(p.a));pixel=p;}\n\0";

struct Composite {program:u32,vao:u32,rectangle:i32,stage:i32,lit:i32,bounds:i32,multiply:i32,add:i32}
impl Composite {
    unsafe fn create()->Option<Self>{
        let program=link_program(LAYER_VERTEX,LAYER_FRAGMENT)?;
        let mut vao=0;glGenVertexArrays(1,&mut vao);
        let loc=|name:&[u8]|glGetUniformLocation(program,name.as_ptr().cast());
        let out=Self{program,vao,rectangle:loc(b"rectangle\0"),stage:loc(b"stageSize\0"),lit:loc(b"hasLight\0"),bounds:loc(b"lightBounds\0"),multiply:loc(b"multiplyColor\0"),add:loc(b"addColor\0")};
        if vao==0||[out.rectangle,out.stage,out.lit,out.bounds,out.multiply,out.add].iter().any(|n|*n<0)||glGetError()!=0{out.destroy();return None}
        Some(out)
    }
    unsafe fn destroy(&self){glDeleteVertexArrays(1,&self.vao);glDeleteProgram(self.program);}
}

pub(crate) struct BakeTarget {pub texture:u32,pub framebuffer:u32}
impl BakeTarget{
    pub unsafe fn create([w,h]:[u32;2])->Option<Self>{
        let(mut texture,mut framebuffer)=(0,0);
        glActiveTexture(TEXTURE0);glGenTextures(1,&mut texture);glBindTexture(TEXTURE_2D,texture);
        for (key,value) in [(TEXTURE_MIN_FILTER,NEAREST),(TEXTURE_MAG_FILTER,NEAREST),(TEXTURE_WRAP_S,CLAMP_TO_EDGE),(TEXTURE_WRAP_T,CLAMP_TO_EDGE)]{
            glTexParameteri(TEXTURE_2D,key,value);
        }
        glTexImage2D(TEXTURE_2D,0,SRGB8_ALPHA8,w as i32,h as i32,0,RGBA,UNSIGNED_BYTE,ptr::null());
        glGenFramebuffers(1,&mut framebuffer);glBindFramebuffer(FRAMEBUFFER,framebuffer);
        glFramebufferTexture2D(FRAMEBUFFER,COLOR_ATTACHMENT0,TEXTURE_2D,texture,0);
        let complete=glCheckFramebufferStatus(FRAMEBUFFER)==FRAMEBUFFER_COMPLETE;
        glBindFramebuffer(FRAMEBUFFER,0);
        let target=Self{texture,framebuffer};
        if !complete||texture==0||framebuffer==0||glGetError()!=0{target.destroy();return None}
        Some(target)
    }
    pub unsafe fn destroy(&self){glDeleteFramebuffers(1,&self.framebuffer);glDeleteTextures(1,&self.texture);}
    pub unsafe fn into_texture(self)->u32{glDeleteFramebuffers(1,&self.framebuffer);self.texture}
}
#[derive(Default)]
pub(crate) struct LayerGpu{
    pub ledger:LayerLedger,
    textures:BTreeMap<LayerKey,u32>,
    composite:Option<Composite>,
    pub draw_calls:u32,
}
impl LayerGpu{
    pub(crate) unsafe fn destroy(&self){
        for name in self.textures.values(){glDeleteTextures(1,name);}
        if let Some(c)=&self.composite{c.destroy();}
    }
    pub(crate) unsafe fn begin_gpu(&mut self)->bool{
        if self.composite.is_none(){self.composite=Composite::create();}
        self.composite.is_some()
    }
    pub(crate) unsafe fn publish(&mut self,key:LayerKey,name:u32)->bool{
        let Ok(prior)=self.ledger.finish(key,true)else{glDeleteTextures(1,&name);return false};
        self.textures.insert(key,name);
        if let Some(old)=prior{self.retire_completed(old.key)}else{true}
    }
    pub(crate) unsafe fn retire_completed(&mut self,key:LayerKey)->bool{
        let Some(name)=self.textures.remove(&key)else{return false};
        glDeleteTextures(1,&name);
        self.ledger.complete_retirement(key).is_ok()
    }
    pub(crate) unsafe fn release(&mut self,key:LayerKey)->Result<(),LayerError>{
        let old=self.ledger.release(key)?;
        if let Some(old)=old{
            // Owner thread only. Earlier visible frames may have sampled this
            // generation, so confirm GPU completion before acknowledging it.
            glFinish();
            if glGetError()!=0||!self.retire_completed(old.key){return Err(LayerError::Pending)}
        }
        Ok(())
    }
    pub(crate) unsafe fn composite(&mut self,placements:&[PhysicalPlacement],physical:[u32;2])->bool{
        if !self.begin_gpu(){return false}
        let Some(program)=&self.composite else{return false};
        // Validate every target against the owner before touching the window.
        if placements.iter().any(|p|!self.textures.contains_key(&p.layer)){return false}
        glUseProgram(program.program);glBindVertexArray(program.vao);
        glUniform2f(program.stage,physical[0] as f32,physical[1] as f32);
        glDisable(SCISSOR_TEST);glDisable(DEPTH_TEST);glDisable(CULL_FACE);glEnable(BLEND);
        glBlendFunc(ONE,ONE_MINUS_SRC_ALPHA);
        glActiveTexture(TEXTURE0);glBindSampler(0,0);
        for p in placements{
            let [x,y,w,h]=p.rect;
            glUniform4f(program.rectangle,x,y,w,h);
            glUniform1i(program.lit,i32::from(p.light.is_some()));
            if let Some(light)=p.light{
                let [l,t,r,b]=light.edges;let [mr,mg,mb]=light.multiply;let [ar,ag,ab]=light.add;
                glUniform4f(program.bounds,l,t,r,b);glUniform3f(program.multiply,mr,mg,mb);glUniform3f(program.add,ar,ag,ab);
            }
            glBindTexture(TEXTURE_2D,self.textures[&p.layer]);glDrawArrays(TRIANGLES,0,6);
        }
        glDisable(BLEND);
        self.draw_calls=placements.len() as u32;
        glGetError()==0
    }
}
