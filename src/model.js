// Abre o modelo 3D, deixa com 4,5 de tamanho (Z pra cima) e separa o que recebe a textura.
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/examples/jsm/loaders/DRACOLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { OBJLoader } from "three/examples/jsm/loaders/OBJLoader.js";
import { MTLLoader } from "three/examples/jsm/loaders/MTLLoader.js";
import { FBXLoader } from "three/examples/jsm/loaders/FBXLoader.js";

export const MODEL_EXT = /\.(glb|gltf|obj|fbx)$/i;
export const SIDE_EXT = /\.(bin|mtl|png|jpe?g|webp|bmp|tga|dds|ktx2)$/i;

export async function openModel(files) {
  const main = files.find((f) => MODEL_EXT.test(f.name));
  if (!main) throw new Error("Escolha um arquivo OBJ, GLB, GLTF ou FBX.");
  const ext = main.name.split(".").pop().toLowerCase(), urls = [], byName = new Map(files.map((f) => [f.name.toLowerCase(), f])), missing = new Set();
  const man = new THREE.LoadingManager();
  const blank = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
  man.setURLModifier((u) => {
    if (/^(data|blob):/.test(u)) return u;
    const n = decodeURIComponent(u.split(/[\\/]/).pop()).toLowerCase(), f = byName.get(n);
    if (!f) { missing.add(n); return /\.bin$/.test(n) ? u : blank; }
    const b = URL.createObjectURL(f); urls.push(b); return b;
  });
  let root;
  try {
    if (ext === "obj") {
      const l = new OBJLoader(man), text = await main.text(), mtl = files.find((f) => /\.mtl$/i.test(f.name));
      if (mtl) { const m = new MTLLoader(man).parse(await mtl.text(), ""); m.preload(); l.setMaterials(m); }
      root = l.parse(text);
    } else if (ext === "fbx") root = new FBXLoader(man).parse(await main.arrayBuffer(), "");
    else {
      const l = new GLTFLoader(man); l.setMeshoptDecoder(MeshoptDecoder);
      const d = new DRACOLoader(man); d.setDecoderPath("draco/"); l.setDRACOLoader(d);
      const data = ext === "gltf" ? await main.text() : await main.arrayBuffer();
      root = (await l.parseAsync(data, "")).scene; d.dispose();
    }
  } catch (e) {
    const bin = [...missing].filter((m) => m.endsWith(".bin"));
    if (bin.length) throw new Error(`Falta o arquivo ${bin[0]}. Selecione o .gltf junto com o .bin e as texturas, ou exporte em .glb.`);
    throw new Error("Não consegui ler este modelo: " + e.message);
  } finally { setTimeout(() => urls.forEach((u) => URL.revokeObjectURL(u)), 20000); }
  const car = split(root, /^gl/.test(ext)); car.name = main.name; car.missing = [...missing];
  return car;
}

function split(root, gltf) {
  root.updateMatrixWorld(true);
  const pieces = [], mats = new Map(), v = new THREE.Vector3(), nm = new THREE.Matrix3();
  root.traverse((o) => {
    if (!o.isMesh || !o.geometry?.attributes.position) return;
    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry; if (!g.attributes.normal) g.computeVertexNormals();
    const P = g.attributes.position, N = g.attributes.normal, n = P.count - P.count % 3, list = [].concat(o.material);
    if (!n) return;
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3); nm.getNormalMatrix(o.matrixWorld);
    const flip = o.matrixWorld.determinant() < 0;
    for (let i = 0; i < n; i++) {
      const j = flip ? i - i % 3 + [0, 2, 1][i % 3] : i;
      v.fromBufferAttribute(P, j); if (o.isSkinnedMesh) o.applyBoneTransform(o.geometry.index ? o.geometry.index.getX(j) : j, v); v.applyMatrix4(o.matrixWorld); pos.set([v.x, -v.z, v.y], i * 3);
      v.fromBufferAttribute(N, j).applyMatrix3(nm).normalize(); nor.set([v.x, -v.z, v.y], i * 3);
    }
    const uvs = ["uv", "uv1", "uv2", "uv3"].map((k) => { const a = g.attributes[k]; if (!a) return null; const u = new Float32Array(n * 2); for (let i = 0; i < n; i++) { const j = flip ? i - i % 3 + [0, 2, 1][i % 3] : i; u[i * 2] = a.getX(j); u[i * 2 + 1] = a.getY(j); } return u; });
    let named = o; while (named && !named.name && named.parent) named = named.parent;
    const name = (o.parent?.isGroup && o.parent.name && o.parent.children.every((c) => c.isMesh) && o.parent !== root ? o.parent.name : named?.name) || "Peça " + (pieces.length + 1);
    for (const r of g.groups.length && Array.isArray(o.material) ? g.groups : [{ start: 0, count: n, materialIndex: 0 }]) {
      const m = list[r.materialIndex] || list[0], a = r.start, b = Math.min(n, r.start + r.count); if (b <= a) continue;
      const key = m?.name || m?.uuid || "sem"; if (!mats.has(key)) mats.set(key, { key, name: m?.name || "Material " + (mats.size + 1), src: m, gltf });
      pieces.push({ name, mat: key, pos: pos.subarray(a * 3, b * 3), nor: nor.subarray(a * 3, b * 3), uvs: uvs.map((u, k) => u && { k, d: cutV(u, a, b) }) });
    }
  });
  if (!pieces.length) throw new Error("O arquivo não tem nenhuma malha.");
  // o UV do glTF comeca em cima; o do OBJ e FBX, embaixo
  function cutV(u, a, b) { const d = u.slice(a * 2, b * 2); if (gltf) for (let i = 1; i < d.length; i += 2) d[i] = 1 - d[i]; return d; }
  orient(pieces, [...mats.values()].map((m) => m.name).concat(pieces.map((p) => p.name)));
  for (const m of mats.values()) Object.assign(m, rate(m, pieces.filter((p) => p.mat === m.key)));
  const best = [...mats.values()].filter((m) => m.score > 0).sort((a, b) => b.score - a.score)[0] || [...mats.values()].filter((m) => m.uv >= 0).sort((a, b) => b.area - a.area)[0];
  return { pieces, mats: [...mats.values()].sort((a, b) => b.area - a.area), pick: best ? [best.key] : [], uv: best ? Math.max(0, best.uv) : 0 };
}

export function bounds(pieces) { const b = new THREE.Box3(), v = new THREE.Vector3(); for (const p of pieces) for (let i = 0; i < p.pos.length; i += 3) b.expandByPoint(v.fromArray(p.pos, i)); return b; }
// So mexe na posicao quando os nomes mostram que e um veiculo; o resto fica como veio
function orient(pieces, names) {
  const size = () => bounds(pieces).getSize(new THREE.Vector3()); let s = size();
  if (names.filter((n) => /wheel|tire|tyre|door|bonnet|bumper|windscreen|windshield|vehicle|chassis|boot|roda|pneu|porta|cap[oô]|parachoque|para-choque/i.test(n)).length >= 2) {
    if (s.y < s.z * 1.02 && s.z > s.x) turn(pieces, "x", 3);         // OBJ que ja veio com Z pra cima
    s = size(); if (s.x > s.y * 1.15) turn(pieces, "z", 1);
  }
  const b = bounds(pieces), c = b.getCenter(new THREE.Vector3()), t = b.getSize(new THREE.Vector3()), k = 4.5 / Math.max(t.x, t.y, t.z, 1e-9);
  for (const p of pieces) for (let i = 0; i < p.pos.length; i += 3) { p.pos[i] = (p.pos[i] - c.x) * k; p.pos[i + 1] = (p.pos[i + 1] - c.y) * k; p.pos[i + 2] = (p.pos[i + 2] - b.min.z) * k; }
}
// 90 graus em torno de um eixo
export function turn(pieces, axis, times) {
  for (let t = 0; t < times; t++) for (const p of pieces) for (const a of [p.pos, p.nor]) for (let i = 0; i < a.length; i += 3) { const [x, y, z] = [a[i], a[i + 1], a[i + 2]]; if (axis === "x") { a[i + 1] = -z; a[i + 2] = y; } else if (axis === "y") { a[i] = z; a[i + 2] = -x; } else { a[i] = -y; a[i + 1] = x; } }
}
// Qual material e qual mapa UV tem mais cara de livery
function rate(m, list) {
  let area = 0; const G = 256, uvs = [0, 1, 2, 3].map((k) => (list.every((p) => p.uvs[k]) ? { k, ok: 0, sum: 0, hit: new Uint8Array(G * G) } : null));
  for (const p of list) for (let i = 0, j = 0; i < p.pos.length; i += 9, j += 6) {
    const q = p.pos, ax = q[i + 3] - q[i], ay = q[i + 4] - q[i + 1], az = q[i + 5] - q[i + 2], bx = q[i + 6] - q[i], by = q[i + 7] - q[i + 1], bz = q[i + 8] - q[i + 2];
    const A = Math.hypot(ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx) / 2; area += A;
    for (const u of uvs) if (u) {
      const d = p.uvs[u.k].d, U = Math.abs((d[j + 2] - d[j]) * (d[j + 5] - d[j + 1]) - (d[j + 3] - d[j + 1]) * (d[j + 4] - d[j])) / 2; if (U < 1e-10) continue; u.ok += A; u.sum += U;
      const fx = Math.floor((d[j] + d[j + 2] + d[j + 4]) / 3), fy = Math.floor((d[j + 1] + d[j + 3] + d[j + 5]) / 3), n = Math.min(24, Math.ceil(Math.sqrt(U) * G * 1.6) + 1);
      for (let a = 0; a <= n; a++) for (let b = 0; b <= n - a; b++) { const s = a / n, t = b / n, x = (d[j] + (d[j + 2] - d[j]) * s + (d[j + 4] - d[j]) * t - fx) * G | 0, y = (d[j + 1] + (d[j + 3] - d[j + 1]) * s + (d[j + 5] - d[j + 1]) * t - fy) * G | 0; if (x >= 0 && y >= 0 && x < G && y < G) u.hit[y * G + x] = 1; }
    }
  }
  let uv = -1, low = 1e9; const maps = [];
  for (const u of uvs) if (u) { let h = 0; for (const x of u.hit) h += x; const over = u.sum * G * G / Math.max(h, 1), valid = u.ok / Math.max(area, 1e-9); maps.push({ k: u.k, valid, over }); if (valid > 0.6) { const c = over + (1 - valid) * 2; if (c < low - 0.08) { low = c; uv = u.k; } } }
  const tex = m.src?.map?.name || "", n = (m.name + " " + tex).toLowerCase();
  let score = uv < 0 ? 0 : /sign|livery|skin|adesiv/.test(n) ? 10 : /paint|body|lataria|carroc|primary|exterior/.test(n) ? 5 : 0;
  if (score && /glass|vidro|interior|chassis|wheel|tire|pneu|light/.test(n)) score = 0;
  if (score) score += area / 100 - Math.max(0, low - 1);
  return { area, uv, score, maps };
}

// Monta as malhas da cena a partir da escolha de materiais
export function build(car) {
  const on = new Set(car.pick), live = car.pieces.filter((p) => on.has(p.mat) && p.uvs[car.uv]), rest = new Map();
  for (const p of car.pieces) if (!live.includes(p)) rest.has(p.mat) ? rest.get(p.mat).push(p) : rest.set(p.mat, [p]);
  const cat = (list, f, k) => { const o = new Float32Array(list.reduce((n, p) => n + p.pos.length / 3 * k, 0)); let at = 0; for (const p of list) { o.set(f(p), at); at += p.pos.length / 3 * k; } return o; };
  const geo = (list) => new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(cat(list, (p) => p.pos, 3), 3)).setAttribute("normal", new THREE.BufferAttribute(cat(list, (p) => p.nor, 3), 3));
  let livery = null; const names = [...new Set(live.map((p) => p.name))];
  if (live.length) {
    livery = geo(live); const uv = cat(live, (p) => p.uvs[car.uv].d, 2);
    for (let i = 0; i < uv.length; i += 6) { const x = Math.floor((uv[i] + uv[i + 2] + uv[i + 4]) / 3), y = Math.floor((uv[i + 1] + uv[i + 3] + uv[i + 5]) / 3); if (x || y) for (let k = 0; k < 6; k += 2) { uv[i + k] -= x; uv[i + k + 1] -= y; } }
    livery.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    livery.setAttribute("aPart", new THREE.BufferAttribute(cat(live, (p) => new Float32Array(p.pos.length / 3).fill(names.indexOf(p.name)), 1), 1));
    livery.userData.mats = live.map((p) => ({ mat: p.mat, n: p.pos.length / 3 }));
  }
  const others = [...rest].map(([key, list]) => {
    const g = geo(list), m = car.mats.find((x) => x.key === key), u = list.every((p) => p.uvs[0]);
    if (u) { const d = cat(list, (p) => p.uvs[0].d, 2); g.setAttribute("uv", new THREE.BufferAttribute(d, 2)); }
    return { key, geometry: g, material: look(m, u) };
  });
  return { livery, parts: names.map((name) => ({ name })), others, box: bounds(live.length ? live : car.pieces), whole: bounds(car.pieces), ...(livery ? edges(livery.attributes.uv.array) : { lines: new Float32Array(0), inner: new Float32Array(0) }) };
}
function look(m, uv) {
  if (m.look) return m.look; const s = m.src || {}, n = m.name.toLowerCase(), glass = /glass|vidro|window|windshield|janela/.test(n);
  const o = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: s.roughness ?? 0.55, metalness: Math.min(s.metalness ?? 0.1, 0.8) });
  if (glass) o.setValues({ color: "#11161a", transparent: true, opacity: 0.5, roughness: 0.05, depthWrite: false });
  else { if (s.color) o.color.copy(s.color); if (s.map?.image && uv && (s.map.channel || 0) === 0 && (s.map.image.width || 0) > 1) { o.map = s.map.clone(); if (m.gltf) { o.map.repeat.set(1, -1); o.map.offset.set(0, 1); } o.map.wrapS = o.map.wrapT = THREE.RepeatWrapping; o.map.colorSpace = THREE.SRGBColorSpace; o.map.needsUpdate = true; if (!s.isMeshStandardMaterial) o.color.set("#fff"); } else if (!s.color || s.color.getHex() === 0xffffff) o.color.set("#8d9196"); if (s.transparent && s.opacity < 1) { o.transparent = true; o.opacity = s.opacity; } if (s.alphaTest) o.alphaTest = s.alphaTest; }
  return (m.look = o);
}
// Contorno das ilhas (arestas que aparecem uma vez so) e a malha de dentro
function edges(uv) {
  const map = new Map(), q = (v) => Math.round(v * 16384) + 200000;
  for (let i = 0; i < uv.length; i += 6) for (let k = 0; k < 3; k++) {
    const a = i + k * 2, b = i + (k + 1) % 3 * 2, A = q(uv[a]) * 1048576 + q(uv[a + 1]), B = q(uv[b]) * 1048576 + q(uv[b + 1]); if (A === B) continue;
    const key = A < B ? A + "_" + B : B + "_" + A, e = map.get(key); if (e) e.n++; else map.set(key, { n: 1, a, b });
  }
  const o = [], q2 = []; for (const e of map.values()) (e.n === 1 ? o : q2).push(uv[e.a], uv[e.a + 1], uv[e.b], uv[e.b + 1]);
  return { lines: new Float32Array(o), inner: new Float32Array(q2) };
}
