// ---------------------------------------------------------------------------
// Sound features for Encore, read once per frame from the suite's audio bus
// (microphone or a playing file). Without a source, a built-in demo signal
// keeps the visuals moving, so the tool works offline and with no
// permissions.
// ---------------------------------------------------------------------------
import { audioBus } from '../../shared/audio';

export interface Features {
  /** 0..1 spectrum, 128 log-spaced bands */
  spec: Float32Array;
  /** −1..1 waveform, 512 samples */
  wave: Float32Array;
  level: number;
  bass: number;
  mid: number;
  treble: number;
  /** true on the frame a beat lands */
  beat: boolean;
  /** 1 at a beat, decays to 0 */
  pulse: number;
  live: boolean;
}

const BANDS = 128;

export function createAnalyser() {
  const freq = new Uint8Array(512);
  const wave = new Uint8Array(1024);
  const f: Features = { spec: new Float32Array(BANDS), wave: new Float32Array(512), level: 0, bass: 0, mid: 0, treble: 0, beat: false, pulse: 0, live: false };
  let avg = 0.2;
  let lastBeat = 0;

  const demo = (t: number) => {
    // a 120 bpm kick, a wandering bass line and shimmering highs
    const beatT = (t * 2) % 1;
    const kick = Math.exp(-beatT * 9);
    const bassNote = 55 * [1, 1, 1.5, 1.335][Math.floor(t / 2) % 4];
    for (let i = 0; i < BANDS; i++) {
      const hz = 30 * Math.pow(2, (i / BANDS) * 9.5);
      const k = Math.exp(-Math.pow(Math.log2(hz / 60), 2) * 2) * kick;
      const b = Math.exp(-Math.pow(Math.log2(hz / bassNote), 2) * 8) * 0.7;
      const hat = Math.exp(-((t * 4) % 1) * 14) * (hz > 5000 ? 0.45 : 0);
      const pad = 0.25 * (0.5 + 0.5 * Math.sin(t * 0.7 + i * 0.21)) * Math.exp(-i / 70);
      f.spec[i] = Math.min(1, k + b + hat + pad);
    }
    for (let i = 0; i < 512; i++) {
      const x = i / 512;
      f.wave[i] = 0.55 * Math.sin(Math.PI * 2 * (x * 4 + t * 0.5)) * (0.4 + kick) + 0.25 * Math.sin(Math.PI * 2 * (x * 11 - t)) + 0.08 * Math.sin(x * 190 + t * 30);
    }
  };

  return {
    features: f,
    update(t: number, dt: number, smooth = 0, sens = 0.5): Features {
      const live = audioBus.sampleInto(freq, wave);
      f.live = live;
      if (live) {
        const n = freq.length;
        for (let i = 0; i < BANDS; i++) {
          // log-spaced bands from ~40 Hz up
          const a = Math.floor(Math.pow(n, i / BANDS)), b = Math.max(a + 1, Math.floor(Math.pow(n, (i + 1) / BANDS)));
          let m = 0;
          for (let k = a; k < b && k < n; k++) m = Math.max(m, freq[k]);
          // rise at once, fall back slowly by the smoothing
          const v = m / 255;
          f.spec[i] = v >= f.spec[i] ? v : f.spec[i] * smooth + v * (1 - smooth);
        }
        for (let i = 0; i < 512; i++) f.wave[i] = (wave[i * 2] - 128) / 128;
      } else demo(t);
      const band = (a: number, b: number) => { let s = 0; for (let i = a; i < b; i++) s += f.spec[i]; return s / (b - a); };
      f.bass = band(0, 22);
      f.mid = band(22, 80);
      f.treble = band(80, BANDS);
      f.level = band(0, BANDS);
      // beat: bass jumps well above its recent average
      avg = avg * 0.94 + f.bass * 0.06;
      f.beat = f.bass > avg * (1.55 - sens * 0.5) && f.bass > 0.3 - sens * 0.24 && t - lastBeat > 0.2;
      if (f.beat) lastBeat = t;
      f.pulse = f.beat ? 1 : Math.max(0, f.pulse - dt * 3.5);
      return f;
    },
  };
}
