// ---------------------------------------------------------------------------
// THE SUITE REGISTRY
// One entry per tool. The home screen, the command palette and the router
// all read this list. A tool is a lazily loaded React component, so the home
// screen never pays for p5, WebGPU shaders or physics tables it isn't using.
// Names are working names: change them here and the whole suite follows.
// ---------------------------------------------------------------------------
import { lazy, type ComponentType, type LazyExoticComponent, type SVGProps } from 'react';
import { IconCymatica, IconFractalBloom, IconNodal, IconSketchbook, IconTessera, IconMorphogen, IconPendula, IconEncore, IconFragment, IconPlaten, IconArbor, IconFacet, IconGlyph, IconStatic, IconChroma } from '../ui/icons';

export type ToolStatus = 'ready' | 'soon';

/** what a tool is for: the rail and the home screen are grouped by this */
export type ToolGroup = 'grow' | 'pattern' | 'sound' | 'type' | 'workshop';
export const GROUPS: { id: ToolGroup; name: string; blurb: string }[] = [
  { id: 'grow', name: 'Grow', blurb: 'Systems that grow, branch and flow' },
  { id: 'pattern', name: 'Pattern', blurb: 'Repeats, cells and line drawings' },
  { id: 'sound', name: 'Sound', blurb: 'Vibration and music made visible' },
  { id: 'type', name: 'Type and image', blurb: 'Words and pictures, transformed' },
  { id: 'workshop', name: 'Workshop', blurb: 'Colour, code and getting it onto paper' },
];

export interface ToolDef {
  id: string;
  name: string;
  tagline: string;
  /** two or three words under the name in the rail */
  short: string;
  group: ToolGroup;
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
    group: 'grow',
    short: '24 generative systems',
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
    group: 'sound',
    short: 'Sound into particles',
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
    group: 'sound',
    short: 'Vibrating plate physics',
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
    group: 'grow',
    short: 'Recursive 3D forms',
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
    group: 'pattern',
    short: 'Seamless repeats',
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
  {
    // working name, not yet confirmed
    id: 'morphogen',
    group: 'grow',
    short: 'Reaction-diffusion',
    Icon: IconMorphogen,
    name: 'Morphogen',
    tagline: 'Turing patterns grown on the GPU',
    description:
      'Reaction-diffusion: two chemicals feed, eat and spread into coral, fingerprints, mazes and cells. Paint with chemicals, blend regimes across the plate, export seamless PNG, contour SVG or video.',
    status: 'ready',
    phase: 6,
    tags: ['WebGL', 'Seamless', 'Plotter-ready SVG'],
    Component: lazy(() => import('../apps/morphogen/MorphogenApp')),
  },
  {
    // working name, not yet confirmed
    id: 'pendula',
    group: 'pattern',
    short: 'Harmonograph lines',
    Icon: IconPendula,
    name: 'Pendula',
    tagline: 'Harmonograph and wave line art',
    description:
      'Swinging pendulums draw with one continuous pen line: Lissajous figures, lateral and rotary harmonographs, and stacked waves. Exports plotter-ready SVG on real paper sizes.',
    status: 'ready',
    phase: 6,
    tags: ['Line art', 'Plotter-ready SVG', 'Paper sizes'],
    Component: lazy(() => import('../apps/pendula/PendulaApp')),
  },
  {
    // working name, not yet confirmed
    id: 'encore',
    group: 'sound',
    short: 'Live audio visuals',
    Icon: IconEncore,
    name: 'Encore',
    tagline: 'Live audio visuals to perform with',
    description:
      'Six scenes that react to your microphone or a track: rings, scopes, ridges, swarms, tunnels and mirrors. Map any control to a MIDI knob, switch scenes from pads, go full screen and record with sound.',
    status: 'ready',
    phase: 6,
    tags: ['Audio', 'MIDI learn', 'Live'],
    Component: lazy(() => import('../apps/encore/EncoreApp')),
  },
  {
    // working name, not yet confirmed
    id: 'fragment',
    group: 'workshop',
    short: 'Shader playground',
    Icon: IconFragment,
    name: 'Fragment',
    tagline: 'Live GPU shaders with sliders',
    description:
      'Write a fragment shader and watch it compile as you type. Comments turn uniforms into sliders, the suite palette and the microphone are built in, Shadertoy code runs as-is, and stills export at print size.',
    status: 'ready',
    phase: 6,
    tags: ['GLSL', 'WebGL', 'Print-size stills'],
    Component: lazy(() => import('../apps/fragment/FragmentApp')),
  },
  {
    // working name, not yet confirmed
    id: 'platen',
    group: 'workshop',
    short: 'Plotter and print prep',
    Icon: IconPlaten,
    name: 'Platen',
    tagline: 'Plotter and print prep',
    description:
      'Turn any piece into clean pen paths on real paper: images become hatching, squiggles, contours or a spiral; SVGs are simplified, joined and reordered to cut pen travel. Layered SVG, one file per pen, or G-code.',
    status: 'ready',
    phase: 6,
    tags: ['Pen plotters', 'Paper sizes', 'G-code'],
    Component: lazy(() => import('../apps/platen/PlatenApp')),
  },
  {
    // working name, not yet confirmed
    id: 'arbor',
    group: 'grow',
    short: 'Trees and plants',
    Icon: IconArbor,
    name: 'Arbor',
    tagline: 'Plants, trees and space-filling curves',
    description:
      'Write an L-system grammar and watch it grow, or let branches race toward scattered leaves. Ferns, oaks, roots, coral, dragon and Hilbert curves, with wind, taper and blossom. Plotter SVG on real paper sizes.',
    status: 'ready',
    phase: 7,
    tags: ['L-systems', 'Growth', 'Plotter-ready SVG'],
    Component: lazy(() => import('../apps/arbor/ArborApp')),
  },
  {
    // working name, not yet confirmed
    id: 'facet',
    group: 'pattern',
    short: 'Cells and mosaics',
    Icon: IconFacet,
    name: 'Facet',
    tagline: 'Voronoi cells, Delaunay meshes and stipples',
    description:
      'Scatter points, relax them and see the cells between them: mosaics, stained glass, low-poly meshes and weighted stipple portraits. Feed it a photo for colour and density. Plotter SVG and PNG.',
    status: 'ready',
    phase: 7,
    tags: ['Voronoi', 'Images', 'Plotter-ready SVG'],
    Component: lazy(() => import('../apps/facet/FacetApp')),
  },
  {
    // working name, not yet confirmed
    id: 'glyph',
    group: 'type',
    short: 'Generative type',
    Icon: IconGlyph,
    name: 'Glyph',
    tagline: 'Generative typography',
    description:
      'Type a word and turn it into halftone dots, hatching, topographic rings, flow lines, sliced waves or a swarm that assembles as you watch. Works with the fonts on your device, offline. Plotter SVG, PNG and video.',
    status: 'ready',
    phase: 7,
    tags: ['Type', 'Animated', 'Plotter-ready SVG'],
    Component: lazy(() => import('../apps/glyph/GlyphApp')),
  },
  {
    // working name, not yet confirmed
    id: 'static',
    group: 'type',
    short: 'Glitch and effects',
    Icon: IconStatic,
    name: 'Static',
    tagline: 'Glitch and image effects',
    description:
      'Stack effects on any picture: pixel sorting, channel shift, datamosh slices, dithering in the suite palettes, halftone, scanlines and grain. Reorder the stack, flicker it live, export full-size PNG.',
    status: 'ready',
    phase: 7,
    tags: ['Images', 'Pixel sort', 'Dither'],
    Component: lazy(() => import('../apps/static/StaticApp')),
  },
  {
    // working name, not yet confirmed
    id: 'chroma',
    group: 'workshop',
    short: 'Palette lab',
    Icon: IconChroma,
    name: 'Chroma',
    tagline: 'Palettes for the whole suite',
    description:
      'Build colour palettes from harmony rules in a perceptual colour space, or pull them from a photo. Lock the colours you like, check contrast, preview on generative art, then add the palette to every Resonance tool or export CSS, JSON and swatch files.',
    status: 'ready',
    phase: 7,
    tags: ['Colour', 'OKLCH', 'Suite palettes'],
    Component: lazy(() => import('../apps/chroma/ChromaApp')),
  },
];

export const getTool = (id: string) => TOOLS.find((t) => t.id === id);
/** the tools in each group, groups in order, tools in registry order */
export const toolsByGroup = () => GROUPS.map((g) => ({ ...g, tools: TOOLS.filter((t) => t.group === g.id) }));
