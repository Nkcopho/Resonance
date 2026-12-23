// ---------------------------------------------------------------------------
// Resonance UI kit: small, dependency-free React components that follow
// Ant Design's interaction patterns. Every tool in the suite builds on these.
// ---------------------------------------------------------------------------
import {
  useEffect,
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type ReactNode,
} from 'react';
import { IconChevron, IconClose, IconLock, IconUnlock } from './icons';
import { PanelTitleCtx, useVaryEntry } from './vary';
import { useToasts } from '../shared/toast';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

// ---------- Button ----------
type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'default' | 'primary' | 'text' | 'danger';
  size?: 'sm' | 'md' | 'lg';
  icon?: ReactNode;
  iconOnly?: boolean;
  active?: boolean;
  block?: boolean;
  tip?: string;
  tipPos?: 'top' | 'bottom';
};

export function Button({ variant = 'default', size = 'md', icon, iconOnly, active, block, tip, tipPos, className, children, ...rest }: BtnProps) {
  return (
    <button
      type="button"
      className={cx(
        'btn',
        variant !== 'default' && variant,
        size !== 'md' && size,
        iconOnly && 'icon',
        active && 'active',
        block && 'block',
        className,
      )}
      data-tip={tip}
      data-tip-pos={tipPos}
      aria-label={iconOnly ? tip : undefined}
      aria-pressed={active}
      {...rest}
    >
      {icon}
      {children}
    </button>
  );
}

// ---------- Segmented ----------
export function Segmented<T extends string>({ value, options, onChange, size, label }: {
  value: T;
  options: { value: T; label: ReactNode; tip?: string }[];
  onChange: (v: T) => void;
  size?: 'sm';
  label?: string;
}) {
  return (
    <div className={cx('seg', size)} role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          className={o.value === value ? 'on' : undefined}
          title={o.tip}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

// ---------- Slider (with editable number) ----------
function decimals(step: number) {
  if (step >= 1) return 0;
  return Math.min(4, Math.max(0, Math.round(-Math.log10(step))));
}

export function Slider({ label, value, min, max, step = 0.01, hint, onChange, format, disabled, noVary }: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  hint?: string;
  onChange: (v: number) => void;
  format?: (v: number) => string;
  disabled?: boolean;
  /** leave out of Vary (sizes of tools, view settings) */
  noVary?: boolean;
}) {
  const id = useId();
  const dec = decimals(step);
  const lock = useVaryEntry(label, { min, max, step, value, disabled, noVary, onChange });
  const [draft, setDraft] = useState<string | null>(null);
  const pct = max > min ? ((value - min) / (max - min)) * 100 : 0;
  const commit = (raw: string) => {
    const n = Number(raw);
    if (Number.isFinite(n)) onChange(Math.min(max, Math.max(min, Number(n.toFixed(dec)))));
    setDraft(null);
  };
  return (
    <div className="field">
      <div className="field-head">
        <label className="field-label" htmlFor={id}>{label}</label>
        {lock ? (
          <button
            type="button"
            className={cx('lock', lock.locked && 'on')}
            aria-pressed={lock.locked}
            aria-label={lock.locked ? `Unlock ${label}` : `Lock ${label}`}
            title={lock.locked ? 'Locked: Vary leaves it alone' : 'Lock, so Vary leaves it alone'}
            onClick={lock.toggle}
          >
            {lock.locked ? <IconLock size={12} /> : <IconUnlock size={12} />}
          </button>
        ) : null}
      </div>
      <div className="slider">
        <input
          id={id}
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          disabled={disabled}
          style={{ ['--pct' as string]: `${pct}%` }}
          onChange={(e) => onChange(Number(e.target.value))}
          onDoubleClick={() => onChange(min + Math.round((max - min) / 2 / step) * step)}
        />
        <input
          className="slider-num"
          aria-label={`${label} value`}
          value={draft ?? (format ? format(value) : value.toFixed(dec))}
          disabled={disabled}
          onFocus={(e) => { setDraft(value.toFixed(dec)); requestAnimationFrame(() => e.target.select()); }}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={(e) => commit(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
            if (e.key === 'Escape') { setDraft(null); (e.target as HTMLInputElement).blur(); }
            if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
              e.preventDefault();
              const k = (e.shiftKey ? 10 : 1) * step * (e.key === 'ArrowUp' ? 1 : -1);
              const n = Math.min(max, Math.max(min, Number((value + k).toFixed(dec))));
              onChange(n);
              setDraft(n.toFixed(dec));
            }
          }}
        />
      </div>
      {hint ? <span className="field-hint">{hint}</span> : null}
    </div>
  );
}

// ---------- Switch ----------
export function Switch({ label, checked, onChange, hint, disabled }: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  hint?: string;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <div className="field">
      <div className="switch-row" style={{ margin: 0 }}>
        <label className="field-label" htmlFor={id} style={{ cursor: 'pointer' }}>{label}</label>
        <button
          id={id}
          type="button"
          role="switch"
          aria-checked={checked}
          disabled={disabled}
          className={cx('switch', checked && 'on')}
          onClick={() => onChange(!checked)}
        />
      </div>
      {hint ? <span className="field-hint">{hint}</span> : null}
    </div>
  );
}

// ---------- Select ----------
export function Select<T extends string>({ label, value, options, onChange }: {
  label?: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  const id = useId();
  return (
    <div className="field">
      {label ? <div className="field-head"><label className="field-label" htmlFor={id}>{label}</label></div> : null}
      <select id={id} className="select" value={value} onChange={(e) => onChange(e.target.value as T)}>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </div>
  );
}

// ---------- Collapse panel ----------
export function Panel({ title, icon, extra, defaultOpen = true, children }: {
  title: string;
  icon?: ReactNode;
  extra?: ReactNode;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  return (
    <details className="panel" open={defaultOpen}>
      <summary>
        <IconChevron className="chev" size={12} />
        {icon}
        {title}
        {extra ? <span className="extra" onClick={(e) => e.preventDefault()}>{extra}</span> : null}
      </summary>
      <div className="panel-body"><PanelTitleCtx.Provider value={title}>{children}</PanelTitleCtx.Provider></div>
    </details>
  );
}

// ---------- Modal ----------
export function Modal({ title, open, onClose, children, footer, width, className }: {
  title?: ReactNode;
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  width?: number;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    requestAnimationFrame(() => {
      const first = ref.current?.querySelector<HTMLElement>('input, select, button:not(.modal-x)');
      first?.focus();
    });
    return () => { window.removeEventListener('keydown', onKey); prev?.focus?.(); };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="mask" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={ref} className={cx('modal', className)} role="dialog" aria-modal="true" style={width ? { width: `min(${width}px, 100%)` } : undefined}>
        {title ? (
          <div className="modal-head">
            {title}
            <Button className="modal-x" variant="text" size="sm" iconOnly icon={<IconClose />} tip="Close" onClick={onClose} />
          </div>
        ) : null}
        <div className="modal-body">{children}</div>
        {footer ? <div className="modal-foot">{footer}</div> : null}
      </div>
    </div>
  );
}

// ---------- Dropdown menu ----------
export interface MenuItem {
  key: string;
  label: string;
  desc?: string;
  icon?: ReactNode;
  kbd?: string;
  disabled?: boolean;
  onSelect: () => void;
}

export function Dropdown({ trigger, items }: { trigger: (open: boolean, toggle: () => void) => ReactNode; items: (MenuItem | 'sep')[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('mousedown', onDown); window.removeEventListener('keydown', onKey); };
  }, [open]);
  return (
    <div className="menu-anchor" ref={ref}>
      {trigger(open, () => setOpen((o) => !o))}
      {open ? (
        <div className="menu" role="menu">
          {items.map((it, i) =>
            it === 'sep' ? <div key={`s${i}`} className="menu-sep" /> : (
              <button
                key={it.key}
                type="button"
                role="menuitem"
                className="menu-item"
                disabled={it.disabled}
                onClick={() => { setOpen(false); it.onSelect(); }}
              >
                {it.icon}
                <span>
                  {it.label}
                  {it.desc ? <span className="menu-desc">{it.desc}</span> : null}
                </span>
                {it.kbd ? <span className="kbd">{it.kbd}</span> : null}
              </button>
            ),
          )}
        </div>
      ) : null}
    </div>
  );
}

// ---------- Kbd + Tag ----------
export const Kbd = ({ children }: { children: ReactNode }) => <span className="kbd">{children}</span>;
export const Tag = ({ color, children }: { color?: 'blue' | 'green' | 'gold'; children: ReactNode }) => (
  <span className={cx('tag', color)}>{children}</span>
);

// ---------- Toaster ----------
export function Toaster() {
  const toasts = useToasts();
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={cx('toast', t.kind)}>
          <span className="dot" />
          {t.text}
        </div>
      ))}
    </div>
  );
}
