// SPDX-License-Identifier: Apache-2.0
//! DPT1 owns the exact inverse projection and bounded depth post options.
//! Custom GLSL is trusted packaged content, not a shader sandbox.
use alloc::{borrow::ToOwned, string::String, vec::Vec};
#[repr(C)]
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct DepthPostDescriptor {
    pub flags: u32,
    pub inverse_projection: [f32; 16],
    pub ao: [f32; 3],
}
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct WorldDepthPost {
    pub descriptor: DepthPostDescriptor,
    pub uniforms: [f32; 16],
    pub source: Option<String>,
}
fn word(bytes: &[u8], at: usize) -> Option<u32> {
    Some(u32::from_le_bytes(
        bytes.get(at..at.checked_add(4)?)?.try_into().ok()?,
    ))
}
fn read_floats<const N: usize>(bytes: &[u8], at: usize) -> Option<[f32; N]> {
    let mut values = [0.; N];
    for (i, v) in values.iter_mut().enumerate() {
        *v = f32::from_bits(word(bytes, at + 4 * i)?);
        if !v.is_finite() {
            return None;
        }
    }
    Some(values)
}
fn invertible(m: &[f32; 16]) -> bool {
    // Eliminate in f64 to reject forged singular camera matrices without a
    // scale-specific determinant threshold. The actual JS inverse is f32.
    let mut rows = [[0.; 4]; 4];
    for r in 0..4 {
        for c in 0..4 {
            rows[r][c] = f64::from(m[c * 4 + r]);
        }
    }
    for c in 0..4 {
        let mut pivot = c;
        for r in c + 1..4 {
            if rows[r][c].abs() > rows[pivot][c].abs() {
                pivot = r;
            }
        }
        if rows[pivot][c] == 0.0 {
            return false;
        }
        rows.swap(c, pivot);
        for r in c + 1..4 {
            let q = rows[r][c] / rows[c][c];
            for k in c + 1..4 {
                rows[r][k] -= q * rows[c][k];
            }
        }
    }
    true
}
fn identifier(token: &str) -> bool {
    let mut chars = token.bytes();
    chars
        .next()
        .is_some_and(|c| c == b'_' || c.is_ascii_alphabetic())
        && chars.all(|c| c == b'_' || c.is_ascii_alphanumeric())
}
fn unsupported(token: &str) -> bool {
    matches!(
        token,
        "main"
            | "discard"
            | "uniform"
            | "layout"
            | "buffer"
            | "shared"
            | "attribute"
            | "varying"
            | "precision"
            | "subroutine"
    ) || (token.starts_with("gl_") && token != "gl_FragCoord")
        || [
            "sampler",
            "isampler",
            "usampler",
            "texture",
            "texelFetch",
            "image",
            "iimage",
            "uimage",
        ]
        .iter()
        .any(|p| token.starts_with(p))
}
fn valid_source(source: &str) -> bool {
    let b = source.as_bytes();
    if b.is_empty()
        || b.len() > 8192
        || b.iter()
            .any(|c| !matches!(c, b'\t' | b'\n' | b'\r' | b' '..=b'~'))
    {
        return false;
    }
    let mut tokens = Vec::new();
    let mut i = 0;
    while i < b.len() {
        let c = b[i];
        if c.is_ascii_whitespace() {
            i += 1;
            continue;
        }
        if b.get(i..i + 2) == Some(b"//") {
            i += 2;
            while i < b.len() && !matches!(b[i], b'\n' | b'\r') {
                i += 1;
            }
            continue;
        }
        if b.get(i..i + 2) == Some(b"/*") {
            i += 2;
            while i + 1 < b.len() && b.get(i..i + 2) != Some(b"*/") {
                i += 1;
            }
            if i + 1 >= b.len() {
                return false;
            }
            i += 2;
            continue;
        }
        if c == b'#' || b.get(i..i + 2) == Some(b"*/") {
            return false;
        }
        let start = i;
        i += 1;
        if c == b'_' || c.is_ascii_alphabetic() {
            while i < b.len() && (b[i] == b'_' || b[i].is_ascii_alphanumeric()) {
                i += 1;
            }
        }
        let token = &source[start..i];
        if unsupported(token) {
            return false;
        }
        tokens.push(token);
    }
    let mut stack = Vec::new();
    let mut entry = None;
    for (i, &token) in tokens.iter().enumerate() {
        if token == "customPost" {
            if entry.is_some() || !stack.is_empty() {
                return false;
            }
            entry = Some(i);
        }
        match token {
            "(" | "[" | "{" => stack.push(token),
            ")" if stack.pop() != Some("(") => return false,
            "]" if stack.pop() != Some("[") => return false,
            "}" if stack.pop() != Some("{") => return false,
            _ => {}
        }
    }
    let Some(start) = entry.and_then(|i| i.checked_sub(1)) else {
        return false;
    };
    let Some(signature) = tokens.get(start..start + 10) else {
        return false;
    };
    stack.is_empty()
        && [
            "vec3",
            "customPost",
            "(",
            "vec3",
            "",
            ",",
            "vec2",
            "",
            ")",
            "{",
        ]
        .iter()
        .zip(signature)
        .all(|(&a, &b)| if a.is_empty() { identifier(b) } else { a == b })
}
impl WorldDepthPost {
    pub fn parse(bytes: &[u8]) -> Option<Self> {
        if bytes.len() < 160
            || bytes.get(..4)? != b"DPT1"
            || word(bytes, 4)? as usize != bytes.len()
            || word(bytes, 92)? != 0
        {
            return None;
        }
        let flags = word(bytes, 8)?;
        let count = word(bytes, 12)? as usize;
        if !(1..=7).contains(&flags) || (flags&4!=0&&flags&2==0)
            || count > 8192
            || bytes.len() != 160 + (count + 3 & !3)
            || (flags & 2 != 0) != (count > 0)
            || bytes[160 + count..].iter().any(|&x| x != 0)
        {
            return None;
        }
        let inverse_projection = read_floats::<16>(bytes, 16)?;
        if !invertible(&inverse_projection) {
            return None;
        }
        let ao = read_floats::<3>(bytes, 80)?;
        if flags & 1 != 0 {
            if !(0.001..=64.).contains(&ao[0])
                || !(0.0..=4.).contains(&ao[1])
                || !(0.0..=1.).contains(&ao[2])
            {
                return None;
            }
        } else if ao != [0.; 3] {
            return None;
        }
        let uniforms = read_floats::<16>(bytes, 96)?;
        let source = if count > 0 {
            let text = core::str::from_utf8(bytes.get(160..160 + count)?).ok()?;
            if !(if flags&4!=0{crate::world_metal_source::valid_stage(text,3)}else{valid_source(text)}) {
                return None;
            }
            Some(text.to_owned())
        } else {
            if uniforms != [0.; 16] {
                return None;
            }
            None
        };
        Some(Self {
            descriptor: DepthPostDescriptor {
                flags,
                inverse_projection,
                ao,
            },
            uniforms,
            source,
        })
    }
    pub fn ssao_active(&self) -> bool {
        self.descriptor.flags & 1 != 0 && self.descriptor.ao[1] > 0.
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    fn set(b: &mut [u8], at: usize, n: u32) {
        b[at..at + 4].copy_from_slice(&n.to_le_bytes());
    }
    fn fixture(source: &str) -> Vec<u8> {
        let mut b = vec![0; 160 + ((source.len() + 3) & !3)];
        b[..4].copy_from_slice(b"DPT1");
        let len = b.len();
        set(&mut b, 4, len as u32);
        set(&mut b, 8, if source.is_empty() { 1 } else { 3 });
        set(&mut b, 12, source.len() as u32);
        for i in 0..4 {
            set(&mut b, 16 + 20 * i, 1f32.to_bits());
        }
        set(&mut b, 80, 0.67f32.to_bits());
        set(&mut b, 84, 1.14f32.to_bits());
        set(&mut b, 88, 0.025f32.to_bits());
        b[160..160 + source.len()].copy_from_slice(source.as_bytes());
        b
    }
    #[test]
    fn explicit_metal_post_requires_authored_dialect_and_no_legacy_alias() {
        let src="float3 customPost(float3 color,float2 uv,constant float4* parameters,texture2d<float> scene,depth2d<float> depth,constant float4x4& inverseProjection){return color+sceneColor(scene,uv)*parameters[0].x;}";
        let mut packet=fixture(src);
        assert!(WorldDepthPost::parse(&packet).is_none(),"MSL is not GLSL");
        set(&mut packet,8,7);
        let parsed=WorldDepthPost::parse(&packet).unwrap();
        assert!(parsed.ssao_active());assert_eq!(parsed.descriptor.flags,7);assert_eq!(parsed.source.as_deref(),Some(src));
        set(&mut packet,8,5);
        assert!(WorldDepthPost::parse(&packet).is_none(),"MSL tag cannot exist without custom stage");
        let mut glsl=fixture("vec3 customPost(vec3 c,vec2 uv){return c;}");
        set(&mut glsl,8,7);assert!(WorldDepthPost::parse(&glsl).is_none(),"GLSL is not MSL");
    }
    #[test]
    fn bounds_source_depth_matrix_and_reserved_fields() {
        let src="vec3 customPost(vec3 color,vec2 uv){return color+vec3(sceneDepth(uv)+gl_FragCoord.x);}";
        let b = fixture(src);
        let p = WorldDepthPost::parse(&b).unwrap();
        assert!(p.ssao_active());
        assert_eq!(p.source.as_deref(), Some(src));
        let pure = fixture("");
        assert!(WorldDepthPost::parse(&pure).unwrap().source.is_none());
        for (at, v) in [
            (8, 4),
            (12, 8193),
            (16, 0),
            (80, 0),
            (84, f32::NAN.to_bits()),
            (92, 1),
        ] {
            let mut invalid = b.clone();
            set(&mut invalid, at, v);
            assert!(WorldDepthPost::parse(&invalid).is_none());
        }
        for bad in [
            "uniform float t;vec3 customPost(vec3 c, vec2 uv){return c;}",
            "vec3 customPost(vec3 c,vec2 uv){gl_FragDepth=0.0;return c;}",
            "vec3 bad(vec3 c,vec2 uv){return c;}",
            "#define Y 1",
        ] {
            assert!(WorldDepthPost::parse(&fixture(bad)).is_none());
        }
    }
}
