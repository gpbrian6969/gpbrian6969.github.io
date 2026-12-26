// Which refreshes of the screen get a new picture, and how large the scene is drawn for it. Even comes first, then sharp.
// The size follows from how long the graphics chip really works on a picture, not from pictures that came late: those have many other
// causes, and drawing fewer pixels would only blur the scene without helping.
const KNOWN = [240, 165, 144, 120, 100, 90, 75, 60, 50, 30].map(h => 1000 / h), clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export class Pace {
  // dpr: pixels per point of the screen. area: size of the picture in square points
  constructor(dpr = 2, area = 330000) {
    this.P = 1000 / 60; this.k = this.base = 1; this.gaps = []; this.probe = 12; this.doubt = 0; this.doubtN = 1; this.raf = this.last = this.err = 0; this.late = this.n = this.share = this.drag = 0; this.gpu = this.cpu = 0; this.gs = []; this.cs = []; this.rest = 60; this.seen = 0;
    this.auto = this.free = this.brisk = true; this.wall = this.serial = false; // auto: control is on. free: it may change the size. brisk: a fast screen may be used to the full. wall, serial: see below
    this.fits(dpr, area); this.size = this.start; this.level = 2; this.cap = 9; this.capT = this.capN = 0; this.over = this.under = this.missN = 0; this.shy = 6; this.wait = 1; this.waitN = 4; this.boost = .6; this.held = 0; this.was = null; this.lean = this.lap = 0;
  }
  // smallest, first and largest size worth drawing, in pixels per point
  fits(dpr, area) {
    this.dpr = dpr; const most = Math.sqrt(4.4e6 / area); if (dpr >= 2.4) { this.low = 1.7; this.floor = 1.25; this.start = 2.1; this.top = Math.min(dpr, 2.7); } else if (dpr >= 1.6) { this.low = dpr * .78; this.floor = dpr * .6; this.start = dpr; this.top = dpr * 1.2; } else { this.low = dpr * .85; this.floor = dpr * .62; this.start = dpr; this.top = dpr * 1.4; }
    this.low = Math.min(this.low, most * .8); this.floor = Math.min(this.floor, most * .6); this.top = Math.max(this.low, Math.min(this.top, most)); this.start = Math.min(this.start, this.top); this.size = clamp(this.size || this.start, this.floor, this.top);
  }
  get step() { return this.P * this.k; } // time from one picture to the next, in ms
  get fast() { return this.k < this.base; } // more pictures than the usual sixty or so
  // Safari starts on a picture only when the one before is finished and handed over (serial), so script and chip have to share the time between
  // two pictures. Where that is too little, above a hundred a second or on a busy phone (lap), every refresh shows what was drawn since the one
  // before, and the next picture is begun right after it. That is one refresh later, and in return both have nearly all of the time.
  get ahead() { return this.serial && (this.step < 9.5 || this.lap > 0); }
  // smallest size worth having for the sake of more pictures. The pixels of a phone are tiny; on a computer screen the extra pictures must not cost sharpness
  get lowest() { return this.dpr >= 2.4 ? Math.min(1.5, this.low) : this.dpr < 1.6 ? Math.min(this.dpr * .97, this.top) : this.low; }

  // ---- time. Called at every refresh; returns how far the game moves on in ms, or 0 to leave this refresh out
  tick(t) {
    const gap = t - this.raf, G = this.gaps; this.raf = t; if (gap > 1 && gap < 250) G.push(gap); if (this.probe > 0) { this.last = t; if (--this.probe === 0) this.tune(); return 0; } if (G.length >= 48) this.beat();
    const ms = t - this.last; if (ms < this.step - this.P * (this.k < 2 ? .5 : this.wall ? .2 : .3)) return 0; this.last = t; if (ms > 400) { this.err = 0; this.rest = Math.max(this.rest, 8); return Math.min(ms, 50); }
    // a phone reports whole milliseconds, which would make the scenery twitch at speed: the time is taken as a whole number of refreshes, and what is lost in rounding is handed back bit by bit
    const m = Math.round(ms / this.P); this.count(ms); if (m < 1 || m > 12 || Math.abs(ms - m * this.P) > Math.min(this.P * .3, 3.4)) { this.err = 0; return Math.min(ms, 50); } this.err += ms - m * this.P; const c = this.err * .06; this.err -= c; return Math.min(m * this.P + c, 50);
  }
  // ---- the time between two refreshes. How often the screen is refreshed shows only while nothing is being drawn: a picture that is late
  // can shift the next calls. So a few refreshes are left out for it at the start, when a race begins, and when something looks odd.
  look() { this.probe = 9; this.gaps.length = 0; }
  tune() {
    const s = this.gaps.slice(2).sort((a, b) => a - b), n = s.length; this.gaps.length = 0; if (n < 4) return; const c = s.slice(n >> 2, n - (n >> 2)), q = c.reduce((a, b) => a + b, 0) / c.length, p = KNOWN.find(v => Math.abs(v - q) < v * .055) ?? q;
    if (p < 3.5 || p > 45 || Math.abs(p - this.P) < .05) return; this.P = p; this.pick(); this.err = 0; this.gs.length = 0; this.n = this.late = 0;
  }
  beat() {
    const G = this.gaps, P = this.P, all = G.reduce((a, b) => a + b, 0) / G.length, q = G.sort((a, b) => a - b)[Math.floor(G.length * .2)]; G.length = 0; if (this.doubt > 0) this.doubt--;
    // more calls than the screen was thought to be refreshed: have another look
    if (all < P * .95 && this.doubt < 1) { this.doubt = 20 * this.doubtN; this.doubtN = Math.min(20, this.doubtN * 3); return this.look(); }
    // Longer gaps can also mean that this device cannot keep up. Only if it had time to spare is the screen itself slower (saving power, another display)
    if (q < P * 1.4 || Math.max(this.gpu, this.cpu) > q * .55) return; if (this.fast) this.rue(); this.look();
  }
  // even steps at sixty to a hundred pictures a second. That is where every device starts
  pick() { let k = 1; while (1000 / (this.P * (k + 1)) >= 58) k++; this.k = this.base = k; }
  count(ms) { if (this.rest > 0) { this.rest--; return; } const x = Math.min(3, ms / this.step - 1); this.n++; this.late += x; this.drag += (x - this.drag) * .025; if (this.n < 90) return; this.share = Math.max(0, this.late / this.n); this.n = this.late = 0; this.watch(); }

  // ---- what a picture costs. A chip that has little to do slows itself down to save power, so a long time alone does not mean that it is at its limit.
  // Only if pictures come late as well is the scene drawn smaller.
  // gpu: ms the graphics chip worked, or, with wall set, ms from handing over the last command until it was done.
  // An iPhone's clock counts in whole milliseconds, hence averages.
  measured(ms) { const G = this.gs; G.push(ms); if (G.length < 5) return; G.sort((a, b) => a - b); this.gpu = (G[1] + G[2] + G[3]) / 3; G.length = 0; this.weigh(); }
  spent(ms) { const C = this.cs; C.push(ms); if (C.length < 30) return; C.sort((a, b) => a - b); let v = 0; for (let i = 5; i < 25; i++) v += C[i]; this.cpu = v / 20; C.length = 0; }
  // Share of the time between two pictures that goes into making one. Up to a hundred a second, script and chip should both be done with
  // a picture before the next refresh: only then does every one of them appear after the same delay. Above that they work on two pictures
  // at once, and it is enough that each of them keeps up. In Safari, gpu then stands for everything that is done from one refresh on.
  get load() { const t = this.step; return t >= 9.5 && !this.ahead ? (this.gpu + this.cpu * .8 + .6) / t : Math.max(this.gpu, this.cpu * 1.2) / t; }
  aim(t = this.step) { return t >= 9.5 ? this.ahead ? [.60, .82, .98] : [.56, .70, .84] : this.serial ? [.86, .98, 1.14] : this.wall ? [.70, .82, .98] : [.68, .77, .92]; } // room to spare, about right, too much
  weigh() {
    if (!this.auto || this.rest > 0) return; this.seen++; if (this.capT > 0 && --this.capT === 0) this.cap = 9;
    if (this.fast) { if (this.was) this.boost = clamp((this.gpu - (this.serial ? this.cpu + 1 : 0)) / (this.was.gpu * (.35 + .65 * (this.size / this.was.size) ** 2)), .4, 1.3); if (++this.held > 90) this.waitN = 4; } else if (this.sprint()) return;
    const l = this.load, [lo, best, hi] = this.aim(), least = this.fast ? this.lowest : this.low; const hard = this.serial ? l > hi + .1 : Math.max(this.gpu, this.cpu) > this.step * .93; this.over = l > hi && (this.drag > .008 || hard) ? this.over + 1 : 0; this.under = l < lo ? this.under + 1 : 0;
    if (this.over >= 2) {
      this.over = 0; if (this.serial && !this.ahead) { this.lap = 1; this.pause(); } else if (this.free && this.size > least + .01) { this.cap = Math.min(this.cap, this.size * .97); this.capT = 60 * 2 ** Math.min(4, this.capN++); this.to(this.size * Math.sqrt(clamp(1 - (1 - best / l) * 1.35, .45, .94)), least); }
      else if (this.fast) { if (this.free && !this.lean) { this.lean = 1; this.pause(); this.onLevel?.(this.level); } else this.calm(); } else if (!this.free) return; else if (this.level > 0) this.set(this.level - 1); else if (1000 / (this.P * (this.k + 1)) >= 47) this.slower(); else if (this.size > this.floor + .01) this.to(this.size * .88, this.floor); else if (this.P * this.k < 30) this.slower();
    } else if (this.under >= 4) {
      this.under = 0; const top = Math.min(this.top, this.cap); if (this.k > this.base && l * this.k / (this.k - 1) < hi * .92 && --this.shy < 0) this.faster(); else if (!this.free) return; else if (this.level < 2 && this.size >= this.low * .98) this.set(this.level + 1); else if (this.size < top * .985) this.to(this.size * Math.sqrt(clamp(1 + (best / l - 1) * .7, 1.08, 1.6)), top);
    }
  }
  // the first judgement of a device, and one that says it cannot keep up, should not take long
  get hasty() { return this.auto && (this.seen < 3 || this.over > 0 || this.fast && this.held < 3); }

  // ---- fast screens. How much a chip can do shows only when it is asked for it: with time to spare it runs slowly to save power. So after a
  // rough guess the full rate is simply tried, and given up for a while if it does not work out.
  sprint() {
    const n = this.k - 1, t = this.P * n; if (!this.brisk || n < 1 || t > 12.6 || !this.gpu || this.free && this.level < 2) return false;
    const want = this.aim(t)[2] * t - (t >= 9.5 ? this.cpu * .8 + .6 : this.serial ? this.cpu * .75 + 1 : 0), s = this.size * Math.sqrt(clamp((want / (this.gpu * this.boost) - .35) / .65, 0, 9)), need = this.lowest;
    if (this.cpu * .8 > t * .92 || s < (this.free ? need : this.size) * .99 || --this.wait >= 0) return false; this.was = { gpu: this.gpu, size: this.size }; this.k = n; this.held = 0; this.cap = 9; this.capN = 0; if (this.free) this.to(Math.min(this.size, Math.max(s, need)), need); this.pause(60); this.onRate?.(); return true;
  }
  rue() { this.wait = this.waitN = Math.min(300, this.waitN * 3); }
  // back to the usual rate, with as sharp a picture as there was then
  calm() { this.rue(); this.k = this.base; this.cap = 9; this.capN = 0; if (this.lean) { this.lean = 0; this.onLevel?.(this.level); } const s = clamp(this.was?.size ?? this.start, this.low, this.top); if (this.free && Math.abs(s - this.size) > s * .02) { this.size = s; this.onSize?.(); } this.pause(); this.onRate?.(); }

  to(s, lim) { s = s < this.size ? Math.max(s, lim) : Math.min(s, lim); if (Math.abs(s - this.size) < this.size * .02) return; this.size = s; this.pause(); this.onSize?.(); }
  set(l) { this.level = l; this.pause(); this.onLevel?.(l); }
  slower() { this.k++; this.shy = this.shyN = Math.min(400, (this.shyN || 3) * 2); this.pause(); } faster() { this.k--; this.pause(); }
  pause(n = 40) { this.rest = Math.max(this.rest, n); this.gs.length = 0; this.over = this.under = 0; this.n = this.late = this.drag = 0; } // after a change, and after anything that upsets the timing
  // pictures that come late although the chip has time to spare. On a fast screen, every second or third refresh is easier to keep than every one
  watch() {
    if (!this.auto) return; const much = this.fast ? .08 : .10; this.missN = this.share > much ? this.missN + (this.fast && this.share > .35 ? 2 : 1) : 0; if (this.missN < 3) return; this.missN = 0; if (this.fast) return this.free && this.size > this.lowest + .01 ? this.to(this.size * .88, this.lowest) : this.calm(); if (!this.free) return; const known = this.gpu > 0;
    if (1000 / (this.P * (this.k + 1)) >= 47) return this.slower(); if (known) return;
    // nothing tells how busy the chip is: try once whether fewer pixels help, and take it back if they do not
    if (this.trial) { if (this.share > this.trial.share * .6) { this.to(this.trial.size, this.top); this.trial = null; this.missN = -40; } else this.trial = null; } else if (this.size > this.low + .01) { this.trial = { size: this.size, share: this.share }; this.to(this.size * .84, this.low); }
  }
}

// Measures how long the graphics chip is busy with a picture. Browsers on computers can tell exactly. iPhones cannot; there a marker is
// put after the last command and looked for every millisecond until the chip has passed it.
export class Gauge {
  constructor(gl, tell, hasty = () => false) {
    this.gl = gl; this.tell = tell; this.hasty = hasty; this.n = 0; this.busy = this.on = false; this.x = gl.getExtension('EXT_disjoint_timer_query_webgl2'); this.fails = 0;
    // Timers that start one another are held back after a few rounds, to thirty a second when a phone saves power. With a message in between the count starts again.
    const C = new MessageChannel(); C.port1.onmessage = () => setTimeout(this.look, 1); this.soon = f => { this.look = f; C.port2.postMessage(0); };
  }
  get wall() { return !this.x; }
  get every() { return this.x ? 7 : this.hasty() ? 7 : 21; } // odd, because every second picture may be without a new mirror
  begin(now) {
    if (this.busy || !now && ++this.n % this.every) return; const gl = this.gl; this.on = true; if (this.x) { this.q = gl.createQuery(); gl.beginQuery(this.x.TIME_ELAPSED_EXT, this.q); }
  }
  // t0: from when on the time counts
  end(t0 = performance.now()) {
    if (!this.on) return; this.on = false; this.busy = true; const gl = this.gl, x = this.x, q = this.q, over = v => { this.busy = false; if (v > 0) this.tell(v); }; let s = null;
    if (x) gl.endQuery(x.TIME_ELAPSED_EXT); else { s = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush(); if (!s) return over(0); }
    const look = () => {
      const t = performance.now() - t0; if (gl.isContextLost()) return over(0);
      if (x) { if (gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) { const v = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6; gl.deleteQuery(q); if (v <= 0 && ++this.fails > 8) { this.x = null; } return over(gl.getParameter(x.GPU_DISJOINT_EXT) ? 0 : v); } } else if (gl.getSyncParameter(s, gl.SYNC_STATUS) === gl.SIGNALED) { gl.deleteSync(s); return over(t); }
      if (t > 1200) { x ? gl.deleteQuery(q) : gl.deleteSync(s); if (x && ++this.fails > 3) this.x = null; return over(0); } x ? setTimeout(look, 6) : this.soon(look);
    }; setTimeout(look, x ? 6 : 1);
  }
}
