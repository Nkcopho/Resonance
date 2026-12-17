// ---------------------------------------------------------------------------
// MIDI BUS: Web MIDI input shared by the suite's tools. Any tool can listen
// for notes and control changes and offer "MIDI learn": move a knob, and the
// control it sent is mapped to a setting.
// Web MIDI is in Chromium-based browsers and the Windows desktop app; Safari
// and the macOS/Linux web views lack it, so available() says so up front.
// ---------------------------------------------------------------------------
export type MidiStatus = 'off' | 'requesting' | 'on' | 'unsupported' | 'denied';

export interface MidiMessage {
  kind: 'cc' | 'noteon' | 'noteoff' | 'pitch';
  channel: number;
  /** cc number or note number */
  num: number;
  /** 0..1 */
  value: number;
  device: string;
}

type Listener = (m: MidiMessage) => void;

class MidiBus {
  status: MidiStatus = 'off';
  devices: string[] = [];
  private access: MIDIAccess | null = null;
  private listeners = new Set<Listener>();
  private statusListeners = new Set<() => void>();

  available(): boolean {
    return typeof navigator !== 'undefined' && 'requestMIDIAccess' in navigator;
  }

  async request(): Promise<MidiStatus> {
    if (this.status === 'on' || this.status === 'requesting') return this.status;
    if (!this.available()) return this.set('unsupported');
    this.set('requesting');
    try {
      this.access = await navigator.requestMIDIAccess();
      this.bind();
      this.access.onstatechange = () => this.bind();
      return this.set('on');
    } catch {
      return this.set('denied');
    }
  }

  private bind() {
    if (!this.access) return;
    this.devices = [];
    this.access.inputs.forEach((input) => {
      this.devices.push(input.name || 'MIDI input');
      input.onmidimessage = (e) => this.parse(e.data, input.name || 'MIDI input');
    });
    this.statusListeners.forEach((l) => l());
  }

  private parse(data: Uint8Array | null, device: string) {
    if (!data || data.length < 2) return;
    const type = data[0] & 0xf0;
    const channel = (data[0] & 0x0f) + 1;
    let m: MidiMessage | null = null;
    if (type === 0xb0) m = { kind: 'cc', channel, num: data[1], value: (data[2] ?? 0) / 127, device };
    else if (type === 0x90 && (data[2] ?? 0) > 0) m = { kind: 'noteon', channel, num: data[1], value: data[2] / 127, device };
    else if (type === 0x80 || type === 0x90) m = { kind: 'noteoff', channel, num: data[1], value: 0, device };
    else if (type === 0xe0) m = { kind: 'pitch', channel, num: 0, value: (((data[2] ?? 0) << 7) | data[1]) / 16383, device };
    if (m) this.listeners.forEach((l) => l(m!));
  }

  private set(s: MidiStatus) {
    this.status = s;
    this.statusListeners.forEach((l) => l());
    return s;
  }

  listen(fn: Listener) { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; }
  onStatus(fn: () => void) { this.statusListeners.add(fn); return () => { this.statusListeners.delete(fn); }; }

  release() {
    this.access?.inputs.forEach((i) => { i.onmidimessage = null; });
    this.access = null;
    this.devices = [];
    this.set('off');
  }
}

export const midiBus = new MidiBus();

/** a learned mapping: which control drives which setting */
export interface MidiMap { kind: 'cc' | 'note'; channel: number; num: number }

export const midiLabel = (m: MidiMap) => (m.kind === 'cc' ? `CC ${m.num}` : `Note ${m.num}`) + ` · ch ${m.channel}`;

export function matches(map: MidiMap, m: MidiMessage): boolean {
  if (map.channel !== m.channel || map.num !== m.num) return false;
  return map.kind === 'cc' ? m.kind === 'cc' : m.kind === 'noteon' || m.kind === 'noteoff';
}
