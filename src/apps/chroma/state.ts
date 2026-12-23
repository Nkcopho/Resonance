// ---------------------------------------------------------------------------
// Chroma settings and the palette generator. Colours are placed in OKLCH, so
// equal steps look equal: hues come from a harmony rule around a base hue,
// lightness is spread across a range, chroma is pulled in to fit the screen.
// Locked colours stay put, and the first locked one sets the base hue.
// ---------------------------------------------------------------------------
import { clamp, mergeKnown } from '../../shared/share';
import { rng } from '../../shared/random';
import { contrast, hexToLch, lchToHex, type Vision } from './color';

export type Rule = 'analogous' | 'complementary' | 'split' | 'triad' | 'tetrad' | 'mono' | 'random';
export type View = 'swatches' | 'poster' | 'contrast';

export interface Settings {
  colours: string[];
  locked: boolean[];
  rule: Rule;
  count: number;
  /** base hue, degrees; −1 picks one from the seed */
  hue: number;
  chroma: number;
  light: [number, number];
  /** how far apart neighbouring hues sit (analogous and split rules), 1 = usual */
  spread: number;
  /** random hue drift on every colour, degrees */
  jitter: number;
  /** share of unlocked colours made near-grey */
  neutrals: number;
  /** preview the palette as someone with colour blindness sees it */
  vision: Vision;
  seed: number;
  /** which swatch plays each part when the palette joins the suite; −1 = automatic */
  roles: { bg: number; ink: number; accent: number };
  view: View;
  name: string;
  preset: string;
}

export const DEFAULTS: Settings = {
  colours: ['#1F2A44', '#3E5C76', '#F4EFE6', '#E8A33D', '#D1495B'],
  locked: [false, false, false, false, false],
  rule: 'split',
  count: 5,
  hue: -1,
  chroma: 0.14,
  light: [0.25, 0.95],
  spread: 1,
  jitter: 14,
  neutrals: 0,
  vision: 'normal',
  seed: 1215,
  roles: { bg: -1, ink: -1, accent: -1 },
  view: 'swatches',
  name: 'Harbour',
  preset: 'harbour',
};

export const RULES: { value: Rule; label: string; blurb: string }[] = [
  { value: 'analogous', label: 'Analogous', blurb: 'Neighbouring hues, calm' },
  { value: 'complementary', label: 'Complementary', blurb: 'Two opposite hues' },
  { value: 'split', label: 'Split', blurb: 'One hue and the two beside its opposite' },
  { value: 'triad', label: 'Triad', blurb: 'Three hues evenly apart' },
  { value: 'tetrad', label: 'Tetrad', blurb: 'Four hues in a square' },
  { value: 'mono', label: 'Monochrome', blurb: 'One hue, many lightnesses' },
  { value: 'random', label: 'Random', blurb: 'Any hues at all' },
];

export interface Starter { id: string; name: string; colours: string[] }

export const STARTERS: Starter[] = [
  { id: 'harbour', name: 'Harbour', colours: ['#1F2A44', '#3E5C76', '#F4EFE6', '#E8A33D', '#D1495B'] },
  { id: 'moss', name: 'Moss', colours: ['#1B2416', '#3F5A2B', '#8FA35A', '#E9E4CF', '#C9772F'] },
  { id: 'bauhaus', name: 'Bauhaus', colours: ['#111111', '#F1E9DA', '#D7263D', '#1B4E9B', '#F4B400'] },
  { id: 'sorbet', name: 'Sorbet', colours: ['#3A2E39', '#F7C5CC', '#FCE3B0', '#9BD4C2', '#F27059'] },
  { id: 'nocturne', name: 'Nocturne', colours: ['#090A14', '#1D2149', '#4B4F9C', '#B8B5FF', '#FFD166'] },
  { id: 'terracotta', name: 'Terracotta', colours: ['#2E1F1B', '#8C3B2A', '#D9734E', '#EFD9C1', '#4D6E68'] },
  { id: 'ice', name: 'Ice', colours: ['#0B1D2A', '#28536B', '#7FB7BE', '#E3F2F5', '#F25C54'] },
  { id: 'citrus', name: 'Citrus', colours: ['#1E1B18', '#FFF8E8', '#F9C80E', '#F86624', '#43BCCD'] },
];

const RULE_IDS = RULES.map((r) => r.value);
const VIEWS: View[] = ['swatches', 'poster', 'contrast'];
const isHex = (v: unknown) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);

export function sanitize(v: unknown): Settings {
  const s = mergeKnown(DEFAULTS, v);
  if (!RULE_IDS.includes(s.rule)) s.rule = 'split';
  if (!VIEWS.includes(s.view)) s.view = 'swatches';
  s.colours = s.colours.filter(isHex).slice(0, 10).map((c) => c.toUpperCase());
  if (s.colours.length < 2) s.colours = DEFAULTS.colours.slice();
  s.count = s.colours.length;
  s.locked = s.colours.map((_, i) => !!s.locked[i]);
  s.hue = s.hue < 0 ? -1 : clamp(s.hue, 0, 360);
  s.chroma = clamp(s.chroma, 0, 0.32);
  s.light = [clamp(Number(s.light[0]) || 0.25, 0, 1), clamp(Number(s.light[1]) || 0.95, 0, 1)];
  s.name = s.name.slice(0, 40);
  s.spread = clamp(s.spread, 0.2, 2.5);
  s.jitter = clamp(s.jitter, 0, 90);
  s.neutrals = clamp(s.neutrals, 0, 1);
  if (!['normal', 'protan', 'deutan', 'tritan', 'grey'].includes(s.vision)) s.vision = 'normal';
  for (const k of ['bg', 'ink', 'accent'] as const) { const r = Math.round(Number(s.roles[k])); s.roles[k] = r >= 0 && r < s.colours.length ? r : -1; }
  return s;
}

const NAMES_A = ['Quiet', 'Salt', 'Ember', 'Copper', 'Velvet', 'Paper', 'Dusk', 'Tidal', 'Lichen', 'Signal', 'Amber', 'Static', 'Orchard', 'Slate', 'Saffron', 'Glacier'];
const NAMES_B = ['Harbour', 'Field', 'Hour', 'Garden', 'Room', 'Coast', 'Study', 'Market', 'Bloom', 'Atlas', 'Season', 'Weather', 'Archive', 'Chorus'];

/** new colours for every unlocked slot */
export function generate(s: Settings, seed: number): Settings {
  const r = rng(seed);
  const n = s.count;
  const firstLocked = s.locked.findIndex((x) => x);
  const base = firstLocked >= 0 ? hexToLch(s.colours[firstLocked]).h : s.hue >= 0 ? s.hue : r() * 360;
  const hues: number[] = [];
  const off = (k: number) => base + k;
  const pickFrom = (set: number[], i: number) => off(set[i % set.length]);
  for (let i = 0; i < n; i++) {
    switch (s.rule) {
      case 'analogous': hues.push(off((i - (n - 1) / 2) * 28 * s.spread)); break;
      case 'complementary': hues.push(pickFrom([0, 180], i)); break;
      case 'split': hues.push(pickFrom([0, 180 - 30 * s.spread, 180 + 30 * s.spread], i)); break;
      case 'triad': hues.push(pickFrom([0, 120, 240], i)); break;
      case 'tetrad': hues.push(pickFrom([0, 90, 180, 270], i)); break;
      case 'mono': hues.push(base + (r() - 0.5) * 10); break;
      case 'random': hues.push(r() * 360); break;
    }
  }
  // lightness: an even ramp across the range, handed out so neighbours differ
  const [lo, hi] = s.light[0] <= s.light[1] ? s.light : [s.light[1], s.light[0]];
  const ls = Array.from({ length: n }, (_, i) => lo + ((hi - lo) * i) / Math.max(1, n - 1));
  for (let i = ls.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [ls[i], ls[j]] = [ls[j], ls[i]]; }
  const colours = s.colours.slice(0, n);
  while (colours.length < n) colours.push('#808080');
  for (let i = 0; i < n; i++) {
    if (s.locked[i]) continue;
    const l = ls[i];
    // very light and very dark colours can't hold much chroma: ease it off
    const grey = r() < s.neutrals;
    const c = s.chroma * (1 - Math.pow(Math.abs(l - 0.62) / 0.62, 2) * 0.7) * (0.75 + r() * 0.5) * (grey ? 0.1 : 1);
    colours[i] = lchToHex({ l, c: Math.max(0, c), h: ((hues[i] + (r() - 0.5) * s.jitter) % 360 + 360) % 360 });
  }
  const name = `${NAMES_A[Math.floor(r() * NAMES_A.length)]} ${NAMES_B[Math.floor(r() * NAMES_B.length)]}`;
  return { ...s, colours, seed, name, preset: 'custom' };
}

/** bg = lightest, ink = darkest, accent = most colourful of the rest; overrides win */
export function resolveRoles(s: Settings): { bg: number; ink: number; accent: number } {
  const lch = s.colours.map(hexToLch);
  const byL = lch.map((c, i) => [c.l, i]).sort((a, b) => a[0] - b[0]);
  let bg = s.roles.bg >= 0 ? s.roles.bg : byL[byL.length - 1][1];
  const ink = s.roles.ink >= 0 ? s.roles.ink : byL[0][1];
  if (bg === ink) bg = byL[byL.length - 1][1] === ink ? byL[byL.length - 2][1] : byL[byL.length - 1][1];
  let accent = s.roles.accent;
  if (accent < 0) {
    let best = -1, bc = -1;
    lch.forEach((c, i) => {
      if (i === bg || i === ink) return;
      // colourful and readable on the background
      const score = c.c * Math.min(1, contrast(s.colours[i], s.colours[bg]) / 3);
      if (score > bc) { bc = score; best = i; }
    });
    accent = best >= 0 ? best : ink;
  }
  if (accent === bg) accent = ink;
  return { bg, ink, accent };
}
