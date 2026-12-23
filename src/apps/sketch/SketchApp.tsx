// ---------------------------------------------------------------------------
// SKETCHBOOK: Resonance's 2D generative studio (24 generators).
//
// Layout (Ant "Layout" with two siders):
//   header    suite header + transport (play, step, reset, new seed) + export
//   left      generator browser: search + groups, one click to switch
//   centre    stage: framed canvas (fill or fixed aspect) + status bar
//   right     inspector: parameters, colour, motion, guide shape, canvas
//
// The p5 engine lives outside React (engine/engine.ts). React only owns
// settings and pushes them in, so sliders never slow the render loop.
// ---------------------------------------------------------------------------
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createEngine, saveStill, type EngineController } from './engine/engine';
import { MODES, getMode, initialParams, defaultsFor } from './engine/modes';
import { decodeShare, encodeShare } from './engine/share';
import { BUILTIN_SHAPES, buildBuiltinShape, shapeFromSvgString, shapeFromText, type NormalizedShape } from './engine/shapeTarget';
import type { MouseMode, Params } from './engine/types';
import { GROUPS, KEY_FOR_MODE, MODE_KEYS, FRAMES } from './catalog';
import { AffectorOverlay } from './AffectorOverlay';
import {
  AFF_FORMS, AFF_KINDS, AFF_SHAPES, kindLabel, newAffector, packAffectors, sanitizeAffector,
  type Affector, type AffForm, type AffKind, type AffShape,
} from './engine/affectors';
import { ExportModal, type ExportKind, type ExportStart } from './ExportModal';
import { SuiteHeader } from '../../suite/SuiteHeader';
import { VaryProvider } from '../../ui/vary';
import { VaryButtons } from '../../suite/Vary';
import { useToolCommands } from '../../suite/commands';
import type { Command } from '../../ui/CommandPalette';
import { Button, Kbd, Panel, Segmented, Select, Slider, Switch } from '../../ui/components';
import {
  IconCursor, IconDice, IconDownload, IconPalette, IconPanelLeft, IconPanelRight, IconPause, IconPlay,
  IconReset, IconSearch, IconShape, IconShare, IconStar, IconSliders, IconSpeed, IconStep, IconClose, IconImage,
  IconAffector, IconTrash,
} from '../../ui/icons';
import { PALETTES } from '../../shared/palettes';
import { useRoute, absoluteUrl, replaceQuery } from '../../shared/router';
import { copyText } from '../../shared/codec';
import { toast } from '../../shared/toast';
import { useHotkeys, modLabel } from '../../shared/hotkeys';
import { load, save } from '../../shared/storage';
import { stampName, pickFile, downloadsLikelyBlocked } from '../../shared/files';
import { addToGallery, thumbnailOf } from '../../shared/gallery';
import './sketch.css';

const TOOL_ID = 'sketchbook';

interface Session {
  mode: string;
  pal: string;
  speed: number;
  params: Record<string, Params>;
  frame: string;
  aff?: Affector[];
}

const cleanAffectors = (list: unknown): Affector[] =>
  Array.isArray(list) ? list.slice(0, 24).map(sanitizeAffector).filter((a): a is Affector => !!a) : [];

function initialState(sharePayload: string | null) {
  const shared = sharePayload ? decodeShare(sharePayload) : null;
  const saved = load<Session | null>('sketch:session', null);
  const params = initialParams();
  // merge saved params (only known keys survive schema changes)
  if (saved?.params) {
    for (const m of MODES) {
      const sp = saved.params[m.id];
      if (sp) for (const k of Object.keys(params[m.id])) if (k in sp) params[m.id][k] = sp[k];
    }
  }
  if (shared && params[shared.mode]) params[shared.mode] = { ...params[shared.mode], ...shared.params };
  const modeOk = (id?: string) => !!id && MODES.some((m) => m.id === id);
  return {
    shared,
    mode: shared && modeOk(shared.mode) ? shared.mode : modeOk(saved?.mode) ? saved!.mode : 'flow',
    pal: shared?.pal ?? saved?.pal ?? 'paper',
    speed: shared?.speed ?? saved?.speed ?? 1,
    params,
    frame: shared?.frm ?? saved?.frame ?? 'fit',
    aff: cleanAffectors(shared ? shared.aff : saved?.aff),
  };
}

export default function SketchApp() {
  const route = useRoute();
  const [init] = useState(() => initialState(route.query.get('s')));
  const shared = init.shared;

  const stageRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<EngineController | null>(null);
  const modeIdRef = useRef(init.mode);

  const [modeId, setModeId] = useState(init.mode);
  const [allParams, setAllParams] = useState<Record<string, Params>>(init.params);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState(init.speed);
  const [paletteId, setPaletteId] = useState(init.pal);
  const [alphaBg, setAlphaBg] = useState(false);
  const [mouseMode, setMouseMode] = useState<MouseMode>('off');
  const [mouseStrength, setMouseStrength] = useState(1);
  const [frame, setFrame] = useState(init.frame);
  const [seed, setSeedView] = useState<number | null>(null);
  const [canvasSize, setCanvasSize] = useState({ w: 800, h: 600 });
  const [capture, setCapture] = useState<{ kind: string; done: number; total: number } | null>(null);
  const [exportOpen, setExportOpen] = useState<ExportKind | null>(null);
  const [leftOpen, setLeftOpen] = useState(() => load('sketch:left', window.innerWidth > 900));
  const [rightOpen, setRightOpen] = useState(() => load('sketch:right', window.innerWidth > 720));
  const [query, setQuery] = useState('');

  // affectors: shapes placed on the canvas that change the particles
  const [affectors, setAffectors] = useState<Affector[]>(init.aff);
  const [selAff, setSelAff] = useState<string | null>(null);
  const [showAff, setShowAff] = useState(() => load('sketch:showAff', true));
  const [lastKind, setLastKind] = useState<AffKind>('swirl');

  // guide shape
  const [shapeKind, setShapeKind] = useState(() => (shared?.shp && shared.shp !== 'svg' ? shared.shp : 'none'));
  const [shapeText, setShapeText] = useState(() => shared?.shpt ?? 'RESONANCE');
  const [svgText, setSvgText] = useState<string | null>(null);
  const [svgName, setSvgName] = useState<string | null>(null);
  const [showGuide, setShowGuide] = useState(true);
  const [shapeTarget, setShapeTarget] = useState<NormalizedShape | null>(null);
  const [clipOn, setClipOn] = useState(shared?.clip ?? false);
  const [clipInvert, setClipInvert] = useState(shared?.clpi ?? false);
  const [clipSoft, setClipSoft] = useState(shared?.clps ?? 0);

  const mode = useMemo(() => getMode(modeId), [modeId]);
  const params = allParams[modeId];
  const capturing = capture !== null;
  const refreshSeed = () => setSeedView(engineRef.current?.debug().seed ?? null);

  // ---- engine lifecycle ----------------------------------------------------
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const engine = createEngine(host, {
      onRandomized: (p) => { setAllParams((prev) => ({ ...prev, [modeIdRef.current]: p })); refreshSeed(); },
      onPlayState: (p) => setPlaying(p),
      onCapture: (v) => setCapture(v ? { kind: v.kind, done: v.done, total: v.total } : null),
      onCaptureError: (msg) => toast(msg, 'error', 4000),
    });
    engineRef.current = engine;
    if (shared) engine.setSeed(shared.seed);
    requestAnimationFrame(refreshSeed);
    return () => { engine.destroy(); engineRef.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- state -> engine -----------------------------------------------------
  useEffect(() => {
    modeIdRef.current = modeId;
    const p = allParams[modeId];
    if (p) engineRef.current?.setMode(modeId, p);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modeId]);
  useEffect(() => { if (params) engineRef.current?.setParams(params); }, [params]);
  useEffect(() => { engineRef.current?.setPalette(paletteId); }, [paletteId]);
  useEffect(() => { engineRef.current?.setAlpha(alphaBg); }, [alphaBg]);
  useEffect(() => { engineRef.current?.setMouseMode(mouseMode); }, [mouseMode]);
  useEffect(() => { engineRef.current?.setMouseStrength(mouseStrength); }, [mouseStrength]);
  useEffect(() => { engineRef.current?.setSpeed(speed); }, [speed]);
  useEffect(() => { const e = engineRef.current; if (e) (playing ? e.play() : e.pause()); }, [playing]);
  useEffect(() => { engineRef.current?.setShape(shapeTarget, showGuide); }, [shapeTarget, showGuide]);
  useEffect(() => { engineRef.current?.setClip(clipOn, clipInvert, clipSoft); }, [clipOn, clipInvert, clipSoft]);
  useEffect(() => { engineRef.current?.setAffectors(affectors); }, [affectors]);
  useEffect(() => save('sketch:showAff', showAff), [showAff]);

  useEffect(() => {
    if (shapeKind === 'none') { setShapeTarget(null); return; }
    try {
      if (shapeKind === 'svg') setShapeTarget(svgText ? shapeFromSvgString(svgText) : null);
      else if (shapeKind === 'text') setShapeTarget(shapeText.trim() ? shapeFromText(shapeText) : null);
      else setShapeTarget(buildBuiltinShape(shapeKind));
    } catch (err) {
      setShapeTarget(null);
      toast(err instanceof Error ? err.message : 'Could not build that shape', 'error');
    }
  }, [shapeKind, shapeText, svgText]);

  // remember the session so reopening Sketchbook picks up where you left off
  useEffect(() => {
    const t = setTimeout(() => save<Session>('sketch:session', { mode: modeId, pal: paletteId, speed, params: allParams, frame, aff: affectors }), 400);
    return () => clearTimeout(t);
  }, [modeId, paletteId, speed, allParams, frame, affectors]);
  useEffect(() => save('sketch:left', leftOpen), [leftOpen]);
  useEffect(() => save('sketch:right', rightOpen), [rightOpen]);

  // ---- framing: size the canvas host inside the stage ----------------------
  useEffect(() => {
    const stage = stageRef.current;
    const host = hostRef.current;
    if (!stage || !host) return;
    const ratio = FRAMES.find((f) => f.id === frame)?.ratio ?? null;
    const fit = () => {
      const pad = window.innerWidth < 720 ? 12 : 24;
      const W = Math.max(320, stage.clientWidth - pad * 2);
      const H = Math.max(240, stage.clientHeight - pad * 2);
      let w = W;
      let h = H;
      if (ratio) {
        if (W / H > ratio) w = Math.round(H * ratio);
        else h = Math.round(W / ratio);
      }
      host.style.width = `${w}px`;
      host.style.height = `${h}px`;
      setCanvasSize({ w, h });
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(stage);
    return () => ro.disconnect();
  }, [frame]);

  // ---- actions --------------------------------------------------------------
  const setParam = (key: string, value: number | boolean) =>
    setAllParams((prev) => ({ ...prev, [modeId]: { ...prev[modeId], [key]: value } }));

  const resetParams = () => {
    setAllParams((prev) => ({ ...prev, [modeId]: defaultsFor(mode) }));
    toast(`${mode.name} parameters reset`);
  };

  const randomize = useCallback(() => {
    engineRef.current?.randomize();
    toast('New seed');
  }, []);

  const restart = () => {
    engineRef.current?.reset();
    toast('Restarted with the same seed');
  };

  const step = () => engineRef.current?.stepOnce();

  // ---- affectors --------------------------------------------------------------
  const addAffector = (shape: AffShape, at?: { x: number; y: number }) => {
    const n = affectors.length;
    const a = newAffector({
      shape,
      kind: lastKind,
      // new ones fan out around the middle so they don't stack exactly
      x: at ? at.x : 0.5 + (n % 3 - 1) * 0.12,
      y: at ? at.y : 0.5 + (Math.floor(n / 3) % 3 - 1) * 0.12,
    });
    setAffectors((l) => [...l, a]);
    setSelAff(a.id);
    setShowAff(true);
    if (!mode.affectors) toast(`${mode.name} doesn't use affectors. Try Flow Field, Emitter, Flocking, Bubbles or Brownian Walk.`, 'info', 4500);
  };
  const updateAffector = (id: string, patch: Partial<Affector>) => {
    if (patch.kind) setLastKind(patch.kind);
    setAffectors((l) => l.map((a) => (a.id === id ? { ...a, ...patch } : a)));
  };
  const removeAffector = (id: string) => {
    setAffectors((l) => l.filter((a) => a.id !== id));
    setSelAff((s) => (s === id ? null : s));
  };
  const clearAffectors = () => {
    setAffectors([]);
    setSelAff(null);
  };
  const selected = affectors.find((a) => a.id === selAff) ?? null;

  const onHostDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (capturing) return;
    const r = e.currentTarget.getBoundingClientRect();
    addAffector('circle', { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height });
  };

  const cycleMode = (dir: 1 | -1) => {
    const order = GROUPS.flatMap((g) => g.modes);
    const i = order.indexOf(modeIdRef.current);
    setModeId(order[(i + dir + order.length) % order.length]);
  };

  const saveStillNow = async () => {
    const c = engineRef.current?.canvasEl();
    if (!c) return;
    if (downloadsLikelyBlocked()) toast('Downloads may be blocked in this embedded preview. Open Resonance in its own tab to save files.', 'error', 5000);
    if (!(await saveStill(c, 1, stampName(`sketchbook_${modeIdRef.current}`, 'png')))) return;
    toast(alphaBg ? 'PNG saved with transparency' : 'PNG saved', 'success');
  };

  const sharePayload = () => {
    const d = engineRef.current?.debug();
    if (!d) return null;
    return encodeShare({
      mode: d.mode,
      seed: d.seed,
      pal: paletteId,
      speed,
      params: d.params,
      shp: shapeKind === 'svg' || shapeKind === 'none' ? undefined : shapeKind,
      shpt: shapeKind === 'text' ? shapeText : undefined,
      clip: clipOn || undefined,
      clpi: clipOn && clipInvert ? true : undefined,
      clps: clipOn && clipSoft > 0 ? clipSoft : undefined,
      frm: frame !== 'fit' ? frame : undefined,
      aff: affectors.length ? packAffectors(affectors) : undefined,
    });
  };

  const shareLink = async () => {
    const payload = sharePayload();
    if (!payload) return;
    replaceQuery({ s: payload });
    const ok = await copyText(absoluteUrl(`/${TOOL_ID}`, { s: payload }));
    toast(ok ? 'Share link copied. It recreates this exact artwork.' : 'Share link is in the address bar', ok ? 'success' : 'info');
  };

  const saveToGalleryNow = () => {
    const payload = sharePayload();
    if (!payload) return;
    const pal = PALETTES.find((p) => p.id === paletteId)?.name;
    addToGallery({
      tool: TOOL_ID,
      name: `${getMode(modeIdRef.current).name}${pal ? ` · ${pal}` : ''}`,
      s: payload,
      thumb: thumbnailOf(engineRef.current?.canvasEl()),
    });
    toast('Saved to the gallery on the home screen', 'success');
  };

  // the command list is built once; route its actions through the latest closures
  const live = useRef({ shareLink, saveStillNow, saveToGalleryNow, addAffector, clearAffectors });
  live.current = { shareLink, saveStillNow, saveToGalleryNow, addAffector, clearAffectors };

  const svgBlocked = modeId === 'physarum' ? 'Physarum is a raster field, so it has no vector paths. Use PNG, video or GIF.' : null;

  const startExport = async (o: ExportStart) => {
    setExportOpen(null);
    if (o.kind === 'still') {
      const c = engineRef.current?.canvasEl();
      if (c) {
        if (await saveStill(c, o.scale, stampName(`sketchbook_${modeId}`, 'png'))) toast('PNG saved', 'success');
      }
      return;
    }
    if (o.kind === 'svg' && svgBlocked) return;
    if (downloadsLikelyBlocked()) toast('Downloads may be blocked in this embedded preview. Open Resonance in its own tab to save files.', 'error', 5000);
    engineRef.current?.startCapture(o.kind, { fps: o.fps, seconds: o.seconds, scale: o.scale, bg: o.bg });
  };

  const loadSvg = async () => {
    const f = await pickFile('.svg,image/svg+xml');
    if (!f) return;
    if (f.size > 3 * 1024 * 1024) { toast('That SVG is over 3 MB', 'error'); return; }
    setSvgText(await f.text());
    setSvgName(f.name);
    setShapeKind('svg');
  };

  // ---- shortcuts --------------------------------------------------------------
  const keymap: Record<string, () => void> = {
    space: () => setPlaying((p) => !p),
    r: randomize,
    z: step,
    s: () => void saveStillNow(),
    h: saveToGalleryNow,
    g: () => setExportOpen('gif'),
    x: () => setExportOpen('still'),
    '[': () => cycleMode(-1),
    ']': () => cycleMode(1),
    'mod+b': () => setLeftOpen((o) => !o),
    'mod+.': () => setRightOpen((o) => !o),
  };
  if (selAff) {
    keymap.delete = () => removeAffector(selAff);
    keymap.backspace = () => removeAffector(selAff);
    keymap.escape = () => setSelAff(null);
  }
  for (const [k, m] of Object.entries(MODE_KEYS)) if (!(k in keymap)) keymap[k] = () => setModeId(m);
  useHotkeys(keymap, !capturing && exportOpen === null);

  // ---- command palette --------------------------------------------------------
  const commands = useMemo<Command[]>(() => [
    { id: 'sk:play', group: 'Sketchbook', label: 'Play or pause', kbd: 'Space', run: () => setPlaying((p) => !p) },
    { id: 'sk:seed', group: 'Sketchbook', label: 'New seed (randomize)', keywords: 'random dice', kbd: 'R', run: randomize },
    { id: 'sk:restart', group: 'Sketchbook', label: 'Restart with the same seed', keywords: 'reset', run: () => engineRef.current?.reset() },
    { id: 'sk:step', group: 'Sketchbook', label: 'Step one frame', kbd: 'Z', run: step },
    { id: 'sk:share', group: 'Sketchbook', label: 'Copy share link', keywords: 'url link', run: () => void live.current.shareLink() },
    { id: 'sk:fav', group: 'Sketchbook', label: 'Save to gallery', keywords: 'favourite favorite star keep bookmark', kbd: 'H', run: () => live.current.saveToGalleryNow() },
    { id: 'sk:png', group: 'Export', label: 'Save PNG still', kbd: 'S', run: () => void live.current.saveStillNow() },
    { id: 'sk:svg', group: 'Export', label: 'Export SVG vector', keywords: 'plotter', run: () => setExportOpen('svg') },
    { id: 'sk:video', group: 'Export', label: 'Record video', keywords: 'webm', run: () => setExportOpen('video') },
    { id: 'sk:gif', group: 'Export', label: 'Export GIF loop', kbd: 'G', run: () => setExportOpen('gif') },
    { id: 'sk:seq', group: 'Export', label: 'Export PNG frame sequence', keywords: 'zip', run: () => setExportOpen('sequence') },
    { id: 'sk:aff', group: 'Affectors', label: 'Add affector', keywords: 'influence field shape cursor effect', run: () => live.current.addAffector('circle') },
    { id: 'sk:affshow', group: 'Affectors', label: 'Show or hide affector outlines', run: () => setShowAff((v) => !v) },
    { id: 'sk:affclear', group: 'Affectors', label: 'Remove all affectors', run: () => live.current.clearAffectors() },
    { id: 'sk:left', group: 'View', label: 'Toggle generator panel', run: () => setLeftOpen((o) => !o) },
    { id: 'sk:right', group: 'View', label: 'Toggle inspector panel', run: () => setRightOpen((o) => !o) },
    ...FRAMES.map((f) => ({ id: `sk:frame:${f.id}`, group: 'Canvas', label: `Frame: ${f.label}`, keywords: 'aspect ratio size', run: () => setFrame(f.id) })),
    ...PALETTES.map((p) => ({ id: `sk:pal:${p.id}`, group: 'Palette', label: `Palette: ${p.name}`, keywords: 'colour color', run: () => setPaletteId(p.id) })),
    ...MODES.map((m) => ({ id: `sk:mode:${m.id}`, group: 'Generators', label: m.name, keywords: m.blurb, kbd: KEY_FOR_MODE[m.id], run: () => setModeId(m.id) })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [randomize]);
  useToolCommands(commands);

  // ---- render -------------------------------------------------------------------
  const q = query.trim().toLowerCase();
  const visibleGroups = GROUPS.map((g) => ({
    ...g,
    modes: g.modes.filter((id) => {
      if (!q) return true;
      const m = getMode(id);
      return m.name.toLowerCase().includes(q) || m.blurb.toLowerCase().includes(q);
    }),
  })).filter((g) => g.modes.length);

  const transport = (
    <>
      <Button
        variant="primary"
        iconOnly
        icon={playing ? <IconPause /> : <IconPlay />}
        tip={playing ? 'Pause (Space)' : 'Play (Space)'}
        onClick={() => setPlaying((p) => !p)}
        disabled={capturing}
      />
      <Button iconOnly icon={<IconStep />} tip="Step one frame (Z)" onClick={step} disabled={capturing || playing} className="hide-sm" />
      <Button iconOnly icon={<IconReset />} tip="Restart, same seed" onClick={restart} disabled={capturing} className="hide-sm" />
      <Button icon={<IconDice />} tip="New seed (R)" onClick={randomize} disabled={capturing} className="hide-sm">
        New seed
      </Button>
      <Button iconOnly icon={<IconDice />} tip="New seed (R)" onClick={randomize} disabled={capturing} className="show-sm" />
    </>
  );

  const headerRight = (
    <>
      <Button variant="text" iconOnly icon={<IconStar />} tip="Save to gallery (H)" onClick={saveToGalleryNow} disabled={capturing} />
      <Button variant="text" iconOnly icon={<IconShare />} tip="Copy share link" onClick={() => void shareLink()} className="hide-sm" />
      <Button icon={<IconDownload />} onClick={() => setExportOpen('still')} disabled={capturing} className="hide-sm">Export</Button>
      <Button iconOnly icon={<IconDownload />} tip="Export" onClick={() => setExportOpen('still')} disabled={capturing} className="show-sm" />
      <span className="divider-v hide-sm" />
      <Button variant="text" iconOnly active={leftOpen} icon={<IconPanelLeft />} tip={`Generators (${modLabel} B)`} onClick={() => setLeftOpen((o) => !o)} />
      <Button variant="text" iconOnly active={rightOpen} icon={<IconPanelRight />} tip={`Inspector (${modLabel} .)`} onClick={() => setRightOpen((o) => !o)} />
    </>
  );

  return (
    <div className={`sketch${leftOpen ? ' left-open' : ''}${rightOpen ? ' right-open' : ''}`}>
      <SuiteHeader toolId={TOOL_ID} right={headerRight} />
      <div className="sketch-body">
        {/* ---------- generator browser ---------- */}
        <aside className="sk-sider sk-left" aria-label="Generators" hidden={!leftOpen}>
          <div className="sk-search">
            <div className="input-affix">
              <IconSearch />
              <input className="input" placeholder="Search generators" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search generators" />
            </div>
          </div>
          <nav className="sk-modes">
            {visibleGroups.map((g) => (
              <div key={g.id} className="sk-group">
                <div className="sk-group-title">{g.name}</div>
                {g.modes.map((id) => {
                  const m = getMode(id);
                  return (
                    <button
                      key={id}
                      type="button"
                      className={`sk-mode${id === modeId ? ' on' : ''}`}
                      onClick={() => { setModeId(id); if (window.innerWidth < 900) setLeftOpen(false); }}
                      title={m.blurb}
                      disabled={capturing}
                    >
                      <span className="sk-mode-name">{m.name}</span>
                      {m.interaction === 'mouse' ? <IconCursor className="sk-mode-icon" size={12} /> : null}
                      {KEY_FOR_MODE[id] ? <span className="kbd">{KEY_FOR_MODE[id]}</span> : null}
                    </button>
                  );
                })}
              </div>
            ))}
            {visibleGroups.length === 0 ? <div className="sk-empty">Nothing matches “{query}”</div> : null}
          </nav>
          <div className="sk-left-foot t-tertiary t-sm">
            <Kbd>[</Kbd> <Kbd>]</Kbd> previous and next
          </div>
        </aside>

        {/* ---------- stage ---------- */}
        <div className="sk-center">
        <div className="tool-toolbar" role="toolbar" aria-label="Playback">{transport}</div>
        <main className="sk-stage" ref={stageRef}>
          <div
            className={`sk-host${alphaBg ? ' alpha' : ''}`}
            ref={hostRef}
            onDoubleClick={onHostDoubleClick}
            onPointerDown={() => { if (selAff) setSelAff(null); }}
          >
            <AffectorOverlay
              list={affectors}
              selected={selAff}
              w={canvasSize.w}
              h={canvasSize.h}
              visible={showAff && !capturing}
              onSelect={setSelAff}
              onChange={updateAffector}
            />
          </div>
          {capture ? (
            <div className="sk-capture" role="status">
              <div className="sk-capture-head">
                <span className="rec-dot" />
                {capture.kind === 'gif' ? 'Rendering GIF' : capture.kind === 'video' ? 'Recording video' : capture.kind === 'svg' ? 'Tracing vectors' : 'Rendering frames'}
                <span className="t-mono t-tertiary" style={{ marginLeft: 'auto' }}>{capture.done}/{capture.total}</span>
              </div>
              <div className="progress"><div style={{ width: `${Math.round((capture.done / Math.max(1, capture.total)) * 100)}%` }} /></div>
              <Button size="sm" onClick={() => engineRef.current?.cancelCapture()}>Cancel</Button>
            </div>
          ) : null}
          <footer className="sk-status">
            <span className="sk-status-name">{mode.name}</span>
            <span className="sk-status-blurb">{mode.blurb}</span>
            <span className="sk-status-meta t-mono">
              {canvasSize.w}×{canvasSize.h}
              {seed !== null ? ` · seed ${seed}` : ''}
            </span>
          </footer>
        </main>
        </div>

        {/* ---------- inspector ---------- */}
        <aside className="sk-sider sk-right" aria-label="Inspector" hidden={!rightOpen}>
          <VaryProvider scope="sketchbook">
          <div className="sk-inspector-head">
            <div>
              <div className="sk-inspector-title">{mode.name}</div>
              <div className="t-tertiary t-sm">{mode.interaction === 'mouse' ? 'Responds to your cursor' : 'View only'}</div>
            </div>
            <div style={{ display: 'flex', gap: 2 }}>
              <VaryButtons />
              <Button size="sm" variant="text" iconOnly icon={<IconShare />} tip="Copy share link" onClick={() => void shareLink()} className="show-sm" />
              <Button size="sm" variant="text" iconOnly icon={<IconClose />} tip="Close inspector" onClick={() => setRightOpen(false)} className="show-sm" />
            </div>
          </div>

          <Panel title="Parameters" icon={<IconSliders />} extra={<Button size="sm" variant="text" onClick={resetParams} tip="Back to defaults">Reset</Button>}>
            {mode.schema.map((d) =>
              d.type === 'toggle' ? (
                <Switch key={d.key} label={d.label} checked={Boolean(params[d.key])} onChange={(v) => setParam(d.key, v)} hint={d.hint} disabled={capturing} />
              ) : (
                <Slider
                  key={d.key}
                  label={d.label}
                  value={Number(params[d.key])}
                  min={d.min ?? 0}
                  max={d.max ?? 1}
                  step={d.step ?? 0.01}
                  hint={d.hint}
                  onChange={(v) => setParam(d.key, v)}
                  disabled={capturing}
                />
              ),
            )}
          </Panel>

          <Panel
            title="Affectors"
            icon={<IconAffector />}
            defaultOpen={affectors.length > 0 || !!mode.affectors}
            extra={affectors.length ? <Button size="sm" variant="text" onClick={clearAffectors} tip="Remove all affectors">Clear</Button> : undefined}
          >
            {!mode.affectors ? (
              <p className="field-hint">{mode.name} doesn't use affectors. They work in Flow Field, Emitter, Flocking, Bubbles and Brownian Walk.</p>
            ) : null}
            <div className="aff-add" role="group" aria-label="Add an affector">
              {AFF_SHAPES.map((sh) => (
                <Button key={sh.value} size="sm" onClick={() => addAffector(sh.value)} disabled={capturing} tip={`Add a ${sh.label.toLowerCase()}`}>
                  + {sh.label}
                </Button>
              ))}
            </div>
            {affectors.length ? (
              <div className="aff-list">
                {affectors.map((a) => (
                  <div key={a.id} className={`aff-row${a.id === selAff ? ' on' : ''}`} onClick={() => setSelAff(a.id === selAff ? null : a.id)} role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter') setSelAff(a.id); }}>
                    <span className="aff-row-name">{kindLabel(a.kind)}</span>
                    <span className="aff-row-shape">{AFF_SHAPES.find((x) => x.value === a.shape)?.label}</span>
                    <Button size="sm" variant="text" iconOnly icon={<IconTrash />} tip="Remove (Delete)" onClick={(e) => { e.stopPropagation(); removeAffector(a.id); }} />
                  </div>
                ))}
              </div>
            ) : (
              <p className="field-hint">Place shapes that change the particles passing through them: pull, swirl, slow, grow, tint or reshape them. Double-click the canvas to drop one.</p>
            )}
            {selected ? (
              <div className="aff-edit">
                <Select
                  label="Effect"
                  value={selected.kind}
                  onChange={(v) => updateAffector(selected.id, { kind: v })}
                  options={AFF_KINDS.map((k) => ({ value: k.value, label: k.label }))}
                />
                <p className="field-hint" style={{ marginTop: -6 }}>{AFF_KINDS.find((k) => k.value === selected.kind)?.hint}</p>
                {selected.kind === 'form' ? (
                  <Select
                    label="Draw particles as"
                    value={selected.form ?? 'square'}
                    onChange={(v: AffForm) => updateAffector(selected.id, { form: v })}
                    options={AFF_FORMS.map((f) => ({ value: f.value, label: f.label }))}
                  />
                ) : null}
                <div className="field">
                  <div className="field-head"><span className="field-label">Shape</span></div>
                  <Segmented
                    size="sm"
                    value={selected.shape}
                    onChange={(v) => updateAffector(selected.id, { shape: v })}
                    label="Affector shape"
                    options={AFF_SHAPES.map((sh) => ({ value: sh.value, label: sh.label }))}
                  />
                </div>
                <Slider label="Strength" value={selected.strength} min={0} max={2} step={0.05} onChange={(v) => updateAffector(selected.id, { strength: v })} />
                <Slider
                  label={selected.shape === 'line' ? 'Length' : selected.shape === 'box' ? 'Width' : 'Radius'}
                  value={selected.size}
                  min={0.02}
                  max={0.8}
                  step={0.005}
                  onChange={(v) => updateAffector(selected.id, { size: v })}
                />
                {selected.shape !== 'circle' ? (
                  <Slider
                    label={selected.shape === 'box' ? 'Height' : 'Thickness'}
                    value={selected.span}
                    min={0.008}
                    max={0.6}
                    step={0.004}
                    onChange={(v) => updateAffector(selected.id, { span: v })}
                  />
                ) : null}
                <Slider label="Soft edge" value={selected.soft} min={0} max={1} step={0.05} onChange={(v) => updateAffector(selected.id, { soft: v })} hint="0 is a hard edge; 1 fades in from the middle" />
                {selected.shape === 'box' || selected.shape === 'line' ? (
                  <Slider label="Rotation" value={selected.rot} min={-180} max={180} step={1} onChange={(v) => updateAffector(selected.id, { rot: v })} format={(v) => `${Math.round(v)}°`} />
                ) : null}
              </div>
            ) : null}
            <Switch label="Show outlines" checked={showAff} onChange={setShowAff} hint="Drag to move, handles to resize. Outlines are never exported." />
          </Panel>

          <Panel title="Colour" icon={<IconPalette />}>
            <div className="sk-swatches" role="radiogroup" aria-label="Palette">
              {PALETTES.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  role="radio"
                  aria-checked={p.id === paletteId}
                  className={`sk-swatch${p.id === paletteId ? ' on' : ''}`}
                  onClick={() => setPaletteId(p.id)}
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
            <Switch label="Transparent background" checked={alphaBg} onChange={setAlphaBg} hint="For PNG stills and frames. Video and GIF stay opaque." />
          </Panel>

          <Panel title="Motion" icon={<IconSpeed />}>
            <Slider noVary label="Speed" value={speed} min={0.1} max={3} step={0.05} onChange={setSpeed} format={(v) => `${v.toFixed(2)}×`} />
            {mode.interaction === 'mouse' ? (
              <>
                <div className="field">
                  <div className="field-head"><span className="field-label">Cursor</span></div>
                  <Segmented
                    value={mouseMode}
                    onChange={setMouseMode}
                    label="Cursor interaction"
                    options={[{ value: 'off', label: 'Off' }, { value: 'attract', label: 'Attract' }, { value: 'repel', label: 'Repel' }]}
                  />
                </div>
                {mouseMode !== 'off' ? <Slider noVary label="Cursor strength" value={mouseStrength} min={0} max={3} step={0.05} onChange={setMouseStrength} /> : null}
              </>
            ) : (
              <p className="field-hint">This generator doesn't react to the cursor.</p>
            )}
          </Panel>

          <Panel title="Guide shape" icon={<IconShape />} defaultOpen={shapeKind !== 'none'}>
            <Select
              label="Shape"
              value={shapeKind}
              onChange={(v) => (v === 'svg' && !svgText ? void loadSvg() : setShapeKind(v))}
              options={[
                { value: 'none', label: 'None' },
                ...BUILTIN_SHAPES.map((s) => ({ value: s.id, label: s.label })),
                { value: 'text', label: 'Text' },
                { value: 'svg', label: svgName ? `SVG: ${svgName}` : 'Upload SVG…' },
              ]}
            />
            {shapeKind === 'text' ? (
              <div className="field">
                <input className="input" value={shapeText} maxLength={24} onChange={(e) => setShapeText(e.target.value)} aria-label="Guide text" />
              </div>
            ) : null}
            {shapeKind === 'svg' ? <Button size="sm" onClick={() => void loadSvg()} style={{ marginBottom: 12 }}>Choose another SVG</Button> : null}
            {shapeKind !== 'none' ? (
              <>
                <Switch label="Show guide outline" checked={showGuide} onChange={setShowGuide} hint="A dashed preview. Never exported." />
                <Switch label="Clip to shape" checked={clipOn} onChange={setClipOn} hint="Masks every generator. PNG, GIF and video keep the mask." />
                {clipOn ? (
                  <>
                    <Switch label="Invert clip" checked={clipInvert} onChange={setClipInvert} />
                    <Slider label="Edge softness" value={clipSoft} min={0} max={0.05} step={0.001} onChange={setClipSoft} />
                  </>
                ) : null}
              </>
            ) : (
              <p className="field-hint">Shapes steer and mask generators: particles follow outlines, growth seeds along them, clips cut everything to them.</p>
            )}
          </Panel>

          <Panel title="Canvas" icon={<IconImage />}>
            <div className="field">
              <div className="field-head"><span className="field-label">Frame</span></div>
              <div className="sk-frames">
                {FRAMES.map((f) => (
                  <button key={f.id} type="button" className={`sk-frame${frame === f.id ? ' on' : ''}`} onClick={() => setFrame(f.id)} aria-pressed={frame === f.id}>
                    <span className="sk-frame-box" style={f.ratio ? { aspectRatio: String(f.ratio) } : { width: '100%', height: '100%' }} />
                    {f.label}
                  </button>
                ))}
              </div>
            </div>
            <p className="field-hint">Exports are {canvasSize.w * 2}×{canvasSize.h * 2} px at native resolution.</p>
          </Panel>
          </VaryProvider>
        </aside>
        {(leftOpen || rightOpen) ? <div className="sk-scrim" onClick={() => { setLeftOpen(false); setRightOpen(false); }} /> : null}
      </div>

      <ExportModal
        open={exportOpen !== null}
        initial={exportOpen ?? 'still'}
        onClose={() => setExportOpen(null)}
        onStart={(o) => void startExport(o)}
        canvasSize={canvasSize}
        isTrail={mode.renderStyle(params) === 'trail'}
        svgBlocked={svgBlocked}
        alpha={alphaBg}
      />
    </div>
  );
}
