// ---------------------------------------------------------------------------
// INK WAVE
// Inspired by Abe Pazos' "Ink Wave, decoded" (hamoid.com) and the [Ge]
// narrative exhibition at Pedal Markt: rows of hand-inked horizontal strokes
// with brush-pressure variation, clustered into loose bands that undulate
// like sound-wave textures.
//
// Each row has its own pressure (width), ink alpha and tilt, all noise-seeded
// so a new seed re-draws the whole fabric. A 3D noise field (x, row, time)
// drives the waves; the cursor ripples the ink like a comb pressed into it.
// Toggles extend the look: dashed gaps + soft accent glow blobs on a dark
// palette reproduce the "dashed data trails" night version.
//
// Every row is mirrored into the vector recorder as polylines, so SVG export
// keeps the plotter-friendly line geometry.
// ---------------------------------------------------------------------------
import type { Env, ModeDef, Params } from '../types';
import { vec } from '../vector';
import { withAlpha } from '../palette';

interface Row {
  baseY: number; // center line (before waves)
  press: number; // 0..1 brush pressure -> width multiplier
  alpha: number; // 0.35..1 ink alpha (pencil-to-ink range)
  tilt: number; // per-row tilt, px per px of x from center
  phase: number; // noise offset for the wave field
  drift: number; // slow sideways drift of the wave pattern
}

let rows: Row[] = [];
let geoKey = '';
let salt = 0;

function rebuild(env: Env) {
  const p = env.params;
  const n = Math.max(3, Math.round(p.rows as number));
  const weave = p.weave as number;
  const list: Row[] = [];
  // spacing noise makes rows cluster into bands with gaps between them
  let y = env.h * 0.06;
  const usable = env.h * 0.88;
  const gapBase = usable / n;
  for (let i = 0; i < n; i++) {
    const r = env.s.noise(i * 0.73, salt % 1000, 4.2);
    const r2 = env.s.noise(i * 1.31 + 40.7, salt % 1000, 8.9);
    const r3 = env.s.noise(i * 0.41 + 91.3, salt % 1000, 2.6);
    list.push({
      baseY: y,
      press: r,
      alpha: 0.35 + 0.65 * r2,
      tilt: (r3 - 0.5) * 0.24 * weave,
      phase: i * 0.62 + r * 3.1 + (salt % 977) * 0.013,
      drift: (r2 - 0.5) * 0.6,
    });
    y += gapBase * (1 + (r - 0.5) * 1.1 * weave);
  }
  rows = list;
}

/** soft accent glow blob (the blurry bright spots of the night version) */
function blob(env: Env, x: number, y: number, rad: number, a: number) {
  const ctx = env.s.drawingContext as CanvasRenderingContext2D;
  const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
  g.addColorStop(0, withAlpha(env.palette.accent, a));
  g.addColorStop(1, withAlpha(env.palette.accent, 0));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, rad, 0, Math.PI * 2);
  ctx.fill();
}

export const inkwave: ModeDef = {
  id: 'inkwave',
  name: 'Ink Wave',
  blurb:
    'Rows of brush-pressure ink undulating like sound bands — hover to ripple it. Dashes + glow blobs give the night-plotter look.',
  interaction: 'mouse',
  schema: [
    { key: 'rows', label: 'Rows', type: 'slider', min: 10, max: 80, step: 1, default: 44, randMin: 22, randMax: 66 },
    { key: 'flow', label: 'Flow', type: 'slider', min: 0, max: 2.5, step: 0.05, default: 0.6, randMin: 0.15, randMax: 1.4, hint: 'wave drift speed · 0 = frozen' },
    { key: 'swell', label: 'Swell', type: 'slider', min: 0.01, max: 0.14, step: 0.005, default: 0.05, randMin: 0.02, randMax: 0.09, hint: 'wave height · canvas fraction' },
    { key: 'weave', label: 'Weave', type: 'slider', min: 0, max: 1, step: 0.05, default: 0.6, randMin: 0.15, randMax: 0.95, hint: 'band clustering + tilt' },
    { key: 'pressure', label: 'Pressure', type: 'slider', min: 0.5, max: 6, step: 0.1, default: 3.2, randMin: 1.2, randMax: 5, hint: 'brush width range' },
    { key: 'tiltAll', label: 'Tilt', type: 'slider', min: -45, max: 45, step: 1, default: 0, randMin: -28, randMax: 28, hint: 'whole field, degrees' },
    { key: 'dashes', label: 'Dashes', type: 'toggle', default: false, hint: 'gapped strokes, night-trail style' },
    { key: 'blobs', label: 'Glow blobs', type: 'toggle', default: false, hint: 'soft accent spots along rows' },
    { key: 'strokeWeight', label: 'Stroke', type: 'slider', min: 0.5, max: 3, step: 0.1, default: 1.8, randMin: 0.9, randMax: 2.4 },
    { key: 'accentEvery', label: 'Accent every', type: 'slider', min: 2, max: 30, step: 1, default: 11, randMin: 4, randMax: 24, hint: 'every Nth row' },
  ],

  setup(env: Env) {
    salt = Math.floor(env.s.random() * 1e9);
    geoKey = '';
    rows = [];
  },

  renderStyle() {
    return 'redraw';
  },

  step(env: Env) {
    const p = env.params;
    const key = `${p.rows}|${p.weave}|${env.w}x${env.h}|${salt}`;
    if (key !== geoKey) {
      geoKey = key;
      rebuild(env);
    }
    // waves advance via env.t inside redraw; nothing else to simulate
  },

  redraw(env: Env) {
    if (rows.length === 0) return;
    const { s, params: p, palette, mouse } = env;
    const ctx = s.drawingContext as CanvasRenderingContext2D;
    const flow = p.flow as number;
    const amp = env.minDim * (p.swell as number);
    const press = p.pressure as number;
    const sw = p.strokeWeight as number;
    const accentEvery = Math.max(1, Math.round(p.accentEvery as number));
    const dashes = p.dashes as boolean;
    const wantBlobs = p.blobs as boolean;
    const tiltAll = ((p.tiltAll as number) * Math.PI) / 180;
    const t = env.t;
    const nf = 1 / (env.w * 0.09); // horizontal noise frequency
    const seg = Math.max(9, env.w / 95);
    const x0 = env.w * 0.03;
    const x1 = env.w * 0.97;
    const cx = env.w / 2;
    const cy = env.h / 2;
    const ripR = env.minDim * 0.16;
    const ripR2 = ripR * ripR;
    const ripAmp = env.minDim * 0.07;
    const blobR = env.minDim * 0.045;

    ctx.save();
    if (tiltAll !== 0) {
      ctx.translate(cx, cy);
      ctx.rotate(tiltAll);
      ctx.translate(-cx, -cy);
    }
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    for (let ri = 0; ri < rows.length; ri++) {
      const row = rows[ri];
      const acc = ri % accentEvery === 0;
      const col = acc ? palette.accent : palette.ink;
      const width = sw * (0.45 + row.press * press * 0.5);
      const path = new Path2D();
      const dashesForVec: number[][] = [];
      const allPts: number[] = [];
      let cur: number[] = [];
      let pen = false;
      let sx = x0 + row.drift * Math.sin(t * 0.21 + row.phase) * 18;
      let px = sx;
      let py = row.baseY;
      let segIdx = 0;

      // faint glow blob for the night look (sparse, drifting)
      if (wantBlobs && ri % 4 === 0) {
        const bx = sx + (x1 - x0) * (0.5 + 0.45 * Math.sin(t * 0.13 + row.phase * 2.3));
        blob(env, bx, row.baseY + Math.sin(t * 0.4 + row.phase) * amp * 0.6, blobR * (0.7 + row.press), 0.2);
        if (vec.active) vec.circle(bx, row.baseY, blobR * (0.7 + row.press), 1, true);
      }

      while (sx <= x1) {
        const n1 = s.noise(sx * nf, row.phase, t * flow);
        const n2 = s.noise(sx * nf * 2.9, row.phase * 1.7, t * flow * 1.37 + 50);
        let y = row.baseY + (n1 - 0.5) * 2 * amp + (n2 - 0.5) * 2 * amp * 0.3;
        y += row.tilt * (sx - cx);

        // cursor ripples the ink: comb pressed into wet paper
        if (mouse.inside) {
          const dx = sx - mouse.x;
          const dy = row.baseY - mouse.y;
          const d2 = dx * dx + dy * dy;
          if (d2 < ripR2) {
            const f = 1 - d2 / ripR2;
            const dir = (env.mouseMode === 'attract' ? -1 : 1) * (dy >= 0 ? 1 : -1);
            y += dir * ripAmp * f * f * (0.35 + env.mouseStrength * 0.3);
          }
        }

        const on = !dashes || (segIdx + ri * 3) % 7 < 4; // per-row phase: no aligned gutters
        if (segIdx === 0) allPts.push(px, py);
        allPts.push(sx, y);
        if (on) {
          if (!pen) {
            path.moveTo(px, py);
            if (vec.active) cur = [px, py];
            pen = true;
          }
          path.lineTo(sx, y);
          if (vec.active) cur.push(sx, y);
        } else if (pen) {
          pen = false;
          if (vec.active && cur.length >= 4) dashesForVec.push(cur);
          cur = [];
        }
        px = sx;
        py = y;
        sx += seg;
        segIdx++;
      }
      if (pen && vec.active && cur.length >= 4) dashesForVec.push(cur);

      ctx.strokeStyle = withAlpha(col, acc ? 1 : row.alpha);
      ctx.lineWidth = width;
      ctx.stroke(path);
      if (vec.active) {
        if (dashes && dashesForVec.length) {
          for (const d of dashesForVec) vec.poly(d, acc ? 1 : 0);
        } else {
          // continuous recording: the full walk is already in allPts
          vec.poly(allPts, acc ? 1 : 0);
        }
      }
    }
    ctx.restore();
  },
};
