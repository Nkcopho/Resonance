// ---------------------------------------------------------------------------
// STATIC (working name): glitch and image effects.
// Open, drop or paste a picture (a built-in sunset stands in until you do),
// then stack effects: pixel sorting, channel shift, datamosh, waves,
// dithering and halftone in the suite palettes, pixels, scanlines, grain.
// The stack is the share link; the picture never leaves the device.
// ---------------------------------------------------------------------------
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createEngine, type StaticEngine } from './engine';
import { ADDABLE, PRESETS, fromPreset, makeEffect, sanitize, type Effect, type Mask, type Settings } from './state';
import { getEffect, type Val } from './effects';
import { ShellGroup, ShellItem, ToolShell } from '../../suite/ToolShell';
import { ExportDialog, PaletteSwatches } from '../../suite/ToolWidgets';
import { ColourFxControls } from '../../suite/ColourFx';
import { useToolCommands } from '../../suite/commands';
import type { Command } from '../../ui/CommandPalette';
import { More } from '../../ui/vary';
import { Button, Panel, Segmented, Select, Slider, Switch } from '../../ui/components';
import { IconChevron, IconClose, IconDice, IconImage, IconLayers, IconPalette, IconPause, IconPlay, IconTrash, IconUpload } from '../../ui/icons';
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
import { newSeed } from '../../shared/random';
import { openPicture, usePictureDrop, type Picture } from '../../shared/image';

const TOOL_ID = 'static';
type ExportKind = 'png' | 'jpg';

function EffectPanel({ e, index, count, onChange, onMove, onRemove }: {
  e: Effect; index: number; count: number;
  onChange: (e: Effect) => void; onMove: (dir: -1 | 1) => void; onRemove: () => void;
}) {
  const def = getEffect(e.kind)!;
  const set = (k: string, v: Val) => onChange({ ...e, p: { ...e.p, [k]: v } });
  return (
    <Panel
      title={`${index + 1}. ${def.name}`}
      extra={
        <span className="st-fx-actions">
          <button type="button" className="btn text sm icon" data-tip="Move up" aria-label="Move up" disabled={index === 0} onClick={() => onMove(-1)}><IconChevron style={{ transform: 'rotate(-90deg)' }} /></button>
          <button type="button" className="btn text sm icon" data-tip="Move down" aria-label="Move down" disabled={index === count - 1} onClick={() => onMove(1)}><IconChevron style={{ transform: 'rotate(90deg)' }} /></button>
          <button type="button" className="btn text sm icon" data-tip="Remove" aria-label="Remove effect" onClick={onRemove}><IconTrash /></button>
          <button type="button" role="switch" aria-checked={e.on} aria-label={e.on ? 'Turn off' : 'Turn on'} className={`switch${e.on ? ' on' : ''}`} onClick={() => onChange({ ...e, on: !e.on })} />
        </span>
      }
    >
      <div style={e.on ? undefined : { opacity: 0.45 }}>
        {def.params.map((q) => {
          if (q.type === 'range') return <Slider key={q.key} label={q.label} value={Number(e.p[q.key])} min={q.min} max={q.max} step={q.step} hint={q.hint} format={q.fmt} onChange={(v) => set(q.key, v)} />;
          if (q.type === 'bool') return <Switch key={q.key} label={q.label} checked={!!e.p[q.key]} onChange={(v) => set(q.key, v)} />;
          return (
            <div className="field" key={q.key}>
              <div className="field-head"><span className="field-label">{q.label}</span></div>
              <Segmented value={String(e.p[q.key])} onChange={(v) => set(q.key, v)} label={q.label} options={q.options} size={q.options.length > 3 ? 'sm' : undefined} />
            </div>
          );
        })}
        <More label="Blend and mask">
          <div className="st-fx-blend">
            <Slider label="Mix" value={e.mix} min={0} max={1} step={0.01} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => onChange({ ...e, mix: v })} />
            <div className="field">
              <div className="field-head"><span className="field-label">Only on</span></div>
              <Segmented<Mask> size="sm" value={e.mask} onChange={(mask) => onChange({ ...e, mask })} label="Only on" options={[{ value: 'all', label: 'Everything' }, { value: 'light', label: 'Lights' }, { value: 'dark', label: 'Darks' }]} />
            </div>
            {e.mask !== 'all' ? <Slider label="Split at" value={e.maskAt} min={0} max={1} step={0.01} format={(v) => `${Math.round(v * 100)}%`} hint="Where lights end and darks begin, in what reaches this effect." onChange={(v) => onChange({ ...e, maskAt: v })} /> : null}
          </div>
        </More>
      </div>
    </Panel>
  );
}

export default function StaticApp() {
  const route = useRoute();
  const [s, setS] = useState<Settings>(() => initialState(TOOL_ID, route.query, sanitize));
  const [pic, setPic] = useState<Picture | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [maxSide, setMaxSide] = useState('full');
  const [quality, setQuality] = useState(0.92);
  const [info, setInfo] = useState({ w: 1200, h: 800, ms: 0, source: 'Sample' });

  const hostRef = useRef<HTMLDivElement>(null);
  const eng = useRef<StaticEngine | null>(null);
  const sRef = useRef(s);
  sRef.current = s;
  const setStack = useCallback((fn: (st: Effect[]) => Effect[]) => setS((p) => ({ ...p, stack: fn(p.stack), preset: 'custom' })), []);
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

  const usePic = useCallback((p: Picture | null) => {
    setPic(p);
    eng.current?.setPicture(p);
    if (p) toast(`Opened “${p.name}” (${p.w}×${p.h})`, 'success');
  }, []);
  usePictureDrop(usePic, !exportOpen);
  const openPhoto = async () => { const p = await openPicture(); if (p) usePic(p); };

  const pick = (id: string) => setS((cur) => fromPreset(cur, PRESETS.find((x) => x.id === id)!));
  const cycle = (dir: 1 | -1) => {
    const i = PRESETS.findIndex((p) => p.id === sRef.current.preset);
    pick(PRESETS[(i + dir + PRESETS.length) % PRESETS.length].id);
  };
  const presetName = PRESETS.find((p) => p.id === s.preset)?.name ?? 'Custom';
  const shareLink = () => void copyShareLink(TOOL_ID, sRef.current, 'effect stack (the picture stays on this device)');
  const saveToGallery = () => {
    const cur = sRef.current;
    const src = eng.current?.result();
    addToGallery({ tool: TOOL_ID, name: `${presetName} · ${info.source}`, s: encodeState(cur), thumb: thumbnailOf(src) });
    toast(pic ? 'Saved to the gallery. The thumbnail keeps the look; reopening applies the stack to the sample picture until you drop yours in.' : 'Saved to the gallery on the home screen', 'success');
  };

  const exportNow = async (kind: ExportKind) => {
    const e = eng.current;
    if (!e) return;
    setExportOpen(false);
    if (downloadsLikelyBlocked()) toast('Downloads may be blocked in this embedded preview. Open Resonance in its own tab to save files.', 'error', 5000);
    toast('Rendering at full size…', 'info', 1500);
    await new Promise((r) => setTimeout(r, 30));
    const c = e.renderFull(maxSide === 'full' ? 4096 : Number(maxSide));
    const blob = kind === 'png' ? await canvasToPng(c) : await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', quality));
    const name = `static_${sRef.current.preset}_${info.source.replace(/\s+/g, '-').toLowerCase()}`;
    if (blob && (await saveFile(blob, stampName(name, kind)))) toast(`${kind.toUpperCase()} saved (${c.width}×${c.height})`, 'success');
  };

  const addEffect = (kind: string) => setStack((st) => [...st, makeEffect(kind)]);
  const live = useRef({ saveToGallery, cycle });
  live.current = { saveToGallery, cycle };
  useHotkeys({
    space: () => style({ live: !sRef.current.live }),
    r: () => style({ seed: newSeed() }),
    o: () => void openPhoto(),
    '[': () => cycle(-1),
    ']': () => cycle(1),
    h: saveToGallery,
    x: () => setExportOpen(true),
  }, !exportOpen);

  const commands = useMemo<Command[]>(() => [
    { id: 'st:live', group: 'Static', label: 'Live flicker on or off', kbd: 'Space', run: () => style({ live: !sRef.current.live }) },
    { id: 'st:seed', group: 'Static', label: 'New seed', keywords: 'random glitch', kbd: 'R', run: () => style({ seed: newSeed() }) },
    { id: 'st:open', group: 'Static', label: 'Open a picture', keywords: 'image photo', kbd: 'O', run: () => void openPhoto() },
    { id: 'st:fav', group: 'Static', label: 'Save to gallery', kbd: 'H', run: () => live.current.saveToGallery() },
    { id: 'st:export', group: 'Export', label: 'Export full-size PNG or JPEG', kbd: 'X', run: () => setExportOpen(true) },
    ...ADDABLE.map((a) => ({ id: `st:add:${a.value}`, group: 'Add effect', label: `Add ${a.label}`, run: () => addEffect(a.value) })),
    ...PRESETS.map((p) => ({ id: `st:p:${p.id}`, group: 'Recipes', label: `Recipe: ${p.name}`, keywords: p.blurb, run: () => pick(p.id) })),
    ...PALETTES.map((p) => ({ id: `st:pal:${p.id}`, group: 'Palette', label: `Palette: ${p.name}`, run: () => style({ pal: p.id }) })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [style]);
  useToolCommands(commands);

  const toolbar = (
    <>
      <Button variant="primary" icon={<IconUpload />} tip="Open a picture (O), or drop or paste one" onClick={() => void openPhoto()}>Open</Button>
      {pic ? <Button variant="text" icon={<IconClose />} tip="Back to the sample picture" onClick={() => usePic(null)} className="hide-sm">Sample</Button> : null}
      <span className="divider-v hide-sm" />
      <Button icon={s.live ? <IconPause /> : <IconPlay />} active={s.live} tip="Live: re-roll random effects several times a second (Space)" onClick={() => style({ live: !s.live })}>Live</Button>
      <Button icon={<IconDice />} tip="New seed (R)" onClick={() => style({ seed: newSeed() })} className="hide-sm">New seed</Button>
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
            <ShellGroup title="Recipes">
              {PRESETS.map((p) => <ShellItem key={p.id} on={s.preset === p.id} name={p.name} blurb={p.blurb} onClick={() => pick(p.id)} />)}
            </ShellGroup>
          </div>
        ),
        foot: <><span className="kbd">[</span> <span className="kbd">]</span> recipes · <span className="kbd">Space</span> live · drop a picture</>,
      }}
      right={{
        label: 'Effects',
        title: presetName,
        sub: `${s.stack.filter((e) => e.on).length} of ${s.stack.length} effects on · top runs first`,
        content: (
          <>
            {s.stack.map((e, i) => (
              <EffectPanel
                key={e.id}
                e={e}
                index={i}
                count={s.stack.length}
                onChange={(ne) => setStack((st) => st.map((x) => (x.id === e.id ? ne : x)))}
                onMove={(dir) => setStack((st) => { const a = [...st]; const j = i + dir; [a[i], a[j]] = [a[j], a[i]]; return a; })}
                onRemove={() => setStack((st) => st.filter((x) => x.id !== e.id))}
              />
            ))}
            <div className="tshell-pad" style={{ paddingBottom: 14, borderBottom: '1px solid var(--c-border-secondary)' }}>
              <Select<string> label="Add an effect" value="" onChange={(v) => v && addEffect(v)} options={[{ value: '', label: 'Choose…' }, ...ADDABLE]} />
            </div>
            <Panel title="Inks" icon={<IconPalette />}>
              <PaletteSwatches value={s.pal} onChange={(pal) => style({ pal })} />
              <p className="field-hint">Dither, Halftone, Gradient map, Edges and Vignette use these inks; the stage background uses the paper colour.</p>
              <ColourFxControls value={s.fx} pal={s.pal} onChange={(fx) => style({ fx })} hint={s.fx.mode === 'palette' ? 'Hue rotate turns the inks. Spin needs Live on.' : 'Gradient map follows this ramp from shadows to lights. Spin needs Live on.'} />
            </Panel>
          </>
        ),
      }}
      status={{
        name: info.source,
        blurb: s.live ? 'Live: random effects re-roll' : pic ? 'Drop another picture to swap it' : 'Drop, paste or open a picture',
        meta: `${info.w}×${info.h} · ${Math.round(info.ms)} ms`,
      }}
    >
      <ExportDialog<ExportKind>
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        onExport={(k) => void exportNow(k)}
        formats={[
          { kind: 'png', label: 'PNG', desc: 'Lossless, at the picture’s own size.', icon: <IconImage /> },
          { kind: 'jpg', label: 'JPEG', desc: 'Smaller files for sharing.', icon: <IconLayers /> },
        ]}
        options={(k) => (
          <>
            <div className="field">
              <div className="field-head"><span className="field-label">Longest side</span></div>
              <Segmented value={maxSide} onChange={setMaxSide} label="Size" options={[{ value: '1080', label: '1080' }, { value: '2048', label: '2048' }, { value: 'full', label: 'Full' }]} />
              <span className="field-hint">Full is the picture’s own size, up to 4096 px. Effect sizes scale with it, so the look holds.</span>
            </div>
            {k === 'jpg' ? <Slider label="Quality" value={quality} min={0.5} max={1} step={0.01} onChange={setQuality} format={(v) => `${Math.round(v * 100)}%`} /> : null}
            <p className="field-hint t-mono">{getPalette(s.pal).name} inks · {info.source}</p>
          </>
        )}
      />
    </ToolShell>
  );
}
