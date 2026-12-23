// ---------------------------------------------------------------------------
// GLYPH (working name): generative typography.
// Type a word; it becomes a distance field; each look draws the field as
// dots, hatching, contour rings, flow lines, slices or a swarm. Fonts come
// from the device, so it works offline. Plotter SVG, PNG and video.
// ---------------------------------------------------------------------------
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createEngine, type GlyphEngine } from './engine';
import { FONT_STACKS, PRESETS, applyPreset, sanitize, type Align, type Font, type Mode, type Settings, type Shape } from './state';
import { ShellGroup, ShellItem, ToolShell } from '../../suite/ToolShell';
import { ExportDialog, PaletteSwatches, clock } from '../../suite/ToolWidgets';
import { ColourFxControls } from '../../suite/ColourFx';
import { useToolCommands } from '../../suite/commands';
import type { Command } from '../../ui/CommandPalette';
import { More } from '../../ui/vary';
import { Button, Panel, Segmented, Select, Slider, Switch } from '../../ui/components';
import { IconDice, IconFilm, IconImage, IconPalette, IconPause, IconPlay, IconSliders, IconVector, IconPencil } from '../../ui/icons';
import { PALETTES, getPalette } from '../../shared/palettes';
import { fxPalette } from '../../shared/colour';
import { useRoute } from '../../shared/router';
import { toast } from '../../shared/toast';
import { useHotkeys } from '../../shared/hotkeys';
import { save } from '../../shared/storage';
import { saveFile, stampName, downloadsLikelyBlocked } from '../../shared/files';
import { addToGallery, thumbnailOf } from '../../shared/gallery';
import { copyShareLink, initialState } from '../../shared/share';
import { encodeState } from '../../shared/codec';
import { canRecord, canvasToPng, recordCanvas, type Recording } from '../../shared/recorder';
import { newSeed } from '../../shared/random';
import { PAPERS, fitPaths, getPaper, optimize, toSvg, type Path } from '../../shared/plot';

const TOOL_ID = 'glyph';
type ExportKind = 'svg' | 'png' | 'video';

const MODES: { value: Mode; label: string; tip: string }[] = [
  { value: 'dots', label: 'Dots', tip: 'Halftone grid' },
  { value: 'hatch', label: 'Hatch', tip: 'Lines inside the letters' },
  { value: 'rings', label: 'Rings', tip: 'Contours of the distance to the letters' },
  { value: 'flow', label: 'Flow', tip: 'Streamlines along the edges' },
  { value: 'slice', label: 'Slice', tip: 'Shifted horizontal bands' },
  { value: 'swarm', label: 'Swarm', tip: 'Particles that assemble the word' },
];
const SHAPES: { value: Shape; label: string }[] = [
  { value: 'circle', label: 'Circle' }, { value: 'square', label: 'Square' }, { value: 'dash', label: 'Dash' }, { value: 'cross', label: 'Cross' },
];

export default function GlyphApp() {
  const route = useRoute();
  const [s, setS] = useState<Settings>(() => initialState(TOOL_ID, route.query, sanitize));
  const [exportOpen, setExportOpen] = useState(false);
  const [paper, setPaper] = useState('a4');
  const [margin, setMargin] = useState(15);
  const [pngW, setPngW] = useState('3000');
  const [transparent, setTransparent] = useState(false);
  const [rec, setRec] = useState<Recording | null>(null);
  const [recMs, setRecMs] = useState(0);
  const [info, setInfo] = useState({ elements: 0, w: 1000, h: 600 });

  const hostRef = useRef<HTMLDivElement>(null);
  const eng = useRef<GlyphEngine | null>(null);
  const sRef = useRef(s);
  sRef.current = s;
  const update = useCallback((patch: Partial<Settings>) => setS((p) => ({ ...p, ...patch, preset: 'custom' })), []);
  const style = useCallback((patch: Partial<Settings>) => setS((p) => ({ ...p, ...patch })), []);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const e = createEngine(host);
    eng.current = e;
    e.set(sRef.current);
    const t = setInterval(() => setInfo(e.info()), 400);
    return () => { clearInterval(t); e.destroy(); eng.current = null; };
  }, []);
  useEffect(() => { eng.current?.set(s); }, [s]);
  useEffect(() => {
    const t = setTimeout(() => save(`${TOOL_ID}:session`, s), 400);
    return () => clearTimeout(t);
  }, [s]);
  useEffect(() => {
    if (!rec) return;
    const t = setInterval(() => setRecMs(performance.now() - rec.started), 250);
    return () => clearInterval(t);
  }, [rec]);

  const pick = (id: string) => setS((cur) => applyPreset(cur, PRESETS.find((x) => x.id === id)!));
  const cycle = (dir: 1 | -1) => {
    const i = PRESETS.findIndex((p) => p.id === sRef.current.preset);
    pick(PRESETS[(i + dir + PRESETS.length) % PRESETS.length].id);
  };
  const presetName = PRESETS.find((p) => p.id === s.preset)?.name ?? 'Custom';
  const label = s.text.split('\n')[0].slice(0, 24) || 'Glyph';
  const shareLink = () => void copyShareLink(TOOL_ID, sRef.current, 'type');
  const saveToGallery = () => {
    const cur = sRef.current;
    addToGallery({ tool: TOOL_ID, name: `${label} · ${presetName}`, s: encodeState(cur), thumb: thumbnailOf(eng.current?.canvas()) });
    toast('Saved to the gallery on the home screen', 'success');
  };

  const stopRec = async () => {
    const r = rec;
    setRec(null);
    if (!r) return;
    const blob = await r.stop();
    if (blob && (await saveFile(blob, stampName(`glyph_${sRef.current.mode}`, r.ext)))) toast('Video saved', 'success');
  };
  const startRec = () => {
    const c = eng.current?.canvas();
    if (!c) return;
    const r = recordCanvas(c, 60);
    if (!r) { toast('Video recording is not supported here', 'error'); return; }
    if (!sRef.current.animate && sRef.current.mode !== 'swarm') style({ animate: true });
    setRecMs(0);
    setRec(r);
  };

  const exportNow = async (kind: ExportKind) => {
    const e = eng.current;
    if (!e) return;
    setExportOpen(false);
    if (kind === 'video') { startRec(); return; }
    if (downloadsLikelyBlocked()) toast('Downloads may be blocked in this embedded preview. Open Resonance in its own tab to save files.', 'error', 5000);
    const cur = sRef.current;
    const name = `glyph_${label.replace(/\s+/g, '-').toLowerCase()}`;
    if (kind === 'png') {
      const w = Number(pngW);
      const view = e.canvas();
      const c = e.renderAt(w, Math.round((w * view.clientHeight) / Math.max(1, view.clientWidth)), transparent);
      const blob = await canvasToPng(c);
      if (blob && (await saveFile(blob, stampName(name, 'png')))) toast('PNG saved', 'success');
      return;
    }
    // plotter SVG: lines as they are, dots as tiny pen shapes
    const a = e.art();
    const pal = fxPalette(getPalette(cur.pal), cur.fx);
    const shapePaths = (accent: boolean): Path[] => a.dots.filter((d) => d.accent === accent && d.r > 0.4).map((d) => {
      if (a.shape === 'square') return [[d.x - d.r, d.y - d.r], [d.x + d.r, d.y - d.r], [d.x + d.r, d.y + d.r], [d.x - d.r, d.y + d.r], [d.x - d.r, d.y - d.r]];
      if (a.shape === 'dash' || a.shape === 'cross') { const dx = Math.cos(d.a) * d.r * 1.4, dy = Math.sin(d.a) * d.r * 1.4; return [[d.x - dx, d.y - dy], [d.x + dx, d.y + dy]]; }
      const n = Math.max(6, Math.min(24, Math.round(d.r * 3)));
      return Array.from({ length: n + 1 }, (_, i) => [d.x + Math.cos((i / n) * Math.PI * 2) * d.r, d.y + Math.sin((i / n) * Math.PI * 2) * d.r] as [number, number]);
    });
    const hash = (i: number) => ((Math.sin(i * 12.9898 + cur.seed * 0.0137) * 43758.5453) % 1 + 1) % 1;
    const ink: Path[] = [...a.paths.filter((_, i) => hash(i) >= cur.accent), ...shapePaths(false)];
    const acc: Path[] = [...a.paths.filter((_, i) => hash(i) < cur.accent), ...shapePaths(true)];
    const pp = getPaper(paper);
    const land = a.w > a.h;
    const W = land ? pp.h : pp.w, H = land ? pp.w : pp.h;
    // fit both pens with the same transform: fit the frame, not the ink
    const frame: Path = [[0, 0], [a.w, a.h]];
    const fit = (paths: Path[]) => fitPaths([frame, ...paths], W, H, margin).slice(1);
    const opt = (paths: Path[]) => optimize(fit(paths), { simplify: 0.03, join: 0.05, minLength: 0, order: true });
    const svg = toSvg({ width: W, height: H, unit: 'mm', strokeWidth: 0.35, background: null, layers: [{ name: 'ink', color: pal.ink, paths: opt(ink) }, { name: 'accent', color: pal.accent, paths: opt(acc) }], title: `${label}, Resonance` });
    if (await saveFile(new Blob([svg], { type: 'image/svg+xml' }), stampName(name, 'svg'))) toast(`Plotter SVG saved (${pp.name}${land ? ' landscape' : ''})`, 'success');
  };

  const live = useRef({ saveToGallery, cycle, rec, startRec, stopRec });
  live.current = { saveToGallery, cycle, rec, startRec, stopRec };
  useHotkeys({
    space: () => (sRef.current.mode === 'swarm' ? eng.current?.scatter() : style({ animate: !sRef.current.animate })),
    r: () => style({ seed: newSeed() }),
    '[': () => cycle(-1),
    ']': () => cycle(1),
    ...Object.fromEntries(MODES.map((m, i) => [String(i + 1), () => update({ mode: m.value })])),
    h: saveToGallery,
    v: () => (live.current.rec ? void live.current.stopRec() : live.current.startRec()),
    x: () => setExportOpen(true),
  }, !exportOpen);

  const commands = useMemo<Command[]>(() => [
    { id: 'gl:play', group: 'Glyph', label: 'Play or pause (swarm: scatter)', kbd: 'Space', run: () => (sRef.current.mode === 'swarm' ? eng.current?.scatter() : style({ animate: !sRef.current.animate })) },
    { id: 'gl:seed', group: 'Glyph', label: 'New seed', keywords: 'random', kbd: 'R', run: () => style({ seed: newSeed() }) },
    { id: 'gl:fav', group: 'Glyph', label: 'Save to gallery', kbd: 'H', run: () => live.current.saveToGallery() },
    { id: 'gl:rec', group: 'Export', label: 'Start or stop recording', keywords: 'video webm', kbd: 'V', run: () => (live.current.rec ? void live.current.stopRec() : live.current.startRec()) },
    { id: 'gl:export', group: 'Export', label: 'Export plotter SVG or PNG', kbd: 'X', run: () => setExportOpen(true) },
    ...MODES.map((m, i) => ({ id: `gl:m:${m.value}`, group: 'Glyph', label: `Look: ${m.tip}`, kbd: String(i + 1), run: () => update({ mode: m.value }) })),
    ...PRESETS.map((p) => ({ id: `gl:p:${p.id}`, group: 'Recipes', label: `Recipe: ${p.name}`, keywords: p.blurb, run: () => pick(p.id) })),
    ...PALETTES.map((p) => ({ id: `gl:pal:${p.id}`, group: 'Palette', label: `Palette: ${p.name}`, run: () => style({ pal: p.id }) })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [update, style]);
  useToolCommands(commands);

  const swarm = s.mode === 'swarm';
  const toolbar = (
    <>
      {swarm ? (
        <Button variant="primary" icon={<IconDice />} tip="Scatter the swarm (Space). Move the pointer over it to push." onClick={() => eng.current?.scatter()}>Scatter</Button>
      ) : (
        <Button variant="primary" icon={s.animate ? <IconPause /> : <IconPlay />} tip="Play or pause (Space)" onClick={() => style({ animate: !s.animate })}>{s.animate ? 'Pause' : 'Play'}</Button>
      )}
      <Button icon={<IconDice />} tip="New seed (R)" onClick={() => style({ seed: newSeed() })} className="hide-sm">New seed</Button>
      <span className="gap" />
      {rec ? (
        <Button variant="danger" onClick={() => void stopRec()} tip="Stop recording (V)"><span className="tshell-rec">{clock(recMs)}</span> Stop</Button>
      ) : (
        <Button variant="text" icon={<IconFilm />} tip="Record video (V)" onClick={startRec} className="hide-sm" disabled={!canRecord()}>Record</Button>
      )}
    </>
  );

  const pp = getPaper(paper);
  const land = info.w > info.h;
  const modeTip = MODES.find((m) => m.value === s.mode)!.tip;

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
            <ShellGroup title="Recipes">
              {PRESETS.map((p) => <ShellItem key={p.id} on={s.preset === p.id} name={p.name} blurb={p.blurb} onClick={() => pick(p.id)} />)}
            </ShellGroup>
          </div>
        ),
        foot: <><span className="kbd">[</span> <span className="kbd">]</span> recipes · <span className="kbd">1</span>–<span className="kbd">6</span> look · <span className="kbd">V</span> record</>,
      }}
      right={{
        label: 'Inspector',
        title: presetName,
        sub: modeTip,
        content: (
          <>
            <div className="tshell-pad seg-grid3" style={{ paddingBottom: 12, borderBottom: '1px solid var(--c-border-secondary)' }}>
              <Segmented<Mode> value={s.mode} onChange={(mode) => update({ mode })} label="Look" options={MODES} />
            </div>
            <Panel title="Type" icon={<IconPencil />}>
              <div className="field">
                <textarea className="input" rows={2} value={s.text} maxLength={120} onChange={(e) => style({ text: e.target.value })} aria-label="Text" style={{ minHeight: 56, fontWeight: 600 }} />
                <span className="field-hint">Up to four lines. Fonts are the ones on this device.</span>
              </div>
              <Select<Font> label="Font" value={s.font} onChange={(font) => style({ font })} options={(Object.keys(FONT_STACKS) as Font[]).map((f) => ({ value: f, label: FONT_STACKS[f].label }))} />
              <Slider label="Weight" value={s.weight} min={100} max={900} step={100} onChange={(v) => style({ weight: v })} />
              <More>
                <Switch label="Italic" checked={s.italic} onChange={(v) => style({ italic: v })} />
                <Slider label="Tracking" value={s.tracking} min={-0.15} max={1} step={0.01} onChange={(v) => style({ tracking: v })} format={(v) => `${v.toFixed(2)} em`} />
                <Slider label="Leading" value={s.leading} min={0.6} max={2} step={0.01} onChange={(v) => style({ leading: v })} />
              </More>
              <Slider label="Size" value={s.scale} min={0.2} max={1.3} step={0.01} onChange={(v) => style({ scale: v })} format={(v) => `${Math.round(v * 100)}%`} hint="100% fills the frame. Bigger crops the letters." />
              <div className="field">
                <div className="field-head"><span className="field-label">Align</span></div>
                <Segmented<Align> value={s.align} onChange={(align) => style({ align })} label="Align" options={[{ value: 'left', label: 'Left' }, { value: 'center', label: 'Centre' }, { value: 'right', label: 'Right' }]} />
              </div>
            </Panel>
            <Panel title="Look" icon={<IconSliders />}>
              {s.mode === 'swarm' ? (
                <Slider label="Particles" value={s.count} min={100} max={12000} step={50} onChange={(v) => update({ count: v })} />
              ) : (
                <Slider label="Spacing" value={s.spacing} min={3} max={80} step={0.5} onChange={(v) => update({ spacing: v })} />
              )}
              {s.mode === 'dots' || s.mode === 'swarm' ? <Slider label="Size" value={s.size} min={0.1} max={2} step={0.01} onChange={(v) => update({ size: v })} /> : null}
              {s.mode === 'dots' ? (
                <div className="field">
                  <div className="field-head"><span className="field-label">Shape</span></div>
                  <Segmented<Shape> value={s.shape} onChange={(shape) => update({ shape })} label="Shape" options={SHAPES} />
                </div>
              ) : null}
              {s.mode === 'dots' || s.mode === 'hatch' ? <Slider label="Angle" value={s.angle} min={-180} max={180} step={1} onChange={(v) => update({ angle: v })} format={(v) => `${Math.round(v)}°`} /> : null}
              {s.mode !== 'dots' && s.mode !== 'swarm' ? (
                <Slider label={s.mode === 'slice' ? 'Shift' : s.mode === 'flow' ? 'Swirl' : s.mode === 'rings' ? 'Reach' : 'Wobble'} value={s.amp} min={0} max={1} step={0.01} onChange={(v) => update({ amp: v })} hint={s.mode === 'rings' ? 'How far the rings spread beyond the letters. 0 keeps them inside.' : undefined} />
              ) : null}
              <More>
                {s.mode === 'dots' ? <Slider label="Jitter" value={s.jitter} min={0} max={1} step={0.01} onChange={(v) => update({ jitter: v })} format={(v) => `${Math.round(v * 100)}%`} hint="Nudges every mark off the grid, from the seed." /> : null}
                {s.mode === 'dots' && s.animate ? <Slider label="Pulse" value={s.pulse} min={0} max={1} step={0.01} onChange={(v) => update({ pulse: v })} format={(v) => `${Math.round(v * 100)}%`} hint="How much the dots swell and shrink as the wave passes." /> : null}
                {s.mode === 'swarm' ? (
                  <>
                    <Slider label="Push" value={s.push} min={0} max={4} step={0.05} onChange={(v) => update({ push: v })} format={(v) => `${v.toFixed(2)}×`} hint="How hard the pointer shoves the particles, and how far it reaches." />
                    <Slider label="Spring" value={s.spring} min={0.1} max={4} step={0.05} onChange={(v) => update({ spring: v })} format={(v) => `${v.toFixed(2)}×`} hint="How quickly they snap back into the letters." />
                  </>
                ) : null}
                {s.mode === 'hatch' ? <Switch label="Cross-hatch the cores" checked={s.cross} onChange={(v) => update({ cross: v })} /> : null}
                {s.mode !== 'swarm' ? <Switch label="Outline" checked={s.outline} onChange={(v) => update({ outline: v })} hint="Draws the letter edges as one more line." /> : null}
                {s.mode !== 'swarm' ? <Switch label="Invert" checked={s.invert} onChange={(v) => update({ invert: v })} hint="Draw the space around the letters instead." /> : null}
                {s.mode !== 'swarm' ? <Slider noVary label="Speed" value={s.speed} min={0} max={3} step={0.01} onChange={(v) => style({ speed: v })} /> : null}
              </More>
            </Panel>
            <Panel title="Colour" icon={<IconPalette />}>
              <PaletteSwatches value={s.pal} onChange={(pal) => style({ pal })} />
              <ColourFxControls value={s.fx} pal={s.pal} onChange={(fx) => style({ fx })} hint={s.fx.mode === 'palette' ? undefined : 'Colour runs across the frame, left to right. Screen, PNG and video: the plotter SVG keeps two pens.'} />
              <Slider label="Line" value={s.line} min={0.2} max={12} step={0.1} onChange={(v) => style({ line: v })} />
              {s.fx.mode === 'palette' ? <Slider label="Accent" value={s.accent} min={0} max={1} step={0.01} onChange={(v) => style({ accent: v })} format={(v) => `${Math.round(v * 100)}%`} hint="Share of dots or lines in the accent colour (a second pen in the plotter SVG)." /> : null}
            </Panel>
          </>
        ),
      }}
      status={{
        name: label,
        blurb: swarm ? 'Move the pointer through the swarm to push it' : modeTip,
        meta: `${info.elements.toLocaleString()} ${s.mode === 'dots' || swarm ? 'marks' : 'lines'}`,
      }}
    >
      <ExportDialog<ExportKind>
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        onExport={(k) => void exportNow(k)}
        formats={[
          { kind: 'svg', label: 'Plotter SVG', desc: 'Two pens (ink and accent) on a paper size. Dots become small pen shapes.', icon: <IconVector /> },
          { kind: 'png', label: 'PNG', desc: 'This frame at print resolution.', icon: <IconImage /> },
          { kind: 'video', label: 'Video', desc: 'Record the animation as WebM.', icon: <IconFilm />, disabled: !canRecord() },
        ]}
        options={(k) => k === 'svg' ? (
          <>
            <Select label="Paper" value={paper} onChange={setPaper} options={PAPERS.map((p) => ({ value: p.id, label: `${p.name} (${Math.round(p.w)}×${Math.round(p.h)} mm)` }))} />
            <Slider noVary label="Margin" value={margin} min={0} max={50} step={1} onChange={setMargin} format={(v) => `${v} mm`} />
            <p className="field-hint t-mono">{Math.round(land ? pp.h : pp.w)}×{Math.round(land ? pp.w : pp.h)} mm · {land ? 'landscape' : 'portrait'} like the stage</p>
          </>
        ) : k === 'png' ? (
          <>
            <div className="field">
              <div className="field-head"><span className="field-label">Width</span></div>
              <Segmented value={pngW} onChange={setPngW} label="Width" options={['1500', '3000', '6000'].map((v) => ({ value: v, label: v }))} />
            </div>
            <Switch label="Transparent background" checked={transparent} onChange={setTransparent} />
          </>
        ) : (
          <p className="field-hint">Recording starts when you press Record and plays the animation. Press Stop in the toolbar (or V) to save.</p>
        )}
      />
    </ToolShell>
  );
}
