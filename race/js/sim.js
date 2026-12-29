// Race simulation without any rendering: cars, contacts, drivers, timing. Runs in the browser and in tests.
import { Car, SPEC } from './physics.js';
import { Driver, skillProfile } from './driver.js';
import { TYRES, fit, wear, grips, pick } from './tyres.js';
import { Pits, FINE } from './pit.js';
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export const POINTS = [10, 8, 6, 5, 4, 3, 2, 1]; // team race: what each finishing place is worth
const ELIM = { first: 45, every: 30 }, PASS = { time: 45, bonus: 6, gap: 78 };
const RUSH = { gap: 600, spare: 6, pay: [[1.62, .042], [1.44, .038], [1.29, .032], [1.17, .024]], least: .72 }; // gates: metres apart, seconds in hand at the start, share of the ideal time paid for the next stretch and how fast that falls, by level
const HUNT = { time: 55, hold: 20, pace: [.70, .76, .80, .83], more: [.028, .024, .021, .018], chase: .075 };

export class Sim {
  constructor(track, ground, world) {
    this.track = track; this.ground = ground; this.world = world; this.cars = []; this.time = 0; this.events = []; this.rule = '';
    this.spec = { ...SPEC, ...track.data.setup }; this.profile = skillProfile(track, track.rl, this.spec, 1); this.dStep = 20; this.nStep = Math.ceil(track.length / this.dStep);
    this.pits = new Pits(this); this.wet = 0; this.wearRate = 0; this.sky = null; this.must = false; this.phase = 'idle'; this.laps = 3; this.mode = 'trial'; this.lights = 0; this.tick = 0;
  }
  // entries: [{player, livery, num, name, skill, side}] in grid order. rule: '' plain, 'team' points for two sides,
  // 'elim' the last car goes every half minute, 'pass' overtake as many as possible before the clock runs out
  // 'rush' gates that pay seconds, 'chase' one car after the other has to be caught and kept behind, 'drill' one corner against the clock: out is where it starts, opt.len its length
  setup(mode, entries, laps, rule = '', out = [0, 0], opt = {}) {
    this.opt = opt; this.cuts = []; this.gates = 0; this.gate = this.hunt = null; this.mode = mode; this.laps = laps; this.rule = rule; this.cut = ELIM.first; this.left = PASS.time; this.passed = 0; this.over = false; this.time = 0; this.cars = []; this.events.length = 0; this.phase = mode === 'race' ? 'grid' : 'run'; this.lights = 0; this.finishOrder = [];
    this.wearRate = opt.wear || 0; this.must = !!opt.must && laps > 1; this.sky = opt.sky || null; this.wet = this.sky ? this.sky.at(0) : 0; this.live = mode === 'race' && this.pits.on && !!opt.pits; const low = this.wearRate > 0 || (this.sky && this.sky.type > 1); // live: tyres count and can be changed
    entries.forEach((e, i) => {
      const c = new Car(this.track, this.ground, e.spec || this.spec); c.meta = e; c.idx = i; c.box = c.pit = null; c.lead = false; c.stops = 0; c.age = 0; c.wet = this.wet;
      if (mode === 'race') { c.reset(this.track.startLine - 8 * i - 3.6, i % 2 ? -3.3 : 3.3); c.hold = true; } else { const s = this.track.wrapS(out[0] + (rule === 'pass' && i ? 20 + i * PASS.gap : 0)), k = Math.floor(s); c.reset(s, this.track.rl[k], i ? 40 : out[1]); }
      if ((!e.player && !e.peer) || e.auto) { c.driver = new Driver(c, this.track, skillProfile(this.track, this.track.rl, this.spec, e.skill ?? 1, low), { pace: e.pace ?? 1 }); c.assist = { tc: 1, abs: 1, esc: 1, counter: 1, auto: true }; c.react = .16 + Math.random() * .22; }
      if (this.live) { this.pits.plan(c); const first = c.planLap || (this.laps <= 3 ? this.laps : Math.max(1, Math.round(this.laps * (.4 + Math.random() * .3)))); let k = e.tyre ?? (c.driver ? pick(this.wearRate ? first : 1, this.laps, this.pits.coming(first), this.pits.coming(first), Math.max(.01, this.wearRate), c.nerve + .08) : 1); if (c.driver && e.tyre == null && k < 2 && Math.random() < .25) k++; fit(c, k); c.first = k; grips(c, this.wet); } else c.tyre = 0;
      c.lap = this.clean();
      c.progress = this.track.delta(c.loc.s, 0); c.lastS = c.loc.s; c.finished = false; c.ghostT = 0; c.stuckT = 0; c.wrongT = 0; c.contact = 0; c.total = 0; this.cars.push(c);
    });
    this.player = this.cars.find(c => c.meta.player); if (rule === 'rush') this.setGate(); if (rule === 'chase') { for (const c of this.cars) if (c !== this.player) this.park(c); this.hunt = { n: 0 }; this.call(); } this.out = out; if (rule === 'drill') this.retry(); if (rule === 'pass') for (const c of this.cars) if (c !== this.player) { const v = c.driver.profile.v[Math.floor(c.loc.s)] * c.driver.pace; c.reset(c.loc.s, c.loc.n, v); c.lastS = c.loc.s; } this.rank();
  }
  clean() { return { n: 0, start: 0, time: 0, last: null, best: null, sec: 0, s1: null, s2: null, sectors: [], valid: true, trace: new Float32Array(this.nStep + 1).fill(-1), prog: 0, offT: 0 }; }
  emit(type, d = {}) { this.events.push({ type, ...d }); }

  step(dt) {
    this.time += dt; this.tick++; if (this.sky && this.tick % 60 === 0) { this.wet = this.sky.at(this.skyTime); for (const c of this.cars) c.wet = this.wet; }
    for (const c of this.cars) {
      if (c.driver && !c.remote) { if (this.tick % 12 === (c.idx * 5) % 12) this.traffic(c); if (c.hold) { c.input.throttle = this.lights >= 3 ? .35 : 0; c.input.brake = 1; c.input.steer = 0; } else c.driver.update(dt); if (c.coolT > 0) { c.coolT -= dt; } }
      if (!c.remote && this.tick % 6 === (c.idx % 6)) this.wake(c);
      if (this.live && !c.remote && !c.gone) { if (!c.pit && !c.hold && this.tick % 12 === (c.idx * 7) % 12) wear(c, dt * 12, c.speed * dt * 12, this); if (c.driver && !c.meta.player && this.phase === 'race' && this.tick % 340 === (c.idx * 41) % 340) this.pits.think(c); }
    }
    if (this.live) this.pits.drive(dt);
    for (const c of this.cars) if (!c.gone && !c.pit) c.remote ? c.follow(dt) : c.step(dt);
    this.contacts(dt);
    for (const c of this.cars) if (!c.gone) this.timing(c, dt);
    if (this.rule === 'elim') this.eliminate(dt); else if (this.rule === 'pass') this.overtaking(dt); else if (this.rule === 'rush') this.rushing(dt); else if (this.rule === 'chase') this.hunting(dt); else if (this.rule === 'drill') this.drilling();
    if (this.tick % 12 === 0) this.rank();
  }

  // the last car on the road is taken out each time the clock runs down; whoever is left alone has won
  eliminate(dt) {
    for (const c of this.cars) if (c.cut && !c.gone && (c.leave -= dt) < 0 && c !== this.player) { c.gone = c.out = true; c.vx = c.vy = 0; }
    if (this.over || (this.phase !== 'race' && this.phase !== 'finish')) return; const net = this.netClock; this.cut = net ? ELIM.first + ELIM.every * this.cuts.length - net() : this.cut - dt; if (this.waits?.()) return; // online one phone decides for everybody
    if (net) { const on = this.cars.filter(c => !c.cut), gone = on.filter(c => c.out); if (gone.length && on.length - gone.length === 1) { this.takeOut(gone[0]); return; } } if (this.cut > 0) return; this.cut += ELIM.every; this.rank(); this.takeOut(this.order.filter(c => !c.cut).at(-1));
  }
  takeOut(c) {
    const live = this.order.filter(q => !q.cut), now = q => (this.netClock ? this.netClock() : q.total); if (!c || c.cut || live.length < 2) return; this.cuts.push(c.idx);
    c.cut = live.length; c.cutTime = now(c); c.ghostT = 1e9; c.leave = 5; if (c.driver) { c.driver.pace *= .62; c.retired = true; } this.emit('cut', { car: c, left: live.length - 1 }); if (live.length === 2) { const w = live.find(q => q !== c); this.over = true; w.finished = true; w.finishTime = now(w); this.emit('won', { car: w }); } this.rank();
  }
  // gates along the road pay seconds, fewer and fewer. It ends when the clock has run out
  rushing(dt) {
    if (this.over || this.phase !== 'run') return; this.left -= dt; if (this.player.progress >= this.gate.at) { const by = this.gate.pay; this.gates++; this.left += by; this.setGate(); this.emit('gate', { n: this.gates, by }); } if (this.left <= 0) { this.left = 0; this.over = true; this.emit('time', { n: this.gates }); }
  }
  setGate() {
    const T = this.track, st = T.length / Math.max(4, Math.round(T.length / RUSH.gap)), [f, d] = RUSH.pay[this.opt.level ?? 1], from = this.gate?.at ?? this.player.progress, par = a => { let t = 0; for (let s = Math.floor(a); s < a + st; s++) t += 1 / Math.max(8, this.profile.v[Math.floor(T.wrapS(s))]); return t; };
    if (!this.gate) this.left = par(from) * f + RUSH.spare; this.gate = { at: from + st, s: T.wrapS(from + st), pay: Math.round(par(from + st) * Math.max(RUSH.least, f - d * this.gates) * 10) / 10 };
  }
  // one rival at a time: catch him, get past, keep him behind for a while. Each one is faster than the last
  hunting(dt) {
    if (this.over || this.phase !== 'run') return; const H = this.hunt, me = this.player, c = H.car, d = c.progress - me.progress; for (const o of this.cars) if (o !== me && o !== c && !o.gone && o.progress - me.progress < -150) this.park(o);
    if (H.hold) {
      if ((H.t += dt) > 2.5) c.driver.pace = H.fast; if (d > 5.6) { H.hold = false; c.driver.pace = H.slow; this.emit('lost', { car: c }); } else if ((H.keep -= dt) <= 0) { H.n++; c.driver.pace = H.slow * .8; this.emit('beat', { car: c, n: H.n }); this.call(); }
    } else { this.left -= dt; if (d < -5.6) { H.hold = true; H.keep = HUNT.hold; H.t = 0; this.emit('caught', { car: c }); } else if (this.left <= 0) { this.left = 0; this.over = true; this.emit('time', { n: H.n }); } }
  }
  park(c) { c.gone = c.out = true; c.ghostT = 1e9; c.vx = c.vy = 0; }
  // the next rival joins further on, behind a bend if there is one
  call() {
    const H = this.hunt, T = this.track, me = this.player, L = this.cars.filter(c => c !== me), c = L[H.n % L.length], i = me.loc.i, turn = a => Math.abs(Math.atan2(Math.sin(T.yaw[(i + a) % T.N] - T.yaw[i]), Math.cos(T.yaw[(i + a) % T.N] - T.yaw[i]))); let a = 170; while (a < 290 && turn(a) < .7) a += 10;
    const to = me.progress + a, s = T.wrapS(to), k = Math.floor(s); H.slow = Math.min(.985, HUNT.pace[this.opt.level ?? 1] + HUNT.more[this.opt.level ?? 1] * H.n); H.fast = Math.min(1, H.slow + HUNT.chase); H.car = c; H.hold = false; this.left = HUNT.time;
    c.gone = c.out = c.finished = false; c.ghostT = 0; c.stuckT = 0; c.driver.pace = H.slow; c.driver.offset = c.driver.offsetT = 0; c.reset(s, T.rl[k], c.driver.profile.v[k] * H.slow); c.progress = to; c.lastS = c.loc.s; c.lapN = undefined;
  }
  // one corner: from a flying start to a line behind it
  drilling() { const c = this.player, d = c.progress - this.from - this.opt.len; if (this.over || d < 0) return; this.over = true; const t = c.lap.time - d / Math.max(c.speed, 5); this.emit('drill', { t, valid: c.lap.valid }); }
  // slower cars are spread along the road ahead; one that has been passed and dropped out of sight joins again further on
  overtaking(dt) {
    if (this.over || this.phase !== 'run') return; const me = this.player, T = this.track; this.left -= dt; let front = me.progress; for (const c of this.cars) if (c !== me && c.progress > front) front = c.progress;
    for (const c of this.cars) {
      if (c === me) continue; const d = c.progress - me.progress; if (!c.done && d < -5.6) { c.done = true; this.passed++; this.left += PASS.bonus; this.emit('pass', { car: c, by: 1 }); } else if (c.done && d > 5.6) { c.done = false; this.passed--; this.left -= PASS.bonus; this.emit('pass', { car: c, by: -1 }); }
      if (c.done && d < -110) { const to = Math.max(front + PASS.gap * (.85 + Math.random() * .4), me.progress + 420), s = T.wrapS(to), k = Math.floor(s); front = to; c.driver.pace = Math.min(.97, (c.meta.pace ?? .8) + this.passed * .005); c.reset(s, T.rl[k], c.driver.profile.v[k] * c.driver.pace); c.progress = to; c.lastS = c.loc.s; c.lapN = undefined; c.done = false; c.stuckT = 0; c.driver.offset = c.driver.offsetT = 0; }
    }
    if (this.left <= 0) { this.left = 0; this.over = true; this.emit('time', { n: this.passed }); }
  }
  // points of both sides if the race ended now
  score() { const p = [0, 0]; for (const c of this.cars) p[c.meta.side ? 1 : 0] += POINTS[c.pos - 1] || 0; return p; }

  // slipstream and turbulent air from cars ahead
  wake(c) {
    let tow = 0, dirty = 0; const v = c.speed; if (v > 25) for (const o of this.cars) {
      if (o === c || o.speed < 20 || o.gone || o.pit) continue; const d = this.track.delta(o.loc.s, c.loc.s); if (d < 3 || d > 60) continue; const l = Math.abs(o.loc.n - c.loc.n), w = 1.5 + d * .045; if (l > w * 1.6) continue; const k = Math.max(0, 1 - l / (w * 1.6)) * (1 - d / 62); tow = Math.max(tow, k * .30); dirty = Math.max(dirty, k * .11 * Math.max(0, 1 - d / 34));
    } c.tow += (tow - c.tow) * .12; c.dirty += (dirty - c.dirty) * .12;
  }

  // where a computer driver wants to be on the road, and how fast it may close on others
  traffic(c) {
    const T = this.track, D = c.driver, s = c.loc.s, n = c.loc.n, v = c.speed, i = Math.floor(s) % T.N, rl = T.rl[i], lo = -(T.wr[i] - 1.12), hi = T.wl[i] - 1.12; let tn = this.rule === 'pass' && c !== this.player ? (c.idx % 2 ? T.wl[i] : -T.wr[i]) * .52 : rl, lim = null, busy = false; // slow traffic keeps to one side of the road
    if (c.pit) return; if (c.lead) { D.offset = D.offsetT = 0; }
    if (c.retired) { tn = rl > 0 ? lo : hi; D.offsetT = tn - rl; D.limitV = null; return; }
    if (this.mode === 'race' && c.progress < 420 && v < 78) { const k = clamp((c.progress - 60) / 260, 0, 1); tn = n + (tn - n) * k * k; } // hold your lane off the grid
    // look for a way past the car ahead
    let ahead = null, ad = 1e9; for (const o of this.cars) { if (o === c || o.ghostT > 0 || o.pit) continue; const d = T.delta(o.loc.s, s); if (d > 6.2 && d < ad && d < 14 + v * .9) { ad = d; ahead = o; } }
    if (ahead) {
      const o = ahead, close = v - o.speed, j = (i + Math.round(ad)) % T.N, pot = D.profile.v[(i + 30) % T.N] * D.pace; const mate = this.rule === 'team' && o.meta.side === c.meta.side, catching = mate ? pot > o.speed + 5 : pot > o.speed + .5 || close > .6; // team-mates do not fight each other
      if (catching && (ad / Math.max(close, .5) < 3.2 || ad < 15)) {
        let k = 0; for (let q = 30; q < 160; q += 10) k += T.k[(i + q) % T.N]; const L = T.wl[j] - 1.12 - o.loc.n, R = o.loc.n + T.wr[j] - 1.12; let left = L + clamp(k * 30, -2.5, 2.5) > R; if (D.side) left = D.side > 0 ? L > 2.3 : R <= 2.3; const room = left ? L : R;
        if (room > 2.45) { D.side = left ? 1 : -1; busy = true; const want = o.loc.n + (left ? 1 : -1) * Math.min(3.0, room), f = clamp((26 - ad) / 14, .25, 1); tn += (want - tn) * f; }
      }
      // follow: the car ahead will be slower by the time the brakes bite, so work with where it is going
      const rel = Math.abs(o.loc.n - T.rl[j] - n + rl), raw = Math.abs(o.loc.n - n), dn = ad > 10 ? rel : Math.min(rel, raw), vo = Math.max(2, o.speed + Math.min(0, o.ax) * .26), gap = 8.2 + v * .05, oOff = o.driver ? o.driver.offsetT : o.loc.n - T.rl[j], merge = Math.min(Math.abs(o.loc.n - tn), Math.abs(oOff - tn + rl)) < 2.2 && ad < gap + 5; if (dn < 2.2 || merge) lim = Math.min(vo + (ad - gap) * (ad < gap ? 1.6 : .7) + (ad > 26 ? 7 : 0), Math.sqrt(Math.max(1, vo * vo + 44 * (ad - gap))));
    }
    if (!busy) D.side = 0;
    // a team-mate right behind the wheel is let through
    if (this.rule === 'team' && !busy) for (const o of this.cars) { if (o === c || o.meta.side !== c.meta.side || !o.meta.player && !o.peer) continue; const d = T.delta(s, o.loc.s); if (d > 5 && d < 11 + v * .28 && o.speed > v - 3) { const sd = T.wl[i] - rl > rl + T.wr[i] ? 1 : -1; tn = rl + sd * 3.1; lim = Math.min(lim ?? 999, Math.max(20, D.profile.v[(i + 20) % T.N] * .93)); break; } }
    // cars alongside own their piece of road; the zone grows with closing speed so that nobody turns in on a car that is about to be there
    for (const o of this.cars) {
      if (o === c || o.ghostT > 0 || o.pit) continue; const d = T.delta(o.loc.s, s), close = v - o.speed; if (d > 7.2 + Math.max(0, close) * 1.1 || d < -7.2 - Math.max(0, -close) * .9) continue;
      const dn = o.loc.n - n; if (Math.abs(dn) < 1.55 && Math.abs(d) > 5.8) continue; const gap = 2.7, back = d > .5 || (d > -.5 && c.idx > o.idx);
      if (dn < 0) { if (tn < o.loc.n + gap) tn = o.loc.n + gap; if (tn > hi) { tn = hi; if (back && dn > -2.5) lim = Math.min(lim ?? 999, o.speed - 1.8); } } else { if (tn > o.loc.n - gap) tn = o.loc.n - gap; if (tn < lo) { tn = lo; if (back && dn < 2.5) lim = Math.min(lim ?? 999, o.speed - 1.8); } }
      if (back && Math.abs(dn) < 2.15) lim = Math.min(lim ?? 999, o.speed - .8); D.alongside = true;
    }
    tn = clamp(tn, lo, hi); D.offsetT = c.lead ? 0 : tn - rl; D.limitV = lim; D.busy = busy;
  }

  impulse(c, px, pz, jx, jz) { const m = c.P.mass, rx = px - c.x, rz = pz - c.z, sy = Math.sin(c.yaw), cy = Math.cos(c.yaw); c.vx += (jx * sy + jz * cy) / m; c.vy += (jx * cy - jz * sy) / m; c.r += (rz * jx - rx * jz) / c.P.Iz * .62; }
  velAt(c, px, pz) { const sy = Math.sin(c.yaw), cy = Math.cos(c.yaw), rx = px - c.x, rz = pz - c.z; return [c.vx * sy + c.vy * cy + c.r * rz, c.vx * cy - c.vy * sy - c.r * rx]; }
  corners(c) { const P = c.P, sy = Math.sin(c.yaw), cy = Math.cos(c.yaw), w = P.width / 2, o = c._c || (c._c = new Float64Array(16)); let k = 0; for (const [x, y] of [[P.front, w * .9], [P.front, -w * .9], [-P.rear, w * .8], [-P.rear, -w * .8], [P.a, w], [P.a, -w], [-P.b, w], [-P.b, -w]]) { o[k++] = c.x + x * sy + y * cy; o[k++] = c.z + x * cy - y * sy; } return o; }

  contacts() {
    const W = this.world, C = this.cars;
    if (W) for (const c of C) {
      if (c.remote || c.pit) continue;
      const B = c.loc.n > 0 ? W.barrier(0, c.loc.i) + this.track.wl[c.loc.i] : W.barrier(1, c.loc.i) + this.track.wr[c.loc.i]; if (Math.abs(c.loc.n) < B - 5.5) continue;
      const L = W.near(c.x, c.z, 3.6, c.loc.s); if (!L.length) continue; const q = this.corners(c);
      for (const i of L) {
        const ax = W.seg[i * 5], az = W.seg[i * 5 + 1], nx = W.nx[i], nz = W.nz[i], tx = -nz, tz = nx, dx = W.seg[i * 5 + 2] - ax, dz = W.seg[i * 5 + 3] - az, l = W.len[i], ux = dx / l, uz = dz / l, soft = W.soft[i] > 0;
        for (let k = 0; k < 16; k += 2) {
          const px = q[k], pz = q[k + 1], d = (px - ax) * nx + (pz - az) * nz, u = (px - ax) * ux + (pz - az) * uz; if (d >= 0 || d < -2.6 || u < -.15 || u > l + .15) continue;
          const [vx, vz] = this.velAt(c, px, pz), vn = vx * nx + vz * nz, vt = vx * tx + vz * tz; c.x += nx * -d * .45; c.z += nz * -d * .45; if (vn < 0) {
            const rx = px - c.x, rz = pz - c.z, rn = rz * nx - rx * nz, eff = 1 / (1 / c.P.mass + rn * rn / c.P.Iz * .62), e = soft ? .06 : .16, j = -(1 + e) * vn * eff * .6, mu = soft ? .45 : .22, jt = -clamp(vt * eff * .5, -mu * j, mu * j); this.impulse(c, px, pz, nx * j + tx * jt, nz * j + tz * jt); const hit = -vn; c.contact = Math.max(c.contact, hit); if (hit > 1.2) this.emit('wall', { car: c, x: px, z: pz, v: hit, nx, nz, soft }); else if (Math.abs(vt) > 6) this.emit('scrape', { car: c, x: px, z: pz, v: Math.abs(vt), nx, nz });
          }
        }
      }
    }
    for (let a = 0; a < C.length; a++) for (let b = a + 1; b < C.length; b++) { const p = C[a], q = C[b]; if (p.ghostT > 0 || q.ghostT > 0 || p.pit || q.pit || (p.remote && q.remote)) continue; if ((p.x - q.x) ** 2 + (p.z - q.z) ** 2 < 36 && Math.abs(p.hz - q.hz) < 3) this.pair(p, q); }
  }
  // oriented boxes, separating axes
  pair(a, b) {
    const P = a.P, hw = P.width / 2 * .95, hl = (P.front + P.rear) / 2 * .98, mid = (P.front - P.rear) / 2; const f = c => [Math.sin(c.yaw), Math.cos(c.yaw)], A = f(a), B = f(b), ca = [a.x + A[0] * mid, a.z + A[1] * mid], cb = [b.x + B[0] * mid, b.z + B[1] * mid], dx = cb[0] - ca[0], dz = cb[1] - ca[1]; let best = 1e9, nx = 0, nz = 0;
    for (const [ux, uz] of [A, [A[1], -A[0]], B, [B[1], -B[0]]]) { const d = dx * ux + dz * uz, ra = hl * Math.abs(A[0] * ux + A[1] * uz) + hw * Math.abs(A[1] * ux - A[0] * uz), rb = hl * Math.abs(B[0] * ux + B[1] * uz) + hw * Math.abs(B[1] * ux - B[0] * uz), o = ra + rb - Math.abs(d); if (o <= 0) return; if (o < best) { best = o; const s = d < 0 ? -1 : 1; nx = ux * s; nz = uz * s; } }
    // contact point: average of corners inside the other box
    let px = 0, pz = 0, n = 0; const ins = (c, F, x, z) => { const ex = x - c[0], ez = z - c[1]; return Math.abs(ex * F[0] + ez * F[1]) < hl + .05 && Math.abs(ex * F[1] - ez * F[0]) < hw + .05; };
    for (const [c, F, o, G] of [[ca, A, cb, B], [cb, B, ca, A]]) for (const s of [-1, 1]) for (const t of [-1, 1]) { const x = c[0] + F[0] * hl * s + F[1] * hw * t, z = c[1] + F[1] * hl * s - F[0] * hw * t; if (ins(o, G, x, z)) { px += x; pz += z; n++; } } if (!n) { px = (ca[0] + cb[0]) / 2; pz = (ca[1] + cb[1]) / 2; n = 1; } px /= n; pz /= n;
    // of two cars simulated on different phones each moves only its own
    const push = best * .35, ka = a.remote ? 0 : b.remote ? .8 : .5, kb = b.remote ? 0 : a.remote ? .8 : .5; a.x -= nx * push * ka; a.z -= nz * push * ka; b.x += nx * push * kb; b.z += nz * push * kb; const [ax, az] = this.velAt(a, px, pz), [bx, bz] = this.velAt(b, px, pz), vn = (bx - ax) * nx + (bz - az) * nz; if (vn >= 0) return; const tx = -nz, tz = nx, vt = (bx - ax) * tx + (bz - az) * tz, m = P.mass, I = P.Iz / .62, ra = (pz - a.z) * nx - (px - a.x) * nz, rb = (pz - b.z) * nx - (px - b.x) * nz, eff = 1 / (2 / m + ra * ra / I + rb * rb / I), j = -(1.12) * vn * eff * .7, jt = -clamp(vt * eff * .4, -.25 * j, .25 * j); if (!b.remote) this.impulse(b, px, pz, nx * j + tx * jt, nz * j + tz * jt); if (!a.remote) this.impulse(a, px, pz, -nx * j - tx * jt, -nz * j - tz * jt); const h = -vn; if (h > .5) { a.contact = Math.max(a.contact, h); b.contact = Math.max(b.contact, h); this.emit('bump', { a, b, x: px, z: pz, v: h }); }
  }

  timing(c, dt) {
    if (c.remote) { c.lastS = c.loc.s; c.contact *= .985; const f = Math.sin(c.yaw) * c.loc.tx + Math.cos(c.yaw) * c.loc.tz; c.wrongT = f < -.3 && c.speed > 3 ? 1 : 0; return; }
    const T = this.track, L = c.lap, s = c.loc.s, ds = T.delta(s, c.lastS); c.lastS = s; if (Math.abs(ds) < 60) c.progress += ds; c.contact *= .985;
    // the distance counted has to agree with where the car is. After a short cut over the grass it is put right; whoever turns up on a different part of the circuit is taken back to where he left it
    const gap = T.delta(s, T.wrapS(c.progress)); if (Math.abs(gap) < 400) { c.progress += gap; c.strayT = 0; } else if (this.strays && (c.strayT = (c.strayT || 0) + dt) > 1.2) { this.rescue(c, T.wrapS(c.progress)); return; } if (c.ghostT > 0) c.ghostT -= dt;
    if (this.phase === 'run' || this.phase === 'race' || this.phase === 'finish') c.total += dt;
    const run = this.phase !== 'grid' && this.phase !== 'idle'; if (!run) return; if (this.rule === 'drill') { this.practise(c, dt); return; } const lapN = Math.floor(c.progress / T.length);
    if (L.open) { L.time += dt; const k = Math.floor(s / this.dStep); if (L.trace[k] < 0 && Math.abs(c.progress - (L.base + s)) < 30) L.trace[k] = L.time; if (L.sec === 0 && s >= T.sectors[0] && s < T.sectors[0] + 400) { L.s1 = L.time; L.sec = 1; this.emit('sector', { car: c, k: 0, t: L.s1 }); } else if (L.sec === 1 && s >= T.sectors[1] && s < T.sectors[1] + 400) { L.s2 = L.time - L.s1; L.sec = 2; this.emit('sector', { car: c, k: 1, t: L.s2 }); } }
    // track limits: all four wheels beyond the line
    if (c.wheelsOff === 4 && c.speed > 12) { c.offT = (c.offT || 0) + dt; if (c.offT > .25 && L.valid && L.open) { L.valid = false; this.emit('limits', { car: c }); } } else c.offT = 0;
    if (c.lapN === undefined) c.lapN = lapN;
    if (lapN > c.lapN) { // over the line
      c.lapN = lapN; const over = clamp((c.progress - lapN * T.length) / Math.max(c.speed, 5), 0, .1);
      if (L.open) { const t = L.time - over, full = L.sec === 2; const rec = { car: c, time: t, valid: L.valid && full, s: [L.s1, L.s2, full ? t - L.s1 - L.s2 : null], trace: L.trace, n: L.n }; if (full || this.mode === 'race') { L.last = t; rec.best = rec.valid && (L.best == null || t < L.best); if (rec.best) L.best = t; this.emit('lap', rec); } }
      L.n++; L.open = true; L.time = over; L.sec = 0; L.s1 = L.s2 = null; L.valid = true; L.base = lapN * T.length; L.trace = new Float32Array(this.nStep + 1).fill(-1); L.trace[0] = over;
      if (this.mode === 'race' && !c.finished && this.rule !== 'elim' && L.n > this.laps && this.phase !== 'grid') this.finish(c, over);
    }
    // stuck cars go back to the circuit
    if (c.driver && !c.hold && !c.finished) { if (c.speed < 2.2) { c.stuckT += dt; if (c.stuckT > 3.2) this.rescue(c); } else c.stuckT = Math.max(0, c.stuckT - dt * 2); }
    const fw = Math.sin(c.yaw) * c.loc.tx + Math.cos(c.yaw) * c.loc.tz; c.wrongT = fw < -.3 && c.speed > 3 ? c.wrongT + dt : 0;
  }
  // back to where the run begins
  retry() { const c = this.player, s = this.track.wrapS(this.out[0]); c.reset(s, this.track.at(this.track.rl, s), this.out[1]); c.tow = c.dirty = 0; c.progress = this.from = this.track.delta(c.loc.s, 0); c.lastS = c.loc.s; c.lapN = undefined; c.ghostT = c.stuckT = c.strayT = c.wrongT = c.offT = 0; c.finished = false; c.lap = this.clean(); c.lap.open = true; c.lap.n = 1; this.over = false; if (c.driver) c.driver.offset = c.driver.offsetT = 0; }
  practise(c, dt) { const L = c.lap; if (!this.over) L.time += dt; if (c.wheelsOff === 4 && c.speed > 12) { c.offT = (c.offT || 0) + dt; if (c.offT > .25 && L.valid && !this.over) { L.valid = false; this.emit('limits', { car: c }); } } else c.offT = 0; const fw = Math.sin(c.yaw) * c.loc.tx + Math.cos(c.yaw) * c.loc.tz; c.wrongT = fw < -.3 && c.speed > 3 ? c.wrongT + dt : 0; }
  // a computer car that another phone was running until now
  adopt(c) { if (this.live) { const k = c.tyre; fit(c, k, .9); for (const w of c.w) w.wear = .35; grips(c, this.wet); this.pits.plan(c); c.stops = c.stops || 0; c.box = c.pit = null; } const q = c.remote?.q; if (q) { c.vx = q.vx; c.vy = 0; c.r = 0; c.gear = q.gear; for (const w of c.w) w.omega = c.vx / c.P.R; } c.remote = null; c.hold = false; const n = Math.floor(c.progress / this.track.length); c.lapN = n; c.lap.n = n + 1; c.lap.open = true; c.lap.base = n * this.track.length; c.lap.sec = 0; c.lastS = c.loc.s; c.ghostT = 0; if (c.driver) c.driver.offset = c.loc.n - this.track.at(this.track.rl, c.loc.s); }
  // race laps are open from lights out
  openRace() { for (const c of this.cars) { c.lap.open = true; c.lap.n = 1; c.lap.time = 0; c.lap.base = 0; c.lapN = 0; c.lap.sec = 0; } }
  finish(c, over) { c.finished = true; c.finishTime = (this.netClock ? this.netClock() : this.raceTime) - over; if (this.live && this.must && !c.stops && !c.remote) { c.finishTime += FINE; c.fine = FINE; this.emit('fine', { car: c }); } this.finishOrder.push(c); this.emit('finish', { car: c }); if (c.driver) c.driver.pace *= .72; if (c.meta.player) this.phase = 'finish'; }
  rescue(c, s = c.loc.s) { if (c.pit) return; if (c.lead) this.pits.leave(c); let n = clamp(c.loc.n, -3, 3); for (const o of this.cars) if (o !== c && Math.abs(this.track.delta(o.loc.s, s)) < 7 && Math.abs(o.loc.n - n) < 2.6) n = o.loc.n > 0 ? -3 : 3; const keep = c.progress, lap = c.lap; c.reset(s, n, 9); c.progress = keep + this.track.delta(c.loc.s, this.track.wrapS(keep)); c.lastS = c.loc.s; c.lap = lap; c.ghostT = 2.4; c.stuckT = 0; c.strayT = 0; if (c.driver) { c.driver.offset = n - this.track.at(this.track.rl, s); } this.emit('rescue', { car: c }); }
  get skyTime() { return this.netClock ? this.netClock() : this.phase === 'grid' ? 0 : this.raceTime; }
  get raceTime() { return this.cars[0] ? Math.max(...this.cars.map(c => c.total)) : 0; }
  rank() { const o = this.order = this.cars.slice().sort((a, b) => (a.cut || 0) - (b.cut || 0) || (b.finished ? 1 : 0) - (a.finished ? 1 : 0) || (a.finished ? a.finishTime - b.finishTime : (a.out ? 1 : 0) - (b.out ? 1 : 0) || b.progress - a.progress)); o.forEach((c, i) => (c.pos = i + 1)); }
  gap(a, b) { return Math.max(0, (b.progress - a.progress)) / Math.max(a.speed, 12); } // seconds a is behind b
}
Sim.prototype.strays = true; // tests that put cars somewhere by hand switch this off
