// ---------------------------------------------------------------------------
// The eraser. Strokes are stored once, in the motif, but show up in every
// copy the symmetry group makes. Rubbing out any copy has to remove the
// matching part of the original, so each stroke point is mapped through
// every symmetry operation and compared with the eraser modulo the lattice.
// Strokes are cut where they are erased: one stroke can become several.
// ---------------------------------------------------------------------------
import type { Affine, Vec } from './geom';
import type { Stroke } from './wallpaper';

export interface Symmetry { a: Vec; b: Vec; ops: Affine[] }

/** add points so no segment is longer than `step`, so erasing can cut mid-segment */
function densify(p: number[], step: number): number[] {
  const out = [p[0], p[1]];
  for (let i = 2; i < p.length; i += 2) {
    const x0 = p[i - 2], y0 = p[i - 1], x1 = p[i], y1 = p[i + 1];
    const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) / step);
    for (let k = 1; k <= n; k++) out.push(x0 + ((x1 - x0) * k) / n, y0 + ((y1 - y0) * k) / n);
  }
  return out;
}

/** is (dx, dy) within r of some lattice vector? */
function nearLattice(dx: number, dy: number, r2: number, a: Vec, b: Vec, det: number): boolean {
  const u = Math.round((b[1] * dx - b[0] * dy) / det);
  const v = Math.round((-a[1] * dx + a[0] * dy) / det);
  // the rounded point is close to the nearest one; check its neighbours too (skewed lattices)
  for (let i = -1; i <= 1; i++) {
    for (let j = -1; j <= 1; j++) {
      const ex = dx - (u + i) * a[0] - (v + j) * b[0];
      const ey = dy - (u + i) * a[1] - (v + j) * b[1];
      if (ex * ex + ey * ey <= r2) return true;
    }
  }
  return false;
}

/**
 * Erase a disc of radius r at (cx, cy) from every copy of the strokes.
 * Returns the new strokes, or null when nothing was touched.
 */
export function eraseAt(strokes: Stroke[], cx: number, cy: number, r: number, sym: Symmetry): Stroke[] | null {
  const { a, b, ops } = sym;
  const det = a[0] * b[1] - b[0] * a[1];
  if (Math.abs(det) < 1e-9) return null;
  let changed = false;
  const out: Stroke[] = [];
  for (const st of strokes) {
    // the eraser covers the stroke's whole width, not just its centre line
    const r2 = (r + st.w / 2) ** 2;
    const hit = (x: number, y: number) => {
      for (const m of ops) {
        const gx = m[0] * x + m[2] * y + m[4];
        const gy = m[1] * x + m[3] * y + m[5];
        if (nearLattice(cx - gx, cy - gy, r2, a, b, det)) return true;
      }
      return false;
    };
    // quick check before the expensive split
    const pts = densify(st.p, Math.max(0.5, r / 3));
    let any = false;
    for (let i = 0; i < pts.length && !any; i += 2) any = hit(pts[i], pts[i + 1]);
    if (!any) { out.push(st); continue; }
    changed = true;
    let run: number[] = [];
    const flush = () => {
      if (run.length >= 4) out.push({ c: st.c, w: st.w, p: run });
      run = [];
    };
    for (let i = 0; i < pts.length; i += 2) {
      if (hit(pts[i], pts[i + 1])) flush();
      else run.push(pts[i], pts[i + 1]);
    }
    flush();
  }
  return changed ? out : null;
}
