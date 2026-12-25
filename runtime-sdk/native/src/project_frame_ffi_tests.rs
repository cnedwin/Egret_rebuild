// SPDX-License-Identifier: Apache-2.0
use super::*;
use crate::frame_ffi::{egret_frame2d_create, egret_frame2d_destroy, egret_frame2d_page};
use std::slice;

struct Decoder {
    handle: *mut EgretFrame2D,
    out: EgretProjectFrame2D,
}

impl Decoder {
    fn new() -> Self {
        let handle = egret_frame2d_create();
        assert_eq!(unsafe { egret_frame2d_page(handle, 1, 8, 4) }, 0);
        Self { handle, out: EgretProjectFrame2D::default() }
    }

    fn decode(&mut self, bytes: &[u8], size: [u32; 2]) -> i32 {
        unsafe { egret_frame2d_decode_project(self.handle, bytes.as_ptr(), bytes.len(), size[0], size[1], &mut self.out) }
    }

    fn commands(&self) -> &[EgretCommand2D] {
        assert!(self.out.command_count > 0 && !self.out.commands.is_null());
        unsafe { slice::from_raw_parts(self.out.commands, self.out.command_count) }
    }
}

impl Drop for Decoder {
    fn drop(&mut self) { unsafe { egret_frame2d_destroy(self.handle) } }
}

fn words(values: impl IntoIterator<Item = u32>) -> Vec<u8> {
    values.into_iter().flat_map(u32::to_le_bytes).collect()
}

fn packet(magic: &[u8; 4], records: &[Vec<u8>]) -> Vec<u8> {
    let mut bytes = words([u32::from_le_bytes(*magic), 42, 16, 8, 0x102030ff, records.len() as u32]);
    bytes.extend(records.iter().flatten());
    bytes
}

fn quad() -> Vec<u8> {
    let mut bytes = vec![1, 255, 255, 255];
    bytes.extend(words([0.75, 0., 0., 8., 0., 0., 4., 0.25, 0.25, 0.75, 0.75, 1., 2., 9., 6.].map(f32::to_bits)));
    bytes
}

fn tagged(tag: u32, record: &[u8]) -> Vec<u8> {
    let mut bytes = words([tag]);
    bytes.extend(record);
    bytes
}

fn mesh(tag: u32) -> Vec<u8> {
    let mut bytes = words([tag, 1, 0.5f32.to_bits()]);
    bytes.extend(words([0., 0., 16., 8., 0., 0., 1., 1.].map(f32::to_bits)));
    bytes.extend(words([3, 3]));
    for (index, vertex) in [[0., 0., 0., 0.], [4., 0., 1., 0.], [0., 4., 0., 1.]].into_iter().enumerate() {
        bytes.extend(words(vertex.map(f32::to_bits)));
        if tag & 32 != 0 { bytes.extend(words([index as f32 / 2., 1., 0.5, 0.75].map(f32::to_bits))); }
    }
    bytes.extend(words([0, 1, 2]));
    bytes
}

fn enter() -> Vec<u8> {
    let mut bytes = words([128, 7]);
    bytes.extend(words([1., 2., 9., 6.].map(f32::to_bits)));
    let mut matrix = [0f32; 20];
    matrix[0] = 1.;
    matrix[9] = -32.;
    bytes.extend(words(matrix.map(f32::to_bits)));
    bytes.extend(words([3., 1.5, 2.].map(f32::to_bits)));
    bytes.extend(words([0x987654, 0.25f32.to_bits(), (-1.5f32).to_bits(), 2f32.to_bits(), 7]));
    bytes
}

#[test]
fn affine_clip_metadata_is_borrowed_by_command_and_effect_not_old_abi(){
    let mut decoder=Decoder::new();
    let mut clipped=tagged(256,&quad());clipped.extend(words([1]));
    let mut isolated=enter();
    isolated[4..8].copy_from_slice(&23u32.to_le_bytes()); // matrix, blur, glow, affine
    isolated.extend(words([1]));
    let mut bytes=packet(b"EGR7",&[clipped.clone(),clipped,tagged(0,&quad()),isolated,tagged(0,&quad()),words([129])]);
    let mut table=words([1,52,1]);
    table.extend(words([1f32,-0.5,0.25,1.,-2.,4.,0.,0.,8.,6.].map(f32::to_bits)));
    bytes.splice(24..24,table);
    assert_eq!(decoder.decode(&bytes,[32,8]),0);
    assert_eq!(decoder.out.command_count,5,"only the identical affine draws coalesce");
    assert_eq!(decoder.out.effect_count,1);
    assert_eq!(egret_frame2d_project_clip_version(),1);
    unsafe{
        let mut count=55;
        let clip=egret_frame2d_get_command_clips(decoder.handle,0,&mut count);
        assert_eq!(count,1);assert_eq!((*clip).inverse,[1.,-0.5,0.25,1.,-2.,4.]);
        assert!(egret_frame2d_get_command_clips(decoder.handle,1,&mut count).is_null());assert_eq!(count,0);
        let effect=egret_frame2d_get_effect_clips(decoder.handle,0,&mut count);
        assert_eq!(effect,clip);assert_eq!(count,1);assert_eq!((*effect).rect,[0.,0.,8.,6.]);
        assert!(egret_frame2d_get_effect_clips(decoder.handle,1,&mut count).is_null());assert_eq!(count,0);
        assert_eq!(egret_frame2d_page(decoder.handle,1,8,4),0);
        assert!(egret_frame2d_get_command_clips(decoder.handle,0,&mut count).is_null());assert_eq!(count,0);
    }
    assert_eq!(decoder.decode(&bytes,[32,8]),0);
    assert_eq!(decoder.decode(&bytes[..bytes.len()-1],[32,8]),1);
    assert_eq!(decoder.out.command_count,0);
    let mut count=55;
    assert!(unsafe{egret_frame2d_get_effect_clips(decoder.handle,0,&mut count)}.is_null());
    assert_eq!(count,0);
}

#[test]
fn legacy_and_sparse_atlas_frames_publish_the_same_geometry_and_physical_clip() {
    let mut d = Decoder::new();
    assert_eq!(d.decode(&packet(b"EGR2", &[quad()]), [32, 8]), 0);
    assert_eq!(d.commands()[0].turn, -1);
    let mut bytes = packet(b"EGR3", &[quad(), quad()]);
    bytes.extend(words([1, 7, 8, 2, 3, 1]));
    assert_eq!(d.decode(&bytes, [32, 8]), 0);
    assert_eq!(d.out.logical_size, [16., 8.]);
    assert_eq!(d.out.clear_rgba, [16, 32, 48, 255]);
    assert_eq!((d.out.vertex_count, d.out.index_count, d.out.auxiliary_count), (12, 0, 0));
    assert!(d.out.lights.is_null());
    let commands = d.commands();
    assert_eq!(commands[0].turn, -1);
    let draw = &commands[1];
    assert_eq!((draw.kind, draw.first, draw.count, draw.page, draw.opacity), (0, 6, 6, 1, 0.75));
    assert_eq!((draw.turn, draw.logical_trim), (1, [7, 8, 2, 3]));
    assert_eq!(draw.region, [0.25, 0.25, 0.75, 0.75]);
    assert_eq!(draw.scissor, [2, 2, 16, 4]);
    let vertices = unsafe { slice::from_raw_parts(d.out.vertices, 12) };
    assert_eq!(vertices[6].uv, [0., 0.]);
    assert_eq!(vertices[11].position, [8., 4.]);
}

#[test]
fn indexed_draws_keep_absolute_indices_blend_sampler_and_linear_vertex_lights() {
    let mut d = Decoder::new();
    assert_eq!(d.decode(&packet(b"EGR4", &[tagged(0, &quad()), mesh(2)]), [16, 8]), 0);
    assert_eq!(d.commands()[1].kind, 1);
    assert_eq!(unsafe { slice::from_raw_parts(d.out.indices, 3) }, [6, 7, 8]);
    assert!(d.out.lights.is_null());
    assert_eq!(d.decode(&packet(b"EGR5", &[tagged(4, &quad()), mesh(2 | 8 | 16 | 32)]), [16, 8]), 0);
    let commands = d.commands();
    assert_eq!(commands[0].policy, 4);
    assert_eq!((commands[1].policy, commands[1].first, commands[1].count), (8 | 16, 0, 3));
    assert_eq!((d.out.vertex_count, d.out.index_count), (9, 3));
    let lights = unsafe { slice::from_raw_parts(d.out.lights, 9) };
    assert_eq!(lights[5], [1.; 4]);
    assert_eq!(lights[7], [0.5, 1., 0.5, 0.75]);
}

#[test]
fn nested_groups_match_painter_order_and_report_pixel_scaled_effects_and_exact_target_count() {
    let mut d = Decoder::new();
    let exit = words([129]);
    let bytes = packet(b"EGR6", &[enter(), enter(), tagged(0, &quad()), exit.clone(), exit]);
    assert_eq!(d.decode(&bytes, [160, 16]), 0);
    let order: Vec<_> = d.commands().iter().map(|cmd| (cmd.kind, cmd.first)).collect();
    assert_eq!(order, [(2, 0), (2, 1), (0, 0), (3, 1), (3, 0)]);
    assert_eq!((d.out.auxiliary_count, d.out.effect_count), (3, 2));
    let effect = unsafe { &*d.out.effects };
    assert_eq!(effect.scissor, [10, 4, 80, 8]);
    assert_eq!((effect.blur_radius, effect.spread_radius, effect.shift), ([16, 6], [15, 3], [-15, 4]));
    assert_eq!((effect.has_matrix, effect.has_glow, effect.inner, effect.knockout, effect.outline), (1, 1, 1, 1, 1));
    assert_eq!((effect.glow_rgb, effect.strength, effect.alpha, effect.matrix[9]), (0x987654, 2., 0.25, -32.));
    assert_eq!(d.decode(&bytes, [2048, 2048]), 0); // Four 16 MiB planes, root included.
    assert_eq!(d.decode(&bytes, [2049, 2048]), 1);
    assert!(d.out.effects.is_null() && d.out.commands.is_null() && d.out.vertices.is_null());
    assert_eq!(d.out.auxiliary_count, 0);
}

#[test]
fn refusal_clears_borrowed_data_and_a_later_publication_can_succeed() {
    let mut d = Decoder::new();
    let mut bytes = packet(b"EGR4", &[mesh(2)]);
    assert_eq!(d.decode(&bytes, [16, 8]), 0);
    assert_eq!(unsafe { egret_frame2d_page(d.handle, 1, 0, 0) }, 0);
    assert_eq!(d.decode(&bytes, [16, 8]), 2);
    assert!(d.out.vertices.is_null() && d.out.commands.is_null() && d.out.indices.is_null());
    assert_eq!((d.out.vertex_count, d.out.command_count, d.out.index_count), (0, 0, 0));
    assert_eq!(unsafe { egret_frame2d_page(d.handle, 1, 8, 4) }, 0);
    bytes[16] = 0;
    assert_eq!(d.decode(&bytes, [16, 8]), 1);
    bytes[16] = 255;
    assert_eq!(d.decode(&bytes, [0, 8]), 1);
    assert_eq!(d.decode(&bytes, [16, 8]), 0);
    bytes[3] = b'1';
    assert_eq!(d.decode(&bytes, [16, 8]), 1);
    assert_eq!(d.decode(&packet(b"EGR6", &[enter()]), [16, 8]), 1);
}

#[test]
fn world_overlay_preserves_transparency_and_charges_world_depth_for_effects() {
    let mut d = Decoder::new();
    let mut bytes = packet(b"EGR6", &[enter(), enter(), tagged(0, &quad()), words([129]), words([129])]);
    bytes[16] = 0;
    assert_eq!(d.decode(&bytes, [160, 16]), 1, "ordinary standalone API remains opaque only");
    let state = unsafe { &mut *d.handle };
    assert_eq!(decode_project(state, &bytes, 160, 16, true, 0, &mut d.out), 0);
    assert_eq!(d.out.clear_rgba[3], 0);
    assert_eq!(d.out.auxiliary_count, 3);
    assert_eq!(decode_project(state, &bytes, 2048, 2048, true, 0, &mut d.out), 1,
        "world depth plus effect planes exceeds 64 MiB");
    assert!(d.out.commands.is_null() && d.out.effects.is_null());
    bytes[16] = 255;
    assert_eq!(decode_project(state, &bytes, 160, 16, true, 0, &mut d.out), 1,
        "world overlay never accepts opaque clear");
}

#[test]
fn backend_lookup_matches_canonical_upload_bytes_across_alpha_rows() {
    let start = egret_frame2d_premultiplied_codes();
    assert!(!start.is_null());
    let table = unsafe { slice::from_raw_parts(start, 256 * 256) };
    for (alpha, channel, expected) in [(0,255,0), (128,255,187), (128,128,93), (255,31,31)] {
        assert_eq!(table[alpha * 256 + channel], expected);
    }
    let pixels = vec![64,127,255,1, 254,16,7,13, 31,3,99,255];
    let uploaded = crate::project_color::canonical_page(&pixels).unwrap();
    for (pixel, target) in pixels.chunks_exact(4).zip(uploaded.chunks_exact(4)) {
        for channel in 0..3 {
            assert_eq!(table[usize::from(pixel[3]) * 256 + usize::from(pixel[channel])], target[channel]);
        }
    }
    assert_eq!(start, egret_frame2d_premultiplied_codes());
}

fn mask_enter(page: u32) -> Vec<u8> {
    let mut bytes = words([128, 8]);
    bytes.extend(words([0., 0., 16., 8.].map(f32::to_bits)));
    bytes.extend(page.to_le_bytes());
    bytes.extend(words([0.5, 0., 0., 0.25, -2., -1., 0., 0., 4., 4.].map(f32::to_bits)));
    bytes
}

#[test]
fn alpha_mask_is_a_current_borrowed_descriptor_and_missing_page_refuses() {
    let mut d = Decoder::new();
    let bytes = packet(b"EGR6", &[mask_enter(1), tagged(0, &quad()), words([129])]);
    assert_eq!(d.decode(&bytes, [32, 16]), 0);
    assert_eq!(d.out.effect_count, 1);
    assert_eq!(d.out.auxiliary_count, 1, "mask alone never allocates scratch");
    let mask = unsafe { &*egret_frame2d_get_effect_mask(d.handle, 0) };
    assert_eq!(mask.page, 1);
    assert_eq!(mask.inverse, [0.5, 0., 0., 0.25, -2., -1.]);
    assert_eq!(mask.rect, [0., 0., 4., 4.]);
    assert!(unsafe { egret_frame2d_get_effect_mask(d.handle, 1) }.is_null());
    assert_eq!(unsafe { egret_frame2d_page(d.handle,1,8,4) },0);
    assert!(unsafe { egret_frame2d_get_effect_mask(d.handle,0) }.is_null(), "page identity changed");
    let missing = packet(b"EGR6", &[mask_enter(2), tagged(0, &quad()), words([129])]);
    assert_eq!(d.decode(&missing, [32, 16]), 2);
    assert!(unsafe { egret_frame2d_get_effect_mask(d.handle, 0) }.is_null());
    let mut corrupt = bytes.clone();
    for (offset,value) in [(48, 0), (52, f32::NAN.to_bits()), (52, 0), (84, (-1f32).to_bits())] {
        corrupt.copy_from_slice(&bytes);
        corrupt[offset..offset+4].copy_from_slice(&value.to_le_bytes());
        assert_eq!(d.decode(&corrupt, [32,16]), 1, "bad mask at offset {offset}");
    }
    assert_eq!(d.decode(&bytes, [32,16]), 0);
    assert_eq!(d.decode(&packet(b"EGR2", &[quad()]), [32,16]), 0);
    assert!(unsafe { egret_frame2d_get_effect_mask(d.handle, 0) }.is_null());
}

#[test]
fn composable_world_hud_validates_mask_page_before_publication_and_clears_on_refusal() {
    use crate::world_ffi::*;
    use crate::world_frame::tests::{batch_packet, composable_material_fixture};
    let mut d = Decoder::new();
    let mut packet = composable_material_fixture(38, None, 1);
    let hud_len = u32::from_le_bytes(packet[8..12].try_into().unwrap()) as usize;
    let hud_at = packet.len()-hud_len;
    packet[hud_at+28] = 10; // Keep the existing blur and add mask lane.
    let mask = mask_enter(11);
    packet.splice(hud_at+52..hud_at+52, mask[24..].iter().copied());
    packet[8..12].copy_from_slice(&((hud_len + 44) as u32).to_le_bytes());
    let batch = batch_packet(38, 0, 1, 17);
    let world = egret_world3d_create();
    let mut out = EgretDecoded3D::default();
    unsafe {
        for page in [7,8,9,10] { assert_eq!(egret_frame2d_page(d.handle,page,2,2),0); }
        let stage = || {
            let mut geometry = ptr::null();
            let mut count = 0;
            assert_eq!(egret_world3d_stage_batch(world,batch.as_ptr(),batch.len(),&mut geometry,&mut count),0);
        };
        let decode = |p: &[u8], out: &mut _| egret_world3d_decode_composable_resident(
            world,d.handle,p.as_ptr(),p.len(),320,192,out);
        stage();
        assert_eq!(decode(&packet,&mut out),2);
        assert!(egret_frame2d_get_effect_mask(d.handle,0).is_null());
        assert_eq!(egret_frame2d_page(d.handle,11,2,2),0);
        stage();
        assert_eq!(decode(&packet,&mut out),0);
        assert_eq!((*egret_frame2d_get_effect_mask(d.handle,0)).page,11);
        assert!(!egret_world3d_get_project_hud(world).is_null());
        assert_eq!(decode(&packet[..24],&mut out),1);
        assert!(egret_frame2d_get_effect_mask(d.handle,0).is_null());
        assert!(egret_world3d_get_project_hud(world).is_null());
        egret_world3d_destroy(world);
    }
}

#[test]
fn egr8_admits_screen_and_two_color_without_affine_or_effects(){
    let mut record=tagged(512|2048,&quad());
    record.extend(words([0.8f32,0.7,0.6,0.5,0.1,0.2,0.3].map(f32::to_bits)));
    let mut bytes=packet(b"EGR8",&[record]);
    bytes.splice(24..24,words([0,8]));
    let mut d=Decoder::new();
    assert_eq!(d.decode(&bytes,[16,8]),0);
    assert_eq!(d.commands()[0].policy,512);
}

#[test]
fn egr8_erasers_of_a_group_are_declared_apart_from_screen_and_two_colors(){
    assert_eq!((egret_frame2d_project_tint_version(),frame::egret_renderer_project_tint_version()),(2,2));
    let egr8=|records:&[Vec<u8>]|{
        let mut bytes=packet(b"EGR8",records);bytes.splice(24..24,words([0,8]));bytes
    };
    let hole=tagged(4096,&quad());
    let mut d=Decoder::new();
    let modes=|d:&Decoder|unsafe{egret_frame2d_project_tint_modes(d.handle)};
    assert_eq!(d.decode(&egr8(&[enter(),tagged(0,&quad()),hole.clone(),words([129])]),[16,8]),0);
    assert_eq!(d.commands().iter().map(|c|(c.kind,c.policy)).collect::<Vec<_>>(),[(2,0),(0,0),(0,4096),(3,0)]);
    assert_eq!(modes(&d),4);
    let mut tinted=tagged(512|2048,&quad());
    tinted.extend(words([0.8f32,0.7,0.6,0.5,0.1,0.2,0.3].map(f32::to_bits)));
    assert_eq!(d.decode(&egr8(&[enter(),tinted,hole.clone(),words([129])]),[16,8]),0);
    assert_eq!(modes(&d),7);
    assert_eq!(d.decode(&egr8(&[hole]),[16,8]),1,"nothing under it but the stage");
    assert_eq!((modes(&d),d.out.command_count),(0,0));
}

#[test]
fn egr8_borrowed_dark_stream_and_materials_reset_on_failure_and_coexist_with_affine(){
    let mut q=tagged(256|512|2048,&quad());q.extend(words([1]));
    q.extend(words([0.8f32,0.7,0.6,0.5,0.1,0.2,0.3].map(f32::to_bits)));
    let old=mesh(2);
    let mut dark_mesh=old[..52].to_vec();dark_mesh[..4].copy_from_slice(&(2u32|1024).to_le_bytes());
    for (index,vertex) in old[52..100].chunks_exact(16).enumerate(){
        dark_mesh.extend(vertex);
        dark_mesh.extend(words([index as f32*0.2,0.3,0.4].map(f32::to_bits)));
    }
    dark_mesh.extend(&old[100..]);
    let mut bytes=packet(b"EGR8",&[q.clone(),dark_mesh.clone(),tagged(0,&quad())]);
    let mut table=words([1,52,1]);table.extend(words([1f32,-0.5,0.25,1.,-2.,4.,0.,0.,8.,6.].map(f32::to_bits)));
    bytes.splice(24..24,table);
    let mut d=Decoder::new();assert_eq!(d.decode(&bytes,[16,8]),0);
    assert_eq!(d.out.vertex_count,15);assert_eq!(d.commands().len(),3);
    assert_eq!(d.commands()[0].policy,512);assert_eq!(d.commands()[1].policy,0);
    unsafe{
        let mut count=100;
        let dark=egret_frame2d_get_vertex_darks(d.handle,&mut count);
        assert_eq!(count,15);
        let rows=slice::from_raw_parts(dark,count);
        assert_eq!(rows[0].rgb,[0.;3]);assert_eq!(rows[6].rgb,[0.,0.3,0.4]);
        assert_eq!(rows[8].rgb,[0.4,0.3,0.4]);assert_eq!(rows[9].rgb,[0.;3]);
        let tint=egret_frame2d_get_command_tint(d.handle,0);
        assert_eq!((*tint).light,[0.8,0.7,0.6,0.5]);assert_eq!((*tint).dark,[0.1,0.2,0.3]);
        assert!(egret_frame2d_get_command_tint(d.handle,1).is_null());
        assert!(!egret_frame2d_get_command_clips(d.handle,0,&mut count).is_null());assert_eq!(count,1);
        assert_eq!(egret_frame2d_page(d.handle,1,8,4),0);
        assert!(egret_frame2d_get_vertex_darks(d.handle,&mut count).is_null());assert_eq!(count,0);
        assert!(egret_frame2d_get_command_tint(d.handle,0).is_null());
    }
    // The last malformed index is after all dark rows have been decoded.
    let mut bad_mesh=dark_mesh.clone();let end=bad_mesh.len();bad_mesh[end-4..].copy_from_slice(&3u32.to_le_bytes());
    let mut bad=packet(b"EGR8",&[bad_mesh]);bad.splice(24..24,words([0,8]));
    assert_eq!(d.decode(&bad,[16,8]),1);
    let mut count=100;assert!(unsafe{egret_frame2d_get_vertex_darks(d.handle,&mut count)}.is_null());assert_eq!(count,0);
    let mut mixed=q.clone();mixed[..4].copy_from_slice(&(256u32|512|4|2048).to_le_bytes());
    let mut bad=packet(b"EGR8",&[mixed]);bad.splice(24..24,bytes[24..76].iter().copied());assert_eq!(d.decode(&bad,[16,8]),1);
    let mut redundant=packet(b"EGR8",&[tagged(0,&quad())]);redundant.splice(24..24,words([0,8]));
    assert_eq!(d.decode(&redundant,[16,8]),1);
    let mut invalid_dark=dark_mesh.clone();invalid_dark[68..72].copy_from_slice(&f32::NAN.to_bits().to_le_bytes());
    let mut bad=packet(b"EGR8",&[invalid_dark]);bad.splice(24..24,words([0,8]));assert_eq!(d.decode(&bad,[16,8]),1);
}

#[test]
fn coded_project_requires_independent_decoder_and_charges_extra_target() {
    let mut decoder=Decoder::new();
    let plain:Vec<u8>=[0x32524745u32,41,32,24,255,0].iter().flat_map(|v|v.to_le_bytes()).collect();
    let mut coded:Vec<u8>=[0x31524243u32,41,48,24,0,0].iter().flat_map(|v|v.to_le_bytes()).collect();
    coded.extend(&plain);
    assert_eq!(decoder.decode(&plain,[4096,4096]),0);
    assert_eq!(decoder.decode(&coded,[32,24]),1);
    let status=|decoder:&mut Decoder,size:[u32;2]|unsafe{egret_frame2d_decode_coded_project(decoder.handle,coded.as_ptr(),coded.len(),size[0],size[1],&mut decoder.out)};
    assert_eq!(status(&mut decoder,[32,24]),0);
    assert_eq!(decoder.out.logical_size,[32.,24.]);
    assert_eq!(status(&mut decoder,[4096,4096]),1);
    assert_eq!(decoder.out.command_count,0);
    assert_eq!(status(&mut decoder,[32,24]),0);
}

/// A record with a shader: tagged like any other, and with twelve bytes at its end.
fn shaded(tag: u32, record: &[u8], number: u16, start: u16, textures: [u8; 4], flags: u32) -> Vec<u8> {
    let mut bytes = tagged(tag | 8192, record);
    bytes.extend(shader_use(number, start, textures, flags));
    bytes
}
fn shader_use(number: u16, start: u16, textures: [u8; 4], flags: u32) -> Vec<u8> {
    let mut bytes = [number.to_le_bytes(), start.to_le_bytes()].concat();
    bytes.extend(textures);
    bytes.extend(flags.to_le_bytes());
    bytes
}
fn shader_packet(records: &[Vec<u8>], vectors: &[[f32; 4]], programs: &[[u8; 8]]) -> Vec<u8> {
    let mut bytes = packet(b"EGR9", records);
    let table = words([0, 8]);
    bytes.splice(24..24, table);
    for vector in vectors { bytes.extend(words(vector.map(f32::to_bits))); }
    bytes.extend(programs.iter().flatten());
    bytes.extend(words([2.5f32.to_bits(), vectors.len() as u32 | (programs.len() as u32) << 16,
        (16 + 16 * vectors.len() + 8 * programs.len()) as u32, 0]));
    bytes
}

#[test]
fn draws_of_one_shader_join_whatever_their_parameters_are() {
    let mut decoder = Decoder::new();
    let program = [7, 0, 1, 0, 1, 0, 0, 0];
    let mut faint = quad();
    faint[4..8].copy_from_slice(&0.25f32.to_le_bytes());
    let records = [shaded(16, &quad(), 7, 0, [1, 0, 0, 0], 0), shaded(16, &faint, 7, 1, [1, 0, 0, 0], 0),
        tagged(16, &quad()), shaded(16, &quad(), 7, 1, [1, 0, 0, 0], 0)];
    let bytes = shader_packet(&records, &[[1.; 4], [2.; 4]], &[program]);
    assert_eq!(decoder.decode(&bytes, [32, 16]), 0);
    assert_eq!(decoder.commands().iter().map(|c| (c.kind, c.first, c.count, c.policy)).collect::<Vec<_>>(),
        [(4, 0, 12, 8192 + 16), (0, 0, 6, 16), (4, 12, 6, 8192 + 16)]);
    let frame = unsafe { *egret_frame2d_get_shader_frame(decoder.handle) };
    assert_eq!((frame.time, frame.vertex_count, frame.index_count, frame.vector_count, frame.program_count, frame.reads_screen),
        (2.5, 12, 18, 2, 1, 0));
    let vertices = unsafe { slice::from_raw_parts(frame.vertices, frame.vertex_count) };
    assert_eq!((vertices[0].uv, vertices[3].uv, vertices[0].row, vertices[4].row), ([0.; 2], [1.; 2], 0, 1));
    assert_eq!((vertices[0].light, vertices[4].light, vertices[0].region), ([1., 1., 1., 0.75], [1., 1., 1., 0.25], [0.25, 0.25, 0.75, 0.75]));
    assert_eq!(std::mem::size_of::<EgretShaderVertex2D>(), 84);
    let shader = unsafe { *egret_frame2d_get_command_shader(decoder.handle, 0) };
    assert_eq!((shader.program, shader.window, shader.textures), (0, 0, [1, 0, 0, 0]));
    assert!(unsafe { egret_frame2d_get_command_shader(decoder.handle, 1) }.is_null());
    // A frame without shaders has none of it.
    assert_eq!(decoder.decode(&packet(b"EGR4", &[tagged(0, &quad()), mesh(2)]), [32, 16]), 0);
    assert!(unsafe { egret_frame2d_get_shader_frame(decoder.handle) }.is_null());
}

#[test]
fn a_batch_ends_with_its_window_of_parameters_and_where_it_would_read_what_it_draws() {
    let mut decoder = Decoder::new();
    let at = |x: f32| {
        let mut record = quad();
        for (i, corner) in [x, 0., x + 2., 0., x, 4.].into_iter().enumerate() {
            record[8 + 4 * i..12 + 4 * i].copy_from_slice(&corner.to_le_bytes());
        }
        record
    };
    let rows = vec![[0.; 4]; 1030];
    let records = [shaded(0, &at(0.), 7, 1023, [0; 4], 0), shaded(0, &at(4.), 7, 1024, [0; 4], 0)];
    assert_eq!(decoder.decode(&shader_packet(&records, &rows, &[[7, 0, 1, 0, 0, 0, 0, 0]]), [16, 8]), 0);
    assert_eq!(decoder.commands().len(), 2);
    assert_eq!(unsafe { (*egret_frame2d_get_command_shader(decoder.handle, 1)).window }, 1024);
    // Draws that read the screen join until one of them needs another copy of it, whether they overlap or not.
    let reading = |flags: [u32; 4]| -> Vec<_> { [0., 1., 5., 9.].into_iter().zip(flags).map(|(x, flags)| shaded(0, &at(x), 7, 0, [0; 4], flags)).collect() };
    let program = [[7, 0, 1, 4, 0, 0, 0, 0]];
    assert_eq!(decoder.decode(&shader_packet(&reading([8, 0, 8, 0]), &rows, &program), [16, 8]), 0);
    assert_eq!(decoder.commands().iter().map(|c| c.count).collect::<Vec<_>>(), [12, 12]);
    assert_eq!(unsafe { (*egret_frame2d_get_shader_frame(decoder.handle)).reads_screen }, 1);
    for index in 0..2 { assert_eq!(unsafe { ((*egret_frame2d_get_command_shader(decoder.handle, index)).copies, (*egret_frame2d_get_command_shader(decoder.handle, index)).flags) }, (1, 0)); }
    // A draw of something else between them ends the batch, and what follows shares the copy all the same.
    let mut records = reading([8, 0, 0, 0]);
    records.insert(2, tagged(0, &at(12.)));
    assert_eq!(decoder.decode(&shader_packet(&records, &rows, &program), [16, 8]), 0);
    assert_eq!(decoder.commands().iter().map(|c| c.count).collect::<Vec<_>>(), [12, 6, 12]);
    assert_eq!(unsafe { (*egret_frame2d_get_command_shader(decoder.handle, 2)).copies }, 0);
    // The first of a frame has nothing to share, and a program that does not read the screen has no copy.
    assert_eq!(decoder.decode(&shader_packet(&reading([0, 0, 0, 0]), &rows, &program), [16, 8]), 1);
    assert_eq!(decoder.decode(&shader_packet(&reading([8, 0, 0, 0]), &rows, &[[7, 0, 1, 0, 0, 0, 0, 0]]), [16, 8]), 1);
}

#[test]
fn a_picture_with_a_vertex_function_is_divided_into_cells() {
    let mut decoder = Decoder::new();
    let rows = [[1., 0., 0., 1.], [0.; 4]];
    let shown = |columns, rows_of| [7, 0, 2, 9, 0, columns, rows_of, 0];
    let draw = shaded(0, &quad(), 7, 0, [0; 4], 6);
    assert_eq!(decoder.decode(&shader_packet(&[draw.clone()], &rows, &[shown(4, 2)]), [16, 8]), 0);
    let frame = unsafe { *egret_frame2d_get_shader_frame(decoder.handle) };
    assert_eq!((frame.vertex_count, frame.index_count, decoder.commands()[0].count), (15, 48, 48));
    let vertices = unsafe { slice::from_raw_parts(frame.vertices, 15) };
    assert_eq!([vertices[0].uv, vertices[1].uv, vertices[5].uv, vertices[14].uv], [[0., 0.], [0.25, 0.], [0., 0.5], [1., 1.]]);
    let program = unsafe { *frame.programs };
    assert_eq!((program.columns, program.rows), (4, 2));
    // Only a program with a vertex function has cells, and no filter has one. None is without a size, and a frame has a
    // bound on all of them.
    for wrong in [shown(0, 1), shown(1, 65), [7, 0, 2, 1, 0, 1, 0, 0], [7, 0, 2, 9, 0, 1, 1, 1], [7, 0, 2, 25, 0, 1, 1, 0]] {
        assert_eq!(decoder.decode(&shader_packet(&[draw.clone()], &rows, &[wrong]), [16, 8]), 1);
    }
    let many: Vec<_> = (0..16).map(|_| draw.clone()).collect();
    assert_eq!(decoder.decode(&shader_packet(&many[..15], &rows, &[shown(64, 64)]), [16, 8]), 0);
    assert_eq!(decoder.decode(&shader_packet(&many, &rows, &[shown(64, 64)]), [16, 8]), 1);
}

#[test]
fn filters_are_told_by_effect_and_tints_become_one_pair() {
    let mut decoder = Decoder::new();
    let filter = |bounds: [f32; 4]| [shader_use(9, 0, [0; 4], 0), words(bounds.map(f32::to_bits))].concat();
    let mut group = words([128, 32]);
    group.extend(words([0., 0., 16., 8.].map(f32::to_bits)));
    group.extend(words([2]));
    group.extend([filter([1., 2., 3., 4.]), filter([0., 0., 5., 6.])].concat());
    // A mesh with a light at each vertex and a pair of tints for all of it.
    let mut record = mesh(2 | 32);
    record.drain(..4);
    record.extend(words([0.5f32, 0.5, 0.5, 0.5, 0.25, 0.25, 0.25].map(f32::to_bits)));
    let records = [group, shaded(2 | 32 | 2048, &record, 7, 2, [0; 4], 1), words([129])];
    let programs = [[7, 0, 2, 1, 0, 0, 0, 0], [9, 0, 2, 17, 0, 0, 0, 0]];
    let bytes = shader_packet(&records, &[[1.; 4]; 4], &programs);
    assert_eq!(decoder.decode(&bytes, [16, 8]), 0);
    assert_eq!(decoder.out.auxiliary_count, 2);
    let mut count = 0;
    let filters = unsafe { slice::from_raw_parts(egret_frame2d_get_effect_shaders(decoder.handle, 0, &mut count), count) };
    assert_eq!((count, filters[0].bounds, filters[1].bounds, filters[1].program), (2, [1., 2., 3., 4.], [0., 0., 5., 6.], 1));
    let vertices = unsafe { slice::from_raw_parts((*egret_frame2d_get_shader_frame(decoder.handle)).vertices, 3) };
    // White is 0, 1 and 0.5 of the vertex between the two tints, and black the dark one.
    assert_eq!((vertices[0].light, vertices[0].dark), ([0.25, 0.5, 0.375, 0.5 * 0.75 * 0.5], [0.25; 3]));

    for (at, value) in [
        (bytes.len() - 1, 1u8), (bytes.len() - 8, 0), (bytes.len() - 12, 5), (bytes.len() - 20, 5), (bytes.len() - 32, 8),
        // The start of the row, a texture that the program has not, a flag that nobody knows, and a filter's box without a width.
        (32 + 24 + 2, 3), (32 + 24 + 4, 1), (32 + 24 + 4 + 9, 1), (32 + 24 + 4 + 12 + 11, 0x80),
    ] {
        let mut bad = bytes.clone();
        bad[at] = value;
        assert_eq!(decoder.decode(&bad, [16, 8]), 1, "byte {at}");
    }
    let mut bad = bytes.clone();
    let vectors = bytes.len() - 16 - 16 - 64;
    bad[vectors..vectors + 4].copy_from_slice(&f32::NAN.to_le_bytes());
    assert_eq!(decoder.decode(&bad, [16, 8]), 1);
    // A program that is not used, one that is not told of, and a page that is not there.
    assert_eq!(decoder.decode(&shader_packet(&[shaded(0, &quad(), 7, 0, [0; 4], 0)], &[], &[[7, 0, 0, 0, 0, 0, 0, 0], [8, 0, 0, 0, 0, 0, 0, 0]]), [16, 8]), 1);
    assert_eq!(decoder.decode(&shader_packet(&[shaded(0, &quad(), 6, 0, [0; 4], 0)], &[], &[[7, 0, 0, 0, 0, 0, 0, 0]]), [16, 8]), 1);
    assert_eq!(decoder.decode(&shader_packet(&[shaded(0, &quad(), 7, 0, [5, 0, 0, 0], 0)], &[], &[[7, 0, 0, 0, 1, 0, 0, 0]]), [16, 8]), 2);
    // And no other format may have them.
    assert_eq!(decoder.decode(&packet(b"EGR5", &[shaded(16, &quad(), 7, 0, [0; 4], 0)]), [16, 8]), 1);
    for length in 0..bytes.len() { assert_ne!(decoder.decode(&bytes[..length], [16, 8]), 0); }
}

/// Any packet is refused as a whole, or all that a host reads by it is there.
#[test]
fn a_damaged_frame_with_shaders_never_points_beside_what_it_has() {
    let mut decoder = Decoder::new();
    let filter = [shader_use(9, 0, [1, 0, 0, 0], 0), words([0., 0., 16., 8.].map(f32::to_bits))].concat();
    let mut group = words([128, 32]);
    group.extend(words([0., 0., 16., 8.].map(f32::to_bits)));
    group.extend([words([1]), filter].concat());
    let records = [group, shaded(16, &quad(), 7, 2, [1, 0, 0, 0], 8), shaded(16, &quad(), 7, 1026, [1, 0, 0, 0], 6), words([129]), tagged(16, &quad())];
    let good = shader_packet(&records, &vec![[1., 0., 0., 1.]; 1030], &[[7, 0, 2, 13, 1, 3, 2, 0], [9, 0, 2, 17, 1, 0, 0, 0]]);
    assert_eq!(decoder.decode(&good, [16, 8]), 0);
    let ends: Vec<usize> = (0..260).chain(good.len() - 60..good.len()).collect();
    let (mut seed, mut drawn, mut refused) = (0x9e37_79b9u32, 0, 0);
    let mut next = |bound: usize| {
        seed ^= seed << 13;
        seed ^= seed >> 17;
        seed ^= seed << 5;
        seed as usize % bound
    };
    for _ in 0..12_000 {
        let mut bad = good.clone();
        for _ in 0..1 + next(3) {
            let at = ends[next(ends.len())];
            bad[at] = match next(4) { 0 => 0, 1 => 255, 2 => bad[at] ^ 1 << next(8), _ => next(256) as u8 };
        }
        if decoder.decode(&bad, [16, 8]) != 0 {
            refused += 1;
            continue;
        }
        drawn += 1;
        let shared = unsafe { egret_frame2d_get_shader_frame(decoder.handle) };
        if shared.is_null() { continue; }
        let frame = unsafe { *shared };
        let indices = unsafe { slice::from_raw_parts(frame.indices, frame.index_count) };
        assert!(indices.iter().all(|index| (*index as usize) < frame.vertex_count));
        let is_there = |shader: &EgretShaderUse2D| {
            let program = unsafe { *frame.programs.add(shader.program as usize) };
            assert!((shader.program as usize) < frame.program_count && shader.window % 1024 == 0);
            assert!(shader.window as usize + (shader.row + program.stride) as usize <= frame.vector_count);
            assert!(shader.textures.iter().all(|slot| *slot < 2));
        };
        for (at, command) in decoder.commands().iter().enumerate().filter(|(_, command)| command.kind == 4) {
            assert!((command.first + command.count) as usize <= frame.index_count);
            is_there(unsafe { &*egret_frame2d_get_command_shader(decoder.handle, at) });
        }
        let mut count = 0;
        let filters = unsafe { egret_frame2d_get_effect_shaders(decoder.handle, 0, &mut count) };
        if count > 0 { unsafe { slice::from_raw_parts(filters, count) }.iter().for_each(is_there); }
    }
    assert!(drawn > 200 && refused > 2_000, "{drawn} {refused}");
}
