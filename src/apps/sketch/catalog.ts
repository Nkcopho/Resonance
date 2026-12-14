// ---------------------------------------------------------------------------
// How Sketchbook's 24 generators are grouped in the browser panel, plus the
// single-key shortcuts carried over from the original studio.
// ---------------------------------------------------------------------------
export const GROUPS: { id: string; name: string; modes: string[] }[] = [
  { id: 'flow', name: 'Particles and flow', modes: ['flow', 'flock', 'orbit', 'attractor', 'emitter', 'physarum'] },
  { id: 'curves', name: 'Curves and pens', modes: ['harmono', 'spiro', 'recaman', 'brownian', 'reflection', 'inkwave'] },
  { id: 'pattern', name: 'Pattern and geometry', modes: ['phyllo', 'rings', 'truchet', 'moire', 'penrose', 'linesphere', 'contours', 'morph'] },
  { id: 'growth', name: 'Growth and physics', modes: ['dla', 'chladni', 'bubbles'] },
  { id: 'sound', name: 'Sound', modes: ['audio'] },
];

/** key -> mode id (original MONO/GEN layout) */
export const MODE_KEYS: Record<string, string> = {
  '1': 'flow', '2': 'flock', '3': 'phyllo', '4': 'rings', '5': 'harmono', '6': 'physarum', '7': 'orbit',
  '8': 'audio', '9': 'attractor', '0': 'spiro', q: 'truchet', w: 'chladni', e: 'moire', t: 'contours',
  y: 'dla', u: 'recaman', p: 'penrose', i: 'inkwave', o: 'linesphere', a: 'morph', b: 'reflection',
  c: 'bubbles', d: 'emitter', f: 'brownian',
};

export const KEY_FOR_MODE: Record<string, string> = Object.fromEntries(
  Object.entries(MODE_KEYS).map(([k, m]) => [m, k.toUpperCase()]),
);

/** canvas framing presets: null ratio = fill the stage */
export const FRAMES: { id: string; label: string; ratio: number | null }[] = [
  { id: 'fit', label: 'Fill', ratio: null },
  { id: '1:1', label: '1:1', ratio: 1 },
  { id: '4:5', label: '4:5', ratio: 4 / 5 },
  { id: '16:9', label: '16:9', ratio: 16 / 9 },
  { id: '9:16', label: '9:16', ratio: 9 / 16 },
  { id: 'a4', label: 'A4', ratio: 1 / Math.SQRT2 },
];
