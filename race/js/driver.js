// Computer driver: speed profile along a line, preview steering, traffic decisions.
import { latCap, steep } from './physics.js';
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const G = 9.81;

// Fastest speed at every metre of a line for a car with the given limits.
export function speedProfile(track, off, P, opt = {}) {
  const N = track.N, x = new Float32Array(N), z = new Float32Array(N), k = new Float32Array(N), ds = new Float32Array(N), v = new Float32Array(N);
const grip = opt.grip ?? 1, brake = opt.brake ?? .90, power = P.power * .955 * (opt.power ?? 1), cap = new Float32Array(111); for (let u = 0; u < 111; u++) cap[u] = latCap(P, u, grip); const am_ = u => { const f = Math.min(u, 109.9), i = Math.floor(f); return cap[i] + (cap[i + 1] - cap[i]) * (f - i); };
  for (let i = 0; i < N; i++) { x[i] = track.x[i] + track.tz[i] * off[i]; z[i] = track.z[i] - track.tx[i] * off[i]; }
  const D = 4;
  for (let i = 0; i < N; i++) {
    const a = (i - D + N) % N, b = (i + D) % N;
    const x1 = x[i] - x[a], z1 = z[i] - z[a], x2 = x[b] - x[i], z2 = z[b] - z[i], x3 = x[b] - x[a], z3 = z[b] - z[a];
    k[i] = 2 * (x2 * z1 - z2 * x1) / (Math.hypot(x1, z1) * Math.hypot(x2, z2) * Math.hypot(x3, z3));
    const j = (i + 1) % N; ds[i] = Math.hypot(x[j] - x[i], z[j] - z[i]);
  }
  const ks = k.slice();
  // a car at speed rounds off small wiggles of the line, so its curvature is averaged over about 0.3 s
  const W = opt.smooth ?? 9; for (let pass = 0; pass < 2; pass++) { let s = 0; for (let j = -W; j <= W; j++) s += ks[(j + N) % N]; for (let i = 0; i < N; i++) { k[i] = s / (2 * W + 1); s += ks[(i + W + 1) % N] - ks[(i - W + N) % N]; } ks.set(k); }
  // in a banked corner gravity helps, and the car is pressed into the road: the same as a wider corner with more grip
  const kb = new Float32Array(N), gb = new Float32Array(N); for (let i = 0; i < N; i++) { const b = steep(track.bank[i]) * (k[i] > 0 ? -1 : 1); kb[i] = Math.abs(k[i]) * (1 - b); gb[i] = G * b; }
  let low = 0;
  for (let i = 0; i < N; i++) {
    let u = 95; if (kb[i] * u * u > am_(u) + gb[i]) { let lo = 5, hi = 95; for (let q = 0; q < 14; q++) { u = (lo + hi) / 2; if (kb[i] * u * u > am_(u) + gb[i]) hi = u; else lo = u; } } v[i] = u;
    if (v[i] < v[low]) low = i;
  }
  for (let q = 0; q < N * 2; q++) {
    const i = (low + q) % N, j = (i + 1) % N, u = v[i], am = am_(u) + gb[i], al = u * u * kb[i];
    const e = Math.sqrt(Math.max(0, 1 - (al / am) ** 2));
    const a = Math.min(am * .60 * e, power / (P.mass * Math.max(u, 8))) - P.kd * u * u / P.mass - G * track.grade[i];
    const w = Math.sqrt(Math.max(1, u * u + 2 * a * ds[i])); if (w < v[j]) v[j] = w;
  }
  for (let q = 0; q < N * 2; q++) {
    const i = (low - q + 2 * N) % N, j = (i - 1 + N) % N, u = v[i], am = am_(u) + gb[i], al = u * u * kb[i];
    const e = Math.sqrt(Math.max(0, 1 - (al / am) ** 2));
    const a = Math.min(am * e, P.brakeMax) * brake + P.kd * u * u / P.mass + G * track.grade[j];
    const w = Math.sqrt(u * u + 2 * a * ds[j]); if (w < v[j]) v[j] = w;
  }
  let t = 0; for (let i = 0; i < N; i++) t += 2 * ds[i] / (v[i] + v[(i + 1) % N]);
  return { v, k, ds, time: t };
}

// How a driver of a given skill (0 to 1) goes round: full speed on the straights, less grip and softer braking in the corners.
const caches = new WeakMap();
export function skillProfile(track, off, P, skill, low) {
  let cache = caches.get(track); if (!cache) caches.set(track, cache = new Map()); const q = Math.round(clamp(skill, 0, 1) * 25) / 25, opt = { grip: .52 + .48 * q, brake: .56 + .34 * q, power: .95 + .05 * q }; if (!cache.has(q)) cache.set(q, speedProfile(track, off, P, opt));
  const p = cache.get(q); if (low && !p.low) p.low = speedProfile(track, off, P, { ...opt, grip: opt.grip * .7 }).v; return p; // low: the same driver with three tenths less grip, for worn tyres and rain
}
// speed at one metre of the lap for a car whose tyres hold g of what new ones do
export const speedAt = (p, i, g) => (g < .999 && p.low ? Math.max(8, p.v[i] + (p.low[i] - p.v[i]) * (1 - g) / .3) : p.v[i]);

export class Driver {
  constructor(car, track, profile, opt = {}) {
    this.car = car; this.track = track; this.profile = profile;
    this.pace = opt.pace ?? 1; this.offset = 0; this.offsetT = 0; this.launch = 0;
    this.way = null; // set on the way into the pits: where to drive and how fast
    this.err = 0; this.wander = Math.random() * 10; this.stuck = 0; this.active = true;
    this.p = {}; this.q = {};
  }
  update(dt) {
    const c = this.car, T = this.track, pr = this.profile, I = c.input, s = c.loc.s, v = c.speed, g = c.tg, way = this.way;
    // ease towards the wanted deviation from the ideal line
    const rate = dt * (1.0 + Math.min(v, 45) * .06), dv = clamp(this.offsetT - this.offset, -rate, rate);
    this.offset += dv;
    const lineAt = d => {
      const i = Math.floor(T.wrapS(s + d)) % T.N; if (way) return way.n(i, d);
      return clamp(T.rl[i] + this.offset, -(T.wr[i] - 1.15), T.wl[i] - 1.15);
    };
    // preview steering: aim at the line ahead, add curvature feed-forward
    const look = 4.5 + v * .34;
    const p = T.point(s + look, lineAt(look), this.p);
    const dx = p.x - c.x, dz = p.z - c.z, sy = Math.sin(c.yaw), cy = Math.cos(c.yaw);
    const fx = dx * sy + dz * cy, ly = dx * cy - dz * sy, d2 = fx * fx + ly * ly;
    const kap = 2 * ly / Math.max(d2, 9);
    const Lw = c.P.a + c.P.b, lim = c.steerLimit(v);
    const want = Math.atan(Lw * kap) + kap * v * v * .00105; // understeer allowance
    I.steer = clamp(want / lim, -1, 1);
    // speed: compare with the profile a little ahead
    let vt = 1e9;
    const horizon = 2 + v * .10;
    for (let d = 0; d <= horizon; d += 2) { const i = Math.floor(T.wrapS(s + d)) % T.N; vt = Math.min(vt, speedAt(pr, i, g)); }
    vt *= this.pace;
    const i8 = Math.floor(T.wrapS(s + 8)) % T.N, kk = Math.abs(pr.k[i8]), aside = way ? way.n(i8, 8) - T.rl[i8] : this.offset; vt *= 1 - Math.min(way ? .24 : .11, Math.abs(aside) * (way ? .045 : .02) * Math.min(1, kk * 90)); // tighter arc away from the ideal line
    const lat = Math.abs(c.loc.n - lineAt(0)); if (lat > 1.5) vt *= 1 - Math.min(.14, (lat - 1.5) * .025);
    if (way) vt = Math.min(vt, way.v);
    if (this.limitV != null) vt = Math.min(vt, this.limitV);
    const e = vt - v;
    if (e > -.25) { I.throttle = clamp(.42 + e * .85, 0, 1); I.brake = 0; if (!way && speedAt(pr, Math.floor(T.wrapS(s + 6)) % T.N, g) * this.pace > vt + .05 && e > -.1) I.throttle = Math.max(I.throttle, .9); }
    else { I.throttle = 0; I.brake = clamp((-e - .25) * .55, 0, 1); }
    const sat = Math.max(c.w[2].slip, c.w[3].slip);
    if (sat > 1.15 && v > 8) I.throttle *= clamp(1.9 - sat * .8, .15, 1);
  }
}
