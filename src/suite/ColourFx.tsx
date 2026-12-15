// ---------------------------------------------------------------------------
// The shared "Colour effects" controls: mode, hue, shift and spin, with a
// strip that previews the ramp. Put it under a tool's PaletteSwatches and
// feed the value to makeRamp()/fxPalette() from src/shared/colour.ts.
// ---------------------------------------------------------------------------
import { useMemo } from 'react';
import { Segmented, Slider } from '../ui/components';
import { getPalette } from '../shared/palettes';
import { FX_DEFAULT, makeRamp, rgbCss, type ColourFx, type ColourMode } from '../shared/colour';

const MODES: { value: ColourMode; label: string }[] = [
  { value: 'palette', label: 'Palette' },
  { value: 'ramp', label: 'Ramp' },
  { value: 'spectrum', label: 'Spectrum' },
];

export function ColourFxControls({ value, onChange, pal, spin = true, hint }: {
  value: ColourFx;
  onChange: (fx: ColourFx) => void;
  /** the palette id, for the preview strip */
  pal: string;
  /** offer spin (tools that animate) */
  spin?: boolean;
  hint?: string;
}) {
  const set = (patch: Partial<ColourFx>) => onChange({ ...value, ...patch });
  const strip = useMemo(() => {
    const r = makeRamp(getPalette(pal), { ...value, spin: 0 });
    const stops = Array.from({ length: 13 }, (_, i) => `${rgbCss(r(i / 12))} ${Math.round((i / 12) * 100)}%`);
    return `linear-gradient(90deg, ${stops.join(', ')})`;
  }, [pal, value]);
  const moving = value.mode !== 'palette';
  return (
    <div className="cfx">
      <div className="field">
        <div className="field-head">
          <span className="field-label">Colour</span>
          {value.mode !== FX_DEFAULT.mode || value.hue || value.shift || value.spin ? (
            <button type="button" className="cfx-reset" onClick={() => onChange(FX_DEFAULT)}>Reset</button>
          ) : null}
        </div>
        <Segmented<ColourMode> value={value.mode} onChange={(mode) => set({ mode })} label="Colour mode" options={MODES} />
        <div className="cfx-strip" style={{ background: strip }} aria-hidden="true" />
        <span className="field-hint">{hint ?? (value.mode === 'palette' ? 'Ink and accent as picked.' : value.mode === 'ramp' ? 'Ink fades to accent and back along the drawing.' : 'The full hue wheel at the ink\'s lightness.')}</span>
      </div>
      <Slider label="Hue rotate" value={value.hue} min={-180} max={180} step={1} onChange={(hue) => set({ hue })} format={(v) => `${Math.round(v)}°`} hint="Turns the whole palette, background too." />
      {moving ? <Slider label="Palette shift" value={value.shift} min={0} max={1} step={0.01} onChange={(shift) => set({ shift })} hint="Where the drawing starts on the ramp." /> : null}
      {spin ? <Slider label="Palette spin" value={value.spin} min={-1} max={1} step={0.01} onChange={(s) => set({ spin: s })} format={(v) => (v ? `${v.toFixed(2)}/s` : 'Off')} hint={moving ? 'Colours travel along the drawing over time.' : 'The palette\'s hue turns over time.'} /> : null}
    </div>
  );
}
