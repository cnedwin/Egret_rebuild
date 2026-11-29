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
    let Some(out) = out.as_mut() else { return 1; };
    *out = EgretDecoded3D::default();
    let (Some(state), Some(pages)) = (world.as_mut(), pages.as_mut()) else { return 1; };
    if packet.is_null() || !(160..=TEXTURED_LIMIT).contains(&length)
        || !(1..=MAX_DIMENSION).contains(&width) || !(1..=MAX_DIMENSION).contains(&height)
        || crate::project_target_budget::capacity_with_shadow([width,height], true, 0, &[], &[]).is_none() {
        return 1;
    }
    let bytes = slice::from_raw_parts(packet, length);
    if !matches!(&bytes[..4], b"E3D1" | b"E3D2") { return 1; }
    let Some(frame) = WorldFrame::parse(bytes) else { return 1; };
    if frame.lighting.enabled { return 1; }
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
}
