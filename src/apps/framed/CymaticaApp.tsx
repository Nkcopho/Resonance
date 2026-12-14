// Cymatica: Chladni Studio 5's WebGPU particle engine, hosted in a frame.
import { ToolFrame, type FrameAction } from '../../suite/ToolFrame';

const ACTIONS: FrameAction[] = [
  { id: 'scatter', label: 'Scatter particles again', target: 'shake', keywords: 'shake reset sand' },
  { id: 'png', label: 'Export PNG', target: 'png', keywords: 'save image still' },
  { id: 'rec', label: 'Record video', target: 'rec', keywords: 'webm mp4' },
  { id: 'share', label: 'Copy share link', target: 'share', keywords: 'url' },
  { id: 'rot', label: 'Pause or resume rotation', target: 'pauseRot' },
  { id: 'rip', label: 'Freeze or resume ripples', target: 'pauseRip' },
  { id: 'sound', label: 'Toggle sound', target: 'snd', keywords: 'audio' },
  { id: 'mic', label: 'Microphone drives layer 1', target: 'mic', keywords: 'audio input' },
  { id: 'layer', label: 'Add frequency layer', target: 'add' },
];

export default function CymaticaApp() {
  return <ToolFrame toolId="cymatica" title="Cymatica" actions={ACTIONS} panels={{ left: 'Scene and layers', right: 'Look and control' }} />;
}
