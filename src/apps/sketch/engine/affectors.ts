// ---------------------------------------------------------------------------
// AFFECTORS: shapes you place on the canvas that change the particles passing
// through them. Think of a cursor effect you can pin down, stack and save.
//
// An affector is a shape (circle, ring, box, line) plus one effect (attract,
// swirl, grow, tint...). Positions are stored normalised (x, y as 0..1 of the
// canvas, sizes as a fraction of the short side) so they survive resizes and
// travel in share links.
//
// Each frame the engine compiles the list into canvas space. A particle mode
// calls `field.apply(x, y, vx, vy)` once per particle per frame and reads
// back the shared `FX` result:
//   vx, vy  velocity with forces added (attract, repel, swirl, turbulence)
//   speed   multiplier for this frame's displacement only (slow, speed up)
//   size    multiplier for dot size or stroke weight (grow, shrink)
//   tint    0..1 chance the particle switches to the accent colour
//   form    a stamp shape to draw instead of the mode's own mark, or null
// With no affectors `field.active` is false and modes skip the call.
// ---------------------------------------------------------------------------
import type p5 from 'p5';
import { vec } from './vector';

export type AffShape = 'circle' | 'ring' | 'box' | 'line';
export type AffKind =
  | 'attract' | 'repel' | 'swirl' | 'turbulence'
  | 'slow' | 'speed' | 'grow' | 'shrink' | 'tint' | 'form';
export type AffForm = 'dot' | 'square' | 'triangle' | 'dash' | 'cross' | 'ring';

export interface Affector {
  id: string;
  shape: AffShape;
  kind: AffKind;
  /** centre, 0..1 of canvas width / height */
  x: number;
  y: number;
  /** radius (circle, ring), half width (box) or half length (line); fraction of the short side */
  size: number;
  /** half height (box) or half thickness (ring, line); fraction of the short side */
  span: number;
  /** rotation in degrees (box, line) */
  rot: number;
  /** 0..2 */
  strength: number;
  /** soft edge, 0 (hard) .. 1 (fades from the centre line) */
  soft: number;
  /** stamp used by the 'form' effect */
  form?: AffForm;
}

export const AFF_KINDS: { value: AffKind; label: string; hint: string }[] = [
  { value: 'attract', label: 'Attract', hint: 'pulls particles in' },
  { value: 'repel', label: 'Repel', hint: 'pushes particles away' },
  { value: 'swirl', label: 'Swirl', hint: 'spins them around the centre, or carries them along a line' },
  { value: 'turbulence', label: 'Turbulence', hint: 'shakes them with noise' },
  { value: 'slow', label: 'Slow', hint: 'thickens the air: particles crawl through' },
  { value: 'speed', label: 'Speed up', hint: 'particles race through' },
  { value: 'grow', label: 'Grow', hint: 'bigger dots and heavier strokes' },
  { value: 'shrink', label: 'Shrink', hint: 'smaller dots and finer strokes' },
  { value: 'tint', label: 'Tint', hint: 'switches particles to the accent colour' },
  { value: 'form', label: 'Change shape', hint: 'draws particles as another mark' },
];

export const AFF_SHAPES: { value: AffShape; label: string }[] = [
  { value: 'circle', label: 'Circle' },
  { value: 'ring', label: 'Ring' },
  { value: 'box', label: 'Box' },
  { value: 'line', label: 'Line' },
];

export const AFF_FORMS: { value: AffForm; label: string }[] = [
  { value: 'square', label: 'Square' },
  { value: 'triangle', label: 'Triangle' },
  { value: 'dash', label: 'Dash' },
  { value: 'cross', label: 'Cross' },
  { value: 'ring', label: 'Ring' },
  { value: 'dot', label: 'Dot' },
];

export const kindLabel = (k: AffKind) => AFF_KINDS.find((o) => o.value === k)?.label ?? k;

let nextId = 0;
export function newAffector(over: Partial<Affector> = {}): Affector {
  const shape = over.shape ?? 'circle';
  return {
    id: `a${Date.now().toString(36)}${(nextId++).toString(36)}`,
    shape,
    kind: 'swirl',
    x: 0.5,
    y: 0.5,
    size: shape === 'line' ? 0.3 : 0.18,
    span: shape === 'box' ? 0.12 : shape === 'circle' ? 0.06 : 0.05,
    rot: 0,
    strength: 1,
    soft: 0.6,
    form: 'square',
    ...over,
  };
}

/** clamp and round an affector read from storage or a link; null if unusable */
export function sanitizeAffector(a: unknown): Affector | null {
  if (!a || typeof a !== 'object') return null;
  const o = a as Partial<Affector>;
  const num = (v: unknown, lo: number, hi: number, d: number) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d;
  const shape = AFF_SHAPES.some((s) => s.value === o.shape) ? (o.shape as AffShape) : null;
  const kind = AFF_KINDS.some((k) => k.value === o.kind) ? (o.kind as AffKind) : null;
  if (!shape || !kind) return null;
  return {
    id: typeof o.id === 'string' && o.id ? o.id.slice(0, 24) : newAffector().id,
    shape,
    kind,
    x: num(o.x, -0.5, 1.5, 0.5),
    y: num(o.y, -0.5, 1.5, 0.5),
    size: num(o.size, 0.01, 1.5, 0.18),
    span: num(o.span, 0.005, 1.5, 0.06),
    rot: num(o.rot, -360, 360, 0),
    strength: num(o.strength, 0, 2, 1),
    soft: num(o.soft, 0, 1, 0.6),
    form: AFF_FORMS.some((f) => f.value === o.form) ? o.form : 'square',
  };
}

/** compact copy for share links (3 decimals) */
export function packAffectors(list: Affector[]): Affector[] {
  const r = (v: number) => Math.round(v * 1000) / 1000;
  return list.map((a, i) => ({
    ...a,
    id: `a${i}`,
    x: r(a.x), y: r(a.y), size: r(a.size), span: r(a.span), rot: Math.round(a.rot),
    strength: r(a.strength), soft: r(a.soft),
  }));
}

// ---------------------------------------------------------------------------
// Field: compiled, canvas-space affectors and the per-particle lookup.
// ---------------------------------------------------------------------------
interface Compiled {
  shape: AffShape;
  kind: AffKind;
  cx: number;
  cy: number;
  R: number;
  S: number;
  cos: number;
  sin: number;
  k: number;
  soft: number;
  form: AffForm;
  /** quick reject radius squared */
  reach2: number;
}

export interface FxOut {
  vx: number;
  vy: number;
  speed: number;
  size: number;
  tint: number;
  form: AffForm | null;
  /** strongest weight of any affector at this point (0..1) */
  w: number;
}

/** reused result object: read it straight after apply(), before the next call */
export const FX: FxOut = { vx: 0, vy: 0, speed: 1, size: 1, tint: 0, form: null, w: 0 };

const FORCE = 260; // same scale as the cursor force

const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

export class AffectorField {
  active = false;
  private list: Compiled[] = [];
  private s: p5 | null = null;
  private t = 0;

  compile(src: Affector[], w: number, h: number, minDim: number, s: p5, t: number) {
    this.s = s;
    this.t = t;
    this.list.length = 0;
    for (const a of src) {
      if (a.strength <= 0) continue;
      const R = a.size * minDim;
      const S = a.span * minDim;
      const rad = (a.rot * Math.PI) / 180;
      const reach = a.shape === 'circle' ? R : a.shape === 'ring' ? R + S : a.shape === 'box' ? Math.hypot(R, S) : R + S;
      this.list.push({
        shape: a.shape, kind: a.kind,
        cx: a.x * w, cy: a.y * h, R: Math.max(1, R), S: Math.max(1, S),
        cos: Math.cos(rad), sin: Math.sin(rad),
        k: a.strength, soft: Math.max(0.04, a.soft), form: a.form ?? 'square',
        reach2: reach * reach,
      });
    }
    this.active = this.list.length > 0;
  }

  /**
   * Run every affector on one particle. Fills and returns the shared FX.
   * `seed` is a stable 0..1 value per particle (dithers tint and form).
   */
  apply(x: number, y: number, vx: number, vy: number, seed = 0.5): FxOut {
    const o = FX;
    o.vx = vx; o.vy = vy; o.speed = 1; o.size = 1; o.tint = 0; o.form = null; o.w = 0;
    for (const c of this.list) {
      const dx = x - c.cx;
      const dy = y - c.cy;
      if (dx * dx + dy * dy > c.reach2) continue;
      // local frame (rotated)
      const lx = dx * c.cos + dy * c.sin;
      const ly = -dx * c.sin + dy * c.cos;
      let w = 0;
      // target point (local) that attract / repel / swirl work around
      let tx = 0, ty = 0;
      if (c.shape === 'circle') {
        const d = Math.hypot(lx, ly);
        w = smooth((c.R - d) / (c.R * c.soft));
      } else if (c.shape === 'ring') {
        const d = Math.hypot(lx, ly) || 1;
        w = smooth((c.S - Math.abs(d - c.R)) / (c.S * c.soft));
        tx = (lx / d) * c.R; ty = (ly / d) * c.R;
      } else if (c.shape === 'box') {
        const e = Math.min(c.R - Math.abs(lx), c.S - Math.abs(ly));
        w = smooth(e / (Math.min(c.R, c.S) * c.soft));
      } else {
        const px = Math.max(-c.R, Math.min(c.R, lx));
        const e = Math.hypot(lx - px, ly);
        w = smooth((c.S - e) / (c.S * c.soft));
        tx = px; ty = 0;
      }
      if (w <= 0) continue;
      if (w > o.w) o.w = w;
      const kw = c.k * w;

      switch (c.kind) {
        case 'attract':
        case 'repel': {
          let ux = tx - lx, uy = ty - ly;
          const d = Math.hypot(ux, uy);
          if (d < 0.5) break;
          ux /= d; uy /= d;
          // ease off right at the target so particles settle instead of jitter
          const f = (c.kind === 'attract' ? 1 : -1) * kw * FORCE * Math.min(1, d / 12);
          o.vx += (ux * c.cos - uy * c.sin) * f;
          o.vy += (ux * c.sin + uy * c.cos) * f;
          break;
        }
        case 'swirl': {
          let ux: number, uy: number;
          if (c.shape === 'line') { ux = 1; uy = 0; } // conveyor along the line
          else {
            const rx = lx - (c.shape === 'ring' ? 0 : tx);
            const ry = ly - (c.shape === 'ring' ? 0 : ty);
            const d = Math.hypot(rx, ry) || 1;
            ux = -ry / d; uy = rx / d;
          }
          const f = kw * FORCE * 0.6;
          o.vx += (ux * c.cos - uy * c.sin) * f;
          o.vy += (ux * c.sin + uy * c.cos) * f;
          break;
        }
        case 'turbulence': {
          const a = (this.s ? this.s.noise(x * 0.012, y * 0.012, this.t * 0.8) : 0.5) * Math.PI * 4;
          const f = kw * FORCE * 0.8;
          o.vx += Math.cos(a) * f;
          o.vy += Math.sin(a) * f;
          break;
        }
        case 'slow':
          o.speed *= 1 - Math.min(0.96, kw * 0.6);
          break;
        case 'speed':
          o.speed *= 1 + kw * 1.2;
          break;
        case 'grow':
          o.size *= 1 + kw * 1.6;
          break;
        case 'shrink':
          o.size *= 1 - Math.min(0.9, kw * 0.55);
          break;
        case 'tint':
          o.tint = Math.max(o.tint, Math.min(1, kw));
          break;
        case 'form':
          // dithered edge: the closer to the middle, the more particles switch
          if (seed < Math.min(1, w * (0.4 + c.k * 0.6)) + 0.001) o.form = c.form;
          break;
      }
    }
    return o;
  }
}

/**
 * Draw one particle as an affector stamp in the current colour. `d` is the
 * mark's size in px, `ang` its heading. Mirrors into the vector recorder.
 *
 * No push()/pop() on purpose: p5 2.x restores through ctx.restore(), which
 * desyncs its cached fill/stroke strings and silently miscolours the next
 * marks. It leaves fill, stroke and weight changed, so callers set their own
 * style again after a stamp.
 */
export function stamp(s: p5, x: number, y: number, d: number, form: AffForm, ang: number, col: string, layer: 0 | 1) {
  const r = Math.max(0.6, d / 2);
  const c = Math.cos(ang), sn = Math.sin(ang);
  const P = (px: number, py: number): [number, number] => [x + px * c - py * sn, y + px * sn + py * c];
  if (form === 'dot') {
    s.noStroke(); s.fill(col); s.circle(x, y, r * 2);
    vec.circle(x, y, r, layer, true);
  } else if (form === 'ring') {
    s.noFill(); s.stroke(col); s.strokeWeight(Math.max(0.6, r * 0.35)); s.circle(x, y, r * 2);
    vec.circle(x, y, r, layer, false);
  } else if (form === 'dash') {
    const [ax, ay] = P(-r * 1.6, 0); const [bx, by] = P(r * 1.6, 0);
    s.noFill(); s.stroke(col); s.strokeWeight(Math.max(0.6, r * 0.6)); s.line(ax, ay, bx, by);
    vec.seg(ax, ay, bx, by, layer);
  } else if (form === 'cross') {
    const pts = [P(-r, -r), P(r, r), P(-r, r), P(r, -r)];
    s.noFill(); s.stroke(col); s.strokeWeight(Math.max(0.6, r * 0.4));
    s.line(pts[0][0], pts[0][1], pts[1][0], pts[1][1]);
    s.line(pts[2][0], pts[2][1], pts[3][0], pts[3][1]);
    vec.seg(pts[0][0], pts[0][1], pts[1][0], pts[1][1], layer);
    vec.seg(pts[2][0], pts[2][1], pts[3][0], pts[3][1], layer);
  } else {
    const pts = form === 'square'
      ? [P(-r, -r), P(r, -r), P(r, r), P(-r, r)]
      : [P(r * 1.2, 0), P(-r * 0.8, -r), P(-r * 0.8, r)];
    s.noStroke(); s.fill(col);
    s.beginShape();
    for (const [px, py] of pts) s.vertex(px, py);
    s.endShape(s.CLOSE);
    const flat: number[] = [];
    for (const [px, py] of pts) flat.push(px, py);
    flat.push(pts[0][0], pts[0][1]);
    vec.poly(flat, layer);
  }
}
