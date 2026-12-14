// ---------------------------------------------------------------------------
// FILE SAVING (suite-wide)
// Every tool saves through saveFile(). In the browser that is an anchor
// download; a desktop shell (Tauri) registers its own saver with
// setFileSaver() so every tool gets native save dialogs at once.
// ---------------------------------------------------------------------------
/** resolves false when the person cancelled (e.g. closed a native save dialog) */
export type FileSaver = (blob: Blob, name: string) => Promise<boolean>;

let customSaver: FileSaver | null = null;

export function setFileSaver(fn: FileSaver | null) {
  customSaver = fn;
}

/** true when we run inside a sandboxed frame that silently blocks downloads */
export function downloadsLikelyBlocked(): boolean {
  if (customSaver) return false;
  try {
    return window.self !== window.top && !('showSaveFilePicker' in window);
  } catch {
    return true;
  }
}

function anchorDownload(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Safari needs the URL alive for a moment after the click
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/** Save a file. Resolves false if the person cancelled the save dialog. */
export async function saveFile(blob: Blob, name: string): Promise<boolean> {
  if (customSaver) return customSaver(blob, name);
  anchorDownload(blob, name);
  return true;
}

/** Read a user-picked file as text (SVG, JSON presets ...). */
export function pickFile(accept: string): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.click();
  });
}

/** timestamped, filesystem-safe file name: sketch_flow_20261214-1130.png */
export function stampName(prefix: string, ext: string): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  const ts = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
  return `${prefix.replace(/[^a-z0-9_-]+/gi, '_')}_${ts}.${ext}`;
}
