// SPDX-License-Identifier: Apache-2.0
//! Indexed World3D meshes in the project player's context. Resource
//! names belong to this EGL generation, and geometry is shared by its draws.
use crate::gl::*;
use crate::gles::link_program;
use crate::world_shader::{FragmentCatalog, has_required_locations};
use crate::world_frame::{Geometry, StagedMeshes, WorldFrame, SKIN_MAGIC, SKIN_STRIDE};
use std::{collections::BTreeMap, ptr};
#[path = "world_shadow.rs"]
mod shadow;
use shadow::ShadowMap;
#[path = "world_reflection_target.rs"]
mod reflection_target;
use reflection_target::ReflectionTarget;
use crate::world_frame::reflection::ReflectionPlan;
use crate::project_color::decode_srgb;

/// The Android portable adapter negotiates this GLES packet/material profile
/// independently of the 2D packet revision. No GL context is required.
#[no_mangle]
pub extern "C" fn egret_renderer_portable_world_version() -> u32 {
    if cfg!(target_os = "android") { 10 } else { 8 }
}

const VERTEX: &[u8] = concat!("#version 300 es\n", include_str!("world_standard.vert"), "\0").as_bytes();
const FRAGMENT: &[u8] = concat!("#version 300 es\n", include_str!("world_standard.frag"), "\0").as_bytes();

const SKIN_VERTEX: &[u8] = concat!("#version 300 es\n#define EGRET_SKIN_FRAME\n", include_str!("world_standard.vert"), "\0").as_bytes();
const SKIN_FRAGMENT: &[u8] = concat!("#version 300 es\n#define EGRET_SKIN_FRAME\n", include_str!("world_standard.frag"), "\0").as_bytes();

const LIT_FRAGMENT: &[u8] = concat!("#version 300 es\n#define EGRET_LIT_FRAME\n", include_str!("world_standard.frag"), "\0").as_bytes();
const SKIN_LIT_FRAGMENT: &[u8] = concat!("#version 300 es\n#define EGRET_LIT_FRAME\n#define EGRET_SKIN_FRAME\n", include_str!("world_standard.frag"), "\0").as_bytes();

pub(super) struct Mesh {
    vao: u32,
    vertex_buffer: u32,
    index_buffer: u32,
    stride: usize,
    required_joints: usize,
    vertices: Vec<u8>,
    indices: Vec<u8>,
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
        self.meshes.get(&id).map(|m| m.vertices.len() + m.indices.len())
    }

    pub fn mesh_joints(&self, id: u32) -> Option<usize> {
        self.meshes.get(&id).map(|m| m.required_joints)
    }

    pub fn take(&mut self) -> PendingMeshes {
        PendingMeshes(std::mem::take(self).meshes)
    }
}

impl Mesh {
    pub(super) unsafe fn upload(data: &Geometry<'_>) -> Option<Self> {
        let mut mesh = Self {
            vao: 0, vertex_buffer: 0, index_buffer: 0,
            stride: data.stride, required_joints: data.required_joints, vertices: data.vertices.to_vec(), indices: data.indices.to_vec(),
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
    mirror_pass: i32,
    reflection: i32,
    bones: i32,
    skinned: i32,
    use_vertex_color: i32,
    has_metal_rough: i32,
    has_normal: i32,
    normal_scale: i32,
    emissive: i32,
    lighting: Option<LightUniforms>,
    custom: [i32;4],
}

struct LightUniforms {
    fill_direction: i32, fill_color: i32, fog_color: i32, fog_density: i32,
    point_count: i32, point_at: [i32; 8], point_color: [i32; 8],
    shadow_matrix: i32, shadow_params: i32, receive_shadow: i32,
}

impl WorldProgram {
    unsafe fn create(skin: bool, lit: bool, custom: Option<&str>) -> Option<Self> {
        let fragment = match (skin, lit) {
            (true, true) => SKIN_LIT_FRAGMENT, (true, false) => SKIN_FRAGMENT,
            (false, true) => LIT_FRAGMENT, (false, false) => FRAGMENT,
        };
        let owned = custom.map(|hook| {
            let mut source=String::from("#version 300 es\n#define EGRET_CUSTOM_FRAGMENT\n");
            if skin { source.push_str("#define EGRET_SKIN_FRAME\n"); }
            if lit { source.push_str("#define EGRET_LIT_FRAME\n"); }
            source.push_str(&include_str!("world_standard.frag").replace("/*EGRET_FRAGMENT_HOOK*/",hook));
            source.push('\0'); source.into_bytes()
        });
        let program = link_program(if skin { SKIN_VERTEX } else { VERTEX }, owned.as_deref().unwrap_or(fragment))?;
        let loc = |s: &[u8]| glGetUniformLocation(program, s.as_ptr().cast());
        let lighting = if lit {
            let locations = |name: &str| std::array::from_fn(|i| loc(format!("{name}[{i}]\0").as_bytes()));
            let u = LightUniforms {
                fill_direction: loc(b"fillDirection\0"), fill_color: loc(b"fillColor\0"), fog_color: loc(b"fogColor\0"),
                fog_density: loc(b"fogDensity\0"), point_count: loc(b"pointCount\0"), point_at: locations("pointAt"),
                point_color: locations("pointColor"), shadow_matrix: loc(b"lightMatrix\0"), shadow_params: loc(b"shadowParams\0"),
                receive_shadow: loc(b"receiveShadow\0"),
            };
            let depth = loc(b"shadowDepth\0");
            if custom.is_none() && ([depth,u.fill_direction,u.fill_color,u.fog_color,u.fog_density,u.point_count,u.shadow_matrix,
                u.shadow_params,u.receive_shadow].contains(&-1) || u.point_at.contains(&-1) || u.point_color.contains(&-1)) {
                glDeleteProgram(program);
                return None;
            }
            glUseProgram(program);
            glUniform1i(depth, 3);
            Some(u)
        } else { None };
        let pipeline = Self { lighting,
            mirror_pass:loc(b"egretMirrorPass\0"), reflection:loc(b"egretReflection\0"),
            custom:std::array::from_fn(|i| if custom.is_some() {loc(format!("uCustom[{i}]\0").as_bytes())} else {-1}),
            program, view_projection: loc(b"viewProjection\0"), model: loc(b"model\0"), eye: loc(b"eye\0"),
            to_sun: loc(b"toSun\0"), sun: loc(b"sun\0"), sky: loc(b"sky\0"), ground: loc(b"ground\0"),
            ambient: loc(b"ambient\0"), albedo: loc(b"albedo\0"), surface: loc(b"surface\0"), has_map: loc(b"hasMap\0"), blend_opacity: loc(b"blendOpacity\0"),
            bones: loc(b"bones[0]\0"), skinned: loc(b"skinned\0"), use_vertex_color: loc(b"useVertexColor\0"),
            has_metal_rough: loc(b"hasMetalRough\0"), has_normal: loc(b"hasNormal\0"), normal_scale: loc(b"normalScale\0"), emissive: loc(b"emissive\0"),
        };
        if skin {
            let mr = loc(b"metalRoughMap\0");
            let normal = loc(b"normalMap\0");
            if custom.is_none() && [mr, normal, pipeline.bones, pipeline.skinned, pipeline.use_vertex_color,
                pipeline.has_metal_rough, pipeline.has_normal, pipeline.normal_scale, pipeline.emissive].contains(&-1) {
                glDeleteProgram(program);
                return None;
            }
            glUseProgram(program);
            glUniform1i(mr, 1);
            glUniform1i(normal, 2);
        }
        glUseProgram(program);
        let reflection_map=loc(b"egretReflectionMap\0");
        glUniform1i(reflection_map,4);
        let linked_locations = has_required_locations(
            custom.is_some(),
            [pipeline.view_projection, pipeline.model],
            &[pipeline.eye, pipeline.to_sun, pipeline.sun, pipeline.sky, pipeline.ground,
              pipeline.ambient, pipeline.albedo, pipeline.surface, pipeline.has_map, pipeline.blend_opacity,
              pipeline.mirror_pass, pipeline.reflection, reflection_map],
        );
        if glGetError() != 0 || !linked_locations {
            glDeleteProgram(program);
            return None;
        }
        Some(pipeline)
    }
}

pub(crate) struct WorldPipeline {
    programs: [Option<WorldProgram>; 4],
    shader_catalog: Option<FragmentCatalog>,
    custom_programs: Vec<WorldProgram>,
    shadow: ShadowMap,
    reflection: ReflectionTarget,
    meshes: BTreeMap<u32, Mesh>,
    pub(super) confirmed: Option<(u32, u32)>,
}

impl WorldPipeline {
    pub fn create() -> Self {
        Self { programs: Default::default(), shader_catalog:None, custom_programs:Vec::new(), shadow: Default::default(), reflection:Default::default(), meshes: BTreeMap::new(), confirmed: None }
    }

    pub unsafe fn destroy(&self) {
        for mesh in self.meshes.values() { mesh.destroy(); }
        self.shadow.destroy();
        self.reflection.destroy();
        for program in self.programs.iter().flatten().chain(self.custom_programs.iter()) {
            glDeleteProgram(program.program);
        }
    }

    pub(super) fn shader_catalog(&self) -> Option<&FragmentCatalog> { self.shader_catalog.as_ref() }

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
                    bases.push((index,WorldProgram::create(skin,lit,None)?));
                }
                staged.push(WorldProgram::create(skin,lit,Some(&entry.source))?);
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
    pub(super) unsafe fn trim_targets(&mut self, size: u32, reflection:Option<&ReflectionPlan>) {
        self.shadow.trim(size);
        self.reflection.trim(reflection);
    }

    pub(super) fn mesh_joints(&self, id: u32) -> Option<usize> {
        self.meshes.get(&id).map(|m| m.required_joints)
    }

    pub(super) fn mesh_bytes(&self, id: u32) -> Option<usize> {
        self.meshes.get(&id).map(|m| m.vertices.len() + m.indices.len())
    }

    pub(super) fn mesh_sizes(&self) -> impl Iterator<Item = (u32, usize)> + '_ {
        self.meshes.iter().map(|(&id, mesh)| (id, mesh.vertices.len() + mesh.indices.len()))
    }

    pub(super) fn resident_bytes(&self) -> usize {
        self.meshes.values().map(|m| m.vertices.len() + m.indices.len()).sum()
    }

    pub(super) unsafe fn commit(&mut self, frame: &WorldFrame<'_>, pending: &mut PendingMeshes) {
        for (id, mesh) in std::mem::take(&mut pending.0) {
            if let Some(retired) = self.meshes.insert(id, mesh) { retired.destroy(); }
        }
        self.meshes.retain(|id, mesh| {
            let live = frame.retain_undrawn || frame.live_ids.contains(id);
            if !live { mesh.destroy(); }
            live
        });
        if let Some(plan)=&frame.reflection {self.reflection.commit(plan);}
        self.confirmed = Some((frame.id, frame.format));
    }

    pub(super) unsafe fn draw(&mut self, frame: &WorldFrame<'_>, white: u32,
                              pages: &[u32; crate::frame::PAGE_SLOTS], data_pages: &[u32; crate::frame::PAGE_SLOTS],
                              pending: &mut PendingMeshes, color_target: u32, physical: [u32;2]) -> bool {
        if let Some(catalog)=&frame.shader_catalog { if !self.admit_fragments(catalog) { return false; } }
        let skin = frame.format == SKIN_MAGIC || frame.batches.is_some();
        let lighting = &frame.lighting;
        let slot = &mut self.programs[usize::from(skin) + 2 * usize::from(lighting.enabled)];
        if slot.is_none() { *slot = WorldProgram::create(skin, lighting.enabled,None); }
        if slot.is_none() {return false;}
        for g in &frame.geometry {
            if self.meshes.get(&g.id).is_some_and(|m| m.stride == g.stride && m.vertices == g.vertices && m.indices == g.indices) { continue; }
            let Some(uploaded) = Mesh::upload(g) else { return false; };
            pending.0.insert(g.id, uploaded);
        }
        if lighting.shadow_size > 0 {
            let rendered = self.shadow.render(frame, &self.meshes, pending);
            glBindFramebuffer(FRAMEBUFFER, color_target);
            glViewport(0, 0, physical[0] as i32, physical[1] as i32);
            if !rendered { return false; }
        }
        if let Some(plan)=&frame.reflection {
            if plan.update {
                let [r,g,b,a]=frame.clear;
                let clear=[decode_srgb(r) as f32,decode_srgb(g) as f32,decode_srgb(b) as f32,f32::from(a)/255.];
                if !self.reflection.begin_update(plan,clear) {return false;}
                // Never bind the target being written as a sampler, including if a previous
                // main pass left it on unit four. Mirror geometry has its own explicit order.
                if !self.draw_pass(frame,white,pages,data_pages,pending,Some(plan)) {return false;}
                self.reflection.drawn(plan);
            }
            glBindFramebuffer(FRAMEBUFFER,color_target);
            glViewport(0,0,physical[0] as i32,physical[1] as i32);
            if !self.reflection.ready(plan){return false;}
        }
        self.draw_pass(frame,white,pages,data_pages,pending,None)
    }

    unsafe fn draw_pass(&self,frame:&WorldFrame<'_>,white:u32,
                        pages:&[u32;crate::frame::PAGE_SLOTS],data_pages:&[u32;crate::frame::PAGE_SLOTS],
                        pending:&PendingMeshes,mirror:Option<&ReflectionPlan>)->bool {
        let skin=frame.format==SKIN_MAGIC||frame.batches.is_some();
        let lighting=&frame.lighting;
        let Some(base_program)=self.programs[usize::from(skin)+2*usize::from(lighting.enabled)].as_ref() else {return false;};
        let plan=frame.reflection.as_ref();
        glActiveTexture(TEXTURE0+4);
        glBindTexture(TEXTURE_2D,if mirror.is_none()&&plan.is_some(){self.reflection.texture()}else{white});
        glActiveTexture(TEXTURE0);
        let bind_globals = |program:&WorldProgram| {
            glUseProgram(program.program);
            if let Some(u) = &program.lighting {
                for (location, c) in [(u.fill_direction, lighting.fill_direction), (u.fill_color, lighting.fill_color),
                        (u.fog_color, lighting.fog_color)] {
                    glUniform3f(location, c[0], c[1], c[2]);
                }
                glUniform1i(u.point_count, lighting.points.len() as i32);
                for (i,p) in lighting.points.iter().enumerate() {
                    glUniform4f(u.point_at[i], p[0],p[1],p[2],p[3]);
                    glUniform3f(u.point_color[i], p[4],p[5],p[6]);
                }
                let [bias, offset, radius] = lighting.shadow_params;
                glUniform3f(u.shadow_params, bias, offset, radius / lighting.shadow_size.max(1) as f32);
                glUniformMatrix4fv(u.shadow_matrix, 1, FALSE, lighting.shadow_matrix.as_ptr());
                glActiveTexture(TEXTURE0 + 3);
                glBindTexture(TEXTURE_2D, self.shadow.texture);
                glActiveTexture(TEXTURE0);
            }
            glUniform1i(program.mirror_pass,i32::from(mirror.is_some()));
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
        let mut last_reflection = None;
        let mut blending = false;
        let main_count=plan.map_or(frame.draws.len(),|p|p.main_count);
        // Avoid allocations for the main ordered range and the stored mirror index list.
        let draw_count=mirror.map_or(main_count,|p|p.mirror_draws.len());
        let mut records=frame.shader_draws.iter().peekable();
        let mut active_program=0;
        for at in 0..draw_count {
            let draw_index=mirror.map_or(at,|p|p.mirror_draws[at]);
            let draw=&frame.draws[draw_index];
            let custom=if mirror.is_some() {
                frame.shader_draws.binary_search_by_key(&draw_index,|record|record.draw).ok().map(|index|&frame.shader_draws[index])
            }else if records.peek().is_some_and(|record|record.draw==draw_index){records.next()}
            else {None};
            if mirror.is_none()&&draw.lighting_policy&8!=0 {continue;}
            let program=if let Some(record)=custom {
                let Some(prepared)=self.custom_programs.get(record.program as usize-1) else {return false;};
                prepared
            } else {base_program};
            if active_program!=program.program {
                bind_globals(program);active_program=program.program;last_palette=None;last_opacity=None;last_reflection=None;
            }
            if let Some(record)=custom {
                for (lane,&location) in program.custom.iter().enumerate() {
                    let v=&record.uniforms[4*lane..4*lane+4];
                    if location>=0 { glUniform4f(location,v[0],v[1],v[2],v[3]); }
                }
            }
            if draw.transparent && !blending {
                // All opaque draws have already filled the depth buffer.
                // Transparent draws keep that depth test, but never write to it.
                glEnable(BLEND);
                glBlendFuncSeparate(SRC_ALPHA, ONE_MINUS_SRC_ALPHA, ONE, ONE_MINUS_SRC_ALPHA);
                glDepthMask(FALSE);
                blending = true;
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
            if let Some(u) = &program.lighting {
                glUniform1i(u.receive_shadow, i32::from(draw.lighting_policy & 2 != 0 && mirror.is_none_or(|p|p.shadows)));
                glUniform1f(u.fog_density, if draw.lighting_policy & 4 != 0 { lighting.fog_density } else { 0. });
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
                // The shared 2D compositor and resolve both own sampler zero.
                glActiveTexture(TEXTURE0);
            }
            glUniform1i(program.has_map, i32::from(draw.page != 0));
            glBindTexture(TEXTURE_2D, if draw.page == 0 { white } else { pages[draw.page] });
            glUniformMatrix4fv(program.model, 1, FALSE, m.as_ptr());
            glUniform3f(program.albedo, draw.albedo[0], draw.albedo[1], draw.albedo[2]);
            glUniform2f(program.surface, draw.roughness, draw.metallic);
            let Some(mesh) = pending.0.get(&draw.geometry).or_else(|| self.meshes.get(&draw.geometry)) else { return false; };
            glBindVertexArray(mesh.vao);
            glDrawElements(TRIANGLES, (mesh.indices.len() / 4) as i32, UNSIGNED_INT, ptr::null());
        }
        glActiveTexture(TEXTURE0+4);
        glBindTexture(TEXTURE_2D,0);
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
