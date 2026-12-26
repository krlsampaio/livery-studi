// Desenha textos e formas num canvas; viram camadas como qualquer imagem.
export const SHAPES = { rect: "Retângulo", slant: "Faixa inclinada", fade: "Faixa com degradê", stripes: "Três faixas", ellipse: "Círculo", triangle: "Triângulo", chevron: "Seta", star: "Estrela" };

export function drawShape(s) {
  const c = document.createElement("canvas"), W = 1024, H = s.kind === "ellipse" || s.kind === "star" || s.kind === "triangle" ? 1024 : 512;
  c.width = W; c.height = H;
  const g = c.getContext("2d");
  g.fillStyle = s.color;
  const poly = (...p) => { g.beginPath(); p.forEach(([x, y], i) => g[i ? "lineTo" : "moveTo"](x * W, y * H)); g.closePath(); g.fill(); };
  if (s.kind === "rect") g.fillRect(0, 0, W, H);
  if (s.kind === "slant") poly([0.25, 0], [1, 0], [0.75, 1], [0, 1]);
  if (s.kind === "fade") {
    const k = g.createLinearGradient(0, 0, W, 0);
    k.addColorStop(0, s.color); k.addColorStop(1, s.color + "00");
    g.fillStyle = k; g.fillRect(0, 0, W, H);
  }
  if (s.kind === "stripes") [[0, 0.44], [0.54, 0.74], [0.84, 0.94]].forEach(([a, b]) => g.fillRect(0, a * H, W, (b - a) * H));
  if (s.kind === "ellipse") { g.beginPath(); g.ellipse(W / 2, H / 2, W / 2 - 1, H / 2 - 1, 0, 0, 7); g.fill(); }
  if (s.kind === "triangle") poly([0.5, 0], [1, 1], [0, 1]);
  if (s.kind === "chevron") poly([0, 0], [0.55, 0], [1, 0.5], [0.55, 1], [0, 1], [0.45, 0.5]);
  if (s.kind === "star") poly(...Array.from({ length: 10 }, (_, i) => { const a = i * Math.PI / 5 - Math.PI / 2, r = i % 2 ? 0.2 : 0.5; return [0.5 + Math.cos(a) * r, 0.5 + Math.sin(a) * r]; }));
  return c;
}

export function drawText(t) {
  const px = 240, c = document.createElement("canvas"), g = c.getContext("2d");
  const lines = (t.text || " ").split("\n");
  const setup = () => {
    g.font = `${t.italic ? "italic " : ""}${t.bold ? 800 : 400} ${px}px "${t.font}", sans-serif`;
    g.letterSpacing = t.spacing * px + "px";
    g.textBaseline = "alphabetic"; g.lineJoin = "round"; g.textAlign = "center";
  };
  setup();
  const m = lines.map((l) => g.measureText(l));
  const asc = Math.max(...m.map((x) => x.actualBoundingBoxAscent), 10), desc = Math.max(...m.map((x) => x.actualBoundingBoxDescent), 0);
  const pad = Math.ceil(t.outline * px + 6), lh = px * 1.05;
  const w = Math.max(...m.map((x) => x.actualBoundingBoxLeft + x.actualBoundingBoxRight), 10) + t.spacing * px;
  c.width = Math.min(4096, Math.ceil(w + pad * 2 + px * 0.1)); c.height = Math.min(4096, Math.ceil(asc + desc + lh * (lines.length - 1) + pad * 2));
  setup();
  lines.forEach((l, i) => {
    const y = pad + asc + i * lh;
    if (t.outline > 0) { g.lineWidth = t.outline * px * 2; g.strokeStyle = t.outlineColor; g.strokeText(l, c.width / 2, y); }
    g.fillStyle = t.color; g.fillText(l, c.width / 2, y);
  });
  return c;
}
