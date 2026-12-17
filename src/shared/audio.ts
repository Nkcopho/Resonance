// ---------------------------------------------------------------------------
// AUDIO BUS
// Singleton Web Audio plumbing shared by the audio-reactive mode.
//   requestMic()  -> asks for microphone permission, wires an AnalyserNode
//   releaseMic()  -> stops the stream, back to 'off'
//   playFile()    -> plays an audio file through the same analyser (and speakers)
//   sampleInto()  -> fills frequency + waveform arrays (false when no source)
//   recordStream()-> the live source as a MediaStream, for video recordings
// When no mic is live the mode synthesises its own spectrum, so the scene
// always moves. AudioContext starts after any user gesture (sticky
// activation), which the sidebar toggle click provides.
// ---------------------------------------------------------------------------
export type AudioStatus = 'off' | 'requesting' | 'mic' | 'file' | 'denied';

class AudioBus {
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private stream: MediaStream | null = null;
  private el: HTMLAudioElement | null = null;
  private recDest: MediaStreamAudioDestinationNode | null = null;
  private source: AudioNode | null = null;
  status: AudioStatus = 'off';
  /** the context's sample rate (48 kHz until audio starts) */
  get sampleRate(): number { return this.ctx?.sampleRate ?? 48000; }
  /** analyser bins for sampleInto's frequency array */
  get binHz(): number { return this.sampleRate / (this.analyser?.fftSize ?? 1024); }

  /** the AudioContext and analyser, created on first use */
  private ensure(): AudioContext {
    if (!this.ctx) {
      const Ctor =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) throw new Error('AudioContext unavailable');
      this.ctx = new Ctor();
    }
    if (!this.analyser) {
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 1024;
      this.analyser.smoothingTimeConstant = 0.55;
    }
    return this.ctx;
  }

  /** stop whatever is playing or listening, keep the context */
  private dropSource() {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    if (this.el) { this.el.pause(); URL.revokeObjectURL(this.el.src); this.el = null; }
    this.source?.disconnect();
    this.source = null;
  }

  /** play an audio file through the analyser and the speakers; loops until released */
  async playFile(file: Blob): Promise<HTMLAudioElement | null> {
    try {
      const ctx = this.ensure();
      if (ctx.state === 'suspended') await ctx.resume();
      this.dropSource();
      const el = new Audio(URL.createObjectURL(file));
      el.loop = true;
      const src = ctx.createMediaElementSource(el);
      src.connect(this.analyser!);
      src.connect(ctx.destination);
      if (this.recDest) src.connect(this.recDest);
      this.el = el;
      this.source = src;
      await el.play();
      this.status = 'file';
      return el;
    } catch {
      this.dropSource();
      this.status = 'off';
      return null;
    }
  }

  /** the live source as a stream (null when nothing is live); recorders mix it into video */
  recordStream(): MediaStream | null {
    if (!this.ctx || !this.source) return null;
    if (!this.recDest) {
      this.recDest = this.ctx.createMediaStreamDestination();
      this.source.connect(this.recDest);
    }
    return this.recDest.stream;
  }

  /** the playing file's element, for play/pause */
  fileElement(): HTMLAudioElement | null { return this.el; }

  /** fft bins available for sampling (frequencyBinCount, or 0 before mic) */
  binCount(): number {
    return this.analyser ? this.analyser.frequencyBinCount : 0;
  }

  async requestMic(): Promise<AudioStatus> {
    if (this.status === 'mic' || this.status === 'requesting') return this.status;
    const nav = typeof navigator !== 'undefined' ? navigator : undefined;
    if (!nav?.mediaDevices?.getUserMedia) {
      this.status = 'denied';
      return this.status;
    }
    this.status = 'requesting';
    try {
      const stream = await nav.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      });
      const ctx = this.ensure();
      if (ctx.state === 'suspended') await ctx.resume();
      this.dropSource();
      this.stream = stream;
      const src = ctx.createMediaStreamSource(stream);
      src.connect(this.analyser!);
      if (this.recDest) src.connect(this.recDest);
      this.source = src;
      this.status = 'mic';
    } catch {
      // denied by the user, or no device — the mode falls back to its synth
      this.stream?.getTracks().forEach((t) => t.stop());
      this.stream = null;
      this.status = 'denied';
    }
    return this.status;
  }

  releaseMic() {
    this.dropSource();
    this.recDest = null;
    if (this.analyser) this.analyser.disconnect();
    this.analyser = null;
    if (this.ctx && this.ctx.state !== 'closed') void this.ctx.close();
    this.ctx = null;
    this.status = 'off';
  }

  /** the mic's input: 'live', 'muted' (the device stopped sending for now), 'ended' (unplugged or revoked), or 'none' */
  micHealth(): 'live' | 'muted' | 'ended' | 'none' {
    const tr = this.stream?.getAudioTracks()[0];
    if (!tr) return 'none';
    if (tr.readyState === 'ended') return 'ended';
    return tr.muted ? 'muted' : 'live';
  }

  /** fills `freq` (0..255 spectrum) and `wave` (0..255 time domain); false when no live mic */
  sampleInto(freq: Uint8Array<ArrayBuffer>, wave: Uint8Array<ArrayBuffer>): boolean {
    if (!this.analyser || (this.status !== 'mic' && this.status !== 'file')) return false;
    this.analyser.getByteFrequencyData(freq);
    this.analyser.getByteTimeDomainData(wave);
    return true;
  }
}

export const audioBus = new AudioBus();
