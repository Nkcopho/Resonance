// ---------------------------------------------------------------------------
// Sound features for Encore, read once per frame from the suite's audio bus
// (microphone or a playing file). Without a source, a built-in demo signal
// keeps the visuals moving, so the tool works offline and with no
// permissions.
//
// Bands: bass / mid / high split at two crossover frequencies. With
// auto-level on, each band is divided by its own recent peak, so quiet highs
// move things as clearly as loud bass. Hits: kick, snare and hat are onsets
// (sudden rises) in the bass, mid and high bands, each a pulse that decays.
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
  /** true on the frame a kick (bass onset) lands */
  beat: boolean;
  /** 1 at a kick, decays to 0 */
  pulse: number;
  /** 1 at a snare (mid onset) / hat (high onset), decaying */
  snare: number;
  hat: number;
  /** 1 on the first beat of a bar (every fourth kick, or the tempo grid when locked), decaying */
  bar: number;
  live: boolean;
}

export interface BandOpts {
  /** bass/mid crossover, Hz */
  low: number;
  /** mid/high crossover, Hz */
  high: number;
  /** normalise each band to its recent peak */
  auto: boolean;
}

const BANDS = 128;
const DEMO_HZ = (i: number) => 30 * Math.pow(2, (i / BANDS) * 9.5);

/** a band follower: tracks a slow average (for onsets) and a falling peak (for auto-level) */
function follower() {
  return { avg: 0.1, peak: 0.2, prev: 0, last: -1 };
}

export function createAnalyser() {
  const freq = new Uint8Array(512);
  const wave = new Uint8Array(1024);
  const f: Features = { spec: new Float32Array(BANDS), wave: new Float32Array(512), level: 0, bass: 0, mid: 0, treble: 0, beat: false, pulse: 0, snare: 0, hat: 0, bar: 0, live: false };
  const hz = new Float32Array(BANDS);
  const fb = follower(), fm = follower(), ft = follower();

  const demo = (t: number) => {
    // a 120 bpm kick, a backbeat snare, 16th hats, a wandering bass line
    const beatT = (t * 2) % 1;
    const kick = Math.exp(-beatT * 9);
    const snT = (t * 1 + 0.5) % 1;
    const snare = Math.exp(-snT * 12);
    const hatT = (t * 8) % 1;
    const hat = Math.exp(-hatT * 18) * (Math.floor(t * 8) % 2 ? 0.55 : 1);
    const bassNote = 55 * [1, 1, 1.5, 1.335][Math.floor(t / 2) % 4];
    for (let i = 0; i < BANDS; i++) {
      const h = DEMO_HZ(i);
      hz[i] = h;
      const k = Math.exp(-Math.pow(Math.log2(h / 60), 2) * 2) * kick;
      const b = Math.exp(-Math.pow(Math.log2(h / bassNote), 2) * 8) * 0.7;
      const sn = Math.exp(-Math.pow(Math.log2(h / 1200), 2) * 0.8) * snare * 0.75;
      const hh = h > 6000 ? hat * 0.5 : 0;
      const pad = 0.2 * (0.5 + 0.5 * Math.sin(t * 0.7 + i * 0.21)) * Math.exp(-i / 70);
      f.spec[i] = Math.min(1, k + b + sn + hh + pad);
    }
    for (let i = 0; i < 512; i++) {
      const x = i / 512;
      f.wave[i] = 0.55 * Math.sin(Math.PI * 2 * (x * 4 + t * 0.5)) * (0.4 + kick) + 0.25 * Math.sin(Math.PI * 2 * (x * 11 - t)) + 0.08 * Math.sin(x * 190 + t * 30) * (0.3 + hat);
    }
  };

  /** one band: raw mean, normalised value, onset pulse */
  const track = (st: ReturnType<typeof follower>, raw: number, t: number, dt: number, auto: boolean, sens: number, minGap: number) => {
    st.peak = Math.max(raw, st.peak * Math.pow(0.5, dt / 3), 0.04);
    st.avg = st.avg * 0.94 + raw * 0.06;
    const rise = raw - st.prev;
    st.prev = raw;
    const hit = raw > st.avg * (1.55 - sens * 0.5) && rise > st.peak * (0.12 - sens * 0.08) && raw > st.peak * 0.35 && t - st.last > minGap;
    if (hit) st.last = t;
    return { v: auto ? Math.min(1, raw / st.peak) : raw, hit };
  };

  return {
    features: f,
    update(t: number, dt: number, smooth = 0, sens = 0.5, bands: BandOpts = { low: 160, high: 4000, auto: true }, silent = false): Features {
      const live = audioBus.sampleInto(freq, wave);
      f.live = live;
      if (live) {
        const n = freq.length;
        const binHz = audioBus.binHz;
        for (let i = 0; i < BANDS; i++) {
          // log-spaced bands from ~40 Hz up
          const a = Math.floor(Math.pow(n, i / BANDS)), b = Math.max(a + 1, Math.floor(Math.pow(n, (i + 1) / BANDS)));
          hz[i] = binHz * Math.sqrt(a * b);
          let m = 0;
          for (let k = a; k < b && k < n; k++) m = Math.max(m, freq[k]);
          // rise at once, fall back slowly by the smoothing
          const v = m / 255;
          f.spec[i] = v >= f.spec[i] ? v : f.spec[i] * smooth + v * (1 - smooth);
        }
        for (let i = 0; i < 512; i++) f.wave[i] = (wave[i * 2] - 128) / 128;
      } else if (silent) {
        // no source: everything settles to stillness
        for (let i = 0; i < BANDS; i++) { if (!hz[i]) hz[i] = DEMO_HZ(i); f.spec[i] *= 0.85; }
        for (let i = 0; i < 512; i++) f.wave[i] *= 0.85;
      } else demo(t);
      let sb = 0, nb = 0, sm = 0, nm = 0, st = 0, nt = 0, sa = 0;
      for (let i = 0; i < BANDS; i++) {
        const v = f.spec[i];
        sa += v;
        if (hz[i] < bands.low) { sb += v; nb++; } else if (hz[i] < bands.high) { sm += v; nm++; } else { st += v; nt++; }
      }
      const B = track(fb, nb ? sb / nb : 0, t, dt, bands.auto, sens, 0.2);
      const M = track(fm, nm ? sm / nm : 0, t, dt, bands.auto, sens, 0.15);
      const T = track(ft, nt ? st / nt : 0, t, dt, bands.auto, sens, 0.08);
      f.bass = B.v; f.mid = M.v; f.treble = T.v;
      f.level = sa / BANDS;
      f.beat = B.hit;
      f.pulse = B.hit ? 1 : Math.max(0, f.pulse - dt * 3.5);
      f.snare = M.hit ? 1 : Math.max(0, f.snare - dt * 4.5);
      f.hat = T.hit ? 1 : Math.max(0, f.hat - dt * 7);
      f.bar = Math.max(0, f.bar - dt * 2.5);
      return f;
    },
  };
}
