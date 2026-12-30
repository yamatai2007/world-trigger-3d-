// audio.js — WebAudio synthesized BGM / SE. No external files.
export class AudioSys {
  constructor() { this.ctx = null; this.master = null; this.bgmTimer = null; this.step = 0; }
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain(); this.master.gain.value = 0.5;
    this.master.connect(this.ctx.destination);
    this.startBGM();
  }
  tone(freq, dur, type = 'square', vol = 0.16, slideTo = null, delay = 0) {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t0);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
    g.gain.setValueAtTime(vol, t0); g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    o.connect(g); g.connect(this.master); o.start(t0); o.stop(t0 + dur + 0.02);
  }
  noise(dur, vol = 0.2, freq = 1200, delay = 0) {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime + delay;
    const len = Math.max(1, (dur * this.ctx.sampleRate) | 0);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource(); src.buffer = buf;
    const f = this.ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 0.8;
    const g = this.ctx.createGain(); g.gain.value = vol;
    src.connect(f); f.connect(g); g.connect(this.master); src.start(t0);
  }
  // Per-weapon SE (round-10): each trigger gets its own pitch/envelope so
  // shots and slashes are identifiable by ear. Called as shoot('hound')
  // etc. from triggers.js; a bare shoot()/slash() keeps the old generic
  // sound (enemy callers use those).
  shoot(kind) {
    if (kind === 'hound') { this.tone(1180, 0.14, 'sine', 0.08, 340); this.tone(1560, 0.1, 'sine', 0.05, 520, 0.03); } // soft lobbed launch, rising chirp as they home
    else if (kind === 'viper') { this.tone(660, 0.11, 'triangle', 0.09, 990); this.noise(0.06, 0.05, 1800); } // bending whoosh-chirp
    else if (kind === 'asteroid') { this.tone(880, 0.09, 'square', 0.07, 220); this.tone(1320, 0.05, 'square', 0.04, 440, 0.02); } // crisp cube crack + split tick
    else if (kind === 'meteor') { this.tone(150, 0.28, 'sine', 0.3, 55); this.noise(0.2, 0.2, 320); this.tone(90, 0.3, 'triangle', 0.16, 45, 0.02); } // heavy launch thump for the big explosive cube (detonation itself uses explosion())
    else this.tone(880, 0.09, 'square', 0.07, 220);
  }
  slash(kind) {
    if (kind === 'scorpion') { this.noise(0.09, 0.16, 3400); this.tone(1900, 0.07, 'sawtooth', 0.04, 500); } // thinner, faster, higher
    else if (kind === 'raygust') { this.noise(0.17, 0.24, 1500); this.tone(700, 0.13, 'sawtooth', 0.07, 160); } // heavy, low, thruster-ish
    else if (kind === 'kogetsu') { this.noise(0.14, 0.22, 2600); this.tone(1400, 0.1, 'sawtooth', 0.05, 300); this.tone(2100, 0.16, 'sine', 0.05, 900, 0.02); } // classic cut + golden ring
    else { this.noise(0.14, 0.22, 2600); this.tone(1400, 0.1, 'sawtooth', 0.05, 300); }
  }
  hit() { this.noise(0.07, 0.18, 900); }
  shatter() { this.noise(0.3, 0.28, 1800); this.tone(1200, 0.25, 'triangle', 0.12, 200); this.noise(0.2, 0.15, 3200, 0.05); }
  jump() { this.tone(300, 0.12, 'sine', 0.1, 620); }
  dash() { this.noise(0.16, 0.14, 700); }
  shieldUp() { this.tone(520, 0.18, 'sine', 0.12, 780); }
  switchTrig() { this.tone(660, 0.07, 'square', 0.1); this.tone(990, 0.09, 'square', 0.1, null, 0.06); }
  hurt() { this.tone(180, 0.16, 'sawtooth', 0.16, 70); this.noise(0.12, 0.16, 500); }
  explosion() { this.noise(0.5, 0.4, 240); this.tone(120, 0.45, 'sine', 0.3, 34); }
  bailout() { [523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.32, 'sine', 0.13, null, i * 0.09)); }
  alarm() { this.tone(740, 0.16, 'square', 0.1); this.tone(740, 0.16, 'square', 0.1, null, 0.22); }
  startBGM() {
    if (!this.ctx || this.bgmTimer) return;
    // Dark synthwave-ish bass loop + sparse arp, all synthesized.
    const bass = [55, 55, 65.4, 49, 55, 55, 82.4, 73.4];
    const arp = [220, 261.6, 329.6, 440, 329.6, 261.6];
    this.bgmTimer = setInterval(() => {
      if (!this.ctx) return;
      const s = this.step++;
      if (s % 2 === 0) this.tone(bass[(s / 2 | 0) % bass.length], 0.34, 'triangle', 0.11);
      if (s % 3 === 0) this.tone(arp[s % arp.length], 0.2, 'sine', 0.035);
      if (s % 16 === 0) this.noise(0.05, 0.03, 6000);
    }, 210);
  }
}
export const audio = new AudioSys();
