// Turning back time: the state of every car, twelve times a second, for the last twenty seconds. Only for races against the computer.
const RATE = 12, KEEP = 252, NUM = ['x', 'z', 'yaw', 'vx', 'vy', 'r', 'hz', 'vhz', 'pitch', 'vp', 'roll', 'vr', 'ax', 'ay', 'steer', 'throttle', 'brake', 'gear', 'shiftT', 'shiftHold', 'rpm', 'limiter', 'stopT', 'wheelsOff', 'kerb', 'scrape', 'tow', 'dirty', 'tyre', 'tg', 'wet', 'age', 'stops', 'progress', 'lastS', 'finishTime', 'ghostT', 'stuckT', 'strayT', 'wrongT', 'offT', 'contact', 'total', 'lapN', 'cut', 'cutTime', 'leave', 'planLap', 'sureT', 'box', 'fine', 'stopLap', 'coolT'], FLAG = ['reverse', 'airborne', 'hold', 'lead', 'finished', 'gone', 'out', 'retired'];
const WHEEL = ['omega', 'spin', 'alpha', 'kappa', 'Fz', 'ground', 'comp', 'lastComp', 'slip', 'heat', 'wear', 'temp', 'g', 'h', 'surf', 'pull'], LOC = ['s', 'n', 'i', 'tx', 'tz', 'dist'], DRV = ['pace', 'offset', 'offsetT', 'side', 'limitV'], W = NUM.length + FLAG.length + WHEEL.length * 4 + LOC.length + DRV.length, NONE = -1e300;
const put = v => (v === undefined || v === null ? (v === null ? NaN : NONE) : +v), get = v => (v === NONE ? undefined : v !== v ? null : v), ang = a => Math.atan2(Math.sin(a), Math.cos(a));
export class Rewind {
  constructor() { this.n = 0; this.t = 0; this.used = 0; }
  begin(S) { const k = S.cars.length * W; if (!this.buf || this.w !== k) { this.w = k; this.buf = new Float64Array(k * KEEP); } this.more = Array(KEEP).fill(null); this.n = this.head = 0; this.t = 1; this.used = 0; }
  get seconds() { return Math.max(0, this.n - 1) / RATE; }
  tick(S, dt, extra) { if ((this.t += dt * RATE) < 1) return; this.t %= 1; const k = this.head % KEEP; this.save(S, k, extra); this.head++; this.n = Math.min(KEEP, this.n + 1); }
  slot(back) { return (((this.head - 1 - back) % KEEP) + KEEP) % KEEP; } // back: how many pictures ago
  save(S, k, extra) {
    let o = k * this.w; const B = this.buf; for (const c of S.cars) { for (const q of NUM) B[o++] = put(c[q]); for (const q of FLAG) B[o++] = c[q] ? 1 : 0; for (const w of c.w) for (const q of WHEEL) B[o++] = put(w[q]); for (const q of LOC) B[o++] = put(c.loc[q]); const D = c.driver; for (const q of DRV) B[o++] = put(D?.[q]); }
    this.more[k] = { extra, sim: [S.time, S.cut, S.cuts.length, S.finishOrder.length, S.wet, S.over, S.phase], cars: S.cars.map(c => ({ lap: { ...c.lap }, pit: c.pit && { ...c.pit }, driver: c.driver, hand: c.hand, assist: c.assist, way: c.driver?.way })) };
  }
  load(S, k) {
    let o = k * this.w; const B = this.buf, M = this.more[k]; S.cars.forEach((c, i) => { for (const q of NUM) c[q] = get(B[o++]); for (const q of FLAG) c[q] = B[o++] > 0; for (const w of c.w) for (const q of WHEEL) w[q] = get(B[o++]); for (const q of LOC) c.loc[q] = get(B[o++]); const m = M.cars[i], d = o; o += DRV.length; c.lap = { ...m.lap }; c.pit = m.pit && { ...m.pit }; c.driver = m.driver; c.hand = m.hand; c.assist = m.assist; if (c.driver) { DRV.forEach((q, j) => { const v = get(B[d + j]); if (v !== undefined) c.driver[q] = v; }); c.driver.way = m.way; } });
    const q = M.sim; S.time = q[0]; S.cut = q[1]; S.cuts.length = Math.min(S.cuts.length, q[2]); S.finishOrder.length = Math.min(S.finishOrder.length, q[3]); S.wet = q[4]; S.over = q[5]; S.phase = q[6]; return M.extra;
  }
  // the picture at a moment between two saved ones: back is counted in pictures and need not be whole
  show(S, back) {
    const i = Math.min(this.n - 1, Math.floor(back)), u = back - i, extra = this.load(S, this.slot(i)); if (u > .001 && i + 1 < this.n) { const o0 = this.slot(i + 1) * this.w, B = this.buf; S.cars.forEach((c, k) => { const o = o0 + k * W; if (Math.hypot(B[o] - c.x, B[o + 1] - c.z) > 30) return; c.x += (B[o] - c.x) * u; c.z += (B[o + 1] - c.z) * u; c.yaw += ang(B[o + 2] - c.yaw) * u; c.hz += (B[o + 6] - c.hz) * u; c.pitch += (B[o + 8] - c.pitch) * u; c.roll += (B[o + 10] - c.roll) * u; }); } return extra;
  }
  // go on from there: everything later is forgotten
  resume(S, back) { const i = Math.min(this.n - 1, Math.round(back)), extra = this.load(S, this.slot(i)); this.head -= i; this.n -= i; this.t = 0; this.used++; for (const c of S.cars) { const L = c.lap; if (L.trace) for (let k = 0; k < L.trace.length; k++) if (L.trace[k] > L.time) L.trace[k] = -1; L.valid = c.meta.player ? false : L.valid; } S.events.length = 0; S.rank(); return extra; }
}
export const STEP = 2.5 * RATE;
