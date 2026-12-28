// Chase, far, roof and cockpit cameras plus the slow orbit used in menus and the grid sweep.
import * as THREE from '../../lib/three.module.min.js';
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v), ang = a => Math.atan2(Math.sin(a), Math.cos(a));
export const VIEWS = ['chase', 'far', 'roof', 'cockpit'];
export class Rig {
  constructor(cam) { this.cam = cam; this.gr = 0; this.pull = 1; this.mode = 'chase'; this.p = new THREE.Vector3(); this.l = new THREE.Vector3(); this.yaw = 0; this.dist = 5; this.t = 0; this.shake = 0; this.kick = 0; this.sx = this.sy = 0; this.gx = this.gy = 0; this.fov = 50; this.up = new THREE.Vector3(); this.m = new THREE.Matrix4(); this.first = true; this.head = 0; }
  use(track, world) { this.track = track; this.world = world; this.first = true; }
  cut() { this.first = true; }
  // body: world matrix of the car
  drive(c, body, dt, aspect) {
    const v = c.speed, cam = this.cam, port = aspect < 1; this.t += dt; const k = r => this.first ? 1 : 1 - Math.exp(-dt * r);
    const slipA = v > 6 ? clamp(Math.atan2(c.vy, Math.max(c.vx, 3)), -.5, .5) : 0; this.gx += (clamp(c.ax / 45, -1, 1) - this.gx) * k(5); this.gy += (clamp(c.ay / 48, -1, 1) - this.gy) * k(5);
    const rough = c.w.reduce((s, w) => s + (w.surf === 3 ? .5 : w.surf === 4 ? .7 : w.surf === 1 ? .55 : 0), 0) / 4; const amp = Math.min(1, v / 88) ** 2 * .13 + rough * Math.min(1, v / 18) * .9 + this.kick; this.kick *= Math.exp(-dt * 6); const n = (f, q) => Math.sin(this.t * f + q) * .6 + Math.sin(this.t * f * 1.73 + q * 2.1) * .4; const jx = n(47, 0) * amp, jy = n(53, 2) * amp;
    if (this.mode === 'chase' || this.mode === 'far') {
      const far = this.mode === 'far'; const want = c.yaw + slipA * .62; this.yaw = this.first ? want : this.yaw + ang(want - this.yaw) * k(far ? 5.5 : 7.5); const D = (far ? 7.9 : 5.45) * (port ? 1.12 : 1) - this.gx * -.45 + v * .0045, H = far ? 2.35 : port ? 1.62 : 1.40; this.dist += (D - this.dist) * k(6); const s = Math.sin(this.yaw), q = Math.cos(this.yaw); const gy = c.hz, T = this.track, i = c.loc.i; const up = T.grade[i] * (c.loc.tx * s + c.loc.tz * q); this.gr += (up * .85 - this.gr) * k(6); const g = this.gr; // on a slope the camera follows the road up or down
      this.hy = this.first ? gy : this.hy + v * up * dt; this.hy += (gy - this.hy) * k(9); // smooths bumps, but keeps up on a climb
      this.p.set(c.x - s * this.dist, this.hy + H - g * this.dist + jy * .035, c.z - q * this.dist); this.l.set(c.x + s * 6, this.hy + (far ? .72 : .80) - (port ? .15 : 0) + g * 6 + jx * .02, c.z + q * 6);
      const want2 = this.clear(c.x, c.z, this.p.x, this.p.z, c.loc.s); this.pull = want2 < this.pull || this.first ? want2 : this.pull + (want2 - this.pull) * k(3); if (this.pull < .999) { const u = this.pull; this.p.x = c.x + (this.p.x - c.x) * u; this.p.z = c.z + (this.p.z - c.z) * u; this.p.y += (1 - u) * 2.7; }
      cam.position.copy(this.p); cam.up.set(0, 1, 0); cam.lookAt(this.l); cam.rotateZ(jx * .004 - this.gy * .012); this.fovT = (port ? 73 : far ? 45 : 51) + Math.min(1, v / 88) ** 1.6 * (port ? 10 : 15);
    } else {
      const ck = this.mode === 'cockpit'; const look = clamp(c.r * .16 + c.steer * .55, -.22, .22); this.head += (look - this.head) * k(6); this.p.set(ck ? this.gy * -.012 : 0, (ck ? .770 : 1.105) + jy * .006 - Math.abs(this.gx) * .004, ck ? .355 - this.gx * .020 : .04); this.p.applyMatrix4(body); this.up.set(0, 1, 0).transformDirection(body); this.l.set(this.head * 10 + jx * .03, (ck ? .62 : .10) + jy * .03, 10).applyMatrix4(body); cam.position.copy(this.p); cam.up.copy(this.up).lerp(new THREE.Vector3(0, 1, 0), ck ? .35 : .15).normalize(); cam.lookAt(this.l); this.fovT = ck ? (port ? 82 : 57) + Math.min(1, v / 88) ** 2 * 8 : (port ? 77 : 53) + Math.min(1, v / 88) ** 2 * 10;
    }
    this.fov = this.first ? this.fovT : this.fov + (this.fovT - this.fov) * k(4); this.first = false; if (cam.fov !== this.fov || cam.aspect !== aspect) { cam.fov = this.fov; cam.aspect = aspect; } cam.near = this.mode === 'cockpit' ? .10 : .15; cam.updateProjectionMatrix(); cam.updateMatrixWorld();
  }
  // share of the way from the car to the wanted camera spot that is free of barriers
  clear(x0, z0, x1, z1, s) {
    const W = this.world; if (!W) return 1; const dx = x1 - x0, dz = z1 - z0, L = Math.hypot(dx, dz) || 1; let u = 1;
    for (const i of W.near((x0 + x1) / 2, (z0 + z1) / 2, L / 2 + 1.5, s)) { const o = i * 5, S = W.seg, ax = S[o], az = S[o + 1], ex = S[o + 2] - ax, ez = S[o + 3] - az, d = dx * ez - dz * ex; if (Math.abs(d) < 1e-6) continue; const t = ((ax - x0) * ez - (az - z0) * ex) / d, q = ((ax - x0) * dz - (az - z0) * dx) / d; if (t > 0 && t < 1.25 && q > -.02 && q < 1.02) u = Math.min(u, Math.max(.46, t - .55 / L)); }
    return u;
  }
  place(pos, look, fov, aspect, near = .15) { const cam = this.cam; cam.position.copy(pos); cam.up.set(0, 1, 0); cam.lookAt(look); cam.fov = fov; cam.aspect = aspect; cam.near = near; cam.updateProjectionMatrix(); cam.updateMatrixWorld(); this.first = true; }
}
