// SPDX-License-Identifier: Apache-2.0
//! Indexed World3D meshes in the project player's context. Resource
//! names belong to this EGL generation, and geometry is shared by its draws.
use crate::gl::*;
use crate::gles::link_program_diagnostic;
use crate::world_shader::hooks::{HookCatalog,HookProgram};
use crate::world_shader::{FragmentCatalog, has_required_locations};
use crate::world_frame::{Geometry, GeometryRetention, InstanceRows, StagedMeshes, WorldFrame, SKIN_MAGIC, SKIN_STRIDE};
use std::{collections::BTreeMap, ptr};
#[path = "world_instance_upload.rs"]
mod instance_upload;
use instance_upload::plan_stream;
#[path = "world_shadow.rs"]
mod shadow;
use shadow::{ShadowMap,ShadowHookProgram};
#[path = "world_reflection_target.rs"]
mod reflection_target;
use reflection_target::ReflectionTarget;
#[path="world_water_target.rs"]
mod water_target;
use water_target::WaterTarget;
use crate::world_frame::reflection::ReflectionPlan;
use crate::project_color::decode_srgb;
#[path = "world_tiled_gles.rs"]
mod tiled_gles;
use tiled_gles::TiledTexture;

/// The Android portable adapter negotiates this GLES packet/material profile
/// independently of the 2D packet revision. No GL context is required.
#[no_mangle]
pub extern "C" fn egret_renderer_portable_world_version() -> u32 {
    if cfg!(target_os = "android") { 10 } else { 8 }
}

/// Negotiate E3D9 independently of platform-specific material/effect versions.
#[no_mangle]
pub extern "C" fn egret_renderer_world_instancing_version() -> u32 { 1 }

/// Negotiate the common E3DA mixed-material profile separately from E3D9 and effects.
#[no_mangle]
pub extern "C" fn egret_renderer_world_mixed_materials_version() -> u32 { 1 }

/// Composable E3DB capability is independent of advanced GLES-only effects.
#[no_mangle]
pub extern "C" fn egret_renderer_world_composable_version() -> u32 { 20 }
/// GLSL is a distinct GLES capability; the Metal decoder must not claim it.
#[no_mangle]
pub extern "C" fn egret_renderer_world_composable_glsl_hooks_version()->u32{1}
/// Independent GLES target scaling; shared parser support alone is not renderer admission.
#[no_mangle]
pub extern "C" fn egret_renderer_world_scene_scale_version()->u32{1}

const VERTEX: &[u8] = concat!("#version 300 es\n", include_str!("world_standard.vert"), "\0").as_bytes();
const FRAGMENT: &[u8] = concat!("#version 300 es\n", include_str!("world_standard.frag"), "\0").as_bytes();

const SKIN_VERTEX: &[u8] = concat!("#version 300 es\n#define EGRET_SKIN_FRAME\n", include_str!("world_standard.vert"), "\0").as_bytes();
const INSTANCE_VERTEX: &[u8] = concat!("#version 300 es\n#define EGRET_SKIN_FRAME\n#define EGRET_INSTANCE_FRAME\n", include_str!("world_standard.vert"), "\0").as_bytes();
const SKIN_FRAGMENT: &[u8] = concat!("#version 300 es\n#define EGRET_SKIN_FRAME\n", include_str!("world_standard.frag"), "\0").as_bytes();

const LIT_FRAGMENT: &[u8] = concat!("#version 300 es\n#define EGRET_LIT_FRAME\n", include_str!("world_standard.frag"), "\0").as_bytes();
const SKIN_LIT_FRAGMENT: &[u8] = concat!("#version 300 es\n#define EGRET_LIT_FRAME\n#define EGRET_SKIN_FRAME\n", include_str!("world_standard.frag"), "\0").as_bytes();

pub(super) struct Mesh {
    vao: u32,
    vertex_buffer: u32,
    index_buffer: u32,
    geometry: GeometryRetention,
}

// Temporary names are used only on the current EGL thread. Failed uploads or a
// failed final resolve drop these replacements without disturbing resident names.
#[derive(Default)]
pub(super) struct PendingMeshes(BTreeMap<u32, Mesh>);
impl Drop for PendingMeshes {
    fn drop(&mut self) { for mesh in self.0.values() { unsafe { mesh.destroy(); } } }
}

// Staging spans GL calls but never EGL generations. Ordinary drop releases only
// CPU memory: on context loss its GL names are already invalid. While current,
// clear explicitly, or transfer ownership into the final draw's rollback guard.
pub(super) type WorldUploads = StagedMeshes<Mesh>;

impl WorldUploads {
    pub unsafe fn clear(&mut self) { self.clear_with(|mesh| mesh.destroy()); }

    pub fn mesh_bytes(&self, id: u32) -> Option<usize> {
        self.meshes.get(&id).map(|m| m.geometry.gpu_bytes())
    }

    pub fn mesh_joints(&self, id: u32) -> Option<usize> {
        self.meshes.get(&id).map(|m| m.geometry.required_joints)
    }

    pub fn take(&mut self) -> PendingMeshes {
        PendingMeshes(std::mem::take(self).meshes)
    }
}

impl Mesh {
    pub(super) unsafe fn upload(data: &Geometry<'_>, streamed: bool) -> Option<Self> {
        let mut mesh = Self {
            vao: 0, vertex_buffer: 0, index_buffer: 0,
            geometry: if streamed { GeometryRetention::streamed(data) } else { GeometryRetention::inline(data) },
        };
        glGenVertexArrays(1, &mut mesh.vao);
        glGenBuffers(1, &mut mesh.vertex_buffer);
        glGenBuffers(1, &mut mesh.index_buffer);
        if mesh.vao != 0 && mesh.vertex_buffer != 0 && mesh.index_buffer != 0 {
            glBindVertexArray(mesh.vao);
            glBindBuffer(ARRAY_BUFFER, mesh.vertex_buffer);
            glBufferData(ARRAY_BUFFER, data.vertices.len() as isize, data.vertices.as_ptr().cast(), STATIC_DRAW);
            glEnableVertexAttribArray(0);
            glVertexAttribPointer(0, 3, FLOAT, FALSE, data.stride as i32, ptr::null());
            glEnableVertexAttribArray(1);
            glVertexAttribPointer(1, 3, FLOAT, FALSE, data.stride as i32, 12usize as *const _);
            if data.stride >= 32 {
                glEnableVertexAttribArray(2);
                glVertexAttribPointer(2, 2, FLOAT, FALSE, data.stride as i32, 24usize as *const _);
            }
            if data.stride == SKIN_STRIDE {
                for (slot, ty, offset) in [(3, UNSIGNED_BYTE, 32usize), (4, FLOAT, 36), (5, FLOAT, 52)] {
                    glEnableVertexAttribArray(slot);
                    glVertexAttribPointer(slot, 4, ty, FALSE, SKIN_STRIDE as i32, offset as *const _);
                }
            }
            glBindBuffer(ELEMENT_ARRAY_BUFFER, mesh.index_buffer);
            glBufferData(ELEMENT_ARRAY_BUFFER, data.indices.len() as isize, data.indices.as_ptr().cast(), STATIC_DRAW);
            if glGetError() == 0 { return Some(mesh); }
        }
        mesh.destroy();
        None
    }

    pub(super) unsafe fn destroy(&self) {
        glDeleteVertexArrays(1, &self.vao);
        glDeleteBuffers(1, &self.vertex_buffer);
        glDeleteBuffers(1, &self.index_buffer);
    }
}

const MAX_INSTANCE_CAPACITY_ROWS: usize = 16384;

#[derive(Clone,Copy)]
struct InstanceBuffer {
    name: u32,
    rows: usize,
    capacity_rows: usize,
    stride: usize,
}

#[derive(Clone,Copy,Default)]
struct CachedInstanceVao {
    name: u32,
    vertex_buffer: u32,
    index_buffer: u32,
    matrices: u32,
    colors: u32,
}

#[derive(Clone,Copy)]
pub(super) struct GpuInstanceGroup {
    vao: u32,
    vaos: [CachedInstanceVao; 2],
    matrices: InstanceBuffer,
    spare_matrices: Option<InstanceBuffer>,
    colors: Option<InstanceBuffer>,
    spare_colors: Option<InstanceBuffer>,
    count: u32,
}

fn buffer_capacity_rows(rows: usize) -> usize {
    if rows <= 4 { rows } else { rows.next_power_of_two().min(MAX_INSTANCE_CAPACITY_ROWS) }
}

fn reusable_spare(spare: Option<InstanceBuffer>, rows: usize, stride: usize) -> Option<InstanceBuffer> {
    spare.filter(|b| b.name != 0 && b.stride == stride && b.capacity_rows >= rows && rows.saturating_mul(2) >= b.capacity_rows)
}

fn valid_cached_vao(
    vao: &CachedInstanceVao,
    mesh: &Mesh,
    matrices: InstanceBuffer,
    spare_matrices: Option<InstanceBuffer>,
    colors: Option<InstanceBuffer>,
    spare_colors: Option<InstanceBuffer>,
) -> bool {
    let color_name = colors.map_or(0, |c| c.name);
    vao.name != 0
        && vao.vertex_buffer == mesh.vertex_buffer
        && vao.index_buffer == mesh.index_buffer
        && (vao.matrices == matrices.name || spare_matrices.is_some_and(|s| s.name == vao.matrices))
        && (vao.colors == color_name || (vao.colors != 0 && spare_colors.is_some_and(|s| s.name == vao.colors)))
}

impl GpuInstanceGroup {
    fn bytes(&self) -> usize {
        self.matrices.rows * self.matrices.stride + self.colors.map_or(0,|b|b.rows*b.stride)
    }

    pub(super) unsafe fn draw(&self, mesh: &Mesh) {
        glBindVertexArray(self.vao);
        if self.colors.is_none() { glVertexAttrib4f(12,1.,1.,1.,1.); }
        glDrawElementsInstanced(TRIANGLES,mesh.geometry.index_count() as i32,UNSIGNED_INT,ptr::null(),self.count as i32);
    }
}

#[derive(Default)]
pub(super) struct PendingInstances {
    groups: BTreeMap<u32,GpuInstanceGroup>,
    buffers: Vec<u32>,
    vaos: Vec<u32>,
    pub(super) upload_bytes: usize,
    pub(super) copy_bytes: usize,
    stats: InstanceDrawCounters,
}

impl Drop for PendingInstances {
    fn drop(&mut self) {
        // Only newly allocated names belong to the uncommitted transaction.
        // The already accepted groups remain untouched on any failure.
        unsafe {
            if !self.vaos.is_empty() { glDeleteVertexArrays(self.vaos.len() as i32,self.vaos.as_ptr()); }
            if !self.buffers.is_empty() { glDeleteBuffers(self.buffers.len() as i32,self.buffers.as_ptr()); }
        }
    }
}

impl PendingInstances {
    pub(super) fn group(&self, id:u32) -> Option<&GpuInstanceGroup> { self.groups.get(&id) }

    pub(super) fn record_sky(&mut self){self.stats.all_calls+=1;self.stats.all_triangles+=1;}

    pub(super) fn record_draw(&mut self, mesh:&Mesh, group:Option<GpuInstanceGroup>) {
        let triangles=(mesh.geometry.index_count()/3) as u64 * group.map_or(1,|g|g.count) as u64;
        self.stats.all_calls+=1;
        self.stats.all_triangles+=triangles;
        if group.is_some() {
            self.stats.instanced_calls+=1;
            self.stats.instanced_triangles+=triangles;
        }
    }

    unsafe fn stream(&mut self, previous:Option<InstanceBuffer>, spare:Option<InstanceBuffer>, rows:usize, start:u32, count:u32,
        stride:usize, values:&[f32]) -> Option<(InstanceBuffer, Option<InstanceBuffer>)> {
        let prior=previous.filter(|b|b.stride==stride);
        let plan=plan_stream(prior.map(|b|b.rows),rows,start as usize,count as usize,stride)?;
        if values.len().checked_mul(4)?!=plan.bytes {return None;}
        if plan.reuse {
            return Some((prior?, reusable_spare(spare, rows, stride)));
        }
        let (name, capacity_rows) = if let Some(reused) = reusable_spare(spare, rows, stride) {
            glBindBuffer(COPY_WRITE_BUFFER, reused.name);
            (reused.name, reused.capacity_rows)
        } else {
            let cap = buffer_capacity_rows(rows);
            let alloc_bytes = cap.checked_mul(stride)?;
            let mut generated = 0;
            glGenBuffers(1, &mut generated);
            if generated == 0 { return None; }
            self.buffers.push(generated);
            glBindBuffer(COPY_WRITE_BUFFER, generated);
            glBufferData(COPY_WRITE_BUFFER, alloc_bytes as isize, ptr::null(), DYNAMIC_DRAW);
            (generated, cap)
        };
        if let Some(old)=prior {
            glBindBuffer(COPY_READ_BUFFER,old.name);
            for range in plan.copies.iter().filter(|r|!r.is_empty()) {
                glCopyBufferSubData(COPY_READ_BUFFER,COPY_WRITE_BUFFER,range.start as isize,range.start as isize,range.len() as isize);
                self.copy_bytes+=range.len();
            }
        }
        if !plan.upload.is_empty() {
            glBufferSubData(COPY_WRITE_BUFFER,plan.upload.start as isize,plan.upload.len() as isize,
                values[plan.upload.start/4..plan.upload.end/4].as_ptr().cast());
            self.upload_bytes+=plan.upload.len();
        }
        glBindBuffer(COPY_READ_BUFFER,0);
        glBindBuffer(COPY_WRITE_BUFFER,0);
        let next_spare = reusable_spare(prior, rows, stride);
        Some((InstanceBuffer{name,rows,capacity_rows,stride}, next_spare))
    }

    unsafe fn vao(&mut self, mesh:&Mesh, matrices:InstanceBuffer, colors:Option<InstanceBuffer>) -> Option<u32> {
        let mut vao=0;
        glGenVertexArrays(1,&mut vao);
        if vao==0 {return None;}
        self.vaos.push(vao);
        glBindVertexArray(vao);
        glBindBuffer(ARRAY_BUFFER,mesh.vertex_buffer);
        let stride=mesh.geometry.stride as i32;
        for (slot,lanes,offset,ty) in [(0,3,0usize,FLOAT),(1,3,12,FLOAT)] {
            glEnableVertexAttribArray(slot);
            glVertexAttribPointer(slot,lanes,ty,FALSE,stride,offset as *const _);
        }
        if mesh.geometry.stride>=32 {
            glEnableVertexAttribArray(2);
            glVertexAttribPointer(2,2,FLOAT,FALSE,stride,24usize as *const _);
        }
        if mesh.geometry.stride==SKIN_STRIDE {
            for (slot,ty,offset) in [(3,UNSIGNED_BYTE,32usize),(4,FLOAT,36),(5,FLOAT,52)] {
                glEnableVertexAttribArray(slot);
                glVertexAttribPointer(slot,4,ty,FALSE,stride,offset as *const _);
            }
        }
        glBindBuffer(ELEMENT_ARRAY_BUFFER,mesh.index_buffer);
        glBindBuffer(ARRAY_BUFFER,matrices.name);
        for column in 0..4 {
            let slot=8+column;
            glEnableVertexAttribArray(slot);
            glVertexAttribPointer(slot,4,FLOAT,FALSE,64,(column as usize*16) as *const _);
            glVertexAttribDivisor(slot,1);
        }
        if let Some(color)=colors {
            glBindBuffer(ARRAY_BUFFER,color.name);
            glEnableVertexAttribArray(12);
            glVertexAttribPointer(12,4,FLOAT,FALSE,16,ptr::null());
            glVertexAttribDivisor(12,1);
        }
        glBindVertexArray(0);
        glBindBuffer(ARRAY_BUFFER,0);
        Some(vao)
    }

    unsafe fn stage_group(&mut self,id:u32,row:&InstanceRows,previous:Option<GpuInstanceGroup>,mesh:&Mesh) -> Option<()> {
        let rows=row.count as usize;
        let (matrices, spare_matrices)=self.stream(
            previous.map(|g|g.matrices),
            previous.and_then(|g|g.spare_matrices),
            rows,row.matrix_start,row.matrix_count,64,&row.matrices)?;
        let (colors, spare_colors)=if let Some(values)=&row.colors {
            let (active, spare)=self.stream(
                previous.and_then(|g|g.colors),
                previous.and_then(|g|g.spare_colors),
                rows,row.color_start,row.color_count,16,values)?;
            (Some(active), spare)
        } else {(None, None)};
        let color_name=colors.map_or(0,|c|c.name);
        let matches=|v:&CachedInstanceVao| v.name!=0 && v.vertex_buffer==mesh.vertex_buffer
            && v.index_buffer==mesh.index_buffer && v.matrices==matrices.name && v.colors==color_name;
        let (primary, candidate_secondary)=match previous {
            Some(old) if matches(&old.vaos[0]) => (old.vaos[0], old.vaos[1]),
            Some(old) if matches(&old.vaos[1]) => (old.vaos[1], old.vaos[0]),
            Some(old) => {
                let created=CachedInstanceVao{
                    name:self.vao(mesh,matrices,colors)?,
                    vertex_buffer:mesh.vertex_buffer,
                    index_buffer:mesh.index_buffer,
                    matrices:matrices.name,
                    colors:color_name,
                };
                (created, old.vaos[0])
            }
            None => {
                let created=CachedInstanceVao{
                    name:self.vao(mesh,matrices,colors)?,
                    vertex_buffer:mesh.vertex_buffer,
                    index_buffer:mesh.index_buffer,
                    matrices:matrices.name,
                    colors:color_name,
                };
                (created, CachedInstanceVao::default())
            }
        };
        let secondary=if candidate_secondary.name!=primary.name
            && valid_cached_vao(&candidate_secondary,mesh,matrices,spare_matrices,colors,spare_colors) {
            candidate_secondary
        } else {
            CachedInstanceVao::default()
        };
        self.groups.insert(id,GpuInstanceGroup{
            vao:primary.name,
            vaos:[primary,secondary],
            matrices,
            spare_matrices,
            colors,
            spare_colors,
            count:row.count,
        });
        Some(())
    }
}

fn group_vaos(g: &GpuInstanceGroup) -> [u32; 2] {
    [g.vaos[0].name, g.vaos[1].name]
}

fn group_buffers(g: &GpuInstanceGroup) -> [u32; 4] {
    [
        g.matrices.name,
        g.spare_matrices.map_or(0, |b| b.name),
        g.colors.map_or(0, |b| b.name),
        g.spare_colors.map_or(0, |b| b.name),
    ]
}

unsafe fn retire_instance_groups(old:&BTreeMap<u32,GpuInstanceGroup>,next:&BTreeMap<u32,GpuInstanceGroup>) {
    for (&id,g) in old {
        let kept_vaos=next.get(&id).map_or([0; 2], group_vaos);
        for vao in group_vaos(g) {
            if vao != 0 && !kept_vaos.contains(&vao) { glDeleteVertexArrays(1, &vao); }
        }
        let kept_buffers=next.get(&id).map_or([0; 4], group_buffers);
        for buf in group_buffers(g) {
            if buf != 0 && !kept_buffers.contains(&buf) { glDeleteBuffers(1, &buf); }
        }
    }
}

#[derive(Default)]
struct InstanceDrawCounters { all_calls:u32, all_triangles:u64, instanced_calls:u32, instanced_triangles:u64 }

#[derive(Default)]
struct InstanceStatistics { upload_bytes:usize, copy_bytes:usize, draw:InstanceDrawCounters }

// The same UV0 affine is consumed by color and alpha-cutout depth shaders.
#[derive(Default)]
pub(super) struct UvTransformUniforms { enabled:i32,rows:[i32;2] }
impl UvTransformUniforms {
    pub(super) unsafe fn locate(program:u32)->Self {
        let loc=|s:&[u8]|glGetUniformLocation(program,s.as_ptr().cast());
        Self{enabled:loc(b"useUvTransform\0"),rows:[loc(b"uvTransformRow0\0"),loc(b"uvTransformRow1\0")]}
    }
    pub(super) fn valid(&self)->bool{self.enabled>=0&&!self.rows.contains(&-1)}
    pub(super) unsafe fn bind(&self,affine:Option<&[f32;6]>) {
        glUniform1i(self.enabled,i32::from(affine.is_some()));
        if let Some(v)=affine{
            glUniform3f(self.rows[0],v[0],v[1],v[2]);
            glUniform3f(self.rows[1],v[3],v[4],v[5]);
        }
    }
}

struct BillboardUniforms {state:i32,axes:[i32;3]}
impl BillboardUniforms{
    unsafe fn locate(program:u32)->Self{
        let loc=|s:&[u8]|glGetUniformLocation(program,s.as_ptr().cast());
        Self{state:loc(b"billboardState\0"),axes:[loc(b"billboardRight\0"),loc(b"billboardUp\0"),loc(b"billboardBack\0")]}
    }
    fn valid(&self)->bool{self.state>=0&&!self.axes.contains(&-1)}
    unsafe fn basis(&self,basis:Option<&[f32;9]>){
        if let Some(basis)=basis{for (location,axis) in self.axes.into_iter().zip(basis.chunks_exact(3)){
            glUniform3f(location,axis[0],axis[1],axis[2]);
        }}
    }
    unsafe fn bind(&self,row:Option<crate::world_frame::surface_extensions::BillboardRow>){
        let (enabled,rotation,attenuation)=row.map_or((0.,0.,0.),|row|(1.,row.rotation,row.flags as f32));
        glUniform3f(self.state,enabled,rotation,attenuation);
    }
}

struct WorldProgram {
    program: u32,
    view_projection: i32,
    model: i32,
    eye: i32,
    to_sun: i32,
    sun: i32,
    sky: i32,
    ground: i32,
    ambient: i32,
    albedo: i32,
    surface: i32,
    has_map: i32,
    blend_opacity: i32,
    material_mode: i32,
    mirror_pass: i32,
    mirror_tone:i32,
    water:Option<WaterUniforms>,
    thin_transmission:Option<i32>,
    linear_scene:i32,
    reflection: i32,
    environment: i32,
    bones: i32,
    skinned: i32,
    use_vertex_color: i32,
    has_metal_rough: i32,
    has_normal: i32,
    normal_scale: i32,
    emissive: i32,
    has_emissive_map:i32,
    has_occlusion_map:i32,
    occlusion_strength:i32,
    lighting: Option<LightUniforms>,
    custom: [i32;4],
    uv_transform:UvTransformUniforms,
    billboard:BillboardUniforms,
}

struct WaterUniforms{view:i32,inverse:i32,refraction:i32,attenuation:i32}
impl WaterUniforms{
    unsafe fn locate(program:u32)->Option<Self>{
        let loc=|s:&[u8]|glGetUniformLocation(program,s.as_ptr().cast());
        let value=Self{view:loc(b"waterView\0"),inverse:loc(b"waterInverseProjection\0"),refraction:loc(b"waterRefraction\0"),attenuation:loc(b"waterAttenuation\0")};
        let color=loc(b"waterSceneColor\0");let depth=loc(b"waterSceneDepth\0");
        if [value.view,value.inverse,value.refraction,value.attenuation,color,depth].contains(&-1){return None;}
        glUseProgram(program);glUniform1i(color,9);glUniform1i(depth,10);Some(value)
    }
    unsafe fn scene(&self,plan:&crate::world_frame::water::WaterPlan){
        glUniformMatrix4fv(self.view,1,FALSE,plan.desc.view.as_ptr());glUniformMatrix4fv(self.inverse,1,FALSE,plan.desc.inverse_projection.as_ptr());
    }
    unsafe fn row(&self,row:&crate::world_frame::water::WaterDraw3D){
        glUniform4f(self.refraction,row.transmission,row.ior,row.thickness,row.attenuation_distance);
        glUniform3f(self.attenuation,row.attenuation[0],row.attenuation[1],row.attenuation[2]);
    }
}

struct LightUniforms {
    fill_direction: i32, fill_color: i32, fog_color: i32, fog_density: i32, fog_range:i32,
    point_count: i32, point_at: [i32; 8], point_color: [i32; 8],
    tiled_grid:i32,
    shadow_matrix: i32, shadow_params: i32, receive_shadow: i32,
    advanced_shadow: i32, shadow_tile_matrices: [i32;4], shadow_tile_params: [i32;4],
    cascade_splits: i32, cascade_view_depth: i32, cascade_blend: i32,
}

enum CustomSource<'a>{Legacy(&'a str),Hooks(&'a HookProgram),Water,ThinTransmission}
impl WorldProgram {
    unsafe fn create(skin: bool, lit: bool, custom: Option<CustomSource<'_>>, instanced: bool) -> Option<Self> {
        let fragment = match (skin, lit) {
            (true, true) => SKIN_LIT_FRAGMENT, (true, false) => SKIN_FRAGMENT,
            (false, true) => LIT_FRAGMENT, (false, false) => FRAGMENT,
        };
        let (fragment_hook,normal_hook,vertex_hook,hook_id)=match custom.as_ref(){
            Some(CustomSource::Legacy(f))=>(*f,"","",None),
            Some(CustomSource::Hooks(h))=>(h.fragment.as_str(),h.normal.as_str(),h.vertex.as_str(),Some(h.id)),
            Some(CustomSource::Water)=>(include_str!("world_water_fragment.glsl"),include_str!("world_water_normal.glsl"),include_str!("world_water_vertex.glsl"),None),
            Some(CustomSource::ThinTransmission)=>("","","",None),
            None=>("","","",None),
        };
        let owned=if !fragment_hook.is_empty()||!normal_hook.is_empty()||matches!(custom,Some(CustomSource::ThinTransmission)){
            let mut source=String::from("#version 300 es\n");
            if skin{source.push_str("#define EGRET_SKIN_FRAME\n");}if lit{source.push_str("#define EGRET_LIT_FRAME\n");}
            if matches!(custom,Some(CustomSource::Water)){source.push_str("#define EGRET_WATER\n");}
            if matches!(custom,Some(CustomSource::ThinTransmission)){source.push_str("#define EGRET_THIN_TRANSMISSION\n");}
            if !fragment_hook.is_empty(){source.push_str("#define EGRET_CUSTOM_FRAGMENT\n");}
            if matches!(&custom,Some(CustomSource::Hooks(h)) if h.surface){source.push_str("#define EGRET_CUSTOM_SURFACE\n");}
            if !normal_hook.is_empty(){source.push_str("#define EGRET_CUSTOM_NORMAL\n");}
            source.push_str(&include_str!("world_standard.frag").replace("/*EGRET_FRAGMENT_HOOK*/",fragment_hook).replace("/*EGRET_NORMAL_HOOK*/",normal_hook));
            source.push('\0');Some(source.into_bytes())
        }else{None};
        let vertex=if instanced{INSTANCE_VERTEX}else if skin{SKIN_VERTEX}else{VERTEX};
        let vertex_owned=(!vertex_hook.is_empty()).then(||{
            let mut source=String::from("#version 300 es\n#define EGRET_SKIN_FRAME\n#define EGRET_CUSTOM_VERTEX\n");
            if instanced{source.push_str("#define EGRET_INSTANCE_FRAME\n");}
            source.push_str(&include_str!("world_standard.vert").replace("/*EGRET_VERTEX_HOOK*/",vertex_hook));source.push('\0');source.into_bytes()
        });
        let program=match link_program_diagnostic(vertex_owned.as_deref().unwrap_or(vertex),owned.as_deref().unwrap_or(fragment)){
            Ok(value)=>value,Err(stage)=>{if let Some(id)=hook_id{eprintln!("Egret trusted GLSL program {id} variant {} failed at {stage}",usize::from(lit)+2*usize::from(instanced));}else if matches!(custom,Some(CustomSource::Water)){eprintln!("Egret built-in water program failed at {stage}");}else if matches!(custom,Some(CustomSource::ThinTransmission)){eprintln!("Egret thin transmission program failed at {stage}");}return None;}
        };
        let loc = |s: &[u8]| glGetUniformLocation(program, s.as_ptr().cast());
        let lighting = if lit {
            let locations = |name: &str| std::array::from_fn(|i| loc(format!("{name}[{i}]\0").as_bytes()));
            let u = LightUniforms {
                fill_direction: loc(b"fillDirection\0"), fill_color: loc(b"fillColor\0"), fog_color: loc(b"fogColor\0"),
                fog_density: loc(b"fogDensity\0"), fog_range:loc(b"fogRange\0"), point_count: loc(b"pointCount\0"), point_at: locations("pointAt"),
                point_color: locations("pointColor"),tiled_grid:loc(b"tiledGrid\0"), shadow_matrix: loc(b"lightMatrix\0"), shadow_params: loc(b"shadowParams\0"),
                receive_shadow: loc(b"receiveShadow\0"),
                advanced_shadow:loc(b"advancedShadow\0"),
                shadow_tile_matrices:std::array::from_fn(|i|loc(format!("shadowTileMatrix[{i}]\0").as_bytes())),
                shadow_tile_params:std::array::from_fn(|i|loc(format!("shadowTileParams[{i}]\0").as_bytes())),
                cascade_splits:loc(b"cascadeSplits\0"),cascade_view_depth:loc(b"cascadeViewDepth\0"),cascade_blend:loc(b"cascadeBlend\0"),
            };
            let depth = loc(b"shadowDepth\0");let tiled=loc(b"tiledLights\0");
            if custom.is_none() && ([depth,tiled,u.tiled_grid,u.fill_direction,u.fill_color,u.fog_color,u.fog_density,u.fog_range,u.point_count,u.shadow_matrix,
                u.shadow_params,u.receive_shadow,u.advanced_shadow,u.cascade_splits,u.cascade_view_depth,u.cascade_blend].contains(&-1) || u.point_at.contains(&-1) || u.point_color.contains(&-1) || u.shadow_tile_matrices.contains(&-1) || u.shadow_tile_params.contains(&-1)) {
                glDeleteProgram(program);
                return None;
            }
            glUseProgram(program);
            glUniform1i(depth, 3);glUniform1i(tiled,7);
            Some(u)
        } else { None };
        let water=if matches!(custom,Some(CustomSource::Water)){
            match WaterUniforms::locate(program){Some(value)=>Some(value),None=>{glDeleteProgram(program);return None;}}
        }else{None};
        let thin_transmission=if matches!(custom,Some(CustomSource::ThinTransmission)){
            let transmission=loc(b"thinTransmission\0");let color=loc(b"thinSceneColor\0");
            if transmission<0||color<0{glDeleteProgram(program);return None;}
            glUseProgram(program);glUniform1i(color,9);Some(transmission)
        }else{None};
        let pipeline = Self { lighting,water,thin_transmission,mirror_tone:loc(b"egretMirrorTone\0"),
            uv_transform:UvTransformUniforms::locate(program),billboard:BillboardUniforms::locate(program),
            mirror_pass:loc(b"egretMirrorPass\0"),linear_scene:loc(b"egretLinearScene\0"), reflection:loc(b"egretReflection\0"),
            environment:loc(b"environmentParams\0"),
            custom:std::array::from_fn(|i| if custom.is_some() {loc(format!("uCustom[{i}]\0").as_bytes())} else {-1}),
            program, view_projection: loc(b"viewProjection\0"), model: loc(b"model\0"), eye: loc(b"eye\0"),
            to_sun: loc(b"toSun\0"), sun: loc(b"sun\0"), sky: loc(b"sky\0"), ground: loc(b"ground\0"),
            ambient: loc(b"ambient\0"), albedo: loc(b"albedo\0"), surface: loc(b"surface\0"), has_map: loc(b"hasMap\0"), blend_opacity: loc(b"blendOpacity\0"),
            material_mode: loc(b"materialMode\0"),
            bones: loc(b"bones[0]\0"), skinned: loc(b"skinned\0"), use_vertex_color: loc(b"useVertexColor\0"),
            has_metal_rough: loc(b"hasMetalRough\0"), has_normal: loc(b"hasNormal\0"), normal_scale: loc(b"normalScale\0"), emissive: loc(b"emissive\0"),
            has_emissive_map:loc(b"hasEmissiveMap\0"),has_occlusion_map:loc(b"hasOcclusionMap\0"),occlusion_strength:loc(b"occlusionStrength\0"),
        };
        if skin {
            let mr = loc(b"metalRoughMap\0");
            let normal = loc(b"normalMap\0");
            let emission=loc(b"emissiveMap\0");let occlusion=loc(b"occlusionMap\0");
            if custom.is_none() && ([mr, normal, pipeline.use_vertex_color,
                pipeline.has_metal_rough, pipeline.has_normal, pipeline.normal_scale, pipeline.emissive,
                emission,occlusion,pipeline.has_emissive_map,pipeline.has_occlusion_map,pipeline.occlusion_strength].contains(&-1)
                || (!instanced && [pipeline.bones,pipeline.skinned].contains(&-1))) {
                glDeleteProgram(program);
                return None;
            }
            glUseProgram(program);
            glUniform1i(mr, 1);
            glUniform1i(normal, 2);
            glUniform1i(emission,5);glUniform1i(occlusion,6);
        }
        glUseProgram(program);
        let reflection_map=loc(b"egretReflectionMap\0");
        glUniform1i(reflection_map,4);
        let environment_map=loc(b"environmentMap\0");
        glUniform1i(environment_map,8);
        let linked_locations = has_required_locations(
            custom.is_some(),
            [pipeline.view_projection, pipeline.model],
            &[pipeline.eye, pipeline.to_sun, pipeline.sun, pipeline.sky, pipeline.ground,
              pipeline.ambient, pipeline.albedo, pipeline.surface, pipeline.has_map, pipeline.blend_opacity,
              pipeline.material_mode, pipeline.mirror_pass,pipeline.mirror_tone,pipeline.linear_scene, pipeline.reflection, reflection_map,pipeline.environment,environment_map],
        );
        if glGetError() != 0 || !linked_locations || (custom.is_none()&&(!pipeline.uv_transform.valid()||!pipeline.billboard.valid())) {
            glDeleteProgram(program);
            return None;
        }
        Some(pipeline)
    }
}

#[path="world_sampler_gles.rs"]
mod samplers;
use samplers::SamplerCache;

struct HookGpuProgram {color:[Option<WorldProgram>;4],shadow:[Option<ShadowHookProgram>;2]}
impl HookGpuProgram{
    unsafe fn destroy(&self){for p in self.color.iter().flatten(){glDeleteProgram(p.program);}for p in self.shadow.iter().flatten(){p.destroy();}}
}
struct SkyProgram {program:u32,vao:u32,matrix:i32,intensity:i32,tone:i32}
impl SkyProgram {
    unsafe fn create()->Option<Self>{
        const V:&[u8]=concat!("#version 300 es\n",include_str!("world_sky.vert"),"\0").as_bytes();
        const F:&[u8]=concat!("#version 300 es\n",include_str!("world_sky.frag"),"\0").as_bytes();
        let program=link_program_diagnostic(V,F).ok()?;let loc=|name:&[u8]|glGetUniformLocation(program,name.as_ptr().cast());
        let matrix=loc(b"inverseViewProjection\0");let intensity=loc(b"intensity\0");let tone=loc(b"tone\0");let environment=loc(b"environment\0");
        let mut vao=0;glGenVertexArrays(1,&mut vao);
        if vao==0||[matrix,intensity,tone,environment].contains(&-1){if vao!=0{glDeleteVertexArrays(1,&vao);}glDeleteProgram(program);return None;}
        glUseProgram(program);glUniform1i(environment,8);Some(Self{program,vao,matrix,intensity,tone})
    }
    unsafe fn draw(&self,descriptor:&crate::world_frame::fog_sky::SkyCubeDescriptor,mirror:bool,tone:(f32,f32),environment:u32)->bool{
        let Some(matrix)=descriptor.matrix(mirror) else{return false;};if environment==0{return false;}
        glDisable(BLEND);glDisable(CULL_FACE);glEnable(DEPTH_TEST);glDepthFunc(LEQUAL);glDepthMask(FALSE);
        glActiveTexture(TEXTURE0+8);glBindSampler(8,0);glBindTexture(TEXTURE_CUBE_MAP,environment);glActiveTexture(TEXTURE0);
        glUseProgram(self.program);glUniformMatrix4fv(self.matrix,1,FALSE,matrix.as_ptr());glUniform1f(self.intensity,descriptor.intensity);glUniform2f(self.tone,tone.0,tone.1);
        glBindVertexArray(self.vao);glDrawArrays(TRIANGLES,0,3);true
    }
    unsafe fn destroy(&self){glDeleteVertexArrays(1,&self.vao);glDeleteProgram(self.program);}
}

pub(crate) struct WorldPipeline {
    samplers:SamplerCache,
    sky_program:Option<SkyProgram>,
    programs: [Option<WorldProgram>; 4],
    instance_programs: [Option<WorldProgram>; 2],
    water_programs:[Option<WorldProgram>;2],water:WaterTarget,
    thin_programs:[Option<WorldProgram>;2],mirror_transmission:WaterTarget,
    instance_rows: BTreeMap<u32,InstanceRows>,
    instance_groups: BTreeMap<u32,GpuInstanceGroup>,
    instance_stats: InstanceStatistics,
    shader_catalog: Option<FragmentCatalog>,
    hook_catalog:Option<HookCatalog>,
    hook_programs:Vec<HookGpuProgram>,
    custom_programs: Vec<WorldProgram>,
    shadow: ShadowMap,
    reflection: ReflectionTarget,
    tiled:[TiledTexture;2],
    meshes: BTreeMap<u32, Mesh>,
    pub(super) confirmed: Option<(u32, u32)>,
}

impl WorldPipeline {
    pub fn create() -> Self {
        Self { samplers:Default::default(), sky_program:None, programs: Default::default(), instance_programs:Default::default(), water_programs:Default::default(),water:Default::default(),thin_programs:Default::default(),mirror_transmission:Default::default(),instance_rows:BTreeMap::new(),
            instance_groups:BTreeMap::new(), instance_stats:Default::default(), shader_catalog:None, hook_catalog:None,hook_programs:Vec::new(), custom_programs:Vec::new(), shadow: Default::default(), reflection:Default::default(), tiled:Default::default(), meshes: BTreeMap::new(), confirmed: None }
    }

    pub unsafe fn destroy(&self) {
        self.samplers.destroy();
        if let Some(sky)=&self.sky_program{sky.destroy();}
        retire_instance_groups(&self.instance_groups,&BTreeMap::new());
        for mesh in self.meshes.values() { mesh.destroy(); }
        self.shadow.destroy();
        self.reflection.destroy();self.water.destroy();self.mirror_transmission.destroy();
        for p in &self.hook_programs{p.destroy();}
        for table in &self.tiled{table.destroy();}
        for program in self.programs.iter().flatten().chain(self.instance_programs.iter().flatten()).chain(self.water_programs.iter().flatten()).chain(self.thin_programs.iter().flatten()).chain(self.custom_programs.iter()) {
            glDeleteProgram(program.program);
        }
    }

    pub(super) fn shader_catalog(&self) -> Option<&FragmentCatalog> { self.shader_catalog.as_ref() }
    pub(super) fn hook_catalog(&self)->Option<&HookCatalog>{self.hook_catalog.as_ref()}
    pub(crate) unsafe fn admit_hooks(&mut self,catalog:&HookCatalog)->bool{
        if catalog.dialect!=0{return false;}
        if let Some(current)=&self.hook_catalog{return current==catalog;}
        let mut staged:Vec<HookGpuProgram>=Vec::new();
        for h in &catalog.programs{
            let mut row=HookGpuProgram{color:Default::default(),shadow:Default::default()};
            let mut ok=true;
            for variant in 0..4{if h.variants&(1<<variant)==0{continue;}
                row.color[variant]=WorldProgram::create(true,variant&1!=0,Some(CustomSource::Hooks(h)),variant&2!=0);
                if row.color[variant].is_none(){ok=false;break;}
                let instance=variant>>1;
                if !h.vertex.is_empty()&&row.shadow[instance].is_none(){
                    row.shadow[instance]=ShadowHookProgram::create(h,instance!=0);
                    if row.shadow[instance].is_none(){ok=false;break;}
                }
            }
            staged.push(row);
            if !ok{for p in &staged{p.destroy();}return false;}
        }
        self.hook_programs=staged;self.hook_catalog=Some(catalog.clone());true
    }

    /// The GL owner prepares only program objects, never a drawable or geometry.
    pub(crate) unsafe fn prewarm_programs(&mut self,catalog:Option<&HookCatalog>)->Option<usize>{
        if let Some(catalog)=catalog{if !self.admit_hooks(catalog){return None;}}
        for index in 0..4{
            if self.programs[index].is_none(){self.programs[index]=WorldProgram::create(index&1!=0,index&2!=0,None,false);}
            self.programs[index].as_ref()?;
        }
        for index in 0..2{
            if self.instance_programs[index].is_none(){self.instance_programs[index]=WorldProgram::create(true,index!=0,None,true);}
            self.instance_programs[index].as_ref()?;
        }
        if !self.shadow.prewarm_programs(){return None;}
        Some(self.program_count())
    }
    pub(crate) fn program_count(&self)->usize{
        usize::from(self.sky_program.is_some())+self.programs.iter().flatten().count()+self.instance_programs.iter().flatten().count()+self.water_programs.iter().flatten().count()+self.thin_programs.iter().flatten().count()+self.shadow.program_count()+
            self.hook_programs.iter().map(|row|row.color.iter().flatten().count()+row.shadow.iter().flatten().count()).sum::<usize>()
    }

    /// Compile every admitted variant during the first opted-in frame. Later draws
    /// can only reference this immutable context-owned table, never link on demand.
    unsafe fn admit_fragments(&mut self, catalog: &FragmentCatalog) -> bool {
        if let Some(current)=self.shader_catalog.as_ref() { return current==catalog; }
        let mut staged:Vec<WorldProgram>=Vec::new();
        let mut bases:Vec<(usize,WorldProgram)>=Vec::new();
        let prepared = (|| {
            for entry in catalog.programs() {
                let index=entry.variant as usize;
                let skin=entry.variant&1!=0; let lit=entry.variant&2!=0;
                if self.programs[index].is_none() && !bases.iter().any(|(id,_)|*id==index) {
                    bases.push((index,WorldProgram::create(skin,lit,None,false)?));
                }
                staged.push(WorldProgram::create(skin,lit,Some(CustomSource::Legacy(&entry.source)),false)?);
            }
            Some(())
        })();
        if prepared.is_none() {
            for program in staged.iter().chain(bases.iter().map(|(_,p)|p)) { glDeleteProgram(program.program); }
            return false;
        }
        for (index,program) in bases { self.programs[index]=Some(program); }
        self.custom_programs=staged;
        self.shader_catalog=Some(catalog.clone());
        true
    }
    pub(super) fn has_reflection_base(&self, plan:&ReflectionPlan)->bool {self.reflection.ready(plan)}

    pub(super) unsafe fn trim_targets(&mut self, size: u32, reflection:Option<&ReflectionPlan>) {
        self.shadow.trim(size);
        self.reflection.trim(reflection);
    }

    pub(super) unsafe fn trim_water(&mut self,key:Option<([u32;2],bool)>,mirror:Option<[u32;2]>){self.water.trim(key);self.mirror_transmission.trim(mirror.map(|size|(size,false)));}

    pub(super) fn mesh_joints(&self, id: u32) -> Option<usize> {
        self.meshes.get(&id).map(|m| m.geometry.required_joints)
    }

    pub(super) fn mesh_bytes(&self, id: u32) -> Option<usize> {
        self.meshes.get(&id).map(|m| m.geometry.gpu_bytes())
    }

    pub(super) fn mesh_sizes(&self) -> impl Iterator<Item = (u32, usize)> + '_ {
        self.meshes.iter().map(|(&id, mesh)| (id, mesh.geometry.gpu_bytes()))
    }

    pub(super) fn resident_bytes(&self) -> usize {
        self.meshes.values().map(|m| m.geometry.gpu_bytes()).sum()
    }

    pub(super) fn resident_cpu_geometry_bytes(&self) -> usize {
        self.meshes.values().map(|mesh| mesh.geometry.cpu_bytes()).sum()
    }

    pub(super) fn instance_rows(&self) -> &BTreeMap<u32,InstanceRows> { &self.instance_rows }
    pub(super) fn instance_bytes(&self) -> usize { self.instance_groups.values().map(|g|g.bytes()).sum() }
    pub(super) fn instance_upload_bytes(&self) -> usize { self.instance_stats.upload_bytes }
    pub(super) fn instance_copy_bytes(&self) -> usize { self.instance_stats.copy_bytes }
    pub(super) fn instance_draw_calls(&self) -> u32 { self.instance_stats.draw.instanced_calls }
    pub(super) fn draw_calls(&self) -> u32 { self.instance_stats.draw.all_calls }
    pub(super) fn triangles(&self) -> u64 { self.instance_stats.draw.all_triangles }
    pub(super) fn instance_triangles(&self) -> u64 { self.instance_stats.draw.instanced_triangles }

    pub(super) unsafe fn commit(&mut self, frame: &WorldFrame<'_>, pending: &mut PendingMeshes,
        rows:BTreeMap<u32,InstanceRows>, instances:&mut PendingInstances) {
        // Retire VAOs before their mesh buffers. Accepted groups retain exactly
        // the new active rows; old generations and rejected GPU names cannot leak.
        retire_instance_groups(&self.instance_groups,&instances.groups);
        self.instance_groups=std::mem::take(&mut instances.groups);
        self.instance_rows=rows;
        self.instance_stats=InstanceStatistics {upload_bytes:instances.upload_bytes,copy_bytes:instances.copy_bytes,draw:std::mem::take(&mut instances.stats)};
        instances.vaos.clear();
        instances.buffers.clear();
        for (id, mesh) in std::mem::take(&mut pending.0) {
            if let Some(retired) = self.meshes.insert(id, mesh) { retired.destroy(); }
        }
        self.meshes.retain(|id, mesh| {
            let live = frame.retain_undrawn || frame.live_ids.contains(id);
            if !live { mesh.destroy(); }
            live
        });
        if let Some(plan)=&frame.reflection {self.reflection.commit(plan);}
        for table in &mut self.tiled{table.commit();}
        self.confirmed = Some((frame.id, frame.format));
    }

    pub(super) unsafe fn draw(&mut self, frame: &WorldFrame<'_>, white: u32,
                              pages: &[u32; crate::frame::PAGE_SLOTS], data_pages: &[u32; crate::frame::PAGE_SLOTS],
                              pending: &mut PendingMeshes, rows:&BTreeMap<u32,InstanceRows>, instances:&mut PendingInstances,
                              color_target: u32, physical: [u32;2], environment:u32) -> bool {
        if !self.samplers.prepare(frame){return false;}
        if let Some(catalog)=&frame.shader_catalog { if !self.admit_fragments(catalog) { return false; } }
        let skin = frame.format == SKIN_MAGIC || frame.batches.is_some();
        let lighting = &frame.lighting;
        let slot = &mut self.programs[usize::from(skin) + 2 * usize::from(lighting.enabled)];
        if slot.is_none() { *slot = WorldProgram::create(skin, lighting.enabled,None,false); }
        if slot.is_none() {return false;}
        if frame.sky_cube.is_some()&&self.sky_program.is_none(){self.sky_program=SkyProgram::create();if self.sky_program.is_none(){return false;}}
        if !rows.is_empty() {
            let program=&mut self.instance_programs[usize::from(lighting.enabled)];
            if program.is_none() { *program=WorldProgram::create(true,lighting.enabled,None,true); }
            if program.is_none() { return false; }
        }
        if frame.thin_transmission.is_some(){
            let slot=&mut self.thin_programs[usize::from(lighting.enabled)];
            if slot.is_none(){*slot=WorldProgram::create(true,lighting.enabled,Some(CustomSource::ThinTransmission),false);}
            if slot.is_none(){return false;}
        }
        if frame.water.as_ref().is_some_and(|p|!p.rows.is_empty()){
            let slot=&mut self.water_programs[usize::from(lighting.enabled)];
            if slot.is_none(){*slot=WorldProgram::create(true,lighting.enabled,Some(CustomSource::Water),false);}
            if slot.is_none(){return false;}
        }
        for g in &frame.geometry {
            if self.meshes.get(&g.id).is_some_and(|m| m.geometry.matches_inline(g)) { continue; }
            let Some(uploaded) = Mesh::upload(g, false) else { return false; };
            pending.0.insert(g.id, uploaded);
        }
        for (&id,row) in rows {
            let Some(mesh)=pending.0.get(&row.geometry_id).or_else(||self.meshes.get(&row.geometry_id)) else {return false;};
            let previous=self.instance_groups.get(&id).copied().filter(|_|frame.base.is_some() &&
                self.instance_rows.get(&id).is_some_and(|old|old.geometry_id==row.geometry_id));
            if instances.stage_group(id,row,previous,mesh).is_none(){return false;}
        }
        // Only changed instance streams allocate or copy. Keep the existing
        // shared submission error query after the shadow, world and HUD passes.
        if frame.shadow_target_size() > 0 {
            let rendered = self.shadow.render(frame, &self.meshes, pending, instances, white, pages,&self.samplers,&self.hook_programs);
            glBindFramebuffer(FRAMEBUFFER, color_target);
            glViewport(0, 0, physical[0] as i32, physical[1] as i32);
            if !rendered { return false; }
        }
        // A single bounded table per physical camera, scoped to this renderer generation.
        let extra=frame.tiled_lights.as_ref().map_or(&[][..],|lane|lane.main.as_slice());
        if !self.tiled[0].prepare(extra,&frame.view_projection,physical){return false;}
        if frame.reflection.is_none(){self.tiled[1].retire();}
        if let Some(plan)=&frame.reflection {
            if plan.update {
                let extra=frame.tiled_lights.as_ref().and_then(|lane|lane.mirror.as_ref()).map_or(&[][..],|(_,extra)|extra.as_slice());
                if !self.tiled[1].prepare(extra,&plan.view_projection,plan.key.size){return false;}
                let [r,g,b,a]=frame.clear;
                let clear=[decode_srgb(r) as f32,decode_srgb(g) as f32,decode_srgb(b) as f32,f32::from(a)/255.];
                let thin=frame.thin_transmission.as_ref().filter(|lane|lane.mirror_samples());
                if thin.is_some()&&!self.mirror_transmission.prepare(plan.key.size,false){return false;}
                if !self.reflection.begin_update(plan,clear) {return false;}
                // Never bind the target being written as a sampler, including if a previous
                // main pass left it on unit four. Mirror geometry has its own explicit order.
                if let Some(thin)=thin{
                    let split=thin.desc.mirror_opaque_count as usize;
                    if !self.draw_pass(frame,white,pages,data_pages,pending,instances,Some(plan),environment,Some(0..split),true){return false;}
                    if !self.mirror_transmission.snapshot(self.reflection.framebuffer(),plan.key.size){return false;}
                    let ok=self.draw_pass(frame,white,pages,data_pages,pending,instances,Some(plan),environment,Some(split..plan.mirror_draws.len()),false);
                    WaterTarget::unbind();if !ok{return false;}
                }else if !self.draw_pass(frame,white,pages,data_pages,pending,instances,Some(plan),environment,None,true) {return false;}
                self.reflection.drawn(plan);
            }
            glBindFramebuffer(FRAMEBUFFER,color_target);
            glViewport(0,0,physical[0] as i32,physical[1] as i32);
            if !self.reflection.ready(plan){return false;}
        }
        let opaque_prefix=frame.water.as_ref().filter(|p|!p.rows.is_empty()).map(|p|p.desc.opaque_count)
            .or_else(||frame.thin_transmission.as_ref().filter(|p|p.main_samples()).map(|p|p.desc.main_opaque_count));
        if let Some(prefix)=opaque_prefix{
            if !self.water.prepare(physical,frame.post.is_some()){return false;}
            glBindFramebuffer(FRAMEBUFFER,color_target);glViewport(0,0,physical[0]as i32,physical[1]as i32);
            let split=prefix as usize;
            if !self.draw_pass(frame,white,pages,data_pages,pending,instances,None,environment,Some(0..split),true){return false;}
            // The prefix pass owns the far-depth sky; it is present in the immutable opaque copy.
            if !self.water.snapshot(color_target,physical){return false;}
            let result=self.draw_pass(frame,white,pages,data_pages,pending,instances,None,environment,Some(split..frame.draws.len()),false);
            WaterTarget::unbind();result
        }else{self.draw_pass(frame,white,pages,data_pages,pending,instances,None,environment,None,true)}
    }

    unsafe fn draw_pass(&self,frame:&WorldFrame<'_>,white:u32,
                        pages:&[u32;crate::frame::PAGE_SLOTS],data_pages:&[u32;crate::frame::PAGE_SLOTS],
                        pending:&PendingMeshes,instances:&mut PendingInstances,mirror:Option<&ReflectionPlan>,environment:u32,phase:Option<std::ops::Range<usize>>,draw_sky:bool)->bool {
        // Match the browser's opaque -> sky -> transparent ordering. The
        // far-depth sky fills only uncovered pixels (no depth write), so even
        // explicit non-depth-writing opaque rows keep their declared policy.
        let sky = |instances:&mut PendingInstances| {
            let Some(descriptor)=&frame.sky_cube else{return true;};
            let Some(program)=&self.sky_program else{return false;};
            let tone=mirror.map_or((if frame.post.is_some(){0.}else{1.},1.),|p|(p.key.tone_mode as f32,f32::from_bits(p.key.tone_exposure_bits)));
            if !program.draw(descriptor,mirror.is_some(),tone,environment){return false;}
            instances.record_sky();true
        };
        let mut sampling=self.samplers.bindings();
        let skin=frame.format==SKIN_MAGIC||frame.batches.is_some();
        let lighting=&frame.lighting;
        let direct=frame.tiled_lights.as_ref().map_or(lighting.points.as_slice(),|lane|lane.for_view(&lighting.points,mirror.is_some()).0);
        let table=&self.tiled[usize::from(mirror.is_some())];
        let Some(base_program)=self.programs[usize::from(skin)+2*usize::from(lighting.enabled)].as_ref() else {return false;};
        let plan=frame.reflection.as_ref();
        glActiveTexture(TEXTURE0+4);
        glBindTexture(TEXTURE_2D,if mirror.is_none()&&plan.is_some(){self.reflection.texture()}else{white});
        glActiveTexture(TEXTURE0+8);
        glBindSampler(8,0);
        glBindTexture(TEXTURE_CUBE_MAP,environment);
        glActiveTexture(TEXTURE0);
        let bind_globals = |program:&WorldProgram| {
            glUseProgram(program.program);
            if let Some(u) = &program.lighting {
                for (location, c) in [(u.fill_direction, lighting.fill_direction), (u.fill_color, lighting.fill_color),
                        (u.fog_color, lighting.fog_color)] {
                    glUniform3f(location, c[0], c[1], c[2]);
                }
                glUniform1i(u.point_count, direct.len() as i32);
                for (i,p) in direct.iter().enumerate() {
                    glUniform4f(u.point_at[i], p[0],p[1],p[2],p[3]);
                    glUniform3f(u.point_color[i], p[4],p[5],p[6]);
                }
                table.bind(white,u.tiled_grid);
                let [bias, offset, radius] = lighting.shadow_params;
                glUniform3f(u.shadow_params, bias, offset, radius / lighting.shadow_size.max(1) as f32);
                glUniformMatrix4fv(u.shadow_matrix, 1, FALSE, lighting.shadow_matrix.as_ptr());
                // SHD2 never aliases the legacy directional descriptor. The
                // mirror selects the point row from its own admitted light list.
                if let Some(plan) = &frame.advanced_shadow {
                    use crate::world_frame::advanced_shadow::AdvancedShadowKind;
                    let kind = match plan.kind { AdvancedShadowKind::Cascade=>1., AdvancedShadowKind::Point=>2. };
                    let point = if mirror.is_some() { plan.mirror_point_index } else { plan.main_point_index };
                    let inv = 1. / plan.atlas_size as f32;
                    glUniform4f(u.advanced_shadow, kind, plan.tiles.len() as f32, point.map_or(-1., |row|row as f32), inv);
                    for (i,tile) in plan.tiles.iter().enumerate() {
                        glUniformMatrix4fv(u.shadow_tile_matrices[i],1,FALSE,tile.matrix.as_ptr());
                        glUniform3f(u.shadow_tile_params[i],tile.bias,tile.normal_bias,tile.radius_pixels*inv);
                    }
                    let [x,y,z,w]=plan.cascade_splits;
                    glUniform4f(u.cascade_splits,x,y,z,w);
                    let [x,y,z,w]=plan.view_depth_plane;
                    glUniform4f(u.cascade_view_depth,x,y,z,w);
                    glUniform1f(u.cascade_blend,plan.blend);
                } else {
                    // Important on reused programs after removing the shadow or
                    // falling back to the independently retained LIT1 tile.
                    glUniform4f(u.advanced_shadow,0.,0.,-1.,0.);
                }
                glActiveTexture(TEXTURE0 + 3);
                glBindSampler(3,0);
                glBindTexture(TEXTURE_2D, self.shadow.texture);
                glActiveTexture(TEXTURE0);
            }
            program.billboard.basis(frame.billboards.as_ref().and_then(|plan|plan.basis(mirror.is_some())));
            glUniform1i(program.mirror_pass,i32::from(mirror.is_some()));
            glUniform1i(program.linear_scene,i32::from(frame.post.is_some()&&mirror.is_none()));
            let tone=mirror.map_or((0.,1.),|p|(p.key.tone_mode as f32,f32::from_bits(p.key.tone_exposure_bits)));
            glUniform2f(program.mirror_tone,tone.0,tone.1);
            if let (Some(uniforms),Some(plan))=(&program.water,&frame.water){uniforms.scene(plan);}
            glUniformMatrix4fv(program.view_projection, 1, FALSE,
                mirror.map_or(&frame.view_projection,|p|&p.view_projection).as_ptr());
            for (location, value) in [
                (program.eye, mirror.map_or(frame.eye,|p|p.eye)), (program.to_sun, frame.to_sun), (program.sun, frame.sun),
                (program.sky, frame.sky), (program.ground, frame.ground), (program.ambient, frame.ambient),
            ] { glUniform3f(location, value[0], value[1], value[2]); }
        };
        glDisable(BLEND);
        glEnable(DEPTH_TEST);
        glDepthMask(TRUE);
        glDepthFunc(LEQUAL);
        glCullFace(BACK);
        let mut last_palette = None;
        let mut last_opacity = None;
        let mut last_material_mode = None;
        let mut last_reflection = None;
        let mut last_uv = None;
        let mut last_billboard = None;
        let mut last_fog_range=None;
        let mut blending = None;
        let mut depth_write=true;
        let main_count=plan.map_or(frame.draws.len(),|p|p.main_count);
        // Avoid allocations for the main ordered range and the stored mirror index list.
        let draw_count=mirror.map_or(main_count,|p|p.mirror_draws.len());
        let range=phase.unwrap_or(0..draw_count);let range=range.start.min(draw_count)..range.end.min(draw_count);
        let first=range.start;let mut records=frame.shader_draws.iter().filter(|record|mirror.is_some()||record.draw>=first).peekable();
        let mut active_program=0;
        let mut sky_pending=frame.sky_cube.is_some()&&draw_sky;
        for at in range {
            let draw_index=mirror.map_or(at,|p|p.mirror_draws[at]);
            let draw=&frame.draws[draw_index];
            sampling.bind_all(draw.sampler_codes);
            let custom=if mirror.is_some() {
                frame.shader_draws.binary_search_by_key(&draw_index,|record|record.draw).ok().map(|index|&frame.shader_draws[index])
            }else if records.peek().is_some_and(|record|record.draw==draw_index){records.next()}
            else {None};
            if mirror.is_none()&&draw.lighting_policy&8!=0 {continue;}
            if sky_pending&&draw.transparent{
                if !sky(instances){return false;}
                sky_pending=false;active_program=0;depth_write=false;blending=None;
            }
            let hook=frame.hook_draws.binary_search_by_key(&draw_index,|h|h.draw).ok().map(|i|&frame.hook_draws[i]);
            let water=frame.water.as_ref().and_then(|p|p.row(draw_index));
            let thin=frame.thin_transmission.as_ref().and_then(|p|p.row(draw_index));
            let program=if water.is_some(){
                let Some(program)=self.water_programs[usize::from(lighting.enabled)].as_ref() else{return false;};program
            }else if thin.is_some(){
                let Some(program)=self.thin_programs[usize::from(lighting.enabled)].as_ref()else{return false;};program
            }else if let Some(h)=hook{
                let Some(p)=self.hook_programs.get((h.id-1)as usize).and_then(|p|p.color[h.variant].as_ref())else{return false;};p
            }else if draw.instance_group!=0 {
                if custom.is_some() || draw.palette.is_some() || (draw.transparent && !draw.additive && !draw.advanced_transparency) {return false;}
                let Some(prepared)=self.instance_programs[usize::from(lighting.enabled)].as_ref() else {return false;};
                prepared
            } else if let Some(record)=custom {
                let Some(prepared)=self.custom_programs.get(record.program as usize-1) else {return false;};
                prepared
            } else {base_program};
            if active_program!=program.program {
                bind_globals(program);active_program=program.program;last_palette=None;last_opacity=None;last_material_mode=None;last_reflection=None;last_uv=None;last_billboard=None;last_fog_range=None;
            }
            // Reset sparse lanes on every program change and compare the actual
            // immutable row, avoiding extra per-draw calls for legacy frames.
            let uv=frame.uv_transforms.as_ref().and_then(|plan|plan.transform(draw_index)).copied();
            if last_uv!=Some(uv){program.uv_transform.bind(uv.as_ref());last_uv=Some(uv);}
            let billboard=frame.billboards.as_ref().and_then(|plan|plan.row(draw_index)).copied();
            if last_billboard!=Some(billboard){program.billboard.bind(billboard);last_billboard=Some(billboard);}
            if let (Some(row),Some(uniforms))=(water,&program.water){uniforms.row(row);}
            if let (Some(row),Some(location))=(thin,program.thin_transmission){glUniform1f(location,row.transmission);}
            if let Some(uniforms)=water.map(|w|&w.uniforms).or_else(||hook.map(|h|&h.uniforms)).or_else(||custom.map(|r|&r.uniforms)){
                for (lane,&location) in program.custom.iter().enumerate() {
                    let v=&uniforms[4*lane..4*lane+4];
                    if location>=0 { glUniform4f(location,v[0],v[1],v[2],v[3]); }
                }
            }
            let next_blend=draw.transparent.then_some(draw.additive);
            if blending!=next_blend {
                // Preserve transparent painter order and additive destination alpha.
                // Depth write is independently selected per admitted draw.
                if let Some(additive)=next_blend{
                    glEnable(BLEND);
                    if additive { glBlendFuncSeparate(SRC_ALPHA, ONE, 0, ONE); }
                    else { glBlendFuncSeparate(SRC_ALPHA, ONE_MINUS_SRC_ALPHA, ONE, ONE_MINUS_SRC_ALPHA); }
                }else{glDisable(BLEND);}
                blending=next_blend;
            }
            if draw.depth_write!=depth_write {
                depth_write=draw.depth_write;
                glDepthMask(if depth_write {TRUE} else {FALSE});
            }
            let material_mode = (draw.alpha_cutoff.unwrap_or(-1.), draw.unlit);
            if last_material_mode != Some(material_mode) {
                glUniform2f(program.material_mode, material_mode.0, if material_mode.1 { 1. } else { 0. });
                last_material_mode = Some(material_mode);
            }
            let opacity = if draw.transparent { draw.opacity } else { -1. };
            if last_opacity != Some(opacity) {
                glUniform1f(program.blend_opacity, opacity);
                last_opacity = Some(opacity);
            }
            let receiver=if mirror.is_none(){plan.and_then(|p|p.receiver(draw_index))}else{None};
            let (strength,distortion)=receiver.map_or((0.,0.),|r|(r.strength,r.distortion));
            if last_reflection!=Some((strength,distortion)){
                glUniform2f(program.reflection,strength,distortion);
                last_reflection=Some((strength,distortion));
            }
            // The same environment is observed in the reflected and main views;
            // camera-dependent specular directions use the actual per-view eye.
            let (scale,max_mip,specular)=frame.ibl.as_ref().map_or((0.,0.,0.),|ibl|{
                let (material,flags)=ibl.materials[draw_index];
                (ibl.scene_intensity*material, if ibl.flags&2!=0{ibl.edge.ilog2()as f32}else{0.},
                    if flags&1==0{1.}else{0.})
            });
            glUniform3f(program.environment,scale,max_mip,specular);
            if let Some(u) = &program.lighting {
                glUniform1i(u.receive_shadow, i32::from(draw.lighting_policy & 2 != 0 && mirror.is_none_or(|p|p.shadows)));
                glUniform1f(u.fog_density, if draw.lighting_policy & 4 != 0 { lighting.fog_density } else { 0. });
                let range=if draw.lighting_policy&4!=0{frame.linear_fog.unwrap_or([0.,0.])}else{[0.,0.]};
                if last_fog_range!=Some(range){glUniform2f(u.fog_range,range[0],range[1]);last_fog_range=Some(range);}
            }
            // Browser World3D reverses winding only for mirrored rigid nodes. A
            // skinned draw carries its bind matrix here, not a rigid node transform.
            let m = &draw.world;
            let determinant = m[0] * (m[5]*m[10] - m[6]*m[9])
                - m[4] * (m[1]*m[10] - m[2]*m[9]) + m[8] * (m[1]*m[6] - m[2]*m[5]);
            glFrontFace(if draw.palette.is_none() && determinant < 0. { CW } else { CCW });
            if draw.double_sided { glDisable(CULL_FACE); } else { glEnable(CULL_FACE); }
            if skin {
                if let Some(index) = draw.palette {
                    if last_palette != Some(index) {
                        let matrices = &frame.palettes[index];
                        glUniformMatrix4fv(program.bones, matrices.len() as i32, FALSE, matrices.as_ptr().cast());
                        last_palette = Some(index);
                    }
                }
                glUniform1i(program.skinned, i32::from(draw.palette.is_some()));
                glUniform1i(program.use_vertex_color, i32::from(draw.vertex_colors));
                glUniform3f(program.emissive, draw.emissive[0], draw.emissive[1], draw.emissive[2]);
                glUniform2f(program.normal_scale, draw.normal_scale[0], draw.normal_scale[1]);
                for (unit, page, flag) in [(1, draw.metal_rough_page, program.has_metal_rough), (2, draw.normal_page, program.has_normal)] {
                    glActiveTexture(TEXTURE0 + unit);
                    glBindTexture(TEXTURE_2D, if page == 0 { white } else { data_pages[page] });
                    glUniform1i(flag, i32::from(page != 0));
                }
                glActiveTexture(TEXTURE0+5);glBindTexture(TEXTURE_2D,if draw.emissive_page==0{white}else{pages[draw.emissive_page]});
                glUniform1i(program.has_emissive_map,i32::from(draw.emissive_page!=0));
                glActiveTexture(TEXTURE0+6);glBindTexture(TEXTURE_2D,if draw.occlusion_page==0{white}else{data_pages[draw.occlusion_page]});
                glUniform1i(program.has_occlusion_map,i32::from(draw.occlusion_page!=0));
                glUniform1f(program.occlusion_strength,draw.occlusion_strength);
                // The shared 2D compositor and resolve both own sampler zero.
                glActiveTexture(TEXTURE0);
            }
            glUniform1i(program.has_map, i32::from(draw.page != 0));
            glBindTexture(TEXTURE_2D, if draw.page == 0 { white } else { pages[draw.page] });
            glUniformMatrix4fv(program.model, 1, FALSE, m.as_ptr());
            glUniform3f(program.albedo, draw.albedo[0], draw.albedo[1], draw.albedo[2]);
            glUniform2f(program.surface, draw.roughness, draw.metallic);
            let Some(mesh) = pending.0.get(&draw.geometry).or_else(|| self.meshes.get(&draw.geometry)) else { return false; };
            if draw.instance_group!=0 {
                let Some(group)=instances.group(draw.instance_group).copied() else {return false;};
                group.draw(mesh);
                instances.record_draw(mesh,Some(group));
            } else {
                glBindVertexArray(mesh.vao);
                glDrawElements(TRIANGLES, mesh.geometry.index_count() as i32, UNSIGNED_INT, ptr::null());
                instances.record_draw(mesh,None);
            }
        }
        if sky_pending&&!sky(instances){return false;}
        for unit in [4,5,6,7] {glActiveTexture(TEXTURE0+unit);glBindTexture(TEXTURE_2D,0);}
        glActiveTexture(TEXTURE0+8);
        glBindTexture(TEXTURE_CUBE_MAP,0);
        glActiveTexture(TEXTURE0);
        glFrontFace(CCW);
        glDisable(CULL_FACE);
        glDisable(DEPTH_TEST);
        glDepthMask(TRUE);
        glDisable(BLEND);
        // ProjectPipeline owns the submission error query after the HUD and resolve.
        true
    }
}
