// ---------------------------------------------------------------------------
// ENCORE (working name): live audio visuals to perform with.
// Scenes on the left; the stage reacts to the microphone, a playing file, or
// a built-in demo signal. Every control can be taken over by a MIDI knob
// (MIDI learn), pads switch scenes, and Perform turns the stage full screen.
// ---------------------------------------------------------------------------
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createEngine, type EncoreEngine } from './engine';
import { ColourFxControls } from '../../suite/ColourFx';
import { DEFAULTS, LOOKS, LOOK_KEYS, LOOK_KINDS, type LookKind, MOD_SOURCES, PARAMS, type Mod, type ModSrc, type Params, PARAM_GROUPS, SCENES, sanitize, type ParamKey, type SceneId, type Settings } from './state';
import { ShellGroup, ShellItem, ToolShell } from '../../suite/ToolShell';
import { ExportDialog, PaletteSwatches, clock } from '../../suite/ToolWidgets';
import { useToolCommands } from '../../suite/commands';
import type { Command } from '../../ui/CommandPalette';
import { Button, Panel, Segmented, Slider, Switch } from '../../ui/components';
import { IconExpand, IconFilm, IconImage, IconKeyboard, IconPalette, IconSliders, IconUpload } from '../../ui/icons';
import { PALETTES, getPalette } from '../../shared/palettes';
import { useRoute } from '../../shared/router';
import { toast } from '../../shared/toast';
import { useHotkeys } from '../../shared/hotkeys';
import { load, save } from '../../shared/storage';
import { pickFile, saveFile, stampName, downloadsLikelyBlocked } from '../../shared/files';
import { addToGallery, thumbnailOf } from '../../shared/gallery';
import { copyShareLink, initialState } from '../../shared/share';
import { encodeState } from '../../shared/codec';
import { audioBus } from '../../shared/audio';
import { midiBus, matches, midiLabel, type MidiMap, type MidiStatus } from '../../shared/midi';
import { canRecord, canvasToPng, recordCanvas, type Recording } from '../../shared/recorder';
import './encore.css';

/** number keys 1–9 then 0 pick the first ten scenes */
const sceneKey = (i: number) => (i < 9 ? String(i + 1) : i === 9 ? '0' : undefined);

const TOOL_ID = 'encore';
type Source = 'demo' | 'mic' | 'file';
type ExportKind = 'png' | 'video';
type Maps = Partial<Record<ParamKey, MidiMap>>;
/** pads from this note up switch scenes (C1 = 36, the usual first drum pad) */
const PAD_BASE = 36;

export default function EncoreApp() {
  const route = useRoute();
  const [s, setS] = useState<Settings>(() => initialState(TOOL_ID, route.query, sanitize));
  const [source, setSource] = useState<Source>('demo');
  const [fileName, setFileName] = useState('');
  const [midi, setMidi] = useState<MidiStatus>(midiBus.status);
  const [maps, setMaps] = useState<Maps>(() => load<Maps>('encore:midi', {}));
  const [learning, setLearning] = useState<ParamKey | null>(null);
  const [pads, setPads] = useState(() => load('encore:pads', true));
  const [exportOpen, setExportOpen] = useState(false);
  const [rec, setRec] = useState<Recording | null>(null);
  const [recMs, setRecMs] = useState(0);
  const [meter, setMeter] = useState<number[]>(() => new Array(16).fill(0));
  const [bandsNow, setBandsNow] = useState<number[]>(() => new Array(6).fill(0));
  const [liveP, setLiveP] = useState<Params | null>(null);
  const [fps, setFps] = useState(0);
  const [lookKind, setLookKind] = useState<LookKind | 'All'>(() => load<LookKind | 'All'>('encore:lookKind', 'All'));
  const [lookId, setLookId] = useState('');
  const applyLook = useCallback((id: string) => {
    const l = LOOKS.find((x) => x.id === id);
    if (!l) return;
    setLookId(id);
    setS((cur) => ({ ...cur, p: { ...cur.p, ...Object.fromEntries(LOOK_KEYS.map((k) => [k, DEFAULTS.p[k]])), ...l.p }, fx: { ...DEFAULTS.fx, ...l.fx }, mods: l.mods ?? {} }));
  }, []);
  const shownLooks = lookKind === 'All' ? LOOKS : LOOKS.filter((l) => l.kind === lookKind);
  const randomLook = () => {
    const pool = shownLooks.filter((l) => l.id !== lookId);
    if (pool.length) applyLook(pool[Math.floor(Math.random() * pool.length)].id);
  };
  const [lastMidi, setLastMidi] = useState('');

  const hostRef = useRef<HTMLDivElement>(null);
  const eng = useRef<EncoreEngine | null>(null);
  const sRef = useRef(s);
  sRef.current = s;
  const setMod = (k: ParamKey, m: Mod | null) => setS((cur) => { const mods = { ...cur.mods }; if (m) mods[k] = m; else delete mods[k]; return { ...cur, mods }; });
  const setP = useCallback((key: ParamKey, v: number) => setS((cur) => ({ ...cur, p: { ...cur.p, [key]: v } })), []);
  const setScene = useCallback((scene: SceneId) => setS((cur) => ({ ...cur, scene })), []);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const e = createEngine(host);
    eng.current = e;
    e.set(sRef.current);
    return () => { e.destroy(); eng.current = null; audioBus.releaseMic(); };
  }, []);
  useEffect(() => { eng.current?.set(s); }, [s]);
  useEffect(() => {
    const t = setTimeout(() => save(`${TOOL_ID}:session`, s), 400);
    return () => clearTimeout(t);
  }, [s]);
  useEffect(() => save('encore:midi', maps), [maps]);
  useEffect(() => save('encore:pads', pads), [pads]);
  // the level meter and fps, at a calm UI rate
  useEffect(() => {
    const t = setInterval(() => {
      const f = eng.current?.features();
      if (!f) return;
      setMeter(Array.from({ length: 16 }, (_, i) => f.spec[Math.floor(i * 7)]));
      setBandsNow([f.bass, f.mid, f.treble, f.pulse, f.snare, f.hat]);
      if (Object.keys(sRef.current.mods).length) setLiveP(eng.current?.live() ? { ...eng.current.live()! } : null);
      setFps(eng.current?.fps() ?? 0);
    }, 80);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (!rec) return;
    const t = setInterval(() => setRecMs(performance.now() - rec.started), 250);
    return () => clearInterval(t);
  }, [rec]);

  // ---- MIDI ----
  const mapsRef = useRef(maps);
  mapsRef.current = maps;
  const learnRef = useRef(learning);
  learnRef.current = learning;
  const padsRef = useRef(pads);
  padsRef.current = pads;
  useEffect(() => midiBus.onStatus(() => setMidi(midiBus.status)), []);
  useEffect(() => midiBus.listen((m) => {
    setLastMidi(m.kind === 'cc' ? `CC ${m.num} · ${Math.round(m.value * 127)}` : m.kind === 'pitch' ? 'Pitch bend' : `Note ${m.num}`);
    const learn = learnRef.current;
    if (learn && (m.kind === 'cc' || m.kind === 'noteon')) {
      setMaps((cur) => ({ ...cur, [learn]: { kind: m.kind === 'cc' ? 'cc' : 'note', channel: m.channel, num: m.num } }));
      setLearning(null);
      toast(`${PARAMS.find((d) => d.key === learn)!.label} now follows ${m.kind === 'cc' ? `CC ${m.num}` : `note ${m.num}`}`, 'success');
      return;
    }
    let used = false;
    for (const d of PARAMS) {
      const map = mapsRef.current[d.key];
      if (map && matches(map, m)) {
        used = true;
        let v = d.min + m.value * (d.max - d.min);
        if (d.step >= 1) v = Math.round(v);
        setP(d.key, v);
      }
    }
    if (!used && m.kind === 'noteon') {
      const i = m.num - PAD_BASE;
      if (padsRef.current && i >= 0 && i < SCENES.length) setScene(SCENES[i].id);
      else eng.current?.flash();
    }
  }), [setP, setScene]);
  const connectMidi = async () => {
    const st = await midiBus.request();
    if (st === 'unsupported') toast('This browser has no Web MIDI. Chrome, Edge and the Windows app do.', 'error', 5000);
    else if (st === 'denied') toast('MIDI access was not allowed', 'error');
    else if (st === 'on') toast(midiBus.devices.length ? `MIDI: ${midiBus.devices.join(', ')}` : 'MIDI is on. Plug in a controller.', 'success');
  };

  // ---- audio source ----
  const useSource = async (src: Source) => {
    if (src === 'demo') { audioBus.releaseMic(); setSource('demo'); setFileName(''); return; }
    if (src === 'mic') {
      const st = await audioBus.requestMic();
      if (st === 'mic') { setSource('mic'); setFileName(''); }
      else { toast('Microphone not available, staying on the demo signal', 'error'); setSource('demo'); }
      return;
    }
    const file = await pickFile('audio/*');
    if (!file) return;
    const el = await audioBus.playFile(file);
    if (el) { setSource('file'); setFileName(file.name); }
    else toast('That file could not be played', 'error');
  };
  const onDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    const file = Array.from(e.dataTransfer.files).find((f) => f.type.startsWith('audio/'));
    if (!file) return;
    if (await audioBus.playFile(file)) { setSource('file'); setFileName(file.name); }
  };

  // ---- actions ----
  const cycle = (dir: 1 | -1) => {
    const i = SCENES.findIndex((x) => x.id === sRef.current.scene);
    setScene(SCENES[(i + dir + SCENES.length) % SCENES.length].id);
  };
  const perform = () => {
    const el = hostRef.current?.parentElement as (HTMLElement & { webkitRequestFullscreen?: () => void }) | undefined;
    if (!el) return;
    if (el.requestFullscreen) void el.requestFullscreen().catch(() => toast('Full screen was refused', 'error'));
    else el.webkitRequestFullscreen?.();
  };
  const scene = SCENES.find((x) => x.id === s.scene)!;
  const shareLink = () => void copyShareLink(TOOL_ID, sRef.current, 'look');
  const saveToGallery = () => {
    const cur = sRef.current;
    addToGallery({ tool: TOOL_ID, name: `${SCENES.find((x) => x.id === cur.scene)!.name} · ${getPalette(cur.pal).name}`, s: encodeState(cur), thumb: thumbnailOf(eng.current?.canvas()) });
    toast('Saved to the gallery on the home screen', 'success');
  };
  const stopRec = async () => {
    const r = rec;
    setRec(null);
    if (!r) return;
    const blob = await r.stop();
    if (blob && (await saveFile(blob, stampName(`encore_${sRef.current.scene}`, r.ext)))) toast('Video saved', 'success');
  };
  const startRec = () => {
    const c = eng.current?.canvas();
    if (!c) return;
    // the sound goes into the video too, when there is a live source
    const r = recordCanvas(c, 60, audioBus.recordStream());
    if (!r) { toast('Video recording is not supported here', 'error'); return; }
    setRecMs(0);
    setRec(r);
  };
  const exportNow = async (kind: ExportKind) => {
    setExportOpen(false);
    if (kind === 'video') { startRec(); return; }
    if (downloadsLikelyBlocked()) toast('Downloads may be blocked in this embedded preview. Open Resonance in its own tab to save files.', 'error', 5000);
    const c = eng.current?.canvas();
    const blob = c ? await canvasToPng(c) : null;
    if (blob && (await saveFile(blob, stampName(`encore_${sRef.current.scene}`, 'png')))) toast('Frame saved', 'success');
  };

  const live = useRef({ saveToGallery, cycle, startRec, stopRec, rec, perform, randomLook });
  live.current = { saveToGallery, cycle, startRec, stopRec, rec, perform, randomLook };
  useHotkeys({
    ...Object.fromEntries(SCENES.slice(0, 10).map((x, i) => [sceneKey(i)!, () => setScene(x.id)])),
    '[': () => cycle(-1),
    ']': () => cycle(1),
    f: () => eng.current?.flash(),
    space: () => eng.current?.flash(),
    p: perform,
    h: saveToGallery,
    s: () => void exportNow('png'),
    x: () => setExportOpen(true),
    v: () => (rec ? void stopRec() : startRec()),
    l: () => live.current.randomLook(),
    escape: () => setLearning(null),
  }, !exportOpen);

  const commands = useMemo<Command[]>(() => [
    { id: 'en:perform', group: 'Encore', label: 'Perform full screen', keywords: 'fullscreen live show', kbd: 'P', run: () => live.current.perform() },
    { id: 'en:flash', group: 'Encore', label: 'Flash', keywords: 'strobe hit', kbd: 'F', run: () => eng.current?.flash() },
    { id: 'en:mic', group: 'Encore', label: 'Listen to the microphone', keywords: 'audio input', run: () => void useSource('mic') },
    { id: 'en:file', group: 'Encore', label: 'Play an audio file', keywords: 'mp3 wav music', run: () => void useSource('file') },
    { id: 'en:demo', group: 'Encore', label: 'Use the demo signal', run: () => void useSource('demo') },
    { id: 'en:midi', group: 'Encore', label: 'Connect MIDI', keywords: 'controller knobs learn', run: () => void connectMidi() },
    { id: 'en:fav', group: 'Encore', label: 'Save to gallery', kbd: 'H', run: () => live.current.saveToGallery() },
    { id: 'en:rec', group: 'Export', label: 'Start or stop recording', keywords: 'video webm', kbd: 'V', run: () => (live.current.rec ? void live.current.stopRec() : live.current.startRec()) },
    ...SCENES.map((x, i) => ({ id: `en:s:${x.id}`, group: 'Scenes', label: `Scene: ${x.name}`, keywords: x.blurb, kbd: sceneKey(i), run: () => setScene(x.id) })),
    { id: 'en:look:random', group: 'Encore', label: 'Random feedback look', keywords: 'surprise shuffle', kbd: 'L', run: () => live.current.randomLook() },
    ...LOOKS.map((l) => ({ id: `en:look:${l.id}`, group: 'Looks', label: `Look: ${l.name}`, keywords: `${l.kind} ${l.blurb}`, run: () => applyLook(l.id) })),
    ...PALETTES.map((p) => ({ id: `en:pal:${p.id}`, group: 'Palette', label: `Palette: ${p.name}`, run: () => setS((cur) => ({ ...cur, pal: p.id })) })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [setScene, applyLook]);
  useToolCommands(commands);

  const toolbar = (
    <>
      <Segmented<Source>
        value={source}
        onChange={(v) => void useSource(v)}
        label="Sound source"
        options={[{ value: 'demo', label: 'Demo' }, { value: 'mic', label: 'Mic' }, { value: 'file', label: 'File' }]}
      />
      {source === 'file' ? <Button variant="text" icon={<IconUpload />} tip="Play another file" onClick={() => void useSource('file')} className="hide-sm">{fileName.length > 22 ? `${fileName.slice(0, 20)}…` : fileName}</Button> : null}
      <span className="divider-v" />
      <Button variant="primary" icon={<IconExpand />} tip="Perform full screen (P)" onClick={perform}>Perform</Button>
      <Button tip="Flash (F or any unmapped pad)" onClick={() => eng.current?.flash()}>Flash</Button>
      <span className="gap" />
      {rec ? (
        <Button variant="danger" onClick={() => void stopRec()} tip="Stop recording (V)"><span className="tshell-rec">{clock(recMs)}</span> Stop</Button>
      ) : (
        <Button variant="text" icon={<IconFilm />} tip="Record video with sound (V)" onClick={startRec} className="hide-sm" disabled={!canRecord()}>Record</Button>
      )}
    </>
  );

  const midiPanel = (
    <Panel title="MIDI" icon={<IconKeyboard />} defaultOpen={midi === 'on'} extra={midi === 'on' ? <span className="t-tertiary t-sm">{midiBus.devices.length} in</span> : undefined}>
      {midi !== 'on' ? (
        <>
          <Button block onClick={() => void connectMidi()} disabled={midi === 'requesting'}>Connect MIDI controller</Button>
          <p className="field-hint">{midiBus.available() ? 'Map any knob or pad to a control with Learn.' : 'Web MIDI needs Chrome, Edge or the Windows app.'}</p>
        </>
      ) : (
        <>
          <p className="field-hint t-mono" style={{ marginTop: 0 }}>{midiBus.devices.join(', ') || 'No device yet'}{lastMidi ? ` · last: ${lastMidi}` : ''}</p>
          <div className="en-maps">
            {PARAMS.map((d) => (
              <div key={d.key} className="en-map">
                <span>{d.key === 'shape' ? scene.shape : d.label}</span>
                <span className="t-mono t-sm t-tertiary">{maps[d.key] ? midiLabel(maps[d.key]!) : '—'}</span>
                <Button size="sm" variant={learning === d.key ? 'primary' : 'text'} onClick={() => setLearning(learning === d.key ? null : d.key)}>{learning === d.key ? 'Move a knob' : 'Learn'}</Button>
              </div>
            ))}
          </div>
          <Switch label="Pads switch scenes" checked={pads} onChange={setPads} hint={`Notes ${PAD_BASE}–${PAD_BASE + SCENES.length - 1} pick scenes 1–${SCENES.length}; other notes flash.`} />
          {Object.keys(maps).length ? <Button size="sm" variant="text" onClick={() => setMaps({})}>Clear all mappings</Button> : null}
        </>
      )}
    </Panel>
  );

  return (
    <ToolShell
      toolId={TOOL_ID}
      className="encore"
      bleed
      hostRef={hostRef}
      hotkeys={!exportOpen}
      onGallery={saveToGallery}
      onShare={shareLink}
      onExport={() => setExportOpen(true)}
      toolbar={toolbar}
      stageExtra={
        <>
          <div className="en-drop" onDragOver={(e) => e.preventDefault()} onDrop={(e) => void onDrop(e)} />
          {learning ? <div className="tshell-hint">Move a knob or hit a pad to map {PARAMS.find((d) => d.key === learning)!.label.toLowerCase()}. Esc cancels.</div> : null}
        </>
      }
      left={{
        label: 'Scenes',
        content: (
          <div className="tshell-list" style={{ paddingTop: 8 }}>
            <ShellGroup title="Scenes">
              {SCENES.map((x, i) => <ShellItem key={x.id} on={s.scene === x.id} code={sceneKey(i)} name={x.name} blurb={x.blurb} onClick={() => setScene(x.id)} />)}
            </ShellGroup>
            <ShellGroup title={`Feedback looks · ${LOOKS.length}`}>
              <div className="en-chips" role="radiogroup" aria-label="Kind of look">
                {(['All', ...LOOK_KINDS] as const).map((k) => (
                  <button key={k} type="button" role="radio" aria-checked={lookKind === k} className={lookKind === k ? 'on' : undefined} onClick={() => { setLookKind(k); save('encore:lookKind', k); }}>{k}</button>
                ))}
                <button type="button" className="en-chip-dice" title="Random look (L)" onClick={randomLook}>Surprise me</button>
              </div>
              {shownLooks.map((l) => <ShellItem key={l.id} on={lookId === l.id} name={l.name} blurb={l.blurb} onClick={() => applyLook(l.id)} />)}
            </ShellGroup>
            <ShellGroup title="Sound">
              <div className="tshell-meter" aria-hidden="true" style={{ padding: '0 8px' }}>
                {meter.map((v, i) => <i key={i} className={v > 0.75 ? 'hot' : undefined} style={{ height: `${Math.max(4, v * 100)}%` }} />)}
              </div>
              <div className="en-bands" aria-hidden="true">
                {['Bass', 'Mid', 'High'].map((n, i) => (
                  <div key={n} className="en-band">
                    <span>{n}</span>
                    <i><b style={{ width: `${Math.round(Math.min(1, bandsNow[i]) * 100)}%` }} /></i>
                    <em className={bandsNow[i + 3] > 0.5 ? 'on' : undefined} title={['Kick', 'Snare', 'Hat'][i]} />
                  </div>
                ))}
              </div>
              <p className="t-tertiary t-sm" style={{ padding: '0 8px', margin: 0 }}>
                {source === 'mic' ? 'Listening to the microphone.' : source === 'file' ? `Playing ${fileName}. Drop another file on the stage to switch.` : 'Demo signal: a 120 bpm pattern, no sound. Pick Mic or File, or drop an audio file on the stage.'}
              </p>
            </ShellGroup>
          </div>
        ),
        foot: <><span className="kbd">1</span>–<span className="kbd">0</span> scenes · <span className="kbd">L</span> look · <span className="kbd">F</span> flash · <span className="kbd">P</span> perform</>,
      }}
      right={{
        label: 'Controls',
        title: scene.name,
        sub: scene.blurb,
        content: (
          <>
            {PARAM_GROUPS.map((grp, gi) => (
              <Panel key={grp} title={grp} icon={<IconSliders />} extra={gi === 0 ? <Button size="sm" variant="text" onClick={() => setS((cur) => ({ ...cur, p: DEFAULTS.p }))} tip="Every control back to its default">Reset all</Button> : grp === 'Feedback' && Object.keys(s.mods).length ? <Button size="sm" variant="text" onClick={() => setS((cur) => ({ ...cur, mods: {} }))} tip="Stop every control following the sound">Clear routing</Button> : undefined}>
                {PARAMS.filter((d) => d.group === grp).map((d) => {
                  const m = s.mods[d.key];
                  const lv = m && liveP ? (liveP[d.key] - d.min) / (d.max - d.min) : 0;
                  return (
                    <div key={d.key} className={`en-param${m ? ' modded' : ''}`}>
                      <Slider
                        label={`${d.key === 'shape' ? scene.shape : d.label}${maps[d.key] ? ' ·' : ''}`}
                        value={s.p[d.key]}
                        min={d.min}
                        max={d.max}
                        step={d.step}
                        onChange={(v) => setP(d.key, v)}
                        hint={m ? undefined : maps[d.key] ? `Follows ${midiLabel(maps[d.key]!)}` : d.hint}
                      />
                      <button type="button" className={`en-mod-btn${m ? ' on' : ''}`} aria-pressed={!!m} title={m ? 'Stop following the sound' : 'Make this follow a band or a hit'} onClick={() => setMod(d.key, m ? null : { src: grp === 'Post' ? 'kick' : 'bass', amt: 0.3 })}>
                        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M1 8c1.5-4 3-4 4.5 0s3 4 4.5 0 3-4 4.5 0" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>
                      </button>
                      {m ? (
                        <div className="en-mod">
                          <select className="select" value={m.src} aria-label="Follows" onChange={(e) => setMod(d.key, { ...m, src: e.target.value as ModSrc })}>
                            {MOD_SOURCES.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                          </select>
                          <input type="range" min={-1} max={1} step={0.01} value={m.amt} aria-label="Amount" onChange={(e) => setMod(d.key, { ...m, amt: Number(e.target.value) })} />
                          <span className="en-mod-amt t-mono">{m.amt > 0 ? '+' : ''}{Math.round(m.amt * 100)}%</span>
                          <i className="en-mod-live" aria-hidden="true"><b style={{ left: `${Math.round(Math.min(1, Math.max(0, lv)) * 100)}%` }} /></i>
                        </div>
                      ) : null}
                    </div>
                  );
                })}
                {grp === 'Sound' ? (
                  <>
                    <Slider label="Bass up to" value={s.bands.low} min={40} max={600} step={5} onChange={(v) => setS((cur) => ({ ...cur, bands: { ...cur.bands, low: v, high: Math.max(cur.bands.high, v * 2) } }))} format={(v) => `${Math.round(v)} Hz`} hint="Kick drums and bass lines live below about 150 Hz." />
                    <Slider label="Highs from" value={s.bands.high} min={800} max={12000} step={50} onChange={(v) => setS((cur) => ({ ...cur, bands: { ...cur.bands, high: Math.max(v, cur.bands.low * 2) } }))} format={(v) => (v >= 1000 ? `${(v / 1000).toFixed(1)} kHz` : `${Math.round(v)} Hz`)} hint="Hats and cymbals sit above about 5 kHz. Mid is everything in between." />
                    <Switch label="Auto-level bands" checked={s.bands.auto} onChange={(auto) => setS((cur) => ({ ...cur, bands: { ...cur.bands, auto } }))} hint="Each band is scaled to its own recent peak, so quiet highs move things as clearly as loud bass." />
                  </>
                ) : null}
              </Panel>
            ))}
            {midiPanel}
            <Panel title="Colour" icon={<IconPalette />}>
              <PaletteSwatches value={s.pal} onChange={(pal) => setS((cur) => ({ ...cur, pal }))} />
              <ColourFxControls value={s.fx} pal={s.pal} onChange={(fx) => setS((cur) => ({ ...cur, fx }))} />
            </Panel>
          </>
        ),
      }}
      status={{
        name: scene.name,
        blurb: source === 'mic' ? 'Microphone' : source === 'file' ? fileName : 'Demo signal',
        meta: `${fps} fps${midi === 'on' ? ` · MIDI ${midiBus.devices.length}` : ''}`,
      }}
    >
      <ExportDialog<ExportKind>
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        onExport={(k) => void exportNow(k)}
        formats={[
          { kind: 'video', label: 'Video with sound', desc: 'Record the performance, with the mic or file audio mixed in.', icon: <IconFilm />, disabled: !canRecord() },
          { kind: 'png', label: 'PNG frame', desc: 'This exact frame at screen resolution.', icon: <IconImage /> },
        ]}
        options={(k) => <p className="field-hint">{k === 'video' ? 'Recording starts now. Press Stop in the toolbar (or V) to save. Demo signal recordings are silent.' : 'Saves the frame on the stage right now.'}</p>}
      />
    </ToolShell>
  );
}

