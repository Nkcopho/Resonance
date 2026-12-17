// ---------------------------------------------------------------------------
// TESSERA ENGINE: owns the stage canvas, outside React.
// React pushes settings in (set); the engine rebuilds the pattern only when
// its geometry changes, re-renders the cached tile when the look or zoom
// changes, and repaints on the next animation frame. Pointer input pans the
// view, or in draw mode adds strokes that the symmetry group repeats.
// ---------------------------------------------------------------------------
import { getPalette } from '../../../shared/palettes';
import { simplify, type Pattern } from './geom';
import { paintStage, renderTile, type Colours, type View } from './render';
import { buildPattern, type Settings } from './state';
import { symmetryOf, type Stroke } from './wallpaper';
import { eraseAt } from './erase';

export type DrawTool = 'pen' | 'line' | 'eraser';

export interface DrawOptions {
  tool: DrawTool;
  accent: boolean;
  /** brush size in screen pixels: pen width, or eraser diameter */
  size: number;
}

export interface EngineCallbacks {
  onStroke: (s: Stroke) => void;
  /** the eraser finished: the whole new stroke list */
  onStrokes: (s: Stroke[]) => void;
  onZoom: (z: number) => void;
}

export interface TesseraEngine {
  set(s: Settings): void;
  setGuides(on: boolean): void;
  setDraw(on: boolean, opts: DrawOptions): void;
  canvas(): HTMLCanvasElement;
  pattern(): Pattern;
  colours(): Colours;
  size(): { w: number; h: number };
  destroy(): void;
}

export function createEngine(host: HTMLElement, cb: EngineCallbacks): TesseraEngine {
  const canvas = document.createElement('canvas');
  canvas.style.display = 'block';
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  canvas.style.touchAction = 'none';
  host.appendChild(canvas);
  const ctx = canvas.getContext('2d')!;

  let settings: Settings | null = null;
  let geomKey = '';
  let pattern: Pattern | null = null;
  let tile: HTMLCanvasElement | null = null;
  let tileKey = '';
  let guides = false;
  let drawing = false;
  let draw: DrawOptions = { tool: 'pen', accent: false, size: 4 };
  /** strokes while the eraser is down, before they are handed back to React */
  let erased: Stroke[] | null = null;
  let lineStart: [number, number] | null = null;
  let hover: [number, number] | null = null;
  let cssW = 1, cssH = 1, dpr = 1;
  const view: View = { zoom: 1, ox: 0, oy: 0 };
  let centred = false;
  let live: Stroke | null = null;
  let raf = 0;

  const colours = (): Colours => {
    const p = getPalette(settings?.pal ?? 'paper');
    return { bg: p.bg, ink: p.ink, accent: p.accent };
  };

  const rebuild = () => {
    if (!settings) return;
    const base = erased ?? settings.wp.strokes;
    const strokes = live ? [...base, live] : base;
    const s = strokes === settings.wp.strokes ? settings : { ...settings, wp: { ...settings.wp, strokes } };
    pattern = buildPattern(s);
    tileKey = '';
  };

  const paint = () => {
    raf = 0;
    if (!settings || !pattern) return;
    const col = colours();
    const key = `${view.zoom}|${dpr}|${col.bg}${col.ink}${col.accent}`;
    if (!tile || key !== tileKey) {
      tile = renderTile(pattern, col, pattern.W * view.zoom * dpr);
      tileKey = key;
    }
    paintStage(ctx, cssW, cssH, dpr, tile, pattern, view, col, guides || drawing);
    // brush outline under the cursor
    if (drawing && hover && settings.family === 'wallpaper') {
      const d = draw.tool === 'eraser' ? draw.size : Math.max(draw.size, 6);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.setLineDash(draw.tool === 'eraser' ? [] : [3, 3]);
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = 'rgba(255,255,255,0.9)';
      ctx.beginPath();
      ctx.arc(hover[0], hover[1], d / 2 + 1, 0, Math.PI * 2);
      ctx.stroke();
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(0,0,0,0.85)';
      ctx.beginPath();
      ctx.arc(hover[0], hover[1], d / 2, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  };
  const schedule = () => { if (!raf) raf = requestAnimationFrame(paint); };

  const fit = () => {
    const r = host.getBoundingClientRect();
    dpr = Math.min(2, window.devicePixelRatio || 1);
    cssW = Math.max(1, Math.round(r.width));
    cssH = Math.max(1, Math.round(r.height));
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    if (!centred && pattern) {
      // start with a whole tile near the middle of the stage
      view.ox = -(cssW / view.zoom - pattern.W) / 2;
      view.oy = -(cssH / view.zoom - pattern.H) / 2;
      centred = true;
    }
    tileKey = '';
    schedule();
  };
  const ro = new ResizeObserver(fit);
  ro.observe(host);

  // ---- pointer: pan, or draw strokes into the motif ----
  let drag: { x: number; y: number; ox: number; oy: number } | null = null;
  const toPattern = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    return [view.ox + (e.clientX - r.left) / view.zoom, view.oy + (e.clientY - r.top) / view.zoom];
  };
  const eraseHere = (x: number, y: number) => {
    if (!settings) return;
    const next = eraseAt(erased ?? settings.wp.strokes, x, y, draw.size / 2 / view.zoom, symmetryOf(settings.wp));
    if (next) {
      erased = next;
      rebuild();
      schedule();
    }
  };
  const onDown = (e: PointerEvent) => {
    if (e.button !== 0 && e.button !== 1) return;
    canvas.setPointerCapture(e.pointerId);
    if (drawing && e.button === 0 && settings?.family === 'wallpaper') {
      const [x, y] = toPattern(e);
      if (draw.tool === 'eraser') {
        erased = settings.wp.strokes;
        eraseHere(x, y);
        return;
      }
      if (draw.tool === 'line') lineStart = [x, y];
      live = { c: draw.accent ? 1 : 0, w: Math.max(0.3, draw.size / view.zoom), p: [x, y, x + 0.01, y] };
      rebuild();
      schedule();
    } else {
      drag = { x: e.clientX, y: e.clientY, ox: view.ox, oy: view.oy };
      canvas.style.cursor = 'grabbing';
    }
  };
  const onMove = (e: PointerEvent) => {
    if (drawing) {
      const r = canvas.getBoundingClientRect();
      hover = [e.clientX - r.left, e.clientY - r.top];
      schedule();
    }
    if (erased) {
      const [x, y] = toPattern(e);
      eraseHere(x, y);
    } else if (live && lineStart) {
      let [x, y] = toPattern(e);
      if (e.shiftKey) {
        // snap to 15 degree steps
        const ang = Math.round(Math.atan2(y - lineStart[1], x - lineStart[0]) / (Math.PI / 12)) * (Math.PI / 12);
        const len = Math.hypot(x - lineStart[0], y - lineStart[1]);
        x = lineStart[0] + Math.cos(ang) * len;
        y = lineStart[1] + Math.sin(ang) * len;
      }
      live.p = [lineStart[0], lineStart[1], x, y];
      rebuild();
      schedule();
    } else if (live) {
      const [x, y] = toPattern(e);
      const n = live.p.length;
      if (Math.hypot(x - live.p[n - 2], y - live.p[n - 1]) * view.zoom < 2) return;
      live.p.push(x, y);
      rebuild();
      schedule();
    } else if (drag) {
      view.ox = drag.ox - (e.clientX - drag.x) / view.zoom;
      view.oy = drag.oy - (e.clientY - drag.y) / view.zoom;
      schedule();
    }
  };
  const onUp = () => {
    if (erased) {
      const done = erased;
      erased = null;
      // erasing adds points to cut strokes cleanly; thin them back out
      if (settings && done !== settings.wp.strokes) cb.onStrokes(done.map((st) => ({ ...st, p: simplify(st.p, 0.25) })));
      else rebuild();
    }
    if (live) {
      const s = { ...live, p: lineStart ? live.p : simplify(live.p, 0.6) };
      live = null;
      lineStart = null;
      const len = Math.hypot(s.p[s.p.length - 2] - s.p[0], s.p[s.p.length - 1] - s.p[1]);
      if (s.p.length >= 4 && (s.p.length > 4 || len * view.zoom > 1)) cb.onStroke(s);
      else rebuild();
    }
    drag = null;
    canvas.style.cursor = drawing ? (draw.tool === 'eraser' ? 'none' : 'crosshair') : 'grab';
  };
  const onLeave = () => { if (hover) { hover = null; schedule(); } };
  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    const r = canvas.getBoundingClientRect();
    const mx = e.clientX - r.left;
    const my = e.clientY - r.top;
    const z = Math.min(6, Math.max(0.25, view.zoom * Math.exp(-e.deltaY * 0.0015)));
    // keep the point under the cursor still
    view.ox += mx / view.zoom - mx / z;
    view.oy += my / view.zoom - my / z;
    view.zoom = z;
    cb.onZoom(Math.round(z * 100) / 100);
    schedule();
  };
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);
  canvas.addEventListener('pointerleave', onLeave);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  canvas.style.cursor = 'grab';

  return {
    set(s) {
      const prev = settings;
      settings = s;
      // zoom changes from the slider zoom around the stage centre
      if (prev && Math.abs(s.zoom - view.zoom) > 1e-6) {
        const cx = view.ox + cssW / 2 / view.zoom;
        const cy = view.oy + cssH / 2 / view.zoom;
        view.zoom = s.zoom;
        view.ox = cx - cssW / 2 / s.zoom;
        view.oy = cy - cssH / 2 / s.zoom;
      } else view.zoom = s.zoom;
      const { pal: _p, zoom: _z, ...geom } = s;
      void _p; void _z;
      const key = JSON.stringify(geom);
      if (key !== geomKey) {
        geomKey = key;
        rebuild();
        if (!centred) fit();
      }
      schedule();
    },
    setGuides(on) { guides = on; schedule(); },
    setDraw(on, opts) {
      drawing = on;
      draw = opts;
      if (!on) hover = null;
      canvas.style.cursor = on ? (opts.tool === 'eraser' ? 'none' : 'crosshair') : 'grab';
      schedule();
    },
    canvas: () => canvas,
    pattern: () => pattern!,
    colours,
    size: () => ({ w: cssW, h: cssH }),
    destroy() {
      cancelAnimationFrame(raf);
      ro.disconnect();
      canvas.remove();
    },
  };
}
