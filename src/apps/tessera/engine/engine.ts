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
import type { Stroke } from './wallpaper';

export interface EngineCallbacks {
  onStroke: (s: Stroke) => void;
  onZoom: (z: number) => void;
}

export interface TesseraEngine {
  set(s: Settings): void;
  setGuides(on: boolean): void;
  setDraw(on: boolean, accent: boolean): void;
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
  let drawAccent = false;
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
    const s = live ? { ...settings, wp: { ...settings.wp, strokes: [...settings.wp.strokes, live] } } : settings;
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
  const onDown = (e: PointerEvent) => {
    if (e.button !== 0 && e.button !== 1) return;
    canvas.setPointerCapture(e.pointerId);
    if (drawing && e.button === 0 && settings?.family === 'wallpaper') {
      const [x, y] = toPattern(e);
      live = { c: drawAccent ? 1 : 0, w: settings.weight * 1.5, p: [x, y, x + 0.01, y] };
      rebuild();
      schedule();
    } else {
      drag = { x: e.clientX, y: e.clientY, ox: view.ox, oy: view.oy };
      canvas.style.cursor = 'grabbing';
    }
  };
  const onMove = (e: PointerEvent) => {
    if (live) {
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
    if (live) {
      const s = { ...live, p: simplify(live.p, 0.6) };
      live = null;
      if (s.p.length >= 4) cb.onStroke(s);
      else rebuild();
    }
    drag = null;
    canvas.style.cursor = drawing ? 'crosshair' : 'grab';
  };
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
    setDraw(on, accent) {
      drawing = on;
      drawAccent = accent;
      canvas.style.cursor = on ? 'crosshair' : 'grab';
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
