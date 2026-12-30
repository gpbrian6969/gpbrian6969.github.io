import { clean } from './paint.js';
// What the player earns and what he does to the car with it: parts in three stages, and a set-up that costs nothing.
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const PARTS = [
  { k: 'eng', name: '引擎', text: '直線更快', pts: 14, f: (P, n) => { P.power *= 1 + .013 * n; } },
  { k: 'aero', name: '空力', text: '高速彎更穩', pts: 13, f: (P, n) => { P.kl *= 1 + .022 * n; } },
  { k: 'wt', name: '輕量化', text: '起步、煞車、過彎都快一點', pts: 13, f: (P, n) => { P.mass *= 1 - .009 * n; } },
  { k: 'brk', name: '煞車', text: '高速時煞得更短', pts: 8, f: (P, n) => { P.brakeMax *= 1 + .035 * n; } },
  { k: 'sus', name: '懸吊', text: '抓地力更好', pts: 16, f: (P, n) => { P.mu *= 1 + .009 * n; } },
];
export const COST = [0, 1200, 3500, 8000], NEED = [0, 1, 4, 8], START = 1500; // price of a stage, and the driver's level from which it is for sale; points to begin with
export const TUNE = [
  { k: 'wing', name: '下壓力', ends: ['少', '多'], text: '多：彎裡快，直線慢。少：反過來。', f: (P, v) => { P.kl *= 1 + .030 * v; P.kd *= 1 + .034 * v; } },
  { k: 'gears', name: '齒比', ends: ['短', '長'], text: '短：加速快，極速低。長：反過來。', f: (P, v) => { P.gearTop = P.gearTop.map((t, i) => t * (1 + .013 * v * (.6 + i * .06))); } },
  { k: 'bias', name: '煞車比重', ends: ['後', '前'], text: '偏前：煞車穩，但不好轉。偏後：車頭聽話，但車尾容易滑。', f: (P, v) => { P.brakeBias += .012 * v; } },
];
export const levelOf = xp => { let n = 1; while (xp >= need(n + 1)) n++; return n; }, need = n => Math.round(700 * Math.pow(n - 1, 1.55) / 50) * 50;
export class Garage {
  constructor(store) { this.store = store; const q = store.get('garage', null) || {}, int = (v, lo, hi, d) => (Number.isFinite(v) ? clamp(Math.round(v), lo, hi) : d); this.cr = int(q.cr, 0, 1e7, START); this.xp = int(q.xp, 0, 1e7, 0); this.parts = {}; for (const p of PARTS) this.parts[p.k] = int(q.parts?.[p.k], 0, 3, 0); this.tune = {}; for (const t of TUNE) this.tune[t.k] = int(q.tune?.[t.k], -2, 2, 0); this.paint = clean(q.paint); }
  save() { this.store.set('garage', { cr: this.cr, xp: this.xp, parts: this.parts, tune: this.tune, paint: this.paint }); }
  get level() { return levelOf(this.xp); }
  get index() { return 800 + PARTS.reduce((s, p) => s + p.pts * this.parts[p.k], 0); }
  // share of the way to the next level
  get way() { const n = this.level; return (this.xp - need(n)) / (need(n + 1) - need(n)); }
  price(k) { return COST[this.parts[k] + 1]; }
  // why a part cannot be bought, or ''
  bar(k) { const n = this.parts[k] + 1; return n > 3 ? '已到最高級' : this.level < NEED[n] ? `等級 ${NEED[n]} 才能買` : this.cr < COST[n] ? '點數不夠' : ''; }
  buy(k) { if (this.bar(k)) return false; this.cr -= this.price(k); this.parts[k]++; this.save(); return true; }
  // the car as it stands in the garage
  spec(base) { const P = { ...base, gearTop: [...base.gearTop] }; for (const p of PARTS) p.f(P, this.parts[p.k]); for (const t of TUNE) t.f(P, this.tune[t.k]); return P; }
  earn(cr, xp) { const was = this.level; this.cr += cr; this.xp += xp; const up = this.level - was; if (up > 0) this.cr += up * 600; this.save(); return up; }
}
// what a race is worth. place, cars: result; km: distance; level: opponents 0-3; grid: starting place; back: how often time was turned back; marks: sum from the corners
export function reward({ place, cars, km, level, grid, back, marks, rain }) {
  const base = 24 * km, rank = base * 2.2 * Math.pow((cars - place) / Math.max(1, cars - 1), 1.25), bonus = [.75, 1, 1.35, 1.75][level] * (1 + .05 * Math.max(0, grid - 3)) * (rain ? 1.12 : 1) * (1 - .08 * Math.min(5, back)); const cr = Math.round((base + rank) * bonus / 10) * 10; return { cr, xp: Math.round(cr * .35 + marks), bonus };
}
