// Fontes instaladas no PC, no formato que o editor de arte le (familia | estilo | arquivo).
const fs = require("fs"), path = require("path"), os = require("os");
const dirs = () => process.platform === "win32" ? [path.join(process.env.WINDIR || "C:\\Windows", "Fonts"), path.join(process.env.LOCALAPPDATA || "", "Microsoft", "Windows", "Fonts")] : ["/usr/share/fonts", path.join(os.homedir(), ".fonts")];
function walk(d, out, depth = 0) { let l = []; try { l = fs.readdirSync(d, { withFileTypes: true }); } catch { return out; } for (const e of l) { const p = path.join(d, e.name); if (e.isDirectory()) { if (depth < 4) walk(p, out, depth + 1); } else if (/\.(ttf|otf)$/i.test(e.name)) out.push(p); } return out; }
// Le so a tabela "name"
function names(file) {
  const fd = fs.openSync(file, "r");
  try {
    const h = Buffer.alloc(12); fs.readSync(fd, h, 0, 12, 0); const n = h.readUInt16BE(4); if (n > 64) return null;
    const dir = Buffer.alloc(n * 16); fs.readSync(fd, dir, 0, dir.length, 12);
    for (let i = 0; i < n; i++) if (dir.toString("latin1", i * 16, i * 16 + 4) === "name") {
      const at = dir.readUInt32BE(i * 16 + 8), len = Math.min(dir.readUInt32BE(i * 16 + 12), 1 << 20), t = Buffer.alloc(len); fs.readSync(fd, t, 0, len, at);
      const count = t.readUInt16BE(2), base = t.readUInt16BE(4), got = {};
      for (let k = 0; k < count; k++) { const o = 6 + k * 12, plat = t.readUInt16BE(o), lang = t.readUInt16BE(o + 4), id = t.readUInt16BE(o + 6); if (![1, 2, 16, 17].includes(id) || plat !== 3 || (lang !== 0x409 && got[id])) continue; const L = t.readUInt16BE(o + 8), s = base + t.readUInt16BE(o + 10); got[id] = Buffer.from(t.subarray(s, s + L)).swap16().toString("utf16le"); }
      return { family: got[16] || got[1], style: got[17] || got[2] || "Regular" };
    }
  } catch { return null; } finally { fs.closeSync(fd); }
  return null;
}
let files = null, text = "";
function load() {
  if (files) return; files = new Map(); const lines = [];
  for (const d of dirs()) for (const p of walk(d, [])) { const n = names(p); if (!n?.family || n.family.startsWith(".") || /\|/.test(n.family)) continue; const id = files.size + path.extname(p).toLowerCase(); files.set(id, p); lines.push(`${n.family} | ${n.style.replace(/\|/g, "")} | fonts/${id}`); }
  text = lines.sort().join("\n") + "\n";
}
module.exports = { manifest() { load(); return text; }, file(id) { load(); return files.get(id); } };
