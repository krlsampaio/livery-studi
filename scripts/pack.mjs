// Monta a pasta do Windows em dist/Livery Studio, com o Electron oficial. Precisa do comando unzip ou tar.
import { execFileSync } from "child_process";
import { createHash } from "crypto";
import { readFileSync, writeFileSync, rmSync, renameSync, existsSync, mkdirSync, cpSync, readdirSync } from "fs";
import * as R from "resedit";
process.chdir(new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const V = "45.8.2", SHA = "995589212d0daceb6e37e828dcc565765c343aba9bf2b7acbc4f912c8b1be3b3", ZIP = `.cache/electron-${V}-win32-x64.zip`, OUT = "dist/Livery Studio";
if (!existsSync("dist/web/app.js")) { console.error("Rode antes: npm run build"); process.exit(1); }
if (!existsSync(ZIP)) {
  console.log("Baixando o Electron " + V); mkdirSync(".cache", { recursive: true });
  execFileSync("curl", ["-fL", "-sS", "--retry", "5", "--retry-all-errors", "-C", "-", "-o", ZIP + ".parte", `https://github.com/electron/electron/releases/download/v${V}/electron-v${V}-win32-x64.zip`], { stdio: "inherit" }); renameSync(ZIP + ".parte", ZIP);
}
if (createHash("sha256").update(readFileSync(ZIP)).digest("hex") !== SHA) { rmSync(ZIP); throw new Error("O Electron baixado não confere. Rode de novo."); }
rmSync(OUT, { recursive: true, force: true }); mkdirSync(OUT, { recursive: true });
process.platform === "win32" ? execFileSync("tar", ["-xf", ZIP, "-C", OUT]) : execFileSync("unzip", ["-q", ZIP, "-d", OUT]);
for (const f of readdirSync(OUT + "/locales")) if (!["en-US.pak", "pt-BR.pak"].includes(f)) rmSync(OUT + "/locales/" + f);
const app = OUT + "/resources/app"; mkdirSync(app, { recursive: true });
for (const f of ["package.json", "main.js", "fonts.js"]) cpSync("desktop/" + f, app + "/" + f);
cpSync("dist/web", app + "/web", { recursive: true }); cpSync("desktop/licencas", OUT + "/licencas", { recursive: true });
cpSync("LICENSE", OUT + "/licencas/Livery-Studio-MIT.txt"); cpSync("desktop/LEIA-ME.txt", OUT + "/LEIA-ME.txt");
// Nome, versão e ícone do programa
const ver = JSON.parse(readFileSync("package.json", "utf8")).version.split(".").map(Number);
const exe = R.NtExecutable.from(readFileSync(OUT + "/electron.exe")), res = R.NtExecutableResource.from(exe), ico = R.Data.IconFile.from(readFileSync("assets/icon.ico"));
const g = R.Resource.IconGroupEntry.fromEntries(res.entries)[0]; R.Resource.IconGroupEntry.replaceIconsForResource(res.entries, g.id, g.lang, ico.icons.map((i) => i.data));
const v = R.Resource.VersionInfo.fromEntries(res.entries)[0]; v.setFileVersion(...ver, 0); v.setProductVersion(...ver, 0);
for (const l of v.getAvailableLanguages()) v.setStringValues(l, { ProductName: "Livery Studio", FileDescription: "Livery Studio", CompanyName: "Livery Studio", InternalName: "LiveryStudio", OriginalFilename: "Livery Studio.exe", LegalCopyright: "Editor de arte baseado no PhotoCraft (MIT/Apache-2.0)" });
v.outputToResourceEntries(res.entries); res.outputResource(exe);
writeFileSync(OUT + "/Livery Studio.exe", Buffer.from(exe.generate())); rmSync(OUT + "/electron.exe");
console.log("Pronto em " + OUT);
