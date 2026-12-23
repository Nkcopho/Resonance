// ---------------------------------------------------------------------------
// Arbor settings, recipes and the L-system itself.
//
// An L-system is a word rewritten by rules, then read by a turtle:
//   F G   draw forward          f   move without drawing
//   + -   turn by the angle     |   turn round
//   [ ]   remember / return     anything else: ignored by the turtle
// Several rules for one letter make the system stochastic: each rewrite picks
// one, weighted by the number in brackets, e.g. F(0.3)=F[+F]F.
// ---------------------------------------------------------------------------
import { clamp, mergeKnown } from '../../shared/share';
import { rng } from '../../shared/random';
import { FX_DEFAULT, sanitizeFx, type ColourFx } from '../../shared/colour';

export type Mode = 'lsystem' | 'grow';
export type Blossom = 'dot' | 'leaf' | 'star' | 'ring';
export type Crown = 'round' | 'wide' | 'column' | 'heart' | 'fill' | 'roots';

export interface LSys {
  axiom: string;
  rules: string;
  angle: number;
  iterations: number;
  /** heading at the start, degrees (−90 points up) */
  heading: number;
  /** branch length multiplier per bracket level */
  decay: number;
  /** random wobble on every turn, degrees */
  jitter: number;
  /** branches bend up (+) or down (−) a little at every step */
  tropism: number;
  /** left turns wider (+) or right turns wider (−) */
  asym: number;
  /** random change in every step's length, 0..1 */
  lenJitter: number;
}

export interface Grow {
  crown: Crown;
  /** attraction points scattered in the crown */
  leaves: number;
  /** how far a leaf can pull a branch (world units, world is 1000 tall) */
  reach: number;
  /** a leaf is used up when a branch comes this close */
  kill: number;
  step: number;
  trunks: number;
  /** crown size, 1 = the full frame */
  size: number;
  /** pull toward the light (or down, for roots) */
  bias: number;
  /** random wobble on every new branch */
  wobble: number;
  /** how wide a tip looks for leaves, degrees either side */
  cone: number;
}

export interface Settings {
  mode: Mode;
  l: LSys;
  g: Grow;
  seed: number;
  pal: string;
  weight: number;
  /** thinning towards the tips: 0 even line, 1 strong taper */
  taper: number;
  /** ink fades into the accent towards the tips */
  gradient: number;
  /** accent dots at the branch tips */
  blossom: number;
  /** wind sway, screen only */
  sway: number;
  blossomSize: number;
  blossomShape: Blossom;
  /** L-system: copies turned round the start point */
  copies: number;
  /** L-system: add a mirror image of every copy */
  mirror: boolean;
  /** grow animation speed, screen only */
  speed: number;
  /** shared colour effects: palette, ramp or spectrum, hue, shift, spin */
  fx: ColourFx;
  preset: string;
}

export const DEFAULTS: Settings = {
  mode: 'lsystem',
  l: { axiom: 'X', rules: 'X=F+[[X]-X]-F[-FX]+X\nF=FF', angle: 25, iterations: 6, heading: -90, decay: 1, jitter: 0, tropism: 0, asym: 0, lenJitter: 0 },
  g: { crown: 'round', leaves: 900, reach: 300, kill: 16, step: 9, trunks: 1, size: 1, bias: 0.22, wobble: 0.35, cone: 70 },
  seed: 1215,
  pal: 'paper',
  weight: 1.2,
  taper: 0.6,
  gradient: 0.4,
  blossom: 0,
  sway: 0,
  blossomSize: 1,
  blossomShape: 'dot',
  copies: 1,
  mirror: false,
  speed: 1,
  fx: FX_DEFAULT,
  preset: 'plant',
};

export interface Preset { id: string; name: string; blurb: string; group: 'Curves' | 'Plants' | 'Grown'; s: Partial<Omit<Settings, 'l' | 'g'>> & { l?: Partial<LSys>; g?: Partial<Grow> } }

const L = (axiom: string, rules: string, angle: number, iterations: number, more: Partial<LSys> = {}): LSys => ({ axiom, rules, angle, iterations, heading: 0, decay: 1, jitter: 0, tropism: 0, asym: 0, lenJitter: 0, ...more });

export const PRESETS: Preset[] = [
  { id: 'koch', name: 'Koch curve', blurb: 'Square bumps on bumps', group: 'Curves', s: { mode: 'lsystem', l: L('F', 'F=F+F-F-F+F', 90, 4), taper: 0, blossom: 0 } },
  { id: 'snowflake', name: 'Snowflake', blurb: 'Koch on a triangle', group: 'Curves', s: { mode: 'lsystem', l: L('F--F--F', 'F=F+F--F+F', 60, 4), taper: 0, blossom: 0 } },
  { id: 'crystal', name: 'Crystal', blurb: 'Quadratic Koch island', group: 'Curves', s: { mode: 'lsystem', l: L('F+F+F+F', 'F=FF+F++F+F', 90, 4), taper: 0, blossom: 0 } },
  { id: 'dragon', name: 'Dragon', blurb: 'Folded paper, twelve times', group: 'Curves', s: { mode: 'lsystem', l: L('FX', 'X=X+YF+\nY=-FX-Y', 90, 12), taper: 0, blossom: 0 } },
  { id: 'hilbert', name: 'Hilbert', blurb: 'One line that fills a square', group: 'Curves', s: { mode: 'lsystem', l: L('X', 'X=-YF+XFX+FY-\nY=+XF-YFY-FX+', 90, 6), taper: 0, blossom: 0 } },
  { id: 'arrowhead', name: 'Arrowhead', blurb: 'Sierpiński in one stroke', group: 'Curves', s: { mode: 'lsystem', l: L('F', 'F=G-F-G\nG=F+G+F', 60, 7), taper: 0, blossom: 0 } },
  { id: 'gosper', name: 'Gosper', blurb: 'The flowsnake', group: 'Curves', s: { mode: 'lsystem', l: L('F', 'F=F-G--G+F++FF+G-\nG=+F-GG--G-F++F+G', 60, 4), taper: 0, blossom: 0 } },
  { id: 'plant', name: 'Fern plant', blurb: 'The classic fractal plant', group: 'Plants', s: { mode: 'lsystem', l: L('X', 'X=F+[[X]-X]-F[-FX]+X\nF=FF', 25, 6, { heading: -65 }), taper: 0.6, blossom: 0 } },
  { id: 'bush', name: 'Bush', blurb: 'Dense twigs from one rule', group: 'Plants', s: { mode: 'lsystem', l: L('F', 'F=FF+[+F-F-F]-[-F+F+F]', 22.5, 4, { heading: -90 }), taper: 0.5, blossom: 0.3 } },
  { id: 'weed', name: 'Weed', blurb: 'Alternating side shoots', group: 'Plants', s: { mode: 'lsystem', l: L('X', 'X=F[+X]F[-X]+X\nF=FF', 20, 7, { heading: -90 }), taper: 0.5, blossom: 0 } },
  { id: 'fan', name: 'Fan tree', blurb: 'Forks at every node', group: 'Plants', s: { mode: 'lsystem', l: L('X', 'X=F[+X][-X]FX\nF=FF', 25.7, 7, { heading: -90 }), taper: 0.7, blossom: 0.5 } },
  { id: 'wild', name: 'Wild', blurb: 'Stochastic: no two alike, press R', group: 'Plants', s: { mode: 'lsystem', l: L('F', 'F(0.33)=F[+F]F[-F]F\nF(0.33)=F[+F]F\nF(0.34)=F[-F]F', 25.7, 5, { heading: -90, jitter: 6 }), taper: 0.6, blossom: 0.4 } },
  { id: 'seaweed', name: 'Seaweed', blurb: 'Soft fronds that droop', group: 'Plants', s: { mode: 'lsystem', l: L('F', 'F=FF-[-F+F+F]+[+F-F-F]', 22.5, 4, { heading: -90, tropism: -0.25, jitter: 3 }), taper: 0.5, blossom: 0, sway: 0.4 } },
  { id: 'oak', name: 'Oak', blurb: 'Branches race to the light', group: 'Grown', s: { mode: 'grow', g: { crown: 'wide', leaves: 1100, reach: 320, kill: 16, step: 9, trunks: 1 }, taper: 0.8, blossom: 0 } },
  { id: 'elm', name: 'Elm', blurb: 'A round crown on one trunk', group: 'Grown', s: { mode: 'grow', g: { crown: 'round', leaves: 900, reach: 300, kill: 16, step: 9, trunks: 1 }, taper: 0.8, blossom: 0.3 } },
  { id: 'poplar', name: 'Poplar', blurb: 'Tall and narrow', group: 'Grown', s: { mode: 'grow', g: { crown: 'column', leaves: 800, reach: 220, kill: 14, step: 8, trunks: 1 }, taper: 0.8, blossom: 0 } },
  { id: 'heart', name: 'Heartwood', blurb: 'Two trunks grow into a heart', group: 'Grown', s: { mode: 'grow', g: { crown: 'heart', leaves: 1200, reach: 260, kill: 14, step: 8, trunks: 2 }, taper: 0.8, blossom: 0.6 } },
  { id: 'roots', name: 'Roots', blurb: 'Grown downward into soil', group: 'Grown', s: { mode: 'grow', g: { crown: 'roots', leaves: 1400, reach: 260, kill: 12, step: 7, trunks: 1 }, taper: 0.85, blossom: 0 } },
  { id: 'mandala', name: 'Mandala', blurb: 'Six copies of one fern', group: 'Curves', s: { mode: 'lsystem', l: L('X', 'X=F+[[X]-X]-F[-FX]+X\nF=FF', 25, 4, { heading: -90 }), copies: 6, mirror: true, taper: 0.3, blossom: 0.5, blossomShape: 'star' } },
  { id: 'rowan', name: 'Rowan', blurb: 'Forking boughs full of leaves', group: 'Plants', s: { mode: 'lsystem', l: L('X', 'X=F[+X][-X]FX\nF=FF', 22, 6, { heading: -90, tropism: -0.3, asym: 0.15, lenJitter: 0.25, jitter: 5 }), taper: 0.6, blossom: 0.6, blossomShape: 'leaf', blossomSize: 1.6, sway: 0.5 } },
  { id: 'coral', name: 'Coral', blurb: 'Five stems fill a block', group: 'Grown', s: { mode: 'grow', g: { crown: 'fill', leaves: 2200, reach: 160, kill: 10, step: 6, trunks: 5 }, taper: 0.7, blossom: 0.2 } },
];

const MODES: Mode[] = ['lsystem', 'grow'];
const CROWNS: Crown[] = ['round', 'wide', 'column', 'heart', 'fill', 'roots'];
const BLOSSOMS: Blossom[] = ['dot', 'leaf', 'star', 'ring'];

export function sanitize(v: unknown): Settings {
  const s = mergeKnown(DEFAULTS, v);
  if (!MODES.includes(s.mode)) s.mode = 'lsystem';
  if (!CROWNS.includes(s.g.crown)) s.g.crown = 'round';
  s.l.axiom = s.l.axiom.slice(0, 200);
  s.l.rules = s.l.rules.slice(0, 2000);
  s.l.angle = clamp(s.l.angle, -180, 180);
  s.l.iterations = Math.round(clamp(s.l.iterations, 0, 16));
  s.l.heading = clamp(s.l.heading, -360, 360);
  s.l.decay = clamp(s.l.decay, 0.4, 1.2);
  s.l.jitter = clamp(s.l.jitter, 0, 45);
  s.l.tropism = clamp(s.l.tropism, -1, 1);
  s.l.asym = clamp(s.l.asym, -0.9, 0.9);
  s.l.lenJitter = clamp(s.l.lenJitter, 0, 1);
  s.g.size = clamp(s.g.size, 0.3, 1.2);
  s.g.bias = clamp(s.g.bias, -1, 1);
  s.g.wobble = clamp(s.g.wobble, 0, 1.5);
  s.g.cone = clamp(s.g.cone, 15, 180);
  if (!BLOSSOMS.includes(s.blossomShape)) s.blossomShape = 'dot';
  s.blossomSize = clamp(s.blossomSize, 0.2, 4);
  s.copies = Math.round(clamp(s.copies, 1, 12));
  s.speed = clamp(s.speed, 0.1, 5);
  s.fx = sanitizeFx(s.fx);
  s.g.leaves = Math.round(clamp(s.g.leaves, 50, 4000));
  s.g.reach = clamp(s.g.reach, 20, 400);
  s.g.kill = clamp(s.g.kill, 2, 60);
  s.g.step = clamp(s.g.step, 2, 30);
  s.g.trunks = Math.round(clamp(s.g.trunks, 1, 6));
  s.weight = clamp(s.weight, 0.2, 8);
  s.taper = clamp(s.taper, 0, 1);
  s.gradient = clamp(s.gradient, 0, 1);
  s.blossom = clamp(s.blossom, 0, 1);
  s.sway = clamp(s.sway, 0, 1);
  return s;
}

export function applyPreset(cur: Settings, p: Preset): Settings {
  return sanitize({
    ...DEFAULTS,
    pal: cur.pal,
    weight: cur.weight,
    gradient: cur.gradient,
    speed: cur.speed,
    fx: cur.fx,
    seed: cur.seed,
    ...p.s,
    l: { ...DEFAULTS.l, ...(p.s.l ?? {}) },
    g: { ...DEFAULTS.g, ...(p.s.g ?? {}) },
    preset: p.id,
  });
}

// ---------- rewriting ----------
interface Rule { out: string; w: number }
export interface Expanded { word: string; capped: boolean; generations: number; ruleErrors: string[] }

export function parseRules(text: string): { rules: Map<string, Rule[]>; errors: string[] } {
  const rules = new Map<string, Rule[]>();
  const errors: string[] = [];
  text.split(/\n|;/).forEach((line, i) => {
    const t = line.trim();
    if (!t || t.startsWith('#')) return;
    const m = /^(\S)\s*(?:\(\s*(\d*\.?\d+)\s*\))?\s*(?:=|->|→)\s*(.*)$/.exec(t);
    if (!m) { errors.push(`Line ${i + 1}: write rules as F=F+F`); return; }
    const list = rules.get(m[1]) ?? [];
    list.push({ out: m[3].replace(/\s+/g, ''), w: m[2] ? Number(m[2]) : 1 });
    rules.set(m[1], list);
  });
  return { rules, errors };
}

/** the word after n rewrites; stops early if it grows past `cap` letters */
export function expand(l: LSys, seed: number, cap = 400000): Expanded {
  const { rules, errors } = parseRules(l.rules);
  const r = rng(seed);
  let word = l.axiom.replace(/\s+/g, '') || 'F';
  let gens = 0;
  for (let i = 0; i < l.iterations; i++) {
    const parts: string[] = [];
    let len = 0;
    for (const ch of word) {
      const list = rules.get(ch);
      let out = ch;
      if (list) {
        if (list.length === 1) out = list[0].out;
        else {
          const total = list.reduce((n, x) => n + x.w, 0);
          let k = r() * total;
          out = list[list.length - 1].out;
          for (const x of list) { if ((k -= x.w) <= 0) { out = x.out; break; } }
        }
      }
      parts.push(out);
      len += out.length;
      if (len > cap) return { word, capped: true, generations: gens, ruleErrors: errors };
    }
    word = parts.join('');
    gens++;
  }
  return { word, capped: false, generations: gens, ruleErrors: errors };
}

// ---------- the turtle ----------
export interface Drawing {
  /** x1 y1 x2 y2 level, five floats per segment, in drawing order */
  segs: Float32Array;
  n: number;
  /** highest bracket level reached */
  levels: number;
  /** tips (x, y, level): where a branch ends */
  tips: number[];
}

const DRAW = new Set(['F', 'G']);

export function turtle(word: string, l: LSys, seed: number, time = 0, sway = 0): Drawing {
  const r = rng(seed ^ 0x51f15);
  let count = 0;
  for (const ch of word) if (DRAW.has(ch)) count++;
  const segs = new Float32Array(Math.max(1, count) * 5);
  const tips: number[] = [];
  const rad = Math.PI / 180;
  let x = 0, y = 0, a = l.heading * rad, len = 10, lvl = 0, levels = 0;
  let drewSincePush = false;
  const stack: number[] = [];
  let n = 0;
  const turn = l.angle * rad;
  const jit = l.jitter * rad;
  for (let i = 0; i < word.length; i++) {
    const ch = word[i];
    if (DRAW.has(ch) || ch === 'f') {
      let ang = a;
      if (l.tropism) {
        // bend the heading a little toward straight up (or down), more on thin branches
        const up = -Math.PI / 2;
        let d = up - ang;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        a += d * l.tropism * 0.06 * (1 + lvl * 0.3);
        ang = a;
      }
      if (sway) ang += Math.sin(time * 1.3 + lvl * 0.9 + x * 0.002) * sway * 0.05 * lvl;
      const step = l.lenJitter ? len * Math.max(0.05, 1 + (r() - 0.5) * 2 * l.lenJitter) : len;
      const nx = x + Math.cos(ang) * step, ny = y + Math.sin(ang) * step;
      if (ch !== 'f') {
        const k = n * 5;
        segs[k] = x; segs[k + 1] = y; segs[k + 2] = nx; segs[k + 3] = ny; segs[k + 4] = lvl;
        n++;
        drewSincePush = true;
      }
      x = nx; y = ny;
    } else if (ch === '+' || ch === '-') {
      const j = jit ? (r() - 0.5) * 2 * jit : 0;
      a += (ch === '+' ? turn * (1 + l.asym) : -turn * (1 - l.asym)) + j;
    } else if (ch === '|') {
      a += Math.PI;
    } else if (ch === '[') {
      stack.push(x, y, a, len, lvl);
      lvl++;
      if (lvl > levels) levels = lvl;
      len *= l.decay;
      drewSincePush = false;
    } else if (ch === ']') {
      if (stack.length) {
        if (drewSincePush) tips.push(x, y, lvl);
        lvl = stack.pop()!; len = stack.pop()!; a = stack.pop()!; y = stack.pop()!; x = stack.pop()!;
        drewSincePush = false;
      }
    }
  }
  if (n) tips.push(x, y, lvl);
  return { segs, n, levels, tips };
}

/** radial copies (and mirror images) of a drawing, turned round its start point */
export function replicate(d: Drawing, copies: number, mirror: boolean): Drawing {
  if (copies <= 1 && !mirror) return d;
  const variants: [number, boolean][] = [];
  for (let k = 0; k < copies; k++) { variants.push([(k / copies) * Math.PI * 2, false]); if (mirror) variants.push([(k / copies) * Math.PI * 2, true]); }
  const segs = new Float32Array(d.n * 5 * variants.length);
  const tips: number[] = [];
  let n = 0;
  for (const [a, flip] of variants) {
    const ca = Math.cos(a), sa = Math.sin(a);
    const tf = (x: number, y: number): [number, number] => { const fx = flip ? -x : x; return [fx * ca - y * sa, fx * sa + y * ca]; };
    for (let i = 0; i < d.n; i++) {
      const q = i * 5, o = n * 5;
      const [x1, y1] = tf(d.segs[q], d.segs[q + 1]), [x2, y2] = tf(d.segs[q + 2], d.segs[q + 3]);
      segs[o] = x1; segs[o + 1] = y1; segs[o + 2] = x2; segs[o + 3] = y2; segs[o + 4] = d.segs[q + 4];
      n++;
    }
    for (let i = 0; i < d.tips.length; i += 3) { const [x, y] = tf(d.tips[i], d.tips[i + 1]); tips.push(x, y, d.tips[i + 2]); }
  }
  return { segs, n, levels: d.levels, tips };
}
