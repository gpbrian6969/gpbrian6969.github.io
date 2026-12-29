// Online racing over a channel that everyone in the room shares: the page's own one, or on the website a direct line between the phones.
// Everyone simulates their own car and tells the others where it is; the first driver on the grid still
// present also runs the computer cars, and in an elimination race decides who is out. Nothing here is trusted: every incoming value is checked before use.
import { WEB, meet, person } from './place.js';
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v), ang = a => Math.atan2(Math.sin(a), Math.cos(a));
const num = (v, d = 0) => (typeof v === 'number' && isFinite(v) ? v : d), RATE = 1000 / 16;
export const cleanName = s => String(s ?? '').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, '').trim().slice(0, 12);

export class Net {
  constructor() { this.status = 'off'; this.joined = 0; this.base = null; this.no = 1; this.members = []; this.me = ''; this.host = ''; this.off = 0; this.rtt = null; this.samples = []; this.seen = new Map(); this.echo = {}; this.race = null; this.name = ''; this.team = 0; this.side = 0; this.place = 0; this.opt = { laps: 3, ai: 1, tr: 0, ty: 0, sky: 0, wear: 1, must: 1 }; this.onChange = () => { }; this.onRace = () => { }; this.onCuts = () => { }; }
  clock() { return performance.now(); }
  shared() { return this.clock() + (this.isHost ? 0 : this.off); } // the host's clock, in ms
  get racing() { return !!this.race && !this.race.over; }
  get isHost() { return !!this.me && this.me === this.host; }
  set(s) { if (s !== this.status) { this.status = s; this.onChange(); } }

  // ---- getting in. Everyone with the page open shares one channel; a room is simply the people who chose the same number.
  async open(no = this.no) {
    this.no = no; this.want = true; if (this.busy) return; this.busy = true;
    try {
      if (!this.base) {
        this.set('wait');
        const wait = ms => new Promise(r => setTimeout(() => r(null), ms)), base = await Promise.race([meet(), wait(25000)]); if (!base) return this.set('none'); this.base = base; this.since = this.clock();
        base.onPeers(ch => { if (this.joined) this.heard(ch.peers); else this.onChange(); }, e => this.ended(e)); base.onConnection?.(ok => { this.linked = ok; this.onChange(); }, () => { });
        Promise.race([person(), wait(8000)]).then(async u => { if (!u) return; this.user = u; const me = await u.me(); if (!this.name && me.name) { this.name = cleanName(me.name); if (this.joined) this.put({ n: this.name }); this.onChange(); } }).catch(() => { });
      }
      while (this.want && this.joined !== this.no) await this.enter(this.no);
    } catch (e) { this.ended(e); } finally { this.busy = false; }
  }
  here_(no) { return this.base.peers().filter(p => p.kind === 'viewer' && !p.sameTab && num(p.presence?.rm) === no && num(p.presence?.j)); }
  async enter(no) {
    this.exit(true); this.set('wait'); this.base.go?.(no); // wait for the connection, then a moment for the others to show up
    const t0 = this.clock(); while (this.linked === false && this.clock() - t0 < 12000) { await new Promise(q => setTimeout(q, 100)); if (!this.want || this.no !== no) return; } if (this.linked === false) { this.base.go?.(0); return this.set('lost'), this.want = false; } if (!WEB) await new Promise(q => setTimeout(q, this.clock() - this.since > 4000 ? 200 : 1800)); if (!this.want || this.no !== no) return;
    const there = this.here_(no), last = there.reduce((m, p) => Math.max(m, num(p.presence.j)), 0), taken = there.map(p => num(p.presence.t)); if (taken.includes(this.team)) { const f = [0, 1, 2, 3, 4].find(q => !taken.includes(q)); if (f !== undefined) { this.team = f; this.onTeam?.(f); } }
    this.samples = []; this.off = 0; this.rtt = null; this.echo = {}; this.lastE = null; this.joined = no; this.inT = this.clock(); this.chosen = false; await this.base.presence({ rm: no, j: WEB ? this.firstIn(no) : last + 1, n: this.name, t: this.team, y: this.side, w: this.place, s: 'l', p: this.stamp() }); this.heard(this.base.peers()); this.set('in');
    clearInterval(this.beat); this.beat = setInterval(() => { if (this.racing) return; this.heard(this.base.peers()); this.put({ p: this.stamp(), e: this.isHost ? this.echo : null, o: this.isHost ? this.opt : null }); }, 280);
  }
  // On the website the others only turn up once you are in, so the time of entering decides who was there first and is the host.
  firstIn(no) { return (this.times ??= {})[no] ??= Date.now(); }
  exit(keep) { clearInterval(this.beat); if (this.joined) { this.joined = 0; this.base.presence({ rm: null, j: null, n: null, t: null, y: null, w: null, s: null, p: null, e: null, o: null, g: null, x: null, k: null, c: null, a: null, f: null, b: null, u: null }).catch(() => { }); } this.race = null; this.members = []; this.host = ''; this.key = ''; if (!keep) { this.want = false; this.base?.go?.(0); this.set('off'); } }
  ended(e) { const c = e?.code; clearInterval(this.beat); this.joined = 0; this.want = false; this.members = []; this.base = null; this.set(['revoked', 'not_granted', 'not_permitted', 'capability_disabled', 'capability_removed'].includes(c) ? 'none' : 'lost'); }
  stamp() { return Math.round(this.clock() * 10) / 10; }
  put(patch) { if (this.joined) this.base.presence(patch).catch(() => { }); }

  // ---- everyone's state, at most once per frame
  heard(peers) {
    const now = this.clock(), L = []; for (const p of peers) {
      if (p.kind !== 'viewer') continue; const d = p.presence || {}; if (p.sameTab) this.me = p.peer; const j = num(d.j); if (!j || num(d.rm) !== this.joined) continue;
      L.push({ id: p.peer, by: p.by, me: p.sameTab, j, name: cleanName(d.n), team: clamp(Math.round(num(d.t)), 0, 4), side: num(d.y) ? 1 : 0, place: num(d.w), state: d.s === 'r' ? 'r' : d.s === 'd' ? 'd' : 'l', d }); const m = L[L.length - 1], mark = num(d.p) + num(d.c?.[0]) * 1e-3, q = this.seen.get(m.id); if (!q || q.mark !== mark) this.seen.set(m.id, { mark, t: now }); m.quiet = !m.me && now - this.seen.get(m.id).t > 7000;
    }
    L.sort((a, b) => a.j - b.j || (a.id < b.id ? -1 : 1)); const key = L.map(m => [m.id, m.name, m.team, m.side, m.place, m.state, m.quiet].join()).join(';') + JSON.stringify(L[0]?.d.o || 0); this.members = L; const H = L.find(m => !m.quiet); this.host = H?.id || '';
    // someone who was here first already drives for your team: take another one, unless you chose it here yourself
    if (WEB && !this.chosen && !this.race) { const me = L.find(m => m.me); if (me && me.team === this.team && L.some(m => m.team === me.team && (m.j < me.j || (m.j === me.j && m.id < me.id)))) { const f = [0, 1, 2, 3, 4].find(q => !L.some(m => m.team === q)); if (f !== undefined) { this.team = f; this.onTeam?.(f); this.put({ t: f }); } } }
    // clock offset to the host from round trips; the quickest recent one is the most honest
    if (this.isHost) { this.off = 0; for (const m of L) { const p = num(m.d.p); if (!m.me && p && this.echo[m.id]?.[0] !== p) this.echo[m.id] = [p, this.stamp()]; } for (const k in this.echo) if (!L.some(m => m.id === k)) delete this.echo[k]; }
    else if (H && !this.racing) { const h = H.d, e = Array.isArray(h.e?.[this.me]) ? h.e[this.me] : null; if (this.sampleHost !== this.host) { this.sampleHost = this.host; this.samples = []; } if (e && num(h.p) && e[0] !== this.lastE) { this.lastE = e[0]; const rtt = now - num(e[0]) - (num(h.p) - num(e[1])); if (rtt >= 0 && rtt < 3000) { this.samples.push({ rtt, off: ((num(e[1]) - num(e[0])) + (num(h.p) - now)) / 2 }); if (this.samples.length > 40) this.samples.shift(); const b = this.samples.reduce((m, q) => (q.rtt < m.rtt ? q : m)); this.off = b.off; this.rtt = b.rtt; } } }
    // a start called by the host
    if (!this.isHost && H && !this.racing) { const g = this.readRace(H.d.g); if (g && g.id !== this.lastRace && g.m.some(q => q[0] === this.me) && g.t - this.shared() > 1500) { this.lastRace = g.id; this.join(g); } }
    if (this.race) this.feed(); if (key !== this.key) { this.key = key; this.onChange(); }
  }
  // weather, wear, whether a stop is needed, and the seed that makes the weather the same for everybody
  readRules(w) { const L = Array.isArray(w) ? w : [], n = (i, hi) => clamp(Math.round(num(L[i])), 0, hi); return { sky: n(0, 4), wear: n(1, 2), must: n(2, 1), seed: n(3, 2e9) || 1 }; }
  readRace(g) { if (!g || typeof g !== 'object' || !Array.isArray(g.m) || g.m.length > 8 || !g.m.length || !num(g.t) || typeof g.id !== 'number') return null; return { id: g.id, t: g.t, laps: clamp(Math.round(num(g.laps, 3)), 1, 20), ai: clamp(Math.round(num(g.ai, -1)), -1, 3), tr: num(g.tr), ty: clamp(Math.round(num(g.ty)), 0, 2), w: this.readRules(g.w), m: g.m.map(q => [typeof q?.[0] === 'string' ? q[0].slice(0, 64) : '', clamp(Math.round(num(q?.[1])), 0, 4), clamp(Math.round(num(q?.[2], 1)), 1, 99), num(q?.[3]) ? 1 : 0]) }; }

  // ---- racing
  // host: decide the grid and the moment the lights go out
  start(nums, paint) {
    const ty = clamp(this.opt.ty | 0, 0, 2), two = ty === 1, L = this.members.filter(m => m.state !== 'r' && !m.quiet).slice(0, 8); if (!this.isHost || !L.length || L.some(m => m.place !== this.opt.tr)) return; const used = new Set(), m = L.map(q => { let n = nums[q.team]; let k = 0; while (used.has(n)) n = nums[5 + k++]; used.add(n); return [q.id, two ? paint[q.side] : q.team, n, two ? q.side : 0]; });
    if (this.opt.ai >= 0) for (let i = 0; m.length < 8; i++) { let k = 0, n = nums[5]; while (used.has(n)) n = nums[5 + ++k]; used.add(n); const sd = two && m.filter(q => q[3]).length < m.length / 2 ? 1 : 0; m.push(['', two ? paint[sd] : (L.length + i) % 5, n, sd]); }
    for (let i = m.length - 1; i > 0; i--) { const k = Math.floor(Math.random() * (i + 1)); [m[i], m[k]] = [m[k], m[i]]; } const g = { id: Math.floor(Math.random() * 1e9), t: Math.round(this.clock() + 11500), laps: this.opt.laps, ai: this.opt.ai, tr: this.opt.tr, ty, m, w: [this.opt.sky ?? 0, this.opt.wear ?? 0, this.opt.must ?? 0, 1 + Math.floor(Math.random() * 1e9)] }; this.lastRace = g.id; this.put({ g, e: this.echo }); this.join({ ...g, w: this.readRules(g.w) });
  }
  join(g) { this.race = { ...g, off: this.isHost ? 0 : this.off, cars: null, sent: 0, epoch: this.isHost ? 1 : 0, boss: this.isHost }; this.put({ s: 'r', x: g.id, k: this.isHost ? 1 : null, c: null, f: null, b: null, a: null, u: null }); this.onRace(this.race); }
  now() { return (this.clock() + this.race.off - this.race.t) / 1000; } // race clock: 0 when the lights go out
  attach(cars) { const R = this.race; R.cars = cars; this.mine = cars.find(c => c.meta.player); cars.forEach((c, i) => { const id = R.m[i][0]; if (id === this.me) return; c.remote = new Remote(() => this.now()); c.peer = id; }); if (R.boss) this.takeOver(1); }
  here(id) { return this.members.find(m => m.id === id); }
  // Who runs the computer cars: the phone with the highest number. Whoever steps in for a phone that left or went silent
  // takes the next number, so the old one gives way when it comes back.
  lead() { const R = this.race; let b = null; for (const q of R.m) { const m = q[0] && this.here(q[0]); if (!m || num(m.d.x) !== R.id) continue; const k = m.me ? (R.running ? R.epoch : 0) : num(m.d.k); if (k > 0 && (!b || k > b.k)) b = { m, k }; } return b; }
  chief() { return this.lead()?.m.id || ''; }
  takeOver(epoch) { const R = this.race; R.running = true; R.epoch = epoch; R.cutN = -1; this.put({ k: epoch }); for (const c of R.cars) if (!c.peer && c.remote) this.onDrive?.(c); }
  watch() { // a few times a second
    const R = this.race; if (!R?.cars || !(R.ty === 2 || R.m.some(q => !q[0]))) return; const b = this.lead(), t = this.clock();
    if (R.running) { if (b && b.m.id !== this.me && b.k > R.epoch) { R.running = false; this.put({ k: null, a: null, u: null }); for (const c of R.cars) if (!c.peer && c !== this.mine) c.remote = new Remote(() => this.now()); R.heardAI = t; } return; }
    R.heardAI ??= t; if (this.now() < 1 || (b && t - R.heardAI < 3000)) return;
    const next = R.m.find((q, i) => { if (!q[0]) return false; if (q[0] === this.me) return true; const c = R.cars[i], m = this.here(q[0]); return m && num(m.d.x) === R.id && c.remote?.q && c.remote.age < 1.5; }); if (next?.[0] === this.me) this.takeOver((b?.k || R.m.reduce((m, q) => Math.max(m, num(this.here(q[0])?.d.k)), R.epoch)) + 1);
  }
  feed() {
    const R = this.race; if (!R.cars) return;
    R.cars.forEach((c, i) => {
      if (!c.remote || !c.peer) return; const m = this.here(c.peer); if (!m || num(m.d.x) !== R.id) { if (this.now() > 4 || !m) c.remote.gone = c.remote.gone || this.clock(); return; } c.remote.gone = 0; if (m.d.c) c.remote.push(m.d.c); if (num(m.d.f) && !c.finished) { c.finished = true; c.finishTime = num(m.d.f) / 1000; } if (num(m.d.b)) c.lap.best = num(m.d.b) / 1000; if (m.name) c.meta.name = m.name;
    });
    if (!R.running) { const d = this.lead()?.m.d, a = d?.a, at = d && num(a?.[0]?.[0]) + '|' + num(d.c?.[0]); if (d && at !== R.lastA) { R.lastA = at; R.heardAI = this.clock(); } if (R.ty === 2 && Array.isArray(d?.u)) this.onCuts(d.u.slice(0, 8).filter(i => Number.isInteger(i) && i >= 0 && i < R.cars.length)); if (Array.isArray(a)) { let k = 0; for (const c of R.cars) if (c.remote && !c.peer) { const q = a[k++]; if (!Array.isArray(q)) continue; c.remote.push(q); if (num(q[11]) && !c.finished) { c.finished = true; c.finishTime = num(q[11]) / 1000; } if (num(q[12])) c.lap.best = num(q[12]) / 1000; } } }
  }
  pack(c, t) { const sl = Math.max(c.w[0].slip, c.w[1].slip, c.w[2].slip, c.w[3].slip) > 1.35; return [Math.round(t * 1000), Math.round(c.x * 50), Math.round(c.z * 50), Math.round(ang(c.yaw) * 1000), Math.round(c.vx * 50), Math.round(c.vy * 50), Math.round(c.r * 500), Math.round(c.steer * 500), (c.throttle > .4 ? 1 : 0) | (c.brake > .3 ? 2 : 0) | (sl ? 4 : 0) | (c.reverse ? 8 : 0) | clamp(c.tyre | 0, 0, 7) << 4 | (c.pit ? 128 : 0), c.gear, Math.round(c.progress * 10)]; }
  send(me) { // about 16 times a second
    const R = this.race, t = this.clock(); if (!R || t - R.sent < RATE) return; R.sent = t; const n = this.now(), p = { c: this.pack(me, n) }; if (R.running && R.m.some(q => !q[0])) p.a = R.cars.filter(c => !c.peer && c !== me).map(c => [...this.pack(c, n), c.finished ? Math.round(c.finishTime * 1000) : 0, c.lap.best ? Math.round(c.lap.best * 1000) : 0]); if (R.running && R.ty === 2 && R.cuts && R.cuts.length !== R.cutN) { R.cutN = R.cuts.length; p.u = [...R.cuts]; } if (n > 6 && !R.clean) { R.clean = true; p.g = null; p.e = null; p.o = null; } this.put(p);
  }
  finished(time, best) { this.put({ f: Math.round(time * 1000), b: best ? Math.round(best * 1000) : null }); }
  done() { if (this.race) this.race.over = true; this.put({ s: 'd' }); }
  leaveRace() { if (!this.race) return; this.race = null; this.put({ s: 'l', x: null, k: null, c: null, a: null, f: null, b: null, u: null, g: null, p: this.stamp() }); }
}

// Another player's car: carried forward from its last report to this moment, with corrections blended in.
export class Remote {
  constructor(now) { this.now = now; this.q = null; this.ex = this.ez = this.ey = 0; this.ax = 0; this.gone = 0; this.age = 0; }
  push(a) {
    if (!Array.isArray(a) || a.length < 11) return; for (let i = 0; i < 11; i++) if (typeof a[i] !== 'number' || !isFinite(a[i])) return;
    const n = { t: a[0] / 1000, x: a[1] / 50, z: a[2] / 50, yaw: a[3] / 1000, vx: clamp(a[4] / 50, -20, 110), vy: clamp(a[5] / 50, -60, 60), r: clamp(a[6] / 500, -6, 6), st: clamp(a[7] / 500, -.4, .4), bits: a[8] | 0, gear: clamp(Math.round(a[9]), 1, 8), prog: a[10] / 10 }, o = this.q;
    if (o && n.t <= o.t) return; if (Math.abs(n.x) > 5000 || Math.abs(n.z) > 5000 || n.t > this.now() + 1.5) return; if (!o) { this.q = n; return; }
    const now = this.now(), b = this.at(now), dt = Math.max(.03, n.t - o.t); this.ax += (clamp((n.vx - o.vx) / dt, -52, 20) - this.ax) * .6; this.q = n; const c = this.at(now); this.ex += b.x - c.x; this.ez += b.z - c.z; this.ey += ang(b.yaw - c.yaw); if (Math.hypot(this.ex, this.ez) > 14) this.ex = this.ez = this.ey = 0;
  }
  at(t) { const q = this.q, u = clamp(t - q.t, -.1, .55), stop = this.ax < 0 ? Math.min(u, Math.max(0, -q.vx / this.ax)) : u, d = q.vx * u + .5 * this.ax * stop * stop, m = q.yaw + q.r * u * .5; return { x: q.x + Math.sin(m) * d + Math.cos(m) * q.vy * u, z: q.z + Math.cos(m) * d - Math.sin(m) * q.vy * u, yaw: q.yaw + q.r * u, vx: Math.max(q.vx < 0 ? q.vx : 0, q.vx + this.ax * stop), d }; }
  // place the car where it was one frame ago; the simulation then moves it along with everyone else
  place(c, dt) {
    const q = this.q; if (!q) return; const now = this.now(), k = Math.exp(-dt * 6.5); this.age = now - q.t; this.ex *= k; this.ez *= k; this.ey *= k; const p = this.at(now - dt); c.x = p.x + this.ex; c.z = p.z + this.ez; c.yaw = p.yaw + this.ey; c.vx = p.vx; c.vy = q.vy; c.r = q.r; c.steer = q.st; c.gear = q.gear; c.throttle = q.bits & 1; c.brake = q.bits & 2 ? 1 : 0; c.sliding = !!(q.bits & 4); c.reverse = !!(q.bits & 8); c.tyre = Math.min(4, (q.bits >> 4) & 7); c.ax = this.ax; c.ay = q.vx * q.r; c.progress = q.prog + p.d; c.hold = false; if (this.age > .55) c.vx = c.vy = c.r = c.ax = c.ay = 0;
    if (!c.cut) c.ghostT = this.gone || this.age > .6 || q.bits & 128 ? .5 : 0;
  }
}
