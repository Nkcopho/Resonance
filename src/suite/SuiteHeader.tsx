// ---------------------------------------------------------------------------
// The suite header (Ant Layout.Header). Shared by the home screen and every
// tool: logo + tool switcher on the left, the tool's own controls in the
// middle (children), suite actions on the right.
// ---------------------------------------------------------------------------
import type { ReactNode } from 'react';
import { navigate } from '../shared/router';
import { cycleTheme, useTheme } from '../shared/theme';
import { modLabel } from '../shared/hotkeys';
import { TOOLS } from './tools';
import { Button, Dropdown } from '../ui/components';
import { IconAuto, IconCommand, IconGrid, IconMoon, IconSun } from '../ui/icons';
import { openCommandPalette } from './commands';
import './suite.css';

export function Logo() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="10.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <path d="M3 12c2.2-4 4.3-4 6.5 0s4.3 4 6.5 0 3.8-4 5 0" fill="none" stroke="var(--c-primary)" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

export function SuiteHeader({ toolId, children, right }: { toolId?: string; children?: ReactNode; right?: ReactNode }) {
  const { pref } = useTheme();
  const tool = TOOLS.find((t) => t.id === toolId);
  const themeIcon = pref === 'auto' ? <IconAuto /> : pref === 'dark' ? <IconMoon /> : <IconSun />;
  return (
    <header className="suite-header">
      <div className="suite-left">
        <button type="button" className="suite-brand" onClick={() => navigate('/')} aria-label="Resonance home">
          <Logo />
          <span>Resonance</span>
        </button>
        {tool ? (
          <>
            <span className="suite-slash">/</span>
            <Dropdown
              trigger={(open, toggle) => (
                <Button variant="text" active={open} onClick={toggle} className="suite-tool">
                  {tool.name}
                  <svg width="10" height="10" viewBox="0 0 1024 1024" aria-hidden="true"><path fill="currentColor" d="M140 452l372 372 372-372z" /></svg>
                </Button>
              )}
              items={[
                ...TOOLS.map((t) => ({
                  key: t.id,
                  label: t.name,
                  desc: t.status === 'ready' ? t.tagline : `Arrives in phase ${t.phase}`,
                  disabled: t.status !== 'ready',
                  onSelect: () => navigate(`/${t.id}`),
                })),
                'sep' as const,
                { key: 'home', label: 'All tools', icon: <IconGrid />, onSelect: () => navigate('/') },
              ]}
            />
          </>
        ) : null}
      </div>
      <div className="suite-center">{children}</div>
      <div className="suite-right">
        {right}
        <Button variant="text" iconOnly icon={<IconCommand />} tip={`Commands (${modLabel} K)`} onClick={openCommandPalette} className="hide-sm" />
        <Button variant="text" iconOnly icon={themeIcon} tip={`Theme: ${pref}`} onClick={cycleTheme} />
      </div>
    </header>
  );
}
