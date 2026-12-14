// SPDX-License-Identifier: Apache-2.0
//! Bounded native retained-layer wire and GPU-ownership admission. No CPU
//! image baking or backend capability is supplied by this module.
use alloc::{collections::BTreeMap, vec::Vec};
use crate::frame::{self,Batch,Header,Vertex,Error as FrameError,PAGE_SLOTS,MAX_FRAME_BYTES,ADD,MULTIPLY};

const BAKE:u32=0x314b424c;
const RELEASE:u32=0x314c524c;
const PRESENT:u32=0x3152464c;
pub(crate) const WORLD_HUD:u32=0x3252464c;
const HEADER:usize=24;
const ROW:usize=72;
pub(crate) const MAX_HANDLES:usize=512;
pub(crate) const MAX_PLACEMENTS:usize=512;
pub(crate) const MAX_EDGE:u32=2048;
pub(crate) const MAX_LAYER_BYTES:usize=32*1024*1024;
const MAX_TEXTURE_BYTES:usize=256*1024*1024;
// The byte limit alone would admit millions of one-pixel pinned revisions.
const MAX_REVISIONS:usize=1024;
const MAX_BOUND:f64=8_388_608.0;

#[derive(Clone,Copy,Debug,Eq,Ord,PartialEq,PartialOrd)]
pub(crate) struct LayerKey {pub id:u32,pub revision:u32}
#[derive(Clone,Copy,Debug,Eq,PartialEq)]
pub(crate) struct LayerMeta {pub key:LayerKey,pub size:[u32;2],pub bytes:usize}
#[derive(Clone,Copy,Debug,Eq,PartialEq)]
pub(crate) enum LayerError {Invalid,MissingPage,MissingLayer,Stale,Pending,Budget}
impl From<FrameError> for LayerError {fn from(e:FrameError)->Self{match e{FrameError::Invalid=>Self::Invalid,FrameError::MissingPage=>Self::MissingPage}}}

type Result<T>=core::result::Result<T,LayerError>;
fn word(b:&[u8],at:usize)->u32 {b.get(at..at+4).and_then(|s|s.try_into().ok()).map_or(0,u32::from_le_bytes)}
fn float(b:&[u8],at:usize)->f32 {f32::from_bits(word(b,at))}
fn key(b:&[u8],at:usize,allow_empty:bool)->Result<LayerKey>{
    let value=LayerKey{id:word(b,at),revision:word(b,at+4)};
    if value.id==0||(!allow_empty&&value.revision==0){return Err(LayerError::Invalid);}Ok(value)
}
fn format(body:&[u8],bake:bool)->bool {
    body.len()>=HEADER&&body.len()<=MAX_FRAME_BYTES&&match word(body,0){
        0x32524745|0x33524745|0x35524745|0x37524745=>true,
        0x34524745|0x36524745|0x38524745=>!bake,
        _=>false,
    }
}

pub(crate) struct LayerDrawFrame {
    pub header:Header,pub vertices:Vec<Vertex>,pub batches:Vec<Batch>,pub indices:Vec<u32>,pub lights:Vec<[f32;4]>,pub darks:Vec<frame::EgretDarkColor2D>,pub frame_id:u32,
}
impl LayerDrawFrame {
    fn decode(body:&[u8],pages:&[[u32;2];PAGE_SLOTS],bake:bool)->Result<Self>{
        if !format(body,bake){return Err(LayerError::Invalid);}
        let (mut vertices,mut batches,mut indices,mut lights,mut darks)=(Vec::new(),Vec::new(),Vec::new(),Vec::new(),Vec::new());
        let header=frame::prepare_lit_frame(body,pages,&mut vertices,&mut batches,&mut indices,&mut lights,&mut darks)?;
        if !header.project||(!bake&&header.clear[3]!=255)|| (bake&&(header.clear[3]!=0||!header.effects.is_empty()||!indices.is_empty()||
            !lights.is_empty()||batches.iter().any(|batch|batch.indexed||batch.policy&(ADD|MULTIPLY)!=0))) {
            return Err(LayerError::Invalid);
        }
        Ok(Self{header,vertices,batches,indices,lights,darks,frame_id:word(body,4)})
    }
}
pub(crate) struct LayerBake {pub meta:LayerMeta,pub frame:LayerDrawFrame}
/// Decode the same project frame the future native backend will execute.
/// This checks all actual page references before any target is admitted.
pub(crate) fn decode_bake(packet:&[u8],pages:&[[u32;2];PAGE_SLOTS])->Result<LayerBake>{
    if !(2*HEADER..=HEADER+MAX_FRAME_BYTES).contains(&packet.len())||word(packet,0)!=BAKE||
        word(packet,4) as usize!=packet.len()||word(packet,16) as usize!=packet.len()-HEADER||word(packet,20)!=0{
        return Err(LayerError::Invalid);
    }
    let key=key(packet,8,false)?;
    let body=&packet[HEADER..];let size=[word(body,8),word(body,12)];
    if size.iter().any(|n|!(1..=MAX_EDGE).contains(n)){return Err(LayerError::Invalid);}
    let frame=LayerDrawFrame::decode(body,pages,true)?;
    if frame.frame_id!=key.revision{return Err(LayerError::Invalid);}
    let bytes=(size[0] as usize)*(size[1] as usize)*4;
    Ok(LayerBake{meta:LayerMeta{key,size,bytes},frame})
}
pub(crate) fn decode_release(packet:&[u8])->Result<LayerKey>{
    if packet.len()!=16||word(packet,0)!=RELEASE||word(packet,4)!=16{return Err(LayerError::Invalid);}
    key(packet,8,true)
}

#[derive(Clone,Copy,Debug,PartialEq)]
pub(crate) struct LayerLight {pub bounds:[f32;4],pub multiply:[f32;3],pub add:[f32;3]}
#[derive(Clone,Copy,Debug,PartialEq)]
pub(crate) struct LayerPlacement {pub layer:LayerKey,pub rect:[f32;4],pub light:Option<LayerLight>}
#[derive(Clone,Copy,Debug,PartialEq)]
pub(crate) struct PhysicalLight {pub edges:[f32;4],pub multiply:[f32;3],pub add:[f32;3]}
#[derive(Clone,Copy,Debug,PartialEq)]
pub(crate) struct PhysicalPlacement {pub layer:LayerKey,pub rect:[f32;4],pub light:Option<PhysicalLight>}
fn valid_rect(rect:[f32;4])->bool{
    let r=rect.map(f64::from);
    r.iter().all(|v|v.is_finite()&&v.abs()<=MAX_BOUND)&&r[2]>0.&&r[3]>0.&&
        (r[0]+r[2]).abs()<=MAX_BOUND&&(r[1]+r[3]).abs()<=MAX_BOUND
}
impl LayerPlacement {
    fn decode(row:&[u8])->Result<Self>{
        let layer=key(row,0,false)?;let flags=word(row,8);
        if flags>1||word(row,12)!=0{return Err(LayerError::Invalid);}
        let rect=core::array::from_fn(|i|float(row,16+4*i));
        if !valid_rect(rect){return Err(LayerError::Invalid);}
        let light=if flags==0{
            if row[32..].iter().any(|b|*b!=0){return Err(LayerError::Invalid);}None
        }else{
            let bounds=core::array::from_fn(|i|float(row,32+4*i));
            let multiply=core::array::from_fn(|i|float(row,48+4*i));let add=core::array::from_fn(|i|float(row,60+4*i));
            if !valid_rect(bounds)||multiply.iter().any(|v|!(0.0..=4.0).contains(v))||add.iter().any(|v|!(0.0..=1.0).contains(v))||
                (multiply==[1.;3]&&add==[0.;3]){return Err(LayerError::Invalid);}
            Some(LayerLight{bounds,multiply,add})
        };
        Ok(Self{layer,rect,light})
    }
    /// Pixel-center compositing matches browser's half-open effect rectangle;
    /// scale each physical axis independently for the actual native viewport.
    fn physical(self,logical:[f32;2],physical:[u32;2])->Result<PhysicalPlacement>{
        if logical.iter().any(|n|!n.is_finite()||*n<=0.)||physical.contains(&0){return Err(LayerError::Invalid);}
        let ratio=[f64::from(physical[0])/f64::from(logical[0]),f64::from(physical[1])/f64::from(logical[1])];
        let scale=|r:[f32;4]|->Result<[f64;4]>{
            let p=core::array::from_fn(|i|f64::from(r[i])*ratio[i%2]);
            if p.iter().any(|n|!n.is_finite()||n.abs()>MAX_BOUND)||p[2]<=0.||p[3]<=0.||
                (p[0]+p[2]).abs()>MAX_BOUND||(p[1]+p[3]).abs()>MAX_BOUND{return Err(LayerError::Invalid);}Ok(p)
        };
        let p=scale(self.rect)?;
        let physical_rect=p.map(|v|v as f32);
        if physical_rect[2]<=0.||physical_rect[3]<=0.{return Err(LayerError::Invalid);}
        let mut visible=None;
        if let Some(light)=self.light{
            let r=scale(light.bounds)?;
            let edges=[r[0].max(0.),r[1].max(0.),(r[0]+r[2]).min(f64::from(physical[0])),(r[1]+r[3]).min(f64::from(physical[1]))];
            if edges[2]>edges[0]&&edges[3]>edges[1]&&edges[0]<p[0]+p[2]&&edges[2]>p[0]&&edges[1]<p[1]+p[3]&&edges[3]>p[1]{
                let edges=edges.map(|v|v as f32);
                if edges[2]>edges[0]&&edges[3]>edges[1]{visible=Some(PhysicalLight{edges,multiply:light.multiply,add:light.add});}
            }
        }
        Ok(PhysicalPlacement{layer:self.layer,rect:physical_rect,light:visible})
    }
}
pub(crate) struct LayerPresent {pub frame:LayerDrawFrame,pub placements:Vec<PhysicalPlacement>}
/// Parse the same canonical placement rows for either opaque standalone LFR1
/// or a transparent HUD nested in E3DB. It does not access a GPU or ledger.
fn placement_envelope(packet:&[u8],kind:u32)->Result<(&[u8],Vec<LayerPlacement>)>{
    if !(2*HEADER+ROW..=HEADER+ROW*MAX_PLACEMENTS+MAX_FRAME_BYTES).contains(&packet.len())||
        word(packet,0)!=kind||word(packet,4) as usize!=packet.len()||word(packet,16)!=0||word(packet,20)!=0{return Err(LayerError::Invalid);}
    let count=word(packet,12) as usize;
    if !(1..=MAX_PLACEMENTS).contains(&count){return Err(LayerError::Invalid);}
    let body_at=HEADER+ROW*count;
    if body_at>packet.len()||word(packet,8) as usize!=packet.len()-body_at{return Err(LayerError::Invalid);}
    let body=&packet[body_at..];
    if !format(body,false)||word(body,16)&255!=if kind==WORLD_HUD{0}else{255}{return Err(LayerError::Invalid);}
    let rows=packet[HEADER..body_at].chunks_exact(ROW).map(LayerPlacement::decode).collect::<Result<Vec<_>>>()?;
    Ok((body,rows))
}
pub(crate) fn decode_world_hud(packet:&[u8])->Result<(&[u8],Vec<LayerPlacement>)>{
    placement_envelope(packet,WORLD_HUD)
}
/// Layer IDs/revisions must be committed on this very device owner before
/// any world or HUD draw proceeds.
pub(crate) fn validate_placements(rows:&[LayerPlacement],ledger:&LayerLedger,logical:[f32;2],physical:[u32;2])->Result<Vec<PhysicalPlacement>>{
    rows.iter().map(|row|{ledger.resolve(row.layer)?;row.physical(logical,physical)}).collect()
}
pub(crate) fn decode_present(packet:&[u8],pages:&[[u32;2];PAGE_SLOTS],ledger:&LayerLedger,physical:[u32;2])->Result<LayerPresent>{
    let (body,rows)=placement_envelope(packet,PRESENT)?;
    let frame=LayerDrawFrame::decode(body,pages,false)?;
    let placements=validate_placements(&rows,ledger,frame.header.size,physical)?;
    Ok(LayerPresent{frame,placements})
}

#[derive(Default)]
struct Slot {last_attempt:u32,committed:Option<LayerMeta>,pending:Option<LayerMeta>}
/// Metadata mirrors real GPU owner operations, not a texture cache or image
/// allocator. Superseded targets remain charged until the backend's fence
/// confirms they no longer have readers; reset is native context destruction.
#[derive(Default)]
pub(crate) struct LayerLedger {
    highest_id:u32,slots:BTreeMap<u32,Slot>,retired:BTreeMap<LayerKey,LayerMeta>,
}
impl LayerLedger {
    pub fn ready_count(&self)->usize {self.slots.values().filter(|slot|slot.committed.is_some()).count()}
    pub fn pending_count(&self)->usize {self.slots.values().filter(|slot|slot.pending.is_some()).count()}
    pub fn resident_bytes(&self)->usize {
        self.slots.values().flat_map(|s|s.committed.into_iter().chain(s.pending)).map(|m|m.bytes)
            .chain(self.retired.values().map(|m|m.bytes)).sum()
    }
    pub fn begin(&mut self,bake:&LayerBake,other_texture_bytes:usize)->Result<LayerMeta>{
        self.begin_with_limit(bake,other_texture_bytes,MAX_TEXTURE_BYTES)
    }
    pub fn begin_with_limit(&mut self,bake:&LayerBake,other_texture_bytes:usize,texture_limit:usize)->Result<LayerMeta>{
        let meta=bake.meta;let key=meta.key;
        if let Some(slot)=self.slots.get(&key.id){
            if slot.pending.is_some(){return Err(LayerError::Pending);}
            if key.revision<=slot.last_attempt{return Err(LayerError::Stale);}
        }else{
            if key.id<=self.highest_id{return Err(LayerError::Stale);}
            if self.slots.len()>=MAX_HANDLES{return Err(LayerError::Budget);}
        }
        let peak=self.resident_bytes().checked_add(meta.bytes).ok_or(LayerError::Budget)?;
        if peak>MAX_LAYER_BYTES||other_texture_bytes.checked_add(peak).ok_or(LayerError::Budget)?>texture_limit.min(MAX_TEXTURE_BYTES)||
            self.ready_count()+self.pending_count()+self.retired.len()>=MAX_REVISIONS{return Err(LayerError::Budget);}
        self.highest_id=self.highest_id.max(key.id);
        let slot=self.slots.entry(key.id).or_default();slot.last_attempt=key.revision;slot.pending=Some(meta);Ok(meta)
    }
    /// Returns a previous retained revision which the backend must retire only
    /// after its in-flight readers finish. Failure leaves the old target ready.
    pub fn finish(&mut self,key:LayerKey,accepted:bool)->Result<Option<LayerMeta>>{
        let slot=self.slots.get_mut(&key.id).ok_or(LayerError::Stale)?;
        let pending=slot.pending.filter(|m|m.key==key).ok_or(LayerError::Stale)?;
        slot.pending=None;
        if !accepted{return Ok(None);}
        let prior=slot.committed.replace(pending);
        if let Some(old)=prior{self.retired.insert(old.key,old);}
        Ok(prior)
    }
    pub fn resolve(&self,key:LayerKey)->Result<LayerMeta>{
        self.slots.get(&key.id).and_then(|s|s.committed).filter(|m|m.key==key).ok_or(LayerError::MissingLayer)
    }
    /// Revision zero can retire an empty or refused first use; it never removes
    /// a committed target. A late release cannot retire another revision.
    pub fn release(&mut self,key:LayerKey)->Result<Option<LayerMeta>>{
        let Some(slot)=self.slots.get(&key.id)else{
            if key.revision!=0||key.id==0{return Err(LayerError::Stale);}
            self.highest_id=self.highest_id.max(key.id);return Ok(None);
        };
        if slot.pending.is_some(){return Err(LayerError::Pending);}
        if slot.committed.map_or(0,|m|m.key.revision)!=key.revision{return Err(LayerError::Stale);}
        let old=self.slots.remove(&key.id).and_then(|s|s.committed);
        if let Some(meta)=old{self.retired.insert(meta.key,meta);}
        Ok(old)
    }
    pub fn complete_retirement(&mut self,key:LayerKey)->Result<LayerMeta>{self.retired.remove(&key).ok_or(LayerError::Stale)}
    /// Call only after actual context retirement. Old epoch acknowledgements
    /// must have been cancelled by the host before accepting a new packet.
    pub fn reset(&mut self){*self=Self::default();}
}

#[cfg(test)]
mod tests {
    use super::*;
    fn bytes(words:&[u32])->Vec<u8>{words.iter().flat_map(|n|n.to_le_bytes()).collect()}
    fn write(b:&mut [u8],at:usize,v:u32){b[at..at+4].copy_from_slice(&v.to_le_bytes());}
    fn plain(revision:u32,w:u32,h:u32,clear:u32)->Vec<u8>{bytes(&[0x32524745,revision,w,h,clear,0])}
    fn bake_packet(id:u32,revision:u32,body:&[u8])->Vec<u8>{
        let mut out=bytes(&[BAKE,(HEADER+body.len()) as u32,id,revision,body.len() as u32,0]);out.extend(body);out
    }
    fn bake(id:u32,revision:u32,w:u32,h:u32)->LayerBake{
        decode_bake(&bake_packet(id,revision,&plain(revision,w,h,0)),&[[0;2];PAGE_SLOTS]).unwrap()
    }
    fn present(layer:LayerKey,light:bool)->Vec<u8>{
        let mut out=bytes(&[PRESENT,(HEADER+ROW+HEADER) as u32,HEADER as u32,1,0,0,layer.id,layer.revision,u32::from(light),0]);
        for f in [-1.0f32,2.0,8.0,4.0]{out.extend(f.to_le_bytes());}
        let l=if light{[-2.,1.,6.,3.,0.5,1.,1.,0.,0.25,0.]}else{[0.;10]};
        for f in l{out.extend(f32::to_le_bytes(f));}out.extend(plain(19,8,8,255));out
    }
    #[test]
    fn bake_admits_actual_transparent_project_draws_only(){
        let pages=[[0;2];PAGE_SLOTS];let good=bake_packet(4,2,&plain(2,8,9,0));
        let parsed=decode_bake(&good,&pages).unwrap();assert_eq!((parsed.meta.size,parsed.meta.bytes,parsed.frame.frame_id),([8,9],288,2));
        for end in 0..good.len(){assert!(decode_bake(&good[..end],&pages).is_err());}
        for (at,value) in [(0,0),(4,0),(8,0),(12,0),(16,0),(20,1),(24,0x42443345),(28,3),(32,2049),(40,255)]{
            let mut bad=good.clone();write(&mut bad,at,value);assert!(decode_bake(&bad,&pages).is_err(),"bad field {at}");
        }
        // A real EGR2 textured quad, validated by the existing project decoder.
        let mut draw=plain(2,8,8,0);write(&mut draw,20,1);draw.extend([3,255,255,255]);
        for f in [1.0f32,0.,0.,4.,0.,0.,4.,0.,0.,1.,1.,0.,0.,8.,8.]{draw.extend(f.to_le_bytes());}
        let packet=bake_packet(4,2,&draw);assert!(matches!(decode_bake(&packet,&pages),Err(LayerError::MissingPage)));
        let mut live=pages;live[3]=[8,8];let decoded=decode_bake(&packet,&live).unwrap();assert_eq!((decoded.frame.vertices.len(),decoded.frame.batches.len()),(6,1));
    }
    #[test]
    fn peak_budget_retains_the_old_target_until_fence_completion(){
        let mut ledger=LayerLedger::default();let a=bake(1,1,2048,2048);let replacement=bake(1,2,2048,2048);let small=bake(2,1,1,1);
        ledger.begin(&a,0).unwrap();assert_eq!(ledger.pending_count(),1);assert_eq!(ledger.resolve(a.meta.key),Err(LayerError::MissingLayer));
        ledger.finish(a.meta.key,true).unwrap();assert_eq!(ledger.resolve(a.meta.key),Ok(a.meta));
        ledger.begin(&replacement,0).unwrap();assert_eq!(ledger.resident_bytes(),MAX_LAYER_BYTES);
        assert_eq!(ledger.begin(&small,0),Err(LayerError::Budget));assert_eq!(ledger.resolve(a.meta.key),Ok(a.meta));
        let old=ledger.finish(replacement.meta.key,true).unwrap().unwrap();assert_eq!(old,a.meta);assert_eq!(ledger.resident_bytes(),MAX_LAYER_BYTES);
        assert_eq!(ledger.resolve(a.meta.key),Err(LayerError::MissingLayer));assert_eq!(ledger.begin(&small,0),Err(LayerError::Budget));
        assert_eq!(ledger.complete_retirement(old.key),Ok(old));assert_eq!(ledger.resident_bytes(),MAX_LAYER_BYTES/2);
        assert_eq!(ledger.begin(&small,MAX_TEXTURE_BYTES-MAX_LAYER_BYTES/2),Err(LayerError::Budget));
        let old=ledger.release(replacement.meta.key).unwrap().unwrap();assert_eq!(ledger.resident_bytes(),old.bytes);
        assert_eq!(ledger.complete_retirement(old.key),Ok(old));assert_eq!(ledger.resident_bytes(),0);
        assert_eq!(ledger.begin(&a,0),Err(LayerError::Stale));ledger.reset();assert!(ledger.begin(&a,0).is_ok());
    }
    #[test]
    fn refused_or_stale_updates_leave_committed_identity_and_reject_late_release(){
        let mut ledger=LayerLedger::default();let first=bake(9,10,8,8);let next=bake(9,11,8,8);
        ledger.begin(&first,0).unwrap();ledger.finish(first.meta.key,true).unwrap();ledger.begin(&next,0).unwrap();
        assert_eq!(ledger.release(first.meta.key),Err(LayerError::Pending));assert_eq!(ledger.finish(first.meta.key,true),Err(LayerError::Stale));
        ledger.finish(next.meta.key,false).unwrap();assert_eq!(ledger.resolve(first.meta.key),Ok(first.meta));assert_eq!(ledger.begin(&next,0),Err(LayerError::Stale));
        assert_eq!(ledger.release(next.meta.key),Err(LayerError::Stale));assert_eq!(ledger.ready_count(),1);assert_eq!(ledger.resident_bytes(),256);
        let refused=LayerKey{id:12,revision:0};assert_eq!(ledger.release(refused),Ok(None));assert_eq!(ledger.begin(&bake(12,1,1,1),0),Err(LayerError::Stale));
        assert_eq!(decode_release(&bytes(&[RELEASE,16,9,10])),Ok(first.meta.key));
    }
    #[test]
    fn placements_require_ready_exact_revisions_and_scale_physical_tint_without_world_admission(){
        let pages=[[0;2];PAGE_SLOTS];let mut ledger=LayerLedger::default();let layer=bake(1,3,4,4);let packet=present(layer.meta.key,true);
        ledger.begin(&layer,0).unwrap();assert!(matches!(decode_present(&packet,&pages,&ledger,[16,24]),Err(LayerError::MissingLayer)));
        ledger.finish(layer.meta.key,true).unwrap();let decoded=decode_present(&packet,&pages,&ledger,[16,24]).unwrap();
        assert_eq!(decoded.frame.frame_id,19);assert_eq!(decoded.placements[0].rect,[-2.,6.,16.,12.]);
        assert_eq!(decoded.placements[0].light.unwrap().edges,[0.,3.,8.,12.]);
        assert_eq!(decoded.placements[0].light.unwrap().multiply,[0.5,1.,1.]);
        for (at,value) in [(0,0),(4,0),(8,0),(12,513),(16,1),(20,1),(24,0),(28,2),(32,2),(36,1),
            (40,f32::NAN.to_bits()),(48,0),(56,f32::INFINITY.to_bits()),(72,5f32.to_bits()),(96,0x42443345)]{
            let mut bad=packet.clone();write(&mut bad,at,value);assert!(decode_present(&bad,&pages,&ledger,[16,24]).is_err(),"bad placement field {at}");
        }
        let mut none=present(layer.meta.key,false);none[56]=1;assert!(decode_present(&none,&pages,&ledger,[16,24]).is_err());
        ledger.release(layer.meta.key).unwrap();assert!(matches!(decode_present(&packet,&pages,&ledger,[16,24]),Err(LayerError::MissingLayer)));
    }
}
