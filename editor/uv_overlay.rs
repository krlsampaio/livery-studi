//! Livery Studio: the 3D model's UV map drawn over the canvas, following zoom, pan and rotation.
//! Paint only: it is no layer, so it never reaches the picture, the model or a saved file.

use std::collections::{HashMap, HashSet};
use std::sync::{Mutex, PoisonError};

use craft::behavior::CanvasView;
use craft::behavior::kurbo::Point;
use egui::{Color32, ColorImage, Pos2, Rect, TextureHandle, TextureOptions};
use photocraft_geom::Rect as DRect;

/// Lines as `x0, y0, x1, y1` in 0..1 of the document, y down.
#[derive(Default)]
struct Uv {
    /// Edges around the pieces.
    border: Vec<[f32; 4]>,
    /// Every other edge of the mesh.
    inner: Vec<[f32; 4]>,
    version: u64,
    on: bool,
    /// Documents that aren't textures (loose art placed on the model).
    hidden: HashSet<u64>,
    /// The picture of the lines per document, redrawn only when the view or the lines change: a car has hundreds of
    /// thousands of edges, too many to send again on every frame of a stroke.
    drawn: HashMap<u64, (Key, TextureHandle)>,
}

/// What a picture was drawn for: the lines, the pixels it covers and where the document's corners fall.
type Key = (u64, [usize; 2], [u32; 6]);

static UV: Mutex<Option<Uv>> = Mutex::new(None);
const BORDER: [f32; 3] = [55.0, 142.0, 240.0];
/// Most a line inside the pieces covers, so the art stays readable where the mesh is dense.
const INNER_ALPHA: f32 = 0.5;

pub fn set_lines(border: &[f32], inner: &[f32]) {
    let lines = |v: &[f32]| v.as_chunks::<4>().0.to_vec();
    let mut uv = UV.lock().unwrap_or_else(PoisonError::into_inner);
    let uv = uv.get_or_insert_with(Uv::default);
    uv.border = lines(border);
    uv.inner = lines(inner);
    uv.version = uv.version.wrapping_add(1);
}

pub fn set_shown(on: bool, hidden: HashSet<u64>) {
    let mut uv = UV.lock().unwrap_or_else(PoisonError::into_inner);
    let uv = uv.get_or_insert_with(Uv::default);
    uv.on = on;
    uv.hidden = hidden;
}

/// Coverage of the lines over a picture, in 0..1. Lines that cross keep the larger value instead of adding up.
struct Ink {
    w: usize,
    h: usize,
    px: Vec<f32>,
}

impl Ink {
    fn dot(&mut self, x: i32, y: i32, a: f32) {
        if let (Ok(x), Ok(y)) = (usize::try_from(x), usize::try_from(y))
            && x < self.w
            && let Some(p) = self.px.get_mut(y.saturating_mul(self.w).saturating_add(x))
        {
            *p = p.max(a);
        }
    }

    /// A one pixel wide antialiased line. An edge shorter than a pixel still leaves its dot.
    fn line(&mut self, a: Pos2, b: Pos2, alpha: f32) {
        let Some((a, b)) = clip(a, b, self.w as f32, self.h as f32) else { return };
        let d = b - a;
        let steep = d.y.abs() > d.x.abs();
        let long = if steep { d.y } else { d.x };
        let steps = long.abs().ceil().max(1.0);
        for i in 0..=steps as u32 {
            let p = a + d * (i as f32 / steps);
            let (along, across) = if steep { (p.y, p.x) } else { (p.x, p.y) };
            let across = across - 0.5;
            let (at, low) = (along.floor() as i32, across.floor());
            let high = across - low;
            for (o, c) in [(low as i32, 1.0 - high), (low as i32 + 1, high)] {
                let (x, y) = if steep { (o, at) } else { (at, o) };
                self.dot(x, y, c * alpha);
            }
        }
    }
}

/// The part of a line inside `0..w`, `0..h` (Liang-Barsky).
fn clip(a: Pos2, b: Pos2, w: f32, h: f32) -> Option<(Pos2, Pos2)> {
    let d = b - a;
    let (mut t0, mut t1) = (0.0f32, 1.0f32);
    for (p, q) in [(-d.x, a.x), (d.x, w - a.x), (-d.y, a.y), (d.y, h - a.y)] {
        if p == 0.0 {
            if q < 0.0 {
                return None;
            }
        } else if p < 0.0 {
            t0 = t0.max(q / p);
        } else {
            t1 = t1.min(q / p);
        }
    }
    (t0 <= t1).then(|| (a + d * t0, a + d * t1))
}

fn picture(uv: &Uv, w: usize, h: usize, at: impl Fn(f32, f32) -> Pos2) -> ColorImage {
    let mut ink = Ink { w, h, px: vec![0.0; w.saturating_mul(h)] };
    for &[x0, y0, x1, y1] in &uv.inner {
        ink.line(at(x0, y0), at(x1, y1), INNER_ALPHA);
    }
    for &[x0, y0, x1, y1] in &uv.border {
        let (a, b) = (at(x0, y0), at(x1, y1));
        let n = (b - a).normalized().rot90() * 0.5;
        ink.line(a + n, b + n, 1.0);
        ink.line(a - n, b - n, 1.0);
    }
    let mut image = ColorImage::filled([w, h], Color32::TRANSPARENT);
    for (o, &a) in image.pixels.iter_mut().zip(&ink.px) {
        if a > 0.0 {
            let c = BORDER.map(|c| (c * a) as u8);
            *o = Color32::from_rgba_premultiplied(c[0], c[1], c[2], (a * 255.0) as u8);
        }
    }
    image
}

pub(crate) fn show(ui: &egui::Ui, rect: Rect, view: &CanvasView, doc: u64, bounds: DRect) {
    let mut uv = UV.lock().unwrap_or_else(PoisonError::into_inner);
    let Some(uv) = uv.as_mut().filter(|u| u.on && !u.hidden.contains(&doc) && !(u.border.is_empty() && u.inner.is_empty())) else { return };
    let scale = ui.ctx().pixels_per_point();
    let size = [(rect.width() * scale).ceil() as usize, (rect.height() * scale).ceil() as usize];
    if size.iter().any(|&s| s == 0 || s > 8192) {
        return;
    }
    // The view is affine: three corners of the document give the place of every point.
    let corner = |x: i32, y: i32| (view.to_screen(Point::new(f64::from(x), f64::from(y))) - rect.min) * scale;
    let origin = corner(bounds.x0, bounds.y0);
    let (right, down) = (corner(bounds.x1, bounds.y0) - origin, corner(bounds.x0, bounds.y1) - origin);
    let key = (uv.version, size, [origin.x, origin.y, right.x, right.y, down.x, down.y].map(f32::to_bits));
    if uv.drawn.get(&doc).is_none_or(|(k, _)| *k != key) {
        let image = picture(uv, size[0], size[1], |x, y| (origin + right * x + down * y).to_pos2());
        if uv.drawn.len() > 3 {
            uv.drawn.retain(|d, _| *d == doc);
        }
        if let Some((k, texture)) = uv.drawn.get_mut(&doc) {
            texture.set(image, TextureOptions::NEAREST);
            *k = key;
        } else {
            uv.drawn.insert(doc, (key, ui.ctx().load_texture("uv map", image, TextureOptions::NEAREST)));
        }
    }
    if let Some((_, texture)) = uv.drawn.get(&doc) {
        let shown = Rect::from_min_size(rect.min, egui::vec2(size[0] as f32, size[1] as f32) / scale);
        let whole = Rect::from_min_max(Pos2::ZERO, egui::pos2(1.0, 1.0));
        ui.painter().with_clip_rect(rect.intersect(ui.clip_rect())).image(texture.id(), shown, whole, Color32::WHITE);
    }
}
