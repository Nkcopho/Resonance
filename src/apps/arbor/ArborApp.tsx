// ---------------------------------------------------------------------------
// ARBOR (working name): plants, trees and space-filling curves.
// Two ways to grow: L-systems (rewrite a word with rules, then walk it with a
// turtle) and space colonisation (branches race toward scattered leaves).
// Recipes on the left, the drawing in the middle, the grammar in the
// inspector. Every branch is a pen line, so the SVG goes to a plotter.
// ---------------------------------------------------------------------------
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createEngine, type ArborEngine, type ArborInfo } from './engine';
import { PRESETS, applyPreset, sanitize, type Blossom, type Crown, type Grow, type LSys, type Mode, type Settings } from './state';
import { ShellGroup, ShellItem, ToolShell } from '../../suite/ToolShell';
import { ExportDialog, PaletteSwatches } from '../../suite/ToolWidgets';
import { ColourFxControls } from '../../suite/ColourFx';
import { useToolCommands } from '../../suite/commands';
import type { Command } from '../../ui/CommandPalette';
import { More } from '../../ui/vary';
import { Button, Panel, Segmented, Select, Slider, Switch } from '../../ui/components';
import { IconDice, IconImage, IconPalette, IconPlay, IconSliders, IconVector, IconCode, IconLayers } from '../../ui/icons';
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
import { PAPERS, fitPaths, getPaper, optimize, toSvg } from '../../shared/plot';

const TOOL_ID = 'arbor';
type ExportKind = 'svg' | 'png';

const MODE_NAMES: Record<Mode, string> = { lsystem: 'L-system', grow: 'Space colonisation' };
const CROWNS: { value: Crown; label: string }[] = [
  { value: 'round', label: 'Round crown' },
  { value: 'wide', label: 'Wide crown' },
  { value: 'column', label: 'Column' },
  { value: 'heart', label: 'Heart' },
  { value: 'fill', label: 'Block (coral)' },
  { value: 'roots', label: 'Roots (grows down)' },
];

export default function ArborApp() {
  const route = useRoute();
  const [s, setS] = useState<Settings>(() => initialState(TOOL_ID, route.query, sanitize));
  const [exportOpen, setExportOpen] = useState(false);
  const [paper, setPaper] = useState('a4');
  const [landscape, setLandscape] = useState(false);
  const [margin, setMargin] = useState(15);
  const [pngW, setPngW] = useState('3000');
  const [transparent, setTransparent] = useState(false);
  const [info, setInfo] = useState<ArborInfo>({ segments: 0, generations: 0, capped: false, errors: [], growing: false, leavesLeft: 0 });

  const hostRef = useRef<HTMLDivElement>(null);
  const eng = useRef<ArborEngine | null>(null);
  const sRef = useRef(s);
  sRef.current = s;
  const update = useCallback((patch: Partial<Settings>) => setS((p) => ({ ...p, ...patch, preset: 'custom' })), []);
  const style = useCallback((patch: Partial<Settings>) => setS((p) => ({ ...p, ...patch })), []);
  const setL = (patch: Partial<LSys>) => update({ l: { ...s.l, ...patch } });
  const setG = (patch: Partial<Grow>) => update({ g: { ...s.g, ...patch } });

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const e = createEngine(host);
    eng.current = e;
    e.set(sRef.current);
    e.replay();
    // growth runs in the engine; the status bar polls it
    const t = setInterval(() => setInfo(e.info()), 250);
    return () => { clearInterval(t); e.destroy(); eng.current = null; };
  }, []);
  useEffect(() => { eng.current?.set(s); if (eng.current) setInfo(eng.current.info()); }, [s]);
  useEffect(() => {
    const t = setTimeout(() => save(`${TOOL_ID}:session`, s), 400);
    return () => clearTimeout(t);
  }, [s]);

  const pick = (id: string) => {
    const p = PRESETS.find((x) => x.id === id)!;
    setS((cur) => applyPreset(cur, p));
    setTimeout(() => eng.current?.replay(), 0);
  };
  const reseed = () => {
    style({ seed: newSeed() });
    setTimeout(() => eng.current?.replay(), 0);
  };
  const cycle = (dir: 1 | -1) => {
    const i = PRESETS.findIndex((p) => p.id === sRef.current.preset);
    pick(PRESETS[(i + dir + PRESETS.length) % PRESETS.length].id);
  };
  const presetName = PRESETS.find((p) => p.id === s.preset)?.name ?? 'Custom';
  const shareLink = () => void copyShareLink(TOOL_ID, sRef.current, 'plant');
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
    const name = `arbor_${cur.preset}`;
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
    const pal = fxPalette(getPalette(cur.pal), cur.fx);
    const paths = optimize(fitPaths(e.paths(), W, H, margin), { simplify: 0.02, join: 0.05, minLength: 0, order: true });
    const svg = toSvg({ width: W, height: H, unit: 'mm', strokeWidth: 0.4, background: null, layers: [{ name: 'branches', color: pal.ink, paths }], title: `${presetName}, Resonance` });
    if (await saveFile(new Blob([svg], { type: 'image/svg+xml' }), stampName(name, 'svg'))) toast(`Plotter SVG saved (${pp.name}${landscape ? ' landscape' : ''})`, 'success');
  };

  const live = useRef({ saveToGallery, cycle, reseed });
  live.current = { saveToGallery, cycle, reseed };
  const iter = (d: number) => setS((p) => ({ ...p, preset: 'custom', l: { ...p.l, iterations: Math.max(0, Math.min(16, p.l.iterations + d)) } }));
  useHotkeys({
    space: () => eng.current?.replay(),
    r: reseed,
    '[': () => cycle(-1),
    ']': () => cycle(1),
    '=': () => iter(1),
    '-': () => iter(-1),
    '1': () => update({ mode: 'lsystem' }),
    '2': () => update({ mode: 'grow' }),
    h: saveToGallery,
    x: () => setExportOpen(true),
  }, !exportOpen);

  const commands = useMemo<Command[]>(() => [
    { id: 'ar:grow', group: 'Arbor', label: 'Grow again', keywords: 'replay animate', kbd: 'Space', run: () => eng.current?.replay() },
    { id: 'ar:seed', group: 'Arbor', label: 'New seed', keywords: 'random dice', kbd: 'R', run: () => live.current.reseed() },
    { id: 'ar:fav', group: 'Arbor', label: 'Save to gallery', kbd: 'H', run: () => live.current.saveToGallery() },
    { id: 'ar:share', group: 'Arbor', label: 'Copy share link', run: () => void copyShareLink(TOOL_ID, sRef.current, 'plant') },
    { id: 'ar:export', group: 'Export', label: 'Export plotter SVG or PNG', kbd: 'X', run: () => setExportOpen(true) },
    ...PRESETS.map((p) => ({ id: `ar:p:${p.id}`, group: 'Recipes', label: `Recipe: ${p.name}`, keywords: p.blurb, run: () => pick(p.id) })),
    ...PALETTES.map((p) => ({ id: `ar:pal:${p.id}`, group: 'Palette', label: `Palette: ${p.name}`, run: () => style({ pal: p.id }) })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [style]);
  useToolCommands(commands);

  const toolbar = (
    <>
      <Button variant="primary" icon={<IconPlay />} tip="Grow again (Space)" onClick={() => eng.current?.replay()}>Grow</Button>
      <Button icon={<IconDice />} tip="New seed (R): stochastic rules, jitter and grown trees change" onClick={reseed}>New seed</Button>
      {s.mode === 'lsystem' ? (
        <>
          <span className="divider-v hide-sm" />
          <Button variant="text" tip="One fewer rewrite (−)" onClick={() => iter(-1)} disabled={s.l.iterations <= 0}>−</Button>
          <span className="t-mono t-sm hide-sm">n = {s.l.iterations}</span>
          <Button variant="text" tip="One more rewrite (=)" onClick={() => iter(1)} disabled={s.l.iterations >= 16}>+</Button>
        </>
      ) : null}
    </>
  );

  const grammar = s.mode === 'lsystem' ? (
    <>
      <Panel title="Grammar" icon={<IconCode />}>
        <div className="field">
          <div className="field-head"><span className="field-label">Axiom</span></div>
          <input className="input mono" value={s.l.axiom} spellCheck={false} onChange={(e) => setL({ axiom: e.target.value })} aria-label="Axiom" />
        </div>
        <div className="field">
          <div className="field-head"><span className="field-label">Rules</span></div>
          <textarea className="input mono" rows={4} value={s.l.rules} spellCheck={false} onChange={(e) => setL({ rules: e.target.value })} aria-label="Rules" />
          {info.errors.map((e) => <span key={e} className="tshell-error">{e}</span>)}
          <span className="field-hint">F G draw · f moves · + − turn · [ ] branch · | turns round. Two rules for one letter, like F(0.5)=…, pick at random.</span>
        </div>
        <Slider label="Rewrites" value={s.l.iterations} min={0} max={16} step={1} onChange={(v) => setL({ iterations: v })} hint={info.capped ? `Stopped at ${info.generations}: the word passed 400,000 letters.` : undefined} />
        <Slider label="Angle" value={s.l.angle} min={0} max={180} step={0.1} onChange={(v) => setL({ angle: v })} format={(v) => `${v.toFixed(1)}°`} />
      </Panel>
      <Panel title="Turtle" icon={<IconSliders />}>
        <Slider label="Heading" value={s.l.heading} min={-180} max={180} step={1} onChange={(v) => setL({ heading: v })} format={(v) => `${Math.round(v)}°`} hint="−90 grows straight up." />
        <Slider label="Branch length" value={s.l.decay} min={0.4} max={1.2} step={0.01} onChange={(v) => setL({ decay: v })} hint="Each branch level is this much shorter than the last." />
        <More>
          <Slider label="Jitter" value={s.l.jitter} min={0} max={45} step={0.5} onChange={(v) => setL({ jitter: v })} format={(v) => `${v.toFixed(1)}°`} hint="Random wobble on every turn, from the seed." />
          <Slider label="Tropism" value={s.l.tropism} min={-1} max={1} step={0.01} onChange={(v) => setL({ tropism: v })} hint="Branches bend toward the light (+) or droop (−)." />
          <Slider label="Lean" value={s.l.asym} min={-0.9} max={0.9} step={0.01} onChange={(v) => setL({ asym: v })} hint="Turns one way wider than the other, so the plant leans." />
          <Slider label="Step jitter" value={s.l.lenJitter} min={0} max={1} step={0.01} onChange={(v) => setL({ lenJitter: v })} format={(v) => `${Math.round(v * 100)}%`} hint="Every step a little longer or shorter, from the seed." />
        </More>
      </Panel>
      <Panel title="Symmetry" icon={<IconLayers />}>
        <Slider label="Copies" value={s.copies} min={1} max={12} step={1} onChange={(v) => update({ copies: v })} hint="Turned round the start point: ferns become mandalas, curves become stars." />
        <Switch label="Mirror" checked={s.mirror} onChange={(v) => update({ mirror: v })} hint="Adds a mirror image of every copy." />
      </Panel>
    </>
  ) : (
    <Panel title="Growth" icon={<IconSliders />}>
      <Select<Crown> label="Shape" value={s.g.crown} onChange={(crown) => setG({ crown })} options={CROWNS} />
      <Slider label="Leaves" value={s.g.leaves} min={50} max={4000} step={10} onChange={(v) => setG({ leaves: v })} hint="Points the branches grow toward. More leaves, finer twigs." />
      <Slider label="Reach" value={s.g.reach} min={20} max={400} step={1} onChange={(v) => setG({ reach: v })} hint="How far a leaf can pull a branch." />
      <More>
        <Slider label="Reached at" value={s.g.kill} min={2} max={60} step={0.5} onChange={(v) => setG({ kill: v })} hint="A leaf is used up when a branch comes this close." />
        <Slider label="Step" value={s.g.step} min={2} max={30} step={0.5} onChange={(v) => setG({ step: v })} />
        <Slider label="Trunks" value={s.g.trunks} min={1} max={6} step={1} onChange={(v) => setG({ trunks: v })} />
        <Slider label="Crown size" value={s.g.size} min={0.3} max={1.2} step={0.01} onChange={(v) => setG({ size: v })} format={(v) => `${Math.round(v * 100)}%`} />
        <Slider label="Light seeking" value={s.g.bias} min={-1} max={1} step={0.01} onChange={(v) => setG({ bias: v })} hint="Branches lean up toward the light (+) or sag (−). Roots lean down." />
        <Slider label="Wobble" value={s.g.wobble} min={0} max={1.5} step={0.01} onChange={(v) => setG({ wobble: v })} hint="Random bend on every new branch. 0 grows ruler-straight." />
        <Slider label="Vision" value={s.g.cone} min={15} max={180} step={1} onChange={(v) => setG({ cone: v })} format={(v) => `${Math.round(v)}°`} hint="How far to the side a tip can see leaves. Narrow makes long straight limbs, wide makes bushy forks." />
      </More>
    </Panel>
  );

  const groups = ['Plants', 'Grown', 'Curves'] as const;
  const pp = getPaper(paper);
  const W = landscape ? pp.h : pp.w, H = landscape ? pp.w : pp.h;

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
            {groups.map((g) => (
              <ShellGroup key={g} title={g === 'Grown' ? 'Grown trees' : g === 'Curves' ? 'Space-filling curves' : 'L-system plants'}>
                {PRESETS.filter((p) => p.group === g).map((p) => <ShellItem key={p.id} on={s.preset === p.id} name={p.name} blurb={p.blurb} onClick={() => pick(p.id)} />)}
              </ShellGroup>
            ))}
          </div>
        ),
        foot: <><span className="kbd">[</span> <span className="kbd">]</span> recipes · <span className="kbd">R</span> seed · <span className="kbd">−</span> <span className="kbd">=</span> rewrites</>,
      }}
      right={{
        label: 'Inspector',
        title: presetName,
        sub: MODE_NAMES[s.mode],
        content: (
          <>
            <div className="tshell-pad" style={{ paddingBottom: 12, borderBottom: '1px solid var(--c-border-secondary)' }}>
              <Segmented<Mode> value={s.mode} onChange={(mode) => update({ mode })} label="Method" options={[{ value: 'lsystem', label: 'L-system' }, { value: 'grow', label: 'Grown tree' }]} />
            </div>
            {grammar}
            <Panel title="Look" icon={<IconPalette />}>
              <PaletteSwatches value={s.pal} onChange={(pal) => style({ pal })} />
              <ColourFxControls value={s.fx} pal={s.pal} onChange={(fx) => style({ fx })} hint={s.fx.mode === 'palette' ? undefined : 'Colour runs from trunk to twigs. Screen and PNG only: the plotter SVG is one pen.'} />
              <Slider label="Weight" value={s.weight} min={0.2} max={8} step={0.05} onChange={(v) => style({ weight: v })} />
              <Slider label="Blossom" value={s.blossom} min={0} max={1} step={0.01} onChange={(v) => style({ blossom: v })} hint="Accent shapes on the branch tips." />
              {s.blossom > 0 ? (
                <>
                  <div className="field">
                    <div className="field-head"><span className="field-label">Blossom shape</span></div>
                    <Segmented<Blossom> value={s.blossomShape} onChange={(blossomShape) => style({ blossomShape })} label="Blossom shape" options={[{ value: 'dot', label: 'Dot' }, { value: 'leaf', label: 'Leaf' }, { value: 'star', label: 'Star' }, { value: 'ring', label: 'Ring' }]} />
                  </div>
                  <Slider label="Blossom size" value={s.blossomSize} min={0.2} max={4} step={0.05} onChange={(v) => style({ blossomSize: v })} format={(v) => `${v.toFixed(2)}×`} />
                </>
              ) : null}
              <More>
                <Slider label="Taper" value={s.taper} min={0} max={1} step={0.01} onChange={(v) => style({ taper: v })} hint="Thick trunk, thin twigs. Screen and PNG only." />
                {s.fx.mode === 'palette' ? <Slider label="Ink to accent" value={s.gradient} min={0} max={1} step={0.01} onChange={(v) => style({ gradient: v })} /> : null}
                <Slider label="Wind" value={s.sway} min={0} max={1} step={0.01} onChange={(v) => style({ sway: v })} hint="Branches sway on screen. Exports stay still." />
                <Slider noVary label="Grow speed" value={s.speed} min={0.1} max={5} step={0.05} onChange={(v) => style({ speed: v })} format={(v) => `${v.toFixed(2)}×`} hint="How fast Grow plays on screen." />
              </More>
            </Panel>
          </>
        ),
      }}
      status={{
        name: presetName,
        blurb: info.growing ? (s.mode === 'grow' ? `Growing… ${info.leavesLeft.toLocaleString()} leaves left` : 'Growing…') : MODE_NAMES[s.mode],
        meta: s.mode === 'lsystem' ? `${info.segments.toLocaleString()} segments · n ${info.generations}${info.capped ? ' (capped)' : ''}` : `${info.segments.toLocaleString()} branches`,
      }}
    >
      <ExportDialog<ExportKind>
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        onExport={(k) => void exportNow(k)}
        formats={[
          { kind: 'svg', label: 'Plotter SVG', desc: 'Branches as joined pen paths on a real paper size.', icon: <IconVector /> },
          { kind: 'png', label: 'PNG', desc: 'With taper and blossom, at print resolution.', icon: <IconImage /> },
        ]}
        options={(k) => k === 'svg' ? (
          <>
            <Select label="Paper" value={paper} onChange={setPaper} options={PAPERS.map((p) => ({ value: p.id, label: `${p.name} (${Math.round(p.w)}×${Math.round(p.h)} mm)` }))} />
            <Switch label="Landscape" checked={landscape} onChange={setLandscape} />
            <Slider noVary label="Margin" value={margin} min={0} max={50} step={1} onChange={setMargin} format={(v) => `${v} mm`} />
            <p className="field-hint t-mono">{Math.round(W)}×{Math.round(H)} mm · one pen</p>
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

