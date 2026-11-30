// SPDX-License-Identifier: Apache-2.0
//! Opt-in display-code UI envelope. The existing EGR decoder still checks
//! every page/vertex; this profile admits normal source-over only.
use crate::frame::{Batch,Header,LINEAR,HEADER_BYTES,MAX_FRAME_BYTES};
pub(crate) fn decode(bytes:&[u8],expected_alpha:u8)->Option<&[u8]>{
    let word=|at|Some(u32::from_le_bytes(bytes.get(at..at+4)?.try_into().ok()?));
    if !(2*HEADER_BYTES..=HEADER_BYTES+MAX_FRAME_BYTES).contains(&bytes.len())||!bytes.starts_with(b"CBR1")||
        word(8)? as usize!=bytes.len()||word(12)? as usize!=bytes.len()-HEADER_BYTES||word(16)?!=0||word(20)?!=0||
        !matches!(expected_alpha,0|255){return None;}
    let body=&bytes[HEADER_BYTES..];
    if !matches!(&body[..4],b"EGR2"|b"EGR3"|b"EGR4"|b"EGR5")||body[16]!=expected_alpha||word(4)?!=word(HEADER_BYTES+4)?{return None;}
    Some(body)
}
pub(crate) fn normal_batches(header:&Header,batches:&[Batch])->bool{
    header.project&&header.effects.is_empty()&&header.clip_sets.is_empty()&&
      batches.iter().all(|batch|batch.policy&!LINEAR==0)
}

#[cfg(test)]
mod tests{
    use super::*;
    fn packet(alpha:u32)->Vec<u8>{
        [0x31524243,42,48,24,0,0,0x32524745,42,32,24,alpha,0].iter().flat_map(|v|v.to_le_bytes()).collect()
    }
    #[test]
    fn coded_frame_keeps_identity_and_rejects_nonordinary_hud(){
        let bytes=packet(0);assert_eq!(decode(&bytes,0),Some(&bytes[24..]));assert!(decode(&bytes,255).is_none());
        let mut wrong=bytes.clone();wrong[4]=2;assert!(decode(&wrong,0).is_none());
        wrong=bytes;wrong[27]=b'6';assert!(decode(&wrong,0).is_none());
    }
}
