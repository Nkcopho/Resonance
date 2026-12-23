// ---------------------------------------------------------------------------
// TESSERA (working name): Resonance's tiling and pattern maker.
//
// Three families, one engine:
//   Symmetry   the 17 wallpaper groups, with a generated motif and strokes
//              you draw yourself, repeated by the group
//   Islamic    star patterns by Hankin's polygons-in-contact method
//   Truchet    random tile rotations: paths, mazes, waves
// Every pattern has a seamless rectangular repeat, exported as PNG or SVG.
//
// Layout follows the suite spec: patterns panel left, toolbar over a dotted
// stage with a status bar, inspector right; both panels collapse.
// ---------------------------------------------------------------------------
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createEngine, type DrawTool, type TesseraEngine } from './engine/engine';
import { DEFAULTS, decodeSettings, encodeSettings, sanitize, type Family, type Settings } from './engine/state';
import { GROUPS, LATTICE_NAMES, getGroup, type LatticeKind, type MotifKind, type Stroke } from './engine/wallpaper';
import { TILINGS, getTiling, type IslamicStyle } from './engine/islamic';
import { TRUCHET_SETS, type TruchetSet } from './engine/truchet';
import { renderTile, tileSvg } from './engine/render';
import { SuiteHeader } from '../../suite/SuiteHeader';
import { VaryProvider } from '../../ui/vary';
import { VaryButtons } from '../../suite/Vary';
import { useToolCommands } from '../../suite/commands';
import type { Command } from '../../ui/CommandPalette';
import { Button, Modal, Panel, Segmented, Select, Slider, Switch } from '../../ui/components';
import {
  IconDice, IconDownload, IconGrid, IconImage, IconPalette, IconPanelLeft, IconPanelRight, IconPencil,
  IconReset, IconShare, IconSliders, IconStar, IconUndo, IconRedo, IconVector, IconClose, IconEraser, IconLine, IconBlank,
} from '../../ui/icons';
import { PALETTES, getPalette } from '../../shared/palettes';
import { useRoute, absoluteUrl, replaceQuery } from '../../shared/router';
import { copyText } from '../../shared/codec';
import { toast } from '../../shared/toast';
import { useHotkeys, modLabel } from '../../shared/hotkeys';
import { load, save } from '../../shared/storage';
import { saveFile, stampName, downloadsLikelyBlocked } from '../../shared/files';
import { addToGallery, thumbnailOf } from '../../shared/gallery';
import './tessera.css';

const TOOL_ID = 'tessera';

const FAMILIES: { value: Family; label: string }[] = [
  { value: 'wallpaper', label: 'Symmetry' },
  { value: 'islamic', label: 'Islamic' },
  { value: 'truchet', label: 'Truchet' },
];

const LATTICE_ORDER: LatticeKind[] = ['oblique', 'rect', 'centered', 'square', 'hex'];

/** the selectable variants of each family, in browser order */
function variants(f: Family): string[] {
  if (f === 'islamic') return TILINGS.map((t) => t.id);
  if (f === 'truchet') return TRUCHET_SETS.map((t) => t.id);
  return LATTICE_ORDER.flatMap((l) => GROUPS.filter((g) => g.lattice === l).map((g) => g.id));
}

function variantOf(s: Settings): string {
  return s.family === 'islamic' ? s.is.tiling : s.family === 'truchet' ? s.tr.set : s.wp.group;
}

function describe(s: Settings): { name: string; blurb: string } {
  if (s.family === 'islamic') {
    const t = getTiling(s.is.tiling);
    return { name: `${t.name} ${t.config}`, blurb: t.blurb };
  }
  if (s.family === 'truchet') {
    const t = TRUCHET_SETS.find((x) => x.id === s.tr.set) ?? TRUCHET_SETS[0];
    return { name: `Truchet ${t.name.toLowerCase()}`, blurb: t.blurb };
  }
  const g = getGroup(s.wp.group);
  return { name: g.name, blurb: g.blurb };
}

type ExportKind = 'png' | 'svg' | 'view';

export default function TesseraApp() {
  const route = useRoute();
  const [settings, setSettings] = useState<Settings>(() => {
    const saved = sanitize(load<unknown>('tessera:session', DEFAULTS));
    const shared = route.query.get('s');
    const fromLink = shared ? decodeSettings(shared, saved) : null;
    if (shared && !fromLink) toast('That share link could not be read', 'error');
    return fromLink ?? saved;
  });
  const [guides, setGuides] = useState(() => load('tessera:guides', false));
  const [drawOn, setDrawOn] = useState(false);
  const [drawAccent, setDrawAccent] = useState(false);
  const [tool, setTool] = useState<DrawTool>('pen');
  const [brush, setBrush] = useState(() => load('tessera:brush', { pen: 4, eraser: 24 }));
  const brushSize = tool === 'eraser' ? brush.eraser : brush.pen;
  const setBrushSize = (v: number) => setBrush((b) => (tool === 'eraser' ? { ...b, eraser: v } : { ...b, pen: v }));
  // drawing history: each entry is a whole stroke list, so undo covers pen, line, eraser and clear.
  // Starting blank stores the whole previous settings instead, so undo brings the old pattern back.
  type Step = Stroke[] | { settings: Settings };
  const past = useRef<Step[]>([]);
  const future = useRef<Step[]>([]);
  const [, bumpHistory] = useState(0);
  const [leftOpen, setLeftOpen] = useState(() => load('tessera:left', window.innerWidth > 900));
  const [rightOpen, setRightOpen] = useState(() => load('tessera:right', window.innerWidth > 720));
  const [exportOpen, setExportOpen] = useState(false);
  const [stage, setStage] = useState({ w: 0, h: 0 });

  const hostRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<TesseraEngine | null>(null);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const update = useCallback((fn: (s: Settings) => Settings) => setSettings((s) => fn(s)), []);
  const commitStrokes = useCallback((next: Stroke[]) => {
    past.current = [...past.current.slice(-99), settingsRef.current.wp.strokes];
    future.current = [];
    bumpHistory((n) => n + 1);
    setSettings((s) => ({ ...s, wp: { ...s.wp, strokes: next } }));
  }, []);
  const setWp = (patch: Partial<Settings['wp']>) => update((s) => ({ ...s, wp: { ...s.wp, ...patch } }));
  const setIs = (patch: Partial<Settings['is']>) => update((s) => ({ ...s, is: { ...s.is, ...patch } }));
  const setTr = (patch: Partial<Settings['tr']>) => update((s) => ({ ...s, tr: { ...s.tr, ...patch } }));

  // ---- engine lifecycle -----------------------------------------------------
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const e = createEngine(host, {
      onStroke: (st) => commitStrokes([...settingsRef.current.wp.strokes, st]),
      onStrokes: (all) => commitStrokes(all),
      onZoom: (z) => update((s) => ({ ...s, zoom: z })),
    });
    engineRef.current = e;
    e.set(settingsRef.current);
    const ro = new ResizeObserver(() => setStage(e.size()));
    ro.observe(host);
    return () => { ro.disconnect(); e.destroy(); engineRef.current = null; };
  }, [update]);

  const [dims, setDims] = useState({ W: 0, H: 0 });
  useEffect(() => {
    const e = engineRef.current;
    if (!e) return;
    e.set(settings);
    const p = e.pattern();
    if (p) setDims((d) => (d.W === p.W && d.H === p.H ? d : { W: p.W, H: p.H }));
  }, [settings]);
  useEffect(() => { engineRef.current?.setGuides(guides); save('tessera:guides', guides); }, [guides]);
  const canDraw = settings.family === 'wallpaper';
  useEffect(() => { engineRef.current?.setDraw(drawOn && canDraw, { tool, accent: drawAccent, size: brushSize }); }, [drawOn, drawAccent, canDraw, tool, brushSize]);
  useEffect(() => save('tessera:brush', brush), [brush]);
  useEffect(() => {
    const t = setTimeout(() => save('tessera:session', settings), 400);
    return () => clearTimeout(t);
  }, [settings]);
  useEffect(() => save('tessera:left', leftOpen), [leftOpen]);
  useEffect(() => save('tessera:right', rightOpen), [rightOpen]);

  // ---- actions ----------------------------------------------------------------
  const newSeed = () => update((s) => ({ ...s, seed: Math.floor(Math.random() * 1e9) }));
  const applyStep = (step: Step) => {
    if (Array.isArray(step)) setWp({ strokes: step });
    else setSettings({ ...step.settings, zoom: settingsRef.current.zoom });
  };
  // the opposite of a step, taken from the current state
  const mirrorOf = (step: Step): Step => (Array.isArray(step) ? settingsRef.current.wp.strokes : { settings: settingsRef.current });
  const undo = () => {
    const prev = past.current.pop();
    if (!prev) return;
    future.current.push(mirrorOf(prev));
    bumpHistory((n) => n + 1);
    applyStep(prev);
  };
  const redo = () => {
    const next = future.current.pop();
    if (!next) return;
    past.current.push(mirrorOf(next));
    bumpHistory((n) => n + 1);
    applyStep(next);
  };
  // start from scratch: an empty symmetry tile (no generated motif, no strokes) with the pen ready
  const startBlank = () => {
    const s = settingsRef.current;
    const already = s.family === 'wallpaper' && s.wp.motif === 'none' && !s.wp.strokes.length;
    if (!already) {
      past.current = [...past.current.slice(-99), { settings: s }];
      future.current = [];
      bumpHistory((n) => n + 1);
      setSettings({ ...s, family: 'wallpaper', wp: { ...s.wp, motif: 'none', strokes: [] } });
    }
    setTool('pen');
    setDrawOn(true);
    setGuides(true);
    setRightOpen(true);
    const g = getGroup(s.wp.group);
    toast(already
      ? `Draw anywhere. ${g.name} repeats every stroke.`
      : `Blank tile in ${g.name}. Draw and it repeats every stroke. ${modLabel} Z brings the old pattern back.`, 'info', 5000);
  };
  const clearStrokes = () => {
    if (!settingsRef.current.wp.strokes.length) return;
    commitStrokes([]);
    toast(`Drawing cleared. ${modLabel} Z brings it back.`);
  };
  const pickTool = (t: DrawTool) => { setTool(t); setDrawOn(true); };
  const pick = (family: Family, id: string) => {
    update((s) => {
      if (family === 'islamic') return { ...s, family, is: { ...s.is, tiling: id } };
      if (family === 'truchet') return { ...s, family, tr: { ...s.tr, set: id as TruchetSet } };
      return { ...s, family, wp: { ...s.wp, group: id } };
    });
    if (window.innerWidth < 900) setLeftOpen(false);
  };
  const cycle = (dir: 1 | -1) => {
    const s = settingsRef.current;
    const list = variants(s.family);
    const i = list.indexOf(variantOf(s));
    pick(s.family, list[(i + dir + list.length) % list.length]);
  };
  const setFamily = (f: Family) => update((s) => ({ ...s, family: f }));

  const sharePayload = () => encodeSettings(settingsRef.current);
  const shareLink = async () => {
    const payload = sharePayload();
    replaceQuery({ s: payload });
    const ok = await copyText(absoluteUrl(`/${TOOL_ID}`, { s: payload }));
    toast(ok ? 'Share link copied. It recreates this exact pattern.' : 'Share link is in the address bar', ok ? 'success' : 'info');
  };
  const saveToGallery = () => {
    const s = settingsRef.current;
    addToGallery({
      tool: TOOL_ID,
      name: `${describe(s).name} · ${getPalette(s.pal).name}`,
      s: sharePayload(),
      thumb: thumbnailOf(engineRef.current?.canvas()),
    });
    toast('Saved to the gallery on the home screen', 'success');
  };

  const exportNow = async (kind: ExportKind, reps: number, px: number, transparent: boolean) => {
    const e = engineRef.current;
    if (!e) return;
    setExportOpen(false);
    if (downloadsLikelyBlocked()) toast('Downloads may be blocked in this embedded preview. Open Resonance in its own tab to save files.', 'error', 5000);
    const s = settingsRef.current;
    const name = `tessera_${variantOf(s)}`;
    let ok = false;
    if (kind === 'svg') {
      const svg = tileSvg(e.pattern(), e.colours(), { reps, pxWidth: px, transparent, title: `${describe(s).name}, Resonance` });
      ok = await saveFile(new Blob([svg], { type: 'image/svg+xml' }), stampName(name, 'svg'));
    } else {
      const c = kind === 'view' ? e.canvas() : renderTile(e.pattern(), e.colours(), px, { reps, transparent, maxSide: 8192 });
      const blob = await new Promise<Blob | null>((res) => c.toBlob(res, 'image/png'));
      ok = blob ? await saveFile(blob, stampName(kind === 'view' ? `${name}_view` : name, 'png')) : false;
    }
    if (ok) toast(kind === 'svg' ? 'Seamless SVG tile saved' : kind === 'png' ? 'Seamless PNG tile saved' : 'PNG saved', 'success');
  };
  const quickPng = () => void exportNow('png', 1, 2048, false);

  const live = useRef({ shareLink, saveToGallery, quickPng, newSeed, undo, redo, cycle, startBlank });
  live.current = { shareLink, saveToGallery, quickPng, newSeed, undo, redo, cycle, startBlank };

  // ---- shortcuts ------------------------------------------------------------------
  useHotkeys({
    r: newSeed,
    n: startBlank,
    d: () => canDraw && setDrawOn((o) => !o),
    p: () => canDraw && pickTool('pen'),
    l: () => canDraw && pickTool('line'),
    e: () => canDraw && pickTool('eraser'),
    'mod+y': redo,
    g: () => setGuides((o) => !o),
    s: quickPng,
    h: saveToGallery,
    x: () => setExportOpen(true),
    '1': () => setFamily('wallpaper'),
    '2': () => setFamily('islamic'),
    '3': () => setFamily('truchet'),
    '[': () => cycle(-1),
    ']': () => cycle(1),
    // the hotkey map drops Shift on letters, so read it here for redo
    'mod+z': (e) => (e.shiftKey ? redo() : undo()),
    'mod+b': () => setLeftOpen((o) => !o),
    'mod+.': () => setRightOpen((o) => !o),
  }, !exportOpen);

  const commands = useMemo<Command[]>(() => [
    { id: 'ts:seed', group: 'Tessera', label: 'New seed', keywords: 'random dice motif', kbd: 'R', run: () => live.current.newSeed() },
    { id: 'ts:blank', group: 'Tessera', label: 'New blank pattern', keywords: 'scratch empty start fresh clean draw new', kbd: 'N', run: () => live.current.startBlank() },
    { id: 'ts:draw', group: 'Tessera', label: 'Toggle symmetry drawing', keywords: 'pen draw sketch', kbd: 'D', run: () => setDrawOn((o) => !o) },
    { id: 'ts:pen', group: 'Tessera', label: 'Pen', keywords: 'draw brush freehand', kbd: 'P', run: () => { setTool('pen'); setDrawOn(true); } },
    { id: 'ts:line', group: 'Tessera', label: 'Straight line', keywords: 'draw ruler', kbd: 'L', run: () => { setTool('line'); setDrawOn(true); } },
    { id: 'ts:eraser', group: 'Tessera', label: 'Eraser', keywords: 'rub out delete erase rubber', kbd: 'E', run: () => { setTool('eraser'); setDrawOn(true); } },
    { id: 'ts:undo', group: 'Tessera', label: 'Undo', kbd: `${modLabel} Z`, run: () => live.current.undo() },
    { id: 'ts:redo', group: 'Tessera', label: 'Redo', kbd: `${modLabel} Shift Z`, run: () => live.current.redo() },
    { id: 'ts:guides', group: 'Tessera', label: 'Show or hide the repeat cell', keywords: 'grid lattice guides', kbd: 'G', run: () => setGuides((o) => !o) },
    { id: 'ts:share', group: 'Tessera', label: 'Copy share link', keywords: 'url link', run: () => void live.current.shareLink() },
    { id: 'ts:fav', group: 'Tessera', label: 'Save to gallery', keywords: 'favourite favorite star keep', kbd: 'H', run: () => live.current.saveToGallery() },
    { id: 'ts:png', group: 'Export', label: 'Save seamless PNG tile', kbd: 'S', run: () => live.current.quickPng() },
    { id: 'ts:export', group: 'Export', label: 'Export tile (PNG or SVG)', keywords: 'svg vector textile repeat', kbd: 'X', run: () => setExportOpen(true) },
    ...FAMILIES.map((f, i) => ({ id: `ts:fam:${f.value}`, group: 'Patterns', label: `${f.label} patterns`, kbd: String(i + 1), run: () => setFamily(f.value) })),
    ...GROUPS.map((g) => ({ id: `ts:g:${g.id}`, group: 'Patterns', label: `Symmetry group ${g.name}`, keywords: g.blurb, run: () => pick('wallpaper', g.id) })),
    ...TILINGS.map((t) => ({ id: `ts:i:${t.id}`, group: 'Patterns', label: `Islamic: ${t.name} ${t.config}`, keywords: t.blurb, run: () => pick('islamic', t.id) })),
    ...TRUCHET_SETS.map((t) => ({ id: `ts:t:${t.id}`, group: 'Patterns', label: `Truchet: ${t.name}`, keywords: t.blurb, run: () => pick('truchet', t.id) })),
    ...PALETTES.map((p) => ({ id: `ts:pal:${p.id}`, group: 'Palette', label: `Palette: ${p.name}`, keywords: 'colour color', run: () => update((s) => ({ ...s, pal: p.id })) })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [update]);
  useToolCommands(commands);

  // ---- render -----------------------------------------------------------------------
  const info = describe(settings);
  const current = variantOf(settings);
  const group = getGroup(settings.wp.group);
  const tileW = Math.round(dims.W * settings.zoom);
  const tileH = Math.round(dims.H * settings.zoom);

  const headerRight = (
    <>
      <Button variant="text" iconOnly icon={<IconStar />} tip="Save to gallery (H)" onClick={saveToGallery} />
      <Button variant="text" iconOnly icon={<IconShare />} tip="Copy share link" onClick={() => void shareLink()} className="hide-sm" />
      <Button icon={<IconDownload />} onClick={() => setExportOpen(true)} className="hide-sm">Export</Button>
      <Button iconOnly icon={<IconDownload />} tip="Export" onClick={() => setExportOpen(true)} className="show-sm" />
      <span className="divider-v hide-sm" />
      <Button variant="text" iconOnly active={leftOpen} icon={<IconPanelLeft />} tip={`Patterns (${modLabel} B)`} onClick={() => setLeftOpen((o) => !o)} />
      <Button variant="text" iconOnly active={rightOpen} icon={<IconPanelRight />} tip={`Inspector (${modLabel} .)`} onClick={() => setRightOpen((o) => !o)} />
    </>
  );

  return (
    <div className={`tessera${leftOpen ? ' left-open' : ''}${rightOpen ? ' right-open' : ''}`}>
      <SuiteHeader toolId={TOOL_ID} right={headerRight} />
      <div className="ts-body">
        {/* ---------- pattern browser ---------- */}
        <aside className="ts-sider ts-left" aria-label="Patterns" hidden={!leftOpen}>
          <div className="ts-family">
            <Segmented value={settings.family} onChange={setFamily} label="Pattern family" options={FAMILIES} />
          </div>
          <nav className="ts-list">
            {settings.family === 'wallpaper'
              ? LATTICE_ORDER.map((l) => (
                <div key={l} className="ts-group">
                  <div className="ts-group-title">{LATTICE_NAMES[l]}</div>
                  {GROUPS.filter((g) => g.lattice === l).map((g) => (
                    <button key={g.id} type="button" className={`ts-item${current === g.id ? ' on' : ''}`} onClick={() => pick('wallpaper', g.id)} title={g.blurb}>
                      <span className="ts-item-code">{g.name}</span>
                      <span className="ts-item-blurb">{g.blurb}</span>
                    </button>
                  ))}
                </div>
              ))
              : settings.family === 'islamic'
                ? (
                  <div className="ts-group">
                    <div className="ts-group-title">Underlying tiling</div>
                    {TILINGS.map((t) => (
                      <button key={t.id} type="button" className={`ts-item${current === t.id ? ' on' : ''}`} onClick={() => pick('islamic', t.id)} title={t.blurb}>
                        <span className="ts-item-code">{t.config}</span>
                        <span className="ts-item-blurb">{t.name}</span>
                      </button>
                    ))}
                  </div>
                )
                : (
                  <div className="ts-group">
                    <div className="ts-group-title">Tile set</div>
                    {TRUCHET_SETS.map((t) => (
                      <button key={t.id} type="button" className={`ts-item${current === t.id ? ' on' : ''}`} onClick={() => pick('truchet', t.id)} title={t.blurb}>
                        <span className="ts-item-name">{t.name}</span>
                        <span className="ts-item-blurb">{t.blurb}</span>
                      </button>
                    ))}
                  </div>
                )}
          </nav>
          <div className="ts-left-foot t-tertiary t-sm">
            <span className="kbd">[</span> <span className="kbd">]</span> previous and next · <span className="kbd">1</span>–<span className="kbd">3</span> family
          </div>
        </aside>

        {/* ---------- stage ---------- */}
        <div className="ts-center">
          <div className="tool-toolbar" role="toolbar" aria-label="Pattern">
            <Button icon={<IconBlank />} tip="Start a blank pattern and draw it yourself (N)" onClick={startBlank} className="hide-sm">Blank</Button>
            <Button iconOnly icon={<IconBlank />} tip="Start a blank pattern (N)" onClick={startBlank} className="show-sm" />
            <Button variant="primary" icon={<IconDice />} tip="New seed (R)" onClick={newSeed} disabled={settings.family === 'islamic'}>
              New seed
            </Button>
            {canDraw ? (
              <>
                <span className="divider-v" />
                <Button icon={<IconPencil />} active={drawOn && tool === 'pen'} tip="Pen (P)" onClick={() => (drawOn && tool === 'pen' ? setDrawOn(false) : pickTool('pen'))} className="hide-sm">Pen</Button>
                <Button iconOnly icon={<IconPencil />} active={drawOn && tool === 'pen'} tip="Pen (P)" onClick={() => (drawOn && tool === 'pen' ? setDrawOn(false) : pickTool('pen'))} className="show-sm" />
                <Button iconOnly icon={<IconLine />} active={drawOn && tool === 'line'} tip="Straight line (L). Hold Shift to snap the angle." onClick={() => (drawOn && tool === 'line' ? setDrawOn(false) : pickTool('line'))} />
                <Button iconOnly icon={<IconEraser />} active={drawOn && tool === 'eraser'} tip="Eraser (E)" onClick={() => (drawOn && tool === 'eraser' ? setDrawOn(false) : pickTool('eraser'))} />
                {drawOn ? (
                  <>
                    {tool !== 'eraser' ? (
                      <Segmented
                        size="sm"
                        value={drawAccent ? 'accent' : 'ink'}
                        onChange={(v) => setDrawAccent(v === 'accent')}
                        label="Pen colour"
                        options={[{ value: 'ink', label: 'Ink' }, { value: 'accent', label: 'Accent' }]}
                      />
                    ) : null}
                  </>
                ) : null}
                <span className="divider-v" />
                <Button iconOnly icon={<IconUndo />} tip={`Undo (${modLabel} Z)`} onClick={undo} disabled={!past.current.length} />
                <Button iconOnly icon={<IconRedo />} tip={`Redo (${modLabel} Shift Z)`} onClick={redo} disabled={!future.current.length} className="hide-sm" />
                <Button iconOnly icon={<IconReset />} tip="Clear drawing" onClick={clearStrokes} disabled={!settings.wp.strokes.length} className="hide-sm" />
              </>
            ) : null}
            <span className="ts-toolbar-gap" />
            <Button variant="text" icon={<IconGrid />} active={guides} tip="Show the repeat cell (G)" onClick={() => setGuides((o) => !o)} className="hide-sm">Cell</Button>
          </div>
          <main className="ts-stage">
            <div className="ts-host" ref={hostRef} />
            {drawOn && canDraw ? (
              <div className="ts-hint">
                {tool === 'eraser'
                  ? `Rub out any copy: ${group.name} erases it everywhere.`
                  : tool === 'line'
                    ? `Drag a line. Shift snaps the angle. ${group.name} repeats it.`
                    : `Draw anywhere. ${group.name} repeats every stroke.`}{' '}
                Middle-drag to pan.
              </div>
            ) : null}
            <footer className="ts-status">
              <span className="ts-status-name">{info.name}</span>
              <span className="ts-status-blurb">{info.blurb}</span>
              <span className="ts-status-meta t-mono">
                tile {tileW}×{tileH} · {Math.round(settings.zoom * 100)}%{settings.family !== 'islamic' ? ` · seed ${settings.seed}` : ''}
              </span>
            </footer>
          </main>
        </div>

        {/* ---------- inspector ---------- */}
        <aside className="ts-sider ts-right" aria-label="Inspector" hidden={!rightOpen}>
          <VaryProvider scope="tessera">
          <div className="ts-inspector-head">
            <div>
              <div className="ts-inspector-title">{info.name}</div>
              <div className="t-tertiary t-sm">{settings.family === 'wallpaper' ? `${LATTICE_NAMES[group.lattice]} lattice · ${group.ops.length} copies per cell` : info.blurb}</div>
            </div>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, flex: 'none' }}>
              <VaryButtons />
              <Button size="sm" variant="text" iconOnly icon={<IconClose />} tip="Close inspector" onClick={() => setRightOpen(false)} className="show-sm" />
            </span>
          </div>

          {settings.family === 'wallpaper' ? (
            <>
              <Panel title="Motif" icon={<IconSliders />} extra={<Button size="sm" variant="text" onClick={() => setWp({ ...DEFAULTS.wp, group: settings.wp.group, strokes: settings.wp.strokes })} tip="Back to defaults">Reset</Button>}>
                <Select<MotifKind>
                  label="Elements"
                  value={settings.wp.motif}
                  onChange={(v) => setWp({ motif: v })}
                  options={[
                    { value: 'mixed', label: 'Mixed' },
                    { value: 'curves', label: 'Curves' },
                    { value: 'leaves', label: 'Leaves' },
                    { value: 'rings', label: 'Rings' },
                    { value: 'shards', label: 'Shards' },
                    { value: 'none', label: 'None (drawing only)' },
                  ]}
                />
                {settings.wp.motif !== 'none' ? (
                  <>
                    <Slider label="Count" value={settings.wp.count} min={1} max={16} step={1} onChange={(v) => setWp({ count: v })} />
                    <Slider label="Size" value={settings.wp.size} min={0.05} max={0.8} step={0.01} onChange={(v) => setWp({ size: v })} />
                    <Slider label="Accent share" value={settings.wp.accent} min={0} max={1} step={0.05} onChange={(v) => setWp({ accent: v })} />
                    <Switch label="Filled shapes" checked={settings.wp.fill} onChange={(v) => setWp({ fill: v })} />
                  </>
                ) : null}
              </Panel>
              {group.lattice === 'oblique' || group.lattice === 'rect' || group.lattice === 'centered' ? (
                <Panel title="Lattice" icon={<IconGrid />}>
                  <Slider label="Cell height" value={settings.wp.ratio} min={0.4} max={2} step={0.05} onChange={(v) => setWp({ ratio: v })} format={(v) => `${v.toFixed(2)}×`} />
                  {group.lattice === 'oblique' ? (
                    <div className="field">
                      <div className="field-head"><span className="field-label">Skew</span></div>
                      <Segmented
                        value={String(settings.wp.skew)}
                        onChange={(v) => setWp({ skew: Number(v) })}
                        label="Skew"
                        options={['0', '0.25', '0.5', '0.75'].map((v) => ({ value: v, label: v === '0' ? 'None' : `${Number(v) * 4}/4` }))}
                      />
                      <span className="field-hint">Quarter steps keep the repeat rectangular, so exports tile.</span>
                    </div>
                  ) : null}
                </Panel>
              ) : null}
              <Panel title="Drawing" icon={<IconPencil />} defaultOpen={settings.wp.strokes.length > 0}>
                <Switch label="Draw on the stage" checked={drawOn} onChange={setDrawOn} hint="Every stroke is repeated by the symmetry group, live." />
                <div className="field">
                  <div className="field-head"><span className="field-label">Tool</span></div>
                  <Segmented<DrawTool>
                    value={tool}
                    onChange={pickTool}
                    label="Drawing tool"
                    options={[{ value: 'pen', label: 'Pen' }, { value: 'line', label: 'Line' }, { value: 'eraser', label: 'Eraser' }]}
                  />
                </div>
                <Slider
                  noVary
                  label={tool === 'eraser' ? 'Eraser size' : 'Pen size'}
                  value={brushSize}
                  min={tool === 'eraser' ? 6 : 1}
                  max={tool === 'eraser' ? 120 : 40}
                  step={1}
                  onChange={setBrushSize}
                  format={(v) => `${v}px`}
                  hint={tool === 'eraser' ? 'Erases drawn strokes only, not the generated motif.' : 'In screen pixels at the current zoom.'}
                />
                <p className="field-hint">{settings.wp.strokes.length ? `${settings.wp.strokes.length} stroke${settings.wp.strokes.length === 1 ? '' : 's'}.` : 'No strokes yet.'}</p>
              </Panel>
            </>
          ) : null}

          {settings.family === 'islamic' ? (
            <Panel title="Construction" icon={<IconSliders />} extra={<Button size="sm" variant="text" onClick={() => setIs({ angle: 67.5, offset: 0 })} tip="Back to defaults">Reset</Button>}>
              <Slider label="Contact angle" value={settings.is.angle} min={15} max={85} step={0.5} onChange={(v) => setIs({ angle: v })} format={(v) => `${v.toFixed(1)}°`} hint="The angle each line leaves its edge at. It sets how sharp the stars are." />
              <Slider label="Edge split" value={settings.is.offset} min={0} max={0.9} step={0.01} onChange={(v) => setIs({ offset: v })} hint="Splits each contact point in two, opening the lines into ribbons." />
              <div className="field">
                <div className="field-head"><span className="field-label">Style</span></div>
                <Segmented<IslamicStyle>
                  value={settings.is.style}
                  onChange={(v) => setIs({ style: v })}
                  label="Style"
                  options={[{ value: 'lines', label: 'Lines' }, { value: 'bands', label: 'Bands' }, { value: 'filled', label: 'Filled' }]}
                />
              </div>
              <Switch label="Show the tiling" checked={settings.is.showTiling} onChange={(v) => setIs({ showTiling: v })} hint="The polygons the stars are built on, in the accent colour." />
            </Panel>
          ) : null}

          {settings.family === 'truchet' ? (
            <Panel title="Tiles" icon={<IconSliders />}>
              <Slider label="Tiles per repeat" value={settings.tr.grid} min={2} max={24} step={2} onChange={(v) => setTr({ grid: v })} hint="Even counts keep two-colour fills seamless." />
              <Slider label="Bias" value={settings.tr.bias} min={0} max={1} step={0.01} onChange={(v) => setTr({ bias: v })} hint="Leans the random choice toward one orientation." />
              <Slider label="Accent share" value={settings.tr.accent} min={0} max={1} step={0.05} onChange={(v) => setTr({ accent: v })} />
              <Switch label="Filled" checked={settings.tr.fill} onChange={(v) => setTr({ fill: v })} />
            </Panel>
          ) : null}

          <Panel title="Colour" icon={<IconPalette />}>
            <div className="ts-swatches" role="radiogroup" aria-label="Palette">
              {PALETTES.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  role="radio"
                  aria-checked={p.id === settings.pal}
                  className={`ts-swatch${p.id === settings.pal ? ' on' : ''}`}
                  onClick={() => update((s) => ({ ...s, pal: p.id }))}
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
            <Slider label="Line weight" value={settings.weight} min={0.3} max={8} step={0.1} onChange={(v) => update((s) => ({ ...s, weight: v }))} />
          </Panel>

          <Panel title="View" icon={<IconImage />}>
            <Slider noVary label="Zoom" value={settings.zoom} min={0.25} max={6} step={0.05} onChange={(v) => update((s) => ({ ...s, zoom: v }))} format={(v) => `${Math.round(v * 100)}%`} hint="Scroll on the stage to zoom, drag to pan." />
            <Switch label="Show repeat cell" checked={guides} onChange={setGuides} hint="Dashed: the lattice cell. Solid: the seamless tile. Never exported." />
          </Panel>
          </VaryProvider>
        </aside>
        {(leftOpen || rightOpen) ? <div className="ts-scrim" onClick={() => { setLeftOpen(false); setRightOpen(false); }} /> : null}
      </div>

      <ExportModal
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        onStart={(k, r, px, t) => void exportNow(k, r, px, t)}
        tileAspect={dims.W ? dims.H / dims.W : 1}
        stage={stage}
      />
    </div>
  );
}

// ---------- export dialog ----------
function ExportModal({ open, onClose, onStart, tileAspect, stage }: {
  open: boolean;
  onClose: () => void;
  onStart: (kind: ExportKind, reps: number, px: number, transparent: boolean) => void;
  tileAspect: number;
  stage: { w: number; h: number };
}) {
  const [kind, setKind] = useState<ExportKind>('png');
  const [reps, setReps] = useState('1');
  const [px, setPx] = useState('2048');
  const [transparent, setTransparent] = useState(false);
  const formats: { kind: ExportKind; label: string; desc: string; icon: React.ReactNode }[] = [
    { kind: 'png', label: 'Seamless PNG tile', desc: 'One repeat, edges that meet perfectly. For fabric, wallpaper and 3D textures.', icon: <IconImage /> },
    { kind: 'svg', label: 'Seamless SVG tile', desc: 'Vector paths, layered by colour, for Illustrator, Inkscape and plotters.', icon: <IconVector /> },
    { kind: 'view', label: 'PNG of the view', desc: 'Exactly what the stage shows now.', icon: <IconImage /> },
  ];
  const w = Number(px);
  const h = Math.round(w * tileAspect);
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  return (
    <Modal
      title="Export"
      open={open}
      onClose={onClose}
      width={640}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" icon={<IconDownload />} onClick={() => onStart(kind, Number(reps), w, transparent)}>Export</Button>
        </>
      }
    >
      <div className="ts-export">
        <div className="ts-export-formats">
          {formats.map((f) => (
            <button key={f.kind} type="button" className={`ts-export-format${kind === f.kind ? ' on' : ''}`} onClick={() => setKind(f.kind)} aria-pressed={kind === f.kind}>
              {f.icon}
              <span><b>{f.label}</b><small>{f.desc}</small></span>
            </button>
          ))}
        </div>
        <div className="ts-export-opts">
          {kind === 'view' ? (
            <p className="field-hint">{Math.round(stage.w * dpr)}×{Math.round(stage.h * dpr)} px, the stage at screen resolution.</p>
          ) : (
            <>
              <div className="field">
                <div className="field-head"><span className="field-label">Repeats per side</span></div>
                <Segmented value={reps} onChange={setReps} label="Repeats" options={['1', '2', '3', '4'].map((v) => ({ value: v, label: `${v}×${v}` }))} />
                <span className="field-hint">1×1 is the smallest seamless tile. More repeats make a swatch that is still seamless.</span>
              </div>
              <div className="field">
                <div className="field-head"><span className="field-label">{kind === 'svg' ? 'Document width' : 'Width'}</span></div>
                <Segmented value={px} onChange={setPx} label="Width" options={['512', '1024', '2048', '4096'].map((v) => ({ value: v, label: v }))} />
              </div>
              <Switch label="Transparent background" checked={transparent} onChange={setTransparent} />
              <p className="field-hint t-mono">{w}×{h} px</p>
            </>
          )}
        </div>
      </div>
    </Modal>
  );
}
