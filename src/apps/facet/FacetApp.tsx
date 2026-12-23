// ---------------------------------------------------------------------------
// FACET (working name): Voronoi cells, Delaunay meshes and stipples.
// Scatter points, relax them, draw what lies between them. A photo dropped
// on the stage colours the cells and, by its darkness, packs the points:
// that is how the stipple portrait works. Exports filled SVG, plotter SVG
// and PNG.
// ---------------------------------------------------------------------------
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createEngine, type FacetEngine } from './engine';
import { PRESETS, applyPreset, sanitize, type DotShape, type Frame, type Layout, type Look, type Settings } from './state';
import { ShellGroup, ShellItem, ToolShell } from '../../suite/ToolShell';
import { ExportDialog, PaletteSwatches } from '../../suite/ToolWidgets';
import { ColourFxControls } from '../../suite/ColourFx';
import { useToolCommands } from '../../suite/commands';
import type { Command } from '../../ui/CommandPalette';
import { More } from '../../ui/vary';
import { Button, Panel, Segmented, Select, Slider, Switch } from '../../ui/components';
import { IconClose, IconDice, IconImage, IconPalette, IconReset, IconSliders, IconUpload, IconVector, IconLayers } from '../../ui/icons';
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
import { canvasToPng } from '../../shared/recorder';
import { newSeed } from '../../shared/random';
import { openPicture, pictureData, usePictureDrop, type Picture } from '../../shared/image';
import { PAPERS, fitPaths, getPaper, optimize, toSvg } from '../../shared/plot';

const TOOL_ID = 'facet';
type ExportKind = 'vector' | 'plot' | 'png';

const LOOKS: { value: Look; label: string; tip: string }[] = [
  { value: 'mosaic', label: 'Mosaic', tip: 'Filled cells with gaps' },
  { value: 'glass', label: 'Glass', tip: 'Filled cells, inked edges' },
  { value: 'cells', label: 'Cells', tip: 'Cell edges only' },
  { value: 'lowpoly', label: 'Poly', tip: 'Delaunay triangles, filled' },
  { value: 'mesh', label: 'Mesh', tip: 'Delaunay edges and points' },
  { value: 'stipple', label: 'Dots', tip: 'The points themselves' },
];
const LAYOUTS: { value: Layout; label: string }[] = [
  { value: 'random', label: 'Random' },
  { value: 'poisson', label: 'Even (Poisson disc)' },
  { value: 'grid', label: 'Square grid' },
  { value: 'hex', label: 'Hex grid' },
  { value: 'spiral', label: 'Golden spiral' },
  { value: 'cluster', label: 'Clusters' },
];
const FRAMES: { value: Frame; label: string }[] = [
  { value: 'fit', label: 'Fill' }, { value: '1:1', label: '1:1' }, { value: '4:5', label: '4:5' }, { value: '3:2', label: '3:2' }, { value: '16:9', label: '16:9' }, { value: 'a4', label: 'A4' },
];

export default function FacetApp() {
  const route = useRoute();
  const [s, setS] = useState<Settings>(() => initialState(TOOL_ID, route.query, sanitize));
  const [pic, setPic] = useState<Picture | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [paper, setPaper] = useState('a4');
  const [margin, setMargin] = useState(15);
  const [pngW, setPngW] = useState('3000');
  const [info, setInfo] = useState({ points: 0, relaxing: false, pass: 0, w: 1000, h: 700 });

  const hostRef = useRef<HTMLDivElement>(null);
  const eng = useRef<FacetEngine | null>(null);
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
    const t = setInterval(() => setInfo(e.info()), 250);
    return () => { clearInterval(t); e.destroy(); eng.current = null; };
  }, []);
  useEffect(() => { eng.current?.set(s); }, [s]);
  useEffect(() => {
    const t = setTimeout(() => save(`${TOOL_ID}:session`, s), 400);
    return () => clearTimeout(t);
  }, [s]);

  const usePic = useCallback((p: Picture | null) => {
    setPic(p);
    eng.current?.setImage(p ? pictureData(p, 1600) : null);
    if (p) {
      toast(`Using “${p.name}” for colour and density`, 'success');
      setS((cur) => ({ ...cur, colour: 'image' }));
    } else setS((cur) => ({ ...cur, colour: 'palette' }));
  }, []);
  usePictureDrop(usePic, !exportOpen);
  const openPhoto = async () => { const p = await openPicture(); if (p) usePic(p); };

  const pick = (id: string) => setS((cur) => applyPreset(cur, PRESETS.find((x) => x.id === id)!));
  const reseed = () => style({ seed: newSeed() });
  const cycle = (dir: 1 | -1) => {
    const i = PRESETS.findIndex((p) => p.id === sRef.current.preset);
    pick(PRESETS[(i + dir + PRESETS.length) % PRESETS.length].id);
  };
  const presetName = PRESETS.find((p) => p.id === s.preset)?.name ?? 'Custom';
  const shareLink = () => void copyShareLink(TOOL_ID, sRef.current, pic ? 'piece (the photo stays on this device)' : 'piece');
  const saveToGallery = () => {
    const cur = sRef.current;
    addToGallery({ tool: TOOL_ID, name: `${presetName} · ${getPalette(cur.pal).name}`, s: encodeState(cur), thumb: thumbnailOf(eng.current?.canvas()) });
    toast(pic ? 'Saved to the gallery. The photo itself is not stored, only the settings.' : 'Saved to the gallery on the home screen', 'success');
  };

  const exportNow = async (kind: ExportKind) => {
    const e = eng.current;
    if (!e) return;
    setExportOpen(false);
    if (downloadsLikelyBlocked()) toast('Downloads may be blocked in this embedded preview. Open Resonance in its own tab to save files.', 'error', 5000);
    const cur = sRef.current;
    const name = `facet_${cur.look}`;
    if (kind === 'png') {
      const w = Number(pngW);
      const { w: ww, h: wh } = e.info();
      const c = e.renderAt(w, Math.round((w * wh) / ww));
      const blob = await canvasToPng(c);
      if (blob && (await saveFile(blob, stampName(name, 'png')))) toast('PNG saved', 'success');
      return;
    }
    if (kind === 'vector') {
      const svg = e.vectorSvg();
      if (await saveFile(new Blob([svg], { type: 'image/svg+xml' }), stampName(name, 'svg'))) toast('SVG saved', 'success');
      return;
    }
    const pp = getPaper(paper);
    const { w: ww, h: wh } = e.info();
    const land = ww > wh;
    const W = land ? pp.h : pp.w, H = land ? pp.w : pp.h;
    const pal = fxPalette(getPalette(cur.pal), cur.fx);
    const paths = optimize(fitPaths(e.plotPaths(), W, H, margin), { simplify: 0, join: 0.05, minLength: 0, order: true });
    const svg = toSvg({ width: W, height: H, unit: 'mm', strokeWidth: 0.35, background: null, layers: [{ name: cur.look === 'stipple' ? 'dots' : 'edges', color: pal.ink, paths }], title: `${presetName}, Resonance` });
    if (await saveFile(new Blob([svg], { type: 'image/svg+xml' }), stampName(`${name}_plot`, 'svg'))) toast(`Plotter SVG saved (${pp.name}${land ? ' landscape' : ''})`, 'success');
  };

  const live = useRef({ saveToGallery, cycle, reseed });
  live.current = { saveToGallery, cycle, reseed };
  useHotkeys({
    space: () => eng.current?.restart(),
    r: reseed,
    o: () => void openPhoto(),
    '[': () => cycle(-1),
    ']': () => cycle(1),
    ...Object.fromEntries(LOOKS.map((l, i) => [String(i + 1), () => update({ look: l.value })])),
    h: saveToGallery,
    x: () => setExportOpen(true),
  }, !exportOpen);

  const commands = useMemo<Command[]>(() => [
    { id: 'fa:restart', group: 'Facet', label: 'Scatter and relax again', kbd: 'Space', run: () => eng.current?.restart() },
    { id: 'fa:seed', group: 'Facet', label: 'New seed', keywords: 'random dice', kbd: 'R', run: () => live.current.reseed() },
    { id: 'fa:photo', group: 'Facet', label: 'Open a photo', keywords: 'image picture stipple', kbd: 'O', run: () => void openPhoto() },
    { id: 'fa:fav', group: 'Facet', label: 'Save to gallery', kbd: 'H', run: () => live.current.saveToGallery() },
    { id: 'fa:export', group: 'Export', label: 'Export SVG, plotter SVG or PNG', kbd: 'X', run: () => setExportOpen(true) },
    ...LOOKS.map((l, i) => ({ id: `fa:l:${l.value}`, group: 'Facet', label: `Look: ${l.tip}`, kbd: String(i + 1), run: () => update({ look: l.value }) })),
    ...PRESETS.map((p) => ({ id: `fa:p:${p.id}`, group: 'Recipes', label: `Recipe: ${p.name}`, keywords: p.blurb, run: () => pick(p.id) })),
    ...PALETTES.map((p) => ({ id: `fa:pal:${p.id}`, group: 'Palette', label: `Palette: ${p.name}`, run: () => style({ pal: p.id }) })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [update, style]);
  useToolCommands(commands);

  const toolbar = (
    <>
      <Button variant="primary" icon={<IconReset />} tip="Scatter and relax again (Space)" onClick={() => eng.current?.restart()}>Scatter</Button>
      <Button icon={<IconDice />} tip="New seed (R)" onClick={reseed}>New seed</Button>
      <Button icon={<IconUpload />} tip="Open a photo (O), or drop or paste one" onClick={() => void openPhoto()} className="hide-sm">Photo</Button>
      <span className="gap" />
      <Segmented<Frame> size="sm" value={s.frame} onChange={(frame) => style({ frame })} label="Frame" options={FRAMES} />
    </>
  );

  const pp = getPaper(paper);
  const land = info.w > info.h;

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
        foot: <><span className="kbd">[</span> <span className="kbd">]</span> recipes · <span className="kbd">1</span>–<span className="kbd">6</span> look · drop a photo</>,
      }}
      right={{
        label: 'Inspector',
        title: presetName,
        sub: LOOKS.find((l) => l.value === s.look)?.tip,
        content: (
          <>
            <div className="tshell-pad seg-grid3" style={{ paddingBottom: 12, borderBottom: '1px solid var(--c-border-secondary)' }}>
              <Segmented<Look> value={s.look} onChange={(look) => update({ look })} label="Look" options={LOOKS} />
            </div>
            <Panel title="Points" icon={<IconSliders />}>
              <Select<Layout> label="Scatter" value={s.layout} onChange={(layout) => update({ layout })} options={LAYOUTS} />
              <Slider label="Points" value={s.count} min={10} max={s.look === 'stipple' ? 30000 : 6000} step={10} onChange={(v) => update({ count: v })} />
              <Slider label="Relax" value={s.relax} min={0} max={60} step={1} onChange={(v) => update({ relax: v })} hint="Passes of Lloyd's algorithm: each moves every point to the middle of its cell, so cells even out." />
            </Panel>
            <Panel title="Photo" icon={<IconImage />}>
              {pic ? (
                <>
                  <div className="tshell-row" style={{ marginBottom: 12 }}>
                    <Button icon={<IconUpload />} onClick={() => void openPhoto()}>Replace</Button>
                    <Button icon={<IconClose />} onClick={() => usePic(null)}>Remove</Button>
                  </div>
                  <Switch label="Colour from the photo" checked={s.colour === 'image'} onChange={(v) => style({ colour: v ? 'image' : 'palette' })} />
                  <Slider label="Density from darkness" value={s.weight} min={0} max={1} step={0.01} onChange={(v) => update({ weight: v })} hint="Dark areas get more, smaller cells. Works with Random and Even scatter." />
                </>
              ) : (
                <>
                  <Button block icon={<IconUpload />} onClick={() => void openPhoto()}>Open a photo</Button>
                  <p className="field-hint" style={{ marginTop: 8 }}>Or drop or paste one on the stage. It colours the cells and packs points into its dark areas. It stays on this device.</p>
                </>
              )}
            </Panel>
            <Panel title="Look" icon={<IconPalette />}>
              <PaletteSwatches value={s.pal} onChange={(pal) => style({ pal })} />
              <ColourFxControls value={s.fx} pal={s.pal} onChange={(fx) => style({ fx })} hint={s.fx.mode === 'palette' ? undefined : 'The colour field picks each cell\'s place on the ramp (mosaic, glass and low poly). Lines and dots use the turned palette.'} />
              {s.colour === 'palette' && s.look !== 'cells' && s.look !== 'mesh' && s.look !== 'stipple' ? (
                <>
                  <Slider label="Colour field" value={s.field} min={0.2} max={12} step={0.1} onChange={(v) => style({ field: v })} hint="Scale of the noise that spreads the palette across the cells." />
                  {s.fx.mode === 'palette' ? <Slider label="Accent cells" value={s.accent} min={0} max={1} step={0.01} onChange={(v) => style({ accent: v })} format={(v) => `${Math.round(v * 100)}%`} /> : null}
                </>
              ) : null}
              {s.look === 'mosaic' ? <Slider label="Gap" value={s.gap} min={0} max={20} step={0.1} onChange={(v) => style({ gap: v })} /> : null}
              {s.look === 'glass' || s.look === 'cells' || s.look === 'mesh' ? <Slider label="Line" value={s.line} min={0.2} max={12} step={0.1} onChange={(v) => style({ line: v })} /> : null}
              {s.look === 'stipple' ? (
                <>
                  <div className="field">
                    <div className="field-head"><span className="field-label">Mark</span></div>
                    <Segmented<DotShape> value={s.dotShape} onChange={(dotShape) => style({ dotShape })} label="Mark" options={[{ value: 'circle', label: 'Dot' }, { value: 'square', label: 'Square' }, { value: 'dash', label: 'Dash' }]} />
                  </div>
                  <Slider label="Dot size" value={s.dot} min={0.3} max={10} step={0.1} onChange={(v) => style({ dot: v })} />
                  <Slider label="Size from darkness" value={s.dotVar} min={0} max={1} step={0.01} onChange={(v) => style({ dotVar: v })} format={(v) => `${Math.round(v * 100)}%`} hint="With a photo: dark areas get bigger marks. 0 keeps every mark the same." />
                </>
              ) : null}
              <More>
                {s.look === 'mosaic' || s.look === 'glass' || s.look === 'cells' ? <Slider label="Rounding" value={s.round} min={0} max={1} step={0.01} onChange={(v) => style({ round: v })} format={(v) => `${Math.round(v * 100)}%`} hint="Softens the corners: tiles become pebbles." /> : null}
                {s.look === 'mosaic' || s.look === 'glass' || s.look === 'lowpoly' ? <Slider label="Shading" value={s.shade} min={0} max={1} step={0.01} onChange={(v) => style({ shade: v })} format={(v) => `${Math.round(v * 100)}%`} hint="Each cell a little lighter or darker." /> : null}
                {s.look === 'mosaic' || s.look === 'glass' || s.look === 'cells' ? <Switch label="Seed points" checked={s.points} onChange={(v) => style({ points: v })} hint="Dots in the accent colour where each cell grew from." /> : null}
                <Slider label="Drift" value={s.drift} min={0} max={1} step={0.01} onChange={(v) => style({ drift: v })} hint="Points wander and the cells follow. Screen only." />
              </More>
            </Panel>
          </>
        ),
      }}
      status={{
        name: presetName,
        blurb: info.relaxing ? `Relaxing… pass ${info.pass} of ${s.relax}` : pic ? `Photo: ${pic.name}` : 'Drop a photo for colour and density',
        meta: `${info.points.toLocaleString()} points`,
      }}
    >
      <ExportDialog<ExportKind>
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        onExport={(k) => void exportNow(k)}
        formats={[
          { kind: 'vector', label: 'SVG', desc: 'Filled cells, triangles or dots as vector art.', icon: <IconLayers /> },
          { kind: 'plot', label: 'Plotter SVG', desc: 'Edges once each (or dots as tiny circles), ordered for a pen, on paper.', icon: <IconVector /> },
          { kind: 'png', label: 'PNG', desc: 'At print resolution.', icon: <IconImage /> },
        ]}
        options={(k) => k === 'plot' ? (
          <>
            <Select label="Paper" value={paper} onChange={setPaper} options={PAPERS.map((p) => ({ value: p.id, label: `${p.name} (${Math.round(p.w)}×${Math.round(p.h)} mm)` }))} />
            <Slider noVary label="Margin" value={margin} min={0} max={50} step={1} onChange={setMargin} format={(v) => `${v} mm`} />
            <p className="field-hint t-mono">{Math.round(land ? pp.h : pp.w)}×{Math.round(land ? pp.w : pp.h)} mm · {land ? 'landscape' : 'portrait'} to match the frame</p>
          </>
        ) : k === 'png' ? (
          <div className="field">
            <div className="field-head"><span className="field-label">Width</span></div>
            <Segmented value={pngW} onChange={setPngW} label="Width" options={['1500', '3000', '6000'].map((v) => ({ value: v, label: v }))} />
          </div>
        ) : (
          <p className="field-hint">The frame as you see it, {Math.round(info.w)}×{Math.round(info.h)} units. Opens in Illustrator, Inkscape and Figma.</p>
        )}
      />
    </ToolShell>
  );
}
