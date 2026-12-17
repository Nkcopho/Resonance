// ---------------------------------------------------------------------------
// FRAGMENT ENGINE: runs one fragment shader full screen (WebGL2). A failed
// compile keeps the last good program running and reports line-numbered
// errors. Built-in uniforms: time, resolution, mouse, frame, audio, palette.
// ---------------------------------------------------------------------------
import { compileProgram, createGL, fitCanvas, hexToRgb, renderToCanvas, FULLSCREEN_VS, type CompileError } from '../../shared/gl';
import { getPalette, type Palette } from '../../shared/palettes';
import { FX_DEFAULT, fxPalette, makeRamp, rampStops, type ColourFx } from '../../shared/colour';
import { audioBus } from '../../shared/audio';
import { PRELUDE_LINES, assemble } from './shaders';

export interface FragmentEngine {
  /** compile; null on success, else the errors (the old program keeps running) */
  compile(src: string): CompileError[] | null;
  setUniforms(values: Record<string, number>): void;
  setColors(colors: Record<string, string>): void;
  /** time runs at this rate; loop > 0 wraps it every loop seconds */
  setClock(speed: number, loop: number): void;
  setPalette(id: string): void;
  setColourFx(fx: ColourFx): void;
  setPlaying(on: boolean): void;
  setScale(s: number): void;
  restart(): void;
  canvas(): HTMLCanvasElement;
  renderAt(w: number, h: number): HTMLCanvasElement;
  fps(): number;
  time(): number;
  destroy(): void;
}

export function createEngine(host: HTMLElement): FragmentEngine {
  const canvas = document.createElement('canvas');
  host.appendChild(canvas);
  const g = createGL(canvas, { antialias: false });
  if (!g) { canvas.remove(); throw new Error('WebGL2 is not available.'); }
  const { gl } = g;
  let program: WebGLProgram | null = null;
  let uniforms: Record<string, number> = {};
  let colors: Record<string, string> = {};
  let speed = 1, loop = 0;
  let base: Palette = getPalette('paper');
  let fx: ColourFx = FX_DEFAULT;
  let playing = true;
  let scale = 1;
  let time = 0, last = performance.now(), frame = 0;
  const mouse = [0, 0, 0, 0];
  const freq = new Uint8Array(512), wave = new Uint8Array(1024);
  const audio = [0, 0, 0, 0];
  let raf = 0, frames = 0, fpsAt = last, fps = 0;
  const locs = new Map<string, WebGLUniformLocation | null>();
  const loc = (n: string) => {
    if (!program) return null;
    if (!locs.has(n)) locs.set(n, gl.getUniformLocation(program, n));
    return locs.get(n)!;
  };

  const readAudio = () => {
    if (!audioBus.sampleInto(freq, wave)) { audio.fill(0); return; }
    const band = (a: number, b: number) => { let s = 0; for (let i = a; i < b; i++) s += freq[i]; return s / (b - a) / 255; };
    audio[0] = band(1, 8); audio[1] = band(8, 60); audio[2] = band(60, 300); audio[3] = band(1, 300);
  };

  const draw = (w: number, h: number) => {
    if (!program) return;
    gl.useProgram(program);
    gl.uniform2f(loc('uResolution'), w, h);
    gl.uniform1f(loc('uTime'), time);
    gl.uniform4f(loc('uMouse'), mouse[0] * (w / Math.max(1, canvas.width)), mouse[1] * (h / Math.max(1, canvas.height)), mouse[2], mouse[3]);
    gl.uniform1i(loc('uFrame'), frame);
    gl.uniform4f(loc('uAudio'), audio[0], audio[1], audio[2], audio[3]);
    const now = performance.now() / 1000;
    const pal = fxPalette(base, fx, now);
    gl.uniform1f(loc('uFxOn'), fx.mode === 'palette' ? 0 : 1);
    gl.uniform3fv(loc('uRamp[0]'), rampStops(makeRamp(base, fx, now)));
    gl.uniform3fv(loc('uBg'), hexToRgb(pal.bg));
    gl.uniform3fv(loc('uInk'), hexToRgb(pal.ink));
    gl.uniform3fv(loc('uAccent'), hexToRgb(pal.accent));
    for (const [k, v] of Object.entries(uniforms)) { const l = loc(k); if (l) gl.uniform1f(l, v); }
    for (const [k, v] of Object.entries(colors)) { const l = loc(k); if (l) gl.uniform3fv(l, hexToRgb(v)); }
    gl.viewport(0, 0, w, h);
    g.quad();
  };

  const tick = (now: number) => {
    raf = requestAnimationFrame(tick);
    fitCanvas(canvas, 2, scale);
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (playing) { time += dt * speed; if (loop > 0) time %= loop; frame++; }
    readAudio();
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    draw(canvas.width, canvas.height);
    frames++;
    if (now - fpsAt > 500) { fps = Math.round((frames * 1000) / (now - fpsAt)); frames = 0; fpsAt = now; }
  };
  raf = requestAnimationFrame(tick);

  // Shadertoy-style mouse: xy while pressed, zw where the press began (y up)
  const pos = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * canvas.width, (1 - (e.clientY - r.top) / r.height) * canvas.height];
  };
  const down = (e: PointerEvent) => { const [x, y] = pos(e); mouse[0] = x; mouse[1] = y; mouse[2] = x; mouse[3] = y; canvas.setPointerCapture(e.pointerId); };
  const move = (e: PointerEvent) => { if (mouse[2] > 0 || e.buttons) { const [x, y] = pos(e); mouse[0] = x; mouse[1] = y; } };
  const up = () => { mouse[2] = -Math.abs(mouse[2]); mouse[3] = -Math.abs(mouse[3]); };
  canvas.addEventListener('pointerdown', down);
  canvas.addEventListener('pointermove', move);
  canvas.addEventListener('pointerup', up);

  return {
    compile(src) {
      const r = compileProgram(gl, FULLSCREEN_VS, assemble(src), PRELUDE_LINES);
      if (!r.program) return r.errors;
      if (program) gl.deleteProgram(program);
      program = r.program;
      locs.clear();
      return null;
    },
    setUniforms(v) { uniforms = v; },
    setColors(c) { colors = c; },
    setClock(sp, lp) { speed = sp; loop = lp; if (loop > 0) time %= loop; },
    setPalette(id) { base = getPalette(id); },
    setColourFx(v) { fx = v; },
    setPlaying(on) { playing = on; },
    setScale(s) { scale = s; },
    restart() { time = 0; frame = 0; },
    canvas: () => canvas,
    renderAt(w, h) {
      return renderToCanvas(gl, w, h, (fb, W, H) => { gl.bindFramebuffer(gl.FRAMEBUFFER, fb); draw(W, H); });
    },
    fps: () => fps,
    time: () => time,
    destroy() {
      cancelAnimationFrame(raf);
      if (program) gl.deleteProgram(program);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      canvas.remove();
    },
  };
}
