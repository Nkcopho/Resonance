// ---------------------------------------------------------------------------
// Export: one dialog for every format. Pick the format on the left, tune its
// options, see the estimated output, start. Frames are captured live from
// the running art, so the tab must stay visible while it renders.
// ---------------------------------------------------------------------------
import { useEffect, useState } from 'react';
import { CONFIG, cfgCapture, type CaptureKind } from './engine/config';
import { Button, Modal, Segmented, Slider, Switch } from '../../ui/components';
import { IconFilm, IconImage, IconLayers, IconVector } from '../../ui/icons';

export type ExportKind = 'still' | CaptureKind;

export interface ExportStart {
  kind: ExportKind;
  fps: number;
  seconds: number;
  scale: number;
  bg?: boolean;
}

const FORMATS: { kind: ExportKind; label: string; desc: string; icon: React.ReactNode }[] = [
  { kind: 'still', label: 'PNG still', desc: 'The current frame, supersampled.', icon: <IconImage /> },
  { kind: 'svg', label: 'SVG vector', desc: 'Layered ink and accent paths for plotters and Illustrator.', icon: <IconVector /> },
  { kind: 'video', label: 'Video', desc: 'Records the live canvas as WebM.', icon: <IconFilm /> },
  { kind: 'gif', label: 'GIF loop', desc: 'A looping clip for sharing anywhere.', icon: <IconFilm /> },
  { kind: 'sequence', label: 'PNG frames', desc: 'Numbered frames in a ZIP for After Effects or Blender.', icon: <IconLayers /> },
];

export function ExportModal({ open, initial, onClose, onStart, canvasSize, isTrail, svgBlocked, alpha }: {
  open: boolean;
  initial: ExportKind;
  onClose: () => void;
  onStart: (o: ExportStart) => void;
  canvasSize: { w: number; h: number };
  isTrail: boolean;
  svgBlocked: string | null;
  alpha: boolean;
}) {
  const [kind, setKind] = useState<ExportKind>(initial);
  const [fps, setFps] = useState(24);
  const [seconds, setSeconds] = useState(3);
  const [scale, setScale] = useState(0.75);
  const [stillScale, setStillScale] = useState<number>(CONFIG.capture.defaultStillScale);
  const [bg, setBg] = useState(true);

  // reset per-format defaults when the format changes
  useEffect(() => { if (open) setKind(initial); }, [open, initial]);
  useEffect(() => {
    if (kind === 'still') return;
    const c = cfgCapture(kind);
    setFps(c.defaultFps);
    setSeconds(c.defaultSeconds);
    setScale(c.defaultScale);
  }, [kind]);

  const cfg = kind === 'still' ? null : cfgCapture(kind);
  const d = CONFIG.pixelDensity;
  const showFps = kind === 'gif' || kind === 'sequence' || kind === 'video';
  const showDuration = kind === 'gif' || kind === 'sequence' || kind === 'video' || (kind === 'svg' && isTrail);
  const showScale = kind === 'gif' || kind === 'sequence';
  const frames = cfg ? Math.min(Math.round(fps * seconds), cfg.maxFrames || Number.MAX_SAFE_INTEGER) : 1;

  let outW = canvasSize.w * d;
  let outH = canvasSize.h * d;
  if (kind === 'still') { outW *= stillScale; outH *= stillScale; }
  if (showScale) { outW = Math.round(canvasSize.w * scale); outH = Math.round(canvasSize.h * scale); }
  if (kind === 'svg') { outW = canvasSize.w; outH = canvasSize.h; }

  const blocked = kind === 'svg' ? svgBlocked : null;
  const start = () => onStart({ kind, fps, seconds, scale: kind === 'still' ? stillScale : scale, bg });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Export"
      width={640}
      footer={
        <>
          <span className="t-tertiary t-sm" style={{ marginRight: 'auto', alignSelf: 'center' }}>
            {kind === 'svg' ? 'Vector' : `${Math.round(outW)} × ${Math.round(outH)} px`}
            {frames > 1 ? ` · ${frames} frames` : ''}
            {alpha && (kind === 'still' || kind === 'sequence') ? ' · transparent' : ''}
          </span>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={start} disabled={!!blocked}>
            {kind === 'still' || (kind === 'svg' && !isTrail) ? 'Save' : 'Start capture'}
          </Button>
        </>
      }
    >
      <div className="export-grid">
        <div className="export-formats" role="radiogroup" aria-label="Format">
          {FORMATS.map((f) => (
            <button
              key={f.kind}
              type="button"
              role="radio"
              aria-checked={kind === f.kind}
              className={`export-format${kind === f.kind ? ' on' : ''}`}
              onClick={() => setKind(f.kind)}
            >
              {f.icon}
              <span>
                <b>{f.label}</b>
                <small>{f.desc}</small>
              </span>
            </button>
          ))}
        </div>
        <div className="export-opts">
          {kind === 'still' ? (
            <div className="field">
              <div className="field-head"><span className="field-label">Resolution</span></div>
              <Segmented
                value={String(stillScale)}
                onChange={(v) => setStillScale(Number(v))}
                options={CONFIG.capture.stillScales.map((s) => ({ value: String(s), label: s === 1 ? 'Native 2×' : `${s * 2}×` }))}
              />
              <span className="field-hint">Native is crisp. Larger sizes are upscaled smoothly for print.</span>
            </div>
          ) : null}
          {showFps && cfg ? (
            <div className="field">
              <div className="field-head"><span className="field-label">Frame rate</span></div>
              <Segmented
                value={String(fps)}
                onChange={(v) => setFps(Number(v))}
                options={cfg.fpsOptions.map((f) => ({ value: String(f), label: `${f} fps` }))}
              />
            </div>
          ) : null}
          {showDuration && cfg ? (
            <Slider label="Duration (seconds)" value={seconds} min={cfg.secondsMin} max={cfg.secondsMax} step={1} onChange={setSeconds} />
          ) : null}
          {showScale && cfg ? (
            <div className="field">
              <div className="field-head"><span className="field-label">Size</span></div>
              <Segmented
                value={String(scale)}
                onChange={(v) => setScale(Number(v))}
                options={cfg.scaleOptions.map((s) => ({ value: String(s), label: `${Math.round(s * 100)}%` }))}
              />
            </div>
          ) : null}
          {kind === 'svg' ? (
            <>
              <Switch label="Include background" checked={bg} onChange={setBg} hint="Off gives bare paths, which is what plotters want." />
              <p className="field-hint">
                {isTrail
                  ? 'This generator draws over time, so its paths are traced while it plays for the duration you set.'
                  : 'This generator redraws every frame, so the current frame is captured.'}
              </p>
            </>
          ) : null}
          {kind !== 'still' && kind !== 'svg' ? (
            <p className="field-hint">Frames are grabbed live while the art plays. Keep this tab visible until it finishes.</p>
          ) : null}
          {blocked ? <p className="export-warn">{blocked}</p> : null}
        </div>
      </div>
    </Modal>
  );
}
