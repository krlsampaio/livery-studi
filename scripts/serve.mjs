// Abre o app no navegador, só pra desenvolver: http://127.0.0.1:8899
import http from "http";
import { readFileSync, existsSync, statSync } from "fs";
import { extname, join, normalize } from "path";
import { fileURLToPath } from "url";
const ROOT = fileURLToPath(new URL("../dist/web", import.meta.url));
const T = { ".html": "text/html", ".js": "text/javascript", ".wasm": "application/wasm", ".png": "image/png", ".ttf": "font/ttf" };
http.createServer((q, r) => {
  let f; try { f = join(ROOT, normalize(decodeURIComponent(q.url.split("?")[0]))); } catch { r.writeHead(400); return r.end(); }
  if (f.endsWith("/") || f.endsWith("\\")) f += "index.html";
  if (!f.startsWith(ROOT) || !existsSync(f) || statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { "Content-Type": T[extname(f)] || "application/octet-stream" }); r.end(readFileSync(f));
}).listen(8899, "127.0.0.1", () => console.log("http://127.0.0.1:8899"));
