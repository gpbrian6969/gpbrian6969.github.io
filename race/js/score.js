// Marks for the way the player takes each corner: his time through it against what the car could do on these tyres and this road.
import { speedAt } from './driver.js';
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v), BEFORE = 170, AFTER = 90;
export class Marks {
  constructor(track, drills, profile) { const T = track; this.T = T; this.P = profile; this.L = drills.map(([name, a, b]) => ({ name, from: T.wrapS(a - BEFORE), len: b - a + BEFORE + AFTER })); this.reset(); }
  reset() { this.now = null; this.all = []; this.xp = 0; }
  drop() { this.now = null; }
  // seconds that the car needs at its best
  ideal(q, g) { const T = this.T; let t = 0; for (let i = 0; i < q.len; i += 2) t += 2 / Math.max(8, speedAt(this.P, Math.floor(T.wrapS(q.from + i)) % T.N, g)); return t; }
  // once per frame. Returns [name, mark] when a corner has been finished
  update(c, dt) {
    const T = this.T, s = c.loc.s, N = this.now; if (c.pit || c.lead || c.driver || c.hold) { this.now = null; return null; }
    if (!N) { for (const q of this.L) { const d = T.wrapS(s - q.from); if (d < 14 && c.speed > 12) { this.now = { q, t: d / Math.max(c.speed, 10), bad: 0, g: Math.min(1, c.tg), at: c.progress - d }; break; } } return null; }
    N.t += dt; if (c.wheelsOff > 2) N.bad += dt; if (c.contact > 3 && !N.hit) { N.hit = true; N.bad += .8; } const d = c.progress - N.at; if (d < -20 || N.t > 60 || c.wrongT > .5) { this.now = null; return null; } if (d < N.q.len) return null;
    const t = N.t - (d - N.q.len) / Math.max(c.speed, 8), r = t / this.ideal(N.q, N.g), m = clamp(10 - (r - 1.01) * 21 - Math.min(5, N.bad * 3.5), 1, 10); this.now = null; const mark = Math.round(m * 10) / 10; this.all.push(mark); this.xp += Math.round(mark * mark * 1.6); return [N.q.name, mark];
  }
  get mean() { return this.all.length ? this.all.reduce((a, b) => a + b, 0) / this.all.length : 0; }
}
