// Through the pits. A car on its way in is driven to the edge of the road; from there it runs on rails, past the speed limit, into its box, and back out to the circuit.
import { SURF } from './surface.js';
import { fit, grips, worst, lifeOf, pick, wrong, TYRES } from './tyres.js';
import { Driver } from './driver.js';
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v), smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const LIMIT = 80 / 3.6, FINE = 30; // seconds for a race without the stop that the rules ask for
const LEAD = 230, SHIFT = 15, BRAKE = 15;

export class Pits {
  constructor(sim) {
    this.sim = sim; const P = this.P = sim.track.data.pit; this.on = !!P; if (!P) return; const T = sim.track; this.side = P.side; this.st = P.st; this.n = P.x.length; this.L = (this.n - 1) * P.st; this.lim = P.lim; this.o = {}; this.o2 = {};
    const e = P.e; let a = 0; while (e[a] < -1.05) a++; let b = this.n - 1; while (e[b] < -.6) b--; this.d0 = a * P.st; this.d1 = b * P.st; this.s0 = P.s[a]; this.s1 = P.s[b]; // the rails begin and end at the edge of the road
    this.span = T.wrapS(this.s1 - this.s0); let k = a; while (e[k] < 4.5) k++; this.from = P.s[k]; k = b; while (e[k] < 4.5) k--; this.to = T.wrapS(P.s[k] - this.from); // between these two places a car can be behind the wall
    this.way = { v: 0, n: null };
  }
  // how fast the rails may be taken: not too much in their bends, and at the end no more than the circuit allows there
  speeds() {
    const T = this.sim.track, P = this.P, pr = this.sim.profile, n = this.n, v = this.vm = new Float32Array(n);
    for (let i = 0; i < n; i++) { const a = Math.max(0, i - 2), b = Math.min(n - 1, i + 2), x1 = P.x[i] - P.x[a], z1 = P.z[i] - P.z[a], x2 = P.x[b] - P.x[i], z2 = P.z[b] - P.z[i], k = a < i && b > i ? 2 * Math.abs(x2 * z1 - z2 * x1) / (Math.hypot(x1, z1) * Math.hypot(x2, z2) * Math.hypot(x1 + x2, z1 + z2)) : 0; v[i] = Math.min(95, Math.sqrt(15 / Math.max(k, 1e-3))); if (i * P.st > this.lim[1] && P.e[i] < 5) v[i] = Math.min(v[i], pr.v[Math.floor(T.wrapS(P.s[i] + 6)) % T.N] * .88); }
    for (let i = n - 2; i >= 0; i--) v[i] = Math.min(v[i], Math.sqrt(v[i + 1] * v[i + 1] + 2 * 9 * P.st)); return v;
  }
  box(c) { return this.P.box + (c.idx % this.P.n) * this.P.step; }
  // a point on the way, d metres from its beginning: place, height, heading, slope
  at(d, o) {
    const P = this.P, u = clamp(d, 0, this.L - .01) / this.st, i = Math.floor(u), t = u - i, n = this.n - 1, a = Math.max(0, i - 1), b = Math.min(n, i + 1), c = Math.min(n, i + 2);
    const f = A => A[i] + .5 * t * (A[b] - A[a] + t * (2 * A[a] - 5 * A[i] + 4 * A[b] - A[c] + t * (3 * (A[i] - A[b]) + A[c] - A[a]))), g = A => .5 * (A[b] - A[a] + t * (2 * (2 * A[a] - 5 * A[i] + 4 * A[b] - A[c]) + 3 * t * (3 * (A[i] - A[b]) + A[c] - A[a])));
    o.x = f(P.x); o.z = f(P.z); o.y = f(P.y); const dx = g(P.x), dz = g(P.z), l = Math.hypot(dx, dz) || 1; o.tx = dx / l; o.tz = dz / l; o.grade = g(P.y) / l; o.s = P.s[i] + this.sim.track.delta(P.s[b], P.s[i]) * t; return o;
  }
  // d where the way passes a station of the lap
  find(s) { const T = this.sim.track, P = this.P; let best = 0, bd = 1e9; for (let i = 0; i < this.n; i++) { const q = Math.abs(T.delta(P.s[i], s)); if (q < bd) { bd = q; best = i; } } return clamp((best + T.delta(s, P.s[best]) / this.st) * this.st, 0, this.L); }
  // metres from a car to where the way in begins, along the lap
  ahead(c) { return this.sim.track.wrapS(this.s0 - c.loc.s); }

  drive(dt) {
    const S = this.sim, T = S.track; if (!this.on || (S.phase !== 'race' && S.phase !== 'finish')) return;
    for (const c of S.cars) {
      if (c.remote || c.gone || c.hold) continue; if (c.pit) { this.rail(c, dt); continue; }
      const to = T.delta(this.s0, c.loc.s);
      if (c.box != null && !c.finished && to > -6 && to < LEAD && c.progress > 0) this.lead(c, to); else if (c.lead) this.leave(c);
      if (!c.pit && c.loc.n * this.side > 0 && T.wrapS(c.loc.s - this.from) < this.to && Math.abs(c.loc.n) > (this.side > 0 ? T.wl : T.wr)[c.loc.i] + S.world.barrier(this.side > 0 ? 0 : 1, c.loc.i) + .4) this.enter(c, true); // ended up behind the wall
    }
  }
  // the computer takes the car to the edge of the road and slows it down
  lead(c, to) {
    const S = this.sim, T = S.track; if (!c.lead) { c.lead = true; if (!c.driver) { c.hand = c.assist; c.driver = new Driver(c, T, S.profile, { pace: .94 }); c.driver.offset = c.loc.n - T.at(T.rl, c.loc.s); c.assist = { tc: 1, abs: 1, esc: 1, counter: 1, auto: true }; c.input.shift = 0; } S.emit('lead', { car: c }); }
    const D = c.driver, sd = this.side, here = to, n0 = c.loc.n; D.offset = D.offsetT = 0;
    D.way = { v: Math.sqrt(54 * 54 + 2 * BRAKE * c.tg * Math.max(0, to)), n: (i, d) => { const edge = sd * ((sd > 0 ? T.wl : T.wr)[i] - 1.25), q = smooth(LEAD * .85, 25, here - d), line = here > LEAD * .8 ? n0 + (T.rl[i] - n0) * smooth(0, 60, d) : T.rl[i]; return line + (edge - line) * q; } };
    if (to <= 0) this.enter(c, false);
  }
  leave(c) { c.lead = false; if (c.driver) c.driver.way = null; if (c.hand) { c.driver = null; c.assist = c.hand; c.hand = null; } }
  enter(c, stray) {
    const S = this.sim, T = S.track; if (!c.driver) { c.hand = c.assist; c.driver = new Driver(c, T, S.profile, { pace: .94 }); } c.driver.way = null; c.lead = false;
    const d = stray ? this.find(c.loc.s) : this.d0, o = this.at(d, this.o), lx = o.tz, lz = -o.tx, at = this.box(c), v = Math.max(4, c.vx * (Math.sin(c.yaw) * o.tx + Math.cos(c.yaw) * o.tz)); let turn = c.yaw - Math.atan2(o.tx, o.tz); turn = Math.atan2(Math.sin(turn), Math.cos(turn));
    c.pit = { d: d + (stray ? 0 : Math.max(0, (c.x - o.x) * o.tx + (c.z - o.z) * o.tz)), v, off: (c.x - o.x) * lx + (c.z - o.z) * lz, turn, from: d, at, ph: c.box != null && d < at - 30 ? 'in' : 'out', t: 0, T: 0, in: c.total }; c.pit.off0 = c.pit.off; c.lap.valid = false; c.ghostT = 0; S.emit('pitin', { car: c, stop: c.pit.ph === 'in' });
  }
  // one step on the rails
  rail(c, dt) {
    const S = this.sim, T = S.track, p = c.pit, P = c.P, over = this.P.over * this.side, L = this.lim; let v = 95;
    const vm = this.vm || this.speeds(), u = Math.min(this.n - 1.01, p.d / this.st), ui = Math.floor(u); v = (vm[ui] + (vm[ui + 1] - vm[ui]) * (u - ui)) * Math.sqrt(clamp(c.tg, .45, 1));
    if (p.d < L[0]) v = Math.min(v, Math.sqrt(LIMIT * LIMIT + 2 * BRAKE * (L[0] - p.d))); else if (p.d < L[1]) v = Math.min(v, LIMIT); if (p.ph === 'in') v = Math.min(v, Math.sqrt(2 * 6.5 * Math.max(0, p.at - p.d)) + .3);
    p.idle = p.v < .5 && (p.ph !== 'stop' || p.t > p.T) ? (p.idle || 0) + dt : Math.max(0, (p.idle || 0) - dt * 2); const free = p.idle > 7; // never wait for each other for ever
    if (!free) for (const o of S.cars) { if (o === c || !o.pit) continue; const g = o.pit.d - p.d; if (g > .01 && g < 45 && Math.abs(o.pit.off - p.off) < 2.3) v = Math.min(v, Math.max(0, o.pit.v + (g - 7.4) * 1.3)); } // nobody runs into the car in front
    if (p.ph === 'stop') {
      v = 0; p.v = 0; const was = p.t; p.t += dt; if (was < p.T * .45 && p.t >= p.T * .45) { const k = c.box ?? c.tyre; fit(c, k); grips(c, S.wet); c.box = null; c.stops = (c.stops || 0) + 1; c.stopLap = c.progress / T.length; S.emit('fitted', { car: c, k }); }
      if (p.t >= p.T && (free || !S.cars.some(o => o !== c && o.pit && o.pit.ph !== 'stop' && Math.abs(o.pit.off) < 2.4 && o.pit.d > p.d - 19 && o.pit.d < p.d + 6))) { p.ph = 'out'; S.emit('pitgo', { car: c, t: p.t }); }
    } else if (p.ph === 'in' && p.at - p.d < .06) { p.d = p.at; p.v = v = 0; p.ph = 'stop'; p.t = 0; p.T = 2.2 + Math.random() * .8 + (Math.random() < .10 ? .9 + Math.random() * 1.4 : 0); S.emit('pitstop', { car: c, T: p.T }); }
    const acc = Math.min(11 * Math.min(1, c.tg + .05), .86 * P.power / (P.mass * Math.max(p.v, 8))) - P.kd * p.v * p.v / P.mass, a = clamp((v - p.v) / dt, -34, acc); p.v = Math.max(0, p.v + a * dt); if (p.ph === 'in' && p.v < .35 && p.at - p.d > .05) p.v = .35; const go = p.v * dt; p.d += go;
    // sideways: from where the car came in onto the way, out to the box, and back into the lane
    const q = p.off0 * (1 - smooth(0, 60, p.d - p.from)), b = p.ph === 'out' && p.t === 0 ? 0 : over * smooth(p.at - SHIFT, p.at - 2, p.d) * (1 - smooth(p.at + .8, p.at + SHIFT - 1.5, p.d)), off = q + b, slew = go > 1e-5 ? clamp((off - p.off) / go, -.45, .45) : p.slew || 0; p.off = off; p.slew = slew; p.turn *= Math.exp(-dt * 3.2);
    const o = this.at(p.d, this.o), f = this.at(p.d + 3, this.o2), yaw = Math.atan2(o.tx, o.tz) + Math.atan(slew) + p.turn; let r = yaw - c.yaw; r = Math.atan2(Math.sin(r), Math.cos(r)); if (Math.abs(r) > .4 && !p.turn) r = 0; c.r = dt ? r / dt : 0; c.yaw = Math.atan2(Math.sin(yaw), Math.cos(yaw));
    c.x = o.x + o.tz * off; c.z = o.z - o.tx * off; c.vx = p.v; c.vy = 0; c.ax += (a - c.ax) * Math.min(1, dt * 12); c.ay = 0; const s = T.wrapS(o.s); T.locate(c.x, c.z, s, c.loc); if (Math.abs(T.delta(c.loc.s, s)) > 14) { c.loc.s = s; c.loc.i = Math.floor(s) % T.N; }
    const bend = Math.atan2(f.tx * o.tz - f.tz * o.tx, f.tx * o.tx + f.tz * o.tz) / 3; c.steer += (clamp(bend * 3.1 + slew * .25, -.35, .35) - c.steer) * Math.min(1, dt * 10); const lift = p.ph === 'stop' ? smooth(.06, .32, p.t) * (1 - smooth(p.T - .36, p.T - .12, p.t)) * .085 : 0;
    const y = c.lap && this.sim.ground ? o.y : o.y; c.hz += (y + lift - c.hz) * Math.min(1, dt * 24); c.vhz = 0; c.pitch += (Math.atan(o.grade) + c.ax * 9e-4 - c.pitch) * Math.min(1, dt * 10); c.roll += (0 - c.roll) * Math.min(1, dt * 8); c.throttle = p.ph !== 'stop' && a > .5 ? .8 : 0; c.brake = a < -2 || p.ph === 'stop' ? 1 : 0;
    while (c.gear < 8 && p.v * 3.6 > P.gearTop[c.gear - 1] * .92) c.gear++; while (c.gear > 1 && p.v * 3.6 < P.gearTop[c.gear - 2] * .62) c.gear--; c.rpm += (clamp(p.v * 3.6 / P.gearTop[c.gear - 1] * P.redline, P.idle * (p.ph === 'stop' && p.t > p.T * .8 ? 2 : 1), P.redline) - c.rpm) * Math.min(1, dt * 14);
    const work = p.ph === 'stop' ? p.t / p.T : 0; for (let i = 0; i < 4; i++) { const u = work - i * .012; c.w[i].pull = work ? smooth(.13, .30, u) * (1 - smooth(.56, .76, u)) : 0; } // wheels come off and new ones go on
    for (const w of c.w) { w.omega = p.ph === 'stop' ? 0 : p.v / P.R; w.spin += w.omega * dt; w.Fz = 1962; w.slip = p.ph === 'out' && p.v < 8 && p.v > .3 ? 1.35 : .2; w.kappa = w.alpha = 0; w.ground = w.h = y + w.x * o.grade; w.surf = SURF.RUNOFF; w.comp = w.lastComp = 0; w.heat *= 1 - dt * .4; if (p.ph !== 'stop') w.temp += (.68 - w.temp) * dt * .05; }
    c.wheelsOff = 0; c.kerb = 0; c.scrape = 0; c.offT = 0; c.stuckT = 0; c.reverse = false; c.contact = 0; if (p.d >= this.d1 && p.ph === 'out') this.back(c);
  }
  back(c) {
    const S = this.sim, T = S.track, p = c.pit, yaw = c.yaw, x = c.x, z = c.z, v = p.v; c.pit = null; for (const w of c.w) w.pull = 0; c.reset(c.loc.s, c.loc.n, v); c.x = x; c.z = z; c.yaw = yaw; T.locate(x, z, c.loc.s, c.loc); c.lastS = c.loc.s; c.ghostT = 1.8; c.box = null; c.pitLoss = c.total - p.in;
    const own = c.hand; this.leave(c); if (!own && c.driver) { c.driver.offset = c.loc.n - T.at(T.rl, c.loc.s); c.driver.offsetT = 0; } S.emit('pitout', { car: c, t: c.pitLoss });
  }

  // ---- what the computer's drivers decide
  plan(c) { const S = this.sim, m = S.must && S.laps > 1 ? 1 : 0; c.nerve = (Math.random() - .5) * .12; c.planLap = m ? 1 + Math.floor(Math.random() * Math.max(1, S.laps - 1)) : 0; c.sureT = 0; }
  // how wet the road will be on average over so many laps, beginning in so many seconds
  coming(laps, wait = 0) { const S = this.sim; if (!S.sky) return S.wet; const T = clamp(Math.max(laps, .3) * S.profile.time * 1.06, 25, 170); let w = 0; for (const f of [.12, .38, .64, .9]) w += S.sky.at(S.skyTime + wait + f * T) / 4; return w; }
  // the right tyre for a car that comes in the next time it passes the pits
  best(c) { const S = this.sim, n = Math.max(.3, this.togo(c)), w = this.coming(n, this.ahead(c) / S.track.length * S.profile.time * 1.1 + 20); return pick(n, S.laps, w, w, Math.max(.01, S.wearRate), c.meta?.player ? 0 : c.nerve); }
  // laps that are left when the way in is reached
  togo(c) { return this.sim.laps - (c.progress + this.ahead(c)) / this.sim.track.length; }
  think(c) {
    const S = this.sim; if (!this.on || c.finished || c.pit || c.cut) return; if (c.box != null) { if (!c.lead) c.box = this.best(c); return; } const left = this.togo(c); if (left < .02) return; const wet = S.wet, soon = S.sky ? S.sky.at(S.skyTime + 40) : wet, w = worst(c), age = c.age / S.track.length;
    const off = wrong(c.tyre, wet) && wrong(c.tyre, soon * .6 + wet * .4), must = S.must && !c.stops && (left < 1.05 || (c.progress / S.track.length > c.planLap - .6)); let go = must;
    if (off && left > .25) { c.sureT += 1; if (c.sureT > 3 + (c.idx * 3) % 7) go = true; } else c.sureT = 0; // it takes a moment to be sure about the weather
    if (S.wearRate > 0 && !go) { const per = age > .6 ? w / age : 1 / lifeOf(c.tyre, S.laps, S.wearRate), end = w + per * left; if (end > 1.04 + c.nerve && (w > .70 + c.nerve || (w > .45 && left < lifeOf(0, S.laps, S.wearRate) * .85)) && left > .6) go = true; }
    if (!go) return; const k = this.best(c), later = S.sky ? S.sky.at(S.skyTime + 100) : wet; if (!must && off && left > 1.1 && wrong(k, later) && !(c.tyre < 3 && wet > .5)) { c.sureT = 0; return; } c.box = k; // not for a tyre that would be wrong again a lap later
  }
}
