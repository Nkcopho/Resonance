// ---------------------------------------------------------------------------
// RECAMÁN
// The Recamán sequence: a(n) = a(n-1)-n if positive and unseen, else a(n-1)+n.
// Each step draws a semicircular arc between consecutive terms, alternating
// above and below the baseline. Dense, self-intersecting, mesmerizing — and
// it auto-rescales as the terms grow. Restart on its own after 4000 terms.
// ---------------------------------------------------------------------------
import type { Env, ModeDef } from '../types';
import { vec } from '../vector';

const TAU = Math.PI * 2;
const MAX_N = 4000;

interface Arc { x0: number; x1: number; up: boolean }

let n = 1;
let a = 0;
let acc = 0;
let maxTerm = 1;
let seen = new Set<number>([0]);
let arcs: Arc[] = [];

function reset() {
  n = 1;
  a = 0;
  acc = 0;
  maxTerm = 1;
  seen = new Set<number>([0]);
  arcs = [];
}

/** one semicircle sampled as a polyline for the vector recorder */
function arcPoly(cxp: number, baseY: number, rad: number, up: boolean, layer: 0 | 1) {
  if (!vec.active || rad < 1) return;
  const pts: number[] = [];
  const SEG = 14;
  const from = up ? Math.PI : 0;
  const to = up ? TAU : Math.PI;
  for (let i = 0; i <= SEG; i++) {
    const th = from + ((to - from) * i) / SEG;
    pts.push(cxp + Math.cos(th) * rad, baseY + Math.sin(th) * rad);
  }
  vec.poly(pts, layer);
}

export const recaman: ModeDef = {
  id: 'recaman',
  name: 'Recamán',
  blurb: 'Semicircle arcs hop along the Recamán sequence, rescaling as the terms explode.',
  interaction: 'view',
  schema: [
    { key: 'rate', label: 'Arcs / second', type: 'slider', min: 1, max: 80, step: 1, default: 14, randMin: 6, randMax: 45 },
    { key: 'strokeWeight', label: 'Stroke', type: 'slider', min: 0.4, max: 3, step: 0.1, default: 1, randMin: 0.6, randMax: 1.6 },
    { key: 'accentEvery', label: 'Accent every', type: 'slider', min: 2, max: 40, step: 1, default: 17, hint: 'every Nth arc' },
    { key: 'showDots', label: 'Term dots', type: 'toggle', default: true },
  ],

  setup() {
    reset();
  },

  renderStyle() {
    return 'redraw';
  },

  step(env: Env) {
    const rate = env.params.rate as number;
    acc += Math.min(env.dt, 0.05) * rate;
    while (acc >= 1 && n <= MAX_N) {
      acc -= 1;
      const back = a - n;
      const next = back > 0 && !seen.has(back) ? back : a + n;
      arcs.push({ x0: a, x1: next, up: n % 2 === 1 });
      seen.add(next);
      const abs = Math.abs(next);
      if (abs > maxTerm) maxTerm = abs;
      a = next;
      n++;
    }
    if (n > MAX_N) reset(); // loop forever
  },

  redraw(env: Env) {
    const { s, params: p, palette, w, h } = env;
    if (arcs.length === 0) return;
    const sw = p.strokeWeight as number;
    const accentEvery = p.accentEvery as number;
    const scale = (w * 0.92) / maxTerm;
    const x0 = w * 0.04;
    const baseY = h * 0.52;

    s.noFill();
    s.strokeCap('round');

    if (p.showDots as boolean) {
      s.noStroke();
      s.fill(palette.ink);
      for (const arc of arcs) {
        s.circle(x0 + arc.x0 * scale, baseY, 3);
      }
      s.noFill();
    }

    for (let k = 0; k < arcs.length; k++) {
      const arc = arcs[k];
      const xa = x0 + arc.x0 * scale;
      const xb = x0 + arc.x1 * scale;
      const rad = Math.abs(xb - xa) / 2;
      if (rad < 0.5) continue;
      const cxp = (xa + xb) / 2;
      const acc = k % accentEvery === 0;
      s.stroke(acc ? palette.accent : palette.ink);
      s.strokeWeight(acc ? sw * 1.5 : sw);
      s.arc(cxp, baseY, rad * 2, rad * 2, arc.up ? Math.PI : 0, arc.up ? TAU : Math.PI);
      arcPoly(cxp, baseY, rad, arc.up, acc ? 1 : 0);
    }
  },
};
