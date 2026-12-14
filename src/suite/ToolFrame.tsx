// ---------------------------------------------------------------------------
// ToolFrame: hosts a tool that runs as its own page (public/tools/<id>/),
// such as Cymatica's WebGPU engine or Nodal's physics lab. The frame gives
// each engine a clean world and a guaranteed teardown when you leave, while
// public/tools/bridge.js ties it to the suite:
//   theme in, files out through saveFile(), share links through the route,
//   Ctrl/Cmd+K through to the command palette.
// ---------------------------------------------------------------------------
import { useEffect, useMemo, useRef, useState } from 'react';
import { modLabel } from '../shared/hotkeys';
import { SuiteHeader } from './SuiteHeader';
import { openCommandPalette, useToolCommands } from './commands';
import type { Command } from '../ui/CommandPalette';
import { Button } from '../ui/components';
import { IconDownload, IconPanelLeft, IconPanelRight, IconShare, IconStar } from '../ui/icons';
import { useTheme } from '../shared/theme';
import { useRoute, absoluteUrl, replaceQuery } from '../shared/router';
import { saveFile, stampName } from '../shared/files';
import { copyText } from '../shared/codec';
import { toast } from '../shared/toast';
import { addToGallery, mainCanvas, thumbnailOf } from '../shared/gallery';
import { load, save } from '../shared/storage';
import { useHotkeys } from '../shared/hotkeys';
import { toggleRail } from './railState';
import './toolframe.css';

/** a button inside the framed tool that a suite command can press */
export interface FrameAction {
  id: string;
  label: string;
  /** element id of the button inside the tool page */
  target: string;
  keywords?: string;
}

interface ResonanceHost {
  save(blob: Blob, name: string): Promise<boolean>;
  command(name: string): void;
}

declare global {
  interface Window { __resonance?: ResonanceHost }
}

export interface ToolFrameProps {
  toolId: string;
  title: string;
  actions: FrameAction[];
  /** id of the tool's own share button (it posts {hash} to the suite) */
  shareTarget?: string;
  /** id of the tool's own PNG export button */
  pngTarget?: string;
  /** names a gallery item from the frame's document */
  galleryName?: (doc: Document | null) => string;
  /** which side panels the tool has (the header gets a toggle for each) */
  panels?: { left?: string; right?: string };
}

export function ToolFrame({ toolId, title, actions, shareTarget = 'share', pngTarget = 'png', galleryName, panels = {} }: ToolFrameProps) {
  const route = useRoute();
  const { mode } = useTheme();
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [loaded, setLoaded] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [leftOpen, setLeftOpen] = useState(() => load(`${toolId}:left`, true));
  const [rightOpen, setRightOpen] = useState(() => load(`${toolId}:right`, true));
  useEffect(() => save(`${toolId}:left`, leftOpen), [toolId, leftOpen]);
  useEffect(() => save(`${toolId}:right`, rightOpen), [toolId, rightOpen]);
  const toggleLeft = () => panels.left && setLeftOpen((o) => !o);
  const toggleRight = () => panels.right && setRightOpen((o) => !o);
  const togglesRef = useRef({ toggleLeft, toggleRight });
  togglesRef.current = { toggleLeft, toggleRight };
  useHotkeys({ 'mod+b': toggleLeft, 'mod+.': toggleRight });
  // what the next {hash} from the tool is for: a share link or the gallery
  const intent = useRef<{ kind: 'share' | 'save'; until: number }>({ kind: 'share', until: 0 });

  // the frame URL is fixed for the life of the frame (theme + shared state
  // at boot); later theme changes travel by postMessage
  const src = useMemo(() => {
    const s = route.query.get('s');
    const p = `${leftOpen ? '' : '&left=0'}${rightOpen ? '' : '&right=0'}`;
    return `./tools/${toolId}/index.html?theme=${mode}${p}${s ? `#${encodeURIComponent(s)}` : ''}`;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toolId, reloadKey]);

  const press = (target: string) => {
    const doc = frameRef.current?.contentDocument;
    const el = doc?.getElementById(target) as HTMLElement | null;
    if (el) el.click();
    else toast('That control is not available right now', 'error');
  };

  // gallery: ask the tool for its share state, file it with a thumbnail
  const saveToGallery = () => {
    intent.current = { kind: 'save', until: Date.now() + 2000 };
    press(shareTarget);
  };
  const saveRef = useRef(saveToGallery);
  saveRef.current = saveToGallery;

  // host API the bridge calls (same origin)
  useEffect(() => {
    window.__resonance = {
      save: async (blob, name) => {
        const ext = (name.split('.').pop() || 'bin').toLowerCase();
        const ok = await saveFile(blob, stampName(toolId, ext));
        if (ok) toast(`${ext.toUpperCase()} saved`, 'success');
        return ok;
      },
      command: (name) => {
        if (name === 'palette') openCommandPalette();
        else if (name === 'favourite') saveRef.current();
        else if (name === 'toggle-left') togglesRef.current.toggleLeft();
        else if (name === 'toggle-right') togglesRef.current.toggleRight();
        else if (name === 'toggle-rail') toggleRail();
      },
    };
    return () => { delete window.__resonance; };
  }, [toolId]);

  // share links: the tool posts its state, Resonance turns it into a link
  useEffect(() => {
    const onMsg = async (e: MessageEvent) => {
      if (e.source !== frameRef.current?.contentWindow) return;
      const d = e.data as { hash?: string } | null;
      if (!d || typeof d.hash !== 'string') return;
      // the tools encode their JSON state for a #hash; keep it readable in
      // the route (URLSearchParams encodes it once)
      let s = d.hash.replace(/^#/, '');
      try { s = decodeURIComponent(s); } catch { /* keep as is */ }
      if (intent.current.kind === 'save' && Date.now() < intent.current.until) {
        intent.current = { kind: 'share', until: 0 };
        const doc = frameRef.current?.contentDocument ?? null;
        const name = galleryName?.(doc) || `${title} · ${new Date().toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`;
        addToGallery({ tool: toolId, name, s, thumb: thumbnailOf(mainCanvas(doc)) });
        toast('Saved to the gallery on the home screen', 'success');
        return;
      }
      replaceQuery({ s });
      const ok = await copyText(absoluteUrl(`/${toolId}`, { s }));
      toast(ok ? 'Share link copied. It reopens these exact settings.' : 'Share link is in the address bar', ok ? 'success' : 'info');
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [toolId, title, galleryName]);

  // panels follow the header toggles
  useEffect(() => {
    frameRef.current?.contentWindow?.postMessage({ panels: { left: leftOpen, right: rightOpen } }, window.location.origin);
  }, [leftOpen, rightOpen, loaded]);

  // theme follows the suite
  useEffect(() => {
    frameRef.current?.contentWindow?.postMessage({ theme: mode }, window.location.origin);
  }, [mode, loaded]);

  const commands = useMemo<Command[]>(() => [
    ...actions.map((a) => ({ id: `${toolId}:${a.id}`, group: title, label: a.label, keywords: a.keywords, run: () => press(a.target) })),
    { id: `${toolId}:favourite`, group: title, label: 'Save to gallery', keywords: 'favourite favorite star keep bookmark', run: () => saveRef.current() },
    ...(panels.left ? [{ id: `${toolId}:left`, group: 'View', label: `Show or hide ${panels.left}`, keywords: 'panel left collapse', kbd: `${modLabel} B`, run: () => togglesRef.current.toggleLeft() }] : []),
    ...(panels.right ? [{ id: `${toolId}:right`, group: 'View', label: `Show or hide ${panels.right}`, keywords: 'panel right collapse inspector', kbd: `${modLabel} .`, run: () => togglesRef.current.toggleRight() }] : []),
    { id: `${toolId}:reload`, group: title, label: `Restart ${title}`, keywords: 'reload reset', run: () => { setLoaded(false); setReloadKey((k) => k + 1); } },
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [toolId, title, actions, panels.left, panels.right]);
  useToolCommands(commands);

  const right = (
    <>
      <Button variant="text" iconOnly icon={<IconStar />} tip="Save to gallery" onClick={saveToGallery} />
      <Button variant="text" iconOnly icon={<IconShare />} tip="Copy share link" onClick={() => press(shareTarget)} />
      <Button icon={<IconDownload />} onClick={() => press(pngTarget)} className="hide-sm">Export PNG</Button>
      <Button iconOnly icon={<IconDownload />} tip="Export PNG" onClick={() => press(pngTarget)} className="show-sm" />
      {panels.left || panels.right ? <span className="divider-v hide-sm" /> : null}
      {panels.left ? <Button variant="text" iconOnly active={leftOpen} icon={<IconPanelLeft />} tip={`${panels.left} (${modLabel} B)`} onClick={toggleLeft} className="hide-sm" /> : null}
      {panels.right ? <Button variant="text" iconOnly active={rightOpen} icon={<IconPanelRight />} tip={`${panels.right} (${modLabel} .)`} onClick={toggleRight} className="hide-sm" /> : null}
    </>
  );

  return (
    <div className="toolframe">
      <SuiteHeader toolId={toolId} right={right} />
      <div className="toolframe-body">
        <iframe
          key={reloadKey}
          ref={frameRef}
          src={src}
          title={title}
          allow="microphone; midi; autoplay; clipboard-write; fullscreen"
          onLoad={() => setLoaded(true)}
        />
        {loaded ? null : <div className="toolframe-loading"><div className="spinner" aria-label={`Loading ${title}`} /></div>}
      </div>
    </div>
  );
}
