// SPDX-License-Identifier: Apache-2.0
//! EGR7 frame-local bounded clip descriptors. No native handles or page IDs.
use alloc::vec::Vec;
use super::{word, Error};

pub(super) const AFFINE_MAGIC: u32 = 0x37524745;
pub(super) const AFFINE_DRAW: u32 = 256;
const MAX_SETS: usize = 128;
const MAX_RECTS: usize = 8;
const RECT_BYTES: usize = 40;
const LIMIT: f32 = 16_777_216.;

#[repr(C)]
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct EgretAffineClip2D {
    pub inverse: [f32; 6],
    pub rect: [f32; 4],
}

fn take<'a>(bytes: &mut &'a [u8], length: usize) -> Result<&'a [u8], Error> {
    let (value, tail) = bytes.split_at_checked(length).ok_or(Error::Invalid)?;
    *bytes = tail;
    Ok(value)
}

fn decode_rect(bytes: &[u8]) -> Result<EgretAffineClip2D, Error> {
    let field = |at| f32::from_bits(word(bytes, at));
    let inverse = core::array::from_fn(|i| field(4 * i));
    let rect = core::array::from_fn(|i| field(24 + 4 * i));
    let [a, b, c, d, _, _] = inverse;
    let det = f64::from(a) * f64::from(d) - f64::from(b) * f64::from(c);
    if inverse
        .iter()
        .chain(&rect)
        .any(|v| !(-LIMIT..=LIMIT).contains(v))
        || det == 0.
        || (b == 0. && c == 0.)
        || (a == 0. && d == 0.)
        || rect[2] <= 0.
        || rect[3] <= 0.
        || (f64::from(rect[0]) + f64::from(rect[2])).abs() > f64::from(LIMIT)
        || (f64::from(rect[1]) + f64::from(rect[3])).abs() > f64::from(LIMIT)
    {
        return Err(Error::Invalid);
    }
    Ok(EgretAffineClip2D { inverse, rect })
}

/// The table byte word includes its own eight-byte prefix. Each set is
/// nonempty, unique and later referenced by at least one decoded record.
pub(super) fn decode_table(bytes: &mut &[u8]) -> Result<Vec<Vec<EgretAffineClip2D>>, Error> {
    let first = take(bytes, 8)?;
    let count = word(first, 0) as usize;
    let length = word(first, 4) as usize;
    if !(1..=MAX_SETS).contains(&count)
        || length < 8 + 44 * count
        || length > 8 + (4 + RECT_BYTES * MAX_RECTS) * count
        || length % 4 != 0
    {
        return Err(Error::Invalid);
    }
    let mut table = take(bytes, length - 8)?;
    let mut sets = Vec::with_capacity(count);
    for _ in 0..count {
        let rect_count = word(take(&mut table, 4)?, 0) as usize;
        if !(1..=MAX_RECTS).contains(&rect_count) {
            return Err(Error::Invalid);
        }
        let mut rows = Vec::with_capacity(rect_count);
        for _ in 0..rect_count {
            rows.push(decode_rect(take(&mut table, RECT_BYTES)?)?);
        }
        if sets.contains(&rows) {
            return Err(Error::Invalid);
        }
        sets.push(rows);
    }
    if !table.is_empty() {
        return Err(Error::Invalid);
    }
    Ok(sets)
}

/// Zero is reserved for the axis-only path. IDs are meaningful only in this
/// decoded frame and mark their table row used before any renderer mutation.
pub(super) fn read_id(bytes: &mut &[u8], used: &mut [bool]) -> Result<u32, Error> {
    let id = word(take(bytes, 4)?, 0);
    if id == 0 || id as usize > used.len() {
        return Err(Error::Invalid);
    }
    used[id as usize - 1] = true;
    Ok(id)
}
