// Nodal: the Chladni Physics Lab (plate + acoustic box), hosted in a frame.
import { ToolFrame, type FrameAction } from '../../suite/ToolFrame';

const ACTIONS: FrameAction[] = [
  { id: 'scatter', label: 'Scatter sand again', target: 'shake', keywords: 'shake reset' },
  { id: 'png', label: 'Export PNG', target: 'png', keywords: 'save image still' },
  { id: 'share', label: 'Copy share link', target: 'share', keywords: 'url' },
  { id: 'sound', label: 'Toggle sound', target: 'snd', keywords: 'audio' },
  { id: 'tone', label: 'Add drive tone', target: 'add' },
  { id: 'plate', label: 'Vibrating plate', target: 'tPlate' },
  { id: 'box', label: 'Acoustic box (3D)', target: 'tBox', keywords: 'levitation beads' },
  { id: 'centre', label: 'Centre the driver', target: 'dctr' },
];

export default function NodalApp() {
  return <ToolFrame toolId="nodal" title="Nodal" actions={ACTIONS} panels={{ right: 'Settings panel' }} />;
}
