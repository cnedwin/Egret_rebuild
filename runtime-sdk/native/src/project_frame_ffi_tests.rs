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
