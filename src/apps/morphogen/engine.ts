// ---------------------------------------------------------------------------
// MORPHOGEN ENGINE: Gray-Scott reaction-diffusion on the GPU (WebGL2).
//
// Two chemicals, U and V, live in the R and G channels of a float texture.
// Each step: V eats U (U + 2V -> 3V), U is fed in, V is killed off, and both
// diffuse (V at about half U's rate). The texture wraps, so every pattern is
// a seamless tile. The loop runs outside React; React pushes settings in.
// ---------------------------------------------------------------------------
import { createGL, createTarget, deleteTarget, fitCanvas, hexToRgb, mustCompile, renderToCanvas, type GL, type Target } from '../../shared/gl';
import { getPalette } from '../../shared/palettes';
import { fxPalette, makeRamp, rampStops, RAMP_GLSL } from '../../shared/colour';
import { PRESETS, type Look, type MaskSettings, type SeedKind, type Settings } from './state';
import { drawMask } from './mask';
import type { Picture } from '../../shared/image';

const HEAD = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
`;

const HASH = `
float hash(vec2 p) { p = fract(p * vec2(443.897, 441.423)); p += dot(p, p.yx + 19.19); return fract((p.x + p.y) * p.x); }
`;

const UPDATE = HEAD + `
uniform sampler2D uState;
uniform vec2 uTexel;
uniform float uF, uK, uDu, uDv, uDt, uVary, uMap;
uniform vec2 uDir;
uniform vec4 uBrush; // x, y (uv), radius (sim px), mode (0 off, 1 paint, -1 erase)
uniform sampler2D uMask;
uniform float uMaskOn;
void main() {
  vec2 c = texture(uState, vUv).rg;
  vec2 e = vec2(uTexel.x, 0.0), n = vec2(0.0, uTexel.y);
  vec2 lap = -c
    + 0.2 * (texture(uState, vUv + e).rg + texture(uState, vUv - e).rg + texture(uState, vUv + n).rg + texture(uState, vUv - n).rg)
    + 0.05 * (texture(uState, vUv + e + n).rg + texture(uState, vUv + e - n).rg + texture(uState, vUv - e + n).rg + texture(uState, vUv - e - n).rg);
  float F = uF, K = uK;
  if (uMap > 0.5) {
    F = mix(0.006, 0.09, vUv.y);
    K = mix(0.044, 0.07, vUv.x);
  } else if (uVary > 0.0) {
    float t = dot(vUv - 0.5, uDir);
    F = uF * (1.0 + uVary * t * 0.9);
    K = uK * (1.0 + uVary * t * 0.07);
  }
  float u = c.r, v = c.g, uvv = u * v * v;
  u += uDt * (uDu * lap.r - uvv + F * (1.0 - u));
  v += uDt * (uDv * lap.g + uvv - (F + K) * v);
  if (uBrush.w != 0.0) {
    vec2 d = vUv - uBrush.xy;
    d -= floor(d + 0.5);
    d /= uTexel;
    if (dot(d, d) < uBrush.z * uBrush.z) {
      if (uBrush.w > 0.0) { u = 0.5; v = 0.25; } else { u = 1.0; v = 0.0; }
    }
  }
  // outside the mask the plate rests (all U, no V); a soft edge tapers it
  if (uMaskOn > 0.5) {
    float m = texture(uMask, vUv).r;
    u = mix(1.0, u, m);
    v *= m;
  }
  o = vec4(clamp(u, 0.0, 1.0), clamp(v, 0.0, 1.0), 0.0, 1.0);
}`;

const SEED = HEAD + HASH + `
uniform float uSeed;
uniform int uKind;
uniform float uAspect;
uniform vec2 uOn; // the reacting state for this feed and kill
uniform float uDensity, uScale;
void main() {
  vec2 p = vec2(vUv.x * uAspect, vUv.y);
  vec2 s = vec2(uSeed * 0.0137, uSeed * 0.0071);
  float on = 0.0;
  if (uKind == 0) {
    vec2 g = p * uScale;
    vec2 cell = floor(g);
    if (hash(cell + s) < uDensity && length(fract(g) - 0.5 - (vec2(hash(cell + s + 3.1), hash(cell + s + 7.7)) - 0.5) * 0.4) < 0.18) on = 1.0;
  } else if (uKind == 1) {
    vec2 d = p - vec2(uAspect * 0.5, 0.5);
    if (max(abs(d.x), abs(d.y)) < 0.05) on = 1.0;
  } else if (uKind == 2) {
    float r = length(p - vec2(uAspect * 0.5, 0.5));
    if (abs(r - 0.28) < 0.01 || abs(r - 0.12) < 0.008) on = 1.0;
  } else if (uKind == 3) {
    if (hash(floor(p * uScale * 4.0) + s) > 1.0 - uDensity * 1.36) on = 1.0;
  } else {
    float w = sin(p.x * 46.0 + sin(p.y * 6.0 + s.x) * 2.0);
    if (w > 0.94) on = 1.0;
  }
  // a whisper of noise breaks perfect symmetry so patterns can develop
  float jitter = (hash(vUv * 731.0 + s) - 0.5) * 0.02;
  o = on > 0.5 ? vec4(uOn.x + jitter, uOn.y + jitter, 0.0, 1.0) : vec4(1.0, 0.0, 0.0, 1.0);
}`;

const COPY = HEAD + `
uniform sampler2D uState;
void main() { o = texture(uState, vUv); }`;

const RENDER = HEAD + RAMP_GLSL + `
uniform sampler2D uState;
uniform float uFxOn;
uniform vec2 uTexel;
uniform vec3 uBg, uInkP, uAcc;
uniform float uLevel, uAccent, uSoft, uDepth;
uniform vec2 uLight;
uniform int uLook;
uniform sampler2D uMask;
uniform float uMaskOn, uOutline;
float V(vec2 uv) { return texture(uState, uv).g; }
void main() {
  float v = V(vUv);
  // with colour effects on, the ink follows the ramp by concentration
  vec3 uInk = uFxOn > 0.5 ? ramp(v * 2.2) : uInkP;
  vec3 col;
  if (uLook == 1) {
    float w = max(fwidth(v), 1e-4) * 1.1;
    col = mix(uBg, uInk, smoothstep(uLevel - w, uLevel + w, v));
    float line = 1.0 - smoothstep(0.0, w * 1.6, abs(v - (uLevel + 0.09)));
    col = mix(col, uAcc, line * uAccent);
  } else if (uLook == 2) {
    float gx = V(vUv + vec2(uTexel.x, 0.0)) - V(vUv - vec2(uTexel.x, 0.0));
    float gy = V(vUv + vec2(0.0, uTexel.y)) - V(vUv - vec2(0.0, uTexel.y));
    vec3 nrm = normalize(vec3(-gx * uDepth, -gy * uDepth, 1.0));
    vec3 L = normalize(vec3(uLight * 0.78, 0.65));
    float diff = max(dot(nrm, L), 0.0);
    float spec = pow(max(dot(reflect(-L, nrm), vec3(0.0, 0.0, 1.0)), 0.0), 24.0);
    float t = smoothstep(uLevel - 0.15, uLevel + 0.1, v);
    vec3 base = mix(uBg, uInk, t);
    base = mix(base, uAcc, smoothstep(0.3, 0.45, v) * uAccent);
    col = base * (0.45 + 0.7 * diff) + spec * 0.35;
  } else {
    float t = smoothstep(uLevel - uSoft, uLevel + uSoft, v);
    col = mix(uBg, uInk, t);
    float band = exp(-pow((v - uLevel - 0.06) / 0.035, 2.0));
    col = mix(col, uAcc, band * uAccent * 0.85);
  }
  if (uMaskOn > 0.5) {
    float m = texture(uMask, vUv).r;
    // paper outside, even while paused or while the area is being drawn
    col = mix(uBg, col, smoothstep(0.0, 0.35, m));
    float w = max(fwidth(m), 1e-3) * 1.4;
    col = mix(col, uAcc, (1.0 - smoothstep(0.0, w, abs(m - 0.5))) * uOutline);
  }
  o = vec4(col, 1.0);
}`;

/** v as a byte, for contour tracing */
const PROBE = HEAD + `
uniform sampler2D uState;
void main() { float v = texture(uState, vUv).g; o = vec4(v * 2.0, fract(v * 510.0), 0.0, 1.0); }`;

/**
 * The seeded cells start on the reacting ("red") steady state for this feed
 * and kill, u·v = F + k and u·v² = F(1 − u). The classic fixed seed
 * (u 0.5, v 0.25) sits below it at high feed, so regimes like Worms and
 * Bubbles starved and the plate went blank.
 */
function seedState(f: number, k: number, map: boolean): [number, number] {
  if (map) return [0.5, 0.25];
  const d = 1 - (4 * (f + k) ** 2) / f;
  if (d < 0) return [0.5, 0.25];
  const u = (1 - Math.sqrt(d)) / 2;
  return [u, Math.min(1, (f + k) / u)];
}

const SEED_IDS: Record<SeedKind, number> = { spots: 0, centre: 1, ring: 2, noise: 3, stripes: 4 };
const LOOK_IDS: Record<Look, number> = { smooth: 0, contour: 1, relief: 2 };

export interface MorphogenEngine {
  set(s: Settings): void;
  reseed(): void;
  setPlaying(on: boolean): void;
  stepOnce(): void;
  setTool(mode: Tool | null): void;
  /** the picture a picture mask is cut from */
  setMaskPicture(p: Picture | null): void;
  /** wipe the hand-drawn area */
  clearDrawnMask(): void;
  canvas(): HTMLCanvasElement;
  /** render the current state at any size (PNG export); the plate wraps, so it tiles */
  renderAt(w: number, h: number): HTMLCanvasElement;
  /** V field at simulation resolution, 0..0.5 */
  field(): { data: Float32Array; w: number; h: number };
  stats(): { steps: number; fps: number; w: number; h: number };
  destroy(): void;
}

export type Tool = 'paint' | 'erase' | 'area' | 'cut';

export class NoWebGLError extends Error {}

const TAU = Math.PI * 2;

export function createEngine(host: HTMLElement, opts: { onTick?: () => void } = {}): MorphogenEngine {
  const canvas = document.createElement('canvas');
  canvas.style.touchAction = 'none';
  host.appendChild(canvas);
  const g = createGL(canvas);
  if (!g || !g.floatKind) {
    canvas.remove();
    throw new NoWebGLError(g ? 'This device cannot render to float textures.' : 'WebGL2 is not available.');
  }
  const ctx: GL = g;
  const { gl } = ctx;
  const P = {
    update: mustCompile(gl, UPDATE),
    seed: mustCompile(gl, SEED),
    copy: mustCompile(gl, COPY),
    render: mustCompile(gl, RENDER),
    probe: mustCompile(gl, PROBE),
  };
  const U = (p: WebGLProgram, n: string) => gl.getUniformLocation(p, n);

  let s: Settings | null = null;
  let a: Target | null = null;
  let b: Target | null = null;
  let playing = true;
  let tool: Tool | null = null;
  const chem = () => tool === 'paint' || tool === 'erase';

  // ---- mask ----
  const maskCanvas = document.createElement('canvas');
  const drawn = document.createElement('canvas');
  drawn.width = 1024; drawn.height = 1024;
  let picture: Picture | null = null;
  let maskTex: WebGLTexture | null = null;
  let maskOn = false;
  let maskKey = '';
  let maskDirty = true;
  const buildMask = () => {
    if (!a || !s) return;
    maskDirty = false;
    maskOn = drawMask(maskCanvas, a.w, a.h, s.mask, picture, drawn);
    if (!maskOn) return;
    if (!maskTex) maskTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, maskTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, maskCanvas);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  };
  const keyOf = (m: MaskSettings) => JSON.stringify(m);
  const bindMask = (prog: WebGLProgram) => {
    gl.uniform1f(U(prog, 'uMaskOn'), maskOn ? 1 : 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, maskOn ? maskTex : null);
    gl.uniform1i(U(prog, 'uMask'), 1);
    gl.activeTexture(gl.TEXTURE0);
  };
  /** paint into the hand-drawn area, in stage uv */
  let lastArea: { x: number; y: number } | null = null;
  const paintArea = (p: { x: number; y: number }) => {
    const c = drawn.getContext('2d')!;
    const r = s?.brush ?? 18;
    const cw = canvas.clientWidth || 1, ch = canvas.clientHeight || 1;
    c.save();
    c.scale(drawn.width / cw, drawn.height / ch);
    c.globalCompositeOperation = tool === 'cut' ? 'destination-out' : 'source-over';
    c.strokeStyle = c.fillStyle = '#fff';
    c.lineCap = 'round';
    c.lineWidth = r * 2;
    const x = p.x * cw, y = (1 - p.y) * ch;
    c.beginPath();
    if (lastArea) { c.moveTo(lastArea.x * cw, (1 - lastArea.y) * ch); c.lineTo(x, y); c.stroke(); }
    else { c.arc(x, y, r, 0, TAU); c.fill(); }
    c.restore();
    lastArea = p;
    maskDirty = true;
  };
  let brush: { x: number; y: number } | null = null;
  let steps = 0;
  let raf = 0;
  let frames = 0, fpsAt = performance.now(), fps = 0;
  let pendingStep = false;

  const simSize = () => {
    const r = s?.res ?? 0.5;
    return [Math.max(32, Math.round(canvas.clientWidth * r)), Math.max(32, Math.round(canvas.clientHeight * r))];
  };

  const seed = () => {
    if (!a || !b || !s) return;
    gl.useProgram(P.seed);
    gl.uniform1f(U(P.seed, 'uSeed'), (s.seed % 100000) + 1);
    gl.uniform1i(U(P.seed, 'uKind'), SEED_IDS[s.seedKind]);
    gl.uniform1f(U(P.seed, 'uAspect'), a.w / a.h);
    const [u0, v0] = seedState(s.f, s.k, s.preset === 'map');
    gl.uniform2f(U(P.seed, 'uOn'), u0, v0);
    gl.uniform1f(U(P.seed, 'uDensity'), s.density);
    gl.uniform1f(U(P.seed, 'uScale'), s.seedScale);
    gl.bindFramebuffer(gl.FRAMEBUFFER, a.fb);
    gl.viewport(0, 0, a.w, a.h);
    ctx.quad();
    steps = 0;
  };

  /** (re)build sim targets at the current size, carrying the old pattern over */
  const resize = (force = false) => {
    const changed = fitCanvas(canvas, 2);
    const [w, h] = simSize();
    if (!force && a && a.w === w && a.h === h) return changed;
    const na = createTarget(ctx, w, h, 'linear');
    const nb = createTarget(ctx, w, h, 'linear');
    if (a) {
      gl.useProgram(P.copy);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, a.tex);
      gl.uniform1i(U(P.copy, 'uState'), 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, na.fb);
      gl.viewport(0, 0, w, h);
      ctx.quad();
      deleteTarget(gl, a);
      deleteTarget(gl, b);
      a = na; b = nb;
    } else {
      a = na; b = nb;
      seed();
    }
    return true;
  };

  const step = (n: number, dt: number) => {
    if (!a || !b || !s) return;
    const preset = PRESETS.find((p) => p.id === s!.preset);
    gl.useProgram(P.update);
    gl.uniform2f(U(P.update, 'uTexel'), 1 / a.w, 1 / a.h);
    // drift swings the feed slowly, so the pattern keeps changing regime
    const f = s.drift > 0 ? s.f * (1 + s.drift * Math.sin((steps / 10000) * s.driftRate * Math.PI * 2)) : s.f;
    gl.uniform1f(U(P.update, 'uF'), f);
    gl.uniform1f(U(P.update, 'uK'), s.k);
    gl.uniform1f(U(P.update, 'uDu'), s.du);
    gl.uniform1f(U(P.update, 'uDv'), s.du * s.ratio);
    gl.uniform1f(U(P.update, 'uDt'), dt);
    gl.uniform1f(U(P.update, 'uVary'), s.vary);
    gl.uniform1f(U(P.update, 'uMap'), preset?.id === 'map' ? 1 : 0);
    const ang = (s.varyAngle * Math.PI) / 180;
    gl.uniform2f(U(P.update, 'uDir'), Math.cos(ang), Math.sin(ang));
    // painting a new area also seeds it, so the pattern grows into it
    const br = brush && tool && tool !== 'cut' ? [brush.x, brush.y, (s.brush * (s.res ?? 0.5)) / (tool === 'area' ? 2 : 1), tool === 'erase' ? -1 : 1] : [0, 0, 0, 0];
    gl.uniform4f(U(P.update, 'uBrush'), br[0], br[1], br[2], br[3]);
    bindMask(P.update);
    gl.uniform1i(U(P.update, 'uState'), 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.viewport(0, 0, a.w, a.h);
    for (let i = 0; i < n; i++) {
      gl.bindTexture(gl.TEXTURE_2D, a.tex);
      gl.bindFramebuffer(gl.FRAMEBUFFER, b.fb);
      ctx.quad();
      [a, b] = [b, a];
    }
    if (dt > 0) steps += n;
  };

  const draw = (fb: WebGLFramebuffer | null, w: number, h: number) => {
    if (!a || !s) return;
    const time = performance.now() / 1000;
    const pal = fxPalette(getPalette(s.pal), s.fx, time);
    const [bg, ink] = s.invert ? [pal.ink, pal.bg] : [pal.bg, pal.ink];
    gl.useProgram(P.render);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, a.tex);
    gl.uniform1i(U(P.render, 'uState'), 0);
    gl.uniform2f(U(P.render, 'uTexel'), 1 / a.w, 1 / a.h);
    gl.uniform3fv(U(P.render, 'uBg'), hexToRgb(bg));
    gl.uniform3fv(U(P.render, 'uInkP'), hexToRgb(ink));
    const fxOn = s.fx.mode !== 'palette';
    gl.uniform1f(U(P.render, 'uFxOn'), fxOn ? 1 : 0);
    if (fxOn) gl.uniform3fv(U(P.render, 'uRamp'), rampStops(makeRamp(getPalette(s.pal), s.fx, time)));
    gl.uniform3fv(U(P.render, 'uAcc'), hexToRgb(pal.accent));
    gl.uniform1f(U(P.render, 'uLevel'), s.level);
    gl.uniform1f(U(P.render, 'uAccent'), s.accent);
    gl.uniform1i(U(P.render, 'uLook'), LOOK_IDS[s.look]);
    gl.uniform1f(U(P.render, 'uSoft'), s.soft);
    gl.uniform1f(U(P.render, 'uDepth'), s.depth);
    const la = (s.light * Math.PI) / 180;
    gl.uniform2f(U(P.render, 'uLight'), Math.cos(la), Math.sin(la));
    gl.uniform1f(U(P.render, 'uOutline'), s.mask.outline);
    bindMask(P.render);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.viewport(0, 0, w, h);
    ctx.quad();
  };

  const frame = () => {
    raf = requestAnimationFrame(frame);
    if (!s) return;
    if (resize()) maskDirty = true;
    if (maskDirty) buildMask();
    if (playing) step(s.speed, 1);
    else if (pendingStep) step(1, 1);
    else if (brush && tool && tool !== 'cut') step(1, 0);
    pendingStep = false;
    draw(null, canvas.width, canvas.height);
    frames++;
    const now = performance.now();
    if (now - fpsAt > 500) { fps = Math.round((frames * 1000) / (now - fpsAt)); frames = 0; fpsAt = now; opts.onTick?.(); }
  };

  // ---- painting ----
  const toUv = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width, y: 1 - (e.clientY - r.top) / r.height };
  };
  const down = (e: PointerEvent) => {
    if (!tool || e.button > 0) return;
    canvas.setPointerCapture(e.pointerId);
    brush = toUv(e);
    lastArea = null;
    if (!chem()) paintArea(brush);
  };
  const move = (e: PointerEvent) => {
    if (!brush) return;
    brush = toUv(e);
    if (!chem()) paintArea(brush);
  };
  const up = () => { brush = null; lastArea = null; };
  canvas.addEventListener('pointerdown', down);
  canvas.addEventListener('pointermove', move);
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);

  const lost = (e: Event) => { e.preventDefault(); cancelAnimationFrame(raf); };
  canvas.addEventListener('webglcontextlost', lost);
  raf = requestAnimationFrame(frame);

  return {
    set(next) {
      const prev = s;
      s = next;
      if (!a) { resize(true); return; }
      if (prev && prev.res !== next.res) { resize(true); maskDirty = true; }
      const k = keyOf(next.mask);
      if (k !== maskKey) {
        maskKey = k;
        maskDirty = true;
        // a new kind of area starts fresh, so seeds land inside it
        const pm = prev?.mask;
        if (pm && (pm.shape !== next.mask.shape || pm.invert !== next.mask.invert || pm.text !== next.mask.text)) seed();
      }
      if (prev && (prev.seed !== next.seed || prev.seedKind !== next.seedKind || prev.density !== next.density || prev.seedScale !== next.seedScale || (prev.preset !== next.preset && next.preset !== 'custom'))) seed();
    },
    reseed: seed,
    setPlaying(on) { playing = on; },
    stepOnce() { pendingStep = true; },
    setTool(m) { tool = m; canvas.style.cursor = m ? 'crosshair' : ''; },
    setMaskPicture(p) { if (p !== picture) { picture = p; maskDirty = true; if (p) seed(); } },
    clearDrawnMask() { drawn.getContext('2d')!.clearRect(0, 0, drawn.width, drawn.height); maskDirty = true; },
    canvas: () => canvas,
    renderAt(w, h) {
      return renderToCanvas(gl, w, h, (fb, W, H) => draw(fb, W, H));
    },
    field() {
      if (!a) return { data: new Float32Array(0), w: 0, h: 0 };
      const { w, h } = a;
      const tex = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      const fb = gl.createFramebuffer()!;
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      gl.useProgram(P.probe);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, a.tex);
      gl.uniform1i(U(P.probe, 'uState'), 0);
      gl.viewport(0, 0, w, h);
      ctx.quad();
      const px = new Uint8Array(w * h * 4);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.deleteFramebuffer(fb);
      gl.deleteTexture(tex);
      const data = new Float32Array(w * h);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const i = ((h - 1 - y) * w + x) * 4;
          data[y * w + x] = px[i] / 510;
        }
      }
      return { data, w, h };
    },
    stats: () => ({ steps, fps, w: a?.w ?? 0, h: a?.h ?? 0 }),
    destroy() {
      cancelAnimationFrame(raf);
      canvas.removeEventListener('webglcontextlost', lost);
      deleteTarget(gl, a); deleteTarget(gl, b);
      if (maskTex) gl.deleteTexture(maskTex);
      Object.values(P).forEach((p) => gl.deleteProgram(p));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      canvas.remove();
    },
  };
}
