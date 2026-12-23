// ---------------------------------------------------------------------------
// Static engine: keeps the source picture at preview size, runs the effect
// stack when the settings change (or on every Live tick), and draws the
// result fitted to the stage. Export runs the same stack at full size.
// ---------------------------------------------------------------------------
import { getPalette } from '../../shared/palettes';
import { fxPalette, makeRamp } from '../../shared/colour';
import { fbm2 } from '../../shared/random';
import { pictureData, type Picture } from '../../shared/image';
import { getEffect, type Img } from './effects';
import type { Settings } from './state';

export interface StaticEngine {
  set(s: Settings): void;
  setPicture(p: Picture | null): void;
  canvas(): HTMLCanvasElement;
  /** the processed picture at its own size (for gallery thumbnails) */
  result(): HTMLCanvasElement;
  renderFull(maxSide: number): HTMLCanvasElement;
  info(): { w: number; h: number; ms: number; source: string };
  destroy(): void;
}

const PREVIEW = 1100;

/** a built-in picture so the tool works before anything is dropped in */
function samplePicture(): HTMLCanvasElement {
  const w = 1200, h = 800;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d')!;
  const sky = g.createLinearGradient(0, 0, 0, h * 0.62);
  sky.addColorStop(0, '#1b1f4b'); sky.addColorStop(0.45, '#7b3f8c'); sky.addColorStop(0.8, '#f2795b'); sky.addColorStop(1, '#ffd27a');
  g.fillStyle = sky; g.fillRect(0, 0, w, h);
  // sun with gaps
  g.save();
  g.beginPath(); g.arc(w * 0.62, h * 0.47, 150, 0, Math.PI * 2); g.clip();
  const sun = g.createLinearGradient(0, h * 0.3, 0, h * 0.62);
  sun.addColorStop(0, '#fff3a6'); sun.addColorStop(1, '#ff4f6d');
  g.fillStyle = sun; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 7; i++) { g.clearRect(0, h * 0.47 + i * 18 + i * i * 1.2, w, 4 + i * 1.4); }
  g.restore();
  // ridges
  const f = fbm2(11, 5);
  const ridge = (base: number, amp: number, col: string, sc: number, off: number) => {
    g.fillStyle = col;
    g.beginPath(); g.moveTo(0, h);
    for (let x = 0; x <= w; x += 4) g.lineTo(x, base - Math.abs(f(x * sc + off, off)) * amp - f(x * sc * 3, off + 3) * amp * 0.2);
    g.lineTo(w, h); g.closePath(); g.fill();
  };
  ridge(h * 0.62, 260, '#4a2a6b', 0.0025, 1);
  ridge(h * 0.66, 170, '#2c1d4d', 0.004, 7);
  ridge(h * 0.7, 90, '#141235', 0.006, 13);
  // water with reflections
  const water = g.createLinearGradient(0, h * 0.7, 0, h);
  water.addColorStop(0, '#2a2457'); water.addColorStop(1, '#0b0a1c');
  g.fillStyle = water; g.fillRect(0, h * 0.72, w, h * 0.28);
  for (let y = h * 0.73; y < h; y += 7) {
    const k = (y - h * 0.72) / (h * 0.28);
    g.fillStyle = `rgba(255,${140 + 80 * (1 - k)},120,${0.55 * (1 - k)})`;
    const half = 120 * (1 - k * 0.6) * (0.6 + 0.4 * Math.sin(y * 0.7));
    g.fillRect(w * 0.62 - half, y, half * 2, 2.5);
  }
  return c;
}

/** blend an effect's result with what went in: by mix, and only where the input was light (or dark) */
function mixBack(out: Uint8ClampedArray, before: Uint8ClampedArray, mix: number, mask: 'all' | 'light' | 'dark', at: number) {
  const soft = 0.08;
  for (let i = 0; i < out.length; i += 4) {
    let w = mix;
    if (mask !== 'all') {
      const l = (0.2126 * before[i] + 0.7152 * before[i + 1] + 0.0722 * before[i + 2]) / 255;
      let t = Math.min(1, Math.max(0, (l - at + soft) / (2 * soft)));
      t = t * t * (3 - 2 * t);
      w *= mask === 'light' ? t : 1 - t;
    }
    if (w >= 1) continue;
    out[i] = before[i] + (out[i] - before[i]) * w;
    out[i + 1] = before[i + 1] + (out[i + 1] - before[i + 1]) * w;
    out[i + 2] = before[i + 2] + (out[i + 2] - before[i + 2]) * w;
  }
}

export function createEngine(host: HTMLElement): StaticEngine {
  const canvas = document.createElement('canvas');
  host.appendChild(canvas);
  const ctx = canvas.getContext('2d')!;
  const out = document.createElement('canvas');
  const octx = out.getContext('2d')!;
  let s: Settings | null = null;
  let pic: Picture | null = null;
  const sample = samplePicture();
  let base: ImageData | null = null;
  let key = '';
  let tick = 0, lastTick = 0;
  let dirty = true, raf = 0, ms = 0;

  const sourceSize = () => (pic ? { w: pic.w, h: pic.h } : { w: sample.width, h: sample.height });

  function dataAt(maxSide: number): ImageData {
    if (pic) return pictureData(pic, maxSide);
    const k = Math.min(1, maxSide / Math.max(sample.width, sample.height));
    const c = document.createElement('canvas');
    c.width = Math.round(sample.width * k); c.height = Math.round(sample.height * k);
    const g = c.getContext('2d', { willReadFrequently: true })!;
    g.drawImage(sample, 0, 0, c.width, c.height);
    return g.getImageData(0, 0, c.width, c.height);
  }

  function run(src: ImageData, st: Settings, t: number): ImageData {
    let img: Img = { d: new Uint8ClampedArray(src.data), w: src.width, h: src.height };
    const scale = Math.max(src.width, src.height) / 1000;
    const time = t * 0.1;
    const palette = fxPalette(getPalette(st.pal), st.fx, time);
    const ramp = st.fx.mode === 'palette' ? null : makeRamp(getPalette(st.pal), st.fx, time);
    for (const e of st.stack) {
      if (!e.on) continue;
      const def = getEffect(e.kind);
      if (!def) continue;
      const blend = e.mix < 1 || e.mask !== 'all';
      const before = blend ? img.d.slice() : null;
      img = def.apply(img, e.p, { palette, ramp, seed: st.seed, tick: t, scale });
      if (before) mixBack(img.d, before, e.mix, e.mask, e.maskAt);
    }
    return new ImageData(img.d as Uint8ClampedArray<ArrayBuffer>, img.w, img.h);
  }

  function process() {
    if (!s) return;
    if (!base) base = dataAt(PREVIEW);
    const t0 = performance.now();
    const res = run(base, s, tick);
    out.width = res.width; out.height = res.height;
    octx.putImageData(res, 0, 0);
    ms = performance.now() - t0;
    dirty = true;
  }

  const size = () => {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(canvas.clientWidth * dpr), h = Math.round(canvas.clientHeight * dpr);
    if (w !== canvas.width || h !== canvas.height) { canvas.width = w; canvas.height = h; dirty = true; }
  };

  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    size();
    if (!s) return;
    const k = JSON.stringify([s.stack.map((e) => [e.kind, e.on, e.p, e.mix, e.mask, e.maskAt]), s.pal, s.seed, s.fx]);
    if (k !== key) { key = k; process(); }
    else if (s.live && now - lastTick > Math.max(90, ms * 1.5)) {
      lastTick = now;
      if (s.fx.spin || s.stack.some((e) => e.on && (getEffect(e.kind)?.random || e.kind === 'wave'))) { tick++; process(); }
    }
    if (!dirty) return;
    dirty = false;
    const pal = fxPalette(getPalette(s.pal), s.fx, tick * 0.1);
    ctx.fillStyle = pal.bg;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const m = Math.min(canvas.width, canvas.height) * 0.04;
    const k2 = Math.min((canvas.width - m * 2) / out.width, (canvas.height - m * 2) / out.height);
    const w = out.width * k2, h = out.height * k2;
    ctx.imageSmoothingEnabled = k2 < 1;
    ctx.drawImage(out, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
  };
  raf = requestAnimationFrame(frame);

  return {
    set(next) { s = next; },
    setPicture(p) { pic = p; base = null; key = ''; },
    canvas: () => canvas,
    result: () => out,
    renderFull(maxSide) {
      const src = dataAt(maxSide);
      const res = run(src, s!, tick);
      const c = document.createElement('canvas');
      c.width = res.width; c.height = res.height;
      c.getContext('2d')!.putImageData(res, 0, 0);
      return c;
    },
    info: () => ({ ...sourceSize(), ms, source: pic ? pic.name : 'Sample' }),
    destroy() { cancelAnimationFrame(raf); canvas.remove(); },
  };
}
