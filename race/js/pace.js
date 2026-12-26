// Which refreshes of the screen get a new picture, and how large the scene is drawn for it. Even comes first, then sharp.
// The size follows from how long the graphics chip really works on a picture, not from pictures that came late: those have many other
// causes, and drawing fewer pixels would only blur the scene without helping.
const KNOWN = [240, 165, 144, 120, 100, 90, 75, 60, 50, 30].map(h => 1000 / h), clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const mid = a => a.slice().sort((x, y) => x - y)[a.length >> 1];

export class Pace {
  // dpr: pixels per point of the screen. area: size of the picture in square points
  constructor(dpr = 2, area = 330000) { this.P = 1000 / 60; this.k = 1; this.gaps = []; this.raf = 0; this.last = 0; this.err = 0; this.late = this.n = 0; this.share = 0; this.gpu = this.cpu = 0; this.gs = []; this.cs = []; this.kHold = 0; this.auto = true; this.fits(dpr, area); this.size = this.start; this.level = 2; this.cap = 9; this.capT = 0; this.capN = 0; this.over = this.under = this.missN = 0; this.rest = 60; this.wall = this.strong = false; this.shy = 6; this.seen = 0; }
  // smallest, first and largest size worth drawing, in pixels per point
  fits(dpr, area) {
    this.dpr = dpr; const most = Math.sqrt(4.4e6 / area); if (dpr >= 2.4) { this.low = 1.7; this.floor = 1.25; this.start = 2.1; this.top = Math.min(dpr, 2.7); } else if (dpr >= 1.6) { this.low = dpr * .78; this.floor = dpr * .6; this.start = dpr; this.top = dpr * 1.2; } else { this.low = dpr * .85; this.floor = dpr * .62; this.start = dpr; this.top = dpr * 1.4; }
    this.low = Math.min(this.low, most * .8); this.floor = Math.min(this.floor, most * .6); this.top = Math.max(this.low, Math.min(this.top, most)); this.start = Math.min(this.start, this.top); this.size = clamp(this.size || this.start, this.floor, this.top);
  }
  get step() { return this.P * this.k; } // time from one picture to the next, in ms

  // ---- time. Called at every refresh; returns how far the game moves on in ms, or 0 to leave this refresh out
  tick(t) {
    const gap = t - this.raf; this.raf = t; if (gap > 1 && gap < 250) this.beat(gap); const ms = t - this.last; if (ms < this.step - this.P * .5) return 0; this.last = t; if (ms > 400) { this.err = 0; this.rest = Math.max(this.rest, 8); return Math.min(ms, 50); }
    // a phone reports whole milliseconds, which would make the scenery twitch at speed: the time is taken as a whole number of refreshes, and what is lost in rounding is handed back bit by bit
    const m = Math.round(ms / this.P); this.count(m); if (m < 1 || m > 12 || Math.abs(ms - m * this.P) > Math.min(this.P * .3, 3.4)) { this.err = 0; return Math.min(ms, 50); } this.err += ms - m * this.P; const c = this.err * .06; this.err -= c; return Math.min(m * this.P + c, 50);
  }
  // the time between two refreshes, from the shorter ones among the last gaps
  beat(gap) {
    const G = this.gaps; G.push(gap); if (G.length < 48) return; const s = G.slice().sort((a, b) => a - b), q = s[Math.floor(s.length * .2)]; G.length = 0; const p = KNOWN.find(v => Math.abs(v - q) < v * .045) ?? q; if (Math.abs(p - this.P) < .05 || p < 3.5 || p > 45) return;
    // longer gaps can also mean that this device cannot keep up. Only if it had time to spare is the screen itself slower (saving power, another display)
    if (p > this.P && Math.max(this.gpu, this.cpu) > p * .55) return; this.P = p; this.pick(); this.err = 0;
  }
  // even steps at sixty to a hundred pictures a second; more of them would only heat the device
  pick() { let k = 1; while (1000 / (this.P * (k + 1)) >= 58) k++; this.k = this.k0 = k; this.kHold = 0; }
  count(m) { if (this.rest > 0) { this.rest--; return; } this.n++; if (m > this.k) this.late += Math.min(3, m - this.k) / this.k; if (this.n < 90) return; this.share = this.late / this.n; this.n = this.late = 0; this.watch(); }

  // ---- what a picture costs. gpu: ms the graphics chip worked, or, with wall set, ms from handing over the last command until it was done
  measured(ms) { this.gs.push(ms); if (this.gs.length < 5) return; this.gpu = mid(this.gs); this.gs.length = 0; this.weigh(); }
  spent(ms) { this.cs.push(ms); if (this.cs.length >= 30) { this.cpu = mid(this.cs); this.cs.length = 0; } }
  // Share of the time between two pictures that goes into making one. Script and chip work one after the other on the same picture: only
  // if both together are done well before the next refresh does every picture appear after the same delay.
  get load() { return (this.gpu + this.cpu * .8 + .6) / this.step; }
  get aim() { return this.step < 9 ? [.55, .80, .97] : [.56, .70, .84]; } // room to spare, about right, too much
  weigh() {
    if (!this.auto || this.rest > 0) return; this.seen++; const l = this.load, [lo, best, hi] = this.aim; if (this.capT > 0 && --this.capT === 0) this.cap = 9;
    this.sprint(); this.over = l > hi ? this.over + 1 : 0; this.under = l < lo ? this.under + 1 : 0;
    if (this.over >= 2) {
      this.over = 0; if (this.size > this.low + .01) { this.cap = Math.min(this.cap, this.size * .97); this.capT = 60 * 2 ** Math.min(4, this.capN++); this.to(this.size * Math.sqrt(clamp(1 - (1 - best / l) * 1.35, .45, .94)), this.low); }
      else if (this.level > 0) this.set(this.level - 1); else if (1000 / (this.P * (this.k + 1)) >= 47) this.slower(); else if (this.size > this.floor + .01) this.to(this.size * .88, this.floor); else if (this.P * this.k < 30) this.slower();
    } else if (this.under >= 4) {
      this.under = 0; const top = Math.min(this.top, this.cap); if (this.k > this.k0 && l * this.k / (this.k - 1) < hi * .92 && --this.shy < 0) this.faster(); else if (this.level < 2 && this.size >= this.low * .98) this.set(this.level + 1); else if (this.size < top * .985) this.to(this.size * Math.sqrt(clamp(1 + (best / l - 1) * .7, 1.08, 1.6)), top);
    }
  }
  // the first judgement of a device, and one that says it cannot keep up, should not take long
  get hasty() { return this.auto && (this.seen < 3 || this.over > 0); }
  // a computer that is far from busy may show every refresh of a fast screen
  sprint() { const n = this.k - 1, t = this.P * n; if (!this.strong || n < 1 || t > 12.6 || this.size < this.dpr * .97 || this.level < 2) return; if ((this.gpu + this.cpu * .8 + .6) < t * .82 && --this.shy < 0) { this.k = this.k0 = n; this.pause(); } }
  to(s, lim) { s = s < this.size ? Math.max(s, lim) : Math.min(s, lim); if (Math.abs(s - this.size) < this.size * .02) return; this.size = s; this.pause(); this.onSize?.(); }
  set(l) { this.level = l; this.pause(); this.onLevel?.(l); }
  slower() { this.k++; this.shy = this.shyN = Math.min(400, (this.shyN || 3) * 2); this.pause(); } faster() { this.k--; this.pause(); }
  pause(n = 40) { this.rest = Math.max(this.rest, n); this.gs.length = 0; this.over = this.under = 0; this.n = this.late = 0; } // after a change, and after anything that upsets the timing
  // pictures that come late although the chip has time to spare. On a fast screen, every second or third refresh is easier to keep than every one
  watch() {
    if (!this.auto) return; this.missN = this.share > (this.step < 9 ? .04 : .10) ? this.missN + 1 : 0; if (this.missN < 3) return; this.missN = 0; const known = this.gpu > 0;
    if (1000 / (this.P * (this.k + 1)) >= 47) return this.slower(); if (known) return;
    // nothing tells how busy the chip is: try once whether fewer pixels help, and take it back if they do not
    if (this.trial) { if (this.share > this.trial.share * .6) { this.to(this.trial.size, this.top); this.trial = null; this.missN = -40; } else this.trial = null; } else if (this.size > this.low + .01) { this.trial = { size: this.size, share: this.share }; this.to(this.size * .84, this.low); }
  }
}

// Measures how long the graphics chip is busy with a picture. Browsers on computers can tell exactly. iPhones cannot; there a marker is
// put after the last command and looked for every millisecond until the chip has passed it.
export class Gauge {
  constructor(gl, tell, hasty = () => false) { this.gl = gl; this.tell = tell; this.hasty = hasty; this.n = 0; this.busy = this.on = false; this.x = gl.getExtension('EXT_disjoint_timer_query_webgl2'); this.fails = 0; }
  get wall() { return !this.x; }
  get every() { return this.x ? 6 : this.hasty() ? 8 : 22; }
  begin(now) {
    if (this.busy || !now && ++this.n % this.every) return; const gl = this.gl; this.on = true; if (this.x) { this.q = gl.createQuery(); gl.beginQuery(this.x.TIME_ELAPSED_EXT, this.q); }
  }
  end(done = this.tell) {
    if (!this.on) return; this.on = false; this.busy = true; const gl = this.gl, x = this.x, q = this.q, t0 = performance.now(), over = v => { this.busy = false; if (v > 0) done(v); }; let s = null;
    if (x) gl.endQuery(x.TIME_ELAPSED_EXT); else { s = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush(); if (!s) return over(0); }
    const look = () => {
      const t = performance.now() - t0; if (gl.isContextLost()) return over(0);
      if (x) { if (gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) { const v = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6; gl.deleteQuery(q); if (v <= 0 && ++this.fails > 8) { this.x = null; } return over(gl.getParameter(x.GPU_DISJOINT_EXT) ? 0 : v); } } else if (gl.getSyncParameter(s, gl.SYNC_STATUS) === gl.SIGNALED) { gl.deleteSync(s); return over(t); }
      if (t > 1200) { x ? gl.deleteQuery(q) : gl.deleteSync(s); if (x && ++this.fails > 3) this.x = null; return over(0); } setTimeout(look, x ? 6 : 1);
    }; setTimeout(look, x ? 6 : 1);
  }
}
