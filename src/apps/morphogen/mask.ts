// ---------------------------------------------------------------------------
// Morphogen masks: the shape the reaction is allowed to grow in. Drawn on a
// 2D canvas at simulation size (white inside, black outside), softened, then
// handed to the GPU as one channel. Shapes and text travel in share links;
// a picture or a hand-drawn area stays on this device.
// ---------------------------------------------------------------------------
import type { Picture } from '../../shared/image';
import type { MaskSettings } from './state';

const TAU = Math.PI * 2;

function polygon(ctx: CanvasRenderingContext2D, n: number, r: number, inner = 0) {
  ctx.beginPath();
  const pts = inner ? n * 2 : n;
  for (let i = 0; i < pts; i++) {
    const a = -Math.PI / 2 + (i / pts) * TAU;
    const rr = inner && i % 2 ? r * inner : r;
    const x = Math.cos(a) * rr, y = Math.sin(a) * rr;
    if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
  }
  ctx.closePath();
  ctx.fill();
}

function heart(ctx: CanvasRenderingContext2D, r: number) {
  ctx.beginPath();
  const N = 160;
  for (let i = 0; i <= N; i++) {
    const t = (i / N) * TAU;
    const x = 16 * Math.sin(t) ** 3;
    const y = -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t));
    const k = r / 17;
    if (i) ctx.lineTo(x * k, y * k + r * 0.08); else ctx.moveTo(x * k, y * k + r * 0.08);
  }
  ctx.closePath();
  ctx.fill();
}

/** three passes of a running box blur on one channel, about a gaussian of `r` px */
function blur(a: Uint8ClampedArray, w: number, h: number, r: number) {
  if (r < 0.5) return;
  const rad = Math.max(1, Math.round(r / 1.7));
  const tmp = new Float32Array(Math.max(w, h));
  const line = new Float32Array(Math.max(w, h));
  const pass = (len: number, count: number, idx: (j: number, i: number) => number) => {
    for (let j = 0; j < count; j++) {
      for (let i = 0; i < len; i++) line[i] = a[idx(j, i)];
      for (let rep = 0; rep < 3; rep++) {
        let acc = 0;
        for (let i = -rad; i <= rad; i++) acc += line[Math.min(len - 1, Math.max(0, i))];
        for (let i = 0; i < len; i++) {
          tmp[i] = acc / (2 * rad + 1);
          acc += line[Math.min(len - 1, i + rad + 1)] - line[Math.max(0, i - rad)];
        }
        line.set(tmp.subarray(0, len));
      }
      for (let i = 0; i < len; i++) a[idx(j, i)] = line[i];
    }
  };
  pass(w, h, (y, x) => (y * w + x) * 4);
  pass(h, w, (x, y) => (y * w + x) * 4);
}

/**
 * Paint the mask into `out` (sized w×h). `drawn` is the hand-drawn area, in
 * stage proportions at any size. Returns false when there is no mask.
 */
export function drawMask(
  out: HTMLCanvasElement, w: number, h: number, m: MaskSettings,
  picture: Picture | null, drawn: HTMLCanvasElement | null,
): boolean {
  if (m.shape === 'none') return false;
  out.width = w; out.height = h;
  const ctx = out.getContext('2d', { willReadFrequently: true })!;
  // a picture sits on white paper so only its own dark parts count
  ctx.fillStyle = m.shape === 'picture' ? '#fff' : '#000';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#fff';
  ctx.strokeStyle = '#fff';
  const r = (Math.min(w, h) * m.size) / 2;
  ctx.save();
  ctx.translate(w * (0.5 + m.x * 0.5), h * (0.5 - m.y * 0.5));
  ctx.rotate((m.rot * Math.PI) / 180);
  switch (m.shape) {
    case 'circle': ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fill(); break;
    case 'ring':
      ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.arc(0, 0, r * (1 - m.band), 0, TAU, true); ctx.fill('evenodd'); break;
    case 'square': ctx.fillRect(-r, -r, r * 2, r * 2); break;
    case 'hexagon': polygon(ctx, 6, r); break;
    case 'triangle': ctx.translate(0, r * 0.18); polygon(ctx, 3, r * 1.15); break;
    case 'star': polygon(ctx, 5, r * 1.05, 0.45); break;
    case 'heart': heart(ctx, r); break;
    case 'text': {
      const text = (m.text || 'Resonance').slice(0, 40);
      const lines = text.split(/\s*\|\s*|\n/).filter(Boolean);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const font = (px: number) => `800 ${px}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
      ctx.font = font(100);
      const widest = Math.max(...lines.map((l) => ctx.measureText(l).width), 1);
      // fit the block in the size box: width across the stage, height by line count
      const px = Math.min((100 * w * m.size * 0.95) / widest, (h * m.size) / (lines.length * 1.05));
      ctx.font = font(px);
      lines.forEach((l, i) => ctx.fillText(l, 0, (i - (lines.length - 1) / 2) * px * 1.05));
      break;
    }
    case 'picture': {
      if (!picture) break;
      const k = Math.min((w * m.size) / picture.w, (h * m.size) / picture.h);
      const pw = picture.w * k, ph = picture.h * k;
      ctx.drawImage(picture.bitmap as CanvasImageSource, -pw / 2, -ph / 2, pw, ph);
      break;
    }
    case 'drawn': break;
  }
  ctx.restore();
  if (m.shape === 'drawn' && drawn) ctx.drawImage(drawn, 0, 0, w, h);

  const img = ctx.getImageData(0, 0, w, h);
  const a = img.data;
  if (m.shape === 'picture' && picture) {
    // dark parts of the picture are the shape; the paper around it, and any
    // transparent part, is light
    for (let i = 0; i < a.length; i += 4) {
      const l = (0.2126 * a[i] + 0.7152 * a[i + 1] + 0.0722 * a[i + 2]) / 255;
      a[i] = l < m.cut ? 255 : 0;
    }
  }
  if (m.invert) for (let i = 0; i < a.length; i += 4) a[i] = 255 - a[i];
  blur(a, w, h, m.soft * Math.min(w, h) * 0.06);
  for (let i = 0; i < a.length; i += 4) { a[i + 1] = a[i + 2] = a[i]; a[i + 3] = 255; }
  ctx.putImageData(img, 0, 0);
  return true;
}
