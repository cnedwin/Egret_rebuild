// SPDX-License-Identifier: Apache-2.0
//! Shared bounded scene-linear post configuration (PST1) and target accounting.
#[derive(Clone, Copy, Debug, PartialEq)]
#[repr(C)]
pub struct WorldPost {
    pub flags: u32,
    pub levels: u32,
    pub exposure: f32,
    pub threshold: f32,
    pub knee: f32,
    pub intensity: f32,
    pub vignette: f32,
    pub brightness: f32,
    pub contrast: f32,
    pub saturation: f32,
}
impl WorldPost {
    pub fn parse(bytes: &[u8]) -> Option<Self> {
        if bytes.len() != 48 || bytes.get(..4)? != b"PST1" {
            return None;
        }
        let word = |at: usize| {
            bytes
                .get(at..at + 4)
                .and_then(|s| s.try_into().ok())
                .map_or(0, u32::from_le_bytes)
        };
        let flags = word(4);
        let levels = word(8);
        if flags & !3 != 0
            || word(12) != 0
            || (flags & 1 != 0 && !(1..=6).contains(&levels))
            || (flags & 1 == 0 && levels != 0)
        {
            return None;
        }
        let mut values = [0.; 8];
        for (i, value) in values.iter_mut().enumerate() {
            *value = f32::from_bits(word(16 + 4 * i));
        }
        let bounds = [
            (0.25, 4.),
            (0., 16.),
            (0., 1.),
            (0., 4.),
            (0., 1.),
            (0., 4.),
            (0., 2.),
            (0., 2.),
        ];
        if values
            .iter()
            .zip(bounds)
            .any(|(v, (lo, hi))| !v.is_finite() || *v < lo || *v > hi)
        {
            return None;
        }
        if flags & 1 == 0 && values[1..4] != [0., 0., 0.] {
            return None;
        }
        Some(Self {
            flags,
            levels,
            exposure: values[0],
            threshold: values[1],
            knee: values[2],
            intensity: values[3],
            vignette: values[4],
            brightness: values[5],
            contrast: values[6],
            saturation: values[7],
        })
    }
    pub fn effective_levels(&self, physical: [u32; 2]) -> u32 {
        if self.intensity <= 0. {
            return 0;
        }
        let [mut w, mut h] = physical;
        let mut count = 0;
        while count < self.levels && w >= 4 && h >= 4 {
            w /= 2;
            h /= 2;
            count += 1;
        }
        count
    }
    /// Additional bytes beyond the final sRGB color target. Charge the linear
    /// RGBA16F scene, depth32 and the exact downsample pyramid before allocation.
    pub fn target_bytes(&self, physical: [u32; 2]) -> Option<u64> {
        let [mut w, mut h] = physical;
        if w == 0 || h == 0 {
            return None;
        }
        let mut bytes = u64::from(w).checked_mul(u64::from(h))?.checked_mul(12)?;
        if self.flags & 2 != 0 {
            bytes = bytes.checked_add(u64::from(w).checked_mul(u64::from(h))?.checked_mul(4)?)?;
        }
        for _ in 0..self.effective_levels(physical) {
            w = (w / 2).max(1);
            h = (h / 2).max(1);
            bytes = bytes.checked_add(u64::from(w).checked_mul(u64::from(h))?.checked_mul(8)?)?;
        }
        Some(bytes)
    }
}
/// RSL1 binds an explicit reduced-resolution 3D scene to one measured physical HUD surface.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct WorldSceneScale {
    pub size: [u32; 2],
    pub physical: [u32; 2],
}
impl WorldSceneScale {
    pub fn parse(bytes: &[u8]) -> Option<Self> {
        if bytes.len()!=24 || bytes.get(..4)?!=b"RSL1" {return None;}
        let word=|at:usize|bytes.get(at..at+4).and_then(|s|s.try_into().ok()).map_or(0,u32::from_le_bytes);
        let [w,h,pw,ph]=[word(4),word(8),word(12),word(16)];
        let aspect=(i64::from(w)*i64::from(ph)-i64::from(h)*i64::from(pw)).abs();
        if word(20)!=0 || [w,h,pw,ph].iter().any(|d| !(1..=4096).contains(d)) ||
            w>pw || h>ph || aspect>i64::from(pw)+i64::from(ph) {return None;}
        Some(Self{size:[w,h],physical:[pw,ph]})
    }
    pub fn target(&self, physical:[u32;2])->Option<[u32;2]> {
        (self.physical==physical).then_some(self.size)
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn scene_scale_is_bounded_and_bound_to_actual_surface() {
        let mut bytes=Vec::from(*b"RSL1");
        for value in [720u32,480,1440,960,0]{bytes.extend(value.to_le_bytes());}
        let scale=WorldSceneScale::parse(&bytes).unwrap();
        assert_eq!(scale.target([1440,960]),Some([720,480]));
        assert_eq!(scale.target([1441,960]),None);
        for (offset,value) in [(4,0u32),(4,1441),(8,10),(12,4097),(16,0),(20,1)] {
            let mut bad=bytes.clone();bad[offset..offset+4].copy_from_slice(&value.to_le_bytes());
            assert!(WorldSceneScale::parse(&bad).is_none());
        }
        for end in 0..24{assert!(WorldSceneScale::parse(&bytes[..end]).is_none());}
    }
    #[test]
    fn finite_post_bounds_and_exact_target_bytes() {
        let mut bytes = [0u8; 48];
        bytes[..4].copy_from_slice(b"PST1");
        bytes[4..8].copy_from_slice(&3u32.to_le_bytes());
        bytes[8..12].copy_from_slice(&3u32.to_le_bytes());
        for (i, value) in [1f32, 1.42, 0.36, 0.18, 0.35, 1., 1.13, 0.94]
            .into_iter()
            .enumerate()
        {
            bytes[16 + 4 * i..20 + 4 * i].copy_from_slice(&value.to_le_bytes());
        }
        let plan = WorldPost::parse(&bytes).unwrap();
        assert_eq!(plan.flags, 3);
        assert_eq!(
            plan.target_bytes([16, 8]),
            Some(16 * 8 * 16 + (8 * 4 + 4 * 2) * 8)
        );
        bytes[8..12].copy_from_slice(&7u32.to_le_bytes());
        assert!(WorldPost::parse(&bytes).is_none());
        bytes[8..12].copy_from_slice(&3u32.to_le_bytes());
        bytes[16..20].copy_from_slice(&f32::NAN.to_le_bytes());
        assert!(WorldPost::parse(&bytes).is_none());
    }
}
