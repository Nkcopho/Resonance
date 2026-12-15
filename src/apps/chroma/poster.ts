// ---------------------------------------------------------------------------
// Chroma's preview art and file formats. The poster is a seeded geometric
// composition (circles, bars, arcs) that uses every colour at once, so you
// see the palette working together rather than as chips.
// ---------------------------------------------------------------------------
import { rng } from '../../shared/random';
import { hexToLch, hexToRgb } from './color';

export function drawPoster(c: CanvasRenderingContext2D, w: number, h: number, colours: string[], bg: string, seed: number) {
  const r = rng(seed);
  const pick = () => colours[Math.floor(r() * colours.length)];
  const others = colours.filter((x) => x !== bg);
  const fg = () => (others.length ? others[Math.floor(r() * others.length)] : pick());
  c.fillStyle = bg;
  c.fillRect(0, 0, w, h);
  const cols = 4, rows = 5;
  const cw = w / cols, ch = h / rows;
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    const x0 = x * cw, y0 = y * ch;
    const kind = Math.floor(r() * 7);
    c.save();
    c.beginPath(); c.rect(x0, y0, cw, ch); c.clip();
    if (r() < 0.45) { c.fillStyle = fg(); c.fillRect(x0, y0, cw, ch); }
    c.fillStyle = fg();
    const R = Math.min(cw, ch);
    switch (kind) {
      case 0: c.beginPath(); c.arc(x0 + cw / 2, y0 + ch / 2, R * 0.38, 0, Math.PI * 2); c.fill(); break;
      case 1: c.beginPath(); c.arc(x0 + (r() < 0.5 ? 0 : cw), y0 + (r() < 0.5 ? 0 : ch), R * 0.95, 0, Math.PI * 2); c.fill(); break;
      case 2: { const n = 3 + Math.floor(r() * 4); for (let i = 0; i < n; i += 2) c.fillRect(x0, y0 + (ch / n) * i, cw, ch / n); break; }
      case 3: c.beginPath(); c.moveTo(x0, y0 + ch); c.lineTo(x0 + cw, y0 + ch); c.lineTo(x0 + (r() < 0.5 ? 0 : cw), y0); c.closePath(); c.fill(); break;
      case 4: { c.lineWidth = R * 0.09; c.strokeStyle = fg(); for (let k = 1; k <= 3; k++) { c.beginPath(); c.arc(x0 + cw / 2, y0 + ch / 2, R * 0.13 * k, 0, Math.PI * 2); c.stroke(); } break; }
      case 5: c.beginPath(); c.arc(x0 + cw / 2, y0 + ch, R * 0.48, Math.PI, 0); c.fill(); break;
      default: { c.fillStyle = fg(); const g = R * 0.16; for (let yy = y0 + g; yy < y0 + ch; yy += g * 2) for (let xx = x0 + g; xx < x0 + cw; xx += g * 2) { c.beginPath(); c.arc(xx, yy, g * 0.45, 0, Math.PI * 2); c.fill(); } }
    }
    c.restore();
  }
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'palette';

export function toCss(name: string, colours: string[], roles: { bg: number; ink: number; accent: number }): string {
  const s = slug(name);
  const lines = colours.map((c, i) => {
    const l = hexToLch(c);
    return `  --${s}-${i + 1}: ${c}; /* oklch(${(l.l * 100).toFixed(1)}% ${l.c.toFixed(3)} ${l.h.toFixed(1)}) */`;
  });
  return `/* ${name}, made in Resonance Chroma */\n:root {\n${lines.join('\n')}\n  --${s}-bg: var(--${s}-${roles.bg + 1});\n  --${s}-ink: var(--${s}-${roles.ink + 1});\n  --${s}-accent: var(--${s}-${roles.accent + 1});\n}\n`;
}

export function toJson(name: string, colours: string[], roles: { bg: number; ink: number; accent: number }): string {
  return JSON.stringify({
    name,
    colors: colours.map((hex) => { const l = hexToLch(hex); return { hex, oklch: [+l.l.toFixed(4), +l.c.toFixed(4), +l.h.toFixed(2)] }; }),
    roles: { background: colours[roles.bg], ink: colours[roles.ink], accent: colours[roles.accent] },
  }, null, 2);
}

/** GIMP / Inkscape / Krita palette */
export function toGpl(name: string, colours: string[]): string {
  const rows = colours.map((c, i) => { const [r, g, b] = hexToRgb(c).map((v) => Math.round(v * 255)); return `${String(r).padStart(3)} ${String(g).padStart(3)} ${String(b).padStart(3)}\t${name} ${i + 1}`; });
  return `GIMP Palette\nName: ${name}\nColumns: ${colours.length}\n#\n${rows.join('\n')}\n`;
}

export function toSwatchSvg(name: string, colours: string[]): string {
  const w = 160, h = 220;
  const esc = (s: string) => s.replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c]!);
  const cells = colours.map((c, i) => `<g transform="translate(${i * w} 0)"><rect width="${w}" height="${h - 50}" fill="${c}"/><text x="12" y="${h - 22}" font-family="monospace" font-size="15" fill="#222">${c}</text></g>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${w * colours.length}" height="${h}" viewBox="0 0 ${w * colours.length} ${h}">\n<title>${esc(name)}</title>\n<rect width="100%" height="100%" fill="#fff"/>\n${cells}\n</svg>\n`;
}
