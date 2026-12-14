// ---------------------------------------------------------------------------
// Command palette (Ctrl/Cmd+K). Every tool registers its actions and the
// palette makes each one reachable in a few keystrokes. Matching is
// order-free and typo tolerant: most query letters found in label+keywords.
// ---------------------------------------------------------------------------
import { useEffect, useMemo, useRef, useState } from 'react';
import { Modal } from './components';
import { IconSearch } from './icons';

export interface Command {
  id: string;
  group: string;
  label: string;
  keywords?: string;
  kbd?: string;
  run: () => void;
}

function score(cmd: Command, q: string): number {
  if (!q) return 1;
  const hay = `${cmd.label} ${cmd.keywords ?? ''} ${cmd.group}`.toLowerCase();
  const label = cmd.label.toLowerCase();
  if (label.startsWith(q)) return 100;
  if (label.includes(q)) return 80;
  if (hay.includes(q)) return 60;
  // fuzzy: in-order subsequence of the label
  let i = 0;
  for (const ch of label) if (ch === q[i]) i++;
  if (i === q.length) return 40;
  // tolerant: >= 75% of the query letters appear somewhere
  const found = [...q].filter((ch) => ch === ' ' || hay.includes(ch)).length;
  return found / q.length >= 0.75 && q.length > 2 ? 10 : 0;
}

export function CommandPalette({ open, onClose, commands }: { open: boolean; onClose: () => void; commands: Command[] }) {
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => { if (open) { setQ(''); setSel(0); } }, [open]);

  const results = useMemo(() => {
    const query = q.trim().toLowerCase();
    const scored = commands.map((c) => ({ c, s: score(c, query) }));
    // typo-tolerant matches only show when nothing matches properly
    const floor = scored.some((r) => r.s >= 40) ? 40 : 1;
    return scored
      .filter((r) => r.s >= floor)
      .sort((a, b) => b.s - a.s)
      .map((r) => r.c)
      .slice(0, 60);
  }, [q, commands]);

  useEffect(() => {
    listRef.current?.querySelector('.active')?.scrollIntoView({ block: 'nearest' });
  }, [sel]);

  const run = (c: Command | undefined) => {
    if (!c) return;
    onClose();
    // let the modal close before running (focus returns to the stage)
    requestAnimationFrame(() => c.run());
  };

  let lastGroup = '';
  return (
    <Modal open={open} onClose={onClose} className="cmdk">
      <div className="cmdk-input" style={{ margin: '-8px -20px 0' }}>
        <IconSearch size={18} />
        <input
          autoFocus
          placeholder="Search actions, generators, settings…"
          value={q}
          onChange={(e) => { setQ(e.target.value); setSel(0); }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => Math.min(results.length - 1, s + 1)); }
            if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => Math.max(0, s - 1)); }
            if (e.key === 'Enter') { e.preventDefault(); run(results[sel]); }
          }}
          aria-label="Search commands"
        />
      </div>
      <div className="cmdk-list" ref={listRef} style={{ margin: '0 -20px' }} role="listbox">
        {results.length === 0 ? <div className="cmdk-empty">No matching commands</div> : null}
        {results.map((c, i) => {
          const head = c.group !== lastGroup && !q ? c.group : null;
          lastGroup = c.group;
          return (
            <div key={c.id}>
              {head ? <div className="cmdk-group">{head}</div> : null}
              <button
                type="button"
                role="option"
                aria-selected={i === sel}
                className={`menu-item${i === sel ? ' active' : ''}`}
                onMouseMove={() => setSel(i)}
                onClick={() => run(c)}
              >
                <span>
                  {c.label}
                  {q ? <span className="menu-desc">{c.group}</span> : null}
                </span>
                {c.kbd ? <span className="kbd">{c.kbd}</span> : null}
              </button>
            </div>
          );
        })}
      </div>
      <div className="cmdk-foot" style={{ margin: '0 -20px -12px' }}>
        <span><span className="kbd">↑</span><span className="kbd">↓</span> move</span>
        <span><span className="kbd">↵</span> run</span>
        <span><span className="kbd">Esc</span> close</span>
      </div>
    </Modal>
  );
}
