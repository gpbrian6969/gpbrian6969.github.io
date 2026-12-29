// Four-wheel vehicle model: brush-style combined-slip tyres with relaxation, load
// transfer through springs and dampers, aero load, 8-speed gearbox and a limited-slip
// rear axle. Performance is matched to real Formula 1 qualifying data around the lap:
// about 3 g in slow corners, 5 g in fast ones and under heavy braking, 325 km/h on the straights.
import { GRIP, DRAGF, GRIP_E, DRAG_E, WETS, ROUGH, SURF } from './surface.js';

const G = 9.81, clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export const SPEC = {
  mass: 800, Iz: 1060, Ipitch: 950, Iroll: 212,
  a: 1.62, b: 1.38, h: 0.27, tf: 1.60, tr: 1.54, R: 0.35,
  length: 5.50, width: 1.98, front: 3.08, rear: 2.32, vf: 1.92, vr: 1.68, vtf: 1.695, vtr: 1.595, // vf..vtr: where the wheels are drawn;  // extents ahead of / behind the centre of mass
  kl: 3.00, aeroF: 0.448, kd: 0.80,                    // downforce and drag per (m/s)^2
  mu: 2.24, loadSens: 0.055, brakeMax: 46, latEff: .93,             // braking limit of the calipers, m/s^2
  apF: 0.112, apR: 0.104, kp: 0.095,                   // peak slip angles (rad) and slip ratio
  kF: 190000, kR: 175000, dF: 7000, dR: 6700, arbF: 88000, arbR: 50000,
  Iw: 1.15, brakeBias: 0.565,
  steerMax: 0.37, steerRate: 2.6,
  power: 650000, redline: 10500, idle: 3600, shiftUp: 10350,
  // speed in km/h each gear reaches at the red line
  gearTop: [104, 138, 172, 206, 240, 275, 311, 350], reverseTop: 38,
};
const FZN = SPEC.mass * G / 4;
// the part of a sideways slope that goes beyond what every road has to let the rain run off
export const steep = t => t - clamp(t, -.03, .03);
// steady cornering acceleration the tyres can carry at a speed, load sensitivity included
export function latCap(P, v, grip = 1, dirty = 0) { const F = 1 + P.kl * v * v * (1 - dirty) / (P.mass * G); return grip * P.mu * (1 - P.loadSens * (F * 1.15 - 1)) * P.latEff * G * F; }
const TORQUE = [[3000, .42], [4000, .56], [5000, .66], [6000, .75], [7000, .835], [8000, .905], [9000, .965], [9800, 1], [10500, .985], [10900, .6], [11200, 0]];
function powerShare(rpm) {
  if (rpm <= TORQUE[0][0]) return TORQUE[0][1] * rpm / TORQUE[0][0];
  for (let i = 1; i < TORQUE.length; i++) if (rpm <= TORQUE[i][0]) {
    const [a, p] = TORQUE[i - 1], [b, q] = TORQUE[i]; return p + (q - p) * (rpm - a) / (b - a);
  }
  return 0;
}
const TC = 1.45, TB = Math.tan(Math.PI / 2 / TC);
const curve = r => Math.sin(TC * Math.atan(TB * r));

// cheap repeatable noise for rough ground
const hash = (a, b) => { let h = (a * 374761393 + b * 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296 - .5; };

export class Car {
  constructor(track, ground, spec = SPEC) {
    this.track = track; this.ground = ground; this.P = spec;
    this.loc = { s: 0, n: 0, i: 0, tx: 0, tz: 1, dist: 0 };
    this.w = [0, 1, 2, 3].map(i => ({
      x: i < 2 ? spec.a : -spec.b, y: (i % 2 ? -1 : 1) * (i < 2 ? spec.tf : spec.tr) / 2,
      X: i < 2 ? spec.vf : -spec.vr, Y: (i % 2 ? -1 : 1) * (i < 2 ? spec.vtf : spec.vtr) / 2,
      omega: 0, spin: 0, alpha: 0, kappa: 0, Fz: 0, Fx: 0, Fy: 0, ground: 0, comp: 0, lastComp: 0,
      surf: 0, slip: 0, h: 0, brakeT: 0, heat: 0, wear: 0, temp: 1, g: 1, // worn: 0 to 1, tyre heat: 1 is right, g: what is left of the grip
    }));
    this.input = { steer: 0, throttle: 0, brake: 0, shift: 0 };
    this.assist = { tc: 1, abs: 1, esc: 1, counter: 1, auto: true };
    this.grip = 1; this.tyre = 0; this.tg = 1; this.wet = 0; /* tg: grip of the four tyres together, see tyres.js */ this.tow = 0; this.dirty = 0; this.damageDrag = 0;
    this.surfOut = { type: 0, h: 0, edge: 0 };
    this.easy = false; // firmer ground beside the road
    this.powerScale = 1; this.calm = 0; // calm: share of the steering range held back at very high speed
    this.reset(0, 0);
  }

  reset(s, n, speed = 0) {
    const o = this.track.point(s, n, {}), P = this.P;
    this.x = o.x; this.z = o.z; this.yaw = o.yaw;
    this.vx = speed; this.vy = 0; this.r = 0;
    this.track.locate(this.x, this.z, s, this.loc);
    const up = this.track.at(this.track.grade, s); this.hz = o.y; this.vhz = speed * up; this.pitch = Math.atan(up); this.vp = 0; this.roll = 0; this.vr = 0; // put down at speed on a slope, it already follows the road instead of taking off
    this.ax = 0; this.ay = 0; this.steer = 0; this.throttle = 0; this.brake = 0;
    this.gear = speed < 1 ? 1 : 1; this.shiftT = 0; this.rpm = P.idle; this.clutch = 0; this.limiter = 0;
    for (const w of this.w) { w.omega = speed / P.R; w.alpha = w.kappa = w.slip = 0; w.ground = o.y + w.x * up; w.lastComp = w.comp = 0; w.heat = 0; }
    if (speed > 1) { while (this.gear < 8 && speed * 3.6 > P.gearTop[this.gear - 1] * .93) this.gear++; this.rpm = this.wheelRpm(); }
    this.reverse = false; this.stopT = 0; this.offTrack = 0; this.wheelsOff = 0; this.kerb = 0; this.scrape = 0; this.shiftEvent = 0; this.airborne = false;
    this.hold = false;
  }

  get speed() { return Math.hypot(this.vx, this.vy); }
  gearRatio() { // engine rpm per rad/s of the rear wheels
    const P = this.P, top = (this.reverse ? P.reverseTop : P.gearTop[this.gear - 1]) / 3.6;
    return P.redline / (top / P.R);
  }
  wheelRpm() { return Math.abs(this.w[2].omega + this.w[3].omega) * .5 * this.gearRatio(); }
  // lateral acceleration available at a given speed
  latLimit(v) { return latCap(this.P, v, this.grip * this.tg, this.dirty); }
  steerLimit(v) {
    const P = this.P, vv = Math.max(v, 3);
    return Math.min(P.steerMax, Math.atan((P.a + P.b) * this.latLimit(vv) / (vv * vv)) + .060 - .018 * clamp((vv - 14) / 34, 0, 1)) * (1 - this.calm * clamp((vv - 45) / 25, 0, 1));
  }

  step(dt) {
    const P = this.P, I = this.input, A = this.assist, W = this.w, T = this.track, L = P.a + P.b;
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    const v = Math.hypot(this.vx, this.vy), vAbs = Math.abs(this.vx);

    // ---- driver inputs -> pedals and road-wheel angle
    let thr = I.throttle, brk = I.brake;
    if (this.reverse) { const t = thr; thr = brk; brk = t; }
    this.throttle += clamp(thr - this.throttle, -dt * 14, dt * 9);
    this.brake += clamp(brk - this.brake, -dt * 16, dt * 11);
    if (this.hold) { this.brake = 1; }

    const betaR = Math.atan2(this.vy - this.r * P.b, Math.max(vAbs, 4));
    let target = I.steer * this.steerLimit(v);
    if (v > 6 && this.vx > 0) {
      // computer drivers steer into a slide by themselves; a player's wheels only ever do what the player asks
      const over = Math.abs(betaR) - P.apR * .80;
      if (over > 0) target += Math.sign(betaR) * over * A.counter * 1.2;
    }
    target = clamp(target, -P.steerMax, P.steerMax);
    this.steer += clamp(target - this.steer, -P.steerRate * dt, P.steerRate * dt);

    // ---- where are we
    T.locate(this.x, this.z, this.loc.s, this.loc);
    const loc = this.loc, dYawC = sy * loc.tx + cy * loc.tz, dYawS = sy * loc.tz - cy * loc.tx; // heading relative to the track: cos, sin(left)
    const kc = T.k[loc.i];

    // ---- wheels: ground height, spring load
    let sumFz = 0, mPitch = 0, mRoll = 0, off = 0, kerb = 0;
    const q = v * v, yawLoss = 1 - clamp(Math.abs(this.vy) / Math.max(v, 1) * 1.1, 0, .6);
    const down = P.kl * q * (1 - this.dirty) * yawLoss, dfF = down * P.aeroF, dfR = down - dfF;
    const sp = Math.sin(this.pitch), sr = Math.sin(this.roll);
    for (let i = 0; i < 4; i++) {
      const w = W[i];
      const ds = w.x * dYawC - w.y * dYawS, dn = w.x * dYawS + w.y * dYawC;
      const n = loc.n + dn, s = loc.s + ds / Math.max(.5, 1 - kc * n);
      const o = this.ground.sample(s, n, this.surfOut);
      w.surf = o.type; w.edge = o.edge;
      let h = o.h;
      const rough = ROUGH[o.type];
      if (rough) {
        const wx = this.x + w.x * sy + w.y * cy, wz = this.z + w.x * cy - w.y * sy;
        const gx = wx * 1.1, gz = wz * 1.1, ix = Math.floor(gx), iz = Math.floor(gz), fx = gx - ix, fz = gz - iz;
        h += rough * 2 * ((hash(ix, iz) * (1 - fx) + hash(ix + 1, iz) * fx) * (1 - fz) + (hash(ix, iz + 1) * (1 - fx) + hash(ix + 1, iz + 1) * fx) * fz);
      }
      if (o.edge > .1) off++;
      if (o.type === SURF.KERB) kerb = Math.max(kerb, Math.min(1, o.edge * 3));
      const env = 1 - Math.exp(-(v * dt + .0005) / .16);
      w.ground += (h - w.ground) * env;
      w.h = h;
      const k = i < 2 ? P.kF : P.kR, d = i < 2 ? P.dF : P.dR;
      const stat = (i < 2 ? P.b : P.a) / L * P.mass * G / 2 / k;
      const c = stat + w.ground - (this.hz + w.x * sp + w.y * sr);
      const rate = clamp((c - w.lastComp) / dt, -1.6, 1.6);
      w.lastComp = c; w.comp = c;
      w._c = c; w._f = k * c + d * rate;
    }
    for (let ax = 0; ax < 4; ax += 2) {
      const l = W[ax], r = W[ax + 1], arb = (ax ? P.arbR : P.arbF) * (l._c - r._c);
      l.Fz = Math.max(0, l._f + arb); r.Fz = Math.max(0, r._f - arb);
    }
    this.kerb = kerb; this.wheelsOff = off;
    this.airborne = W[0].Fz + W[1].Fz + W[2].Fz + W[3].Fz < 200;

    // ---- gearbox and engine
    this.gearbox(dt, v);
    const ratio = this.gearRatio(), wr = (W[2].omega + W[3].omega) * .5;
    const rpmW = Math.abs(wr) * ratio;
    let rpmT = rpmW;
    if (this.gear === 1 && rpmW < 6800) { // slipping clutch off the line
      const launch = P.idle + (6800 - P.idle) * this.throttle;
      rpmT = Math.max(rpmW, launch);
    }
    rpmT = Math.max(rpmT, P.idle);
    this.rpm += (rpmT - this.rpm) * (1 - Math.exp(-dt * (this.shiftT > 0 ? 22 : 45)));
    let wheelTorque = 0;
    const cut = this.shiftT > 0 ? 0 : 1;
    if (rpmT > P.redline + 60) this.limiter = .03;
    this.limiter -= dt;
    const thrEff = this.limiter > 0 ? 0 : this.throttle * cut;
    const wEng = Math.max(rpmT, 3000) / ratio; // rad/s at the wheel that matches engine speed
    if (thrEff > 0) wheelTorque = P.power * this.powerScale * powerShare(rpmT) * thrEff / wEng;
    const eb = (1 - this.throttle) * cut * clamp((rpmW - P.idle) / 6000, 0, 1) * .16 * P.power / Math.max(P.gearTop[this.gear - 1] / 3.6 / P.R, 1);
    if (this.reverse) wheelTorque = -wheelTorque * .55;
    // traction control
    if (A.tc > 0 && !this.reverse) {
      const kr = Math.max(W[2].kappa, W[3].kappa), lim = P.kp * (1.25 - .35 * A.tc);
      const slideCut = clamp((Math.abs(betaR) - P.apR * 1.1) * 5 * A.tc, 0, .75);
      if (kr > lim) wheelTorque *= clamp(1 - (kr - lim) * 9 * (.5 + A.tc), .12, 1);
      wheelTorque *= 1 - slideCut;
    }
    this.driveT = wheelTorque;
    const lock = clamp((W[2].omega - W[3].omega) * 160, -1000, 1000) + clamp(wheelTorque * .10, -420, 420) * clamp((W[2].omega - W[3].omega) * .6, -1, 1);

    // ---- brakes: pressure follows aero load so a full press sits near the limit
    const loadF = P.b / L * P.mass * G + dfF, loadR = P.a / L * P.mass * G + dfR;
    const brakeTotal = this.brake * Math.min(1.16 * P.mu * this.grip * this.tg * (loadF + loadR), P.brakeMax * P.mass) * P.R;

    // ---- tyres
    let FX = 0, FY = 0, MZ = 0; const hold = this.easy ? GRIP_E : GRIP, slow = this.easy ? DRAG_E : DRAGF;
    const cd = Math.cos(this.steer), sd = Math.sin(this.steer);
    let rollDrag = 0;
    for (let i = 0; i < 4; i++) {
      const w = W[i], front = i < 2;
      const vxi = this.vx - this.r * w.y, vyi = this.vy + this.r * w.x;
      const vl = front ? vxi * cd + vyi * sd : vxi, vt = front ? vyi * cd - vxi * sd : vyi;
      const den = Math.max(Math.abs(vl), 3.2);
      const at = -vt / den;
      w.alpha += (at - w.alpha) * (1 - Math.exp(-dt * (Math.abs(vl) + 3) / .32));
      const ap = front ? P.apF : P.apR;
      const mu = P.mu * this.grip * w.g * (this.wet ? hold[w.surf] * (1 - this.wet * (1 - WETS[w.surf])) : hold[w.surf]) * (1 - P.loadSens * (w.Fz / FZN - 1));
      const Fmax = Math.max(0, mu * w.Fz);
      // longitudinal slip, wheel speed solved semi-implicitly (the wheel is stiff at low speed)
      let brakeT = brakeTotal * (front ? P.brakeBias : 1 - P.brakeBias) * .5;
      const drive = front ? 0 : wheelTorque * .5 - Math.sign(w.omega) * eb * .5 + (i === 2 ? -lock : lock);
      const kap0 = (w.omega * P.R - vl) / den;
      if (A.abs && brakeT > 0 && v > 2.5) {
        const lim = -P.kp * 1.05, ex = lim - kap0;
        if (ex > 0) brakeT *= clamp(1 - ex * 16, .05, 1);
      }
      const sx0 = kap0 / P.kp, sy0 = w.alpha / ap, rho0 = Math.hypot(sx0, sy0);
      const g0 = rho0 > 1e-4 ? curve(rho0) / rho0 : TC * TB;
      const Cx = Fmax * g0 / P.kp;                         // secant stiffness dF/dkappa
      const J = P.Iw + dt * P.R * P.R * Cx / den;
      let om = w.omega + dt * (drive - Fmax * g0 * sx0 * P.R) / J;
      const bd = dt * brakeT / J;
      if (Math.abs(om) <= bd) om = 0; else om -= Math.sign(om) * bd;
      w.omega = om; w.brakeT = brakeT;
      const kap = clamp((om * P.R - vl) / den, -1.5, 3);
      w.kappa = kap;
      const sx = kap / P.kp, sya = w.alpha / ap, rho = Math.hypot(sx, sya);
      const g1 = rho > 1e-4 ? curve(rho) / rho : TC * TB;
      let Fl = Fmax * g1 * sx, Ft = Fmax * g1 * sya;
      w.slip = rho; w.Fx = Fl; w.Fy = Ft;
      const dr = slow[w.surf] * w.Fz;
      if (dr > 0) { rollDrag += dr; }
      const fx = front ? Fl * cd - Ft * sd : Fl, fy = front ? Fl * sd + Ft * cd : Ft;
      FX += fx; FY += fy; MZ += w.x * fy - w.y * fx;
      w.spin += om * dt;
      w.heat += ((brakeT * Math.abs(om)) * 1.1e-6 - w.heat * (.22 + v * .006)) * dt * 6;
      sumFz += w.Fz; mPitch += w.Fz * w.x; mRoll += w.Fz * w.y;
    }

    // ---- body forces
    const gradeF = T.grade[loc.i] * dYawC + T.bank[loc.i] * dYawS, gradeL = T.bank[loc.i] * dYawC - T.grade[loc.i] * dYawS;
    const drag = (P.kd * (1 - this.tow) + this.damageDrag) * v;
    if (v > .3) {
      const rd = Math.min(rollDrag, P.mass * v / dt * .5) / v;
      FX -= (drag + rd) * this.vx; FY -= (drag * 1.4 + rd) * this.vy;
    }
    FX -= P.mass * G * gradeF; FY -= P.mass * G * gradeL;
    // stability control: brake-steer moment when yaw runs away from what the wheel asks for
    if (A.esc > 0 && v > 8 && this.vx > 0) {
      const rMax = this.latLimit(v) / v, rRef = clamp(v * Math.tan(this.steer) / (L * (1 + v * v * .00016)), -rMax, rMax);
      const ex = this.r - rRef;
      if (Math.abs(this.r) > Math.abs(rRef) || ex * rRef < 0) MZ -= clamp(ex * P.Iz * 5.5 * A.esc, -7600, 7600);
      MZ -= clamp((Math.abs(betaR) - P.apR * 1.2), 0, .5) * -Math.sign(betaR) * P.Iz * 9 * A.esc * 0;
    }
    const ax = FX / P.mass, ay = FY / P.mass, tilt = T.bank[loc.i] * dYawC, lean = steep(tilt), press = lean ? P.mass * clamp(-this.ay * lean, -6, 25) : 0; // press: a banked corner pushes the car into the road
    this.ax += (ax - this.ax) * Math.min(1, dt * 25); this.ay += (ay - this.ay) * Math.min(1, dt * 25);

    // ---- integrate the plane
    const r0 = this.r;
    this.r += MZ / P.Iz * dt;
    this.vx += (ax + r0 * this.vy) * dt;
    this.vy += (ay - r0 * this.vx) * dt;
    if (v < .6 && this.throttle < .02 && (this.brake > .02 || v < .15)) { this.vx *= .8; this.vy *= .6; this.r *= .6; }
    this.yaw += this.r * dt;
    if (this.yaw > Math.PI) this.yaw -= 2 * Math.PI; else if (this.yaw < -Math.PI) this.yaw += 2 * Math.PI;
    const s2 = Math.sin(this.yaw), c2 = Math.cos(this.yaw);
    this.x += (this.vx * s2 + this.vy * c2) * dt;
    this.z += (this.vx * c2 - this.vy * s2) * dt;

    // ---- heave, pitch, roll
    this.vhz += ((sumFz - down - press) / P.mass - G) * dt;
    this.vp += (mPitch + FX * P.h - dfF * P.a + dfR * P.b) / P.Ipitch * dt;
    this.vr += (mRoll + FY * P.h) / P.Iroll * dt;
    this.vp *= 1 - dt * 1.5; this.vr *= 1 - dt * 3;
    this.hz += this.vhz * dt; this.pitch += this.vp * dt; this.roll += this.vr * dt;
    if (this.pitch > .24) { this.pitch = .24; this.vp = 0; } else if (this.pitch < -.24) { this.pitch = -.24; this.vp = 0; }
    if (this.roll > tilt + .15) { this.roll = tilt + .15; this.vr = 0; } else if (this.roll < tilt - .15) { this.roll = tilt - .15; this.vr = 0; }
    // floor touching the ground
    const ride = this.hz - (W[0].ground + W[1].ground + W[2].ground + W[3].ground) * .25;
    this.scrape = ride < -.026 && v > 30 ? Math.min(1, (-.026 - ride) * 90) : 0;
    if (ride < -.05) { this.hz += (-.05 - ride) * .3; this.vhz = Math.max(0, this.vhz); }

    // ---- stopping and reversing
    if (v < .8 && !this.hold) {
      this.stopT += dt;
      if (!this.reverse && I.brake > .3 && I.throttle < .1 && this.stopT > .45) { this.reverse = true; this.gear = 1; this.stopT = 0; }
      if (this.reverse && I.throttle > .1 && I.brake < .1) { this.reverse = false; this.stopT = 0; }
    } else this.stopT = 0;
    if (this.reverse && this.vx > 2) this.reverse = false;
  }

  // a car whose motion is reported from elsewhere: moves along and follows the ground
  follow(dt) {
    const P = this.P, T = this.track, W = this.w, sy = Math.sin(this.yaw), cy = Math.cos(this.yaw); this.x += (this.vx * sy + this.vy * cy) * dt; this.z += (this.vx * cy - this.vy * sy) * dt; this.yaw += this.r * dt; T.locate(this.x, this.z, Math.abs(this.loc.n) > 60 ? -1 : this.loc.s, this.loc);
    const loc = this.loc, c = sy * loc.tx + cy * loc.tz, q = sy * loc.tz - cy * loc.tx, kc = T.k[loc.i], v = this.speed, env = 1 - Math.exp(-(v * dt + .0005) / .16); let off = 0, kerb = 0;
    for (const w of W) { const n = loc.n + w.x * q + w.y * c, s = loc.s + (w.x * c - w.y * q) / Math.max(.5, 1 - kc * n), o = this.ground.sample(s, n, this.surfOut); w.surf = o.type; w.h = o.h; w.ground += (o.h - w.ground) * env; if (o.edge > .1) off++; if (o.type === SURF.KERB) kerb = 1; w.omega = (this.vx - this.r * w.y) / P.R; w.spin += w.omega * dt; w.Fz = 3000; w.slip = this.sliding ? 1.7 : .4; w.kappa = this.sliding ? .12 : 0; w.alpha = 0; w.heat += ((this.brake && v > 15 ? Math.min(1, v / 70) : 0) - w.heat) * dt * 1.6; }
    const f = (W[0].ground + W[1].ground) / 2, r = (W[2].ground + W[3].ground) / 2, l = (W[0].ground + W[2].ground) / 2, m = (W[1].ground + W[3].ground) / 2, L = P.a + P.b; this.hz += ((f * P.b + r * P.a) / L - this.hz) * Math.min(1, dt * 40); this.pitch += ((f - r) / L + this.ax * 1.3e-4 - this.pitch) * Math.min(1, dt * 14); this.roll += ((l - m) / P.tf - this.ay * 1.2e-4 - this.roll) * Math.min(1, dt * 14); this.wheelsOff = off; this.kerb = kerb; this.scrape = 0; this.rpm = clamp(Math.abs(this.vx) * 3.6 / P.gearTop[this.gear - 1] * P.redline, P.idle, P.redline + 200);
  }

  gearbox(dt, v) {
    const P = this.P, I = this.input;
    if (this.shiftT > 0) { this.shiftT -= dt; if (this.shiftT > 0) return; }
    if (this.reverse) { this.gear = 1; return; }
    this.shiftHold = Math.max(0, (this.shiftHold || 0) - dt);
    const kmh = Math.abs(this.vx) * 3.6, rpmV = g => kmh / P.gearTop[g - 1] * P.redline, rpm = this.wheelRpm();
    let want = this.gear;
    if (I.shift) { want = clamp(this.gear + I.shift, 1, 8); if (I.shift < 0 && rpmV(want) > P.redline * 1.02) want = this.gear; I.shift = 0; }
    else if (this.assist.auto && this.shiftHold <= 0) {
      if (this.gear < 8 && rpmV(this.gear) > P.shiftUp && this.throttle > .3) want = this.gear + 1;
      else if (this.gear < 8 && rpm > P.redline && rpmV(this.gear) > P.redline * .93) want = this.gear + 1;
      else if (this.gear > 1) {
        const lower = rpmV(this.gear - 1);
        const lim = this.brake > .1 ? 9900 : this.throttle > .7 ? 9000 : 8700;
        if (lower < lim) want = this.gear - 1;
      }
    }
    if (want !== this.gear) {
      this.shiftEvent = want > this.gear ? 1 : -1;
      this.shiftT = want > this.gear ? .045 : .07;
      this.shiftHold = want > this.gear ? .18 : .11;
      this.gear = want;
    }
  }
}
