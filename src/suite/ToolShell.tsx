// ---------------------------------------------------------------------------
// TOOL SHELL: the suite layout for a native tool, in one component.
//
//   suite header (tool name, gallery star, share, export, panel toggles)
//   [ left panel 320 ] [ toolbar 48 / dotted stage / status bar 32 ] [ inspector 320 ]
//
// Both panels collapse (header toggles, Ctrl B / Ctrl .), remember their
// state per tool, and become overlays with a scrim on small screens. The
// spec lives at the top of public/tools/bridge.css; this component is that
// spec for tools written in React. Tools give it content, never layout.
// ---------------------------------------------------------------------------
import { useEffect, useState, type ReactNode, type Ref } from 'react';
import { SuiteHeader } from './SuiteHeader';
import { Button } from '../ui/components';
import { IconClose, IconDownload, IconPanelLeft, IconPanelRight, IconShare, IconStar } from '../ui/icons';
import { useHotkeys, modLabel } from '../shared/hotkeys';
import { load, save } from '../shared/storage';
import { VaryProvider } from '../ui/vary';
import { VaryButtons } from './Vary';
import './toolshell.css';

export interface ToolShellProps {
  toolId: string;
  /** left panel (browser, presets, layers); omit for a tool without one */
  left?: { label: string; content: ReactNode; foot?: ReactNode };
  /** inspector content (Panels) */
  right?: { label: string; title: ReactNode; sub?: ReactNode; content: ReactNode };
  toolbar: ReactNode;
  /** status bar: name on the left, a blurb, and mono meta on the right */
  status: { name: ReactNode; blurb?: ReactNode; meta?: ReactNode };
  /** the stage host: the engine mounts its canvas in here */
  hostRef: Ref<HTMLDivElement>;
  /** overlays inside the stage (hints, drop zones, editors) */
  stageExtra?: ReactNode;
  /** a stage that fills edge to edge (no floating card): shader editors, live visuals */
  bleed?: boolean;
  onGallery?: () => void;
  onShare?: () => void;
  onExport?: () => void;
  /** extra header buttons before the standard ones */
  headerExtra?: ReactNode;
  /** turn the panel shortcuts off while a dialog is open */
  hotkeys?: boolean;
  children?: ReactNode;
  className?: string;
}

export function usePanelState(toolId: string) {
  const [leftOpen, setLeftOpen] = useState(() => load(`${toolId}:left`, window.innerWidth > 900));
  const [rightOpen, setRightOpen] = useState(() => load(`${toolId}:right`, window.innerWidth > 720));
  useEffect(() => save(`${toolId}:left`, leftOpen), [toolId, leftOpen]);
  useEffect(() => save(`${toolId}:right`, rightOpen), [toolId, rightOpen]);
  return { leftOpen, setLeftOpen, rightOpen, setRightOpen };
}

export function ToolShell(p: ToolShellProps) {
  const { leftOpen, setLeftOpen, rightOpen, setRightOpen } = usePanelState(p.toolId);
  const hasLeft = !!p.left;
  const hasRight = !!p.right;
  const showLeft = hasLeft && leftOpen;
  const showRight = hasRight && rightOpen;

  useHotkeys({
    'mod+b': () => hasLeft && setLeftOpen((o) => !o),
    'mod+.': () => hasRight && setRightOpen((o) => !o),
  }, p.hotkeys !== false);

  const headerRight = (
    <>
      {p.headerExtra}
      {p.onGallery ? <Button variant="text" iconOnly icon={<IconStar />} tip="Save to gallery (H)" onClick={p.onGallery} /> : null}
      {p.onShare ? <Button variant="text" iconOnly icon={<IconShare />} tip="Copy share link" onClick={p.onShare} className="hide-sm" /> : null}
      {p.onExport ? (
        <>
          <Button icon={<IconDownload />} onClick={p.onExport} className="hide-sm">Export</Button>
          <Button iconOnly icon={<IconDownload />} tip="Export" onClick={p.onExport} className="show-sm" />
        </>
      ) : null}
      {hasLeft || hasRight ? <span className="divider-v hide-sm" /> : null}
      {hasLeft ? <Button variant="text" iconOnly active={leftOpen} icon={<IconPanelLeft />} tip={`${p.left!.label} (${modLabel} B)`} onClick={() => setLeftOpen((o) => !o)} /> : null}
      {hasRight ? <Button variant="text" iconOnly active={rightOpen} icon={<IconPanelRight />} tip={`${p.right!.label} (${modLabel} .)`} onClick={() => setRightOpen((o) => !o)} /> : null}
    </>
  );

  return (
    <VaryProvider scope={p.toolId}>
    <div className={`tshell${showLeft ? ' left-open' : ''}${showRight ? ' right-open' : ''}${p.className ? ` ${p.className}` : ''}`}>
      <SuiteHeader toolId={p.toolId} right={headerRight} />
      <div className="tshell-body">
        {hasLeft ? (
          <aside className="tshell-sider tshell-left" aria-label={p.left!.label} hidden={!leftOpen}>
            <div className="tshell-left-scroll">{p.left!.content}</div>
            {p.left!.foot ? <div className="tshell-left-foot t-tertiary t-sm">{p.left!.foot}</div> : null}
          </aside>
        ) : null}

        <div className="tshell-center">
          <div className="tool-toolbar" role="toolbar" aria-label="Tool actions">{p.toolbar}</div>
          <main className={`tshell-stage${p.bleed ? ' bleed' : ''}`}>
            <div className="tshell-host" ref={p.hostRef} />
            {p.stageExtra}
            <footer className="tshell-status">
              <span className="tshell-status-name">{p.status.name}</span>
              <span className="tshell-status-blurb">{p.status.blurb}</span>
              {p.status.meta ? <span className="tshell-status-meta t-mono">{p.status.meta}</span> : null}
            </footer>
          </main>
        </div>

        {hasRight ? (
          <aside className="tshell-sider tshell-right" aria-label={p.right!.label} hidden={!rightOpen}>
            <div className="tshell-inspector-head">
              <div>
                <div className="tshell-inspector-title">{p.right!.title}</div>
                {p.right!.sub ? <div className="t-tertiary t-sm">{p.right!.sub}</div> : null}
              </div>
              <span className="tshell-inspector-actions">
                <VaryButtons />
                <Button size="sm" variant="text" iconOnly icon={<IconClose />} tip="Close inspector" onClick={() => setRightOpen(false)} className="show-sm" />
              </span>
            </div>
            {p.right!.content}
          </aside>
        ) : null}
        {showLeft || showRight ? <div className="tshell-scrim" onClick={() => { setLeftOpen(false); setRightOpen(false); }} /> : null}
      </div>
      {p.children}
    </div>
    </VaryProvider>
  );
}

/** a left-panel list button: mono code or a name, and a one-line blurb */
export function ShellItem({ on, code, name, blurb, onClick, title }: {
  on: boolean; code?: string; name?: string; blurb?: string; onClick: () => void; title?: string;
}) {
  return (
    <button type="button" className={`tshell-item${on ? ' on' : ''}`} onClick={onClick} title={title ?? blurb}>
      {code ? <span className="tshell-item-code">{code}</span> : null}
      {name ? <span className="tshell-item-name">{name}</span> : null}
      {blurb ? <span className="tshell-item-blurb">{blurb}</span> : null}
    </button>
  );
}

export function ShellGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="tshell-group">
      <div className="tshell-group-title">{title}</div>
      {children}
    </div>
  );
}
