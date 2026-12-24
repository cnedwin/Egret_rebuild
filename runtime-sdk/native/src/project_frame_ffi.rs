// SPDX-License-Identifier: Apache-2.0
//! Borrowed project draw commands for native backends consuming the shared packet decoder.
use alloc::vec::Vec;
use super::{EgretFrame2D, Vertex};
use crate::{frame::{self, Batch, EgretAffineClip2D, EgretDarkColor2D,EgretMaterialTint2D,EgretShaderProgram2D,EgretShaderUse2D,EgretShaderVertex2D,ProjectEffect,ShaderFrame, EFFECT_ENTER, EFFECT_EXIT}, project_target_budget};
use core::{ptr, slice};

#[derive(Default)]
pub(super) struct ProjectBuffers {
    indices: Vec<u32>,
    lights: Vec<[f32; 4]>,
    pub(super) darks:Vec<EgretDarkColor2D>,
    pub(super) material_tints:Vec<Option<EgretMaterialTint2D>>,
    pub(super) tint_modes:u32,
    commands: Vec<EgretCommand2D>,
    effects: Vec<EgretEffect2D>,
    pub(super) masks: Vec<Option<EgretEffectMask2D>>,
    pub(super) clip_sets:Vec<Vec<EgretAffineClip2D>>,
    pub(super) command_clips:Vec<u32>,
    pub(super) effect_clips:Vec<u32>,
    pub(super) shaders: Option<ProjectShaders>,
}

/// The author's shaders of an EGR9 frame: what the draws and filters of each command and effect read.
pub(super) struct ProjectShaders {
    // Keeps what `view` points to.
    _frame: ShaderFrame,
    view: EgretShaderFrame2D,
    commands: Vec<Option<EgretShaderUse2D>>,
    effects: Vec<Vec<EgretShaderUse2D>>,
}

#[repr(C)]
#[derive(Clone, Copy)]
pub struct EgretShaderFrame2D {
    time: f32,
    /// 1 where a program reads the screen: the backend then holds one more plane of the physical size.
    reads_screen: u32,
    vertices: *const EgretShaderVertex2D,
    indices: *const u32,
    vectors: *const [f32; 4],
    programs: *const EgretShaderProgram2D,
    vertex_count: usize,
    index_count: usize,
    vector_count: usize,
    program_count: usize,
}

#[repr(C)]
#[derive(Default)]
pub struct EgretCommand2D {
    kind: u32,
    page: u32,
    first: u32,
    count: u32,
    policy: u32,
    opacity: f32,
    region: [f32; 4],
    scissor: [u32; 4],
    logical_trim: [i32; 4],
    turn: i32,
}

#[repr(C)]
#[derive(Default)]
pub struct EgretEffect2D {
    scissor: [u32; 4],
    blur_radius: [i32; 2],
    spread_radius: [i32; 2],
    shift: [i32; 2],
    has_matrix: u32,
    has_glow: u32,
    inner: u32,
    knockout: u32,
    outline: u32,
    glow_rgb: u32,
    strength: f32,
    alpha: f32,
    matrix: [f32; 20],
}

#[repr(C)]
pub struct EgretEffectMask2D {
    page: u32,
    inverse: [f32; 6],
    rect: [f32; 4],
}

/// Independently negotiated EGR6 mask descriptor; no existing ABI layout changes.
#[no_mangle]
pub extern "C" fn egret_frame2d_project_mask_version() -> u32 { 1 }

#[no_mangle]
pub unsafe extern "C" fn egret_frame2d_get_effect_mask(
    decoder: *const EgretFrame2D, effect_index: usize,
) -> *const EgretEffectMask2D {
    crate::ffi_guard(ptr::null(), || unsafe {
        decoder.as_ref().and_then(|state| state.project.masks.get(effect_index))
            .and_then(Option::as_ref).map_or(ptr::null(), |mask| mask)
    })
}

/// EGR7 decoder metadata is independent of the native backend's own
/// advertised rendering capability. Existing command/effect ABI stays intact.
#[no_mangle]
pub extern "C" fn egret_frame2d_project_clip_version()->u32{1}

unsafe fn borrowed_clips(project:&ProjectBuffers,id:Option<u32>,count:&mut usize)->*const EgretAffineClip2D{
    let Some(id)=id.filter(|id|*id!=0) else{return ptr::null();};
    let Some(rects)=project.clip_sets.get(id as usize-1) else{return ptr::null();};
    *count=rects.len();
    rects.as_ptr()
}

#[no_mangle]
pub unsafe extern "C" fn egret_frame2d_get_command_clips(decoder:*const EgretFrame2D,command_index:usize,count:*mut usize)->*const EgretAffineClip2D{
    crate::ffi_guard(ptr::null(), || unsafe {
        let Some(count)=count.as_mut()else{return ptr::null();};*count=0;
        let Some(state)=decoder.as_ref()else{return ptr::null();};
        borrowed_clips(&state.project,state.project.command_clips.get(command_index).copied(),count)
    })
}

#[no_mangle]
pub unsafe extern "C" fn egret_frame2d_get_effect_clips(decoder:*const EgretFrame2D,effect_index:usize,count:*mut usize)->*const EgretAffineClip2D{
    crate::ffi_guard(ptr::null(), || unsafe {
        let Some(count)=count.as_mut()else{return ptr::null();};*count=0;
        let Some(state)=decoder.as_ref()else{return ptr::null();};
        borrowed_clips(&state.project,state.project.effect_clips.get(effect_index).copied(),count)
    })
}

/// Decoder metadata independently exposes an optional new sidecar without
/// changing EgretProjectFrame2D or EgretCommand2D binary sizes. Version 2 also
/// decodes the erasers of an effect group.
#[no_mangle]
pub extern "C" fn egret_frame2d_project_tint_version()->u32{2}
#[no_mangle]
pub unsafe extern "C" fn egret_frame2d_project_tint_modes(decoder:*const EgretFrame2D)->u32{
    crate::ffi_guard(0, || unsafe {
        decoder.as_ref().map_or(0,|state|state.project.tint_modes)
    })
}
#[no_mangle]
pub unsafe extern "C" fn egret_frame2d_get_vertex_darks(decoder:*const EgretFrame2D,count:*mut usize)->*const EgretDarkColor2D{
    crate::ffi_guard(ptr::null(), || unsafe {
        let Some(count)=count.as_mut()else{return ptr::null();};*count=0;
        let Some(state)=decoder.as_ref()else{return ptr::null();};
        let rows=&state.project.darks;*count=rows.len();buffer_ptr(rows)
    })
}
#[no_mangle]
pub unsafe extern "C" fn egret_frame2d_get_command_tint(decoder:*const EgretFrame2D,index:usize)->*const EgretMaterialTint2D{
    crate::ffi_guard(ptr::null(), || unsafe {
        decoder.as_ref().and_then(|state|state.project.material_tints.get(index)).and_then(Option::as_ref).map_or(ptr::null(),|tint|tint)
    })
}

/// EGR9 decoder metadata, apart from what a backend says that it draws.
#[no_mangle]
pub extern "C" fn egret_frame2d_project_shader_version() -> u32 { 1 }
#[no_mangle]
pub unsafe extern "C" fn egret_frame2d_get_shader_frame(decoder: *const EgretFrame2D) -> *const EgretShaderFrame2D {
    crate::ffi_guard(ptr::null(), || unsafe {
        decoder.as_ref().and_then(|state| state.project.shaders.as_ref()).map_or(ptr::null(), |shaders| &shaders.view)
    })
}
#[no_mangle]
pub unsafe extern "C" fn egret_frame2d_get_command_shader(decoder: *const EgretFrame2D, index: usize) -> *const EgretShaderUse2D {
    crate::ffi_guard(ptr::null(), || unsafe {
        decoder.as_ref().and_then(|state| state.project.shaders.as_ref()).and_then(|shaders| shaders.commands.get(index))
            .and_then(Option::as_ref).map_or(ptr::null(), |shader| shader)
    })
}
#[no_mangle]
pub unsafe extern "C" fn egret_frame2d_get_effect_shaders(decoder: *const EgretFrame2D, index: usize, count: *mut usize) -> *const EgretShaderUse2D {
    crate::ffi_guard(ptr::null(), || unsafe {
        let Some(count) = count.as_mut() else { return ptr::null(); };
        *count = 0;
        let Some(filters) = decoder.as_ref().and_then(|state| state.project.shaders.as_ref())
            .and_then(|shaders| shaders.effects.get(index)) else { return ptr::null(); };
        *count = filters.len();
        buffer_ptr(filters)
    })
}

#[repr(C)]
#[derive(Default)]
pub struct EgretProjectFrame2D {
    logical_size: [f32; 2],
    pub(crate) clear_rgba: [u8; 4],
    auxiliary_count: u32,
    vertices: *const Vertex,
    lights: *const [f32; 4],
    indices: *const u32,
    commands: *const EgretCommand2D,
    effects: *const EgretEffect2D,
    vertex_count: usize,
    index_count: usize,
    pub(crate) command_count: usize,
    effect_count: usize,
}

fn scissor(clip: [f32; 4], logical: [f32; 2], physical: [u32; 2]) -> [u32; 4] {
    let [x, bottom, width, height] = frame::scissor(clip, logical, physical).map(|v| v as u32);
    [x, physical[1] - bottom - height, width, height]
}

/// First and count are of the indices of `EgretShaderFrame2D`.
const SHADER_KIND: u32 = 4;

impl EgretCommand2D {
    fn from_batch(batch: &Batch, logical: [f32; 2], physical: [u32; 2]) -> Self {
        let first = batch.first as u32;
        if matches!(batch.policy, EFFECT_ENTER | EFFECT_EXIT) {
            let kind = if batch.policy == EFFECT_ENTER { 2 } else { 3 };
            return Self { kind, first, turn: -1, ..Self::default() };
        }
        let (logical_trim, turn) = batch.mapping.map_or(([0; 4], -1), |m| {
            ([m.logical[0], m.logical[1], m.trim[0], m.trim[1]], m.turn)
        });
        Self {
            kind: if batch.shader.is_some() { SHADER_KIND } else { u32::from(batch.indexed) }, page: batch.page as u32, first,
            count: batch.count as u32, policy: batch.policy, opacity: batch.opacity,
            region: batch.region, scissor: scissor(batch.clip, logical, physical), logical_trim, turn,
        }
    }
}

impl EgretEffect2D {
    fn from_effect(effect: &ProjectEffect, logical: [f32; 2], physical: [u32; 2]) -> Self {
        let kernel = effect.kernel(logical, physical);
        let mut descriptor = Self {
            scissor: scissor(effect.clip, logical, physical),
            blur_radius: kernel.blur, spread_radius: kernel.spread, shift: kernel.shift,
            has_matrix: u32::from(effect.matrix.is_some()), matrix: effect.matrix.unwrap_or_default(),
            ..Self::default()
        };
        if let Some(glow) = &effect.glow {
            descriptor.has_glow = 1;
            descriptor.inner = u32::from(glow.inner);
            descriptor.knockout = u32::from(glow.knockout);
            descriptor.outline = u32::from(glow.outline);
            descriptor.glow_rgb = glow.color;
            descriptor.strength = glow.strength;
            descriptor.alpha = glow.alpha;
        }
        descriptor
    }
}

fn buffer_ptr<T>(values: &[T]) -> *const T {
    if values.is_empty() { ptr::null() } else { values.as_ptr() }
}

#[no_mangle]
pub extern "C" fn egret_frame2d_premultiplied_codes() -> *const u8 {
    crate::project_color::premultiplied_codes().as_ptr()
}

#[no_mangle]
pub unsafe extern "C" fn egret_frame2d_decode_project(
    decoder: *mut EgretFrame2D, packet: *const u8, length: usize,
    width: u32, height: u32, out: *mut EgretProjectFrame2D,
) -> i32 {
    crate::ffi_guard(1, || unsafe {
        let mut state = decoder.as_mut();
        if let Some(state) = state.as_deref_mut() { state.invalidate_project_masks(); }
        let Some(output) = out.as_mut() else { return 1; };
        *output = EgretProjectFrame2D::default();
        let Some(state) = state else { return 1; };
        if packet.is_null() || !(frame::HEADER_BYTES..=frame::MAX_PACKET_BYTES).contains(&length)
            || !(1..=frame::MAX_DIMENSION).contains(&width) || !(1..=frame::MAX_DIMENSION).contains(&height) {
            return 1;
        }
        let bytes = slice::from_raw_parts(packet, length);
        decode_project(state, bytes, width, height, false, 0, output)
    })
}

#[no_mangle]
pub unsafe extern "C" fn egret_frame2d_decode_coded_project(
    decoder:*mut EgretFrame2D,packet:*const u8,length:usize,width:u32,height:u32,out:*mut EgretProjectFrame2D,
)->i32{
    crate::ffi_guard(1, || unsafe {
        let Some(out)=out.as_mut()else{return 1;};*out=EgretProjectFrame2D::default();
        let Some(state)=decoder.as_mut()else{return 1;};state.invalidate_project_masks();
        if packet.is_null()||!(48..=24+frame::MAX_FRAME_BYTES).contains(&length){return 1;}
        let Some(bytes)=crate::coded_color_frame::decode(core::slice::from_raw_parts(packet,length),255)else{return 1;};
        decode_project_profile(state,bytes,width,height,false,0,None,None,false,1,out)
    })
}

/// A world overlay shares the frame buffers and target budget with standalone
/// project rendering, but loads the existing world color instead of clearing it.
pub(crate) fn decode_project(
    state: &mut EgretFrame2D, bytes: &[u8], width: u32, height: u32,
    world_overlay: bool, shadow_size: u32, output: &mut EgretProjectFrame2D,
) -> i32 {
    decode_project_with_post(state,bytes,width,height,world_overlay,shadow_size,None,None,false,output)
}

pub(crate) fn decode_project_with_post(
    state:&mut EgretFrame2D,bytes:&[u8],width:u32,height:u32, world_overlay:bool,shadow_size:u32,
    reflection:Option<[u32;2]>, post:Option<&crate::world_post::WorldPost>, ssao:bool, output:&mut EgretProjectFrame2D,
)->i32 {
    decode_project_profile(state,bytes,width,height,world_overlay,shadow_size,reflection,post,ssao,0,output)
}
/// A coded profile owns a physical display-code HUD attachment and, for
/// Metal World3D, a readable finished world attachment distinct from the drawable.
pub(crate) fn decode_project_profile(
    state:&mut EgretFrame2D,bytes:&[u8],width:u32,height:u32,world_overlay:bool,shadow_size:u32,
    reflection:Option<[u32;2]>,post:Option<&crate::world_post::WorldPost>,ssao:bool,coded_planes:usize,output:&mut EgretProjectFrame2D,
)->i32{
    decode_project_world_budget(state,bytes,width,height,world_overlay,shadow_size,reflection,post,ssao,coded_planes,0,output)
}
pub(crate) fn decode_project_world_budget(
    state:&mut EgretFrame2D,bytes:&[u8],width:u32,height:u32,world_overlay:bool,shadow_size:u32,
    reflection:Option<[u32;2]>,post:Option<&crate::world_post::WorldPost>,ssao:bool,coded_planes:usize,readback_bytes:u64,output:&mut EgretProjectFrame2D,
)->i32{
    *output = EgretProjectFrame2D::default();
    state.invalidate_project_masks();
    if !frame::has_length(bytes)
        || !(1..=frame::MAX_DIMENSION).contains(&width)
        || !(1..=frame::MAX_DIMENSION).contains(&height)
        || &bytes[..4] == b"EGR1" || bytes[16] != if world_overlay { 0 } else { 255 } {
        return 1;
    }
    let project = &mut state.project;
    let header = match frame::prepare_lit_frame(bytes, &state.pages, &mut state.vertices,
        &mut state.batches, &mut project.indices, &mut project.lights,&mut project.darks) {
        Ok(header) => header,
        Err(error) => {project.darks.clear();return error as i32;},
    };
    if coded_planes>0&&!crate::coded_color_frame::normal_batches(&header,&state.batches){return 1;}
    publish_project(state,header,[width,height],world_overlay,shadow_size,reflection,post,ssao,coded_planes,readback_bytes,output)
}

/// Adopt one already validated retained-layer nested frame, preserving the
/// real clip/material/geometry buffers and applying the original target budget.
pub(crate) fn adopt_layer_frame(state:&mut EgretFrame2D,frame:crate::project_layers::LayerDrawFrame,
    physical:[u32;2],output:&mut EgretProjectFrame2D)->i32 {
    *output=EgretProjectFrame2D::default();state.invalidate_project_masks();
    if physical.iter().any(|n|!(1..=frame::MAX_DIMENSION).contains(n)){return 1;}
    state.vertices=frame.vertices;state.batches=frame.batches;
    state.project.indices=frame.indices;state.project.lights=frame.lights;state.project.darks=frame.darks;
    publish_project(state,frame.header,physical,false,0,None,None,false,0,0,output)
}
fn publish_project(state:&mut EgretFrame2D,header:frame::Header,physical:[u32;2],world_overlay:bool,
    shadow_size:u32,reflection:Option<[u32;2]>,post:Option<&crate::world_post::WorldPost>,ssao:bool,
    coded_planes:usize,readback_bytes:u64,output:&mut EgretProjectFrame2D)->i32 {
    let project=&mut state.project;
    let copies = usize::from(header.shaders.as_ref().is_some_and(ShaderFrame::reads_screen));
    let Some((required, _)) = project_target_budget::capacity_with_scene_readback(
        physical,physical,world_overlay, shadow_size, reflection,post,ssao,&header.effects, &state.batches,coded_planes+copies,readback_bytes,
    ) else {project.darks.clear();return 1;};
    project.commands.clear();
    project.commands.extend(state.batches.iter().map(|b| EgretCommand2D::from_batch(b, header.size, physical)));
    project.effects.clear();
    project.effects.extend(header.effects.iter().map(|e| EgretEffect2D::from_effect(e, header.size, physical)));
    project.masks.extend(header.effects.iter().map(|effect| effect.mask.map(|mask| EgretEffectMask2D {
        page: mask.page as u32, inverse: mask.inverse, rect: mask.rect,
    })));
    project.command_clips.extend(state.batches.iter().map(|batch|batch.clip_id));
    // Neutral old frames keep the old memory/loop path. Only EGR8 publishes
    // the two-color sidecar and one constant-time backend feature descriptor.
    // An effect marker holds 128 or 129, so neither blend bit reads one.
    let blends=state.batches.iter().fold(0,|all,batch|all|batch.policy)&(frame::SCREEN|frame::ERASE);
    if header.two_color||blends!=0{
        project.tint_modes=u32::from(blends&frame::SCREEN!=0)|2*u32::from(header.two_color)|4*u32::from(blends&frame::ERASE!=0);
        if header.two_color{project.material_tints.extend(state.batches.iter().map(|batch|batch.tint));}
    }
    project.effect_clips.extend(header.effects.iter().map(|effect|effect.clip_id));
    project.clip_sets=header.clip_sets;
    project.shaders = header.shaders.map(|frame| ProjectShaders {
        view: EgretShaderFrame2D { time: frame.time, reads_screen: copies as u32, vertices: buffer_ptr(&frame.vertices),
            indices: buffer_ptr(&frame.indices), vectors: buffer_ptr(&frame.vectors), programs: buffer_ptr(&frame.programs),
            vertex_count: frame.vertices.len(), index_count: frame.indices.len(), vector_count: frame.vectors.len(),
            program_count: frame.programs.len() },
        commands: state.batches.iter().map(|batch| batch.shader).collect(),
        effects: header.effects.into_iter().map(|effect| effect.shaders).collect(),
        _frame: frame,
    });
    *output = EgretProjectFrame2D {
        logical_size: header.size, clear_rgba: header.clear, auxiliary_count: required as u32,
        vertices: buffer_ptr(&state.vertices), vertex_count: state.vertices.len(),
        lights: buffer_ptr(&project.lights), indices: buffer_ptr(&project.indices), index_count: project.indices.len(),
        commands: buffer_ptr(&project.commands), command_count: project.commands.len(),
        effects: buffer_ptr(&project.effects), effect_count: project.effects.len(),
    };
    0
}

#[cfg(test)]
#[path = "project_frame_ffi_tests.rs"]
mod tests;
