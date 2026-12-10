// Original music synthesized in the browser — no licensing, no API cost.
// The melody is seeded from the dancer's own motion, so every dance gets its own tune.
import { makeRng, clamp } from './util.js';

export const STYLES = {
  hiphop: {
    name: '嘻哈', bpm: 94, swing: 0.16, key: 50, scale: [0, 3, 5, 7, 10],
    chords: [[0, 3, 7, 10], [-4, 0, 3, 7], [-7, -4, 0, 3], [-5, -1, 2, 5]],
    kick: '1000000100100000', snare: '0000100000001000', hat: '1010101010101010', open: '0000000000000010',
    bass: 'kick', lead: 'square', clap: false,
  },
  pop: {
    name: '流行', bpm: 118, swing: 0, key: 48, scale: [0, 2, 4, 7, 9],
    chords: [[0, 4, 7], [-5, -1, 2], [-3, 0, 4], [-7, -3, 0]],
    kick: '1000100010001000', snare: '0000100000001000', hat: '0010001000100010', open: '',
    bass: 'eighth', lead: 'triangle', clap: true,
  },
  disco: {
    name: '迪斯科', bpm: 124, swing: 0, key: 45, scale: [0, 3, 5, 7, 10],
    chords: [[0, 3, 7, 10], [5, 8, 12, 15], [3, 7, 10, 14], [-2, 2, 5, 8]],
    kick: '1000100010001000', snare: '0000100000001000', hat: '1111111111111111', open: '0010001000100010',
    bass: 'octave', lead: 'sawtooth', clap: true,
  },
};

const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
const SECTION_OF_BAR = ['intro', 'A', 'A', 'A2', 'A2', 'B', 'B', 'B2', 'B2', 'fin', 'end'];

function motif(rng, scale) {
  const semi = (d) => scale[d % scale.length] + 12 * Math.floor(d / scale.length);
  const m = new Array(16).fill(null);
  let d = 2 + Math.floor(rng() * 3);
  for (let i = 0; i < 16; i += 2) {
    if (rng() < 0.7) {
      d = clamp(d + Math.floor(rng() * 5) - 2, 0, 8);
      m[i] = semi(d);
    }
    if (rng() < 0.2) m[i + 1] = semi(clamp(d + 1, 0, 8));
  }
  return m;
}

export class Music {
  ensure() {
    if (this.ctx) return this.ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    const ctx = (this.ctx = new AC());
    this.master = ctx.createGain();
    this.master.gain.value = 0.75;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 4;
    this.master.connect(comp);
    comp.connect(ctx.destination);
    this.dest = ctx.createMediaStreamDestination ? ctx.createMediaStreamDestination() : null;
    if (this.dest) comp.connect(this.dest);
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noise = buf;
    this.delay = ctx.createDelay(1);
    const fb = ctx.createGain();
    fb.gain.value = 0.3;
    const wet = ctx.createGain();
    wet.gain.value = 0.35;
    this.delay.connect(fb); fb.connect(this.delay);
    this.delay.connect(wet); wet.connect(this.master);
    return ctx;
  }

  // must be called inside a tap (phones block sound otherwise)
  unlock() {
    const ctx = this.ensure();
    if (ctx.state !== 'running') ctx.resume();
    const b = ctx.createBuffer(1, 1, 22050);
    const s = ctx.createBufferSource();
    s.buffer = b;
    s.connect(ctx.destination);
    s.start(0);
  }

  newBus() {
    const g = this.ctx.createGain();
    g.connect(this.master);
    return g;
  }

  stop(bus) {
    if (!bus || !this.ctx) return;
    const t = this.ctx.currentTime;
    bus.gain.cancelScheduledValues(t);
    bus.gain.setValueAtTime(bus.gain.value, t);
    bus.gain.linearRampToValueAtTime(0, t + 0.08);
    setTimeout(() => bus.disconnect(), 300);
  }

  // ---- instruments ----
  tone(o, t, freq, type, v, dur) {
    const c = this.ctx, os = c.createOscillator(), g = c.createGain();
    os.type = type; os.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(v, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    os.connect(g); g.connect(o);
    os.start(t); os.stop(t + dur + 0.02);
  }
  kick(o, t, v = 1) {
    const c = this.ctx, os = c.createOscillator(), g = c.createGain();
    os.frequency.setValueAtTime(150, t);
    os.frequency.exponentialRampToValueAtTime(42, t + 0.13);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(v, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.42);
    os.connect(g); g.connect(o);
    os.start(t); os.stop(t + 0.45);
  }
  noiseHit(o, t, { type = 'highpass', freq = 7000, q = 0.7, v = 0.2, dur = 0.05, attack = 0.001 } = {}) {
    const c = this.ctx, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noise;
    f.type = type; f.frequency.value = freq; f.Q.value = q;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(v, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(o);
    s.start(t, Math.random() * 1.5);
    s.stop(t + dur + 0.05);
  }
  snare(o, t, v = 0.45) {
    this.noiseHit(o, t, { type: 'bandpass', freq: 1900, q: 0.6, v, dur: 0.2 });
    this.tone(o, t, 185, 'triangle', v * 0.6, 0.1);
  }
  clap(o, t, v = 0.3) {
    for (const dt of [0, 0.012, 0.024]) this.noiseHit(o, t + dt, { type: 'bandpass', freq: 1300, q: 1.2, v, dur: dt === 0.024 ? 0.18 : 0.02 });
  }
  hat(o, t, v = 0.1, open = false) {
    this.noiseHit(o, t, { type: 'highpass', freq: 7500, v, dur: open ? 0.28 : 0.045 });
  }
  crash(o, t, v = 0.2) {
    this.noiseHit(o, t, { type: 'highpass', freq: 3500, v, dur: 1.8, attack: 0.002 });
  }
  bass(o, t, m, dur, v = 0.3) {
    const c = this.ctx, os = c.createOscillator(), f = c.createBiquadFilter(), g = c.createGain();
    os.type = 'sawtooth'; os.frequency.value = mtof(m);
    f.type = 'lowpass'; f.Q.value = 4;
    f.frequency.setValueAtTime(900, t);
    f.frequency.exponentialRampToValueAtTime(220, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(v, t + 0.01);
    g.gain.setValueAtTime(v, t + dur * 0.7);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    os.connect(f); f.connect(g); g.connect(o);
    os.start(t); os.stop(t + dur + 0.02);
  }
  pad(o, t, notes, dur, v = 0.045, cut = 1600) {
    const c = this.ctx;
    const f = c.createBiquadFilter(), g = c.createGain();
    f.type = 'lowpass'; f.frequency.value = cut;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(v, t + 0.08);
    g.gain.setValueAtTime(v, t + dur);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.3);
    f.connect(g); g.connect(o);
    for (const m of notes) {
      for (const det of [-8, 8]) {
        const os = c.createOscillator();
        os.type = 'sawtooth'; os.frequency.value = mtof(m); os.detune.value = det;
        os.connect(f); os.start(t); os.stop(t + dur + 0.35);
      }
    }
  }
  lead(o, t, m, dur, type, v = 0.08) {
    const c = this.ctx, os = c.createOscillator(), f = c.createBiquadFilter(), g = c.createGain();
    os.type = type; os.frequency.value = mtof(m);
    f.type = 'lowpass'; f.frequency.value = 3200;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(v, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    os.connect(f); f.connect(g); g.connect(o); g.connect(this.delay);
    os.start(t); os.stop(t + dur + 0.02);
  }
  riser(o, t, dur) {
    const c = this.ctx, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noise; s.loop = true;
    f.type = 'bandpass'; f.Q.value = 2;
    f.frequency.setValueAtTime(300, t);
    f.frequency.exponentialRampToValueAtTime(6000, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.16, t + dur);
    s.connect(f); f.connect(g); g.connect(o);
    s.start(t); s.stop(t + dur);
  }
  beep(freq = 880) {
    const ctx = this.ensure();
    this.tone(this.master, ctx.currentTime + 0.01, freq, 'sine', 0.3, 0.15);
  }

  playBar(bus, S, bar, sec, barT, st, motA, motB) {
    const ch = S.chords[bar % 4];
    const root = S.key + ch[0] - 12;
    if (sec === 'end') {
      this.kick(bus, barT, 1);
      this.crash(bus, barT, 0.3);
      this.snare(bus, barT, 0.5);
      this.pad(bus, barT, S.chords[0].map((n) => S.key + n + 12), st * 16, 0.07, 2600);
      this.bass(bus, barT, S.key - 12, st * 8);
      return;
    }
    if (sec !== 'loop' && [1, 5, 9].includes(bar)) this.crash(bus, barT);
    this.pad(bus, barT, ch.map((n) => S.key + n + 12), st * 16 - 0.02, sec === 'intro' ? 0.03 : 0.045, sec === 'intro' ? 700 : 1700);
    if (sec === 'intro') this.riser(bus, barT, st * 16);
    const full = sec !== 'intro';
    const mot = sec === 'A2' || sec === 'fin' ? motA : sec === 'B' || sec === 'B2' ? motB : null;
    for (let i = 0; i < 16; i++) {
      const t = barT + i * st + (i % 2 === 1 ? S.swing * st : 0);
      if (full && S.kick[i] === '1') this.kick(bus, t, 0.95);
      if (full && S.snare[i] === '1') {
        this.snare(bus, t, 0.42);
        if (S.clap) this.clap(bus, t, 0.28);
      }
      if (S.hat[i] === '1' && (full || i % 2 === 0)) this.hat(bus, t, i % 4 === 2 ? 0.1 : 0.06);
      if (full && S.open[i] === '1') this.hat(bus, t, 0.08, true);
      if ((sec === 'B2' || sec === 'fin') && i % 2 === 1 && S.hat[i] !== '1') this.hat(bus, t, 0.05);
      if (full) {
        if (S.bass === 'kick' && S.kick[i] === '1') this.bass(bus, t, root, st * 3);
        else if (S.bass === 'eighth' && i % 2 === 0) this.bass(bus, t, root, st * 1.8);
        else if (S.bass === 'octave' && i % 2 === 0) this.bass(bus, t, root + ((i / 2) % 2 ? 12 : 0), st * 1.6);
      }
      if (mot && mot[i] != null) this.lead(bus, t, S.key + 24 + mot[i], st * 1.6, S.lead);
    }
    if (sec !== 'loop' && (bar === 0 || bar === 4 || bar === 8)) {
      for (let i = 12; i < 16; i++) this.snare(bus, barT + i * st, 0.15 + 0.08 * (i - 12));
    }
  }

  // The full 44-beat song (11 bars) that the dance is choreographed to.
  playSong(styleId, seed) {
    const ctx = this.ensure();
    const S = STYLES[styleId];
    const bd = 60 / S.bpm, st = bd / 4;
    const bus = this.newBus();
    const t0 = ctx.currentTime + 0.25;
    this.delay.delayTime.value = Math.min(0.95, bd * 0.75);
    const rng = makeRng(seed);
    const motA = motif(rng, S.scale), motB = motif(rng, S.scale);
    for (let bar = 0; bar < 11; bar++) this.playBar(bus, S, bar, SECTION_OF_BAR[bar], t0 + bar * 16 * st, st, motA, motB);
    return { bus, t0, beatDur: bd };
  }

  // Simple groove to wiggle along to while recording.
  playLoop(styleId, seconds) {
    const ctx = this.ensure();
    const S = STYLES[styleId];
    const bd = 60 / S.bpm, st = bd / 4;
    const bus = this.newBus();
    const t0 = ctx.currentTime + 0.1;
    const bars = Math.ceil(seconds / (bd * 4));
    for (let bar = 0; bar < bars; bar++) this.playBar(bus, S, bar, 'loop', t0 + bar * 16 * st, st, null, null);
    return bus;
  }
}
