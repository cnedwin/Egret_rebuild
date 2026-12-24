// SPDX-License-Identifier: Apache-2.0
//! EGR9 adds draws and filters of the author's own shaders. Their source is not in a frame: the host registers each
//! program once under a number. A record says which program, which row of parameters and which extra pictures, and the
//! frame ends with the rows of all of them.
//!
//! The trailer, from the end of the packet towards its start:
//!   footer    f32 time in seconds, u16 vectors, u16 programs, u32 bytes of the whole trailer, u32 0
//!   programs  8 bytes each: u16 number, u8 vectors in a row, u8 flags, u8 extra pictures, u8 columns and
//!             u8 rows of the grid for a vertex function (0 without one), one zero byte
//!   vectors   16 bytes each
//! The suffix of a record: u16 number, u16 first vector, four u8 page slots, u32 flags.
//!
//! What a draw needs is written to vertices of its own, so draws of one program join into one batch whatever their
//! parameters, crops, tints and opacities are.
use alloc::vec::Vec;
use super::{word, AtlasMapping, Batch, EgretDarkColor2D, Error, Vertex, PAGE_SLOTS};
use crate::project_color::decode_srgb;

pub(super) const MAGIC: u32 = 0x39524745;
pub(crate) const SHADER: u32 = 8192;
pub(super) const USE_BYTES: usize = 12;
/// Vectors that a uniform buffer of 16 KiB holds. No row lies across the end of such a window.
pub(crate) const WINDOW: usize = 1024;
const MAX_VECTORS: usize = 4 * WINDOW;
const MAX_PROGRAMS: usize = 64;
const MAX_ROW: u8 = 18;
const FOOTER: usize = 16;
/// Columns and rows of a grid, and the corners that all grids of a frame have.
const MAX_GRID: u8 = 64;
const MAX_GRID_CORNERS: usize = 65536;
pub(super) const MAX_FILTERS: usize = 4;
const FILTER_BYTES: usize = USE_BYTES + 16;
/// What a frame may have besides the bytes that every frame has: no draw is refused because of its shader.
pub(crate) const EXTRA_BYTES: usize = super::MAX_QUADS * USE_BYTES + MAX_VECTORS * 16 + MAX_PROGRAMS * 8 + FOOTER
    + super::MAX_EFFECT_GROUPS * (4 + MAX_FILTERS * FILTER_BYTES);

/// The first two vectors of a row take frame coordinates to the node that has the material.
pub(crate) const LOCAL: u32 = 1;
/// The program reads what is drawn already.
pub(crate) const SCREEN: u32 = 4;
const VERTEX: u32 = 8;
/// The program is a filter and draws a group instead of a picture.
const OFFSCREEN: u32 = 16;
/// The four texels of a smooth read are mixed by their sRGB codes, as the browser's canvas does.
const CODES: u32 = 1;
/// The opacities of the picture are those for linear light, and the function gets those that a page has.
const SOFT_PICTURE: u32 = 2;
/// What the function gives has the opacity of a page, and is mixed with that for linear light.
const SOFT_RESULT: u32 = 4;
/// What is drawn so far is copied before this, for a program that reads it. The scene decides it, and not a renderer: draws
/// that read one after another share a copy, and a frame makes no more than so many. See `project-shaders.mjs`.
const COPIES: u32 = 8;

#[repr(C)]
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct EgretShaderVertex2D {
    pub position: [f32; 2],
    /// 0 to 1 over the logical picture, from its top left, whatever part of a page holds it.
    pub uv: [f32; 2],
    /// Linear light of the picture's white, and the opacity of the object, which counts after the author's function.
    pub light: [f32; 4],
    /// Linear light of its black.
    pub dark: [f32; 3],
    /// The first vector of its row, counted within the window of its batch.
    pub row: u32,
    pub region: [f32; 4],
    pub logical_trim: [i32; 4],
    pub turn: i32,
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct EgretShaderProgram2D {
    pub number: u32,
    /// Vectors in a row, the two of `LOCAL` included.
    pub stride: u32,
    pub flags: u32,
    pub textures: u32,
    /// The cells that a picture is divided into for a vertex function, and 1 by 1 without one.
    pub columns: u32,
    pub rows: u32,
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct EgretShaderUse2D {
    /// Its place in the list of programs of this frame.
    pub program: u32,
    /// The first vector of the window: a multiple of 1024.
    pub window: u32,
    /// The first vector of the row within the window. 0 for a draw, whose vertices have it.
    pub row: u32,
    pub textures: [u32; 4],
    pub flags: u32,
    /// 1 where what is drawn so far is copied before it, whether the program can be used or not: others may read that copy.
    pub copies: u32,
    /// For a filter: left, top, width and height in frame coordinates of what its uv runs over, padding included.
    pub bounds: [f32; 4],
}

#[derive(Debug, Default)]
pub(crate) struct ShaderFrame {
    pub time: f32,
    pub vectors: Vec<[f32; 4]>,
    pub programs: Vec<EgretShaderProgram2D>,
    pub vertices: Vec<EgretShaderVertex2D>,
    pub indices: Vec<u32>,
    used: Vec<bool>,
    /// The corners of all grids so far.
    grids: usize,
    /// Whether a copy of what is drawn was made already.
    copied: bool,
}

fn half(bytes: &[u8], at: usize) -> u32 { u32::from(bytes[at]) | u32::from(bytes[at + 1]) << 8 }

impl ShaderFrame {
    /// Takes the trailer off the end of a packet's records.
    pub fn split<'a>(tail: &mut &'a [u8]) -> Result<Self, Error> {
        let start = tail.len().checked_sub(FOOTER).ok_or(Error::Invalid)?;
        let footer = &tail[start..];
        let time = f32::from_bits(word(footer, 0));
        let (count, programs) = (half(footer, 4) as usize, half(footer, 6) as usize);
        let length = word(footer, 8) as usize;
        if !time.is_finite() || count > MAX_VECTORS || !(1..=MAX_PROGRAMS).contains(&programs) || word(footer, 12) != 0
            || length != FOOTER + 16 * count + 8 * programs {
            return Err(Error::Invalid);
        }
        let (records, trailer) = tail.split_at(tail.len().checked_sub(length).ok_or(Error::Invalid)?);
        *tail = records;
        let (vectors, table) = trailer.split_at(16 * count);
        let mut frame = Self { time, used: alloc::vec![false; programs], ..Self::default() };
        frame.vectors.reserve_exact(count);
        for vector in vectors.chunks_exact(16) {
            let vector: [f32; 4] = core::array::from_fn(|i| f32::from_bits(word(vector, 4 * i)));
            if vector.iter().any(|value| !value.is_finite()) { return Err(Error::Invalid); }
            frame.vectors.push(vector);
        }
        for entry in table[..8 * programs].chunks_exact(8) {
            let program = EgretShaderProgram2D { number: half(entry, 0), stride: entry[2].into(), flags: entry[3].into(),
                textures: entry[4].into(), columns: entry[5].max(1).into(), rows: entry[6].max(1).into() };
            let local = program.flags & LOCAL != 0;
            let moves = program.flags & VERTEX != 0;
            if program.number == 0 || entry[2] > MAX_ROW || program.flags > 31 || entry[4] > 4 || entry[7] != 0
                || entry[5..7].iter().any(|cells| if moves { !(1..=MAX_GRID).contains(cells) } else { *cells != 0 })
                || (local && entry[2] < 2) || (!local && (entry[2] > MAX_ROW - 2 || moves)) || (moves && program.flags & OFFSCREEN != 0)
                || frame.programs.iter().any(|other| other.number == program.number) {
                return Err(Error::Invalid);
            }
            frame.programs.push(program);
        }
        Ok(frame)
    }

    pub fn is_used(&self) -> bool { self.used.iter().all(|used| *used) }
    pub fn reads_screen(&self) -> bool { self.programs.iter().any(|program| program.flags & SCREEN != 0) }

    /// Reads the suffix of a record, or the head of a filter.
    fn read(&mut self, bytes: &mut &[u8], pages: &[[u32; 2]; PAGE_SLOTS], filter: bool) -> Result<EgretShaderUse2D, Error> {
        let (record, tail) = bytes.split_at_checked(USE_BYTES).ok_or(Error::Invalid)?;
        *bytes = tail;
        let (number, start, flags) = (half(record, 0), half(record, 2) as usize, word(record, 8));
        let index = self.programs.iter().position(|program| program.number == number).ok_or(Error::Invalid)?;
        let program = self.programs[index];
        let stride = program.stride as usize;
        let reads = program.flags & SCREEN != 0;
        if (program.flags & OFFSCREEN != 0) != filter
            || flags & !(if filter { 0 } else { CODES } | SOFT_PICTURE | SOFT_RESULT | if reads { COPIES } else { 0 }) != 0
            || (stride == 0 && start != 0) || start + stride > self.vectors.len() || start % WINDOW + stride > WINDOW {
            return Err(Error::Invalid);
        }
        let textures: [u32; 4] = core::array::from_fn(|i| record[4 + i].into());
        for (i, slot) in textures.into_iter().enumerate() {
            if (i < program.textures as usize) != (slot != 0) { return Err(Error::Invalid); }
            if slot != 0 && pages[slot as usize][0] == 0 { return Err(Error::MissingPage); }
        }
        self.copied |= flags & COPIES != 0;
        if reads && !self.copied { return Err(Error::Invalid); }
        self.used[index] = true;
        Ok(EgretShaderUse2D { program: index as u32, window: (start - start % WINDOW) as u32, row: (start % WINDOW) as u32,
            textures, flags: flags & !COPIES, copies: u32::from(flags & COPIES != 0), bounds: [0.; 4] })
    }

    pub fn filters(&mut self, bytes: &mut &[u8], pages: &[[u32; 2]; PAGE_SLOTS]) -> Result<Vec<EgretShaderUse2D>, Error> {
        let (head, tail) = bytes.split_at_checked(4).ok_or(Error::Invalid)?;
        *bytes = tail;
        let count = word(head, 0) as usize;
        if !(1..=MAX_FILTERS).contains(&count) { return Err(Error::Invalid); }
        let mut filters = Vec::with_capacity(count);
        for _ in 0..count {
            let mut filter = self.read(bytes, pages, true)?;
            let (bounds, tail) = bytes.split_at_checked(16).ok_or(Error::Invalid)?;
            *bytes = tail;
            filter.bounds = core::array::from_fn(|i| f32::from_bits(word(bounds, 4 * i)));
            if filter.bounds.iter().any(|v| !(-16_777_216.0..=16_777_216.0).contains(v)) || filter.bounds[2] <= 0. || filter.bounds[3] <= 0. {
                return Err(Error::Invalid);
            }
            filters.push(filter);
        }
        Ok(filters)
    }
}

/// Divides the picture whose four corners were added last, from `base` on, into cells.
fn grid(vertices: &mut Vec<EgretShaderVertex2D>, indices: &mut Vec<u32>, base: u32, columns: u32, rows: u32) {
    let [from, across, down, _]: [EgretShaderVertex2D; 4] = core::array::from_fn(|i| vertices[base as usize + i]);
    vertices.truncate(base as usize);
    for y in 0..=rows {
        for x in 0..=columns {
            let (u, v) = (x as f32 / columns as f32, y as f32 / rows as f32);
            let at = |of: fn(&EgretShaderVertex2D) -> [f32; 2]| -> [f32; 2] {
                core::array::from_fn(|i| of(&from)[i] + (of(&across)[i] - of(&from)[i]) * u + (of(&down)[i] - of(&from)[i]) * v)
            };
            vertices.push(EgretShaderVertex2D { position: at(|vertex| vertex.position), uv: at(|vertex| vertex.uv), ..from });
        }
    }
    let line = columns + 1;
    for y in 0..rows {
        for x in 0..columns {
            let corner = base + y * line + x;
            indices.extend([corner, corner + 1, corner + line, corner + line, corner + 1, corner + line + 1]);
        }
    }
}

/// One record decoded as any other draw, apart from the lanes of the frame.
#[derive(Default)]
pub(super) struct Scratch {
    pub vertices: Vec<Vertex>,
    pub batches: Vec<Batch>,
    pub indices: Vec<u32>,
    pub lights: Vec<[f32; 4]>,
    pub darks: Vec<EgretDarkColor2D>,
}

impl Scratch {
    pub fn clear(&mut self) {
        self.vertices.clear();
        self.batches.clear();
        self.indices.clear();
        self.lights.clear();
        self.darks.clear();
    }

    /// Reads the suffix of the record and gives the frame its vertices and its batch.
    pub fn adopt(&mut self, bytes: &mut &[u8], frame: &mut ShaderFrame, pages: &[[u32; 2]; PAGE_SLOTS],
                 batches: &mut Vec<Batch>) -> Result<(), Error> {
        let mut shader = frame.read(bytes, pages, false)?;
        let batch = self.batches.pop().ok_or(Error::Invalid)?;
        let row = core::mem::take(&mut shader.row);
        let tint = batch.tint.unwrap_or_default();
        let (logical_trim, turn) = batch.mapping.map_or(([0; 4], -1), |AtlasMapping { logical, trim, turn }| {
            ([logical[0], logical[1], trim[0], trim[1]], turn)
        });
        let base = frame.vertices.len() as u32;
        let first = frame.indices.len() as i32;
        let [left, top, right, bottom] = batch.region;
        let mut add = |index: usize| {
            let Vertex { position, uv, color } = self.vertices[index];
            let light = self.lights.get(index).copied().unwrap_or([1.; 4]);
            let dark = self.darks.get(index).map_or([0.; 3], |dark| dark.rgb);
            let uv = if turn >= 0 { uv } else { [(uv[0] - left) / (right - left), (uv[1] - top) / (bottom - top)] };
            // Two pairs of tints, one after the other, are one pair.
            let mut both = ([0f32; 3], [0f32; 3]);
            for i in 0..3 {
                let own = if color[i] == 255 { 1. } else { decode_srgb(color[i]) as f32 };
                let span = tint.light[i] - tint.dark[i];
                both.1[i] = dark[i] * span + tint.dark[i];
                both.0[i] = both.1[i] + (own * light[i] - dark[i]) * span;
            }
            let [r, g, b] = both.0;
            frame.vertices.push(EgretShaderVertex2D { position, uv, light: [r, g, b, batch.opacity * light[3] * tint.light[3]],
                dark: both.1, row, region: batch.region, logical_trim, turn });
        };
        if batch.indexed {
            for index in 0..self.vertices.len() { add(index); }
            frame.indices.extend(self.indices.iter().map(|index| base + index));
        } else {
            for index in [0, 1, 2, 5] { add(index); }
            let EgretShaderProgram2D { columns, rows, .. } = frame.programs[shader.program as usize];
            if columns * rows > 1 {
                frame.grids += ((columns + 1) * (rows + 1)) as usize;
                if frame.grids > MAX_GRID_CORNERS { return Err(Error::Invalid); }
                grid(&mut frame.vertices, &mut frame.indices, base, columns, rows);
            } else {
                frame.indices.extend([0, 1, 2, 2, 1, 3].map(|index| base + index));
            }
        }
        let count = frame.indices.len() as i32 - first;
        let batch = Batch { opacity: 1., tint: None, region: [0., 0., 1., 1.], mapping: None, indexed: true, first, count,
            policy: batch.policy | SHADER, shader: Some(shader), ..batch };
        // A copy is made before a batch, for all that follows.
        if shader.copies != 0 {
            batches.push(batch);
            return Ok(());
        }
        // Draws that share the copy of the one before them may be one batch with it.
        let (before, count) = (batches.last().and_then(|before| before.shader).map_or(0, |before| before.copies), batches.len());
        super::append_batch(batches, Batch { shader: Some(EgretShaderUse2D { copies: before, ..shader }), ..batch });
        if batches.len() > count { batches[count].shader = Some(shader); }
        Ok(())
    }
}
