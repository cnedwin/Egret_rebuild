// SPDX-License-Identifier: Apache-2.0
//! Pixel conformance against the shared 2D project corpora that the iOS Metal
//! check (runtime-sdk/ios/check-metal-project.mjs) writes. Every probe is an
//! independent expected sRGB value with its own tolerance; World3D cases are
//! outside this host's scope and are skipped.
use crate::gpu::Stage;
use crate::json::{self, Value};
use crate::render2d::{read_texture, Renderer2D, STAGE_FORMAT};
use std::path::Path;

struct Context<'a> {
    dir: &'a Path,
    device: &'a wgpu::Device,
    queue: &'a wgpu::Queue,
    renderer: Renderer2D,
    probes: usize,
}

fn load(dir: &Path, name: &str) -> Result<Vec<u8>, String> {
    std::fs::read(dir.join(name)).map_err(|error| format!("{name}: {error}"))
}

fn manifest(dir: &Path, name: &str) -> Result<Option<Value>, String> {
    match std::fs::read_to_string(dir.join(name)) {
        Ok(text) => json::parse(&text).map(Some).map_err(|error| format!("{name}: {error}")),
        Err(_) => Ok(None),
    }
}

fn number(value: &Value, key: &str) -> Result<u32, String> {
    value.get(key).and_then(Value::as_f64).map(|n| n as u32).ok_or_else(|| format!("missing {key}"))
}

fn flag(value: &Value, key: &str) -> bool {
    value.get(key).and_then(Value::as_bool).unwrap_or(false)
}

fn text<'v>(value: &'v Value, key: &str) -> Result<&'v str, String> {
    value.get(key).and_then(Value::as_str).ok_or_else(|| format!("missing {key}"))
}

impl Context<'_> {
    fn draw(&mut self, packet: &[u8], width: u32, height: u32) -> Result<Vec<u8>, String> {
        let stage = Stage::new(self.device, width, height, STAGE_FORMAT);
        let mut encoder = self.device.create_command_encoder(&Default::default());
        self.renderer.encode(packet, &stage.view, width, height, &mut encoder)?;
        self.queue.submit([encoder.finish()]);
        Ok(read_texture(self.device, self.queue, &stage.texture))
    }

    fn draw_named(&mut self, name: &str, width: u32, height: u32) -> Result<Vec<u8>, String> {
        let packet = load(self.dir, &format!("{name}.bin"))?;
        self.draw(&packet, width, height).map_err(|error| format!("{name}: {error}"))
    }

    fn upload(&mut self, page: &Value, wide: &str, high: &str) -> Result<(), String> {
        let slot = number(page, "slot")?;
        let (width, height) = (number(page, wide)?, number(page, high)?);
        let pixels = load(self.dir, text(page, "file")?)?;
        if self.renderer.upload(slot, width, height, &pixels, false, false) { Ok(()) } else { Err(format!("page {slot} refused")) }
    }

    fn check(&mut self, name: &str, pixels: &[u8], width: u32, height: u32, probes: &[Value]) -> Result<(), String> {
        for probe in probes {
            let p: Vec<i64> = probe.as_array().ok_or("probe")?.iter().map(|v| v.as_f64().unwrap_or(-1.0) as i64).collect();
            let (x, y, tolerance) = (p[0], p[1], p[5]);
            if x < 0 || y < 0 || x >= width as i64 || y >= height as i64 {
                return Err(format!("{name}: probe outside target"));
            }
            let at = ((y as u32 * width + x as u32) * 4) as usize;
            let read = &pixels[at..at + 4];
            if (0..3).any(|c| (read[c] as i64 - p[2 + c]).abs() > tolerance) || read[3] != 255 {
                return Err(format!("{name}: ({x},{y}) expected {:?} ±{tolerance}, read RGBA {:?}", &p[2..5], read));
            }
            self.probes += 1;
        }
        Ok(())
    }
}

/// The base corpus: EGR2 through EGR6, including effect groups and filters.
fn project_cases(context: &mut Context, cases: &[Value]) -> Result<usize, String> {
    let mut count = 0;
    for test in cases {
        let name = text(test, "name")?;
        let (width, height) = (number(test, "width")?, number(test, "height")?);
        let pages = test.get("pages").and_then(Value::as_array).unwrap_or(&[]);
        for page in pages {
            context.upload(page, "w", "h")?;
        }
        let pixels = context.draw_named(name, width, height)?;
        context.check(name, &pixels, width, height, test.get("probes").and_then(Value::as_array).unwrap_or(&[]))?;
        if !pages.is_empty() {
            context.renderer.release_all();
            if context.draw_named(name, width, height).is_ok() {
                return Err(format!("{name}: accepted a retired page"));
            }
        }
        count += 1;
    }
    context.renderer.release_all();
    Ok(count)
}

fn mask_cases(context: &mut Context, cases: &[Value]) -> Result<usize, String> {
    let mut count = 0;
    for test in cases {
        if flag(test, "world") {
            continue;
        }
        let name = text(test, "name")?;
        let (width, height) = (number(test, "width")?, number(test, "height")?);
        let (page_width, page_height) = (number(test, "pageWidth")?, number(test, "pageHeight")?);
        let mask = load(context.dir, text(test, "file")?)?;
        if !context.renderer.upload(1, page_width, page_height, &mask, false, false) {
            return Err(format!("{name}: mask page refused"));
        }
        let first = context.draw_named(name, width, height)?;
        context.check(name, &first, width, height, test.get("probes").and_then(Value::as_array).unwrap_or(&[]))?;
        if flag(test, "replacement") {
            // Replacing the resident mask must change the unchanged command's result.
            let empty = load(context.dir, "effect-mask-empty.rgba")?;
            if !context.renderer.upload(1, page_width, page_height, &empty, false, false) {
                return Err(format!("{name}: empty mask refused"));
            }
            let blank = context.draw_named(name, width, height)?;
            if blank == first || blank.chunks(4).any(|p| p != [0, 0, 0, 255]) {
                return Err(format!("{name}: replaced mask did not clear the effect"));
            }
            context.renderer.release(1);
            if context.draw_named(name, width, height).is_ok() {
                return Err(format!("{name}: drew with a released mask"));
            }
            context.renderer.upload(1, page_width, page_height, &mask, false, false);
            if context.draw_named(name, width, height)? != first {
                return Err(format!("{name}: restored mask differs"));
            }
        }
        context.renderer.release_all();
        count += 1;
    }
    Ok(count)
}

/// EGR7 affine clips and EGR8 Spine tint share one manifest shape.
fn physical_cases(context: &mut Context, dir: &Path, cases: &[Value], legacy: &str, after: &str)
    -> Result<usize, String> {
    let mut count = 0;
    let mut legacy_image: Option<Vec<u8>> = None;
    for test in cases {
        if flag(test, "world") {
            continue;
        }
        let name = text(test, "name")?;
        let physical = test.get("physical").and_then(Value::as_array).ok_or("physical")?;
        let width = physical[0].as_f64().ok_or("width")? as u32;
        let height = physical[1].as_f64().ok_or("height")? as u32;
        let pages = test.get("pages").and_then(Value::as_array).unwrap_or(&[]);
        for page in pages {
            context.upload(page, "width", "height")?;
        }
        let actual = context.draw_named(name, width, height)?;
        context.check(name, &actual, width, height, test.get("expected").and_then(Value::as_array).unwrap_or(&[]))?;
        if name == legacy {
            legacy_image = Some(actual.clone());
        }
        if name == after {
            // An older packet must not inherit the newer frame's clip or tint state.
            let again = context.draw_named(legacy, width, height)?;
            if legacy_image.as_ref() != Some(&again) {
                return Err(format!("{legacy}: changed after {after}"));
            }
        }
        if name == "effect" && dir.join("blur-single-texel.bin").exists() {
            let image = context.draw(&load(dir, "blur-single-texel.bin")?, 8, 8)?;
            let at = (3 * 8 + 3) * 4;
            if (0..3).any(|c| (image[at + c] as i32 - 94).abs() > 2) {
                return Err("blur-single-texel: changed after an affine effect".into());
            }
        }
        if flag(test, "recover") {
            context.renderer.release_all();
            for page in pages {
                context.upload(page, "width", "height")?;
            }
            if context.draw_named(&format!("{name}.recover"), width, height)? != actual {
                return Err(format!("{name}: recovery differs"));
            }
        }
        context.renderer.release_all();
        count += 1;
    }
    Ok(count)
}

/// EGR9: objects and filters with custom shaders. A renderer that is given the descriptions of another one, as after the
/// graphics card was lost, draws the same.
fn shader_cases(context: &mut Context, cases: &[Value]) -> Result<usize, String> {
    let mut images: Vec<(&str, Vec<u8>)> = Vec::new();
    for test in cases {
        let name = text(test, "name")?;
        let physical = test.get("physical").and_then(Value::as_array).ok_or("physical")?;
        let (width, height) = (physical[0].as_f64().ok_or("width")? as u32, physical[1].as_f64().ok_or("height")? as u32);
        let pages = test.get("pages").and_then(Value::as_array).unwrap_or(&[]);
        for program in test.get("programs").and_then(|all| all.get("wgsl")).and_then(Value::as_array).unwrap_or(&[]) {
            context.renderer.shaders().register(number(program, "number")?, text(program, "text")?)?;
        }
        for page in pages {
            context.upload(page, "width", "height")?;
        }
        if flag(test, "world") {
            if context.device.limits().max_storage_buffers_per_shader_stage == 0 {
                return Err(format!("{name}: this graphics card draws no World3D"));
            }
            context.renderer.enable_world(crate::pipelines::Library::open(context.device, STAGE_FORMAT, false));
        }
        let actual = context.draw_named(name, width, height)?;
        for (id, _) in context.renderer.shaders().descriptions() {
            let log = context.renderer.shaders().log(id);
            if !log.contains("no such shader") {
                return Err(format!("{name}: {log}"));
            }
        }
        context.check(name, &actual, width, height, test.get("expected").and_then(Value::as_array).unwrap_or(&[]))?;
        if let Some(like) = test.get("like").and_then(Value::as_str) {
            let other = &images.iter().find(|(name, _)| *name == like).ok_or("missing case to compare with")?.1;
            if let Some(at) = (0..actual.len()).find(|&i| actual[i].abs_diff(other[i]) > 1) {
                let pixel = at / 4;
                return Err(format!("{name}: ({},{}) is {:?}, and {:?} in {like}", pixel as u32 % width, pixel as u32 / width,
                    &actual[pixel * 4..pixel * 4 + 4], &other[pixel * 4..pixel * 4 + 4]));
            }
        }
        let descriptions = context.renderer.shaders().descriptions();
        context.renderer = Renderer2D::new(context.device.clone(), context.queue.clone(), STAGE_FORMAT, false);
        context.renderer.adopt_shaders(descriptions)?;
        if flag(test, "world") {
            context.renderer.enable_world(crate::pipelines::Library::open(context.device, STAGE_FORMAT, false));
        }
        for page in pages {
            context.upload(page, "width", "height")?;
        }
        if context.draw_named(name, width, height)? != actual {
            return Err(format!("{name}: another renderer with the same shaders draws something else"));
        }
        context.renderer = Renderer2D::new(context.device.clone(), context.queue.clone(), STAGE_FORMAT, true);
        images.push((name, actual));
    }
    Ok(cases.len())
}

pub fn run(dir: &Path, device: &wgpu::Device, queue: &wgpu::Queue) -> Result<String, String> {
    let mut lines = Vec::new();
    let mut context = Context { dir, device, queue, renderer: Renderer2D::new(device.clone(), queue.clone(), STAGE_FORMAT, true), probes: 0 };
    if let Some(Value::Array(cases)) = manifest(dir, "cases.json")? {
        let before = context.probes;
        let count = project_cases(&mut context, &cases)?;
        lines.push(format!("{count} project frames, {} probes", context.probes - before));
    }
    if let Some(Value::Array(cases)) = manifest(dir, "effect-masks.json")? {
        let before = context.probes;
        let count = mask_cases(&mut context, &cases)?;
        lines.push(format!("{count} alpha-mask frames, {} probes", context.probes - before));
    }
    if let Some(value) = manifest(dir, "project-affine-clips.json")? {
        let before = context.probes;
        let cases = value.get("cases").and_then(Value::as_array).ok_or("affine cases")?;
        let count = physical_cases(&mut context, dir, cases, "axis", "rotated")?;
        lines.push(format!("{count} affine-clip frames, {} probes", context.probes - before));
    }
    if let Some(value) = manifest(dir, "project-shaders.json")? {
        let before = context.probes;
        let cases = value.get("cases").and_then(Value::as_array).ok_or("shader cases")?;
        let count = shader_cases(&mut context, cases)?;
        lines.push(format!("{count} custom-shader frames, {} probes", context.probes - before));
    }
    let tint = dir.join("spine-tint");
    if let Some(value) = manifest(&tint, "project-spine-tint.json")? {
        let before = context.probes;
        let cases = value.get("cases").and_then(Value::as_array).ok_or("tint cases")?;
        let mut tinted = Context { dir: &tint, device, queue, renderer: Renderer2D::new(device.clone(), queue.clone(), STAGE_FORMAT, true), probes: 0 };
        let count = physical_cases(&mut tinted, &tint, cases, "neutral", "both")?;
        context.probes += tinted.probes;
        lines.push(format!("{count} Spine two-color frames, {} probes", context.probes - before));
    }
    if lines.is_empty() {
        return Err(format!("no 2D corpus in {}", dir.display()));
    }
    lines.push(format!("{} probes passed", context.probes));
    Ok(lines.join("\n"))
}
