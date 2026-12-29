// Driving aids for the player: a hand on the wheel that knows the road, and a foot that brakes before corners.
// Neither replaces the player. The hand fills in what the player's own steering lacks and gives way when he wants to go elsewhere.
import { skillProfile, speedAt } from './driver.js';
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v), smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

//             share of the missing steering that is added, share by which steering beyond the need is held back, the same near the edge of the road, seconds back to the line,
//             and how fast the car is led to the fast line before a hairpin, in m/s
const HAND = { 1: { need: .50, more: .20, edge: .45, back: 6 }, 2: { need: 1, more: .50, edge: .96, back: 3, guide: 10 } };

export class Aid {
  constructor(car, track, spec) { this.car = car; this.track = track; this.profile = skillProfile(track, track.rl, spec, .66); this.off = null; this.pt = {}; this.braking = false; this.hold = 0; this.gentle = false; }

  // steering, as a share of the full range, that keeps the car on its own path along the road
  road(off) {
    const c = this.car, T = this.track, v = c.speed, look = 4.5 + v * .34, i = Math.floor(T.wrapS(c.loc.s + look)) % T.N, n = clamp(T.rl[i] + off, -(T.wr[i] - 1.3), T.wl[i] - 1.3);
    const p = T.point(c.loc.s + look, n, this.pt), dx = p.x - c.x, dz = p.z - c.z, sy = Math.sin(c.yaw), cy = Math.cos(c.yaw), fx = dx * sy + dz * cy, ly = dx * cy - dz * sy;
    if (fx < 0) return 0; const kap = 2 * ly / Math.max(fx * fx + ly * ly, 9); return clamp((Math.atan((c.P.a + c.P.b) * kap) + kap * v * v * .00105) / c.steerLimit(v), -1, 1);
  }

  // s: what the player steers, left positive
  steer(s, level, dt, cars) {
    const H = HAND[level], c = this.car, T = this.track, v = c.speed, i = c.loc.i ?? Math.floor(c.loc.s) % T.N, n = c.loc.n, now = n - T.rl[i]; if (!H) return s;
    const along = Math.sin(c.yaw) * T.tx[i] + Math.cos(c.yaw) * T.tz[i], on = smooth(4, 12, v) * smooth(.35, .75, along) * (c.hold ? 0 : 1); if (this.off === null || on < .05) { this.off = now; return s; }
    const across = (Math.sin(c.yaw) * T.tz[i] - Math.cos(c.yaw) * T.tx[i]) * c.vx + (Math.cos(c.yaw) * T.tz[i] + Math.sin(c.yaw) * T.tx[i]) * c.vy; // speed towards the left of the road
    let r = this.road(this.off); const q = Math.abs(r) > 1e-3 ? s / r : s ? 9 * Math.sign(s * (r || 1)) : 0, away = Math.abs(s) > .06 && (q > 1.2 || q < 0);
    if (away) { this.off = now + clamp(across * .35, -2.5, 2.5); r = this.road(this.off); this.hold = .5; } // the player is changing his line: that is the new path
    else if ((this.hold -= dt) < 0 && Math.abs(s) < .5) { // left alone, the car drifts back to the fast line, unless somebody is there
      const d = -this.off * (1 - Math.exp(-dt / H.back)); let free = true; if (cars && Math.abs(this.off) > .4) for (const o of cars) { if (o === c || o.out) continue; const ds = T.wrapS(o.loc.s - c.loc.s + T.N / 2) - T.N / 2; if (Math.abs(ds) < 10 && (o.loc.n - n) * d > 0 && Math.abs(o.loc.n - n) < 5) { free = false; break; } } if (free) this.off += d;
    }
    if (H.guide) { // a hairpin can only be driven on the fast line: the hand leads the car there in good time
      let k = 0; const P = this.profile; for (let d = 6; d < 12 + v * .9; d += 4) k = Math.max(k, Math.abs(P.k[Math.floor(T.wrapS(c.loc.s + d)) % T.N])); const lim = 6 - 5.2 * smooth(.030, .060, k); if (Math.abs(this.off) > lim) { this.off -= clamp(this.off - Math.sign(this.off) * lim, -H.guide * dt, H.guide * dt); r = this.road(this.off); }
    }
    const side = s > 0 ? T.wl[i] - 1 - n : T.wr[i] - 1 + n, soon = side - Math.max(0, across * Math.sign(s)) * .45, more = H.more + (H.edge - H.more) * smooth(1.2, -.6, soon);
    const w = q > 1 ? more : q >= 0 ? H.need : H.need + (more - H.need) * smooth(0, 1, -q); if (c.wheelsOff > 2) r = clamp(r, -.45, .45);
    return clamp(s + (r - s) * w * on, -1, 1);
  }

  // throttle and brake, both 0 or 1 from the player; the foot lifts and brakes only as much as the corner ahead asks for
  feet(t, b) {
    const c = this.car, T = this.track, P = this.profile, v = c.speed; this.braking = false; if (v < 8 || c.hold || c.reverse) return [t, b];
    const s = c.loc.s; let vt = 1e9; for (let d = 0; d <= 3 + v * .12; d += 2) vt = Math.min(vt, speedAt(P, Math.floor(T.wrapS(s + d)) % T.N, c.tg));
    const i = Math.floor(T.wrapS(s + 8)) % T.N, off = Math.abs(c.loc.n - T.rl[i]); const k = Math.abs(P.k[i]), hair = smooth(.035, .075, k); vt *= (1 - Math.min(.10 + .24 * hair, off * (.018 + .062 * hair) * Math.min(1, k * 90))) * (this.gentle ? 1 - .22 * hair : 1); /* off the fast line a hairpin is tighter still */ const e = vt - v;
    if (e < .7) t = Math.min(t, clamp(.42 + e * .85, 0, 1)); if (e < -.4) { const f = clamp((-e - .4) * .5, 0, 1); this.braking = f > .12; b = Math.max(b, f); } return [t, b];
  }
}
