// ---------------------------------------------------------------------------
// Space colonisation: leaves (attraction points) are scattered in a crown;
// every leaf pulls the nearest branch tip toward it, branches step toward the
// pull, and a leaf is used up once a branch reaches it. Run a few steps per
// frame so the tree visibly grows. World box: 1000 × 1000, y down.
// ---------------------------------------------------------------------------
import { rng } from '../../shared/random';
import type { Grow } from './state';

export interface Tree {
  x: Float32Array;
  y: Float32Array;
  parent: Int32Array;
  n: number;
  done: boolean;
  /** pipe-model thickness, 0..1 (1 = trunk) */
  thick(): Float32Array;
  /** leaf (branch-end) indices */
  tips(): number[];
  step(budgetMs: number): void;
  leavesLeft(): number;
}

const MAX_NODES = 12000;
/** cos of the perception half-angle (about 70°) */
/** steps a node stays able to sprout */
const BUD = 12;

function inCrown(c: Grow['crown'], x: number, y: number): boolean {
  // x, y in −1..1 crown space
  switch (c) {
    case 'round': return x * x + y * y < 1;
    case 'wide': return (x * x) / 1 + (y * y) / 0.45 < 1;
    case 'column': return (x * x) / 0.12 + (y * y) / 1 < 1;
    case 'heart': {
      const X = x * 1.15, Y = -y * 1.15 + 0.25;
      const q = X * X + Y * Y - 1;
      return q * q * q - X * X * Y * Y * Y < 0;
    }
    case 'fill': return Math.abs(x) < 1 && Math.abs(y) < 0.8;
    case 'roots': return y > -1 && y < 1 && Math.abs(x) < 1 - (y + 1) * 0.25 && x * x + (y - 1) * (y - 1) * 0.3 < 1.4;
  }
}

export function createTree(g: Grow, seed: number): Tree {
  const r = rng(seed);
  // crown placement in the world box
  const roots = g.crown === 'roots';
  const cx = 500, cy = roots ? 560 : g.crown === 'column' ? 420 : g.crown === 'fill' ? 430 : 380;
  const rx = (g.crown === 'fill' ? 470 : 420) * g.size, ry = (g.crown === 'column' ? 380 : g.crown === 'fill' ? 470 : 340) * g.size;
  const CONE = Math.cos((Math.min(179.9, g.cone) * Math.PI) / 180);
  const ax: number[] = [], ay: number[] = [];
  let guard = 0;
  while (ax.length < g.leaves && guard++ < g.leaves * 50) {
    const u = r() * 2 - 1, v = r() * 2 - 1;
    if (inCrown(g.crown, u, v)) { ax.push(cx + u * rx); ay.push(cy + v * ry); }
  }
  const alive = new Uint8Array(ax.length).fill(1);
  let left = ax.length;

  const x = new Float32Array(MAX_NODES), y = new Float32Array(MAX_NODES), parent = new Int32Array(MAX_NODES);
  const children = new Uint16Array(MAX_NODES);
  const born = new Int32Array(MAX_NODES);
  let iter = 0;
  let n = 0;
  const add = (px: number, py: number, p: number) => {
    if (n >= MAX_NODES) return -1;
    x[n] = px; y[n] = py; parent[n] = p; born[n] = iter;
    if (p >= 0) children[p]++;
    return n++;
  };
  // trunks: from the ground (or the surface, for roots) spaced across the base
  const baseY = roots ? 40 : 990;
  for (let t = 0; t < g.trunks; t++) {
    const bx = g.trunks === 1 ? 500 : 500 + (t / (g.trunks - 1) - 0.5) * (g.crown === 'fill' ? 760 : 260);
    add(bx, baseY, -1);
  }

  // spatial hash of nodes, cell = reach
  const cell = g.reach;
  const grid = new Map<number, number[]>();
  const key = (gx: number, gy: number) => gx * 4096 + gy;
  const insert = (i: number) => {
    const k = key(Math.floor(x[i] / cell) + 64, Math.floor(y[i] / cell) + 64);
    const b = grid.get(k);
    if (b) b.push(i); else grid.set(k, [i]);
  };
  for (let i = 0; i < n; i++) insert(i);

  const sumX = new Float32Array(MAX_NODES), sumY = new Float32Array(MAX_NODES), cnt = new Uint16Array(MAX_NODES);
  let done = false;
  let stalls = 0;
  let reached = false;
  const kill2 = g.kill * g.kill, reach2 = g.reach * g.reach;

  const once = () => {
    iter++;
    const touched: number[] = [];
    for (let a = 0; a < ax.length; a++) {
      if (!alive[a]) continue;
      const gx = Math.floor(ax[a] / cell) + 64, gy = Math.floor(ay[a] / cell) + 64;
      let best = -1, bd = reach2;
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
        const b = grid.get(key(gx + dx, gy + dy));
        if (!b) continue;
        for (const i of b) {
          const vx = ax[a] - x[i], vy = ay[a] - y[i];
          const d = vx * vx + vy * vy;
          if (d >= bd) continue;
          // only young wood buds: old branches don't sprout, so forks happen near the tips
          if (iter - born[i] > BUD) continue;
          // perception cone: a branch only sees leaves roughly ahead of it,
          // so old wood doesn't sprout twigs at right angles
          const p = parent[i];
          let hx = 0, hy = roots ? 1 : -1;
          if (p >= 0) { hx = x[i] - x[p]; hy = y[i] - y[p]; const hl = Math.hypot(hx, hy) || 1; hx /= hl; hy /= hl; }
          if (d > kill2 && (vx * hx + vy * hy) / Math.sqrt(d) < CONE) continue;
          bd = d; best = i;
        }
      }
      if (best < 0) continue;
      if (bd < kill2) { alive[a] = 0; left--; continue; }
      const d = Math.sqrt(bd);
      if (!cnt[best]) touched.push(best);
      sumX[best] += (ax[a] - x[best]) / d;
      sumY[best] += (ay[a] - y[best]) / d;
      cnt[best]++;
    }
    let grew = 0;
    if (!touched.length && reached) { done = true; return; }
    if (!touched.length) {
      // nothing in reach yet: the trunks keep climbing toward the crown
      const n0 = n;
      for (let i = 0; i < n0; i++) {
        if (children[i]) continue;
        const dirY = roots ? 1 : -1;
        const j = add(x[i] + (r() - 0.5) * 1.5, y[i] + dirY * g.step, i);
        if (j < 0) break;
        insert(j); grew++;
      }
      if (!grew || n > MAX_NODES - 10) done = true;
      // safety: trunks that never reach a crown
      if (++stalls > 400) done = true;
      return;
    }
    stalls = 0;
    reached = true;
    for (const i of touched) {
      const len = Math.hypot(sumX[i], sumY[i]);
      if (len > 1e-4) {
        // a little light-seeking (or gravity, for roots) and wobble keep branches from going straight
        const dx = sumX[i] / len + (r() - 0.5) * g.wobble, dy = sumY[i] / len + (roots ? g.bias : -g.bias) + (r() - 0.5) * g.wobble;
        const dl = Math.hypot(dx, dy) || 1;
        const nx = x[i] + (dx / dl) * g.step, ny = y[i] + (dy / dl) * g.step;
        const j = add(nx, ny, i);
        if (j >= 0) { insert(j); grew++; }
      }
      sumX[i] = 0; sumY[i] = 0; cnt[i] = 0;
    }
    if (!grew || left <= 0 || n >= MAX_NODES - 1) done = true;
  };

  const tree: Tree = {
    x, y, parent,
    get n() { return n; },
    get done() { return done; },
    step(budget) {
      const t0 = performance.now();
      while (!done && performance.now() - t0 < budget) once();
    },
    leavesLeft: () => left,
    thick() {
      const desc = new Float32Array(n).fill(1);
      for (let i = n - 1; i > 0; i--) if (parent[i] >= 0) desc[parent[i]] += desc[i];
      let max = 1;
      for (let i = 0; i < n; i++) if (desc[i] > max) max = desc[i];
      const out = new Float32Array(n);
      for (let i = 0; i < n; i++) out[i] = Math.pow(desc[i] / max, 0.45);
      return out;
    },
    tips() {
      const out: number[] = [];
      for (let i = 0; i < n; i++) if (!children[i]) out.push(i);
      return out;
    },
  } as Tree;
  return tree;
}
