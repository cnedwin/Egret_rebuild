// SPDX-License-Identifier: Apache-2.0
//! The wire protocol accepts no file names. Only decimal request and frame
//! numbers enter a name, and no screenshot or frame replaces another file.
use super::Image;
use std::fs::OpenOptions;
use std::io::Write;
use std::path::Path;

const LIMIT: usize = 256 * 1024 * 1024;
const MAX_IMAGES: u32 = 600;

pub(super) fn save(dir: &Path, name: &str, image: Image, budget: Option<usize>) -> Result<usize, String> {
    let (width, height, pixels) = image?;
    if width == 0 || height == 0 || (width as u64 * height as u64).checked_mul(4) != Some(pixels.len() as u64) {
        return Err("Invalid RGBA image".into());
    }
    let mut data = Vec::new();
    let mut encoder = png::Encoder::new(&mut data, width, height);
    encoder.set_color(png::ColorType::Rgba);
    encoder.set_depth(png::BitDepth::Eight);
    encoder.set_source_srgb(png::SrgbRenderingIntent::Perceptual);
    let mut writer = encoder.write_header().map_err(|e| e.to_string())?;
    writer.write_image_data(&pixels).map_err(|e| e.to_string())?;
    writer.finish().map_err(|e| e.to_string())?;
    if budget.is_some_and(|remaining| data.len() > remaining) {
        return Err("Recording byte limit reached".into());
    }
    let file = dir.join(name);
    let mut out = OpenOptions::new().write(true).create_new(true).open(&file).map_err(|e| e.to_string())?;
    out.write_all(&data).and_then(|_| out.flush()).map_err(|e| e.to_string())?;
    Ok(data.len())
}

pub(super) struct Recording {
    id: u64,
    interval: u32,
    skip: u32,
    count: u32,
    bytes: usize,
    reason: Option<String>,
}

impl Recording {
    pub(super) fn new(id: u64, interval: u32) -> Self {
        Self { id, interval, skip: 0, count: 0, bytes: 0, reason: None }
    }

    pub(super) fn frame(&mut self, dir: &Path, capture: impl FnOnce() -> Image) {
        if self.reason.is_some() { return; }
        if self.skip != 0 {
            self.skip -= 1;
            return;
        }
        if self.count >= MAX_IMAGES {
            self.reason = Some("Recording frame limit reached".into());
            return;
        }
        let name = format!("record-{}-{}.png", self.id, self.count);
        match save(dir, &name, capture(), Some(LIMIT - self.bytes)) {
            Ok(bytes) => {
                self.skip = self.interval - 1;
                self.bytes += bytes;
                self.count += 1;
            }
            Err(reason) => self.reason = Some(reason),
        }
    }

    pub(super) fn summary(&self) -> String {
        let why = self.reason.as_deref().map_or_else(|| "null".to_string(), crate::json::quote);
        format!(",\"ok\":true,\"count\":{},\"truncated\":{},\"bytes\":{},\"reason\":{why}",
            self.count, self.reason.is_some(), self.bytes)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn frame_and_byte_limits_never_start_another_file() {
        let mut recording = Recording::new(7, 4);
        recording.count = MAX_IMAGES;
        recording.frame(Path::new(""), || panic!("frame after limit"));
        assert!(recording.reason.is_some());
        recording.frame(Path::new(""), || panic!("frame after truncation"));
        let mut recording = Recording::new(8, 1);
        recording.bytes = LIMIT;
        recording.frame(Path::new(""), || Ok((1, 1, vec![255; 4])));
        assert_eq!(recording.reason.as_deref(), Some("Recording byte limit reached"));
        assert_eq!(recording.count, 0);
    }
}
