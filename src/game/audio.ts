// Fully procedural audio: engine, sirens, effects, ambience and an original soundtrack.
export interface AudioFrame {
  pitch?: number;
  district?: string;
  rpm: number; speed: number; throttle: boolean; nitro: boolean; skid: number; siren: number; heli: number;
  rain: number; night: number; intensity: number; running: boolean; menu: boolean;
}

const NOTE = (semi: number) => 55 * Math.pow(2, semi / 12); // semitones above A1
// Am - F - Dm - E, voiced for a night-drive feel
const CHORDS = [[0, 3, 7], [-4, 0, 3], [5, 8, 12], [-5, -1, 2]];

export class AudioManager {
  muted = false;
  musicOn = true;
  private vol = { master: 0.9, music: 0.7, sfx: 0.9 };
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfx!: GainNode;
  private music!: GainNode;
  private noise!: AudioBuffer;
  private engine!: { a: OscillatorNode; b: OscillatorNode; c: OscillatorNode; f: BiquadFilterNode; g: GainNode };
  private loops: Record<string, { g: GainNode; f: BiquadFilterNode }> = {};
  private siren!: { a: OscillatorNode; b: OscillatorNode; g: GainNode };
  private step = 0;
  private nextNote = 0;
  private chirp = 0;
  private lastCrash = 0;

  /** Must be called from a user gesture. */
  start() {
    if (this.ctx) {
      this.ctx.resume().catch(() => {});
      return;
    }
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : this.vol.master;
    const comp = ctx.createDynamicsCompressor();
    this.master.connect(comp);
    comp.connect(ctx.destination);
    this.sfx = ctx.createGain();
    this.sfx.gain.value = this.vol.sfx;
    this.sfx.connect(this.master);
    this.music = ctx.createGain();
    this.music.gain.value = 0.5 * this.vol.music;
    this.music.connect(this.master);
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

    const osc = (type: OscillatorType, freq: number, dest: AudioNode) => {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = freq;
      o.connect(dest);
      o.start();
      return o;
    };
    const f = ctx.createBiquadFilter();
    f.type = "lowpass";
    f.Q.value = 3;
    const g = ctx.createGain();
    g.gain.value = 0;
    f.connect(g);
    g.connect(this.sfx);
    this.engine = { a: osc("sawtooth", 60, f), b: osc("square", 30, f), c: osc("sawtooth", 91, f), f, g };

    const loop = (name: string, type: BiquadFilterType, freq: number, q: number) => {
      const src = ctx.createBufferSource();
      src.buffer = this.noise;
      src.loop = true;
      const flt = ctx.createBiquadFilter();
      flt.type = type;
      flt.frequency.value = freq;
      flt.Q.value = q;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      src.connect(flt);
      flt.connect(gain);
      gain.connect(this.sfx);
      src.start(0, Math.random());
      this.loops[name] = { g: gain, f: flt };
    };
    loop("skid", "bandpass", 1500, 5);
    loop("wind", "lowpass", 500, 0.6);
    loop("nitro", "bandpass", 2600, 0.8);
    loop("rain", "highpass", 2400, 0.5);
    loop("heli", "lowpass", 260, 2);
    loop("city", "lowpass", 180, 0.4);
    loop("surf", "lowpass", 520, 0.4);
    loop("factory", "bandpass", 110, 9);
    loop("gale", "bandpass", 420, 1.6);

    const sg = ctx.createGain();
    sg.gain.value = 0;
    const sf = ctx.createBiquadFilter();
    sf.type = "lowpass";
    sf.frequency.value = 2200;
    sf.connect(sg);
    sg.connect(this.sfx);
    this.siren = { a: osc("sawtooth", 700, sf), b: osc("square", 702, sf), g: sg };
    this.nextNote = ctx.currentTime + 0.1;
  }

  setMuted(m: boolean) {
    this.muted = m;
    if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : this.vol.master, this.ctx.currentTime, 0.05);
  }
  setVolumes(master: number, music: number, sfx: number) {
    this.vol = { master, music, sfx };
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(this.muted ? 0 : master, t, 0.05);
    this.music.gain.setTargetAtTime(0.5 * music, t, 0.05);
    this.sfx.gain.setTargetAtTime(sfx, t, 0.05);
  }

  update(s: AudioFrame) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const set = (p: AudioParam, v: number, k = 0.07) => p.setTargetAtTime(v, t, k);
    const run = s.running ? 1 : 0;
    const base = (42 + s.rpm * 150 + (s.nitro ? 16 : 0)) * (s.pitch ?? 1);
    set(this.engine.a.frequency, base, 0.035);
    set(this.engine.b.frequency, base / 2, 0.035);
    set(this.engine.c.frequency, base * 1.51, 0.035);
    set(this.engine.f.frequency, 320 + s.rpm * 1500 + (s.throttle ? 500 : 0));
    set(this.engine.g.gain, run * (s.menu ? 0.012 : 0.028 + s.rpm * 0.028 + (s.throttle ? 0.016 : 0)));
    set(this.loops.skid.g.gain, run * Math.min(0.085, s.skid * 0.085), 0.04);
    set(this.loops.wind.g.gain, run * Math.min(0.12, s.speed * s.speed * 0.00003));
    set(this.loops.wind.f.frequency, 300 + s.speed * 12);
    set(this.loops.nitro.g.gain, run && s.nitro ? 0.085 : 0, 0.1);
    set(this.loops.rain.g.gain, s.rain * 0.055, 0.4);
    set(this.loops.city.g.gain, s.district === "downtown" || s.district === "midtown" || s.district === "commercial" ? 0.075 : 0.025, 1.2);
    // district ambience: surf on the coast, machinery in Ironside, wind in the mountains
    set(this.loops.surf.g.gain, s.district === "coast" ? 0.05 + 0.045 * Math.sin(t * 0.8) : 0, 0.6);
    set(this.loops.factory.g.gain, s.district === "industrial" ? 0.09 + (Math.sin(t * 2.3) > 0.93 ? 0.08 : 0) : 0, 0.2);
    set(this.loops.gale.g.gain, s.district === "mountain" ? 0.04 + 0.025 * Math.sin(t * 0.5) : 0, 0.8);
    set(this.loops.gale.f.frequency, 380 + 140 * Math.sin(t * 0.37), 0.3);
    const chop = 0.55 + 0.45 * Math.sin(t * 68);
    set(this.loops.heli.g.gain, run * s.heli * 0.3 * chop, 0.012);
    const wail = 640 + 420 * (0.5 - 0.5 * Math.cos(t * (s.siren > 0.55 ? 9 : 2.6)));
    set(this.siren.a.frequency, wail, 0.02);
    set(this.siren.b.frequency, wail * 1.006, 0.02);
    set(this.siren.g.gain, run * Math.min(0.04, s.siren * 0.045), 0.12);

    // ambience: birds by day, crickets at night
    if (t > this.chirp) {
      if (s.rain < 0.5 && s.night < 0.5) {
        const f = 2600 + Math.random() * 1800;
        for (let i = 0; i < 2 + Math.floor(Math.random() * 3); i++) this.tone(f + Math.random() * 500, 0.07, "sine", 0.012, i * 0.11, f * 0.75);
        this.chirp = t + 1.2 + Math.random() * 4;
      } else if (s.rain < 0.5) {
        for (let i = 0; i < 4; i++) this.tone(4300, 0.03, "sine", 0.007, i * 0.055);
        this.chirp = t + 0.6 + Math.random() * 1.4;
      } else this.chirp = t + 2;
    }
    this.schedule(s.menu ? 0.3 : s.intensity);
  }

  private tone(freq: number, dur: number, type: OscillatorType, vol: number, delay = 0, slide?: number, dest?: AudioNode) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, slide), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(dest ?? this.sfx);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private burst(dur: number, type: BiquadFilterType, freq: number, vol: number, delay = 0, slide?: number, dest?: AudioNode) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, t);
    if (slide) f.frequency.exponentialRampToValueAtTime(slide, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f);
    f.connect(g);
    g.connect(dest ?? this.sfx);
    src.start(t, Math.random());
    src.stop(t + dur + 0.05);
  }

  private schedule(intensity: number) {
    const ctx = this.ctx!;
    const spb = 60 / (96 + intensity * 30) / 4; // sixteenth
    if (this.nextNote < ctx.currentTime - 0.5) this.nextNote = ctx.currentTime;
    while (this.nextNote < ctx.currentTime + 0.18) {
      if (this.musicOn) this.playStep(this.step, this.nextNote - ctx.currentTime, intensity, spb);
      this.step = (this.step + 1) % 64;
      this.nextNote += spb;
    }
  }

  private playStep(step: number, delay: number, k: number, spb: number) {
    const d = Math.max(0, delay);
    const m = this.music;
    const chord = CHORDS[Math.floor(step / 16) % 4];
    const s = step % 16;
    if (s === 0) for (const n of chord) {
      this.tone(NOTE(n + 24), spb * 15, "sawtooth", 0.011, d, undefined, m);
      this.tone(NOTE(n + 24) * 1.008, spb * 15, "triangle", 0.018, d, undefined, m);
    }
    if (k > 0.2 && s % 4 === 0) this.tone(125, 0.16, "sine", 0.2, d, 42, m);
    if (k > 0.2 && s % 2 === 0) this.tone(NOTE(chord[0] + (s % 8 === 6 ? 12 : 0)), spb * 1.7, "square", 0.028, d, undefined, m);
    if (s % 4 === 2) this.burst(0.05, "highpass", 7000, 0.035 + k * 0.03, d, undefined, m);
    if (k > 0.55 && (s === 4 || s === 12)) {
      this.burst(0.17, "bandpass", 1900, 0.16, d, undefined, m);
      this.tone(190, 0.09, "triangle", 0.08, d, 110, m);
    }
    if (k > 0.45) {
      const arp = [0, 1, 2, 1][step % 4];
      this.tone(NOTE(chord[arp] + 36 + (s >= 8 ? 12 : 0)), spb * 0.9, "square", 0.009 + k * 0.006, d, undefined, m);
    }
    if (k > 0.85 && s % 2 === 1) this.burst(0.03, "highpass", 9000, 0.04, d, undefined, m);
  }

  ui() { this.tone(720, 0.06, "square", 0.04); }
  beep(go = false) { this.tone(go ? 1180 : 590, go ? 0.5 : 0.18, "square", 0.08); }
  crash(power: number) {
    if (!this.ctx || this.ctx.currentTime - this.lastCrash < 0.12) return;
    this.lastCrash = this.ctx.currentTime;
    const p = Math.min(1, power);
    this.burst(0.45, "lowpass", 2600, 0.14 + p * 0.3, 0, 200);
    this.tone(95, 0.3, "sine", 0.15 + p * 0.25, 0, 35);
    this.burst(0.18, "highpass", 4200, p * 0.14, 0.04);
  }
  smash() {
    this.burst(0.2, "bandpass", 1200 + Math.random() * 1500, 0.2);
    this.tone(180 + Math.random() * 120, 0.12, "triangle", 0.1, 0, 80);
  }
  land() {
    this.tone(80, 0.3, "sine", 0.35, 0, 30);
    this.burst(0.3, "lowpass", 900, 0.2, 0, 120);
  }
  shift() {
    this.burst(0.09, "bandpass", 900, 0.1, 0, 2600);
    this.tone(150, 0.07, "square", 0.04);
  }
  nitro() { this.burst(0.5, "bandpass", 500, 0.18, 0, 3800); }
  pickup() { [660, 990, 1320].forEach((f, i) => this.tone(f, 0.14, "sine", 0.09, i * 0.07)); }
  takedown() {
    [330, 440, 660, 880].forEach((f, i) => this.tone(f, 0.28, "sawtooth", 0.055, i * 0.08));
    this.tone(70, 0.8, "sine", 0.3, 0, 28);
  }
  heatUp(level: number) { [0, 1].forEach((i) => this.tone(420 + level * 60 + i * 220, 0.16, "square", 0.06, i * 0.13)); }
  evaded() { [523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.3, "triangle", 0.09, i * 0.11)); }
  lap(final = false) {
    const notes = final ? [392, 523, 659, 784, 1046] : [660, 990];
    notes.forEach((f, i) => this.tone(f, final ? 0.42 : 0.2, "triangle", final ? 0.11 : 0.07, i * (final ? 0.12 : 0.09)));
  }
  championship() {
    [262, 330, 392, 523, 659, 784].forEach((f, i) => this.tone(f, 0.55, "sawtooth", 0.065, i * 0.13));
    this.tone(65, 1.1, "sine", 0.2, 0, 45);
  }
  arrested() { [392, 311, 261].forEach((f, i) => this.tone(f, 0.5, "sawtooth", 0.07, i * 0.3)); }
  radio() {
    this.burst(0.09, "bandpass", 1800, 0.07);
    this.tone(1250, 0.05, "square", 0.025, 0.09);
    for (let i = 0; i < 9; i++) this.tone(260 + Math.random() * 500, 0.06, "sawtooth", 0.012, 0.18 + i * 0.07);
    this.burst(0.1, "bandpass", 1800, 0.05, 0.85);
  }
  bark(dist: number) {
    const v = Math.max(0, 1 - dist / 18) * 0.2;
    if (v < 0.01) return;
    const p = 0.85 + Math.random() * 0.45;
    for (let i = 0; i < 2; i++) {
      this.tone(520 * p, 0.11, "sawtooth", v * 0.7, i * 0.2, 210 * p);
      this.burst(0.09, "bandpass", 1100 * p, v, i * 0.2);
    }
  }
  horn(vol = 0.09) {
    this.tone(370, 0.38, "square", vol * 0.6);
    this.tone(466, 0.38, "square", vol * 0.6);
  }
  flutter() { for (let i = 0; i < 9; i++) this.burst(0.04, "bandpass", 900 + Math.random() * 500, 0.08, i * 0.05); }
  thunder() {
    this.burst(2.6, "lowpass", 420, 0.5, 0.5 + Math.random(), 60);
    this.burst(0.5, "lowpass", 1800, 0.18, 0.45, 200);
  }

  stop() {
    this.ctx?.close().catch(() => {});
    this.ctx = null;
  }
}
