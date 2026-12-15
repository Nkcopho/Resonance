// ---------------------------------------------------------------------------
// Tiny procedural cover art for the home-screen cards. Each is drawn once
// into a small canvas (a few ms), so the home screen stays instant.
// ---------------------------------------------------------------------------
type Draw = (ctx: CanvasRenderingContext2D, w: number, h: number, ink: string, accent: string) => void;

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const sketchbook: Draw = (ctx, w, h, ink, accent) => {
  const r = rng(7);
  ctx.lineWidth = 1;
  for (let i = 0; i < 420; i++) {
    let x = r() * w;
    let y = r() * h;
    ctx.strokeStyle = r() < 0.08 ? accent : ink;
    ctx.globalAlpha = 0.35;
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let k = 0; k < 18; k++) {
      const a = Math.sin(x * 0.012) * 2.2 + Math.cos(y * 0.015) * 2.2;
      x += Math.cos(a) * 3;
      y += Math.sin(a) * 3;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
};

const chladni = (n: number, m: number, sand: number): Draw => (ctx, w, h, ink, accent) => {
  const r = rng(n * 31 + m);
  const L = Math.min(w, h) * 0.9;
  const ox = (w - L) / 2;
  const oy = (h - L) / 2;
  const f = (x: number, y: number) =>
    Math.cos(n * Math.PI * x) * Math.cos(m * Math.PI * y) - Math.cos(m * Math.PI * x) * Math.cos(n * Math.PI * y);
  for (let i = 0; i < sand; i++) {
    const x = r();
    const y = r();
    const v = Math.abs(f(x, y));
    if (v < 0.06 + r() * 0.04) {
      ctx.fillStyle = r() < 0.06 ? accent : ink;
      ctx.globalAlpha = 0.85;
      ctx.fillRect(ox + x * L, oy + y * L, 1.3, 1.3);
    }
  }
};

const bloom: Draw = (ctx, w, h, ink, accent) => {
  ctx.lineWidth = 1;
  const branch = (x: number, y: number, a: number, len: number, d: number) => {
    if (d === 0 || len < 2) return;
    const x2 = x + Math.cos(a) * len;
    const y2 = y + Math.sin(a) * len;
    ctx.strokeStyle = d < 3 ? accent : ink;
    ctx.globalAlpha = 0.25 + d * 0.08;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    branch(x2, y2, a - 0.52, len * 0.72, d - 1);
    branch(x2, y2, a + 0.52, len * 0.72, d - 1);
  };
  for (let k = 0; k < 5; k++) branch(w / 2, h / 2, (k / 5) * Math.PI * 2 - Math.PI / 2, Math.min(w, h) * 0.16, 7);
};

// Truchet arcs: the pattern maker's cover
const tessera: Draw = (ctx, w, h, ink, accent) => {
  const r = rng(11);
  const c = 22;
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  for (let x = 0; x < w + c; x += c) {
    for (let y = 0; y < h + c; y += c) {
      const o = r() < 0.5;
      ctx.strokeStyle = r() < 0.08 ? accent : ink;
      ctx.globalAlpha = 0.8;
      ctx.beginPath();
      if (o) {
        ctx.arc(x, y, c / 2, 0, Math.PI / 2);
        ctx.moveTo(x + c, y + c / 2);
        ctx.arc(x + c, y + c, c / 2, -Math.PI / 2, Math.PI, true);
      } else {
        ctx.arc(x + c, y, c / 2, Math.PI / 2, Math.PI);
        ctx.moveTo(x + c / 2, y + c);
        ctx.arc(x, y + c, c / 2, 0, -Math.PI / 2, true);
      }
      ctx.stroke();
    }
  }
};


// Turing spots: Morphogen's cover
const morphogen: Draw = (ctx, w, h, ink, accent) => {
  const r = rng(23);
  ctx.lineWidth = 1.4;
  for (let i = 0; i < 70; i++) {
    const x = r() * w, y = r() * h, rad = 5 + r() * 9;
    ctx.strokeStyle = r() < 0.1 ? accent : ink;
    ctx.globalAlpha = 0.8;
    for (let k = 0; k < 3; k++) {
      const rr = rad - k * 3;
      if (rr <= 1) break;
      ctx.beginPath();
      ctx.ellipse(x, y, rr, rr * (0.8 + r() * 0.3), r() * 3, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
};

// a decaying harmonograph: Pendula's cover
const pendula: Draw = (ctx, w, h, ink, accent) => {
  ctx.lineWidth = 0.6;
  ctx.globalAlpha = 0.75;
  const R = Math.min(w, h) * 0.42;
  const n = 5000;
  ctx.beginPath();
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * 90;
    const x = R * (0.5 * Math.sin(2.01 * t) * Math.exp(-0.012 * t) + 0.5 * Math.sin(3 * t + 1.6) * Math.exp(-0.02 * t));
    const y = R * (0.5 * Math.sin(3 * t + 0.5) * Math.exp(-0.02 * t) + 0.5 * Math.sin(2 * t) * Math.exp(-0.05 * t));
    if (i) ctx.lineTo(w / 2 + x * 1.5, h / 2 + y); else ctx.moveTo(w / 2 + x * 1.5, h / 2 + y);
    if (i === Math.floor(n * 0.7)) { ctx.strokeStyle = ink; ctx.stroke(); ctx.beginPath(); ctx.moveTo(w / 2 + x * 1.5, h / 2 + y); }
  }
  ctx.strokeStyle = accent;
  ctx.stroke();
};

// a ring of spectrum rays: Encore's cover
const encore: Draw = (ctx, w, h, ink, accent) => {
  const r = rng(5);
  const cx = w / 2, cy = h / 2, r0 = Math.min(w, h) * 0.18;
  ctx.lineCap = 'round';
  for (let i = 0; i < 120; i++) {
    const a = (i / 120) * Math.PI * 2;
    const v = Math.pow(r(), 2) * 0.8 + 0.2 * Math.abs(Math.sin(a * 3));
    ctx.strokeStyle = v > 0.7 ? accent : ink;
    ctx.globalAlpha = 0.85;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
    ctx.lineTo(cx + Math.cos(a) * (r0 + v * r0 * 1.6), cy + Math.sin(a) * (r0 + v * r0 * 1.6));
    ctx.stroke();
  }
};

// moire gratings: Fragment's cover
const fragment: Draw = (ctx, w, h, ink, accent) => {
  ctx.lineWidth = 1;
  for (let k = 0; k < 2; k++) {
    ctx.strokeStyle = k ? accent : ink;
    ctx.globalAlpha = k ? 0.6 : 0.8;
    for (let x = -w; x < w * 2; x += 6) {
      ctx.beginPath();
      for (let y = 0; y <= h; y += 4) {
        const xx = x + y * (k ? 0.12 : 0) + Math.sin(y * 0.03 + x * 0.01) * 6;
        if (y) ctx.lineTo(xx, y); else ctx.moveTo(xx, y);
      }
      ctx.stroke();
    }
  }
};

// hatched sphere on a sheet: Platen's cover
const platen: Draw = (ctx, w, h, ink, accent) => {
  const pw = h * 0.72, ph = h * 0.86, px = (w - pw) / 2, py = (h - ph) / 2;
  ctx.globalAlpha = 1;
  ctx.strokeStyle = ink;
  ctx.globalAlpha = 0.3;
  ctx.strokeRect(px, py, pw, ph);
  const cx = w / 2, cy = h / 2, R = pw * 0.32;
  ctx.globalAlpha = 0.85;
  ctx.lineWidth = 0.8;
  for (let pass = 0; pass < 2; pass++) {
    ctx.strokeStyle = pass ? accent : ink;
    for (let o = -R; o <= R; o += 3.2) {
      // shading: lines only where the sphere is dark enough for this pass
      ctx.beginPath();
      let down = false;
      for (let s = -R; s <= R; s += 1.5) {
        const a = pass ? -Math.PI / 4 : Math.PI / 4;
        const x = cx + Math.cos(a) * s - Math.sin(a) * o, y = cy + Math.sin(a) * s + Math.cos(a) * o;
        const d = Math.hypot(x - cx, y - cy) / R;
        const light = Math.hypot(x - (cx - R * 0.35), y - (cy - R * 0.35)) / (R * 1.6);
        const on = d < 1 && light > (pass ? 0.75 : 0.45);
        if (on && !down) { ctx.moveTo(x, y); down = true; } else if (on) ctx.lineTo(x, y); else down = false;
      }
      ctx.stroke();
    }
  }
};

const ART: Record<string, Draw> = {
  morphogen,
  pendula,
  encore,
  fragment,
  platen,
  tessera,
  sketchbook,
  cymatica: chladni(3, 5, 70000),
  nodal: chladni(2, 7, 70000),
  'fractal-bloom': bloom,
};

export function drawCardArt(canvas: HTMLCanvasElement, id: string, dark: boolean) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = canvas.clientWidth || 320;
  const h = canvas.clientHeight || 180;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = dark ? '#0b0f19' : '#f6f3ea';
  ctx.fillRect(0, 0, w, h);
  (ART[id] ?? sketchbook)(ctx, w, h, dark ? '#e8e4da' : '#141414', dark ? '#ff7a45' : '#e03131');
  ctx.globalAlpha = 1;
}
