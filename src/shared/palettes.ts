// ---------------------------------------------------------------------------
// Suite palettes. One background, one ink, one accent: a "pen plotter"
// language every tool can read. Add a palette here and it appears in every
// tool's colour panel.
// ---------------------------------------------------------------------------
export interface Palette {
  id: string;
  name: string;
  /** canvas background */
  bg: string;
  /** main drawing colour */
  ink: string;
  /** the single accent colour */
  accent: string;
}

export const PALETTES: Palette[] = [
  { id: 'paper', name: 'Paper', bg: '#F6F3EA', ink: '#141414', accent: '#E03131' },
  { id: 'noir', name: 'Noir', bg: '#0B0B0C', ink: '#F2F2F0', accent: '#FF3B30' },
  { id: 'blueprint', name: 'Blueprint', bg: '#0E2A47', ink: '#EAF2FF', accent: '#FF5148' },
  { id: 'risograph', name: 'Risograph', bg: '#F4EFE6', ink: '#2B4BA8', accent: '#FF5C8A' },
  { id: 'terminal', name: 'Terminal', bg: '#06110B', ink: '#7CFFB2', accent: '#FFD166' },
  { id: 'dune', name: 'Dune', bg: '#E9D8BE', ink: '#3B2A1E', accent: '#C2410C' },
  { id: 'abyss', name: 'Abyss', bg: '#05070F', ink: '#8EC5FF', accent: '#F472B6' },
  { id: 'chalk', name: 'Chalk', bg: '#22272E', ink: '#E6E1D6', accent: '#F2C94C' },
];

export function getPalette(id: string): Palette {
  return PALETTES.find((p) => p.id === id) ?? PALETTES[0];
}

/** '#RRGGBB' + alpha 0..1 -> rgba() string */
export function withAlpha(hex: string, alpha: number): string {
  const h = hex.replace('#', '');
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}
