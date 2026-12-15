// ---------------------------------------------------------------------------
// Canvas video recording (WebM through MediaRecorder). WebKit, so the macOS
// and Linux desktop apps, may lack WebM: canRecord() says so up front.
// ---------------------------------------------------------------------------
const TYPES = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4'];

export function recordMime(): string | null {
  if (typeof MediaRecorder === 'undefined') return null;
  return TYPES.find((t) => MediaRecorder.isTypeSupported(t)) ?? null;
}
export const canRecord = () => !!recordMime() && typeof HTMLCanvasElement.prototype.captureStream === 'function';

export interface Recording {
  stop(): Promise<Blob | null>;
  readonly started: number;
  readonly ext: string;
}

/** start recording a canvas; optional audio tracks are mixed in */
export function recordCanvas(canvas: HTMLCanvasElement, fps = 60, audio?: MediaStream | null): Recording | null {
  const mime = recordMime();
  if (!mime) return null;
  const stream = canvas.captureStream(fps);
  audio?.getAudioTracks().forEach((t) => stream.addTrack(t));
  const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 14_000_000 });
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  rec.start(250);
  return {
    started: performance.now(),
    ext: mime.startsWith('video/mp4') ? 'mp4' : 'webm',
    stop: () => new Promise((res) => {
      if (rec.state === 'inactive') return res(null);
      rec.onstop = () => {
        stream.getVideoTracks().forEach((t) => t.stop());
        res(chunks.length ? new Blob(chunks, { type: mime.split(';')[0] }) : null);
      };
      rec.stop();
    }),
  };
}

export function canvasToPng(c: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((res) => c.toBlob(res, 'image/png'));
}
