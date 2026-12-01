// All sound is made live with the Web Audio API. Zero audio files.
// The score is an original space-organ piece: slow organ chords, a ticking
// clock, a deep rumble, all inside a big generated "cathedral" reverb.
// Browsers only allow sound after a click, so start() runs from the Sound button.

// Original chord loop (A minor feel). Each chord = list of note frequencies.
const CHORDS = [
  [110.0, 164.81, 220.0, 261.63, 329.63],   // Am
  [87.31, 130.81, 174.61, 220.0, 261.63],   // F
  [98.0, 146.83, 196.0, 246.94, 293.66],    // G
  [82.41, 123.47, 164.81, 246.94, 329.63],  // Em
];
const CHORD_LEN = 7;   // seconds per chord
const TICK_EVERY = 1.2; // clock tick spacing

export class Sound {
  constructor() { this.ctx = null; this.muted = true; this.level = 0; }

  start() {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const c = (this.ctx = new AC());

    this.master = c.createGain(); this.master.gain.value = 0;
    // gentle compressor so swells never clip
    const comp = c.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 4;
    this.master.connect(comp).connect(c.destination);

    // white noise, reused for clicks, rumble and engine roar
    const len = c.sampleRate * 2;
    this.noise = c.createBuffer(1, len, c.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

    // big reverb: a generated 5-second decaying noise impulse
    this.verb = c.createConvolver();
    const ir = c.createBuffer(2, c.sampleRate * 5, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const x = ir.getChannelData(ch);
      for (let i = 0; i < x.length; i++) x[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / x.length, 3);
    }
    this.verb.buffer = ir;
    this.verbOut = c.createGain(); this.verbOut.gain.value = 0.7;
    this.verb.connect(this.verbOut).connect(this.master);

    // music bus: dry + reverb
    this.music = c.createGain(); this.music.gain.value = 0;
    this.music.connect(this.master); this.music.connect(this.verb);

    // deep space rumble: low-passed noise
    const rum = c.createBufferSource(); rum.buffer = this.noise; rum.loop = true;
    const rf = c.createBiquadFilter(); rf.type = 'lowpass'; rf.frequency.value = 90;
    this.rumble = c.createGain(); this.rumble.gain.value = 0.25;
    rum.connect(rf).connect(this.rumble).connect(this.music); rum.start();

    this.next = c.currentTime + 0.2; this.chordIx = 0; this.nextTick = c.currentTime + 0.5;
    this.timer = setInterval(() => this.schedule(), 200);
  }

  // look a little ahead and queue up chords and clock ticks
  schedule() {
    const c = this.ctx; if (!c) return;
    const ahead = c.currentTime + 1.5;
    while (this.next < ahead) {
      this.organChord(CHORDS[this.chordIx % CHORDS.length], this.next);
      this.chordIx++; this.next += CHORD_LEN;
    }
    while (this.nextTick < ahead) { this.clock(this.nextTick); this.nextTick += TICK_EVERY; }
  }

  // one organ note = a few harmonics (like organ pipes) with a slow swell
  organChord(notes, t) {
    const c = this.ctx, end = t + CHORD_LEN + 2.5;
    notes.forEach((f, i) => {
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(i === 0 ? 0.05 : 0.03, t + 2.2);
      g.gain.setValueAtTime(i === 0 ? 0.05 : 0.03, t + CHORD_LEN - 0.5);
      g.gain.exponentialRampToValueAtTime(0.0001, end);
      const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1800;
      g.connect(lp).connect(this.music);
      [[1, 1], [2, 0.5], [3, 0.22], [4, 0.12]].forEach(([h, a]) => {
        const o = c.createOscillator(); o.frequency.value = f * h;
        o.detune.value = (Math.random() - 0.5) * 6;          // tiny drift = pipe-organ warmth
        const og = c.createGain(); og.gain.value = a;
        o.connect(og).connect(g); o.start(t); o.stop(end + 0.1);
      });
    });
  }

  // the ticking clock: a dry, woody click
  clock(t) {
    const c = this.ctx;
    const src = c.createBufferSource(); src.buffer = this.noise;
    const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 3200; f.Q.value = 9;
    const g = c.createGain();
    g.gain.setValueAtTime(0.22, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.04);
    src.connect(f).connect(g).connect(this.music);
    src.start(t, Math.random(), 0.05);
  }

  setMuted(m) {
    this.muted = m;
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    if (!m && this.ctx.state === 'suspended') this.ctx.resume();
    this.master.gain.setTargetAtTime(m ? 0 : 0.6, t, 0.1);
    this.music.gain.setTargetAtTime(m ? 0 : 0.8, t, 1.2);   // score fades in slowly
  }

  // scrolling swells the organ and the rumble
  setIntensity(v) {
    if (!this.ctx || this.muted) return;
    this.level += (v - this.level) * 0.1;
    const t = this.ctx.currentTime;
    this.music.gain.setTargetAtTime(0.8 + this.level * 0.5, t, 0.4);
    this.rumble.gain.setTargetAtTime(0.25 + this.level * 0.6, t, 0.4);
  }

  hum() {}
  powerUp() {}

  // UI click: short metallic tick
  tick(freq = 2600, vol = 0.35) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource(); src.buffer = this.noise;
    const f = this.ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 6;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol * 0.6, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
    src.connect(f).connect(g).connect(this.master);
    src.start(t, Math.random(), 0.06);
  }

  // docking clamp: a deep boom that rings out in the reverb
  thump() {
    if (!this.ctx || this.muted) return;
    const c = this.ctx, t = c.currentTime;
    const o = c.createOscillator(); const g = c.createGain();
    o.frequency.setValueAtTime(90, t); o.frequency.exponentialRampToValueAtTime(30, t + 0.8);
    g.gain.setValueAtTime(0.7, t); g.gain.exponentialRampToValueAtTime(0.001, t + 1.4);
    o.connect(g); g.connect(this.master); g.connect(this.verb);
    o.start(t); o.stop(t + 1.5);
    // metal clank on top
    const s = c.createBufferSource(); s.buffer = this.noise;
    const bf = c.createBiquadFilter(); bf.type = 'bandpass'; bf.frequency.value = 900; bf.Q.value = 12;
    const sg = c.createGain(); sg.gain.setValueAtTime(0.5, t); sg.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
    s.connect(bf).connect(sg); sg.connect(this.master); sg.connect(this.verb);
    s.start(t, Math.random(), 0.3);
  }

  // engine roar: low noise rising and falling, like a ship passing
  whoosh() {
    if (!this.ctx || this.muted) return;
    const c = this.ctx, t = c.currentTime;
    const src = c.createBufferSource(); src.buffer = this.noise; src.loop = true;
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 2;
    f.frequency.setValueAtTime(80, t); f.frequency.exponentialRampToValueAtTime(1400, t + 0.6); f.frequency.exponentialRampToValueAtTime(70, t + 2.2);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.6, t + 0.5); g.gain.exponentialRampToValueAtTime(0.0001, t + 2.4);
    src.connect(f).connect(g); g.connect(this.master); g.connect(this.verb);
    src.start(t); src.stop(t + 2.5);
  }
}
