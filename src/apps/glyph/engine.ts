// ---------------------------------------------------------------------------
// Glyph engine. World: 1000 units wide, as tall as the stage. The text mask
// and its signed distance field are rebuilt only when the type or the frame
// changes; each look turns the field into dots or pen paths, rebuilt per
// frame only while animating. The swarm runs a tiny spring simulation.
// ---------------------------------------------------------------------------
import { getPalette } from '../../shared/palettes';
import { fxPalette, makeRamp, rgbCss } from '../../shared/colour';
import { isolines, type Path, type Pt } from '../../shared/plot';
import { noise2, rng } from '../../shared/random';
import { FONT_STACKS, type Settings } from './state';

export interface Dot { x: number; y: number; r: number; a: number; accent: boolean }
interface Art { paths: Path[]; dots: Dot[] }

export interface GlyphEngine {
  set(s: Settings): void;
  /** swarm: blow the particles apart */
  scatter(): void;
  canvas(): HTMLCanvasElement;
  art(): Art & { w: number; h: number; shape: Settings['shape'] };
  renderAt(w: number, h: number, transparent: boolean): HTMLCanvasElement;
  info(): { elements: number; w: number; h: number };
  destroy(): void;
}

const WW = 1000;
const MW = 500; // mask grid width: 2 world units per cell
const INF = 1e20;

// ---------- distance transform (Felzenszwalb & Huttenlocher) ----------
function edt1d(f: Float64Array, n: number, d: Float64Array, v: Int32Array, z: Float64Array) {
  let k = 0;
  v[0] = 0; z[0] = -INF; z[1] = INF;
  for (let q = 1; q < n; q++) {
    let s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    while (s <= z[k]) { k--; s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]); }
    k++; v[k] = q; z[k] = s; z[k + 1] = INF;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    d[q] = (q - v[k]) * (q - v[k]) + f[v[k]];
  }
}
/** distance from every cell to the nearest cell where feature[i] is true */
function edt(feature: (i: number) => boolean, w: number, h: number): Float32Array {
  const g = new Float64Array(w * h);
  for (let i = 0; i < w * h; i++) g[i] = feature(i) ? 0 : INF;
  const n = Math.max(w, h);
  const f = new Float64Array(n), d = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1);
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) f[y] = g[y * w + x];
    edt1d(f, h, d, v, z);
    for (let y = 0; y < h; y++) g[y * w + x] = d[y];
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) f[x] = g[y * w + x];
    edt1d(f, w, d, v, z);
    for (let x = 0; x < w; x++) g[y * w + x] = d[x];
  }
  const out = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) out[i] = Math.sqrt(g[i]);
  return out;
}

const hash = (i: number, seed: number) => ((Math.sin(i * 12.9898 + seed * 0.0137) * 43758.5453) % 1 + 1) % 1;

export function createEngine(host: HTMLElement): GlyphEngine {
  const canvas = document.createElement('canvas');
  host.appendChild(canvas);
  const ctx = canvas.getContext('2d')!;
  let s: Settings | null = null;
  let WH = 600, MH = 300;
  let cov = new Float32Array(0);
  let sdf = new Float32Array(0); // world units, negative inside the letters
  let edges: Path[] = [];
  let maskKey = '', artKey = '';
  let art: Art = { paths: [], dots: [] };
  let raf = 0, dirty = true;
  // swarm
  let px = new Float32Array(0), py = new Float32Array(0), vx = new Float32Array(0), vy = new Float32Array(0);
  let tx = new Float32Array(0), ty = new Float32Array(0);
  let mouse: Pt | null = null;
  /** seconds, for palette spin */
  let fxTime = 0;
  let t0 = performance.now();

  const size = () => {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(canvas.clientWidth * dpr), h = Math.round(canvas.clientHeight * dpr);
    if (w !== canvas.width || h !== canvas.height) { canvas.width = w; canvas.height = h; dirty = true; }
    return dpr;
  };

  function buildMask() {
    if (!s) return;
    const ar = canvas.clientWidth && canvas.clientHeight ? canvas.clientHeight / canvas.clientWidth : 0.6;
    WH = WW * ar;
    MH = Math.max(8, Math.round(MW * ar));
    const c = document.createElement('canvas');
    c.width = MW; c.height = MH;
    const g = c.getContext('2d', { willReadFrequently: true })!;
    const lines = (s.text || ' ').split('\n').slice(0, 4);
    const font = (px: number) => `${s!.italic ? 'italic ' : ''}${s!.weight} ${px}px ${FONT_STACKS[s!.font].stack}`;
    const gx = g as CanvasRenderingContext2D & { letterSpacing?: string; fontStretch?: string };
    if (s.font === 'condensed' && 'fontStretch' in gx) gx.fontStretch = 'condensed';
    const set = (px: number) => { g.font = font(px); if ('letterSpacing' in gx) gx.letterSpacing = `${s!.tracking * px}px`; };
    set(100);
    const widest = Math.max(...lines.map((l) => g.measureText(l).width), 1);
    const blockH = 100 * (1 + (lines.length - 1) * s.leading);
    const k = Math.min((MW * 0.88) / widest, (MH * 0.74) / blockH) * s.scale;
    const px = 100 * k;
    set(px);
    g.fillStyle = '#000';
    g.textAlign = s.align;
    g.textBaseline = 'middle';
    const top = MH / 2 - (px * s.leading * (lines.length - 1)) / 2;
    const ax = s.align === 'left' ? (MW - widest * k) / 2 : s.align === 'right' ? (MW + widest * k) / 2 : MW / 2;
    lines.forEach((l, i) => g.fillText(l, ax, top + i * px * s!.leading + px * 0.04));
    const data = g.getImageData(0, 0, MW, MH).data;
    cov = new Float32Array(MW * MH);
    for (let i = 0; i < cov.length; i++) cov[i] = data[i * 4 + 3] / 255;
    const outside = edt((i) => cov[i] >= 0.5, MW, MH);
    const inside = edt((i) => cov[i] < 0.5, MW, MH);
    sdf = new Float32Array(MW * MH);
    const cell = WW / MW;
    for (let i = 0; i < sdf.length; i++) sdf[i] = (outside[i] - inside[i]) * cell;
    const cw = WW / MW, ch = WH / MH;
    edges = isolines(sdf, MW, MH, 0).map((p) => p.map(([x, y]) => [(x + 0.5) * cw, (y + 0.5) * ch] as Pt));
    artKey = '';
  }

  const fieldAt = (arr: Float32Array, x: number, y: number) => {
    const fx = Math.min(MW - 1.001, Math.max(0, (x / WW) * MW - 0.5)), fy = Math.min(MH - 1.001, Math.max(0, (y / WH) * MH - 0.5));
    const ix = Math.floor(fx), iy = Math.floor(fy), ax = fx - ix, ay = fy - iy;
    const i = iy * MW + ix;
    const a = arr[i], b = arr[i + 1], c = arr[i + MW], d = arr[i + MW + 1];
    return a + (b - a) * ax + (c - a) * ay + (a - b - c + d) * ax * ay;
  };
  const sd = (x: number, y: number) => (s!.invert ? -1 : 1) * fieldAt(sdf, x, y);
  const coverage = (x: number, y: number) => {
    const c = fieldAt(cov, x, y);
    return s!.invert ? 1 - c : c;
  };

  // ---------- the looks ----------
  function dots(t: number): Art {
    const st = s!;
    const sp = st.spacing;
    const a = (st.angle * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a);
    const R = Math.hypot(WW, WH) / 2 + sp;
    const out: Dot[] = [];
    let i = 0;
    for (let v = -R; v <= R; v += sp) {
      for (let u = -R; u <= R; u += sp, i++) {
        const x = WW / 2 + u * ca - v * sa, y = WH / 2 + u * sa + v * ca;
        if (x < -sp || x > WW + sp || y < -sp || y > WH + sp) continue;
        // soft coverage from the distance field: full inside, fading over one cell outside
        const d = sd(x, y);
        let c = Math.min(1, Math.max(0, 0.5 - d / sp));
        if (st.animate) c *= 1 - st.pulse + st.pulse * Math.sin(t * 2 * st.speed - (x + y) * 0.012);
        if (c < 0.03) continue;
        const jx = st.jitter ? (hash(i, st.seed + 17) - 0.5) * sp * st.jitter : 0, jy = st.jitter ? (hash(i, st.seed + 29) - 0.5) * sp * st.jitter : 0;
        out.push({ x: x + jx, y: y + jy, r: c * sp * 0.5 * st.size, a, accent: hash(i, st.seed) < st.accent });
      }
    }
    return { paths: [], dots: out };
  }

  function hatchFamily(angle: number, spacing: number, test: (x: number, y: number) => boolean, t: number, wob: number): Path[] {
    const a = (angle * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a);
    const R = Math.hypot(WW, WH) / 2 + spacing;
    const step = 2;
    const out: Path[] = [];
    const shift = s!.animate ? (t * s!.speed * 12) % spacing : 0;
    for (let v = -R + shift; v <= R; v += spacing) {
      let cur: Pt[] | null = null;
      for (let u = -R; u <= R; u += step) {
        const w = wob ? Math.sin(u * 0.05 + v * 0.3 + t * s!.speed * 2) * wob * spacing * 0.5 : 0;
        const x = WW / 2 + u * ca - (v + w) * sa, y = WH / 2 + u * sa + (v + w) * ca;
        const inside = x >= 0 && x <= WW && y >= 0 && y <= WH && test(x, y);
        if (inside) { if (!cur) cur = []; cur.push([x, y]); }
        else if (cur) { if (cur.length > 1) out.push(cur); cur = null; }
      }
      if (cur && cur.length > 1) out.push(cur);
    }
    return out;
  }

  function hatch(t: number): Art {
    const st = s!;
    const paths = hatchFamily(st.angle, st.spacing, (x, y) => sd(x, y) < 0, t, st.amp);
    if (st.cross) {
      // the second family only in the thick of the strokes
      const deep = -st.spacing * 0.9;
      paths.push(...hatchFamily(st.angle + 90, st.spacing, (x, y) => sd(x, y) < deep, t, st.amp));
    }
    return { paths, dots: [] };
  }

  function rings(t: number): Art {
    const st = s!;
    const sp = st.spacing;
    const reach = st.amp * 260;
    const phase = st.animate ? (t * st.speed * 14) % sp : 0;
    // contour the distance field directly on the mask grid
    // while animating, contour a half-resolution copy: four times fewer cells per ring
    const half = st.animate && st.speed > 0;
    const FW = half ? MW >> 1 : MW, FH = half ? MH >> 1 : MH;
    let field: Float32Array;
    if (half) {
      field = new Float32Array(FW * FH);
      for (let y = 0; y < FH; y++) for (let x = 0; x < FW; x++) field[y * FW + x] = sdf[(y * 2) * MW + x * 2];
    } else field = sdf;
    if (s!.invert) field = field.map((v) => -v);
    let minD = 0;
    for (const v of field) if (v < minD) minD = v;
    const cellW = WW / FW, cellH = WH / FH;
    const out: Path[] = [];
    for (let lv = minD + sp * 0.5 - phase; lv <= reach; lv += sp) {
      if (lv > -0.5 && lv < 0.5) continue;
      for (const p of isolines(field, FW, FH, lv)) out.push(p.map(([x, y]) => [(x + 0.5) * cellW, (y + 0.5) * cellH] as Pt));
    }
    for (const p of isolines(field, FW, FH, 0)) out.push(p.map(([x, y]) => [(x + 0.5) * cellW, (y + 0.5) * cellH] as Pt));
    return { paths: out, dots: [] };
  }

  function flow(t: number): Art {
    const st = s!;
    const sep = st.spacing;
    const range = 40 + st.amp * 300;
    const swirl = st.amp * 1.2;
    const nz = noise2(st.seed + 5);
    const cs = sep * 0.6;
    const gw = Math.ceil(WW / cs) + 1, gh = Math.ceil(WH / cs) + 1;
    const occ = new Int32Array(gw * gh).fill(-1);
    const r = rng(st.seed);
    const out: Path[] = [];
    const e = 1.5;
    const dir = (x: number, y: number): Pt => {
      const gx = sd(x + e, y) - sd(x - e, y), gy = sd(x, y + e) - sd(x, y - e);
      const l = Math.hypot(gx, gy) || 1;
      // along the edge (perpendicular to the gradient), turned a little by noise
      const ang = Math.atan2(gy / l, gx / l) + Math.PI / 2 + swirl * nz(x * 0.004 + t * 0.05 * st.speed, y * 0.004);
      return [Math.cos(ang), Math.sin(ang)];
    };
    const seeds: Pt[] = [];
    for (let y = sep / 2; y < WH; y += sep) for (let x = sep / 2; x < WW; x += sep) seeds.push([x + (r() - 0.5) * sep, y + (r() - 0.5) * sep]);
    for (let i = seeds.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [seeds[i], seeds[j]] = [seeds[j], seeds[i]]; }
    let id = 0;
    for (const [sx, sy] of seeds) {
      if (Math.abs(sd(sx, sy)) > range) continue;
      const c0 = Math.floor(sy / cs) * gw + Math.floor(sx / cs);
      if (occ[c0] >= 0) continue;
      const line: Pt[] = [[sx, sy]];
      for (const sign of [1, -1]) {
        let x = sx, y = sy;
        const part: Pt[] = [];
        for (let k = 0; k < 400; k++) {
          const [dx, dy] = dir(x, y);
          x += dx * 3 * sign; y += dy * 3 * sign;
          if (x < 0 || x > WW || y < 0 || y > WH || Math.abs(sd(x, y)) > range) break;
          const c = Math.floor(y / cs) * gw + Math.floor(x / cs);
          if (occ[c] >= 0 && occ[c] !== id) break;
          part.push([x, y]);
        }
        if (sign === 1) line.push(...part); else line.unshift(...part.reverse());
      }
      if (line.length < 4) continue;
      for (const [x, y] of line) { const c = Math.floor(y / cs) * gw + Math.floor(x / cs); if (occ[c] < 0) occ[c] = id; }
      out.push(line);
      id++;
    }
    return { paths: out, dots: [] };
  }

  function slice(t: number): Art {
    const st = s!;
    const sp = st.spacing;
    const amp = st.amp * 160;
    const ph = st.animate ? t * st.speed * 3 : 0;
    const out: Path[] = [];
    let row = 0;
    for (let y = sp / 2; y < WH; y += sp, row++) {
      const shift = amp * Math.sin(y * 0.018 + ph) * Math.sin(y * 0.0045 - ph * 0.37);
      let cur: Pt[] | null = null;
      for (let x = 0; x <= WW; x += 2) {
        const inside = sd(x - shift, y) < 0;
        if (inside) { if (!cur) cur = []; cur.push([x, y]); }
        else if (cur) { if (cur.length > 1) out.push(cur); cur = null; }
      }
      if (cur && cur.length > 1) out.push(cur);
    }
    return { paths: out, dots: [] };
  }

  // ---------- swarm ----------
  function targets() {
    const st = s!;
    const r = rng(st.seed);
    const n = st.count;
    const nx = new Float32Array(n), ny = new Float32Array(n);
    let k = 0, guard = 0;
    while (k < n && guard++ < n * 200) {
      const x = r() * WW, y = r() * WH;
      if (sd(x, y) < 0) { nx[k] = x; ny[k] = y; k++; }
    }
    for (; k < n; k++) { nx[k] = r() * WW; ny[k] = r() * WH; }
    // keep current positions where possible so one word morphs into the next
    const old = px.length;
    const qx = new Float32Array(n), qy = new Float32Array(n), ux = new Float32Array(n), uy = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      if (i < old) { qx[i] = px[i]; qy[i] = py[i]; ux[i] = vx[i]; uy[i] = vy[i]; }
      else { qx[i] = r() * WW; qy[i] = r() * WH; }
    }
    px = qx; py = qy; vx = ux; vy = uy; tx = nx; ty = ny;
  }
  function stepSwarm() {
    const n = px.length;
    for (let i = 0; i < n; i++) {
      const k = 0.012 * (s?.spring ?? 1), push = s?.push ?? 1;
      let ax = (tx[i] - px[i]) * k, ay = (ty[i] - py[i]) * k;
      if (mouse && push > 0) {
        const R = 80 + 40 * push;
        const dx = px[i] - mouse[0], dy = py[i] - mouse[1];
        const d2 = dx * dx + dy * dy;
        if (d2 < R * R) { const d = Math.sqrt(d2) || 1; const f = (1 - d / R) * 3.2 * push; ax += (dx / d) * f; ay += (dy / d) * f; }
      }
      vx[i] = (vx[i] + ax) * 0.88; vy[i] = (vy[i] + ay) * 0.88;
      px[i] += vx[i]; py[i] += vy[i];
    }
  }
  function swarmArt(): Art {
    const st = s!;
    const out: Dot[] = [];
    const rr = st.spacing * st.size * 0.5;
    for (let i = 0; i < px.length; i++) out.push({ x: px[i], y: py[i], r: rr, a: 0, accent: hash(i, st.seed) < st.accent });
    return { paths: [], dots: out };
  }

  function build(t: number): Art {
    const a = look(t);
    if (s!.outline && s!.mode !== 'swarm') a.paths.push(...edges);
    return a;
  }
  function look(t: number): Art {
    switch (s!.mode) {
      case 'dots': return dots(t);
      case 'hatch': return hatch(t);
      case 'rings': return rings(t);
      case 'flow': return flow(t);
      case 'slice': return slice(t);
      case 'swarm': return swarmArt();
    }
  }

  function drawDot(c: CanvasRenderingContext2D, d: Dot, line: number) {
    switch (s!.shape) {
      case 'circle': c.moveTo(d.x + d.r, d.y); c.arc(d.x, d.y, d.r, 0, Math.PI * 2); break;
      case 'square': c.rect(d.x - d.r, d.y - d.r, d.r * 2, d.r * 2); break;
      case 'dash': {
        const dx = Math.cos(d.a) * d.r * 1.4, dy = Math.sin(d.a) * d.r * 1.4;
        c.moveTo(d.x - dx, d.y - dy); c.lineTo(d.x + dx, d.y + dy); break;
      }
      case 'cross': {
        const k = d.r * 1.1;
        c.moveTo(d.x - k, d.y); c.lineTo(d.x + k, d.y); c.moveTo(d.x, d.y - k); c.lineTo(d.x, d.y + k);
        void line; break;
      }
    }
  }

  function paint(c: CanvasRenderingContext2D, w: number, h: number, transparent: boolean) {
    if (!s) return;
    const pal = fxPalette(getPalette(s.pal), s.fx, fxTime);
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, w, h);
    if (!transparent) { c.fillStyle = pal.bg; c.fillRect(0, 0, w, h); }
    const k = Math.min(w / WW, h / WH);
    c.setTransform(k, 0, 0, k, (w - WW * k) / 2, (h - WH * k) / 2);
    c.lineCap = 'round';
    c.lineJoin = 'round';
    const strokeShapes = s.mode !== 'swarm' && (s.shape === 'dash' || s.shape === 'cross');
    // colour groups: ink and accent, or (ramp, spectrum) buckets along the frame
    const ramp = s.fx.mode === 'palette' ? null : makeRamp(getPalette(s.pal), s.fx, fxTime);
    const B = ramp ? 32 : 2;
    const colours = ramp ? Array.from({ length: B }, (_, b) => rgbCss(ramp((b + 0.5) / B))) : [pal.ink, pal.accent];
    const place = (x: number, y: number) => Math.min(B - 1, Math.max(0, Math.floor((x / WW * 0.75 + y / WH * 0.25) * B)));
    if (art.dots.length) {
      const groups: Dot[][] = Array.from({ length: B }, () => []);
      for (const d of art.dots) groups[ramp ? place(d.x, d.y) : d.accent ? 1 : 0].push(d);
      groups.forEach((g, b) => {
        if (!g.length) return;
        c.beginPath();
        for (const d of g) drawDot(c, d, s!.line);
        if (strokeShapes) { c.strokeStyle = colours[b]; c.lineWidth = Math.max(0.6, s!.line); c.stroke(); }
        else { c.fillStyle = colours[b]; c.fill(); }
      });
    }
    if (art.paths.length) {
      c.lineWidth = s.line;
      const groups: Path[][] = Array.from({ length: B }, () => []);
      art.paths.forEach((p, i) => {
        if (ramp) { const m = p[p.length >> 1]; groups[place(m[0], m[1])].push(p); }
        else groups[hash(i, s!.seed) < s!.accent ? 1 : 0].push(p);
      });
      groups.forEach((g, b) => {
        if (!g.length) return;
        c.strokeStyle = colours[b];
        c.beginPath();
        for (const p of g) { c.moveTo(p[0][0], p[0][1]); for (let q = 1; q < p.length; q++) c.lineTo(p[q][0], p[q][1]); }
        c.stroke();
      });
    }
    c.setTransform(1, 0, 0, 1, 0, 0);
  }

  const toWorld = (e: PointerEvent): Pt => {
    const b = canvas.getBoundingClientRect();
    const k = Math.min(b.width / WW, b.height / WH);
    return [(e.clientX - b.left - (b.width - WW * k) / 2) / k, (e.clientY - b.top - (b.height - WH * k) / 2) / k];
  };
  const onMove = (e: PointerEvent) => { mouse = toWorld(e); };
  const onLeave = () => { mouse = null; };
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerleave', onLeave);
  canvas.addEventListener('pointerdown', onMove);

  let lastW = 0, lastH = 0;
  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    size();
    if (!s) return;
    if (canvas.clientWidth !== lastW || canvas.clientHeight !== lastH) {
      lastW = canvas.clientWidth; lastH = canvas.clientHeight;
      maskKey = '';
      apply();
    }
    const t = (now - t0) / 1000;
    if (s.mode === 'swarm') { stepSwarm(); art = swarmArt(); dirty = true; }
    else if (s.animate && s.speed > 0) { art = build(t); dirty = true; }
    if (s.fx.spin) { fxTime = t; dirty = true; }
    if (!dirty) return;
    dirty = false;
    paint(ctx, canvas.width, canvas.height, false);
  };

  function apply() {
    if (!s) return;
    const mk = JSON.stringify([s.text, s.font, s.weight, s.italic, s.tracking, s.leading, s.scale, s.align, lastW, lastH]);
    if (mk !== maskKey) { maskKey = mk; buildMask(); if (s.mode === 'swarm' || px.length) targets(); }
    const ak = JSON.stringify(s) + maskKey;
    if (ak !== artKey) {
      artKey = ak;
      if (s.mode === 'swarm' && px.length !== s.count) targets();
      art = build((performance.now() - t0) / 1000);
    }
    dirty = true;
  }

  raf = requestAnimationFrame(frame);

  return {
    set(next) {
      const wasSwarm = s?.mode === 'swarm';
      s = next;
      if (next.mode === 'swarm' && (!wasSwarm || !px.length)) { if (sdf.length) targets(); }
      apply();
    },
    scatter() {
      const r = rng(Math.floor(Math.random() * 1e9));
      for (let i = 0; i < px.length; i++) { const a = r() * Math.PI * 2, v = 8 + r() * 26; vx[i] = Math.cos(a) * v; vy[i] = Math.sin(a) * v; }
    },
    canvas: () => canvas,
    art: () => ({ ...(s?.mode === 'swarm' ? { paths: [], dots: Array.from({ length: tx.length }, (_, i) => ({ x: tx[i], y: ty[i], r: s!.spacing * s!.size * 0.5, a: 0, accent: hash(i, s!.seed) < s!.accent })) } : art), w: WW, h: WH, shape: s?.shape ?? 'circle' }),
    renderAt(w, h, transparent) {
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      paint(c.getContext('2d')!, w, h, transparent);
      return c;
    },
    info: () => ({ elements: art.dots.length + art.paths.length, w: WW, h: WH }),
    destroy() {
      cancelAnimationFrame(raf);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerleave', onLeave);
      canvas.removeEventListener('pointerdown', onMove);
      canvas.remove();
    },
  };
}
