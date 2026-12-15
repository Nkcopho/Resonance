// ---------------------------------------------------------------------------
// FRAGMENT (working name): a live GPU shader playground.
// Sketches on the left, the shader full bleed with its code floating over
// it, sliders in the inspector. Edits compile as you type; a mistake keeps
// the last good picture running and marks the line. A comment after a float
// uniform turns it into a slider.
// ---------------------------------------------------------------------------
import { ColourFxControls } from '../../suite/ColourFx';
import { FX_DEFAULT, sanitizeFx, type ColourFx } from '../../shared/colour';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createEngine, type FragmentEngine } from './engine';
import { BLANK, SKETCHES, parseColors, parseSliders, parseToggles } from './shaders';
import { ShellGroup, ShellItem, ToolShell } from '../../suite/ToolShell';
import { ExportDialog, PaletteSwatches, clock } from '../../suite/ToolWidgets';
import { useToolCommands } from '../../suite/commands';
import type { Command } from '../../ui/CommandPalette';
import { Button, Panel, Segmented, Slider, Switch } from '../../ui/components';
import { IconClose, IconCode, IconFilm, IconImage, IconMic, IconPalette, IconPause, IconPlay, IconReset, IconSliders, IconTrash, IconUpload } from '../../ui/icons';
import { PALETTES, getPalette } from '../../shared/palettes';
import { useRoute } from '../../shared/router';
import { toast } from '../../shared/toast';
import { useHotkeys, modLabel } from '../../shared/hotkeys';
import { load, save } from '../../shared/storage';
import { pickFile, saveFile, stampName, downloadsLikelyBlocked } from '../../shared/files';
import { addToGallery, thumbnailOf } from '../../shared/gallery';
import { copyShareLink, initialState, clamp } from '../../shared/share';
import { encodeState } from '../../shared/codec';
import { audioBus } from '../../shared/audio';
import type { CompileError } from '../../shared/gl';
import { canRecord, canvasToPng, recordCanvas, type Recording } from '../../shared/recorder';
import './fragment.css';

const TOOL_ID = 'fragment';
type ExportKind = 'png' | 'video' | 'glsl';

interface Settings { sketch: string; name: string; code: string; values: Record<string, number>; colors: Record<string, string>; pal: string; fx: ColourFx; speed: number; loop: number }
interface Saved { id: string; name: string; code: string; values: Record<string, number>; colors?: Record<string, string> }

const DEFAULTS: Settings = { sketch: 'rings', name: 'Ink rings', code: SKETCHES[0].code, values: {}, colors: {}, pal: 'paper', fx: FX_DEFAULT, speed: 1, loop: 0 };

function sanitize(v: unknown): Settings {
  const o = (v && typeof v === 'object' ? v : {}) as Partial<Settings>;
  const values: Record<string, number> = {};
  if (o.values && typeof o.values === 'object') for (const [k, x] of Object.entries(o.values)) if (typeof x === 'number' && Number.isFinite(x)) values[k] = x;
  return {
    sketch: typeof o.sketch === 'string' ? o.sketch : DEFAULTS.sketch,
    name: typeof o.name === 'string' ? o.name.slice(0, 60) : DEFAULTS.name,
    code: typeof o.code === 'string' && o.code.length < 60000 ? o.code : DEFAULTS.code,
    values,
    colors: Object.fromEntries(Object.entries(o.colors && typeof o.colors === 'object' ? o.colors : {}).filter(([, x]) => typeof x === 'string' && /^#[0-9a-f]{6}$/i.test(x))) as Record<string, string>,
    fx: sanitizeFx(o.fx),
    speed: typeof o.speed === 'number' && Number.isFinite(o.speed) ? clamp(o.speed, 0, 4) : 1,
    loop: typeof o.loop === 'number' && Number.isFinite(o.loop) ? clamp(o.loop, 0, 60) : 0,
    pal: PALETTES.some((p) => p.id === o.pal) ? o.pal! : DEFAULTS.pal,
  };
}

/** the textarea, with a line-number gutter that marks error lines */
function Editor({ code, onChange, errors, onRun, onHide }: { code: string; onChange: (c: string) => void; errors: CompileError[]; onRun: () => void; onHide: () => void }) {
  const gutter = useRef<HTMLDivElement>(null);
  const lines = code.split('\n').length;
  const bad = new Set(errors.map((e) => e.line));
  const onKey = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const ta = e.currentTarget;
    if (e.key === 'Tab') {
      e.preventDefault();
      const { selectionStart: a, selectionEnd: b } = ta;
      const next = code.slice(0, a) + '  ' + code.slice(b);
      onChange(next);
      requestAnimationFrame(() => { ta.selectionStart = ta.selectionEnd = a + 2; });
    } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      onRun();
    } else if (e.key === 'Escape') {
      ta.blur();
    }
  };
  return (
    <div className="fr-editor">
      <div className="fr-editor-bar">
        <span>Code</span>
        <button type="button" className="fr-editor-hide" title="Hide the code (E)" aria-label="Hide the code" onClick={onHide}><IconClose /></button>
      </div>
      <div className="fr-editor-body">
      <div className="fr-gutter" ref={gutter} aria-hidden="true">
        {Array.from({ length: lines }, (_, i) => <div key={i} className={bad.has(i + 1) ? 'bad' : undefined}>{i + 1}</div>)}
      </div>
      <textarea
        value={code}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        aria-label="Shader code"
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={onKey}
        onScroll={(e) => { if (gutter.current) gutter.current.scrollTop = e.currentTarget.scrollTop; }}
      />
      {errors.length ? (
        <div className="fr-errors" role="alert">
          {errors.slice(0, 4).map((e, i) => <div key={i}><b>{e.line ? `Line ${e.line}` : 'Error'}</b> {e.message}</div>)}
        </div>
      ) : null}
      </div>
    </div>
  );
}

export default function FragmentApp() {
  const route = useRoute();
  const [s, setS] = useState<Settings>(() => initialState(TOOL_ID, route.query, sanitize));
  const [errors, setErrors] = useState<CompileError[]>([]);
  const [editorOpen, setEditorOpen] = useState(() => load('fragment:editor', window.innerWidth > 900));
  const [playing, setPlaying] = useState(true);
  const [scale, setScale] = useState(() => load('fragment:scale', 1));
  const [mic, setMic] = useState(false);
  const [mine, setMine] = useState<Saved[]>(() => load<Saved[]>('fragment:mine', []));
  const [exportOpen, setExportOpen] = useState(false);
  const [pngW, setPngW] = useState('3840');
  const [rec, setRec] = useState<Recording | null>(null);
  const [recMs, setRecMs] = useState(0);
  const [fatal, setFatal] = useState<string | null>(null);
  const [fps, setFps] = useState(0);

  const hostRef = useRef<HTMLDivElement>(null);
  const eng = useRef<FragmentEngine | null>(null);
  const sRef = useRef(s);
  sRef.current = s;
  const sliders = useMemo(() => parseSliders(s.code), [s.code]);
  const toggles = useMemo(() => parseToggles(s.code), [s.code]);
  const colorDefs = useMemo(() => parseColors(s.code), [s.code]);
  const values = useMemo(() => ({
    ...Object.fromEntries(sliders.map((d) => [d.name, clamp(s.values[d.name] ?? d.def, Math.min(d.min, d.max), Math.max(d.min, d.max))])),
    ...Object.fromEntries(toggles.map((d) => [d.name, (s.values[d.name] ?? d.def) ? 1 : 0])),
  }), [sliders, toggles, s.values]);
  const colors = useMemo(() => Object.fromEntries(colorDefs.map((d) => [d.name, s.colors[d.name] ?? d.def])), [colorDefs, s.colors]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    try {
      const e = createEngine(host);
      eng.current = e;
      return () => { e.destroy(); eng.current = null; audioBus.releaseMic(); };
    } catch (x) {
      setFatal((x as Error).message);
    }
  }, []);
  // compile as you type, after a short pause
  useEffect(() => {
    const t = setTimeout(() => { const r = eng.current?.compile(s.code); setErrors(r ?? []); }, 250);
    return () => clearTimeout(t);
  }, [s.code]);
  useEffect(() => { eng.current?.setUniforms(values); }, [values]);
  useEffect(() => { eng.current?.setColors(colors); }, [colors]);
  useEffect(() => { eng.current?.setClock(s.speed, s.loop); }, [s.speed, s.loop]);
  useEffect(() => { eng.current?.setPalette(s.pal); }, [s.pal]);
  useEffect(() => { eng.current?.setColourFx(s.fx); }, [s.fx]);
  useEffect(() => { eng.current?.setPlaying(playing); }, [playing]);
  useEffect(() => { eng.current?.setScale(scale); save('fragment:scale', scale); }, [scale]);
  useEffect(() => save('fragment:editor', editorOpen), [editorOpen]);
  useEffect(() => save('fragment:mine', mine), [mine]);
  useEffect(() => {
    const t = setTimeout(() => save(`${TOOL_ID}:session`, s), 500);
    return () => clearTimeout(t);
  }, [s]);
  useEffect(() => {
    const t = setInterval(() => setFps(eng.current?.fps() ?? 0), 500);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (!rec) return;
    const t = setInterval(() => setRecMs(performance.now() - rec.started), 250);
    return () => clearInterval(t);
  }, [rec]);

  const runNow = () => { const r = eng.current?.compile(sRef.current.code); setErrors(r ?? []); };
  const setCode = useCallback((code: string) => setS((cur) => ({ ...cur, code, sketch: cur.sketch.startsWith('mine:') ? cur.sketch : 'custom' })), []);
  const open = (id: string) => {
    const k = SKETCHES.find((x) => x.id === id);
    if (k) { setS((cur) => ({ ...cur, sketch: k.id, name: k.name, code: k.code, values: {}, colors: {} })); eng.current?.restart(); return; }
    const m = mine.find((x) => `mine:${x.id}` === id);
    if (m) { setS((cur) => ({ ...cur, sketch: id, name: m.name, code: m.code, values: m.values, colors: m.colors ?? {} })); eng.current?.restart(); }
  };
  const newSketch = () => { setS((cur) => ({ ...cur, sketch: 'custom', name: 'Untitled', code: BLANK, values: {}, colors: {} })); setEditorOpen(true); eng.current?.restart(); };
  const keep = () => {
    const cur = sRef.current;
    const existing = cur.sketch.startsWith('mine:') ? cur.sketch.slice(5) : null;
    const name = existing ? cur.name : window.prompt('Name this shader', cur.sketch === 'custom' ? 'My shader' : `${cur.name} (mine)`)?.trim();
    if (!name) return;
    const id = existing ?? Math.random().toString(36).slice(2, 9);
    const item: Saved = { id, name, code: cur.code, values: cur.values, colors: cur.colors };
    setMine((list) => [item, ...list.filter((x) => x.id !== id)].slice(0, 60));
    setS((c) => ({ ...c, sketch: `mine:${id}`, name }));
    toast(existing ? 'Shader updated' : 'Saved to My shaders', 'success');
  };
  const remove = (id: string) => setMine((list) => list.filter((x) => x.id !== id));
  const openFile = async () => {
    const f = await pickFile('.frag,.glsl,.fs,.txt,text/plain');
    if (!f) return;
    const code = await f.text();
    setS((cur) => ({ ...cur, sketch: 'custom', name: f.name.replace(/\.[^.]+$/, ''), code, values: {}, colors: {} }));
    setEditorOpen(true);
  };
  const toggleMic = async () => {
    if (mic) { audioBus.releaseMic(); setMic(false); return; }
    const st = await audioBus.requestMic();
    setMic(st === 'mic');
    if (st !== 'mic') toast('Microphone not available', 'error');
  };
  const shareLink = () => void copyShareLink(TOOL_ID, { ...sRef.current, values }, 'shader');
  const saveToGallery = () => {
    const cur = sRef.current;
    const c = eng.current?.renderAt(720, Math.round(720 * ((eng.current.canvas().height || 1) / (eng.current.canvas().width || 1))));
    addToGallery({ tool: TOOL_ID, name: `${cur.name} · ${getPalette(cur.pal).name}`, s: encodeState({ ...cur, values }), thumb: thumbnailOf(c) });
    toast('Saved to the gallery on the home screen', 'success');
  };
  const stopRec = async () => {
    const r = rec;
    setRec(null);
    if (!r) return;
    const blob = await r.stop();
    if (blob && (await saveFile(blob, stampName(`fragment_${sRef.current.name}`, r.ext)))) toast('Video saved', 'success');
  };
  const startRec = () => {
    const c = eng.current?.canvas();
    if (!c) return;
    const r = recordCanvas(c, 60, audioBus.recordStream());
    if (!r) { toast('Video recording is not supported here', 'error'); return; }
    setPlaying(true);
    setRecMs(0);
    setRec(r);
  };
  const exportNow = async (kind: ExportKind) => {
    setExportOpen(false);
    if (kind === 'video') { startRec(); return; }
    if (downloadsLikelyBlocked()) toast('Downloads may be blocked in this embedded preview. Open Resonance in its own tab to save files.', 'error', 5000);
    const cur = sRef.current;
    if (kind === 'glsl') {
      if (await saveFile(new Blob([cur.code], { type: 'text/plain' }), stampName(`fragment_${cur.name}`, 'frag'))) toast('Shader source saved', 'success');
      return;
    }
    const e = eng.current;
    if (!e) return;
    const w = Number(pngW);
    const view = e.canvas();
    const c = e.renderAt(w, Math.round((w * view.height) / Math.max(1, view.width)));
    const blob = await canvasToPng(c);
    if (blob && (await saveFile(blob, stampName(`fragment_${cur.name}`, 'png')))) toast(`PNG saved at ${c.width}×${c.height}`, 'success');
  };

  const live = useRef({ saveToGallery, keep, startRec, stopRec, rec });
  live.current = { saveToGallery, keep, startRec, stopRec, rec };
  useHotkeys({
    e: () => setEditorOpen((o) => !o),
    space: () => setPlaying((p) => !p),
    'mod+s': keep,
    'mod+enter': runNow,
    h: saveToGallery,
    s: () => void exportNow('png'),
    x: () => setExportOpen(true),
    v: () => (rec ? void stopRec() : startRec()),
  }, !exportOpen);

  const commands = useMemo<Command[]>(() => [
    { id: 'fr:editor', group: 'Fragment', label: 'Show or hide the code', keywords: 'editor glsl', kbd: 'E', run: () => setEditorOpen((o) => !o) },
    { id: 'fr:new', group: 'Fragment', label: 'New shader', keywords: 'blank', run: newSketch },
    { id: 'fr:open', group: 'Fragment', label: 'Open a .frag or .glsl file', run: () => void openFile() },
    { id: 'fr:keep', group: 'Fragment', label: 'Save to My shaders', kbd: `${modLabel} S`, run: () => live.current.keep() },
    { id: 'fr:fav', group: 'Fragment', label: 'Save to gallery', kbd: 'H', run: () => live.current.saveToGallery() },
    { id: 'fr:share', group: 'Fragment', label: 'Copy share link (includes the code)', run: shareLink },
    { id: 'fr:rec', group: 'Export', label: 'Start or stop recording', keywords: 'video webm', kbd: 'V', run: () => (live.current.rec ? void live.current.stopRec() : live.current.startRec()) },
    ...SKETCHES.map((k) => ({ id: `fr:k:${k.id}`, group: 'Sketches', label: `Sketch: ${k.name}`, keywords: k.blurb, run: () => open(k.id) })),
    ...PALETTES.map((p) => ({ id: `fr:pal:${p.id}`, group: 'Palette', label: `Palette: ${p.name}`, run: () => setS((cur) => ({ ...cur, pal: p.id })) })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [mine]);
  useToolCommands(commands);

  const toolbar = (
    <>
      <Button variant="primary" icon={playing ? <IconPause /> : <IconPlay />} tip="Play or pause (Space)" onClick={() => setPlaying((p) => !p)}>{playing ? 'Pause' : 'Play'}</Button>
      <Button iconOnly icon={<IconReset />} tip="Restart time" onClick={() => eng.current?.restart()} />
      <span className="divider-v" />
      <Button icon={<IconCode />} active={editorOpen} tip={editorOpen ? 'Hide the code (E)' : 'Show the code (E)'} onClick={() => setEditorOpen((o) => !o)}>Code</Button>
      <Button variant="text" tip={`Save to My shaders (${modLabel} S)`} onClick={keep} className="hide-sm">Keep</Button>
      <span className="gap" />
      {errors.length ? <span className="fr-badge bad">{errors.length} error{errors.length > 1 ? 's' : ''}</span> : <span className="fr-badge">Compiled</span>}
      {rec ? (
        <Button variant="danger" onClick={() => void stopRec()} tip="Stop recording (V)"><span className="tshell-rec">{clock(recMs)}</span> Stop</Button>
      ) : (
        <Button variant="text" icon={<IconFilm />} tip="Record video (V)" onClick={startRec} className="hide-sm" disabled={!canRecord()}>Record</Button>
      )}
    </>
  );

  return (
    <ToolShell
      toolId={TOOL_ID}
      className="fragment"
      bleed
      hostRef={hostRef}
      hotkeys={!exportOpen}
      onGallery={saveToGallery}
      onShare={shareLink}
      onExport={() => setExportOpen(true)}
      toolbar={toolbar}
      stageExtra={
        <>
          {editorOpen ? <Editor code={s.code} onChange={setCode} errors={errors} onRun={runNow} onHide={() => setEditorOpen(false)} /> : null}
          {fatal ? <div className="tshell-hint" style={{ top: '40%' }}>Fragment needs WebGL2. {fatal}</div> : null}
        </>
      }
      left={{
        label: 'Sketches',
        content: (
          <div className="tshell-list" style={{ paddingTop: 8 }}>
            <ShellGroup title="Starters">
              {SKETCHES.map((k) => <ShellItem key={k.id} on={s.sketch === k.id} name={k.name} blurb={k.blurb} onClick={() => open(k.id)} />)}
            </ShellGroup>
            <ShellGroup title="My shaders">
              {mine.length ? mine.map((m) => (
                <div key={m.id} className="fr-mine">
                  <ShellItem on={s.sketch === `mine:${m.id}`} name={m.name} onClick={() => open(`mine:${m.id}`)} />
                  <Button size="sm" variant="text" iconOnly icon={<IconTrash />} tip="Delete" onClick={() => remove(m.id)} />
                </div>
              )) : <p className="t-tertiary t-sm" style={{ padding: '0 12px', margin: 0 }}>Edit any shader and press Keep to save your own here. They stay on this device.</p>}
            </ShellGroup>
            <div style={{ display: 'flex', gap: 8, padding: '4px 8px' }}>
              <Button size="sm" onClick={newSketch}>New</Button>
              <Button size="sm" icon={<IconUpload />} onClick={() => void openFile()}>Open file</Button>
            </div>
          </div>
        ),
        foot: <><span className="kbd">E</span> code · <span className="kbd">{modLabel}</span><span className="kbd">Enter</span> run · <span className="kbd">Space</span> pause</>,
      }}
      right={{
        label: 'Inspector',
        title: s.name,
        sub: s.sketch.startsWith('mine:') ? 'My shader' : s.sketch === 'custom' ? 'Edited, not kept yet' : 'Starter sketch',
        content: (
          <>
            <Panel title="Controls" icon={<IconSliders />} extra={sliders.length + toggles.length + colorDefs.length ? <Button size="sm" variant="text" onClick={() => setS((cur) => ({ ...cur, values: {}, colors: {} }))} tip="Back to the defaults in the code">Reset</Button> : undefined}>
              {sliders.map((d) => (
                <Slider key={d.name} label={d.label} value={values[d.name]} min={Math.min(d.min, d.max)} max={Math.max(d.min, d.max)} step={Math.abs(d.max - d.min) / 400} onChange={(v) => setS((cur) => ({ ...cur, values: { ...cur.values, [d.name]: v } }))} />
              ))}
              {toggles.map((d) => (
                <Switch key={d.name} label={d.label} checked={values[d.name] === 1} onChange={(on) => setS((cur) => ({ ...cur, values: { ...cur.values, [d.name]: on ? 1 : 0 } }))} />
              ))}
              {colorDefs.map((d) => (
                <label key={d.name} className="field fr-color">
                  <span className="field-label">{d.label}</span>
                  <span className="fr-color-val t-mono">{colors[d.name]}</span>
                  <input type="color" value={colors[d.name]} onChange={(e) => { const c = e.target.value; setS((cur) => ({ ...cur, colors: { ...cur.colors, [d.name]: c } })); }} aria-label={d.label} />
                </label>
              ))}
              <p className="field-hint" style={{ marginTop: sliders.length + toggles.length + colorDefs.length ? 4 : 0 }}>
                A comment after a uniform makes a control:<br />
                <code className="t-mono">uniform float uSize; // 0, 10, 2</code><br />
                <code className="t-mono">uniform float uGrid; // toggle, 1</code><br />
                <code className="t-mono">uniform vec3 uTint; // color #ff6a00</code>
              </p>
            </Panel>
            <Panel title="Time" icon={<IconPlay />}>
              <Slider label="Speed" value={s.speed} min={0} max={4} step={0.01} onChange={(v) => setS((cur) => ({ ...cur, speed: v }))} format={(v) => `${v.toFixed(2)}×`} hint="How fast uTime runs." />
              <Slider label="Loop every" value={s.loop} min={0} max={30} step={0.5} onChange={(v) => setS((cur) => ({ ...cur, loop: v }))} format={(v) => (v ? `${v} s` : 'Off')} hint="Wraps uTime, handy for recording a loop. Shaders loop seamlessly when their motion repeats in that time." />
            </Panel>
            <Panel title="Inputs" icon={<IconMic />}>
              <Switch label="Microphone into uAudio" checked={mic} onChange={() => void toggleMic()} hint="uAudio is (bass, mid, treble, level), each 0 to 1." />
              <p className="field-hint">Drag on the stage to set uMouse (iMouse in Shadertoy code).</p>
            </Panel>
            <Panel title="Colour" icon={<IconPalette />}>
              <PaletteSwatches value={s.pal} onChange={(pal) => setS((cur) => ({ ...cur, pal }))} />
              <ColourFxControls value={s.fx} pal={s.pal} onChange={(fx) => setS((cur) => ({ ...cur, fx }))} />
              <p className="field-hint" style={{ marginTop: 0 }}>The palette reaches the shader as uBg, uInk and uAccent. <code className="t-mono">fxInk(t)</code> follows Ramp or Spectrum; <code className="t-mono">fxRamp(t)</code> always walks the ramp.</p>
            </Panel>
            <Panel title="Render" icon={<IconImage />}>
              <div className="field">
                <div className="field-head"><span className="field-label">Resolution</span></div>
                <Segmented value={String(scale)} onChange={(v) => setScale(Number(v))} label="Resolution" options={[{ value: '0.5', label: 'Half' }, { value: '0.75', label: '¾' }, { value: '1', label: 'Full' }]} />
                <span className="field-hint">Lower it for heavy shaders; exports always render at full size.</span>
              </div>
            </Panel>
          </>
        ),
      }}
      status={{ name: s.name, blurb: errors.length ? `Showing the last version that compiled · ${errors[0].message}` : 'Live', meta: `${fps} fps` }}
    >
      <ExportDialog<ExportKind>
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        onExport={(k) => void exportNow(k)}
        formats={[
          { kind: 'png', label: 'PNG still', desc: 'This moment, rendered at any size up to your GPU limit.', icon: <IconImage /> },
          { kind: 'video', label: 'Video', desc: 'Record the live shader as WebM.', icon: <IconFilm />, disabled: !canRecord() },
          { kind: 'glsl', label: 'Shader source', desc: 'The code as a .frag file.', icon: <IconCode /> },
        ]}
        options={(k) => k === 'png' ? (
          <div className="field">
            <div className="field-head"><span className="field-label">Width</span></div>
            <Segmented value={pngW} onChange={setPngW} label="Width" options={['1920', '3840', '7680'].map((v) => ({ value: v, label: v }))} />
            <span className="field-hint">Shaders draw at any resolution, so large prints stay sharp.</span>
          </div>
        ) : <p className="field-hint">{k === 'video' ? 'Recording starts now; stop it from the toolbar or with V.' : 'Plain GLSL. The prelude (uniforms and outColor) is added by Fragment.'}</p>}
      />
    </ToolShell>
  );
}
