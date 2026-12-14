// ---------------------------------------------------------------------------
// Shared helpers used by several modes.
// ---------------------------------------------------------------------------
import type { MouseMode, MouseState } from '../types';

/** Add an attract/repel impulse toward/away from the cursor (with falloff). */
export function applyMouseForce(
  vx: number,
  vy: number,
  x: number,
  y: number,
  mouse: MouseState,
  mouseMode: MouseMode,
  strength: number,
  radius: number,
): { vx: number; vy: number } {
  if (mouseMode === 'off' || !mouse.inside) return { vx, vy };
  const dx = mouse.x - x;
  const dy = mouse.y - y;
  const d2 = dx * dx + dy * dy;
  if (d2 > radius * radius || d2 === 0) return { vx, vy };
  const d = Math.sqrt(d2);
  const dir = mouseMode === 'attract' ? 1 : -1;
  const f = dir * strength * (1 - d / radius) * 260;
  return { vx: vx + (dx / d) * f, vy: vy + (dy / d) * f };
}

/** Clamp a number between bounds. */
export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
