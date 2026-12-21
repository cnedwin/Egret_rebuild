// SPDX-License-Identifier: Apache-2.0
//! The game's icon on its window. A Windows package's executable holds the
//! icon as icon group 1, which package.mjs writes; a window takes it from
//! there, and from the scene's PNG where the executable has none. macOS
//! takes a bundle's icon from the bundle.
use std::path::Path;

/// The edge of the icon a Linux window takes from the scene's PNG.
#[cfg(all(not(windows), not(target_os = "macos")))]
const WINDOW_EDGE: u32 = 64;

/// A square RGBA picture `from` pixels wide, made `to` pixels wide: each
/// pixel the mean of the pixels it covers, weighted by the area it covers,
/// with alpha premultiplied.
#[cfg_attr(target_os = "macos", allow(dead_code))]
pub fn shrink(pixels: &[u8], from: u32, to: u32) -> Vec<u8> {
    let (from, to) = (from as usize, to as usize);
    let scale = from as f64 / to as f64;
    let spans: Vec<Vec<(usize, f32)>> = (0..to)
        .map(|index| {
            let (start, end) = (index as f64 * scale, (index + 1) as f64 * scale);
            (start.floor() as usize..(end.ceil() as usize).min(from))
                .map(|pixel| (pixel, ((end.min(pixel as f64 + 1.0) - start.max(pixel as f64)) / scale) as f32))
                .filter(|&(_, weight)| weight > 0.0)
                .collect()
        })
        .collect();
    let source: Vec<f32> = pixels
        .chunks_exact(4)
        .flat_map(|pixel| {
            let alpha = pixel[3] as f32 / 255.0;
            [pixel[0] as f32 * alpha, pixel[1] as f32 * alpha, pixel[2] as f32 * alpha, alpha]
        })
        .collect();
    // Across, then down.
    let mut across = vec![0f32; from * to * 4];
    for y in 0..from {
        for (x, span) in spans.iter().enumerate() {
            for &(pixel, weight) in span {
                for c in 0..4 {
                    across[(y * to + x) * 4 + c] += source[(y * from + pixel) * 4 + c] * weight;
                }
            }
        }
    }
    let mut out = vec![0u8; to * to * 4];
    for (y, span) in spans.iter().enumerate() {
        for x in 0..to {
            let mut sum = [0f32; 4];
            for &(pixel, weight) in span {
                for (c, value) in sum.iter_mut().enumerate() {
                    *value += across[(pixel * to + x) * 4 + c] * weight;
                }
            }
            let at = (y * to + x) * 4;
            out[at + 3] = (sum[3] * 255.0).round().clamp(0.0, 255.0) as u8;
            if sum[3] > 0.0 {
                for c in 0..3 {
                    out[at + c] = (sum[c] / sum[3]).round().clamp(0.0, 255.0) as u8;
                }
            }
        }
    }
    out
}

/// The scene's PNG as a square picture; None for a file that cannot be
/// read or is not square.
#[cfg(not(target_os = "macos"))]
fn scene_picture(file: Option<&Path>) -> Option<crate::images::Image> {
    let image = crate::images::decode(&std::fs::read(file?).ok()?)?;
    (image.width == image.height).then_some(image)
}

/// The picture at most `edge` pixels wide, as a window's icon.
#[cfg(not(target_os = "macos"))]
fn icon_of(image: &crate::images::Image, edge: u32) -> Option<winit::window::Icon> {
    let edge = edge.clamp(1, image.width);
    let pixels = if edge == image.width { image.pixels.clone() } else { shrink(&image.pixels, image.width, edge) };
    winit::window::Icon::from_rgba(pixels, edge, edge).ok()
}

/// Give the window the game's icon: on Windows the executable's icon group 1
/// when it has one, at the sizes of the title bar and the taskbar for the
/// window's scale; otherwise the scene's PNG. A file that cannot be read
/// leaves the system's icon.
#[cfg(windows)]
pub fn show_on(window: &winit::window::Window, scene_icon: Option<&Path>) {
    use winit::platform::windows::{IconExtWindows, WindowExtWindows};
    use winit::window::Icon;
    let edge = |points: f64| (points * window.scale_factor()).round().max(1.0) as u32;
    let square = |side: u32| winit::dpi::PhysicalSize::new(side, side);
    if let Ok(small) = Icon::from_resource(1, Some(square(edge(16.0)))) {
        window.set_window_icon(Some(small));
        if let Ok(large) = Icon::from_resource(1, Some(square(edge(32.0)))) {
            window.set_taskbar_icon(Some(large));
        }
        return;
    }
    let Some(image) = scene_picture(scene_icon) else {
        return;
    };
    window.set_window_icon(icon_of(&image, edge(16.0)));
    window.set_taskbar_icon(icon_of(&image, edge(32.0)));
}

/// Give the window the scene's PNG as its icon, which X11 shows; Wayland
/// takes no icon from a window.
#[cfg(all(not(windows), not(target_os = "macos")))]
pub fn show_on(window: &winit::window::Window, scene_icon: Option<&Path>) {
    if let Some(image) = scene_picture(scene_icon) {
        window.set_window_icon(icon_of(&image, WINDOW_EDGE));
    }
}

/// A macOS bundle carries its icon in its Info.plist.
#[cfg(target_os = "macos")]
pub fn show_on(_window: &winit::window::Window, _scene_icon: Option<&Path>) {}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_picture_shrinks_to_the_mean_of_what_each_pixel_covers() {
        // A 4 x 4 picture of red and transparent columns becomes 2 x 2 half-covered red.
        let pixels: Vec<u8> = (0..16).flat_map(|i| if i % 2 == 0 { [255, 0, 0, 255] } else { [0, 255, 0, 0] }).collect();
        let small = shrink(&pixels, 4, 2);
        assert_eq!(small, [255, 0, 0, 128].repeat(4));
        // A solid colour stays that colour at any size.
        let solid = [10u8, 200, 30, 255].repeat(9 * 9);
        assert!(shrink(&solid, 9, 4).chunks_exact(4).all(|pixel| pixel == [10, 200, 30, 255]));
        assert_eq!(shrink(&solid, 9, 9), solid);
    }
}
