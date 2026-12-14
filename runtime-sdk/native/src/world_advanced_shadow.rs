// SPDX-License-Identifier: Apache-2.0
//! Bounded SHD2 atlas descriptor; no backend resources or scene ownership.
use alloc::vec::Vec;
#[cfg(all(target_os = "ios", panic = "abort", not(test)))]
use crate::ios_runtime::Float64;

const MAGIC: u32 = u32::from_le_bytes(*b"SHD2");
const HEADER: usize = 80;
const TILE: usize = 80;
const DRAW: usize = 4;
const MAX_DRAWS: usize = 4096;
const NONE: u32 = u32::MAX;
const POINT_LIMIT: usize = 8;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum AdvancedShadowKind {
    Cascade,
    Point,
}

#[derive(Clone, Debug, PartialEq)]
pub(crate) struct AdvancedShadowTile {
    /// Light view-projection in GL clip space. Backend texture origins differ.
    pub matrix: [f32; 16],
    pub bias: f32,
    pub normal_bias: f32,
    /// Filter radius in full atlas texels, not tile-relative UV units.
    pub radius_pixels: f32,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct AdvancedShadowDraw {
    /// Low four bits address the canonical slot-sorted atlas tiles.
    pub caster_mask: u8,
    pub receives: bool,
    pub shadow_only: bool,
}

impl AdvancedShadowDraw {
    pub(crate) fn casts_in(&self, tile: usize) -> bool {
        tile < 4 && (self.caster_mask & (1 << tile)) != 0
    }

    /// Preserve the existing draw policy consumed by the native renderers;
    /// SHD2 is the sole owner of its shadow flags, LIT1 supplies fog only.
    pub(crate) fn lighting_policy(&self, fog: bool) -> u8 {
        u8::from(self.caster_mask != 0)
            | (u8::from(self.receives) << 1)
            | (u8::from(fog) << 2)
            | (u8::from(self.shadow_only) << 3)
    }
}

#[derive(Clone, Debug, PartialEq)]
pub(crate) struct AdvancedShadowPlan {
    pub kind: AdvancedShadowKind,
    pub atlas_size: u32,
    pub tiles: Vec<AdvancedShadowTile>,
    pub draws: Vec<AdvancedShadowDraw>,
    pub main_point_index: Option<usize>,
    pub mirror_point_index: Option<usize>,
    pub camera_near: f32,
    pub cascade_splits: [f32; 4],
    /// Main camera view depth is dot(plane.xyz, world.xyz) + plane.w.
    pub view_depth_plane: [f32; 4],
    pub blend: f32,
}

fn word(bytes: &[u8], offset: usize) -> Option<u32> {
    Some(u32::from_le_bytes(bytes.get(offset..offset + 4)?.try_into().ok()?))
}

fn floats<const N: usize>(bytes: &[u8], offset: usize) -> Option<[f32; N]> {
    let mut result = [0.; N];
    for (index, slot) in result.iter_mut().enumerate() {
        *slot = f32::from_bits(word(bytes, offset + index * 4)?);
        if !slot.is_finite() {
            return None;
        }
    }
    Some(result)
}

fn direct_index(word: u32) -> Option<usize> {
    (word < POINT_LIMIT as u32).then_some(word as usize)
}

impl AdvancedShadowPlan {
    /// Admit only exact immutable descriptors. The caller must subsequently
    /// check draw types, LIT1 ownership, REF1 ranges and actual direct light rows.
    pub(crate) fn parse(bytes: &[u8], draw_count: usize) -> Option<Self> {
        if bytes.len() < HEADER || draw_count == 0 || draw_count > MAX_DRAWS
            || word(bytes, 0)? != MAGIC || word(bytes, 4)? as usize != bytes.len()
            || word(bytes, 28)? != 0 || word(bytes, 32)? as usize != draw_count
            || word(bytes, 76)? != 0
        {
            return None;
        }
        let atlas_size = word(bytes, 8)?;
        let tile_count = word(bytes, 12)? as usize;
        if !(128..=2048).contains(&atlas_size) || !atlas_size.is_power_of_two()
            || !(2..=4).contains(&tile_count)
        {
            return None;
        }
        let row_start = HEADER + TILE * tile_count;
        if bytes.len() != row_start + DRAW * draw_count {
            return None;
        }

        let [camera_near] = floats(bytes, 36)?;
        let cascade_splits: [f32; 4] = floats(bytes, 40)?;
        let view_depth_plane: [f32; 4] = floats(bytes, 56)?;
        let [blend] = floats(bytes, 72)?;
        let (kind, main_point_index, mirror_point_index) = match word(bytes, 16)? {
            1 => {
                if word(bytes, 20)? != NONE || word(bytes, 24)? != NONE
                    || camera_near <= 0. || blend <= 0. || blend >= 1.
                    || bytes[40 + 4 * tile_count..56].iter().any(|&byte| byte != 0)
                {
                    return None;
                }
                let mut previous = camera_near;
                for &split in &cascade_splits[..tile_count] {
                    if split <= previous {
                        return None;
                    }
                    previous = split;
                }
                // Evaluate the length in f64, matching the JS check of f32
                // wire values, without silently renormalizing camera depth.
                let length = view_depth_plane[..3].iter().map(|&value| {
                    let component = f64::from(value);
                    component * component
                }).sum::<f64>().sqrt();
                if (length - 1.).abs() > 1e-4 {
                    return None;
                }
                (AdvancedShadowKind::Cascade, None, None)
            }
            2 => {
                if tile_count != 4 || bytes[36..76].iter().any(|&byte| byte != 0) {
                    return None;
                }
                let main = direct_index(word(bytes, 20)?)?;
                let mirror = match word(bytes, 24)? {
                    NONE => None,
                    value => Some(direct_index(value)?),
                };
                (AdvancedShadowKind::Point, Some(main), mirror)
            }
            _ => return None,
        };

        let mut tiles = Vec::with_capacity(tile_count);
        for index in 0..tile_count {
            let offset = HEADER + index * TILE;
            let matrix = floats(bytes, offset)?;
            let [bias, normal_bias, radius_pixels] = floats(bytes, offset + 64)?;
            if normal_bias < 0. || radius_pixels < 0. || radius_pixels > atlas_size as f32 / 4.
                || word(bytes, offset + 76)? != 0
            {
                return None;
            }
            tiles.push(AdvancedShadowTile { matrix, bias, normal_bias, radius_pixels });
        }
        let tile_mask = (1u32 << tile_count) - 1;
        let mut draws = Vec::with_capacity(draw_count);
        let mut has_caster = false;
        for index in 0..draw_count {
            let raw = word(bytes, row_start + index * DRAW)?;
            let caster_mask = raw & 15;
            let receives = raw & 16 != 0;
            let shadow_only = raw & 32 != 0;
            if raw & !63 != 0 || caster_mask & !tile_mask != 0
                || (shadow_only && (caster_mask == 0 || receives))
            {
                return None;
            }
            has_caster |= caster_mask != 0;
            draws.push(AdvancedShadowDraw {
                caster_mask: caster_mask as u8, receives, shadow_only,
            });
        }
        if !has_caster {
            return None;
        }
        Some(Self { kind, atlas_size, tiles, draws, main_point_index, mirror_point_index,
            camera_near, cascade_splits, view_depth_plane, blend })
    }

    /// The whole 2x2 depth atlas is one allocation. Account for its full
    /// square exactly once in the shared target budget.
    pub(crate) fn atlas_bytes(&self) -> usize {
        let edge = self.atlas_size as usize;
        edge * edge * 4
    }

    /// Mirror point indices are independent of camera ranking. Without a
    /// separate TIL1 direct mirror list the actual main rows are reused.
    pub(crate) fn matches_point_lists(&self, main: &[[f32; 7]], mirror: Option<&[[f32; 7]]>,
        mirror_shadows: bool) -> bool
    {
        if main.len() > POINT_LIMIT || mirror.is_some_and(|rows| rows.len() > POINT_LIMIT) {
            return false;
        }
        match self.kind {
            AdvancedShadowKind::Cascade => !mirror_shadows,
            AdvancedShadowKind::Point => {
                let Some(main_row) = self.main_point_index.and_then(|index| main.get(index)) else {
                    return false;
                };
                if !mirror_shadows {
                    return self.mirror_point_index.is_none();
                }
                self.mirror_point_index.and_then(|index| mirror.unwrap_or(main).get(index)) == Some(main_row)
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn put_word(bytes: &mut [u8], at: usize, word: u32) {
        bytes[at..at + 4].copy_from_slice(&word.to_le_bytes());
    }
    fn put_float(bytes: &mut [u8], at: usize, value: f32) {
        put_word(bytes, at, value.to_bits());
    }

    fn fixture(kind: u32, tile_count: usize, rows: &[u32]) -> Vec<u8> {
        let mut bytes = vec![0u8; 80 + tile_count * 80 + rows.len() * 4];
        let length = bytes.len() as u32;
        for (index, word) in [
            u32::from_le_bytes(*b"SHD2"), length, 1024, tile_count as u32,
            kind, if kind == 1 { u32::MAX } else { 2 }, u32::MAX, 0, rows.len() as u32
        ].into_iter().enumerate() {
            put_word(&mut bytes, 4 * index, word);
        }
        if kind == 1 {
            put_float(&mut bytes, 36, 0.5);
            for index in 0..tile_count {
                put_float(&mut bytes, 40 + 4 * index, ((index + 1) * 10) as f32);
            }
            put_float(&mut bytes, 56 + 8, -1.);
            put_float(&mut bytes, 56 + 12, 4.);
            put_float(&mut bytes, 72, 0.1);
        }
        for index in 0..tile_count {
            let base = 80 + index * 80;
            for diag in [0, 5, 10, 15] {
                put_float(&mut bytes, base + 4 * diag, 1.);
            }
            put_float(&mut bytes, base + 48, index as f32 * 0.25);
            put_float(&mut bytes, base + 64, 0.001);
            put_float(&mut bytes, base + 68, 0.02 * ((index + 1) as f32));
            put_float(&mut bytes, base + 72, 2.);
        }
        for (index, row) in rows.iter().enumerate() {
            put_word(&mut bytes, 80 + tile_count * 80 + index * 4, *row);
        }
        bytes
    }

    #[test]
    fn parses_two_and_four_cascades_with_exact_slots_and_draw_ownership() {
        for count in [2, 4] {
            let mask = 1 << (count - 1);
            let bytes = fixture(1, count, &[1 | 16, mask | 32, 16, 0]);
            let plan = AdvancedShadowPlan::parse(&bytes, 4).unwrap();
            assert_eq!(plan.kind, AdvancedShadowKind::Cascade);
            assert_eq!(plan.atlas_size, 1024);
            assert_eq!(plan.atlas_bytes(), 4 * 1024 * 1024);
            assert_eq!(plan.main_point_index, None);
            assert_eq!(plan.mirror_point_index, None);
            assert_eq!(plan.camera_near, 0.5);
            assert_eq!(plan.cascade_splits[..count], (1..=count).map(|i| (i * 10) as f32).collect::<Vec<_>>());
            assert!(plan.cascade_splits[count..].iter().all(|&split| split == 0.));
            assert_eq!(plan.view_depth_plane, [0., 0., -1., 4.]);
            assert_eq!(plan.blend, 0.1);
            let tile = &plan.tiles[count - 1];
            assert_eq!(tile.matrix[12], (count as f32 - 1.) * 0.25);
            assert_eq!(tile.bias, 0.001);
            assert_eq!(tile.normal_bias, 0.02 * count as f32);
            assert_eq!(tile.radius_pixels, 2.);
            let first = plan.draws[0];
            assert!(first.casts_in(0));
            assert!(!first.casts_in(1));
            assert!(!first.casts_in(8));
            assert_eq!(first.lighting_policy(true), 7);
            let hidden = plan.draws[1];
            assert!(hidden.casts_in(count - 1));
            assert!(hidden.shadow_only);
            assert!(!hidden.receives);
            assert_eq!(hidden.lighting_policy(false), 9);
            assert_eq!(plan.draws[2].lighting_policy(true), 6);
            assert_eq!(plan.draws[3].lighting_policy(false), 0);
            assert!(plan.matches_point_lists(&[], None, false));
            assert!(!plan.matches_point_lists(&[], None, true));
        }
    }

    #[test]
    fn validates_point_identity_against_actual_direct_light_rows_and_mirror_policy() {
        let mut bytes = fixture(2, 4, &[15, 16]);
        let plain = AdvancedShadowPlan::parse(&bytes, 2).unwrap();
        assert_eq!(plain.kind, AdvancedShadowKind::Point);
        assert_eq!(plain.main_point_index, Some(2));
        assert_eq!(plain.mirror_point_index, None);
        assert_eq!(plain.camera_near, 0.);
        assert_eq!(plain.cascade_splits, [0.; 4]);
        let point = [4., 2., 3., 12., 1., 0.5, 0.];
        let other = [0., 8., 1., 0., 1., 1., 1.];
        let main = [other, other, point];
        assert!(plain.matches_point_lists(&main, None, false));
        assert!(!plain.matches_point_lists(&main[..2], None, false));
        assert!(!plain.matches_point_lists(&main, None, true));
        put_word(&mut bytes, 24, 0);
        let mirrored = AdvancedShadowPlan::parse(&bytes, 2).unwrap();
        assert_eq!(mirrored.mirror_point_index, Some(0));
        assert!(mirrored.matches_point_lists(&main, Some(&[point, other]), true));
        assert!(!mirrored.matches_point_lists(&main, Some(&[]), true));
        assert!(!mirrored.matches_point_lists(&main, Some(&[other, point]), true));
        assert!(!mirrored.matches_point_lists(&main, None, true));
        assert!(!mirrored.matches_point_lists(&main, Some(&[point]), false));
        put_word(&mut bytes, 24, 2);
        assert!(AdvancedShadowPlan::parse(&bytes, 2).unwrap().matches_point_lists(&main, None, true));
    }

    #[test]
    fn refuses_every_truncated_prefix_and_noncanonical_descriptor() {
        let bytes = fixture(1, 2, &[1, 2 | 32, 16]);
        for length in 0..bytes.len() {
            assert!(AdvancedShadowPlan::parse(&bytes[..length], 3).is_none(), "accepted length {length}");
        }
        assert!(AdvancedShadowPlan::parse(&bytes, 0).is_none());
        assert!(AdvancedShadowPlan::parse(&bytes, 4).is_none());
        assert!(AdvancedShadowPlan::parse(&bytes, 4097).is_none());
        let mut trailing = bytes.clone(); trailing.push(0);
        assert!(AdvancedShadowPlan::parse(&trailing, 3).is_none());
        let row = 80 + 160;
        for (offset, bad) in [
            (0, 0), (4, 100), (8, 32), (8, 123), (8, 4096), (12, 1), (12, 5),
            (16, 0), (16, 3), (20, 0), (24, 0), (28, 1), (32, 4097),
            (36, f32::NAN.to_bits()), (36, 0), (40, 0), (44, 10f32.to_bits()),
            (48, (-0f32).to_bits()), (52, 1f32.to_bits()),
            (56, 1f32.to_bits()), (64, 0), (68, f32::INFINITY.to_bits()),
            (72, 1f32.to_bits()), (72, 0), (76, 1),
            (80, f32::NAN.to_bits()), (80 + 64, f32::INFINITY.to_bits()),
            (80 + 68, (-1f32).to_bits()), (80 + 72, 257f32.to_bits()),
            (80 + 72, (-1f32).to_bits()), (80 + 76, 1),
            (row, 4), (row, u32::MAX), (row, 64), (row, 32), (row, 49)
        ] {
            let mut changed = bytes.clone();
            put_word(&mut changed, offset, bad);
            assert!(AdvancedShadowPlan::parse(&changed, 3).is_none(), "accepted offset {offset} word {bad}");
        }
        let no_cast = fixture(1, 2, &[16, 0]);
        assert!(AdvancedShadowPlan::parse(&no_cast, 2).is_none());
        let point = fixture(2, 4, &[1]);
        for (offset, bad) in [(12, 3), (20, u32::MAX), (20, 8), (24, 8),
            (36, (-0f32).to_bits()), (40, 1f32.to_bits()), (68, 0.1f32.to_bits()), (72, 1)] {
            let mut changed = point.clone();
            put_word(&mut changed, offset, bad);
            assert!(AdvancedShadowPlan::parse(&changed, 1).is_none(), "accepted point offset {offset}");
        }
    }

    #[test]
    fn bounds_draw_rows_and_atlas_payload_without_wrapping_counts() {
        let rows = vec![15; 4096];
        let bytes = fixture(2, 4, &rows);
        let plan = AdvancedShadowPlan::parse(&bytes, 4096).unwrap();
        assert_eq!(plan.draws.len(), 4096);
        let over = fixture(2, 4, &vec![15; 4097]);
        assert!(AdvancedShadowPlan::parse(&over, 4097).is_none());
        let mut high = bytes;
        put_word(&mut high, 8, 2048);
        let max = AdvancedShadowPlan::parse(&high, 4096).unwrap();
        assert_eq!(max.atlas_bytes(), 16 * 1024 * 1024);
    }
}
