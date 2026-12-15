// ---------------------------------------------------------------------------
// Pendula renderer: draws the traced polylines on a 2D canvas, fitted to the
// stage with a paper margin. "Swing" replays the pen moving along the line.
// Geometry is recomputed only when the recipe changes, never per frame.
// ---------------------------------------------------------------------------
import { fitPaths, type Path } from '../../shared/plot';
import { getPalette } from '../../shared/palettes';
import { fxPalette, makeRamp, rgbCss } from '../../shared/colour';
import { trace, type Settings } from './state';

export interface PendulaEngine {
  set(s: Settings): void;
  /** replay the drawing from the start over `ms` */
  swing(ms: number): void;
  canvas(): HTMLCanvasElement;
  paths(): Path[];
  points(): number;
  renderAt(w: number, h: number, transparent: boolean): HTMLCanvasElement;
  destroy(): void;
}

const mix = (a: string, b: string, t: number) => {
  const p = (h: string, i: number) => parseInt(h.slice(1 + i * 2, 3 + i * 2), 16);
  const c = [0, 1, 2].map((i) => Math.round(p(a, i) + (p(b, i) - p(a, i)) * t));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
};

function paint(ctx: CanvasRenderingContext2D, paths: Path[], s: Settings, w: number, h: number, scale: number, progress: number, transparent: boolean, time = 0) {
  const pal = fxPalette(getPalette(s.pal), s.fx, time);
  const ramp = s.fx.mode === 'palette' ? null : makeRamp(getPalette(s.pal), s.fx, time);
  ctx.clearRect(0, 0, w, h);
  if (!transparent) { ctx.fillStyle = pal.bg; ctx.fillRect(0, 0, w, h); }
  const margin = Math.min(w, h) * 0.08;
  const fitted = fitPaths(paths, w, h, margin);
  ctx.lineWidth = s.weight * scale;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.globalAlpha = s.alpha;
  const total = fitted.reduce((n, p) => n + p.length, 0);
  const limit = Math.floor(total * progress);
  // colour runs ink -> accent along the drawing, in chunks (one stroke per chunk is fast)
  const CHUNKS = 48;
  let done = 0;
  fitted.forEach((p, pi) => {
    if (done >= limit) return;
    const single = fitted.length === 1;
    const per = single ? Math.max(2, Math.ceil(p.length / CHUNKS)) : p.length;
    for (let i = 0; i < p.length - 1 && done + i < limit; i += per - 1) {
      const end = Math.min(p.length, i + per, limit - done + 1);
      const t = single ? i / p.length : pi / Math.max(1, fitted.length - 1);
      ctx.strokeStyle = ramp ? rgbCss(ramp(t)) : s.gradient > 0 ? mix(pal.ink, pal.accent, t * s.gradient) : pal.ink;
      if (s.fade > 0) ctx.globalAlpha = s.alpha * (1 - s.fade * (single ? i / p.length : t) * 0.95);
      ctx.beginPath();
      ctx.moveTo(p[i][0], p[i][1]);
      for (let k = i + 1; k < end; k++) ctx.lineTo(p[k][0], p[k][1]);
      ctx.stroke();
      if (end >= p.length) break;
    }
    done += p.length;
  });
  ctx.globalAlpha = 1;
  // the pen, while swinging
  if (progress < 1 && limit > 0) {
    let n = limit, at: [number, number] | null = null;
    for (const p of fitted) { if (n < p.length) { at = p[n]; break; } n -= p.length; }
    if (at) {
      ctx.fillStyle = pal.accent;
      ctx.beginPath();
      ctx.arc(at[0], at[1], 4 * scale, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

export function createEngine(host: HTMLElement): PendulaEngine {
  const canvas = document.createElement('canvas');
  host.appendChild(canvas);
  const ctx = canvas.getContext('2d')!;
  let s: Settings | null = null;
  let paths: Path[] = [];
  let key = '';
  let progress = 1;
  let swingFrom = 0, swingMs = 0;
  let raf = 0;
  let dirty = true;

  const size = () => {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(canvas.clientWidth * dpr), h = Math.round(canvas.clientHeight * dpr);
    if (w !== canvas.width || h !== canvas.height) { canvas.width = w; canvas.height = h; dirty = true; }
    return dpr;
  };

  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    const dpr = size();
    if (swingMs) {
      progress = Math.min(1, (now - swingFrom) / swingMs);
      if (progress >= 1) swingMs = 0;
      dirty = true;
    }
    if (!s) return;
    // palette spin keeps the colours moving, so redraw every frame while it runs
    if (!dirty && !s.fx.spin) return;
    dirty = false;
    paint(ctx, paths, s, canvas.width, canvas.height, dpr, progress, false, now / 1000);
  };
  raf = requestAnimationFrame(frame);

  return {
    set(next) {
      s = next;
      // geometry only depends on the recipe, not on colour or weight
      const k = JSON.stringify([next.mode, next.x1, next.x2, next.y1, next.y2, next.r, next.duration, next.waves, next.form, next.seed]);
      if (k !== key) { key = k; paths = trace(next); }
      dirty = true;
    },
    swing(ms) { swingFrom = performance.now(); swingMs = ms; progress = 0; },
    canvas: () => canvas,
    paths: () => paths,
    points: () => paths.reduce((n, p) => n + p.length, 0),
    renderAt(w, h, transparent) {
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      if (s) paint(c.getContext('2d')!, paths, s, w, h, w / Math.max(1, canvas.clientWidth), 1, transparent, performance.now() / 1000);
      return c;
    },
    destroy() { cancelAnimationFrame(raf); canvas.remove(); },
  };
}
