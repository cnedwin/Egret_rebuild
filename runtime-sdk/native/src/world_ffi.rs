// SPDX-License-Identifier: Apache-2.0
//! Descriptor views of the Android World3D wire format for non-GLES hosts.
use crate::frame::MAX_DIMENSION;
use crate::frame_ffi::{decode_quads, EgretDecoded2D, EgretFrame2D};
use crate::world_frame::{WorldFrame, TEXTURED_LIMIT};
use std::slice;

#[derive(Default)]
pub struct EgretWorld3D {
    geometries: Vec<EgretGeometry3D>,
    draws: Vec<EgretDraw3D>,
    draw_palettes: Vec<Option<usize>>,
    palettes: Vec<Vec<[f32; 16]>>,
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
pub extern "C" fn egret_world3d_create() -> *mut EgretWorld3D {
    Box::into_raw(Box::default())
}

#[no_mangle]
pub unsafe extern "C" fn egret_world3d_destroy(world: *mut EgretWorld3D) {
    if !world.is_null() {
        drop(Box::from_raw(world));
    }
}

#[no_mangle]
pub unsafe extern "C" fn egret_world3d_decode(
    world: *mut EgretWorld3D, pages: *mut EgretFrame2D, packet: *const u8, length: usize,
    width: u32, height: u32, out: *mut EgretDecoded3D,
) -> i32 {
    decode(world, pages, packet, length, width, height, out, false)
}

#[no_mangle]
pub unsafe extern "C" fn egret_world3d_decode_portable(
    world: *mut EgretWorld3D, pages: *mut EgretFrame2D, packet: *const u8, length: usize,
    width: u32, height: u32, out: *mut EgretDecoded3D,
) -> i32 {
    decode(world, pages, packet, length, width, height, out, true)
}

#[no_mangle]
pub unsafe extern "C" fn egret_world3d_get_palette(
    world: *const EgretWorld3D, draw_index: usize, count: *mut usize,
) -> *const f32 {
    let Some(count) = count.as_mut() else { return std::ptr::null(); };
    *count = 0;
    let Some(state) = world.as_ref() else { return std::ptr::null(); };
    let Some(Some(index)) = state.draw_palettes.get(draw_index) else { return std::ptr::null(); };
    let palette = &state.palettes[*index];
    *count = palette.len();
    palette.as_ptr().cast()
}

unsafe fn decode(
    world: *mut EgretWorld3D, pages: *mut EgretFrame2D, packet: *const u8, length: usize,
    width: u32, height: u32, out: *mut EgretDecoded3D, allow_skin: bool,
) -> i32 {
    // Each call ends the lifetime of the preceding palette, including rejected frames.
    let mut state = world.as_mut();
    if let Some(state) = state.as_deref_mut() {
        state.draw_palettes.clear();
        state.palettes.clear();
    }
    let Some(out) = out.as_mut() else { return 1; };
    *out = EgretDecoded3D::default();
    let (Some(state), Some(pages)) = (state, pages.as_mut()) else { return 1; };
    if packet.is_null() || !(160..=TEXTURED_LIMIT).contains(&length)
        || !(1..=MAX_DIMENSION).contains(&width) || !(1..=MAX_DIMENSION).contains(&height)
        || crate::project_target_budget::capacity_with_shadow([width,height], true, 0, &[], &[]).is_none() {
        return 1;
    }
    let bytes = slice::from_raw_parts(packet, length);
    if !(matches!(&bytes[..4], b"E3D1" | b"E3D2") || (allow_skin && &bytes[..4] == b"E3D5")) { return 1; }
    let Some(frame) = WorldFrame::parse(bytes) else { return 1; };
    if !frame.supports_portable() { return 1; }
    if frame.draws.iter().any(|draw| !pages.has_page(draw.page)) { return 2; }
    let mut hud = EgretDecoded2D::default();
    let status = decode_quads(pages, frame.overlay, width, height, 0, &mut hud);
    if status != 0 { return status; }

    // Vertex/index spans borrow the caller's packet, so large meshes are not
    // copied through a second staging buffer on the way to Metal.
    state.geometries.clear();
    state.geometries.extend(frame.geometry.iter().map(|g| EgretGeometry3D {
        id: g.id, stride: g.stride as u32,
        vertices: g.vertices.as_ptr(), indices: g.indices.as_ptr(),
        vertex_bytes: g.vertices.len(), index_bytes: g.indices.len(),
    }));
    state.draws.clear();
    state.draws.extend(frame.draws.iter().map(|d| EgretDraw3D {
        geometry: d.geometry, page: d.page as u32, double_sided: u32::from(d.double_sided),
        world: d.world, albedo: d.albedo, roughness: d.roughness, metallic: d.metallic,
    }));
    if !frame.palettes.is_empty() {
        state.draw_palettes.extend(frame.draws.iter().map(|draw| draw.palette));
        state.palettes = frame.palettes;
    }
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
