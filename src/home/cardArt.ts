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

const ART: Record<string, Draw> = {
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
