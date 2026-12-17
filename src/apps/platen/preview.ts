// ---------------------------------------------------------------------------
// Platen preview: the sheet of paper on the stage, every pen in its colour
// at its real width, optional pen-up travel, and a plot simulation that
// draws the paths in the order the plotter will.
// ---------------------------------------------------------------------------
import type { Placed } from './pipeline';

export interface PreviewOpts { pen: number; margin: number; travel: boolean; progress: number }

export function drawPreview(canvas: HTMLCanvasElement, placed: Placed | null, o: PreviewOpts) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const cw = Math.round(canvas.clientWidth * dpr), ch = Math.round(canvas.clientHeight * dpr);
  if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
  const g = canvas.getContext('2d')!;
  g.clearRect(0, 0, cw, ch);
  if (!placed) return;
  const pad = 28 * dpr;
  const k = Math.min((cw - 2 * pad) / placed.W, (ch - 2 * pad) / placed.H);
  const ox = (cw - placed.W * k) / 2, oy = (ch - placed.H * k) / 2;
  // the sheet
  g.save();
  g.shadowColor = 'rgba(0,0,0,0.18)';
  g.shadowBlur = 18 * dpr;
  g.shadowOffsetY = 4 * dpr;
  g.fillStyle = '#fdfdfb';
  g.fillRect(ox, oy, placed.W * k, placed.H * k);
  g.restore();
  // printable area
  g.setLineDash([4 * dpr, 4 * dpr]);
  g.strokeStyle = 'rgba(22,119,255,0.35)';
  g.lineWidth = dpr;
  g.strokeRect(ox + o.margin * k, oy + o.margin * k, (placed.W - 2 * o.margin) * k, (placed.H - 2 * o.margin) * k);
  g.setLineDash([]);

  const total = placed.layers.reduce((n, l) => n + l.paths.length, 0);
  let budget = Math.floor(total * o.progress);
  let head: [number, number] | null = null;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  for (const l of placed.layers) {
    if (budget <= 0) break;
    const n = Math.min(l.paths.length, budget);
    budget -= n;
    g.strokeStyle = l.color;
    g.lineWidth = Math.max(0.6 * dpr, o.pen * k);
    g.beginPath();
    for (let i = 0; i < n; i++) {
      const p = l.paths[i];
      g.moveTo(ox + p[0][0] * k, oy + p[0][1] * k);
      for (let j = 1; j < p.length; j++) g.lineTo(ox + p[j][0] * k, oy + p[j][1] * k);
      if (i === n - 1) head = p[p.length - 1];
    }
    g.stroke();
    if (o.travel) {
      g.strokeStyle = 'rgba(255,77,79,0.55)';
      g.lineWidth = 0.7 * dpr;
      g.beginPath();
      let at: [number, number] = [0, 0];
      for (let i = 0; i < n; i++) {
        const p = l.paths[i];
        g.moveTo(ox + at[0] * k, oy + at[1] * k);
        g.lineTo(ox + p[0][0] * k, oy + p[0][1] * k);
        at = p[p.length - 1];
      }
      g.stroke();
    }
  }
  if (o.progress < 1 && head) {
    g.fillStyle = '#ff4d4f';
    g.beginPath();
    g.arc(ox + head[0] * k, oy + head[1] * k, 4 * dpr, 0, Math.PI * 2);
    g.fill();
  }
}
