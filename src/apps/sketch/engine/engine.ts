// ---------------------------------------------------------------------------
// ENGINE
// Owns the p5 instance and the simulation loop. The React layer talks to it
// through EngineController only. Key loop logic per frame:
//
//   trail modes  : fadeRect(alpha) -> mode.step() paints incrementally
//   redraw modes : background(bg)  -> mode.step() -> mode.redraw()
//
// Pausing freezes the simulation; "redraw" modes repaint once when
// parameters change so slider tweaks are visible while paused.
// ---------------------------------------------------------------------------
import './p5-prelude';
import p5 from 'p5';
import { GIFEncoder, quantize, applyPalette } from 'gifenc';
import JSZip from 'jszip';
import type { Env, ModeDef, MouseMode, Params } from './types';
import { CONFIG } from './config';
import { getPalette, withAlpha } from './palette';
import { getMode, randomizeParams } from './modes';
import { vec } from './vector';
import { saveFile } from '../../../shared/files';
import { AffectorField, type Affector } from './affectors';
import { toCanvasShape, drawGuideOutline, traceToPath2D, type NormalizedShape, type ShapeTarget } from './shapeTarget';

export interface CaptureView {
  kind: 'gif' | 'sequence' | 'svg' | 'video';
  done: number;
  total: number;
}

export interface EngineCallbacks {
  /** called after Randomize so the React sliders update to the new values */
  onRandomized(params: Params, seed: number): void;
  /** keeps the React play/pause state in sync (e.g. capture forces play) */
  onPlayState(playing: boolean): void;
  /** progress updates during GIF / PNG-sequence / SVG / WebM capture */
  onCapture(view: CaptureView | null): void;
  /** surfaced to the UI as a toast (unsupported codec, empty capture...) */
  onCaptureError(msg: string): void;
}

export interface EngineController {
  setMode(id: string, params: Params): void;
  setParams(params: Params): void;
  setPalette(id: string): void;
  setMouseMode(m: MouseMode): void;
  setMouseStrength(v: number): void;
  setSpeed(v: number): void;
  play(): void;
  pause(): void;
  stepOnce(): void;
  reset(): void;
  randomize(): void;
  /** restore a shared seed so a share-link reproduces the exact art */
  setSeed(seed: number): void;
  /** platform-wide guide shape (null = none) + dashed guide overlay toggle */
  setShape(shape: NormalizedShape | null, guide: boolean): void;
  /** universal raster clip: cut every mode's output to the guide shape */
  setClip(on: boolean, invert: boolean, soft: number): void;
  /** transparent-background mode (alpha PNG exports); live-repaints */
  setAlpha(on: boolean): void;
  /** placed affectors (normalised); picked up on the next frame */
  setAffectors(list: Affector[]): void;
  startCapture(kind: 'gif' | 'sequence' | 'svg' | 'video', opts: { fps: number; seconds: number; scale: number; bg?: boolean }): void;
  cancelCapture(): void;
  canvasEl(): HTMLCanvasElement | null;
  logicalSize(): { w: number; h: number };
  /** debug: current engine state for runtime inspection (window.__engine.debug()) */
  debug(): { mode: string; style: string; params: Params; playing: boolean; seed: number; clip: boolean };
  destroy(): void;
}

export function createEngine(host: HTMLElement, callbacks: EngineCallbacks): EngineController {
  let s: p5 | null = null;
  let mainCanvas: HTMLCanvasElement | null = null;
  let mode: ModeDef = getMode('flow');
  let params: Params = {};
  let playing = true;
  let speed = 1;
  let paletteId: string = CONFIG.defaultPalette;
  let mouseMode: MouseMode = 'off';
  let mouseStrength: number = CONFIG.mouse.strengthDefault;
  let dirty = false; // paused redraw pending
  let alphaMode = false; // transparent-background export mode
  let lastNow = performance.now();
  let seed = Math.floor(Math.random() * 1e9);
  let capture: CaptureRunner | SvgRunner | VideoRunner | null = null;
  let env: Env | null = null;
  let ro: ResizeObserver | null = null;
  let normShape: NormalizedShape | null = null;
  let canvasShape: ShapeTarget | null = null;
  let guideOn = true;
  // universal shape clip (works in EVERY mode — raster post-process)
  let clipOn = false;
  let clipInvert = false;
  let clipSoft = 0; // feather radius as a fraction of minDim
  let clipMask: HTMLCanvasElement | null = null;
  let clipMaskKey = '';
  let affectors: Affector[] = [];
  const field = new AffectorField();

  function compileField() {
    if (!env || !s) return;
    if (mode.affectors) field.compile(affectors, env.w, env.h, env.minDim, s, env.t);
    else field.active = false;
  }

  /**
   * (Re)build the device-resolution clip mask bitmap. Cached by a key of
   * shape / canvas size / invert / softness, so it costs nothing per frame.
   * Closed polylines fill with 'evenodd' (skull eye sockets stay cut out);
   * everything is also stroked with a thin band so open shapes (wave,
   * spiral, text contours of single strokes) keep an inside region.
   */
  function rebuildClipMask() {
    if (!env || !clipOn || !canvasShape) {
      clipMask = null;
      clipMaskKey = '';
      return;
    }
    const d = CONFIG.pixelDensity;
    const dw = Math.max(2, Math.round(env.w * d));
    const dh = Math.max(2, Math.round(env.h * d));
    const softPx = clipSoft > 0 ? Math.max(1, Math.round(clipSoft * env.minDim * d)) : 0;
    const key = `${canvasShape.id}:${dw}x${dh}:${clipInvert ? 1 : 0}:${softPx}`;
    if (key === clipMaskKey && clipMask) return;
    clipMaskKey = key;
    const mc = document.createElement('canvas');
    mc.width = dw;
    mc.height = dh;
    const ctx = mc.getContext('2d')!;
    // the guide geometry is in logical px — bake the density scale into the
    // path so mask + stroke width + blur all live in plain device pixels
    const mp = new Path2D();
    mp.addPath(traceToPath2D(canvasShape), new DOMMatrix([d, 0, 0, d, 0, 0]));
    const strokeW = Math.max(2, dw * 0.008);
    ctx.fillStyle = '#fff';
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = strokeW;
    ctx.lineJoin = 'round';
    if (softPx > 0) ctx.filter = `blur(${softPx}px)`;
    if (clipInvert) {
      ctx.fillRect(0, 0, dw, dh);
      ctx.globalCompositeOperation = 'destination-out';
    }
    if (canvasShape.polys.some((p) => p.closed)) ctx.fill(mp, 'evenodd');
    ctx.stroke(mp);
    clipMask = mc;
  }

  /**
   * Hard-clip the canvas to the guide shape via 'destination-in'. Runs after
   * every painted frame, so trails accumulate INSIDE the shape only, and
   * every raster export (PNG / GIF / frames / WebM) inherits the clip.
   * SVG vector export is untouched — vector geometry is the plotter's job.
   */
  function applyClip() {
    if (!s || !env || !clipOn || !canvasShape) return;
    rebuildClipMask();
    if (!clipMask) return;
    const d = CONFIG.pixelDensity;
    const ctx = s.drawingContext as CanvasRenderingContext2D;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0); // the mask lives in device pixels
    ctx.globalCompositeOperation = 'destination-in';
    ctx.drawImage(clipMask, 0, 0);
    if (!alphaMode) {
      // keep the outside solid background (stays transparent in alpha mode)
      ctx.globalCompositeOperation = 'destination-over';
      ctx.fillStyle = env.palette.bg;
      ctx.fillRect(0, 0, env.w * d, env.h * d);
    }
    ctx.restore();
  }

  /** rebuild the canvas-space shape (after setShape or a canvas resize) */
  function applyShape() {
    if (!env) return;
    canvasShape = normShape ? toCanvasShape(normShape, env.w, env.h) : null;
    env.shape = canvasShape;
  }

  /**
   * one translucent bg fill -> makes trails decay (erases to alpha in alpha
   * mode). The fill goes through the p5 API (fill + rect), never a raw
   * ctx.fillStyle write: p5 2.x caches fill/stroke strings and skips
   * "redundant" assignments, so an out-of-band write silently breaks the
   * next fill() in the same frame (seen in QA: invisible bounce stamps).
   * Only the destination-out composite stays raw (p5 has no API for it); it
   * is save/restored so it cannot leak.
   */
  function fade(e: Env, alpha255: number) {
    const p = e.s;
    const ctx = p.drawingContext as CanvasRenderingContext2D;
    p.push();
    p.noStroke();
    if (alphaMode) {
      ctx.save();
      ctx.globalCompositeOperation = 'destination-out';
      p.fill(0, 0, 0, (alpha255 / 255) * 255);
      p.rect(0, 0, p.width, p.height);
      ctx.restore();
    } else {
      p.fill(withAlpha(e.palette.bg, alpha255 / 255));
      p.rect(0, 0, p.width, p.height);
    }
    p.pop();
  }

  /** clear/paint the canvas backdrop (transparent when alpha mode is on) */
  function paintBg() {
    if (!s || !env) return;
    if (alphaMode) {
      (s.drawingContext as CanvasRenderingContext2D).clearRect(0, 0, s.width, s.height);
    } else {
      s.background(env.palette.bg);
    }
  }

  /**
   * p5 2.x caches ctx fill/stroke strings (renderer.states._cachedFillStyle)
   * and skips assignments it considers redundant. ctx.save()/restore() and
   * any raw style write can leave the pair desynced (restore() bypasses the
   * JS property setter, so p5 never learns the context changed) — the next
   * fill()/stroke() then draws with a stale color. Clearing the caches once
   * per frame forces p5 to re-assign both styles on first use. Guarded with
   * a typeof check so a future p5 refactor degrades gracefully.
   */
  function p5StyleResync(p: p5) {
    const r = (p as unknown as { _renderer?: { states?: { setValue?: (k: string, v: unknown) => void } } })._renderer;
    const st = r?.states;
    if (!st || typeof st.setValue !== 'function') return;
    st.setValue('_cachedFillStyle', null);
    st.setValue('_cachedStrokeStyle', null);
  }

  /** paint one full frame according to the mode's render style */
  function paintFrame(dtSeconds: number) {
    if (!s || !env) return;
    p5StyleResync(s);
    env.dt = dtSeconds;
    env.t += dtSeconds;
    compileField();
    const style = mode.renderStyle(params);
    if (style === 'trail') {
      fade(env, (params.trailFade as number) ?? 8);
      mode.step(env);
    } else {
      paintBg();
      mode.step(env);
      mode.redraw(env);
    }

    // universal shape clip — a no-op unless the user enabled it
    applyClip();
  }

  function resetAll() {
    if (!s || !env) return;
    p5StyleResync(s);
    s.noiseSeed(seed);
    s.randomSeed(seed);
    env.t = 0;
    env.params = params;
    compileField();
    paintBg();
    mode.setup(env);
    if (mode.renderStyle(params) === 'redraw') mode.redraw(env);
    applyClip();
  }

  const sketch = (p: p5) => {
    p.setup = () => {
      const w = Math.max(320, host.clientWidth);
      const h = Math.max(240, host.clientHeight);
      const cv = p.createCanvas(w, h);
      p.pixelDensity(CONFIG.pixelDensity);
      s = p;
      mainCanvas = (cv as unknown as { elt: HTMLCanvasElement }).elt ?? (p as unknown as { canvas: HTMLCanvasElement }).canvas;
      env = {
        s: p,
        w, h,
        minDim: Math.min(w, h),
        t: 0,
        dt: 0,
        frame: 0,
        params,
        palette: getPalette(paletteId),
        mouse: { x: 0, y: 0, inside: false, down: false },
        mouseMode,
        mouseStrength,
        mouseRadius: CONFIG.mouse.radius,
        shape: null,
        alpha: alphaMode,
        field,
      };
      applyShape();
      paintBg();
      // boot with the staged seed (share links restore deterministically)
      p.noiseSeed(seed);
      p.randomSeed(seed);
      mode.setup(env);
      mode.redraw(env);
      applyClip();

      // keep the canvas sized to its container
      ro = new ResizeObserver(() => {
        if (!s || !env) return;
        const nw = Math.max(320, host.clientWidth);
        const nh = Math.max(240, host.clientHeight);
        if (nw !== p.width || nh !== p.height) {
          p.resizeCanvas(nw, nh);
          env.w = nw; env.h = nh; env.minDim = Math.min(nw, nh);
          env.params = params;
          applyShape(); // rebuild guide-shape geometry for the new canvas size
          paintBg();
          mode.setup(env);
          if (mode.renderStyle(params) === 'redraw') mode.redraw(env);
          applyClip();
        }
      });
      ro.observe(host);
    };

    p.draw = () => {
      if (!s || !env) return;
      const now = performance.now();
      const realDt = Math.min(CONFIG.maxFrameTime, (now - lastNow) / 1000);
      lastNow = now;
      env.frame++;

      // keep env fields fresh for the mode code
      env.params = params;
      env.palette = getPalette(paletteId);
      env.mouseMode = mouseMode;
      env.mouseStrength = mouseStrength;
      env.shape = canvasShape;
      env.alpha = alphaMode;

      if (playing) {
        paintFrame(realDt * speed);
      } else if (mode.renderStyle(params) === 'redraw' && dirty) {
        p5StyleResync(s);
        paintBg();
        mode.redraw(env);
        applyClip();
        dirty = false;
      }

      // dashed guide overlay (drawn after the mode so it sits on top; never
      // recorded by the vector recorder, so SVG exports stay clean)
      if (guideOn && canvasShape) drawGuideOutline(s, canvasShape, env.palette.ink);

      if (capture) {
        if (capture.tick(now)) {
          const c = capture;
          capture = null;
          callbacks.onCapture(null);
          c.result()
            .then((r) => { if (r) void saveFile(r.blob, r.name); })
            .catch((err) => {
              console.error('capture failed', err);
              callbacks.onCaptureError(err instanceof Error ? err.message : String(err));
            });
        }
      }
    };

    // cursor state for attract/repel (tracked on the host, not p5 globals)
    host.addEventListener('pointermove', (e) => {
      if (!env) return;
      const r = host.getBoundingClientRect();
      env.mouse.x = e.clientX - r.left;
      env.mouse.y = e.clientY - r.top;
      env.mouse.inside = true;
    });
    host.addEventListener('pointerleave', () => { if (env) env.mouse.inside = false; });
    host.addEventListener('pointerdown', () => { if (env) env.mouse.down = true; });
    host.addEventListener('pointerup', () => { if (env) env.mouse.down = false; });
  };

  const instance = new p5(sketch, host);

  const controller: EngineController = {
    setMode(id, nextParams) {
      // stage first: React's restore effects fire before p5's async setup(),
      // and p.setup() boots whatever mode/params are staged at that moment
      mode = getMode(id);
      params = nextParams;
      if (!s || !env) return;
      resetAll();
    },
    setParams(next) {
      params = next;
      if (env) env.params = next;
      if (!playing && mode.renderStyle(next) === 'redraw') dirty = true;
    },
    setPalette(id) {
      paletteId = id;
      if (!s || !env) return;
      env.palette = getPalette(id);
      // repaint immediately so the background swaps even when paused
      p5StyleResync(s);
      paintBg();
      if (mode.renderStyle(params) === 'redraw') mode.redraw(env);
      applyClip();
    },
    setMouseMode(m) { mouseMode = m; },
    setMouseStrength(v) { mouseStrength = v; },
    setSpeed(v) { speed = v; },
    play() {
      if (capture) return;
      playing = true;
      callbacks.onPlayState(true);
    },
    pause() {
      if (capture) return;
      playing = false;
      callbacks.onPlayState(false);
    },
    stepOnce() {
      if (!s || !env || capture) return;
      playing = false;
      callbacks.onPlayState(false);
      paintFrame(CONFIG.stepDt * speed);
    },
    reset() {
      resetAll(); // same seed -> reproducible
    },
    setSeed(n) {
      seed = n;
      if (!s || !env) return; // staged; p.setup() seeds the RNG from it
      resetAll();
    },
    setShape(shape, guide) {
      normShape = shape;
      guideOn = guide;
      if (!s || !env) return; // p.setup() applies the pending shape later
      applyShape();
      // modes that bake the shape into their state start fresh; the canvas
      // is cleared so growth from the previous shape doesn't linger
      if (mode.onShapeChange) {
        paintBg();
        mode.setup(env);
        if (mode.renderStyle(params) === 'redraw') mode.redraw(env);
      }
      applyClip();
    },
    setClip(on, invert, soft) {
      clipOn = on;
      clipInvert = invert;
      clipSoft = soft;
      clipMaskKey = ''; // force mask rebuild
      if (!s || !env) return;
      applyClip();
      // a paused redraw-mode canvas should reflect the new clip immediately
      if (!playing && mode.renderStyle(params) === 'redraw') dirty = true;
    },
    setAffectors(list) {
      affectors = list;
      compileField();
      if (!playing && mode.renderStyle(params) === 'redraw') dirty = true;
    },
    setAlpha(on) {
      alphaMode = on;
      paintBg();
      applyClip();
    },
    randomize() {
      if (!s || !env || capture) return;
      seed = Math.floor(Math.random() * 1e9);
      params = randomizeParams(mode, seed, params);
      callbacks.onRandomized(params, seed);
      resetAll();
    },
    startCapture(kind, opts) {
      if (!s || !env || capture || !mainCanvas) return;
      // WebM support check BEFORE we touch playback state
      if (
        kind === 'video' &&
        (typeof MediaRecorder === 'undefined' ||
          !['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].some((m) =>
            MediaRecorder.isTypeSupported(m),
          ))
      ) {
        callbacks.onCaptureError('This browser cannot record WebM video');
        return;
      }
      // capture runs the simulation in real time
      if (!playing) { playing = true; callbacks.onPlayState(true); }
      if (kind === 'gif' || kind === 'sequence') {
        capture = new CaptureRunner(kind, mainCanvas, opts, (view) => callbacks.onCapture(view), alphaMode, getPalette(paletteId).bg);
      } else if (kind === 'svg') {
        // redraw-style modes need a single frame; trail modes trace a window
        vec.begin(env.palette.ink, env.palette.accent);
        const frames = mode.renderStyle(params) === 'redraw'
          ? 1
          : Math.max(1, Math.round(opts.seconds * 60));
        capture = new SvgRunner(frames, s.width, s.height, opts.bg ? getPalette(paletteId).bg : null, (view) => callbacks.onCapture(view));
      } else {
        const stream = (mainCanvas as HTMLCanvasElement & { captureStream(fps?: number): MediaStream }).captureStream(opts.fps);
        const mime = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm']
          .find((m) => MediaRecorder.isTypeSupported(m))!;
        const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 14_000_000 });
        capture = new VideoRunner(rec, opts.fps, opts.seconds, (view) => callbacks.onCapture(view));
      }
      callbacks.onCapture(capture.view());
    },
    cancelCapture() {
      capture?.cancel();
      capture = null;
      callbacks.onCapture(null);
    },
    canvasEl() {
      return mainCanvas;
    },
    logicalSize() {
      return s ? { w: s.width, h: s.height } : { w: 0, h: 0 };
    },
    debug() {
      return {
        mode: mode.id,
        style: mode.renderStyle(params),
        params,
        playing,
        seed,
        clip: clipOn,
      };
    },
    destroy() {
      capture?.cancel();
      capture = null;
      ro?.disconnect();
      // p5 2.x's remove() is async and only stops the sketch when its setup
      // has already finished (`if (this._curElement)` guard). React
      // StrictMode mounts -> destroys -> remounts synchronously, so destroy()
      // often runs while setup is still suspended at its first await; remove()
      // then does nothing and the orphaned instance finishes setup a moment
      // later, creating a second live canvas stuck on the default mode.
      // Flag the instance so any pending setup bails out before it can create
      // a canvas or start the draw loop, then hard-stop the loop as well.
      const p5i = instance as unknown as { hitCriticalError: boolean; _loop: boolean };
      p5i.hitCriticalError = true;
      p5i._loop = false;
      void instance.remove();
      // belt & suspenders: sweep any leftover canvas out of the host
      host.querySelectorAll('canvas').forEach((c) => c.remove());
      s = null;
      env = null;
    },
  };

  return controller;
}

// ---------------------------------------------------------------------------
// CaptureRunner: grabs frames at a fixed cadence while the simulation plays.
// GIF      -> gifenc, global palette derived from frame 1 (2-tone art
//             quantizes beautifully and stays flicker-free).
// Sequence -> PNG blobs collected into a JSZip archive.
// ---------------------------------------------------------------------------
class CaptureRunner {
  private canvas: HTMLCanvasElement;
  private off: HTMLCanvasElement;
  private octx: CanvasRenderingContext2D;
  private gif = GIFEncoder();
  private palette: number[][] | null = null;
  private zip = new JSZip();
  private pending: Promise<void>[] = [];
  private total: number;
  private done = 0;
  private lastGrab = -1;
  private cancelled = false;
  private kind: 'gif' | 'sequence';
  private fps: number;
  private onCapture: (v: CaptureView | null) => void;
  private ts = Date.now();

  constructor(
    kind: 'gif' | 'sequence',
    canvas: HTMLCanvasElement,
    opts: { fps: number; seconds: number; scale: number },
    onCapture: (v: CaptureView | null) => void,
    private alpha: boolean,
    private bg: string,
  ) {
    this.kind = kind;
    this.fps = opts.fps;
    this.canvas = canvas;
    this.total = Math.min(
      Math.round(opts.fps * opts.seconds),
      kind === 'gif' ? CONFIG.capture.gif.maxFrames : CONFIG.capture.sequence.maxFrames,
    );
    this.onCapture = onCapture;

    // canvas backing store is density*logical; exports are sized relative
    // to the LOGICAL canvas so "0.75" feels like three quarters of the art
    const logicalW = canvas.width / CONFIG.pixelDensity;
    const logicalH = canvas.height / CONFIG.pixelDensity;
    const tw = Math.max(2, Math.round(logicalW * opts.scale));
    const th = Math.max(2, Math.round(logicalH * opts.scale));

    this.off = document.createElement('canvas');
    this.off.width = tw;
    this.off.height = th;
    this.octx = this.off.getContext('2d', { willReadFrequently: true })!;
  }

  view(): CaptureView {
    return { kind: this.kind, done: this.done, total: this.total };
  }

  /** returns true exactly once, when capture completes or is cancelled */
  tick(now: number): boolean {
    if (this.cancelled) return true;
    if (this.done >= this.total) return true;
    const interval = 1000 / this.fps;
    if (this.lastGrab < 0) this.lastGrab = now;
    if (now - this.lastGrab < interval) return false;
    // schedule next grab on the target cadence; catch up after stalls
    this.lastGrab += interval;
    if (now - this.lastGrab > interval * 3) this.lastGrab = now;

    this.grab();
    this.done++;
    this.onCapture(this.view());
    return this.done >= this.total;
  }

  private grab() {
    const { octx, off } = this;
    if (this.kind === 'gif' && this.alpha) {
      // GIF keeps only 1-bit transparency — composite over the palette bg
      octx.fillStyle = this.bg;
      octx.fillRect(0, 0, off.width, off.height);
    }
    octx.drawImage(this.canvas, 0, 0, off.width, off.height);

    if (this.kind === 'gif') {
      const data = octx.getImageData(0, 0, off.width, off.height);
      if (!this.palette) {
        this.palette = quantize(data.data, 256, { format: 'rgb565' });
      }
      const idx = applyPalette(data.data, this.palette, 'rgb565');
      this.gif.writeFrame(idx, off.width, off.height, {
        palette: this.palette,
        delay: Math.round(1000 / this.fps),
        repeat: 0, // loop forever
        first: this.done === 0,
      });
    } else {
      const i = this.done;
      this.pending.push(
        new Promise<void>((res) => {
          off.toBlob((blob) => {
            if (blob && !this.cancelled) {
              this.zip.file(`frame_${String(i).padStart(4, '0')}.png`, blob);
            }
            res();
          }, 'image/png');
        }),
      );
    }
  }

  cancel() {
    this.cancelled = true;
  }

  /** called by the engine right after tick() returned true */
  async result(): Promise<{ blob: Blob; name: string } | null> {
    if (this.cancelled) return null;
    if (this.kind === 'gif') {
      this.gif.finish();
      const bytes = this.gif.bytesView();
      const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'image/gif' });
      return { blob, name: `sketch_loop_${this.ts}.gif` };
    }
    await Promise.all(this.pending);
    const zipBlob = await this.zip.generateAsync({ type: 'blob' });
    return { blob: zipBlob, name: `sketch_frames_${this.ts}.zip` };
  }
}

// ---------------------------------------------------------------------------
// SvgRunner: lets the vector recorder accumulate geometry over a window of
// frames (a single frame for redraw-style modes), then serializes to SVG
// with one layer group per color (ink / accent).
// ---------------------------------------------------------------------------
class SvgRunner {
  private done = 0;
  private cancelled = false;
  private ts = Date.now();

  constructor(
    private total: number,
    private w: number,
    private h: number,
    private bg: string | null,
    private onCapture: (v: CaptureView | null) => void,
  ) {}

  view(): CaptureView {
    return { kind: 'svg', done: this.done, total: this.total };
  }

  /** called once per painted frame */
  tick(): boolean {
    if (this.cancelled) return true;
    this.done++;
    if (this.done >= this.total) return true;
    this.onCapture(this.view());
    return false;
  }

  cancel() {
    this.cancelled = true;
    vec.end();
  }

  async result(): Promise<{ blob: Blob; name: string } | null> {
    vec.end();
    if (this.cancelled) return null;
    if (vec.count() === 0) throw new Error('no vector geometry captured (raster-only mode)');
    const svg = vec.toSVG(this.w, this.h, this.bg);
    return { blob: new Blob([svg], { type: 'image/svg+xml' }), name: `sketch_vector_${this.ts}.svg` };
  }
}

// ---------------------------------------------------------------------------
// VideoRunner: records the live canvas via MediaRecorder (WebM VP9/VP8).
// ---------------------------------------------------------------------------
class VideoRunner {
  private startedAt = -1;
  private cancelled = false;
  private stopped = false;
  private done = 0;
  private totalFrames: number;
  private chunks: Blob[] = [];
  private stopPromise: Promise<void>;
  private ts = Date.now();

  constructor(
    private rec: MediaRecorder,
    private fps: number,
    seconds: number,
    private onCapture: (v: CaptureView | null) => void,
  ) {
    this.totalFrames = Math.max(1, Math.round(fps * seconds));
    rec.ondataavailable = (e: BlobEvent) => {
      if (e.data && e.data.size > 0) this.chunks.push(e.data);
    };
    this.stopPromise = new Promise<void>((res) => {
      rec.onstop = () => res();
    });
  }

  view(): CaptureView {
    return { kind: 'video', done: this.done, total: this.totalFrames };
  }

  tick(now: number): boolean {
    if (this.cancelled) return true;
    if (this.startedAt < 0) {
      this.startedAt = now;
      try { this.rec.start(200); } catch { /* already recording */ }
    }
    this.done = Math.min(this.totalFrames, Math.round(((now - this.startedAt) / 1000) * this.fps));
    if (this.done >= this.totalFrames) {
      this.stopped = true;
      try { this.rec.stop(); } catch { /* already stopped */ }
      return true;
    }
    this.onCapture(this.view());
    return false;
  }

  cancel() {
    this.cancelled = true;
    try { this.rec.stop(); } catch { /* never started */ }
  }

  async result(): Promise<{ blob: Blob; name: string } | null> {
    await this.stopPromise;
    if (this.cancelled || !this.stopped) return null;
    const blob = new Blob(this.chunks, { type: this.rec.mimeType || 'video/webm' });
    return { blob, name: `sketch_clip_${this.ts}.webm` };
  }
}

// file saving lives in the suite toolkit so desktop builds can swap in a
// native save dialog for every tool at once
export { saveFile as downloadBlob };

/**
 * PNG still. scale 1 = native canvas (already 2x supersampled), higher
 * values upscale with smoothing (soft but huge).
 */
export async function saveStill(canvas: HTMLCanvasElement, scale: number, name: string): Promise<boolean> {
  const target = document.createElement('canvas');
  target.width = canvas.width * scale;
  target.height = canvas.height * scale;
  const ctx = target.getContext('2d')!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(canvas, 0, 0, target.width, target.height);
  const blob = await new Promise<Blob | null>((res) => target.toBlob(res, 'image/png'));
  return blob ? saveFile(blob, name) : false;
}
