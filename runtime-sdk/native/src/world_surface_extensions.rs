// SPDX-License-Identifier: Apache-2.0
//! Sparse UVT1 and BIL1 material descriptors for one immutable final draw table.
use alloc::vec::Vec;

const MAX_DRAWS:usize=4096;
const UV_HEADER:usize=12;
const UV_ROW:usize=28;
const UV_MAX_ROWS:usize=1024;
const BIL_HEADER:usize=88;
const BIL_ROW:usize=12;
const BIL_MAX_ROWS:usize=2048;
const EPSILON:f64=1e-4;
const IDENTITY:[f32;6]=[1.,0.,0.,0.,1.,0.];

fn word(bytes:&[u8],at:usize)->Option<u32>{
    Some(u32::from_le_bytes(bytes.get(at..at+4)?.try_into().ok()?))
}
fn finite<const N:usize>(bytes:&[u8],at:usize)->Option<[f32;N]>{
    let mut result=[0.;N];
    for (index,value) in result.iter_mut().enumerate(){
        *value=f32::from_bits(word(bytes,at+4*index)?);
        if !value.is_finite(){return None;}
    }
    Some(result)
}
fn canonical_zeros(values:&[f32])->bool{
    values.iter().all(|value|*value!=0.||value.to_bits()==0)
}
fn sparse_count(bytes:&[u8],draw_count:usize,magic:&[u8;4],header:usize,row:usize,limit:usize)->Option<usize>{
    if draw_count==0||draw_count>MAX_DRAWS||bytes.len()<header||bytes.get(..4)?!=magic||
        word(bytes,4)? as usize!=bytes.len(){return None;}
    let count=word(bytes,8)? as usize;
    if count==0||count>limit||count>draw_count||bytes.len()!=header+row*count{return None;}
    Some(count)
}

#[derive(Debug)]
pub(crate) struct UvTransformPlan {
    pub rows:Vec<Option<[f32;6]>>,
}
impl UvTransformPlan {
    pub(crate) fn parse(bytes:&[u8],draw_count:usize)->Option<Self>{
        let count=sparse_count(bytes,draw_count,b"UVT1",UV_HEADER,UV_ROW,UV_MAX_ROWS)?;
        let mut rows=vec![None;draw_count];
        let mut previous:Option<usize>=None;
        for index in 0..count{
            let at=UV_HEADER+UV_ROW*index;
            let draw=word(bytes,at)? as usize;
            if draw>=draw_count||previous.is_some_and(|last|draw<=last){return None;}
            let affine=finite::<6>(bytes,at+4)?;
            // Identity is represented by an absent sparse row, never by a
            // second byte image with signed zero or a redundant identity.
            if affine==IDENTITY||!canonical_zeros(&affine){return None;}
            rows[draw]=Some(affine);
            previous=Some(draw);
        }
        Some(Self{rows})
    }
    pub(crate) fn transform(&self,draw:usize)->Option<&[f32;6]>{
        self.rows.get(draw)?.as_ref()
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct BillboardRow{
    pub rotation:f32,
    pub flags:u32,
}

#[derive(Debug)]
pub(crate) struct BillboardPlan{
    pub main_basis:[f32;9],
    pub mirror_basis:Option<[f32;9]>,
    pub rows:Vec<Option<BillboardRow>>,
}

fn valid_basis(values:&[f32;9])->bool{
    if !canonical_zeros(values){return false;}
    let v=values.map(f64::from);
    let right=[v[0],v[1],v[2]];
    let up=[v[3],v[4],v[5]];
    let back=[v[6],v[7],v[8]];
    let dot=|a:[f64;3],b:[f64;3]|a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
    let cross=[right[1]*up[2]-right[2]*up[1],right[2]*up[0]-right[0]*up[2],right[0]*up[1]-right[1]*up[0]];
    [right,up,back].into_iter().all(|axis|(dot(axis,axis)-1.).abs()<=EPSILON)&&
        dot(right,up).abs()<=EPSILON&&dot(right,back).abs()<=EPSILON&&dot(up,back).abs()<=EPSILON&&
        (dot(cross,back)-1.).abs()<=EPSILON
}

impl BillboardPlan{
    pub(crate) fn parse(bytes:&[u8],draw_count:usize,has_reflection:bool)->Option<Self>{
        let count=sparse_count(bytes,draw_count,b"BIL1",BIL_HEADER,BIL_ROW,BIL_MAX_ROWS)?;
        // The reflected view has its own rigid basis iff the actual REF1
        // lane is present; a missing basis cannot fall back to the main view.
        if word(bytes,12)?!=u32::from(has_reflection){return None;}
        let main_basis=finite::<9>(bytes,16)?;
        if !valid_basis(&main_basis){return None;}
        let mirror_basis=if has_reflection{
            let value=finite::<9>(bytes,52)?;
            if !valid_basis(&value){return None;}
            Some(value)
        }else{
            if bytes[52..88].iter().any(|&byte|byte!=0){return None;}
            None
        };
        let mut rows=vec![None;draw_count];
        let mut previous:Option<usize>=None;
        for index in 0..count{
            let at=BIL_HEADER+BIL_ROW*index;
            let draw=word(bytes,at)? as usize;
            if draw>=draw_count||previous.is_some_and(|last|draw<=last){return None;}
            let [rotation]=finite::<1>(bytes,at+4)?;
            let flags=word(bytes,at+8)?;
            if rotation.abs()>65536.||flags>1{return None;}
            rows[draw]=Some(BillboardRow{rotation,flags});
            previous=Some(draw);
        }
        Some(Self{main_basis,mirror_basis,rows})
    }
    pub(crate) fn row(&self,draw:usize)->Option<&BillboardRow>{
        self.rows.get(draw)?.as_ref()
    }
    pub(crate) fn basis(&self,mirror:bool)->Option<&[f32;9]>{
        if mirror{self.mirror_basis.as_ref()}else{Some(&self.main_basis)}
    }
}

#[cfg(test)]
mod tests{
    use super::*;

    fn put(bytes:&mut[u8],at:usize,value:u32){bytes[at..at+4].copy_from_slice(&value.to_le_bytes());}
    fn floats(bytes:&mut[u8],at:usize,values:&[f32]){for(i,value)in values.iter().enumerate(){put(bytes,at+4*i,value.to_bits());}}

    #[test]
    fn uv_affine_is_sparse_canonical_and_immutable(){
        let mut bytes=vec![0u8;12+2*28];let len=bytes.len()as u32;
        for(at,value)in[(0,u32::from_le_bytes(*b"UVT1")),(4,len),(8,2),(12,1),(40,3)]{put(&mut bytes,at,value);}
        floats(&mut bytes,16,&[2.,0.,0.2,0.,-3.,0.4]);
        floats(&mut bytes,44,&[0.,-1.,0.1,1.,0.,0.]);
        let plan=UvTransformPlan::parse(&bytes,4).unwrap();
        assert!(plan.transform(0).is_none());
        assert_eq!(plan.transform(1),Some(&[2.,0.,0.2,0.,-3.,0.4]));
        assert!(plan.transform(2).is_none());assert_eq!(plan.transform(3),Some(&[0.,-1.,0.1,1.,0.,0.]));
        assert!(plan.transform(4).is_none());
        for size in 0..bytes.len(){assert!(UvTransformPlan::parse(&bytes[..size],4).is_none());}
        for(at,value)in[(0,0),(4,0),(8,0),(8,1025),(12,4),(40,1),(20,(-0f32).to_bits()),(16,f32::NAN.to_bits()),(44,f32::INFINITY.to_bits())]{
            let mut bad=bytes.clone();put(&mut bad,at,value);assert!(UvTransformPlan::parse(&bad,4).is_none(),"{at}");
        }
        let mut identity=bytes.clone();floats(&mut identity,16,&[1.,0.,0.,0.,1.,0.]);
        assert!(UvTransformPlan::parse(&identity,4).is_none());
    }

    fn billboard(mirror:bool)->Vec<u8>{
        let mut bytes=vec![0;88+2*12];let len=bytes.len()as u32;
        for(at,value)in[(0,u32::from_le_bytes(*b"BIL1")),(4,len),(8,2),(12,u32::from(mirror)),(88,0),(96,1),(100,2),(108,0)]{put(&mut bytes,at,value);}
        floats(&mut bytes,16,&[1.,0.,0.,0.,1.,0.,0.,0.,1.]);
        if mirror{floats(&mut bytes,52,&[0.,1.,0.,-1.,0.,0.,0.,0.,1.]);}
        floats(&mut bytes,92,&[0.4]);floats(&mut bytes,104,&[-0.25]);
        bytes
    }

    #[test]
    fn billboard_validates_actual_view_basis_and_sparse_rows(){
        for has_mirror in [false,true]{
            let bytes=billboard(has_mirror);let plan=BillboardPlan::parse(&bytes,3,has_mirror).unwrap();
            assert_eq!(plan.basis(false),Some(&[1.,0.,0.,0.,1.,0.,0.,0.,1.]));
            assert_eq!(plan.basis(true),has_mirror.then_some(&[0.,1.,0.,-1.,0.,0.,0.,0.,1.]));
            assert_eq!(plan.row(0),Some(&BillboardRow{rotation:0.4,flags:1}));
            assert!(plan.row(1).is_none());assert_eq!(plan.row(2),Some(&BillboardRow{rotation:-0.25,flags:0}));
            assert!(plan.row(3).is_none());
            assert!(BillboardPlan::parse(&bytes,3,!has_mirror).is_none());
            for size in 0..bytes.len(){assert!(BillboardPlan::parse(&bytes[..size],3,has_mirror).is_none());}
            for(at,value)in[(4,0),(8,0),(8,2049),(12,2),(16,2f32.to_bits()),(20,f32::NAN.to_bits()),(48,(-1f32).to_bits()),
                (52,2f32.to_bits()),(88,3),(100,0),(92,f32::INFINITY.to_bits()),(104,65537f32.to_bits()),(96,2)]{
                let mut bad=bytes.clone();put(&mut bad,at,value);assert!(BillboardPlan::parse(&bad,3,has_mirror).is_none(),"{at}");
            }
        }
    }
}
