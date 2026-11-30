// SPDX-License-Identifier: Apache-2.0
//! Context-owned point table. Dirty uploads become reusable only after the
//! containing world/HUD frame passes the existing submission error check.
use crate::{gl::*,world_frame::tiled_lights::{Point,TiledCache,TABLE_WIDTH,TABLE_ROWS}};
const UNIT:u32=7;
#[derive(Default)]
pub(super) struct TiledTexture {
    cache:TiledCache,name:u32,initialized:bool,confirmed:bool,
}
impl TiledTexture {
    pub unsafe fn retire(&mut self){
        if self.name!=0 {glDeleteTextures(1,&self.name);}
        *self=Self::default();
    }
    pub unsafe fn destroy(&self){if self.name!=0{glDeleteTextures(1,&self.name);}}
    pub unsafe fn prepare(&mut self,points:&[Point],projection:&[f32;16],size:[u32;2])->bool{
        if points.is_empty(){if self.name!=0 || self.cache.table.grid[3]!=0{self.retire();}return true;}
        let changed=self.cache.prepare(points,projection,size,false);
        if self.name==0 {
            glGenTextures(1,&mut self.name);if self.name==0{return false;}
            self.initialized=false;self.confirmed=false;
            glActiveTexture(TEXTURE0+UNIT);glBindTexture(TEXTURE_2D,self.name);glBindSampler(UNIT,0);
            for (key,value) in [(TEXTURE_MIN_FILTER,NEAREST),(TEXTURE_MAG_FILTER,NEAREST),(TEXTURE_WRAP_S,CLAMP_TO_EDGE),(TEXTURE_WRAP_T,CLAMP_TO_EDGE)]{
                glTexParameteri(TEXTURE_2D,key,value);
            }
            glActiveTexture(TEXTURE0);
        }
        if changed||!self.confirmed {
            glActiveTexture(TEXTURE0+UNIT);glBindTexture(TEXTURE_2D,self.name);glBindSampler(UNIT,0);
            let data=self.cache.table.data.as_ptr().cast();
            if self.initialized {
                glTexSubImage2D(TEXTURE_2D,0,0,0,TABLE_WIDTH as i32,TABLE_ROWS as i32,RGBA,FLOAT,data);
            } else {glTexImage2D(TEXTURE_2D,0,RGBA32F,TABLE_WIDTH as i32,TABLE_ROWS as i32,0,RGBA,FLOAT,data);}
            glActiveTexture(TEXTURE0);self.confirmed=false;
        }
        true
    }
    pub fn commit(&mut self){if self.name!=0{self.confirmed=true;self.initialized=true;}}
    pub unsafe fn bind(&self,white:u32,grid:i32){
        glActiveTexture(TEXTURE0+UNIT);glBindTexture(TEXTURE_2D,if self.name==0{white}else{self.name});glBindSampler(UNIT,0);
        glActiveTexture(TEXTURE0);
        let [x,y,tile,count]=self.cache.table.grid;
        glUniform4f(grid,x as f32,y as f32,tile as f32,count as f32);
    }
}
