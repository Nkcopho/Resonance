// ---------------------------------------------------------------------------
// Home: the suite's launcher. One card per tool, ready tools open, upcoming
// ones show which phase brings them in.
// ---------------------------------------------------------------------------
import { useEffect, useRef } from 'react';
import { getTool, toolsByGroup, type ToolDef } from '../suite/tools';
import { navigate } from '../shared/router';
import { useTheme } from '../shared/theme';
import { Button, Tag, Kbd } from '../ui/components';
import { exportGallery, importGallery, removeFromGallery, useGallery, type GalleryItem } from '../shared/gallery';
import { toast } from '../shared/toast';
import { modLabel } from '../shared/hotkeys';
import { SuiteHeader } from '../suite/SuiteHeader';
import { IconChevron, IconClose, IconDownload, IconStar, IconUpload } from '../ui/icons';
import './home.css';

function lazyArt(c: HTMLCanvasElement, id: string, dark: boolean) {
  let cancelled = false;
  const run = () => !cancelled && import('./cardArt').then((m) => !cancelled && m.drawCardArt(c, id, dark));
  // Safari/WebKit (and so the macOS and Linux desktop apps) has no requestIdleCallback
  const idle = typeof requestIdleCallback === 'function';
  const h = idle ? requestIdleCallback(run) : window.setTimeout(run, 30);
  return () => {
    cancelled = true;
    if (idle) cancelIdleCallback(h);
    else window.clearTimeout(h);
  };
}

function ToolCard({ tool, dark }: { tool: ToolDef; dark: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  // cover art is drawn when the browser is idle, so it never blocks first paint
  useEffect(() => (ref.current ? lazyArt(ref.current, tool.id, dark) : undefined), [tool.id, dark]);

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

function GalleryCard({ item, dark }: { item: GalleryItem; dark: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const tool = getTool(item.tool);
  // no thumbnail (e.g. a GPU canvas that couldn't be read): the tool's cover art
  useEffect(() => (item.thumb || !ref.current ? undefined : lazyArt(ref.current, item.tool, dark)), [item.thumb, item.tool, dark]);
  const ready = tool?.status === 'ready';
  const open = () => ready && navigate(`/${item.tool}`, { s: item.s });
  const when = new Date(item.at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  return (
    <article
      className="gal-card"
      tabIndex={0}
      role="link"
      aria-label={`Open ${item.name} in ${tool?.name ?? item.tool}`}
      onClick={open}
      onKeyDown={(e) => {
        if (e.key === 'Enter') { e.preventDefault(); open(); }
        if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); removeFromGallery(item.id); }
      }}
    >
      <div className="gal-thumb">
        {item.thumb ? <img src={item.thumb} alt="" loading="lazy" decoding="async" /> : <canvas ref={ref} aria-hidden="true" />}
      </div>
      <div className="gal-meta">
        <span className="gal-name" title={item.name}>{item.name}</span>
        <span className="gal-sub">{tool?.name ?? item.tool} · {when}</span>
      </div>
      <button
        type="button"
        className="gal-remove"
        aria-label={`Remove ${item.name} from the gallery`}
        data-tip="Remove"
        data-tip-pos="left"
        onClick={(e) => { e.stopPropagation(); removeFromGallery(item.id); toast('Removed from the gallery'); }}
      >
        <IconClose size={14} />
      </button>
    </article>
  );
}

function Gallery({ dark }: { dark: boolean }) {
  const items = useGallery();
  const doImport = async () => {
    const n = await importGallery();
    if (n === null) return;
    if (n < 0) toast('That file is not a Resonance gallery', 'error');
    else toast(n ? `Added ${n} item${n === 1 ? '' : 's'} to the gallery` : 'Nothing new in that file', n ? 'success' : 'info');
  };
  return (
    <section className="gallery" aria-label="Gallery">
      <div className="gallery-head">
        <h2>Gallery</h2>
        <span className="t-tertiary">{items.length ? `${items.length} saved` : ''}</span>
        <span className="gallery-actions">
          <Button size="sm" variant="text" icon={<IconUpload />} onClick={() => void doImport()}>Import</Button>
          {items.length ? <Button size="sm" variant="text" icon={<IconDownload />} onClick={() => void exportGallery()}>Export</Button> : null}
        </span>
      </div>
      {items.length ? (
        <div className="gallery-grid">
          {items.map((it) => <GalleryCard key={it.id} item={it} dark={dark} />)}
        </div>
      ) : (
        <div className="gallery-empty">
          <IconStar size={20} />
          <p>Press the star in any tool to keep a view here. Each one reopens with its exact settings.</p>
        </div>
      )}
    </section>
  );
}

export default function Home() {
  const { mode } = useTheme();
  return (
    <div className="home">
      <SuiteHeader />
      <main className="home-main">
        <section className="home-hero">
          <p className="home-family">Part of Ignem</p>
          <h1>Resonance</h1>
          <p>
            A studio of generative art tools. Each one turns a system, whether sound, physics, recursion or flow, into
            images you can shape, record and export. Works in the browser and on the desktop, offline.
          </p>
          <p className="home-hint t-tertiary">
            Press <Kbd>{modLabel}</Kbd> <Kbd>K</Kbd> anywhere for every action.
          </p>
        </section>
        {toolsByGroup().map((g) => (
          <section key={g.id} className="tool-group" aria-label={g.name}>
            <div className="tool-group-head">
              <h2>{g.name}</h2>
              <span className="t-tertiary">{g.blurb}</span>
            </div>
            <div className="tool-grid">
              {g.tools.map((t) => <ToolCard key={t.id} tool={t} dark={mode === 'dark'} />)}
            </div>
          </section>
        ))}
        <Gallery dark={mode === 'dark'} />
      </main>
    </div>
  );
}
