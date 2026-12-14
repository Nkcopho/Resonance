// ---------------------------------------------------------------------------
// PENROSE L-SYSTEMS
// Faithful ports of the two classic Processing examples by Geraldine Sarmiento
// (based on Patrick Dwyer's L-System class):
//   · Penrose Tile      — axiom [X]++[X]++[X]++[X]++[X], rules W/X/Y/Z, 36°
//   · Penrose Snowflake — axiom F3-F3-F3-F3-F, rule F -> F3-F3-F45-F++F3-F, 18°
//
// The turtle re-walks the rewritten production a little further every frame,
// so the figure is inked progressively like a pen plotter. The most recent
// strokes glow in the accent color (the hot pen tip) and cool to ink. Every
// segment is mirrored into the vector recorder, so SVG export captures the
// canonical (unrotated) lattice for vpype / AxiDraw.
//
// Subtleties kept from the originals:
//   · Tile DROPS every F during a rewrite (edge rewriting: last generation's
//     edges become the next generation's nodes); Snowflake expands F -> ruleF
//     and keeps everything else.
//   · Digits before an operator repeat it — Tile SETS the count (`4-` turns
//     4 times), Snowflake ADDS to it (`45-` turns 1+4+5=10 times).
//   · The tile grows from the canvas center, the snowflake from the corner —
//     exactly like translate(width/2, height/2) vs translate(width, height).
// ---------------------------------------------------------------------------
import type { Env, ModeDef } from '../types';
import { vec } from '../vector';
import { withAlpha } from '../palette';

const DEG = Math.PI / 180;

interface SysDef {
  axiom: string;
  /** rule replacement for a symbol; null = keep the char, '' = drop it */
  expand(c: string): string | null;
  theta: number;
  /** start length as a fraction of the smaller canvas edge */
  lenRatio: number;
  /** start length multiplier per generation */
  shrink: number;
  maxGen: number;
  /** tile: digit sets the repeat count · snowflake: digit adds to it */
  digitSets: boolean;
  /** quantum for the seeded initial rotation */
  symStep: number;
}

const TILE: SysDef = {
  axiom: '[X]++[X]++[X]++[X]++[X]',
  expand(c) {
    switch (c) {
      case 'W': return 'YF++ZF4-XF[-YF4-WF]++';
      case 'X': return '+YF--ZF[3-WF--XF]+';
      case 'Y': return '-WF++XF[+++YF++ZF]-';
      case 'Z': return '--YF++++WF[+ZF++++XF]--XF';
      case 'F': return ''; // edge rewriting: consumed each generation
      default: return null;
    }
  },
  theta: 36 * DEG,
  lenRatio: 0.82,
  shrink: 0.5,
  maxGen: 6,
  digitSets: true,
  symStep: 36 * DEG,
};

const SNOWFLAKE: SysDef = {
  axiom: 'F3-F3-F3-F3-F',
  expand(c) {
    return c === 'F' ? 'F3-F3-F45-F++F3-F' : null;
  },
  theta: 18 * DEG,
  lenRatio: 0.8,
  shrink: 0.4,
  maxGen: 5,
  digitSets: false,
  symStep: 18 * DEG,
};

// ---- state -----------------------------------------------------------------
const STRIDE = 4; // x1, y1, x2, y2 (baked into canvas space, bbox-centered)
let sys: SysDef = TILE;
let prod = '';
let segs = new Float32Array(0);
let fChar = new Float32Array(0); // char index at which each segment is inked
let fCount = 0;
let reveal = 0; // chars of the production walked so far
let heat = 1; // 1 = pen tip hot, fades once the figure is complete
let holdT = 0; // pause between replays
let rot = 0;
let salt = 0;
let geoKey = '';

// ---- stroke cache -----------------------------------------------------------
// Revealed segments are appended into an offscreen bitmap (unrotated, canvas
// space). Every frame the main canvas just blits that bitmap with the current
// rotation — one raster op regardless of generation depth — and the small
// glow-tip overlay is stroked on top. The cache is invalidated by geometry,
// palette or style changes, and cleared whenever the reveal restarts.
let cache: HTMLCanvasElement | null = null;
let cctx: CanvasRenderingContext2D | null = null;
let cachedCutoff = 0;
let cacheKey = '';

/** deterministic per-vertex hash for the hand-inked wobble */
function jitter(qx: number, qy: number, s: number): number {
  let h = (Math.imul(qx, 374761393) ^ Math.imul(qy, 668265263) ^ s) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return ((h >>> 0) / 4294967295) * 2 - 1;
}

function rebuild(env: Env) {
  const p = env.params;
  sys = p.snowflake ? SNOWFLAKE : TILE;
  const gens = Math.min(p.generations as number, sys.maxGen);

  // expand the production (matches simulate()/iterate() in the originals)
  let s = sys.axiom;
  for (let g = 0; g < gens; g++) {
    let out = '';
    for (let i = 0; i < s.length; i++) {
      const rep = sys.expand(s[i]);
      out += rep !== null ? rep : s[i];
    }
    s = out;
  }
  prod = s;

  const L =
    env.minDim * sys.lenRatio * (p.zoom as number) * Math.pow(sys.shrink, gens);
  const wob = p.wobble as number;
  const G = 2; // quantization grid so shared vertices wobble together

  segs = new Float32Array((s.length + 16) * STRIDE);
  fChar = new Float32Array(s.length + 16);
  fCount = 0;
  let x = 0;
  let y = 0;
  let a = 0;
  let repeats = 1;
  const stX: number[] = [];
  const stY: number[] = [];
  const stA: number[] = [];

  // pass 1: walk in raw turtle-local coordinates
  const put = (x1: number, y1: number, x2: number, y2: number, ci: number) => {
    const k = fCount * STRIDE;
    segs[k] = x1;
    segs[k + 1] = y1;
    segs[k + 2] = x2;
    segs[k + 3] = y2;
    fChar[fCount] = ci;
    fCount++;
  };

  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c === 70) {
      // F: draw + move, `repeats` times
      const dx = Math.sin(a) * L;
      const dy = -Math.cos(a) * L;
      for (let r = 0; r < repeats; r++) put(x + r * dx, y + r * dy, x + (r + 1) * dx, y + (r + 1) * dy, i);
      x += dx * repeats;
      y += dy * repeats;
      repeats = 1;
    } else if (c === 43) {
      a += sys.theta * repeats; // '+'
      repeats = 1;
    } else if (c === 45) {
      a -= sys.theta * repeats; // '-'
      repeats = 1;
    } else if (c === 91) {
      stX.push(x); stY.push(y); stA.push(a); // '['
    } else if (c === 93) {
      x = stX.pop() as number;
      y = stY.pop() as number;
      a = stA.pop() as number; // ']'
    } else if (c >= 48 && c <= 57) {
      const d = c - 48;
      repeats = sys.digitSets ? d : repeats + d;
    }
  }

  // pass 2: center the figure on the canvas and add the hand-inked wobble.
  // Centering (instead of anchoring the turtle's start point / canvas corner)
  // keeps the figure on-canvas while `spin` and the cursor steer its rotation.
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (let i = 0; i < fCount; i++) {
    const k = i * STRIDE;
    if (segs[k] < minX) minX = segs[k];
    if (segs[k] > maxX) maxX = segs[k];
    if (segs[k + 1] < minY) minY = segs[k + 1];
    if (segs[k + 1] > maxY) maxY = segs[k + 1];
    if (segs[k + 2] < minX) minX = segs[k + 2];
    if (segs[k + 2] > maxX) maxX = segs[k + 2];
    if (segs[k + 3] < minY) minY = segs[k + 3];
    if (segs[k + 3] > maxY) maxY = segs[k + 3];
  }
  const ox = env.w / 2 - (minX + maxX) / 2;
  const oy = env.h / 2 - (minY + maxY) / 2;
  for (let i = 0; i < fCount; i++) {
    const k = i * STRIDE;
    for (let e = 0; e < 2; e++) {
      const fx = segs[k + e * 2] + ox;
      const fy = segs[k + e * 2 + 1] + oy;
      const gx = Math.round(fx / G);
      const gy = Math.round(fy / G);
      segs[k + e * 2] = fx + wob * jitter(gx, gy, salt);
      segs[k + e * 2 + 1] = fy + wob * jitter(gx, gy, salt ^ 0x9e37);
    }
  }

  reveal = 0;
  holdT = 0;
  heat = 1;
  cache = null;
  cctx = null;
  cachedCutoff = 0;
}

/** segments [0, n) have fChar < rv — binary search over the ascending array */
function cutoffFor(rv: number): number {
  let lo = 0;
  let hi = fCount;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (fChar[mid] < rv) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export const penrose: ModeDef = {
  id: 'penrose',
  name: 'Penrose',
  blurb:
    'Aperiodic Penrose L-system — a turtle inks the five-fold quasicrystal stroke by stroke, tip glowing. Click to redraw.',
  interaction: 'mouse',
  schema: [
    { key: 'generations', label: 'Generations', type: 'slider', min: 1, max: 6, step: 1, default: 4, randMin: 3, randMax: 6, hint: 'rewrites · snowflake caps at 5' },
    { key: 'zoom', label: 'Zoom', type: 'slider', min: 0.35, max: 2.2, step: 0.05, default: 1, randMin: 0.65, randMax: 1.5 },
    { key: 'drawSpeed', label: 'Draw speed', type: 'slider', min: 0, max: 0.6, step: 0.01, default: 0.14, randMin: 0.06, randMax: 0.3, hint: 'figure per second · 0 = instant' },
    { key: 'spin', label: 'Spin', type: 'slider', min: -40, max: 40, step: 1, default: 4, randMin: -15, randMax: 15, hint: 'deg/s · cursor steers it' },
    { key: 'wobble', label: 'Wobble', type: 'slider', min: 0, max: 3, step: 0.1, default: 0.6, randMin: 0, randMax: 2, hint: 'hand-inked jitter, px' },
    { key: 'strokeWeight', label: 'Stroke', type: 'slider', min: 0.4, max: 3, step: 0.1, default: 1.1, randMin: 0.7, randMax: 2 },
    { key: 'accentEvery', label: 'Accent every', type: 'slider', min: 2, max: 40, step: 1, default: 13, randMin: 5, randMax: 30, hint: 'every Nth stroke' },
    { key: 'glowTip', label: 'Pen-tip glow', type: 'toggle', default: true },
    { key: 'loop', label: 'Replay', type: 'toggle', default: true, hint: 'redraw itself when done' },
    { key: 'snowflake', label: 'Snowflake rules', type: 'toggle', default: false, hint: '18° snowflake instead of the 36° tile' },
  ],

  setup(env: Env) {
    salt = Math.floor(env.s.random() * 2147483647);
    sys = env.params.snowflake ? SNOWFLAKE : TILE;
    rot = sys.symStep * Math.floor(env.s.random() * 10);
    prod = '';
    fCount = 0;
    reveal = 0;
    geoKey = '';
    // first step() rebuilds against the fresh geoKey
  },

  renderStyle() {
    return 'redraw';
  },

  step(env: Env) {
    const p = env.params;
    const key = `${p.generations}|${p.zoom}|${p.wobble}|${p.snowflake ? 1 : 0}|${env.w}x${env.h}|${salt}`;
    if (key !== geoKey) {
      const prevSys = sys;
      geoKey = key;
      rebuild(env);
      if (prevSys !== sys) {
        // variant switch: re-roll the base rotation with the new quantum
        rot = sys.symStep * Math.floor(env.s.random() * 10);
      }
    }

    const len = prod.length;
    const speed = p.drawSpeed as number;
    if (speed <= 0) reveal = len;
    else if (reveal < len) reveal = Math.min(len, reveal + len * speed * Math.min(env.dt, 0.1));

    const done = reveal >= len;
    if (done) {
      if (env.mouse.down) {
        // click: skip the pause and ink it again
        reveal = 0;
        heat = 1;
        holdT = 0;
      } else {
        heat = Math.max(0, heat - env.dt / 0.9);
        if (p.loop) {
          holdT += env.dt;
          if (holdT >= 1.1) {
            reveal = 0;
            heat = 1;
            holdT = 0;
          }
        }
      }
    } else {
      heat = 1;
      holdT = 0;
    }

    // cursor steers the lattice around the canvas center
    const px = env.w / 2;
    const py = env.h / 2;
    if (env.mouse.inside) {
      let target = Math.atan2(env.mouse.y - py, env.mouse.x - px);
      if (env.mouseMode === 'repel') target += Math.PI;
      const d = Math.atan2(Math.sin(target - rot), Math.cos(target - rot));
      rot += d * Math.min(1, env.dt * (1.4 + env.mouseStrength * 0.8));
    } else {
      rot += (p.spin as number) * DEG * Math.min(env.dt, 0.1);
    }
  },

  redraw(env: Env) {
    if (fCount === 0 || reveal <= 0) return;
    const { s, params: p, palette } = env;
    const cutoff = cutoffFor(reveal);
    if (cutoff === 0) return;

    const ctx = s.drawingContext as CanvasRenderingContext2D;
    const sw = p.strokeWeight as number;
    const accentEvery = Math.max(1, Math.round(p.accentEvery as number));
    const glow = (p.glowTip as boolean) && heat > 0;
    const tipWin = Math.max(220, Math.min(4000, prod.length * 0.03));
    const px = env.w / 2;
    const py = env.h / 2;

    // ---- stroke cache: append newly revealed segments -----------------------
    const ck = `${geoKey}|${palette.ink}|${palette.accent}|${sw}|${accentEvery}`;
    if (!cache || !cctx || cacheKey !== ck) {
      const d = s.pixelDensity();
      cache = document.createElement('canvas');
      cache.width = Math.ceil(env.w * d);
      cache.height = Math.ceil(env.h * d);
      cctx = cache.getContext('2d');
      if (cctx) {
        cctx.setTransform(d, 0, 0, d, 0, 0);
        cctx.lineCap = 'round';
        cctx.lineJoin = 'round';
      }
      cachedCutoff = 0;
      cacheKey = ck;
    }
    if (cctx && cachedCutoff > cutoff) {
      // reveal restarted: wipe the accumulated strokes
      cctx.save();
      cctx.setTransform(1, 0, 0, 1, 0, 0);
      cctx.clearRect(0, 0, cache!.width, cache!.height);
      cctx.restore();
      cachedCutoff = 0;
    }
    if (cctx && cutoff > cachedCutoff) {
      const ink = new Path2D();
      const acc = new Path2D();
      let accN = 0;
      for (let i = cachedCutoff; i < cutoff; i++) {
        const k = i * STRIDE;
        const target = i % accentEvery === 0 ? acc : ink;
        if (target === acc) accN++;
        target.moveTo(segs[k], segs[k + 1]);
        target.lineTo(segs[k + 2], segs[k + 3]);
      }
      cctx.lineWidth = sw;
      cctx.strokeStyle = palette.ink;
      cctx.stroke(ink);
      if (accN > 0) {
        cctx.strokeStyle = palette.accent;
        cctx.stroke(acc);
      }
      cachedCutoff = cutoff;
    }

    // ---- composite: rotated blit + glow tip --------------------------------
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(rot);
    ctx.translate(-px, -py);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(cache!, 0, 0, env.w, env.h);

    if (glow) {
      // glow overlays the freshest strokes; they are also in the cache as
      // their plain ink/accent color, so the heat just sits on top
      const tip0 = new Path2D();
      const tip1 = new Path2D();
      const tip2 = new Path2D();
      // first segment of the heat window (fChar ascending)
      let lo = 0;
      let hi = cutoff;
      const tipFrom = reveal - tipWin;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (fChar[mid] < tipFrom) lo = mid + 1;
        else hi = mid;
      }
      for (let i = lo; i < cutoff; i++) {
        const k = i * STRIDE;
        const age = reveal - fChar[i];
        const target = age < tipWin * 0.3 ? tip0 : age < tipWin * 0.62 ? tip1 : tip2;
        target.moveTo(segs[k], segs[k + 1]);
        target.lineTo(segs[k + 2], segs[k + 3]);
      }
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.lineWidth = sw * 1.4;
      ctx.strokeStyle = withAlpha(palette.accent, 0.28 * heat);
      ctx.stroke(tip2);
      ctx.strokeStyle = withAlpha(palette.accent, 0.55 * heat);
      ctx.stroke(tip1);
      ctx.lineWidth = sw * 1.9;
      ctx.strokeStyle = withAlpha(palette.accent, 0.95 * heat);
      ctx.stroke(tip0);
    }
    ctx.restore();

    // vector capture: canonical unrotated geometry (offsets are baked in)
    if (vec.active) {
      for (let i = 0; i < cutoff; i++) {
        const k = i * STRIDE;
        vec.seg(segs[k], segs[k + 1], segs[k + 2], segs[k + 3], i % accentEvery === 0 ? 1 : 0);
      }
    }

    // debug probe (QA): live turtle state on window.__pen
    (window as unknown as { __pen?: unknown }).__pen = {
      sys: sys === SNOWFLAKE ? 'snow' : 'tile',
      prodLen: prod.length,
      fCount,
      reveal: Math.round(reveal),
      cutoff,
      rot: Math.round((rot * 180) / Math.PI),
      heat: Number(heat.toFixed(2)),
    };
  },
};
