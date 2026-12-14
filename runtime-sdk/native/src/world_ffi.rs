// SPDX-License-Identifier: Apache-2.0
//! Descriptor views of the Android World3D wire format for non-GLES hosts.
use alloc::{boxed::Box, collections::BTreeMap, sync::Arc, vec::Vec};
use crate::frame::MAX_DIMENSION;
use crate::project_layer_ffi::{EgretLayerCache2D,EgretLayerPlacement2D};
use crate::project_layers::LayerError;
use crate::frame_ffi::{decode_project_world_budget, decode_quads, EgretDecoded2D, EgretFrame2D, EgretProjectFrame2D};
use crate::world_frame::{Geometry, InstanceError, InstanceRows, StagedMeshes, WorldFrame, TEXTURED_LIMIT, resolve_instances};
use core::slice;
use crate::world_frame::tiled_lights::{TiledCache,Point};

#[derive(Default)]
struct GeometryReceipt {
    predecessor: Option<(u32, u32)>,
    // Only metadata crosses frame boundaries; vertex/index bytes remain GPU-owned.
    meshes: BTreeMap<u32, (usize, usize)>,
    instances: BTreeMap<u32, InstanceRows>,
    reflection: Option<crate::world_frame::reflection::ReflectionKey>,
    metal_hooks:Option<Arc<crate::world_shader::hooks::HookCatalog>>,
}

#[derive(Default)]
pub struct EgretWorld3D {
    staged: StagedMeshes<(usize, usize)>,
    confirmed: GeometryReceipt,
    pending: Option<GeometryReceipt>,
    geometries: Vec<EgretGeometry3D>,
    draws: Vec<EgretDraw3D>,
    materials: Vec<EgretMaterial3D>,
    draw_palettes: Vec<Option<usize>>,
    blend: Vec<(bool,f32)>,
    depth_write: Vec<bool>,
    material_modes: Vec<(i32, f32)>,
    lighting: Option<EgretLighting3D>,
    ibl:Option<EgretIbl3D>,
    linear_fog:Option<[f32;2]>,
    sky_cube:Option<crate::world_frame::fog_sky::SkyCubeDescriptor>,
    ibl_materials:Vec<(f32,u32)>,
    tiled_caches:[TiledCache;2],
    tiled_views:[Option<EgretTiledLights3D>;2],
    draw_fog: Vec<bool>,
    shadow: Option<EgretShadow3D>,
    advanced_shadow:Option<EgretAdvancedShadow3D>,
    advanced_shadow_tiles:Vec<EgretAdvancedShadowTile3D>,
    advanced_shadow_masks:Vec<u8>,
    uv_transforms:Vec<Option<[f32;6]>>,
    billboard_rows:Vec<Option<EgretBillboard3D>>,
    billboard_bases:[Option<[f32;9]>;2],
    water:Option<crate::world_frame::water::WaterDescriptor3D>,
    water_rows:BTreeMap<usize,crate::world_frame::water::WaterDraw3D>,
    thin_transmission:Option<crate::world_frame::thin_transmission::ThinTransmissionDescriptor3D>,
    thin_rows:BTreeMap<usize,crate::world_frame::thin_transmission::ThinTransmissionDraw3D>,
    draw_shadow: Vec<u8>,
    surface_maps: Vec<Option<EgretSurfaceMaps3D>>,
    reflection: Option<EgretReflection3D>,
    reflection_draws: Vec<u32>,
    reflection_receivers: Vec<EgretReflectionReceiver3D>,
    post: Option<crate::world_post::WorldPost>,
    depth_post: Option<crate::world_depth_post::DepthPostDescriptor>,
    metal_hooks:Option<Arc<crate::world_shader::hooks::HookCatalog>>,
    metal_draws:Vec<Option<EgretMetalHookDraw3D>>,
    metal_post:Option<crate::world_depth_post::WorldDepthPost>,
    sampler_codes: Vec<[u32;5]>,
    project_hud: Option<EgretProjectFrame2D>,
    layered_hud:Vec<EgretLayerPlacement2D>,
    palettes: Vec<Vec<[f32; 16]>>,
    // Keep descriptor lanes alive until the next decode, even on finish(0).
    // Accepted lanes move into confirmed without copying their backing arrays.
    decoded_instances: BTreeMap<u32, InstanceRows>,
    instance_views: Vec<Option<EgretInstance3D>>,
    instance_row_limit:u32,
}

#[repr(C)]
pub struct EgretGeometry3D {
    id: u32,
    stride: u32,
    vertices: *const u8,
    indices: *const u8,
    vertex_bytes: usize,
    index_bytes: usize,
}

impl From<&Geometry<'_>> for EgretGeometry3D {
    fn from(g: &Geometry<'_>) -> Self {
        Self { id: g.id, stride: g.stride as u32, vertices: g.vertices.as_ptr(),
            indices: g.indices.as_ptr(), vertex_bytes: g.vertices.len(), index_bytes: g.indices.len() }
    }
}

#[repr(C)]
pub struct EgretMaterial3D {
    vertex_colors: u32,
    normal_page: u32,
    metal_rough_page: u32,
    normal_scale: [f32; 2],
    emissive: [f32; 3],
}

/// Fixed-width direct lighting descriptor. No pointer into a packet is exposed.
#[repr(C)]
pub struct EgretLighting3D {
    fog_density: f32,
    fog_color: [f32; 3],
    fill_direction: [f32; 3],
    fill_color: [f32; 3],
    point_count: u32,
    points: [[f32; 7]; 8],
}

/// Fixed ABI descriptor for the current owned IBL scene. Faces are page slots in +X/-X/+Y/-Y/+Z/-Z order.
#[repr(C)]
pub struct EgretIbl3D{
    cube_id:u32,cube_version:u32,edge:u32,flags:u32,scene_intensity:f32,faces:[u32;6],
}

/// The direct shadow tile is independent of the existing lighting descriptor.
#[repr(C)]
pub struct EgretShadow3D {
    map_size: u32,
    matrix: [f32; 16],
    bias: f32,
    normal_bias: f32,
    radius: f32,
}

/// Independent SHD2 receiver selection; tiles and draw masks are borrowed separately.
#[repr(C)]
pub struct EgretAdvancedShadow3D {
    kind:u32,atlas_size:u32,tile_count:u32,main_point_index:u32,mirror_point_index:u32,
    camera_near:f32,cascade_splits:[f32;4],view_depth_plane:[f32;4],blend:f32,
}

#[repr(C)]
pub struct EgretAdvancedShadowTile3D {
    matrix:[f32;16],bias:f32,normal_bias:f32,radius_pixels:f32,
}

/// Independent scalar state of a camera-facing surface.
#[repr(C)]
pub struct EgretBillboard3D { rotation:f32,flags:u32 }

/// Current physical-view point table and camera-specific direct selection.
#[repr(C)]
pub struct EgretTiledLights3D {
    tiles_x:u32,tiles_y:u32,tile_size:u32,tiled_count:u32,direct_count:u32,
    direct:[[f32;7];8],texels:*const f32,float_count:usize,revision:u64,
}
fn tiled_view(cache:&mut TiledCache,direct:&[Point],extra:&[Point],projection:&[f32;16],size:[u32;2])->EgretTiledLights3D {
    cache.prepare(extra,projection,size,true);
    let mut rows=[[0.;7];8];rows[..direct.len()].copy_from_slice(direct);
    let [tiles_x,tiles_y,tile_size,tiled_count]=cache.table.grid;
    EgretTiledLights3D{tiles_x,tiles_y,tile_size,tiled_count,direct_count:direct.len()as u32,direct:rows,
        texels:if cache.table.data.is_empty(){core::ptr::null()}else{cache.table.data.as_ptr()},float_count:cache.table.data.len(),revision:cache.revision}
}

/// Independent draw-local texture slots; the original material ABI stays unchanged.
#[repr(C)]
pub struct EgretSurfaceMaps3D {
    emissive_page: u32,
    occlusion_page: u32,
    occlusion_strength: f32,
}

/// Independent target-owned reflection descriptor. Actual GPU content is host-owned.
#[repr(C)]
pub struct EgretReflection3D {
    target_id:u32, target_version:u32, width:u32, height:u32, content_frame:u32,
    update:u32, shadows:u32, main_count:u32, view_projection:[f32;16], eye:[f32;3],
    mirror_count:u32, receiver_count:u32,
}
#[repr(C)]
pub struct EgretReflectionReceiver3D {draw_index:u32,strength:f32,distortion:f32}

#[repr(C)]
pub struct EgretDraw3D {
    geometry: u32,
    page: u32,
    double_sided: u32,
    world: [f32; 16],
    albedo: [f32; 3],
    roughness: f32,
    metallic: f32,
}

#[repr(C)]
pub struct EgretInstance3D {
    group_id: u32,
    count: u32,
    matrix_start: u32,
    matrix_count: u32,
    color_start: u32,
    color_count: u32,
    matrices: *const f32,
    colors: *const f32,
}

#[repr(C)]
#[derive(Default)]
pub struct EgretDecoded3D {
    clear_rgba: [u8; 4],
    view_projection: [f32; 16],
    eye: [f32; 3],
    to_sun: [f32; 3],
    sun: [f32; 3],
    sky: [f32; 3],
    ground: [f32; 3],
    ambient: [f32; 3],
    geometries: *const EgretGeometry3D,
    draws: *const EgretDraw3D,
    geometry_count: usize,
    draw_count: usize,
    hud: EgretDecoded2D,
}

#[no_mangle]
pub extern "C" fn egret_world3d_instancing_version() -> u32 { 1 }

#[no_mangle]
pub extern "C" fn egret_world3d_mixed_materials_version() -> u32 { 1 }

#[no_mangle]
pub extern "C" fn egret_world3d_composable_version() -> u32 { 20 }

/// Independent actual Metal source profile. This does not admit GLSL in a Metal decoder.
#[no_mangle]pub extern "C" fn egret_world3d_metal_hooks_version()->u32{1}
#[no_mangle]pub extern "C" fn egret_world3d_metal_post_version()->u32{1}
#[repr(C)]pub struct EgretMetalHookDraw3D {program:u32,variant:u32,uniforms:[f32;16]}
#[no_mangle]pub unsafe extern "C" fn egret_world3d_get_metal_hook_count(w:*const EgretWorld3D)->usize{
    crate::ffi_guard(0, || unsafe {
        w.as_ref().and_then(|s|s.metal_hooks.as_ref()).map_or(0,|c|c.programs.len())
    })
}
#[no_mangle]pub unsafe extern "C" fn egret_world3d_get_metal_hook_source(w:*const EgretWorld3D,id:u32,stage:u32,length:*mut usize,variants:*mut u32)->*const u8{
    crate::ffi_guard(core::ptr::null(), || unsafe {
        let(Some(length),Some(variants))=(length.as_mut(),variants.as_mut())else{return core::ptr::null();};*length=0;*variants=0;
        let Some(p)=w.as_ref().and_then(|s|s.metal_hooks.as_ref()).and_then(|c|c.program(id))else{return core::ptr::null();};
        let source=match stage{0=>&p.fragment,1=>&p.normal,2=>&p.vertex,_=>return core::ptr::null()};
        *variants=p.variants;*length=source.len();if source.is_empty(){core::ptr::null()}else{source.as_ptr()}
    })
}
#[no_mangle]pub unsafe extern "C" fn egret_world3d_get_metal_hook_draw(w:*const EgretWorld3D,draw:usize)->*const EgretMetalHookDraw3D{
    crate::ffi_guard(core::ptr::null(), || unsafe {
        w.as_ref().and_then(|s|s.metal_draws.get(draw)).and_then(Option::as_ref).map_or(core::ptr::null(),|row|row)
    })
}
#[no_mangle]pub unsafe extern "C" fn egret_world3d_get_metal_post_source(w:*const EgretWorld3D,length:*mut usize)->*const u8{
    crate::ffi_guard(core::ptr::null(), || unsafe {
        let Some(length)=length.as_mut()else{return core::ptr::null();};*length=0;
        let Some(source)=w.as_ref().and_then(|s|s.metal_post.as_ref()).and_then(|p|p.source.as_ref())else{return core::ptr::null();};
        *length=source.len();source.as_ptr()
    })
}
#[no_mangle]pub unsafe extern "C" fn egret_world3d_get_metal_post_uniforms(w:*const EgretWorld3D)->*const f32{
    crate::ffi_guard(core::ptr::null(), || unsafe {
        w.as_ref().and_then(|s|s.metal_post.as_ref()).map_or(core::ptr::null(),|p|p.uniforms.as_ptr())
    })
}


#[no_mangle]
pub extern "C" fn egret_world3d_create() -> *mut EgretWorld3D {
    crate::ffi_guard(core::ptr::null_mut(), || Box::into_raw(Box::default()))
}

#[no_mangle]
pub unsafe extern "C" fn egret_world3d_destroy(world: *mut EgretWorld3D) {
    crate::ffi_guard((), || unsafe {
        if !world.is_null() {
            drop(Box::from_raw(world));
        }
    });
}

#[no_mangle]
pub unsafe extern "C" fn egret_world3d_decode(
    world: *mut EgretWorld3D, pages: *mut EgretFrame2D, packet: *const u8, length: usize,
    width: u32, height: u32, out: *mut EgretDecoded3D,
) -> i32 {
    crate::ffi_guard(1, || unsafe {
        decode(world, pages, packet, length, width, height, out, Profile::Rigid,core::ptr::null(),false,false)
    })
}

#[no_mangle]
pub unsafe extern "C" fn egret_world3d_decode_portable(
    world: *mut EgretWorld3D, pages: *mut EgretFrame2D, packet: *const u8, length: usize,
    width: u32, height: u32, out: *mut EgretDecoded3D,
) -> i32 {
    crate::ffi_guard(1, || unsafe {
        decode(world, pages, packet, length, width, height, out, Profile::Full,core::ptr::null(),false,false)
    })
}

#[derive(Clone, Copy, PartialEq)]
enum Profile { Rigid, Full, Resident, MixedResident, ComposableResident }
impl Profile {
    fn resident(self) -> bool { matches!(self,Self::Resident|Self::MixedResident|Self::ComposableResident) }
}

#[no_mangle]
pub unsafe extern "C" fn egret_world3d_decode_resident(
    world: *mut EgretWorld3D, pages: *mut EgretFrame2D, packet: *const u8, length: usize,
    width: u32, height: u32, out: *mut EgretDecoded3D,
) -> i32 {
    crate::ffi_guard(1, || unsafe {
        decode(world, pages, packet, length, width, height, out, Profile::Resident,core::ptr::null(),false,false)
    })
}

/// The mixed profile preserves the old resident layout and opts in to E3DA only here.
#[no_mangle]
pub unsafe extern "C" fn egret_world3d_decode_mixed_resident(
    world: *mut EgretWorld3D, pages: *mut EgretFrame2D, packet: *const u8, length: usize,
    width: u32, height: u32, out: *mut EgretDecoded3D,
) -> i32 {
    crate::ffi_guard(1, || unsafe {
        decode(world, pages, packet, length, width, height, out, Profile::MixedResident,core::ptr::null(),false,false)
    })
}

/// Opt into the composable E3DB resident frame; existing entries stay unchanged.
#[no_mangle]
pub unsafe extern "C" fn egret_world3d_decode_composable_resident(
    world: *mut EgretWorld3D, pages: *mut EgretFrame2D, packet: *const u8, length: usize,
    width: u32, height: u32, out: *mut EgretDecoded3D,
) -> i32 {
    crate::ffi_guard(1, || unsafe {
        decode(world, pages, packet, length, width, height, out, Profile::ComposableResident,core::ptr::null(),false,false)
    })
}

/// Separate encoded UI output profile; existing composable/layered entries
/// cannot reinterpret a coded HUD as normal linear-PMA rendering.
#[no_mangle]
pub unsafe extern "C" fn egret_world3d_decode_composable_coded_resident(
    world:*mut EgretWorld3D,pages:*mut EgretFrame2D,packet:*const u8,length:usize,width:u32,height:u32,out:*mut EgretDecoded3D
)->i32{
    crate::ffi_guard(1, || unsafe {
        decode(world,pages,packet,length,width,height,out,Profile::ComposableResident,core::ptr::null(),true,false)
    })
}
/// Metal host opts into explicitly authored material/post sources as well as
/// the current independent layer/coded profiles. Existing entry points refuse MSL.
#[no_mangle]
pub unsafe extern "C" fn egret_world3d_decode_composable_metal_resident(
    world:*mut EgretWorld3D,pages:*mut EgretFrame2D,cache:*const EgretLayerCache2D,packet:*const u8,length:usize,width:u32,height:u32,out:*mut EgretDecoded3D
)->i32{
    crate::ffi_guard(1, || unsafe {
        decode(world,pages,packet,length,width,height,out,Profile::ComposableResident,cache,true,true)
    })
}
/// Independently negotiated cached World3D HUD. The same live layer cache
/// that executed LBK1/LRL1 validates its exact retained target identities.
#[no_mangle]
pub unsafe extern "C" fn egret_world3d_decode_composable_layered_resident(
    world:*mut EgretWorld3D,pages:*mut EgretFrame2D,cache:*const EgretLayerCache2D,packet:*const u8,length:usize,
    width:u32,height:u32,out:*mut EgretDecoded3D
)->i32{
    crate::ffi_guard(1, || unsafe {
        decode(world,pages,packet,length,width,height,out,Profile::ComposableResident,cache,false,false)
    })
}
#[no_mangle]
pub unsafe extern "C" fn egret_world3d_get_layered_hud(world:*const EgretWorld3D,count:*mut usize)->*const EgretLayerPlacement2D{
    crate::ffi_guard(core::ptr::null(), || unsafe {
        let Some(count)=count.as_mut()else{return core::ptr::null();};*count=0;
        let Some(world)=world.as_ref()else{return core::ptr::null();};
        if world.layered_hud.is_empty(){return core::ptr::null();}
        *count=world.layered_hud.len();world.layered_hud.as_ptr()
    })
}

/// Decode an independently bounded upload. Segmented meshes expose zero descriptors
/// until a whole mesh completes; its assembly survives until the next call.
/// Metal must copy the spans into its unconfirmed buffer set before returning.
#[no_mangle]
pub unsafe extern "C" fn egret_world3d_stage_batch(
    world: *mut EgretWorld3D, packet: *const u8, length: usize,
    geometries: *mut *const EgretGeometry3D, count: *mut usize,
) -> i32 {
    crate::ffi_guard(1, || unsafe {
        if let Some(out) = geometries.as_mut() { *out = core::ptr::null(); }
        if let Some(count) = count.as_mut() { *count = 0; }
        let Some(state) = world.as_mut() else { return 1; };
        state.pending = None;
        state.geometries.clear();
        if packet.is_null() || !(24..=TEXTURED_LIMIT).contains(&length)
            || geometries.is_null() || count.is_null() {
            state.staged = StagedMeshes::default();
            return 1;
        }
        let result = state.staged.stage(slice::from_raw_parts(packet, length), |geometry| {
            state.geometries.push(EgretGeometry3D::from(geometry));
            Some((geometry.vertices.len() + geometry.indices.len(), geometry.required_joints))
        }, |_| {});
        if result.is_err() { state.geometries.clear(); return 1; }
        *geometries = state.geometries.as_ptr();
        *count = state.geometries.len();
        0
    })
}

/// Read-only budget hint for a failed composable Metal draw. Admission, page
/// ownership and geometry checks are all repeated on the same captured frame.
/// Returns 1 only for a strictly smaller drawable, leaving all other failures intact.
#[no_mangle]
pub unsafe extern "C" fn egret_world3d_fit_metal_target(
    packet: *const u8, length: usize, width: u32, height: u32, extent: *mut u32,
) -> i32 {
    crate::ffi_guard(0, || unsafe {
        if packet.is_null() || extent.is_null() || !(160..=TEXTURED_LIMIT).contains(&length) { return 0; }
        let bytes = slice::from_raw_parts(packet, length);
        if !bytes.starts_with(b"E3DB") { return 0; }
        let Some(frame) = WorldFrame::parse(bytes) else { return 0; };
        if frame.scene_scale.is_some() || frame.layer_placements.is_some() { return 0; }
        let requested = [width, height];
        let Some((size, _)) = crate::project_target_budget::fit_target(requested, |size| {
            let readback = frame.scene_readback_bytes(size, frame.post.is_some())?;
            crate::project_target_budget::capacity_with_scene_readback(
                size, size, true, frame.shadow_target_size(), frame.reflection.as_ref().map(|p| p.key.size),
                frame.post.as_ref(), frame.depth_post.as_ref().is_some_and(|p| p.ssao_active()),
                &[], &[], if frame.coded_hud { 2 } else { 0 }, readback,
            )
        }) else { return 0; };
        if size == requested { return 0; }
        core::ptr::copy_nonoverlapping(size.as_ptr(), extent, 2);
        1
    })
}

/// SMP1 minimum LOD support independent of the composable frame revision.
#[no_mangle]
pub extern "C" fn egret_world3d_adaptive_sampler_version()->u32{1}
#[no_mangle]
pub extern "C" fn egret_world3d_segmented_geometry_version()->u32{1}
#[no_mangle]
pub unsafe extern "C" fn egret_world3d_staged_geometry_bytes(world:*const EgretWorld3D)->usize{
    crate::ffi_guard(0, || unsafe { world.as_ref().map_or(0,|s|s.staged.staged_payload_bytes()) })
}
#[no_mangle]
pub unsafe extern "C" fn egret_world3d_geometry_assembly_peak(world:*const EgretWorld3D)->usize{
    crate::ffi_guard(0, || unsafe { world.as_ref().map_or(0,|s|s.staged.assembly_peak_bytes()) })
}

#[no_mangle]
pub unsafe extern "C" fn egret_world3d_discard_batches(world: *mut EgretWorld3D) {
    crate::ffi_guard((), || unsafe {
        if let Some(state) = world.as_mut() {
            state.staged = StagedMeshes::default();
            state.geometries.clear();
        }
    });
}

#[no_mangle]
pub unsafe extern "C" fn egret_world3d_get_material(
    world: *const EgretWorld3D, draw_index: usize,
) -> *const EgretMaterial3D {
    crate::ffi_guard(core::ptr::null(), || unsafe {
        world.as_ref().and_then(|state| state.materials.get(draw_index))
            .map_or(core::ptr::null(), |material| material)
    })
}

/// Query blend state without changing the existing C draw/material descriptors.
#[no_mangle]
pub unsafe extern "C" fn egret_world3d_get_blend(
    world:*const EgretWorld3D, draw_index:usize, opacity:*mut f32,
) -> i32 {
    crate::ffi_guard(-1, || unsafe {
        let Some(out)=opacity.as_mut() else { return -1; };
        *out=1.;
        let Some(&(transparent,value))=world.as_ref().and_then(|state|state.blend.get(draw_index)) else { return -1; };
        *out=value;
        i32::from(transparent)
    })
}

/// Independent depth-write state for the last successfully decoded draw.
#[no_mangle]
pub unsafe extern "C" fn egret_world3d_get_depth_write(world:*const EgretWorld3D, draw_index:usize)->i32 {
    crate::ffi_guard(-1, || unsafe {
        world.as_ref().and_then(|state|state.depth_write.get(draw_index)).map_or(-1,|&write|i32::from(write))
    })
}

/// Query the additional material modes without changing any existing ABI layout.
/// Returns bits 0: cutout, 1: unlit, 2: additive; -1 for an absent draw.
#[no_mangle]
pub unsafe extern "C" fn egret_world3d_get_material_modes(
    world: *const EgretWorld3D, draw_index: usize, alpha_cutoff: *mut f32,
) -> i32 {
    crate::ffi_guard(-1, || unsafe {
        let Some(out) = alpha_cutoff.as_mut() else { return -1; };
        *out = 0.;
        let Some(&(flags, cutoff)) = world.as_ref().and_then(|state| state.material_modes.get(draw_index)) else {
            return -1;
        };
        *out = cutoff;
        flags
    })
}

/// E3DB advanced overlays borrow the transparent project descriptors instead of
/// filling the legacy EGR2 HUD. The pointer is valid until the next decode.
#[no_mangle]
pub unsafe extern "C" fn egret_world3d_get_project_hud(world: *const EgretWorld3D) -> *const EgretProjectFrame2D {
    crate::ffi_guard(core::ptr::null(), || unsafe {
        world.as_ref().and_then(|state| state.project_hud.as_ref()).map_or(core::ptr::null(), |hud| hud)
    })
}

/// Optional direct lighting for the last successfully decoded E3DB frame.
#[no_mangle]
pub unsafe extern "C" fn egret_world3d_get_lighting(world: *const EgretWorld3D) -> *const EgretLighting3D {
    crate::ffi_guard(core::ptr::null(), || unsafe {
        world.as_ref().and_then(|state| state.lighting.as_ref()).map_or(core::ptr::null(), |lighting| lighting)
    })
}

/// Borrow a main (0) or reflected (1) physical tile table for the last decoded frame.
#[no_mangle]
pub unsafe extern "C" fn egret_world3d_get_tiled_lights(world:*const EgretWorld3D,mirror:u32)->*const EgretTiledLights3D {
    crate::ffi_guard(core::ptr::null(), || unsafe {
        world.as_ref().and_then(|state|state.tiled_views.get(mirror as usize)).and_then(Option::as_ref).map_or(core::ptr::null(),|v|v)
    })
}

/// Borrow the current directional shadow tile, or null when absent.
#[no_mangle]
pub unsafe extern "C" fn egret_world3d_get_shadow(world: *const EgretWorld3D) -> *const EgretShadow3D {
    crate::ffi_guard(core::ptr::null(), || unsafe {
        world.as_ref().and_then(|state| state.shadow.as_ref()).map_or(core::ptr::null(), |shadow| shadow)
    })
}

/// Borrow the current SHD2 header, NULL on absence or refusal.
#[no_mangle]
pub unsafe extern "C" fn egret_world3d_get_advanced_shadow(world:*const EgretWorld3D)->*const EgretAdvancedShadow3D {
    crate::ffi_guard(core::ptr::null(), || unsafe {
        world.as_ref().and_then(|state|state.advanced_shadow.as_ref()).map_or(core::ptr::null(),|atlas|atlas)
    })
}

/// Borrow one canonical tile (0..tile_count).
#[no_mangle]
pub unsafe extern "C" fn egret_world3d_get_advanced_shadow_tile(world:*const EgretWorld3D,slot:usize)->*const EgretAdvancedShadowTile3D {
    crate::ffi_guard(core::ptr::null(), || unsafe {
        world.as_ref().and_then(|state|state.advanced_shadow_tiles.get(slot)).map_or(core::ptr::null(),|tile|tile)
    })
}

/// Returns the current caster mask (0..15), or -1 if SHD2/draw is absent.
#[no_mangle]
pub unsafe extern "C" fn egret_world3d_get_advanced_shadow_mask(world:*const EgretWorld3D,draw:usize)->i32 {
    crate::ffi_guard(-1, || unsafe {
        world.as_ref().and_then(|state|state.advanced_shadow_masks.get(draw)).map_or(-1,|&mask|i32::from(mask))
    })
}

/// Borrow a six-float affine in row order (ax,bx,tx,ay,by,ty), NULL for identity.
#[no_mangle]
pub unsafe extern "C" fn egret_world3d_get_uv_transform(world:*const EgretWorld3D,draw:usize)->*const f32 {
    crate::ffi_guard(core::ptr::null(), || unsafe {
        world.as_ref().and_then(|state|state.uv_transforms.get(draw)).and_then(Option::as_ref).map_or(core::ptr::null(),|affine|affine.as_ptr())
    })
}

/// Borrow immutable current water scene and exact draw rows. Absent after refusal/retirement.
#[no_mangle]
pub unsafe extern "C" fn egret_world3d_get_water(world:*const EgretWorld3D)->*const crate::world_frame::water::WaterDescriptor3D{
    crate::ffi_guard(core::ptr::null(), || unsafe {
        world.as_ref().and_then(|state|state.water.as_ref()).map_or(core::ptr::null(),|item|item)
    })
}
#[no_mangle]
pub unsafe extern "C" fn egret_world3d_get_water_draw(world:*const EgretWorld3D,draw:usize)->*const crate::world_frame::water::WaterDraw3D{
    crate::ffi_guard(core::ptr::null(), || unsafe {
        world.as_ref().and_then(|state|state.water_rows.get(&draw)).map_or(core::ptr::null(),|item|item)
    })
}

/// Borrow a camera-facing draw descriptor, NULL for ordinary draws.
#[no_mangle]
pub unsafe extern "C" fn egret_world3d_get_billboard(world:*const EgretWorld3D,draw:usize)->*const EgretBillboard3D {
    crate::ffi_guard(core::ptr::null(), || unsafe {
        world.as_ref().and_then(|state|state.billboard_rows.get(draw)).and_then(Option::as_ref).map_or(core::ptr::null(),|row|row)
    })
}

/// Borrow the actual main (0) or mirror (1) right/up/back axes.
#[no_mangle]
pub unsafe extern "C" fn egret_world3d_get_billboard_basis(world:*const EgretWorld3D,mirror:u32)->*const f32 {
    crate::ffi_guard(core::ptr::null(), || unsafe {
        world.as_ref().and_then(|state|state.billboard_bases.get(mirror as usize)).and_then(Option::as_ref).map_or(core::ptr::null(),|basis|basis.as_ptr())
    })
}

/// Cast (1), receive (2), and shadow-only (8) policies; -1 for absent draw.
#[no_mangle]
pub unsafe extern "C" fn egret_world3d_get_draw_shadow(world: *const EgretWorld3D, draw_index: usize) -> i32 {
    crate::ffi_guard(-1, || unsafe {
        world.as_ref().and_then(|state| state.draw_shadow.get(draw_index)).map_or(-1, |&policy| i32::from(policy))
    })
}

/// Optional color/data map views for one draw. Invalidated together with all decoded views.
#[no_mangle]
pub unsafe extern "C" fn egret_world3d_get_depth_post(world:*const EgretWorld3D)->*const crate::world_depth_post::DepthPostDescriptor{
    crate::ffi_guard(core::ptr::null(), || unsafe {
        world.as_ref().and_then(|state|state.depth_post.as_ref()).map_or(core::ptr::null(),|value|value)
    })
}
#[no_mangle]
pub unsafe extern "C" fn egret_world3d_get_post(world:*const EgretWorld3D)->*const crate::world_post::WorldPost{
    crate::ffi_guard(core::ptr::null(), || unsafe {
        world.as_ref().and_then(|value|value.post.as_ref()).map_or(core::ptr::null(),|value|value)
    })
}
#[no_mangle]
pub unsafe extern "C" fn egret_world3d_get_surface_maps(world:*const EgretWorld3D,draw_index:usize)->*const EgretSurfaceMaps3D {
    crate::ffi_guard(core::ptr::null(), || unsafe {
        world.as_ref().and_then(|state|state.surface_maps.get(draw_index)).and_then(Option::as_ref).map_or(core::ptr::null(),|maps|maps)
    })
}

/// Five packed per-use sampler descriptors, borrowed until the next decode.
#[no_mangle]
pub unsafe extern "C" fn egret_world3d_get_samplers(world:*const EgretWorld3D,draw_index:usize)->*const u32 {
    crate::ffi_guard(core::ptr::null(), || unsafe {
        world.as_ref().and_then(|state|state.sampler_codes.get(draw_index)).map_or(core::ptr::null(),|row|row.as_ptr())
    })
}

/// Return 1 when this draw participates in the current frame's fog, or 0 when
/// it opts out (including frames without LIT1). An absent draw returns -1.
#[no_mangle]
pub unsafe extern "C" fn egret_world3d_get_reflection(world:*const EgretWorld3D)->*const EgretReflection3D {
    crate::ffi_guard(core::ptr::null(), || unsafe {
        world.as_ref().and_then(|s|s.reflection.as_ref()).map_or(core::ptr::null(),|v|v)
    })
}
#[no_mangle]
pub unsafe extern "C" fn egret_world3d_get_reflection_draw(world:*const EgretWorld3D,ordinal:usize)->u32 {
    crate::ffi_guard(u32::MAX, || unsafe {
        world.as_ref().and_then(|s|s.reflection_draws.get(ordinal)).copied().unwrap_or(u32::MAX)
    })
}
#[no_mangle]
pub unsafe extern "C" fn egret_world3d_get_reflection_receiver(world:*const EgretWorld3D,ordinal:usize)->*const EgretReflectionReceiver3D {
    crate::ffi_guard(core::ptr::null(), || unsafe {
        world.as_ref().and_then(|s|s.reflection_receivers.get(ordinal)).map_or(core::ptr::null(),|v|v)
    })
}

#[no_mangle]
pub unsafe extern "C" fn egret_world3d_get_draw_fog(world: *const EgretWorld3D, draw_index: usize) -> i32 {
    crate::ffi_guard(-1, || unsafe {
        world.as_ref().and_then(|state| state.draw_fog.get(draw_index)).map_or(-1, |&fog| i32::from(fog))
    })
}

/// Current successfully decoded group-row admission; zero after reset or refusal.
#[no_mangle]
pub unsafe extern "C" fn egret_world3d_instance_row_limit(world:*const EgretWorld3D)->u32{
    crate::ffi_guard(0, || unsafe { world.as_ref().map_or(0,|state|state.instance_row_limit) })
}

/// Borrowed descriptor valid until the next world decode, reset or destruction.
#[no_mangle]
pub unsafe extern "C" fn egret_world3d_get_ibl(world:*const EgretWorld3D)->*const EgretIbl3D{
    crate::ffi_guard(core::ptr::null(), || unsafe {
        world.as_ref().and_then(|state|state.ibl.as_ref()).map_or(core::ptr::null(),|p|p)
    })
}
/// Copy the current draw's IBL material intensity and reflection declaration.
#[no_mangle]
pub unsafe extern "C" fn egret_world3d_get_ibl_material(world:*const EgretWorld3D,draw:usize,intensity:*mut f32,flags:*mut u32)->i32{
    crate::ffi_guard(1, || unsafe {
        if let Some(p)=intensity.as_mut(){*p=0.;}if let Some(p)=flags.as_mut(){*p=0;}
        let (Some(intensity),Some(flags))=(intensity.as_mut(),flags.as_mut())else{return 1;};
        let Some((value,bits))=world.as_ref().and_then(|state|state.ibl_materials.get(draw)).copied()else{return 1;};
        *intensity=value;*flags=bits;0
    })
}

#[no_mangle]
pub unsafe extern "C" fn egret_world3d_get_instances(
    world: *const EgretWorld3D, draw_index: usize,
) -> *const EgretInstance3D {
    crate::ffi_guard(core::ptr::null(), || unsafe {
        world.as_ref().and_then(|state|state.instance_views.get(draw_index))
            .and_then(Option::as_ref).map_or(core::ptr::null(), |view|view)
    })
}

#[no_mangle]
pub unsafe extern "C" fn egret_world3d_finish_resident(world: *mut EgretWorld3D, accepted: u32) {
    crate::ffi_guard((), || unsafe {
        if let Some(state) = world.as_mut() {
            if let Some(mut candidate) = state.pending.take() {
                if accepted == 1 {
                    candidate.instances=core::mem::take(&mut state.decoded_instances);
                    state.confirmed = candidate;
                } else if candidate.reflection!=state.confirmed.reflection || state.reflection.as_ref().is_some_and(|p|p.update!=0) {
                    // A rejected write may have overwritten or retired the prior target.
                    state.confirmed.reflection=None;
                }
            }
        }
    });
}

#[no_mangle]
pub unsafe extern "C" fn egret_world3d_reset_resident(world: *mut EgretWorld3D) {
    crate::ffi_guard((), || unsafe {
        if let Some(state) = world.as_mut() {
            state.pending = None;
            state.instance_views.clear();
            state.instance_row_limit=0;
            state.decoded_instances.clear();
            state.confirmed = GeometryReceipt::default();
            state.blend.clear();
            state.depth_write.clear();
            state.material_modes.clear();
            state.lighting = None;
            state.ibl=None;state.ibl_materials.clear();
            state.tiled_views=[None,None];
            state.tiled_caches=Default::default();
            state.draw_fog.clear();
            state.shadow = None;
            state.advanced_shadow=None;state.advanced_shadow_tiles.clear();state.advanced_shadow_masks.clear();
            state.uv_transforms.clear();state.billboard_rows.clear();state.billboard_bases=[None,None];state.linear_fog=None;state.sky_cube=None;state.water=None;state.water_rows.clear();state.thin_transmission=None;state.thin_rows.clear();
            state.draw_shadow.clear();
            state.surface_maps.clear();
            state.reflection=None;
            state.reflection_draws.clear();
            state.reflection_receivers.clear();
            state.post=None;
            state.depth_post=None;state.metal_hooks=None;state.metal_draws.clear();state.metal_post=None;
            state.sampler_codes.clear();
            state.project_hud = None;state.layered_hud.clear();
            state.staged = StagedMeshes::default();
            state.geometries.clear();
        }
    });
}

#[no_mangle]
pub unsafe extern "C" fn egret_world3d_get_palette(
    world: *const EgretWorld3D, draw_index: usize, count: *mut usize,
) -> *const f32 {
    crate::ffi_guard(core::ptr::null(), || unsafe {
        let Some(count) = count.as_mut() else { return core::ptr::null(); };
        *count = 0;
        let Some(state) = world.as_ref() else { return core::ptr::null(); };
        let Some(Some(index)) = state.draw_palettes.get(draw_index) else { return core::ptr::null(); };
        let palette = &state.palettes[*index];
        *count = palette.len();
        palette.as_ptr().cast()
    })
}

unsafe fn decode(
    world: *mut EgretWorld3D, pages: *mut EgretFrame2D, packet: *const u8, length: usize,
    width: u32, height: u32, out: *mut EgretDecoded3D, profile: Profile,layer_cache:*const EgretLayerCache2D,coded_profile:bool,metal_profile:bool,
) -> i32 {
    // Each call ends the lifetime of the preceding palette, including rejected frames.
    let mut state = world.as_mut();
    let mut pages = pages.as_mut();
    if let Some(pages) = pages.as_deref_mut() { pages.invalidate_project_masks(); }
    // Every final draw consumes its staged chain, including a malformed or refused draw.
    let staged = state.as_deref_mut().map(|s| core::mem::take(&mut s.staged)).unwrap_or_default();
    if let Some(state) = state.as_deref_mut() {
        state.pending = None;
        state.instance_views.clear();
        state.instance_row_limit=0;
        state.decoded_instances.clear();
        if !profile.resident() { state.confirmed = GeometryReceipt::default(); }
        state.blend.clear();
        state.depth_write.clear();
        state.material_modes.clear();
        state.lighting = None;
        state.ibl=None;state.ibl_materials.clear();
        state.tiled_views=[None,None];
        state.draw_fog.clear();
        state.shadow = None;
        state.advanced_shadow=None;state.advanced_shadow_tiles.clear();state.advanced_shadow_masks.clear();
        state.uv_transforms.clear();state.billboard_rows.clear();state.billboard_bases=[None,None];state.linear_fog=None;state.sky_cube=None;state.water=None;state.water_rows.clear();state.thin_transmission=None;state.thin_rows.clear();
        state.draw_shadow.clear();
        state.surface_maps.clear();
        state.reflection=None;
        state.reflection_draws.clear();
        state.reflection_receivers.clear();
        state.post=None;
        state.depth_post=None;state.metal_hooks=None;state.metal_draws.clear();state.metal_post=None;
        state.sampler_codes.clear();
        state.project_hud = None;state.layered_hud.clear();
        state.materials.clear();
        state.draw_palettes.clear();
        state.palettes.clear();
    }
    let Some(out) = out.as_mut() else { return 1; };
    *out = EgretDecoded3D::default();
    let (Some(state), Some(pages)) = (state, pages) else { return 1; };
    if packet.is_null() || !(160..=TEXTURED_LIMIT).contains(&length)
        || !(1..=MAX_DIMENSION).contains(&width) || !(1..=MAX_DIMENSION).contains(&height)
        || crate::project_target_budget::capacity_with_shadow([width,height], true, 0, &[], &[]).is_none() {
        return 1;
    }
    let bytes = slice::from_raw_parts(packet, length);
    let allowed = match &bytes[..4] {
        b"E3D1" | b"E3D2" => true,
        b"E3D5" => profile != Profile::Rigid,
        b"E3D3" | b"E3D4" | b"E3D6" | b"E3D7" | b"E3D9" => profile.resident(),
        b"E3DA" => matches!(profile, Profile::MixedResident | Profile::ComposableResident),
        b"E3DB" => profile == Profile::ComposableResident,
        _ => false,
    };
    if !allowed { return 1; }
    let Some(frame) = WorldFrame::parse(bytes) else { return 1; };
    if frame.coded_hud&&!coded_profile{return 1;}
    // Metal advertises SMP1 mip floors only, and admits the full authored
    // anisotropy range without a device-fit flag.
    if frame.draws.iter().any(|draw| draw.sampler_codes.iter().any(|code| code & crate::world_frame::ADAPTIVE_ANISOTROPY != 0)) { return 1; }
    let layered_hud=if let Some(rows)=frame.layer_placements.as_ref(){
        let Some(cache)=layer_cache.as_ref()else{return 1;};
        let dimension=|offset:usize|frame.overlay.get(offset..offset+4).and_then(|s|s.try_into().ok()).map_or(0,u32::from_le_bytes)as f32;
        match cache.validate_world_hud(rows,[dimension(8),dimension(12)],[width,height]){
            Ok(placements)=>placements,Err(LayerError::MissingLayer|LayerError::MissingPage)=>return 2,Err(_)=>return 1,
        }
    }else{Vec::new()};
    // A Metal owner never compiles GLSL, and legacy ABI entries cannot enable MSL.
    if frame.scene_scale.is_some(){return 1;}
    let retained_hooks=state.confirmed.metal_hooks.as_deref();
    let frame_hooks=frame.hook_catalog.as_ref().or(retained_hooks);
    if frame.hook_profile&&(!metal_profile||!frame_hooks.is_some_and(|c|c.dialect==1)||
        (retained_hooks.is_none()&&state.confirmed.predecessor.is_some())||!frame.resolve_hooks(retained_hooks)){return 1;}
    if frame.depth_post.as_ref().is_some_and(|p|p.descriptor.flags&2!=0&&(!metal_profile||p.descriptor.flags&4==0)){return 1;}
    // Actual Metal WAT1 transmission requires the readable HDR scene; legacy ABI and direct LDR draw rows remain refused.
    if frame.water.as_ref().is_some_and(|p|!metal_profile||(!p.rows.is_empty()&&frame.post.is_none())){return 1;}
    if frame.thin_transmission.as_ref().is_some_and(|p|!metal_profile||(p.main_samples()&&frame.post.is_none())){return 1;}
    let hooks=if frame.hook_profile {state.confirmed.metal_hooks.clone().or_else(||frame.hook_catalog.as_ref().cloned().map(Arc::new))}else{None};
    let reflection_size=frame.reflection.as_ref().map(|plan|plan.key.size);
    let ssao=frame.depth_post.as_ref().is_some_and(|p|p.ssao_active());
    let Some(water_bytes)=frame.scene_readback_bytes([width,height],frame.post.is_some())else{return 1;};
    if crate::project_target_budget::capacity_with_scene_readback([width,height],[width,height],true,frame.shadow_target_size(),reflection_size,frame.post.as_ref(),ssao,&[],&[],0,water_bytes).is_none() { return 1; }
    if profile.resident() {
        let base = &state.confirmed;
        if frame.reflection.as_ref().is_some_and(|plan|!plan.update&&base.reflection!=Some(plan.key)){return 4;}
        if frame.batches.is_some() && !staged.complete(&frame) { return 1; }
        let mesh = |id| staged.meshes.get(&id).filter(|_| frame.batches.is_some())
            .or_else(|| base.meshes.get(&id).filter(|_| frame.base.is_some()));
        if let Err(status) = frame.validate_portable_resident(base.predecessor,
            |id| mesh(id).map(|m| m.0), |id| mesh(id).map(|m| m.1),
            base.meshes.iter().map(|(&id, &(bytes, _))| (id, bytes))) {
            return status;
        }
    } else if !frame.supports_portable() { return 1; }
    let instances=match resolve_instances(&frame,&state.confirmed.instances,frame.base.is_some()) {
        Ok(value)=>value,
        Err(InstanceError::MissingBase)=>return 4,
        Err(InstanceError::Invalid)=>return 1,
    };
    if frame.draws.iter().any(|d| [d.page,d.emissive_page].iter().any(|&p|!pages.has_world_page(p,false)) || [d.normal_page,d.metal_rough_page,d.occlusion_page].iter().any(|&p|!pages.has_world_page(p,true))) {return 2;}
    if frame.ibl.as_ref().is_some_and(|plan|plan.faces.iter().any(|&slot|pages.raw_page_size(slot as usize)!=Some([plan.edge,plan.edge]))){return 2;}
    let mut hud = EgretDecoded2D::default();
    let mut project_hud=None;
    if frame.format == crate::world_frame::COMPOSABLE_MAGIC && (!frame.overlay.starts_with(b"EGR2")||!layered_hud.is_empty()||frame.coded_hud) {
        let mut project = EgretProjectFrame2D::default();
        let status=decode_project_world_budget(pages,frame.overlay,width,height,true,frame.shadow_target_size(),reflection_size,frame.post.as_ref(),ssao,if frame.coded_hud{2}else{0},water_bytes,&mut project);
        if status != 0 { return status; }
        project_hud=Some(project);
    } else {
        let status = decode_quads(pages, frame.overlay, width, height, 0, &mut hud);
        if status != 0 { return status; }
    }

    // Vertex/index spans borrow the caller's packet, so large meshes are not
    // copied through a second staging buffer on the way to Metal.
    state.geometries.clear();
    state.geometries.extend(frame.geometry.iter().map(EgretGeometry3D::from));
    state.materials.extend(frame.draws.iter().map(|d| EgretMaterial3D {
        vertex_colors: u32::from(d.vertex_colors), normal_page: d.normal_page as u32,
        metal_rough_page: d.metal_rough_page as u32, normal_scale: d.normal_scale, emissive: d.emissive,
    }));
    state.blend.extend(frame.draws.iter().map(|d|(d.transparent,d.opacity)));
    state.depth_write.extend(frame.draws.iter().map(|d|d.depth_write));
    state.material_modes.extend(frame.draws.iter().map(|draw| (
        i32::from(draw.alpha_cutoff.is_some()) | (i32::from(draw.unlit) << 1) | (i32::from(draw.additive) << 2),
        draw.alpha_cutoff.unwrap_or(0.),
    )));
    let lighting = &frame.lighting;
    if lighting.enabled {
        let mut points = [[0.; 7]; 8];
        points[..lighting.points.len()].copy_from_slice(&lighting.points);
        state.lighting = Some(EgretLighting3D {
            fog_density: lighting.fog_density, fog_color: lighting.fog_color,
            fill_direction: lighting.fill_direction, fill_color: lighting.fill_color,
            point_count: lighting.points.len() as u32, points,
        });
    }
    if let Some(tiled)=&frame.tiled_lights {
        let (direct,extra)=tiled.for_view(&lighting.points,false);
        state.tiled_views[0]=Some(tiled_view(&mut state.tiled_caches[0],direct,extra,&frame.view_projection,[width,height]));
        if let Some(plan)=&frame.reflection {
            let (direct,extra)=tiled.for_view(&lighting.points,true);
            state.tiled_views[1]=Some(tiled_view(&mut state.tiled_caches[1],direct,extra,&plan.view_projection,plan.key.size));
        }
    }
    if let Some(plan)=&frame.ibl{
        state.ibl=Some(EgretIbl3D{cube_id:plan.cube_id,cube_version:plan.cube_version,edge:plan.edge,flags:plan.flags,scene_intensity:plan.scene_intensity,faces:plan.faces});
        state.ibl_materials.extend_from_slice(&plan.materials);
    }
    state.linear_fog=frame.linear_fog;state.sky_cube=frame.sky_cube;
    state.draw_fog.extend(frame.draws.iter().map(|draw| draw.lighting_policy & 4 != 0));
    if lighting.shadow_size!=0 {
        state.shadow=Some(EgretShadow3D {map_size:lighting.shadow_size,matrix:lighting.shadow_matrix,
            bias:lighting.shadow_params[0],normal_bias:lighting.shadow_params[1],radius:lighting.shadow_params[2]});
    }
    if let Some(atlas)=&frame.advanced_shadow {
        use crate::world_frame::advanced_shadow::AdvancedShadowKind;
        state.advanced_shadow=Some(EgretAdvancedShadow3D {
            kind:match atlas.kind{AdvancedShadowKind::Cascade=>1,AdvancedShadowKind::Point=>2},
            atlas_size:atlas.atlas_size,tile_count:atlas.tiles.len()as u32,
            main_point_index:atlas.main_point_index.map_or(u32::MAX,|index|index as u32),
            mirror_point_index:atlas.mirror_point_index.map_or(u32::MAX,|index|index as u32),
            camera_near:atlas.camera_near,cascade_splits:atlas.cascade_splits,view_depth_plane:atlas.view_depth_plane,blend:atlas.blend,
        });
        state.advanced_shadow_tiles.extend(atlas.tiles.iter().map(|tile|EgretAdvancedShadowTile3D{
            matrix:tile.matrix,bias:tile.bias,normal_bias:tile.normal_bias,radius_pixels:tile.radius_pixels}));
        state.advanced_shadow_masks.extend(atlas.draws.iter().map(|draw|draw.caster_mask));
    }
    if let Some(plan)=&frame.uv_transforms {state.uv_transforms.extend_from_slice(&plan.rows);}
    if let Some(plan)=&frame.billboards {
        state.billboard_bases=[Some(plan.main_basis),plan.mirror_basis];
        state.billboard_rows.extend(plan.rows.iter().map(|row|row.map(|value|EgretBillboard3D{rotation:value.rotation,flags:value.flags})));
    }
    if let Some(plan)=&frame.water{state.water=Some(plan.desc);state.water_rows=plan.rows.clone();}
    if let Some(plan)=&frame.thin_transmission{state.thin_transmission=Some(plan.desc);state.thin_rows=plan.rows.clone();}
    state.draw_shadow.extend(frame.draws.iter().map(|draw| draw.lighting_policy & 11));
    state.depth_post=frame.depth_post.as_ref().map(|p|p.descriptor);
    state.metal_post=frame.depth_post.as_ref().filter(|p|p.descriptor.flags&4!=0).cloned();
    state.metal_hooks=hooks.clone();
    if hooks.is_some(){state.metal_draws=(0..frame.draws.len()).map(|i|frame.hook_draws.binary_search_by_key(&i,|row|row.draw).ok().map(|index|{let row=&frame.hook_draws[index];EgretMetalHookDraw3D{program:row.id,variant:row.variant as u32,uniforms:row.uniforms}})).collect();}
    state.post=frame.post;
    state.surface_maps.extend(frame.draws.iter().map(|d| (d.emissive_page!=0 || d.occlusion_page!=0).then_some(EgretSurfaceMaps3D {
        emissive_page:d.emissive_page as u32,occlusion_page:d.occlusion_page as u32,occlusion_strength:d.occlusion_strength
    })));
    if let Some(plan)=&frame.reflection {
        state.reflection=Some(EgretReflection3D {target_id:plan.key.id,target_version:plan.key.version,
            width:plan.key.size[0],height:plan.key.size[1],content_frame:plan.key.content_frame,
            update:u32::from(plan.update),shadows:u32::from(plan.shadows),main_count:plan.main_count as u32,
            view_projection:plan.view_projection,eye:plan.eye,mirror_count:plan.mirror_draws.len() as u32,
            receiver_count:plan.receivers.len() as u32});
        state.reflection_draws.extend(plan.mirror_draws.iter().map(|&d|d as u32));
        state.reflection_receivers.extend(plan.receivers.iter().map(|r|EgretReflectionReceiver3D{draw_index:r.index as u32,strength:r.strength,distortion:r.distortion}));
    }
    state.sampler_codes.extend(frame.draws.iter().map(|d|d.sampler_codes));
    state.draws.clear();
    state.draws.extend(frame.draws.iter().map(|d| EgretDraw3D {
        geometry: d.geometry, page: d.page as u32, double_sided: u32::from(d.double_sided),
        world: d.world, albedo: d.albedo, roughness: d.roughness, metallic: d.metallic,
    }));
    if profile.resident() {
        let mut meshes = BTreeMap::new();
        if frame.base.is_some() {
            meshes.extend(state.confirmed.meshes.iter()
                .filter(|(id, _)| frame.retain_undrawn || frame.live_ids.contains(id)).map(|(&id, &info)| (id, info)));
        }
        if frame.batches.is_some() { meshes.extend(staged.meshes); }
        meshes.extend(frame.geometry.iter().map(|g|
            (g.id, (g.vertices.len() + g.indices.len(), g.required_joints))));
        state.pending = Some(GeometryReceipt { metal_hooks:hooks.or_else(||state.confirmed.metal_hooks.clone()),predecessor: Some((frame.id, frame.format)), meshes, instances:BTreeMap::new(),
            reflection:frame.reflection.as_ref().map(|plan|plan.key) });
    }
    // The Metal allocator must receive this admission from the parsed current packet.
    state.instance_row_limit=if frame.large_instance_profile {16384} else {4096};
    state.decoded_instances=instances;
    state.instance_views=frame.draws.iter().map(|draw| {
        let rows=state.decoded_instances.get(&draw.instance_group)?;
        Some(EgretInstance3D {
            group_id:draw.instance_group,count:rows.count,matrix_start:rows.matrix_start,matrix_count:rows.matrix_count,
            color_start:rows.color_start,color_count:rows.color_count,matrices:rows.matrices.as_ptr(),
            colors:rows.colors.as_ref().map_or(core::ptr::null(),|values|values.as_ptr()),
        })
    }).collect();
    if !frame.palettes.is_empty() {
        state.draw_palettes.extend(frame.draws.iter().map(|draw| draw.palette));
        state.palettes = frame.palettes;
    }
    state.project_hud=project_hud;state.layered_hud=layered_hud;
    *out = EgretDecoded3D {
        clear_rgba: frame.clear, view_projection: frame.view_projection, eye: frame.eye,
        to_sun: frame.to_sun, sun: frame.sun, sky: frame.sky, ground: frame.ground, ambient: frame.ambient,
        geometries: state.geometries.as_ptr(), draws: state.draws.as_ptr(),
        geometry_count: state.geometries.len(), draw_count: state.draws.len(), hud,
    };
    0
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::frame_ffi::{egret_frame2d_create, egret_frame2d_destroy, egret_frame2d_page};
    use crate::world_frame::tests::textured_fixture;

    #[test]
    fn metal_target_hint_is_bounded_and_does_not_mutate_valid_or_unrecognized_extents() {
        let packet = crate::world_frame::tests::fog_sky_fixture(38);
        let mut size = [0, 0];
        unsafe {
            assert_eq!(egret_world3d_fit_metal_target(packet.as_ptr(), packet.len(), 4096, 4096, size.as_mut_ptr()), 1);
            assert_eq!(size[0], size[1]);
            assert!((1024..4096).contains(&size[0]));
            let previous = size;
            assert_eq!(egret_world3d_fit_metal_target(packet.as_ptr(), packet.len(), size[0], size[1], size.as_mut_ptr()), 0);
            assert_eq!(egret_world3d_fit_metal_target(packet.as_ptr(), 160, 4096, 4096, size.as_mut_ptr()), 0);
            assert_eq!(egret_world3d_fit_metal_target(core::ptr::null(), packet.len(), 4096, 4096, size.as_mut_ptr()), 0);
            assert_eq!(size, previous);
        }
    }

    #[test]
    fn metal_fog_sky_copy_abi_never_exposes_stale_environment(){
        use crate::world_frame::tests::{batch_packet,fog_sky_fixture,ibl_fixture};
        use crate::world_frame::fog_sky::SkyCubeDescriptor;
        let world=egret_world3d_create();let pages=egret_frame2d_create();
        let mut decoded=EgretDecoded3D::default();let batch=batch_packet(38,0,1,17);
        let bytes=fog_sky_fixture(38);
        unsafe{
            assert_eq!(core::mem::size_of::<SkyCubeDescriptor>(),136);
            let mut range=[-1f32;2];let mut sky=SkyCubeDescriptor::default();
            let stage=||{let mut geometry=core::ptr::null();let mut count=0;
                assert_eq!(egret_world3d_stage_batch(world,batch.as_ptr(),batch.len(),&mut geometry,&mut count),0);};
            let decode=|packet:&[u8],out:&mut _|egret_world3d_decode_composable_resident(world,pages,packet.as_ptr(),packet.len(),144,96,out);
            assert_eq!(egret_world3d_get_linear_fog(world,range.as_mut_ptr()),0);assert_eq!(range,[0.;2]);
            assert_eq!(egret_world3d_get_sky(core::ptr::null(),&mut sky),-1);
            for page in [7,8,9,16,17,18,19,20,21]{assert_eq!(egret_frame2d_page(pages,page,2,2),0);}
            stage();assert_eq!(decode(&bytes,&mut decoded),0);
            assert_eq!(egret_world3d_get_linear_fog(world,range.as_mut_ptr()),1);assert_eq!(range,[220.,1320.]);
            assert_eq!(egret_world3d_get_sky(world,&mut sky),1);assert_eq!((sky.intensity,sky.main_inverse[0],sky.has_mirror),(0.5,1.,0));
            egret_world3d_finish_resident(world,1);
            egret_world3d_reset_resident(world);
            assert_eq!(egret_world3d_get_sky(world,&mut sky),0);assert_eq!(sky,SkyCubeDescriptor::default());
            stage();assert_eq!(decode(&bytes,&mut decoded),0);egret_world3d_finish_resident(world,1);
            let bad=[0u8;4];assert_ne!(decode(&bad,&mut decoded),0);assert_eq!(egret_world3d_get_linear_fog(world,range.as_mut_ptr()),0);assert_eq!(range,[0.;2]);
            assert_eq!(egret_world3d_get_sky(world,&mut sky),0);assert_eq!(sky,SkyCubeDescriptor::default());
            egret_world3d_reset_resident(world);stage();assert_eq!(decode(&ibl_fixture(38),&mut decoded),0);
            assert_eq!(egret_world3d_get_sky(world,&mut sky),0);assert_eq!(egret_world3d_get_linear_fog(world,range.as_mut_ptr()),0);
            egret_world3d_destroy(world);egret_frame2d_destroy(pages);
        }
    }

    #[test]
    fn metal_ibl_descriptor_borrows_only_current_valid_raw_pages(){
        use crate::world_frame::tests::{batch_packet,ibl_fixture};
        let world=egret_world3d_create();let pages=egret_frame2d_create();
        let mut out=EgretDecoded3D::default();let batch=batch_packet(38,0,1,17);
        let bytes=ibl_fixture(38);
        unsafe{
            assert_eq!(core::mem::size_of::<EgretIbl3D>(),44);
            let stage=||{let mut geometry=core::ptr::null();let mut count=0;
                assert_eq!(egret_world3d_stage_batch(world,batch.as_ptr(),batch.len(),&mut geometry,&mut count),0);};
            let decode=|out:&mut _|egret_world3d_decode_composable_resident(world,pages,bytes.as_ptr(),bytes.len(),144,96,out);
            for page in [7,8,9,16,17,18,19,20] {assert_eq!(egret_frame2d_page(pages,page,2,2),0);}
            assert!(egret_world3d_get_ibl(world).is_null());stage();assert_eq!(decode(&mut out),2);
            assert_eq!(egret_frame2d_page(pages,21,1,1),0);stage();assert_eq!(decode(&mut out),2);
            assert_eq!(crate::frame_ffi::egret_frame2d_world_only_page(pages,21,1),0);stage();assert_eq!(decode(&mut out),2);
            assert_eq!(egret_frame2d_page(pages,21,2,2),0);stage();assert_eq!(decode(&mut out),0);
            let d=&*egret_world3d_get_ibl(world);assert_eq!((d.cube_id,d.cube_version,d.edge,d.flags,d.scene_intensity),(101,3,2,15,1.));
            assert_eq!(d.faces,[16,17,18,19,20,21]);
            let mut intensity=0.;let mut flags=1;assert_eq!(egret_world3d_get_ibl_material(world,0,&mut intensity,&mut flags),0);assert_eq!((intensity,flags),(2.5,0));
            assert_eq!(egret_world3d_get_ibl_material(world,1,&mut intensity,&mut flags),1);assert_eq!((intensity,flags),(0.,0));
            egret_world3d_finish_resident(world,1);assert_eq!(egret_frame2d_page(pages,21,0,0),0);
            stage();assert_eq!(decode(&mut out),2);assert!(egret_world3d_get_ibl(world).is_null());
            assert_eq!(egret_world3d_get_ibl_material(world,0,&mut intensity,&mut flags),1);
            egret_world3d_destroy(world);egret_frame2d_destroy(pages);
        }
    }

    #[test]
    fn metal_row_limit_tracks_only_the_current_accepted_large_profile() {
        use crate::world_frame::tests::{batch_packet,instance_fixture};
        let world=egret_world3d_create();let pages=egret_frame2d_create();
        let mut out=EgretDecoded3D::default();let batch=batch_packet(38,0,1,17);
        let mut frame=instance_fixture(38,None,1,4097,0,4097,false,0,0);
        frame[..4].copy_from_slice(b"E3DB");frame[176..180].copy_from_slice(&0x80000001u32.to_le_bytes());
        unsafe{
            assert_eq!(egret_world3d_instance_row_limit(world),0);
            for page in [7,8,9] {assert_eq!(egret_frame2d_page(pages,page,2,2),0);}
            let mut geometry=core::ptr::null();let mut count=0;assert_eq!(egret_world3d_stage_batch(world,batch.as_ptr(),batch.len(),&mut geometry,&mut count),0);
            assert_eq!(egret_world3d_decode_composable_resident(world,pages,frame.as_ptr(),frame.len(),320,192,&mut out),0);
            assert_eq!(egret_world3d_instance_row_limit(world),16384);
            egret_world3d_finish_resident(world,1);
            assert_eq!(egret_world3d_decode_composable_resident(world,pages,frame.as_ptr(),0,320,192,&mut out),1);
            assert_eq!(egret_world3d_instance_row_limit(world),0);
            let batch=batch_packet(39,0,1,17);let small=instance_fixture(39,None,1,2,0,2,true,0,2);
            assert_eq!(egret_world3d_stage_batch(world,batch.as_ptr(),batch.len(),&mut geometry,&mut count),0);
            assert_eq!(egret_world3d_decode_resident(world,pages,small.as_ptr(),small.len(),320,192,&mut out),0);
            assert_eq!(egret_world3d_instance_row_limit(world),4096);
            egret_world3d_destroy(world);egret_frame2d_destroy(pages);
        }
    }

    #[test]
    fn segmented_ffi_borrows_only_complete_mesh_and_discards_incomplete_generation() {
        use crate::world_frame::tests::composable_material_fixture;
        let world=egret_world3d_create();let pages=egret_frame2d_create();
        let mut draw=composable_material_fixture(38,None,2);
        draw[160..164].copy_from_slice(&7u32.to_le_bytes());
        let vertices=32000u32;
        let payload=vec![0u8;vertices as usize*68+12];
        const CHUNK:usize=2*1024*1024-32;
        let packets:Vec<Vec<u8>>=payload.chunks(CHUNK).enumerate().map(|(i,part)|{
            let mut packet=Vec::new();for n in [u32::from_le_bytes(*b"E3G2"),38,i as u32,2,17,vertices,3,(CHUNK*i)as u32]{packet.extend(n.to_le_bytes());}
            packet.extend(part);packet
        }).collect();
        unsafe {
            for slot in [7,8,9,10]{assert_eq!(egret_frame2d_page(pages,slot,2,2),0);}
            let stage=|bytes:&[u8],out:&mut _,count:&mut _|egret_world3d_stage_batch(world,bytes.as_ptr(),bytes.len(),out,count);
            let mut out=EgretDecoded3D::default();let mut g=core::ptr::null();let mut n=0;
            assert_eq!(egret_world3d_segmented_geometry_version(),1);
            assert_eq!(stage(&packets[0],&mut g,&mut n),0);assert_eq!(n,0);
            assert_eq!(egret_world3d_geometry_assembly_peak(world),payload.len()+12);
            assert_eq!(egret_world3d_decode_composable_resident(world,pages,draw.as_ptr(),draw.len(),320,192,&mut out),1);
            assert_eq!(egret_world3d_staged_geometry_bytes(world),0);
            assert_eq!(stage(&packets[0],&mut g,&mut n),0);assert_eq!(n,0);
            assert_eq!(stage(&packets[1],&mut g,&mut n),0);assert_eq!(n,1);
            let g=&*g;assert_eq!((g.id,g.stride,g.vertex_bytes,g.index_bytes),(17,68,vertices as usize*68,12));
            // Both returned pointers must remain valid *after* the second stage call.
            assert_eq!(slice::from_raw_parts(g.vertices,g.vertex_bytes),&payload[..g.vertex_bytes]);
            assert_eq!(slice::from_raw_parts(g.indices,g.index_bytes),&payload[g.vertex_bytes..]);
            assert_eq!(egret_world3d_decode_composable_resident(world,pages,draw.as_ptr(),draw.len(),320,192,&mut out),0);
            assert_eq!(egret_world3d_staged_geometry_bytes(world),0);egret_world3d_finish_resident(world,1);
            egret_frame2d_destroy(pages);egret_world3d_destroy(world);
        }
    }

    #[test]
    fn world_and_hud_share_page_lifetime_and_refuse_partial_views() {
        let mut bytes = textured_fixture();
        let world = egret_world3d_create();
        let pages = egret_frame2d_create();
        let mut result = EgretDecoded3D::default();
        let decode = |packet: &[u8], result: &mut _| unsafe {
            egret_world3d_decode(world, pages, packet.as_ptr(), packet.len(), 320, 192, result)
        };
        unsafe {
            assert_eq!(decode(&bytes, &mut result), 2);
            assert!(result.geometries.is_null());
            for _ in 0..2 {
                assert_eq!(egret_frame2d_page(pages, 255, 2, 2), 0);
                assert_eq!(decode(&bytes, &mut result), 0);
                assert_eq!((result.geometry_count, result.draw_count), (1, 2));
                let g = &*result.geometries;
                assert_eq!((g.id, g.stride, g.vertex_bytes, g.index_bytes), (17, 32, 96, 12));
                assert_eq!(slice::from_raw_parts(g.indices, 12), &[0,0,0,0, 1,0,0,0, 2,0,0,0]);
                assert_eq!(((*result.draws).page, (*result.draws).double_sided), (255, 1));
                assert_eq!(egret_frame2d_page(pages, 255, 0, 0), 0);
                assert_eq!(decode(&bytes, &mut result), 2);
                assert!(result.draws.is_null());
            }
            assert_eq!(egret_frame2d_page(pages, 255, 2, 2), 0);
            assert_eq!(egret_world3d_decode(world, pages, bytes.as_ptr(), bytes.len(), 4096, 2048, &mut result), 0);
            assert_eq!(egret_world3d_decode(world, pages, bytes.as_ptr(), bytes.len(), 4096, 2049, &mut result), 1);
            assert!(result.draws.is_null());
            let hud = bytes.len() - 24;
            bytes[hud + 20] = 1; // A declared, missing HUD draw must also reject the world.
            assert_eq!(decode(&bytes, &mut result), 1);
            assert!(result.geometries.is_null());
            bytes[hud + 20] = 0;
            bytes[3] = b'4'; // Full snapshots only: deltas need an acknowledged predecessor.
            assert_eq!(decode(&bytes, &mut result), 1);
            egret_frame2d_destroy(pages);
            egret_world3d_destroy(world);
        }
    }

    #[test]
    fn metal_ffi_never_admits_trusted_glsl_hook_packets(){
        let packet=crate::world_frame::tests::composable_hooks_fixture(38,None,1);let world=egret_world3d_create();let pages=egret_frame2d_create();let mut out=EgretDecoded3D::default();
        unsafe{assert_eq!(egret_world3d_decode_composable_resident(world,pages,packet.as_ptr(),packet.len(),320,192,&mut out),1);assert!(out.draws.is_null());egret_world3d_destroy(world);egret_frame2d_destroy(pages);}
    }

    #[test]
    fn authored_metal_hooks_are_explicit_and_catalog_retirement_is_transactional(){
        use crate::world_frame::tests::{batch_packet,composable_hook_dialect_fixture};
        let source="float4 customFragment(float4 c,float3 p,float3 n,float2 uv,constant float4* parameters){return c+parameters[0];}";
        let world=egret_world3d_create();let pages=egret_frame2d_create();let mut out=EgretDecoded3D::default();
        let reset=composable_hook_dialect_fixture(38,None,1,1,source);
        let delta=composable_hook_dialect_fixture(39,Some(38),0,1,source);
        let different=composable_hook_dialect_fixture(38,None,1,1,&format!("{source} "));
        unsafe{
            for p in [7,8,9,10]{assert_eq!(egret_frame2d_page(pages,p,2,2),0);}
            let stage=||{let batch=batch_packet(38,0,1,17);let mut geometry=core::ptr::null();let mut count=0;assert_eq!(egret_world3d_stage_batch(world,batch.as_ptr(),batch.len(),&mut geometry,&mut count),0);};
            let decode=|packet:&[u8],out:&mut _|egret_world3d_decode_composable_metal_resident(world,pages,core::ptr::null(),packet.as_ptr(),packet.len(),320,192,out);
            stage();assert_eq!(egret_world3d_decode_composable_resident(world,pages,reset.as_ptr(),reset.len(),320,192,&mut out),1);
            stage();assert_eq!(decode(&reset,&mut out),0);assert_eq!(egret_world3d_get_metal_hook_count(world),1);
            let(mut length,mut variants)=(0,0);let p=egret_world3d_get_metal_hook_source(world,1,0,&mut length,&mut variants);
            assert_eq!(slice::from_raw_parts(p,length),source.as_bytes());assert_eq!(variants,1);
            assert_eq!((*egret_world3d_get_metal_hook_draw(world,3)).program,1);
            egret_world3d_finish_resident(world,0);assert_ne!(decode(&delta,&mut out),0);assert_eq!(egret_world3d_get_metal_hook_count(world),0);
            stage();assert_eq!(decode(&reset,&mut out),0);egret_world3d_finish_resident(world,1);
            assert_eq!(decode(&delta,&mut out),0);egret_world3d_finish_resident(world,1);
            stage();assert_eq!(decode(&different,&mut out),1);assert!(egret_world3d_get_metal_hook_draw(world,3).is_null());
            let glsl=crate::world_frame::tests::composable_hooks_fixture(38,None,1);stage();assert_eq!(decode(&glsl,&mut out),1);
            egret_world3d_reset_resident(world);assert_eq!(egret_world3d_get_metal_hook_count(world),0);
            egret_world3d_destroy(world);egret_frame2d_destroy(pages);
        }
    }
    #[test]
    fn tiled_descriptor_borrows_bounded_physical_data_and_is_invalidated_by_refusal() {
        use crate::world_frame::tests::{batch_packet,composable_tiled_fixture};
        let world=egret_world3d_create();let pages=egret_frame2d_create();let mut out=EgretDecoded3D::default();
        let batch=batch_packet(38,0,1,17);let frame=composable_tiled_fixture(38,None,1);
        unsafe {
            assert!(egret_world3d_get_tiled_lights(world,0).is_null());
            for p in [7,8,9,10]{assert_eq!(egret_frame2d_page(pages,p,2,2),0);}
            let mut geometry=core::ptr::null();let mut count=0;assert_eq!(egret_world3d_stage_batch(world,batch.as_ptr(),batch.len(),&mut geometry,&mut count),0);
            assert_eq!(egret_world3d_decode_composable_resident(world,pages,frame.as_ptr(),frame.len(),320,192,&mut out),0);
            let t=&*egret_world3d_get_tiled_lights(world,0);assert_eq!((t.tiles_x,t.tiles_y,t.tile_size,t.tiled_count,t.direct_count),(10,6,32,1,8));
            assert_eq!(t.float_count,512*17*4);assert!(!t.texels.is_null());assert!(egret_world3d_get_tiled_lights(world,1).is_null());
            let rev=t.revision;egret_world3d_finish_resident(world,1);
            let delta=composable_tiled_fixture(39,Some(38),0);assert_eq!(egret_world3d_decode_composable_resident(world,pages,delta.as_ptr(),delta.len(),320,192,&mut out),0);
            assert_eq!((*egret_world3d_get_tiled_lights(world,0)).revision,rev);
            assert_eq!(egret_world3d_decode_composable_resident(world,pages,delta.as_ptr(),0,320,192,&mut out),1);
            assert!(egret_world3d_get_tiled_lights(world,0).is_null());
            egret_world3d_destroy(world);egret_frame2d_destroy(pages);
        }
    }


    #[test]
    fn thin_ffi_descriptor_retires_after_invalid_or_replaced_frame(){
        use crate::world_frame::tests::{batch_packet,composable_thin_fixture,composable_material_fixture};
        fn hdr(mut packet:Vec<u8>)->Vec<u8>{
            let word=|bytes:&[u8],at:usize|u32::from_le_bytes(bytes[at..at+4].try_into().unwrap());
            let hud_len=word(&packet,8)as usize;let count=word(&packet,16)&0xffff;
            let aux_len=(word(&packet,16)>>16)as usize;
            let hud=packet.split_off(packet.len()-hud_len);let mut fx=packet.split_off(packet.len()-aux_len);
            let insert=fx.windows(4).position(|x|x==b"TRN1").unwrap();
            let mut post=b"PST1".to_vec();post.extend(48u32.to_le_bytes());post.extend(b"PST1");
            for n in [0u32,0,0,1f32.to_bits(),0,0,0,0,1f32.to_bits(),1f32.to_bits(),1f32.to_bits()] {post.extend(n.to_le_bytes());}
            fx.splice(insert..insert,post);let lanes=word(&fx,8)+1;let len=fx.len()as u32;
            fx[8..12].copy_from_slice(&lanes.to_le_bytes());fx[4..8].copy_from_slice(&len.to_le_bytes());
            packet[16..20].copy_from_slice(&((len<<16)|count).to_le_bytes());packet.extend(fx);packet.extend(hud);packet
        }
        let world=egret_world3d_create();let pages=egret_frame2d_create();let mut out=EgretDecoded3D::default();
        let direct=composable_thin_fixture(38,false);let packet=hdr(direct.clone());let batch=batch_packet(38,0,1,17);
        unsafe{
            assert_eq!(core::mem::size_of::<crate::world_frame::thin_transmission::ThinTransmissionDescriptor3D>(),20);
            assert_eq!(core::mem::size_of::<crate::world_frame::thin_transmission::ThinTransmissionDraw3D>(),8);
            for page in [7,8,9,10]{assert_eq!(egret_frame2d_page(pages,page,2,2),0);}
            let stage=||{let mut g=core::ptr::null();let mut n=0;assert_eq!(egret_world3d_stage_batch(world,batch.as_ptr(),batch.len(),&mut g,&mut n),0);};
            let decode=|p:&[u8],out:&mut _|egret_world3d_decode_composable_metal_resident(world,pages,core::ptr::null(),p.as_ptr(),p.len(),320,192,out);
            stage();assert_eq!(decode(&direct,&mut out),1);assert!(egret_world3d_get_thin_transmission(world).is_null());
            stage();assert_eq!(egret_world3d_decode_composable_resident(world,pages,packet.as_ptr(),packet.len(),320,192,&mut out),1);
            assert!(egret_world3d_get_thin_transmission(world).is_null());
            stage();assert_eq!(decode(&packet,&mut out),0);
            let desc=&*egret_world3d_get_thin_transmission(world);
            assert_eq!((desc.main_opaque_count,desc.mirror_opaque_count,desc.row_count,desc.main_samples,desc.mirror_samples),(2,0,1,1,0));
            assert_eq!((*egret_world3d_get_thin_transmission_draw(world,2)).ior,1.5);
            assert!(egret_world3d_get_thin_transmission_draw(world,1).is_null());egret_world3d_finish_resident(world,1);
            assert_ne!(decode(&[],&mut out),0);assert!(egret_world3d_get_thin_transmission(world).is_null());
            egret_world3d_reset_resident(world);stage();assert_eq!(decode(&packet,&mut out),0);egret_world3d_finish_resident(world,1);
            egret_world3d_reset_resident(world);assert!(egret_world3d_get_thin_transmission_draw(world,2).is_null());
            stage();assert_eq!(decode(&composable_material_fixture(38,None,1),&mut out),0);assert!(egret_world3d_get_thin_transmission(world).is_null());
            egret_world3d_destroy(world);egret_frame2d_destroy(pages);
        }
    }

    #[test]
    fn water_ffi_lifetime_post_only_and_unconfirmed_mirror_tone_are_checked(){
        use crate::world_frame::tests::{batch_packet,composable_water_fixture};
        fn hdr(mut packet:Vec<u8>)->Vec<u8>{
            let word=|bytes:&[u8],at:usize|u32::from_le_bytes(bytes[at..at+4].try_into().unwrap());
            let hud_len=word(&packet,8)as usize;let count=word(&packet,16)&0xffff;
            let aux_len=(word(&packet,16)>>16)as usize;
            let hud=packet.split_off(packet.len()-hud_len);let mut fx=packet.split_off(packet.len()-aux_len);
            let insert=fx.windows(4).position(|x|x==b"WAT1").unwrap();
            let mut post=b"PST1".to_vec();post.extend(48u32.to_le_bytes());post.extend(b"PST1");
            for n in [0u32,0,0,1f32.to_bits(),0,0,0,0,1f32.to_bits(),1f32.to_bits(),1f32.to_bits()] {post.extend(n.to_le_bytes());}
            fx.splice(insert..insert,post);let lanes=word(&fx,8)+1;let len=fx.len()as u32;
            fx[8..12].copy_from_slice(&lanes.to_le_bytes());fx[4..8].copy_from_slice(&len.to_le_bytes());
            packet[16..20].copy_from_slice(&((len<<16)|count).to_le_bytes());packet.extend(fx);packet.extend(hud);packet
        }
        let world=egret_world3d_create();let pages=egret_frame2d_create();let mut out=EgretDecoded3D::default();
        let direct=composable_water_fixture(38,None,1,true,1);let reset=hdr(direct.clone());
        let stale=hdr(composable_water_fixture(39,Some(38),0,false,0));let batch=batch_packet(38,0,1,17);
        unsafe{
            assert_eq!(core::mem::size_of::<crate::world_frame::water::WaterDescriptor3D>(),144);
            assert_eq!(core::mem::size_of::<crate::world_frame::water::WaterDraw3D>(),96);
            for page in [7,8,9,10]{assert_eq!(egret_frame2d_page(pages,page,2,2),0);}
            let stage=||{let mut g=core::ptr::null();let mut n=0;assert_eq!(egret_world3d_stage_batch(world,batch.as_ptr(),batch.len(),&mut g,&mut n),0);};
            let decode=|p:&[u8],out:&mut _|egret_world3d_decode_composable_metal_resident(world,pages,core::ptr::null(),p.as_ptr(),p.len(),320,192,out);
            stage();assert_eq!(decode(&direct,&mut out),1);assert!(egret_world3d_get_water(world).is_null());
            stage();assert_eq!(egret_world3d_decode_composable_resident(world,pages,reset.as_ptr(),reset.len(),320,192,&mut out),1);
            stage();assert_eq!(decode(&reset,&mut out),0);
            let plan=&*egret_world3d_get_water(world);assert_eq!((plan.opaque_count,plan.row_count,plan.mirror_tone),(3,1,1));
            assert_eq!((*egret_world3d_get_water_draw(world,3)).uniforms[0],2.25);
            assert!(egret_world3d_get_water_draw(world,2).is_null());egret_world3d_finish_resident(world,1);
            assert_eq!(decode(&stale,&mut out),4);assert!(egret_world3d_get_water(world).is_null());
            egret_world3d_reset_resident(world);assert!(egret_world3d_get_water_draw(world,3).is_null());
            egret_world3d_destroy(world);egret_frame2d_destroy(pages);
        }
    }

    #[test]
    fn composable_v6_reflection_descriptors_lifetime_and_combined_targets_are_bounded() {
        use crate::world_frame::tests::{batch_packet,composable_reflection_fixture,composable_lighting_fixture};
        let world=egret_world3d_create();let pages=egret_frame2d_create();let mut out=EgretDecoded3D::default();
        let reset=composable_reflection_fixture(38,None,1,true);let delta=composable_reflection_fixture(39,Some(38),0,false);
        let plain=composable_lighting_fixture(40,Some(39),0);let batch=batch_packet(38,0,1,17);
        unsafe{
            assert_eq!(core::mem::size_of::<EgretReflection3D>(),116);assert_eq!(core::mem::size_of::<EgretReflectionReceiver3D>(),12);
            for page in [7,8,9,10]{assert_eq!(egret_frame2d_page(pages,page,2,2),0);}
            let stage=||{let mut g=core::ptr::null();let mut n=0;assert_eq!(egret_world3d_stage_batch(world,batch.as_ptr(),batch.len(),&mut g,&mut n),0);};
            let decode=|packet:&[u8],out:&mut _,size:[u32;2]|egret_world3d_decode_composable_resident(world,pages,packet.as_ptr(),packet.len(),size[0],size[1],out);
            let mut oversize=reset.clone();let at=oversize.windows(4).rposition(|v|v==b"REF1").unwrap();
            oversize[at+16..at+20].copy_from_slice(&2048u32.to_le_bytes());oversize[at+20..at+24].copy_from_slice(&2048u32.to_le_bytes());
            stage();assert_eq!(decode(&oversize,&mut out,[2048,2048]),1);assert!(egret_world3d_get_reflection(world).is_null());
            stage();assert_eq!(decode(&reset,&mut out,[320,192]),0);
            let plan=&*egret_world3d_get_reflection(world);assert_eq!((plan.target_id,plan.width,plan.height,plan.content_frame,plan.update,plan.main_count),(7,64,32,38,1,4));
            assert_eq!((0..5).map(|i|egret_world3d_get_reflection_draw(world,i)).collect::<Vec<_>>(),[0,4,2,5,u32::MAX]);
            let receiver=&*egret_world3d_get_reflection_receiver(world,0);assert_eq!((receiver.draw_index,receiver.strength),(1,1.));
            assert!(egret_world3d_get_reflection_receiver(world,1).is_null());assert!(!egret_world3d_get_palette(world,4,&mut 0usize).is_null());
            egret_world3d_finish_resident(world,1);
            let mut stale=delta.clone();let at=stale.windows(4).rposition(|v|v==b"REF1").unwrap();
            stale[at+24..at+28].copy_from_slice(&37u32.to_le_bytes());
            assert_eq!(decode(&stale,&mut out,[320,192]),4);assert!(egret_world3d_get_reflection(world).is_null());
            assert_eq!(decode(&delta,&mut out,[320,192]),0);
            assert_eq!(((*egret_world3d_get_reflection(world)).update,(*egret_world3d_get_reflection(world)).content_frame),(0,38));
            egret_world3d_finish_resident(world,1);assert_eq!(decode(&plain,&mut out,[320,192]),0);assert!(egret_world3d_get_reflection(world).is_null());
            assert_eq!(egret_world3d_get_reflection_draw(world,0),u32::MAX);egret_world3d_reset_resident(world);assert!(egret_world3d_get_reflection_receiver(world,0).is_null());
            egret_frame2d_destroy(pages);egret_world3d_destroy(world);
        }
    }

    #[test]
    fn adaptive_sampler_descriptors_keep_lod_and_wrap_bits_and_clear_on_rejection() {
        use crate::world_frame::tests::{batch_packet,composable_sampler_fixture};
        assert_eq!(egret_world3d_adaptive_sampler_version(),1);
        let world=egret_world3d_create();let pages=egret_frame2d_create();
        let (mut packet,smp)=composable_sampler_fixture(0x800,0x1009);
        let batch=batch_packet(38,0,1,17);
        unsafe {
            for page in [7,8,9,10] {assert_eq!(egret_frame2d_page(pages,page,1024,1024),0);}
            let decode=|packet:&[u8]| {
                let mut out=EgretDecoded3D::default();let mut g=core::ptr::null();let mut n=0;
                assert_eq!(egret_world3d_stage_batch(world,batch.as_ptr(),batch.len(),&mut g,&mut n),0);
                egret_world3d_decode_composable_resident(world,pages,packet.as_ptr(),packet.len(),320,192,&mut out)
            };
            assert_eq!(decode(&packet),0);
            for (index,expected) in [[0,0,0,0x800,0],[0,0,0,0,0x1009]].iter().enumerate(){
                let row=egret_world3d_get_samplers(world,index);
                assert!(!row.is_null());assert_eq!(slice::from_raw_parts(row,5),expected);
            }
            egret_world3d_finish_resident(world,0);
            packet[smp+24..smp+28].copy_from_slice(&0x2085u32.to_le_bytes());
            assert_eq!(decode(&packet),1, "Metal v1 must not treat the GLES fit flag as a mip floor");
            assert!(egret_world3d_get_samplers(world,0).is_null());
            packet[smp+24..smp+28].copy_from_slice(&0x840u32.to_le_bytes());
            assert_eq!(decode(&packet),1);
            assert!(egret_world3d_get_samplers(world,0).is_null());
            egret_frame2d_destroy(pages);egret_world3d_destroy(world);
        }
    }

    #[test]
    fn composable_v4_surface_maps_descriptor_rejects_missing_and_replaces_current_rows() {
        use crate::world_frame::tests::{batch_packet,composable_pbr_maps_fixture,composable_lighting_fixture};
        let world=egret_world3d_create();let pages=egret_frame2d_create();let mut out=EgretDecoded3D::default();
        let reset=composable_pbr_maps_fixture(38,None,1,true);let plain=composable_lighting_fixture(39,Some(38),0);
        let batch=batch_packet(38,0,1,17);
        unsafe {
            assert!(egret_world3d_composable_version()>=4);assert_eq!(core::mem::size_of::<EgretSurfaceMaps3D>(),12);
            for page in [7,9,10] {assert_eq!(egret_frame2d_page(pages,page,2,2),0);}
            let stage=|| {let mut g=core::ptr::null();let mut n=0;assert_eq!(egret_world3d_stage_batch(world,batch.as_ptr(),batch.len(),&mut g,&mut n),0);};
            let decode=|packet:&[u8],out:&mut _|egret_world3d_decode_composable_resident(world,pages,packet.as_ptr(),packet.len(),320,192,out);
            stage();assert_eq!(decode(&reset,&mut out),2);assert!(egret_world3d_get_surface_maps(world,0).is_null());
            assert_eq!(crate::frame_ffi::egret_frame2d_world_only_page(pages,8,1),0);stage();assert_eq!(decode(&reset,&mut out),2);
            assert_eq!(crate::frame_ffi::egret_frame2d_world_only_page(pages,8,3),0);stage();assert_eq!(decode(&reset,&mut out),0);
            let map=&*egret_world3d_get_surface_maps(world,0);assert_eq!((map.emissive_page,map.occlusion_page,map.occlusion_strength),(7,8,0.5));
            let skin=&*egret_world3d_get_surface_maps(world,1);assert_eq!((skin.emissive_page,skin.occlusion_page),(0,9));
            assert!(egret_world3d_get_surface_maps(world,3).is_null());assert!(egret_world3d_get_surface_maps(world,4).is_null());
            egret_world3d_finish_resident(world,1);assert_eq!(decode(&plain,&mut out),0);assert!(egret_world3d_get_surface_maps(world,0).is_null());
            egret_world3d_reset_resident(world);assert!(egret_world3d_get_surface_maps(world,1).is_null());
            egret_frame2d_destroy(pages);egret_world3d_destroy(world);
        }
    }

    #[test]
    fn composable_v16_surface_descriptors_are_borrowed_and_clear_on_next_decode(){
        use crate::world_frame::tests::{batch_packet,composable_surface_extensions_fixture,composable_material_fixture};
        let world=egret_world3d_create();let pages=egret_frame2d_create();let mut out=EgretDecoded3D::default();
        let packet=composable_surface_extensions_fixture(38,None,1,false);
        let plain=composable_material_fixture(39,Some(38),0);let batch=batch_packet(38,0,1,17);
        unsafe{
            assert_eq!(core::mem::size_of::<EgretBillboard3D>(),8);
            assert!(egret_world3d_composable_version()>=16);
            for page in [7,8,9,10]{assert_eq!(egret_frame2d_page(pages,page,2,2),0);}
            let mut g=core::ptr::null();let mut n=0;
            assert_eq!(egret_world3d_stage_batch(world,batch.as_ptr(),batch.len(),&mut g,&mut n),0);
            let decode=|p:&[u8],out:&mut _|egret_world3d_decode_composable_resident(world,pages,p.as_ptr(),p.len(),320,192,out);
            assert_eq!(decode(&packet,&mut out),0);
            assert_eq!(slice::from_raw_parts(egret_world3d_get_uv_transform(world,0),6),&[2.,0.,0.1,0.,1.,0.]);
            assert!(egret_world3d_get_uv_transform(world,1).is_null());
            let row=&*egret_world3d_get_billboard(world,2);assert_eq!((row.rotation,row.flags),(0.25,1));
            assert!(egret_world3d_get_billboard(world,0).is_null());
            assert_eq!(slice::from_raw_parts(egret_world3d_get_billboard_basis(world,0),9),&[1.,0.,0.,0.,1.,0.,0.,0.,1.]);
            assert!(egret_world3d_get_billboard_basis(world,1).is_null());assert!(egret_world3d_get_billboard_basis(world,2).is_null());
            egret_world3d_finish_resident(world,1);
            assert_eq!(decode(&plain,&mut out),0);
            assert!(egret_world3d_get_uv_transform(world,0).is_null());assert!(egret_world3d_get_billboard(world,2).is_null());
            assert!(egret_world3d_get_billboard_basis(world,0).is_null());
            let mirror=composable_surface_extensions_fixture(40,None,1,true);let batch=batch_packet(40,0,1,17);
            egret_world3d_finish_resident(world,1);
            assert_eq!(egret_world3d_stage_batch(world,batch.as_ptr(),batch.len(),&mut g,&mut n),0);
            assert_eq!(decode(&mirror,&mut out),0);
            assert_eq!(slice::from_raw_parts(egret_world3d_get_billboard_basis(world,1),9),&[0.,1.,0.,-1.,0.,0.,0.,0.,1.]);
            assert_eq!(decode(&mirror[..12],&mut out),1);
            assert!(egret_world3d_get_uv_transform(world,0).is_null());assert!(egret_world3d_get_billboard_basis(world,1).is_null());
            egret_world3d_reset_resident(world);assert!(egret_world3d_get_billboard(world,2).is_null());
            egret_world3d_destroy(world);egret_frame2d_destroy(pages);
        }
    }
    #[test]
    fn composable_v14_borrowed_advanced_atlas_and_masks_clear_and_share_target_budget(){
        use crate::world_frame::tests::{batch_packet,composable_advanced_shadow_fixture,composable_lighting_fixture};
        let world=egret_world3d_create();let pages=egret_frame2d_create();let mut out=EgretDecoded3D::default();
        let reset=composable_advanced_shadow_fixture(38,None,1,1);
        let delta=composable_lighting_fixture(39,Some(38),0);
        let batch=batch_packet(38,0,1,17);
        unsafe{
            assert!(egret_world3d_composable_version()>=14);
            assert_eq!(core::mem::size_of::<EgretAdvancedShadow3D>(),60);
            assert_eq!(core::mem::size_of::<EgretAdvancedShadowTile3D>(),76);
            for page in [7,8,9,10]{assert_eq!(egret_frame2d_page(pages,page,2,2),0);}
            let stage=||{let mut g=core::ptr::null();let mut n=0;assert_eq!(egret_world3d_stage_batch(world,batch.as_ptr(),batch.len(),&mut g,&mut n),0);};
            let decode=|packet:&[u8],width,height,out:&mut _|egret_world3d_decode_composable_resident(world,pages,packet.as_ptr(),packet.len(),width,height,out);
            stage();assert_eq!(decode(&reset,2048,2048,&mut out),1);
            assert!(egret_world3d_get_advanced_shadow(world).is_null());
            assert!(egret_world3d_get_advanced_shadow_tile(world,0).is_null());
            assert_eq!(egret_world3d_get_advanced_shadow_mask(world,0),-1);
            stage();assert_eq!(decode(&reset,320,192,&mut out),0);
            let atlas=&*egret_world3d_get_advanced_shadow(world);
            assert_eq!((atlas.kind,atlas.atlas_size,atlas.tile_count,atlas.main_point_index,atlas.mirror_point_index),(1,1024,2,u32::MAX,u32::MAX));
            assert_eq!(atlas.cascade_splits,[10.,20.,0.,0.]);
            let tile=&*egret_world3d_get_advanced_shadow_tile(world,1);
            assert_eq!(tile.matrix[0],1.);assert_eq!(tile.radius_pixels,2.);
            assert!(egret_world3d_get_advanced_shadow_tile(world,2).is_null());
            assert_eq!((0..5).map(|i|egret_world3d_get_advanced_shadow_mask(world,i)).collect::<Vec<_>>(),[3,2,0,0,-1]);
            assert!(egret_world3d_get_shadow(world).is_null());
            assert_eq!((0..4).map(|i|egret_world3d_get_draw_shadow(world,i)).collect::<Vec<_>>(),[3,3,2,0]);
            egret_world3d_finish_resident(world,1);
            assert_eq!(decode(&delta,320,192,&mut out),0);
            assert!(egret_world3d_get_advanced_shadow(world).is_null());
            assert_eq!(egret_world3d_get_advanced_shadow_mask(world,0),-1);
            egret_world3d_finish_resident(world,1);
            let point=composable_advanced_shadow_fixture(40,None,1,2);
            let point_batch=batch_packet(40,0,1,17);let mut g=core::ptr::null();let mut n=0;
            assert_eq!(egret_world3d_stage_batch(world,point_batch.as_ptr(),point_batch.len(),&mut g,&mut n),0);
            assert_eq!(decode(&point,320,192,&mut out),0);
            let atlas=&*egret_world3d_get_advanced_shadow(world);assert_eq!((atlas.kind,atlas.tile_count,atlas.main_point_index),(2,4,0));
            assert_eq!(decode(&point[..12],320,192,&mut out),1);
            assert!(egret_world3d_get_advanced_shadow(world).is_null());assert_eq!(egret_world3d_get_advanced_shadow_mask(world,0),-1);
            egret_world3d_reset_resident(world);assert!(egret_world3d_get_advanced_shadow_tile(world,0).is_null());
            egret_world3d_destroy(world);egret_frame2d_destroy(pages);
        }
    }
    #[test]
    fn composable_v3_shadow_descriptor_and_combined_hud_budget_are_bounded() {
        use crate::world_frame::tests::{batch_packet,composable_shadow_fixture,composable_lighting_fixture};
        let world=egret_world3d_create();let pages=egret_frame2d_create();let mut out=EgretDecoded3D::default();
        let reset=composable_shadow_fixture(38,None,1);let delta=composable_lighting_fixture(39,Some(38),0);
        let batch=batch_packet(38,0,1,17);
        unsafe {
            assert!(egret_world3d_composable_version()>=3);assert_eq!(core::mem::size_of::<EgretShadow3D>(),80);
            for page in [7,8,9,10] {assert_eq!(egret_frame2d_page(pages,page,2,2),0);}
            let stage=|| {let mut g=core::ptr::null();let mut n=0;assert_eq!(egret_world3d_stage_batch(world,batch.as_ptr(),batch.len(),&mut g,&mut n),0);};
            let decode=|packet:&[u8],width,height,out:&mut _|egret_world3d_decode_composable_resident(world,pages,packet.as_ptr(),packet.len(),width,height,out);
            // Two 16 MiB HUD auxiliary planes fit without a shadow, not beside it.
            stage();assert_eq!(decode(&reset,2048,2048,&mut out),1);
            assert!(egret_world3d_get_shadow(world).is_null());assert_eq!(egret_world3d_get_draw_shadow(world,0),-1);
            let mut basic=reset.clone();let hud=u32::from_le_bytes(basic[8..12].try_into().unwrap())as usize;
            basic.truncate(basic.len()-hud);basic[8..12].copy_from_slice(&24u32.to_le_bytes());
            for word in [u32::from_le_bytes(*b"EGR2"),38,320,192,0,0] {basic.extend(word.to_le_bytes());}
            stage();assert_eq!(decode(&basic,4096,2048,&mut out),1,"EGR2 must charge the same world shadow budget");
            stage();assert_eq!(decode(&reset,320,192,&mut out),0);
            let shadow=&*egret_world3d_get_shadow(world);assert_eq!(shadow.map_size,128);assert_eq!([shadow.bias,shadow.normal_bias,shadow.radius],[0.001,0.02,1.]);
            assert_eq!(shadow.matrix[0],1.);assert_eq!((0..5).map(|i|egret_world3d_get_draw_shadow(world,i)).collect::<Vec<_>>(),[3,1,2,0,9]);
            assert_eq!(egret_world3d_get_draw_shadow(world,5),-1);
            egret_world3d_finish_resident(world,1);assert_eq!(decode(&delta,320,192,&mut out),0);
            assert!(egret_world3d_get_shadow(world).is_null());assert_eq!(egret_world3d_get_draw_shadow(world,0),0);
            egret_world3d_reset_resident(world);assert_eq!(egret_world3d_get_draw_shadow(world,0),-1);
            egret_frame2d_destroy(pages);egret_world3d_destroy(world);
        }
    }

    #[test]
    fn composable_v2_lighting_descriptor_is_current_and_bounded_by_its_frame() {
        use crate::world_frame::tests::{batch_packet, composable_lighting_fixture, composable_material_fixture};
        let world = egret_world3d_create();
        let pages = egret_frame2d_create();
        let mut out = EgretDecoded3D::default();
        let reset = composable_lighting_fixture(38, None, 1);
        let delta = composable_lighting_fixture(39, Some(38), 0);
        let plain = composable_material_fixture(40, Some(39), 0);
        let batch = batch_packet(38, 0, 1, 17);
        unsafe {
            assert!(egret_world3d_composable_version()>=3);
            assert_eq!(core::mem::size_of::<EgretLighting3D>(), 268);
            for page in [7, 8, 9, 10] {
                assert_eq!(egret_frame2d_page(pages, page, 2, 2), 0);
            }
            let mut geometry = core::ptr::null();
            let mut count = 0;
            assert_eq!(egret_world3d_stage_batch(world, batch.as_ptr(), batch.len(), &mut geometry, &mut count), 0);
            let decode = |packet: &[u8], out: &mut _| egret_world3d_decode_composable_resident(
                world, pages, packet.as_ptr(), packet.len(), 320, 192, out);
            assert_eq!(decode(&reset, &mut out), 0);
            let lighting = &*egret_world3d_get_lighting(world);
            assert_eq!(lighting.fog_density, 0.02);
            assert_eq!(lighting.fill_direction, [0., 1., 0.]);
            assert_eq!(lighting.fill_color, [1., 0.8, 0.6]);
            assert_eq!(lighting.point_count, 1);
            assert_eq!(lighting.points[0], [0., 2., 1., 8., 0.5, 0.6, 0.7]);
            assert_eq!(lighting.points[1], [0.; 7], "unused point rows are zero");
            assert_eq!(egret_world3d_get_draw_fog(world, 0), 1);
            assert_eq!(egret_world3d_get_draw_fog(world, 1), 0);
            assert_eq!(egret_world3d_get_draw_fog(world, 2), 1);
            assert_eq!(egret_world3d_get_draw_fog(world, 4), -1);
            egret_world3d_finish_resident(world, 1);
            assert_eq!(decode(&delta, &mut out), 0);
            egret_world3d_finish_resident(world, 1);
            assert_eq!(decode(&plain, &mut out), 0);
            assert!(egret_world3d_get_lighting(world).is_null());
            assert_eq!(egret_world3d_get_draw_fog(world, 0), 0);
            egret_world3d_finish_resident(world, 0);
            assert_eq!(decode(&delta[..20], &mut out), 1);
            assert!(egret_world3d_get_lighting(world).is_null());
            assert_eq!(egret_world3d_get_draw_fog(world, 0), -1);
            // Refused and abandoned submissions never change the confirmed predecessor.
            assert_eq!(decode(&plain, &mut out), 0);
            egret_world3d_reset_resident(world);
            assert!(egret_world3d_get_lighting(world).is_null());
            assert_eq!(egret_world3d_get_draw_fog(world, 0), -1);
            egret_frame2d_destroy(pages);
            egret_world3d_destroy(world);
        }
    }

    #[test]
    fn coded_world_hud_requires_independent_decoder_and_retains_identity(){
        use crate::world_frame::tests::{batch_packet,composable_material_fixture};
        let world=egret_world3d_create();let pages=egret_frame2d_create();let mut out=EgretDecoded3D::default();
        let wrap=|mut world:Vec<u8>,frame_id:u32|{
            let n=u32::from_le_bytes(world[8..12].try_into().unwrap())as usize;
            world.truncate(world.len()-n);
            let tail:Vec<u8>=[0x31524243u32,frame_id,48,24,0,0,0x32524745,frame_id,320,192,0,0].iter().flat_map(|v|v.to_le_bytes()).collect();
            world[8..12].copy_from_slice(&(tail.len() as u32).to_le_bytes());world.extend(tail);world
        };
        let reset=wrap(composable_material_fixture(38,None,1),38);
        let bad=wrap(composable_material_fixture(39,Some(38),0),37);
        let plain=composable_material_fixture(39,Some(38),0);
        unsafe{
            for page in [7,8,9,10]{assert_eq!(egret_frame2d_page(pages,page,2,2),0);}
            let stage=||{
                let batch=batch_packet(38,0,1,17);let mut geometries=core::ptr::null();let mut n=0;
                assert_eq!(egret_world3d_stage_batch(world,batch.as_ptr(),batch.len(),&mut geometries,&mut n),0);
            };
            let decode=|p:&[u8],out:&mut _|egret_world3d_decode_composable_coded_resident(world,pages,p.as_ptr(),p.len(),320,192,out);
            stage();assert_eq!(egret_world3d_decode_composable_resident(world,pages,reset.as_ptr(),reset.len(),320,192,&mut out),1);
            assert!(egret_world3d_get_project_hud(world).is_null());
            stage();assert_eq!(decode(&reset,&mut out),0);
            assert!(!egret_world3d_get_project_hud(world).is_null());
            egret_world3d_finish_resident(world,1);
            assert_eq!(decode(&bad,&mut out),1);
            assert!(egret_world3d_get_project_hud(world).is_null());
            assert_eq!(egret_world3d_decode_composable_resident(world,pages,plain.as_ptr(),plain.len(),320,192,&mut out),0);
            egret_world3d_reset_resident(world);
            egret_world3d_destroy(world);egret_frame2d_destroy(pages);
        }
    }
    #[test]
    fn layered_world_hud_requires_live_exact_layer_owner_without_republishing_failed_world(){
        use crate::world_frame::tests::{batch_packet,composable_material_fixture};
        use crate::project_layer_ffi::*;
        let world=egret_world3d_create();let pages=egret_frame2d_create();let cache=egret_layers2d_create();
        let mut out=EgretDecoded3D::default();let mut count=99;
        let wrap=|mut world:Vec<u8>,revision:u32|{
            let n=u32::from_le_bytes(world[8..12].try_into().unwrap())as usize;
            let body=world.split_off(world.len()-n);
            let total=24+72+n;let mut tail=Vec::new();
            for v in [0x3252464c,total as u32,n as u32,1,0,0,1,revision,0,0]{tail.extend(v.to_le_bytes());}
            for v in [4f32,5.,16.,12.]{tail.extend(v.to_le_bytes());}
            tail.extend([0;40]);tail.extend(body);world[8..12].copy_from_slice(&(total as u32).to_le_bytes());world.extend(tail);world
        };
        let reset=wrap(composable_material_fixture(38,None,1),1);
        let bad=wrap(composable_material_fixture(39,Some(38),0),2);
        let plain=composable_material_fixture(39,Some(38),0);
        unsafe{
            for page in [7,8,9,10]{assert_eq!(egret_frame2d_page(pages,page,2,2),0);}
            let stage=||{
                let batch=batch_packet(38,0,1,17);let mut geometries=core::ptr::null();let mut n=0;
                assert_eq!(egret_world3d_stage_batch(world,batch.as_ptr(),batch.len(),&mut geometries,&mut n),0);
            };
            let decode=|p:&[u8],out:&mut _|egret_world3d_decode_composable_layered_resident(world,pages,cache,p.as_ptr(),p.len(),320,192,out);
            stage();assert_eq!(egret_world3d_decode_composable_resident(world,pages,reset.as_ptr(),reset.len(),320,192,&mut out),1);
            stage();assert_eq!(decode(&reset,&mut out),2);
            assert!(egret_world3d_get_layered_hud(world,&mut count).is_null());assert_eq!(count,0);
            let bake:Vec<u8>=[0x314b424cu32,48,1,1,24,0,0x32524745,1,16,16,0,0].iter().flat_map(|v|v.to_le_bytes()).collect();
            let mut info=EgretLayerBake2D::default();let mut nested=EgretProjectFrame2D::default();let mut retired=EgretLayerKey2D::default();
            assert_eq!(egret_layers2d_begin_bake(cache,pages,bake.as_ptr(),bake.len(),0,64*1024*1024,&mut info,&mut nested),0);
            assert_eq!(egret_layers2d_finish_bake(cache,info.key,1,&mut retired),0);
            stage();assert_eq!(decode(&reset,&mut out),0);
            assert!(!egret_world3d_get_project_hud(world).is_null());
            assert!(!egret_world3d_get_layered_hud(world,&mut count).is_null());assert_eq!(count,1);
            egret_world3d_finish_resident(world,1);
            assert_eq!(decode(&bad,&mut out),2);
            assert!(egret_world3d_get_layered_hud(world,&mut count).is_null());assert_eq!(count,0);
            assert_eq!(decode(&plain,&mut out),0,"refused layer never publishes world candidate");
            assert!(egret_world3d_get_layered_hud(world,&mut count).is_null());
            egret_world3d_reset_resident(world);
            assert!(egret_world3d_get_layered_hud(world,&mut count).is_null());
            egret_world3d_destroy(world);egret_frame2d_destroy(pages);egret_layers2d_destroy(cache);
        }
    }

    #[test]
    fn composable_resident_decoder_owns_candidate_modes_and_project_hud() {
        use crate::world_frame::tests::{batch_packet, composable_material_fixture};
        let world = egret_world3d_create();
        let pages = egret_frame2d_create();
        let mut out = EgretDecoded3D::default();
        let reset = composable_material_fixture(38, None, 1);
        let delta = composable_material_fixture(39, Some(38), 0);
        let batch = batch_packet(38, 0, 1, 17);
        unsafe {
            let mut cutoff = 42f32;
            let stage = || {
                let mut geometry = core::ptr::null();
                let mut count = 0;
                assert_eq!(egret_world3d_stage_batch(world, batch.as_ptr(), batch.len(), &mut geometry, &mut count), 0);
                assert_eq!(count, 1);
            };
            let decode = |packet: &[u8], out: &mut _| egret_world3d_decode_composable_resident(
                world, pages, packet.as_ptr(), packet.len(), 320, 192, out);
            assert!(egret_world3d_composable_version()>=3);
            for page in [7, 8, 9] {
                assert_eq!(egret_frame2d_page(pages, page, 2, 2), 0);
            }
            stage();
            assert_eq!(egret_world3d_decode_mixed_resident(world, pages, reset.as_ptr(), reset.len(), 320, 192, &mut out), 1);
            assert!(out.draws.is_null());
            stage();
            assert_eq!(decode(&reset, &mut out), 2, "missing HUD page");
            assert!(egret_world3d_get_project_hud(world).is_null());
            assert_eq!(egret_world3d_get_material_modes(world, 0, &mut cutoff), -1);
            assert_eq!(cutoff, 0.);
            assert_eq!(egret_frame2d_page(pages, 10, 2, 2), 0);
            assert_eq!(decode(&reset, &mut out), 1, "rejected attempt consumed staged geometry");
            stage();
            assert_eq!(decode(&reset, &mut out), 0);
            assert_eq!(out.draw_count, 4);
            let hud = &*egret_world3d_get_project_hud(world);
            assert_eq!(hud.clear_rgba[3], 0);
            assert_eq!(hud.command_count, 3);
            assert_eq!(egret_world3d_get_material_modes(world, 0, &mut cutoff), 1);
            assert!((cutoff - 0.5).abs() < 1e-6);
            assert_eq!(egret_world3d_get_material_modes(world, 1, &mut cutoff), 0);
            assert_eq!(cutoff, 0.);
            assert_eq!(egret_world3d_get_material_modes(world, 3, &mut cutoff), 2 | 4);
            assert_eq!(egret_world3d_get_material_modes(world, 4, &mut cutoff), -1);
            assert_eq!(egret_world3d_get_material_modes(world, 0, core::ptr::null_mut()), -1);
            let mut joint_count = 0;
            assert!(!egret_world3d_get_palette(world, 1, &mut joint_count).is_null());
            assert_eq!(joint_count, 1);
            assert!(!egret_world3d_get_instances(world, 0).is_null());
            assert!(egret_world3d_get_instances(world, 1).is_null());
            egret_world3d_finish_resident(world, 0);
            assert_eq!(decode(&delta, &mut out), 4);
            assert!(egret_world3d_get_project_hud(world).is_null());
            assert_eq!(egret_world3d_get_material_modes(world, 3, &mut cutoff), -1);
            stage();
            assert_eq!(decode(&reset, &mut out), 0);
            egret_world3d_finish_resident(world, 1);
            assert_eq!(decode(&delta, &mut out), 0);
            egret_world3d_reset_resident(world);
            assert!(egret_world3d_get_project_hud(world).is_null());
            assert_eq!(egret_world3d_get_material_modes(world, 0, &mut cutoff), -1);
            assert_eq!(decode(&delta, &mut out), 4);
            egret_world3d_destroy(world);
            egret_frame2d_destroy(pages);
        }
    }

    #[test]
    fn advanced_depth_is_independent_from_blend_and_clears_on_refusal() {
        let world=egret_world3d_create();let pages=egret_frame2d_create();let mut out=EgretDecoded3D::default();
        let batch=crate::world_frame::tests::batch_packet(38,0,1,17);
        let mut packet=crate::world_frame::tests::mixed_material_fixture(38,None,1);
        packet[..4].copy_from_slice(b"E3DB");let at=packet.len()-24-2*132+92;
        packet[at..at+4].copy_from_slice(&((0x7fffffu32<<8)|4|64|128).to_le_bytes());
        unsafe {
            assert_eq!(egret_world3d_get_depth_write(world,0),-1);
            for page in [7,8,9] {assert_eq!(egret_frame2d_page(pages,page,2,2),0);}
            let mut geometry=core::ptr::null();let mut count=0;
            assert_eq!(egret_world3d_stage_batch(world,batch.as_ptr(),batch.len(),&mut geometry,&mut count),0);
            assert_eq!(egret_world3d_decode_composable_resident(world,pages,packet.as_ptr(),packet.len(),320,192,&mut out),0);
            assert_eq!((0..4).map(|i|egret_world3d_get_depth_write(world,i)).collect::<Vec<_>>(),[1,1,0,-1]);
            egret_world3d_finish_resident(world,0);
            assert_eq!(egret_world3d_decode_composable_resident(world,pages,packet.as_ptr(),packet.len(),320,192,&mut out),1);
            assert_eq!(egret_world3d_get_depth_write(world,0),-1);
            egret_world3d_destroy(world);egret_frame2d_destroy(pages);
        }
    }

    #[test]
    fn mixed_material_decode_uses_separate_admission_and_keeps_legacy_descriptors() {
        let world=egret_world3d_create();
        let pages=egret_frame2d_create();
        let batch=crate::world_frame::tests::batch_packet(38,0,1,17);
        let reset=crate::world_frame::tests::mixed_material_fixture(38,None,1);
        let delta=crate::world_frame::tests::mixed_material_fixture(39,Some(38),0);
        let mut out=EgretDecoded3D::default();
        unsafe {
            let mut opacity=0.;
            let decode=|input:&[u8], out:&mut _| egret_world3d_decode_mixed_resident(
                world,pages,input.as_ptr(),input.len(),320,192,out);
            for page in [7,8,9] {assert_eq!(egret_frame2d_page(pages,page,2,2),0);}
            let stage=|| {
                let mut geometry=core::ptr::null(); let mut count=0;
                assert_eq!(egret_world3d_stage_batch(world,batch.as_ptr(),batch.len(),&mut geometry,&mut count),0);
                assert_eq!(count,1);
            };
            assert_eq!(egret_world3d_mixed_materials_version(),1);
            stage();
            assert_eq!(egret_world3d_decode_resident(world,pages,reset.as_ptr(),reset.len(),320,192,&mut out),1);
            assert!(out.draws.is_null());
            assert_eq!(egret_world3d_get_blend(world,0,&mut opacity),-1);
            stage(); assert_eq!(decode(&reset,&mut out),0);
            assert_eq!(out.draw_count,3);
            assert_eq!(egret_world3d_get_blend(world,0,&mut opacity),0);
            assert_eq!(opacity,1.);
            assert_eq!(egret_world3d_get_blend(world,1,&mut opacity),1);
            assert!((opacity-0.5).abs()<1e-6);
            assert_eq!(egret_world3d_get_blend(world,2,&mut opacity),1);
            assert!((opacity-0.25).abs()<1e-6);
            assert_eq!(egret_world3d_get_blend(world,3,&mut opacity),-1);
            assert_eq!(egret_world3d_get_blend(world,0,core::ptr::null_mut()),-1);
            assert!(!egret_world3d_get_instances(world,0).is_null());
            assert!(egret_world3d_get_instances(world,1).is_null());
            // An abandoned draw cannot establish the predecessor.
            egret_world3d_finish_resident(world,0);
            assert_eq!(decode(&delta,&mut out),4);
            assert_eq!(egret_world3d_get_blend(world,1,&mut opacity),-1);
            assert!(out.draws.is_null());
            stage(); assert_eq!(decode(&reset,&mut out),0);
            egret_world3d_finish_resident(world,1);
            assert_eq!(decode(&delta,&mut out),0);
            let group=&*egret_world3d_get_instances(world,0);
            assert_eq!((group.count,group.matrix_count,group.color_count),(2,0,0));
            assert_eq!(egret_world3d_get_blend(world,2,&mut opacity),1);
            egret_world3d_finish_resident(world,1);
            egret_world3d_reset_resident(world);
            assert_eq!(egret_world3d_get_blend(world,1,&mut opacity),-1);
            assert_eq!(decode(&delta,&mut out),4);
            egret_frame2d_destroy(pages);egret_world3d_destroy(world);
        }
    }

    // Two draws share one mesh; only the first draw references the joint palette.
    fn mixed_fixture() -> Vec<u8> {
        let mut packet = crate::world_frame::tests::pose_fixture(false);
        let hud = packet.split_off(packet.len() - 24);
        let start = packet.len() - 128;
        packet[start + 92..start + 96].copy_from_slice(&1u32.to_le_bytes());
        packet[start + 96..start + 104].fill(0);
        packet[start + 116..start + 128].fill(0);
        let mut rigid = packet[start..].to_vec();
        rigid[104..108].fill(0);
        packet.extend(rigid);
        packet.extend(hud);
        packet[16..20].copy_from_slice(&2u32.to_le_bytes());
        packet
    }

    #[test]
    fn portable_skin_shares_geometry_and_retires_pose_on_failure_or_plain_decode() {
        let packet = mixed_fixture();
        let world = egret_world3d_create();
        let pages = egret_frame2d_create();
        let mut out = EgretDecoded3D::default();
        let mut count = usize::MAX;
        let portable = |bytes: &[u8], out: &mut _| unsafe {
            egret_world3d_decode_portable(world, pages, bytes.as_ptr(), bytes.len(), 320, 192, out)
        };
        unsafe {
            assert_eq!(egret_frame2d_page(pages, 7, 2, 2), 0);
            assert_eq!(portable(&packet, &mut out), 0);
            assert_eq!((out.geometry_count, out.draw_count), (1, 2));
            assert_eq!((*out.geometries).stride, 68);
            let palette = egret_world3d_get_palette(world, 0, &mut count);
            assert_eq!(count, 1);
            assert!(!palette.is_null() && palette.is_aligned());
            assert_eq!(slice::from_raw_parts(palette, 16)[15], 1.);
            for draw in [1, 2, usize::MAX] {
                assert!(egret_world3d_get_palette(world, draw, &mut count).is_null());
                assert_eq!(count, 0);
            }
            let mut bad = packet.clone();
            bad[160 + 4 + 12 + 35] = 1; // A zero-weight shader lane still fetches the fourth joint.
            assert_eq!(portable(&bad, &mut out), 1);
            assert!(out.draws.is_null());
            assert!(egret_world3d_get_palette(world, 0, &mut count).is_null());
            assert_eq!(count, 0);
            assert_eq!(portable(&packet, &mut out), 0);
            assert_eq!(egret_world3d_decode(world, pages, packet.as_ptr(), packet.len(), 320, 192, &mut out), 1);
            assert!(egret_world3d_get_palette(world, 0, &mut count).is_null());
            assert_eq!(count, 0);
            assert_eq!(egret_frame2d_page(pages, 7, 0, 0), 0);
            assert_eq!(portable(&packet, &mut out), 2);
            assert_eq!(egret_frame2d_page(pages, 7, 2, 2), 0);
            assert_eq!(portable(&packet, &mut out), 0);
            egret_frame2d_destroy(pages);
            egret_world3d_destroy(world);
        }
    }

    #[test]
    fn instance_views_survive_refused_submission_but_only_acceptance_reuses_lanes() {
        let world=egret_world3d_create();
        let pages=egret_frame2d_create();
        let batch=crate::world_frame::tests::batch_packet(38,0,1,17);
        let reset=crate::world_frame::tests::instance_fixture(38,None,1,2,0,2,true,0,2);
        let delta=crate::world_frame::tests::instance_fixture(39,Some(38),0,3,2,1,true,2,1);
        let mut out=EgretDecoded3D::default();
        let decode=|bytes:&[u8],out:&mut _| unsafe {
            egret_world3d_decode_resident(world,pages,bytes.as_ptr(),bytes.len(),320,192,out)
        };
        unsafe {
            for page in [7,8,9] {assert_eq!(egret_frame2d_page(pages,page,2,2),0);}
            let stage=|| {
                let mut geometry=core::ptr::null(); let mut count=0;
                assert_eq!(egret_world3d_stage_batch(world,batch.as_ptr(),batch.len(),&mut geometry,&mut count),0);
                assert_eq!(count,1);
            };
            assert_eq!(decode(&delta,&mut out),4);
            assert!(egret_world3d_get_instances(world,0).is_null());
            stage();
            assert_eq!(decode(&reset,&mut out),0);
            let first=&*egret_world3d_get_instances(world,0);
            assert_eq!((first.group_id,first.count,first.matrix_count,first.color_count),(123,2,2,2));
            assert!(!first.matrices.is_null() && !first.colors.is_null());
            assert_eq!(slice::from_raw_parts(first.matrices,32)[28],2.);
            assert!(egret_world3d_get_instances(world,1).is_null());
            egret_world3d_finish_resident(world,0);
            // The borrowed decoded view still has its lifetime after refusal.
            assert_eq!(slice::from_raw_parts(first.matrices,32)[28],2.);
            assert_eq!(decode(&delta,&mut out),4);
            assert!(egret_world3d_get_instances(world,0).is_null());
            stage();
            assert_eq!(decode(&reset,&mut out),0);
            egret_world3d_finish_resident(world,1);
            assert_eq!(decode(&delta,&mut out),0);
            let row=&*egret_world3d_get_instances(world,0);
            assert_eq!((row.count,row.matrix_start,row.matrix_count,row.color_start,row.color_count),(3,2,1,2,1));
            assert_eq!(slice::from_raw_parts(row.matrices,48)[44],3.);
            egret_world3d_finish_resident(world,0);
            assert_eq!(slice::from_raw_parts(row.matrices,48)[44],3.);
            assert_eq!(decode(&delta,&mut out),0);
            egret_world3d_finish_resident(world,1);
            assert_eq!(decode(&delta,&mut out),4);
            egret_world3d_reset_resident(world);
            assert!(egret_world3d_get_instances(world,0).is_null());
            assert_eq!(decode(&delta,&mut out),4);
            egret_frame2d_destroy(pages);
            egret_world3d_destroy(world);
        }
    }

    #[test]
    fn resident_decoding_requires_ack_and_prunes_only_after_acceptance() {
        let word = |bytes: &mut [u8], offset: usize, value: u32| {
            bytes[offset..offset + 4].copy_from_slice(&value.to_le_bytes());
        };
        let frame_id = |packet: &mut [u8], id| {
            word(packet, 4, id);
            let hud_id = packet.len() - 24 + 4;
            word(packet, hud_id, id);
        };
        let mut full = mixed_fixture();
        frame_id(&mut full, 37);
        let mut delta = crate::world_frame::tests::pose_fixture(true);
        let draw = delta.len() - 24 - 128;
        word(&mut delta, draw + 92, 1);
        delta[draw + 96..draw + 104].fill(0);
        delta[draw + 116..draw + 128].fill(0);
        let world = egret_world3d_create();
        let pages = egret_frame2d_create();
        let mut out = EgretDecoded3D::default();
        let decode = |b: &[u8], out: &mut _| unsafe {
            egret_world3d_decode_resident(world, pages, b.as_ptr(), b.len(), 320, 192, out)
        };
        unsafe {
            egret_frame2d_page(pages, 7, 2, 2);
            assert_eq!(decode(&delta, &mut out), 4);
            assert_eq!(decode(&full, &mut out), 0);
            assert_eq!(decode(&delta, &mut out), 4); // Full candidate never consumed.
            egret_world3d_finish_resident(world, 1);
            assert_eq!(decode(&delta, &mut out), 4);
            assert_eq!(decode(&full, &mut out), 0);
            egret_world3d_finish_resident(world, 1);
            assert_eq!(decode(&delta, &mut out), 0);
            assert_eq!((out.geometry_count, out.draw_count), (0, 1));
            egret_world3d_finish_resident(world, 0);
            assert_eq!(decode(&delta, &mut out), 0); // Reject preserved frame 37.
            egret_world3d_finish_resident(world, 1);
            assert_eq!(decode(&delta, &mut out), 4);
            frame_id(&mut delta, 39);
            word(&mut delta, 160, 38);
            let mut invalid = delta.clone();
            word(&mut invalid, draw + 96, 1);
            assert_eq!(decode(&invalid, &mut out), 1);
            assert_eq!(decode(&delta, &mut out), 0);
            egret_world3d_finish_resident(world, 1);
            let mut empty = delta[..168].to_vec();
            word(&mut empty, 16, 0);
            word(&mut empty, 160, 39);
            word(&mut empty, 164, 0);
            empty.extend(&delta[delta.len()-24..]);
            frame_id(&mut empty, 40);
            assert_eq!(decode(&empty, &mut out), 0);
            egret_world3d_finish_resident(world, 1);
            frame_id(&mut delta, 41);
            word(&mut delta, 160, 40);
            assert_eq!(decode(&delta, &mut out), 4); // Live draw list retired mesh 17.
            frame_id(&mut full, 40);
            // A zero-weight lane still indexes joint 1. Publish the two-joint
            // full frame, then refuse a delta that only supplies one matrix.
            full[160 + 4 + 12 + 35] = 1;
            let pose = full.len() - 24 - 256 - 68;
            let bone = full[pose+4..pose+68].to_vec();
            full.splice(pose+68..pose+68, bone);
            word(&mut full, 160, 132);
            word(&mut full, pose, 2);
            assert_eq!(decode(&full, &mut out), 0);
            egret_world3d_finish_resident(world, 1);
            assert_eq!(decode(&delta, &mut out), 1);
            egret_world3d_reset_resident(world);
            assert_eq!(decode(&delta, &mut out), 4);
            egret_world3d_destroy(world);
            egret_frame2d_destroy(pages);
        }
    }

    #[test]
    fn batched_skin_and_materials_commit_together_and_rejections_release_only_the_candidate() {
        use crate::world_frame::tests::{batch_packet, resident_frame};
        let world = egret_world3d_create();
        let pages = egret_frame2d_create();
        let mut out = EgretDecoded3D::default();
        let stage = |b: &[u8]| unsafe {
            let mut count = 100;
            let mut geometries = core::ptr::null();
            let status = egret_world3d_stage_batch(world, b.as_ptr(), b.len(), &mut geometries, &mut count);
            if status == 0 {
                assert_eq!(count, 1);
                assert_eq!((*geometries).stride, 68);
                assert_eq!((*geometries).vertices, b[36..].as_ptr());
            } else {
                assert_eq!(count, 0);
                assert!(geometries.is_null());
            }
            status
        };
        let decode = |b: &[u8], out: &mut _| unsafe {
            egret_world3d_decode_resident(world, pages, b.as_ptr(), b.len(), 320, 192, out)
        };
        let batch = batch_packet(38, 0, 1, 17);
        let reset = resident_frame(true, 1);
        let mut next = resident_frame(false, 0);
        next[4..8].copy_from_slice(&39u32.to_le_bytes());
        let hud_id = next.len() - 20;
        next[hud_id..hud_id+4].copy_from_slice(&39u32.to_le_bytes());
        next[164..168].copy_from_slice(&38u32.to_le_bytes());
        unsafe {
            for page in [7, 8] { assert_eq!(egret_frame2d_page(pages, page, 2, 2), 0); }
            assert_eq!(stage(&batch), 0);
            assert_eq!(decode(&reset, &mut out), 2); // Missing normal-view source.
            assert_eq!(egret_frame2d_page(pages, 9, 2, 2), 0);
            assert_eq!(decode(&reset, &mut out), 1); // Every final attempt consumes staged uploads.
            assert_eq!(stage(&batch), 0);
            assert_eq!(stage(&batch), 1); // Duplicate ordinal rolls back the whole candidate.
            assert_eq!(decode(&reset, &mut out), 1);
            assert_eq!(stage(&batch), 0);
            egret_world3d_discard_batches(world);
            assert_eq!(decode(&reset, &mut out), 1);
            assert_eq!(stage(&batch), 0);
            assert_eq!(decode(&reset, &mut out), 0);
            assert_eq!((out.draw_count, out.geometry_count), (1, 0));
            let material = &*egret_world3d_get_material(world, 0);
            assert_eq!((material.vertex_colors, material.normal_page, material.metal_rough_page), (1, 9, 8));
            assert_eq!(material.emissive, [2., 0., 0.]);
            assert_eq!(material.normal_scale, [1., 0.5]);
            assert!(egret_world3d_get_material(world, 1).is_null());
            egret_world3d_finish_resident(world, 0);
            assert_eq!(decode(&next, &mut out), 4);
            assert!(egret_world3d_get_material(world, 0).is_null());
            assert_eq!(stage(&batch), 0);
            assert_eq!(decode(&reset, &mut out), 0);
            egret_world3d_finish_resident(world, 1);
            assert_eq!(decode(&next, &mut out), 0);
            egret_world3d_finish_resident(world, 0);
            let mut bad_joint = batch.clone();
            bad_joint[36 + 35] = 1;
            assert_eq!(stage(&bad_joint), 0);
            assert_eq!(decode(&reset, &mut out), 1);
            assert_eq!(decode(&next, &mut out), 0); // Accepted frame 38 survived the bad reset.
            egret_world3d_reset_resident(world);
            assert_eq!(decode(&next, &mut out), 4);
            assert_eq!(stage(&batch), 0);
            assert_eq!(decode(&reset, &mut out), 0);
            egret_world3d_destroy(world);
            egret_frame2d_destroy(pages);
        }
    }

    #[test]
    fn hidden_stream_geometry_survives_only_an_opted_in_delta_until_reset() {
        use crate::world_frame::tests::{batch_packet, resident_frame};
        let world = egret_world3d_create();
        let pages = egret_frame2d_create();
        let mut out = EgretDecoded3D::default();
        let frame = |id: u32, base: u32, flags: u32, count: u32, visible: bool| {
            let mut packet = resident_frame(flags & 1 != 0, count);
            if !visible {
                let hud = packet.split_off(packet.len() - 24);
                packet.truncate(176);
                packet[16..20].fill(0); // no draws or extended lights
                packet[172..176].fill(0); // no palettes
                packet.extend(hud);
            }
            let hud_id = packet.len() - 20;
            for (at, value) in [(4,id),(160,flags),(164,base),(hud_id,id)] {
                packet[at..at+4].copy_from_slice(&value.to_le_bytes());
            }
            packet
        };
        let apply = |b: Vec<u8>, out: &mut _| unsafe {
            let result = egret_world3d_decode_resident(world, pages, b.as_ptr(), b.len(), 320, 192, out);
            egret_world3d_finish_resident(world, u32::from(result == 0));
            result
        };
        let batch = batch_packet(38, 0, 1, 17);
        unsafe {
            for page in [7, 8, 9] { egret_frame2d_page(pages, page, 2, 2); }
            let mut count = 0;
            let mut definitions = core::ptr::null();
            assert_eq!(egret_world3d_stage_batch(world, batch.as_ptr(), batch.len(), &mut definitions, &mut count), 0);
            assert_eq!(apply(frame(38,0,3,1,true), &mut out), 0);
            assert_eq!(apply(frame(39,38,2,0,false), &mut out), 0);
            assert_eq!(apply(frame(40,39,2,0,true), &mut out), 0);
            assert_eq!((out.geometry_count,out.draw_count),(0,1));
            assert_eq!(apply(frame(41,40,0,0,false), &mut out), 0);
            assert_eq!(apply(frame(42,41,2,0,true), &mut out), 4);
            assert_eq!(egret_world3d_stage_batch(world,batch.as_ptr(),batch.len(),&mut definitions,&mut count), 0);
            assert_eq!(apply(frame(38,0,3,1,true), &mut out), 0);
            assert_eq!(apply(frame(43,0,3,0,false), &mut out), 0);
            assert_eq!(apply(frame(44,43,2,0,true), &mut out), 4);
            egret_world3d_destroy(world);
            egret_frame2d_destroy(pages);
        }
    }

    #[test]
    fn portable_profile_rejects_material_channels_and_nonportable_packet_forms() {
        let packet = mixed_fixture();
        let draw = packet.len() - 24 - 256;
        for (offset, value) in [(draw + 92, 3u32), (draw + 96, 1), (draw + 100, 1),
            (draw + 116, 1.0f32.to_bits())] {
            let mut bad = packet.clone();
            bad[offset..offset + 4].copy_from_slice(&value.to_le_bytes());
            let world = WorldFrame::parse(&bad).expect("valid Android draw");
            assert!(!world.supports_portable());
        }
        let delta = crate::world_frame::tests::pose_fixture(true);
        assert!(!WorldFrame::parse(&delta).unwrap().supports_portable());
        let mut extended_hud = packet.clone();
        let hud_magic = extended_hud.len() - 24;
        extended_hud[hud_magic + 3] = b'3';
        assert!(!WorldFrame::parse(&extended_hud).unwrap().supports_portable());
    }
}

/// Copy the current optional linear fog distances. 1 present, 0 absent, -1 invalid.
#[no_mangle]
pub unsafe extern "C" fn egret_world3d_get_linear_fog(world:*const EgretWorld3D,out:*mut f32)->i32{
    crate::ffi_guard(-1, || unsafe {
        let Some(state)=world.as_ref() else{return -1;};if out.is_null(){return -1;}
        let present=state.linear_fog.is_some();let values=state.linear_fog.unwrap_or([0.;2]);
        core::ptr::copy_nonoverlapping(values.as_ptr(),out,2);i32::from(present)
    })
}
/// Copy the inverse sky camera matrices and background-only intensity.
#[no_mangle]
pub unsafe extern "C" fn egret_world3d_get_sky(world:*const EgretWorld3D,out:*mut crate::world_frame::fog_sky::SkyCubeDescriptor)->i32{
    crate::ffi_guard(-1, || unsafe {
        let Some(state)=world.as_ref() else{return -1;};if out.is_null(){return -1;}
        let present=state.sky_cube.is_some();out.write(state.sky_cube.unwrap_or_default());i32::from(present)
    })
}

/// Descriptor and rows borrow only the current accepted native draw; rejection/reset retires them.
#[no_mangle]
pub unsafe extern "C" fn egret_world3d_get_thin_transmission(world:*const EgretWorld3D)->*const crate::world_frame::thin_transmission::ThinTransmissionDescriptor3D{
    crate::ffi_guard(core::ptr::null(), || unsafe {
        world.as_ref().and_then(|state|state.thin_transmission.as_ref()).map_or(core::ptr::null(),|item|item)
    })
}
#[no_mangle]
pub unsafe extern "C" fn egret_world3d_get_thin_transmission_draw(world:*const EgretWorld3D,draw:usize)->*const crate::world_frame::thin_transmission::ThinTransmissionDraw3D{
    crate::ffi_guard(core::ptr::null(), || unsafe {
        world.as_ref().and_then(|state|state.thin_rows.get(&draw)).map_or(core::ptr::null(),|item|item)
    })
}
