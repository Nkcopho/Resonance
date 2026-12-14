// ---------------------------------------------------------------------------
// AUDIO RINGS — audio-reactive radial spectrum
// A radial FFT "ink pen" visualizer: spectrum spokes around a breathing
// base circle, an inner tick ring driven by mids, a treble satellite ring,
// and accent shock rings on detected beats. With the Microphone toggle off
// (or permission denied) a built-in synth drives the scene, so it always
// demos — flip the toggle and the browser will ask for mic access.
// ---------------------------------------------------------------------------
import type { Env, ModeDef } from '../types';
import { audioBus } from '../audio';
import { withAlpha } from '../palette';
import { vec } from '../vector';

const TAU = Math.PI * 2;

/** analyser output buffers (fftSize 1024 -> 512 freq bins / 1024 wave samples) */
const FREQ = new Uint8Array(512);
const WAVE = new Uint8Array(1024);
const WAVE_PTS = 160;

interface Pulse { r: number; age: number }

/** raw values written by the sampler this frame */
let rawBins = new Float32Array(0);
let rawBass = 0, rawMid = 0, rawTreb = 0, rawLevel = 0;
let waveArr = new Float32Array(WAVE_PTS);

/** smoothed values consumed by redraw() */
let smoothBins = new Float32Array(0);
let curBass = 0, curMid = 0, curTreb = 0, curLevel = 0;

let pulses: Pulse[] = [];
let spinA = 0;
let bassEma = 0;
let lastBeat = -1;
let lastMic = false;

function band(freq: Uint8Array, from: number, to: number, sens: number): number {
  let sum = 0;
  for (let i = from; i <= to; i++) sum += freq[i];
  let v = (sum / (to - from + 1) / 255) * sens;
  if (v > 1.25) v = 1.25;
  return v;
}

/** fill the raw frame data from the live analyser */
function sampleMic(p: Record<string, number | boolean>): boolean {
  if (!audioBus.sampleInto(FREQ, WAVE)) return false;
  const sens = p.sensitivity as number;
  rawBass = band(FREQ, 2, 6, sens);     // ~90–280 Hz
  rawMid = band(FREQ, 7, 40, sens);     // ~280–1.9 kHz
  rawTreb = band(FREQ, 41, 160, sens);  // ~1.9–7.5 kHz
  rawLevel = band(FREQ, 2, 160, sens);

  const n = rawBins.length;
  for (let k = 0; k < n; k++) {
    const f = n > 1 ? k / (n - 1) : 0;
    const bin = 2 + Math.round(Math.pow(f, 1.8) * 180); // log-ish spacing
    let v = (FREQ[bin] / 255) * sens;
    if (v > 1.25) v = 1.25;
    rawBins[k] = v;
  }
  const stride = Math.max(1, Math.floor(WAVE.length / WAVE_PTS));
  for (let j = 0; j < WAVE_PTS; j++) {
    waveArr[j] = (WAVE[j * stride] - 128) / 128;
  }
  return true;
}

/** the fallback "demo signal": a kick-ish pulse + evolving pads */
function synthSim(env: Env) {
  const p = env.params;
  const t = env.t;
  const sens = p.sensitivity as number;
  const kick = Math.pow(Math.max(0, Math.sin(t * TAU * 0.55)), 12);
  const mid = 0.3 + 0.22 * Math.sin(t * TAU * 0.23 + 1.3) * (0.5 + 0.5 * Math.sin(t * 0.53));
  const treb = 0.16 + 0.26 * (0.5 + 0.5 * Math.sin(t * TAU * 0.71 + 2.1)) * (0.6 + 0.4 * Math.sin(t * 3.1));
  rawBass = Math.min(1.25, (0.2 + 0.62 * kick + 0.08 * Math.sin(t * 0.9)) * sens);
  rawMid = Math.min(1.25, mid * sens);
  rawTreb = Math.min(1.25, treb * sens);
  rawLevel = Math.min(1.25, (0.24 + 0.4 * kick + 0.3 * mid + 0.2 * treb) * sens);

  const n = rawBins.length;
  for (let k = 0; k < n; k++) {
    const f = n > 1 ? k / (n - 1) : 0;
    const shape =
      Math.pow(1 - f, 1.6) * rawBass * 1.15 +
      Math.pow(f * (1 - f), 0.8) * rawMid * 1.5 +
      Math.pow(f, 1.2) * rawTreb * 1.7;
    const wave = 0.55 + 0.45 * Math.sin(t * (1.3 + f * 5) + k * 0.7);
    rawBins[k] = Math.min(1.25, (0.12 + shape * wave) * 0.9);
  }
  const b = rawBass;
  const m = rawMid;
  for (let j = 0; j < WAVE_PTS; j++) {
    const x = j / (WAVE_PTS - 1);
    waveArr[j] =
      0.35 * Math.sin(TAU * x * 2.5 + t * 6.3) * (0.35 + 0.65 * b) +
      0.18 * Math.sin(TAU * x * 6 + t * 11) * m +
      0.06 * Math.sin(TAU * x * 13 + t * 17);
  }
}

export const audioRings: ModeDef = {
  id: 'audio',
  name: 'Audio Rings',
  blurb: 'Radial spectrum that listens — microphone in, or a built-in synth demo signal. Beat pulses fire accent rings.',
  interaction: 'view',
  schema: [
    { key: 'mic', label: 'Microphone', type: 'toggle', default: false, hint: 'ask for mic access; scene falls back to a synth' },
    { key: 'sensitivity', label: 'Sensitivity', type: 'slider', min: 0.4, max: 3, step: 0.05, default: 1.3, randMin: 1, randMax: 2 },
    { key: 'reactivity', label: 'Reactivity', type: 'slider', min: 0.3, max: 3, step: 0.05, default: 1.2, randMin: 0.8, randMax: 2 },
    { key: 'ringCount', label: 'Spectrum spokes', type: 'slider', min: 24, max: 180, step: 4, default: 96, randMin: 48, randMax: 144 },
    { key: 'baseRadius', label: 'Base radius', type: 'slider', min: 0.08, max: 0.3, step: 0.005, default: 0.16, randMin: 0.12, randMax: 0.22 },
    { key: 'spin', label: 'Spin', type: 'slider', min: -1, max: 1, step: 0.02, default: 0.12, randMin: -0.4, randMax: 0.4 },
    { key: 'beatSens', label: 'Beat trigger', type: 'slider', min: 0.5, max: 2, step: 0.05, default: 1, randMin: 0.8, randMax: 1.5 },
    { key: 'showWave', label: 'Waveform', type: 'toggle', default: true },
    { key: 'thickness', label: 'Stroke', type: 'slider', min: 0.4, max: 3, step: 0.1, default: 1, randMin: 0.6, randMax: 1.6 },
  ],

  setup() {
    rawBins = new Float32Array(0);
    smoothBins = new Float32Array(0);
    pulses = [];
    curBass = curMid = curTreb = curLevel = 0;
    rawBass = rawMid = rawTreb = rawLevel = 0;
    bassEma = 0;
    lastBeat = -1;
    spinA = 0;
    // mic toggle stays as the user left it; handled on the next step()
  },

  step(env: Env) {
    const p = env.params;
    const dt = Math.min(env.dt, 0.05);

    // mic toggle edge detection -> request / release (async, status shown live)
    const wantMic = p.mic === true;
    if (wantMic !== lastMic) {
      lastMic = wantMic;
      if (wantMic) void audioBus.requestMic();
      else audioBus.releaseMic();
    }

    const n = p.ringCount as number;
    if (rawBins.length !== n) {
      rawBins = new Float32Array(n);
      smoothBins = new Float32Array(n);
      rawBins.fill(0);
      smoothBins.fill(0);
    }

    if (!sampleMic(p)) synthSim(env);

    // smooth toward the fresh frame (frame-rate independent)
    const reactivity = p.reactivity as number;
    const kE = 1 - Math.exp(-dt * 10 * reactivity);
    const kB = 1 - Math.exp(-dt * 18 * reactivity);
    curBass += (rawBass - curBass) * kE;
    curMid += (rawMid - curMid) * kE;
    curTreb += (rawTreb - curTreb) * kE;
    curLevel += (rawLevel - curLevel) * kE;
    for (let k = 0; k < n; k++) smoothBins[k] += (rawBins[k] - smoothBins[k]) * kB;

    spinA += dt * (p.spin as number);

    // beat detection: sharp rise of bass above its slow average
    bassEma += (curBass - bassEma) * (1 - Math.exp(-dt * 2.2));
    const factor = 1.6 - 0.3 * (p.beatSens as number);
    if (curBass > bassEma * factor + 0.03 && curBass > 0.28 && env.t - lastBeat > 0.24) {
      lastBeat = env.t;
      const r0 = env.minDim * ((p.baseRadius as number) + 0.02);
      pulses.push({ r: r0, age: 0 });
      if (pulses.length > 10) pulses.shift();
    }
    for (const pu of pulses) {
      pu.age += dt;
      pu.r += dt * env.minDim * 0.35;
    }
    pulses = pulses.filter((pu) => pu.age < 1.5);
  },

  redraw(env: Env) {
    const { s, palette, w, h, minDim } = env;
    const p = env.params;
    const cx = w / 2;
    const cy = h / 2;
    const th = p.thickness as number;
    const R0 = minDim * ((p.baseRadius as number) + curBass * 0.09);
    const n = smoothBins.length;

    s.strokeCap('round');
    s.noFill();

    // base circle (breathes with bass)
    s.stroke(withAlpha(palette.ink, 0.85));
    s.strokeWeight(th);
    s.circle(cx, cy, R0 * 2);
    vec.circle(cx, cy, R0, 0);

    // spectrum spokes; the loudest spoke wears the accent
    let maxK = 0;
    for (let k = 1; k < n; k++) if (smoothBins[k] > smoothBins[maxK]) maxK = k;
    for (let k = 0; k < n; k++) {
      const ang = (k / n) * TAU + spinA;
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      const len = 2 + smoothBins[k] * minDim * 0.16;
      const hot = k === maxK;
      s.stroke(hot ? palette.accent : palette.ink);
      s.strokeWeight(hot ? th * 1.6 : th);
      s.line(cx + ca * R0, cy + sa * R0, cx + ca * (R0 + len), cy + sa * (R0 + len));
      vec.seg(cx + ca * R0, cy + sa * R0, cx + ca * (R0 + len), cy + sa * (R0 + len), hot ? 1 : 0);
    }

    // inner tick ring (mids), counter-rotating
    const ti = 60;
    const ri = R0 * 0.6;
    const tickLen = 2 + curMid * 9;
    s.stroke(withAlpha(palette.ink, 0.7));
    s.strokeWeight(Math.max(0.6, th * 0.8));
    for (let i = 0; i < ti; i++) {
      const ang = (i / ti) * TAU - spinA * 1.7 + curMid * 1.2;
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      s.line(cx + ca * ri, cy + sa * ri, cx + ca * (ri - tickLen), cy + sa * (ri - tickLen));
      vec.seg(cx + ca * ri, cy + sa * ri, cx + ca * (ri - tickLen), cy + sa * (ri - tickLen), 0);
    }

    // treble satellite ring
    const ro = R0 * 1.5 + curTreb * minDim * 0.03;
    s.stroke(withAlpha(palette.ink, 0.5));
    s.strokeWeight(Math.max(0.5, th * 0.7));
    s.circle(cx, cy, ro * 2);
    vec.circle(cx, cy, ro, 0);
    const to = 24;
    for (let i = 0; i < to; i++) {
      const ang = (i / to) * TAU + spinA * 0.6;
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      const l = 3 + curTreb * 8;
      s.line(cx + ca * ro, cy + sa * ro, cx + ca * (ro + l), cy + sa * (ro + l));
      vec.seg(cx + ca * ro, cy + sa * ro, cx + ca * (ro + l), cy + sa * (ro + l), 0);
    }

    // beat shock rings (accent, fading)
    for (const pu of pulses) {
      const k = 1 - pu.age / 1.5;
      s.stroke(withAlpha(palette.accent, k * k * 0.85));
      s.strokeWeight(th * 1.2);
      s.circle(cx, cy, pu.r * 2);
      vec.circle(cx, cy, pu.r, 1);
    }

    // waveform horizon
    if (p.showWave as boolean) {
      const halfW = w * 0.35;
      const y0 = cy + minDim * 0.36;
      const amp = minDim * 0.09 * (0.25 + curLevel);
      s.stroke(withAlpha(palette.ink, 0.8));
      s.strokeWeight(th);
      s.noFill();
      s.beginShape();
      if (vec.active) {
        const wp: number[] = [];
        for (let j = 0; j < WAVE_PTS; j++) {
          const x = cx - halfW + (j / (WAVE_PTS - 1)) * halfW * 2;
          const y = y0 + waveArr[j] * amp;
          s.vertex(x, y);
          wp.push(x, y);
        }
        vec.poly(wp, 0);
      } else {
        for (let j = 0; j < WAVE_PTS; j++) {
          const x = cx - halfW + (j / (WAVE_PTS - 1)) * halfW * 2;
          s.vertex(x, y0 + waveArr[j] * amp);
        }
      }
      s.endShape();
    }

    // center dot
    s.noStroke();
    s.fill(palette.ink);
    s.circle(cx, cy, 3 + curBass * 10);
    vec.circle(cx, cy, (3 + curBass * 10) / 2, 0, true);

    // audio source status (bottom-left, tiny)
    const label =
      audioBus.status === 'mic' ? 'MIC'
      : audioBus.status === 'denied' ? 'MIC DENIED — SIM'
      : audioBus.status === 'requesting' ? 'CONNECTING…'
      : 'SIM';
    s.fill(withAlpha(palette.ink, 0.65));
    s.textFont('monospace');
    s.textSize(11);
    s.text(`AUDIO ${label}`, 14, h - 12);
  },

  renderStyle() {
    return 'redraw';
  },
};
