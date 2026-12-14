// ---------------------------------------------------------------------------
// LINE SPHERE
// From the same lineage as hamoid's "Ink Wave, decoded" doodle studies: a
// sphere woven from wavy latitude lines. The silhouette is organic — the
// sphere radius is modulated by low-frequency noise so the form breathes and
// bulges irregularly — and the backside lines are drawn dimmed, simulating
// the pencil occlusion of a hand sketch.
//
// Each latitude is sampled in 3D, spun around the Y axis (auto-spin + cursor
// steering), tilted for depth, then projected orthographically. A screen-
// space cursor force bulges the weave locally, like pressing a finger into
// the wire frame. All lines are mirrored to the vector recorder.
// ---------------------------------------------------------------------------
import type { Env, ModeDef } from '../types';
import { vec } from '../vector';
import { withAlpha } from '../palette';

const TAU = Math.PI * 2;

let salt = 0;

export const linesphere: ModeDef = {
  id: 'linesphere',
  name: 'Line Sphere',
  blurb:
    'Wavy latitudes wrap a breathing sphere, backside dimmed like pencil occlusion — hover to dent the weave.',
  interaction: 'mouse',
  schema: [
    { key: 'lines', label: 'Lines', type: 'slider', min: 12, max: 72, step: 1, default: 40, randMin: 22, randMax: 64 },
    { key: 'size', label: 'Size', type: 'slider', min: 0.45, max: 1.5, step: 0.05, default: 1, randMin: 0.6, randMax: 1.3 },
    { key: 'waviness', label: 'Waviness', type: 'slider', min: 0, max: 1.5, step: 0.05, default: 0.7, randMin: 0.25, randMax: 1.2 },
    { key: 'blob', label: 'Blob', type: 'slider', min: 0, max: 0.5, step: 0.02, default: 0.16, randMin: 0, randMax: 0.32, hint: 'organic radius noise' },
    { key: 'spin', label: 'Spin', type: 'slider', min: -60, max: 60, step: 1, default: 14, randMin: -30, randMax: 30, hint: 'deg/s · cursor steers it' },
    { key: 'sketch', label: 'Dim backside', type: 'toggle', default: true, hint: 'pencil-style occlusion' },
    { key: 'strokeWeight', label: 'Stroke', type: 'slider', min: 0.5, max: 3, step: 0.1, default: 1, randMin: 0.6, randMax: 1.8 },
    { key: 'accentEvery', label: 'Accent every', type: 'slider', min: 2, max: 24, step: 1, default: 9, randMin: 4, randMax: 18, hint: 'every Nth line' },
  ],

  setup(env: Env) {
    salt = Math.floor(env.s.random() * 1e9);
  },

  renderStyle() {
    return 'redraw';
  },

  step() {
    // fully procedural: everything is derived from env.t + noise in redraw
  },

  redraw(env: Env) {
    const { s, params: p, palette, mouse } = env;
    const ctx = s.drawingContext as CanvasRenderingContext2D;
    const NL = Math.max(6, Math.round(p.lines as number));
    const R = env.minDim * 0.29 * (p.size as number);
    const wav = p.waviness as number;
    const blobAmt = p.blob as number;
    const sw = p.strokeWeight as number;
    const accentEvery = Math.max(1, Math.round(p.accentEvery as number));
    const sketch = p.sketch as boolean;
    const t = env.t;
    const STEPS = Math.max(48, Math.round(env.w / 14));

    // slow breathing tilt + spin (cursor steers the yaw when it is inside)
    const pitch = 0.42 + 0.09 * Math.sin(t * 0.22 + (salt % 7));
    let yaw = t * ((p.spin as number) * Math.PI) / 180;
    const cx = env.w / 2;
    const cy = env.h / 2;
    if (mouse.inside) {
      const target = Math.atan2(mouse.y - cy, mouse.x - cx);
      const d = Math.atan2(Math.sin(target - yaw - pitch), Math.cos(target - yaw - pitch));
      yaw += d * Math.min(1, env.dt * (1.2 + env.mouseStrength * 0.6));
    }

    // cursor dent (screen space)
    const dentR = env.minDim * 0.2;
    const dentR2 = dentR * dentR;
    const dentAmp = env.minDim * 0.06;

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    interface Pt {
      x: number;
      y: number;
      front: boolean;
    }
    const project = (i: number, out: Pt[]) => {
      const phi = -Math.PI / 2 + ((i + 0.5) / NL) * Math.PI;
      const cosP = Math.cos(phi);
      const sinP = Math.sin(phi);
      for (let k = 0; k <= STEPS; k++) {
        const th = (k / STEPS) * TAU;
        // organic radius: low-frequency noise on the sphere surface
        const rb =
          1 +
          blobAmt * 2 * (s.noise(Math.cos(th) * 1.35 + 7.3, Math.sin(th) * 1.35 + sinP * 2.2 + (salt % 911) * 0.01, t * 0.24 + phi * 1.4) - 0.5);
        const rr = R * rb;
        const px3 = rr * cosP * Math.cos(th + yaw);
        const py3 = rr * sinP;
        const pz3 = rr * cosP * Math.sin(th + yaw);
        // tilt around X for depth
        const y2 = py3 * Math.cos(pitch) - pz3 * Math.sin(pitch);
        const z2 = py3 * Math.sin(pitch) + pz3 * Math.cos(pitch);
        // sketch waviness along the line (screen space, noise-driven)
        const jx = (s.noise(k * 0.09 + i * 2.13, phi * 3.7 + 11.1, t * 0.5) - 0.5) * wav * R * 0.09;
        const jy = (s.noise(k * 0.09 + i * 2.13 + 31.7, phi * 3.7 + 5.5, t * 0.5 + 90) - 0.5) * wav * R * 0.09;
        let x = cx + px3 + jx;
        let y = cy + y2 + jy;
        // cursor dent: push weave away from the cursor (attract pulls in)
        if (mouse.inside) {
          const dx = x - mouse.x;
          const dy = y - mouse.y;
          const d2 = dx * dx + dy * dy;
          if (d2 < dentR2) {
            const f = 1 - d2 / dentR2;
            const len = Math.max(1, Math.sqrt(d2));
            const dir = env.mouseMode === 'attract' ? -1 : 1;
            const push = (dentAmp * f * f * (0.4 + env.mouseStrength * 0.3)) / len;
            x += dx * dir * push;
            y += dy * dir * push;
          }
        }
        out.push({ x, y, front: z2 > 0 });
      }
    };

    // pass 1: backside (dim), pass 2: front (full) — painter's order
    for (let pass = 0; pass < 2; pass++) {
      const backPass = pass === 0;
      if (backPass && !sketch) continue; // front-only mode
      for (let i = 0; i < NL; i++) {
        const acc = i % accentEvery === 0;
        const col = acc ? palette.accent : palette.ink;
        const pts: Pt[] = [];
        project(i, pts);
        const alpha = backPass ? 0.22 : 1;
        const path = new Path2D();
        let pen = false;
        for (const pt of pts) {
          const want = backPass ? !pt.front : pt.front;
          if (want) {
            if (!pen) {
              path.moveTo(pt.x, pt.y);
              pen = true;
            } else path.lineTo(pt.x, pt.y);
          } else pen = false;
        }
        ctx.strokeStyle = withAlpha(col, alpha);
        ctx.lineWidth = sw;
        ctx.stroke(path);
        if (vec.active && !backPass) {
          const flat: number[] = [];
          for (const pt of pts) flat.push(pt.x, pt.y);
          vec.poly(flat, acc ? 1 : 0);
        }
      }
    }
  },
};
