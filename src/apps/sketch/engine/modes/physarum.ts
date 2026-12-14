// ---------------------------------------------------------------------------
// PHYSARUM — slime mould network
// Jeff Jones' 2010 agent model ("Characteristics of pattern formation and
// evolution in approximations of Physarum transport networks"): thousands of
// agents sense a chemo-attractant field through three sensors (front,
// front-left, front-right), turn toward the strongest signal, move forward
// and deposit trail. The field decays + diffuses every step and virtual
// transport networks self-organise.
//
// The simulation runs on a half-resolution offscreen canvas (Float32 trail
// map) and is blitted onto the main canvas each frame. The cursor drops
// food; Attract/Repel steers the colony toward/away from the cursor.
//
// Guide-shape hook: "Shape food" continuously drops food along the guide
// outline, so the colony re-wires its network onto the shape — slime mould
// tracing a skull.
// ---------------------------------------------------------------------------
import type { Env, ModeDef } from '../types';

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;
const SUBSTEP = 1 / 60;

interface Field {
  w: number; // field width in cells
  h: number;
  scale: number; // cells per canvas px
  trail: Float32Array;
  tmp: Float32Array;
  img: ImageData;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  ax: Float32Array;
  ay: Float32Array;
  ah: Float32Array;
  count: number;
  acc: number;
  /** rotating cursor index into the guide-shape food stamps */
  foodIdx: number;
}

let F: Field | null = null;

const wrap = (v: number, n: number) => ((v % n) + n) % n;

function hexRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

function alloc(env: Env, scale: number, count: number): Field {
  const bw = Math.max(48, Math.round(env.w * scale));
  const bh = Math.max(48, Math.round(env.h * scale));
  const canvas = document.createElement('canvas');
  canvas.width = bw;
  canvas.height = bh;
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
  const s = env.s;
  const ax = new Float32Array(count);
  const ay = new Float32Array(count);
  const ah = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    ax[i] = s.random(bw);
    ay[i] = s.random(bh);
    ah[i] = s.random(TAU);
  }
  return {
    w: bw, h: bh, scale,
    trail: new Float32Array(bw * bh),
    tmp: new Float32Array(bw * bh),
    img: ctx.createImageData(bw, bh),
    canvas, ctx, ax, ay, ah, count, acc: 0, foodIdx: 0,
  };
}

function resizeAgents(f: Field, n: number, env: Env) {
  const ax = new Float32Array(n);
  const ay = new Float32Array(n);
  const ah = new Float32Array(n);
  const keep = Math.min(n, f.count);
  ax.set(f.ax.subarray(0, keep));
  ay.set(f.ay.subarray(0, keep));
  ah.set(f.ah.subarray(0, keep));
  for (let i = keep; i < n; i++) {
    ax[i] = env.s.random(f.w);
    ay[i] = env.s.random(f.h);
    ah[i] = env.s.random(TAU);
  }
  f.ax = ax; f.ay = ay; f.ah = ah; f.count = n;
}

function sampleField(f: Field, x: number, y: number): number {
  const xi = wrap(Math.round(x), f.w) | 0;
  const yi = wrap(Math.round(y), f.h) | 0;
  return f.trail[yi * f.w + xi];
}

function stamp(f: Field, cx: number, cy: number, R: number, amt: number) {
  const { trail, w: bw, h: bh } = f;
  const x0 = Math.floor(cx - R), x1 = Math.ceil(cx + R);
  const y0 = Math.floor(cy - R), y1 = Math.ceil(cy + R);
  const norm = R * R * 0.5;
  for (let y = y0; y <= y1; y++) {
    const wy = wrap(y, bh) | 0;
    const row = wy * bw;
    for (let x = x0; x <= x1; x++) {
      const dx = x - cx, dy = y - cy;
      const d2 = dx * dx + dy * dy;
      if (d2 > R * R) continue;
      trail[row + (wrap(x, bw) | 0)] += amt * Math.exp(-d2 / norm);
    }
  }
}

/** one simulation tick: diffuse+decay the field, then sense/steer/move/deposit */
function simOne(env: Env, f: Field) {
  const p = env.params;
  const { trail, tmp, w: bw, h: bh } = f;
  const decay = p.decay as number;

  // horizontal 3-tap blur + decay (toroidal wrap)
  for (let y = 0; y < bh; y++) {
    const row = y * bw;
    for (let x = 0; x < bw; x++) {
      const xl = trail[row + (x === 0 ? bw - 1 : x - 1)];
      const xc = trail[row + x];
      const xr = trail[row + (x === bw - 1 ? 0 : x + 1)];
      tmp[row + x] = (xl + 2 * xc + xr) * 0.25 * decay;
    }
  }
  // vertical 3-tap blur back into trail
  for (let y = 0; y < bh; y++) {
    const row = y * bw;
    const rowU = (y === 0 ? bh - 1 : y - 1) * bw;
    const rowD = (y === bh - 1 ? 0 : y + 1) * bw;
    for (let x = 0; x < bw; x++) {
      trail[row + x] = (tmp[rowU + x] + 2 * tmp[row + x] + tmp[rowD + x]) * 0.25;
    }
  }
  // optional extra diffusion passes (no extra decay)
  for (let q = 1; q < (p.diffusion as number); q++) {
    for (let y = 0; y < bh; y++) {
      const row = y * bw;
      for (let x = 0; x < bw; x++) {
        tmp[row + x] = (trail[row + (x === 0 ? bw - 1 : x - 1)] + 2 * trail[row + x] + trail[row + (x === bw - 1 ? 0 : x + 1)]) * 0.25;
      }
    }
    for (let y = 0; y < bh; y++) {
      const row = y * bw;
      const rowU = (y === 0 ? bh - 1 : y - 1) * bw;
      const rowD = (y === bh - 1 ? 0 : y + 1) * bw;
      for (let x = 0; x < bw; x++) {
        trail[row + x] = (tmp[rowU + x] + 2 * tmp[row + x] + tmp[rowD + x]) * 0.25;
      }
    }
  }

  // agents
  const sa = (p.sensorAngle as number) * DEG;
  const ta = (p.turnAngle as number) * DEG;
  const sd = p.sensorDist as number;
  const st = p.stepSize as number;
  const dep = p.deposit as number;
  const n = f.count;
  const steer = env.mouseMode !== 'off' && env.mouse.inside && env.mouseStrength > 0;
  const mx = env.mouse.x * f.scale;
  const my = env.mouse.y * f.scale;
  const mrad = env.mouseRadius * f.scale;
  const rnd = () => env.s.random();

  for (let i = 0; i < n; i++) {
    let x = f.ax[i];
    let y = f.ay[i];
    let h = f.ah[i];

    const fl = sampleField(f, x + Math.cos(h - sa) * sd, y + Math.sin(h - sa) * sd);
    const fc = sampleField(f, x + Math.cos(h) * sd, y + Math.sin(h) * sd);
    const fr = sampleField(f, x + Math.cos(h + sa) * sd, y + Math.sin(h + sa) * sd);

    if (fc > fl && fc > fr) {
      /* keep heading */
    } else if (fc < fl && fc < fr) {
      h += (rnd() - 0.5) * 2 * ta;
    } else if (fl > fr) {
      h -= ta;
    } else if (fr > fl) {
      h += ta;
    } else {
      h += (rnd() - 0.5) * 2 * ta;
    }

    // cursor steering bias (attract / repel)
    if (steer) {
      const dx = mx - x;
      const dy = my - y;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d < mrad && d > 1) {
        let desired = Math.atan2(dy, dx);
        if (env.mouseMode === 'repel') desired += Math.PI;
        const diff = wrap(desired - h + Math.PI, TAU) - Math.PI;
        h += diff * (1 - d / mrad) * env.mouseStrength * 0.12;
      }
    }

    x += Math.cos(h) * st;
    y += Math.sin(h) * st;
    if (x < 0) x += bw; else if (x >= bw) x -= bw;
    if (y < 0) y += bh; else if (y >= bh) y -= bh;
    f.ax[i] = x; f.ay[i] = y; f.ah[i] = h;
    trail[(y | 0) * bw + (x | 0)] += dep;
  }

  // cursor drops food: hover = small drop, press = big drop
  if (env.mouse.inside) {
    const R = env.mouse.down ? 6 : 2.5;
    stamp(f, env.mouse.x * f.scale, env.mouse.y * f.scale, R, dep * 1.5);
  }

  // guide shape: stamp food along the outline (half of it per substep)
  const shape = env.shape;
  const sf = p.shapeFood as number;
  if (shape && sf > 0) {
    const n = shape.pts.length;
    if (n > 0) {
      const chunk = Math.max(1, Math.ceil(n / 2));
      f.foodIdx = (f.foodIdx + chunk) % n;
      for (let k = 0; k < chunk; k++) {
        const pt = shape.pts[(f.foodIdx + k) % n];
        stamp(f, pt.x * f.scale, pt.y * f.scale, 2, dep * 0.6 * sf);
      }
    }
  }
}

export const physarum: ModeDef = {
  id: 'physarum',
  name: 'Physarum',
  blurb: 'Slime-mould agents follow their own diffusing trail into living networks (Jones 2010). Cursor drops food; press for a feast.',
  interaction: 'mouse',
  schema: [
    { key: 'agents', label: 'Agents', type: 'slider', min: 1000, max: 20000, step: 500, default: 8000, randMin: 3000, randMax: 14000 },
    { key: 'sensorDist', label: 'Sensor distance', type: 'slider', min: 2, max: 24, step: 0.5, default: 9, randMin: 4, randMax: 14, hint: 'in field cells' },
    { key: 'sensorAngle', label: 'Sensor angle', type: 'slider', min: 5, max: 90, step: 1, default: 22, randMin: 10, randMax: 45 },
    { key: 'turnAngle', label: 'Turn angle', type: 'slider', min: 2, max: 60, step: 1, default: 30, randMin: 8, randMax: 45 },
    { key: 'stepSize', label: 'Step size', type: 'slider', min: 0.4, max: 3, step: 0.1, default: 1.2, randMin: 0.6, randMax: 1.8 },
    { key: 'deposit', label: 'Deposit', type: 'slider', min: 1, max: 12, step: 0.5, default: 5, randMin: 3, randMax: 8 },
    { key: 'decay', label: 'Decay', type: 'slider', min: 0.5, max: 0.99, step: 0.01, default: 0.9, randMin: 0.84, randMax: 0.96 },
    { key: 'diffusion', label: 'Diffusion', type: 'slider', min: 1, max: 3, step: 1, default: 1, randMin: 1, randMax: 2, hint: 'blur passes per step' },
    { key: 'exposure', label: 'Exposure', type: 'slider', min: 2, max: 24, step: 0.5, default: 9, randMin: 6, randMax: 14, hint: 'trail -> ink brightness' },
    { key: 'accentGlow', label: 'Accent glow', type: 'slider', min: 0, max: 1, step: 0.05, default: 0.25, randMin: 0, randMax: 0.5 },
    { key: 'fieldScale', label: 'Field detail', type: 'slider', min: 0.3, max: 0.8, step: 0.05, default: 0.5, randMin: 0.4, randMax: 0.6, hint: 'sim resolution (higher = slower)' },
    { key: 'shapeFood', label: 'Shape food', type: 'slider', min: 0, max: 2, step: 0.05, default: 0, hint: 'feed the colony along the guide shape' },
  ],

  setup(env: Env) {
    F = alloc(env, env.params.fieldScale as number, env.params.agents as number);
  },

  step(env: Env) {
    const p = env.params;
    if (!F) {
      F = alloc(env, p.fieldScale as number, p.agents as number);
    } else if ((p.fieldScale as number) !== F.scale) {
      F = alloc(env, p.fieldScale as number, p.agents as number);
    } else if ((p.agents as number) !== F.count) {
      resizeAgents(F, p.agents as number, env);
    }
    // fixed-timestep accumulator: the global speed slider runs more/fewer
    // substeps per frame (slow-motion <-> fast-forward)
    F.acc += Math.min(env.dt, 0.12);
    let it = 0;
    while (F.acc >= SUBSTEP && it < 4) {
      simOne(env, F);
      F.acc -= SUBSTEP;
      it++;
    }
    if (it === 4) F.acc = 0; // machine too slow: drop the backlog
  },

  redraw(env: Env) {
    if (!F) return;
    const p = env.params;
    const exposure = p.exposure as number;
    const glow = p.accentGlow as number;
    const ink = hexRgb(env.palette.ink);
    const acc = hexRgb(env.palette.accent);
    const data = F.img.data;
    const trail = F.trail;
    for (let i = 0, j = 0; i < trail.length; i++, j += 4) {
      let a = trail[i] * exposure;
      if (a > 255) a = 255;
      let r = ink[0], g = ink[1], b = ink[2];
      if (glow > 0 && a > 150) {
        const m = ((a - 150) / 105) * glow;
        r += (acc[0] - r) * m;
        g += (acc[1] - g) * m;
        b += (acc[2] - b) * m;
      }
      data[j] = r;
      data[j + 1] = g;
      data[j + 2] = b;
      data[j + 3] = a;
    }
    F.ctx.putImageData(F.img, 0, 0);
    // main canvas is density-scaled by p5, so logical size is correct here
    (env.s.drawingContext as CanvasRenderingContext2D).drawImage(F.canvas, 0, 0, env.w, env.h);
  },

  renderStyle() {
    return 'redraw';
  },
};
