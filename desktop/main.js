const { app, BrowserWindow, protocol, dialog, shell, session, Menu } = require("electron");
const fs = require("fs"), path = require("path"), fonts = require("./fonts");
const ROOT = path.join(__dirname, "web"), TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".wasm": "application/wasm", ".png": "image/png", ".ttf": "font/ttf" };
protocol.registerSchemesAsPrivileged([{ scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, codeCache: true } }]);
if (!app.requestSingleInstanceLock()) app.quit();
app.commandLine.appendSwitch("force_high_performance_gpu");
let win = null;
const send = (body, type) => new Response(body, { headers: { "Content-Type": type, "Cache-Control": "no-cache" } });
async function serve(req) {
  const p = decodeURIComponent(new URL(req.url).pathname);
  if (p === "/fonts/manifest.txt") return send(fonts.manifest(), "text/plain; charset=utf-8");
  if (p.startsWith("/fonts/")) { const f = fonts.file(p.slice(7)); return f ? send(await fs.promises.readFile(f), "font/ttf") : new Response("", { status: 404 }); }
  const f = path.normalize(path.join(ROOT, p === "/" ? "index.html" : p));
  if (!f.startsWith(ROOT + path.sep)) return new Response("", { status: 403 });
  try { return send(await fs.promises.readFile(f), TYPES[path.extname(f)] || "application/octet-stream"); } catch { return new Response("", { status: 404 }); }
}
app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  protocol.handle("app", serve);
  const allow = new Set(["clipboard-read", "clipboard-sanitized-write", "local-fonts", "fullscreen"]);
  session.defaultSession.setPermissionRequestHandler((_, p, cb) => cb(allow.has(p))); session.defaultSession.setPermissionCheckHandler((_, p) => allow.has(p));
  session.defaultSession.on("will-download", (_, item) => { item.setSaveDialogOptions({ defaultPath: path.join(app.getPath("documents"), item.getFilename()) }); });
  win = new BrowserWindow({ width: 1500, height: 900, minWidth: 980, minHeight: 620, backgroundColor: "#1e1e1e", icon: path.join(ROOT, "icon.png"), title: "Livery Studio", show: false, webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false } });
  win.once("ready-to-show", () => { win.maximize(); win.show(); });
  win.webContents.on("will-prevent-unload", (e) => { if (dialog.showMessageBoxSync(win, { type: "question", buttons: ["Sair", "Voltar"], defaultId: 1, cancelId: 1, message: "Sair do Livery Studio?", detail: "A arte tem mudanças que não foram salvas em arquivo. O app guarda uma cópia automática, mas o mais seguro é salvar o projeto antes." }) === 0) e.preventDefault(); });
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:/.test(url)) shell.openExternal(url); return { action: "deny" }; });
  win.webContents.on("will-navigate", (e, u) => { if (!u.startsWith("app://studio/")) e.preventDefault(); });
  if (process.argv.includes("--dev")) win.webContents.openDevTools();
  win.loadURL("app://studio/index.html");
});
app.on("second-instance", () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.on("window-all-closed", () => app.quit());
