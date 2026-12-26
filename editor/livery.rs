//! Livery Studio: connects this editor to the 3D car view that hosts it in a frame.
//!
//! The host calls the exported `ls*` functions; they are queued and answered between frames, when
//! the app isn't borrowed. After every edit the pixels that changed go to the host's
//! `liveryFrame`, so the car shows them right away.

use std::cell::RefCell;
use std::collections::HashSet;

use photocraft_doc::{Document, Layer, LayerId};
use photocraft_geom::Rect;
use photocraft_ui_egui::PhotocraftApp;
use wasm_bindgen::prelude::*;

/// Pixels the 3D view made for a layer: an image laid on the model, or a brush stroke.
struct Put {
    doc: String,
    /// The layer to write; `None` makes one called `name`.
    layer: Option<LayerId>,
    name: String,
    /// The history step.
    label: String,
    rect: Rect,
    /// Straight RGBA, 8 bits.
    data: Vec<u8>,
    /// Replaces the layer's pixels instead of painting over them.
    replace: bool,
}

enum Request {
    Run { token: u32, id: String, params: String },
    Layers { token: u32 },
    Render { token: u32, doc: String, pick: Pick, rect: Rect },
    Export { token: u32, doc: String, name: String },
    Put { token: u32, put: Box<Put> },
    Open { name: String, bytes: Vec<u8> },
    Resend,
    Redraw,
}

thread_local! {
    static QUEUE: RefCell<Vec<Request>> = const { RefCell::new(Vec::new()) };
    static CTX: RefCell<Option<egui::Context>> = const { RefCell::new(None) };
}

#[wasm_bindgen]
extern "C" {
    #[wasm_bindgen(js_namespace = window, js_name = liveryReply, catch)]
    fn reply(token: u32, ok: bool, value: JsValue) -> Result<(), JsValue>;
    #[wasm_bindgen(js_namespace = window, js_name = liveryFrame, catch)]
    #[allow(clippy::too_many_arguments)]
    fn send_frame(doc: &str, name: &str, w: u32, h: u32, x: i32, y: i32, rw: u32, rh: u32, data: js_sys::Uint8ClampedArray) -> Result<(), JsValue>;
    #[wasm_bindgen(js_namespace = window, js_name = liveryDocument, catch)]
    fn send_document(doc: &str, name: &str, w: u32, h: u32) -> Result<(), JsValue>;
}

fn push(r: Request) {
    QUEUE.with_borrow_mut(|q| q.push(r));
    CTX.with_borrow(|c| {
        if let Some(c) = c {
            c.request_repaint();
        }
    });
}

#[wasm_bindgen(js_name = lsRun)]
pub fn ls_run(token: u32, id: String, params: String) {
    push(Request::Run { token, id, params });
}
#[wasm_bindgen(js_name = lsLayers)]
pub fn ls_layers(token: u32) {
    push(Request::Layers { token });
}
/// Writes `data` (straight RGBA over the rect) into a layer as one undoable step. Answers the layer's id and stamp.
#[wasm_bindgen(js_name = lsPut)]
#[allow(clippy::too_many_arguments)]
pub fn ls_put(token: u32, doc: String, layer: String, name: String, label: String, x: i32, y: i32, w: u32, h: u32, data: Vec<u8>, replace: bool) {
    let layer = layer.parse().ok().map(LayerId);
    push(Request::Put { token, put: Box::new(Put { doc, layer, name, label, rect: Rect::from_xywh(x, y, w, h), data, replace }) });
}
/// `solo`: ids of the layers to show, comma separated; empty shows the document as it is, and a leading `!` hides the
/// ids instead.
#[wasm_bindgen(js_name = lsRender)]
#[allow(clippy::too_many_arguments)]
pub fn ls_render(token: u32, doc: String, solo: String, x: i32, y: i32, w: u32, h: u32) {
    let hide = solo.strip_prefix('!');
    let ids: HashSet<LayerId> = hide.unwrap_or(&solo).split(',').filter_map(|s| s.trim().parse().ok()).map(LayerId).collect();
    let pick = if ids.is_empty() {
        Pick::All
    } else if hide.is_some() {
        Pick::Without(ids)
    } else {
        Pick::Only(ids)
    };
    push(Request::Render { token, doc, pick, rect: Rect::from_xywh(x, y, w, h) });
}
#[wasm_bindgen(js_name = lsExport)]
pub fn ls_export(token: u32, doc: String, name: String) {
    push(Request::Export { token, doc, name });
}
#[wasm_bindgen(js_name = lsOpen)]
pub fn ls_open(name: String, bytes: Vec<u8>) {
    push(Request::Open { name, bytes });
}
/// The model's UV lines (`x0, y0, x1, y1` in 0..1, y down): around the pieces, and inside them.
#[wasm_bindgen(js_name = lsUv)]
pub fn ls_uv(border: Vec<f32>, inner: Vec<f32>) {
    photocraft_ui_egui::uv_overlay::set_lines(&border, &inner);
    push(Request::Redraw);
}
/// Whether the UV map shows over the canvas; `hidden`: ids of the documents without it, comma separated.
#[wasm_bindgen(js_name = lsUvShow)]
pub fn ls_uv_show(on: bool, hidden: String) {
    photocraft_ui_egui::uv_overlay::set_shown(on, hidden.split(',').filter_map(|s| s.trim().parse().ok()).collect());
    push(Request::Redraw);
}
/// Send the whole active document again (the host was reloaded or opened another project).
#[wasm_bindgen(js_name = lsResend)]
pub fn ls_resend() {
    push(Request::Resend);
}

fn walk(layers: &mut [Layer], f: &mut dyn FnMut(&mut Layer)) {
    for l in layers {
        f(l);
        if let Some(c) = l.children_mut() {
            walk(c, f);
        }
    }
}

/// Which layers a picture shows.
enum Pick {
    All,
    Only(HashSet<LayerId>),
    Without(HashSet<LayerId>),
}

fn shown(doc: &Document, pick: &Pick) -> Document {
    let mut d = doc.clone();
    walk(&mut d.layers, &mut |l| match pick {
        Pick::All => {}
        Pick::Only(ids) => l.visible = ids.contains(&l.id),
        Pick::Without(ids) => l.visible &= !ids.contains(&l.id),
    });
    d
}

fn pixels(doc: &Document, pick: &Pick, rect: Rect) -> js_sys::Uint8ClampedArray {
    let d = shown(doc, pick);
    let (w, h) = (rect.width() as usize, rect.height() as usize);
    let mut out = vec![0u8; w * h * 4];
    let _ = photocraft_compose::render_bands(&d, rect, 0, |band| -> Result<(), ()> {
        let start = (band.rect.y0 - rect.y0).max(0) as usize * w * 4;
        for (p, o) in band.px.iter().zip(out.get_mut(start..).unwrap_or_default().chunks_exact_mut(4)) {
            for (c, v) in o.iter_mut().zip(p) {
                *c = (v.clamp(0.0, 1.0) * 255.0 + 0.5) as u8;
            }
        }
        Ok(())
    });
    js_sys::Uint8ClampedArray::from(out.as_slice())
}

/// Identifies a pixel layer's exact content without reading it: the addresses of its tiles, which change on every write
/// and come back when an undo brings the old pixels back. 0 for the other kinds of layer.
fn stamp(l: &Layer) -> u64 {
    use std::hash::{DefaultHasher, Hash, Hasher};
    let photocraft_doc::LayerContent::Raster(s) = &l.content else { return 0 };
    s.tiles().fold(1, |sum: u64, (at, tile)| {
        let mut h = DefaultHasher::new();
        (at.tx, at.ty, std::sync::Arc::as_ptr(tile) as usize).hash(&mut h);
        sum.wrapping_add(h.finish())
    })
}

/// Writes a [`Put`] into the document. Returns the layer's id.
fn write(doc: &mut Document, active: &mut Option<LayerId>, put: &Put) -> photocraft_engine::Result<LayerId> {
    let fmt = doc.pixel_format();
    let id = match put.layer.filter(|id| doc.layer(*id).is_some_and(|l| matches!(l.content, photocraft_doc::LayerContent::Raster(_)))) {
        Some(id) => id,
        None => {
            let layer = Layer::raster(put.name.as_str(), fmt);
            let id = layer.id;
            doc.layers.push(layer);
            id
        }
    };
    let mut written = false;
    walk(&mut doc.layers, &mut |l| {
        if l.id != id {
            return;
        }
        let Some(surface) = l.surface_mut() else { return };
        if put.replace {
            *surface = photocraft_raster::Surface::new(fmt);
        }
        if put.rect.is_empty() {
            return;
        }
        let n = fmt.channels();
        let mut px = surface.read_region(put.rect);
        for (out, src) in px.chunks_exact_mut(n).zip(put.data.chunks_exact(4)) {
            let [r, g, b, a] = [0, 1, 2, 3].map(|i| src.get(i).map_or(0.0, |&v| f32::from(v) / 255.0));
            if a <= 0.0 {
                continue;
            }
            let under = photocraft_raster::to_rgba(&fmt, out);
            let alpha = a + under[3] * (1.0 - a);
            let mix = |top: f32, low: f32| (top * a + low * under[3] * (1.0 - a)) / alpha;
            photocraft_raster::from_rgba_into(&fmt, [mix(r, under[0]), mix(g, under[1]), mix(b, under[2]), alpha], out);
        }
        surface.write_region(put.rect, &px);
        surface.prune();
        written = true;
    });
    if written {
        *active = Some(id);
    }
    Ok(id)
}

fn put(app: &mut PhotocraftApp, put: &Put) -> Result<JsValue, String> {
    let at = app.session.documents().iter().position(|d| d.doc.id.0.to_string() == put.doc).ok_or("no document")?;
    if put.data.len() != put.rect.width() as usize * put.rect.height() as usize * 4 {
        return Err("size".to_owned());
    }
    if app.session.active_index() != Some(at) {
        app.session.set_active(at);
    }
    let id = app.session.edit(&put.label, |doc, active| write(doc, active, put)).map_err(|e| e.to_string())?;
    let stamp = app.session.active().and_then(|st| st.doc.layer(id)).map_or(0, stamp);
    Ok(JsValue::from_str(&serde_json::json!({ "layer": id.0.to_string(), "stamp": stamp.to_string() }).to_string()))
}

fn tree(layers: &[Layer]) -> serde_json::Value {
    layers
        .iter()
        .map(|l| serde_json::json!({ "id": l.id.0.to_string(), "name": l.name, "visible": l.visible, "stamp": stamp(l).to_string(), "kind": l.content.kind_name(), "locked": l.locks.all || l.locks.pixels, "children": l.children().map(tree) }))
        .collect()
}

/// The open document with this id; an empty id is the active one.
fn find<'a>(app: &'a PhotocraftApp, id: &str) -> Option<&'a photocraft_engine::DocState> {
    if id.is_empty() {
        return app.session.active();
    }
    let id: u64 = id.parse().ok()?;
    app.session.documents().iter().map(|d| &**d).find(|st| st.doc.id.0 == id)
}

/// What the host has seen last.
#[derive(Default)]
pub struct Livery {
    sent: Option<(u64, u64)>,
    /// When the last send ended and how long it took (ms): slow documents are sent less often.
    last: (f64, f64),
}

impl Livery {
    pub fn tick(&mut self, app: &mut PhotocraftApp, ctx: &egui::Context, inbox: &super::web::Inbox) {
        CTX.with_borrow_mut(|c| {
            if c.is_none() {
                *c = Some(ctx.clone());
            }
        });
        for r in QUEUE.with_borrow_mut(std::mem::take) {
            self.answer(app, inbox, r);
        }
        self.send(app, ctx);
    }

    fn answer(&mut self, app: &mut PhotocraftApp, inbox: &super::web::Inbox, r: Request) {
        let (token, result) = match r {
            Request::Open { name, bytes } => {
                inbox.lock().unwrap_or_else(std::sync::PoisonError::into_inner).push((name, bytes));
                return;
            }
            Request::Redraw => return,
            Request::Resend => {
                self.sent = None;
                return;
            }
            Request::Run { token, id, params } => {
                let params = serde_json::from_str(&params).unwrap_or(serde_json::Value::Null);
                (token, app.run(&id, params).map(|v| JsValue::from_str(&v.to_string())))
            }
            Request::Put { token, put: p } => (token, put(app, &p)),
            Request::Layers { token } => {
                let fg = app.session.tools.foreground;
                let v = app.session.active().map(|st| {
                    let r = st.active_layer.and_then(|id| st.doc.layer(id)).and_then(|l| photocraft_compose::composite_bounds(l, st.doc.bounds()));
                    let r = r.map(|r| r.intersect(&st.doc.bounds())).filter(|r| !r.is_empty());
                    serde_json::json!({ "doc": st.doc.id.0.to_string(), "name": st.doc.name, "w": st.doc.size.width, "h": st.doc.size.height,
                        "color": fg, "box": r.map(|r| [r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0]), "active": st.active_layer.map(|l| l.0.to_string()), "layers": tree(&st.doc.layers) })
                });
                (token, v.map(|v| JsValue::from_str(&v.to_string())).ok_or_else(|| "no document".to_owned()))
            }
            Request::Render { token, doc, pick, rect } => {
                (token, find(app, &doc).map(|st| pixels(&st.doc, &pick, rect).into()).ok_or_else(|| "no document".to_owned()))
            }
            Request::Export { token, doc, name } => {
                let done = match (find(app, &doc), &app.services.export) {
                    (Some(st), Some(export)) => {
                        export(&st.doc, &name, &Default::default()).map(|(bytes, _)| js_sys::Uint8Array::from(bytes.as_slice()).into())
                    }
                    _ => Err("no document".to_owned()),
                };
                (token, done)
            }
        };
        let (ok, value) = result.map_or_else(|e| (false, JsValue::from_str(&e)), |v| (true, v));
        if let Err(e) = reply(token, ok, value) {
            log::error!("livery reply: {e:?}");
        }
    }

    fn send(&mut self, app: &PhotocraftApp, ctx: &egui::Context) {
        let Some(st) = app.session.active() else {
            if self.sent.take().is_some() {
                let _ = send_document("", "", 0, 0);
            }
            return;
        };
        let now = (st.doc.id.0, st.revision);
        if self.sent == Some(now) {
            return;
        }
        let t = js_sys::Date::now();
        let wait = (self.last.1 * 1.5).clamp(30.0, 1500.0) - (t - self.last.0);
        if wait > 0.0 {
            ctx.request_repaint_after(std::time::Duration::from_millis(wait as u64 + 1));
            return;
        }
        let bounds = st.doc.bounds();
        let (id, name) = (st.doc.id.0.to_string(), st.doc.name.as_str());
        let since = self.sent.filter(|(d, _)| *d == st.doc.id.0).map(|(_, r)| r);
        if since.is_none() {
            let _ = send_document(&id, name, bounds.width(), bounds.height());
        }
        let rect = since.and_then(|r| st.damage_since(r)).unwrap_or(bounds).intersect(&bounds);
        if !rect.is_empty() {
            let data = pixels(&st.doc, &Pick::All, rect);
            let r = send_frame(&id, name, bounds.width(), bounds.height(), rect.x0, rect.y0, rect.width(), rect.height(), data);
            if let Err(e) = r {
                log::error!("livery frame: {e:?}");
            }
        }
        let end = js_sys::Date::now();
        self.last = (end, end - t);
        self.sent = Some(now);
    }
}
