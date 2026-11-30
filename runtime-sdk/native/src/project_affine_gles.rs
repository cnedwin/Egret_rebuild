// SPDX-License-Identifier: Apache-2.0
//! Only advanced draw or final composite programs allocate affine clip uniforms.
use crate::{frame::EgretAffineClip2D, gl::*};

pub(super) struct AffineUniforms {
    count: i32,
    stage: i32,
    inverse: [i32; 8],
    translate: [i32; 8],
    rect: [i32; 8],
}

impl AffineUniforms {
    pub(super) unsafe fn locate(program: u32) -> Option<Self> {
        let loc = |s: &[u8]| glGetUniformLocation(program,s.as_ptr().cast());
        let lanes = |name: &str| std::array::from_fn(|i| loc(format!("{name}[{i}]\0").as_bytes()));
        let v = Self { count: loc(b"affineClipCount\0"), stage: loc(b"affineStage\0"),
            inverse: lanes("affineInverse"), translate: lanes("affineTranslate"), rect: lanes("affineRect") };
        if [v.count,v.stage].contains(&-1) || v.inverse.contains(&-1) || v.translate.contains(&-1) || v.rect.contains(&-1) {
            return None;
        }
        Some(v)
    }

    pub(super) unsafe fn stage(&self, logical: [f32;2], physical: [u32;2]) {
        glUniform3f(self.stage, logical[0]/physical[0] as f32, logical[1]/physical[1] as f32, physical[1] as f32);
    }

    /// Rows are validated, bounded and frame-local. Zero disables the test for
    /// axis-only siblings and no per-draw allocation is required.
    pub(super) unsafe fn bind(&self, rows: &[EgretAffineClip2D]) {
        glUniform1i(self.count,rows.len() as i32);
        for (i,row) in rows.iter().enumerate() {
            let [a,b,c,d,tx,ty] = row.inverse;
            let [x,y,w,h] = row.rect;
            glUniform4f(self.inverse[i],a,b,c,d);
            glUniform2f(self.translate[i],tx,ty);
            glUniform4f(self.rect[i],x,y,w,h);
        }
    }
}
