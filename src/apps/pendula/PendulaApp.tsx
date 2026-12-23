// ---------------------------------------------------------------------------
// PENDULA (working name): harmonograph and wave line art.
// Recipes on the left, the drawing in the middle, the pendulums in the
// inspector. Everything is one continuous pen line (or a stack of lines in
// Waves), so the SVG export goes straight to a pen plotter.
// ---------------------------------------------------------------------------
import { ColourFxControls } from '../../suite/ColourFx';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createEngine, type PendulaEngine } from './engine';
import { DEFAULTS, PRESETS, randomise, sanitize, type Mode, type Osc, type Settings } from './state';
import { ShellGroup, ShellItem, ToolShell } from '../../suite/ToolShell';
import { ExportDialog, PaletteSwatches } from '../../suite/ToolWidgets';
import { useToolCommands } from '../../suite/commands';
import type { Command } from '../../ui/CommandPalette';
import { More } from '../../ui/vary';
import { Button, Panel, Segmented, Select, Slider, Switch } from '../../ui/components';
import { IconDice, IconImage, IconPalette, IconPlay, IconSliders, IconVector, IconSpeed } from '../../ui/icons';
import { PALETTES, getPalette } from '../../shared/palettes';
import { useRoute } from '../../shared/router';
import { toast } from '../../shared/toast';
import { useHotkeys } from '../../shared/hotkeys';
import { save } from '../../shared/storage';
import { saveFile, stampName, downloadsLikelyBlocked } from '../../shared/files';
import { addToGallery, thumbnailOf } from '../../shared/gallery';
import { copyShareLink, initialState } from '../../shared/share';
import { encodeState } from '../../shared/codec';
import { canvasToPng } from '../../shared/recorder';
import { PAPERS, fitPaths, getPaper, optimize, stats, toSvg } from '../../shared/plot';

const TOOL_ID = 'pendula';
type ExportKind = 'svg' | 'png';

const MODES: { value: Mode; label: string }[] = [
  { value: 'lissajous', label: 'Lissajous' },
  { value: 'harmonograph', label: 'Lateral' },
  { value: 'rotary', label: 'Rotary' },
  { value: 'waves', label: 'Waves' },
];
const MODE_NAMES: Record<Mode, string> = { lissajous: 'Lissajous figure', harmonograph: 'Lateral harmonograph', rotary: 'Rotary harmonograph', waves: 'Waves' };

function OscFields({ q, onChange, damping = true, label }: { q: Osc; onChange: (q: Osc) => void; damping?: boolean; label?: string }) {
  const set = (patch: Partial<Osc>) => onChange({ ...q, ...patch });
  return (
    <>
      {label ? <div className="tshell-group-title" style={{ padding: '4px 0 2px' }}>{label}</div> : null}
      <Slider label="Frequency" value={q.f} min={0.25} max={8} step={0.001} onChange={(f) => set({ f })} format={(v) => v.toFixed(3)} />
      <Slider label="Phase" value={q.p} min={0} max={360} step={1} onChange={(p) => set({ p })} format={(v) => `${Math.round(v)}°`} />
      <Slider label="Amplitude" value={q.a} min={0} max={1} step={0.01} onChange={(a) => set({ a })} />
      {damping ? <Slider label="Damping" value={q.d} min={0} max={0.04} step={0.0005} onChange={(d) => set({ d })} format={(v) => v.toFixed(4)} /> : null}
    </>
  );
}

export default function PendulaApp() {
  const route = useRoute();
  const [s, setS] = useState<Settings>(() => initialState(TOOL_ID, route.query, sanitize));
  const [exportOpen, setExportOpen] = useState(false);
  const [paper, setPaper] = useState('a4');
  const [landscape, setLandscape] = useState(false);
  const [margin, setMargin] = useState(15);
  const [pen, setPen] = useState(0.4);
  const [pngW, setPngW] = useState('3000');
  const [transparent, setTransparent] = useState(false);
  const [, setTick] = useState(0);

  const hostRef = useRef<HTMLDivElement>(null);
  const eng = useRef<PendulaEngine | null>(null);
  const sRef = useRef(s);
  sRef.current = s;
  const update = useCallback((patch: Partial<Settings>) => setS((p) => ({ ...p, ...patch, preset: 'preset' in patch ? patch.preset! : 'custom' })), []);
  const style = useCallback((patch: Partial<Settings>) => setS((p) => ({ ...p, ...patch })), []);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const e = createEngine(host);
    eng.current = e;
    e.set(sRef.current);
    e.swing(2400);
    return () => { e.destroy(); eng.current = null; };
  }, []);
  useEffect(() => { eng.current?.set(s); setTick((t) => t + 1); }, [s]);
  useEffect(() => {
    const t = setTimeout(() => save(`${TOOL_ID}:session`, s), 400);
    return () => clearTimeout(t);
  }, [s]);

  const pick = (id: string) => {
    const p = PRESETS.find((x) => x.id === id)!;
    setS((cur) => sanitize({ ...DEFAULTS, pal: cur.pal, weight: cur.weight, alpha: cur.alpha, gradient: cur.gradient, fade: cur.fade, fx: cur.fx, ...p.s, preset: id }));
    setTimeout(() => eng.current?.swing(2400), 0);
  };
  const shuffle = () => {
    setS((cur) => randomise(cur, Math.floor(Math.random() * 1e9)));
    setTimeout(() => eng.current?.swing(2400), 0);
  };
  const tune = () => {
    const round = (q: Osc) => ({ ...q, f: Math.round(q.f * 2) / 2 || 0.5 });
    update({ x1: round(s.x1), x2: round(s.x2), y1: round(s.y1), y2: round(s.y2), r: round(s.r) });
    toast('Frequencies snapped to half-step ratios');
  };
  const cycle = (dir: 1 | -1) => {
    const i = PRESETS.findIndex((p) => p.id === sRef.current.preset);
    pick(PRESETS[(i + dir + PRESETS.length) % PRESETS.length].id);
  };
  const presetName = PRESETS.find((p) => p.id === s.preset)?.name ?? 'Custom';
  const shareLink = () => void copyShareLink(TOOL_ID, sRef.current, 'drawing');
  const saveToGallery = () => {
    const cur = sRef.current;
    addToGallery({ tool: TOOL_ID, name: `${presetName} · ${getPalette(cur.pal).name}`, s: encodeState(cur), thumb: thumbnailOf(eng.current?.canvas()) });
    toast('Saved to the gallery on the home screen', 'success');
  };

  const exportNow = async (kind: ExportKind) => {
    const e = eng.current;
    if (!e) return;
    setExportOpen(false);
    if (downloadsLikelyBlocked()) toast('Downloads may be blocked in this embedded preview. Open Resonance in its own tab to save files.', 'error', 5000);
    const cur = sRef.current;
    const name = `pendula_${cur.preset}`;
    if (kind === 'png') {
      const w = Number(pngW);
      const view = e.canvas();
      const c = e.renderAt(w, Math.round((w * view.clientHeight) / Math.max(1, view.clientWidth)), transparent);
      const blob = await canvasToPng(c);
      if (blob && (await saveFile(blob, stampName(name, 'png')))) toast('PNG saved', 'success');
      return;
    }
    const pp = getPaper(paper);
    const W = landscape ? pp.h : pp.w, H = landscape ? pp.w : pp.h;
    const pal = getPalette(cur.pal);
    let paths = fitPaths(e.paths(), W, H, margin);
    // a single harmonograph line stays one stroke; wave stacks get pen-travel ordering
    if (paths.length > 1) paths = optimize(paths, { simplify: 0.02, join: 0, minLength: 0, order: true });
    else paths = paths.map((p) => optimize([p], { simplify: 0.02, join: 0, minLength: 0, order: false })[0]);
    const svg = toSvg({ width: W, height: H, unit: 'mm', strokeWidth: pen, background: null, layers: [{ name: 'ink', color: pal.ink, paths }], title: `${presetName}, Resonance` });
    if (await saveFile(new Blob([svg], { type: 'image/svg+xml' }), stampName(name, 'svg'))) toast(`Plotter SVG saved (${pp.name}${landscape ? ' landscape' : ''})`, 'success');
  };

  const live = useRef({ saveToGallery, cycle, shuffle });
  live.current = { saveToGallery, cycle, shuffle };
  useHotkeys({
    space: () => eng.current?.swing(2400),
    r: shuffle,
    t: tune,
    '[': () => cycle(-1),
    ']': () => cycle(1),
    '1': () => update({ mode: 'lissajous' }),
    '2': () => update({ mode: 'harmonograph' }),
    '3': () => update({ mode: 'rotary' }),
    '4': () => update({ mode: 'waves' }),
    h: saveToGallery,
    s: () => void exportNow('svg'),
    x: () => setExportOpen(true),
  }, !exportOpen);

  const commands = useMemo<Command[]>(() => [
    { id: 'pd:swing', group: 'Pendula', label: 'Replay the pen', keywords: 'animate swing draw', kbd: 'Space', run: () => eng.current?.swing(2400) },
    { id: 'pd:rand', group: 'Pendula', label: 'Random recipe', keywords: 'dice shuffle', kbd: 'R', run: () => live.current.shuffle() },
    { id: 'pd:fav', group: 'Pendula', label: 'Save to gallery', kbd: 'H', run: () => live.current.saveToGallery() },
    { id: 'pd:share', group: 'Pendula', label: 'Copy share link', run: shareLink },
    { id: 'pd:svg', group: 'Export', label: 'Save plotter SVG', kbd: 'S', run: () => setExportOpen(true) },
    ...MODES.map((m, i) => ({ id: `pd:m:${m.value}`, group: 'Pendula', label: `Mode: ${MODE_NAMES[m.value]}`, kbd: String(i + 1), run: () => update({ mode: m.value }) })),
    ...PRESETS.map((p) => ({ id: `pd:p:${p.id}`, group: 'Recipes', label: `Recipe: ${p.name}`, keywords: p.blurb, run: () => pick(p.id) })),
    ...PALETTES.map((p) => ({ id: `pd:pal:${p.id}`, group: 'Palette', label: `Palette: ${p.name}`, run: () => style({ pal: p.id }) })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [update, style]);
  useToolCommands(commands);

  const pts = eng.current?.points() ?? 0;
  const pathsNow = eng.current?.paths() ?? [];
  const pp = getPaper(paper);
  const W = landscape ? pp.h : pp.w, H = landscape ? pp.w : pp.h;
  const plotLen = useMemo(() => (pathsNow.length ? stats(fitPaths(pathsNow, W, H, margin)).draw : 0), [pathsNow, W, H, margin]);

  const toolbar = (
    <>
      <Button variant="primary" icon={<IconPlay />} tip="Replay the pen (Space)" onClick={() => eng.current?.swing(2400)}>Swing</Button>
      <Button icon={<IconDice />} tip="Random recipe (R)" onClick={shuffle}>Random</Button>
      {s.mode !== 'waves' ? <Button variant="text" tip="Snap frequencies to half steps (T)" onClick={tune} className="hide-sm">Tune</Button> : null}
    </>
  );

  const pendulums = s.mode === 'waves' ? (
    <Panel title="Waves" icon={<IconSliders />}>
      <Slider label="Lines" value={s.waves.lines} min={2} max={240} step={1} onChange={(v) => update({ waves: { ...s.waves, lines: v } })} />
      <Slider label="Amplitude" value={s.waves.amp} min={0} max={2.5} step={0.01} onChange={(v) => update({ waves: { ...s.waves, amp: v } })} />
      <Slider label="Frequency" value={s.waves.freq} min={0.2} max={12} step={0.05} onChange={(v) => update({ waves: { ...s.waves, freq: v } })} />
      <More>
        <Slider label="Harmonics" value={s.waves.harm} min={1} max={8} step={1} onChange={(v) => update({ waves: { ...s.waves, harm: v } })} />
        <Slider label="Phase drift" value={s.waves.drift} min={-0.5} max={0.5} step={0.001} onChange={(v) => update({ waves: { ...s.waves, drift: v } })} format={(v) => v.toFixed(3)} hint="How far each line's wave shifts from the one above. Small values make moiré." />
        <Slider label="Noise" value={s.waves.noise} min={0} max={1} step={0.01} onChange={(v) => update({ waves: { ...s.waves, noise: v } })} />
        <Switch label="Rings" checked={s.waves.rings} onChange={(v) => update({ waves: { ...s.waves, rings: v } })} />
        <Switch label={s.waves.rings ? 'Calmer at the centre' : 'Fade at the edges'} checked={s.waves.env} onChange={(v) => update({ waves: { ...s.waves, env: v } })} />
      </More>
    </Panel>
  ) : (
    <>
      <Panel title={s.mode === 'lissajous' ? 'Horizontal swing' : 'X pendulums'} icon={<IconSpeed />}>
        <OscFields q={s.x1} onChange={(x1) => update({ x1 })} damping={s.mode !== 'lissajous'} label={s.mode === 'harmonograph' ? 'First' : undefined} />
        {s.mode === 'harmonograph' ? <OscFields q={s.x2} onChange={(x2) => update({ x2 })} label="Second" /> : null}
      </Panel>
      <Panel title={s.mode === 'lissajous' ? 'Vertical swing' : 'Y pendulums'} icon={<IconSpeed />}>
        <OscFields q={s.y1} onChange={(y1) => update({ y1 })} damping={s.mode !== 'lissajous'} label={s.mode === 'harmonograph' ? 'First' : undefined} />
        {s.mode === 'harmonograph' ? <OscFields q={s.y2} onChange={(y2) => update({ y2 })} label="Second" /> : null}
      </Panel>
      {s.mode === 'rotary' ? (
        <Panel title="Rotary table" icon={<IconSpeed />}>
          <OscFields q={s.r} onChange={(r) => update({ r })} />
        </Panel>
      ) : null}
      <Panel title="Time" icon={<IconSliders />}>
        <Slider label="Swing time" value={s.duration} min={1} max={500} step={1} onChange={(v) => update({ duration: v })} format={(v) => (s.mode === 'lissajous' && v <= 1 ? 'loop' : `${Math.round(v)} s`)} hint={s.mode === 'lissajous' ? 'At 1, one closed loop. Longer traces show detuned drift.' : 'How long the pen draws while the swing dies away.'} />
        {s.mode === 'lissajous' && s.duration <= 1 ? null : <Slider label="Pen down at" value={s.form.start} min={0} max={Math.max(1, Math.round(s.duration * 0.9))} step={1} onChange={(v) => update({ form: { ...s.form, start: v } })} format={(v) => (v ? `${Math.round(v)} s` : 'Start')} hint="Skip the wild first swings and draw only the calmer tail." />}
      </Panel>
    </>
  );

  return (
    <ToolShell
      toolId={TOOL_ID}
      hostRef={hostRef}
      hotkeys={!exportOpen}
      onGallery={saveToGallery}
      onShare={shareLink}
      onExport={() => setExportOpen(true)}
      toolbar={toolbar}
      left={{
        label: 'Recipes',
        content: (
          <div className="tshell-list" style={{ paddingTop: 8 }}>
            {(['harmonograph', 'lissajous', 'rotary', 'waves'] as Mode[]).map((m) => (
              <ShellGroup key={m} title={MODE_NAMES[m]}>
                {PRESETS.filter((p) => (p.s.mode ?? 'harmonograph') === m).map((p) => <ShellItem key={p.id} on={s.preset === p.id} name={p.name} blurb={p.blurb} onClick={() => pick(p.id)} />)}
              </ShellGroup>
            ))}
          </div>
        ),
        foot: <><span className="kbd">[</span> <span className="kbd">]</span> recipes · <span className="kbd">R</span> random · <span className="kbd">1</span>–<span className="kbd">4</span> mode</>,
      }}
      right={{
        label: 'Inspector',
        title: presetName,
        sub: MODE_NAMES[s.mode],
        content: (
          <>
            <div className="tshell-pad" style={{ paddingBottom: 12, borderBottom: '1px solid var(--c-border-secondary)' }}>
              <Segmented<Mode> value={s.mode} onChange={(mode) => update({ mode })} label="Mode" options={MODES} />
            </div>
            {pendulums}
            <Panel title="Form" icon={<IconSliders />} extra={<Button size="sm" variant="text" onClick={() => update({ form: { rotate: 0, stretch: 1, copies: 1, shrink: 0, start: s.form.start } })}>Reset</Button>}>
              <Slider label="Rotate" value={s.form.rotate} min={-180} max={180} step={1} onChange={(v) => update({ form: { ...s.form, rotate: v } })} format={(v) => `${Math.round(v)}°`} />
              <Slider label="Stretch" value={s.form.stretch} min={0.2} max={5} step={0.01} onChange={(v) => update({ form: { ...s.form, stretch: v } })} format={(v) => `${v.toFixed(2)}×`} hint="Wider than tall above 1, taller below." />
              <Slider label="Copies" value={s.form.copies} min={1} max={24} step={1} onChange={(v) => update({ form: { ...s.form, copies: v } })} hint="Repeats the drawing turned around the centre, like a spirograph." />
              {s.form.copies > 1 ? <Slider label="Each copy smaller" value={s.form.shrink} min={0} max={0.95} step={0.01} onChange={(v) => update({ form: { ...s.form, shrink: v } })} format={(v) => `${Math.round(v * 100)}%`} /> : null}
            </Panel>
            <Panel title="Line" icon={<IconPalette />}>
              <PaletteSwatches value={s.pal} onChange={(pal) => style({ pal })} />
              <ColourFxControls value={s.fx} pal={s.pal} onChange={(fx) => style({ fx })} hint={s.fx.mode === 'palette' ? undefined : 'Colour runs along the line from first stroke to last. Screen and PNG only: the plotter SVG is one pen.'} />
              <Slider label="Weight" value={s.weight} min={0.2} max={4} step={0.05} onChange={(v) => style({ weight: v })} />
              <Slider label="Opacity" value={s.alpha} min={0.05} max={1} step={0.01} onChange={(v) => style({ alpha: v })} hint="Low opacity shows where the pen passes most." />
              <More>
                {s.fx.mode === 'palette' ? <Slider label="Ink to accent" value={s.gradient} min={0} max={1} step={0.01} onChange={(v) => style({ gradient: v })} hint="Colour shifts along the line, from first stroke to last. Screen only: the plotter SVG is one pen." /> : null}
                <Slider label="Pen running dry" value={s.fade} min={0} max={1} step={0.01} onChange={(v) => style({ fade: v })} format={(v) => (v ? `${Math.round(v * 100)}%` : 'Off')} hint="The line fades from first stroke to last." />
              </More>
            </Panel>
          </>
        ),
      }}
      status={{
        name: presetName,
        blurb: MODE_NAMES[s.mode],
        meta: `${pts.toLocaleString()} points · ${(plotLen / 1000).toFixed(1)} m of ink on ${pp.name}`,
      }}
    >
      <ExportDialog<ExportKind>
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        onExport={(k) => void exportNow(k)}
        formats={[
          { kind: 'svg', label: 'Plotter SVG', desc: 'Real millimetres on a paper size, one continuous line.', icon: <IconVector /> },
          { kind: 'png', label: 'PNG', desc: 'The drawing as you see it, at print resolution.', icon: <IconImage /> },
        ]}
        options={(k) => k === 'svg' ? (
          <>
            <Select label="Paper" value={paper} onChange={setPaper} options={PAPERS.map((p) => ({ value: p.id, label: `${p.name} (${Math.round(p.w)}×${Math.round(p.h)} mm)` }))} />
            <Switch label="Landscape" checked={landscape} onChange={setLandscape} />
            <Slider noVary label="Margin" value={margin} min={0} max={50} step={1} onChange={setMargin} format={(v) => `${v} mm`} />
            <Slider noVary label="Pen width" value={pen} min={0.1} max={2} step={0.05} onChange={setPen} format={(v) => `${v.toFixed(2)} mm`} hint="Only for the preview in Inkscape or Illustrator; the plotter uses your pen." />
            <p className="field-hint t-mono">{Math.round(W)}×{Math.round(H)} mm · {(plotLen / 1000).toFixed(1)} m of line</p>
          </>
        ) : (
          <>
            <div className="field">
              <div className="field-head"><span className="field-label">Width</span></div>
              <Segmented value={pngW} onChange={setPngW} label="Width" options={['1500', '3000', '6000'].map((v) => ({ value: v, label: v }))} />
            </div>
            <Switch label="Transparent background" checked={transparent} onChange={setTransparent} />
          </>
        )}
      />
    </ToolShell>
  );
}
