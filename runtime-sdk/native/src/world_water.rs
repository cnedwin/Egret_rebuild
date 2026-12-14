// SPDX-License-Identifier: Apache-2.0
//! WAT1 describes only the built-in water shader, never arbitrary scene-sampling hooks.
#[cfg(all(target_os = "ios", panic = "abort", not(test)))]
use crate::ios_runtime::Float32;
use alloc::collections::BTreeMap;
const HEADER:usize=160;
const ROW:usize=104;
const MAX_ROWS:usize=8;
fn word(bytes:&[u8],at:usize)->u32{bytes.get(at..at+4).and_then(|s|s.try_into().ok()).map_or(0,u32::from_le_bytes)}
fn floats<const N:usize>(bytes:&[u8],at:usize)->Option<[f32;N]>{
    let values=core::array::from_fn(|i|f32::from_bits(word(bytes,at+4*i)));
    values.iter().all(|v|v.is_finite()).then_some(values)
}
fn bounded(value:f32,lo:f32,hi:f32)->bool{value.is_finite()&&(lo..=hi).contains(&value)}
fn nonsingular(m:&[f32;16])->bool{
    // A finite but singular descriptor cannot produce the native view-space gap.
    let mut rows:[[f64;4];4]=core::array::from_fn(|r|core::array::from_fn(|c|f64::from(m[c*4+r])));
    for col in 0..4{
        let Some(pivot)=(col..4).max_by(|&a,&b|rows[a][col].abs().total_cmp(&rows[b][col].abs()))else{return false;};
        if rows[pivot][col]==0.{return false;}rows.swap(col,pivot);
        for r in col+1..4{let factor=rows[r][col]/rows[col][col];for c in col+1..4{rows[r][c]-=factor*rows[col][c];}}
    }
    true
}

#[repr(C)]
#[derive(Clone,Copy,Debug)]
pub struct WaterDraw3D{
    pub transmission:f32,pub ior:f32,pub thickness:f32,pub attenuation_distance:f32,pub softness:f32,
    pub attenuation:[f32;3],pub uniforms:[f32;16],
}
#[repr(C)]
#[derive(Clone,Copy,Debug)]
pub struct WaterDescriptor3D{
    pub opaque_count:u32,pub row_count:u32,pub mirror_tone:u32,pub mirror_exposure:f32,
    pub view:[f32;16],pub inverse_projection:[f32;16],
}
#[derive(Debug)]
pub(crate) struct WaterPlan{
    pub desc:WaterDescriptor3D,
    pub rows:BTreeMap<usize,WaterDraw3D>,
}
impl WaterPlan{
    pub fn parse(bytes:&[u8],draw_count:usize)->Option<Self>{
        if bytes.len()<HEADER||bytes.get(..4)?!=b"WAT1"||word(bytes,4)as usize!=bytes.len()||
            word(bytes,20)!=0||word(bytes,28)!=0{return None;}
        let opaque=word(bytes,8)as usize;let count=word(bytes,12)as usize;let tone=word(bytes,16);
        let [exposure]=floats(bytes,24)?;
        if opaque>draw_count||count>MAX_ROWS||count==0&&tone==0||tone>2||
            !bounded(exposure,0.25,4.)||tone==0&&exposure!=1.||bytes.len()!=HEADER+ROW*count{return None;}
        let view=floats(bytes,32)?;let inverse_projection=floats(bytes,96)?;
        if view.iter().chain(inverse_projection.iter()).any(|n|n.abs()>1e20)||
            // Refuse empty/singular projection forms before shader unprojection.
            view[15]!=1.||view[3]!=0.||view[7]!=0.||view[11]!=0.||!nonsingular(&view)||!nonsingular(&inverse_projection){return None;}
        let mut rows=BTreeMap::new();let mut previous=None;
        for row in bytes[HEADER..].chunks_exact(ROW){
            let index=word(row,0)as usize;
            if index<opaque||index>=draw_count||previous.is_some_and(|old|index<=old)||word(row,100)!=0{return None;}
            previous=Some(index);
            let [transmission,ior,thickness,attenuation_distance,softness]=floats(row,4)?;
            let attenuation=floats(row,24)?;let uniforms:[f32;16]=floats(row,36)?;
            let bounds=[(-1e9,1e9),(-512.,512.),(0.0001,1e5),(-512.,512.),(-1.,1.),(-1.,1.),
                (0.,1.),(0.,64.),(0.0001,1e5),(0.,64.),(0.,0.),(0.,0.),(0.,128.),(0.,1.),(0.,16.),(0.0001,1e5)];
            if !bounded(transmission,0.0001,1.)||!bounded(ior,1.,3.)||!bounded(thickness,0.,128.)||
                !bounded(attenuation_distance,0.0001,1e5)||!bounded(softness,0.0001,128.)||
                !attenuation.iter().all(|&x|bounded(x,0.,1.))||
                !bounds.iter().zip(uniforms.iter()).all(|(&(lo,hi),&x)|bounded(x,lo,hi))||
                ((uniforms[4]*uniforms[4]+uniforms[5]*uniforms[5]).sqrt()-1.).abs()>0.001{return None;}
            rows.insert(index,WaterDraw3D{transmission,ior,thickness,attenuation_distance,softness,attenuation,uniforms});
        }
        Some(Self{desc:WaterDescriptor3D{opaque_count:opaque as u32,row_count:count as u32,mirror_tone:tone,mirror_exposure:exposure,view,inverse_projection},rows})
    }
    pub fn row(&self,index:usize)->Option<&WaterDraw3D>{self.rows.get(&index)}
    pub fn extra_bytes(&self,size:[u32;2],hdr:bool)->Option<u64>{
        if self.rows.is_empty(){return Some(0);}
        // One immutable color copy and one independently sampleable depth plane.
        u64::from(size[0]).checked_mul(u64::from(size[1]))?.checked_mul(if hdr{12}else{8})
    }
}

#[cfg(test)]
mod tests{
    use super::*;
    fn set(b:&mut [u8],o:usize,v:u32){b[o..o+4].copy_from_slice(&v.to_le_bytes());}
    fn f(b:&mut [u8],o:usize,v:f32){set(b,o,v.to_bits());}
    fn fixture()->Vec<u8>{
        let mut b=vec![0;HEADER+ROW];b[..4].copy_from_slice(b"WAT1");set(&mut b,4,(HEADER+ROW)as u32);
        set(&mut b,8,1);set(&mut b,12,1);set(&mut b,16,1);f(&mut b,24,1.);
        for off in [32,96]{for i in [0,5,10,15]{f(&mut b,off+4*i,1.);}}
        set(&mut b,160,1);for(i,x)in [0.7,1.33,0.5,6.,1.,0.1,0.2,0.3,2.25,0.06,7.,1.,1.,0.,0.5,0.12,0.9,0.03,0.,0.,0.5,1.,0.35,3.].into_iter().enumerate(){f(&mut b,164+4*i,x);}
        b
    }
    #[test]fn exact_rows_and_target_charge(){let b=fixture();let p=WaterPlan::parse(&b,3).unwrap();
        assert_eq!(p.row(1).unwrap().uniforms[0],2.25);assert_eq!(p.extra_bytes([320,192],true),Some(737280));assert_eq!(p.extra_bytes([320,192],false),Some(491520));
        for (at,value)in [(12,9),(16,3),(20,1),(96,0),(160,0),(172,f32::NAN.to_bits()),(204,0),(260,1)]{let mut bad=b.clone();set(&mut bad,at,value);assert!(WaterPlan::parse(&bad,3).is_none(),"{at}");}}
}
