// ---------------------------------------------------------------------------
// ToolFrame: hosts a tool that runs as its own page (public/tools/<id>/),
// such as Cymatica's WebGPU engine or Nodal's physics lab. The frame gives
// each engine a clean world and a guaranteed teardown when you leave, while
// public/tools/bridge.js ties it to the suite:
//   theme in, files out through saveFile(), share links through the route,
//   Ctrl/Cmd+K through to the command palette.
// ---------------------------------------------------------------------------
import { useEffect, useMemo, useRef, useState } from 'react';
import { SuiteHeader } from './SuiteHeader';
import { openCommandPalette, useToolCommands } from './commands';
import type { Command } from '../ui/CommandPalette';
import { Button } from '../ui/components';
import { IconDownload, IconReset, IconShare } from '../ui/icons';
import { useTheme } from '../shared/theme';
import { useRoute, absoluteUrl, replaceQuery } from '../shared/router';
import { saveFile, stampName } from '../shared/files';
import { copyText } from '../shared/codec';
import { toast } from '../shared/toast';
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
  save(blob: Blob, name: string): Promise<void>;
  command(name: string): void;
}

declare global {
  interface Window { __resonance?: ResonanceHost }
}

export function ToolFrame({ toolId, title, actions }: { toolId: string; title: string; actions: FrameAction[] }) {
  const route = useRoute();
  const { mode } = useTheme();
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [loaded, setLoaded] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  // the frame URL is fixed for the life of the frame (theme + shared state
  // at boot); later theme changes travel by postMessage
  const src = useMemo(() => {
    const s = route.query.get('s');
    return `./tools/${toolId}/index.html?theme=${mode}${s ? `#${encodeURIComponent(s)}` : ''}`;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toolId, reloadKey]);

  const press = (target: string) => {
    const doc = frameRef.current?.contentDocument;
    const el = doc?.getElementById(target) as HTMLElement | null;
    if (el) el.click();
    else toast('That control is not available right now', 'error');
  };

  // host API the bridge calls (same origin)
  useEffect(() => {
    window.__resonance = {
      save: async (blob, name) => {
        const ext = (name.split('.').pop() || 'bin').toLowerCase();
        await saveFile(blob, stampName(toolId, ext));
        toast(`${ext.toUpperCase()} saved`, 'success');
      },
      command: (name) => { if (name === 'palette') openCommandPalette(); },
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
      replaceQuery({ s });
      const ok = await copyText(absoluteUrl(`/${toolId}`, { s }));
      toast(ok ? 'Share link copied. It reopens these exact settings.' : 'Share link is in the address bar', ok ? 'success' : 'info');
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [toolId]);

  // theme follows the suite
  useEffect(() => {
    frameRef.current?.contentWindow?.postMessage({ theme: mode }, window.location.origin);
  }, [mode, loaded]);

  const commands = useMemo<Command[]>(() => [
    ...actions.map((a) => ({ id: `${toolId}:${a.id}`, group: title, label: a.label, keywords: a.keywords, run: () => press(a.target) })),
    { id: `${toolId}:reload`, group: title, label: `Restart ${title}`, keywords: 'reload reset', run: () => { setLoaded(false); setReloadKey((k) => k + 1); } },
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [toolId, title, actions]);
  useToolCommands(commands);

  const right = (
    <>
      <Button variant="text" iconOnly icon={<IconReset />} tip={`Restart ${title}`} onClick={() => { setLoaded(false); setReloadKey((k) => k + 1); }} className="hide-sm" />
      <Button variant="text" iconOnly icon={<IconShare />} tip="Copy share link" onClick={() => press('share')} />
      <Button icon={<IconDownload />} onClick={() => press('png')} className="hide-sm">Export PNG</Button>
      <Button iconOnly icon={<IconDownload />} tip="Export PNG" onClick={() => press('png')} className="show-sm" />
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
