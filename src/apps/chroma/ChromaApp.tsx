// ---------------------------------------------------------------------------
// CHROMA (working name): palettes for the whole suite.
// Generate palettes from harmony rules in OKLCH, or pull them from a photo;
// lock what you like and roll the rest; check contrast; see the palette on a
// generated poster. "Add to suite" puts it in every native tool's palette
// picker (as background, ink and accent). Exports CSS, JSON, GPL and SVG.
// ---------------------------------------------------------------------------
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { RULES, STARTERS, generate, resolveRoles, sanitize, type Rule, type Settings, type View } from './state';
import { contrast, extract, grade, hexToLch, lchToHex, simulate, type Vision } from './color';
import { drawPoster, toCss, toGpl, toJson, toSwatchSvg } from './poster';
import { ShellGroup, ShellItem, ToolShell } from '../../suite/ToolShell';
import { ExportDialog } from '../../suite/ToolWidgets';
import { useToolCommands } from '../../suite/commands';
import type { Command } from '../../ui/CommandPalette';
import { More } from '../../ui/vary';
import { Button, Panel, Segmented, Select, Slider, Switch } from '../../ui/components';
import { IconCode, IconDice, IconImage, IconLayers, IconPalette, IconSliders, IconTrash, IconUndo, IconUpload, IconVector, IconCheck, IconPencil } from '../../ui/icons';
import { addCustomPalette, customPalettes, removeCustomPalette } from '../../shared/palettes';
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
import './chroma.css';

const TOOL_ID = 'chroma';
type ExportKind = 'css' | 'json' | 'gpl' | 'svg' | 'png';
type Role = 'bg' | 'ink' | 'accent';
const ROLE_NAMES: Record<Role, string> = { bg: 'Background', ink: 'Ink', accent: 'Accent' };

const readable = (hex: string) => (contrast(hex, '#FFFFFF') >= contrast(hex, '#111111') ? '#FFFFFF' : '#111111');

export default function ChromaApp() {
  const route = useRoute();
  const [s, setS] = useState<Settings>(() => initialState(TOOL_ID, route.query, sanitize));
  const [history, setHistory] = useState<string[][]>([]);
  const [exportOpen, setExportOpen] = useState(false);
  const [saved, setSaved] = useState(() => customPalettes());
  const [sel, setSel] = useState(0);
  // the editor keeps its own OKLCH values so small steps aren't lost to 8-bit rounding
  const [draft, setDraft] = useState<{ i: number; hex: string; l: number; c: number; h: number } | null>(null);

  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sRef = useRef(s);
  sRef.current = s;
  const roles = useMemo(() => resolveRoles(s), [s]);
  const style = useCallback((patch: Partial<Settings>) => setS((p) => ({ ...p, ...patch })), []);

  // the poster canvas lives outside React's tree; redraw when colours change
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const c = document.createElement('canvas');
    host.appendChild(c);
    canvasRef.current = c;
    const ro = new ResizeObserver(() => draw());
    ro.observe(host);
    return () => { ro.disconnect(); c.remove(); canvasRef.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const draw = () => {
    const c = canvasRef.current;
    if (!c) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    c.width = Math.round(c.clientWidth * dpr); c.height = Math.round(c.clientHeight * dpr);
    const cur = sRef.current;
    const sim = cur.colours.map((x) => simulate(x, cur.vision));
    drawPoster(c.getContext('2d')!, c.width, c.height, sim, sim[resolveRoles(cur).bg], cur.seed);
  };
  useEffect(draw, [s]);
  useEffect(() => {
    const t = setTimeout(() => save(`${TOOL_ID}:session`, s), 400);
    return () => clearTimeout(t);
  }, [s]);

  const remember = () => setHistory((h) => [...h.slice(-29), sRef.current.colours]);
  const roll = () => { remember(); setS((cur) => generate(cur, newSeed())); };
  const back = () => {
    if (!history.length) return;
    const prev = history[history.length - 1];
    setHistory((h) => h.slice(0, -1));
    setS((cur) => sanitize({ ...cur, colours: prev, locked: prev.map((_, i) => !!cur.locked[i]), roles: { bg: -1, ink: -1, accent: -1 } }));
  };
  const setCount = (n: number) => setS((cur) => {
    const colours = cur.colours.slice(0, n), locked = cur.locked.slice(0, n);
    while (colours.length < n) { colours.push('#808080'); locked.push(false); }
    return generate({ ...cur, count: n, colours, locked, roles: { bg: -1, ink: -1, accent: -1 } }, cur.seed + n);
  });
  const toggleLock = (i: number) => setS((cur) => ({ ...cur, locked: cur.locked.map((x, j) => (j === i ? !x : x)) }));
  const setColour = (i: number, hex: string) => setS((cur) => ({ ...cur, colours: cur.colours.map((c, j) => (j === i ? hex.toUpperCase() : c)), locked: cur.locked.map((x, j) => (j === i ? true : x)), preset: 'custom' }));
  const sortBy = (key: 'l' | 'c' | 'h' | 'rev') => {
    remember();
    setS((cur) => {
      const idx = cur.colours.map((_, i) => i);
      const lch = cur.colours.map(hexToLch);
      if (key === 'rev') idx.reverse();
      else idx.sort((a, b) => lch[a][key] - lch[b][key]);
      return { ...cur, colours: idx.map((i) => cur.colours[i]), locked: idx.map((i) => cur.locked[i]), roles: { bg: -1, ink: -1, accent: -1 } };
    });
  };
  const editLch = (patch: Partial<{ l: number; c: number; h: number }>) => {
    const i = selI;
    const next = { l: selLch.l, c: selLch.c, h: selLch.h, ...patch };
    const hex = lchToHex(next);
    setDraft({ i, hex, ...next });
    setColour(i, hex);
  };
  const loadColours = (colours: string[], name: string, preset = 'custom') => {
    remember();
    setS((cur) => sanitize({ ...cur, colours, locked: colours.map(() => false), count: colours.length, name, preset, roles: { bg: -1, ink: -1, accent: -1 } }));
  };

  const fromPicture = useCallback((p: Picture) => {
    const cols = extract(pictureData(p, 320), sRef.current.count, sRef.current.seed);
    if (!cols.length) { toast('No colours found in that picture', 'error'); return; }
    loadColours(cols, p.name.slice(0, 30) || 'From a photo');
    toast(`Pulled ${cols.length} colours from “${p.name}”`, 'success');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  usePictureDrop(fromPicture, !exportOpen);
  const openPhoto = async () => { const p = await openPicture(); if (p) fromPicture(p); };

  const addToSuite = () => {
    const cur = sRef.current;
    const r = resolveRoles(cur);
    const pal = addCustomPalette({ name: cur.name || 'My palette', bg: cur.colours[r.bg], ink: cur.colours[r.ink], accent: cur.colours[r.accent] });
    setSaved(customPalettes());
    toast(`“${pal.name}” is now in every tool’s palette picker`, 'success');
  };
  const removeSaved = (id: string) => { removeCustomPalette(id); setSaved(customPalettes()); };

  const thumb = () => {
    const c = document.createElement('canvas');
    c.width = 480; c.height = 360;
    const cur = sRef.current;
    drawPoster(c.getContext('2d')!, 480, 360, cur.colours, cur.colours[resolveRoles(cur).bg], cur.seed);
    return c;
  };
  const shareLink = () => void copyShareLink(TOOL_ID, sRef.current, 'palette');
  const saveToGallery = () => {
    addToGallery({ tool: TOOL_ID, name: sRef.current.name || 'Palette', s: encodeState(sRef.current), thumb: thumbnailOf(thumb()) });
    toast('Saved to the gallery on the home screen', 'success');
  };

  const exportNow = async (kind: ExportKind) => {
    setExportOpen(false);
    if (downloadsLikelyBlocked()) toast('Downloads may be blocked in this embedded preview. Open Resonance in its own tab to save files.', 'error', 5000);
    const cur = sRef.current;
    const r = resolveRoles(cur);
    const base = (cur.name || 'palette').toLowerCase().replace(/[^a-z0-9]+/g, '-');
    let blob: Blob | null = null, ext: string = kind;
    if (kind === 'css') blob = new Blob([toCss(cur.name, cur.colours, r)], { type: 'text/css' });
    if (kind === 'json') blob = new Blob([toJson(cur.name, cur.colours, r)], { type: 'application/json' });
    if (kind === 'gpl') blob = new Blob([toGpl(cur.name, cur.colours)], { type: 'text/plain' });
    if (kind === 'svg') blob = new Blob([toSwatchSvg(cur.name, cur.colours)], { type: 'image/svg+xml' });
    if (kind === 'png') {
      const c = document.createElement('canvas');
      c.width = 2400; c.height = 3000;
      drawPoster(c.getContext('2d')!, c.width, c.height, cur.colours, cur.colours[r.bg], cur.seed);
      blob = await canvasToPng(c);
      ext = 'png';
    }
    if (blob && (await saveFile(blob, stampName(`chroma_${base}`, ext)))) toast(`${kind.toUpperCase()} saved`, 'success');
  };

  const copyHexes = async () => {
    try { await navigator.clipboard.writeText(sRef.current.colours.join(' ')); toast('Hex codes copied', 'success'); } catch { toast(sRef.current.colours.join(' '), 'info', 6000); }
  };

  const live = useRef({ roll, back, saveToGallery, toggleLock, addToSuite });
  live.current = { roll, back, saveToGallery, toggleLock, addToSuite };
  useHotkeys({
    space: () => live.current.roll(),
    z: () => live.current.back(),
    o: () => void openPhoto(),
    c: () => void copyHexes(),
    a: () => live.current.addToSuite(),
    q: () => style({ view: 'swatches' }),
    w: () => style({ view: 'poster' }),
    e: () => style({ view: 'contrast' }),
    ...Object.fromEntries(Array.from({ length: 9 }, (_, i) => [String(i + 1), () => live.current.toggleLock(i)])),
    h: () => live.current.saveToGallery(),
    x: () => setExportOpen(true),
  }, !exportOpen);

  const commands = useMemo<Command[]>(() => [
    { id: 'ch:roll', group: 'Chroma', label: 'Generate (unlocked colours)', kbd: 'Space', run: () => live.current.roll() },
    { id: 'ch:back', group: 'Chroma', label: 'Back to the previous palette', kbd: 'Z', run: () => live.current.back() },
    { id: 'ch:photo', group: 'Chroma', label: 'Colours from a photo', keywords: 'image extract', kbd: 'O', run: () => void openPhoto() },
    { id: 'ch:copy', group: 'Chroma', label: 'Copy hex codes', kbd: 'C', run: () => void copyHexes() },
    { id: 'ch:suite', group: 'Chroma', label: 'Add to suite palettes', keywords: 'save tools', kbd: 'A', run: () => live.current.addToSuite() },
    { id: 'ch:fav', group: 'Chroma', label: 'Save to gallery', kbd: 'H', run: () => live.current.saveToGallery() },
    { id: 'ch:export', group: 'Export', label: 'Export CSS, JSON, GPL, SVG or poster PNG', kbd: 'X', run: () => setExportOpen(true) },
    ...RULES.map((r) => ({ id: `ch:r:${r.value}`, group: 'Harmony', label: `Rule: ${r.label}`, keywords: r.blurb, run: () => style({ rule: r.value }) })),
    ...STARTERS.map((p) => ({ id: `ch:s:${p.id}`, group: 'Starters', label: `Starter: ${p.name}`, run: () => loadColours(p.colours, p.name, p.id) })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [style]);
  useToolCommands(commands);

  const selI = Math.min(sel, s.colours.length - 1);
  const selLch = draft && draft.i === selI && draft.hex === s.colours[selI] ? draft : hexToLch(s.colours[selI]);
  const roleOf = (i: number): Role[] => (['bg', 'ink', 'accent'] as Role[]).filter((k) => roles[k] === i);
  const roleSelect = (k: Role) => (
    <Select<string>
      label={ROLE_NAMES[k]}
      value={String(s.roles[k])}
      onChange={(v) => style({ roles: { ...s.roles, [k]: Number(v) } })}
      options={[{ value: '-1', label: `Automatic (${s.colours[resolveRoles({ ...s, roles: { ...s.roles, [k]: -1 } })[k]]})` }, ...s.colours.map((c, i) => ({ value: String(i), label: `${i + 1}. ${c}` }))]}
    />
  );

  const swatches = (
    <div className="ch-swatches">
      {s.colours.map((c, i) => {
        const lch = hexToLch(c);
        const shown = simulate(c, s.vision);
        const fg = readable(shown);
        return (
          <div key={i} className={`ch-swatch${i === sel ? ' sel' : ''}`} style={{ background: shown, color: fg } as CSSProperties} onClick={() => setSel(i)}>
            <div className="ch-roles">{roleOf(i).map((r) => <span key={r}>{ROLE_NAMES[r]}</span>)}</div>
            <div className="ch-swatch-foot">
              <button type="button" className={`ch-lock${s.locked[i] ? ' on' : ''}`} onClick={() => toggleLock(i)} aria-pressed={s.locked[i]} data-tip={`${s.locked[i] ? 'Unlock' : 'Lock'} (${i + 1})`}>
                {s.locked[i] ? <IconCheck /> : null}{s.locked[i] ? 'Locked' : 'Lock'}
              </button>
              <label className="ch-hex">
                <span>{c}</span>
                <input type="color" value={c.toLowerCase()} onChange={(e) => setColour(i, e.target.value)} aria-label={`Edit colour ${i + 1}`} />
              </label>
              <span className="ch-meta" title="OKLCH lightness, chroma, hue">{(lch.l * 100).toFixed(0)} {lch.c.toFixed(2)} {lch.h.toFixed(0)}°</span>
              <span className="ch-meta" title="Contrast on the background and on the ink">{contrast(c, s.colours[roles.bg]).toFixed(1)} / {contrast(c, s.colours[roles.ink]).toFixed(1)}</span>
            </div>
          </div>
        );
      })}
    </div>
  );

  const matrix = (
    <div className="ch-matrix" style={{ gridTemplateColumns: `72px repeat(${s.colours.length}, 1fr)` }}>
      <span className="ch-matrix-head" title="Text colour (rows) on background (columns)">Aa ↓ on →</span>
      {s.colours.map((b, j) => { const sb = simulate(b, s.vision); return <span key={`h${j}`} className="ch-matrix-head" style={{ background: sb, color: readable(sb) }}>{b}</span>; })}
      {s.colours.map((f, i) => (
        <div key={`r${i}`} style={{ display: 'contents' }}>
          <span className="ch-matrix-head" style={{ background: simulate(f, s.vision), color: readable(simulate(f, s.vision)) }}>{f}</span>
          {s.colours.map((b, j) => {
            const r = contrast(f, b), g = grade(r);
            return (
              <div key={j} className={`ch-cell${i === j ? ' same' : ''}`} style={{ background: simulate(b, s.vision), color: simulate(f, s.vision) }}>
                {i === j ? null : <><b>Aa</b><small>{r.toFixed(2)} · {g}</small></>}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );

  const toolbar = (
    <>
      <Button variant="primary" icon={<IconDice />} tip="Generate the unlocked colours (Space)" onClick={roll}>Generate</Button>
      <Button icon={<IconUndo />} tip="Back (Z)" onClick={back} disabled={!history.length}>Back</Button>
      <Button icon={<IconUpload />} tip="Colours from a photo (O), or drop one" onClick={() => void openPhoto()} className="hide-sm">Photo</Button>
      <span className="gap" />
      <Segmented<View> size="sm" value={s.view} onChange={(view) => style({ view })} label="View" options={[{ value: 'swatches', label: 'Swatches' }, { value: 'poster', label: 'Poster' }, { value: 'contrast', label: 'Contrast' }]} />
    </>
  );

  const rule = RULES.find((r) => r.value === s.rule)!;

  return (
    <ToolShell
      toolId={TOOL_ID}
      hostRef={hostRef}
      className={`ch-view-${s.view}`}
      hotkeys={!exportOpen}
      onGallery={saveToGallery}
      onShare={shareLink}
      onExport={() => setExportOpen(true)}
      toolbar={toolbar}
      stageExtra={s.view === 'poster' ? null : <div className="ch-overlay">{s.view === 'swatches' ? swatches : matrix}</div>}
      left={{
        label: 'Palettes',
        content: (
          <div className="tshell-list" style={{ paddingTop: 8 }}>
            <ShellGroup title="In the suite">
              {saved.length ? saved.map((p) => (
                <div key={p.id} className="ch-saved">
                  <ShellItem on={false} name={p.name} onClick={() => loadColours([p.bg, p.ink, p.accent], p.name)} />
                  <span className="ch-chips"><i style={{ background: p.bg }} /><i style={{ background: p.ink }} /><i style={{ background: p.accent }} /></span>
                  <Button size="sm" variant="text" iconOnly icon={<IconTrash />} tip="Remove from the suite" onClick={() => removeSaved(p.id)} />
                </div>
              )) : <p className="field-hint" style={{ padding: '0 8px' }}>Palettes you add (A) appear here and in every tool’s palette picker.</p>}
            </ShellGroup>
            <ShellGroup title="Starters">
              {STARTERS.map((p) => (
                <div key={p.id} className="ch-saved">
                  <ShellItem on={s.preset === p.id} name={p.name} onClick={() => loadColours(p.colours, p.name, p.id)} />
                  <span className="ch-chips">{p.colours.map((c) => <i key={c} style={{ background: c }} />)}</span>
                </div>
              ))}
            </ShellGroup>
          </div>
        ),
        foot: <><span className="kbd">Space</span> generate · <span className="kbd">1</span>–<span className="kbd">9</span> lock · <span className="kbd">Z</span> back</>,
      }}
      right={{
        label: 'Inspector',
        title: s.name || 'Palette',
        sub: `${rule.label} · ${s.colours.length} colours`,
        content: (
          <>
            <Panel title="Generate" icon={<IconSliders />}>
              <Select<Rule> label="Harmony" value={s.rule} onChange={(r) => style({ rule: r })} options={RULES.map((r) => ({ value: r.value, label: `${r.label}: ${r.blurb}` }))} />
              <Slider noVary label="Colours" value={s.colours.length} min={2} max={9} step={1} onChange={setCount} />
              <Switch label="Base hue from the seed" checked={s.hue < 0} onChange={(v) => style({ hue: v ? -1 : Math.round(hexToLch(s.colours[0]).h) })} hint="A locked colour always sets the base hue." />
              {s.hue >= 0 ? <Slider label="Base hue" value={s.hue} min={0} max={360} step={1} onChange={(v) => style({ hue: v })} format={(v) => `${Math.round(v)}°`} /> : null}
              <Slider label="Colourfulness" value={s.chroma} min={0} max={0.32} step={0.005} onChange={(v) => style({ chroma: v })} format={(v) => `C ${v.toFixed(3)}`} hint="OKLCH chroma. Pulled in where the screen can’t show it." />
              <More>
                <Slider label="Darkest" value={s.light[0]} min={0} max={1} step={0.01} onChange={(v) => style({ light: [v, s.light[1]] })} format={(v) => `L ${Math.round(v * 100)}`} />
                <Slider label="Lightest" value={s.light[1]} min={0} max={1} step={0.01} onChange={(v) => style({ light: [s.light[0], v] })} format={(v) => `L ${Math.round(v * 100)}`} />
                {s.rule === 'analogous' || s.rule === 'split' ? <Slider label="Hue spread" value={s.spread} min={0.2} max={2.5} step={0.05} onChange={(v) => style({ spread: v })} format={(v) => `${v.toFixed(2)}×`} hint="How far apart the neighbouring hues sit." /> : null}
                <Slider label="Hue drift" value={s.jitter} min={0} max={90} step={1} onChange={(v) => style({ jitter: v })} format={(v) => `±${Math.round(v / 2)}°`} hint="Random hue change on every colour. 0 keeps the rule exact." />
                <Slider label="Neutrals" value={s.neutrals} min={0} max={1} step={0.01} onChange={(v) => style({ neutrals: v })} format={(v) => `${Math.round(v * 100)}%`} hint="Share of colours made nearly grey, to calm a loud palette." />
              </More>
              <Button block variant="primary" icon={<IconDice />} onClick={roll}>Generate</Button>
            </Panel>
            <Panel title="Edit colour" icon={<IconPencil />}>
              <div className="field ch-pickrow">
                <div className="field-head"><span className="field-label">Colour</span></div>
                <Segmented<string> size="sm" value={String(selI)} onChange={(v) => setSel(Number(v))} label="Colour" options={s.colours.map((c, i) => ({ value: String(i), label: <span className="ch-pick"><i style={{ background: c }} />{i + 1}</span> }))} />
              </div>
              <Slider noVary label="Lightness" value={selLch.l} min={0} max={1} step={0.005} onChange={(v) => editLch({ l: v })} format={(v) => `L ${(v * 100).toFixed(1)}`} />
              <Slider noVary label="Chroma" value={selLch.c} min={0} max={0.37} step={0.002} onChange={(v) => editLch({ c: v })} format={(v) => `C ${v.toFixed(3)}`} />
              <Slider noVary label="Hue" value={selLch.h} min={0} max={360} step={0.5} onChange={(v) => editLch({ h: v })} format={(v) => `${v.toFixed(1)}°`} />
              <p className="field-hint">Click a swatch to pick it. Editing locks the colour so Generate keeps it.</p>
            </Panel>
            <Panel title="Arrange and check" icon={<IconLayers />} defaultOpen={false}>
              <div className="field">
                <div className="field-head"><span className="field-label">Sort</span></div>
                <div className="tshell-row">
                  <Button size="sm" onClick={() => sortBy('l')}>Lightness</Button>
                  <Button size="sm" onClick={() => sortBy('h')}>Hue</Button>
                  <Button size="sm" onClick={() => sortBy('c')}>Chroma</Button>
                  <Button size="sm" onClick={() => sortBy('rev')}>Reverse</Button>
                </div>
              </div>
              <Select<Vision> label="See it as" value={s.vision} onChange={(vision) => style({ vision })} options={[{ value: 'normal', label: 'Normal vision' }, { value: 'protan', label: 'Protanopia (no red cones)' }, { value: 'deutan', label: 'Deuteranopia (no green cones)' }, { value: 'tritan', label: 'Tritanopia (no blue cones)' }, { value: 'grey', label: 'Greyscale' }]} />
              <p className="field-hint">Changes only the preview, so you can check the colours still read apart. Exports keep the real colours.</p>
            </Panel>
            <Panel title="Suite palette" icon={<IconPalette />}>
              <div className="field">
                <div className="field-head"><span className="field-label">Name</span></div>
                <input className="input" value={s.name} maxLength={40} onChange={(e) => style({ name: e.target.value })} aria-label="Palette name" />
              </div>
              {roleSelect('bg')}
              {roleSelect('ink')}
              {roleSelect('accent')}
              <div className="ch-role-preview" style={{ background: s.colours[roles.bg], color: s.colours[roles.ink] }}>
                <b>Ink on background</b> <span style={{ color: s.colours[roles.accent] }}>● accent</span>
                <small>{contrast(s.colours[roles.ink], s.colours[roles.bg]).toFixed(2)}:1 · {grade(contrast(s.colours[roles.ink], s.colours[roles.bg]))}</small>
              </div>
              <Button block icon={<IconCheck />} onClick={addToSuite}>Add to suite palettes</Button>
              <p className="field-hint" style={{ marginTop: 8 }}>Every native tool (Arbor, Facet, Glyph, Pendula, Morphogen and the rest) can then draw with it.</p>
            </Panel>
            <Panel title="From a photo" icon={<IconImage />} defaultOpen={false}>
              <Button block icon={<IconUpload />} onClick={() => void openPhoto()}>Open a photo</Button>
              <p className="field-hint" style={{ marginTop: 8 }}>Finds the {s.colours.length} most representative colours (k-means in OKLab). You can also drop or paste one anywhere.</p>
            </Panel>
          </>
        ),
      }}
      status={{
        name: s.name || 'Palette',
        blurb: s.colours.join('  '),
        meta: `${s.locked.filter(Boolean).length} locked · ${rule.label}${s.vision !== 'normal' ? ' · simulated vision' : ''}`,
      }}
    >
      <ExportDialog<ExportKind>
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        onExport={(k) => void exportNow(k)}
        formats={[
          { kind: 'css', label: 'CSS variables', desc: 'Custom properties with OKLCH notes and bg / ink / accent aliases.', icon: <IconCode /> },
          { kind: 'json', label: 'JSON', desc: 'Hex and OKLCH values plus roles, for code or design tokens.', icon: <IconCode /> },
          { kind: 'gpl', label: 'GIMP palette', desc: '.gpl for GIMP, Inkscape and Krita.', icon: <IconLayers /> },
          { kind: 'svg', label: 'Swatch sheet', desc: 'SVG chips with hex codes.', icon: <IconVector /> },
          { kind: 'png', label: 'Poster PNG', desc: 'The preview art at 2400×3000.', icon: <IconImage /> },
        ]}
        options={() => (
          <>
            <div className="ch-export-strip">{s.colours.map((c) => <i key={c} style={{ background: c }} />)}</div>
            <p className="field-hint t-mono">{s.name} · {s.colours.join(' ')}</p>
          </>
        )}
      />
    </ToolShell>
  );
}

