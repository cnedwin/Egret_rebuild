// SPDX-License-Identifier: Apache-2.0
//! Apple retained-layer ABI. The GPU owner remains responsible for target
//! allocation, publication and fence retirement. This ABI does not advertise
//! a game host capability by itself.
use alloc::{boxed::Box, vec::Vec};
use crate::frame::{MAX_FRAME_BYTES,MAX_DIMENSION};
use crate::frame_ffi::{adopt_layer_frame,EgretFrame2D,EgretProjectFrame2D};
use crate::project_layers::{self,LayerError,LayerKey,LayerLedger,PhysicalPlacement};
use core::{ptr,slice};

#[repr(C)]
#[derive(Clone,Copy,Default)]
pub struct EgretLayerKey2D {pub id:u32,pub revision:u32}
impl From<LayerKey> for EgretLayerKey2D{fn from(key:LayerKey)->Self{Self{id:key.id,revision:key.revision}}}
impl From<EgretLayerKey2D> for LayerKey{fn from(key:EgretLayerKey2D)->Self{Self{id:key.id,revision:key.revision}}}
#[repr(C)]
#[derive(Default)]
pub struct EgretLayerBake2D {pub key:EgretLayerKey2D,pub width:u32,pub height:u32}
#[repr(C)]
pub struct EgretLayerPlacement2D {
    key:EgretLayerKey2D,has_effect:u32,reserved:u32,rectangle:[f32;4],edges:[f32;4],multiply:[f32;3],add:[f32;3],
}
impl From<PhysicalPlacement> for EgretLayerPlacement2D {
    fn from(value:PhysicalPlacement)->Self{
        let (has_effect,edges,multiply,add)=value.light.map_or((0,[0.;4],[0.;3],[0.;3]),|light|
            (1,light.edges,light.multiply,light.add));
        Self{key:value.layer.into(),has_effect,reserved:0,rectangle:value.rect,edges,multiply,add}
    }
}
pub struct EgretLayerCache2D {ledger:LayerLedger,placements:Vec<EgretLayerPlacement2D>}
impl EgretLayerCache2D{
    pub(crate) fn validate_world_hud(&self,rows:&[project_layers::LayerPlacement],logical:[f32;2],physical:[u32;2])
        ->Result<Vec<EgretLayerPlacement2D>,LayerError>{
        Ok(project_layers::validate_placements(rows,&self.ledger,logical,physical)?.into_iter().map(EgretLayerPlacement2D::from).collect())
    }
}
fn error(value:LayerError)->i32{match value{LayerError::MissingPage|LayerError::MissingLayer=>2,
    LayerError::Stale|LayerError::Pending=>3,LayerError::Budget=>4,LayerError::Invalid=>1}}
#[no_mangle]
pub extern "C" fn egret_layers2d_create()->*mut EgretLayerCache2D{
    crate::ffi_guard(ptr::null_mut(), || {
        Box::into_raw(Box::new(EgretLayerCache2D{ledger:LayerLedger::default(),placements:Vec::new()}))
    })
}
#[no_mangle]
pub unsafe extern "C" fn egret_layers2d_destroy(cache:*mut EgretLayerCache2D){
    crate::ffi_guard((), || unsafe { if !cache.is_null(){drop(Box::from_raw(cache));} });
}
#[no_mangle]
pub unsafe extern "C" fn egret_layers2d_reset(cache:*mut EgretLayerCache2D){
    crate::ffi_guard((), || unsafe { if let Some(cache)=cache.as_mut(){cache.ledger.reset();cache.placements.clear();} });
}
#[no_mangle]
pub unsafe extern "C" fn egret_layers2d_resident_bytes(cache:*const EgretLayerCache2D)->usize{
    crate::ffi_guard(0, || unsafe { cache.as_ref().map_or(0,|c|c.ledger.resident_bytes()) })
}
#[no_mangle]
pub unsafe extern "C" fn egret_layers2d_ready_count(cache:*const EgretLayerCache2D)->usize{
    crate::ffi_guard(0, || unsafe { cache.as_ref().map_or(0,|c|c.ledger.ready_count()) })
}

#[no_mangle]
pub unsafe extern "C" fn egret_layers2d_begin_bake(cache:*mut EgretLayerCache2D,decoder:*mut EgretFrame2D,
    packet:*const u8,length:usize,texture_bytes:usize,texture_limit:usize,bake_out:*mut EgretLayerBake2D,frame_out:*mut EgretProjectFrame2D)->i32{
    crate::ffi_guard(1, || unsafe {
        let (Some(info),Some(out))=(bake_out.as_mut(),frame_out.as_mut())else{return 1;};
        *info=EgretLayerBake2D::default();*out=EgretProjectFrame2D::default();
        let (Some(cache),Some(decoder))=(cache.as_mut(),decoder.as_mut())else{return 1;};
        cache.placements.clear();decoder.invalidate_project_masks();
        if packet.is_null()||!(48..=24+MAX_FRAME_BYTES).contains(&length){return 1;}
        let bytes=slice::from_raw_parts(packet,length);
        let bake=match project_layers::decode_bake(bytes,decoder.page_sizes()){Ok(v)=>v,Err(e)=>return error(e)};
        let meta=match cache.ledger.begin_with_limit(&bake,texture_bytes,texture_limit){Ok(v)=>v,Err(e)=>return error(e)};
        let status=adopt_layer_frame(decoder,bake.frame,meta.size,out);
        if status!=0{let _=cache.ledger.finish(meta.key,false);return status;}
        *info=EgretLayerBake2D{key:meta.key.into(),width:meta.size[0],height:meta.size[1]};0
    })
}
#[no_mangle]
pub unsafe extern "C" fn egret_layers2d_finish_bake(cache:*mut EgretLayerCache2D,key:EgretLayerKey2D,accepted:u32,
    retired:*mut EgretLayerKey2D)->i32{
    crate::ffi_guard(1, || unsafe {
        let Some(retired)=retired.as_mut()else{return 1;};*retired=EgretLayerKey2D::default();
        let Some(cache)=cache.as_mut()else{return 1;};if accepted>1{return 1;}
        match cache.ledger.finish(key.into(),accepted==1){Ok(old)=>{if let Some(old)=old{*retired=old.key.into();}0},Err(e)=>error(e)}
    })
}
#[no_mangle]
pub unsafe extern "C" fn egret_layers2d_release(cache:*mut EgretLayerCache2D,packet:*const u8,length:usize,retired:*mut EgretLayerKey2D)->i32{
    crate::ffi_guard(1, || unsafe {
        let Some(out)=retired.as_mut()else{return 1;};*out=EgretLayerKey2D::default();
        let Some(cache)=cache.as_mut()else{return 1;};cache.placements.clear();
        if packet.is_null()||length!=16{return 1;}
        let key=match project_layers::decode_release(slice::from_raw_parts(packet,length)){Ok(v)=>v,Err(e)=>return error(e)};
        match cache.ledger.release(key){Ok(old)=>{if let Some(old)=old{*out=old.key.into();}0},Err(e)=>error(e)}
    })
}
#[no_mangle]
pub unsafe extern "C" fn egret_layers2d_complete_retirement(cache:*mut EgretLayerCache2D,key:EgretLayerKey2D)->i32{
    crate::ffi_guard(1, || unsafe {
        let Some(cache)=cache.as_mut()else{return 1;};match cache.ledger.complete_retirement(key.into()){Ok(_)=>0,Err(e)=>error(e)}
    })
}
#[no_mangle]
pub unsafe extern "C" fn egret_layers2d_decode_frame(cache:*mut EgretLayerCache2D,decoder:*mut EgretFrame2D,
    packet:*const u8,length:usize,width:u32,height:u32,frame_out:*mut EgretProjectFrame2D,
    placement_out:*mut *const EgretLayerPlacement2D,count_out:*mut usize)->i32{
    crate::ffi_guard(1, || unsafe {
        let (Some(out),Some(placements),Some(count))=(frame_out.as_mut(),placement_out.as_mut(),count_out.as_mut())else{return 1;};
        *out=EgretProjectFrame2D::default();*placements=ptr::null();*count=0;
        let (Some(cache),Some(decoder))=(cache.as_mut(),decoder.as_mut())else{return 1;};
        cache.placements.clear();decoder.invalidate_project_masks();
        if packet.is_null()||!(120..=24+512*72+MAX_FRAME_BYTES).contains(&length)||
            !(1..=MAX_DIMENSION).contains(&width)||!(1..=MAX_DIMENSION).contains(&height){return 1;}
        let present=match project_layers::decode_present(slice::from_raw_parts(packet,length),decoder.page_sizes(),&cache.ledger,[width,height]){
            Ok(v)=>v,Err(e)=>return error(e)};
        let status=adopt_layer_frame(decoder,present.frame,[width,height],out);if status!=0{return status;}
        cache.placements.extend(present.placements.into_iter().map(EgretLayerPlacement2D::from));
        *count=cache.placements.len();*placements=cache.placements.as_ptr();0
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::frame_ffi::{egret_frame2d_create,egret_frame2d_destroy};
    fn packet(words:&[u32])->Vec<u8>{words.iter().flat_map(|value|value.to_le_bytes()).collect()}
    #[test]
    fn apple_abi_keeps_raw_frame_decoder_and_gpu_transaction_distinct(){unsafe{
        assert_eq!(std::mem::size_of::<EgretLayerPlacement2D>(),72);
        let cache=egret_layers2d_create();let decoder=egret_frame2d_create();
        let bake=packet(&[0x314b424c,48,1,1,24,0,0x32524745,1,64,64,0,0]);
        let mut info=EgretLayerBake2D::default();let mut frame=EgretProjectFrame2D::default();let mut old=EgretLayerKey2D::default();
        assert_eq!(egret_layers2d_begin_bake(cache,decoder,bake.as_ptr(),bake.len(),64*1024*1024,64*1024*1024,&mut info,&mut frame),4);
        assert_eq!(egret_layers2d_begin_bake(cache,decoder,bake.as_ptr(),bake.len(),0,64*1024*1024,&mut info,&mut frame),0);
        assert_eq!((info.width,info.height,egret_layers2d_ready_count(cache),egret_layers2d_resident_bytes(cache)),(64,64,0,16384));
        assert_eq!(egret_layers2d_finish_bake(cache,info.key,1,&mut old),0);assert_eq!(old.id,0);
        let mut show=packet(&[0x3152464c,120,24,1,0,0,1,1,0,0]);
        for value in [0.0f32,0.,64.,64.]{show.extend(value.to_le_bytes());}
        show.extend([0;40]);show.extend(packet(&[0x32524745,9,64,64,255,0]));
        let mut placements=ptr::null();let mut count=0;
        assert_eq!(egret_layers2d_decode_frame(cache,decoder,show.as_ptr(),show.len(),32,48,&mut frame,&mut placements,&mut count),0);
        assert_eq!(count,1);assert!(!placements.is_null());assert_eq!((*placements).rectangle,[0.,0.,32.,48.]);
        let release=packet(&[0x314c524c,16,1,1]);assert_eq!(egret_layers2d_release(cache,release.as_ptr(),release.len(),&mut old),0);
        assert_eq!((old.id,old.revision,egret_layers2d_ready_count(cache),egret_layers2d_resident_bytes(cache)),(1,1,0,16384));
        assert_eq!(egret_layers2d_decode_frame(cache,decoder,show.as_ptr(),show.len(),32,48,&mut frame,&mut placements,&mut count),2);
        assert_eq!(count,0);assert!(placements.is_null());
        assert_eq!(egret_layers2d_complete_retirement(cache,old),0);assert_eq!(egret_layers2d_resident_bytes(cache),0);
        egret_layers2d_destroy(cache);egret_frame2d_destroy(decoder);
    }}
}
