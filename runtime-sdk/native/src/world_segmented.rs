// SPDX-License-Identifier: Apache-2.0
//! E3G2 stages an exact 68-byte vertex layout and u32 index stream in
//! canonical, nonoverlapping packets. It never produces a partial mesh.
use alloc::{collections::BTreeSet, vec::Vec};
use super::{WorldFrame,SKIN_STRIDE,TEXTURED_LIMIT};

pub(super) const SEGMENTED_LIMIT:usize=64*1024*1024;
pub(super) const MAX_SEGMENT_BATCHES:usize=128;
const MESH_LIMIT:usize=16*1024*1024;
const HEADER:usize=32;
const CHUNK:usize=TEXTURED_LIMIT-HEADER;

struct Fragment<'a> {
    target:u32,ordinal:u32,count:u32,id:u32,vertices:u32,indices:u32,
    offset:usize,total:usize,payload:&'a [u8],
}
impl<'a> Fragment<'a> {
    fn parse(packet:&'a [u8])->Option<Self> {
        if !(HEADER+4..=TEXTURED_LIMIT).contains(&packet.len())||packet.get(..4)?!=b"E3G2" {return None;}
        let word=|at:usize|packet.get(at..at+4).and_then(|s|s.try_into().ok()).map_or(0,u32::from_le_bytes);
        let target=word(4);let ordinal=word(8);let count=word(12);let id=word(16);
        let vertices=word(20);let indices=word(24);let offset=word(28)as usize;
        if id==0||vertices<3||indices<3||indices%3!=0||count==0||count as usize>MAX_SEGMENT_BATCHES||ordinal>=count{return None;}
        let total=(vertices as usize).checked_mul(SKIN_STRIDE)?.checked_add((indices as usize).checked_mul(4)?)?;
        // Exact canonical fragments cannot inflate transaction count with tiny chunks.
        if total.checked_add(12)?>MESH_LIMIT||offset>=total||offset%CHUNK!=0||
            packet.len()-HEADER!=CHUNK.min(total-offset){return None;}
        Some(Self{target,ordinal,count,id,vertices,indices,offset,total,payload:&packet[HEADER..]})
    }
}
struct Partial {
    id:u32,vertices:u32,indices:u32,total:usize,bytes:Vec<u8>,
}

/// Own only one contiguous reconstruction at a time. A completed byte vector
/// survives until the next call so Metal can synchronously copy its FFI spans;
/// no pointers from a fragmented JS packet are retained by either backend.
#[derive(Default)]
pub(super) struct SegmentSequence {
    target:u32,next:u32,count:u32,ids:BTreeSet<u32>,bytes:usize,peak:usize,
    partial:Option<Partial>,completed:Option<Vec<u8>>,
}
impl SegmentSequence {
    pub(super) fn active(&self)->bool{self.next!=0}
    pub(super) fn bytes(&self)->usize{self.bytes}
    pub(super) fn peak(&self)->usize{self.peak}
    pub(super) fn append(&mut self,packet:&[u8])->Option<()> {
        self.completed=None;
        let part=Fragment::parse(packet)?;
        if part.ordinal!=self.next || (self.active()&&(part.target!=self.target||part.count!=self.count)) {return None;}
        if part.offset==0 {
            if self.partial.is_some()||self.ids.contains(&part.id)||self.ids.len()>=MAX_SEGMENT_BATCHES||
                part.total+12>SEGMENTED_LIMIT-self.bytes {return None;}
            let mut bytes=Vec::new();
            // Allocation is fallible and bounded by the mesh and transaction limits.
            bytes.try_reserve_exact(part.total+12).ok()?;
            for word in [part.id,part.vertices,part.indices]{bytes.extend(word.to_le_bytes());}
            self.partial=Some(Partial{id:part.id,vertices:part.vertices,indices:part.indices,total:part.total,bytes});
            self.ids.insert(part.id);
            self.bytes+=part.total+12;
            self.peak=self.peak.max(part.total+12);
        }
        let state=self.partial.as_mut()?;
        if (state.id,state.vertices,state.indices,state.total,state.bytes.len()-12)!=(part.id,part.vertices,part.indices,part.total,part.offset){return None;}
        state.bytes.extend_from_slice(part.payload);
        if state.bytes.len()==state.total+12 {
            self.completed=Some(self.partial.take()?.bytes);
        }
        self.next+=1;self.target=part.target;self.count=part.count;
        if self.next==self.count&&self.partial.is_some(){return None;}
        Some(())
    }
    pub(super) fn completed(&self)->Option<&[u8]>{self.completed.as_deref()}
    #[cfg(any(test, target_os = "android", target_env = "ohos", feature = "gles-host-tests"))]
    pub(super) fn release_completed(&mut self) { self.completed = None; }
    #[cfg(any(test, target_os = "android", target_env = "ohos", feature = "gles-host-tests"))]
    pub(super) fn cpu_bytes(&self) -> usize {
        self.partial.as_ref().map_or(0, |p| p.bytes.capacity()) +
            self.completed.as_ref().map_or(0, |bytes| bytes.capacity())
    }
    pub(super) fn complete(&self,frame:&WorldFrame<'_>)->bool {
        self.partial.is_none()&&frame.batches==Some(self.count)&&self.next==self.count&&
            (self.count==0||self.target==frame.id)&&self.ids.is_subset(&frame.live_ids)&&
            (frame.base.is_some()||self.ids==frame.live_ids)
    }
}
