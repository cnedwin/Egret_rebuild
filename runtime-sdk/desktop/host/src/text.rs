// SPDX-License-Identifier: Apache-2.0
//! Whole-run text measurement and drawing for the shared run-raster contract,
//! plus the older fixed-cell glyph atlas. Shaping, font selection and fallback
//! come from cosmic-text over the platform's installed fonts; glyph outlines
//! are scaled and filled or stroked with swash. The game still owns layout:
//! every run is one line, positioned and compressed exactly as the iOS host
//! does with CoreText.
use std::collections::HashMap;
use std::fmt::Write as _;

use cosmic_text::{Attrs, Buffer, CacheKeyFlags, Family, FontSystem, LayoutGlyph, Metrics, Shaping, Style, Weight, Wrap};
use swash::scale::image::Content;
use swash::scale::{Render, ScaleContext, Scaler, Source, StrikeWith};
use swash::zeno::{Angle, Format, Join, Stroke, Transform, Vector};
use unicode_segmentation::UnicodeSegmentation;

use crate::json::{self, Value};

const MAX_RUNS: usize = 256;
const MAX_TEXT_UNITS: usize = 43690;
const MAX_JSON_BYTES: usize = 512 * 1024;
const MAX_PIXELS: usize = 1024 * 1024;

struct Run {
    text: String,
    family: String,
    size: f32,
    weight: u16,
    italic: bool,
    x: f32,
    y: f32,
    max_width: f32,
    stroke_width: f32,
    color: u32,
    stroke_color: u32,
}

#[derive(Default, Clone, Copy)]
struct Ink {
    left: f32,
    top: f32,
    right: f32,
    bottom: f32,
}

struct Line {
    width: f32,
    ascent: f32,
    descent: f32,
    glyphs: Vec<LayoutGlyph>,
}

fn well_formed(units: impl Iterator<Item = u16>, reject_nul: bool) -> bool {
    let mut pending_high = false;
    for unit in units {
        if pending_high {
            if !(0xdc00..=0xdfff).contains(&unit) {
                return false;
            }
            pending_high = false;
        } else if reject_nul && unit == 0 {
            return false;
        } else if (0xd800..=0xdbff).contains(&unit) {
            pending_high = true;
        } else if (0xdc00..=0xdfff).contains(&unit) {
            return false;
        }
    }
    !pending_high
}

fn utf16_len(text: &str) -> usize {
    text.encode_utf16().count()
}

fn number(value: Option<&Value>, min: f64, max: f64, integer: bool) -> Option<f64> {
    let n = value?.as_f64()?;
    (n.is_finite() && n >= min && n <= max && (!integer || n.floor() == n)).then_some(n)
}

/// The same bounded descriptor validation as the iOS host's `runsFromJSON`.
fn runs_from_json(text: &str, painted: bool) -> Option<Vec<Run>> {
    if text.is_empty() || text.len() > MAX_JSON_BYTES {
        return None;
    }
    let parsed = json::parse(text).ok()?;
    let items = parsed.as_array()?;
    if items.len() > MAX_RUNS {
        return None;
    }
    let mut total = 0usize;
    let mut runs = Vec::with_capacity(items.len());
    for item in items {
        let text = item.get("text")?.as_str()?;
        let family = item.get("fontFamily")?.as_str()?;
        let (text_units, family_units) = (utf16_len(text), utf16_len(family));
        if text_units > 4096 || family_units > 256 || family.is_empty() || text.contains('\0') || family.contains('\0') {
            return None;
        }
        let size = number(item.get("size"), 1.0, 512.0, false)?;
        let weight = number(item.get("weight"), 1.0, 1000.0, true)?;
        let italic = item.get("italic")?.as_bool()?;
        total += text_units + family_units;
        if total > MAX_TEXT_UNITS {
            return None;
        }
        let mut run = Run {
            text: text.to_string(), family: family.to_string(), size: size as f32, weight: weight as u16, italic,
            x: 0.0, y: 0.0, max_width: 0.0, stroke_width: 0.0, color: 0xff00_0000, stroke_color: 0xff00_0000,
        };
        if painted {
            run.x = number(item.get("x"), -4096.0, 4096.0, false)? as f32;
            run.y = number(item.get("y"), -4096.0, 4096.0, false)? as f32;
            run.max_width = number(item.get("maxWidth"), 0.0, 4096.0, false)? as f32;
            run.stroke_width = number(item.get("strokeWidth"), 0.0, 512.0, false)? as f32;
            run.color = number(item.get("color"), 0xff00_0000u32 as f64, 0xffff_ffffu32 as f64, true)? as u32;
            run.stroke_color = number(item.get("strokeColor"), 0xff00_0000u32 as f64, 0xffff_ffffu32 as f64, true)? as u32;
        }
        runs.push(run);
    }
    Some(runs)
}

/// Fake-bold strength in pixels, interpolated as browsers do: 1/24 of the
/// size at 9px and below, 1/32 at 36px and above.
fn embolden_strength(size: f32) -> f32 {
    let t = ((size - 9.0) / 27.0).clamp(0.0, 1.0);
    size * (1.0 / 24.0 + (1.0 / 32.0 - 1.0 / 24.0) * t) * 0.5
}

/// Installed CJK families in the order browsers fall back to them: macOS,
/// Windows, then the common Linux packages.
const CJK_SANS: [&str; 15] = ["PingFang SC", "Hiragino Sans GB", "Heiti SC", "STHeiti", "Microsoft YaHei",
    "Microsoft YaHei UI", "DengXian", "Noto Sans CJK SC", "Noto Sans SC", "Source Han Sans SC", "Source Han Sans CN",
    "WenQuanYi Micro Hei", "WenQuanYi Zen Hei", "SimHei", "Droid Sans Fallback"];
const CJK_SERIF: [&str; 8] = ["Songti SC", "STSong", "SimSun", "NSimSun", "Noto Serif CJK SC", "Noto Serif SC",
    "Source Han Serif SC", "Source Han Serif CN"];

/// Han, kana, bopomofo, CJK punctuation and full-width forms.
fn is_cjk(c: char) -> bool {
    matches!(c as u32, 0x2E80..=0x2FDF | 0x2FF0..=0x30FF | 0x3100..=0x312F | 0x3190..=0x33FF | 0x3400..=0x4DBF
        | 0x4E00..=0x9FFF | 0xF900..=0xFAFF | 0xFE30..=0xFE4F | 0xFF00..=0xFFEF | 0x20000..=0x3FFFF)
}

/// The CSS font-weight matching rule over the weights a family has.
fn nearest_weight(available: &[u16], want: u16) -> u16 {
    if available.is_empty() || available.contains(&want) {
        return want;
    }
    let below = available.iter().copied().filter(|&w| w < want).max();
    let above = available.iter().copied().filter(|&w| w > want).min();
    if (400..=500).contains(&want) {
        let up_to_500 = available.iter().copied().filter(|&w| w > want && w <= 500).min();
        return up_to_500.or(below).or(above).unwrap_or(want);
    }
    if want < 400 { below.or(above) } else { above.or(below) }.unwrap_or(want)
}

#[derive(Clone, Copy)]
struct FaceChoice {
    id: cosmic_text::fontdb::ID,
    weight: u16,
    italic: bool,
}

pub struct TextRaster {
    fonts: Option<FontSystem>,
    /// Lower-case installed family name to its exact spelling.
    families: HashMap<String, String>,
    /// The faces of each family looked up so far, by lower-case name.
    faces: HashMap<String, Vec<FaceChoice>>,
    /// Weight axes of the variable faces looked up so far.
    axes: HashMap<cosmic_text::fontdb::ID, Option<(f32, f32)>>,
    cjk_sans: Option<String>,
    cjk_serif: Option<String>,
    scale: ScaleContext,
    /// Font load time of the first request, reported once.
    pub load_ms: Option<f64>,
}

impl TextRaster {
    pub fn new() -> Self {
        Self { fonts: None, families: HashMap::new(), faces: HashMap::new(), axes: HashMap::new(), cjk_sans: None,
            cjk_serif: None, scale: ScaleContext::new(), load_ms: None }
    }

    /// Scan the installed fonts on first use, not at start.
    fn fonts(&mut self) -> &mut FontSystem {
        if self.fonts.is_none() {
            let started = std::time::Instant::now();
            let mut system = FontSystem::new();
            for face in system.db().faces() {
                for (name, _) in &face.families {
                    self.families.entry(name.to_lowercase()).or_insert_with(|| name.clone());
                }
            }
            let db = system.db_mut();
            // fontdb names Arial; keep it where present, as browsers do.
            let sans = ["Arial", "Helvetica", "Segoe UI", "Noto Sans", "DejaVu Sans", "Liberation Sans", "Open Sans"]
                .into_iter().find(|name| self.families.contains_key(&name.to_lowercase()));
            if let Some(name) = sans {
                db.set_sans_serif_family(self.families[&name.to_lowercase()].clone());
            }
            let serif = ["Times New Roman", "Times", "Noto Serif", "DejaVu Serif", "Liberation Serif"]
                .into_iter().find(|name| self.families.contains_key(&name.to_lowercase()));
            if let Some(name) = serif {
                db.set_serif_family(self.families[&name.to_lowercase()].clone());
            }
            let mono = ["Consolas", "Menlo", "Courier New", "Noto Sans Mono", "DejaVu Sans Mono", "Liberation Mono"]
                .into_iter().find(|name| self.families.contains_key(&name.to_lowercase()));
            if let Some(name) = mono {
                db.set_monospace_family(self.families[&name.to_lowercase()].clone());
            }
            let installed = |names: &[&str]| names.iter().find_map(|name| self.families.get(&name.to_lowercase()).cloned());
            self.cjk_sans = installed(&CJK_SANS);
            self.cjk_serif = installed(&CJK_SERIF).or_else(|| self.cjk_sans.clone());
            self.load_ms = Some(started.elapsed().as_secs_f64() * 1000.0);
            self.fonts = Some(system);
        }
        self.fonts.as_mut().expect("font system")
    }

    /// The first installed family of a CSS-style list, or a generic family.
    fn family<'a>(&'a self, list: &str) -> Family<'a> {
        for part in list.split(',') {
            let mut name = part.trim();
            if name.len() >= 2 && ((name.starts_with('\'') && name.ends_with('\'')) || (name.starts_with('"') && name.ends_with('"'))) {
                name = &name[1..name.len() - 1];
            }
            if name.is_empty() {
                continue;
            }
            match name.to_lowercase().as_str() {
                "sans-serif" | "system-ui" | "-apple-system" | "blinkmacsystemfont" | "ui-sans-serif" => return Family::SansSerif,
                "serif" | "ui-serif" => return Family::Serif,
                "monospace" | "ui-monospace" => return Family::Monospace,
                "cursive" => return Family::Cursive,
                "fantasy" => return Family::Fantasy,
                lower => {
                    if let Some(exact) = self.families.get(lower) {
                        return Family::Name(exact.as_str());
                    }
                }
            }
        }
        Family::SansSerif
    }

    /// The faces of one family, by any of its names.
    fn faces_of(&mut self, name: &str) -> Vec<FaceChoice> {
        let key = name.to_lowercase();
        if let Some(found) = self.faces.get(&key) {
            return found.clone();
        }
        let found: Vec<FaceChoice> = self.fonts.as_ref().map(|fonts| fonts.db().faces()
            .filter(|face| face.families.iter().any(|(family, _)| family.to_lowercase() == key))
            .map(|face| FaceChoice { id: face.id, weight: face.weight.0, italic: face.style != Style::Normal })
            .collect()).unwrap_or_default();
        self.faces.insert(key, found.clone());
        found
    }

    fn weight_axis(&mut self, face: &FaceChoice) -> Option<(f32, f32)> {
        if let Some(axis) = self.axes.get(&face.id) {
            return *axis;
        }
        let axis = self.fonts.as_mut().and_then(|fonts| fonts.get_font(face.id, Weight(face.weight))).and_then(|font| {
            font.as_swash().variations().find_by_tag(swash::Tag::from_be_bytes(*b"wght"))
                .map(|axis| (axis.min_value(), axis.max_value()))
        });
        self.axes.insert(face.id, axis);
        axis
    }

    /// The faces of the requested style, or every face when the family has none.
    fn styled(&mut self, name: &str, italic: bool) -> Vec<FaceChoice> {
        let faces = self.faces_of(name);
        let styled: Vec<FaceChoice> = faces.iter().copied().filter(|face| face.italic == italic).collect();
        if styled.is_empty() { faces } else { styled }
    }

    /// The weight a family can draw nearest to the request, as browsers pick
    /// a face: a missing bold stays in its family instead of moving to another.
    fn resolve_weight(&mut self, name: &str, want: u16, italic: bool) -> u16 {
        let faces = self.styled(name, italic);
        if faces.iter().any(|face| face.weight == want) {
            return want;
        }
        for face in &faces {
            if self.weight_axis(face).is_some_and(|(low, high)| (low..=high).contains(&f32::from(want))) {
                return want;
            }
        }
        nearest_weight(&faces.iter().map(|face| face.weight).collect::<Vec<_>>(), want)
    }

    /// Whether a family draws every CJK character of the text.
    fn covers(&mut self, name: &str, weight: u16, italic: bool, text: &str) -> bool {
        let faces = self.styled(name, italic);
        let Some(face) = faces.iter().min_by_key(|face| face.weight.abs_diff(weight)) else { return false };
        let Some(font) = self.fonts.as_mut().and_then(|fonts| fonts.get_font(face.id, Weight(face.weight))) else { return false };
        let map = font.as_swash().charmap();
        text.chars().filter(|c| is_cjk(*c)).all(|c| map.map(c) != 0)
    }

    /// One run in spans: CJK text the run's family lacks goes to the installed
    /// CJK family, and each span takes the nearest weight its family has.
    fn spans(&mut self, text: &str, family: &FamilyOwned, weight: u16, italic: bool) -> Vec<(std::ops::Range<usize>, String, u16)> {
        let base = match family {
            FamilyOwned::Name(name) => name.clone(),
            generic => match self.fonts.as_ref() {
                Some(fonts) => fonts.db().family_name(&generic.as_family()).to_string(),
                None => return Vec::new(),
            },
        };
        let cjk_family = if matches!(family, FamilyOwned::Serif) { self.cjk_serif.clone() } else { self.cjk_sans.clone() };
        // Spaces join the span before them.
        let mut parts: Vec<(std::ops::Range<usize>, bool)> = Vec::new();
        for (at, c) in text.char_indices() {
            let cjk = if c.is_whitespace() { parts.last().is_some_and(|part| part.1) } else { is_cjk(c) };
            match parts.last_mut() {
                Some(last) if last.1 == cjk => last.0.end = at + c.len_utf8(),
                _ => parts.push((at..at + c.len_utf8(), cjk)),
            }
        }
        let mut spans = Vec::with_capacity(parts.len());
        for (range, cjk) in parts {
            let name = match &cjk_family {
                Some(cjk_name) if cjk && !self.covers(&base, weight, italic, &text[range.clone()]) => cjk_name.clone(),
                _ => base.clone(),
            };
            let resolved = self.resolve_weight(&name, weight, italic);
            spans.push((range, name, resolved));
        }
        spans
    }

    /// Shape one run as a single unwrapped line.
    fn line(&mut self, text: &str, family: &str, size: f32, weight: u16, italic: bool) -> Option<Line> {
        self.fonts();
        let family = self.family(family);
        let family = match family {
            Family::Name(name) => FamilyOwned::Name(name.to_string()),
            Family::Serif => FamilyOwned::Serif,
            Family::Monospace => FamilyOwned::Monospace,
            Family::Cursive => FamilyOwned::Cursive,
            Family::Fantasy => FamilyOwned::Fantasy,
            Family::SansSerif => FamilyOwned::SansSerif,
        };
        // A run is one line: line breaks do not start another line here.
        let single: String = text.chars().filter(|c| !matches!(c, '\n' | '\r' | '\u{0b}' | '\u{0c}' | '\u{85}' | '\u{2028}' | '\u{2029}')).collect();
        let spans = self.spans(&single, &family, weight, italic);
        let style = if italic { Style::Italic } else { Style::Normal };
        let fonts = self.fonts.as_mut()?;
        let attrs = Attrs::new().family(family.as_family()).weight(Weight(weight)).style(style);
        let mut buffer = Buffer::new(fonts, Metrics::new(size, size * 1.2));
        buffer.set_wrap(Wrap::None);
        buffer.set_size(None, None);
        buffer.set_rich_text(spans.iter().map(|(range, name, resolved)|
            (&single[range.clone()], Attrs::new().family(Family::Name(name)).weight(Weight(*resolved)).style(style))),
            &attrs, Shaping::Advanced, None);
        let layout = buffer.line_layout(fonts, 0)?;
        let first = layout.first()?;
        let mut line = Line { width: first.w, ascent: first.max_ascent, descent: first.max_descent, glyphs: first.glyphs.clone() };
        if line.glyphs.is_empty() {
            // Empty runs keep the nominal metrics of the font they would use.
            let query = fontdb::Query { families: &[family.as_family(), Family::SansSerif], weight: Weight(weight),
                stretch: fontdb::Stretch::Normal, style: if italic { Style::Italic } else { Style::Normal } };
            if let Some(id) = fonts.db().query(&query) {
                if let Some(font) = fonts.get_font(id, Weight(weight)) {
                    let metrics = font.as_swash().metrics(&[]);
                    let scale = size / metrics.units_per_em.max(1) as f32;
                    line.ascent = metrics.ascent.abs() * scale;
                    line.descent = metrics.descent.abs() * scale;
                }
            }
        }
        (line.width.is_finite() && line.width >= 0.0 && line.ascent.is_finite() && line.descent.is_finite()).then_some(line)
    }

    fn scaler<'a>(scale: &'a mut ScaleContext, font: &'a cosmic_text::Font, glyph: &LayoutGlyph) -> Scaler<'a> {
        let swash = font.as_swash();
        let mut builder = scale.builder(swash).size(glyph.font_size).hint(false);
        if let Some(axis) = swash.variations().find_by_tag(swash::Tag::from_be_bytes(*b"wght")) {
            builder = builder.normalized_coords(swash.variations().normalized_coords([(
                swash::Tag::from_be_bytes(*b"wght"),
                f32::from(glyph.font_weight.0).clamp(axis.min_value(), axis.max_value()),
            )]));
        }
        builder.build()
    }

    /// Whether the face lacks the requested boldness and must be emboldened.
    fn fake_bold(&mut self, glyph: &LayoutGlyph, requested: u16) -> bool {
        let Some(fonts) = self.fonts.as_ref() else { return false };
        let face = fonts.db().face(glyph.font_id).map(|face| face.weight.0).unwrap_or(400);
        requested >= 600 && face + 150 < requested
    }

    /// Ink rectangle of one glyph around its origin, y down.
    fn glyph_ink(&mut self, glyph: &LayoutGlyph, bold: bool) -> Option<Ink> {
        let fonts = self.fonts.as_mut()?;
        let font = fonts.get_font(glyph.font_id, glyph.font_weight)?;
        let mut scaler = Self::scaler(&mut self.scale, &font, glyph);
        if let Some(mut outline) = scaler.scale_outline(glyph.glyph_id).or_else(|| scaler.scale_color_outline(glyph.glyph_id)) {
            if glyph.cache_key_flags.contains(CacheKeyFlags::FAKE_ITALIC) {
                outline.transform(&Transform::skew(Angle::from_degrees(14.0), Angle::from_degrees(0.0)));
            }
            if bold {
                let strength = embolden_strength(glyph.font_size);
                outline.embolden(strength, strength);
            }
            let bounds = outline.bounds();
            if bounds.min.x >= bounds.max.x || bounds.min.y >= bounds.max.y {
                return None;
            }
            return Some(Ink { left: bounds.min.x, top: -bounds.max.y, right: bounds.max.x, bottom: -bounds.min.y });
        }
        let image = Render::new(&[Source::ColorBitmap(StrikeWith::BestFit), Source::Bitmap(StrikeWith::BestFit)])
            .format(Format::Alpha).render(&mut scaler, glyph.glyph_id)?;
        let p = image.placement;
        (p.width > 0 && p.height > 0).then(|| Ink {
            left: p.left as f32, top: -p.top as f32, right: (p.left + p.width as i32) as f32, bottom: (p.height as i32 - p.top) as f32,
        })
    }

    fn measure(&mut self, json: &str, want_ink: bool) -> Option<String> {
        let runs = runs_from_json(json, false)?;
        let mut out = String::from("[");
        for (index, run) in runs.iter().enumerate() {
            let line = self.line(&run.text, &run.family, run.size, run.weight, run.italic)?;
            if index > 0 {
                out.push(',');
            }
            if !want_ink {
                write!(out, "{}", line.width as f64).ok()?;
                continue;
            }
            let mut ink: Option<Ink> = None;
            for glyph in &line.glyphs {
                let bold = self.fake_bold(glyph, run.weight);
                let Some(g) = self.glyph_ink(glyph, bold) else { continue };
                let (x, y) = (glyph.x + glyph.font_size * glyph.x_offset, glyph.y - glyph.font_size * glyph.y_offset);
                let placed = Ink { left: x + g.left, top: y + g.top, right: x + g.right, bottom: y + g.bottom };
                ink = Some(match ink {
                    None => placed,
                    Some(a) => Ink { left: a.left.min(placed.left), top: a.top.min(placed.top),
                        right: a.right.max(placed.right), bottom: a.bottom.max(placed.bottom) },
                });
            }
            let ink = ink.unwrap_or_default();
            if ![ink.left, ink.top, ink.right, ink.bottom].iter().all(|v| v.is_finite()) {
                return None;
            }
            write!(out, "{{\"width\":{},\"ascent\":{},\"descent\":{},\"left\":{},\"right\":{},\"top\":{},\"bottom\":{}}}",
                line.width as f64, line.ascent as f64, line.descent as f64, ink.left as f64, ink.right as f64,
                ink.top as f64, ink.bottom as f64).ok()?;
        }
        out.push(']');
        Some(out)
    }

    pub fn measure_runs(&mut self, json: &str) -> Option<String> {
        self.measure(json, false)
    }

    pub fn measure_ink_runs(&mut self, json: &str) -> Option<String> {
        self.measure(json, true)
    }

    /// Fill or stroke one glyph into a premultiplied RGBA canvas.
    #[allow(clippy::too_many_arguments)]
    fn paint_glyph(&mut self, canvas: &mut Canvas, glyph: &LayoutGlyph, pen_x: f32, pen_y: f32, compress: f32,
        bold: bool, stroke: Option<f32>, color: u32) -> Option<()> {
        let fonts = self.fonts.as_mut()?;
        let font = fonts.get_font(glyph.font_id, glyph.font_weight)?;
        let mut scaler = Self::scaler(&mut self.scale, &font, glyph);
        let mut transform = if glyph.cache_key_flags.contains(CacheKeyFlags::FAKE_ITALIC) {
            Some(Transform::skew(Angle::from_degrees(14.0), Angle::from_degrees(0.0)))
        } else { None };
        if compress < 1.0 {
            transform = Some(transform.unwrap_or(Transform::IDENTITY).then_scale(compress, 1.0));
        }
        let origin_x = pen_x.floor();
        let origin_y = pen_y.round();
        let sources: &[Source] = if stroke.is_some() {
            &[Source::Outline]
        } else {
            &[Source::ColorOutline(0), Source::ColorBitmap(StrikeWith::BestFit), Source::Outline]
        };
        let mut render = Render::new(sources);
        render.format(Format::Alpha).offset(Vector::new(pen_x - origin_x, 0.0)).transform(transform);
        if bold {
            render.embolden(embolden_strength(glyph.font_size));
        }
        if let Some(width) = stroke {
            let mut pen = Stroke::new(width * 2.0);
            pen.join(Join::Round);
            render.style(pen);
        }
        let Some(image) = render.render(&mut scaler, glyph.glyph_id) else { return Some(()) };
        let p = image.placement;
        let left = origin_x as i32 + p.left;
        let top = origin_y as i32 - p.top;
        match image.content {
            Content::Mask => canvas.blend_mask(left, top, p.width, p.height, &image.data, color),
            Content::Color => canvas.blend_color(left, top, p.width, p.height, &image.data),
            Content::SubpixelMask => {}
        }
        Some(())
    }

    pub fn draw_runs(&mut self, width: u32, height: u32, json: &str) -> Option<Vec<u8>> {
        let (w, h) = (width as usize, height as usize);
        if w == 0 || h == 0 || w > 4096 || h > 4096 || w * h > MAX_PIXELS {
            return None;
        }
        let runs = runs_from_json(json, true)?;
        let mut canvas = Canvas { width: w, height: h, pixels: vec![0u8; w * h * 4], clip: None };
        for run in &runs {
            if run.text.is_empty() || run.max_width == 0.0 {
                continue;
            }
            let line = self.line(&run.text, &run.family, run.size, run.weight, run.italic)?;
            if line.width <= 0.0 {
                continue;
            }
            // Public y is the logical top; glyphs hang from the alphabetic
            // baseline and compress horizontally to fit the maximum width.
            let compress = (run.max_width / line.width).min(1.0);
            let baseline = run.y + line.ascent;
            let passes: &[(Option<f32>, u32)] = if run.stroke_width > 0.0 {
                &[(Some(run.stroke_width), run.stroke_color), (None, run.color)]
            } else {
                &[(None, run.color)]
            };
            for &(stroke, color) in passes {
                for glyph in &line.glyphs {
                    let bold = self.fake_bold(glyph, run.weight);
                    let pen_x = run.x + (glyph.x + glyph.font_size * glyph.x_offset) * compress;
                    let pen_y = baseline + glyph.y - glyph.font_size * glyph.y_offset;
                    self.paint_glyph(&mut canvas, glyph, pen_x, pen_y, compress, bold, stroke, color)?;
                }
            }
        }
        // The shared atlas contract is straight RGBA8 with transparent texels zero.
        for texel in canvas.pixels.chunks_exact_mut(4) {
            let alpha = texel[3] as u32;
            for channel in &mut texel[..3] {
                *channel = if alpha == 0 { 0 } else { ((*channel as u32 * 255 + alpha / 2) / alpha).min(255) as u8 };
            }
        }
        Some(canvas.pixels)
    }

    /// Fixed-cell coverage atlas followed by one advance byte per scalar, the
    /// layout `createGlyphRasterizer` allocates.
    pub fn rasterize_glyphs(&mut self, characters: &str, cell: i32, size: i32, target: &mut [u8]) -> bool {
        let units = utf16_len(characters);
        if units == 0 || units > 2048 || !(8..=64).contains(&cell) || size < 1 || size > cell - 2 {
            return false;
        }
        let scalars: Vec<char> = characters.chars().collect();
        if scalars.len() > 1024 {
            return false;
        }
        let (cell_u, count) = (cell as usize, scalars.len());
        let columns = count.min(32);
        let (width, height) = (columns * cell_u, count.div_ceil(columns) * cell_u);
        if target.len() != width * height + count {
            return false;
        }
        target.fill(0);
        self.fonts();
        let family = if self.families.contains_key("pingfang sc") { "PingFang SC" } else { "sans-serif" };
        let mut canvas = Canvas { width, height, pixels: vec![0u8; width * height * 4], clip: None };
        let mut advances = vec![0u8; count];
        for (i, scalar) in scalars.iter().enumerate() {
            let mut text = [0u8; 4];
            let Some(line) = self.line(scalar.encode_utf8(&mut text), family, size as f32, 400, false) else { return false };
            advances[i] = (line.width.ceil().max(0.0) as usize).min(cell_u) as u8;
            let (x, top) = ((i % columns) * cell_u, (i / columns) * cell_u);
            canvas.clip = Some((x, top, cell_u, cell_u));
            let baseline = top as f32 + ((cell - size) as f32 * 0.5 + size as f32 * 0.90).round();
            for glyph in &line.glyphs {
                let pen_x = x as f32 + 2.0 + glyph.x + glyph.font_size * glyph.x_offset;
                if self.paint_glyph(&mut canvas, glyph, pen_x, baseline, 1.0, false, None, 0xffff_ffff).is_none() {
                    return false;
                }
            }
        }
        for (coverage, texel) in target[..width * height].iter_mut().zip(canvas.pixels.chunks_exact(4)) {
            *coverage = texel[3];
        }
        target[width * height..].copy_from_slice(&advances);
        true
    }
}

/// Owned copy of the family choice, so the font system can be borrowed mutably.
enum FamilyOwned {
    Name(String),
    Serif,
    SansSerif,
    Monospace,
    Cursive,
    Fantasy,
}

impl FamilyOwned {
    fn as_family(&self) -> Family<'_> {
        match self {
            Self::Name(name) => Family::Name(name),
            Self::Serif => Family::Serif,
            Self::SansSerif => Family::SansSerif,
            Self::Monospace => Family::Monospace,
            Self::Cursive => Family::Cursive,
            Self::Fantasy => Family::Fantasy,
        }
    }
}

struct Canvas {
    width: usize,
    height: usize,
    /// Premultiplied sRGB RGBA8.
    pixels: Vec<u8>,
    /// Optional clip rectangle: x, y, width, height.
    clip: Option<(usize, usize, usize, usize)>,
}

impl Canvas {
    fn bounds(&self) -> (i32, i32, i32, i32) {
        match self.clip {
            Some((x, y, w, h)) => (x as i32, y as i32, (x + w).min(self.width) as i32, (y + h).min(self.height) as i32),
            None => (0, 0, self.width as i32, self.height as i32),
        }
    }

    fn over(&mut self, x: i32, y: i32, rgba: [u32; 4]) {
        let at = (y as usize * self.width + x as usize) * 4;
        let inverse = 255 - rgba[3];
        for c in 0..4 {
            let dst = self.pixels[at + c] as u32;
            self.pixels[at + c] = (rgba[c] + (dst * inverse + 127) / 255).min(255) as u8;
        }
    }

    fn blend_mask(&mut self, left: i32, top: i32, w: u32, h: u32, data: &[u8], color: u32) {
        let (x0, y0, x1, y1) = self.bounds();
        let rgb = [(color >> 16) & 255, (color >> 8) & 255, color & 255];
        for row in 0..h as i32 {
            let y = top + row;
            if y < y0 || y >= y1 {
                continue;
            }
            for column in 0..w as i32 {
                let x = left + column;
                if x < x0 || x >= x1 {
                    continue;
                }
                let a = data[(row * w as i32 + column) as usize] as u32;
                if a == 0 {
                    continue;
                }
                self.over(x, y, [(rgb[0] * a + 127) / 255, (rgb[1] * a + 127) / 255, (rgb[2] * a + 127) / 255, a]);
            }
        }
    }

    fn blend_color(&mut self, left: i32, top: i32, w: u32, h: u32, data: &[u8]) {
        let (x0, y0, x1, y1) = self.bounds();
        for row in 0..h as i32 {
            let y = top + row;
            if y < y0 || y >= y1 {
                continue;
            }
            for column in 0..w as i32 {
                let x = left + column;
                if x < x0 || x >= x1 {
                    continue;
                }
                let at = ((row * w as i32 + column) * 4) as usize;
                let a = data[at + 3] as u32;
                if a == 0 {
                    continue;
                }
                let premultiply = |c: u8| (c as u32 * a + 127) / 255;
                self.over(x, y, [premultiply(data[at]), premultiply(data[at + 1]), premultiply(data[at + 2]), a]);
            }
        }
    }
}

/// UTF-16 end offsets of extended grapheme clusters, or None for ill-formed
/// or oversized text.
pub fn grapheme_ends(units: &[u16]) -> Option<Vec<usize>> {
    if units.len() > 8192 || !well_formed(units.iter().copied(), false) {
        return None;
    }
    let text = String::from_utf16(units).ok()?;
    let mut ends = Vec::new();
    let mut at = 0usize;
    for cluster in text.graphemes(true) {
        at += utf16_len(cluster);
        ends.push(at);
    }
    Some(ends)
}
