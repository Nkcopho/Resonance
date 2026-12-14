// ---------------------------------------------------------------------------
// Home: the suite's launcher. One card per tool, ready tools open, upcoming
// ones show which phase brings them in.
// ---------------------------------------------------------------------------
import { useEffect, useRef } from 'react';
import { TOOLS, type ToolDef } from '../suite/tools';
import { navigate } from '../shared/router';
import { useTheme } from '../shared/theme';
import { Tag, Kbd } from '../ui/components';
import { modLabel } from '../shared/hotkeys';
import { SuiteHeader } from '../suite/SuiteHeader';
import { IconChevron } from '../ui/icons';
import './home.css';

function ToolCard({ tool, dark }: { tool: ToolDef; dark: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    let cancelled = false;
    // defer so the first paint of the page is never blocked by cover art
    const id = requestIdleCallback?.(() => !cancelled && import('./cardArt').then((m) => m.drawCardArt(c, tool.id, dark)))
      ?? window.setTimeout(() => import('./cardArt').then((m) => m.drawCardArt(c, tool.id, dark)), 30);
    return () => {
      cancelled = true;
      if (typeof cancelIdleCallback === 'function') cancelIdleCallback(id as number);
    };
  }, [tool.id, dark]);

  const ready = tool.status === 'ready';
  const open = () => ready && navigate(`/${tool.id}`);
  return (
    <article
      className={`tool-card${ready ? '' : ' soon'}`}
      tabIndex={ready ? 0 : -1}
      role={ready ? 'link' : undefined}
      aria-disabled={!ready}
      onClick={open}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } }}
    >
      <div className="tool-art">
        <canvas ref={ref} aria-hidden="true" />
        {ready ? null : <span className="tool-soon">Arrives in phase {tool.phase}</span>}
      </div>
      <div className="tool-meta">
        <div className="tool-title">
          <h2>{tool.name}</h2>
          {ready ? <IconChevron className="tool-go" /> : null}
        </div>
        <p className="tool-tagline">{tool.tagline}</p>
        <p className="tool-desc">{tool.description}</p>
        <div className="tool-tags">
          {tool.tags.map((t) => <Tag key={t}>{t}</Tag>)}
        </div>
      </div>
    </article>
  );
}

export default function Home() {
  const { mode } = useTheme();
  return (
    <div className="home">
      <SuiteHeader />
      <main className="home-main">
        <section className="home-hero">
          <h1>Resonance</h1>
          <p>
            A studio of generative art tools. Each one turns a system, whether sound, physics, recursion or flow, into
            images you can shape, record and export. Works in the browser and on the desktop, offline.
          </p>
          <p className="home-hint t-tertiary">
            Press <Kbd>{modLabel}</Kbd> <Kbd>K</Kbd> anywhere for every action.
          </p>
        </section>
        <section className="tool-grid" aria-label="Tools">
          {TOOLS.map((t) => <ToolCard key={t.id} tool={t} dark={mode === 'dark'} />)}
        </section>
      </main>
    </div>
  );
}
