// ---------------------------------------------------------------------------
// Bringing pictures into a tool: open, drop or paste an image, then read it
// back as pixels at a size the tool can afford. Nothing leaves the device.
// ---------------------------------------------------------------------------
import { useEffect, useRef } from 'react';
import { pickFile } from './files';

export interface Picture { name: string; bitmap: ImageBitmap | HTMLImageElement; w: number; h: number }

export async function decodePicture(blob: Blob, name = 'image'): Promise<Picture | null> {
  try {
    if (typeof createImageBitmap === 'function') {
      const bmp = await createImageBitmap(blob);
      return { name, bitmap: bmp, w: bmp.width, h: bmp.height };
    }
  } catch { /* fall through to <img> (older WebKit) */ }
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return { name, bitmap: img, w: img.naturalWidth, h: img.naturalHeight };
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function openPicture(): Promise<Picture | null> {
  const f = await pickFile('image/png,image/jpeg,image/webp,image/gif,image/avif');
  return f ? decodePicture(f, f.name.replace(/\.[^.]+$/, '')) : null;
}

/** the picture's pixels, scaled so the long side is at most `max` */
export function pictureData(p: Picture, max: number): ImageData {
  const k = Math.min(1, max / Math.max(p.w, p.h));
  const w = Math.max(1, Math.round(p.w * k)), h = Math.max(1, Math.round(p.h * k));
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(p.bitmap as CanvasImageSource, 0, 0, w, h);
  return ctx.getImageData(0, 0, w, h);
}

/** 0 white .. 1 black, from ImageData */
export function darkness(d: ImageData): Float32Array {
  const out = new Float32Array(d.width * d.height);
  const a = d.data;
  for (let i = 0, j = 0; i < out.length; i++, j += 4) {
    const l = (0.2126 * a[j] + 0.7152 * a[j + 1] + 0.0722 * a[j + 2]) / 255;
    out[i] = 1 - (l * a[j + 3]) / 255 - (1 - a[j + 3] / 255);
  }
  return out;
}

/** while mounted: dropping or pasting an image anywhere hands it to `onPicture` */
export function usePictureDrop(onPicture: (p: Picture) => void, enabled = true) {
  const cb = useRef(onPicture);
  cb.current = onPicture;
  useEffect(() => {
    if (!enabled) return;
    const take = async (f: File | null | undefined) => {
      if (!f || !f.type.startsWith('image/')) return false;
      const p = await decodePicture(f, f.name.replace(/\.[^.]+$/, '') || 'pasted');
      if (p) cb.current(p);
      return !!p;
    };
    const over = (e: DragEvent) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); };
    const drop = (e: DragEvent) => {
      const f = e.dataTransfer?.files?.[0];
      if (f && f.type.startsWith('image/')) { e.preventDefault(); void take(f); }
    };
    const paste = (e: ClipboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      const item = [...(e.clipboardData?.items ?? [])].find((i) => i.type.startsWith('image/'));
      if (item) { e.preventDefault(); void take(item.getAsFile()); }
    };
    window.addEventListener('dragover', over);
    window.addEventListener('drop', drop);
    window.addEventListener('paste', paste);
    return () => {
      window.removeEventListener('dragover', over);
      window.removeEventListener('drop', drop);
      window.removeEventListener('paste', paste);
    };
  }, [enabled]);
}
