// ---------------------------------------------------------------------------
// PLATEN (working name): plotter and print prep.
// Open an SVG from any tool (or any image) and get clean, ordered pen paths
// on a real sheet of paper: images become hatching, squiggles, contours or a
// spiral; SVGs are flattened, simplified, joined and reordered to cut pen-up
// travel. Exports layered SVG in millimetres, one SVG per pen, or G-code.
// ---------------------------------------------------------------------------
import { useEffect, useMemo, useRef, useState } from 'react';
import { DEFAULTS, demoImage, linesOf, place, plotMinutes, sanitize, type Settings, type Source } from './pipeline';
import { drawPreview } from './preview';
import type { Method } from './raster';
import { ShellGroup, ShellItem, ToolShell } from '../../suite/ToolShell';
import { ExportDialog } from '../../suite/ToolWidgets';
import { useToolCommands } from '../../suite/commands';
import type { Command } from '../../ui/CommandPalette';
import { More } from '../../ui/vary';
import { Button, Panel, Segmented, Select, Slider, Switch } from '../../ui/components';
import { IconImage, IconLayers, IconPlay, IconSliders, IconUpload, IconVector, IconCode } from '../../ui/icons';
import { PALETTES, getPalette } from '../../shared/palettes';
import { toast } from '../../shared/toast';
import { useHotkeys } from '../../shared/hotkeys';
import { load, save } from '../../shared/storage';
import { pickFile, saveFile, stampName, downloadsLikelyBlocked } from '../../shared/files';
import { PAPERS, getPaper, svgToPaths, toGcode, toSvg } from '../../shared/plot';
import './platen.css';

const TOOL_ID = 'platen';
type ExportKind = 'svg' | 'zip' | 'gcode';

const METHODS: { id: Method; name: string; blurb: string }[] = [
  { id: 'hatch', name: 'Hatching', blurb: 'Parallel lines, crossing in the darks' },
  { id: 'squiggle', name: 'Squiggle', blurb: 'Scanlines that wiggle with the tone' },
  { id: 'contour', name: 'Contours', blurb: 'Lines of equal tone, like a map' },
  { id: 'spiral', name: 'Spiral', blurb: 'One continuous line from the centre' },
];

const plural = (n: number, w: string) => `${n.toLocaleString()} ${w}${n === 1 ? '' : 's'}`;
const fmtLen = (mm: number) => (mm >= 1000 ? `${(mm / 1000).toFixed(1)} m` : `${Math.round(mm)} mm`);
const fmtMin = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} h ${Math.round(m % 60)} min` : `${Math.max(1, Math.round(m))} min`);

export default function PlatenApp() {
  const [s, setS] = useState<Settings>(() => sanitize(load<unknown>(`${TOOL_ID}:session`, DEFAULTS)));
  const [src, setSrc] = useState<Source>(() => demoImage());
  const [pal, setPal] = useState(() => load('platen:pal', 'paper'));
  const [exportOpen, setExportOpen] = useState(false);
  const [progress, setProgress] = useState(1);
  const [busy, setBusy] = useState(false);
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const update = (patch: Partial<Settings>) => setS((cur) => ({ ...cur, ...patch }));

  useEffect(() => {
    const t = setTimeout(() => save(`${TOOL_ID}:session`, s), 400);
    return () => clearTimeout(t);
  }, [s]);
  useEffect(() => save('platen:pal', pal), [pal]);

  const p = getPalette(pal);
  const inks = useMemo(() => [p.ink, p.accent, '#2F6FDF', '#2F9E44', '#9C36B5'], [p.ink, p.accent]);
  // stage 1: source -> lines (only when the source or the line settings change)
  const lines = useMemo(
    () => linesOf(src, s, inks),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [src, s.method, s.detail, s.spacing, s.angle, s.bands, s.cross, s.amp, s.freq, s.smooth, s.gamma, s.brightness, s.contrast, s.invert, inks],
  );
  // stage 2: placement and cleaning
  const placed = useMemo(
    () => place(lines, s),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [lines, s.paper, s.landscape, s.margin, s.scale, s.offsetX, s.offsetY, s.frame, s.passes, s.rotate, s.simplify, s.join, s.minLen, s.order, s.merge],
  );

  // the preview canvas lives in the stage host; redraw on any change or resize
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const c = document.createElement('canvas');
    host.appendChild(c);
    canvasRef.current = c;
    return () => { c.remove(); canvasRef.current = null; };
  }, []);
  const [, force] = useState(0);
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const ro = new ResizeObserver(() => force((n) => n + 1));
    ro.observe(host);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    if (canvasRef.current) drawPreview(canvasRef.current, placed, { pen: s.pen, margin: s.margin, travel: s.travel, progress });
  });

  // plot simulation
  const simulate = () => {
    const start = performance.now();
    const ms = 4000;
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / ms);
      setProgress(t);
      if (t < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  };

  // ---- opening files ----
  const openBlob = async (f: File) => {
    setBusy(true);
    try {
      if (f.type === 'image/svg+xml' || /\.svg$/i.test(f.name)) {
        const text = await f.text();
        const r = svgToPaths(text);
        const n = r.layers.reduce((a, l) => a + l.paths.length, 0);
        if (!n) { toast('No drawable shapes in that SVG', 'error'); return; }
        setSrc({ kind: 'svg', name: f.name, w: r.width, h: r.height, layers: r.layers });
        toast(`${plural(n, 'path')} in ${plural(r.layers.length, 'colour')}`, 'success');
      } else if (f.type.startsWith('image/')) {
        const bmp = await createImageBitmap(f);
        setSrc({ kind: 'image', name: f.name, img: bmp, w: bmp.width, h: bmp.height });
      } else toast('Open an SVG or an image (PNG, JPG, WebP)', 'error');
    } catch (e) {
      toast(`Could not read that file: ${(e as Error).message}`, 'error');
    } finally {
      setBusy(false);
    }
  };
  const open = async () => { const f = await pickFile('.svg,image/svg+xml,image/png,image/jpeg,image/webp'); if (f) await openBlob(f); };
  const onDrop = (e: React.DragEvent) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) void openBlob(f); };

  // ---- export ----
  const exportNow = async (kind: ExportKind) => {
    setExportOpen(false);
    if (downloadsLikelyBlocked()) toast('Downloads may be blocked in this embedded preview. Open Resonance in its own tab to save files.', 'error', 5000);
    const base = `platen_${src.name.replace(/\.[^.]+$/, '')}`;
    const doc = (layers = placed.layers) => toSvg({ width: placed.W, height: placed.H, unit: 'mm', strokeWidth: s.pen, background: null, layers, title: `${src.name}, Resonance Platen` });
    if (kind === 'svg') {
      if (await saveFile(new Blob([doc()], { type: 'image/svg+xml' }), stampName(base, 'svg'))) toast('Layered SVG saved', 'success');
    } else if (kind === 'zip') {
      const { default: JSZip } = await import('jszip');
      const zip = new JSZip();
      placed.layers.forEach((l, i) => zip.file(`${String(i + 1).padStart(2, '0')}_${l.name.replace(/\W+/g, '-')}.svg`, doc([l])));
      placed.layers.forEach((l, i) => zip.file(`${String(i + 1).padStart(2, '0')}_${l.name.replace(/\W+/g, '-')}.gcode`, toGcode(l.paths, { penUp: s.penUp, penDown: s.penDown, feed: s.drawSpeed * 60, travel: s.travelSpeed * 60, flipY: placed.H })));
      const blob = await zip.generateAsync({ type: 'blob' });
      if (await saveFile(blob, stampName(base, 'zip'))) toast(`${placed.layers.length} pens saved as SVG and G-code`, 'success');
    } else {
      const paths = placed.layers.flatMap((l) => l.paths);
      if (await saveFile(new Blob([toGcode(paths, { penUp: s.penUp, penDown: s.penDown, feed: s.drawSpeed * 60, travel: s.travelSpeed * 60, flipY: placed.H })], { type: 'text/plain' }), stampName(base, 'gcode'))) toast('G-code saved', 'success');
    }
  };

  useHotkeys({
    o: () => void open(),
    space: simulate,
    t: () => update({ travel: !s.travel }),
    l: () => update({ landscape: !s.landscape }),
    s: () => void exportNow('svg'),
    x: () => setExportOpen(true),
    '1': () => update({ method: 'hatch' }),
    '2': () => update({ method: 'squiggle' }),
    '3': () => update({ method: 'contour' }),
    '4': () => update({ method: 'spiral' }),
  }, !exportOpen);

  const commands = useMemo<Command[]>(() => [
    { id: 'pl:open', group: 'Platen', label: 'Open an SVG or image', keywords: 'import file load', kbd: 'O', run: () => void open() },
    { id: 'pl:demo', group: 'Platen', label: 'Back to the demo picture', run: () => setSrc(demoImage()) },
    { id: 'pl:sim', group: 'Platen', label: 'Simulate the plot', keywords: 'preview animate', kbd: 'Space', run: simulate },
    { id: 'pl:travel', group: 'Platen', label: 'Show or hide pen-up travel', kbd: 'T', run: () => setS((c) => ({ ...c, travel: !c.travel })) },
    { id: 'pl:svg', group: 'Export', label: 'Save layered SVG', kbd: 'S', run: () => void exportNow('svg') },
    { id: 'pl:export', group: 'Export', label: 'Export (SVG, per-pen ZIP, G-code)', kbd: 'X', run: () => setExportOpen(true) },
    ...METHODS.map((m, i) => ({ id: `pl:m:${m.id}`, group: 'Image to lines', label: m.name, keywords: m.blurb, kbd: String(i + 1), run: () => setS((c) => ({ ...c, method: m.id })) })),
    ...PAPERS.map((pp) => ({ id: `pl:p:${pp.id}`, group: 'Paper', label: `Paper: ${pp.name}`, run: () => setS((c) => ({ ...c, paper: pp.id })) })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [src, placed]);
  useToolCommands(commands);

  const pp = getPaper(s.paper);
  const isImage = src.kind === 'image';
  const saved = placed.before.travel > 0 ? Math.round((1 - placed.after.travel / placed.before.travel) * 100) : 0;

  const toolbar = (
    <>
      <Button variant="primary" icon={<IconUpload />} tip="Open an SVG or image (O)" onClick={() => void open()} disabled={busy}>Open</Button>
      <Button icon={<IconPlay />} tip="Simulate the plot (Space)" onClick={simulate}>Simulate</Button>
      <span className="divider-v hide-sm" />
      <Button variant="text" active={s.travel} tip="Show pen-up travel (T)" onClick={() => update({ travel: !s.travel })}>Travel</Button>
      <span className="gap" />
      <span className="t-tertiary t-sm hide-sm">{src.name}</span>
    </>
  );

  return (
    <ToolShell
      toolId={TOOL_ID}
      className="platen"
      hostRef={hostRef}
      hotkeys={!exportOpen}
      onExport={() => setExportOpen(true)}
      toolbar={toolbar}
      stageExtra={<div className="pl-drop" onDragOver={(e) => e.preventDefault()} onDrop={onDrop} />}
      left={{
        label: 'Source',
        content: (
          <div className="tshell-list" style={{ paddingTop: 8 }}>
            <ShellGroup title="Source">
              <ShellItem on name={src.kind === 'svg' ? 'Vector' : 'Image'} blurb={`${src.name} · ${Math.round(src.w)}×${Math.round(src.h)}`} onClick={() => void open()} />
              <p className="t-tertiary t-sm" style={{ padding: '4px 12px', margin: 0 }}>Drop an SVG from Sketchbook, Tessera, Pendula or Morphogen on the stage, or any PNG or JPG.</p>
            </ShellGroup>
            {isImage ? (
              <ShellGroup title="Image to lines">
                {METHODS.map((m, i) => <ShellItem key={m.id} on={s.method === m.id} code={String(i + 1)} name={m.name} blurb={m.blurb} onClick={() => update({ method: m.id })} />)}
              </ShellGroup>
            ) : null}
            <ShellGroup title="Pens">
              {placed.layers.map((l) => (
                <div key={l.name} className="pl-pen">
                  <i style={{ background: l.color }} />
                  <span>{l.name}</span>
                  <span className="t-mono t-sm t-tertiary">{plural(l.paths.length, 'path')}</span>
                </div>
              ))}
            </ShellGroup>
          </div>
        ),
        foot: <><span className="kbd">O</span> open · <span className="kbd">Space</span> simulate · <span className="kbd">T</span> travel</>,
      }}
      right={{
        label: 'Inspector',
        title: `${pp.name}${s.landscape ? ' landscape' : ''}`,
        sub: `${Math.round(placed.W)}×${Math.round(placed.H)} mm · ${fmtLen(placed.after.draw)} of line · about ${fmtMin(plotMinutes(placed.after, s))}`,
        content: (
          <>
            {isImage ? (
              <Panel title="Lines" icon={<IconSliders />}>
                <Slider label="Line spacing" value={s.spacing} min={1.5} max={20} step={0.1} onChange={(v) => update({ spacing: v })} format={(v) => `${v.toFixed(1)} px`} hint="In image pixels at the detail below." />
                <Slider noVary label="Detail" value={s.detail} min={120} max={900} step={10} onChange={(v) => update({ detail: v })} format={(v) => `${v} px`} />
                {s.method === 'hatch' || s.method === 'contour' ? <Slider label={s.method === 'hatch' ? 'Tone bands' : 'Levels'} value={s.bands} min={1} max={5} step={1} onChange={(v) => update({ bands: v })} hint="Each band is its own pen." /> : null}
                {s.method === 'hatch' ? (
                  <>
                    <Slider label="Angle" value={s.angle} min={0} max={180} step={1} onChange={(v) => update({ angle: v })} format={(v) => `${Math.round(v)}°`} />
                    <Switch label="Cross-hatch" checked={s.cross} onChange={(cross) => update({ cross })} hint="Darker bands cross at new angles; off, they fill in between." />
                  </>
                ) : null}
                {s.method === 'squiggle' || s.method === 'spiral' ? (
                  <>
                    <Slider label="Wiggle" value={s.amp} min={0} max={1.5} step={0.01} onChange={(v) => update({ amp: v })} />
                    <Slider label="Wiggle frequency" value={s.freq} min={0.2} max={4} step={0.05} onChange={(v) => update({ freq: v })} format={(v) => `${v.toFixed(2)}×`} />
                  </>
                ) : null}
                <Slider label="Brightness" value={s.brightness} min={-1} max={1} step={0.01} onChange={(v) => update({ brightness: v })} />
                <Slider label="Contrast" value={s.contrast} min={0.3} max={3} step={0.01} onChange={(v) => update({ contrast: v })} />
                <More>
                  <Slider label="Tone curve" value={s.gamma} min={0.3} max={3} step={0.01} onChange={(v) => update({ gamma: v })} format={(v) => v.toFixed(2)} hint="Below 1 darkens mid tones (more lines); above 1 keeps only the deep shadows." />
                  <Slider label="Soften" value={s.smooth} min={0} max={6} step={1} onChange={(v) => update({ smooth: v })} format={(v) => (v ? `${v} px` : 'Off')} hint="Blurs the image first, for calmer, longer lines." />
                  <Switch label="Invert" checked={s.invert} onChange={(invert) => update({ invert })} />
                </More>
              </Panel>
            ) : null}
            <Panel title="Paper" icon={<IconImage />}>
              <Select label="Size" value={s.paper} onChange={(paper) => update({ paper })} options={PAPERS.map((x) => ({ value: x.id, label: `${x.name} (${Math.round(x.w)}×${Math.round(x.h)} mm)` }))} />
              <Switch label="Landscape" checked={s.landscape} onChange={(landscape) => update({ landscape })} />
              <Switch label="Rotate artwork 90°" checked={s.rotate} onChange={(rotate) => update({ rotate })} />
              <Slider noVary label="Margin" value={s.margin} min={0} max={50} step={1} onChange={(v) => update({ margin: v })} format={(v) => `${v} mm`} />
              <Slider noVary label="Scale" value={s.scale} min={0.1} max={1} step={0.01} onChange={(v) => update({ scale: v })} format={(v) => `${Math.round(v * 100)}%`} hint="100% fills the printable area." />
              <More>
                <Slider noVary label="Move across" value={s.offsetX} min={-100} max={100} step={1} onChange={(v) => update({ offsetX: v })} format={(v) => `${v} mm`} />
                <Slider noVary label="Move down" value={s.offsetY} min={-100} max={100} step={1} onChange={(v) => update({ offsetY: v })} format={(v) => `${v} mm`} hint="Anything past the margin is clipped." />
                <Switch label="Border at the margin" checked={s.frame} onChange={(frame) => update({ frame })} />
              </More>
            </Panel>
            <Panel title="Clean up" icon={<IconVector />} defaultOpen={false}>
              <Slider noVary label="Simplify" value={s.simplify} min={0} max={0.5} step={0.01} onChange={(v) => update({ simplify: v })} format={(v) => `${v.toFixed(2)} mm`} hint="Drops points that bend the line less than this." />
              <Slider noVary label="Join ends" value={s.join} min={0} max={2} step={0.05} onChange={(v) => update({ join: v })} format={(v) => `${v.toFixed(2)} mm`} hint="Merges paths whose ends nearly touch, so the pen stays down." />
              <Slider noVary label="Drop specks" value={s.minLen} min={0} max={5} step={0.1} onChange={(v) => update({ minLen: v })} format={(v) => `${v.toFixed(1)} mm`} />
              <Switch label="Reorder to cut travel" checked={s.order} onChange={(order) => update({ order })} hint={s.order && saved > 0 ? `Pen-up travel ${saved}% shorter: ${fmtLen(placed.before.travel)} down to ${fmtLen(placed.after.travel)}.` : 'Nearest-next ordering, drawing paths either way round.'} />
            </Panel>
            <Panel title="Pens" icon={<IconLayers />}>
              <Slider noVary label="Pen width" value={s.pen} min={0.1} max={2} step={0.05} onChange={(v) => update({ pen: v })} format={(v) => `${v.toFixed(2)} mm`} hint="The preview draws at this width, so you can see where lines will merge." />
              <Slider noVary label="Passes" value={s.passes} min={1} max={4} step={1} onChange={(v) => update({ passes: v })} format={(v) => `${v}×`} hint="Draws each line again for darker, more even ink. Multiplies the plot time." />
              <Switch label="One pen for everything" checked={s.merge} onChange={(merge) => update({ merge })} />
              {isImage ? (
                <div className="field">
                  <div className="field-head"><span className="field-label">Ink colours</span></div>
                  <Segmented value={pal} onChange={setPal} label="Ink palette" options={PALETTES.slice(0, 4).map((x) => ({ value: x.id, label: x.name }))} />
                </div>
              ) : <p className="field-hint">Pens come from the SVG's own colours.</p>}
            </Panel>
            <Panel title="Plotter" icon={<IconCode />} defaultOpen={false}>
              <Slider noVary label="Draw speed" value={s.drawSpeed} min={5} max={200} step={1} onChange={(v) => update({ drawSpeed: v })} format={(v) => `${v} mm/s`} />
              <Slider noVary label="Travel speed" value={s.travelSpeed} min={10} max={500} step={5} onChange={(v) => update({ travelSpeed: v })} format={(v) => `${v} mm/s`} />
              <div className="field">
                <div className="field-head"><span className="field-label">Pen up / down G-code</span></div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <input className="input t-mono" aria-label="Pen up command" value={s.penUp} onChange={(e) => update({ penUp: e.target.value })} />
                  <input className="input t-mono" aria-label="Pen down command" value={s.penDown} onChange={(e) => update({ penDown: e.target.value })} />
                </div>
                <span className="field-hint">Servo plotters often use M3 S… ; Z-axis plotters G0 Z5 and G1 Z0.</span>
              </div>
            </Panel>
          </>
        ),
      }}
      status={{
        name: plural(placed.after.paths, 'path'),
        blurb: `${fmtLen(placed.after.draw)} drawing · ${fmtLen(placed.after.travel)} travel`,
        meta: `≈ ${fmtMin(plotMinutes(placed.after, s))} at ${s.drawSpeed} mm/s`,
      }}
    >
      <ExportDialog<ExportKind>
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        onExport={(k) => void exportNow(k)}
        formats={[
          { kind: 'svg', label: 'Layered SVG', desc: 'Millimetres, one Inkscape layer per pen. For AxiDraw, vpype and most plotters.', icon: <IconVector /> },
          { kind: 'zip', label: 'One file per pen', desc: 'A ZIP with an SVG and G-code for each pen, for pen swaps.', icon: <IconLayers /> },
          { kind: 'gcode', label: 'G-code', desc: 'Every pen in one program, for GRBL-style plotters.', icon: <IconCode /> },
        ]}
        options={(k) => (
          <p className="field-hint">
            {Math.round(placed.W)}×{Math.round(placed.H)} mm · {placed.layers.length} pen{placed.layers.length > 1 ? 's' : ''} · {placed.after.paths.toLocaleString()} paths · {fmtLen(placed.after.draw)} of line.
            {k === 'gcode' || k === 'zip' ? ` Pen up "${s.penUp}", down "${s.penDown}", origin at the bottom left. Check these against your machine before plotting.` : ''}
          </p>
        )}
      />
    </ToolShell>
  );
}
