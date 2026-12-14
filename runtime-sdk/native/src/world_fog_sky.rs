// SPDX-License-Identifier: Apache-2.0
//! Bounded environment lanes; the existing IBL cube and LIT1 policies own their resources.
fn word(bytes:&[u8],at:usize)->Option<u32>{Some(u32::from_le_bytes(bytes.get(at..at.checked_add(4)?)?.try_into().ok()?))}

pub(crate) fn parse_linear_fog(bytes:&[u8])->Option<[f32;2]>{
    if bytes.len()!=20||bytes.get(..4)?!=b"FOG2"||word(bytes,4)?!=20||word(bytes,16)?!=0{return None;}
    let near=f32::from_bits(word(bytes,8)?);let far=f32::from_bits(word(bytes,12)?);
    (near.is_finite()&&far.is_finite()&&near>=0.&&far>near).then_some([near,far])
}

/// Native-only inverse sky matrices derive from the same immutable draw cameras.
/// f64 pivoted elimination avoids dividing by a tiny f32 determinant while
/// retaining column-major f32 shader values. A singular or nonfinite inverse refuses.
fn inverse(matrix:&[f32;16])->Option<[f32;16]>{
    let mut a=[[0f64;8];4];
    for row in 0..4{for col in 0..4{a[row][col]=f64::from(matrix[col*4+row]);}a[row][4+row]=1.;}
    for col in 0..4{
        let mut pivot=col;
        for row in col+1..4{if a[row][col].abs()>a[pivot][col].abs(){pivot=row;}}
        if a[pivot][col]==0.||!a[pivot][col].is_finite(){return None;}
        a.swap(col,pivot);let scale=a[col][col];for k in 0..8{a[col][k]/=scale;}
        let normalized=a[col];
        for row in 0..4{if row==col{continue;}let factor=a[row][col];for k in 0..8{a[row][k]-=factor*normalized[k];}}
    }
    let out=core::array::from_fn(|i|a[i%4][4+i/4]as f32);
    if out.iter().any(|n|!n.is_finite()){return None;}
    // The far/near ray uses the three original oversized full-screen triangle corners.
    for (x,y) in [(-1.,-1.),(3.,-1.),(-1.,3.)]{for z in [-1.,1.]{
        let w=out[3]*x+out[7]*y+out[11]*z+out[15];if !w.is_finite()||w==0.{return None;}
    }}
    Some(out)
}

#[repr(C)]
#[derive(Clone,Copy,Debug,Default,PartialEq)]
pub struct SkyCubeDescriptor {
    pub intensity:f32,
    pub has_mirror:u32,
    pub main_inverse:[f32;16],
    pub mirror_inverse:[f32;16],
}
impl SkyCubeDescriptor{
    pub(crate) fn parse(bytes:&[u8],main:&[f32;16],mirror:Option<&[f32;16]>)->Option<Self>{
        if bytes.len()!=16||bytes.get(..4)?!=b"SKY1"||word(bytes,4)?!=16||word(bytes,12)?!=0{return None;}
        let intensity=f32::from_bits(word(bytes,8)?);if !(0. ..=16.).contains(&intensity){return None;}
        Some(Self{intensity,has_mirror:u32::from(mirror.is_some()),main_inverse:inverse(main)?,
            mirror_inverse:match mirror{Some(view)=>inverse(view)?,None=>[0.;16]}})
    }
    pub(crate) fn matrix(&self,mirror:bool)->Option<&[f32;16]>{if mirror{(self.has_mirror==1).then_some(&self.mirror_inverse)}else{Some(&self.main_inverse)}}
}

#[cfg(test)]
mod tests{
    use super::*;
    fn bytes(words:&[u32])->Vec<u8>{words.iter().flat_map(|word|word.to_le_bytes()).collect()}
    #[test]fn linear_distance_and_exact_sky_inverse(){
        let fog=bytes(&[u32::from_le_bytes(*b"FOG2"),20,220f32.to_bits(),1320f32.to_bits(),0]);assert_eq!(parse_linear_fog(&fog),Some([220.,1320.]));
        for (index,bad) in [(2,(-1f32).to_bits()),(3,220f32.to_bits()),(3,f32::NAN.to_bits()),(4,1)]{
            let mut bad_fog=fog.clone();bad_fog[index*4..index*4+4].copy_from_slice(&bad.to_le_bytes());assert!(parse_linear_fog(&bad_fog).is_none());
        }
        let sky=bytes(&[u32::from_le_bytes(*b"SKY1"),16,1f32.to_bits(),0]);
        let main=[2.,0.,0.,0.,0.,3.,0.,0.,0.,0.,4.,0.,8.,9.,12.,1.];
        let mirror=[1.,0.,0.,0.,0.,1.,0.,0.,0.,0.,1.,0.,-1.,1.,2.,1.];
        let parsed=SkyCubeDescriptor::parse(&sky,&main,Some(&mirror)).unwrap();
        assert_eq!((parsed.intensity,parsed.has_mirror),(1.,1));
        assert_eq!(parsed.main_inverse,[0.5,0.,0.,0.,0.,1./3.,0.,0.,0.,0.,0.25,0.,-4.,-3.,-3.,1.]);
        assert_eq!(parsed.matrix(true).unwrap()[12..15],[1.,-1.,-2.]);
        assert!(SkyCubeDescriptor::parse(&sky,&[0.;16],None).is_none());
        let absent=SkyCubeDescriptor::parse(&sky,&main,None).unwrap();assert!(absent.matrix(true).is_none());assert_eq!(absent.mirror_inverse,[0.;16]);
    }
}
