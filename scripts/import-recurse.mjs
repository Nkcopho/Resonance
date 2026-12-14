// ---------------------------------------------------------------------------
// Imports Fractal Bloom (Recurse Studio 3D) into public/tools/fractal-bloom/.
// Run again whenever a newer Recurse Studio file comes along:
//
//   node scripts/import-recurse.mjs path/to/recurse_studio_3d.html
//
// The engine is untouched. The page loads ../bridge.js + ../bridge.css first,
// which connect it to Resonance (theme, file saving, share links, gallery,
// shortcuts, look). Fix wiring there, not in the generated page.
// ---------------------------------------------------------------------------
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const src = process.argv[2];
if (!src) {
  console.error('usage: node scripts/import-recurse.mjs <recurse_studio_3d.html>');
  process.exit(1);
}
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
let page = readFileSync(src, 'utf8');
if (!page.includes('<head>') || !page.includes('id="cv"')) throw new Error('Not a Recurse Studio 3D page');
if (/https?:\/\/(?!www\.w3\.org)/.test(page.replace(/<!--[\s\S]*?-->/g, ''))) {
  console.warn('warning: the page mentions an external URL; Resonance must work offline');
}
page = page
  .replace('<head>', '<head><script src="../bridge.js"></script><link rel="stylesheet" href="../bridge.css">')
  .replace(/<title>[^<]*<\/title>/, '<title>Fractal Bloom · Resonance</title>');

const dir = join(root, 'public', 'tools', 'fractal-bloom');
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, 'index.html'), page);
console.log(`fractal-bloom: index.html ${(page.length / 1024).toFixed(0)} kB`);
