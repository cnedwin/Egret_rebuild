// SPDX-License-Identifier: Apache-2.0
//! EGR4 records interleave ordinary quads, atlas quads, and indexed meshes in paint order.
use super::*;

fn take<'a>(bytes: &mut &'a [u8], length: usize) -> Result<&'a [u8], Error> {
    let (record, tail) = bytes.split_at_checked(length).ok_or(Error::Invalid)?;
    *bytes = tail;
    Ok(record)
}

fn effect_descriptor(bytes: &mut &[u8], size: [f32; 2], pages: &[[u32; 2]; PAGE_SLOTS], clip_used:&mut [bool], shaders: Option<&mut ShaderFrame>) -> Result<ProjectEffect, Error> {
    let fixed = take(bytes, 20)?;
    let flags = word(fixed, 0);
    let clip = [4, 8, 12, 16].map(|p| f32::from_bits(word(fixed, p)));
    let known = 15 | if clip_used.is_empty() { 0 } else { 16 } | if shaders.is_some() { 32 } else { 0 };
    if flags & 47 == 0 || flags & !known != 0 || !valid_clip(clip, size) { return Err(Error::Invalid); }
    let matrix = if flags & 1 != 0 {
        let values = take(bytes, 80)?;
        let matrix: [f32; 20] = core::array::from_fn(|i| f32::from_bits(word(values, i * 4)));
        if matrix.iter().any(|v| !(-65536.0..=65536.0).contains(v)) { return Err(Error::Invalid); }
        Some(matrix)
    } else { None };
    let blur = if flags & 2 != 0 { f32::from_bits(word(take(bytes, 4)?, 0)) } else { 0. };
    if !(0.0..=8.0).contains(&blur) || blur.fract() != 0. { return Err(Error::Invalid); }
    let glow = if flags & 4 != 0 {
        let g = take(bytes, 28)?;
        let field = |p| f32::from_bits(word(g, p));
        let (spread, strength, color, alpha) = (field(0), field(4), word(g, 8), field(12));
        let offset = [field(16), field(20)];
        let options = word(g, 24);
        if !(0.0..=16.0).contains(&spread) || !(0.0..=255.0).contains(&strength) || color > 0xffffff
            || !(0.0..=1.0).contains(&alpha) || offset.iter().any(|v| !(-256.0..=256.0).contains(v))
            || options > 7 { return Err(Error::Invalid); }
        Some(ProjectGlow { spread, strength, color, alpha, offset, inner: options & 1 != 0,
            knockout: options & 2 != 0, outline: options & 4 != 0 })
    } else { None };
    let mask = if flags & 8 != 0 {
        let record = take(bytes, 44)?;
        let page = word(record, 0) as usize;
        let inverse: [f32; 6] = core::array::from_fn(|i| f32::from_bits(word(record, 4 + 4*i)));
        let rect: [f32; 4] = core::array::from_fn(|i| f32::from_bits(word(record, 28 + 4*i)));
        let det = f64::from(inverse[0])*f64::from(inverse[3]) - f64::from(inverse[1])*f64::from(inverse[2]);
        if !(1..PAGE_SLOTS).contains(&page) || inverse.iter().chain(&rect).any(|value| !value.is_finite()) ||
            det == 0. || rect[2] <= 0. || rect[3] <= 0. {
            return Err(Error::Invalid);
        }
        if pages[page][0] == 0 { return Err(Error::MissingPage); }
        Some(ProjectMask { page, inverse, rect })
    } else { None };
    let clip_id=if flags&16!=0{affine::read_id(bytes,clip_used)?}else{0};
    let shaders = match shaders {
        Some(frame) if flags & 32 != 0 => frame.filters(bytes, pages)?,
        _ => Vec::new(),
    };
    Ok(ProjectEffect { clip, clip_id, matrix, blur, glow, mask, shaders })
}

/// Keep markers in the ordered batch list so draws cannot coalesce across an isolation boundary.
fn marker(batches: &mut Vec<Batch>, policy: u32, group: usize) {
    batches.push(Batch { page: 0, opacity: 1., clip: [0.; 4], clip_id:0,tint:None, region: [0.; 4], mapping: None,
        indexed: false, policy, shader: None, first: group as i32, count: 0 });
}

pub(super) fn decode(mut bytes: &[u8], count: usize, size: [f32; 2], pages: &[[u32; 2]; PAGE_SLOTS],
                     vertices: &mut Vec<Vertex>, batches: &mut Vec<Batch>, indices: &mut Vec<u32>,
                     extended: bool, layered: bool,clip_set_count:usize,tint_frame:bool, lights: &mut Vec<[f32; 4]>,darks:&mut Vec<EgretDarkColor2D>, effects: &mut Vec<ProjectEffect>, mut shaders: Option<&mut ShaderFrame>) -> Result<bool, Error> {
    let mut scratch = shader::Scratch::default();
    let mut mapped = false;
    let mut contains_mesh = false;
    let mut has_policy = false;
    let mut has_tint=false;
    let mut stack = Vec::new();
    let mut draw_count = 0;
    let mut clip_used=vec![false;clip_set_count];
    for _ in 0..count {
        let tag = word(take(&mut bytes, 4)?, 0);
        if layered && tag == EFFECT_ENTER {
            if effects.len() >= MAX_EFFECT_GROUPS || stack.len() >= MAX_EFFECT_DEPTH { return Err(Error::Invalid); }
            let group = effects.len();
            effects.push(effect_descriptor(&mut bytes, size, pages,&mut clip_used,shaders.as_deref_mut())?);
            stack.push(group);
            marker(batches, tag, group);
            continue;
        }
        if layered && tag == EFFECT_EXIT {
            marker(batches, tag, stack.pop().ok_or(Error::Invalid)?);
            continue;
        }
        draw_count += 1;
        if draw_count > MAX_QUADS { return Err(Error::Invalid); }
        let policy = tag & !3;
        let lit = policy & VERTEX_LIGHT != 0;
        let white = policy & SOLID_PAGE != 0;
        let affine=policy&affine::AFFINE_DRAW!=0;
        let dark=policy&tint::VERTEX_DARK!=0;
        let material_tint=policy&tint::MATERIAL_TINT!=0;
        let custom = policy & SHADER != 0;
        let known = if shaders.is_some() { SHADER } else { 0 } | MULTIPLY | ADD | LINEAR | VERTEX_LIGHT | SOLID_PAGE | if clip_set_count!=0{affine::AFFINE_DRAW}else{0} | if tint_frame{tint::FLAGS}else{0};
        if (!extended && policy != 0) || policy & !known != 0 || (policy & (MULTIPLY | ADD | SCREEN | ERASE)).count_ones()>1
            // Outside a group it would cut through the stage, or the world under it.
            || (policy & ERASE != 0 && stack.is_empty())
            || ((lit||dark) && tag & 2 == 0) || (white && tag & 3 != 2) {
            return Err(Error::Invalid);
        }
        has_policy |= policy != 0;
        has_tint |= policy&tint::FLAGS!=0;
        let state = policy & !(SHADER | VERTEX_LIGHT | SOLID_PAGE | affine::AFFINE_DRAW | tint::MATERIAL_TINT | tint::VERTEX_DARK);
        // A draw with a shader is read like any other, into lanes of its own that become the vertices of its program.
        if custom { scratch.clear(); }
        {
        let (vertices, batches, indices, lights, darks) = if custom {
            (&mut scratch.vertices, &mut scratch.batches, &mut scratch.indices, &mut scratch.lights, &mut scratch.darks)
        } else { (&mut *vertices, &mut *batches, &mut *indices, &mut *lights, &mut *darks) };
        match tag & 3 {
            kind @ (0 | 1) => {
                let quad = take(&mut bytes, PROJECT_QUAD_BYTES)?;
                let mapping = if kind == 1 { Some(take(&mut bytes, MAPPING_BYTES - 4)?) } else { None };
                mapped |= mapping.is_some();
                let clip_id=if affine{affine::read_id(&mut bytes,&mut clip_used)?}else{0};
                let tint=if material_tint{Some(tint::read_material(&mut bytes)?)}else{None};
                decode_quad(quad, mapping, true, size, state, clip_id,tint,pages, vertices, batches)?;
            }
            kind @ (2 | 3) => {
                let fixed = take(&mut bytes, 48)?;
                let page = word(fixed, 0) as usize;
                let field = |at| f32::from_bits(word(fixed, at));
                let opacity = field(4);
                let clip = [8, 12, 16, 20].map(field);
                let region = [24, 28, 32, 36].map(field);
                let vertex_count = word(fixed, 40) as usize;
                let index_count = word(fixed, 44) as usize;
                if page >= PAGE_SLOTS || (page == 0) != white || (white && region != [0., 0., 1., 1.]) || !(0.0..=1.0).contains(&opacity)
                    || !valid_clip(clip, size) || !region.iter().all(|v| (0.0..=1.0).contains(v))
                    || region[0] >= region[2] || region[1] >= region[3] || vertex_count < 3
                    || index_count < 3 || !index_count.is_multiple_of(3) {
                    return Err(Error::Invalid);
                }
                if !white && pages[page][0] == 0 { return Err(Error::MissingPage); }
                let mapping = if kind == 3 {
                    Some(AtlasMapping::decode(take(&mut bytes, MAPPING_BYTES - 4)?, region, pages[page])?)
                } else { None };
                let stride=16+if lit{16}else{0}+if dark{12}else{0};
                let vertex_bytes = take(&mut bytes, vertex_count.checked_mul(stride).ok_or(Error::Invalid)?)?;
                let index_bytes = take(&mut bytes, index_count.checked_mul(4).ok_or(Error::Invalid)?)?;
                let clip_id=if affine{affine::read_id(&mut bytes,&mut clip_used)?}else{0};
                let tint=if material_tint{Some(tint::read_material(&mut bytes)?)}else{None};
                // Wire indices are local to the draw. Rebase once into the shared frame VBO
                // while keeping each position/UV pair unique all the way to glDrawElements.
                let base_vertex = vertices.len() as u32;
                let first = indices.len() as i32;
                if lit { lights.resize(vertices.len(), [1.; 4]); }
                if dark {darks.resize(vertices.len(),EgretDarkColor2D::default());}
                let mut nonzero_dark=false;
                for vertex in vertex_bytes.chunks_exact(stride) {
                    if lit {
                        let light = [16,20,24,28].map(|i| f32::from_bits(word(vertex,i)));
                        if !light.iter().all(|v| (0.0..=1.0).contains(v)) { return Err(Error::Invalid); }
                        lights.push(light);
                    }
                    if dark {
                        let start=if lit{32}else{16};
                        let rgb:[f32;3]=core::array::from_fn(|i|f32::from_bits(word(vertex,start+4*i)));
                        if !rgb.iter().all(|v|(0.0..=1.0).contains(v)){return Err(Error::Invalid);}
                        nonzero_dark |= rgb!=[0.;3];darks.push(EgretDarkColor2D{rgb});
                    }
                    let [x, y, u, v] = [0, 4, 8, 12].map(|at| f32::from_bits(word(vertex, at)));
                    if ![x, y].iter().all(|p| p.is_finite() && p.abs() <= 16_777_216.)
                        || ![u, v].iter().all(|p| (0.0..=1.0).contains(p)) {
                        return Err(Error::Invalid);
                    }
                    vertices.push(Vertex { position: [x, y], uv: [u, v], color: [255; 4] });
                }
                if dark&&!nonzero_dark{return Err(Error::Invalid);}
                for value in index_bytes.chunks_exact(4) {
                    let local = word(value, 0);
                    if local as usize >= vertex_count { return Err(Error::Invalid); }
                    indices.push(base_vertex + local);
                }
                append_batch(batches, Batch { page, indexed: true, policy: state, first, count: index_count as i32,
                                               opacity, clip, clip_id,tint,region, mapping, shader: None });
                mapped |= mapping.is_some();
                contains_mesh = true;
            }
            _ => return Err(Error::Invalid),
        }
        }
        if let (true, Some(frame)) = (custom, shaders.as_deref_mut()) { scratch.adopt(&mut bytes, frame, pages, batches)?; }
    }
    let matches_format = if let Some(frame) = &shaders { frame.is_used() && stack.is_empty() && clip_used.iter().all(|used| *used) }
        else if tint_frame{ has_tint&&stack.is_empty()&&clip_used.iter().all(|used|*used) }
        else if clip_set_count!=0 { stack.is_empty()&&clip_used.iter().all(|used|*used) }
        else if layered { !effects.is_empty() && stack.is_empty() }
        else if extended { has_policy } else { contains_mesh };
    if !matches_format || !bytes.is_empty() { return Err(Error::Invalid); }
    if !lights.is_empty() { lights.resize(vertices.len(), [1.; 4]); }
    if !darks.is_empty(){darks.resize(vertices.len(),EgretDarkColor2D::default());}
    Ok(mapped)
}
