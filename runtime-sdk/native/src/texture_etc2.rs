// SPDX-License-Identifier: Apache-2.0
//! Bounded, immutable world-only ETC2 RGBA8 mip packet shared by GLES and Metal.
const HEADER:usize=20;
pub(crate) const MAX_PACKET_BYTES:usize=6*1024*1024;
#[derive(Clone,Copy,Debug,Default,PartialEq,Eq)]
#[repr(C)]
pub struct EgretEtc2Info {pub width:u32,pub height:u32,pub level_count:u32,pub roles:u32,pub payload_bytes:usize}
fn bytes(w:u32,h:u32)->usize{(w.div_ceil(4)*h.div_ceil(4)*16)as usize}
pub(crate) fn parse(packet:&[u8])->Option<EgretEtc2Info>{
 if packet.len()<HEADER||packet.len()>MAX_PACKET_BYTES||&packet[..4]!=b"ECP1"{return None;}
 let word=|i:usize|packet.get(i..i+4).and_then(|s|s.try_into().ok()).map_or(0,u32::from_le_bytes);
 let (width,height,level_count,roles)=(word(4),word(8),word(12),word(16));
 if !(1..=4096).contains(&width)||!(1..=4096).contains(&height)||u64::from(width)*u64::from(height)*4>16*1024*1024||!(1..=3).contains(&roles){return None;}
 let (mut w,mut h)=(width,height);let mut total=0;let mut count=0;
 loop {total+=bytes(w,h);count+=1;if w==1&&h==1{break;}w=(w/2).max(1);h=(h/2).max(1);}
 (count==level_count&&HEADER+total==packet.len()).then_some(EgretEtc2Info{width,height,level_count,roles,payload_bytes:total})
}
impl EgretEtc2Info {
 pub(crate) fn levels<'a>(&self,packet:&'a [u8])->impl Iterator<Item=(u32,u32,&'a [u8])>{
  let (mut w,mut h,mut at)=(self.width,self.height,HEADER);
  (0..self.level_count).map(move |_|{let end=at+bytes(w,h);let row=(w,h,&packet[at..end]);at=end;w=(w/2).max(1);h=(h/2).max(1);row})
 }
}
/// No backend allocation: both native hosts validate exact byte spans before creating a texture.
#[no_mangle]
pub unsafe extern "C" fn egret_etc2_page_info(packet:*const u8,length:usize,out:*mut EgretEtc2Info)->i32{
 crate::ffi_guard(1, || unsafe {
  let Some(out)=out.as_mut()else{return 1};*out=EgretEtc2Info::default();
  if packet.is_null()||!(HEADER..=MAX_PACKET_BYTES).contains(&length){return 1;}
  let Some(info)=parse(core::slice::from_raw_parts(packet,length))else{return 1};*out=info;0
 })
}
#[cfg(test)]
mod tests{
 use super::*;
 #[test]fn complete_odd_mip_chain_requires_exact_bounds_and_roles(){
  let mut raw=b"ECP1".to_vec();for n in [7u32,5,3,3]{raw.extend(n.to_le_bytes());}raw.resize(20+64+16+16,0);
  let info=parse(&raw).unwrap();assert_eq!(info.payload_bytes,96);assert_eq!(info.levels(&raw).map(|(w,h,b)|(w,h,b.len())).collect::<Vec<_>>(),[(7,5,64),(3,2,16),(1,1,16)]);
  for (at,value) in [(4,0u32),(4,4097),(8,0),(12,2),(12,4),(16,0),(16,4)]{let mut bad=raw.clone();bad[at..at+4].copy_from_slice(&value.to_le_bytes());assert!(parse(&bad).is_none());}
  assert!(parse(&raw[..raw.len()-1]).is_none());raw.push(0);assert!(parse(&raw).is_none());
  let mut out=info;unsafe{assert_eq!(egret_etc2_page_info(raw.as_ptr(),raw.len(),&mut out),1)};assert_eq!(out,EgretEtc2Info::default());
 }
 #[test]fn payload_is_a_quarter_of_raw_mips_without_expanding_the_page_budget(){
  let mut raw=b"ECP1".to_vec();for n in [256u32,256,9,1]{raw.extend(n.to_le_bytes());}raw.resize(20+87408,0);
  assert_eq!(parse(&raw).unwrap().payload_bytes,87408);assert_eq!(crate::world_frame::mip_bytes([256,256]),349524);
  let mut bad=raw;bad[4..8].copy_from_slice(&4096u32.to_le_bytes());bad[8..12].copy_from_slice(&4096u32.to_le_bytes());assert!(parse(&bad).is_none());
 }
}
