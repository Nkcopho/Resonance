// ---------------------------------------------------------------------------
// AUDIO BUS
// Singleton Web Audio plumbing shared by the audio-reactive mode.
//   requestMic()  -> asks for microphone permission, wires an AnalyserNode
//   releaseMic()  -> stops the stream, back to 'off'
//   sampleInto()  -> fills frequency + waveform arrays (false when no mic)
// When no mic is live the mode synthesises its own spectrum, so the scene
// always moves. AudioContext starts after any user gesture (sticky
// activation), which the sidebar toggle click provides.
// ---------------------------------------------------------------------------
export type AudioStatus = 'off' | 'requesting' | 'mic' | 'denied';

class AudioBus {
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private stream: MediaStream | null = null;
  status: AudioStatus = 'off';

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
      this.stream = stream;
      const Ctor =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) throw new Error('AudioContext unavailable');
      if (!this.ctx) this.ctx = new Ctor();
      if (this.ctx.state === 'suspended') await this.ctx.resume();
      if (!this.analyser) {
        this.analyser = this.ctx.createAnalyser();
        this.analyser.fftSize = 1024;
        this.analyser.smoothingTimeConstant = 0.55;
      }
      this.ctx.createMediaStreamSource(stream).connect(this.analyser);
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
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    if (this.analyser) this.analyser.disconnect();
    this.analyser = null;
    if (this.ctx && this.ctx.state !== 'closed') void this.ctx.close();
    this.ctx = null;
    this.status = 'off';
  }

  /** fills `freq` (0..255 spectrum) and `wave` (0..255 time domain); false when no live mic */
  sampleInto(freq: Uint8Array<ArrayBuffer>, wave: Uint8Array<ArrayBuffer>): boolean {
    if (!this.analyser || this.status !== 'mic') return false;
    this.analyser.getByteFrequencyData(freq);
    this.analyser.getByteTimeDomainData(wave);
    return true;
  }
}

export const audioBus = new AudioBus();
