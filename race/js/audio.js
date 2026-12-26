// Everything you hear is synthesised: engine loops are built once from firing pulses, then
// cross-faded and pitch-shifted with engine speed and load.
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const put = (p, v, t, k) => { if (p.sent !== v) { p.sent = v; p.setTargetAtTime(v, t, k); } }; // every change is work for the audio thread, so repeat values are not sent
export class Sound {
  constructor() { this.on = false; this.vol = .8; }
  start() {
    if (this.ctx) { this.ctx.resume?.(); return; } const C = window.AudioContext || window.webkitAudioContext; if (!C) return;
    try { this.ctx = new C({ latencyHint: 'interactive' }); } catch { return; } const c = this.ctx, sr = c.sampleRate; this.master = c.createGain(); this.master.gain.value = 0; // rumble filter -> glue compressor -> make-up gain -> limiter
    const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 70; const cp = c.createDynamicsCompressor(); cp.threshold.value = -20; cp.ratio.value = 3; cp.attack.value = .006; cp.release.value = .2; const mk = c.createGain(); mk.gain.value = 1.65; const lim = c.createDynamicsCompressor(); lim.threshold.value = -4; lim.knee.value = 2; lim.ratio.value = 18; lim.attack.value = .001; lim.release.value = .08; this.master.connect(hp); hp.connect(cp); cp.connect(mk); mk.connect(lim); lim.connect(c.destination);
    // sound thrown back by grandstands and the pit wall
    const dl = c.createDelay(.3), fb = c.createGain(), lp0 = c.createBiquadFilter(); dl.delayTime.value = .062; fb.gain.value = .42; lp0.type = 'lowpass'; lp0.frequency.value = 2300; this.wet = c.createGain(); this.wet.gain.value = 0; this.wet.connect(dl); dl.connect(lp0); lp0.connect(fb); fb.connect(dl); lp0.connect(this.master);
    // V8, eight pulses per cycle. Small cylinder-to-cylinder differences give the half-order growl.
    const REF = this.ref = [3800, 5200, 6900, 8700, 10400]; const loop = (rpm, load) => {
      const cyc = rpm / 120, n = Math.round(Math.max(8, cyc * .42)), N = Math.round(sr * n / cyc), d = new Float32Array(N), H = Math.min(150, Math.floor(sr * .42 / cyc)); const amp = [], pha = []; let seed = 17; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
      for (let h = 1; h <= H; h++) { const f = h * cyc, m8 = h % 8 === 0, m4 = h % 4 === 0, m2 = h % 2 === 0; let a = m8 ? 1 : m4 ? .42 : m2 ? .15 : .085; a *= Math.pow(f / 120, load ? -.52 : -.95); const res = (q, w, g) => 1 + g * Math.exp(-(((f - q) / w) ** 2)); a *= res(310, 120, 1.1) * res(760, 210, load ? 1.3 : .5) * res(1650, 420, load ? 1.2 : .2) * res(2900, 700, load ? .9 : 0); if (f > 5200) a *= Math.exp(-(f - 5200) / 1700); amp.push(a * (.8 + .4 * rnd())); pha.push(m8 ? h * .7 : rnd() * 6.283); }
      // additive synthesis through a rotating phasor keeps this quick on a phone
      for (let h = 0; h < H; h++) { if (amp[h] < 2e-4) continue; const w = 2 * Math.PI * (h + 1) * n / N, cw = Math.cos(w), sw = Math.sin(w); let x = Math.cos(pha[h]) * amp[h], y = Math.sin(pha[h]) * amp[h]; for (let i = 0; i < N; i++) { d[i] += y; const t = x * cw - y * sw; y = x * sw + y * cw; x = t; } }
      let pk = 0, ms = 0, dc = 0; for (const v of d) { pk = Math.max(pk, Math.abs(v)); } for (let i = 0; i < N; i++) { let v = d[i] / pk * (load ? 2.4 : 1.5); v = Math.tanh(v + .16) - .158; const ph = (i * n / N * 8) % 1; v += (rnd() - .5) * (load ? .16 : .09) * Math.exp(-ph * 4); d[i] = v; dc += v / N; } for (let i = 0; i < N; i++) { d[i] -= dc; ms += d[i] * d[i]; } const g = .26 / Math.sqrt(ms / N); for (let i = 0; i < N; i++) d[i] *= g; const b = c.createBuffer(1, N, sr); b.copyToChannel(d, 0); return b;
    };
    this.bufs = REF.map(r => [loop(r, 1), loop(r, 0)]); this.eng = this.engine(1); this.other = this.engine(.0);
    const nz = this.noise = c.createBuffer(1, sr * 2, sr), nd = nz.getChannelData(0); let b0 = 0; for (let i = 0; i < nd.length; i++) { nd[i] = Math.random() * 2 - 1; } const fade = 800; for (let i = 0; i < fade; i++) { const t = i / fade; nd[i] = nd[i] * t + nd[nd.length - fade + i] * (1 - t); }
    const band = (type, f, q) => { const s = c.createBufferSource(); s.buffer = nz; s.loop = true; const l = c.createBiquadFilter(); l.type = type; l.frequency.value = f; l.Q.value = q; const g = c.createGain(); g.gain.value = 0; s.connect(l); l.connect(g); g.connect(this.master); s.start(0, Math.random()); return { s, l, g }; };
    this.wind = band('bandpass', 520, .5); this.road = band('lowpass', 260, .4); this.sq1 = band('bandpass', 980, 9); this.sq2 = band('bandpass', 1530, 12); this.dirt = band('bandpass', 420, .7); this.crowd = band('bandpass', 720, .8);
    // kerb ribs: a short thump repeated with wheel speed
    const kb = c.createBuffer(1, Math.round(sr * .1), sr), kd = kb.getChannelData(0); for (let i = 0; i < kd.length; i++) { const t = i / sr; kd[i] = (Math.sin(2 * Math.PI * 92 * t) * .8 + (Math.random() - .5) * .5) * Math.exp(-t * 46); } this.kerb = c.createBufferSource(); this.kerb.buffer = kb; this.kerb.loop = true; this.kerbG = c.createGain(); this.kerbG.gain.value = 0; this.kerb.connect(this.kerbG); this.kerbG.connect(this.master); this.kerb.start();
    // straight-cut gears, only audible from on board
    this.whine = c.createOscillator(); this.whine.type = 'triangle'; this.whineG = c.createGain(); this.whineG.gain.value = 0; this.whine.connect(this.whineG); this.whineG.connect(this.master); this.whine.start(); this.load = 0; this.pops = 0;
  }
  engine(level) { const c = this.ctx, out = c.createGain(), lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 6000; lp.Q.value = .6; out.gain.value = 0; const v = this.bufs.map(b => b.map(q => { const s = c.createBufferSource(); s.buffer = q; s.loop = true; const g = c.createGain(); g.gain.value = 0; s.connect(g); g.connect(lp); s.start(0, Math.random() * q.duration); return { s, g }; })); lp.connect(out); const pan = c.createStereoPanner ? c.createStereoPanner() : null; const end = pan || out; if (pan) out.connect(pan); end.connect(this.master); end.connect(this.wet); return { v, lp, out, pan }; }
  drive(e, rpm, load, gain, pitch = 1, bright = 1) {
    const R = this.ref, t = this.ctx.currentTime, set = (p, v, k = .018) => put(p, v, t, k); let i = 0; while (i < R.length - 2 && rpm > R[i + 1]) i++; const f = clamp((rpm - R[i]) / (R[i + 1] - R[i]), 0, 1);
    e.v.forEach((pair, k) => { const w = k === i ? Math.cos(f * Math.PI / 2) : k === i + 1 ? Math.sin(f * Math.PI / 2) : 0; pair.forEach((q, l) => { set(q.g.gain, w * (l ? 1 - load * .82 : .14 + load * .86)); if (w > 0) set(q.s.playbackRate, clamp(rpm / R[k] * pitch, .4, 2.2), .012); }); }); set(e.lp.frequency, clamp((900 + load * 5200 + rpm * .28) * bright, 300, 14000)); set(e.out.gain, gain);
  }
  shot(freq, dur, gain, type = 'noise') { if (!this.ctx || !this.on) return; const c = this.ctx, t = c.currentTime, g = c.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(.0008, t + dur); let s; if (type === 'noise') { s = c.createBufferSource(); s.buffer = this.noise; const l = c.createBiquadFilter(); l.type = 'lowpass'; l.frequency.value = freq; s.connect(l); l.connect(g); s.start(t, Math.random()); } else { s = c.createOscillator(); s.type = type; s.frequency.value = freq; s.connect(g); s.start(t); } g.connect(this.master); s.stop(t + dur + .02); }
  setOn(on) { this.on = on; if (this.ctx) { if (on) this.ctx.resume?.(); this.master.gain.setTargetAtTime(on ? this.vol : 0, this.ctx.currentTime, .06); } }
  // the car is standing still behind a menu
  quiet() { if (!this.on || !this.ctx) return; const t = this.ctx.currentTime; for (const e of [this.eng, this.other]) put(e.out.gain, 0, t, .1); for (const k of ['wind', 'road', 'sq1', 'sq2', 'dirt']) put(this[k].g.gain, 0, t, .1); put(this.kerbG.gain, 0, t, .05); put(this.whineG.gain, 0, t, .1); }
  update(car, near, view, crowd) {
    if (!this.ctx || !this.on) return; const t = this.ctx.currentTime, v = car.speed, inside = view === 'cockpit' || view === 'roof', set = (p, x, k = .05) => put(p, x, t, k); const load = car.shiftT > 0 ? 0 : car.limiter > 0 ? .1 : car.throttle; this.drive(this.eng, car.rpm, load, (inside ? .62 : .50) * (.55 + .45 * load), 1, inside ? .8 : 1);
    if (near) this.drive(this.other, near.rpm, near.load, near.gain, near.pitch, .7); else set(this.other.out.gain, 0); if (this.other.pan && near) set(this.other.pan.pan, near.pan);
    set(this.wind.g.gain, Math.min(1, v / 88) ** 2 * (inside ? .20 : .14)); set(this.wind.l.frequency, 380 + v * 9); set(this.road.g.gain, Math.min(1, v / 70) * .13);
    let sl = 0, dirt = 0, kerb = 0; for (const w of car.w) { if (w.surf <= 2 && w.Fz > 200) sl = Math.max(sl, clamp((w.slip - .92) * 1.5, 0, 1) * clamp(v / 14, 0, 1)); if (w.surf >= 3) dirt += .25; if (w.surf === 1) kerb = 1; } set(this.sq1.g.gain, sl * .34, .04); set(this.sq2.g.gain, sl * sl * .20, .04); set(this.sq1.l.frequency, 860 + v * 3.6 + sl * 90); set(this.sq2.l.frequency, 1360 + v * 5); set(this.dirt.g.gain, dirt * clamp(v / 16, 0, 1) * .55);
    set(this.kerbG.gain, kerb * clamp(v / 12, 0, 1) * .55, .015); set(this.kerb.playbackRate, clamp(v / .8 * .1, .3, 6), .02); set(this.crowd.g.gain, crowd * .05, .3);
    set(this.wet.gain, .05 + .42 * clamp((crowd - .1) / .9, 0, 1), .25); set(this.whineG.gain, inside ? .010 + .016 * clamp(v / 80, 0, 1) : .002, .1); set(this.whine.frequency, 120 + v * 28, .03);
    // unburnt fuel popping in the exhaust after a lift at high revs
    if (this.load > .6 && load < .15 && car.rpm > 7400 && car.shiftT <= 0 && !car.limiter) this.pops = 3 + Math.floor(Math.random() * 4); this.load = load; if (this.pops > 0 && load < .2 && Math.random() < .3) { this.pops--; this.shot(700 + Math.random() * 900, .05 + Math.random() * .05, .16 + Math.random() * .2); }
    if (car.shiftEvent) { if (car.shiftEvent > 0) this.shot(1500, .055, .30); else this.shot(900, .09, .20); car.shiftEvent = 0; }
  }
}
