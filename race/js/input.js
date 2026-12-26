// Touch steering and pedals, keyboard and game controller, merged into one set of controls.
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export class Input {
  // app.box(el) and app.local(event) give positions in the same upright coordinates, also when the page is turned
  constructor(app, els, pad) {
    this.app = app; this.els = els; this.pad = pad; this.bin = true; this.steer = 0; this.throttle = 0; this.brake = 0; this.keys = new Set(); this.mode = 'slide'; this.auto = false; this.enabled = false; this.used = 'touch'; this.sens = 1; this.feel = { a0: 1.6, a1: .7, b0: 5, b1: 3.4, flip: 9, r0: 12, r1: 6, e0: 1.2, e1: 1.28, rate: 14 };
    this.st = { id: null, v: 0 }; this.fingers = new Map(); this.pd = new Map(); this.pt = this.pb = 0; const on = (el, t, f) => el.addEventListener(t, f, { passive: false });
    on(els.steer, 'pointerdown', e => this.steerDown(e)); on(els.pedals, 'pointerdown', e => this.pedalDown(e));
    for (const el of [els.steer, els.pedals]) { on(el, 'pointermove', e => this.move(e)); for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) on(el, t, e => this.up(e)); on(el, 'contextmenu', e => e.preventDefault()); on(el, 'touchstart', e => e.preventDefault()); on(el, 'touchmove', e => e.preventDefault()); }
    addEventListener('keydown', e => { if (e.metaKey || e.ctrlKey || e.target.closest?.('input')) return; this.keys.add(e.code); if (/^(Arrow|Space)/.test(e.code) && this.enabled) e.preventDefault(); if (this.enabled) this.used = 'keys'; if (!e.repeat) this.onKey?.(e.code); });
    addEventListener('keyup', e => this.keys.delete(e.code)); addEventListener('blur', () => this.clear());
  }
  clear() { this.keys.clear(); this.fingers.clear(); this.pd.clear(); this.readSteer(); this.readPedals(); }

  // ---- steering: what counts is where the finger is on the control that is drawn, nothing else
  steerDown(e) { e.preventDefault(); this.used = 'touch'; try { this.els.steer.setPointerCapture(e.pointerId); } catch { } this.fingers.delete(e.pointerId); this.fingers.set(e.pointerId, this.app.local(e).x); this.readSteer(); }
  readSteer() {
    const last = [...this.fingers].pop(); this.st.id = last ? last[0] : null; // the newest finger wins, lifting it hands back to the one before
    if (!last) this.st.v = 0; else if (this.mode === 'tap') { const l = this.app.box(this.els.left), r = this.app.box(this.els.right); this.st.v = last[1] < (l.x + l.w + r.x) / 2 ? 1 : -1; }
    else { const b = this.app.box(this.els.rail), R = this.travel(b), d = clamp(last[1] - (b.x + b.w / 2), -R, R); this.st.px = d; this.st.v = Math.abs(d) < 3 ? 0 : -d / R; }
    this.paint();
  }
  travel(b = this.app.box(this.els.rail)) { return Math.max(40, b.w / 2 - 27); }

  // ---- pedals: on or off
  pedalDown(e) { e.preventDefault(); this.used = 'touch'; try { this.els.pedals.setPointerCapture(e.pointerId); } catch { } this.pd.set(e.pointerId, this.app.local(e).x); this.readPedals(); }
  readPedals() { const B = this.app.box(this.els.brake), T = this.app.box(this.els.gas), mid = T.w ? (B.x + B.w + T.x) / 2 : 1e9; this.pt = this.pb = 0; for (const x of this.pd.values()) if (x > mid) this.pt = 1; else this.pb = 1; this.paint(); }

  move(e) { e.preventDefault(); const x = this.app.local(e).x; if (this.fingers.has(e.pointerId)) { this.fingers.set(e.pointerId, x); this.readSteer(); } else if (this.pd.has(e.pointerId)) { this.pd.set(e.pointerId, x); this.readPedals(); } }
  up(e) { if (this.fingers.delete(e.pointerId)) this.readSteer(); if (this.pd.delete(e.pointerId)) this.readPedals(); }
  // the controls light up with the touch itself, not a frame later
  paint() { const { left, right, knob, gas, brake } = this.els; left.classList.toggle('on', this.mode === 'tap' && this.st.v > 0); right.classList.toggle('on', this.mode === 'tap' && this.st.v < 0); if (this.mode !== 'tap') knob.style.transform = `translateX(${this.st.id === null ? 0 : this.st.px}px)`; gas.classList.toggle('on', this.pt > 0); brake.classList.toggle('on', this.pb > 0); }
  update(dt, speed) {
    const K = this.keys, P = this.pad?.on ? this.pad : null; let s = 0, t = 0, b = 0; const kl = K.has('ArrowLeft') || K.has('KeyA') || P?.turn > 0, kr = K.has('ArrowRight') || K.has('KeyD') || P?.turn < 0;
    if (kl || kr) { s = (kl ? 1 : 0) - (kr ? 1 : 0); } if (K.has('ArrowUp') || K.has('KeyW')) t = 1; if (K.has('ArrowDown') || K.has('KeyS') || K.has('Space')) b = 1;
    const digital = kl || kr || (this.mode === 'tap' && this.st.id !== null); if (this.st.id !== null) s = this.st.v; t = Math.max(t, this.pt || 0); b = Math.max(b, this.pb || 0);
    // a controller's stick is finer in the middle. Its triggers are on or off like the pedals on the screen, unless the player wants them gradual
    if (P?.moved && (this.used !== 'pad' || !this.app.padOn)) this.app.padUse(true); if (P) { if (P.x && !P.turn) s = -Math.sign(P.x) * Math.abs(P.x) ** 1.4; const g = v => clamp((v - .04) / .88, 0, 1); t = Math.max(t, this.bin ? (P.held.rt ? 1 : 0) : g(P.rt)); b = Math.max(b, this.bin ? (P.held.lt ? 1 : 0) : g(P.lt)); }
    // How the finger becomes a steering angle. This only shapes the player's own input; nothing here looks at the road.
    // Buttons wind the wheel on slowly at first and faster while held, so a tap is a small correction; at speed everything is calmer.
    const F = this.feel, h = clamp((speed - 28) / 55, 0, 1), k = this.sens;
    if (digital) {
      if (s * this.steer < 0) this.steer += clamp(-this.steer, -F.flip * dt, F.flip * dt); // pressing the other way first brings the wheel back
      else if (s) this.steer = clamp(this.steer + s * ((F.a0 + (F.a1 - F.a0) * h) + (F.b0 + (F.b1 - F.b0) * h) * Math.abs(this.steer)) * k * dt, -1, 1);
    } else if (this.st.id === null && !s) { const d = this.steer * (1 - Math.exp(-dt * (F.r0 + (F.r1 - F.r0) * h))); this.steer -= d; if (Math.abs(this.steer) < .004) this.steer = 0; }
    else { s = Math.sign(s) * Math.abs(s) ** ((F.e0 + (F.e1 - F.e0) * h) * (k < .9 ? 1.25 : k > 1.1 ? .8 : 1)); this.steer += clamp(s - this.steer, -F.rate * dt, F.rate * dt); }
    if (this.auto && !b) t = 1; this.throttle = b > 0 && this.auto ? 0 : t; this.brake = b;
  }
}
