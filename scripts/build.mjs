// Junta tudo em dist/web. DEV=1 deixa o código legível.
import { build } from "esbuild";
import { readFileSync, writeFileSync, mkdirSync, cpSync, existsSync, rmSync } from "fs";
process.chdir(new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
if (!existsSync("editor/dist/photocraft-web_bg.wasm")) { console.error("Falta o editor de arte. Rode antes: npm run editor"); process.exit(1); }
const icons = {};
for (const n of ["move", "brush", "maximize"]) {
  const raw = readFileSync(`node_modules/lucide-static/icons/${n}.svg`, "utf8"), a = raw.indexOf("<svg");
  icons[n] = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">${raw.slice(raw.indexOf(">", a) + 1, raw.lastIndexOf("</svg>")).replace(/\s*\n\s*/g, "")}</svg>`;
}
writeFileSync("src/icons.js", "export const ic = " + JSON.stringify(icons) + ";\n");
const D = "dist/web"; rmSync(D, { recursive: true, force: true }); mkdirSync(D, { recursive: true });
await build({ entryPoints: ["src/app.js"], bundle: true, minify: !process.env.DEV, format: "esm", outfile: D + "/app.js", target: "chrome120", legalComments: "none" });
for (const f of ["index.html", "pc.html"]) cpSync("src/" + f, D + "/" + f);
cpSync("assets/icon.png", D + "/icon.png");
cpSync("editor/dist/fonts", D + "/fonts-ui", { recursive: true });
for (const f of ["photocraft-web.js", "photocraft-web_bg.wasm", "snippets"]) if (existsSync("editor/dist/" + f)) cpSync("editor/dist/" + f, D + "/pc/" + f, { recursive: true });
cpSync("node_modules/three/examples/jsm/libs/draco/gltf", D + "/draco", { recursive: true });
console.log("Pronto em dist/web");
