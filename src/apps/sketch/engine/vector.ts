// ---------------------------------------------------------------------------
// VECTOR RECORDER
// Modes push lightweight primitives (segments / polylines / circles) into
// this singleton right next to their p5 draw calls. It stays inert (single
// boolean check) until the engine calls begin() for an SVG capture, then it
// accumulates geometry and renders a pen-plotter-friendly SVG:
//   - one <g> layer per color: "ink" and "accent" (vpype maps layers to pens)
//   - no background rect unless explicitly requested
//   - round line caps/joins, coordinates rounded to 0.01px
// ---------------------------------------------------------------------------
export type VLayer = 0 | 1; // 0 = ink, 1 = accent

interface Prim {
  kind: 'seg' | 'poly' | 'circle';
  /** seg: [x1,y1,x2,y2] · poly: flat [x0,y0,x1,y1,...] */
  pts: number[];
  x: number;
  y: number;
  r: number;
  layer: VLayer;
  fill: boolean;
}

const MAX_PRIMS = 800_000; // safety valve so a long capture can't eat the tab

function fmt(n: number): string {
  return String(Math.round(n * 100) / 100);
}

class VectorRecorder {
  active = false;
  ink = '#141414';
  accent = '#E03131';
  private prims: Prim[] = [];

  begin(ink: string, accent: string) {
    this.ink = ink;
    this.accent = accent;
    this.prims = [];
    this.active = true;
  }

  end() {
    this.active = false;
  }

  count(): number {
    return this.prims.length;
  }

  seg(x1: number, y1: number, x2: number, y2: number, layer: VLayer = 0) {
    if (!this.active || this.prims.length >= MAX_PRIMS) return;
    this.prims.push({ kind: 'seg', pts: [x1, y1, x2, y2], x: 0, y: 0, r: 0, layer, fill: false });
  }

  poly(pts: number[], layer: VLayer = 0) {
    if (!this.active || pts.length < 4 || this.prims.length >= MAX_PRIMS) return;
    this.prims.push({ kind: 'poly', pts, x: 0, y: 0, r: 0, layer, fill: false });
  }

  circle(x: number, y: number, r: number, layer: VLayer = 0, fill = false) {
    if (!this.active || this.prims.length >= MAX_PRIMS) return;
    this.prims.push({ kind: 'circle', pts: [], x, y, r, layer, fill });
  }

  /** serialize to a standalone SVG string; bg rect only when requested */
  toSVG(w: number, h: number, bg: string | null): string {
    const parts: string[] = [];
    parts.push(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">`,
    );
    if (bg) parts.push(`<rect width="${w}" height="${h}" fill="${bg}"/>`);
    const layers: { id: string; layer: VLayer }[] = [
      { id: 'ink', layer: 0 },
      { id: 'accent', layer: 1 },
    ];
    for (const L of layers) {
      const color = L.layer === 0 ? this.ink : this.accent;
      parts.push(
        `<g id="${L.id}" stroke="${color}" fill="none" stroke-width="1" stroke-linecap="round" stroke-linejoin="round">`,
      );
      for (const pr of this.prims) {
        if (pr.layer !== L.layer) continue;
        if (pr.kind === 'circle') {
          const f = pr.fill ? ` fill="${color}" stroke="none"` : '';
          parts.push(`<circle cx="${fmt(pr.x)}" cy="${fmt(pr.y)}" r="${fmt(Math.max(0.2, pr.r))}"${f}/>`);
        } else {
          const pts = pr.pts;
          let d = `M${fmt(pts[0])} ${fmt(pts[1])}`;
          for (let i = 2; i < pts.length; i += 2) d += `L${fmt(pts[i])} ${fmt(pts[i + 1])}`;
          parts.push(`<path d="${d}"/>`);
        }
      }
      parts.push('</g>');
    }
    parts.push('</svg>');
    return parts.join('');
  }
}

export const vec = new VectorRecorder();
