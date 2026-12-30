// The championship: a season over several circuits, points for every race, kept until it is over.
import { CIRCUITS } from './circuits.js';
export const POINTS = [25, 18, 15, 12, 10, 8, 6, 4], SEASONS = { 4: [4, 0, 1, 7], 8: [4, 6, 3, 0, 2, 5, 1, 7], 12: [4, 6, 8, 11, 3, 0, 2, 5, 1, 7, 9, 10] };
const ints = (L, n, lo, hi) => Array.isArray(L) && L.length === n && L.every(v => Number.isInteger(v) && v >= lo && v <= hi);
// a season as it was stored, or null if anything about it cannot be right
export const whole = q => (q && SEASONS[q.n] && Number.isInteger(q.r) && q.r > 0 && q.r <= q.n && [1, 2, 3, 5, 8].includes(q.laps) && [0, 1, 2, 3].includes(q.lv) && ints(q.pts, 8, 0, 25 * q.n) && ints(q.last, 8, 0, 8) && ints(q.wins, 8, 0, q.n) ? { n: q.n, r: q.r, laps: q.laps, lv: q.lv, pts: q.pts, wins: q.wins, last: q.last } : null);
export class Cup {
  // drivers: 0 is the player, the others are the computer's in their usual order
  constructor(store) { this.store = store; this.q = whole(store.get('cup', null)); }
  get on() { return !!this.q; } // a season has been started
  get over() { return !!this.q && this.q.r >= this.q.n; }
  round() { return this.on ? this.q.r : 0; }
  size(n) { return this.on ? this.q.n : n; }
  // the circuit of the next race
  next(n) { const L = SEASONS[this.size(n)]; return L[Math.min(this.round(), L.length - 1)]; }
  // places: finishing place of every driver, 1 to 8
  score(places, set) {
    const q = this.q ||= { n: set.n, r: 0, laps: set.laps, lv: set.lv, pts: Array(8).fill(0), wins: Array(8).fill(0), last: Array(8).fill(0) }; places.forEach((p, k) => { q.pts[k] += POINTS[p - 1] || 0; q.last[k] = p; if (p === 1) q.wins[k]++; }); q.r++; this.store.set('cup', q);
    if (this.over) { const pos = this.table().findIndex(e => !e.k) + 1, key = 'cupbest' + q.n, old = this.store.get(key, 9); this.record = pos < old; if (pos < old) this.store.set(key, pos); }
  }
  // drivers in the order of the championship: points, then wins, then the last race
  table() { const q = this.q; return q ? q.pts.map((p, k) => ({ k, p, w: q.wins[k], l: q.last[k] })).sort((a, b) => b.p - a.p || b.w - a.w || a.l - b.l) : []; }
  place() { return this.table().findIndex(e => !e.k) + 1; }
  end() { this.q = null; this.store.set('cup', null); }
  // how well a computer driver does in this race: some have a good day, some a bad one, the same each time the race is started
  form(k) { const x = Math.sin((this.round() + 1) * 91.7 + k * 47.3) * 43758.5; return (x - Math.floor(x) - .5) * .30; }
  calendar(n) { const L = SEASONS[this.size(n)], r = this.round(); return L.map((i, k) => ({ name: CIRCUITS[i].name, done: k < r, now: k === r })); }
}
