// SPDX-License-Identifier: Apache-2.0
//! Thin Standard transmission shares the bounded opaque+sky snapshot, never Water3D geometry/hooks.
use alloc::collections::{BTreeMap,BTreeSet};
const HEADER:usize=24;
const ROW:usize=16;
const MAX_ROWS:usize=256;
fn word(bytes:&[u8],at:usize)->Option<u32>{Some(u32::from_le_bytes(bytes.get(at..at.checked_add(4)?)?.try_into().ok()?))}
fn number(bytes:&[u8],at:usize,lo:f32,hi:f32)->Option<f32>{let x=f32::from_bits(word(bytes,at)?);(x.is_finite()&&(lo..=hi).contains(&x)).then_some(x)}

#[repr(C)]
#[derive(Clone,Copy,Debug,Default,PartialEq)]
pub struct ThinTransmissionDraw3D{pub transmission:f32,pub ior:f32}
#[repr(C)]
#[derive(Clone,Copy,Debug,Default,PartialEq)]
pub struct ThinTransmissionDescriptor3D{
    pub main_opaque_count:u32,pub mirror_opaque_count:u32,pub row_count:u32,
    pub main_samples:u32,pub mirror_samples:u32,
}
#[derive(Debug)]
pub(crate) struct ThinTransmissionPlan{
    pub desc:ThinTransmissionDescriptor3D,pub rows:BTreeMap<usize,ThinTransmissionDraw3D>,
}
impl ThinTransmissionPlan{
    pub fn parse(bytes:&[u8],draw_count:usize)->Option<Self>{
        if bytes.len()<HEADER||bytes.get(..4)?!=b"TRN1"||word(bytes,4)?as usize!=bytes.len()||word(bytes,20)?!=0{return None;}
        let main=word(bytes,8)?;let mirror=word(bytes,12)?;let count=word(bytes,16)?;
        if main as usize>draw_count||mirror as usize>draw_count||!(1..=MAX_ROWS).contains(&(count as usize))||
            bytes.len()!=HEADER+ROW*count as usize{return None;}
        let mut rows=BTreeMap::new();let mut last=None;
        for row in bytes.get(HEADER..)?.chunks_exact(ROW){
            let draw=word(row,0)?as usize;
            if draw>=draw_count||last.is_some_and(|n|draw<=n)||word(row,4)?!=0{return None;}
            let value=ThinTransmissionDraw3D{transmission:number(row,8,0.0001,1.)?,ior:number(row,12,1.,3.)?};
            rows.insert(draw,value);last=Some(draw);
        }
        Some(Self{desc:ThinTransmissionDescriptor3D{main_opaque_count:main,mirror_opaque_count:mirror,row_count:count,main_samples:0,mirror_samples:0},rows})
    }
    /// Each iterator is the actual visible pass order (including built-in Water3D
    /// in the ordered transparent suffix, but excluding shadow-only records).
    pub fn validate_orders(&mut self,main:impl Iterator<Item=(usize,bool)>,mirror:impl Iterator<Item=(usize,bool)>)->Option<()>{
        let mut used=BTreeSet::new();
        let mut visit=|iter:&mut dyn Iterator<Item=(usize,bool)>,opaque:u32|->Option<bool>{
            let mut length=0usize;let mut samples=false;
            for (position,(draw,transparent)) in iter.enumerate(){
                length=position+1;
                if transparent!=(position>=opaque as usize){return None;}
                if self.rows.contains_key(&draw){if !transparent{return None;}samples=true;used.insert(draw);}
            }
            if length<opaque as usize{return None;}Some(samples)
        };
        let mut main=main;let mut mirror=mirror;
        let main_samples=visit(&mut main,self.desc.main_opaque_count)?;
        let mirror_samples=visit(&mut mirror,self.desc.mirror_opaque_count)?;
        if used.len()!=self.rows.len(){return None;}
        self.desc.main_samples=u32::from(main_samples);self.desc.mirror_samples=u32::from(mirror_samples);
        Some(())
    }
    pub fn row(&self,index:usize)->Option<&ThinTransmissionDraw3D>{self.rows.get(&index)}
    pub fn main_samples(&self)->bool{self.desc.main_samples==1}
    pub fn mirror_samples(&self)->bool{self.desc.mirror_samples==1}
    pub fn extra_bytes(&self,main:[u32;2],hdr:bool,water_main:bool,mirror:Option<[u32;2]>)->Option<u64>{
        let charge=|size:[u32;2],hdr|u64::from(size[0]).checked_mul(u64::from(size[1]))?.checked_mul(if hdr{12}else{8});
        let main_bytes=if self.main_samples()&&!water_main{charge(main,hdr)?}else{0};
        let mirror_bytes=if self.mirror_samples(){charge(mirror?,false)?}else{0};
        main_bytes.checked_add(mirror_bytes)
    }
}
#[cfg(test)]
mod tests{
    use super::*;
    fn fixture()->Vec<u8>{[u32::from_le_bytes(*b"TRN1"),56,1,1,2,0,2,0,1f32.to_bits(),1.5f32.to_bits(),3,0,0.5f32.to_bits(),2f32.to_bits()].into_iter().flat_map(u32::to_le_bytes).collect()}
    #[test]fn validates_exact_pass_order_and_shared_target_budget(){
        let b=fixture();let mut p=ThinTransmissionPlan::parse(&b,4).unwrap();
        assert_eq!(p.row(2),Some(&ThinTransmissionDraw3D{transmission:1.,ior:1.5}));
        assert!(p.validate_orders([(0,false),(1,true),(2,true)].into_iter(),[(0,false),(3,true),(2,true)].into_iter()).is_some());
        assert_eq!((p.main_samples(),p.mirror_samples()),(true,true));
        assert_eq!(p.extra_bytes([320,192],true,false,Some([64,64])),Some(320*192*12+64*64*8));
        assert_eq!(p.extra_bytes([320,192],true,true,Some([64,64])),Some(64*64*8));
        assert_eq!(p.extra_bytes([320,192],true,true,None),None);
        assert!(p.validate_orders([(0,false),(2,true)].into_iter(),[(3,false)].into_iter()).is_none());
        for (at,value) in [(4,55),(8,5),(12,5),(16,0),(20,1),(24,4),(28,1),(32,f32::NAN.to_bits()),(36,0.9f32.to_bits()),(40,2),(44,1),(48,0),(52,4f32.to_bits())]{
            let mut bad=b.clone();bad[at..at+4].copy_from_slice(&value.to_le_bytes());assert!(ThinTransmissionPlan::parse(&bad,4).is_none(),"offset {at}");
        }
    }
}
