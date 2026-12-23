// ---------------------------------------------------------------------------
// MORPHOGEN (working name): reaction-diffusion, Turing's patterns, on the GPU.
// Presets on the left, the living plate in the middle, the chemistry and the
// colour in the inspector. Paint chemicals in with the brush; the plate
// wraps, so every frame is a seamless tile.
// ---------------------------------------------------------------------------
import { ColourFxControls } from '../../suite/ColourFx';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createEngine, type MorphogenEngine, type Tool } from './engine';
import { MASK_DEFAULTS, PRESETS, sanitize, shareState, type Look, type MaskSettings, type MaskShape, type SeedKind, type Settings } from './state';
import { openPicture, usePictureDrop, type Picture } from '../../shared/image';
import { ShellGroup, ShellItem, ToolShell } from '../../suite/ToolShell';
import { ExportDialog, PaletteSwatches, clock } from '../../suite/ToolWidgets';
import { useToolCommands } from '../../suite/commands';
import type { Command } from '../../ui/CommandPalette';
import { More } from '../../ui/vary';
import { Button, Panel, Segmented, Select, Slider, Switch } from '../../ui/components';
import { IconDice, IconFilm, IconShape, IconTrash, IconImage, IconPalette, IconPause, IconPencil, IconPlay, IconReset, IconSliders, IconStep, IconVector } from '../../ui/icons';
import { PALETTES, getPalette } from '../../shared/palettes';
import { useRoute } from '../../shared/router';
import { toast } from '../../shared/toast';
import { useHotkeys } from '../../shared/hotkeys';
import { save } from '../../shared/storage';
import { saveFile, stampName, downloadsLikelyBlocked } from '../../shared/files';
import { addToGallery, thumbnailOf } from '../../shared/gallery';
import { copyShareLink, initialState } from '../../shared/share';
import { encodeState } from '../../shared/codec';
import { canRecord, canvasToPng, recordCanvas, type Recording } from '../../shared/recorder';
import { isolines, optimize, toSvg, type Path } from '../../shared/plot';

const TOOL_ID = 'morphogen';
type Brush = 'off' | Tool;
type ExportKind = 'png' | 'svg' | 'video';

export default function MorphogenApp() {
  const route = useRoute();
  const [s, setS] = useState<Settings>(() => initialState(TOOL_ID, route.query, sanitize));
  const [playing, setPlaying] = useState(true);
  const [brushMode, setBrushMode] = useState<Brush>('off');
  const [exportOpen, setExportOpen] = useState(false);
  const [rec, setRec] = useState<Recording | null>(null);
  const [recMs, setRecMs] = useState(0);
  const [err, setErr] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [pngSize, setPngSize] = useState('2048');
  const [svgLevels, setSvgLevels] = useState('1');

  const hostRef = useRef<HTMLDivElement>(null);
  const eng = useRef<MorphogenEngine | null>(null);
  const sRef = useRef(s);
  sRef.current = s;
  const update = useCallback((patch: Partial<Settings>) => setS((p) => ({ ...p, ...patch })), []);
  const setMask = useCallback((patch: Partial<MaskSettings>) => setS((p) => ({ ...p, mask: { ...p.mask, ...patch } })), []);
  const [picture, setPicture] = useState<Picture | null>(null);
  const takePicture = (p: Picture) => {
    setPicture(p);
    setMask({ shape: 'picture' });
    toast(`Growing inside the dark parts of ${p.name}`, 'success');
  };
  usePictureDrop(takePicture);
  const choosePicture = async () => { const p = await openPicture(); if (p) takePicture(p); };

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    try {
      const e = createEngine(host, { onTick: () => setTick((t) => t + 1) });
      eng.current = e;
      e.set(sRef.current);
      return () => { e.destroy(); eng.current = null; };
    } catch (x) {
      setErr((x as Error).message);
    }
  }, []);
  useEffect(() => { eng.current?.set(s); }, [s]);
  useEffect(() => { eng.current?.setPlaying(playing); }, [playing]);
  useEffect(() => { eng.current?.setTool(brushMode === 'off' ? null : brushMode); }, [brushMode]);
  useEffect(() => { eng.current?.setMaskPicture(picture); }, [picture]);
  // the area brushes only make sense while drawing your own area
  useEffect(() => {
    if (s.mask.shape !== 'drawn' && (brushMode === 'area' || brushMode === 'cut')) setBrushMode('off');
  }, [s.mask.shape, brushMode]);
  useEffect(() => {
    const t = setTimeout(() => save(`${TOOL_ID}:session`, s), 400);
    return () => clearTimeout(t);
  }, [s]);
  useEffect(() => {
    if (!rec) return;
    const t = setInterval(() => setRecMs(performance.now() - rec.started), 250);
    return () => clearInterval(t);
  }, [rec]);

  // ---- actions ----
  const pick = (id: string) => {
    const p = PRESETS.find((x) => x.id === id)!;
    // the engine reseeds when the preset changes, with this preset's feed and kill
    update({ preset: id, f: p.f, k: p.k, seedKind: p.seed ?? 'spots' });
    if (id === sRef.current.preset) eng.current?.reseed();
    setPlaying(true);
  };
  const reseed = () => { eng.current?.reseed(); setPlaying(true); };
  const newSeed = () => { update({ seed: Math.floor(Math.random() * 1e9) }); setPlaying(true); };
  const cycle = (dir: 1 | -1) => {
    const i = PRESETS.findIndex((p) => p.id === sRef.current.preset);
    pick(PRESETS[(i + dir + PRESETS.length) % PRESETS.length].id);
  };
  const presetName = PRESETS.find((p) => p.id === s.preset)?.name ?? 'Custom';
  const shareLink = () => void copyShareLink(TOOL_ID, shareState(sRef.current), 'recipe');
  const saveToGallery = () => {
    const cur = sRef.current;
    addToGallery({ tool: TOOL_ID, name: `${presetName} · ${getPalette(cur.pal).name}`, s: encodeState(shareState(cur)), thumb: thumbnailOf(eng.current?.canvas()) });
    toast('Saved to the gallery on the home screen', 'success');
  };

  const stopRec = async () => {
    const r = rec;
    setRec(null);
    if (!r) return;
    const blob = await r.stop();
    if (blob && (await saveFile(blob, stampName(`morphogen_${sRef.current.preset}`, r.ext)))) toast('Video saved', 'success');
  };
  const startRec = () => {
    const c = eng.current?.canvas();
    if (!c) return;
    const r = recordCanvas(c, 60);
    if (!r) { toast('Video recording is not supported here', 'error'); return; }
    setPlaying(true);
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
    const name = `morphogen_${cur.preset}`;
    const view = e.canvas();
    if (kind === 'png') {
      const w = Number(pngSize);
      const c = e.renderAt(w, Math.round((w * view.clientHeight) / Math.max(1, view.clientWidth)));
      const blob = await canvasToPng(c);
      if (blob && (await saveFile(blob, stampName(name, 'png')))) toast('Seamless PNG saved', 'success');
      return;
    }
    const { data, w, h } = e.field();
    const pal = getPalette(cur.pal);
    const levels = Number(svgLevels);
    const layers = [];
    for (let i = 0; i < levels; i++) {
      const lv = levels === 1 ? cur.level : 0.1 + (0.3 * i) / (levels - 1);
      const paths: Path[] = optimize(isolines(data, w, h, lv), { simplify: 0.15, join: 0, minLength: 2, order: true });
      layers.push({ name: `level ${lv.toFixed(2)}`, color: i % 2 && levels > 1 ? pal.accent : pal.ink, paths });
    }
    const svg = toSvg({ width: w, height: h, unit: 'px', layers, strokeWidth: 0.6, background: null, title: `${presetName}, Resonance` });
    if (await saveFile(new Blob([svg], { type: 'image/svg+xml' }), stampName(name, 'svg'))) toast('Contour SVG saved', 'success');
  };

  const live = useRef({ saveToGallery, cycle, reseed, newSeed, startRec, stopRec, rec });
  live.current = { saveToGallery, cycle, reseed, newSeed, startRec, stopRec, rec };

  useHotkeys({
    space: () => setPlaying((p) => !p),
    r: reseed,
    n: newSeed,
    b: () => setBrushMode((m) => (m === 'paint' ? 'off' : 'paint')),
    e: () => setBrushMode((m) => (m === 'erase' ? 'off' : 'erase')),
    '.': () => { setPlaying(false); eng.current?.stepOnce(); },
    '[': () => cycle(-1),
    ']': () => cycle(1),
    h: saveToGallery,
    s: () => void exportNow('png'),
    x: () => setExportOpen(true),
    v: () => (rec ? void stopRec() : startRec()),
  }, !exportOpen);

  const commands = useMemo<Command[]>(() => [
    { id: 'mg:play', group: 'Morphogen', label: 'Play or pause', kbd: 'Space', run: () => setPlaying((p) => !p) },
    { id: 'mg:reseed', group: 'Morphogen', label: 'Restart from the seed', kbd: 'R', run: () => live.current.reseed() },
    { id: 'mg:seed', group: 'Morphogen', label: 'New random seed', keywords: 'dice', kbd: 'N', run: () => live.current.newSeed() },
    { id: 'mg:paint', group: 'Morphogen', label: 'Paint chemicals', keywords: 'brush draw', kbd: 'B', run: () => setBrushMode('paint') },
    { id: 'mg:erase', group: 'Morphogen', label: 'Erase chemicals', keywords: 'brush', kbd: 'E', run: () => setBrushMode('erase') },
    { id: 'mg:fav', group: 'Morphogen', label: 'Save to gallery', kbd: 'H', run: () => live.current.saveToGallery() },
    { id: 'mg:share', group: 'Morphogen', label: 'Copy share link', run: shareLink },
    { id: 'mg:export', group: 'Export', label: 'Export PNG, contour SVG or video', kbd: 'X', run: () => setExportOpen(true) },
    { id: 'mg:rec', group: 'Export', label: 'Start or stop recording', keywords: 'video webm', kbd: 'V', run: () => (live.current.rec ? void live.current.stopRec() : live.current.startRec()) },
    ...PRESETS.map((p) => ({ id: `mg:p:${p.id}`, group: 'Presets', label: `Preset: ${p.name}`, keywords: p.blurb, run: () => pick(p.id) })),
    ...PALETTES.map((p) => ({ id: `mg:pal:${p.id}`, group: 'Palette', label: `Palette: ${p.name}`, run: () => update({ pal: p.id }) })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [update]);
  useToolCommands(commands);

  const st = eng.current?.stats();
  void tick;
  const preset = PRESETS.find((p) => p.id === s.preset);

  const toolbar = (
    <>
      <Button variant="primary" icon={playing ? <IconPause /> : <IconPlay />} tip="Play or pause (Space)" onClick={() => setPlaying((p) => !p)}>
        {playing ? 'Pause' : 'Play'}
      </Button>
      <Button iconOnly icon={<IconStep />} tip="Step (.)" onClick={() => { setPlaying(false); eng.current?.stepOnce(); }} />
      <Button iconOnly icon={<IconReset />} tip="Restart from the seed (R)" onClick={reseed} />
      <Button iconOnly icon={<IconDice />} tip="New seed (N)" onClick={newSeed} />
      <span className="divider-v" />
      <Button icon={<IconPencil />} active={brushMode !== 'off'} tip="Brush (B paint, E erase)" onClick={() => setBrushMode((m) => (m === 'off' ? 'paint' : 'off'))}>Brush</Button>
      {brushMode !== 'off' ? (
        <Segmented<Brush> size="sm" value={brushMode} onChange={setBrushMode} label="Brush mode" options={[
          { value: 'paint', label: 'Paint' }, { value: 'erase', label: 'Erase' },
          ...(s.mask.shape === 'drawn' ? [{ value: 'area' as const, label: 'Area' }, { value: 'cut' as const, label: 'Cut' }] : []),
        ]} />
      ) : null}
      <span className="gap" />
      {rec ? (
        <Button variant="danger" onClick={() => void stopRec()} tip="Stop recording (V)"><span className="tshell-rec">{clock(recMs)}</span> Stop</Button>
      ) : (
        <Button variant="text" icon={<IconFilm />} tip="Record video (V)" onClick={startRec} className="hide-sm" disabled={!canRecord()}>Record</Button>
      )}
    </>
  );

  const left = {
    label: 'Presets',
    content: (
      <div className="tshell-list" style={{ paddingTop: 8 }}>
        <ShellGroup title="Gray-Scott regimes">
          {PRESETS.map((p) => <ShellItem key={p.id} on={s.preset === p.id} name={p.name} blurb={p.blurb} onClick={() => pick(p.id)} />)}
        </ShellGroup>
      </div>
    ),
    foot: <><span className="kbd">[</span> <span className="kbd">]</span> presets · <span className="kbd">B</span> brush · <span className="kbd">Space</span> pause</>,
  };

  const right = {
    label: 'Inspector',
    title: presetName,
    sub: preset ? preset.blurb : 'Your own feed and kill rates',
    content: (
      <>
        <Panel title="Chemistry" icon={<IconSliders />} extra={preset ? <Button size="sm" variant="text" onClick={() => pick(preset.id)} tip="Back to the preset">Reset</Button> : undefined}>
          <Slider label="Feed" value={s.f} min={0.005} max={0.11} step={0.0005} onChange={(v) => update({ f: v, preset: s.preset === 'map' ? 'map' : 'custom' })} format={(v) => v.toFixed(4)} hint="How fast U is fed in. Small changes move between regimes." disabled={s.preset === 'map'} />
          <Slider label="Kill" value={s.k} min={0.04} max={0.072} step={0.0001} onChange={(v) => update({ k: v, preset: s.preset === 'map' ? 'map' : 'custom' })} format={(v) => v.toFixed(4)} hint="How fast V is removed." disabled={s.preset === 'map'} />
          <More>
            <Slider label="Diffusion" value={s.du} min={0.3} max={1} step={0.01} onChange={(v) => update({ du: v })} hint="Lower makes finer, tighter features." />
            <Slider label="V to U ratio" value={s.ratio} min={0.25} max={0.75} step={0.01} onChange={(v) => update({ ratio: v })} hint="Turing patterns need V to spread slower than U." />
            <Slider label="Spread across plate" value={s.vary} min={0} max={1} step={0.01} onChange={(v) => update({ vary: v })} hint="Feed and kill drift across the plate, so regimes blend." disabled={s.preset === 'map'} />
            {s.vary > 0 && s.preset !== 'map' ? <Slider label="Spread direction" value={s.varyAngle} min={0} max={360} step={1} onChange={(v) => update({ varyAngle: v })} format={(v) => `${Math.round(v)}°`} /> : null}
          </More>
        </Panel>
        <Panel title="Mask" icon={<IconShape />} extra={s.mask.shape !== 'none' ? <Button size="sm" variant="text" onClick={() => update({ mask: { ...MASK_DEFAULTS, shape: s.mask.shape, text: s.mask.text } })} tip="Back to defaults">Reset</Button> : undefined}>
          <Select<MaskShape>
            label="Grow inside"
            value={s.mask.shape}
            onChange={(shape) => {
              setMask({ shape });
              if (shape === 'picture' && !picture) void choosePicture();
              if (shape === 'drawn') setBrushMode('area');
              setPlaying(true);
            }}
            options={[
              { value: 'none', label: 'The whole plate' },
              { value: 'circle', label: 'Circle' },
              { value: 'ring', label: 'Ring' },
              { value: 'square', label: 'Square' },
              { value: 'hexagon', label: 'Hexagon' },
              { value: 'triangle', label: 'Triangle' },
              { value: 'star', label: 'Star' },
              { value: 'heart', label: 'Heart' },
              { value: 'text', label: 'Text' },
              { value: 'picture', label: 'A picture' },
              { value: 'drawn', label: 'An area you draw' },
            ]}
          />
          {s.mask.shape === 'none' ? <span className="field-hint">Pick a shape and the pattern only grows inside it. You can also drop or paste a picture.</span> : null}
          {s.mask.shape === 'text' ? (
            <div className="field">
              <div className="field-head"><span className="field-label">Words</span></div>
              <input className="input" value={s.mask.text} maxLength={40} onChange={(e) => setMask({ text: e.target.value })} aria-label="Mask text" style={{ fontWeight: 700 }} />
              <span className="field-hint">Type | to start a new line.</span>
            </div>
          ) : null}
          {s.mask.shape === 'picture' ? (
            <>
              <Button block icon={<IconImage />} onClick={() => void choosePicture()}>{picture ? `Change picture (${picture.name})` : 'Choose a picture'}</Button>
              <Slider label="Dark enough" value={s.mask.cut} min={0.05} max={0.95} step={0.01} onChange={(v) => setMask({ cut: v })} format={(v) => `${Math.round(v * 100)}%`} hint="Parts darker than this are inside. Drop or paste a picture any time." />
            </>
          ) : null}
          {s.mask.shape === 'drawn' ? (
            <>
              <div style={{ display: 'flex', gap: 8 }}>
                <Button icon={<IconPencil />} active={brushMode === 'area'} onClick={() => setBrushMode((m) => (m === 'area' ? 'off' : 'area'))}>Draw area</Button>
                <Button icon={<IconTrash />} onClick={() => eng.current?.clearDrawnMask()}>Clear</Button>
              </div>
              <span className="field-hint">Paint where the pattern may grow. Cut in the brush menu takes area away. Brush size is under Simulation. A drawn area stays on this device.</span>
            </>
          ) : null}
          {s.mask.shape !== 'none' && s.mask.shape !== 'drawn' ? (
            <>
              <Slider label="Size" value={s.mask.size} min={0.1} max={1.5} step={0.01} onChange={(v) => setMask({ size: v })} format={(v) => `${Math.round(v * 100)}%`} />
              {s.mask.shape === 'ring' ? <Slider label="Ring thickness" value={s.mask.band} min={0.05} max={0.9} step={0.01} onChange={(v) => setMask({ band: v })} format={(v) => `${Math.round(v * 100)}%`} /> : null}
              <More>
                <Slider label="Across" value={s.mask.x} min={-1} max={1} step={0.01} onChange={(v) => setMask({ x: v })} format={(v) => v.toFixed(2)} />
                <Slider label="Up" value={s.mask.y} min={-1} max={1} step={0.01} onChange={(v) => setMask({ y: v })} format={(v) => v.toFixed(2)} />
                {s.mask.shape !== 'circle' && s.mask.shape !== 'ring' ? <Slider label="Rotate" value={s.mask.rot} min={-180} max={180} step={1} onChange={(v) => setMask({ rot: v })} format={(v) => `${Math.round(v)}°`} /> : null}
              </More>
            </>
          ) : null}
          {s.mask.shape !== 'none' ? (
            <>
              <More>
                <Slider label="Edge feather" value={s.mask.soft} min={0} max={1} step={0.01} onChange={(v) => setMask({ soft: v })} format={(v) => (v ? `${Math.round(v * 100)}%` : 'Hard')} hint="A soft edge lets the pattern thin out towards the border." />
                <Slider label="Outline" value={s.mask.outline} min={0} max={1} step={0.05} onChange={(v) => setMask({ outline: v })} format={(v) => (v ? `${Math.round(v * 100)}%` : 'Off')} hint="An accent line along the edge of the shape." />
                <Switch label="Grow outside instead" checked={s.mask.invert} onChange={(v) => setMask({ invert: v })} />
              </More>
            </>
          ) : null}
        </Panel>
        <Panel title="Simulation" icon={<IconStep />}>
          <Slider noVary label="Speed" value={s.speed} min={1} max={40} step={1} onChange={(v) => update({ speed: v })} format={(v) => `${v}×`} hint="Solver steps per frame." />
          <div className="field">
            <div className="field-head"><span className="field-label">Resolution</span></div>
            <Segmented value={String(s.res)} onChange={(v) => update({ res: Number(v) })} label="Resolution" options={[{ value: '0.25', label: 'Coarse' }, { value: '0.5', label: 'Fine' }, { value: '1', label: 'Full' }]} />
            <span className="field-hint">Coarse grows big shapes fast; Full is detailed and heavier.</span>
          </div>
          <Select<SeedKind>
            label="Start from"
            value={s.seedKind}
            onChange={(v) => { update({ seedKind: v }); setPlaying(true); }}
            options={[{ value: 'spots', label: 'Scattered spots' }, { value: 'centre', label: 'One centre square' }, { value: 'ring', label: 'Rings' }, { value: 'noise', label: 'Noise' }, { value: 'stripes', label: 'Stripes' }]}
          />
          <More>
            {s.seedKind === 'spots' || s.seedKind === 'noise' ? (
              <>
                <Slider noVary label="Seed density" value={s.density} min={0.03} max={0.7} step={0.01} onChange={(v) => update({ density: v })} format={(v) => `${Math.round(v * 100)}%`} hint="How much of the plate starts reacting." />
                <Slider noVary label="Seed size" value={s.seedScale} min={3} max={40} step={1} onChange={(v) => update({ seedScale: v })} format={(v) => `${v} across`} hint="Fewer, bigger seeds or many small ones." />
              </>
            ) : null}
            <Slider label="Feed drift" value={s.drift} min={0} max={0.4} step={0.01} onChange={(v) => update({ drift: v })} format={(v) => (v ? `±${Math.round(v * 100)}%` : 'Off')} hint="Swings the feed slowly so the pattern keeps changing." disabled={s.preset === 'map'} />
            {s.drift > 0 && s.preset !== 'map' ? <Slider label="Drift rate" value={s.driftRate} min={0.1} max={5} step={0.1} onChange={(v) => update({ driftRate: v })} format={(v) => `${v.toFixed(1)}×`} /> : null}
          </More>
          <Slider noVary label="Brush size" value={s.brush} min={2} max={80} step={1} onChange={(v) => update({ brush: v })} format={(v) => `${v}px`} />
        </Panel>
        <Panel title="Colour" icon={<IconPalette />}>
          <PaletteSwatches value={s.pal} onChange={(pal) => update({ pal })} />
          <ColourFxControls value={s.fx} pal={s.pal} onChange={(fx) => update({ fx })} />
          <div className="field">
            <div className="field-head"><span className="field-label">Look</span></div>
            <Segmented<Look> value={s.look} onChange={(look) => update({ look })} label="Look" options={[{ value: 'smooth', label: 'Smooth' }, { value: 'contour', label: 'Contour' }, { value: 'relief', label: 'Relief' }]} />
          </div>
          {s.look === 'smooth' ? <Slider label="Edge softness" value={s.soft} min={0.01} max={0.3} step={0.005} onChange={(v) => update({ soft: v })} hint="Crisp cut-out or soft gradient." /> : null}
          {s.look === 'relief' ? (
            <>
              <Slider label="Light direction" value={s.light} min={0} max={360} step={1} onChange={(v) => update({ light: v })} format={(v) => `${Math.round(v)}°`} />
              <Slider label="Relief depth" value={s.depth} min={1} max={30} step={0.5} onChange={(v) => update({ depth: v })} />
            </>
          ) : null}
          <Slider label="Edge level" value={s.level} min={0.08} max={0.4} step={0.005} onChange={(v) => update({ level: v })} hint="Where ink meets paper. Also the line the SVG traces." />
          <More>
            <Slider label="Accent" value={s.accent} min={0} max={1} step={0.05} onChange={(v) => update({ accent: v })} />
            <Switch label="Invert" checked={s.invert} onChange={(v) => update({ invert: v })} />
          </More>
        </Panel>
      </>
    ),
  };

  const formats = [
    { kind: 'png' as const, label: 'Seamless PNG', desc: 'The plate wraps, so the image tiles edge to edge.', icon: <IconImage /> },
    { kind: 'svg' as const, label: 'Contour SVG', desc: 'Traced outlines of the pattern, ordered for a pen plotter.', icon: <IconVector /> },
    { kind: 'video' as const, label: 'Video', desc: 'Record the growth as WebM. Stop it from the toolbar.', icon: <IconFilm />, disabled: !canRecord() },
  ];

  return (
    <ToolShell
      toolId={TOOL_ID}
      left={left}
      right={right}
      toolbar={toolbar}
      hostRef={hostRef}
      hotkeys={!exportOpen}
      onGallery={saveToGallery}
      onShare={shareLink}
      onExport={() => setExportOpen(true)}
      stageExtra={err ? <div className="tshell-hint" style={{ whiteSpace: 'normal', top: '40%' }}>Morphogen needs WebGL2 with float textures. {err}</div> : brushMode !== 'off' ? <div className="tshell-hint">{brushMode === 'area' ? 'Paint the area the pattern may grow in.' : brushMode === 'cut' ? 'Drag to cut area away.' : `Drag on the plate to ${brushMode === 'paint' ? 'seed V' : 'wipe it away'}. Works while paused.`}</div> : null}
      status={{
        name: presetName,
        blurb: s.preset === 'map' ? preset?.blurb : `feed ${s.f.toFixed(4)} · kill ${s.k.toFixed(4)}`,
        meta: st ? `${st.w}×${st.h} · ${st.steps.toLocaleString()} steps · ${st.fps} fps` : undefined,
      }}
    >
      <ExportDialog<ExportKind>
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        formats={formats}
        onExport={(k) => void exportNow(k)}
        action="Export"
        options={(k) => k === 'png' ? (
          <div className="field">
            <div className="field-head"><span className="field-label">Width</span></div>
            <Segmented value={pngSize} onChange={setPngSize} label="Width" options={['1024', '2048', '4096'].map((v) => ({ value: v, label: v }))} />
            <span className="field-hint">Rendered from the simulation with smooth edges, at the stage's proportions.</span>
          </div>
        ) : k === 'svg' ? (
          <div className="field">
            <div className="field-head"><span className="field-label">Contour lines</span></div>
            <Segmented value={svgLevels} onChange={setSvgLevels} label="Levels" options={['1', '3', '5'].map((v) => ({ value: v, label: v === '1' ? 'Edge only' : `${v} levels` }))} />
            <span className="field-hint">One level traces the edge you see. More levels give a topographic look, alternating ink and accent pens.</span>
          </div>
        ) : (
          <p className="field-hint">Recording starts when you press Record and plays the simulation. Press Stop in the toolbar (or V) to save.</p>
        )}
      />
    </ToolShell>
  );
}

