# Resonance

A suite of generative art tools that runs in the browser and on the desktop.
Each tool turns a system (sound, physics, recursion, flow) into images you can
shape, record and export.

| Tool | What it does | Status |
| --- | --- | --- |
| **Sketchbook** | 24 generative systems on one canvas: flow fields, flocking, physarum, attractors, Penrose tilings and more. Guide shapes, PNG / SVG / GIF / video / frame exports. | Ready (phase 1) |
| **Cymatica** | GPU particle art from layered frequencies on plates, spheres, cubes and 4D forms. | Phase 2 |
| **Nodal** | Accurate vibrating-plate and acoustic-box lab. | Phase 2 |
| **Fractal Bloom** | Recursive 3D forms, camera paths and audio-reactive growth. | Phase 3 |

Tool names are working names; change them in `src/suite/tools.ts`.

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
  suite/                   tool registry, suite header, command registry
  home/                    the launcher screen
  ui/                      design system: Ant-style tokens, components,
                           icons, command palette (no UI library at runtime)
  shared/                  toolkit every tool uses: palettes, file saving,
                           share-link codec, router, theme, audio bus,
                           hotkeys, storage, toasts, PWA
  apps/sketch/             Sketchbook
    SketchApp.tsx          the tool's UI
    engine/                p5 render loop + 24 generators ("modes")
```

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

Add an entry to `src/suite/tools.ts` with a lazy `Component`. It appears on the
home screen, in the tool switcher and in the command palette.

## Keyboard (Sketchbook)

`Space` play/pause · `R` new seed · `Z` step · `S` save PNG · `X` export ·
`G` GIF · `[` `]` previous/next generator · `1`–`0`, `Q`…`F` jump to a
generator · `Ctrl/Cmd K` command palette · `Ctrl/Cmd B` generator panel ·
`Ctrl/Cmd .` inspector.

## Roadmap

1. **Foundation** (this): suite shell, design system, shared toolkit,
   Sketchbook, PWA.
2. Bring in Cymatica and Nodal (load Nodal's physics tables as a data file).
3. Bring in Fractal Bloom; shared gallery and presets across tools.
4. Desktop builds with Tauri (native save dialogs, folders, menus).
