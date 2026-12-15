# Resonance

Part of **Ignem**, a family of creative apps: Resonance, Ochre, Signet and
Kiln. Resonance is the generative art studio.

A suite of generative art tools that runs in the browser and on the desktop.
Each tool turns a system (sound, physics, recursion, flow) into images you can
shape, record and export.

| Tool | What it does | Status |
| --- | --- | --- |
| **Sketchbook** | 24 generative systems on one canvas: flow fields, flocking, physarum, attractors, Penrose tilings and more. Guide shapes, PNG / SVG / GIF / video / frame exports. | Ready (phase 1) |
| **Cymatica** | GPU particle art from layered frequencies on plates, spheres, cubes and 4D forms (WebGPU, CPU fallback). | Ready (phase 2) |
| **Nodal** | Accurate vibrating-plate and acoustic-box lab. | Ready (phase 2) |
| **Fractal Bloom** | Recursive 3D forms, camera paths, audio-reactive growth and seamless loop exports (WebM, PNG frames, SVG). | Ready (phase 3) |
| **Tessera** *(working name)* | Seamless patterns: all 17 wallpaper symmetry groups with a motif you can draw into, Islamic star patterns (Hankin's method on 7 tilings) and Truchet tiles. Exports a seamless PNG or layered SVG repeat. | New |
| **Morphogen** *(working name)* | Reaction-diffusion (Gray-Scott Turing patterns) on the GPU: 12 regimes, a parameter map, a chemical brush, regimes that blend across the plate. Seamless PNG, contour SVG and video. | New |
| **Pendula** *(working name)* | Harmonograph and wave line art: Lissajous figures, lateral and rotary harmonographs, stacked waves. One continuous pen line, plotter SVG on real paper sizes. | New |
| **Encore** *(working name)* | Live audio visuals to perform with: twelve scenes driven by the mic, an audio file or a demo signal; MIDI learn for every control, pads switch scenes, full-screen Perform, video recording with sound. | New |
| **Fragment** *(working name)* | Live GLSL shader playground: compiles as you type, comments turn uniforms into sliders, palette and mic built in, Shadertoy `mainImage` runs as-is, print-size stills. | New |
| **Platen** *(working name)* | Plotter and print prep: SVGs from any tool or any image become clean pen paths on paper (hatching, squiggle, contours, spiral), simplified, joined and reordered. Layered SVG, per-pen ZIP, G-code. | New |
| **Arbor** *(working name)* | Plants, trees and space-filling curves: an L-system grammar editor (stochastic rules, jitter, tropism, lean, wind, radial copies and mirroring) and space-colonisation trees that grow toward scattered leaves (crown size, light seeking, wobble, vision). Blossoms as dots, leaves, stars or rings. Ferns, oaks, roots, coral, mandalas, dragon and Hilbert curves. Plotter SVG and PNG. | New |
| **Facet** *(working name)* | Voronoi and Delaunay: scatter points (random, Poisson, hex, golden spiral, clusters), relax them with Lloyd's algorithm, draw mosaics, stained glass, cells, low-poly or meshes, with rounded corners, per-cell shading and seed points. Drop a photo for colour and weighted stippling in dots, squares or flowing dashes. Filled SVG, plotter SVG, PNG. | New |
| **Glyph** *(working name)* | Generative type from the fonts on your device: halftone dots, hatching, topographic rings, flow lines, sliced waves and a particle swarm you can push. Size, alignment, jitter, pulse and outlines. Two-pen plotter SVG, PNG and video. | New |
| **Static** *(working name)* | Glitch and image effects on any picture: a reorderable stack of pixel sort, datamosh, channel shift, wave, dither (Floyd, Atkinson, Bayer) and halftone in the suite inks, pixelate, posterize, scanlines, grain, mirror, gradient map, edges, glow and vignette. Each effect has a mix and can be limited to the lights or the darks. Live flicker, full-size PNG and JPEG. | New |
| **Chroma** *(working name)* | Palette lab: harmony rules in OKLCH (spread, drift, neutrals), a per-colour lightness, chroma and hue editor, colours from a photo (k-means), locks, sorting, contrast matrix, colour-blind preview, poster preview. "Add to suite palettes" puts the palette in every native tool's picker. CSS, JSON, GPL and SVG export. | New |

Tool names are working names; change them in `src/suite/tools.ts`.

**Gallery.** The star in any tool's header (or `H` in Sketchbook, or "Save to
gallery" in the command palette) keeps the current view, with a thumbnail, in
one gallery on the home screen. Click an item to reopen it with its exact
settings. The gallery lives in this browser; Export / Import moves it as a
JSON file.

**Palettes.** Every native tool draws with the suite palettes (background, ink,
accent). Palettes made in Chroma and added to the suite join that list in this
browser. Sketchbook and the framed tools keep their own colour systems.

## Run it

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # static build in dist/ (installable, works offline)
npm run preview    # serve the build
```

The build uses relative paths, so `dist/` works from any static host, any
sub-folder, or a desktop webview.

## How it's put together

```
src/
  main.tsx, App.tsx        entry + hash router (#/, #/sketchbook, ...)
  suite/                   tool registry, suite header, command registry,
                           ToolShell (the standard tool layout) and shared
                           inspector widgets (palette picker, export dialog)
  home/                    the launcher screen
  ui/                      design system: Ant-style tokens, components,
                           icons, command palette (no UI library at runtime)
  shared/                  toolkit every tool uses: palettes, file saving,
                           share-link codec, router, theme, audio bus
                           (mic or file), MIDI bus, WebGL helpers, plot
                           geometry (SVG in/out, path ordering, G-code),
                           video recorder, seeded random and noise,
                           picture open/drop/paste, hotkeys, storage,
                           toasts, gallery, PWA
  apps/sketch/             Sketchbook
    SketchApp.tsx          the tool's UI
    engine/                p5 render loop + 24 generators ("modes")
  apps/framed/             Cymatica, Nodal, Fractal Bloom hosts (see "Framed tools")
  apps/tessera/            Tessera: pattern engine (engine/) and its panels
  apps/morphogen/          Morphogen: WebGL2 reaction-diffusion engine + UI
  apps/pendula/            Pendula: harmonograph curves + 2D renderer
  apps/encore/             Encore: audio features, scenes, MIDI learn
  apps/fragment/           Fragment: shader runner, starter sketches, editor
  apps/platen/             Platen: image-to-line methods, paper pipeline, preview
  apps/arbor/              Arbor: L-system rewriting + turtle, space colonisation
  apps/facet/              Facet: seeding, Lloyd relaxation, cell and mesh rendering
  apps/glyph/              Glyph: text mask, distance field, the six looks
  apps/static/             Static: effect definitions and the stack runner
  apps/chroma/             Chroma: OKLCH colour maths, generator, poster, file formats
public/tools/
  bridge.js, bridge.css    connects a framed tool to the suite
  cymatica/, nodal/,       the tools' own pages (generated, see below)
  fractal-bloom/
scripts/import-chladni.mjs regenerates cymatica/ + nodal/ from a Chladni Suite file
scripts/import-recurse.mjs regenerates fractal-bloom/ from a Recurse Studio 3D file
```

### Framed tools

Cymatica, Nodal and Fractal Bloom keep their original engines (a WebGPU particle
system, a plate-physics solver and a recursive 3D renderer) and run as their own pages inside a frame
(`src/suite/ToolFrame.tsx`). That keeps proven engines untouched and gives a
clean shutdown when you leave a tool. `public/tools/bridge.js` joins them to
the suite: theme, file saving through `saveFile()`, share links in the
Resonance URL, the shared gallery, and `Ctrl/Cmd K`. To update them from newer
source files:

```bash
node scripts/import-chladni.mjs path/to/chladni-suite.html
node scripts/import-recurse.mjs path/to/recurse_studio_3d.html
```

Nodal's 1.3 MB plate-mode table is split into `plate-modes.js` so the page
stays small and the table caches on its own.

Principles:

- **One codebase, many shells.** The same static build is the website, the
  installable PWA, and (phase 4) the Tauri desktop app. Platform differences
  live behind small seams, e.g. `shared/files.ts#setFileSaver` for native
  save dialogs.
- **Tools load on demand.** Each tool is a lazy chunk, so the launcher stays
  light (~77 kB gzipped) and p5 only loads when you open Sketchbook.
- **Canvas outside React.** Engines own their render loops. React only pushes
  settings in, so moving sliders never slows the art down.
- **Shared, not copied.** Palettes, exports, share links, audio input, theme
  and shortcuts are written once in `shared/` and reused by every tool.

### Add a generator to Sketchbook

1. Copy a file in `src/apps/sketch/engine/modes/` and implement `ModeDef`
   (`schema` drives the sliders automatically).
2. Register it in `src/apps/sketch/engine/modes/index.ts`.
3. Put it in a group in `src/apps/sketch/catalog.ts`.

### Add a tool to the suite

Add an entry to `src/suite/tools.ts` with a lazy `Component` and an `Icon`. It
appears on the home screen, in the workspace rail and in the command palette.

## Desktop app

The desktop app is the same build wrapped by [Tauri 2](https://tauri.app)
(`src-tauri/`). Every export opens a native "Save as" dialog that remembers
the last folder (`save_file` in `src-tauri/src/lib.rs`, wired up by
`src/shared/desktop.ts`). The installers are about 3 MB because Tauri uses the
system's web view: WebView2 on Windows, WebKit on macOS and Linux.

- **Get installers:** GitHub → Actions → "Desktop builds" → Run workflow (or
  push a tag like `v0.1.0`). It makes a draft release with a `.dmg` for each
  Mac type, `.msi`/`.exe` for Windows and `.AppImage`/`.deb`/`.rpm` for Linux.
- **Run locally:** install Rust and the
  [Tauri prerequisites](https://tauri.app/start/prerequisites/), then
  `npm run desktop` (dev) or `npm run desktop:build` (installer for your OS).
- The builds are unsigned for now. macOS asks you to right-click → Open the
  first time; Windows SmartScreen asks you to confirm "Run anyway".
- WebGPU: Windows (WebView2) and recent macOS have it, so Cymatica runs on the
  GPU there. Linux WebKit doesn't yet, so Cymatica uses its CPU engine.

## Workspaces and panels

Each tool is a workspace, listed with its icon in the rail on the left. The
rail collapses to icons and remembers its state. Every tool's left and right
panels can be hidden from the buttons at the right of the header, and each
tool remembers which panels were open.

`Ctrl/Cmd \` workspace rail · `Ctrl/Cmd B` left panel · `Ctrl/Cmd .` right
panel · `Ctrl/Cmd K` command palette. These work in every tool.

## Affectors (Sketchbook)

Affectors are shapes you place on the canvas (circle, ring, box or line) that
change the particles passing through them: attract, repel, swirl, turbulence,
slow, speed up, grow, shrink, tint, or draw them as another mark (square,
triangle, dash, cross, ring, dot). Add them from the Affectors panel or by
double-clicking the canvas; drag to move, use the handles to resize and
rotate, `Delete` removes the selected one. They work in Flow Field, Emitter,
Flocking, Bubbles and Brownian Walk, travel in share links and the gallery,
and their outlines are never exported. Code: `src/apps/sketch/engine/affectors.ts`
(a mode opts in with `affectors: true` and calls `env.field.apply()` per particle).

## Keyboard (Sketchbook)

`Space` play/pause · `R` new seed · `Z` step · `S` save PNG · `H` save to
gallery · `X` export ·
`G` GIF · `[` `]` previous/next generator · `1`–`0`, `Q`…`F` jump to a
generator · `Ctrl/Cmd K` command palette · `Ctrl/Cmd B` generator panel ·
`Ctrl/Cmd .` inspector.

## Roadmap

1. **Done:** suite shell, design system, shared toolkit,
   Sketchbook, PWA.
2. **Done:** Cymatica and Nodal (Nodal's physics tables load as a data file).
3. **Done:** Fractal Bloom, and one gallery shared by every tool.
4. **Done:** desktop app with Tauri (native save dialogs, installers built on GitHub).
