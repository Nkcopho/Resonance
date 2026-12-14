# Resonance: notes for contributors and agents

- Stack: Vite + React 19 + TypeScript, no UI library at runtime. UI kit lives
  in `src/ui/` on Ant Design style tokens (`src/ui/tokens.css`); reuse its
  components and CSS variables rather than adding new colours or a library.
- Every tool is a lazy chunk registered in `src/suite/tools.ts`. Shared code
  goes in `src/shared/` (file saving, palettes, share links, audio, theme,
  hotkeys). Don't import one tool from another.
- Save files only through `saveFile()` in `src/shared/files.ts` so the
  desktop shell can swap in native dialogs.
- Render loops stay outside React; React pushes settings into the engine.
- No network calls at runtime: the suite must work offline (PWA precache).
- Check with `npm run typecheck` and `npm run build`.
