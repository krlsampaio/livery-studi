// Uma textura so: o documento aberto no editor de arte. O modelo mostra essa textura ao vivo, e o que e aplicado
// no modelo vira uma camada desse documento, ja recortada no UV.
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { computeBoundsTree, acceleratedRaycast } from "three-mesh-bvh";
import { writePsd } from "ag-psd";
import { zipSync, unzipSync, strToU8, strFromU8 } from "fflate";
import { Engine, frameOf, setFrame, texture, hex } from "./engine.js";
import { drawShape, drawText } from "./art.js";
import { openModel, build, turn, MODEL_EXT, SIDE_EXT } from "./model.js";
import * as pc from "./pc.js";
import { ic } from "./icons.js";

THREE.BufferGeometry.prototype.computeBoundsTree = computeBoundsTree;
THREE.Mesh.prototype.raycast = acceleratedRaycast;
const $ = (s) => document.querySelector(s), v3 = (...a) => new THREE.Vector3(...a), uid = () => Math.random().toString(36).slice(2, 9);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
let stT; const status = (t) => { const s = $("#st"); s.textContent = t; s.hidden = !t; clearTimeout(stT); stT = setTimeout(() => { s.hidden = true; }, 6000); };
const stem = (n) => n.replace(/\.\w+$/, "");

// ------------------------------------------------------------ estado
let mode = "both", tool = "move", car = null, modelFiles = null;
let look = { paint: "#b8bec4", rough: 0.3, metal: 0.4 };
let tex = "";                 // id do documento que e a textura do modelo
let info = null;              // camadas da textura, como estao no editor
const stickers = new Map();   // id da camada -> versoes [{stamp, m}], pra acompanhar o desfazer
const sources = new Map();    // imagens originais dos adesivos, sem perda
let sel = null, cur = null;   // adesivo selecionado e a posicao em edicao
let bare = null;              // a textura sem o adesivo selecionado
const brush = { size: 0.08, hard: 0.8, opacity: 1, mirror: false };
let stroke = null, drag = null, uvOn = true;

function makeSource(canvas) {
  const t = el("canvas", { width: 64, height: 64 }), g = t.getContext("2d", { willReadFrequently: true }); g.drawImage(canvas, 0, 0, 64, 64);
  const a = g.getImageData(0, 0, 64, 64).data;
  return { canvas, tex: texture(canvas), w: canvas.width, h: canvas.height, alpha: (s, t) => a[(Math.min(63, t * 64 | 0) * 64 + Math.min(63, s * 64 | 0)) * 4 + 3] };
}
const LAYER = { type: "image", opacity: 1, blend: "normal", parts: null, visible: true, adj: { hue: 0, sat: 0, bri: 0, con: 0 } };
const asLayer = (m) => ({ ...LAYER, id: "s", space: "3d", ...m });
const BASE = { ...LAYER, id: "base", space: "uv", uv: { x: 0.5, y: 0.5, w: 1, h: 1, rot: 0 } };
const attached = (id) => { const l = info?.flat.find((x) => x.id === id); return l && stickers.get(id)?.findLast((r) => r.stamp === l.stamp) || null; };

// ------------------------------------------------------------ cena
const glc = $("#gl"), hud = $("#hud"), h2 = hud.getContext("2d");
const renderer = new THREE.WebGLRenderer({ canvas: glc, antialias: true }); renderer.toneMapping = THREE.NeutralToneMapping;
const engine = new Engine(renderer), MAX = Math.min(8192, renderer.capabilities.maxTextureSize);
const scene = new THREE.Scene(); scene.background = new THREE.Color("#282828");
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.03).texture;
const sun = new THREE.DirectionalLight(0xffffff, 1.2); sun.position.set(3, 4, 8); scene.add(sun);
const cam = new THREE.PerspectiveCamera(32, 1, 0.05, 200); cam.up.set(0, 0, 1);
const orbit = new OrbitControls(cam, glc); orbit.enableDamping = false; orbit.zoomToCursor = true;
orbit.mouseButtons = { LEFT: null, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.ROTATE }; orbit.addEventListener("change", () => { need = true; });
const lvU = { map: { value: engine.blank }, base: { value: v3() } };
const body = new THREE.MeshPhysicalMaterial({ side: THREE.DoubleSide, clearcoat: 0.6, clearcoatRoughness: 0.08 });
body.onBeforeCompile = (s) => {
  s.uniforms.lvMap = lvU.map; s.uniforms.lvBase = lvU.base;
  s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec2 vLv;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvLv=uv;");
  s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec2 vLv; uniform sampler2D lvMap; uniform vec3 lvBase;")
    .replace("#include <map_fragment>", "vec4 lv=texture2D(lvMap,vLv); vec3 lc=lvBase*(1.-lv.a)+lv.rgb; diffuseColor.rgb=mix(pow((lc+.055)/1.055,vec3(2.4)),lc/12.92,vec3(lessThanEqual(lc,vec3(.04045))));");
};
let group = null, picker = null, others = [], box = new THREE.Box3(v3(-1, -2, 0), v3(1, 2, 1.4)), whole = box, parts = [];
let W = 1, H = 1, need = true, dirty = true, quick = false;

const busy = async (text, f) => { const b = $("#busy"); b.textContent = text; b.hidden = false; await new Promise((q) => setTimeout(q, 40)); try { return await f(); } finally { b.hidden = true; } };
async function loadModel(files, setup) {
  return busy("Abrindo o modelo...", async () => {
    const c = await openModel(files); car = c; modelFiles = files;
    if (setup) { for (const [a, n] of setup.turns || []) { (c.turns ||= []).push([a, n]); turn(c.pieces, a, n); } c.pick = setup.pick.filter((k) => c.mats.some((m) => m.key === k)); c.uv = setup.uv || 0; ground(); }
    $("#start").hidden = true; select(null); assemble(true);
    if (!picker) { modelPanel(true); return status("Este modelo não tem UV. Sem UV não dá pra aplicar textura."); }
    if (!setup) await newTexture();
    status(c.missing.length ? `Aberto sem ${c.missing.length} textura(s) que faltaram` : "Textura no material " + c.mats.filter((m) => c.pick.includes(m.key)).map((m) => m.name).join(", "));
  }).catch((e) => { console.error(e); ask("Não consegui abrir o modelo", e.message, []); });
}
function assemble(first) {
  const b = build(car);
  if (group) { scene.remove(group); group.traverse((o) => o.geometry?.dispose()); }
  group = new THREE.Group(); picker = null; others = [];
  for (const o of b.others) { const m = new THREE.Mesh(o.geometry, o.material); m.userData.key = o.key; if (o.material.transparent) m.renderOrder = 2; o.geometry.computeBoundsTree({ indirect: true }); group.add(m); others.push(m); }
  parts = b.parts; box = b.box; whole = b.whole; scene.add(group);
  if (b.livery) { picker = new THREE.Mesh(b.livery, body); b.livery.computeBoundsTree({ indirect: true }); group.add(picker); engine.setCar(b.livery, parts, box); }
  pc.uv(b.lines, b.inner); showUv(); $("#tab").textContent = car.name; if (first) view("home"); dirty = need = true; ui(); autosaveSoon();
}
const ground = () => { let z = Infinity; for (const p of car.pieces) for (let i = 2; i < p.pos.length; i += 3) z = Math.min(z, p.pos[i]); for (const p of car.pieces) for (let i = 2; i < p.pos.length; i += 3) p.pos[i] -= z; };
const showUv = () => { const b = $("#b-uv"); b.classList.toggle("on", uvOn); b.textContent = uvOn ? "UV visível" : "UV escondido"; b.setAttribute("aria-pressed", uvOn); return pc.uvShow(uvOn && !!picker, [...pc.docs.keys()].filter((d) => tex && d !== tex)); };

const VIEWS = { home: [-0.62, 0.68, 0.4], left: [-1, 0, 0.02], right: [1, 0, 0.02], front: [0, 1, 0.02], back: [0, -1, 0.02], top: [0, -0.001, 1] };
function view(name) {
  const c = whole.getCenter(v3()), L = whole.getSize(v3()).length(), a = cam.aspect;
  orbit.target.copy(c); cam.position.copy(c).add(v3(...VIEWS[name]).normalize().multiplyScalar(L * (name === "home" ? 1.75 : 1.65) * Math.max(1, 1.25 / a))); orbit.update(); need = true;
}
function resize() {
  const r = $("#view").getBoundingClientRect(), pr = Math.min(devicePixelRatio, 2); if (r.width < 2) return;
  const k = Math.max(1, 1.25 / cam.aspect); W = r.width; H = r.height; renderer.setPixelRatio(pr); renderer.setSize(W, H, false); hud.width = W * pr; hud.height = H * pr; h2.setTransform(pr, 0, 0, pr, 0, 0);
  cam.aspect = W / H; cam.updateProjectionMatrix(); cam.position.sub(orbit.target).multiplyScalar(Math.max(1, 1.25 / cam.aspect) / k).add(orbit.target); need = true;
}
new ResizeObserver(resize).observe($("#view"));
const docTex = () => pc.docs.get(tex);
function frame() {
  requestAnimationFrame(frame); if (!group || mode === "art") return;
  if (dirty && picker) {
    pc.flush(renderer); const d = docTex(), size = d ? Math.min(MAX, Math.max(d.w, d.h)) : 1024, now = drag?.moved || stroke?.live ? Math.min(2048, size) : size; quick = now < size;
    engine.set = engine.setOf(now); const list = []; if (d || stroke) list.push(BASE); if (cur) list.push(asLayer(cur));
    engine.stack(engine.set, list, (l) => ({ tex: l.id === "base" ? (cur && bare?.id === sel ? bare.tex : d?.tex) : sources.get(cur.src).tex }), stroke && { ...stroke, id: "base" });
    lvU.map.value = engine.set.out.texture; dirty = false; need = true;
  }
  if (!need) return; need = false; lvU.base.value.fromArray(hex(look.paint)); body.roughness = look.rough; body.metalness = look.metal;
  renderer.setViewport(0, 0, W, H); renderer.autoClear = true; renderer.setClearColor("#282828", 1); renderer.render(scene, cam); drawHud();
}

// ------------------------------------------------------------ ligacao com o editor de arte
let expecting = [], own = 0, syncT, bareT;
pc.connect($("#pc"), {
  document(id, d) { if (d) { const e = expecting.findIndex((x) => x.match(d)); if (e >= 0) expecting.splice(e, 1)[0].done(d); } showUv(); syncSoon(); },
  frame(d) {
    if (d.id !== tex) return; dirty = true; if (stroke && !stroke.live) endPreview();
    if (own > 0) own--; else if (sel) { clearTimeout(bareT); bareT = setTimeout(loadBare, 200); }
    syncSoon(); autosaveSoon();
  },
  failed(m) { status("O editor de arte não abriu: " + m); },
});
const syncSoon = () => { clearTimeout(syncT); syncT = setTimeout(sync, 120); };
async function readInfo() { const i = await pc.layers().catch(() => null); if (!i) return null; i.flat = []; const walk = (ls, up) => ls.forEach((l) => { l.up = up; i.flat.push(l); if (l.children) walk(l.children, l); }); walk(i.layers, null); if (i.doc === tex) info = i; return i; }
// Acompanha o editor: camada apagada, pintada por cima ou desfeita la muda aqui tambem
async function sync() {
  if (drag || putting) return syncSoon(); await readInfo(); if (!sel || drag || putting) return;
  const r = attached(sel); if (!r) return select(null); if (r !== current) { current = r; cur = structuredClone(r.m); dirty = need = true; ui(); }
}
let current = null;
const premult = (im) => { const d = im.data, o = new Uint8Array(d.length), w = im.width * 4, h = im.height; for (let y = 0; y < h; y++) for (let i = y * w, j = (h - 1 - y) * w, e = i + w; i < e; i += 4, j += 4) { const a = d[i + 3]; if (!a) continue; o[j] = d[i] * a / 255 + 0.5; o[j + 1] = d[i + 1] * a / 255 + 0.5; o[j + 2] = d[i + 2] * a / 255 + 0.5; o[j + 3] = a; } const t = new THREE.DataTexture(o, im.width, h); Object.assign(t, { magFilter: THREE.LinearFilter, minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true, anisotropy: 16, needsUpdate: true }); return t; };
async function loadBare() {
  const id = sel, d = docTex(); if (!id || !d) return; const im = await pc.render(tex, "!" + id, { x: 0, y: 0, w: d.w, h: d.h }).catch(() => null);
  if (!im || sel !== id) return; bare?.tex.dispose(); bare = { id, tex: premult(im) }; dirty = true;
}
function select(id) {
  if (id === sel) return; sel = id; bare?.tex.dispose(); bare = null; current = id ? attached(id) : null; cur = current ? structuredClone(current.m) : null; if (!cur) sel = null; else loadBare(); dirty = need = true; ui();
}
// Grava o adesivo na camada dele, ja recortado no UV
let putting = false, again = false;
async function commit(label) {
  if (!cur) return; if (putting) { again = label; return; } putting = true;
  try {
    const m = structuredClone(cur), d = docTex(), id = sel; if (!d) throw new Error("no document");
    const size = Math.min(MAX, Math.max(d.w, d.h)), set = engine.setOf(size); engine.bakeLayer(asLayer(m), { tex: sources.get(m.src).tex }, set.layer, null, 1); engine.padPass(set, set.layer); dirty = true;
    const c = cut(await engine.read(set.out), d); own++; const r = JSON.parse(await pc.put(tex, id || "", m.name, label, c.rect, c.data, true));
    if (!stickers.has(r.layer)) stickers.set(r.layer, []); current = { stamp: r.stamp, m }; stickers.get(r.layer).push(current); if (!id) { sel = r.layer; loadBare(); }
    await readInfo();
  } catch (e) { own = Math.max(0, own - 1); console.error(e); status(e.message === "no document" ? "A textura foi fechada no editor. Escolha outra em Modelo." : "Não consegui aplicar: " + e.message); }
  finally { putting = false; ui(); if (again) { const l = again; again = false; commit(l); } }
}
// So o pedaco com pixels, no tamanho do documento
function cut(im, d) {
  if (im.width !== d.w || im.height !== d.h) { const c = el("canvas", { width: d.w, height: d.h }), g = c.getContext("2d", { willReadFrequently: true }); g.imageSmoothingQuality = "high"; g.drawImage(canvasOf(im), 0, 0, d.w, d.h); im = g.getImageData(0, 0, d.w, d.h); }
  const p = new Uint32Array(im.data.buffer), w = im.width, h = im.height; let x0 = w, x1 = -1, y0 = -1, y1 = -1;
  for (let y = 0; y < h; y++) { const r = y * w; let a = 0; while (a < w && !(p[r + a] >>> 24)) a++; if (a === w) continue; let b = w - 1; while (!(p[r + b] >>> 24)) b--; if (y0 < 0) y0 = y; y1 = y; if (a < x0) x0 = a; if (b > x1) x1 = b; }
  if (x1 < 0) return { rect: { x: 0, y: 0, w: 0, h: 0 }, data: new Uint8Array(0) };
  const rect = { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 }, data = new Uint8Array(rect.w * rect.h * 4); for (let y = 0; y < rect.h; y++) data.set(im.data.subarray(((y + y0) * w + x0) * 4, ((y + y0) * w + x1 + 1) * 4), y * rect.w * 4);
  return { rect, data };
}
function openInEditor(name, bytes) {
  const before = new Set(pc.docs.keys());
  return new Promise((ok, no) => { const t = setTimeout(() => no(new Error("o editor não respondeu")), 90000); expecting.push({ match: (d) => !before.has(d.id) && d.name.startsWith(stem(name)), done: (d) => { clearTimeout(t); ok(d); } }); pc.open(name, bytes); });
}
async function newTexture(size = 4096) {
  const c = el("canvas", { width: size, height: size }), one = el("canvas", { width: 1, height: 1 });
  const d = await openInEditor("Textura " + stem(car.name) + ".psd", new Uint8Array(writePsd({ width: size, height: size, canvas: c, children: [{ name: "Camada 1", canvas: one, left: 0, top: 0 }] })));
  useTexture(d.id);
}
function useTexture(id) { select(null); tex = id; info = null; showUv(); syncSoon(); dirty = true; ui(); autosaveSoon(); }

// ------------------------------------------------------------ aplicar arte no modelo
const toCanvas = (img, w = img.width, h = img.height) => { const k = Math.min(1, MAX / Math.max(w, h)), c = el("canvas", { width: Math.max(1, Math.round(w * k)), height: Math.max(1, Math.round(h * k)) }); c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); return c; };
const canvasOf = (im) => { const c = el("canvas", { width: im.width, height: im.height }); c.getContext("2d").putImageData(im, 0, 0); return c; };
async function apply(canvas, name, at) {
  if (!picker) return ask("Abra um modelo primeiro", "A arte é aplicada em cima do modelo 3D.", []); if (!docTex()) await newTexture(); if (mode === "art") setMode("both"); setTool("move"); select(null);
  const src = uid(); sources.set(src, makeSource(canvas)); const aspect = canvas.width / canvas.height, hit = at || hitModel(W / 2, H / 2) || nearestHit(), w = Math.min(1.45, 0.72 * aspect);
  cam.updateMatrixWorld(); const up = v3().setFromMatrixColumn(cam.matrixWorld, 1);
  cur = { name, src, w, h: w / aspect, angle: 82, wrap: 1, mirror: 0, flipX: false, side: "free" }; stick(cur, hit.p, hit.n, hit.n, up); sel = null; current = null; dirty = true; await commit("Aplicar no modelo"); status("Arraste por cima do modelo pra encaixar. No UV ela já está recortada.");
}
async function applyLayer() {
  const i = await readInfo(), l = i?.flat.find((x) => x.id === i.active); if (!l || !i.box) return status("Selecione no editor uma camada que tenha alguma coisa."); if (i.doc === tex && attached(l.id)) return select(l.id);
  const [x, y, w, h] = i.box, on = [l.id]; for (let p = l.up; p; p = p.up) on.push(p.id); const kids = (n) => n.children?.forEach((k) => { if (k.visible) { on.push(k.id); kids(k); } }); kids(l);
  const im = await pc.render(i.doc, on.join(","), { x, y, w, h }); if (i.doc === tex) await pc.run("layer.setProps", { layer: +l.id, visible: false }).catch(() => {}); await apply(canvasOf(im), l.name);
}
async function applyDoc(id) { const d = pc.docs.get(id); await apply(canvasOf(await pc.render(id, "", { x: 0, y: 0, w: d.w, h: d.h })), stem(d.name)); }
async function addFiles(files, at) {
  const proj = files.find((f) => /\.livery$/i.test(f.name)); if (proj) return openProject(proj);
  if (files.some((f) => MODEL_EXT.test(f.name))) return loadModel(files.filter((f) => MODEL_EXT.test(f.name) || SIDE_EXT.test(f.name)));
  for (const f of files) try {
    if (/\.(psd|psb|pcraft|kra|xcf|ora|tiff?)$/i.test(f.name)) { pc.open(f.name, await f.arrayBuffer()); if (mode === "model") setMode("both"); status("Aberto no editor. Use Aplicar no modelo pra levar pro 3D."); continue; }
    const u = URL.createObjectURL(f), im = new Image(); im.src = u; await im.decode(); const k = f.type.includes("svg") ? 2048 / Math.max(im.naturalWidth || 1024, im.naturalHeight || 1024) : 1;
    await apply(toCanvas(im, (im.naturalWidth || 1024) * k, (im.naturalHeight || 1024) * k), stem(f.name) || "Imagem", at); URL.revokeObjectURL(u);
  } catch (e) { console.error(e); status(`Não consegui abrir ${f.name}. Use PNG, JPG, WEBP, SVG ou PSD.`); }
}

// ------------------------------------------------------------ superficie
const ray = new THREE.Raycaster(), probe = new THREE.Raycaster(); ray.firstHitOnly = probe.firstHitOnly = true;
const setRay = (x, y) => ray.setFromCamera(new THREE.Vector2(x / W * 2 - 1, 1 - y / H * 2), cam);
function hitModel(x, y) { if (!picker) return null; setRay(x, y); const h = ray.intersectObject(picker, false)[0]; if (!h) return null; const n = h.face.normal.clone(); if (n.dot(ray.ray.direction) > 0) n.negate(); return { p: h.point, n }; }
function nearestHit() { for (let d = 0.05; d < 0.75; d += 0.05) for (let a = 0; a < 6.28; a += 0.4) { const h = hitModel(W * (0.5 + Math.cos(a) * d * 0.66), H * (0.5 + Math.sin(a) * d)); if (h) return h; } return { p: box.getCenter(v3()).setX(box.min.x), n: v3(-1, 0, 0) }; }
// Cola na superficie: direcao media em volta do ponto, pra ficar bem na quina
function stick(l, p, n0, from, up) {
  const R = Math.min(l.w, l.h) * 0.3; let n = n0.clone();
  for (let k = 0; k < 2; k++) {
    const a = v3().crossVectors(n, Math.abs(n.z) < 0.9 ? v3(0, 0, 1) : v3(0, 1, 0)).normalize(), b = v3().crossVectors(n, a), sum = n0.clone().multiplyScalar(2);
    for (const q of [0.5, 1]) for (let i = 0; i < 8; i++) { const t = i * Math.PI / 4; probe.set(p.clone().addScaledVector(a, Math.cos(t) * R * q).addScaledVector(b, Math.sin(t) * R * q).addScaledVector(n, R + 0.05), n.clone().negate()); probe.far = R * 2.5 + 0.1; const h = probe.intersectObject(picker, false)[0]; if (h) { const m = h.face.normal.clone(); if (m.dot(n) < 0) m.negate(); sum.add(m); } }
    n = sum.normalize();
  }
  const u = up.clone().applyQuaternion(new THREE.Quaternion().setFromUnitVectors(from, n)).projectOnPlane(n); if (u.lengthSq() < 1e-4) u.set(0, 1, 0).projectOnPlane(n); u.normalize();
  Object.assign(l, { o: p.toArray(), u: u.toArray(), r: v3().crossVectors(u, n).toArray() }); reach(l);
}
const reach = (l) => { l.depth = Math.min(1.8, Math.max(l.w, l.h) * 0.6 + 0.1); };
function planeAt(f, x, y) { setRay(x, y); const n = v3().crossVectors(f.r, f.u), d = ray.ray.direction.dot(n); return Math.abs(d) < 0.12 ? null : ray.ray.origin.clone().addScaledVector(ray.ray.direction, v3().subVectors(f.o, ray.ray.origin).dot(n) / d); }
const toScreen = (p) => { const q = p.clone().project(cam); return [(q.x + 1) / 2 * W, (1 - q.y) / 2 * H]; };
const HANDLES = [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]];
function boxOf() { const f = frameOf(asLayer(cur)), at = (a, b) => toScreen(f.o.clone().addScaledVector(f.r, a * f.w / 2).addScaledVector(f.u, b * f.h / 2)), top = at(0, 1), c = at(0, 0), d = Math.hypot(top[0] - c[0], top[1] - c[1]) || 1; return { f, pts: HANDLES.map(([a, b]) => at(a, b)), top, rot: [top[0] + (top[0] - c[0]) / d * 26, top[1] + (top[1] - c[1]) / d * 26] }; }
let mouse = [-99, -99];
function drawHud() {
  h2.clearRect(0, 0, W, H);
  if (cur && tool === "move") {
    const b = boxOf(); h2.strokeStyle = "#378ef0"; h2.lineWidth = 1.5; h2.beginPath(); [0, 2, 4, 6].forEach((i, k) => h2[k ? "lineTo" : "moveTo"](...b.pts[i])); h2.closePath(); h2.moveTo(...b.top); h2.lineTo(...b.rot); h2.stroke(); h2.fillStyle = "#fff";
    for (const p of b.pts) { h2.beginPath(); h2.rect(p[0] - 4, p[1] - 4, 8, 8); h2.fill(); h2.stroke(); } h2.beginPath(); h2.arc(...b.rot, 5.5, 0, 7); h2.fill(); h2.stroke();
  }
  if (tool === "brush") { const h = hitModel(...mouse); if (h) { const a = toScreen(h.p), c = toScreen(h.p.clone().addScaledVector(v3().setFromMatrixColumn(cam.matrixWorld, 0), brush.size)); h2.lineWidth = 3; h2.strokeStyle = "#0008"; h2.beginPath(); h2.arc(...a, Math.hypot(a[0] - c[0], a[1] - c[1]), 0, 7); h2.stroke(); h2.lineWidth = 1.2; h2.strokeStyle = "#fff"; h2.stroke(); } }
}

// ------------------------------------------------------------ mouse
const near = (p, x, y) => Math.hypot(p[0] - x, p[1] - y) <= 10; let space = false;
const inside = (m, x, y) => { const f = frameOf(asLayer(m)), p = planeAt(f, x, y); if (!p) return false; const d = p.sub(f.o); return Math.abs(d.dot(f.r)) <= f.w / 2 && Math.abs(d.dot(f.u)) <= f.h / 2; };
function stickerAt(x, y) {
  const h = hitModel(x, y); if (!h || !info) return null;
  for (const l of [...info.flat].reverse()) { const m = l.visible && attached(l.id)?.m; if (!m) continue; const f = frameOf(asLayer(m)), d = h.p.clone().sub(f.o); let s = d.dot(f.r) / f.w + 0.5; const t = 0.5 - d.dot(f.u) / f.h; if (m.flipX) s = 1 - s; if (h.n.dot(v3().crossVectors(f.r, f.u)) > -0.2 && s >= 0 && s <= 1 && t >= 0 && t <= 1 && Math.abs(d.dot(v3().crossVectors(f.r, f.u))) < m.depth && sources.get(m.src)?.alpha(s, t) > 20) return l.id; }
  return null;
}
function rotate(dx, dy) { const s = new THREE.Spherical(), up = new THREE.Quaternion().setFromUnitVectors(v3(0, 0, 1), v3(0, 1, 0)), d = cam.position.clone().sub(orbit.target).applyQuaternion(up); s.setFromVector3(d); s.theta -= dx * 0.008; s.phi = Math.min(Math.PI - 0.02, Math.max(0.02, s.phi - dy * 0.008)); cam.position.copy(d.setFromSpherical(s).applyQuaternion(up.invert())).add(orbit.target); orbit.update(); need = true; }
glc.addEventListener("pointerdown", (e) => {
  if (e.button) return; const [x, y] = [e.offsetX, e.offsetY]; glc.setPointerCapture(e.pointerId); document.activeElement?.blur?.(); closePops(); const spin = () => { drag = { kind: "orbit", x, y }; };
  if (space) return spin(); if (tool === "mat") return pickMaterial(x, y) || spin(); if (tool === "brush") return hitModel(x, y) ? startStroke(x, y) : spin();
  const go = (kind, h) => { const f = frameOf(asLayer(cur)), p = planeAt(f, x, y), c = toScreen(f.o); if (p || kind === "move") drag = { kind, h, f, p, x, y, off: [c[0] - x, c[1] - y] }; };
  if (cur) { const b = boxOf(); if (near(b.rot, x, y)) return go("rotate"); const i = b.pts.findIndex((p) => near(p, x, y)); if (i >= 0) return go("scale", HANDLES[i]); if (inside(cur, x, y)) return go("move"); }
  const id = stickerAt(x, y); if (id) { select(id); if (cur) go("move"); } else { drag = { kind: "orbit", x, y, tap: true }; }
});
glc.addEventListener("pointermove", (e) => {
  const [x, y] = [e.offsetX, e.offsetY]; mouse = [x, y]; if (tool === "brush") need = true; if (!drag) return cursor(x, y);
  if (drag.kind === "orbit") { if (Math.hypot(x - drag.x, y - drag.y) > 2) drag.tap = false; rotate(x - drag.x, y - drag.y); drag.x = x; drag.y = y; return; }
  if (drag.kind === "stroke") { for (const q of e.getCoalescedEvents?.() || [e]) strokeTo(q.offsetX ?? x, q.offsetY ?? y); return; }
  if (!drag.moved) { if (Math.hypot(x - drag.x, y - drag.y) < 3) return; drag.moved = true; }
  const f0 = drag.f, f = { o: f0.o.clone(), r: f0.r.clone(), u: f0.u.clone(), w: f0.w, h: f0.h };
  if (drag.kind === "move") { const h = hitModel(x + drag.off[0], y + drag.off[1]); if (!h) return; stick(cur, h.p, h.n, v3().crossVectors(f0.r, f0.u), f0.u); dirty = true; return; }
  const p = planeAt(f0, x, y); if (!p) return;
  if (drag.kind === "rotate") { const ang = (q) => { const d = q.clone().sub(f0.o); return Math.atan2(d.dot(f0.u), d.dot(f0.r)); }; let a = ang(p) - ang(drag.p); if (e.shiftKey) a = Math.round(a / (Math.PI / 12)) * Math.PI / 12; f.r = f0.r.clone().multiplyScalar(Math.cos(a)).addScaledVector(f0.u, Math.sin(a)); f.u = f0.u.clone().multiplyScalar(Math.cos(a)).addScaledVector(f0.r, -Math.sin(a)); }
  else { const [sx, sy] = drag.h, c = e.altKey, d = p.sub(f0.o), a = d.dot(f0.r), b = d.dot(f0.u), min = Math.max(f0.w, f0.h) * 0.01; let w = f0.w, h = f0.h; if (sx) w = Math.max(min, c ? a * sx * 2 : a * sx + f0.w / 2); if (sy) h = Math.max(min, c ? b * sy * 2 : b * sy + f0.h / 2); if (sx && sy && !e.shiftKey) { const k = Math.max(w / f0.w, h / f0.h); w = f0.w * k; h = f0.h * k; } f.w = w; f.h = h; if (!c) f.o.addScaledVector(f0.r, sx * (w - f0.w) / 2).addScaledVector(f0.u, sy * (h - f0.h) / 2); }
  setFrame(cur, f); reach(cur); dirty = true;
});
const up = () => { const d = drag; if (!d) return; drag = null; if (d.kind === "stroke") endStroke(); else if (d.moved) commit({ move: "Mover no modelo", rotate: "Girar no modelo", scale: "Redimensionar no modelo" }[d.kind]); else if (d.tap && sel) select(null); if (quick) dirty = true; };
glc.addEventListener("pointerup", up); glc.addEventListener("pointercancel", up); glc.addEventListener("contextmenu", (e) => e.preventDefault()); glc.addEventListener("pointerleave", () => { mouse = [-99, -99]; need = true; });
function cursor(x, y) { let c = "grab"; if (tool === "brush") c = hitModel(x, y) ? "none" : "grab"; else if (tool === "mat") c = "pointer"; else if (cur) { const b = boxOf(); if (near(b.rot, x, y)) c = "alias"; else { const i = b.pts.findIndex((p) => near(p, x, y)); if (i >= 0) c = ["nesw-resize", "ns-resize", "nwse-resize", "ew-resize"][i % 4]; else if (inside(cur, x, y)) c = "move"; } } glc.style.cursor = c; }

// ------------------------------------------------------------ pincel no modelo, com a cor do editor
async function startStroke(x, y) {
  if (stroke) return; select(null); const size = Math.min(MAX, Math.max(docTex()?.w || 2048, docTex()?.h || 2048)); const c = info?.color || [0, 0, 0, 1];
  stroke = { live: true, mode: 1, rt: engine.rt(size), color: c.slice(0, 3), opacity: brush.opacity, last: null }; engine.clear(stroke.rt); drag = { kind: "stroke" }; strokeTo(x, y);
}
function strokeTo(x, y) { const h = hitModel(x, y); if (!h) { stroke.last = null; return; } const a = stroke.last && stroke.last.distanceTo(h.p) < brush.size * 12 ? stroke.last : h.p; engine.stampStroke(stroke.rt, a, h.p, h.n, brush.size, brush.hard, brush.mirror, null); stroke.last = h.p.clone(); dirty = true; }
const endPreview = () => { stroke.rt.dispose(); stroke = null; dirty = true; };
async function endStroke() {
  const s = stroke; s.live = false; dirty = true;
  try {
    const d = docTex(); if (!d) throw new Error("no document"); const set = engine.setOf(s.rt.width); engine.padPass(set, s.rt); const im = await engine.read(set.out), p = im.data, c = s.color.map((v) => Math.round(v * 255)); dirty = true;
    for (let i = 0; i < p.length; i += 4) if (p[i + 3]) { p[i] = c[0]; p[i + 1] = c[1]; p[i + 2] = c[2]; p[i + 3] *= s.opacity; }
    const q = cut(im, d), l = info?.flat.find((x) => x.id === info.active), ok = l && l.kind === "Pixel" && !l.locked && l.visible && !attached(l.id);
    if (q.rect.w) await pc.put(tex, ok ? l.id : "", "Pintura", "Pincel no modelo", q.rect, q.data, false); await readInfo();
  } catch (e) { console.error(e); status(e.message === "no document" ? "Abra uma textura antes de pintar." : "Não consegui pintar: " + e.message); } finally { setTimeout(() => stroke === s && endPreview(), 1500); }
}
function pickMaterial(x, y) {
  setRay(x, y); const a = picker && ray.intersectObject(picker, false)[0], b = ray.intersectObjects(others.filter((m) => !m.material.transparent), false)[0], h = a && (!b || a.distance <= b.distance) ? a : b; if (!h) return false;
  let key = h.object.userData.key; if (h === a) { let i = h.face.a; for (const q of picker.geometry.userData.mats) { if (i < q.n) { key = q.mat; break; } i -= q.n; } } toggleMat(key); return true;
}
function toggleMat(key) { const m = car.mats.find((q) => q.key === key), on = car.pick.includes(key); if (!on && m.uv < 0) return status(`${m.name} não tem UV, então não recebe textura.`); if (!on && !car.pick.length) car.uv = m.uv; car.pick = on ? car.pick.filter((k) => k !== key) : [...car.pick, key]; select(null); assemble(); modelPanel(true); status((on ? "Sem textura: " : "Com textura: ") + m.name); }

// ------------------------------------------------------------ interface
function setMode(m) { mode = m; $("#work").className = m; document.querySelectorAll("#modes button").forEach((b) => b.classList.toggle("on", b.dataset.m === m)); resize(); need = dirty = true; }
function setTool(t) { tool = t; if (t !== "move") select(null); ui(); need = true; }
const btn = (t, f, on) => el("button", { textContent: t, onclick: f, className: on ? "on" : "" }), big = (t, f, pri) => el("button", { textContent: t, onclick: f, className: "btn" + (pri ? " pri" : "") });
const range = (name, get, set, min, max, done) => { const i = el("input", { type: "range", min, max, step: (max - min) / 200, value: get(), ariaLabel: name }); i.oninput = () => set(+i.value); if (done) i.onchange = done; return el("label", { className: "rng" }, name, i); };
function ui() {
  for (const t of ["move", "brush"]) $("#t-" + t).classList.toggle("on", tool === t);
  const B = $("#bar"); B.replaceChildren(); B.hidden = !(tool === "brush" && picker) && !cur; if (B.hidden) return;
  if (tool === "brush") { const c = info?.color || [0, 0, 0]; B.append(el("span", { className: "sw", title: "Cor do editor de arte", style: `background:rgb(${c.slice(0, 3).map((v) => v * 255).join(",")})` }), range("Tamanho", () => brush.size, (v) => { brush.size = v; need = true; }, 0.005, 0.5), range("Dureza", () => brush.hard, (v) => { brush.hard = v; }, 0, 0.98), range("Opacidade", () => brush.opacity, (v) => { brush.opacity = v; }, 0.02, 1), check("Dois lados", brush.mirror, (v) => { brush.mirror = v; })); return; }
  const m = el("select", { ariaLabel: "Outro lado" }); for (const [k, t] of [[0, "Só deste lado"], [1, "Espelhar no outro lado"], [2, "Repetir legível no outro lado"]]) m.append(el("option", { value: k, textContent: t })); m.value = cur.mirror; m.onchange = () => { cur.mirror = +m.value; dirty = true; commit("Outro lado"); };
  B.append(btn("Virar", () => { cur.flipX = !cur.flipX; dirty = true; commit("Virar"); }), m, range("Dobrar", () => cur.wrap, (v) => { cur.wrap = v; dirty = true; }, 0, 1, () => commit("Dobrar")), btn("Apagar", removeSel), big("Pronto", () => select(null), true));
}
const check = (t, on, f) => { const i = el("input", { type: "checkbox", checked: on }); i.onchange = () => f(i.checked); return el("label", { className: "chk" }, i, el("span", { textContent: t })); };
async function removeSel() { const id = sel; if (!id) return; select(null); await pc.run("layer.delete", { layer: +id }).catch((e) => status("Não consegui apagar: " + e.message)); }
let pop = null; const closePops = () => { pop?.remove(); pop = null; document.querySelectorAll(".open").forEach((b) => b.classList.remove("open")); if (tool === "mat") setTool("move"); };
function popAt(b, cls, ...kids) { const was = b.classList.contains("open"); closePops(); if (was) return null; b.classList.add("open"); pop = el("div", { className: cls }, ...kids); document.body.append(pop); const q = b.getBoundingClientRect(); pop.style.left = Math.max(6, Math.min(innerWidth - pop.offsetWidth - 6, q.left)) + "px"; pop.style.top = q.bottom + 4 + "px"; return pop; }
const menu = (b, items) => popAt(b, "menu", ...items.map((m) => (m ? el("button", { onclick: () => { closePops(); m[1](); } }, el("span", { textContent: m[0] }), el("kbd", { textContent: m[2] || "" })) : el("hr"))));
$("#b-proj").onclick = (e) => menu(e.currentTarget, [["Abrir modelo 3D...", askModel], ["Abrir projeto...", askProject], ["Salvar projeto", saveProject, "Ctrl+S"], 0, ["Como usar", help], ["Sobre", about]]);
$("#b-apply").onclick = (e) => { const L = pc.docs.size ? [["Camada selecionada na arte", applyLayer]] : []; for (const d of pc.docs.values()) if (d.id !== tex) L.push(["Documento: " + stem(d.name), () => applyDoc(d.id).catch(() => status("Este documento não está mais aberto."))]); menu(e.currentTarget, [["Imagem do computador...", () => pickFiles("image/*,.psd")], ...L]); };
$("#b-uv").onclick = () => { uvOn = !uvOn; showUv(); autosaveSoon(); };
$("#b-model").onclick = () => modelPanel();
function modelPanel(keep) {
  if (!car) return askModel(); const b = $("#b-model"); if (keep) { const t = tool; tool = "move"; closePops(); tool = t; } const P = popAt(b, "panel"); if (!P) return;
  const lab = (t) => el("div", { className: "lab", textContent: t }), list = el("div", { className: "mats" });
  for (const m of car.mats) { const c = check(m.name, car.pick.includes(m.key), () => toggleMat(m.key)); c.title = m.uv < 0 ? "Sem UV" : m.name; c.firstChild.disabled = m.uv < 0; list.append(c); }
  P.append(lab("Materiais que usam a textura"), list, el("div", { className: "btns" }, btn("Escolher clicando no modelo", () => { tool = "mat"; ui(); status("Clique nas partes do modelo."); }, tool === "mat")));
  const maps = [0, 1, 2, 3].filter((k) => car.pieces.some((p) => p.uvs[k] && car.pick.includes(p.mat))); if (maps.length > 1) P.append(lab("Mapa UV"), el("div", { className: "btns" }, ...maps.map((k) => btn("UV " + (k + 1), () => { car.uv = k; select(null); assemble(); modelPanel(true); }, car.uv === k))));
  const s = el("select", { ariaLabel: "Documento usado como textura" }); for (const d of pc.docs.values()) s.append(el("option", { value: d.id, textContent: d.name })); s.value = tex; s.onchange = () => useTexture(s.value); P.append(lab("Documento usado como textura"), s);
  const c = el("input", { type: "color", value: look.paint, ariaLabel: "Cor de base" }); c.oninput = () => { look.paint = c.value; need = true; autosaveSoon(); }; P.append(lab("Cor onde a textura é transparente"), c, lab("Posição"), el("div", { className: "btns" }, ...[["Virar de costas", "z", 2], ["Girar 90°", "z", 1], ["Tombar", "x", 1]].map(([t, a, n]) => btn(t, () => { turn(car.pieces, a, n); (car.turns ||= []).push([a, n]); ground(); select(null); stickers.clear(); assemble(true); modelPanel(true); }))));
}
$("#modes").onclick = (e) => e.target.dataset.m && setMode(e.target.dataset.m); $("#t-move").innerHTML = ic.move; $("#t-brush").innerHTML = ic.brush; $("#t-move").onclick = () => setTool("move"); $("#t-brush").onclick = () => setTool("brush"); $("#b-home").innerHTML = ic.maximize; $("#b-home").onclick = () => view("home");
let onFiles = null; const pickFiles = (accept, cb) => { onFiles = cb || ((f) => addFiles(f)); const i = $("#file"); i.accept = accept; i.value = ""; i.click(); }; $("#file").onchange = (e) => { const f = [...e.target.files]; if (f.length) onFiles(f); };
const askModel = () => pickFiles(".glb,.gltf,.obj,.fbx,.bin,.mtl,.png,.jpg,.jpeg,.webp,.tga"), askProject = () => pickFiles(".livery"); $("#openmodel").onclick = askModel; $("#openproj").onclick = askProject;
const help = () => ask("Como usar", "1. Abra o modelo 3D. A textura abre na arte com o UV por cima. 2. Pinte no UV e veja no modelo, ou clique em Aplicar no modelo e arraste a arte em cima do 3D: ela entra no UV já recortada. 3. As camadas ficam todas no editor de arte. Ctrl+Z vale pros dois lados. No 3D, botão direito gira e a roda dá zoom.", []), about = () => ask("Livery Studio 1.1", "O editor de arte é baseado no PhotoCraft, da equipe ArtCraft, sob licença MIT ou Apache 2.0. Este app não é um produto do ArtCraft. As licenças estão na pasta do programa.", []);
$("#grip").onpointerdown = (e) => { const g = e.target; g.setPointerCapture(e.pointerId); $("#pc").style.pointerEvents = "none"; g.onpointermove = (m) => $("#work").style.setProperty("--split", Math.min(innerWidth - 360, Math.max(300, m.clientX)) + "px"); g.onpointerup = () => { g.onpointermove = null; $("#pc").style.pointerEvents = ""; }; };
addEventListener("pointerdown", (e) => { if (pop && !pop.contains(e.target) && !e.target.closest(".open") && e.target !== glc) closePops(); }); addEventListener("blur", () => { if (pop?.className === "menu") closePops(); });
addEventListener("beforeunload", (e) => { if (!saved && !navigator.webdriver) e.preventDefault(); });
let depth = 0; addEventListener("dragenter", (e) => { if (e.dataTransfer.types.includes("Files")) { depth++; $("#drop").classList.add("show"); } }); addEventListener("dragleave", () => { if (--depth <= 0) { depth = 0; $("#drop").classList.remove("show"); } }); addEventListener("dragover", (e) => e.preventDefault());
addEventListener("drop", (e) => { e.preventDefault(); depth = 0; $("#drop").classList.remove("show"); const r = $("#view").getBoundingClientRect(), f = [...e.dataTransfer.files]; if (f.length) addFiles(f, hitModel(e.clientX - r.x, e.clientY - r.y)); });
addEventListener("paste", (e) => { const f = [...e.clipboardData.files]; if (f.length) { e.preventDefault(); addFiles(f, mouse[0] >= 0 ? hitModel(...mouse) : null); } });
addEventListener("keydown", (e) => {
  if (e.target.matches("input[type=text],input[type=number],textarea") || $("#dlg").open) return; const k = e.key.toLowerCase(), c = e.ctrlKey || e.metaKey, stop = (f) => { e.preventDefault(); f(); };
  if (c && k === "z") return stop(() => pc.run(e.shiftKey ? "edit.redo" : "edit.undo").catch(() => {})); if (c && k === "y") return stop(() => pc.run("edit.redo").catch(() => {})); if (c && k === "s") return stop(saveProject); if (c) return;
  if (k === " ") return stop(() => { space = true; }); if (k === "delete" || k === "backspace") return stop(removeSel); if (k === "escape" || k === "enter") return stop(() => { closePops(); select(null); }); if (k === "v") return setTool("move"); if (k === "b") return setTool("brush"); if ("123456".includes(k)) return view(["home", "left", "right", "top", "front", "back"][k - 1]);
  if (k === "[" || k === "]") { brush.size = Math.min(0.5, Math.max(0.005, brush.size * (k === "]" ? 1.2 : 1 / 1.2))); ui(); need = true; }
}); addEventListener("keyup", (e) => { if (e.key === " ") space = false; });
function ask(title, text, opts) { return new Promise((ok) => { const d = $("#dlg"), end = (v) => { d.onclose = null; d.close(); ok(v); }; d.replaceChildren(el("h3", { textContent: title }), el("p", { textContent: text }), el("div", { className: "btns" }, big(opts.length ? "Cancelar" : "Entendi", () => end(null), !opts.length), ...opts.map(([k, t], i) => big(t, () => end(k), i === opts.length - 1)))); d.onclose = () => ok(null); if (!d.open) d.showModal(); }); }

// ------------------------------------------------------------ salvar e exportar
const blobOf = (c) => new Promise((r) => c.toBlob(r, "image/png")), download = (blob, name) => { const a = el("a", { href: URL.createObjectURL(blob), download: name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 9000); };
$("#export").onclick = async () => { const d = docTex(); if (!picker || !d) return ask("Nada pra exportar ainda", "Abra um modelo primeiro.", []); const s = await ask("Exportar textura", "PNG com fundo transparente. Pra PSD, use Arquivo > Salvar como no editor de arte.", [...(MAX >= 8192 ? [["8192", "8K"]] : []), ["1024", "1K"], ["2048", "2K"], ["4096", "4K"]]); if (s) exportAs(+s); };
async function exportAs(size) {
  await busy("Exportando...", async () => { select(null); pc.flush(renderer); const set = engine.makeSet(size); try { engine.stack(set, [BASE], () => ({ tex: docTex().tex })); download(await blobOf(canvasOf(await engine.read(set.out))), "textura_" + stem(car.name) + ".png"); status("Textura exportada"); } finally { engine.freeSet(set); } }).catch((e) => { console.error(e); status("Falhou ao exportar: " + e.message); });
}
const cache = new Map(), pngs = new WeakMap(); let saved = true, booted = false, autoT, autoBusy = false;
async function pack() {
  await readInfo(); const files = {}, meta = { app: "livery-studio", v: 3, look, uvOn, art: [], tex, stickers: [], images: [], model: null };
  for (const d of pc.docs.values()) { let b = cache.get(d.id); if (b?.v !== d.version) try { b = { v: d.version, ext: ".pcraft", b: await pc.exportDoc(d.id, "arte.pcraft") }; cache.set(d.id, b); } catch { if (d.id !== tex) continue; b = { ext: ".png", b: new Uint8Array(await (await blobOf(pc.preview(d, d.w, d.h))).arrayBuffer()) }; } files["art/" + d.id + b.ext] = b.b; meta.art.push({ id: d.id, name: stem(d.name), ext: b.ext }); }
  for (const [i, l] of (info?.flat || []).entries()) { const r = attached(l.id); if (!r) continue; meta.stickers.push({ i, m: r.m }); if (!meta.images.includes(r.m.src)) { meta.images.push(r.m.src); const s = sources.get(r.m.src); if (!pngs.has(s)) pngs.set(s, new Uint8Array(await (await blobOf(s.canvas)).arrayBuffer())); files["img/" + r.m.src + ".png"] = pngs.get(s); } }
  if (modelFiles) { meta.model = { files: modelFiles.map((f) => f.name), pick: car.pick, uv: car.uv, turns: car.turns || [] }; for (const f of modelFiles) files["model/" + f.name] = f.raw ||= new Uint8Array(await f.arrayBuffer()); }
  files["projeto.json"] = strToU8(JSON.stringify(meta)); return files;
}
async function saveProject() { try { await busy("Salvando...", async () => { const f = await pack(), z = {}; for (const k in f) z[k] = [f[k], { level: /png|pcraft|glb/.test(k) ? 0 : 6 }]; download(new Blob([zipSync(z)]), (car ? stem(car.name) : "projeto") + ".livery"); }); saved = true; status("Projeto salvo"); } catch (e) { console.error(e); status("Não consegui salvar: " + e.message); } }
const openProject = (file) => busy("Abrindo o projeto...", async () => { await unpack(unzipSync(new Uint8Array(await file.arrayBuffer()))); status("Projeto aberto"); }).catch((e) => { console.error(e); status("Não consegui abrir este projeto."); });
const imgOf = async (b) => { const u = URL.createObjectURL(new Blob([b])), i = new Image(); i.src = u; await i.decode(); const c = toCanvas(i); URL.revokeObjectURL(u); return c; };
async function unpack(files) {
  const meta = JSON.parse(strFromU8(files["projeto.json"])); if (meta.app !== "livery-studio") throw new Error("formato"); select(null);
  if (meta.model) await loadModel(meta.model.files.map((n) => { const f = new File([files["model/" + n]], n); f.raw = files["model/" + n]; return f; }), meta.model);
  const ids = new Map(), order = [...meta.art].sort((a, b) => (a.id === meta.tex) - (b.id === meta.tex)); for (const a of order) { const ext = a.ext || (a.png ? ".png" : ".pcraft"), d = await openInEditor(a.name + ext, files["art/" + a.id + ext]).catch((e) => console.warn(a.name, e)); if (d) ids.set(a.id, d.id); }
  if (meta.v < 3) return upgrade(meta, files, ids); look = meta.look || look; uvOn = meta.uvOn !== false; useTexture(ids.get(meta.tex) || ""); for (const k of meta.images) sources.set(k, makeSource(await imgOf(files["img/" + k + ".png"])));
  await readInfo(); for (const { i, m } of meta.stickers) { const l = info?.flat[i]; if (l && l.stamp !== "0") stickers.set(l.id, [{ stamp: l.stamp, m }]); } dirty = true; ui();
}
// Projeto da versao 1: o que ficava em camadas do 3D passa pra camadas da textura
async function upgrade(meta, files, ids) {
  const L = meta.doc.layers, base = L.find((l) => l.live && l.space === "uv"); look = { paint: meta.doc.paint, rough: meta.doc.rough, metal: meta.doc.metal }; if (base && ids.get(base.live.doc)) useTexture(ids.get(base.live.doc)); else await newTexture(); let lost = 0;
  for (const l of L) { if (l === base || !l.visible) continue; let c = null;
    if (l.live && ids.has(l.live.doc)) { const now = await pc.render(ids.get(l.live.doc), "", l.live.region).catch(() => null); if (now) c = canvasOf(now); } else if (l.type === "image") c = await imgOf(files["img/" + l.src + ".png"]); else if (l.type === "text") c = drawText(l.text); else if (l.type === "shape") c = drawShape(l.shape);
    else if (l.type === "paint" && files[`buf/${l.id}.paint.png`]) { const d = docTex(), t = el("canvas", { width: d.w, height: d.h }); t.getContext("2d").drawImage(await imgOf(files[`buf/${l.id}.paint.png`]), 0, 0, d.w, d.h); const q = cut(t.getContext("2d").getImageData(0, 0, d.w, d.h), d); if (q.rect.w) await pc.put(tex, "", l.name, "Projeto antigo", q.rect, q.data, true); continue; }
    if (!c || l.space === "uv") { lost++; continue; } const src = uid(); sources.set(src, makeSource(c)); select(null); cur = { name: l.name, src, o: l.o, r: l.r, u: l.u, w: l.w, h: l.h, depth: l.depth, angle: l.angle, wrap: l.wrap || 0, mirror: l.mirror, flipX: l.flipX, side: "free" }; await commit("Projeto antigo"); }
  select(null); if (lost) status(`Projeto da versão anterior aberto. ${lost} camada(s) não puderam ser convertidas.`);
}
const db = () => new Promise((ok, no) => { const r = indexedDB.open("livery-studio", 2); r.onupgradeneeded = () => { for (const n of [...r.result.objectStoreNames]) r.result.deleteObjectStore(n); r.result.createObjectStore("s"); }; r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
function autosaveSoon() { if (!booted) return; saved = false; clearTimeout(autoT); autoT = setTimeout(autosave, 12000); }
async function autosave() { if (drag || stroke || putting || autoBusy || $("#dlg").open) return autosaveSoon(); autoBusy = true; try { const f = await pack(); (await db()).transaction("s", "readwrite").objectStore("s").put(f, "auto"); } catch (e) { console.warn(e); } finally { autoBusy = false; } }
(async () => {
  setMode("both"); ui(); frame();
  try { const t = (await db()).transaction("s").objectStore("s").get("auto"); await new Promise((q) => { t.onsuccess = t.onerror = q; }); if (t.result) { await unpack(t.result); status("Continuando de onde você parou"); } } catch (e) { console.warn(e); }
  booted = true;
})();
window.__ls = { engine, pc, addFiles, apply, applyLayer, applyDoc, exportAs, loadModel, pack, unpack, autosave, setMode, setTool, select, view, stickers, hitModel, toScreen, commit, readInfo, get info() { return info; }, get tex() { return tex; }, get cur() { return cur; }, get sel() { return sel; }, get car() { return car; }, get box() { return box; }, get busy() { return putting; }, read: (rt) => engine.read(rt) };
