// SPDX-License-Identifier: Apache-2.0
//! CPU validation of the optional native CustomShader3D fragment catalog and draw table.
//! No shader code is executed here; a GLES host owns compilation and program retirement.
use alloc::{borrow::ToOwned, string::String, vec::Vec};

#[path = "world_glsl_hooks.rs"]
pub(crate) mod hooks;

pub(crate) const MAX_PROGRAMS: usize = 16;
pub(crate) const MAX_SOURCE_BYTES: usize = 8192;
const MAX_CATALOG_BYTES: usize = 65536;
const MAX_DRAWS: usize = 4096;
const HEADER: usize = 16;
const ENTRY: usize = 12;
const RECORD: usize = 72;

/// Lazy GLES variants have no owned program until linking succeeds. Count
/// and retire the same names, including after partial initialization.
#[cfg(any(test, target_os = "android", target_env = "ohos", feature = "gles-host-tests"))]
pub(crate) fn linked_shadow_programs(names: [u32; 2]) -> impl Iterator<Item = u32> {
    names.into_iter().filter(|&name| name != 0)
}

/// The fixed vertex shader always uses both transforms. A linked fragment
/// hook may legally remove every surface, lighting and opacity uniform.
pub(crate) fn has_required_locations(custom: bool, transforms: [i32; 2], surface: &[i32]) -> bool {
    !transforms.contains(&-1) && (custom || !surface.contains(&-1))
}

fn word(bytes: &[u8], offset: usize) -> Option<u32> {
    Some(u32::from_le_bytes(
        bytes.get(offset..offset.checked_add(4)?)?.try_into().ok()?,
    ))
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
        "main" | "discard"
            | "uniform"
            | "layout"
            | "buffer"
            | "shared"
            | "attribute"
            | "varying"
            | "precision"
            | "subroutine"
    ) || token.starts_with("gl_")
        || token.starts_with("sampler")
        || token.starts_with("isampler")
        || token.starts_with("usampler")
        || token.starts_with("texture")
        || token.starts_with("texelFetch")
        || token.starts_with("image")
        || token.starts_with("iimage")
        || token.starts_with("uimage")
}
fn valid_source(source: &str) -> bool {
    let bytes = source.as_bytes();
    if bytes.is_empty()
        || bytes.len() > MAX_SOURCE_BYTES
        || bytes
            .iter()
            .any(|&c| !matches!(c, b'\t' | b'\n' | b'\r' | b' '..=b'~'))
    {
        return false;
    }
    let mut tokens = Vec::new();
    let mut i = 0;
    while i < bytes.len() {
        let c = bytes[i];
        if c.is_ascii_whitespace() {
            i += 1;
            continue;
        }
        if bytes.get(i..i + 2) == Some(b"//") {
            i += 2;
            while i < bytes.len() && !matches!(bytes[i], b'\r' | b'\n') {
                i += 1;
            }
            continue;
        }
        if bytes.get(i..i + 2) == Some(b"/*") {
            i += 2;
            while i + 1 < bytes.len() && bytes.get(i..i + 2) != Some(b"*/") {
                i += 1;
            }
            if i + 1 >= bytes.len() {
                return false;
            }
            i += 2;
            continue;
        }
        if c == b'#' || bytes.get(i..i + 2) == Some(b"*/") {
            return false;
        }
        let start = i;
        i += 1;
        if c == b'_' || c.is_ascii_alphabetic() {
            while i < bytes.len() && (bytes[i] == b'_' || bytes[i].is_ascii_alphanumeric()) {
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
    let mut fragment = None;
    for (i, token) in tokens.iter().copied().enumerate() {
        if token == "customFragment" {
            if fragment.is_some() || !stack.is_empty() {
                return false;
            }
            fragment = Some(i);
        }
        match token {
            "(" | "[" | "{" => stack.push(token),
            ")" if stack.pop() != Some("(") => return false,
            "]" if stack.pop() != Some("[") => return false,
            "}" if stack.pop() != Some("{") => return false,
            _ => (),
        }
    }
    if !stack.is_empty() {
        return false;
    }
    let Some(start) = fragment.and_then(|i| i.checked_sub(1)) else {
        return false;
    };
    let Some(signature) = tokens.get(start..start + 16) else {
        return false;
    };
    [
        "vec4",
        "customFragment",
        "(",
        "vec4",
        "",
        ",",
        "vec3",
        "",
        ",",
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
    .all(|(&expected, actual)| {
        if expected.is_empty() {
            identifier(actual)
        } else {
            expected == *actual
        }
    })
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct FragmentProgram {
    pub id: u32,
    // Bit 0: skin-format geometry; bit 1: extended lighting program.
    pub variant: u32,
    pub source: String,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct FragmentCatalog {
    programs: Vec<FragmentProgram>,
}
impl FragmentCatalog {
    /// S3D1 owns a dense immutable program table; identity is exact GLSL bytes + variant.
    pub(crate) fn parse(bytes: &[u8]) -> Option<Self> {
        if bytes.len() < HEADER
            || bytes.len() > MAX_CATALOG_BYTES
            || bytes.get(..4)? != b"S3D1"
            || word(bytes, 8)? as usize != bytes.len()
            || word(bytes, 12)? != 0
        {
            return None;
        }
        let count = word(bytes, 4)? as usize;
        if count > MAX_PROGRAMS {
            return None;
        }
        let mut offset = HEADER;
        let mut programs: Vec<FragmentProgram> = Vec::with_capacity(count);
        for index in 1..=count {
            let id = word(bytes, offset)?;
            let variant = word(bytes, offset + 4)?;
            let length = word(bytes, offset + 8)? as usize;
            if id as usize != index || variant > 3 || length == 0 || length > MAX_SOURCE_BYTES {
                return None;
            }
            let start = offset.checked_add(ENTRY)?;
            let end = start.checked_add(length)?;
            offset = start.checked_add((length.checked_add(3)?) & !3)?;
            let source = core::str::from_utf8(bytes.get(start..end)?).ok()?;
            if !valid_source(source)
                || bytes.get(end..offset)?.iter().any(|&c| c != 0)
                || programs
                    .iter()
                    .any(|p| p.variant == variant && p.source == source)
            {
                return None;
            }
            programs.push(FragmentProgram {
                id,
                variant,
                source: source.to_owned(),
            });
        }
        if offset != bytes.len() {
            return None;
        }
        Some(Self { programs })
    }
    pub(crate) fn programs(&self) -> &[FragmentProgram] {
        &self.programs
    }
    pub(crate) fn program(&self, id: u32) -> Option<&FragmentProgram> {
        self.programs.get(id.checked_sub(1)? as usize)
    }
}

#[derive(Debug, PartialEq)]
pub(crate) struct FragmentDraw {
    pub draw: usize,
    pub program: u32,
    pub uniforms: [f32; 16],
}

/// C3D1 carries sparse draw indices and finite uniform snapshots, never shader text.
/// Its draw count and variant must match the already validated enclosing World3D frame.
pub(crate) fn fragment_draws(
    bytes: &[u8],
    catalog: &FragmentCatalog,
    draws: usize,
    variant: u32,
) -> Option<Vec<FragmentDraw>> {
    if bytes.len() < HEADER
        || bytes.get(..4)? != b"C3D1"
        || draws > MAX_DRAWS
        || variant > 3
        || word(bytes, 4)? as usize != draws
        || word(bytes, 12)? != variant
    {
        return None;
    }
    let count = word(bytes, 8)? as usize;
    if count > draws || bytes.len() != HEADER.checked_add(count.checked_mul(RECORD)?)? {
        return None;
    }
    let mut records = Vec::with_capacity(count);
    for row in bytes.get(HEADER..)?.chunks_exact(RECORD) {
        let draw = word(row, 0)? as usize;
        let program = word(row, 4)?;
        if draw >= draws
            || records
                .last()
                .is_some_and(|r: &FragmentDraw| r.draw >= draw)
            || catalog.program(program)?.variant != variant
        {
            return None;
        }
        let mut uniforms = [0.; 16];
        for (lane, value) in uniforms.iter_mut().enumerate() {
            *value = f32::from_bits(word(row, 8 + 4 * lane)?);
            if !value.is_finite() {
                return None;
            }
        }
        records.push(FragmentDraw {
            draw,
            program,
            uniforms,
        });
    }
    Some(records)
}

const MAX_FX_BYTES: usize = 65532;

/// WFX1 is a typed auxiliary region; legacy frames may pass LIT1 directly.
/// E3D8 retains the legacy shader/reflector envelope; E3DB admits all composable lanes.
/// REF1 carries an independently validated bounded reflector; earlier profiles refuse E3D8.
#[derive(Debug, Default)]
pub(crate) struct WorldFxEnvelope<'a> {
    pub lighting: &'a [u8],
    pub catalog: Option<&'a [u8]>,
    pub fragments: Option<&'a [u8]>,
    pub reflection: Option<&'a [u8]>,
    pub materials: Option<&'a [u8]>,
    pub post: Option<&'a [u8]>,
    pub samplers: Option<&'a [u8]>,
    pub hook_catalog:Option<&'a [u8]>,
    pub hook_draws:Option<&'a [u8]>,
    pub tiled:Option<&'a [u8]>,
    pub depth_post: Option<&'a [u8]>,
    pub scene_scale: Option<&'a [u8]>,
    pub ibl:Option<&'a [u8]>,
    pub advanced_shadow:Option<&'a [u8]>,
    pub uv_transforms:Option<&'a [u8]>,
    pub billboards:Option<&'a [u8]>,
    pub linear_fog:Option<&'a [u8]>,
    pub sky_cube:Option<&'a [u8]>,
    pub water:Option<&'a [u8]>,
    pub thin_transmission:Option<&'a [u8]>,
}
impl<'a> WorldFxEnvelope<'a> {
    pub(crate) fn parse(bytes: &'a [u8]) -> Option<Self> {
        if bytes.len() < HEADER
            || bytes.len() > MAX_FX_BYTES
            || bytes.len() % 4 != 0
            || bytes.get(..4)? != b"WFX1"
            || word(bytes, 4)? as usize != bytes.len()
            || word(bytes, 12)? != 0
        {
            return None;
        }
        let count = word(bytes, 8)? as usize;
        if count > 20 {
            return None;
        }
        let mut offset = HEADER;
        let mut last = 0;
        let mut result = Self::default();
        for _ in 0..count {
            let kind = bytes.get(offset..offset + 4)?;
            let order = match kind {
                b"LIT1" => 1,
                b"S3D1" => 2,
                b"C3D1" => 3,
                b"REF1" => 4,
                b"MAT1" => 5,
                b"PST1" => 6,
                b"SMP1" => 7,
                b"HKS1"=>8,
                b"HKD1"=>9,
                b"TIL1" => 10,
                b"DPT1" => 11,
                b"RSL1" => 12,
                b"IBL1" => 13,
                b"SHD2" => 14,
                b"UVT1" => 15,
                b"BIL1" => 16,
                b"FOG2" => 17,
                b"SKY1" => 18,
                b"WAT1" => 19,
                b"TRN1" => 20,
                _ => return None,
            };
            let length = word(bytes, offset + 4)? as usize;
            if order <= last || length < 4 || length % 4 != 0 {
                return None;
            }
            let start = offset.checked_add(8)?;
            offset = start.checked_add(length)?;
            let block = bytes.get(start..offset)?;
            if block.get(..4)? != kind {
                return None;
            }
            match order {
                1 => result.lighting = block,
                2 => result.catalog = Some(block),
                3 => result.fragments = Some(block),
                4 if block.len() >= 128 => result.reflection = Some(block),
                5 if block.len() >= 8 => result.materials = Some(block),
                6 if block.len() == 48 => result.post = Some(block),
                7 if block.len() >= 8 => result.samplers = Some(block),
                8 if block.len()>=16=>result.hook_catalog=Some(block),
                9 if block.len()>=16=>result.hook_draws=Some(block),
                10 if block.len() >= 20 => result.tiled=Some(block),
                11 if block.len() >= 160 => result.depth_post = Some(block),
                12 if block.len()==24 => result.scene_scale=Some(block),
                13 if block.len()>=60 => result.ibl=Some(block),
                14 if block.len()>=80 => result.advanced_shadow=Some(block),
                15 if block.len()>=40 => result.uv_transforms=Some(block),
                16 if block.len()>=100 => result.billboards=Some(block),
                17 if block.len()==20 => result.linear_fog=Some(block),
                18 if block.len()==16 => result.sky_cube=Some(block),
                19 if block.len()>=160 => result.water=Some(block),
                20 if block.len()>=40 => result.thin_transmission=Some(block),
                _ => return None,
            }
            last = order;
        }
        if offset != bytes.len() {
            return None;
        }
        Some(result)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    const SOURCE: &str = "vec4 customFragment(vec4 c, vec3 p, vec3 n, vec2 uv) { return vec4(mix(c.rgb,uCustom[0].rgb,uv.x),c.a); }";
    fn write(bytes: &mut [u8], offset: usize, word: u32) {
        bytes[offset..offset + 4].copy_from_slice(&word.to_le_bytes());
    }
    fn catalog(rows: &[(u32, &str)]) -> Vec<u8> {
        let mut bytes = vec![0; HEADER];
        bytes[..4].copy_from_slice(b"S3D1");
        write(&mut bytes, 4, rows.len() as u32);
        for (index, (flags, source)) in rows.iter().enumerate() {
            bytes.extend_from_slice(&(index as u32 + 1).to_le_bytes());
            bytes.extend_from_slice(&flags.to_le_bytes());
            bytes.extend_from_slice(&(source.len() as u32).to_le_bytes());
            bytes.extend_from_slice(source.as_bytes());
            bytes.resize((bytes.len() + 3) & !3, 0);
        }
        let length = bytes.len();
        write(&mut bytes, 8, length as u32);
        bytes
    }
    fn draw_table() -> Vec<u8> {
        let mut bytes = vec![0; HEADER + 2 * RECORD];
        bytes[..4].copy_from_slice(b"C3D1");
        write(&mut bytes, 4, 5);
        write(&mut bytes, 8, 2);
        write(&mut bytes, 12, 0);
        write(&mut bytes, 16, 1);
        write(&mut bytes, 20, 1);
        write(&mut bytes, 24, 0.5f32.to_bits());
        write(&mut bytes, 88, 3);
        write(&mut bytes, 92, 1);
        write(&mut bytes, 96, 0.75f32.to_bits());
        bytes
    }
    #[test]
    fn source_identity_and_sparse_uniform_table_match_native_variant() {
        let bytes = catalog(&[(0, SOURCE), (1, SOURCE)]);
        let registered = FragmentCatalog::parse(&bytes).unwrap();
        assert_eq!(registered.programs().len(), 2);
        assert_eq!(registered.program(1).unwrap().source, SOURCE);
        assert_eq!(registered.program(2).unwrap().variant, 1);
        let table = draw_table();
        let draws = fragment_draws(&table, &registered, 5, 0).unwrap();
        assert_eq!(
            (draws[0].draw, draws[0].program, draws[0].uniforms[0]),
            (1, 1, 0.5)
        );
        assert_eq!((draws[1].draw, draws[1].uniforms[0]), (3, 0.75));
        assert!(fragment_draws(&table, &registered, 4, 0).is_none());
        assert!(fragment_draws(&table, &registered, 5, 1).is_none());
    }
    #[test]
    fn malformed_catalogs_draws_and_nonfinite_parameters_fail_closed() {
        assert!(FragmentCatalog::parse(&catalog(&[(0, SOURCE), (0, SOURCE)])).is_none());
        assert!(FragmentCatalog::parse(&catalog(&[(4, SOURCE)])).is_none());
        for source in [
            format!("#define T\n{SOURCE}"),
            format!("uniform vec4 x; {SOURCE}"),
            format!("void main(){{}} {SOURCE}"),
            format!("{SOURCE}/*unterminated"),
            SOURCE.replace("c.a", "gl_FragCoord.x"),
            SOURCE.replace("c.a", "texture(sampler2D(0),uv).a"),
            SOURCE.replace("vec4 c, vec3 p", "vec3 p"),
            format!("{SOURCE}\0"),
            format!("{SOURCE}🙂"),
        ] {
            assert!(
                FragmentCatalog::parse(&catalog(&[(0, &source)])).is_none(),
                "admitted {source}"
            );
        }
        let commented = format!("// main uniform\n/* #version */\n{SOURCE}");
        assert!(FragmentCatalog::parse(&catalog(&[(0, &commented)])).is_some());
        let raw = catalog(&[(0, SOURCE), (1, SOURCE)]);
        let registered = FragmentCatalog::parse(&raw).unwrap();
        let mut bad = raw.clone();
        write(&mut bad, 16, 9);
        assert!(FragmentCatalog::parse(&bad).is_none());
        let mut bad = raw.clone();
        write(&mut bad, 12, 1);
        assert!(FragmentCatalog::parse(&bad).is_none());
        for (offset, value) in [(16, 5), (88, 1), (92, 2), (20, 0), (24, f32::NAN.to_bits())] {
            let mut table = draw_table();
            write(&mut table, offset, value);
            assert!(fragment_draws(&table, &registered, 5, 0).is_none());
        }
    }
    fn envelope(blocks: &[&[u8]]) -> Vec<u8> {
        let mut bytes = vec![0; HEADER];
        bytes[..4].copy_from_slice(b"WFX1");
        write(&mut bytes, 8, blocks.len() as u32);
        for block in blocks {
            bytes.extend_from_slice(&block[..4]);
            bytes.extend_from_slice(&(block.len() as u32).to_le_bytes());
            bytes.extend_from_slice(block);
        }
        let len = bytes.len();
        write(&mut bytes, 4, len as u32);
        bytes
    }
    #[test]
    fn shadow_retirement_visits_only_linked_variants() {
        for (names, expected) in [
            ([0, 0], vec![]),
            ([7, 0], vec![7]),
            ([0, 9], vec![9]),
            ([7, 9], vec![7, 9]),
        ] {
            assert_eq!(linked_shadow_programs(names).collect::<Vec<_>>(), expected);
        }
    }

    #[test]
    fn custom_programs_allow_inactive_surface_uniforms_but_require_both_transforms() {
        let inactive = [-1; 10];
        assert!(has_required_locations(true, [0, 1], &inactive));
        assert!(!has_required_locations(false, [0, 1], &inactive));
        assert!(has_required_locations(false, [0, 1], &[2, 3]));
        for missing in [[-1, 1], [0, -1]] {
            assert!(!has_required_locations(true, missing, &inactive));
            assert!(!has_required_locations(false, missing, &[2, 3]));
        }
    }

    #[test]
    fn effect_envelope_preserves_lighting_and_refuses_unknown_duplicate_or_oversized_blocks() {
        let lit = b"LIT1";
        let catalog = catalog(&[(0, SOURCE)]);
        let table = draw_table();
        let full = envelope(&[lit, &catalog, &table]);
        let parsed = WorldFxEnvelope::parse(&full).unwrap();
        assert_eq!(parsed.lighting, lit);
        assert_eq!(parsed.catalog, Some(catalog.as_slice()));
        assert_eq!(parsed.fragments, Some(table.as_slice()));
        assert!(WorldFxEnvelope::parse(&envelope(&[&catalog, lit])).is_none());
        assert!(WorldFxEnvelope::parse(&envelope(&[lit, lit])).is_none());
        assert!(WorldFxEnvelope::parse(&envelope(&[b"REF1"])).is_none());
        let mut large = vec![0; 65520];
        large[..4].copy_from_slice(b"C3D1");
        assert!(WorldFxEnvelope::parse(&envelope(&[&large])).is_none());
        let mut bad = full.clone();
        bad[16] = b'X';
        assert!(WorldFxEnvelope::parse(&bad).is_none());
        let mut bad = full.clone();
        write(&mut bad, 20, 5);
        assert!(WorldFxEnvelope::parse(&bad).is_none());
        let mut bad = full.clone();
        bad[24] = b'X';
        assert!(WorldFxEnvelope::parse(&bad).is_none());
        for i in 0..full.len() {
            assert!(WorldFxEnvelope::parse(&full[..i]).is_none());
        }
        assert!(WorldFxEnvelope::parse(&envelope(&[])).is_some());
    }
}
