// ---------------------------------------------------------------------------
// Inline line icons (16px grid, 1.6 stroke). Tiny, themeable via
// currentColor, no icon font or extra request.
// ---------------------------------------------------------------------------
import type { SVGProps } from 'react';

type P = SVGProps<SVGSVGElement> & { size?: number };

function I({ size = 16, children, ...rest }: P & { children: React.ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...rest}
    >
      {children}
    </svg>
  );
}

export const IconPlay = (p: P) => <I {...p}><path d="M5 3.5v9l7-4.5z" fill="currentColor" /></I>;
export const IconPause = (p: P) => <I {...p}><path d="M5.5 3.5v9M10.5 3.5v9" strokeWidth={2} /></I>;
export const IconStep = (p: P) => <I {...p}><path d="M4 3.5v9l6-4.5zM12 3.5v9" /></I>;
export const IconReset = (p: P) => <I {...p}><path d="M3 8a5 5 0 1 0 1.5-3.6M3 2.5v2.5h2.5" /></I>;
export const IconDice = (p: P) => (
  <I {...p}>
    <rect x="2.5" y="2.5" width="11" height="11" rx="2.5" />
    <circle cx="5.5" cy="5.5" r=".6" fill="currentColor" />
    <circle cx="10.5" cy="10.5" r=".6" fill="currentColor" />
    <circle cx="8" cy="8" r=".6" fill="currentColor" />
  </I>
);
export const IconShare = (p: P) => <I {...p}><path d="M6.5 9.5l3-3M7 4.5l1.3-1.3a2.6 2.6 0 0 1 3.7 3.7L10.7 8.2M9 11.5l-1.3 1.3a2.6 2.6 0 0 1-3.7-3.7L5.3 7.8" /></I>;
export const IconDownload = (p: P) => <I {...p}><path d="M8 2.5v8M4.5 7L8 10.5 11.5 7M3 13.5h10" /></I>;
export const IconUpload = (p: P) => <I {...p}><path d="M8 10.5v-8M4.5 6L8 2.5 11.5 6M3 13.5h10" /></I>;
export const IconSearch = (p: P) => <I {...p}><circle cx="7" cy="7" r="4.5" /><path d="M10.5 10.5L13.5 13.5" /></I>;
export const IconSun = (p: P) => <I {...p}><circle cx="8" cy="8" r="2.8" /><path d="M8 1.5v1.5M8 13v1.5M1.5 8H3M13 8h1.5M3.4 3.4l1 1M11.6 11.6l1 1M3.4 12.6l1-1M11.6 4.4l1-1" /></I>;
export const IconMoon = (p: P) => <I {...p}><path d="M13 9.5A5.5 5.5 0 0 1 6.5 3a5.5 5.5 0 1 0 6.5 6.5z" /></I>;
export const IconAuto = (p: P) => <I {...p}><circle cx="8" cy="8" r="5.5" /><path d="M8 2.5v11A5.5 5.5 0 0 0 8 2.5z" fill="currentColor" /></I>;
export const IconGrid = (p: P) => <I {...p}><rect x="2.5" y="2.5" width="4.5" height="4.5" rx="1" /><rect x="9" y="2.5" width="4.5" height="4.5" rx="1" /><rect x="2.5" y="9" width="4.5" height="4.5" rx="1" /><rect x="9" y="9" width="4.5" height="4.5" rx="1" /></I>;
export const IconPanelLeft = (p: P) => <I {...p}><rect x="2" y="2.5" width="12" height="11" rx="2" /><path d="M6 2.5v11" /></I>;
export const IconPanelRight = (p: P) => <I {...p}><rect x="2" y="2.5" width="12" height="11" rx="2" /><path d="M10 2.5v11" /></I>;
export const IconCommand = (p: P) => <I {...p}><path d="M6 6V4.5A1.5 1.5 0 1 0 4.5 6H11.5A1.5 1.5 0 1 0 10 4.5V11.5A1.5 1.5 0 1 0 11.5 10H4.5A1.5 1.5 0 1 0 6 11.5z" /></I>;
export const IconClose = (p: P) => <I {...p}><path d="M4 4l8 8M12 4l-8 8" /></I>;
export const IconChevron = (p: P) => <I {...p}><path d="M6 4l4 4-4 4" /></I>;
export const IconCheck = (p: P) => <I {...p}><path d="M3 8.5l3 3 7-7" /></I>;
export const IconImage = (p: P) => <I {...p}><rect x="2" y="2.5" width="12" height="11" rx="2" /><circle cx="6" cy="6.5" r="1.2" /><path d="M2.5 12l3.5-3.5 3 3 2-2 2.5 2.5" /></I>;
export const IconFilm = (p: P) => <I {...p}><rect x="2" y="3" width="12" height="10" rx="2" /><path d="M5 3v10M11 3v10M2 6.5h3M11 6.5h3M2 9.5h3M11 9.5h3" /></I>;
export const IconVector = (p: P) => <I {...p}><path d="M3 12.5C5 6 8 4 13 3.5" /><rect x="1.5" y="11" width="3" height="3" rx=".5" /><rect x="11.5" y="2" width="3" height="3" rx=".5" /></I>;
export const IconLayers = (p: P) => <I {...p}><path d="M8 2.5l5.5 3L8 8.5 2.5 5.5zM2.5 8.5L8 11.5l5.5-3M2.5 11L8 14l5.5-3" /></I>;
export const IconCursor = (p: P) => <I {...p}><path d="M3.5 2.5l9 4-4 1.5-1.5 4z" /></I>;
export const IconShape = (p: P) => <I {...p}><path d="M8 2l1.8 3.8 4.2.5-3.1 2.9.8 4.1L8 11.3 4.3 13.3l.8-4.1L2 6.3l4.2-.5z" /></I>;
export const IconPalette = (p: P) => <I {...p}><path d="M8 2a6 6 0 1 0 0 12c1 0 1.3-.7 1-1.4-.4-.9.2-1.6 1.1-1.6H12a2 2 0 0 0 2-2A6 6 0 0 0 8 2z" /><circle cx="5" cy="7" r=".7" fill="currentColor" /><circle cx="7.5" cy="4.8" r=".7" fill="currentColor" /><circle cx="10.5" cy="5.5" r=".7" fill="currentColor" /></I>;
export const IconSliders = (p: P) => <I {...p}><path d="M2.5 4.5h6M11.5 4.5h2M2.5 11.5h2M7.5 11.5h6" /><circle cx="10" cy="4.5" r="1.5" /><circle cx="6" cy="11.5" r="1.5" /></I>;
export const IconSpeed = (p: P) => <I {...p}><path d="M2.5 11a5.5 5.5 0 1 1 11 0M8 11l3-3.5" /></I>;
export const IconMic = (p: P) => <I {...p}><rect x="6" y="2" width="4" height="7.5" rx="2" /><path d="M3.5 8a4.5 4.5 0 0 0 9 0M8 12.5V14" /></I>;
export const IconInfo = (p: P) => <I {...p}><circle cx="8" cy="8" r="6" /><path d="M8 7.2v4M8 5v.1" /></I>;
export const IconKeyboard = (p: P) => <I {...p}><rect x="1.5" y="4" width="13" height="8" rx="1.5" /><path d="M4 6.5h.01M6.5 6.5h.01M9 6.5h.01M11.5 6.5h.01M5 9.5h6" /></I>;
export const IconArrowLeft = (p: P) => <I {...p}><path d="M13 8H3M7 4L3 8l4 4" /></I>;
export const IconStar = (p: P) => <I {...p}><path d="M8 2l1.8 3.8 4.2.5-3.1 2.9.8 4.1L8 11.3 4.3 13.3l.8-4.1L2 6.3l4.2-.5z" /></I>;
export const IconExternal = (p: P) => <I {...p}><path d="M9 2.5h4.5V7M13.5 2.5L7 9M11.5 9.5v3a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1h3" /></I>;

// ---- workspace icons (one per tool) ----
export const IconHome = (p: P) => <I {...p}><path d="M2.5 7.5L8 3l5.5 4.5M4 6.5V13h3v-3.5h2V13h3V6.5" /></I>;
export const IconSketchbook = (p: P) => <I {...p}><path d="M2.5 11.5c2-5 4-6 5.5-3s3.5 2 5.5-4" /><path d="M2.5 13.5h11" /></I>;
export const IconCymatica = (p: P) => (
  <I {...p}>
    <circle cx="8" cy="8" r="5.5" />
    <path d="M4.2 4.2l7.6 7.6M11.8 4.2L4.2 11.8" />
  </I>
);
export const IconNodal = (p: P) => (
  <I {...p}>
    <rect x="2.5" y="2.5" width="11" height="11" rx="2" />
    <path d="M5 8c1.5-2.5 4.5-2.5 6 0M5 8c1.5 2.5 4.5 2.5 6 0" />
  </I>
);
export const IconFractalBloom = (p: P) => (
  <I {...p}>
    <path d="M8 13.5V8M8 8L4.5 4.5M8 8l3.5-3.5M4.5 4.5L3 5.5M4.5 4.5L4 2.5M11.5 4.5L13 5.5M11.5 4.5l.5-2" />
  </I>
);
export const IconCollapse = (p: P) => <I {...p}><path d="M10 4L6 8l4 4M3 2.5v11" /></I>;
export const IconExpand = (p: P) => <I {...p}><path d="M6 4l4 4-4 4M13 2.5v11" /></I>;
export const IconTessera = (p: P) => (
  <I {...p}>
    <rect x="2.5" y="2.5" width="11" height="11" rx="1.5" />
    <path d="M2.5 8A5.5 5.5 0 0 0 8 2.5M8 13.5A5.5 5.5 0 0 1 13.5 8" />
  </I>
);
export const IconPencil = (p: P) => <I {...p}><path d="M10.5 2.5l3 3-8 8H2.5v-3zM9 4l3 3" /></I>;
export const IconUndo = (p: P) => <I {...p}><path d="M5.5 3L2.5 6l3 3M2.5 6H10a3.5 3.5 0 0 1 0 7H7" /></I>;
export const IconAffector = (p: P) => <I {...p}><circle cx="8" cy="8" r="2" /><path d="M8 2.5a5.5 5.5 0 0 1 5.5 5.5M13.5 8l-1.5-1.3M13.5 8l1-1.6M8 13.5A5.5 5.5 0 0 1 2.5 8M2.5 8l1.5 1.3M2.5 8l-1 1.6" /></I>;
export const IconTrash = (p: P) => <I {...p}><path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5" /></I>;
export const IconMorphogen = (p: P) => (
  <I {...p}>
    <path d="M2.5 5.5c2-2 3.5 1 5.5-1s3.5-1 5.5 0M2.5 10.5c2-2 3.5 1 5.5-1s3.5-1 5.5 0" />
    <circle cx="5" cy="13" r="1" /><circle cx="11" cy="3" r="1" />
  </I>
);
export const IconPendula = (p: P) => (
  <I {...p}>
    <path d="M8 2.5c4 0 5.5 2.5 5.5 5.5S11 13.5 8 13.5 2.5 11 2.5 8 5 4.5 8 4.5s3.5 1.5 3.5 3.5S10 11.5 8 11.5 4.5 10 4.5 8 6 6.5 8 6.5" />
  </I>
);
export const IconEncore = (p: P) => (
  <I {...p}>
    <path d="M2.5 9.5v-3M5 11.5v-7M7.5 13v-10M10 11v-6M12.5 9.5v-3" />
  </I>
);
export const IconFragment = (p: P) => (
  <I {...p}>
    <rect x="2.5" y="2.5" width="11" height="11" rx="2" />
    <path d="M6 6.5L4.5 8 6 9.5M10 6.5l1.5 1.5L10 9.5M8.7 5.5l-1.4 5" />
  </I>
);
export const IconCode = (p: P) => <I {...p}><path d="M5.5 4.5L2 8l3.5 3.5M10.5 4.5L14 8l-3.5 3.5" /></I>;
export const IconPlaten = (p: P) => (
  <I {...p}>
    <rect x="3" y="2" width="10" height="12" rx="1" />
    <path d="M5.5 10.5c1-3 2-3 2.5-1s1.5 2 2.5-1.5M8 2v3.5" />
  </I>
);
export const IconArbor = (p: P) => (
  <I {...p}>
    <path d="M8 14.5V8M8 10.5 4.5 7M8 8.5l3.5-3.5M4.5 7 3 4.5M4.5 7 6 4M11.5 5 10.5 2.5M11.5 5l2-1.5M8 8V5.5" />
  </I>
);
export const IconFacet = (p: P) => (
  <I {...p}>
    <path d="M2.5 2.5h11v11h-11zM2.5 7 6.5 6l2-3.5M6.5 6l1.5 4 5.5-1.5M8 10l-2 3.5M8 10l-5.5 1" />
  </I>
);
export const IconGlyph = (p: P) => (
  <I {...p}>
    <path d="M3 13 7 3h2l4 10M4.6 9.5h6.8" />
    <path d="M2 6h1.5M12.5 6H14" strokeWidth={1.2} />
  </I>
);
export const IconStatic = (p: P) => (
  <I {...p}>
    <path d="M2.5 3.5h7M5 6h8.5M2.5 8.5h5M6.5 11h7M2.5 13.5h9" />
  </I>
);
export const IconChroma = (p: P) => (
  <I {...p}>
    <circle cx="6" cy="6" r="3.5" />
    <circle cx="10" cy="6" r="3.5" />
    <circle cx="8" cy="10" r="3.5" />
  </I>
);
export const IconRedo = (p: P) => <I {...p}><path d="M10.5 3l3 3-3 3M13.5 6H6a3.5 3.5 0 0 0 0 7h3" /></I>;
export const IconEraser = (p: P) => <I {...p}><path d="M6 13.5h7.5M9.5 2.8l3.7 3.7a1 1 0 0 1 0 1.4L7.6 13.5H5L2.8 11.3a1 1 0 0 1 0-1.4l5.3-5.3z" /><path d="M5.6 6.4l4 4" /></I>;
export const IconBlank = (p: P) => <I {...p}><path d="M9.5 2.5H4.5a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h7a1 1 0 0 0 1-1V5.5z" /><path d="M9.5 2.5v3h3M8 7.5v4M6 9.5h4" /></I>;
export const IconLock = (p: P) => <I {...p}><rect x="3.5" y="7" width="9" height="6.5" rx="1.5" /><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" /></I>;
export const IconUnlock = (p: P) => <I {...p}><rect x="3.5" y="7" width="9" height="6.5" rx="1.5" /><path d="M5.5 7V5a2.5 2.5 0 0 1 4.9-.7" /></I>;
export const IconVary = (p: P) => <I {...p}><path d="M2.5 4.5h2.2c1.4 0 2.2.7 3 2l1.6 3c.7 1.3 1.6 2 3 2h1.2M2.5 11.5h2.2c.9 0 1.6-.3 2.2-.9M9.1 5.4c.6-.6 1.3-.9 2.2-.9h1.2M11.5 2.8l1.7 1.7-1.7 1.7M11.5 9.8l1.7 1.7-1.7 1.7" /></I>;
export const IconLine = (p: P) => <I {...p}><path d="M3.5 12.5l9-9" /><circle cx="3.5" cy="12.5" r="1.2" /><circle cx="12.5" cy="3.5" r="1.2" /></I>;
