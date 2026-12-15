// ---------------------------------------------------------------------------
// Inspector widgets every native tool shares: the palette picker and the
// export dialog (formats on the left, that format's options on the right).
// ---------------------------------------------------------------------------
import { useEffect, useState, type ReactNode } from 'react';
import { Button, Modal } from '../ui/components';
import { IconDownload } from '../ui/icons';
import { PALETTES } from '../shared/palettes';

export function PaletteSwatches({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  return (
    <div className="tshell-swatches" role="radiogroup" aria-label="Palette">
      {PALETTES.map((p) => (
        <button
          key={p.id}
          type="button"
          role="radio"
          aria-checked={p.id === value}
          className={`tshell-swatch${p.id === value ? ' on' : ''}`}
          onClick={() => onChange(p.id)}
          title={p.name}
        >
          <span className="sw" style={{ background: p.bg }}>
            <i style={{ background: p.ink }} />
            <i style={{ background: p.accent }} />
          </span>
          <span className="sw-name">{p.name}</span>
        </button>
      ))}
    </div>
  );
}

export interface ExportFormat<K extends string> {
  kind: K;
  label: string;
  desc: string;
  icon: ReactNode;
  disabled?: boolean;
}

/** the suite export dialog: pick a format, set its options, export */
export function ExportDialog<K extends string>({ open, onClose, formats, options, onExport, action = 'Export' }: {
  open: boolean;
  onClose: () => void;
  formats: ExportFormat<K>[];
  /** the selected format's options */
  options: (kind: K) => ReactNode;
  onExport: (kind: K) => void;
  action?: string;
}) {
  const first = formats.find((f) => !f.disabled)?.kind ?? formats[0].kind;
  const [kind, setKind] = useState<K>(first);
  useEffect(() => {
    if (formats.find((f) => f.kind === kind)?.disabled) setKind(first);
  }, [formats, kind, first]);
  return (
    <Modal
      title="Export"
      open={open}
      onClose={onClose}
      width={640}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" icon={<IconDownload />} onClick={() => onExport(kind)}>{action}</Button>
        </>
      }
    >
      <div className="tshell-export">
        <div className="tshell-export-formats">
          {formats.map((f) => (
            <button key={f.kind} type="button" disabled={f.disabled} className={`tshell-export-format${kind === f.kind ? ' on' : ''}`} onClick={() => setKind(f.kind)} aria-pressed={kind === f.kind}>
              {f.icon}
              <span><b>{f.label}</b><small>{f.desc}</small></span>
            </button>
          ))}
        </div>
        <div className="tshell-export-opts">{options(kind)}</div>
      </div>
    </Modal>
  );
}

/** "0:07" for recordings */
export const clock = (ms: number) => {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
