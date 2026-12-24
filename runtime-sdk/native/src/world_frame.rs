// SPDX-License-Identifier: Apache-2.0
//! E3D1/2 are self-contained. E3D3/4 add a confirmed predecessor and send
//! only the changed definitions, with a complete visible draw list and overlay.
use alloc::{collections::{BTreeMap, BTreeSet}, sync::Arc, vec::Vec};
#[path = "world_segmented.rs"]
mod segmented;
use segmented::{SegmentSequence,SEGMENTED_LIMIT,MAX_SEGMENT_BATCHES};
#[path = "world_lighting.rs"]
pub(crate) mod lighting;
#[path = "world_reflection.rs"]
pub(crate) mod reflection;
use reflection::ReflectionPlan;
#[path="world_water.rs"]
pub(crate) mod water;
use water::WaterPlan;
#[path="world_thin_transmission.rs"]
pub(crate) mod thin_transmission;
use thin_transmission::ThinTransmissionPlan;
#[path = "world_tiled_lights.rs"]
pub(crate) mod tiled_lights;
use tiled_lights::TiledLights;
#[path = "world_ibl.rs"]
pub(crate) mod ibl;
#[path = "world_fog_sky.rs"]
pub(crate) mod fog_sky;
use ibl::IblPlan;
#[path = "world_advanced_shadow.rs"]
pub(crate) mod advanced_shadow;
use advanced_shadow::AdvancedShadowPlan;
#[path = "world_surface_extensions.rs"]
pub(crate) mod surface_extensions;
use surface_extensions::{UvTransformPlan,BillboardPlan};
use lighting::Lighting;
use crate::world_shader::{WorldFxEnvelope, FragmentCatalog, FragmentDraw, fragment_draws};
use crate::world_shader::hooks::{HookCatalog,HookDraw,parse_draws as parse_hook_draws};

pub(crate) const MAGIC: u32 = u32::from_le_bytes(*b"E3D1");
pub(crate) const TEXTURED_MAGIC: u32 = u32::from_le_bytes(*b"E3D2");
pub(crate) const DELTA_MAGIC: u32 = u32::from_le_bytes(*b"E3D3");
pub(crate) const TEXTURED_DELTA_MAGIC: u32 = u32::from_le_bytes(*b"E3D4");
pub(crate) const SKIN_MAGIC: u32 = u32::from_le_bytes(*b"E3D5");
pub(crate) const SKIN_DELTA_MAGIC: u32 = u32::from_le_bytes(*b"E3D6");
pub(crate) const RESIDENT_MAGIC: u32 = u32::from_le_bytes(*b"E3D7");
pub(crate) const EFFECT_MAGIC: u32 = u32::from_le_bytes(*b"E3D8");
pub(crate) const INSTANCED_MAGIC: u32 = u32::from_le_bytes(*b"E3D9");
pub(crate) const MIXED_MAGIC: u32 = u32::from_le_bytes(*b"E3DA");
pub(crate) const COMPOSABLE_MAGIC: u32 = u32::from_le_bytes(*b"E3DB");
const GEOMETRY_BATCH_MAGIC: u32 = u32::from_le_bytes(*b"E3G1");
const GEOMETRY_LIMIT: usize = 16 * 1024 * 1024;
pub(crate) const SKIN_STRIDE: usize = 68;
// 56 mat4 uniforms leave room for the camera and model on minimum-spec GLES3.
const MAX_JOINTS: usize = 56;
const SKIN_DRAW_BYTES: usize = 128;
const INSTANCE_DRAW_BYTES: usize = 132;
const MAX_INSTANCE_GROUPS: usize = 64;
const MAX_INSTANCE_ROWS: u32 = 4096;
const MAX_TOTAL_INSTANCE_ROWS: u32 = 8192;
const MAX_LARGE_INSTANCE_ROWS:u32=16384;
const MAX_TOTAL_LARGE_ROWS:u32=24576;
const LARGE_INSTANCE_TAG:u32=0x80000000;
const HDR_INSTANCE_TAG:u32=0x40000000;
pub(crate) const TEXTURED_LIMIT: usize = 2 * 1024 * 1024;
const FRAME_HEADER: usize = 160;
const DRAW_BYTES: usize = 88;
const TEXTURED_DRAW_BYTES: usize = 96;
const MAX_GEOMETRIES: usize = 64;
fn geometry_limit(segmented: bool) -> usize {
    if segmented { MAX_SEGMENT_BATCHES } else { MAX_GEOMETRIES }
}

pub(crate) struct Geometry<'a> {
    pub id: u32,
    pub stride: usize,
    pub required_joints: usize,
    pub vertices: &'a [u8],
    pub indices: &'a [u8],
}

/// A GLES mesh needs byte counts for admission/draws, not a second CPU copy
/// of an immutable streamed definition. Legacy inline packets still require
/// exact byte comparison before reuse; counts or hashes cannot authorize it.
#[cfg(any(test, target_os = "android", target_env = "ohos", feature = "gles-host-tests"))]
pub(crate) struct GeometryRetention {
    pub stride: usize,
    pub required_joints: usize,
    vertex_bytes: usize,
    index_bytes: usize,
    inline: Option<(Vec<u8>, Vec<u8>)>,
}

#[cfg(any(test, target_os = "android", target_env = "ohos", feature = "gles-host-tests"))]
impl GeometryRetention {
    pub fn streamed(data: &Geometry<'_>) -> Self {
        Self { stride: data.stride, required_joints: data.required_joints,
            vertex_bytes: data.vertices.len(), index_bytes: data.indices.len(), inline: None }
    }

    pub fn inline(data: &Geometry<'_>) -> Self {
        Self { inline: Some((data.vertices.to_vec(), data.indices.to_vec())), ..Self::streamed(data) }
    }

    pub fn matches_inline(&self, data: &Geometry<'_>) -> bool {
        self.stride == data.stride && self.inline.as_ref().is_some_and(|(vertices, indices)|
            vertices.as_slice() == data.vertices && indices.as_slice() == data.indices)
    }

    pub fn gpu_bytes(&self) -> usize { self.vertex_bytes + self.index_bytes }
    pub fn index_count(&self) -> usize { self.index_bytes / 4 }
    pub fn cpu_bytes(&self) -> usize { self.inline.as_ref().map_or(0, |(v,i)| v.capacity()+i.capacity()) }
}

pub(crate) struct Draw {
    pub geometry: u32,
    pub instance_group: u32,
    pub page: usize,
    pub double_sided: bool,
    pub lighting_policy: u8,
    pub vertex_colors: bool,
    pub transparent: bool,
    pub opacity: f32,
    pub alpha_cutoff: Option<f32>,
    pub unlit: bool,
    pub additive: bool,
    pub advanced_transparency: bool,
    pub depth_write: bool,
    pub normal_page: usize,
    pub metal_rough_page: usize,
    pub normal_scale: [f32; 2],
    pub emissive: [f32; 3],
    pub emissive_page: usize,
    pub occlusion_page: usize,
    pub occlusion_strength: f32,
    pub sampler_codes: [u32;5],
    pub palette: Option<usize>,
    pub world: [f32; 16],
    pub albedo: [f32; 3],
    pub roughness: f32,
    pub metallic: f32,
}

#[derive(Clone,Copy)]
struct SurfaceMaps { emission: usize, occlusion: usize, strength: f32 }
impl Default for SurfaceMaps { fn default()->Self {Self {emission:0,occlusion:0,strength:1.}} }

fn parse_surface_maps(bytes:&[u8],draws:usize)->Option<Vec<SurfaceMaps>> {
    if bytes.len()!=8+draws.checked_mul(12)? || bytes.get(..4)?!=b"MAT1" || word(bytes,4)as usize!=draws {return None;}
    let mut rows=Vec::with_capacity(draws);let mut used=false;
    for row in bytes[8..].chunks_exact(12) {
        let emission=word(row,0)as usize;let occlusion=word(row,4)as usize;
        let [strength]=floats(row,8)?;
        if emission>=crate::frame::PAGE_SLOTS || occlusion>=crate::frame::PAGE_SLOTS || !(0. ..=1.).contains(&strength) {return None;}
        used|=emission!=0||occlusion!=0;rows.push(SurfaceMaps {emission,occlusion,strength});
    }
    used.then_some(rows)
}

// E3DB SMP1 changes sampling, never image orientation or page ownership.
// Bits 0..10 retain wrap S/T, mag/min filter, no mip and anisotropy minus one.
// Bits 11..12 allow a minimum LOD of 1 or 2 only for ordinary trilinear sampling.
// Bit 13 permits a device-limited anisotropic request. It cannot change
// other sampling modes or turn an invalid authored state into a valid one.
pub(crate) const ADAPTIVE_ANISOTROPY: u32 = 0x2000;
fn valid_sampler_code(code:u32)->bool {
    let min_lod=(code & !ADAPTIVE_ANISOTROPY)>>11;
    code!=0 && (code&ADAPTIVE_ANISOTROPY==0 || code&0x780!=0) &&
        min_lod<=2 && code&3!=3 && (code>>2)&3!=3 &&
        (code&0x780==0 || code&0x70==0) && (min_lod==0 || code&0x7f0==0)
}
#[cfg(any(test, target_os = "android", target_env = "ohos", feature = "gles-host-tests"))]
pub(crate) fn sampler_anisotropy(code: u32, maximum: f32) -> Option<f32> {
    let requested = ((code >> 7) & 15) as f32 + 1.;
    if requested <= maximum { return Some(requested); }
    (code & ADAPTIVE_ANISOTROPY != 0).then_some(maximum)
}
fn parse_sampler_rows(bytes:&[u8],draws:usize)->Option<Vec<[u32;5]>> {
    if bytes.len()<8 || bytes.get(..4)?!=b"SMP1" {return None;}
    let count=word(bytes,4)as usize;
    if !(1..=1024).contains(&count) || bytes.len()!=8+count*12{return None;}
    let mut rows=vec![[0;5];draws];let mut last=None;
    let mut states=BTreeSet::new();
    for row in bytes[8..].chunks_exact(12) {
        let (draw,slot,code)=(word(row,0)as usize,word(row,4)as usize,word(row,8));
        let key=(draw,slot);
        if draw>=draws || slot>=5 || last.is_some_and(|old|old>=key) || !valid_sampler_code(code){return None;}
        states.insert(code);if states.len()>64{return None;}
        rows[draw][slot]=code;last=Some(key);
    }
    Some(rows)
}

pub(crate) struct WorldFrame<'a> {
    pub id: u32,
    pub base: Option<u32>,
    pub format: u32,
    pub batches: Option<u32>,
    pub retain_undrawn: bool,
    pub segmented_geometry: bool,
    pub palettes: Vec<Vec<[f32; 16]>>,
    pose_bytes: usize,
    pub live_ids: BTreeSet<u32>,
    pub clear: [u8; 4],
    pub view_projection: [f32; 16],
    pub eye: [f32; 3],
    pub to_sun: [f32; 3],
    pub sun: [f32; 3],
    pub sky: [f32; 3],
    pub ground: [f32; 3],
    pub ambient: [f32; 3],
    pub lighting: Lighting,
    pub tiled_lights:Option<TiledLights>,
    pub fx: Option<WorldFxEnvelope<'a>>,
    pub reflection: Option<ReflectionPlan>,
    pub post: Option<crate::world_post::WorldPost>,
    pub depth_post: Option<crate::world_depth_post::WorldDepthPost>,
    pub scene_scale: Option<crate::world_post::WorldSceneScale>,
    pub ibl:Option<IblPlan>,
    pub linear_fog:Option<[f32;2]>,
    pub sky_cube:Option<fog_sky::SkyCubeDescriptor>,
    pub advanced_shadow:Option<AdvancedShadowPlan>,
    pub uv_transforms:Option<UvTransformPlan>,
    pub billboards:Option<BillboardPlan>,
    pub water:Option<WaterPlan>,
    pub thin_transmission:Option<ThinTransmissionPlan>,
    pub shader_catalog: Option<FragmentCatalog>,
    pub shader_draws: Vec<FragmentDraw>,
    pub hook_profile:bool,
    pub hook_catalog:Option<HookCatalog>,
    pub hook_draws:Vec<HookDraw>,
    pub geometry: Vec<Geometry<'a>>,
    pub draws: Vec<Draw>,
    pub instance_updates: Vec<InstanceUpdate>,
    pub large_instance_profile:bool,
    pub overlay: &'a [u8],
    // LFR2 is only an E3DB HUD suffix. Retain its full wire charge independently
    // from the inner EGR bytes used by the existing compositor.
    pub layer_placements: Option<Vec<crate::project_layers::LayerPlacement>>,
    pub coded_hud:bool,
    overlay_wire_bytes:usize,
}

// E3D9 and E3DA have a separate bounded instance lane; matrices and colors are row ranges
// of the acknowledged preceding draw, never an expansion of mesh definitions.
pub(crate) struct InstanceUpdate {
    pub group_id: u32,
    pub geometry_id: u32,
    pub count: u32,
    pub matrix_start: u32,
    pub matrix_count: u32,
    pub color_start: u32,
    pub color_count: u32,
    pub mode: u32,
    hdr_opaque:bool,
    matrices: Vec<f32>,
    colors: Option<Vec<f32>>,
}

#[derive(Debug, PartialEq)]
pub(crate) struct InstanceRows {
    pub geometry_id: u32,
    pub count: u32,
    pub matrices: Arc<[f32]>,
    pub colors: Option<Arc<[f32]>>,
    pub matrix_start: u32,
    pub matrix_count: u32,
    pub color_start: u32,
    pub color_count: u32,
    mode: u32,
    hdr_opaque: bool,
}

#[derive(Debug, PartialEq, Eq)]
pub(crate) enum InstanceError { Invalid, MissingBase }

fn valid_range(start: u32, count: u32, active: u32) -> bool {
    (count != 0 || start == 0) && start.checked_add(count).is_some_and(|end| end <= active)
}

// Validate the newly supplied and fully resolved ranges with the same lane rule.
fn instance_color_valid(color:&[f32], mode:u32,hdr_opaque:bool)->bool {
    let maximum=if mode==4 || (hdr_opaque&&mode==0){16.} else {1.};
    color[..3].iter().all(|v|(0. ..=maximum).contains(v)) && (0. ..=1.).contains(&color[3]) && (mode!=0 || color[3]==1.)
}

fn parse_instance_updates(mut section: &[u8], composable: bool) -> Option<Vec<InstanceUpdate>> {
    let (head,tail) = section.split_at_checked(4)?;
    let tag=word(head,0);
    let large=tag&LARGE_INSTANCE_TAG!=0;
    let hdr_opaque=tag&HDR_INSTANCE_TAG!=0;
    if (large||hdr_opaque)&&!composable{return None;}
    let groups=(tag&!(LARGE_INSTANCE_TAG|HDR_INSTANCE_TAG))as usize;
    let group_limit=if large{MAX_LARGE_INSTANCE_ROWS}else{MAX_INSTANCE_ROWS};
    let total_limit=if large{MAX_TOTAL_LARGE_ROWS}else{MAX_TOTAL_INSTANCE_ROWS};
    if groups > MAX_INSTANCE_GROUPS { return None; }
    section = tail;
    let mut result = Vec::with_capacity(groups);
    let mut ids = BTreeSet::new();
    let mut total = 0u32;
    for _ in 0..groups {
        let (head, tail) = section.split_at_checked(32)?;
        let [group_id, geometry_id, count, flags, matrix_start, matrix_count, color_start, color_count] =
            core::array::from_fn(|i| word(head,i*4));
        // Exclusive mode bits: v5 normalized additive or v9 HDR normal/additive. Only E3DB can use them.
        let mode=flags&6;
        let colored = flags & 1 != 0;
        total = total.checked_add(count)?;
        if group_id == 0 || geometry_id == 0 || !ids.insert(group_id) ||
            !(1..=group_limit).contains(&count) || total > total_limit || flags > (if composable { 5 } else { 1 }) || mode==6 ||
            !valid_range(matrix_start,matrix_count,count) || !valid_range(color_start,color_count,count) ||
            (!colored && color_count != 0) { return None; }
        let (matrix_bytes, tail) = tail.split_at_checked((matrix_count as usize).checked_mul(64)?)?;
        let (color_bytes, tail) = tail.split_at_checked((color_count as usize).checked_mul(16)?)?;
        let mut matrices = Vec::with_capacity(matrix_count as usize * 16);
        for row in matrix_bytes.chunks_exact(64) { matrices.extend(floats::<16>(row,0)?); }
        let colors = if colored {
            let mut values=Vec::with_capacity(color_count as usize * 4);
            for row in color_bytes.chunks_exact(16) {
                let color=floats::<4>(row,0)?;
                if !instance_color_valid(&color,mode,hdr_opaque) {return None;}
                values.extend(color);
            }
            Some(values)
        } else { None };
        result.push(InstanceUpdate {group_id, geometry_id,count,matrix_start,matrix_count,color_start,color_count,mode,hdr_opaque,matrices,colors});
        section=tail;
    }
    section.is_empty().then_some(result)
}

// Resolve a lane into an owned candidate from the last acknowledged draw. A
// grown suffix must be supplied by this draw; missing prior data cannot be
// filled with identity matrices, zeroes, or white colors. Unchanged lanes
// share the immutable Arc<[f32]> backing slice without per-frame cloning.
fn resolve_lane(old: Option<&Arc<[f32]>>, active: u32, stride: usize, start: u32, count: u32,
                changed: &[f32], missing: &InstanceError) -> Result<Arc<[f32]>,InstanceError> {
    let old_slice=old.map_or(&[][..],|arc|arc.as_ref());
    let target_len=active as usize*stride;
    let previous=(old_slice.len()/stride).min(active as usize);
    if !valid_range(start,count,active) || old_slice.len()%stride!=0 || changed.len()!=count as usize*stride {return Err(InstanceError::Invalid);}
    let end=(start+count) as usize;
    if previous < active as usize && ((start as usize)>previous || end != active as usize) {
        return Err(if *missing==InstanceError::MissingBase {InstanceError::MissingBase} else {InstanceError::Invalid});
    }
    if count == 0 {
        if let Some(existing)=old.filter(|arc|arc.len()==target_len) {
            return Ok(Arc::clone(existing));
        }
    }
    let mut result=Vec::with_capacity(target_len);
    result.extend_from_slice(&old_slice[..previous*stride]);
    result.resize(target_len,0.);
    result[start as usize*stride..end*stride].copy_from_slice(changed);
    Ok(Arc::from(result))
}

/// Candidate state is private until the renderer accepts the entire frame.
/// Only current groups survive; old formats never retain instance lanes.
pub(crate) fn resolve_instances(frame: &WorldFrame<'_>, previous: &BTreeMap<u32,InstanceRows>,
                                reuse_previous: bool) -> Result<BTreeMap<u32,InstanceRows>,InstanceError> {
    let mut current=BTreeMap::new();
    let missing=if frame.base.is_some(){InstanceError::MissingBase}else{InstanceError::Invalid};
    for update in &frame.instance_updates {
        let old=previous.get(&update.group_id).filter(|old| reuse_previous && frame.base.is_some() &&
            old.geometry_id==update.geometry_id);
        let matrices=resolve_lane(old.map(|old|&old.matrices),update.count,16,
            update.matrix_start,update.matrix_count,&update.matrices,&missing)?;
        let colors=match &update.colors {
            Some(changed)=>Some(resolve_lane(old.and_then(|old|old.colors.as_ref()),update.count,4,
                update.color_start,update.color_count,changed,&missing)?),
            None=>None,
        };
        // A delta may retain earlier HDR/fractional rows: changing mode must
        // not silently relabel any retained row with a stricter range.
        let same_color_policy=old.is_some_and(|old|old.mode==update.mode && old.hdr_opaque==update.hdr_opaque);
        if !same_color_policy && colors.as_ref().is_some_and(|rows| rows.chunks_exact(4).any(|color|!instance_color_valid(color,update.mode,update.hdr_opaque))) {
            return Err(InstanceError::Invalid);
        }
        current.insert(update.group_id,InstanceRows {geometry_id:update.geometry_id,count:update.count,
            matrices,colors,matrix_start:update.matrix_start,matrix_count:update.matrix_count,
            color_start:update.color_start,color_count:update.color_count,mode:update.mode,hdr_opaque:update.hdr_opaque});
    }
    Ok(current)
}

fn word(bytes: &[u8], offset: usize) -> u32 {
    bytes
        .get(offset..offset + 4)
        .and_then(|slice| slice.try_into().ok())
        .map_or(0, u32::from_le_bytes)
}

fn floats<const N: usize>(bytes: &[u8], offset: usize) -> Option<[f32; N]> {
    let values = core::array::from_fn(|i| f32::from_bits(word(bytes, offset + 4 * i)));
    values.iter().all(|f| f.is_finite()).then_some(values)
}

// Uploaded pages already passed the common dimensions and 64 MiB source cap.
pub(crate) fn mip_bytes([mut w, mut h]: [u32; 2]) -> usize {
    let mut bytes = 0;
    loop {
        bytes += w as usize * h as usize * 4;
        if w == 1 && h == 1 { return bytes; }
        w = (w / 2).max(1);
        h = (h / 2).max(1);
    }
}

fn radiance(bytes: &[u8], offset: usize) -> Option<[f32; 3]> {
    let rgb = floats(bytes, offset)?;
    rgb.iter().all(|&v| v >= 0.).then_some(rgb)
}

fn geometry_list(mut rest: &[u8], geometry_count: usize, stride: usize) -> Option<(BTreeSet<u32>, Vec<Geometry<'_>>)> {
    let mut defined = BTreeSet::new();
    let mut geometry = Vec::with_capacity(geometry_count);
    for _ in 0..geometry_count {
        let header = rest.get(..12)?;
        let id = word(header, 0);
        let vertices = word(header, 4) as usize;
        let indices = word(header, 8) as usize;
        if id == 0 || !defined.insert(id) ||
            vertices < 3 || indices < 3 || indices % 3 != 0 {
            return None;
        }
        let (data, tail) = rest[12..].split_at_checked(vertices.checked_mul(stride)?)?;
        let (elements, tail) = tail.split_at_checked(indices.checked_mul(4)?)?;
        let mut required_joints = 0;
        for vertex in data.chunks_exact(stride) {
            if stride == SKIN_STRIDE {
                floats::<8>(vertex, 0)?;
                let channels = floats::<8>(vertex, 36)?;
                if !channels.iter().all(|value| (0. ..=1.).contains(value)) { return None; }
                // All four shader reads must be in range, including zero-weight lanes.
                required_joints = required_joints.max(1 + usize::from(*vertex[32..36].iter().max()?));
            } else if vertex.chunks_exact(4).any(|v| !f32::from_bits(word(v, 0)).is_finite()) {
                return None;
            }
        }
        if required_joints > MAX_JOINTS { return None; }
        if elements.chunks_exact(4).any(|i| word(i, 0) as usize >= vertices) { return None; }
        geometry.push(Geometry { id, stride, required_joints, vertices: data, indices: elements });
        rest = tail;
    }
    if !rest.is_empty() { return None; }
    Some((defined, geometry))
}

pub(crate) struct GeometryBatch<'a> {
    pub target: u32,
    pub ordinal: u32,
    pub total: u32,
    pub geometry: Vec<Geometry<'a>>,
    ids: BTreeSet<u32>,
    definition_bytes: usize,
}

impl<'a> GeometryBatch<'a> {
    pub fn parse(bytes: &'a [u8]) -> Option<Self> {
        if !(24..=TEXTURED_LIMIT).contains(&bytes.len()) || word(bytes, 0) != GEOMETRY_BATCH_MAGIC
            || word(bytes, 20) != SKIN_MAGIC { return None; }
        let ordinal = word(bytes, 8);
        let total = word(bytes, 12);
        let count = word(bytes, 16) as usize;
        if total as usize > MAX_GEOMETRIES || ordinal >= total || !(1..=MAX_GEOMETRIES).contains(&count) { return None; }
        let (ids, geometry) = geometry_list(&bytes[24..], count, SKIN_STRIDE)?;
        Some(Self { target: word(bytes, 4), ordinal, total, ids, geometry, definition_bytes: bytes.len() - 24 })
    }
}

#[derive(Default)]
pub(crate) struct UploadSequence {
    target: u32,
    next: u32,
    total: u32,
    bytes: usize,
    ids: BTreeSet<u32>,
}

impl UploadSequence {
    // The host starts ordinal zero in an empty temporary generation. Never mix
    // definitions from interrupted frames or overwrite a duplicate identity.
    pub fn append(&mut self, batch: &GeometryBatch<'_>) -> bool {
        if batch.ordinal != self.next || (self.next != 0 && (batch.target != self.target || batch.total != self.total))
            || batch.definition_bytes > GEOMETRY_LIMIT - self.bytes || self.ids.len() + batch.ids.len() > MAX_GEOMETRIES
            || !self.ids.is_disjoint(&batch.ids) { return false; }
        self.target = batch.target;
        self.total = batch.total;
        self.next += 1;
        self.bytes += batch.definition_bytes;
        self.ids.extend(&batch.ids);
        true
    }

    pub fn complete(&self, frame: &WorldFrame<'_>) -> bool {
        frame.batches == Some(self.total) && self.next == self.total
            && (self.total == 0 || self.target == frame.id) && self.ids.is_subset(&frame.live_ids)
            && (frame.base.is_some() || self.ids == frame.live_ids)
    }
}

// This is the staging boundary used by the C entry point. A zero ordinal
// begins only an empty transaction. Any failure retires the entire candidate.
pub(crate) struct StagedMeshes<M> {
    sequence: UploadSequence,
    segments: SegmentSequence,
    pub meshes: BTreeMap<u32, M>,
}

impl<M> Default for StagedMeshes<M> {
    fn default() -> Self { Self { sequence: UploadSequence::default(), segments:SegmentSequence::default(), meshes: BTreeMap::new() } }
}

#[derive(Debug, PartialEq, Eq)]
pub(crate) enum StageError { Invalid, Upload }

impl<M> StagedMeshes<M> {
    pub fn clear_with(&mut self, destroy: impl FnMut(&M)) {
        self.meshes.values().for_each(destroy);
        self.meshes.clear();
        self.sequence = UploadSequence::default();
        self.segments = SegmentSequence::default();
    }

    pub fn stage(&mut self, bytes: &[u8], mut upload: impl FnMut(&Geometry<'_>) -> Option<M>,
                 destroy: impl FnMut(&M)) -> Result<(), StageError> {
        let result = (|| {
            if bytes.starts_with(b"E3G2") {
                if self.sequence.total!=0{return Err(StageError::Invalid);}
                self.segments.append(bytes).ok_or(StageError::Invalid)?;
                if let Some(complete)=self.segments.completed(){
                    let (_,definitions)=geometry_list(complete,1,SKIN_STRIDE).ok_or(StageError::Invalid)?;
                    let geometry=&definitions[0];
                    self.meshes.insert(geometry.id,upload(geometry).ok_or(StageError::Upload)?);
                }
                return Ok(());
            }
            if self.segments.active(){return Err(StageError::Invalid);}
            let batch = GeometryBatch::parse(bytes).ok_or(StageError::Invalid)?;
            if !self.sequence.append(&batch) { return Err(StageError::Invalid); }
            for definition in &batch.geometry {
                self.meshes.insert(definition.id, upload(definition).ok_or(StageError::Upload)?);
            }
            Ok(())
        })();
        if result.is_err() { self.clear_with(destroy); }
        result
    }

    pub fn staged_payload_bytes(&self)->usize {self.sequence.bytes+self.segments.bytes()}
    pub fn assembly_peak_bytes(&self)->usize {self.segments.peak()}
    // Only the synchronous GLES uploader calls this. Metal's staging ABI
    // instead returns borrowed pointers valid until the next call.
    #[cfg(any(test, target_os = "android", target_env = "ohos", feature = "gles-host-tests"))]
    pub fn release_completed_payload(&mut self) { self.segments.release_completed(); }
    #[cfg(any(test, target_os = "android", target_env = "ohos", feature = "gles-host-tests"))]
    pub fn assembly_cpu_bytes(&self) -> usize { self.segments.cpu_bytes() }
    pub fn complete(&self, frame: &WorldFrame<'_>) -> bool {
        if frame.segmented_geometry {self.sequence.total==0&&self.segments.complete(frame)}
        else {!self.segments.active()&&self.sequence.complete(frame)}
    }
}

#[derive(Debug, PartialEq, Eq)]
pub(crate) enum DeltaError { MissingBase, OverBudget }

impl<'a> WorldFrame<'a> {
    /// Charge one existing main opaque+sky copy (WAT and TRN can share it)
    /// and a distinct mirror copy whenever a reflected thin-glass draw samples it.
    pub(crate) fn scene_readback_bytes(&self,main:[u32;2],hdr:bool)->Option<u64>{
        let water=self.water.as_ref().map_or(Some(0),|p|p.extra_bytes(main,hdr))?;
        let thin=self.thin_transmission.as_ref().map_or(Some(0),|p|p.extra_bytes(main,hdr,water>0,self.reflection.as_ref().map(|r|r.key.size)))?;
        water.checked_add(thin)
    }

    /// One full atlas or the legacy directional target, never both.
    pub(crate) fn shadow_target_size(&self)->u32 {
        self.advanced_shadow.as_ref().map_or(self.lighting.shadow_size,|plan|plan.atlas_size)
    }

    /// Validate references and the size of the equivalent full packet before issuing any GL calls.
    #[cfg(test)]
    pub fn validate_delta(&self, previous: Option<(u32, u32)>, resident_bytes: impl Fn(u32) -> Option<usize>) -> Result<(), DeltaError> {
        self.validate_residency(previous, resident_bytes, core::iter::empty())
    }

    /// A retained delta includes the previous hidden definitions in the same
    /// profile's byte and mesh ceiling. Replaced mesh IDs are counted only once.
    pub fn validate_residency(&self, previous: Option<(u32, u32)>, resident_bytes: impl Fn(u32) -> Option<usize>,
                              confirmed: impl Iterator<Item = (u32, usize)>) -> Result<(), DeltaError> {
        if let Some(base) = self.base {
            if previous != Some((base, self.format)) { return Err(DeltaError::MissingBase); }
        } else if self.batches.is_none() { return Ok(()); }
        let draw_bytes = match self.format { INSTANCED_MAGIC | MIXED_MAGIC | COMPOSABLE_MAGIC => INSTANCE_DRAW_BYTES, SKIN_MAGIC => SKIN_DRAW_BYTES, TEXTURED_MAGIC => TEXTURED_DRAW_BYTES, _ => DRAW_BYTES };
        let limit = if self.segmented_geometry {SEGMENTED_LIMIT} else {match self.format { MAGIC => crate::frame::MAX_FRAME_BYTES, RESIDENT_MAGIC | INSTANCED_MAGIC | MIXED_MAGIC | COMPOSABLE_MAGIC => GEOMETRY_LIMIT, _ => TEXTURED_LIMIT }};
        let mut size = FRAME_HEADER + self.pose_bytes + self.overlay_wire_bytes + self.draws.len() * draw_bytes;
        // E3D7 has separate wire and residency limits and never rebuilds an oversized packet.
        if self.batches.is_some() { size = 0; }
        if self.retain_undrawn {
            let mut count = self.live_ids.len();
            for (_, bytes) in confirmed.filter(|(id, _)| !self.live_ids.contains(id)) {
                count += 1;
                size = size.checked_add(12).and_then(|s| s.checked_add(bytes)).ok_or(DeltaError::OverBudget)?;
                if count > geometry_limit(self.segmented_geometry) || size > limit { return Err(DeltaError::OverBudget); }
            }
        }
        for &id in &self.live_ids {
            let payload = match self.geometry.iter().find(|g| g.id == id) {
                Some(g) => g.vertices.len() + g.indices.len(),
                None => resident_bytes(id).ok_or(DeltaError::MissingBase)?,
            };
            size = size.checked_add(12).and_then(|s| s.checked_add(payload)).ok_or(DeltaError::OverBudget)?;
            if size > limit { return Err(DeltaError::OverBudget); }
        }
        Ok(())
    }

    fn portable_layout(&self) -> bool {
        self.fx.is_none() && (!self.lighting.enabled ||
            self.format == COMPOSABLE_MAGIC)
            && (self.format == COMPOSABLE_MAGIC || self.overlay.starts_with(b"EGR2"))
            && (matches!(self.format, MIXED_MAGIC | COMPOSABLE_MAGIC) || self.draws.iter().all(|d| !d.transparent))
            && (self.batches.is_some() || self.draws.iter().all(|d| !d.vertex_colors && d.normal_page == 0
                && d.metal_rough_page == 0 && d.emissive == [0.; 3]))
    }

    /// Keep the original standalone decoder independent of previous packets.
    pub fn supports_portable(&self) -> bool {
        self.batches.is_none() && self.base.is_none() && self.portable_layout() && self.valid_palettes(|_| None)
    }

    /// Metal and GLES consult the same predecessor, material, HUD and palette rules.
    pub fn validate_portable_resident(&self, previous: Option<(u32, u32)>,
        bytes: impl Fn(u32) -> Option<usize>, joints: impl Fn(u32) -> Option<usize>,
        confirmed: impl Iterator<Item = (u32, usize)>) -> Result<(), i32> {
        if !self.portable_layout() { return Err(1); }
        self.validate_residency(previous, bytes, confirmed).map_err(|e| match e {
            DeltaError::MissingBase => 4, DeltaError::OverBudget => 1,
        })?;
        if !self.valid_palettes(joints) { return Err(1); }
        Ok(())
    }

    /// A pose-only delta may reference an existing vertex buffer. Check its largest
    /// joint before drawing, even when the skeleton has changed since the last frame.
    pub fn valid_palettes(&self, resident_joints: impl Fn(u32) -> Option<usize>) -> bool {
        self.draws.iter().all(|draw| {
            let Some(index) = draw.palette else { return true; };
            let required = self.geometry.iter().find(|g| g.id == draw.geometry)
                .map(|g| g.required_joints).or_else(|| resident_joints(draw.geometry));
            required.is_some_and(|count| count <= self.palettes[index].len())
        })
    }

    /// Resolve shader references against the context-owned immutable catalog before GL work.
    pub(crate) fn resolve_fragments(&mut self, existing: Option<&FragmentCatalog>) -> bool {
        let Some(fx)=&self.fx else { return true; };
        if fx.catalog.is_none() && fx.fragments.is_none() { return true; }
        if self.base.is_none() && fx.catalog.is_none() { return false; }
        let candidate=match fx.catalog {
            Some(bytes)=>match FragmentCatalog::parse(bytes) { Some(value)=>Some(value), None=>return false },
            None=>None,
        };
        if existing.zip(candidate.as_ref()).is_some_and(|(old,new)|old!=new) { return false; }
        let Some(catalog)=candidate.as_ref().or(existing) else { return false; };
        let variant=u32::from(self.format==SKIN_MAGIC || self.batches.is_some()) + 2*u32::from(self.lighting.enabled);
        let records=match fx.fragments {
            Some(bytes)=>match fragment_draws(bytes,catalog,self.draws.len(),variant) {Some(rows)=>rows,None=>return false},
            None=>Vec::new(),
        };
        self.shader_catalog=candidate;
        self.shader_draws=records;
        true
    }

    pub(crate) fn resolve_hooks(&self,existing:Option<&HookCatalog>)->bool {
        if !self.hook_profile{return true;}
        if existing.zip(self.hook_catalog.as_ref()).is_some_and(|(old,new)|old!=new){return false;}
        let Some(catalog)=self.hook_catalog.as_ref().or(existing)else{return false;};
        self.hook_draws.iter().all(|d|catalog.program(d.id).is_some_and(|p|p.variants&(1<<d.variant)!=0))
    }

    pub fn parse(bytes: &'a [u8]) -> Option<Self> {
        if bytes.len() < FRAME_HEADER || bytes.len() > TEXTURED_LIMIT {
            return None;
        }
        let magic = word(bytes, 0);
        let (stride, draw_bytes, format) = match magic {
            MAGIC | DELTA_MAGIC if bytes.len() <= crate::frame::MAX_FRAME_BYTES => (24, DRAW_BYTES, MAGIC),
            TEXTURED_MAGIC | TEXTURED_DELTA_MAGIC => (32, TEXTURED_DRAW_BYTES, TEXTURED_MAGIC),
            SKIN_MAGIC | SKIN_DELTA_MAGIC => (SKIN_STRIDE, SKIN_DRAW_BYTES, SKIN_MAGIC),
            RESIDENT_MAGIC | EFFECT_MAGIC => (SKIN_STRIDE, SKIN_DRAW_BYTES, RESIDENT_MAGIC),
            INSTANCED_MAGIC | MIXED_MAGIC | COMPOSABLE_MAGIC => (SKIN_STRIDE, INSTANCE_DRAW_BYTES, magic),
            _ => return None,
        };
        let geometry_count = word(bytes, 12) as usize;
        let counts = word(bytes, 16);
        let draw_count = (counts & 0xffff) as usize;
        let lighting_bytes = (counts >> 16) as usize;
        let clear = word(bytes, 20).to_be_bytes();
        if geometry_count > MAX_GEOMETRIES || draw_count > crate::frame::MAX_QUADS || clear[3] != 255 {
            return None;
        }
        let hud_offset = bytes.len().checked_sub(word(bytes, 8) as usize)?;
        let wire_overlay=&bytes[hud_offset..];
        let (overlay,layer_placements,coded_hud)=if wire_overlay.starts_with(b"LFR2"){
            if magic!=COMPOSABLE_MAGIC{return None;}
            let (body,rows)=crate::project_layers::decode_world_hud(wire_overlay).ok()?;
            (body,Some(rows),false)
        }else if wire_overlay.starts_with(b"CBR1"){
            if magic!=COMPOSABLE_MAGIC{return None;}
            (crate::coded_color_frame::decode(wire_overlay,0)?,None,true)
        }else{(wire_overlay,None,false)};
        // E3DA v1 is the common simple-light profile, independent of the
        // advanced GLES-only lighting/FX and advanced HUD revisions.
        if magic==MIXED_MAGIC && (lighting_bytes!=0 || !overlay.starts_with(b"EGR2")) { return None; }
        // The composable v3 capability extends the existing LIT1 direct-light
        // and fog lane with one bounded directional shadow tile. Other effect sections remain excluded.
        let composable = magic == COMPOSABLE_MAGIC;
        if !crate::frame::has_length(overlay)
            || (!matches!(word(overlay, 0), 0x32524745 | 0x33524745 | 0x34524745 | 0x35524745 | 0x36524745) && !(composable && matches!(word(overlay,0),0x37524745|0x38524745|0x39524745)))
            || word(overlay, 4) != word(bytes, 4) || word(overlay, 16) & 255 != 0 {
            return None;
        }
        let draw_end = hud_offset.checked_sub(lighting_bytes)?;
        let auxiliary=&bytes[draw_end..hud_offset];
        let envelope=if magic==EFFECT_MAGIC || (composable && auxiliary.starts_with(b"WFX1")) {Some(WorldFxEnvelope::parse(auxiliary)?)} else {None};
        if let Some(env)=envelope.as_ref() {
            if (magic==EFFECT_MAGIC && (env.materials.is_some()||env.post.is_some()||env.samplers.is_some()||env.hook_catalog.is_some()||env.hook_draws.is_some()||env.tiled.is_some()||env.depth_post.is_some()||env.scene_scale.is_some()||env.ibl.is_some()||env.advanced_shadow.is_some()||env.uv_transforms.is_some()||env.billboards.is_some()||env.linear_fog.is_some()||env.sky_cube.is_some()||env.water.is_some()||env.thin_transmission.is_some())) || (composable && ((env.materials.is_none()&&env.reflection.is_none()&&env.post.is_none()&&env.samplers.is_none()&&env.hook_draws.is_none()&&env.tiled.is_none()&&env.ibl.is_none()&&env.advanced_shadow.is_none()&&env.uv_transforms.is_none()&&env.billboards.is_none()&&env.linear_fog.is_none()&&env.sky_cube.is_none()&&env.water.is_none()&&env.thin_transmission.is_none()) || env.catalog.is_some() || env.fragments.is_some() || (env.hook_catalog.is_some()&&env.hook_draws.is_none()))) {return None;}
        }
        let post=match envelope.as_ref().and_then(|v|v.post) {Some(bytes) if clear[3]==255=>Some(crate::world_post::WorldPost::parse(bytes)?),Some(_)=>return None,None=>None};
        let hook_catalog=match envelope.as_ref().and_then(|v|v.hook_catalog){Some(bytes)=>Some(HookCatalog::parse(bytes)?),None=>None};
        let hook_block=envelope.as_ref().and_then(|v|v.hook_draws);
        let scene_scale=match envelope.as_ref().and_then(|v|v.scene_scale) {Some(bytes) if post.is_some()=>Some(crate::world_post::WorldSceneScale::parse(bytes)?),Some(_)=>return None,None=>None};
        let uv_transforms=match envelope.as_ref().and_then(|v|v.uv_transforms){Some(block) if composable=>Some(UvTransformPlan::parse(block,draw_count)?),Some(_)=>return None,None=>None};
        let billboard_block=envelope.as_ref().and_then(|v|v.billboards);
        let water=match envelope.as_ref().and_then(|v|v.water){Some(block) if composable=>Some(WaterPlan::parse(block,draw_count)?),Some(_)=>return None,None=>None};
        let ibl=match envelope.as_ref().and_then(|v|v.ibl) {Some(bytes) if composable=>Some(IblPlan::parse(bytes,draw_count)?),Some(_)=>return None,None=>None};
        let depth_post=match envelope.as_ref().and_then(|v|v.depth_post) {Some(bytes) if post.is_some()=>Some(crate::world_depth_post::WorldDepthPost::parse(bytes)?),Some(_)=>return None,None=>None};
        let material_rows=match envelope.as_ref().and_then(|v|v.materials) {Some(bytes)=>Some(parse_surface_maps(bytes,draw_count)?),None=>None};
        let sampler_rows=match envelope.as_ref().and_then(|v|v.samplers) {Some(bytes)=>Some(parse_sampler_rows(bytes,draw_count)?),None=>None};
        let lighting_block=envelope.as_ref().map_or(auxiliary,|v|v.lighting);
        let (lighting, policies) = Lighting::parse(lighting_block, draw_count)?;
        let linear_fog=match envelope.as_ref().and_then(|v|v.linear_fog){
            Some(block) if composable&&lighting.enabled&&lighting.fog_density==0.=>Some(fog_sky::parse_linear_fog(block)?),
            Some(_)=>return None,None=>None};
        let sky_block=envelope.as_ref().and_then(|v|v.sky_cube);
        let mut thin_transmission=match envelope.as_ref().and_then(|v|v.thin_transmission){Some(block) if composable=>Some(ThinTransmissionPlan::parse(block,draw_count)?),Some(_)=>return None,None=>None};
        let advanced_shadow=match envelope.as_ref().and_then(|v|v.advanced_shadow){
            Some(block) if composable&&lighting.enabled&&lighting.shadow_size==0&&
                lighting_block[28..104].iter().all(|&byte|byte==0)&&policies.iter().all(|&flag|flag&!4==0)=>
                Some(AdvancedShadowPlan::parse(block,draw_count)?),
            Some(_)=>return None,None=>None,
        };
        // E3DB maps/reflections share the envelope, not the legacy custom-effect registry.
        let reflection_block=envelope.as_ref().and_then(|v|v.reflection);
        let tiled_block=envelope.as_ref().and_then(|v|v.tiled);
        let fx=if magic==EFFECT_MAGIC {envelope} else {None};
        // v3 PCF clamps taps inside the tile. Refuse an inverted clamp range without changing older profiles.
        if composable && lighting.shadow_size != 0 && lighting.shadow_params[2] > lighting.shadow_size as f32 * 0.5 { return None; }
        let draw_offset = draw_end.checked_sub(draw_count * draw_bytes)?;
        let mut rest = bytes.get(FRAME_HEADER..draw_offset)?;
        let id = word(bytes, 4);
        let mut reflection=match reflection_block {
            Some(block)=>Some(ReflectionPlan::parse(block,id,draw_count)?),
            None=>None,
        };
        let sky_cube=match sky_block{Some(block) if composable&&ibl.is_some()&&clear[3]==255=>Some(fog_sky::SkyCubeDescriptor::parse(block,&floats(bytes,24)?,reflection.as_ref().map(|p|&p.view_projection))?),Some(_)=>return None,None=>None};
        let billboards=match billboard_block{Some(block) if composable=>Some(BillboardPlan::parse(block,draw_count,reflection.is_some())?),Some(_)=>return None,None=>None};
        let main_count=reflection.as_ref().map_or(draw_count,|plan|plan.main_count);
        if let Some(water)=&water{
            if water.desc.opaque_count as usize>main_count||water.rows.keys().any(|&index|index>=main_count)||water.desc.mirror_tone!=0&&reflection.is_none(){return None;}
            if let Some(plan)=&mut reflection{plan.key.tone_mode=water.desc.mirror_tone;plan.key.tone_exposure_bits=water.desc.mirror_exposure.to_bits();}
        }
        let tiled_lights=match tiled_block {Some(block) if composable && lighting.enabled=>Some(TiledLights::parse(block,&lighting.points,reflection.is_some())?),Some(_)=>return None,None=>None};
        if composable && reflection.as_ref().is_some_and(|plan|plan.shadows && lighting.shadow_size==0&&advanced_shadow.is_none()){return None;}
        if let Some(shadow)=&advanced_shadow {
            let mirror_points=tiled_lights.as_ref().and_then(|tiled|tiled.mirror.as_ref()).map(|(direct,_)|direct.as_slice());
            if !shadow.matches_point_lists(&lighting.points,mirror_points,reflection.as_ref().is_some_and(|plan|plan.shadows)){return None;}
        }
        let base = if matches!(magic, DELTA_MAGIC | TEXTURED_DELTA_MAGIC | SKIN_DELTA_MAGIC) {
            let (prefix, tail) = rest.split_at_checked(4)?;
            let previous = word(prefix, 0);
            if previous == id { return None; }
            rest = tail;
            Some(previous)
        } else { None };
        let mut batches = None;
        let mut retain_undrawn = false;
        let mut segmented_geometry = false;
        let base = if matches!(format, RESIDENT_MAGIC | INSTANCED_MAGIC | MIXED_MAGIC | COMPOSABLE_MAGIC) {
            let (header, tail) = rest.split_at_checked(12)?;
            let flags = word(header, 0);
            let prior = word(header, 4);
            let count = word(header, 8);
            let reset = flags & 1 != 0;
            segmented_geometry=composable&&flags&4!=0;
            if geometry_count != 0 || flags > if segmented_geometry{7}else{3} || count as usize > if segmented_geometry{MAX_SEGMENT_BATCHES}else{MAX_GEOMETRIES} ||
                (reset && prior != 0) || (!reset && prior == id) { return None; }
            // Every reset replaces the entire generation, including an opt-in retained reset.
            retain_undrawn = !reset && flags & 2 != 0;
            batches = Some(count);
            rest = tail;
            if reset { None } else { Some(prior) }
        } else { base };
        if reflection.as_ref().is_some_and(|plan|base.is_none()&&!plan.update){return None;}
        if hook_block.is_some()&&base.is_none()&&hook_catalog.is_none(){return None;}
        let mut large_instance_profile=false;
        let instance_updates = if matches!(magic,INSTANCED_MAGIC|MIXED_MAGIC|COMPOSABLE_MAGIC) {
            let (length, tail)=rest.split_at_checked(4)?;
            let (instances, tail)=tail.split_at_checked(word(length,0) as usize)?;
            rest=tail;
            let updates=parse_instance_updates(instances, composable)?;
            large_instance_profile=word(instances,0)&LARGE_INSTANCE_TAG!=0;
            if large_instance_profile {
                // A small delta must not reserve an unrecoverable full native frame.
                let full=updates.iter().try_fold(4usize,|bytes,u|bytes.checked_add(32+u.count as usize*if u.colors.is_some(){80}else{64}))?;
                if bytes.len().checked_sub(instances.len())?.checked_add(full)?>TEXTURED_LIMIT{return None;}
            }
            if base.is_none() && updates.iter().any(|u| u.matrix_start!=0 || u.matrix_count!=u.count ||
                (u.colors.is_some() && (u.color_start!=0 || u.color_count!=u.count))) { return None; }
            updates
        } else { Vec::new() };
        let group_geometry: BTreeMap<u32,(u32,u32)>=instance_updates.iter().map(|u|(u.group_id,(u.geometry_id,u.mode))).collect();
        let mut referenced_groups=BTreeSet::new();
        let mut palettes = Vec::new();
        let mut pose_bytes = 0;
        if stride == SKIN_STRIDE {
            let (length, content) = rest.split_at_checked(4)?;
            let count = word(length, 0) as usize;
            // Mixed profile v1 is rigid; even an unused palette is not admitted.
            if magic==MIXED_MAGIC && count!=0 { return None; }
            let (definitions, mut pose) = content.split_at_checked(content.len().checked_sub(count)?)?;
            rest = definitions;
            pose_bytes = count + 4;
            while !pose.is_empty() {
                if palettes.len() >= draw_count { return None; }
                let (head, tail) = pose.split_at_checked(4)?;
                let joints = word(head, 0) as usize;
                if !(1..=MAX_JOINTS).contains(&joints) { return None; }
                let (bytes, tail) = tail.split_at_checked(64 * joints)?;
                palettes.push(bytes.chunks_exact(64).map(|m| floats(m, 0)).collect::<Option<Vec<_>>>()?);
                pose = tail;
            }
        }
        let (defined, geometry) = geometry_list(rest, geometry_count, stride)?;
        let mut live_ids = BTreeSet::new();
        let mut draws = Vec::with_capacity(draw_count);
        let mut blended_pass = false;
        for (index, d) in bytes[draw_offset..draw_end].chunks_exact(draw_bytes).enumerate() {
            let geometry_id = word(d, 0);
            let albedo = radiance(d, 68)?;
            let [roughness, metallic] = floats(d, 80)?;
            live_ids.insert(geometry_id);
            if geometry_id == 0 || live_ids.len() > geometry_limit(segmented_geometry) ||
                (base.is_none() && batches.is_none() && !defined.contains(&geometry_id)) ||
                ![roughness,metallic].iter().all(|v| (0. ..=1.).contains(v)) {
                return None;
            }
            let (page, flags) = if format != MAGIC { (word(d, 88) as usize, word(d, 92)) } else { (0, 0) };
            let (metal_rough_page, normal_page, palette, normal_scale) = if stride == SKIN_STRIDE {
                (word(d, 96) as usize, word(d, 100) as usize, word(d, 104) as usize, floats(d, 108)?)
            } else { (0, 0, 0, [1.; 2]) };
            let direct_policy=policies.get(index).copied().unwrap_or(0);
            let policy=advanced_shadow.as_ref().map_or(direct_policy,|plan|plan.draws[index].lighting_policy(direct_policy&4!=0));
            let transparent = flags & 4 != 0;
            let water_draw=water.as_ref().is_some_and(|plan|plan.row(index).is_some());
            let masked = composable && flags & 8 != 0;
            let unlit = composable && flags & 16 != 0;
            let additive = composable && flags & 32 != 0;
            let advanced_transparency=composable && flags&64!=0;
            let depth_write=!transparent || (advanced_transparency && flags&128!=0);
            if !albedo.iter().all(|v|(0. ..=if advanced_transparency||hook_block.is_some() {16.} else {1.}).contains(v)) {return None;}
            if composable && ((flags & 128 != 0 && !advanced_transparency) || (advanced_transparency && !transparent) || (masked && transparent) || (additive && !transparent) ||
                (!masked && !transparent && flags >> 8 != 0)) { return None; }
            if advanced_shadow.is_some()&&policy&2!=0&&(unlit||
                (index>=main_count&&!reflection.as_ref().is_some_and(|plan|plan.shadows))){return None;}
            // A reflected-only draw cannot join the main shadow or blend pass.
            if index>=main_count && ((!composable && transparent) || policy&9!=0) {return None;}
            // E3D7/8 allow ordinary blend flags. E3DA adds them to a distinct
            // instanced stream; E3D9 retains its opaque-only contract.
            // A shadow-only draw never enters the blend pass.
            if transparent || water_draw {
                if !matches!(format,RESIDENT_MAGIC|MIXED_MAGIC|COMPOSABLE_MAGIC) || (!composable && flags & 0xf8 != 0) || policy & 9 != 0 { return None; }
                if index<main_count {blended_pass = true;}
            } else if (!composable && flags > (if stride == SKIN_STRIDE { 3 } else { 1 })) ||
                (index<main_count && blended_pass && policy & 8 == 0) { return None; }
            if [page, normal_page, metal_rough_page].into_iter().any(|p| p >= crate::frame::PAGE_SLOTS)
                || palette > palettes.len() { return None; }
            if uv_transforms.as_ref().is_some_and(|plan|plan.transform(index).is_some()&&page==0){return None;}
            if billboards.as_ref().is_some_and(|plan|plan.row(index).is_some()&&(flags&1==0||palette!=0||policy&9!=0)){return None;}
            let instance_group=if matches!(magic,INSTANCED_MAGIC|MIXED_MAGIC|COMPOSABLE_MAGIC) {word(d,128)} else {0};
            if instance_group != 0 {
                // Whole groups retain authored row order; normal-alpha groups require the explicit v9 mode.
                let mode=if advanced_transparency {4} else if transparent && additive {2} else {0};
                if palette!=0 || (transparent && !additive && !advanced_transparency) || group_geometry.get(&instance_group)!=Some(&(geometry_id,mode)) {return None;}
                referenced_groups.insert(instance_group);
            }
            let maps=material_rows.as_ref().map_or_else(SurfaceMaps::default,|rows|rows[index]);
            if water_draw&&(transparent||masked||unlit||flags&1==0||policy&9!=0||instance_group!=0||palette!=0||page!=0||normal_page!=0||metal_rough_page!=0||maps.emission!=0||maps.occlusion!=0||metallic!=0.){return None;}
            if unlit && (maps.emission!=0 || maps.occlusion!=0) { return None; }
            let sampler_codes=sampler_rows.as_ref().map_or([0;5],|rows|rows[index]);
            if sampler_codes.into_iter().zip([page,metal_rough_page,normal_page,maps.emission,maps.occlusion]).any(|(code,page)| code!=0&&page==0){return None;}
            let material_scalar = (flags >> 8) as f32 / 0xff_ffff as f32;
            let opacity = if transparent { material_scalar } else { 1. };
            let alpha_cutoff = masked.then_some(material_scalar);
            draws.push(Draw { geometry: geometry_id, instance_group, page, lighting_policy: policy, double_sided: flags & 1 != 0, vertex_colors: flags & 2 != 0,
                transparent, opacity, alpha_cutoff, unlit, additive, advanced_transparency, depth_write,
                emissive: if stride == SKIN_STRIDE { radiance(d, 116)? } else { [0.; 3] },
                emissive_page:maps.emission,occlusion_page:maps.occlusion,occlusion_strength:maps.strength,sampler_codes,
                metal_rough_page, normal_page, normal_scale, palette: palette.checked_sub(1),
                world: floats(d, 4)?, albedo, roughness, metallic });
        }
        if referenced_groups.len()!=instance_updates.len(){return None;}
        if let Some(plan)=&water{
            if !plan.rows.is_empty(){
                let prefix=plan.desc.opaque_count as usize;
                for (index,draw) in draws.iter().take(main_count).enumerate(){
                    if index<prefix&&(draw.transparent||draw.lighting_policy&8!=0||billboards.as_ref().is_some_and(|p|p.row(index).is_some())){return None;}
                    if index>=prefix&&!draw.transparent&&draw.lighting_policy&8==0&&plan.row(index).is_none(){return None;}
                }
            }
        }
        if ibl.as_ref().is_some_and(|plan|!plan.valid_materials(|i|draws[i].unlit)){return None;}
        let hook_draws=match hook_block{Some(bytes)=>parse_hook_draws(bytes,draws.len(),|i|draws[i].instance_group!=0,lighting.enabled,hook_catalog.as_ref())?,None=>Vec::new()};
        if billboards.as_ref().is_some_and(|plan|hook_draws.iter().any(|hook|plan.row(hook.draw).is_some())){return None;}
        if water.as_ref().is_some_and(|plan|!plan.rows.is_empty()&&hook_draws.iter().any(|hook|hook.draw<plan.desc.opaque_count as usize||plan.row(hook.draw).is_some())){return None;}
        if draws.iter().enumerate().any(|(i,d)|!d.advanced_transparency&&d.albedo.iter().any(|&v|v>1.)&&hook_draws.binary_search_by_key(&i,|h|h.draw).is_err()){return None;}
        // REF1 has independent camera ordering, with a transparent suffix in v6.
        // No mirror-only draw can cast into the main map or sample its own target.
        if let Some(plan)=&reflection {
            let mut blended=false;
            for &index in &plan.mirror_draws {
                let d=&draws[index];
                if water.as_ref().is_some_and(|p|p.row(index).is_some()){return None;}
                if d.lighting_policy&8!=0 || (d.transparent&&!composable) || (!d.transparent&&blended) {return None;}
                blended|=d.transparent;
            }
            if ibl.as_ref().is_some_and(|ibl|plan.receivers.iter().any(|r|ibl.materials[r.index].1&1==0)){return None;}
            if plan.receivers.iter().any(|r|{
                let d=&draws[r.index];
                d.transparent||d.lighting_policy&8!=0 || (composable && (d.unlit||d.alpha_cutoff.is_some()||d.instance_group!=0))
            }) {return None;}
        }
        if let Some(thin)=&mut thin_transmission{
            if water.as_ref().is_some_and(|p|!p.rows.is_empty()&&p.desc.opaque_count!=thin.desc.main_opaque_count){return None;}
            // The GPU uses the raw main prefix index. The producer always
            // appends shadow-only records after the visible ordered list;
            // reject a forged hole that would shorten the opaque snapshot.
            let mut shadow_tail=false;
            for draw in draws.iter().take(main_count){
                if draw.lighting_policy&8!=0{shadow_tail=true;}
                else if shadow_tail{return None;}
            }
            let ordered=|i:usize|draws[i].transparent||water.as_ref().is_some_and(|p|p.row(i).is_some());
            let main=(0..main_count).filter(|&i|draws[i].lighting_policy&8==0).map(|i|(i,ordered(i)));
            let mirror=reflection.iter().flat_map(|p|p.mirror_draws.iter().copied()).map(|i|(i,ordered(i)));
            thin.validate_orders(main,mirror)?;
            for &index in thin.rows.keys(){
                let d=&draws[index];
                if !d.transparent||d.depth_write||d.double_sided||d.vertex_colors||d.unlit||d.additive||d.alpha_cutoff.is_some()||
                    d.instance_group!=0||d.palette.is_some()||d.lighting_policy&9!=0||d.metallic!=0.||
                    [d.page,d.normal_page,d.metal_rough_page,d.occlusion_page,d.emissive_page].into_iter().any(|p|p!=0)||
                    water.as_ref().is_some_and(|p|p.row(index).is_some())||
                    billboards.as_ref().is_some_and(|p|p.row(index).is_some())||
                    hook_draws.iter().any(|h|h.draw==index)||reflection.as_ref().is_some_and(|p|p.receiver(index).is_some())
                {return None;}
            }
        }
        // Full packets historically allow a definition with no draw. A delta is bounded by
        // its complete visible set: unused definitions cannot leave hidden resident meshes.
        if base.is_some() || batches.is_some() {
            if !defined.is_subset(&live_ids) { return None; }
        } else { live_ids = defined; }
        Some(Self {
            id, base, format, batches, retain_undrawn, segmented_geometry, live_ids, palettes, pose_bytes: pose_bytes + lighting_bytes, lighting,
            fx, reflection, post, depth_post, scene_scale, ibl, linear_fog, sky_cube, advanced_shadow, uv_transforms, billboards, water, thin_transmission, tiled_lights, shader_catalog:None, shader_draws:Vec::new(),
            hook_profile:hook_block.is_some(),hook_catalog,hook_draws,
            clear, view_projection: floats(bytes, 24)?, eye: floats(bytes, 88)?, to_sun: floats(bytes, 100)?,
            sun: radiance(bytes, 112)?, sky: radiance(bytes, 124)?, ground: radiance(bytes, 136)?,
            ambient: radiance(bytes, 148)?, geometry, draws, instance_updates, large_instance_profile, overlay,layer_placements,coded_hud,overlay_wire_bytes:wire_overlay.len(),
        })
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;

    fn fixture() -> Vec<u8> {
        let mut bytes = vec![0; FRAME_HEADER];
        set(&mut bytes, 0, MAGIC);
        set(&mut bytes, 4, 38);
        set(&mut bytes, 8, 24);
        set(&mut bytes, 12, 1);
        set(&mut bytes, 16, 2);
        set(&mut bytes, 20, 0x0b1020ff);
        for n in [17u32, 3, 3] { bytes.extend(n.to_le_bytes()); }
        for v in [[0., 0., 0.], [1., 0., 0.], [0., 1., 0.]] {
            for f in v.into_iter().chain([0., 0., 1.]) { bytes.extend(f32::to_le_bytes(f)); }
        }
        for i in [0u32, 1, 2] { bytes.extend(i.to_le_bytes()); }
        for _ in 0..2 {
            let mut draw = [0; DRAW_BYTES];
            set(&mut draw, 0, 17);
            set(&mut draw, 80, 0.75f32.to_bits());
            bytes.extend(draw);
        }
        for i in [0x32524745u32, 38, 960, 540, 0, 0] { bytes.extend(i.to_le_bytes()); }
        bytes
    }
    #[test]
    fn frame_owns_the_matching_light_payload_and_keeps_its_hud_offset() {
        let mut packet = fixture();
        let hud = packet.split_off(packet.len() - 24);
        let start = packet.len();
        packet.resize(start + 160, 0);
        set(&mut packet, 16, (160 << 16) | 2);
        packet[start..start+4].copy_from_slice(b"LIT1");
        set(&mut packet, start + 4, 1);
        set(&mut packet, start + 8, 1024);
        set(&mut packet, start + 140, 8f32.to_bits());
        packet[start + 156] = 7;
        packet[start + 157] = 9;
        packet.extend_from_slice(&hud);
        let frame = WorldFrame::parse(&packet).unwrap();
        assert_eq!(frame.overlay, &hud);
        assert!(frame.lighting.enabled);
        assert_eq!(frame.draws[0].lighting_policy, 7);
        assert_eq!(frame.draws[1].lighting_policy, 9);
        for [declared, count] in [[159,2], [160,1], [0xffff,2], [160,0xffff]] {
            let mut bad = packet.clone();
            set(&mut bad, 16, (declared << 16) | count);
            assert!(WorldFrame::parse(&bad).is_none());
        }
    }

    pub(crate) fn textured_fixture() -> Vec<u8> {
        let source = fixture();
        let mut packet = source[..FRAME_HEADER + 12].to_vec();
        set(&mut packet, 0, TEXTURED_MAGIC);
        let source_index = FRAME_HEADER + 12 + 3 * 24;
        for vertex in source[FRAME_HEADER + 12..source_index].chunks_exact(24) {
            packet.extend(vertex);
            packet.extend(0.25f32.to_le_bytes());
            packet.extend(1.25f32.to_le_bytes());
        }
        packet.extend(&source[source_index..source_index + 12]);
        for draw in source[source_index + 12..source.len() - 24].chunks_exact(DRAW_BYTES) {
            packet.extend(draw);
            packet.extend(255u32.to_le_bytes());
            packet.extend(1u32.to_le_bytes());
        }
        packet.extend(&source[source.len() - 24..]);
        packet
    }

    #[test]
    fn textured_packet_preserves_uv_page_and_face_mode_and_rejects_corrupt_records() {
        let packet = textured_fixture();
        let start = packet.len() - 24 - 2 * TEXTURED_DRAW_BYTES;
        let world = WorldFrame::parse(&packet).unwrap();
        assert_eq!(world.geometry[0].stride, 32);
        assert_eq!(world.geometry[0].vertices.len(), 96);
        assert_eq!(world.draws[0].page, 255);
        assert!(world.draws[1].double_sided);
        for (offset, bad) in [(FRAME_HEADER + 12 + 24, f32::NAN.to_bits()), (start + 88, 256), (start + 92, 2)] {
            let mut invalid = packet.clone();
            set(&mut invalid, offset, bad);
            assert!(WorldFrame::parse(&invalid).is_none());
        }
    }

    pub(crate) fn pose_fixture(delta: bool) -> Vec<u8> {
        let source = fixture();
        let mut bytes = source[..FRAME_HEADER].to_vec();
        set(&mut bytes, 0, if delta { SKIN_DELTA_MAGIC } else { SKIN_MAGIC });
        set(&mut bytes, 12, u32::from(!delta));
        set(&mut bytes, 16, 1);
        if delta { bytes.extend(37u32.to_le_bytes()); }
        bytes.extend(68u32.to_le_bytes());
        if !delta {
            for count in [17u32, 3, 3] { bytes.extend(count.to_le_bytes()); }
            for _ in 0..3 {
                let mut vertex = [0; SKIN_STRIDE];
                set(&mut vertex, 36, 1.0f32.to_bits());
                set(&mut vertex, 52, 0.5f32.to_bits());
                bytes.extend(vertex);
            }
            for i in [0u32, 1, 2] { bytes.extend(i.to_le_bytes()); }
        }
        bytes.extend(1u32.to_le_bytes());
        for i in 0..16 { bytes.extend((if i % 5 == 0 { 1f32 } else { 0. }).to_le_bytes()); }
        let mut draw = [0; SKIN_DRAW_BYTES];
        for (at, value) in [(0,17), (88,7), (92,3), (96,8), (100,9), (104,1),
            (108,1.0f32.to_bits()), (112,0.5f32.to_bits()), (116,2.0f32.to_bits())] {
            set(&mut draw, at, value);
        }
        bytes.extend(draw);
        bytes.extend(&source[source.len()-24..]);
        bytes
    }

    #[test]
    fn full_pose_keeps_material_views_and_bounds_shader_joint_reads() {
        let bytes = pose_fixture(false);
        let frame = WorldFrame::parse(&bytes).unwrap();
        assert_eq!(frame.format, SKIN_MAGIC);
        assert_eq!(frame.palettes[0][0][15], 1.);
        assert!(frame.valid_palettes(|_| None));
        let draw = &frame.draws[0];
        assert!(draw.vertex_colors && draw.double_sided);
        assert_eq!((draw.page, draw.metal_rough_page, draw.normal_page), (7, 8, 9));
        assert_eq!(draw.normal_scale, [1., 0.5]);
        assert_eq!(draw.emissive, [2., 0., 0.]);
        let first_vertex = FRAME_HEADER + 4 + 12;
        let pose = bytes.len() - 24 - SKIN_DRAW_BYTES - 68;
        let draw = pose + 68;
        for (at, value) in [(FRAME_HEADER, u32::MAX), (first_vertex + 36, (-1f32).to_bits()),
            (first_vertex + 40, 1.1f32.to_bits()), (first_vertex + 52, f32::NAN.to_bits()),
            (first_vertex + 56, (-0.1f32).to_bits()), (first_vertex + 64, 1.1f32.to_bits()),
            (first_vertex + 32, 56), (pose, 57), (pose + 4, f32::INFINITY.to_bits()),
            (draw + 96, 256), (draw + 100, 256), (draw + 104, 2), (draw + 112, f32::NAN.to_bits()),
            (draw + 116, (-0.5f32).to_bits())] {
            let mut bad = bytes.clone();
            set(&mut bad, at, value);
            assert!(WorldFrame::parse(&bad).is_none(), "offset {at}");
        }
        let mut bad = bytes;
        bad[first_vertex + 35] = 1; // Even the fourth zero-weight lane indexes the palette.
        assert!(!WorldFrame::parse(&bad).unwrap().valid_palettes(|_| None));
    }

    #[test]
    fn pose_only_delta_checks_resident_geometry_and_budgets_full_recovery() {
        let bytes = pose_fixture(true);
        let frame = WorldFrame::parse(&bytes).unwrap();
        assert!(frame.geometry.is_empty());
        assert!(frame.valid_palettes(|id| (id == 17).then_some(1)));
        assert!(!frame.valid_palettes(|_| Some(2)));
        let max_mesh = TEXTURED_LIMIT - FRAME_HEADER - 4 - 68 - SKIN_DRAW_BYTES - 24 - 12;
        assert_eq!(frame.validate_delta(Some((37, SKIN_MAGIC)), |_| Some(max_mesh)), Ok(()));
        assert_eq!(frame.validate_delta(Some((37, SKIN_MAGIC)), |_| Some(max_mesh + 1)), Err(DeltaError::OverBudget));
        assert_eq!(frame.validate_delta(Some((37, TEXTURED_MAGIC)), |_| Some(32)), Err(DeltaError::MissingBase));
    }

    #[test]
    fn segmented_staging_admits_all_128_mesh_handles_but_no_extra_packet() {
        let mut staged = StagedMeshes::<usize>::default();
        let segment = |index: u32, count: u32| {
            let mut packet = Vec::new();
            for word in [u32::from_le_bytes(*b"E3G2"), 38, index, count, index + 1, 3, 3, 0] {
                packet.extend(word.to_le_bytes());
            }
            packet.resize(32 + 3 * SKIN_STRIDE, 0);
            for vertex in 0..3u32 { packet.extend(vertex.to_le_bytes()); }
            packet
        };
        for index in 0..128 {
            assert_eq!(staged.stage(&segment(index, 128), |g| Some(g.vertices.len()), |_| {}), Ok(()));
        }
        assert_eq!(staged.meshes.len(), 128);
        assert_eq!(staged.stage(&segment(0, 129), |_| Some(0), |_| {}), Err(StageError::Invalid));
        assert!(staged.meshes.is_empty());
    }

    // An E3D7 reset is a compact scene description: it cannot become visible
    // until every definition has arrived via ordered, independently bounded batches.
    #[test]
    fn segmented_mesh_is_atomic_validated_and_preserves_exact_original_bytes() {
        const HEADER:usize=32;
        const PACKET:usize=2*1024*1024;
        let mut draw=composable_material_fixture(38,None,2);
        // The composable fixture references one shared geometry ID (17).
        set(&mut draw,160,7);
        let frame=WorldFrame::parse(&draw).expect("segmented flag");
        assert!(frame.segmented_geometry);
        let vertices=32000u32;
        let index_count=3u32;
        let mut original=vec![0u8; vertices as usize*68+index_count as usize*4];
        let at=vertices as usize*68;
        original[at+4..at+8].copy_from_slice(&1u32.to_le_bytes());
        original[at+8..at+12].copy_from_slice(&(vertices-1).to_le_bytes());
        assert!(original.len()>PACKET);
        let packets:Vec<Vec<u8>>=original.chunks(PACKET-HEADER).enumerate().map(|(i,chunk)|{
            let mut p=Vec::new();
            for w in [u32::from_le_bytes(*b"E3G2"),38,i as u32,2,17,vertices,index_count,(i*(PACKET-HEADER))as u32]{p.extend(w.to_le_bytes());}
            p.extend(chunk);p
        }).collect();
        let mut staged=StagedMeshes::<usize>::default();
        let mut uploads=0;let mut destroys=0;
        let mut push=|g:&Geometry<'_>|{uploads+=1;assert_eq!([g.vertices,g.indices].concat(),original);Some(g.vertices.len()+g.indices.len())};
        assert_eq!(staged.stage(&packets[0],&mut push,|_|{}),Ok(()));
        assert!(staged.meshes.is_empty());assert!(!staged.complete(&frame));
        assert_eq!(staged.staged_payload_bytes(),original.len()+12);
        assert_eq!(staged.assembly_peak_bytes(),original.len()+12);
        let mut wrong=packets[1].clone();set(&mut wrong,28,0);
        assert_eq!(staged.stage(&wrong,&mut push,|_|destroys+=1),Err(StageError::Invalid));
        assert!(staged.meshes.is_empty());assert_eq!(staged.staged_payload_bytes(),0);
        for p in &packets {assert_eq!(staged.stage(p,&mut push,|_|destroys+=1),Ok(()));}
        assert!(staged.complete(&frame));
        assert_eq!(staged.meshes.get(&17),Some(&original.len()));
        // Synchronous GL upload may drop its temporary assembly immediately;
        // sequence identity, logical budget and peak are unaffected. The FFI
        // path keeps its borrowed spans until the next call instead.
        assert!(staged.assembly_cpu_bytes()>=original.len()+12);
        staged.release_completed_payload();
        assert_eq!(staged.assembly_cpu_bytes(),0);
        assert_eq!(staged.staged_payload_bytes(),original.len()+12);
        assert_eq!(staged.assembly_peak_bytes(),original.len()+12);
        assert!(staged.complete(&frame));
        assert_eq!(staged.stage(&packets[1],&mut push,|_|destroys+=1),Err(StageError::Invalid));
        assert_eq!((uploads,destroys),(1,1));assert!(staged.meshes.is_empty());
        let mut old=draw.clone();set(&mut old,160,3);assert!(!WorldFrame::parse(&old).unwrap().segmented_geometry);
        set(&mut draw,168,129);assert!(WorldFrame::parse(&draw).is_none());
    }

    #[test]
    fn staged_gpu_meshes_retain_sizes_not_duplicate_host_geometry() {
        let packet=batch_packet(38,0,1,17);
        let batch=GeometryBatch::parse(&packet).unwrap();
        let g=&batch.geometry[0];
        let expected=g.vertices.len()+g.indices.len();
        let mut staged=StagedMeshes::default();
        assert_eq!(staged.stage(&packet,|g|Some(GeometryRetention::streamed(g)),|_|{}),Ok(()));
        let mesh=&staged.meshes[&17];
        assert_eq!(mesh.gpu_bytes(),expected);
        assert_eq!(mesh.index_count(),g.indices.len()/4);
        assert_eq!(mesh.required_joints,g.required_joints);
        assert_eq!(mesh.cpu_bytes(),0);
        assert!(!mesh.matches_inline(g));
        // The older inline frame has no immutable staging identity. Only its
        // exact previous byte sequence may skip re-upload, never a byte count.
        let inline=GeometryRetention::inline(g);
        assert_eq!(inline.gpu_bytes(),expected);
        assert!(inline.cpu_bytes()>=expected);
        assert!(inline.matches_inline(g));
        let mut changed=g.vertices.to_vec();changed[0]^=1;
        let edited=Geometry{vertices:&changed,..*g};
        assert!(!inline.matches_inline(&edited));
        assert!(!inline.matches_inline(&Geometry{stride:g.stride+4,..*g}));
    }

    pub(crate) fn batch_packet(target: u32, ordinal: u32, count: u32, geometry_id: u32) -> Vec<u8> {
        let full = pose_fixture(false);
        let mut bytes = Vec::new();
        for field in [GEOMETRY_BATCH_MAGIC, target, ordinal, count, 1, SKIN_MAGIC] {
            bytes.extend(field.to_le_bytes());
        }
        bytes.extend(&full[164..164 + 12 + 3 * SKIN_STRIDE + 12]);
        set(&mut bytes, 24, geometry_id);
        bytes
    }

    pub(crate) fn resident_frame(reset: bool, count: u32) -> Vec<u8> {
        let compact = pose_fixture(true);
        let mut bytes = compact[..FRAME_HEADER].to_vec();
        set(&mut bytes, 0, RESIDENT_MAGIC);
        for word in [u32::from(reset), if reset { 0 } else { 37 }, count] { bytes.extend(word.to_le_bytes()); }
        bytes.extend(&compact[FRAME_HEADER + 4..]);
        bytes
    }

    // A compact E3D9 packet uses the existing resident geometry envelope and
    // places independently bounded matrix/color ranges before the palette.
    pub(crate) fn instance_fixture(id: u32, base: Option<u32>, batches: u32, active: u32,
                                  matrix_start: u32, matrix_count: u32, colors: bool,
                                  color_start: u32, color_count: u32) -> Vec<u8> {
        let old = resident_frame(base.is_none(), batches);
        let mut bytes = old[..172].to_vec();
        set(&mut bytes, 0, u32::from_le_bytes(*b"E3D9"));
        set(&mut bytes, 4, id);
        set(&mut bytes, 164, base.unwrap_or(0));
        let mut section = Vec::new();
        for field in [1, 123, 17, active, u32::from(colors), matrix_start, matrix_count, color_start, color_count] {
            section.extend(field.to_le_bytes());
        }
        for instance in matrix_start..matrix_start + matrix_count {
            for i in 0..16 {
                let value = if i == 12 { instance as f32 + 1.0 } else if i % 5 == 0 { 1.0 } else { 0.0 };
                section.extend(value.to_le_bytes());
            }
        }
        for instance in color_start..color_start + color_count {
            for value in [instance as f32 / 4096., 1., 0., 1.] { section.extend(value.to_le_bytes()); }
        }
        bytes.extend((section.len() as u32).to_le_bytes());
        bytes.extend(section);
        bytes.extend(0u32.to_le_bytes()); // no skin palettes
        let offset = old.len() - 24 - SKIN_DRAW_BYTES;
        let mut draw = old[offset..old.len()-24].to_vec();
        set(&mut draw, 104, 0);
        bytes.extend(draw);
        bytes.extend(123u32.to_le_bytes());
        let mut hud = old[old.len()-24..].to_vec();
        set(&mut hud, 4, id);
        bytes.extend(hud);
        bytes
    }

    #[test]
    fn composable_particle_rows_require_matching_additive_draw_and_cannot_leak_alpha_into_opaque_delta() {
        let mut reset=instance_fixture(38,None,1,2,0,2,true,0,2);
        set(&mut reset,0,COMPOSABLE_MAGIC);
        let draw=reset.len()-24-INSTANCE_DRAW_BYTES;
        set(&mut reset,192,3); // row flag: colors and additive particle
        set(&mut reset,draw+92,(0xffffff<<8)|4|16|32);
        let color=212+128;
        set(&mut reset,color+12,0.25f32.to_bits());
        set(&mut reset,color+16+12,0.5f32.to_bits());
        let frame=WorldFrame::parse(&reset).expect("composable additive particles");
        assert!(frame.draws[0].transparent&&frame.draws[0].additive);
        let first=resolve_instances(&frame,&BTreeMap::new(),false).unwrap();
        assert_eq!(first[&123].colors.as_ref().unwrap()[3],0.25);
        assert_eq!(first[&123].colors.as_ref().unwrap()[7],0.5);
        for (at,value) in [
            (0,INSTANCED_MAGIC),(192,1),(192,7),(draw+92,(0xffffff<<8)|4),
            (draw+92,16),(color+12,1.1f32.to_bits()),(color+12,f32::NAN.to_bits()),
        ] {
            let mut invalid=reset.clone();set(&mut invalid,at,value);
            assert!(WorldFrame::parse(&invalid).is_none(),"invalid particle lane: {at} {value}");
        }
        let mut delta=instance_fixture(39,Some(38),0,2,0,0,true,1,1);
        set(&mut delta,0,COMPOSABLE_MAGIC);
        let draw=delta.len()-24-INSTANCE_DRAW_BYTES;
        set(&mut delta,192,3);set(&mut delta,draw+92,(0x800000<<8)|4|16|32);
        set(&mut delta,212+12,0.75f32.to_bits());
        let frame=WorldFrame::parse(&delta).unwrap();
        let next=resolve_instances(&frame,&first,true).unwrap();
        assert_eq!(next[&123].matrices,first[&123].matrices);
        assert_eq!(next[&123].colors.as_ref().unwrap()[3],0.25);
        assert_eq!(next[&123].colors.as_ref().unwrap()[7],0.75);
        // A producer cannot relabel the retained fractional colors as opaque.
        let mut opaque=instance_fixture(40,Some(39),0,2,0,0,true,0,0);
        set(&mut opaque,0,COMPOSABLE_MAGIC);
        let frame=WorldFrame::parse(&opaque).unwrap();
        assert_eq!(resolve_instances(&frame,&next,true),Err(InstanceError::Invalid));
    }

    #[test]
    fn advanced_transparency_rows_and_depth_flags_require_v9_and_validate_retained_ranges() {
        let mut reset=instance_fixture(38,None,1,2,0,2,true,0,2);
        set(&mut reset,0,COMPOSABLE_MAGIC);set(&mut reset,192,5);
        let draw=reset.len()-24-INSTANCE_DRAW_BYTES;
        set(&mut reset,draw+92,(0xffffff<<8)|4|16|64|128);
        set(&mut reset,draw+68,4f32.to_bits());set(&mut reset,340,6f32.to_bits());set(&mut reset,352,0.25f32.to_bits());
        let frame=WorldFrame::parse(&reset).expect("advanced transparent rows");
        assert!(frame.draws[0].advanced_transparency&&frame.draws[0].depth_write);
        let first=resolve_instances(&frame,&BTreeMap::new(),false).unwrap();
        assert_eq!(first[&123].colors.as_ref().unwrap()[0],6.);
        for (at,value) in [(0,MIXED_MAGIC),(192,7),(192,3),(draw+92,(0xffffff<<8)|4|16|128),(draw+92,64),(draw+68,17f32.to_bits()),(340,17f32.to_bits()),(352,1.1f32.to_bits())] {
            let mut invalid=reset.clone();set(&mut invalid,at,value);assert!(WorldFrame::parse(&invalid).is_none(),"invalid advanced lane {at} {value}");
        }
        let mut delta=instance_fixture(39,Some(38),0,2,0,0,true,0,0);
        set(&mut delta,0,COMPOSABLE_MAGIC);let draw=delta.len()-24-INSTANCE_DRAW_BYTES;
        set(&mut delta,192,5);set(&mut delta,draw+92,(0xffffff<<8)|4|16|32|64);
        let next=resolve_instances(&WorldFrame::parse(&delta).unwrap(),&first,true).unwrap();
        assert_eq!(next[&123].colors,first[&123].colors);
        // A mode switch cannot grandfather HDR or fractional rows into a legacy group.
        for (flags,draw_flags) in [(1,0),(3,(0xffffff<<8)|4|16|32)] {
            set(&mut delta,192,flags);set(&mut delta,draw+92,draw_flags);
            assert_eq!(resolve_instances(&WorldFrame::parse(&delta).unwrap(),&next,true),Err(InstanceError::Invalid));
        }
    }

    // One authored instance group plus two ordinary translucent draws. Ordered
    // draws deliberately share geometry so the mixed frame cannot fake work by
    // expanding the instance group to individual copies.
    pub(crate) fn mixed_material_fixture(id: u32, base: Option<u32>, batches:u32) -> Vec<u8> {
        let mut bytes=instance_fixture(id,base,batches,2,0,if base.is_none(){2}else{0},true,0,if base.is_none(){2}else{0});
        set(&mut bytes,0,u32::from_le_bytes(*b"E3DA"));
        let hud=bytes.split_off(bytes.len()-24);
        let start=bytes.len()-INSTANCE_DRAW_BYTES;
        let mut draw=bytes[start..].to_vec();
        set(&mut draw,128,0); // The blended pass never owns instance rows.
        set(&mut draw,92,(0x7fffffu32<<8)|4);
        set(&mut draw,88,7);
        bytes.extend_from_slice(&draw);
        set(&mut draw,92,(0x3fffffu32<<8)|4);
        set(&mut draw,88,8);
        bytes.extend_from_slice(&draw);
        bytes.extend(hud);
        set(&mut bytes,16,3);
        bytes
    }

    #[test]
    fn mixed_materials_preserve_depth_order_ordinary_alpha_and_instance_ownership() {
        let reset=mixed_material_fixture(38,None,1);
        let f=WorldFrame::parse(&reset).expect("mixed simple profile");
        assert_eq!(f.format,u32::from_le_bytes(*b"E3DA"));
        assert_eq!(f.draws.iter().map(|d|(d.instance_group,d.transparent)).collect::<Vec<_>>(),
            [(123,false),(0,true),(0,true)]);
        assert!((f.draws[1].opacity-0.5).abs()<1e-6);
        assert!((f.draws[2].opacity-0.25).abs()<1e-6);
        let rows=resolve_instances(&f,&BTreeMap::new(),false).unwrap();
        let next=mixed_material_fixture(39,Some(38),0);
        let d=WorldFrame::parse(&next).unwrap();
        assert_eq!(resolve_instances(&d,&rows,true).unwrap()[&123].matrices,rows[&123].matrices);
        assert_eq!(d.validate_delta(Some((38,u32::from_le_bytes(*b"E3D9"))), |_|Some(12)),Err(DeltaError::MissingBase));
        assert!(d.validate_delta(Some((38,u32::from_le_bytes(*b"E3DA"))), |_|Some(12)).is_ok());

        let first=reset.len()-24-3*INSTANCE_DRAW_BYTES;
        let mut old=reset.clone();
        set(&mut old,0,u32::from_le_bytes(*b"E3D9"));
        assert!(WorldFrame::parse(&old).is_none(),"legacy E3D9 keeps its opaque-only contract");
        for (offset,value) in [
            (first+92,4|(0xffffff<<8)), // Blend one instance, forbidden.
            (first+INSTANCE_DRAW_BYTES+128,123), // Blended draw borrows group, forbidden.
            (first+2*INSTANCE_DRAW_BYTES+92,0), // Opaque after transparent, forbidden.
            (first+INSTANCE_DRAW_BYTES+92,0x8|4), // Reserved blend flag, forbidden.
        ] {
            let mut bad=reset.clone();
            set(&mut bad,offset,value);
            assert!(WorldFrame::parse(&bad).is_none(),"offset {offset}");
        }
        let mut advanced=reset.clone();
        let hud=advanced.len()-24;
        set(&mut advanced,hud,0x33524745);
        assert!(WorldFrame::parse(&advanced).is_none(),"advanced HUD is outside the mixed profile");
        let mut lighting=reset.clone();
        set(&mut lighting,16,(4<<16)|3);
        assert!(WorldFrame::parse(&lighting).is_none(),"lighting extension is outside the mixed profile");
    }

    // Compose an ordinary skin and two blended draws with a cutout instance
    // group; the transparent advanced HUD uses an actual indexed-free quad.
    pub(crate) fn composable_material_fixture(id: u32, base: Option<u32>, batches: u32) -> Vec<u8> {
        let mut bytes = mixed_material_fixture(id, base, batches);
        set(&mut bytes, 0, u32::from_le_bytes(*b"E3DB"));
        let hud = bytes.split_off(bytes.len() - 24);
        let first = bytes.len() - 3 * INSTANCE_DRAW_BYTES;
        set(&mut bytes, first + 92, (0x800000 << 8) | 8);
        set(&mut bytes, first + 2 * INSTANCE_DRAW_BYTES + 92, (0x400000 << 8) | 4 | 16 | 32);
        let mut skin = bytes[first..first + INSTANCE_DRAW_BYTES].to_vec();
        set(&mut skin, 92, 0);
        set(&mut skin, 104, 1);
        set(&mut skin, 128, 0);
        bytes.splice(first + INSTANCE_DRAW_BYTES..first + INSTANCE_DRAW_BYTES, skin);
        let palette_length = first - 4;
        set(&mut bytes, palette_length, 68);
        let mut palette = 1u32.to_le_bytes().to_vec();
        for i in 0..16 {
            palette.extend((if i % 5 == 0 { 1f32 } else { 0. }).to_le_bytes());
        }
        bytes.splice(first..first, palette);
        let mut hud = hud;
        set(&mut hud, 0, u32::from_le_bytes(*b"EGR6"));
        set(&mut hud, 20, 3);
        hud.extend(128u32.to_le_bytes()); // effect group enter
        hud.extend(2u32.to_le_bytes()); // blur only
        for value in [0f32, 0., 320., 192., 1.] { hud.extend(value.to_le_bytes()); }
        hud.extend(0u32.to_le_bytes()); // ordinary tagged quad
        hud.extend([10, 255, 255, 255]); // independent live HUD page and white tint
        for value in [1f32, 0., 0., 8., 0., 0., 4., 0., 0., 1., 1., 0., 0., 320., 192.] {
            hud.extend(value.to_le_bytes());
        }
        hud.extend(129u32.to_le_bytes()); // matched effect group exit
        set(&mut bytes, 8, hud.len() as u32);
        set(&mut bytes, 16, 4);
        bytes.extend(hud);
        bytes
    }

    pub(crate) fn composable_lighting_fixture(id: u32, base: Option<u32>, batches: u32) -> Vec<u8> {
        let mut packet = composable_material_fixture(id, base, batches);
        let hud_length = word(&packet, 8) as usize;
        let hud_offset = packet.len() - hud_length;
        let mut lighting = vec![0; 128 + 28 + 4];
        set(&mut lighting, 0, u32::from_le_bytes(*b"LIT1"));
        set(&mut lighting, 4, 1);
        set(&mut lighting, 12, 0.02f32.to_bits());
        for (offset, values) in [
            (16, [0.1f32, 0.2, 0.3]), (104, [0., 1., 0.]), (116, [1., 0.8, 0.6]),
            (128, [0., 2., 1.]), (144, [0.5, 0.6, 0.7]),
        ] {
            for (lane, value) in values.iter().enumerate() {
                set(&mut lighting, offset + 4 * lane, value.to_bits());
            }
        }
        set(&mut lighting, 140, 8f32.to_bits());
        lighting[156..160].copy_from_slice(&[4, 0, 4, 0]);
        set(&mut packet, 16, ((lighting.len() as u32) << 16) | 4);
        packet.splice(hud_offset..hud_offset, lighting);
        packet
    }

    pub(crate) fn composable_tiled_fixture(id:u32,base:Option<u32>,batches:u32)->Vec<u8> {
        let mut packet=composable_lighting_fixture(id,base,batches);
        let hud_len=word(&packet,8)as usize;let hud=packet.split_off(packet.len()-hud_len);
        let mut lighting=packet.split_off(packet.len()-160);
        let policy=lighting.split_off(156);let row=lighting[128..].to_vec();
        for _ in 1..8 {lighting.extend(&row);}
        lighting.extend(policy);set(&mut lighting,4,8);
        let mut tile=b"TIL1".to_vec();for v in [1u32,0,0,0] {tile.extend(v.to_le_bytes());}
        for v in [0f32,0.,2.,3.,1.,0.5,0.] {tile.extend(v.to_le_bytes());}
        let mut fx=vec![0u8;16];fx[..4].copy_from_slice(b"WFX1");set(&mut fx,8,2);
        for block in [&lighting,&tile] {fx.extend(&block[..4]);fx.extend((block.len()as u32).to_le_bytes());fx.extend(block);}
        let len=fx.len()as u32;set(&mut fx,4,len);set(&mut packet,16,(len<<16)|4);packet.extend(fx);packet.extend(hud);packet
    }
    #[test]
    fn composable_tiled_lane_cannot_enter_legacy_or_unlit_wire() {
        let bytes=composable_tiled_fixture(38,None,1);let frame=WorldFrame::parse(&bytes).unwrap();
        assert_eq!(frame.lighting.points.len(),8);assert_eq!(frame.tiled_lights.unwrap().main[0],[0.,0.,2.,3.,1.,0.5,0.]);
        let mut legacy=bytes.clone();set(&mut legacy,0,EFFECT_MAGIC);assert!(WorldFrame::parse(&legacy).is_none());
        let mut no_lit=bytes.clone();let hud=word(&bytes,8)as usize;let start=bytes.len()-hud-(word(&bytes,16)>>16)as usize;
        set(&mut no_lit,start+24,0);assert!(WorldFrame::parse(&no_lit).is_none());
    }

    fn advanced_shadow_block(kind:u32, rows:&[u32], mirrored:bool)->Vec<u8> {
        let tile_count=if kind==1{2}else{4};
        let mut bytes=vec![0;80+tile_count*80+rows.len()*4];
        let length=bytes.len()as u32;
        for (at,value) in [(0,u32::from_le_bytes(*b"SHD2")),(4,length),(8,1024),(12,tile_count as u32),(16,kind),
            (20,if kind==1{u32::MAX}else{0}),(24,if mirrored{0}else{u32::MAX}),(32,rows.len()as u32)] {set(&mut bytes,at,value);}
        if kind==1{
            for (at,value) in [(36,0.5f32),(40,10.),(44,20.),(64,-1.),(72,0.1)]{set(&mut bytes,at,value.to_bits());}
        }
        for k in 0..tile_count {
            let start=80+80*k;
            for i in [0,5,10,15]{set(&mut bytes,start+4*i,1f32.to_bits());}
            set(&mut bytes,start+64,0.001f32.to_bits());set(&mut bytes,start+68,0.02f32.to_bits());set(&mut bytes,start+72,2f32.to_bits());
        }
        for (i,row) in rows.iter().enumerate(){set(&mut bytes,80+80*tile_count+4*i,*row);}
        bytes
    }

    pub(crate) fn composable_advanced_shadow_fixture(id:u32,base:Option<u32>,batches:u32,kind:u32)->Vec<u8>{
        let mut packet=composable_lighting_fixture(id,base,batches);
        let hud_len=word(&packet,8)as usize;let hud=packet.split_off(packet.len()-hud_len);
        let lighting=packet.split_off(packet.len()-160);
        let shadow=advanced_shadow_block(kind,&[3|16,2|16,16,0],false);
        let mut fx=vec![0u8;16];fx[..4].copy_from_slice(b"WFX1");set(&mut fx,8,2);
        for bytes in [&lighting,&shadow]{fx.extend_from_slice(&bytes[..4]);fx.extend((bytes.len()as u32).to_le_bytes());fx.extend_from_slice(bytes);}
        let len=fx.len()as u32;set(&mut fx,4,len);set(&mut packet,16,(len<<16)|4);packet.extend(fx);packet.extend(hud);packet
    }

    #[test]
    fn composable_advanced_shadows_own_draw_roles_and_refuse_legacy_or_ambiguous_wire(){
        for kind in [1,2]{
            let packet=composable_advanced_shadow_fixture(38,None,1,kind);
            let parsed=WorldFrame::parse(&packet).expect("valid SHD2");
            assert_eq!(parsed.shadow_target_size(),1024);
            assert_eq!(parsed.lighting.shadow_size,0);
            let shadow=parsed.advanced_shadow.as_ref().unwrap();
            assert_eq!(shadow.tiles.len(),if kind==1{2}else{4});
            assert_eq!(shadow.draws[0].caster_mask,3);
            assert_eq!(parsed.draws.iter().map(|d|d.lighting_policy).collect::<Vec<_>>(),[7,3,6,0]);
            assert!(parsed.draws[0].alpha_cutoff.is_some()&&parsed.draws[0].instance_group!=0);
            assert!(parsed.draws[1].palette.is_some());
            let aux=packet.len()-parsed.overlay.len()-(word(&packet,16)>>16)as usize;
            let lit=aux+24;let block=lit+160+8;let rows=block+80+shadow.tiles.len()*80;
            for (at,value) in [(0,EFFECT_MAGIC),(lit+8,128),(lit+28,0.001f32.to_bits()),
                (lit+40,1f32.to_bits()),(rows+8,1),(rows+12,16),(rows+12,32),(rows,0xff)]{
                let mut bad=packet.clone();set(&mut bad,at,value);
                assert!(WorldFrame::parse(&bad).is_none(),"SHD2 accepted ambiguous {at}/{value}");
            }
            if kind==2{
                let mut bad=packet.clone();set(&mut bad,block+20,1);
                assert!(WorldFrame::parse(&bad).is_none(),"point index must exist in direct LIT1");
                let mut bad=packet.clone();set(&mut bad,block+24,0);
                assert!(WorldFrame::parse(&bad).is_none(),"mirror index without active mirror shadows");
            }
        }
    }

    #[test]
    fn composable_point_atlas_mirror_roles_are_checked_against_actual_reflection(){
        let mut packet=composable_reflection_fixture(38,None,1,true);
        let hud_len=word(&packet,8)as usize;let hud=packet.split_off(packet.len()-hud_len);
        let mut fx=packet.split_off(packet.len()-(word(&packet,16)>>16)as usize);
        let reflection=16+8+164+8;
        set(&mut fx,reflection+28,3); // actual refreshed reflection with shadow sharing
        let shadow=advanced_shadow_block(2,&[3|16,0,16,0,16,0],true);
        set(&mut fx,8,4);fx.extend_from_slice(b"SHD2");fx.extend((shadow.len()as u32).to_le_bytes());let shadow_start=fx.len();fx.extend(shadow);
        let len=fx.len()as u32;set(&mut fx,4,len);set(&mut packet,16,(len<<16)|6);
        let fx_start=packet.len();packet.extend(fx);packet.extend(hud);
        let parsed=WorldFrame::parse(&packet).unwrap();
        assert!(parsed.reflection.as_ref().unwrap().shadows);
        assert_eq!(parsed.advanced_shadow.as_ref().unwrap().mirror_point_index,Some(0));
        let mut forged=packet.clone();set(&mut forged,fx_start+shadow_start+24,1);
        assert!(WorldFrame::parse(&forged).is_none());
        let mut forged=packet.clone();set(&mut forged,fx_start+shadow_start+400+16,1); // mirror-only row cannot cast
        assert!(WorldFrame::parse(&forged).is_none());
        let mut forged=packet.clone();set(&mut forged,fx_start+reflection+28,1); // mirror point index now forged
        assert!(WorldFrame::parse(&forged).is_none());
    }
    fn surface_extensions_packet(mut packet:Vec<u8>,mirror:bool,billboard_draw:usize)->Vec<u8>{
        let hud_len=word(&packet,8)as usize;let hud=packet.split_off(packet.len()-hud_len);
        let count=(word(&packet,16)&0xffff)as usize;let length=(word(&packet,16)>>16)as usize;
        let mut fx=if length==0{let mut v=vec![0;16];v[..4].copy_from_slice(b"WFX1");v}
            else{packet.split_off(packet.len()-length)};
        let draws=packet.len()-count*INSTANCE_DRAW_BYTES;
        let flags=draws+billboard_draw*INSTANCE_DRAW_BYTES+92;
        let material=word(&packet,flags);set(&mut packet,flags,material|1);
        let mut uv=vec![0;40];uv[..4].copy_from_slice(b"UVT1");set(&mut uv,4,40);set(&mut uv,8,1);
        for (i,f) in [2f32,0.,0.1,0.,1.,0.].into_iter().enumerate(){set(&mut uv,16+4*i,f.to_bits());}
        let mut bil=vec![0;100];bil[..4].copy_from_slice(b"BIL1");set(&mut bil,4,100);set(&mut bil,8,1);set(&mut bil,12,u32::from(mirror));
        for i in [0,4,8]{set(&mut bil,16+4*i,1f32.to_bits());}
        if mirror{for (i,f)in[0f32,1.,0.,-1.,0.,0.,0.,0.,1.].into_iter().enumerate(){set(&mut bil,52+4*i,f.to_bits());}}
        set(&mut bil,88,billboard_draw as u32);set(&mut bil,92,0.25f32.to_bits());set(&mut bil,96,1);
        let lanes=word(&fx,8);set(&mut fx,8,lanes+2);
        for block in [&uv,&bil]{fx.extend_from_slice(&block[..4]);fx.extend((block.len()as u32).to_le_bytes());fx.extend_from_slice(block);}
        let len=fx.len()as u32;set(&mut fx,4,len);set(&mut packet,16,(len<<16)|count as u32);packet.extend(fx);packet.extend(hud);packet
    }

    pub(crate) fn composable_surface_extensions_fixture(id:u32,base:Option<u32>,batches:u32,mirror:bool)->Vec<u8>{
        let packet=if mirror{composable_reflection_fixture(id,base,batches,true)}else{composable_material_fixture(id,base,batches)};
        surface_extensions_packet(packet,mirror,2)
    }

    #[test]
    fn composable_surface_extensions_own_exact_draw_page_and_independent_mirror_basis(){
        for mirror in [false,true]{
            let packet=composable_surface_extensions_fixture(38,None,1,mirror);
            let parsed=WorldFrame::parse(&packet).expect("valid UVT1 and BIL1");
            let uv=parsed.uv_transforms.as_ref().unwrap();let bil=parsed.billboards.as_ref().unwrap();
            assert_eq!(uv.transform(0),Some(&[2.,0.,0.1,0.,1.,0.]));assert!(uv.transform(1).is_none());
            assert!(parsed.draws[0].page!=0);assert!(parsed.draws[2].double_sided&&parsed.draws[2].transparent);
            assert_eq!(bil.row(2).unwrap().rotation,0.25);assert_eq!(bil.row(2).unwrap().flags,1);
            assert!(bil.row(1).is_none());assert_eq!(bil.basis(true).is_some(),mirror);
            let aux=packet.len()-parsed.overlay.len()-(word(&packet,16)>>16)as usize;
            let draw_start=aux-parsed.draws.len()*INSTANCE_DRAW_BYTES;
            let bil_start=packet.len()-parsed.overlay.len()-100;
            for (offset,value) in [(0,EFFECT_MAGIC),(draw_start+88,0),(draw_start+2*INSTANCE_DRAW_BYTES+92,word(&packet,draw_start+2*INSTANCE_DRAW_BYTES+92)&!1),
                (bil_start+12,u32::from(!mirror)),(bil_start+88,1)]{
                let mut bad=packet.clone();set(&mut bad,offset,value);
                assert!(WorldFrame::parse(&bad).is_none(),"surface lane accepted forged {offset}/{value}");
            }
        }
        let advanced=surface_extensions_packet(composable_advanced_shadow_fixture(38,None,1,1),false,0);
        assert!(WorldFrame::parse(&advanced).is_none(),"camera-facing draw cannot cast into SHD2");
    }
    pub(crate) fn composable_shadow_fixture(id: u32, base: Option<u32>, batches: u32) -> Vec<u8> {
        let mut packet = composable_lighting_fixture(id, base, batches);
        let hud_len = word(&packet, 8) as usize;
        let hud = packet.split_off(packet.len()-hud_len);
        let mut lighting = packet.split_off(packet.len()-160);
        let skin = packet[packet.len()-3*INSTANCE_DRAW_BYTES..packet.len()-2*INSTANCE_DRAW_BYTES].to_vec();
        packet.extend(skin); // An ordinary skin also used in the directional pass only.
        set(&mut lighting, 8, 128);
        for (i,value) in [0.001f32,0.02,1.0].iter().enumerate() {set(&mut lighting,28+i*4,value.to_bits());}
        for i in 0..16 {set(&mut lighting,40+i*4,if i%5==0{1f32.to_bits()}else{0});}
        lighting.resize(164,0);
        lighting[156..161].copy_from_slice(&[7,1,6,0,9]);
        set(&mut packet, 16, (164 << 16) | 5);
        packet.extend(lighting);packet.extend(hud);packet
    }

    pub(crate) fn composable_pbr_maps_fixture(id:u32,base:Option<u32>,batches:u32,lit:bool) -> Vec<u8> {
        let mut packet=if lit {composable_lighting_fixture(id,base,batches)} else {composable_material_fixture(id,base,batches)};
        let hud_len=word(&packet,8)as usize;let hud=packet.split_off(packet.len()-hud_len);
        let old_len=(word(&packet,16)>>16)as usize;let lighting=packet.split_off(packet.len()-old_len);
        let mut mat=vec![0;8+4*12];mat[..4].copy_from_slice(b"MAT1");set(&mut mat,4,4);
        for (i,(emission,occlusion,strength)) in [(7,8,0.5f32),(0,9,1.),(9,0,1.),(0,0,1.)].into_iter().enumerate(){
            set(&mut mat,8+12*i,emission);set(&mut mat,12+12*i,occlusion);set(&mut mat,16+12*i,strength.to_bits());
        }
        let mut envelope=vec![0;16];envelope[..4].copy_from_slice(b"WFX1");set(&mut envelope,8,if lit{2}else{1});
        if lit {envelope.extend(b"LIT1");envelope.extend((lighting.len()as u32).to_le_bytes());envelope.extend(lighting);}
        envelope.extend(b"MAT1");envelope.extend((mat.len()as u32).to_le_bytes());envelope.extend(mat);
        let total=envelope.len()as u32;set(&mut envelope,4,total);set(&mut packet,16,(total<<16)|4);
        packet.extend(envelope);packet.extend(hud);packet
    }

    #[test]
    fn composable_pbr_maps_lane_admits_maps_beside_old_lit_wire_and_rejects_bad_rows() {
        for lit in [false,true] {
            let packet=composable_pbr_maps_fixture(38,None,1,lit);
            let frame=WorldFrame::parse(&packet).expect("v4 MAT1 lane");assert!(frame.portable_layout());assert_eq!(frame.lighting.enabled,lit);
            let offsets=packet.len()-frame.overlay.len()-56;
            for (offset,value) in [(offsets+4,3),(offsets+8,256),(offsets+12,256),(offsets+16,f32::NAN.to_bits()),(offsets+16,1.1f32.to_bits()),(offsets+8+3*12,1)] {
                let mut bad=packet.clone();set(&mut bad,offset,value);assert!(WorldFrame::parse(&bad).is_none(),"bad row {offset}");
            }
        }
    }

    pub(crate) fn composable_sampler_fixture(first:u32,second:u32)->(Vec<u8>,usize) {
        let mut packet=composable_pbr_maps_fixture(38,None,1,true);
        let hud_len=word(&packet,8)as usize;
        let hud=packet.split_off(packet.len()-hud_len);
        let old_len=(word(&packet,16)>>16)as usize;
        let start=packet.len()-old_len;
        let smp=packet.len();
        let mut lane=vec![0;32];lane[..4].copy_from_slice(b"SMP1");set(&mut lane,4,2);
        for (i,row) in [[0,3,first],[1,4,second]].iter().enumerate() {
            for (j,&value) in row.iter().enumerate() {set(&mut lane,8+12*i+4*j,value);}
        }
        packet.extend(b"SMP1");packet.extend((lane.len()as u32).to_le_bytes());packet.extend(&lane);
        let len=packet.len()-start;set(&mut packet,start+4,len as u32);set(&mut packet,start+8,3);
        set(&mut packet,16,((len as u32)<<16)|4);packet.extend(hud);
        (packet,smp)
    }

    #[test]
    fn composable_sampler_rows_are_sparse_ordered_bounded_and_require_actual_material_slots() {
        let (packet,smp)=composable_sampler_fixture(133,114);
        let frame=WorldFrame::parse(&packet).expect("v8 sampler lane with LIT1/MAT1");
        assert!(frame.portable_layout());assert_eq!(frame.draws[0].sampler_codes,[0,0,0,133,0]);assert_eq!(frame.draws[1].sampler_codes,[0,0,0,0,114]);
        for (at,value) in [(smp+12,0),(smp+12,3),(smp+16,4),(smp+20,5),(smp+24,0),
                            (smp+24,0x1800),(smp+24,0x2000),(smp+24,0x800|3),(smp+24,0x1000|12),
                            (smp+24,0x800|16),(smp+24,0x1000|32),(smp+24,0x800|64),
                            (smp+24,0x1000|128),(smp+24,0x800|1024),(smp+24,3),(smp+24,128|16),
                            (smp+28,3),(smp+32,3)] {
            let mut bad=packet.clone();set(&mut bad,at,value);
            assert!(WorldFrame::parse(&bad).is_none(),"bad sampler field {at} {value}");
        }
    }

    #[test]
    fn wing_anisotropy_uses_the_context_limit_without_relaxing_strict_rows() {
        let strict = (8 - 1) << 7 | 5;
        let wing = strict | ADAPTIVE_ANISOTROPY;
        let (packet, _) = composable_sampler_fixture(strict, wing);
        let frame = WorldFrame::parse(&packet).expect("strict and Wing samplers on shared pages");
        assert_eq!(frame.draws[1].sampler_codes[4], wing);
        for (limit, expected) in [(1., 1.), (4., 4.), (8., 8.), (16., 8.)] {
            assert_eq!(sampler_anisotropy(wing, limit), Some(expected));
            assert_eq!(sampler_anisotropy(strict, limit), (limit >= 8.).then_some(8.));
        }
        for invalid in [ADAPTIVE_ANISOTROPY, wing | 16, wing | 32, wing | 64, wing | 0x800, wing | 0x4000] {
            assert!(!valid_sampler_code(invalid));
        }
    }

    #[test]
    fn adaptive_sampler_preserves_wrap_bits_and_accepts_both_lod_clamps() {
        let (packet,_)=composable_sampler_fixture(0x800,0x1000|9);
        let frame=WorldFrame::parse(&packet).expect("adaptive SMP1");
        assert_eq!(frame.draws[0].sampler_codes,[0,0,0,0x800,0]);
        assert_eq!(frame.draws[1].sampler_codes,[0,0,0,0,0x1009]);
    }

    #[test]
    fn composable_shadow_lane_accepts_masked_instances_skin_and_ordered_receivers() {
        let packet=composable_shadow_fixture(38,None,1);
        let frame=WorldFrame::parse(&packet).expect("v3 shadow lane");
        assert!(frame.portable_layout());
        assert_eq!(frame.lighting.shadow_size,128);assert_eq!(frame.lighting.shadow_params,[0.001,0.02,1.]);
        assert_eq!(frame.draws.iter().map(|d|d.lighting_policy).collect::<Vec<_>>(),[7,1,6,0,9]);
        assert!(frame.draws[0].alpha_cutoff.is_some()&&frame.draws[0].instance_group!=0);
        assert!(frame.draws[4].palette.is_some()&&!frame.draws[4].transparent);
        let start=packet.len()-frame.overlay.len()-164;
        for (offset,value) in [(start+8,129),(start+36,65f32.to_bits()),(start+156,0x01010607),(start+160,8)] {
            let mut bad=packet.clone();set(&mut bad,offset,value);assert!(WorldFrame::parse(&bad).is_none(),"bad shadow {offset}");
        }
    }

    #[test]
    fn composable_lit_lane_keeps_direct_light_fog_and_rejects_invalid_sections() {
        let packet = composable_lighting_fixture(38, None, 1);
        let frame = WorldFrame::parse(&packet).expect("composable direct-light/fog lane");
        assert_eq!(frame.format, COMPOSABLE_MAGIC);
        assert!(frame.portable_layout());
        assert_eq!(frame.lighting.fog_density, 0.02);
        assert_eq!(frame.lighting.fill_direction, [0., 1., 0.]);
        assert_eq!(frame.lighting.fill_color, [1., 0.8, 0.6]);
        assert_eq!(frame.lighting.points, vec![[0., 2., 1., 8., 0.5, 0.6, 0.7]]);
        assert_eq!(frame.draws.iter().map(|draw| draw.lighting_policy).collect::<Vec<_>>(), [4, 0, 4, 0]);
        let auxiliary = packet.len() - frame.overlay.len() - 160;
        for (offset, value) in [
            (auxiliary, u32::from_le_bytes(*b"FXB1")),
            (auxiliary + 4, 9),
            (auxiliary + 8, 129), // shadow map must be power-of-two
            (auxiliary + 12, f32::NAN.to_bits()),
            (auxiliary + 156, 1), // shadow policy without map
        ] {
            let mut invalid = packet.clone();
            set(&mut invalid, offset, value);
            assert!(WorldFrame::parse(&invalid).is_none(), "offset {offset} value {value:#x}");
        }
    }

    #[test]
    fn composable_profile_accepts_ordered_materials_skin_and_extended_hud() {
        let packet = composable_material_fixture(38, None, 1);
        let frame = WorldFrame::parse(&packet).expect("composable material and HUD profile");
        assert_eq!(frame.format, u32::from_le_bytes(*b"E3DB"));
        assert_eq!(frame.draws.iter().map(|d| (d.instance_group, d.transparent, d.palette)).collect::<Vec<_>>(),
            [(123, false, None), (0, false, Some(0)), (0, true, None), (0, true, None)]);
        assert_eq!(&frame.overlay[..4], b"EGR6");
        assert_eq!(frame.draws[0].opacity, 1.);
        assert!((frame.draws[0].alpha_cutoff.unwrap() - 0.5).abs() < 1e-6);
        assert!(!frame.draws[0].unlit && !frame.draws[0].additive);
        assert!(frame.draws[2].alpha_cutoff.is_none());
        assert!(frame.draws[3].unlit && frame.draws[3].additive);
        assert!(frame.valid_palettes(|_| Some(1)));
        assert!(frame.portable_layout());
        let first = packet.len() - frame.overlay.len() - 4 * INSTANCE_DRAW_BYTES;
        for (offset, value) in [
            (first + 92, 0x40),
            (first + 92, 0x100),
            (first + 92, 32),
            (first + 92, 8 | 4),
            (first + 92, 4),
            (first + 104, 1),
            (first + 2 * INSTANCE_DRAW_BYTES + 128, 123),
            (first + 3 * INSTANCE_DRAW_BYTES + 92, 8),
        ] {
            let mut invalid = packet.clone();
            set(&mut invalid, offset, value);
            assert!(WorldFrame::parse(&invalid).is_none(), "offset {offset} value {value:#x}");
        }
        let mut old = packet.clone();
        set(&mut old, 0, u32::from_le_bytes(*b"E3DA"));
        assert!(WorldFrame::parse(&old).is_none(), "legacy mixed profile stays constrained");
        let mut lit = packet;
        set(&mut lit, 16, (4 << 16) | 4);
        assert!(WorldFrame::parse(&lit).is_none(), "unadmitted lighting is not silently ignored");
    }

    #[test]
    fn instanced_resident_packet_is_recognized_without_expanding_geometry() {
        let packet = instance_fixture(38, None, 1, 2, 0, 2, true, 0, 2);
        assert!(WorldFrame::parse(&packet).is_some());
    }

    #[test]
    fn instance_ranges_preserve_independent_acknowledged_lanes_and_require_grown_suffix() {
        let full = instance_fixture(38, None, 1, 2, 0, 2, true, 0, 2);
        let complete = WorldFrame::parse(&full).unwrap();
        assert_eq!(complete.format, INSTANCED_MAGIC);
        assert_eq!(complete.draws[0].instance_group,123);
        assert!(complete.geometry.is_empty());
        let original = resolve_instances(&complete,&BTreeMap::new(),false).unwrap();
        let a=&original[&123];
        assert_eq!((a.geometry_id,a.count,a.matrix_count,a.color_count),(17,2,2,2));
        assert_eq!((a.matrices[12],a.matrices[28]),(1.,2.));
        let bytes=instance_fixture(39,Some(38),0,2,0,0,true,1,1);
        let update=WorldFrame::parse(&bytes).unwrap();
        let next=resolve_instances(&update,&original,true).unwrap();
        assert_eq!(next[&123].matrices,a.matrices);
        assert!(Arc::ptr_eq(&next[&123].matrices,&a.matrices));
        assert_eq!((next[&123].matrix_count,next[&123].color_start,next[&123].color_count),(0,1,1));
        assert_eq!(resolve_instances(&update,&BTreeMap::new(),false),Err(InstanceError::MissingBase));
        assert_eq!(resolve_instances(&update,&original,false),Err(InstanceError::MissingBase));
        let grow_bytes=instance_fixture(40,Some(39),0,3,2,1,true,2,1);
        let grown=resolve_instances(&WorldFrame::parse(&grow_bytes).unwrap(),&next,true).unwrap();
        assert_eq!(grown[&123].matrices.len(),48);
        assert_eq!(grown[&123].matrices[44],3.);
        assert_eq!(grown[&123].colors.as_ref().unwrap().len(),12);
        let missing_bytes=instance_fixture(40,Some(39),0,3,2,1,true,0,0);
        assert_eq!(resolve_instances(&WorldFrame::parse(&missing_bytes).unwrap(),&next,true),Err(InstanceError::MissingBase));
        // Neither a refused draw nor its candidate can mutate old CPU rows.
        assert_eq!(original[&123].count,2);
        let shrink=instance_fixture(41,Some(40),0,1,0,0,false,0,0);
        let shrunken=resolve_instances(&WorldFrame::parse(&shrink).unwrap(),&grown,true).unwrap();
        assert_eq!(shrunken[&123].matrices.len(),16);
        assert!(shrunken[&123].colors.is_none());
        let introduce=instance_fixture(42,Some(41),0,1,0,0,true,0,0);
        assert_eq!(resolve_instances(&WorldFrame::parse(&introduce).unwrap(),&shrunken,true),Err(InstanceError::MissingBase));
        let legacy=resident_frame(true,1);
        assert!(resolve_instances(&WorldFrame::parse(&legacy).unwrap(),&grown,false).unwrap().is_empty());
    }

    pub(crate) fn ibl_fixture(id:u32)->Vec<u8>{
        let mut frame=instance_fixture(id,None,1,2,0,2,false,0,0);
        set(&mut frame,0,COMPOSABLE_MAGIC);
        let mut ibl=Vec::new();
        for word in [u32::from_le_bytes(*b"IBL1"),68,101,3,2,15,1f32.to_bits(),16,17,18,19,20,21,1,0,2.5f32.to_bits(),0]{ibl.extend(word.to_le_bytes());}
        let mut aux=Vec::new();for word in [u32::from_le_bytes(*b"WFX1"),(24+ibl.len())as u32,1,0,u32::from_le_bytes(*b"IBL1"),ibl.len()as u32]{aux.extend(word.to_le_bytes());}
        aux.extend(ibl);
        let at=frame.len()-24;frame.splice(at..at,aux.clone());set(&mut frame,16,(aux.len()as u32)<<16|1);frame
    }

    pub(crate) fn fog_sky_fixture(id:u32)->Vec<u8>{
        let mut bytes=ibl_fixture(id);
        let at=bytes.len()-24-92;
        let ibl=bytes[at+24..at+92].to_vec();
        let hud=bytes.split_off(bytes.len()-24);bytes.truncate(at);
        let mut light=vec![0u8;132];light[..4].copy_from_slice(b"LIT1");
        light[128]=4;
        for (i,v) in [0.2f32,0.4,0.6].into_iter().enumerate(){set(&mut light,16+i*4,v.to_bits());}
        let fog=[u32::from_le_bytes(*b"FOG2"),20,220f32.to_bits(),1320f32.to_bits(),0].into_iter().flat_map(u32::to_le_bytes).collect::<Vec<_>>();
        let sky=[u32::from_le_bytes(*b"SKY1"),16,0.5f32.to_bits(),0].into_iter().flat_map(u32::to_le_bytes).collect::<Vec<_>>();
        let mut aux=vec![0u8;16];aux[..4].copy_from_slice(b"WFX1");set(&mut aux,8,4);
        for lane in [&light,&ibl,&fog,&sky]{aux.extend(&lane[..4]);aux.extend((lane.len()as u32).to_le_bytes());aux.extend(lane);}
        let n=aux.len();set(&mut aux,4,n as u32);set(&mut bytes,16,((n as u32)<<16)|1);
        for i in 0..16{let value=if i%5==0{1f32}else{0f32};set(&mut bytes,24+4*i,value.to_bits());}
        bytes.extend(aux);bytes.extend(hud);bytes
    }

    #[test]
    fn composable_fog_sky_enforces_light_cube_and_canonical_order(){
        let bytes=fog_sky_fixture(38);
        let frame=WorldFrame::parse(&bytes).expect("valid shared cube and linear fog");
        assert_eq!(frame.linear_fog,Some([220.,1320.]));
        assert_eq!(frame.sky_cube.unwrap().intensity,0.5);
        assert_eq!(frame.lighting.fog_density,0.);assert_eq!(frame.draws[0].lighting_policy&4,4);
        let start=bytes.len()-24-284;let light=start+24;let ibl=light+140;let fog=ibl+76;let sky=fog+28;
        for (at,value) in [(light+12,0.01f32.to_bits()),(start+16,0),(ibl+8,0),(fog+8,(-1f32).to_bits()),(fog+12,220f32.to_bits()),(fog+16,1),(sky+8,17f32.to_bits()),(sky+12,1),(24,0),(20,0),(0,MIXED_MAGIC)]{
            let mut bad=bytes.clone();set(&mut bad,at,value);assert!(WorldFrame::parse(&bad).is_none(),"offset {at}");
        }
        let mut reordered=bytes.clone();let first=reordered[fog-8..sky-8].to_vec();let second=reordered[sky-8..sky+16].to_vec();
        reordered.splice(fog-8..sky+16,second.into_iter().chain(first));assert!(WorldFrame::parse(&reordered).is_none());
    }

    #[test]
    fn composable_ibl_lane_is_bounded_and_legacy_frames_refuse() {
        let bytes=ibl_fixture(38);let frame=WorldFrame::parse(&bytes).unwrap();
        let plan=frame.ibl.as_ref().unwrap();assert_eq!((plan.cube_id,plan.cube_version,plan.edge,plan.flags),(101,3,2,15));
        assert_eq!(plan.faces,[16,17,18,19,20,21]);assert_eq!(plan.materials,vec![(2.5,0)]);
        let at=bytes.len()-24-68;
        for (offset,value) in [(0,0),(4,67),(8,0),(12,0),(16,3),(16,2048),(20,16),(24,f32::NAN.to_bits()),(28,0),(32,256),(52,2),(56,1),(60,17f32.to_bits()),(64,2)]{
            let mut bad=bytes.clone();set(&mut bad,at+offset,value);assert!(WorldFrame::parse(&bad).is_none(),"offset {offset}");
        }
        let mut unlit=bytes.clone();set(&mut unlit,at-24-132+92,16);assert!(WorldFrame::parse(&unlit).is_none());
        set(&mut unlit,at+60,0);assert!(WorldFrame::parse(&unlit).is_some());
        let mut legacy=bytes;set(&mut legacy,0,MIXED_MAGIC);assert!(WorldFrame::parse(&legacy).is_none());
    }

    #[test]
    fn hdr_opaque_instance_profile_never_relaxes_alpha_or_retained_rows() {
        let mut full=instance_fixture(38,None,1,2,0,2,true,0,2);
        set(&mut full,0,COMPOSABLE_MAGIC);
        set(&mut full,212+128,1.3087695f32.to_bits());
        assert!(WorldFrame::parse(&full).is_none());
        set(&mut full,176,0x40000001);
        let frame=WorldFrame::parse(&full).unwrap();
        let rows=resolve_instances(&frame,&BTreeMap::new(),false).unwrap();
        assert_eq!(rows[&123].colors.as_ref().unwrap()[0],1.3087695);
        let mut delta=instance_fixture(39,Some(38),0,2,0,0,true,0,0);
        set(&mut delta,0,COMPOSABLE_MAGIC);
        assert_eq!(resolve_instances(&WorldFrame::parse(&delta).unwrap(),&rows,true),Err(InstanceError::Invalid));
        set(&mut delta,176,0x40000001);
        assert!(resolve_instances(&WorldFrame::parse(&delta).unwrap(),&rows,true).is_ok());
        set(&mut full,212+128+12,0.99f32.to_bits());
        assert!(WorldFrame::parse(&full).is_none());
        set(&mut full,212+128+12,1f32.to_bits());set(&mut full,212+128,16.01f32.to_bits());
        assert!(WorldFrame::parse(&full).is_none());
    }

    #[test]
    fn large_instance_profile_is_explicit_and_bounded() {
        let mut full=instance_fixture(38,None,1,15100,0,15100,false,0,0);
        set(&mut full,0,COMPOSABLE_MAGIC);
        assert!(WorldFrame::parse(&full).is_none());
        set(&mut full,176,0x80000001);
        let frame=WorldFrame::parse(&full).expect("v12 accepts bounded full rows");
        let rows=resolve_instances(&frame,&BTreeMap::new(),false).unwrap();
        assert_eq!(rows[&123].matrices.len(),15100*16);
        let mut next=instance_fixture(39,Some(38),0,15100,15099,1,false,0,0);
        set(&mut next,0,COMPOSABLE_MAGIC);set(&mut next,176,0x80000001);
        assert!(resolve_instances(&WorldFrame::parse(&next).unwrap(),&rows,true).is_ok());
        set(&mut next,0,MIXED_MAGIC);assert!(WorldFrame::parse(&next).is_none());
        set(&mut next,0,COMPOSABLE_MAGIC);set(&mut next,188,16385);assert!(WorldFrame::parse(&next).is_none());
        let mut overflow=instance_fixture(39,Some(38),0,15100,0,0,false,0,0);
        set(&mut overflow,0,COMPOSABLE_MAGIC);set(&mut overflow,176,0x80000002);
        let row=overflow[180..212].to_vec();overflow.splice(212..212,row);set(&mut overflow,172,68);
        set(&mut overflow,212,124);set(&mut overflow,220,9477);
        assert!(WorldFrame::parse(&overflow).is_none());
    }

    #[test]
    fn instance_packet_checks_exact_group_geometry_and_all_lane_bounds() {
        let bytes = instance_fixture(38,None,1,2,0,2,true,0,2);
        let draw=bytes.len()-24-132;
        let color=212+128;
        for (at,value) in [
            (172,0),(172,u32::MAX),(176,65),(180,0),(184,18),(188,4097),(192,2),
            (196,u32::MAX),(200,3),(204,1),(208,0),(212,f32::NAN.to_bits()),
            (color,(-0.01f32).to_bits()),(color+12,0.5f32.to_bits()),(draw+128,0),
            (draw+128,124),(draw,18),(draw+104,1),(draw+92,4),
        ] {
            let mut bad=bytes.clone();
            set(&mut bad,at,value);
            assert!(WorldFrame::parse(&bad).is_none(),"offset {at}, value {value}");
        }
        for end in 0..bytes.len() {assert!(WorldFrame::parse(&bytes[..end]).is_none());}
        let incomplete=instance_fixture(38,None,1,2,0,1,true,0,2);
        assert!(WorldFrame::parse(&incomplete).is_none());
        let old=instance_fixture(39,Some(38),0,2,0,0,true,0,0);
        let mut duplicate=old.clone();
        let row=old[180..212].to_vec();
        duplicate.splice(212..212,row);
        set(&mut duplicate,172,68);
        set(&mut duplicate,176,2);
        assert!(WorldFrame::parse(&duplicate).is_none());
        let mut too_many=old;
        let row=too_many[180..212].to_vec();
        too_many.splice(212..212,row.clone());
        too_many.splice(244..244,row);
        set(&mut too_many,172,100);
        set(&mut too_many,176,3);
        for (offset,id) in [(180,123),(212,124),(244,125)] {
            set(&mut too_many,offset,id);
            set(&mut too_many,offset+8,4096);
        }
        assert!(WorldFrame::parse(&too_many).is_none());
    }

    #[test]
    fn staged_packets_are_ordered_and_recover_with_a_complete_reset() {
        let bytes0 = batch_packet(38, 0, 2, 17);
        let bytes1 = batch_packet(38, 1, 2, 18);
        let first = GeometryBatch::parse(&bytes0).unwrap();
        let second = GeometryBatch::parse(&bytes1).unwrap();
        let mut sequence = UploadSequence::default();
        assert!(!sequence.append(&second));
        assert!(sequence.append(&first));
        assert!(!sequence.append(&first));
        for replacement in [batch_packet(39, 1, 2, 18), batch_packet(38, 1, 3, 18), batch_packet(38, 1, 2, 17)] {
            assert!(!sequence.append(&GeometryBatch::parse(&replacement).unwrap()));
        }
        let mut bytes = resident_frame(true, 2);
        let draw_offset = bytes.len() - 24 - SKIN_DRAW_BYTES;
        let draw2 = bytes[draw_offset..draw_offset + SKIN_DRAW_BYTES].to_vec();
        bytes.splice(draw_offset..draw_offset, draw2);
        set(&mut bytes, 16, 2);
        set(&mut bytes, draw_offset, 18);
        let scene = WorldFrame::parse(&bytes).unwrap();
        assert!(!sequence.complete(&scene));
        assert!(sequence.append(&second));
        assert!(sequence.complete(&scene));
        assert_eq!(scene.validate_delta(None, |_| Some(TEXTURED_LIMIT - 128)), Ok(()));
        assert_eq!(scene.validate_delta(None, |_| Some(GEOMETRY_LIMIT / 2 - 11)), Err(DeltaError::OverBudget));
        assert!(scene.valid_palettes(|_| Some(1)));
        let mut changed = bytes.clone();
        set(&mut changed, draw_offset, 19);
        assert!(!sequence.complete(&WorldFrame::parse(&changed).unwrap()));
        set(&mut changed, 4, 39);
        let hud = changed.len() - 24;
        set(&mut changed, hud + 4, 39);
        assert!(!sequence.complete(&WorldFrame::parse(&changed).unwrap()));
        assert!(GeometryBatch::parse(&vec![0; TEXTURED_LIMIT + 1]).is_none());
        for end in 0..bytes0.len() { assert!(GeometryBatch::parse(&bytes0[..end]).is_none()); }
    }

    #[test]
    fn c_staging_rejects_duplicate_first_packet_and_releases_only_candidate_names() {
        let first = batch_packet(38, 0, 2, 17);
        let second = batch_packet(38, 1, 2, 18);
        let mut staged = StagedMeshes::default();
        let mut retired = Vec::new();
        let mut uploaded = Vec::new();
        let mut stage = |state: &mut StagedMeshes<u32>, packet: &[u8]| state.stage(packet,
            |mesh| { uploaded.push(mesh.id); Some(mesh.id) }, |name| retired.push(*name));
        assert_eq!(stage(&mut staged, &first), Ok(()));
        assert_eq!(stage(&mut staged, &first), Err(StageError::Invalid));
        assert!(staged.meshes.is_empty());
        assert_eq!(stage(&mut staged, &second), Err(StageError::Invalid));
        assert_eq!(stage(&mut staged, &first), Ok(()));
        assert_eq!(stage(&mut staged, &second), Ok(()));
        assert_eq!(retired, [17]);
        assert_eq!(uploaded, [17, 17, 18]);
        assert_eq!(staged.meshes.len(), 2);
    }

    #[test]
    fn incremental_resident_frame_requires_exact_format_and_only_current_visible_ids() {
        let bytes = resident_frame(false, 0);
        let scene = WorldFrame::parse(&bytes).unwrap();
        assert!(UploadSequence::default().complete(&scene));
        assert_eq!(scene.validate_delta(Some((37, RESIDENT_MAGIC)), |_| Some(200)), Ok(()));
        assert_eq!(scene.validate_delta(Some((37, SKIN_MAGIC)), |_| Some(200)), Err(DeltaError::MissingBase));
        assert_eq!(scene.validate_delta(None, |_| Some(200)), Err(DeltaError::MissingBase));
        assert_eq!(scene.validate_delta(Some((37, RESIDENT_MAGIC)), |_| None), Err(DeltaError::MissingBase));
        let reset_bytes = resident_frame(true, 0);
        assert!(!UploadSequence::default().complete(&WorldFrame::parse(&reset_bytes).unwrap()));
        for (at, bad) in [(12, 1), (160, 4), (164, 38), (168, 65)] {
            let mut invalid = bytes.clone();
            set(&mut invalid, at, bad);
            assert!(WorldFrame::parse(&invalid).is_none());
        }
    }

    #[test]
    fn retained_budget_counts_hidden_ids_and_charges_only_the_new_visible_payload() {
        let mut bytes = resident_frame(false, 0);
        set(&mut bytes, 160, 2);
        let frame = WorldFrame::parse(&bytes).unwrap();
        assert!(frame.retain_undrawn);
        let prior = Some((37, RESIDENT_MAGIC));
        let old = [(17, 300), (18, GEOMETRY_LIMIT - 25)];
        // ID 17 is replaced; its original 300 bytes must not remain billed.
        assert_eq!(frame.validate_residency(prior, |_| Some(1), old.into_iter()), Ok(()));
        assert_eq!(frame.validate_residency(prior, |_| Some(2), old.into_iter()), Err(DeltaError::OverBudget));
        assert_eq!(frame.validate_residency(prior, |_| Some(0), (100..164).map(|id| (id, 1))), Err(DeltaError::OverBudget));
        assert_eq!(frame.validate_residency(prior, |_| Some(0), (100..163).map(|id| (id, 1))), Ok(()));
        set(&mut bytes, 160, 3);
        set(&mut bytes, 164, 0);
        let reset = WorldFrame::parse(&bytes).unwrap();
        assert!(!reset.retain_undrawn);
        assert_eq!(reset.validate_residency(None, |_| Some(100), old.into_iter()), Ok(()));
    }

    #[test]
    fn budgets_every_mip_level_including_non_square_tails() {
        assert_eq!(mip_bytes([1, 1]), 4);
        assert_eq!(mip_bytes([5, 2]), (10 + 2 + 1) * 4);
        assert_eq!(mip_bytes([1, 7]), (7 + 3 + 1) * 4);
    }

    fn set(bytes: &mut [u8], offset: usize, value: u32) { bytes[offset..offset+4].copy_from_slice(&value.to_le_bytes()); }
    // A delta keeps the complete draw order and camera/HUD, even when it carries no geometry bytes.
    fn delta_fixture(define: bool) -> Vec<u8> {
        let source = fixture();
        let geometry_end = FRAME_HEADER + 12 + 3 * 24 + 3 * 4;
        let mut packet = source[..FRAME_HEADER].to_vec();
        set(&mut packet, 0, DELTA_MAGIC);
        set(&mut packet, 12, u32::from(define));
        packet.extend(37u32.to_le_bytes());
        if define { packet.extend(&source[FRAME_HEADER..geometry_end]); }
        packet.extend(&source[geometry_end..]);
        packet
    }

    #[test]
    fn camera_only_frame_requires_confirmed_matching_format_and_resident_mesh() {
        let packet = delta_fixture(false);
        let delta = WorldFrame::parse(&packet).unwrap();
        assert_eq!(delta.id, 38);
        assert_eq!(delta.base, Some(37));
        assert!(delta.geometry.is_empty());
        assert_eq!(delta.live_ids, BTreeSet::from([17]));
        let resident = |id| (id == 17).then_some(84);
        assert_eq!(delta.validate_delta(Some((37, MAGIC)), resident), Ok(()));
        for previous in [None, Some((36, MAGIC)), Some((37, TEXTURED_MAGIC))] {
            assert_eq!(delta.validate_delta(previous, resident), Err(DeltaError::MissingBase));
        }
        assert_eq!(delta.validate_delta(Some((37, MAGIC)), |_| None), Err(DeltaError::MissingBase));
        assert_eq!(delta.validate_delta(Some((37, MAGIC)), |_| Some(usize::MAX)), Err(DeltaError::OverBudget));
        let full_bytes = fixture();
        let full = WorldFrame::parse(&full_bytes).unwrap();
        assert_eq!(full.validate_delta(None, |_| None), Ok(())); // An empty/recreated EGL generation can replay it.
        assert_eq!(delta.overlay, full.overlay);
    }

    #[test]
    fn delta_is_bounded_by_visible_definitions_even_if_little_crossed_the_bridge() {
        let packet = delta_fixture(false);
        let delta = WorldFrame::parse(&packet).unwrap();
        let overhead = FRAME_HEADER + 2 * DRAW_BYTES + 24 + 12;
        let available = crate::frame::MAX_FRAME_BYTES - overhead;
        assert_eq!(delta.validate_delta(Some((37, MAGIC)), |_| Some(available)), Ok(()));
        assert_eq!(delta.validate_delta(Some((37, MAGIC)), |_| Some(available + 1)), Err(DeltaError::OverBudget));

        let mut changed = delta_fixture(true);
        // Define one new mesh and reference the previous one in the same ordered draw list.
        set(&mut changed, FRAME_HEADER + 4, 18);
        let first_draw = changed.len() - 24 - 2 * DRAW_BYTES;
        set(&mut changed, first_draw, 18);
        let delta = WorldFrame::parse(&changed).unwrap();
        assert_eq!(delta.geometry.len(), 1);
        assert_eq!(delta.live_ids, BTreeSet::from([17, 18]));
        assert_eq!(delta.validate_delta(Some((37, MAGIC)), |id| (id == 17).then_some(84)), Ok(()));
        assert_eq!(delta.validate_delta(Some((37, MAGIC)), |_| None), Err(DeltaError::MissingBase));
        set(&mut changed, first_draw, 17);
        assert!(WorldFrame::parse(&changed).is_none()); // The changed definition is no longer referenced.
        set(&mut changed, first_draw, 18);
        set(&mut changed, FRAME_HEADER, 38);
        assert!(WorldFrame::parse(&changed).is_none()); // Reusing this frame's own token is ambiguous.
        for length in 0..packet.len() { assert!(WorldFrame::parse(&packet[..length]).is_none()); }
    }

    #[test]
    fn textured_delta_uses_the_textured_draw_layout_and_an_empty_visible_set_retires_all_meshes() {
        let source = delta_fixture(false);
        let mut bytes = source[..FRAME_HEADER + 4].to_vec();
        set(&mut bytes, 0, TEXTURED_DELTA_MAGIC);
        for draw in source[FRAME_HEADER + 4..source.len() - 24].chunks_exact(DRAW_BYTES) {
            bytes.extend(draw);
            bytes.extend(4u32.to_le_bytes());
            bytes.extend(1u32.to_le_bytes());
        }
        bytes.extend(&source[source.len() - 24..]);
        let frame = WorldFrame::parse(&bytes).unwrap();
        assert_eq!(frame.validate_delta(Some((37, TEXTURED_MAGIC)), |_| Some(108)), Ok(()));
        assert_eq!(frame.draws[0].page, 4);
        assert!(frame.draws[1].double_sided);
        let mut empty = bytes[..FRAME_HEADER + 4].to_vec();
        set(&mut empty, 16, 0);
        empty.extend(&source[source.len() - 24..]);
        let frame = WorldFrame::parse(&empty).unwrap();
        assert!(frame.live_ids.is_empty());
        assert_eq!(frame.validate_delta(Some((37, TEXTURED_MAGIC)), |_| None), Ok(()));
    }

    #[test]
    fn self_contained_packet_shares_geometry_and_preserves_overlay() {
        let packet = fixture();
        let scene = WorldFrame::parse(&packet).unwrap();
        assert_eq!(scene.geometry.len(), 1);
        assert_eq!(scene.geometry[0].vertices.len(), 72);
        assert_eq!(scene.geometry[0].indices.len(), 12);
        assert_eq!(scene.draws.len(), 2);
        assert_eq!(scene.draws[1].geometry, 17);
        assert_eq!(scene.clear, [11,16,32,255]);
        assert_eq!(scene.overlay, &packet[packet.len()-24..]);
    }

    #[test]
    fn streamed_transparent_draws_preserve_order_and_refuse_legacy_or_invalid_flags() {
        let source = fixture();
        let mut streamed = source[..FRAME_HEADER].to_vec();
        set(&mut streamed, 0, RESIDENT_MAGIC);
        set(&mut streamed, 12, 0);
        for value in [1u32, 0, 1, 0] { streamed.extend(value.to_le_bytes()); }
        let draw_start = streamed.len();
        for flags in [0u32, 0x80000004] {
            let mut draw = [0; SKIN_DRAW_BYTES];
            set(&mut draw, 0, 17);
            set(&mut draw, 80, 0.75f32.to_bits());
            set(&mut draw, 92, flags);
            streamed.extend(draw);
        }
        streamed.extend(&source[source.len()-24..]);
        let frame = WorldFrame::parse(&streamed).expect("streamed opaque then transparent is valid");
        assert!(!frame.draws[0].transparent);
        assert_eq!(frame.draws[0].opacity, 1.);
        assert!(frame.draws[1].transparent);
        assert!((frame.draws[1].opacity - 0.5).abs() < 0.000001);
        assert!(!frame.supports_portable());
        assert_eq!(frame.validate_portable_resident(None, |_| None, |_| None, core::iter::empty()), Err(1));
        let mut lit = streamed.clone();
        let hud = lit.split_off(lit.len()-24);
        let light_start = lit.len();
        lit.resize(light_start+132, 0);
        lit[light_start..light_start+4].copy_from_slice(b"LIT1");
        set(&mut lit, light_start+8, 64);
        set(&mut lit, 16, (132<<16)|2);
        lit[light_start+128] = 1;
        lit[light_start+129] = 2;
        lit.extend_from_slice(&hud);
        let frame = WorldFrame::parse(&lit).unwrap();
        assert_eq!(frame.draws[1].lighting_policy, 2, "blended draw can receive an opaque shadow");
        for flags in [3u8,9] {
            lit[light_start+129] = flags;
            assert!(WorldFrame::parse(&lit).is_none(), "blended draw cannot cast an opaque shadow");
        }
        let mut malformed = streamed.clone();
        set(&mut malformed, draw_start + SKIN_DRAW_BYTES + 92, 0x80000000);
        assert!(WorldFrame::parse(&malformed).is_none(), "opacity bits need an explicit blend flag");
        set(&mut malformed, draw_start + SKIN_DRAW_BYTES + 92, 0x8000000c);
        assert!(WorldFrame::parse(&malformed).is_none(), "reserved low flags remain unavailable");
        set(&mut malformed, draw_start + 92, 0x80000004);
        set(&mut malformed, draw_start + SKIN_DRAW_BYTES + 92, 0);
        assert!(WorldFrame::parse(&malformed).is_none(), "opaque cannot follow a visible blended draw");
        let mut legacy = pose_fixture(false);
        let legacy_draw = legacy.len()-24-SKIN_DRAW_BYTES;
        set(&mut legacy, legacy_draw+92, 0x80000004);
        assert!(WorldFrame::parse(&legacy).is_none(), "full and delta profiles retain their old material ABI");
    }
    #[test]
    fn refuses_malformed_resources_materials_and_mismatched_hud_before_gl() {
        let packet = fixture();
        let draw = FRAME_HEADER + 12 + 72 + 12;
        let hud = packet.len() - 24;
        for (offset, invalid) in [(8,u32::MAX), (12,65), (16,u32::MAX), (20,0), (24,f32::NAN.to_bits()),
            (112,(-1f32).to_bits()), (FRAME_HEADER,0), (FRAME_HEADER+4,u32::MAX), (FRAME_HEADER+8,5),
            (FRAME_HEADER+12,f32::NAN.to_bits()), (FRAME_HEADER+84,3), (draw,18), (draw+68,2f32.to_bits()),
            (draw+84,(-1f32).to_bits()), (hud,MAGIC), (hud+4,37), (hud+16,255)] {
            let mut bad = packet.clone();
            set(&mut bad, offset, invalid);
            assert!(WorldFrame::parse(&bad).is_none(), "offset {offset}");
        }
        for length in 0..packet.len() { assert!(WorldFrame::parse(&packet[..length]).is_none()); }
    }
    fn effect_packet(reset: bool, source: Option<&str>, program: u32) -> Vec<u8> {
        let mut frame=resident_frame(reset,0);
        let mut auxiliary=vec![0;16];auxiliary[..4].copy_from_slice(b"WFX1");
        set(&mut auxiliary,8,1+u32::from(source.is_some()));
        if let Some(source)=source {
            let mut catalog=vec![0;28];catalog[..4].copy_from_slice(b"S3D1");set(&mut catalog,4,1);
            set(&mut catalog,16,1);set(&mut catalog,20,1);set(&mut catalog,24,source.len() as u32);
            catalog.extend_from_slice(source.as_bytes());catalog.resize((catalog.len()+3)&!3,0);
            let length=catalog.len();set(&mut catalog,8,length as u32);
            auxiliary.extend_from_slice(b"S3D1");auxiliary.extend_from_slice(&(length as u32).to_le_bytes());auxiliary.extend_from_slice(&catalog);
        }
        let mut uniforms=vec![0;88];uniforms[..4].copy_from_slice(b"C3D1");set(&mut uniforms,4,1);set(&mut uniforms,8,1);
        set(&mut uniforms,12,1);set(&mut uniforms,20,program);set(&mut uniforms,24,0.75f32.to_bits());
        auxiliary.extend_from_slice(b"C3D1");auxiliary.extend_from_slice(&(uniforms.len() as u32).to_le_bytes());auxiliary.extend_from_slice(&uniforms);
        let length=auxiliary.len();set(&mut auxiliary,4,length as u32);
        let hud=frame.len()-24;frame.splice(hud..hud,auxiliary);set(&mut frame,0,EFFECT_MAGIC);set(&mut frame,16,((length as u32)<<16)|1);frame
    }

    #[test]
    fn effect_frames_keep_geometry_format_and_resolve_exact_catalog_before_native_draw() {
        let source="vec4 customFragment(vec4 c,vec3 p,vec3 n,vec2 uv){return c;}";
        let full=effect_packet(true,Some(source),1);let mut scene=WorldFrame::parse(&full).unwrap();
        assert_eq!(scene.format,RESIDENT_MAGIC);
        assert_eq!(scene.validate_portable_resident(None, |_| None, |_| None, core::iter::empty()), Err(1));
        assert!(scene.resolve_fragments(None));
        let catalog=scene.shader_catalog.unwrap();assert_eq!(scene.shader_draws[0].uniforms[0],0.75);
        let incremental=effect_packet(false,None,1);let mut next=WorldFrame::parse(&incremental).unwrap();
        assert!(!next.resolve_fragments(None));assert!(next.resolve_fragments(Some(&catalog)));
        let unknown=effect_packet(false,None,2);assert!(!WorldFrame::parse(&unknown).unwrap().resolve_fragments(Some(&catalog)));
        let changed=effect_packet(true,Some("vec4 customFragment(vec4 c,vec3 p,vec3 n,vec2 uv){return vec4(1.);}"),1);
        assert!(!WorldFrame::parse(&changed).unwrap().resolve_fragments(Some(&catalog)));
        let missing=effect_packet(true,None,1);assert!(!WorldFrame::parse(&missing).unwrap().resolve_fragments(Some(&catalog)));
    }
    pub(crate) fn composable_hooks_fixture(id:u32,base:Option<u32>,batches:u32)->Vec<u8>{
        composable_hook_dialect_fixture(id,base,batches,0,"vec4 customFragment(vec4 c,vec3 p,vec3 n,vec2 uv){return c;}")
    }
    pub(crate) fn composable_hook_dialect_fixture(id:u32,base:Option<u32>,batches:u32,dialect:u32,source:&str)->Vec<u8>{
        let mut frame=composable_material_fixture(id,base,batches);let hud_len=word(&frame,8)as usize;let hud=frame.split_off(frame.len()-hud_len);
        let draw=frame.len()-INSTANCE_DRAW_BYTES;set(&mut frame,draw+68,1.3f32.to_bits());

        let mut cat=b"HKS1".to_vec();for value in [1u32,0,dialect,1,1,source.len()as u32,0,0]{cat.extend(value.to_le_bytes());}
        cat.extend(source.bytes());cat.resize((cat.len()+3)&!3,0);let size=cat.len()as u32;set(&mut cat,8,size);
        let mut rows=vec![0;88];rows[..4].copy_from_slice(b"HKD1");set(&mut rows,4,4);set(&mut rows,8,1);set(&mut rows,16,3);set(&mut rows,20,1);
        let mut aux=vec![0;16];aux[..4].copy_from_slice(b"WFX1");set(&mut aux,8,if base.is_none(){2}else{1});
        if base.is_none(){aux.extend(b"HKS1");aux.extend(size.to_le_bytes());aux.extend(cat);}
        aux.extend(b"HKD1");aux.extend((rows.len()as u32).to_le_bytes());aux.extend(rows);let total=aux.len()as u32;set(&mut aux,4,total);set(&mut frame,16,(total<<16)|4);frame.extend(aux);frame.extend(hud);frame
    }

    #[test]
    fn trusted_hook_wire_requires_exact_renderer_catalog_and_only_admits_hdr_on_hooked_draw(){
        let reset=composable_hooks_fixture(38,None,1);let frame=WorldFrame::parse(&reset).unwrap();assert!(frame.hook_profile);assert!(frame.resolve_hooks(None));
        assert_eq!(frame.hook_draws[0].draw,3);assert_eq!(frame.hook_draws[0].variant,0);assert_eq!(frame.draws[3].albedo[0],1.3);
        let delta=composable_hooks_fixture(39,Some(38),0);let current=WorldFrame::parse(&delta).unwrap();assert!(!current.resolve_hooks(None));assert!(current.resolve_hooks(frame.hook_catalog.as_ref()));
        let at=reset.windows(4).rposition(|p|p==b"HKD1").unwrap();let mut bad=reset.clone();set(&mut bad,at+16,2);assert!(WorldFrame::parse(&bad).is_none(),"unhooked HDR draw");
        let mut bad=reset.clone();set(&mut bad,at+20,2);assert!(WorldFrame::parse(&bad).is_none(),"undeclared program");
        let mut bad=reset.clone();set(&mut bad,at+24,f32::NAN.to_bits());assert!(WorldFrame::parse(&bad).is_none());
    }

    pub(crate) fn composable_reflection_fixture(id:u32,base:Option<u32>,batches:u32,refresh:bool) -> Vec<u8> {
        let mut packet=composable_lighting_fixture(id,base,batches);
        let hud_len=word(&packet,8)as usize;let hud=packet.split_off(packet.len()-hud_len);
        let mut lighting=packet.split_off(packet.len()-160);lighting.resize(164,0);lighting[160]=4;
        let draw_start=packet.len()-4*INSTANCE_DRAW_BYTES;
        let skin=packet[draw_start+INSTANCE_DRAW_BYTES..draw_start+2*INSTANCE_DRAW_BYTES].to_vec();
        let blend=packet[draw_start+3*INSTANCE_DRAW_BYTES..].to_vec();packet.extend(skin);packet.extend(blend);
        let mut reflection=vec![0;156];reflection[..4].copy_from_slice(b"REF1");
        for (at,value) in [(4,156),(8,7),(12,3),(16,64),(20,32),(24,if refresh{id}else{id-1}),(28,u32::from(refresh)),(32,4),(36,4),(40,1),(128,0),(132,4),(136,2),(140,5),(144,1),(148,1f32.to_bits())] {set(&mut reflection,at,value);}
        for i in [0,5,10,15]{set(&mut reflection,48+i*4,1f32.to_bits());}
        let mut mat=vec![0;8+6*12];mat[..4].copy_from_slice(b"MAT1");set(&mut mat,4,6);set(&mut mat,8,7);
        for i in 0..6{set(&mut mat,16+12*i,1f32.to_bits());}
        let mut aux=vec![0;16];aux[..4].copy_from_slice(b"WFX1");set(&mut aux,8,3);
        for (kind,bytes) in [(b"LIT1",lighting),(b"REF1",reflection),(b"MAT1",mat)]{aux.extend(kind);aux.extend((bytes.len()as u32).to_le_bytes());aux.extend(bytes);}
        let len=aux.len();set(&mut aux,4,len as u32);set(&mut packet,16,((len as u32)<<16)|6);packet.extend(aux);packet.extend(hud);packet
    }


    pub(crate) fn composable_water_fixture(id:u32,base:Option<u32>,batches:u32,refresh:bool,tone:u32)->Vec<u8>{
        let mut packet=composable_reflection_fixture(id,base,batches,refresh);
        let hud_len=word(&packet,8)as usize;let hud=packet.split_off(packet.len()-hud_len);
        let count=(word(&packet,16)&0xffff)as usize;let length=(word(&packet,16)>>16)as usize;
        let mut fx=packet.split_off(packet.len()-length);
        let draw=packet.len()-count*INSTANCE_DRAW_BYTES+3*INSTANCE_DRAW_BYTES;
        // Keep three opaque prefix draws, followed by a rigid water surface.
        set(&mut packet,draw-INSTANCE_DRAW_BYTES+92,0);
        for (offset,value) in [(84,0),(88,0),(92,1),(96,0),(100,0),(104,0),(128,0)]{set(&mut packet,draw+offset,value);}
        let mut water=vec![0;264];water[..4].copy_from_slice(b"WAT1");set(&mut water,4,264);
        set(&mut water,8,3);set(&mut water,12,1);set(&mut water,16,tone);set(&mut water,24,1f32.to_bits());
        for offset in [32,96]{for lane in [0,5,10,15]{set(&mut water,offset+4*lane,1f32.to_bits());}}
        set(&mut water,160,3);
        for (i,f) in [0.7f32,1.33,0.5,6.,1.,0.1,0.2,0.3,2.25,0.06,7.,1.,1.,0.,0.5,0.12,0.9,0.03,0.,0.,0.5,1.,0.35,3.].into_iter().enumerate(){set(&mut water,164+4*i,f.to_bits());}
        let lanes=word(&fx,8);set(&mut fx,8,lanes+1);fx.extend_from_slice(b"WAT1");fx.extend(264u32.to_le_bytes());fx.extend(water);
        let len=fx.len()as u32;set(&mut fx,4,len);set(&mut packet,16,(len<<16)|count as u32);packet.extend(fx);packet.extend(hud);packet
    }
    pub(crate) fn composable_thin_fixture(id:u32,water:bool)->Vec<u8>{
        let mut packet=if water{composable_water_fixture(id,None,1,true,1)}else{composable_material_fixture(id,None,1)};
        let hud_len=word(&packet,8)as usize;let hud=packet.split_off(packet.len()-hud_len);
        let aux_len=(word(&packet,16)>>16)as usize;let draw_count=word(&packet,16)&0xffff;
        let mut aux=packet.split_off(packet.len()-aux_len);
        let row=if water{5}else{2};let draw_start=packet.len()-draw_count as usize*132;
        let draw=draw_start+row*132;
        set(&mut packet,draw+92,4|(0x666666<<8));
        for at in [84,88,96,100,104,128]{set(&mut packet,draw+at,0);}
        if aux.is_empty(){aux=vec![0;16];aux[..4].copy_from_slice(b"WFX1");}
        let count=word(&aux,8);set(&mut aux,8,count+1);
        let block=[u32::from_le_bytes(*b"TRN1"),40,if water{3}else{2},if water{3}else{0},1,0,row as u32,0,1f32.to_bits(),1.5f32.to_bits()];
        aux.extend_from_slice(b"TRN1");aux.extend(40u32.to_le_bytes());for value in block{aux.extend(value.to_le_bytes());}
        let len=aux.len();set(&mut aux,4,len as u32);set(&mut packet,16,((len as u32)<<16)|draw_count);
        packet.extend(aux);packet.extend(hud);packet
    }
    #[test]
    fn thin_raw_prefix_cannot_be_shortened_by_a_forged_shadow_only_head(){
        let mut packet=composable_thin_fixture(38,false);
        let hud_len=word(&packet,8)as usize;let hud=packet.split_off(packet.len()-hud_len);
        let aux_len=(word(&packet,16)>>16)as usize;let mut aux=packet.split_off(packet.len()-aux_len);
        // Raw draw 0 is a valid shadow-only caster while draw 1 is a visible
        // opaque row. Filtering the first must not shift the actual GPU split.
        let mut light=vec![0u8;132];light[..4].copy_from_slice(b"LIT1");set(&mut light,8,64);
        for i in [0,5,10,15]{set(&mut light,40+4*i,1f32.to_bits());}light[128]=9;
        set(&mut aux,24+8,1);let mut lane=Vec::new();lane.extend_from_slice(b"LIT1");lane.extend(132u32.to_le_bytes());lane.extend(light);
        aux.splice(16..16,lane);let len=aux.len();set(&mut aux,4,len as u32);set(&mut aux,8,2);set(&mut packet,16,((len as u32)<<16)|4);
        packet.extend(aux);packet.extend(hud);
        assert!(WorldFrame::parse(&packet).is_none());
    }
    #[test]
    fn thin_draw_profile_preserves_opaque_water_and_independent_mirror_ownership(){
        for water in [false,true]{
            let bytes=composable_thin_fixture(38,water);
            let frame=WorldFrame::parse(&bytes).expect("valid thin transparent lane");
            let thin=frame.thin_transmission.as_ref().unwrap();assert_eq!((thin.main_samples(),thin.mirror_samples()),(!water,water));
            assert_eq!(thin.row(if water{5}else{2}).unwrap().ior,1.5);
            let expected=320u64*192*8+if water{64*32*8}else{0};
            assert_eq!(frame.scene_readback_bytes([320,192],false),Some(expected));
            let block=bytes.windows(4).rposition(|v|v==b"TRN1").unwrap();
            let aux=(word(&bytes,16)>>16)as usize;let count=(word(&bytes,16)&0xffff)as usize;
            let row=bytes.len()-word(&bytes,8)as usize-aux-count*132+if water{5*132}else{2*132};
            for (at,value) in [(block+8,0),(block+12,4),(block+24,0),(block+28,1),(block+32,f32::NAN.to_bits()),(row+88,7),(row+92,4|16|(0x666666<<8)),(row+92,4|64|128|(0x666666<<8)),(row+92,5|(0x666666<<8)),(row+84,0.1f32.to_bits())]{
                let mut bad=bytes.clone();set(&mut bad,at,value);assert!(WorldFrame::parse(&bad).is_none(),"offset {at}, water {water}");
            }
            let mut old=bytes;set(&mut old,0,MIXED_MAGIC);assert!(WorldFrame::parse(&old).is_none());
        }
    }
    #[test]
    fn water_draw_admission_owns_order_and_keeps_reflection_mode_in_content_identity(){
        let packet=composable_water_fixture(38,None,1,true,1);let frame=WorldFrame::parse(&packet).unwrap();
        let plan=frame.water.as_ref().unwrap();assert_eq!(plan.desc.opaque_count,3);assert_eq!(plan.row(3).unwrap().uniforms[0],2.25);
        assert!(frame.draws[3].depth_write&&!frame.draws[3].transparent);assert_eq!(frame.reflection.unwrap().key.tone_mode,1);
        let water=packet.windows(4).rposition(|p|p==b"WAT1").unwrap();
        for (offset,value) in [(water+160,2),(water+16,3),(water+260,1),(water+8,4)]{let mut bad=packet.clone();set(&mut bad,offset,value);assert!(WorldFrame::parse(&bad).is_none());}
    }

    #[test]
    fn composable_reflection_admits_union_and_owns_independent_mirror_draw_order() {
        let packet=composable_reflection_fixture(38,None,1,true);
        let parsed=WorldFrame::parse(&packet).expect("valid E3DB mirror with opaque and blended suffix");
        let plan=parsed.reflection.as_ref().unwrap();assert_eq!(plan.main_count,4);assert_eq!(plan.mirror_draws,[0,4,2,5]);
        assert!(parsed.draws[0].instance_group!=0&&parsed.draws[4].palette.is_some()&&parsed.draws[5].transparent&&parsed.draws[5].additive);
        assert_eq!(parsed.draws[0].emissive_page,7);
        let start=packet.len()-parsed.overlay.len()-(word(&packet,16)>>16)as usize;
        let ref_start=start+16+8+164+8;
        for (offset,value) in [(ref_start+132,2),(ref_start+136,4),(ref_start+144,3),(ref_start+24,37),(ref_start+28,0)] {
            let mut bad=packet.clone();set(&mut bad,offset,value);assert!(WorldFrame::parse(&bad).is_none(),"bad reflection field {offset}");
        }
        let mut bad=packet.clone();set(&mut bad,ref_start+132,2);set(&mut bad,ref_start+136,4);assert!(WorldFrame::parse(&bad).is_none(),"opaque after blend in mirror");
        assert!(WorldFrame::parse(&composable_reflection_fixture(39,Some(38),0,false)).is_some());
    }

    #[test]
    fn reflected_only_opaque_draw_can_follow_main_transparent_without_joining_main_pass() {
        let mut frame=resident_frame(true,0);
        let hud=frame.split_off(frame.len()-24);
        let start=frame.len()-SKIN_DRAW_BYTES;
        let mut translucent=frame[start..].to_vec();
        set(&mut translucent,92,0x80000004);
        let mirror=frame[start..].to_vec();
        frame.extend(translucent);
        frame.extend(mirror);
        let mut reflection=vec![0;144];
        reflection[..4].copy_from_slice(b"REF1");
        for (at,value) in [(4,144),(8,7),(16,64),(20,32),(24,word(&frame,4)),(28,1),(32,2),(36,1),(40,1),(128,2),(132,0),(136,1f32.to_bits())] {
            set(&mut reflection,at,value);
        }
        let mut aux=vec![0;16];aux[..4].copy_from_slice(b"WFX1");set(&mut aux,8,1);
        aux.extend_from_slice(b"REF1");aux.extend_from_slice(&144u32.to_le_bytes());aux.extend(reflection);
        let len=aux.len();set(&mut aux,4,len as u32);frame.extend(aux);frame.extend(hud);
        set(&mut frame,0,EFFECT_MAGIC);set(&mut frame,16,((len as u32)<<16)|3);
        let parsed=WorldFrame::parse(&frame).expect("valid mirror-only opaque geometry");
        assert!(!parsed.draws[0].transparent && parsed.draws[1].transparent && !parsed.draws[2].transparent);
        assert!(!parsed.supports_portable());
        let mut bad=frame.clone();set(&mut bad,start+2*SKIN_DRAW_BYTES+92,0x80000004);
        assert!(WorldFrame::parse(&bad).is_none(),"the mirror profile is opaque-only");
        let mut bad_receiver=frame.clone();
        set(&mut bad_receiver,start+3*SKIN_DRAW_BYTES+24+132,1);
        assert!(WorldFrame::parse(&bad_receiver).is_none(),"transparent main draw cannot receive a mirror");
        // Existing main-only caster metadata may not be reused as a visible mirror draw.
        let aux_start=start+3*SKIN_DRAW_BYTES;
        let mut bad_shadow=frame[..aux_start].to_vec();
        let mut auxiliary=frame[aux_start..frame.len()-24].to_vec();
        set(&mut auxiliary,24+32,3);
        let mut lit=vec![0;132];lit[..4].copy_from_slice(b"LIT1");
        set(&mut lit,8,64);lit[130]=9;
        let mut lighting=b"LIT1".to_vec();
        lighting.extend_from_slice(&132u32.to_le_bytes());lighting.extend(lit);
        auxiliary.splice(16..16,lighting);
        set(&mut auxiliary,8,2);let aux_len=auxiliary.len();
        set(&mut auxiliary,4,aux_len as u32);
        bad_shadow.extend(auxiliary);bad_shadow.extend(&frame[frame.len()-24..]);
        set(&mut bad_shadow,16,((aux_len as u32)<<16)|3);
        assert!(WorldFrame::parse(&bad_shadow).is_none(),"main shadow-only draw is not visible in a mirror");
        let mut bad=frame.clone();let reflected_header=start+3*SKIN_DRAW_BYTES+24;
        set(&mut bad,reflected_header+24,word(&frame,4).wrapping_sub(1));
        set(&mut bad,reflected_header+28,0);
        assert!(WorldFrame::parse(&bad).is_none(),"an initial or recovery frame must refresh its target");
    }
}
