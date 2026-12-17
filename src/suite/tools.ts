// ---------------------------------------------------------------------------
// THE SUITE REGISTRY
// One entry per tool. The home screen, the command palette and the router
// all read this list. A tool is a lazily loaded React component, so the home
// screen never pays for p5, WebGPU shaders or physics tables it isn't using.
// Names are working names: change them here and the whole suite follows.
// ---------------------------------------------------------------------------
import { lazy, type ComponentType, type LazyExoticComponent, type SVGProps } from 'react';
import { IconCymatica, IconFractalBloom, IconNodal, IconSketchbook, IconTessera } from '../ui/icons';

export type ToolStatus = 'ready' | 'soon';

export interface ToolDef {
  id: string;
  name: string;
  tagline: string;
  description: string;
  status: ToolStatus;
  /** which build phase brings it into the suite */
  phase: number;
  tags: string[];
  Component?: LazyExoticComponent<ComponentType>;
  /** workspace icon in the left rail */
  Icon: ComponentType<SVGProps<SVGSVGElement> & { size?: number }>;
}

export const TOOLS: ToolDef[] = [
  {
    id: 'sketchbook',
    Icon: IconSketchbook,
    name: 'Sketchbook',
    tagline: '24 generative systems, one canvas',
    description:
      'Flow fields, flocking, slime mould, strange attractors, Penrose tilings and more. Guide any of them with a shape, then export PNG, SVG, GIF or video.',
    status: 'ready',
    phase: 1,
    tags: ['2D', 'Plotter-ready SVG', 'Audio'],
    Component: lazy(() => import('../apps/sketch/SketchApp')),
  },
  {
    id: 'cymatica',
    Icon: IconCymatica,
    name: 'Cymatica',
    tagline: 'Sound made visible as particle art',
    description:
      'Layered frequencies shape sand into Chladni figures across plates, spheres, cubes and 4D forms, rendered on the GPU.',
    status: 'ready',
    phase: 2,
    tags: ['WebGPU', '3D and 4D', 'MIDI'],
    Component: lazy(() => import('../apps/framed/CymaticaApp')),
  },
  {
    id: 'nodal',
    Icon: IconNodal,
    name: 'Nodal',
    tagline: 'An accurate vibrating-plate lab',
    description:
      'Real materials, real resonances. Drive a plate or an acoustic box with tones and watch sand find the nodal lines.',
    status: 'ready',
    phase: 2,
    tags: ['Physics', 'Acoustics'],
    Component: lazy(() => import('../apps/framed/NodalApp')),
  },
  {
    id: 'fractal-bloom',
    Icon: IconFractalBloom,
    name: 'Fractal Bloom',
    tagline: 'Recursive 3D forms that grow with sound',
    description:
      'Layered recursion rules, camera paths and audio-reactive growth, with seamless loop exports.',
    status: 'ready',
    phase: 3,
    tags: ['3D', 'Camera paths', 'Loops'],
    Component: lazy(() => import('../apps/framed/FractalBloomApp')),
  },
  {
    // working name, not yet confirmed
    id: 'tessera',
    Icon: IconTessera,
    name: 'Tessera',
    tagline: 'Seamless patterns from symmetry, stars and tiles',
    description:
      'All 17 wallpaper groups with a motif you can draw into, Islamic star patterns and Truchet tiles. Every pattern exports as a seamless PNG or SVG repeat for textiles and surfaces.',
    status: 'ready',
    phase: 5,
    tags: ['Seamless repeats', 'Plotter-ready SVG', 'Textiles'],
    Component: lazy(() => import('../apps/tessera/TesseraApp')),
  },
];

export const getTool = (id: string) => TOOLS.find((t) => t.id === id);
