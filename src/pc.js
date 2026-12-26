// Conversa com o editor de imagem (PhotoCraft) que roda no quadro ao lado.
import * as THREE from "three";
let win = null, next = 1, readyFn; const calls = new Map(), hooks = {};
export const ready = new Promise((r) => { readyFn = r; });
export const docs = new Map(); // id -> documento aberto
export let active = "";

export function connect(frame, h) {
  Object.assign(hooks, h);
  window.liveryHost = {
    ready(w) { win = w; readyFn(); win.pc.lsResend(); },
    reply(t, ok, v) { const c = calls.get(t); calls.delete(t); if (c) ok ? c[0](v) : c[1](new Error(v)); },
    document(id, name, w, h_) { active = id; if (id) { let d = docs.get(id); if (!d || d.w !== w || d.h !== h_) { d?.tex.dispose(); docs.set(id, d = make(id, w, h_)); } d.name = name; } hooks.document?.(id, docs.get(id)); },
    frame(id, name, w, h_, x, y, rw, rh, data) { const d = docs.get(id); if (!d) return; d.name = name; write(d, x, y, rw, rh, data); hooks.frame?.(d, { x, y, w: rw, h: rh }); },
    failed(m) { hooks.failed?.(m); },
  };
  frame.src = "pc.html";
}
function make(id, w, h) {
  const pix = new Uint8Array(w * h * 4), tex = new THREE.DataTexture(pix, w, h);
  Object.assign(tex, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, anisotropy: 16, needsUpdate: true });
  return { id, w, h, pix, tex, version: 0, fresh: true };
}
// De cima pra baixo sem multiplicar -> de baixo pra cima, ja multiplicado pelo alfa
function write(d, x, y, w, h, src) {
  const { pix, w: W, h: H } = d, whole = w === W && h === H, part = whole ? pix : new Uint8Array(w * h * 4);
  for (let r = 0; r < h; r++) {
    let i = r * w * 4, j = ((H - 1 - y - r) * W + x) * 4, k = whole ? j : (h - 1 - r) * w * 4;
    for (let c = 0; c < w; c++, i += 4, j += 4, k += 4) {
      const a = src[i + 3]; let R = 0, G = 0, B = 0;
      if (a === 255) { R = src[i]; G = src[i + 1]; B = src[i + 2]; } else if (a) { R = src[i] * a / 255 + 0.5 | 0; G = src[i + 1] * a / 255 + 0.5 | 0; B = src[i + 2] * a / 255 + 0.5 | 0; }
      pix[j] = R; pix[j + 1] = G; pix[j + 2] = B; pix[j + 3] = a; if (!whole) { part[k] = R; part[k + 1] = G; part[k + 2] = B; part[k + 3] = a; }
    }
  }
  d.version++;
  if (whole || d.fresh) { d.tex.needsUpdate = true; d.fresh = false; d.pending = []; } else (d.pending ||= []).push({ x, y: H - y - h, w, h, part });
}
// Sobe pra placa de video so o pedaco que mudou
export function flush(renderer) {
  for (const d of docs.values()) {
    if (!d.pending?.length) continue;
    if (d.pending.reduce((n, p) => n + p.w * p.h, 0) > d.w * d.h * 0.7) d.tex.needsUpdate = true;
    else for (const p of d.pending) { const t = new THREE.DataTexture(p.part, p.w, p.h); t.needsUpdate = true; renderer.copyTextureToTexture(t, d.tex, null, new THREE.Vector2(p.x, p.y)); t.dispose(); }
    d.pending = [];
  }
}
const call = (f) => ready.then(() => new Promise((ok, no) => { const t = next++; calls.set(t, [ok, no]); try { f(t); } catch (e) { calls.delete(t); no(e); } }));
export const run = (id, params = {}) => call((t) => win.pc.lsRun(t, id, JSON.stringify(params)));
export const layers = async () => JSON.parse(await call((t) => win.pc.lsLayers(t)));
export const render = (doc, solo, r) => call((t) => win.pc.lsRender(t, doc, solo || "", r.x, r.y, r.w, r.h)).then((d) => new ImageData(new Uint8ClampedArray(d), r.w, r.h));
export const put = (doc, layer, name, label, r, data, replace) => call((t) => win.pc.lsPut(t, doc, layer, name, label, r.x, r.y, r.w, r.h, data, replace));
export const exportDoc = (doc, name) => call((t) => win.pc.lsExport(t, doc, name)).then((b) => new Uint8Array(b));
export const open = (name, bytes) => ready.then(() => win.pc.lsOpen(name, new win.Uint8Array(bytes)));
export const uv = (lines, inner) => ready.then(() => { const f = (a) => { const o = new win.Float32Array(a); for (let i = 1; i < o.length; i += 2) o[i] = 1 - o[i]; return o; }; win.pc.lsUv(f(lines), f(inner)); });
export const uvShow = (on, hidden) => ready.then(() => win.pc.lsUvShow(on, hidden.join(",")));
export const preview = (d, w, h) => { const c = document.createElement("canvas"); c.width = w; c.height = h; const g = c.getContext("2d"), im = g.createImageData(w, h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = ((d.h - 1 - Math.floor((y + 0.5) / h * d.h)) * d.w + Math.floor((x + 0.5) / w * d.w)) * 4, j = (y * w + x) * 4, a = d.pix[i + 3]; if (a) { im.data[j] = d.pix[i] * 255 / a; im.data[j + 1] = d.pix[i + 1] * 255 / a; im.data[j + 2] = d.pix[i + 2] * 255 / a; im.data[j + 3] = a; } } g.putImageData(im, 0, 0); return c; };
