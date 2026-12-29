// The weather of a race, second by second: how cloudy it is, how hard it rains, how much water stands on the road. Worked out in advance from a seed, so every phone in a room gets the same.
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v), ease = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const SKIES = ['晴天', '陰天', '小雨', '大雨', '變天'];
export class Sky {
  // type: index of SKIES. D: about how long the race takes, in seconds
  constructor(type = 0, seed = 1, D = 420) {
    this.type = type; this.seed = seed; const n = this.n = Math.ceil(D * 1.6 + 300), R = this.R = new Float32Array(n), W = this.W = new Float32Array(n), C = this.C = new Float32Array(n); let q = seed >>> 0 || 1; const rnd = () => { q = (q + 0x6D2B79F5) >>> 0; let t = q; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; for (let i = 0; i < 3; i++) rnd();
    let show = []; const hard = .45 + rnd() * .55; // showers: from, to, how hard
    if (type === 2) show = [[-900, 1e9, .42]]; else if (type === 3) show = [[-900, 1e9, 1]]; else if (type === 4) { const k = rnd(), D1 = Math.max(D, 150); show = k < .45 ? [[D1 * (.22 + .26 * rnd()), 1e9, hard]] : k < .75 ? [[D1 * (.16 + .16 * rnd()), D1 * (.50 + .14 * rnd()), hard]] : [[-900, D1 * (.20 + .22 * rnd()), hard]]; }
    this.show = show; const rain = t => show.reduce((m, [a, b, h]) => Math.max(m, h * ease(a, a + 14, t) * (1 - ease(b - 10, b + 6, t))), 0), cloud = t => show.reduce((m, [a, b, h]) => Math.max(m, (.75 + .25 * h) * ease(a - 45, a + 5, t) * (1 - ease(b, b + 60, t))), type === 1 ? .8 : type === 4 ? .28 : 0);
    let w = show.length && show[0][0] < 0 ? Math.min(1, show[0][2] * .98) : 0; for (let i = 0; i < n; i++) { const r = rain(i); R[i] = r; C[i] = cloud(i); W[i] = w; const goal = r > .02 ? Math.min(1, .10 + r * .90) : 0; w += r > .02 && goal > w ? (goal - w) * (.012 + .020 * r) : -Math.min(w, .0022 + w * .0085); w = clamp(w, 0, 1); }
  }
  get(A, t) { const u = clamp(t, 0, this.n - 1.001), i = Math.floor(u); return A[i] + (A[i + 1] - A[i]) * (u - i); }
  at(t) { return this.get(this.W, t); } rain(t) { return this.get(this.R, t); } cloud(t) { return this.get(this.C, t); }
  get moves() { return this.type === 4; } get plain() { return this.type === 0; }
  // what the pit wall can say now: [text, seconds until then], or null
  news(t) { if (!this.moves) return null; for (const [a, b] of this.show) { if (a > t && a - t < 60) return ['下雨', a - t]; if (b > t && b < 1e8 && b - t < 60) return ['雨停', b - t]; } return null; }
}
