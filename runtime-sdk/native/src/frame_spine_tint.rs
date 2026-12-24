// SPDX-License-Identifier: Apache-2.0
//! EGR8 bounded straight color coefficients, kept in linear-light space.
use super::{word,Error};

pub(super) const MAGIC: u32 = 0x38524745;
pub(crate) const SCREEN: u32 = 512;
pub(super) const VERTEX_DARK: u32 = 1024;
pub(super) const MATERIAL_TINT: u32 = 2048;
/// Tint version 2. The alpha of the draw takes that share of what its group
/// holds away, colour and coverage alike.
pub(crate) const ERASE: u32 = 4096;
pub(super) const FLAGS: u32 = SCREEN|VERTEX_DARK|MATERIAL_TINT|ERASE;

#[repr(C)]
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct EgretDarkColor2D { pub rgb: [f32;3] }

#[repr(C)]
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct EgretMaterialTint2D { pub light: [f32;4], pub dark: [f32;3] }
impl Default for EgretMaterialTint2D {
    fn default()->Self{ Self{light:[1.;4],dark:[0.;3]} }
}

/// The optional suffix is explicit and cannot carry a redundant neutral row.
pub(super) fn read_material(bytes:&mut &[u8])->Result<EgretMaterialTint2D,Error>{
    let (record,tail)=bytes.split_at_checked(28).ok_or(Error::Invalid)?;
    *bytes=tail;
    let values:[f32;7]=core::array::from_fn(|i|f32::from_bits(word(record,i*4)));
    if values.iter().any(|v|!(0.0..=1.0).contains(v)){return Err(Error::Invalid);}
    let [r, g, b, a, dr, dg, db] = values;
    let tint = EgretMaterialTint2D {
        light: [r, g, b, a],
        dark: [dr, dg, db],
    };
    if tint==EgretMaterialTint2D::default(){return Err(Error::Invalid);}
    Ok(tint)
}
