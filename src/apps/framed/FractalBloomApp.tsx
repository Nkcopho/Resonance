// Fractal Bloom: Recurse Studio 3D (recursive forms, camera paths, loops),
// hosted in a frame. Imported by scripts/import-recurse.mjs.
import { ToolFrame, type FrameAction } from '../../suite/ToolFrame';

const ACTIONS: FrameAction[] = [
  { id: 'play', label: 'Animate or pause', target: 'play', keywords: 'motion turntable play' },
  { id: 'random', label: 'Randomize', target: 'rnd', keywords: 'mutate new seed dice' },
  { id: 'undo', label: 'Undo', target: 'undo' },
  { id: 'redo', label: 'Redo', target: 'redo' },
  { id: 'png', label: 'Export PNG (2×)', target: 'png', keywords: 'save image still' },
  { id: 'svg', label: 'Export SVG', target: 'svg', keywords: 'vector plotter' },
  { id: 'rec', label: 'Record 6 seconds of video', target: 'rec', keywords: 'webm movie capture' },
  { id: 'loop', label: 'Export seamless loop (WebM)', target: 'loopWebm', keywords: 'video loop' },
  { id: 'loopzip', label: 'Export loop as PNG frames (ZIP)', target: 'loopZip', keywords: 'sequence frames zip' },
  { id: 'keyframe', label: 'Add camera keyframe', target: 'addKf', keywords: 'camera path' },
  { id: 'layer', label: 'Add layer', target: 'addL' },
  { id: 'mic', label: 'Listen to the microphone', target: 'auMic', keywords: 'audio reactive sound' },
  { id: 'frame', label: 'Frame everything', target: 'vFrame', keywords: 'fit view camera' },
  { id: 'share', label: 'Copy share link', target: 'link', keywords: 'url' },
];

const nameOf = (doc: Document | null) => {
  const sel = doc?.getElementById('preset') as HTMLSelectElement | null;
  const opt = sel?.selectedOptions?.[0]?.textContent?.trim();
  return opt && !/^(custom|—|-)/i.test(opt) ? opt : '';
};

export default function FractalBloomApp() {
  return <ToolFrame toolId="fractal-bloom" title="Fractal Bloom" actions={ACTIONS} shareTarget="link" galleryName={nameOf} panels={{ left: 'Scene and audio', right: 'Properties' }} />;
}
