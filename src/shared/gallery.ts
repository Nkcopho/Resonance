// ---------------------------------------------------------------------------
// THE GALLERY (suite-wide)
// One shelf of favourites for every tool. An item is the tool's share state
// (the same `s` that a share link carries) plus a small thumbnail, so opening
// it is just navigating to /<tool>?s=<state>. Kept in this browser
// (localStorage); export/import moves it between machines.
// ---------------------------------------------------------------------------
import { useSyncExternalStore } from 'react';
import { load, save } from './storage';
import { saveFile, pickFile, stampName } from './files';

export interface GalleryItem {
  id: string;
  /** tool id from suite/tools.ts */
  tool: string;
  name: string;
  /** the tool's share state, as in ?s= */
  s: string;
  /** JPEG data URL, or '' when the tool's canvas could not be read */
  thumb: string;
  /** ms since epoch */
  at: number;
}

const KEY = 'gallery';
const MAX = 60;

let items: GalleryItem[] = sanitize(load<unknown>(KEY, []));
const listeners = new Set<() => void>();

function sanitize(v: unknown): GalleryItem[] {
  if (!Array.isArray(v)) return [];
  return v.filter(
    (x): x is GalleryItem =>
      !!x && typeof x === 'object' && typeof x.id === 'string' && typeof x.tool === 'string' && typeof x.s === 'string',
  ).map((x) => ({ ...x, name: String(x.name || 'Untitled'), thumb: typeof x.thumb === 'string' && x.thumb.startsWith('data:image/') ? x.thumb : '', at: Number(x.at) || Date.now() }));
}

function commit(next: GalleryItem[]) {
  next = next.slice(0, MAX);
  // localStorage has a few MB at most: drop the oldest until it fits
  for (;;) {
    try {
      localStorage.setItem('gas:' + KEY, JSON.stringify(next));
      break;
    } catch {
      if (next.length <= 1) { save(KEY, next); break; }
      next = next.slice(0, -1);
    }
  }
  items = next;
  listeners.forEach((l) => l());
}

export function addToGallery(it: Omit<GalleryItem, 'id' | 'at'>): GalleryItem {
  const item: GalleryItem = { ...it, id: Math.random().toString(36).slice(2, 10), at: Date.now() };
  // saving the same state twice just moves it to the front
  commit([item, ...items.filter((x) => !(x.tool === it.tool && x.s === it.s))]);
  return item;
}

export function removeFromGallery(id: string) {
  commit(items.filter((x) => x.id !== id));
}

export function useGallery(): GalleryItem[] {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => items,
  );
}

export async function exportGallery() {
  const blob = new Blob([JSON.stringify({ resonanceGallery: 1, items }, null, 1)], { type: 'application/json' });
  await saveFile(blob, stampName('resonance_gallery', 'json'));
}

/** merge a gallery file into this one; returns how many items were new */
export async function importGallery(): Promise<number | null> {
  const f = await pickFile('application/json,.json');
  if (!f) return null;
  let incoming: GalleryItem[] = [];
  try {
    const data = JSON.parse(await f.text());
    incoming = sanitize(Array.isArray(data) ? data : data?.items);
  } catch {
    return -1;
  }
  const seen = new Set(items.map((x) => `${x.tool}|${x.s}`));
  const fresh = incoming.filter((x) => !seen.has(`${x.tool}|${x.s}`));
  commit([...items, ...fresh].sort((a, b) => b.at - a.at));
  return fresh.length;
}

/**
 * Small JPEG of a canvas, longest side `size`. Returns '' when the canvas
 * can't be read or comes back empty (a WebGPU/WebGL canvas read outside its
 * frame often does); the gallery then shows the tool's cover art instead.
 */
export function thumbnailOf(src: HTMLCanvasElement | null | undefined, size = 360): string {
  if (!src || !src.width || !src.height) return '';
  try {
    const k = Math.min(1, size / Math.max(src.width, src.height));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(src.width * k));
    c.height = Math.max(1, Math.round(src.height * k));
    const g = c.getContext('2d');
    if (!g) return '';
    g.drawImage(src, 0, 0, c.width, c.height);
    // blank check on a tiny copy: all transparent, or one flat colour
    const p = document.createElement('canvas');
    p.width = p.height = 12;
    const pg = p.getContext('2d', { willReadFrequently: true });
    if (!pg) return '';
    pg.drawImage(c, 0, 0, 12, 12);
    const d = pg.getImageData(0, 0, 12, 12).data;
    let opaque = 0, min = 765, max = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] > 8) opaque++;
      const v = d[i] + d[i + 1] + d[i + 2];
      if (v < min) min = v;
      if (v > max) max = v;
    }
    if (opaque === 0 || max - min < 3) return '';
    // flatten transparency onto white so JPEG doesn't turn it black
    const out = document.createElement('canvas');
    out.width = c.width;
    out.height = c.height;
    const og = out.getContext('2d')!;
    og.fillStyle = '#fff';
    og.fillRect(0, 0, out.width, out.height);
    og.drawImage(c, 0, 0);
    return out.toDataURL('image/jpeg', 0.82);
  } catch {
    return ''; // tainted or lost context
  }
}

/** the biggest visible canvas in a document (the tool's stage) */
export function mainCanvas(doc: Document | null | undefined): HTMLCanvasElement | null {
  if (!doc) return null;
  let best: HTMLCanvasElement | null = null;
  let area = 0;
  doc.querySelectorAll('canvas').forEach((c) => {
    const r = c.getBoundingClientRect();
    const a = r.width * r.height;
    if (a > area) { area = a; best = c; }
  });
  return best;
}
