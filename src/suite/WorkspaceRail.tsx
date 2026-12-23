// ---------------------------------------------------------------------------
// The workspace rail: the suite's left edge. Each tool is a workspace; pick
// one to switch. The rail collapses to icons (remembered), and on phones it
// stays as icons.
// ---------------------------------------------------------------------------
import type { ComponentType, SVGProps } from 'react';
import { navigate, useRoute } from '../shared/router';
import { toggleRail, useRailOpen } from './railState';
import { useHotkeys, modLabel } from '../shared/hotkeys';
import { toolsByGroup } from './tools';
import { Logo } from './SuiteHeader';
import { IconCollapse, IconExpand, IconHome } from '../ui/icons';

export function WorkspaceRail() {
  const route = useRoute();
  const current = route.path.replace(/^\//, '').split('/')[0] || 'home';
  const open = useRailOpen();
  useHotkeys({ 'mod+\\': toggleRail });

  const item = (id: string, label: string, Icon: ComponentType<SVGProps<SVGSVGElement> & { size?: number }>, onClick: () => void, sub?: string, disabled?: boolean) => (
    <button
      key={id}
      type="button"
      className={`ws-item${current === id ? ' on' : ''}`}
      onClick={onClick}
      disabled={disabled}
      aria-current={current === id ? 'page' : undefined}
      data-tip={open ? undefined : sub ? `${label} · ${sub}` : label}
      data-tip-pos="right"
    >
      <Icon size={18} />
      <span className="ws-label">
        <span className="ws-name">{label}</span>
        {sub ? <span className="ws-sub">{sub}</span> : null}
      </span>
    </button>
  );

  return (
    <nav className={`ws-rail${open ? ' open' : ''}`} aria-label="Workspaces">
      <button type="button" className="ws-brand" onClick={() => navigate('/')} aria-label="Resonance home">
        <Logo />
        <span className="ws-label ws-brand-name">Resonance</span>
      </button>
      <div className="ws-list">
        {item('home', 'Home', IconHome, () => navigate('/'), 'Tools and gallery')}
        {toolsByGroup().map((g) => (
          <div key={g.id} className="ws-group" role="group" aria-label={g.name}>
            <div className="ws-heading"><span className="ws-label">{g.name}</span></div>
            {g.tools.map((t) =>
              item(t.id, t.name, t.Icon, () => navigate(`/${t.id}`), t.status === 'ready' ? t.short : `Phase ${t.phase}`, t.status !== 'ready'),
            )}
          </div>
        ))}
      </div>
      <div className="ws-foot">
        <button
          type="button"
          className="ws-item ws-toggle"
          onClick={toggleRail}
          aria-expanded={open}
          data-tip={open ? undefined : `Expand (${modLabel} \\)`}
          data-tip-pos="right"
        >
          {open ? <IconCollapse size={16} /> : <IconExpand size={16} />}
          <span className="ws-label"><span className="ws-name">Collapse</span></span>
        </button>
        <span className="ws-label ws-family">Part of Ignem</span>
      </div>
    </nav>
  );
}
