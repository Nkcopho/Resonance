// ============================================================================
//  STUDIO CONFIG -- THE TWIDDLE BLOCK
//  ---------------------------------------------------------------------------
//  Everything below is a safe default that the UI overrides at runtime.
//  Change values here and hot-reload will pick them up instantly.
//
//  Deeper surgery:
//    src/apps/sketch/engine/palette.ts        -> color palettes
//    src/apps/sketch/engine/shapeTarget.ts    -> the platform-wide guide-shape system
//                                 (built-ins, SVG upload, text tracing, masks)
//    src/apps/sketch/engine/modes/*.ts        -> the twenty-four generative algorithms + their
//                                 slider schemas (add your own there)
//    src/apps/sketch/engine/engine.ts         -> the render loop, resize + capture plumbing
//    src/apps/sketch/engine/exporters.ts      -> PNG / GIF / PNG-sequence writers
// ============================================================================

export const CONFIG = {
  /** canvas backing-store multiplier (2 = supersampled, crisp exports) */
  pixelDensity: 2,

  /** clamp for one frame's real delta-time, in seconds */
  maxFrameTime: 0.05,

  /** fixed dt used by the single-frame "Step" button */
  stepDt: 1 / 60,

  defaultPalette: 'paper' as const,

  /** global transport defaults */
  speed: { min: 0.1, max: 3, step: 0.05, default: 1 },

  /** cursor force applied by flow-field / flocking modes */
  mouse: {
    /** 0..3, matches the sidebar slider */
    strengthDefault: 1,
    radius: 220,
  },

  /** export settings (the export dialog starts from these) */
  capture: {
    gif: {
      fpsOptions: [12, 24, 30],
      defaultFps: 24,
      secondsMin: 1,
      secondsMax: 10,
      defaultSeconds: 3,
      /** fraction of the logical canvas width; 1 = full size */
      scaleOptions: [0.5, 0.75, 1],
      defaultScale: 0.75,
      /** hard safety cap on captured frames */
      maxFrames: 300,
    },
    sequence: {
      fpsOptions: [12, 24, 30],
      defaultFps: 24,
      secondsMin: 1,
      secondsMax: 10,
      defaultSeconds: 3,
      scaleOptions: [0.5, 0.75, 1],
      defaultScale: 0.75,
      maxFrames: 240,
    },
    /** PNG stills are saved at native (2x) resolution, or upscaled */
    stillScales: [1, 2, 4],
    defaultStillScale: 1, // 1 = native 2x supersampled canvas

    /** SVG vector trace (fps/scale unused; redraw modes always capture 1 frame) */
    svg: {
      fpsOptions: [],
      defaultFps: 0,
      secondsMin: 1,
      secondsMax: 8,
      defaultSeconds: 2,
      scaleOptions: [],
      defaultScale: 1,
      maxFrames: 1,
    },

    /** one-click WebM video (MediaRecorder, records at canvas resolution) */
    video: {
      fpsOptions: [24, 30, 60],
      defaultFps: 30,
      secondsMin: 1,
      secondsMax: 15,
      defaultSeconds: 5,
      scaleOptions: [],
      defaultScale: 1,
      maxFrames: 0,
    },
  },
} as const;

export type CaptureKind = 'gif' | 'sequence' | 'svg' | 'video';

export function cfgCapture(kind: CaptureKind) {
  return CONFIG.capture[kind];
}
