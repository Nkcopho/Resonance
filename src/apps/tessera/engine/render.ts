// ---------------------------------------------------------------------------
// TESSERA RENDERER
// The seamless tile (W x H pattern units) is drawn once into an offscreen
// canvas; the stage is then filled with it as a repeating canvas pattern.
// Panning, resizing and redraws cost one fill, however dense the pattern.
// The SVG writer emits the same tile as flat paths for Illustrator,
// Inkscape and plotters.
// ---------------------------------------------------------------------------
import { bboxOf, translationsCovering, type Ink, type Item, type Pattern } from './geom';

export interface Colours { bg: string; ink: string; accent: string }

const MAX_TILE = 4096;

interface Batch { style: string; fill?: Ink; stroke?: Ink; w?: number; path: Path2D; items: Item[] }

function styleKey(it: Item) {
  return it.fill ? `f:${it.fill}` : `s:${it.stroke}:${(it.w ?? 1).toFixed(3)}`;
}

/** consecutive items with the same look share one Path2D */
function batches(items: Item[]): Batch[] {
  const out: Batch[] = [];
  for (const it of items) {
    if (it.pts.length < 4) continue;
    const key = styleKey(it);
    let b = out[out.length - 1];
    if (!b || b.style !== key) {
      b = { style: key, fill: it.fill, stroke: it.stroke, w: it.w, path: new Path2D(), items: [] };
      out.push(b);
    }
    const p = it.pts;
    b.path.moveTo(p[0], p[1]);
    for (let i = 2; i < p.length; i += 2) b.path.lineTo(p[i], p[i + 1]);
    if (it.closed) b.path.closePath();
    b.items.push(it);
  }
  return out;
}

function drawBatches(ctx: CanvasRenderingContext2D, bs: Batch[], col: Colours) {
  for (const b of bs) {
    if (b.fill) {
      ctx.fillStyle = col[b.fill];
      ctx.fill(b.path);
    } else if (b.stroke) {
      ctx.strokeStyle = col[b.stroke];
      ctx.lineWidth = b.w ?? 1;
      ctx.stroke(b.path);
    }
  }
}

/**
 * Draw `reps` x `reps` periods of the pattern into a canvas of the given
 * pixel width (height follows the tile's aspect).
 */
export function renderTile(p: Pattern, col: Colours, pxWidth: number, opts: { reps?: number; transparent?: boolean; maxSide?: number } = {}): HTMLCanvasElement {
  const reps = opts.reps ?? 1;
  const W = p.W * reps;
  const H = p.H * reps;
  const max = opts.maxSide ?? MAX_TILE;
  let tw = Math.max(1, Math.round(pxWidth));
  let th = Math.max(1, Math.round((pxWidth * H) / W));
  if (tw > max || th > max) {
    const k = max / Math.max(tw, th);
    tw = Math.max(1, Math.round(tw * k));
    th = Math.max(1, Math.round(th * k));
  }
  const c = document.createElement('canvas');
  c.width = tw;
  c.height = th;
  const ctx = c.getContext('2d')!;
  if (!opts.transparent) {
    ctx.fillStyle = col.bg;
    ctx.fillRect(0, 0, tw, th);
  }
  // exact scale per axis, so the tile's edges land on whole pixels
  ctx.setTransform(tw / W, 0, 0, th / H, 0, 0);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.rect(0, 0, W, H);
  ctx.clip();
  const bs = batches(p.items);
  const box = bboxOf(p.items);
  for (const [tx, ty] of translationsCovering(p, [0, 0, W, H], box)) {
    ctx.save();
    ctx.translate(tx, ty);
    drawBatches(ctx, bs, col);
    ctx.restore();
  }
  return c;
}

export interface View {
  /** CSS pixels per pattern unit */
  zoom: number;
  /** pattern-space point at the canvas's top-left corner */
  ox: number;
  oy: number;
}

/** paint the stage: the cached tile as a repeating fill, plus optional guides */
export function paintStage(
  ctx: CanvasRenderingContext2D,
  cssW: number,
  cssH: number,
  dpr: number,
  tile: HTMLCanvasElement,
  p: Pattern,
  view: View,
  col: Colours,
  showGuides: boolean,
) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = col.bg;
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  const pat = ctx.createPattern(tile, 'repeat');
  if (!pat) return;
  const k = view.zoom * dpr;
  // tile pixels -> device pixels
  const m = new DOMMatrix([(p.W * k) / tile.width, 0, 0, (p.H * k) / tile.height, -view.ox * k, -view.oy * k]);
  pat.setTransform(m);
  ctx.fillStyle = pat;
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  if (!showGuides) return;
  ctx.setTransform(k, 0, 0, k, -view.ox * k, -view.oy * k);
  const rect: [number, number, number, number] = [view.ox, view.oy, view.ox + cssW / view.zoom, view.oy + cssH / view.zoom];
  ctx.lineWidth = 1 / view.zoom;
  ctx.setLineDash([4 / view.zoom, 4 / view.zoom]);
  ctx.strokeStyle = col.accent;
  ctx.globalAlpha = 0.6;
  const g = p.guides[0];
  if (g) {
    const path = new Path2D();
    path.moveTo(g.pts[0], g.pts[1]);
    for (let i = 2; i < g.pts.length; i += 2) path.lineTo(g.pts[i], g.pts[i + 1]);
    path.closePath();
    const gp = { ...p, items: p.guides };
    for (const [tx, ty] of translationsCovering(gp, rect, bboxOf(p.guides))) {
      ctx.save();
      ctx.translate(tx, ty);
      ctx.stroke(path);
      ctx.restore();
    }
  }
  // the seamless tile at the origin, solid
  ctx.setLineDash([]);
  ctx.globalAlpha = 0.9;
  ctx.lineWidth = 2 / view.zoom;
  ctx.strokeRect(0, 0, p.W, p.H);
  ctx.globalAlpha = 1;
}

const f = (n: number) => (Math.round(n * 100) / 100).toString();

/** the seamless tile as SVG: reps x reps periods, sized `pxWidth` wide */
export function tileSvg(p: Pattern, col: Colours, opts: { reps: number; pxWidth: number; transparent?: boolean; title?: string }): string {
  const W = p.W * opts.reps;
  const H = p.H * opts.reps;
  const pxH = (opts.pxWidth * H) / W;
  const box = bboxOf(p.items);
  // Paint order matters for bands and fills, so paths are written in their
  // real order, grouped into runs of one colour (layers in Inkscape).
  const runs: string[] = [];
  let cur = '';
  let buf: string[] = [];
  const flush = () => {
    if (buf.length) runs.push(`<g inkscape:groupmode="layer" inkscape:label="${cur}">${buf.join('')}</g>`);
    buf = [];
  };
  for (const [tx, ty] of translationsCovering(p, [0, 0, W, H], box)) {
    for (const it of p.items) {
      const pts = it.pts;
      if (pts.length < 4) continue;
      // skip copies that miss the tile entirely
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let i = 0; i < pts.length; i += 2) {
        const x = pts[i] + tx, y = pts[i + 1] + ty;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
      const pad = (it.w ?? 0) / 2;
      if (x1 + pad < 0 || y1 + pad < 0 || x0 - pad > W || y0 - pad > H) continue;
      let d = `M${f(pts[0] + tx)} ${f(pts[1] + ty)}`;
      for (let i = 2; i < pts.length; i += 2) d += `L${f(pts[i] + tx)} ${f(pts[i + 1] + ty)}`;
      if (it.closed) d += 'Z';
      const ink = (it.fill ?? it.stroke ?? 'ink') as Ink;
      const attrs = it.fill
        ? `fill="${col[it.fill]}"`
        : `fill="none" stroke="${col[ink]}" stroke-width="${f(it.w ?? 1)}" stroke-linecap="round" stroke-linejoin="round"`;
      if (ink !== cur) { flush(); cur = ink; }
      buf.push(`<path d="${d}" ${attrs}/>`);
    }
  }
  flush();
  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" width="${f(opts.pxWidth)}" height="${f(pxH)}" viewBox="0 0 ${f(W)} ${f(H)}">`,
    opts.title ? `<title>${opts.title.replace(/[<&>]/g, '')}</title>` : '',
    `<defs><clipPath id="tile"><rect width="${f(W)}" height="${f(H)}"/></clipPath></defs>`,
    opts.transparent ? '' : `<rect width="${f(W)}" height="${f(H)}" fill="${col.bg}"/>`,
    `<g clip-path="url(#tile)">${runs.join('')}</g>`,
    `</svg>`,
  ].join('\n');
}
