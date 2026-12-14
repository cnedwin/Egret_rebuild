// SPDX-License-Identifier: Apache-2.0
//! Bounded native planar reflection descriptor; decoded before any GL allocation.
use alloc::{collections::BTreeSet, vec::Vec};


const HEADER: usize = 128;
const MAX_DRAWS: usize = 4096;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct ReflectionKey {
    pub id: u32,
    pub version: u32,
    pub size: [u32;2],
    pub content_frame: u32,
    pub tone_mode:u32,
    pub tone_exposure_bits:u32,
}

#[derive(Clone, Copy, Debug)]
pub(crate) struct ReflectionReceiver {
    pub index: usize,
    pub strength: f32,
    pub distortion: f32,
}

#[derive(Debug)]
pub(crate) struct ReflectionPlan {
    pub key: ReflectionKey,
    pub update: bool,
    pub shadows: bool,
    pub main_count: usize,
    pub view_projection: [f32;16],
    pub eye: [f32;3],
    pub mirror_draws: Vec<usize>,
    pub receivers: Vec<ReflectionReceiver>,
}

fn word(bytes: &[u8], at: usize) -> u32 {
    bytes
        .get(at..at + 4)
        .and_then(|s| s.try_into().ok())
        .map_or(0, u32::from_le_bytes)
}
fn vector<const N: usize>(bytes: &[u8], at: usize) -> Option<[f32;N]> {
    let values=core::array::from_fn(|i| f32::from_bits(word(bytes,at+i*4)));
    values.iter().all(|v| v.is_finite()).then_some(values)
}

impl ReflectionPlan {
    pub fn parse(bytes: &[u8], frame_id: u32, draw_count: usize) -> Option<Self> {
        if !(HEADER..=65532).contains(&bytes.len()) || draw_count > MAX_DRAWS ||
            bytes.get(..4)!=Some(b"REF1") || word(bytes,4) as usize!=bytes.len() ||
            word(bytes,44)!=0 || word(bytes,124)!=0 { return None; }
        let key=ReflectionKey{id:word(bytes,8),version:word(bytes,12),
            size:[word(bytes,16),word(bytes,20)],content_frame:word(bytes,24),tone_mode:0,tone_exposure_bits:1f32.to_bits()};
        let flags=word(bytes,28);
        let update=flags&1!=0;
        let shadows=flags&2!=0;
        let main_count=word(bytes,32) as usize;
        let mirror_count=word(bytes,36) as usize;
        let receiver_count=word(bytes,40) as usize;
        if key.id==0 || !key.size.iter().all(|v|(1..=2048).contains(v)) ||
            flags>3 || (key.content_frame==frame_id)!=update ||
            !(1..=draw_count).contains(&main_count) ||
            mirror_count>draw_count || !(1..=main_count).contains(&receiver_count) ||
            HEADER.checked_add(mirror_count.checked_mul(4)?)?.checked_add(receiver_count.checked_mul(12)?)?!=bytes.len() {
            return None;
        }
        let view_projection=vector(bytes,48)?;
        let eye=vector(bytes,112)?;
        let mut seen=BTreeSet::new();
        let mut mirror_draws=Vec::with_capacity(mirror_count);
        let mut offset=HEADER;
        for _ in 0..mirror_count {
            let index=word(bytes,offset) as usize;
            if index>=draw_count || !seen.insert(index) {return None;}
            mirror_draws.push(index);
            offset+=4;
        }
        if (main_count..draw_count).any(|index|!seen.contains(&index)) {return None;}
        let mut receivers=Vec::with_capacity(receiver_count);
        let mut previous=None;
        for _ in 0..receiver_count {
            let index=word(bytes,offset) as usize;
            let [strength,distortion]=vector(bytes,offset+4)?;
            // A target-owned texture never becomes an imported page. In particular,
            // a receiver may not appear in its own mirror pass.
            if index>=main_count || seen.contains(&index) || previous.is_some_and(|prior|index<=prior) ||
                !(0. ..=1.).contains(&strength) || !(0. ..=0.25).contains(&distortion) {return None;}
            previous=Some(index);
            receivers.push(ReflectionReceiver{index,strength,distortion});
            offset+=12;
        }
        Some(Self{key,update,shadows,main_count,view_projection,eye,mirror_draws,receivers})
    }

    pub fn receiver(&self,index:usize) -> Option<&ReflectionReceiver>{
        self.receivers.binary_search_by_key(&index,|item|item.index).ok().map(|at|&self.receivers[at])
    }
}
/// Cache identity is tied to one device generation and one target. Only a
/// completed mirror draw followed by a successful final project submission
/// may be reused; beginning a new update retires the previous contents.
#[derive(Default)]
pub(crate) struct ReflectionCache {
    target: Option<(u32,u32,[u32;2])>,
    confirmed: Option<ReflectionKey>,
    pending: Option<ReflectionKey>,
    writing: Option<ReflectionKey>,
}
impl ReflectionCache {
    fn identity(key:ReflectionKey)->(u32,u32,[u32;2]){(key.id,key.version,key.size)}
    pub fn needs_target(&self,key:ReflectionKey)->bool{self.target!=Some(Self::identity(key))}
    pub fn allocated(&mut self,key:ReflectionKey){
        self.discard();
        self.target=Some(Self::identity(key));
    }
    pub fn discard(&mut self){*self=Self::default();}
    pub fn begin_update(&mut self,key:ReflectionKey)->bool{
        if self.needs_target(key){return false;}
        self.confirmed=None;
        self.pending=None;
        self.writing=Some(key);
        true
    }
    pub fn drawn(&mut self,key:ReflectionKey){
        if !self.needs_target(key)&&self.writing==Some(key){self.pending=Some(key);self.writing=None;}
    }
    pub fn commit(&mut self,key:ReflectionKey)->bool{
        if self.pending!=Some(key){return false;}
        self.confirmed=self.pending.take();
        true
    }
    pub fn can_sample(&self,key:ReflectionKey)->bool{self.pending==Some(key)||self.can_reuse(key)}
    pub fn can_reuse(&self,key:ReflectionKey)->bool{
        !self.needs_target(key)&&self.confirmed==Some(key)
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    fn put(bytes: &mut [u8], at: usize, value: u32) {
        bytes[at..at+4].copy_from_slice(&value.to_le_bytes());
    }
    fn fixture() -> Vec<u8> {
        let mut b = vec![0;148];
        for (i,value) in [u32::from_le_bytes(*b"REF1"),148,7,3,640,360,9,1,3,2,1,0].into_iter().enumerate() {
            put(&mut b, i*4, value);
        }
        for i in [0,5,10,15] { put(&mut b,48+i*4,1f32.to_bits()); }
        for (i,v) in [2f32,-4.,8.].into_iter().enumerate() {put(&mut b,112+i*4,v.to_bits());}
        for (i,n) in [0,3,1,0.5f32.to_bits(),0.01f32.to_bits()].into_iter().enumerate() {
            put(&mut b,128+i*4,n);
        }
        b
    }
    #[test]
    fn decodes_owned_target_and_ordered_draw_references() {
        let b=fixture();
        let value=ReflectionPlan::parse(&b,9,4).unwrap();
        assert_eq!(value.key,ReflectionKey{id:7,version:3,size:[640,360],content_frame:9,tone_mode:0,tone_exposure_bits:1f32.to_bits()});
        assert!(value.update && !value.shadows);
        assert_eq!(value.main_count,3);
        assert_eq!(value.mirror_draws,vec![0,3]);
        assert_eq!(value.receivers[0].index,1);
        assert_eq!(value.receivers[0].strength,0.5);
        assert_eq!(value.eye,[2.,-4.,8.]);
        assert_eq!(value.view_projection[5],1.);
        let mut reuse=fixture();
        put(&mut reuse,28,2);
        let value=ReflectionPlan::parse(&reuse,10,4).unwrap();
        assert!(!value.update && value.shadows);
    }
    #[test]
    fn rejects_feedback_malformed_size_and_unowned_draws() {
        for (offset,value) in [(4,147),(8,0),(16,2049),(20,0),(24,8),(28,4),(32,0),(36,3),(40,0),
            (44,1),(48,f32::NAN.to_bits()),(124,1),(128,1),(132,0),(132,2),(136,3),
            (140,2f32.to_bits()),(144,0.26f32.to_bits())] {
            let mut b=fixture();put(&mut b,offset,value);
            assert!(ReflectionPlan::parse(&b,9,4).is_none(),"offset {offset}");
        }
        assert!(ReflectionPlan::parse(&fixture()[..147],9,4).is_none());
        assert!(ReflectionPlan::parse(&fixture(),9,3).is_none());
    }
    #[test]
    fn cache_only_reuses_confirmed_mirror_and_invalidates_failed_update() {
        let mut cache=ReflectionCache::default();
        let first=ReflectionKey{id:7,version:3,size:[640,360],content_frame:9,tone_mode:0,tone_exposure_bits:1f32.to_bits()};
        let next=ReflectionKey{content_frame:10,..first};
        assert!(cache.needs_target(first));
        assert!(!cache.can_reuse(first));
        cache.allocated(first);
        assert!(!cache.needs_target(next));
        assert!(cache.begin_update(first));
        cache.drawn(first);
        assert!(!cache.can_reuse(first));
        assert!(cache.commit(first));
        assert!(cache.can_reuse(first));
        assert!(cache.begin_update(next));
        assert!(!cache.can_reuse(first)); // The same target was overwritten; a failed final frame cannot reuse it.
        assert!(!cache.can_reuse(next));
        assert!(!cache.commit(next)); // No successful mirror draw.
        cache.drawn(next);
        assert!(cache.commit(next));
        assert!(cache.can_reuse(next));
        let resized=ReflectionKey{version:4,size:[512,512],..next};
        assert!(cache.needs_target(resized));
        cache.discard();
        assert!(!cache.can_reuse(next));
    }}
