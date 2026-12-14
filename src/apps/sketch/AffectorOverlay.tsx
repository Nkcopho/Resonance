// ---------------------------------------------------------------------------
// Affector overlay: outlines and handles drawn as SVG over the Sketchbook
// canvas. It is DOM, not canvas, so it never shows up in exports.
//
//   drag the body      move
//   square handle      resize (radius, half width or line end)
//   diamond handle     thickness / height
//   round handle       rotate (box); a line's end handle rotates as well
// ---------------------------------------------------------------------------
import { useRef } from 'react';
import { kindLabel, type Affector } from './engine/affectors';

type DragKind = 'move' | 'size' | 'span' | 'rot';

interface Props {
  list: Affector[];
  selected: string | null;
  w: number;
  h: number;
  visible: boolean;
  onSelect(id: string | null): void;
  onChange(id: string, patch: Partial<Affector>): void;
  /** fired once when a drag starts, so the caller can keep one undo step */
  onDragStart?(): void;
}

export function AffectorOverlay({ list, selected, w, h, visible, onSelect, onChange, onDragStart }: Props) {
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<{ id: string; kind: DragKind; ox: number; oy: number; a: Affector } | null>(null);
  const minDim = Math.min(w, h);

  const local = (e: React.PointerEvent) => {
    const r = svgRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const start = (e: React.PointerEvent, a: Affector, kind: DragKind) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const p = local(e);
    drag.current = { id: a.id, kind, ox: p.x, oy: p.y, a: { ...a } };
    svgRef.current?.setPointerCapture(e.pointerId);
    onSelect(a.id);
    onDragStart?.();
  };

  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const p = local(e);
    const a = d.a;
    const cx = a.x * w;
    const cy = a.y * h;
    if (d.kind === 'move') {
      onChange(d.id, { x: a.x + (p.x - d.ox) / w, y: a.y + (p.y - d.oy) / h });
      return;
    }
    const dx = p.x - cx;
    const dy = p.y - cy;
    const rad = (a.rot * Math.PI) / 180;
    const lx = dx * Math.cos(rad) + dy * Math.sin(rad);
    const ly = -dx * Math.sin(rad) + dy * Math.cos(rad);
    if (d.kind === 'size') {
      if (a.shape === 'line') {
        // a line's end handle sets both its length and its angle
        onChange(d.id, { size: Math.max(0.02, Math.hypot(dx, dy) / minDim), rot: Math.round((Math.atan2(dy, dx) * 180) / Math.PI) });
      } else {
        const r = a.shape === 'box' ? Math.abs(lx) : Math.hypot(dx, dy);
        onChange(d.id, { size: Math.max(0.02, r / minDim) });
      }
    } else if (d.kind === 'span') {
      const r = a.shape === 'ring' ? Math.hypot(dx, dy) - a.size * minDim : Math.abs(ly);
      onChange(d.id, { span: Math.max(0.008, Math.abs(r) / minDim) });
    } else {
      // rotate handle sits above the box: angle of the pointer, minus 90°
      let deg = (Math.atan2(dy, dx) * 180) / Math.PI + 90;
      if (e.shiftKey) deg = Math.round(deg / 15) * 15;
      onChange(d.id, { rot: Math.round(((deg + 540) % 360) - 180) });
    }
  };

  const end = (e: React.PointerEvent) => {
    if (!drag.current) return;
    drag.current = null;
    try { svgRef.current?.releasePointerCapture(e.pointerId); } catch { /* not captured */ }
  };

  if (!visible || w <= 0 || h <= 0) return null;

  return (
    <svg
      ref={svgRef}
      className="aff-overlay"
      width={w}
      height={h}
      viewBox={`0 0 ${w} ${h}`}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
      aria-hidden="true"
    >
      {list.map((a) => {
        const on = a.id === selected;
        const R = a.size * minDim;
        const S = a.span * minDim;
        const body = (cls: string) => {
          if (a.shape === 'circle') return <circle className={cls} r={R} />;
          if (a.shape === 'box') return <rect className={cls} x={-R} y={-S} width={R * 2} height={S * 2} rx={2} />;
          if (a.shape === 'line') return <rect className={cls} x={-R - S} y={-S} width={(R + S) * 2} height={S * 2} rx={S} />;
          return (
            <>
              <circle className={cls} r={R + S} />
              <circle className={cls} r={Math.max(1, R - S)} />
            </>
          );
        };
        return (
          <g key={a.id} transform={`translate(${a.x * w} ${a.y * h}) rotate(${a.rot})`} className={`aff${on ? ' on' : ''}`}>
            {/* hit area: the whole shape (a ring is grabbed by its band) */}
            {a.shape === 'ring' ? (
              <circle className="aff-hit" r={R} fill="none" strokeWidth={Math.max(12, S * 2)} onPointerDown={(e) => start(e, a, 'move')} />
            ) : (
              <g className="aff-hit-fill" onPointerDown={(e) => start(e, a, 'move')}>{body('aff-hitshape')}</g>
            )}
            <g className="aff-halo">{body('')}</g>
            <g className="aff-line">{body('')}</g>
            {a.shape === 'line' ? <line className="aff-spine" x1={-R} y1={0} x2={R} y2={0} /> : null}
            {a.shape === 'ring' ? <circle className="aff-spine" r={R} /> : null}
            <g transform={`rotate(${-a.rot})`}>
              <text className="aff-label" y={a.shape === 'line' || a.shape === 'box' ? -Math.max(S, 6) - 8 : -(a.shape === 'ring' ? R + S : R) - 8}>
                {kindLabel(a.kind)}
              </text>
            </g>
            {on ? (
              <>
                <rect className="aff-handle" x={R - 5} y={-5} width={10} height={10} onPointerDown={(e) => start(e, a, 'size')} />
                {a.shape !== 'circle' ? (
                  <rect
                    className="aff-handle diamond"
                    x={-4.5}
                    y={(a.shape === 'ring' ? -(R + S) : -S) - 4.5}
                    width={9}
                    height={9}
                    transform={`rotate(45 0 ${a.shape === 'ring' ? -(R + S) : -S})`}
                    onPointerDown={(e) => start(e, a, 'span')}
                  />
                ) : null}
                {a.shape === 'box' ? (
                  <>
                    <line className="aff-stem" x1={0} y1={-S} x2={0} y2={-S - 22} />
                    <circle className="aff-handle round" cy={-S - 26} r={5} onPointerDown={(e) => start(e, a, 'rot')} />
                  </>
                ) : null}
              </>
            ) : null}
          </g>
        );
      })}
    </svg>
  );
}
