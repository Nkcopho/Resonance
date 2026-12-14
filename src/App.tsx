// ---------------------------------------------------------------------------
// Resonance app root: hash routing between the home screen and the tools,
// plus suite-wide overlays (command palette, toasts) and shortcuts.
// ---------------------------------------------------------------------------
import { Suspense, useMemo } from 'react';
import Home from './home/Home';
import { useRoute, navigate } from './shared/router';
import { TOOLS, getTool } from './suite/tools';
import { CommandPalette, type Command } from './ui/CommandPalette';
import { Toaster } from './ui/components';
import { closeCommandPalette, openCommandPalette, usePaletteOpen, useToolCommandList } from './suite/commands';
import { useHotkeys } from './shared/hotkeys';
import { setTheme } from './shared/theme';
import { SuiteHeader } from './suite/SuiteHeader';
import { WorkspaceRail } from './suite/WorkspaceRail';
import './suite/rail.css';

function Loading({ toolId }: { toolId: string }) {
  return (
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
      <SuiteHeader toolId={toolId} />
      <div className="suite-loading"><div className="spinner" aria-label="Loading" /></div>
    </div>
  );
}

export default function App() {
  const route = useRoute();
  const paletteOpen = usePaletteOpen();
  const toolCommands = useToolCommandList();
  const id = route.path.replace(/^\//, '').split('/')[0];
  const tool = id ? getTool(id) : undefined;

  useHotkeys({
    'mod+k': () => (paletteOpen ? closeCommandPalette() : openCommandPalette()),
    '/': () => openCommandPalette(),
  });

  const commands = useMemo<Command[]>(() => [
    ...toolCommands,
    ...TOOLS.filter((t) => t.status === 'ready').map((t) => ({
      id: `open:${t.id}`,
      group: 'Workspaces',
      label: `Open ${t.name}`,
      keywords: t.tagline,
      run: () => navigate(`/${t.id}`),
    })),
    { id: 'home', group: 'Workspaces', label: 'Home', keywords: 'all tools launcher gallery', run: () => navigate('/') },
    { id: 'theme:light', group: 'Appearance', label: 'Light theme', run: () => setTheme('light') },
    { id: 'theme:dark', group: 'Appearance', label: 'Dark theme', run: () => setTheme('dark') },
    { id: 'theme:auto', group: 'Appearance', label: 'Match system theme', keywords: 'auto', run: () => setTheme('auto') },
  ], [toolCommands]);

  let page;
  if (tool?.Component && tool.status === 'ready') {
    const C = tool.Component;
    page = <Suspense fallback={<Loading toolId={tool.id} />}><C key={tool.id} /></Suspense>;
  } else {
    page = <Home />;
  }

  return (
    <>
      <div className="suite">
        <WorkspaceRail />
        <div className="suite-main">{page}</div>
      </div>
      <CommandPalette open={paletteOpen} onClose={closeCommandPalette} commands={commands} />
      <Toaster />
    </>
  );
}
