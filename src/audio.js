// All sound is made live with the Web Audio API. Zero audio files.
// Browsers only allow sound after a user gesture, so start() is called
// from the "hold to power up" button.
export class Sound {
  constructor() {
    this.ctx = null;
    this.muted = true;
  }

  start() {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0;
    this.master.connect(this.ctx.destination);

    // one second of white noise, reused for clicks and whooshes
    const len = this.ctx.sampleRate;
    this.noise = this.ctx.createBuffer(1, len, len);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

    // low ambient drone: two soft sine waves
    this.drone = this.ctx.createGain();
    this.drone.gain.value = 0.0;
    this.drone.connect(this.master);
    [55, 82.4].forEach((f) => {
      const o = this.ctx.createOscillator();
      o.frequency.value = f; o.connect(this.drone); o.start();
    });

    // the rising hum while the button is held
    this.humGain = this.ctx.createGain(); this.humGain.gain.value = 0;
    this.humFilter = this.ctx.createBiquadFilter(); this.humFilter.type = 'lowpass';
    this.humOsc = this.ctx.createOscillator(); this.humOsc.type = 'sawtooth'; this.humOsc.frequency.value = 55;
    this.humOsc.connect(this.humFilter).connect(this.humGain).connect(this.master);
    this.humOsc.start();
  }

  setMuted(m) {
    this.muted = m;
    if (!this.ctx) return;
    if (!m && this.ctx.state === 'suspended') this.ctx.resume();
    this.master.gain.setTargetAtTime(m ? 0 : 0.55, this.ctx.currentTime, 0.08);
    this.drone.gain.setTargetAtTime(m ? 0 : 0.018, this.ctx.currentTime, 0.5);
  }

  // the drone swells a little while you scroll
  setIntensity(v) {
    if (!this.ctx || this.muted) return;
    this.drone.gain.setTargetAtTime(0.018 + v * 0.05, this.ctx.currentTime, 0.25);
  }

  hum(level) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.humGain.gain.setTargetAtTime(level * 0.09, t, 0.05);
    this.humFilter.frequency.setTargetAtTime(180 + level * 2200, t, 0.05);
    this.humOsc.frequency.setTargetAtTime(55 + level * 55, t, 0.05);
  }

  // the power-on: a click, a rising swell while the screens light up, then a soft chord
  powerUp() {
    if (!this.ctx || this.muted) return;
    const c = this.ctx, t = c.currentTime + 0.05;
    this.tick(1100, 0.6);
    const o = c.createOscillator(); o.type = 'sawtooth';
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 5;
    const g = c.createGain();
    o.frequency.setValueAtTime(55, t); o.frequency.exponentialRampToValueAtTime(110, t + 2.5);
    f.frequency.setValueAtTime(120, t); f.frequency.exponentialRampToValueAtTime(2200, t + 2.4); f.frequency.exponentialRampToValueAtTime(260, t + 3.4);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.1, t + 2.3); g.gain.exponentialRampToValueAtTime(0.0001, t + 3.6);
    o.connect(f).connect(g).connect(this.master); o.start(t); o.stop(t + 3.7);
    [220, 277.18, 329.63, 440].forEach((fr) => {
      const s = c.createOscillator(); s.frequency.value = fr;
      const sg = c.createGain();
      sg.gain.setValueAtTime(0.0001, t + 2.3); sg.gain.exponentialRampToValueAtTime(0.045, t + 2.6); sg.gain.exponentialRampToValueAtTime(0.0001, t + 5.5);
      s.connect(sg).connect(this.master); s.start(t + 2.3); s.stop(t + 5.6);
    });
    for (let i = 0; i < 10; i++) setTimeout(() => this.tick(800 + i * 240, 0.12), 520 + i * 200); // rows clicking on
    setTimeout(() => this.thump(), 2400);
  }

  // a short filtered noise burst = a tiny mechanical click
  tick(freq = 2600, vol = 0.35) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource(); src.buffer = this.noise;
    const f = this.ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 6;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
    src.connect(f).connect(g).connect(this.master);
    src.start(t, Math.random() * 0.5, 0.06);
  }

  // a soft low thump when a project screen arrives
  thump() {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator(); const g = this.ctx.createGain();
    o.frequency.setValueAtTime(110, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.3);
    g.gain.setValueAtTime(0.5, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
    o.connect(g).connect(this.master); o.start(t); o.stop(t + 0.5);
  }

  // noise swept through a filter = a whoosh
  whoosh() {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource(); src.buffer = this.noise; src.loop = true;
    const f = this.ctx.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 3;
    f.frequency.setValueAtTime(200, t); f.frequency.exponentialRampToValueAtTime(5000, t + 0.5); f.frequency.exponentialRampToValueAtTime(150, t + 1.4);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.4, t + 0.35); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.5);
    src.connect(f).connect(g).connect(this.master); src.start(t); src.stop(t + 1.6);
  }
}
