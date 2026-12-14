// SPDX-License-Identifier: Apache-2.0
//! One environment cube with bounded face identity and scene/material intensity.
//! Faces name already-owned, uncompressed world RGBA pages. The backend charges
//! any generated cube allocation and revalidates actual page ownership.
use alloc::vec::Vec;
const HEADER:usize=60;
const ROW:usize=8;

#[derive(Clone,Debug,PartialEq)]
pub(crate) struct IblPlan {
    pub cube_id:u32,
    pub cube_version:u32,
    pub edge:u32,
    pub flags:u32,
    pub scene_intensity:f32,
    pub faces:[u32;6],
    pub materials:Vec<(f32,u32)>,
}

impl IblPlan {
    pub(crate) fn parse(bytes:&[u8],draw_count:usize)->Option<Self>{
        if bytes.len()!=HEADER.checked_add(draw_count.checked_mul(ROW)?)?||bytes.get(..4)?!=b"IBL1"{return None;}
        let word=|at:usize|bytes.get(at..at+4).and_then(|s|s.try_into().ok()).map_or(0,u32::from_le_bytes);
        let cube_id=word(8);let cube_version=word(12);let edge=word(16);let flags=word(20);
        let scene_intensity=f32::from_bits(word(24));let faces=core::array::from_fn(|i|word(28+i*4));
        if word(4) as usize!=bytes.len()||cube_id==0||cube_version==0||edge>1024||!edge.is_power_of_two()||
            flags&!15!=0||!(0. ..=16.).contains(&scene_intensity)||faces.iter().any(|slot|!(1..=255).contains(slot))||
            word(52)as usize!=draw_count||word(56)!=0{return None;}
        let mut materials=Vec::with_capacity(draw_count);
        for i in 0..draw_count{
            let value=f32::from_bits(word(HEADER+i*ROW));let flags=word(HEADER+i*ROW+4);
            if !(0. ..=16.).contains(&value)||flags&!1!=0{return None;}
            materials.push((value,flags));
        }
        Some(Self{cube_id,cube_version,edge,flags,scene_intensity,faces,materials})
    }

    /// The same bounded lane applies to all ordinary and reflected draw rows.
    pub(crate) fn valid_materials(&self,is_unlit:impl Fn(usize)->bool)->bool{
        self.materials.iter().enumerate().all(|(i,&(intensity,flags))|!is_unlit(i)||(intensity==0.&&flags==0))
    }
}
