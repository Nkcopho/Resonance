// ---------------------------------------------------------------------------
// REFLECTION — THE MIRRORED CHAMBER
// processing.org/examples/reflection1.html (shimmering line on a mirror) and
// reflection2.html (rugged terrain) folded into one billiard mode built on
// the mirror formula:  d' = d − 2(d·n)n.
// A ray-ball ricochets off mirrored surfaces, etching its full path into the
// page (trail fade 0 = permanent) and stamping a small accent dot at every
// impact — the chamber writes its own collision log.
//
// Scenes:
//   0 Chamber — a box seeded with fixed angled mirrors (pure billiard chaos)
//   1 Rotor   — one long mirror spinning at the center, walls around it
//   2 Terrain — a rugged noise heightfield reflects a falling ray (refl. 2)
// ---------------------------------------------------------------------------
import type { Env, ModeDef } from '../types';
import { applyMouseForce } from './shared';
import { vec } from '../vector';

const TAU = Math.PI * 2;

interface Ball {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

interface Mirror { x1: number; y1: number; x2: number; y2: number }

let balls: Ball[] = [];
let mirrors: Mirror[] = [];
let rotorPhase = 0;
let terrainSeed = 0;
let lastFp = '';

function fp(env: Env): string {
  return `${(env.params.scene as number) | 0}|${(env.params.balls as number) | 0}|${(env.params.mirrors as number) | 0}|${(env.params.terrainScale as number).toFixed(2)}`;
}

function terrainY(env: Env, x: number, freq: number): number {
  const n = env.s.noise(x * freq * 0.002, terrainSeed);
  return env.h * (0.52 + (n - 0.5) * 0.44);
}

function spawnBall(env: Env): Ball {
  const s = env.s;
  const a = s.random(TAU);
  const spd = 120 + s.random(160);
  return {
    x: env.w * (0.35 + s.random(0.3)),
    y: env.h * (0.3 + s.random(0.25)),
    vx: Math.cos(a) * spd,
    vy: Math.sin(a) * spd,
  };
}

function buildScene(env: Env) {
  const s = env.s;
  const scene = (env.params.scene as number) | 0;
  mirrors = [];
  rotorPhase = 0;
  terrainSeed = s.random(1000);
  balls = [];
  const n = (env.params.balls as number) | 0;
  for (let i = 0; i < n; i++) balls.push(spawnBall(env));

  if (scene === 0) {
    // chamber: fixed angled mirrors, seeded (reproducible per seed)
    const count = (env.params.mirrors as number) | 0;
    const L = env.minDim * 0.22;
    for (let i = 0; i < count; i++) {
      const cx = env.w * (0.18 + 0.64 * s.random());
      const cy = env.h * (0.18 + 0.64 * s.random());
      const a = s.random(TAU);
      mirrors.push({
        x1: cx - Math.cos(a) * L * 0.5, y1: cy - Math.sin(a) * L * 0.5,
        x2: cx + Math.cos(a) * L * 0.5, y2: cy + Math.sin(a) * L * 0.5,
      });
    }
  }
}

/** bounce stamp: small accent dot sized by impact energy + vector record */
function stamp(env: Env, x: number, y: number, power: number) {
  const r = 1.5 + Math.min(2.4, power / 240);
  env.s.noStroke();
  env.s.fill(env.palette.accent);
  env.s.circle(x, y, r * 2);
  vec.circle(x, y, r, 1, true);
}

/** reflect velocity vector about unit normal n: d' = d − 2(d·n)n */
function reflect(vx: number, vy: number, nx: number, ny: number): [number, number] {
  const dot = vx * nx + vy * ny;
  return [vx - 2 * dot * nx, vy - 2 * dot * ny];
}

/**
 * Motion from (x0,y0) to (x1,y1) crossing the mirror segment?
 * Returns the parametric hit position u in [0,1], or -1.
 */
function segCrossT(
  x0: number, y0: number, x1: number, y1: number, m: Mirror,
): number {
  const mx = m.x2 - m.x1;
  const my = m.y2 - m.y1;
  const dx = x1 - x0;
  const dy = y1 - y0;
  const den = mx * dy - my * dx; // cross(seg, move)
  if (Math.abs(den) < 1e-9) return -1;
  const u = ((m.x1 - x0) * my - (m.y1 - y0) * mx) / -den;
  const v = ((m.x1 - x0) * dy - (m.y1 - y0) * dx) / -den;
  if (u < 0 || u > 1 || v < 0 || v > 1) return -1;
  return u;
}

/** mirror-segment normal facing against velocity (vx,vy) */
function mirrorNormal(m: Mirror, vx: number, vy: number): [number, number] {
  const mx = m.x2 - m.x1;
  const my = m.y2 - m.y1;
  const ml = Math.hypot(mx, my) || 1;
  let nx = -my / ml;
  let ny = mx / ml;
  if (nx * vx + ny * vy > 0) { nx = -nx; ny = -ny; }
  return [nx, ny];
}

export const reflection: ModeDef = {
  id: 'reflection',
  name: 'Reflection',
  blurb: 'A billiard of light ricochets off mirrors, a spinning rotor or rugged terrain (d − 2(d·n)n), etching its path.',
  interaction: 'mouse',
  schema: [
    { key: 'scene', label: 'Scene', type: 'slider', min: 0, max: 2, step: 1, default: 0, randMin: 0, randMax: 2, hint: '0 chamber · 1 rotor · 2 terrain' },
    { key: 'balls', label: 'Rays', type: 'slider', min: 1, max: 8, step: 1, default: 2, randMin: 1, randMax: 4 },
    { key: 'speed', label: 'Speed', type: 'slider', min: 0.3, max: 2.2, step: 0.05, default: 1, randMin: 0.5, randMax: 1.6, hint: 'velocity scale' },
    { key: 'gravity', label: 'Gravity', type: 'slider', min: 0, max: 1, step: 0.02, default: 0.1, randMin: 0, randMax: 0.45 },
    { key: 'mirrors', label: 'Mirrors', type: 'slider', min: 1, max: 8, step: 1, default: 4, randMin: 2, randMax: 7, hint: 'chamber scene' },
    { key: 'spin', label: 'Rotor spin', type: 'slider', min: -2, max: 2, step: 0.05, default: 0.6, randMin: -1.4, randMax: 1.4, hint: 'rad/s, rotor scene' },
    { key: 'terrainScale', label: 'Terrain scale', type: 'slider', min: 0.5, max: 6, step: 0.1, default: 2.2, randMin: 0.8, randMax: 4.5, hint: 'ruggedness, terrain scene' },
    { key: 'bounceDots', label: 'Bounce stamps', type: 'toggle', default: true },
    { key: 'strokeWeight', label: 'Stroke', type: 'slider', min: 0.4, max: 3, step: 0.1, default: 1 },
    { key: 'trailFade', label: 'Trail fade', type: 'slider', min: 0, max: 60, step: 1, default: 0, randMin: 0, randMax: 8, hint: '0 = etch the path forever' },
  ],

  setup(env: Env) {
    buildScene(env);
    lastFp = fp(env);
    // terrain scene: paint the heightfield profile once so it stays on the page
    if (((env.params.scene as number) | 0) === 2) {
      const s = env.s;
      const freq = env.params.terrainScale as number;
      s.noFill();
      s.stroke(env.palette.ink);
      s.strokeWeight(1.1);
      const stepPx = Math.max(3, env.minDim / 220);
      let px = 0;
      let py = terrainY(env, 0, freq);
      for (let x = stepPx; x <= env.w + stepPx; x += stepPx) {
        const y = terrainY(env, x, freq);
        s.line(px, py, x, y);
        px = x;
        py = y;
      }
    }
  },

  onShapeChange(env: Env) {
    // mirrors are seeded state; rebuild (engine clears the canvas first)
    this.setup(env);
  },

  step(env: Env) {
    const { s, params: p, palette, dt, minDim, mouse, mouseMode, mouseStrength, mouseRadius } = env;

    // scene / population / terrain changed mid-run -> clear + re-seed
    const key = fp(env);
    if (key !== lastFp) {
      const ctx = s.drawingContext as CanvasRenderingContext2D;
      if (env.alpha) ctx.clearRect(0, 0, s.width, s.height);
      else s.background(env.palette.bg);
      this.setup(env);
    }

    const scene = (p.scene as number) | 0;
    const grav = (p.gravity as number) * 620;
    const spd = p.speed as number;
    const maxV = 420 * spd;
    const minV = 70;
    const stampsOn = p.bounceDots as boolean;
    const freq = p.terrainScale as number;

    // rotor: one long mirror spinning around the center
    if (scene === 1) {
      rotorPhase += (p.spin as number) * dt;
      const L = minDim * 0.36;
      const cx = env.w / 2;
      const cy = env.h / 2;
      mirrors = [{
        x1: cx - Math.cos(rotorPhase) * L * 0.5,
        y1: cy - Math.sin(rotorPhase) * L * 0.5,
        x2: cx + Math.cos(rotorPhase) * L * 0.5,
        y2: cy + Math.sin(rotorPhase) * L * 0.5,
      }];
    }

    s.strokeCap('round');
    s.stroke(palette.ink);
    s.strokeWeight(p.strokeWeight as number);
    s.noFill();

    for (const ball of balls) {
      ball.vy += grav * dt;
      ({ vx: ball.vx, vy: ball.vy } = applyMouseForce(ball.vx, ball.vy, ball.x, ball.y, mouse, mouseMode, mouseStrength, mouseRadius));
      // keep velocities sane (the rotor can inject energy, gravity drains it)
      const v0 = Math.hypot(ball.vx, ball.vy) || 1;
      const vC = Math.min(maxV, Math.max(minV, v0));
      ball.vx = (ball.vx / v0) * vC;
      ball.vy = (ball.vy / v0) * vC;

      const px = ball.x;
      const py = ball.y;
      let remain = dt;
      let bounces = 0;

      // advance in sub-legs: each bounce restarts from the hit point with the
      // leftover travel, so fast rays never tunnel through a mirror
      while (bounces < 2 && remain > 1e-5) {
        const nx = ball.x + ball.vx * remain;
        const ny = ball.y + ball.vy * remain;
        let handled = false;

        // static mirrors (chamber scene; rotor uses proximity below)
        if (scene === 0) {
          let bestU = Infinity;
          let bestM: Mirror | null = null;
          for (const m of mirrors) {
            const u = segCrossT(ball.x, ball.y, nx, ny, m);
            if (u >= 0 && u < bestU) { bestU = u; bestM = m; }
          }
          if (bestM) {
            const [rnx, rny] = mirrorNormal(bestM, ball.vx, ball.vy);
            const [nvx, nvy] = reflect(ball.vx, ball.vy, rnx, rny);
            ball.vx = nvx; ball.vy = nvy;
            const hx = ball.x + (nx - ball.x) * bestU;
            const hy = ball.y + (ny - ball.y) * bestU;
            ball.x = hx + rnx * 0.6;
            ball.y = hy + rny * 0.6;
            if (stampsOn) stamp(env, hx, hy, vC);
            remain *= (1 - bestU);
            bounces++;
            handled = true;
          }
        }

        // rugged terrain (scene 2): reflect off the noise heightfield
        if (!handled && scene === 2 && ny > terrainY(env, nx, freq)) {
          const slope = (terrainY(env, nx + 2, freq) - terrainY(env, nx - 2, freq)) / 4;
          const nl = Math.hypot(slope, 1);
          const rnx = slope / nl;   // upward-facing normal (canvas y down)
          const rny = -1 / nl;
          const dot = ball.vx * rnx + ball.vy * rny;
          if (dot < 0) {
            const [nvx, nvy] = reflect(ball.vx, ball.vy, rnx, rny);
            ball.vx = nvx; ball.vy = nvy;
          }
          ball.x = nx;
          ball.y = terrainY(env, nx, freq) - 1.5;
          if (stampsOn) stamp(env, ball.x, ball.y + 1.5, Math.abs(dot));
          remain *= 0.5;
          bounces++;
          handled = true;
        }

        // spinning rotor (scene 1): proximity reflection about the seg normal
        if (!handled && scene === 1 && mirrors.length) {
          const m = mirrors[0];
          const ex = m.x2 - m.x1;
          const ey = m.y2 - m.y1;
          const L2 = ex * ex + ey * ey || 1;
          const tq = Math.max(0, Math.min(1, ((ball.x - m.x1) * ex + (ball.y - m.y1) * ey) / L2));
          const cxq = m.x1 + ex * tq;
          const cyq = m.y1 + ey * tq;
          const ddx = ball.x - cxq;
          const ddy = ball.y - cyq;
          const d = Math.hypot(ddx, ddy);
          if (d < 6) {
            const rnx = ddx / (d || 1);
            const rny = ddy / (d || 1);
            const dot = ball.vx * rnx + ball.vy * rny;
            if (dot < 0) {
              const [nvx, nvy] = reflect(ball.vx, ball.vy, rnx, rny);
              ball.vx = nvx; ball.vy = nvy;
              ball.x = cxq + rnx * 7;
              ball.y = cyq + rny * 7;
              if (stampsOn) stamp(env, ball.x, ball.y, Math.abs(dot));
            }
            bounces++;
            handled = true;
          }
        }

        // walls: clamp to the box and mirror the offending velocity component
        if (!handled) {
          const M = 2;
          if (nx < M) {
            ball.x = M; ball.vx = Math.abs(ball.vx);
            if (stampsOn) stamp(env, M, ny, vC);
            bounces++;
            handled = true;
          } else if (nx > env.w - M) {
            ball.x = env.w - M; ball.vx = -Math.abs(ball.vx);
            if (stampsOn) stamp(env, env.w - M, ny, vC);
            bounces++;
            handled = true;
          } else if (ny < M) {
            ball.y = M; ball.vy = Math.abs(ball.vy);
            if (stampsOn) stamp(env, nx, M, vC);
            bounces++;
            handled = true;
          } else if (ny > env.h - M) {
            ball.y = env.h - M; ball.vy = -Math.abs(ball.vy);
            if (stampsOn) stamp(env, nx, env.h - M, vC);
            bounces++;
            handled = true;
          }
        }

        if (!handled) {
          // free flight for the rest of this frame
          ball.x = nx;
          ball.y = ny;
          remain = 0;
        }
      }

      s.stroke(palette.ink);
      s.line(px, py, ball.x, ball.y);
      vec.seg(px, py, ball.x, ball.y, 0);

      // escaped somehow -> respawn center
      if (
        !isFinite(ball.x) || !isFinite(ball.y) ||
        ball.x < -80 || ball.x > env.w + 80 || ball.y < -80 || ball.y > env.h + 80
      ) {
        const nb = spawnBall(env);
        ball.x = env.w / 2;
        ball.y = env.h / 2;
        ball.vx = nb.vx;
        ball.vy = nb.vy;
      }
    }
  },

  redraw() {
    /* trail mode: the ricochet etches itself */
  },

  renderStyle(): 'trail' {
    return 'trail';
  },
};
