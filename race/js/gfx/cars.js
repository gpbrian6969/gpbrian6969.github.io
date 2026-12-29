// Draws the whole field: detailed player car, lighter opponents, wheels, decals, shadows, ghost.
import * as THREE from '../../lib/three.module.min.js';
import { mat, SUN_DIR } from './light.js';

const M = () => new THREE.Matrix4(), V = (x, y, z) => new THREE.Vector3(x, y, z);
const SIDE = V(0, 0, 0), RISE = V(0, 0, 0); // the plane the shadow map is drawn on
export class CarField {
  constructor(kit, decal, decalTex, max = 8) {
    this.kit = kit; this.max = max; this.group = new THREE.Group(); this.shadow = new THREE.Group(); this.n = 0;
    const mk = (geo, material, count, order, wheels) => { const g = geo.clone(); g.setAttribute('iCol', new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4)); g.setAttribute('iAux', new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4)); const m = new THREE.InstancedMesh(g, material, count); m.frustumCulled = false; m.renderOrder = order; m.count = 0; this.group.add(m); return m; };
    const mb = kit.material(false, true), wf = kit.material(true, true, .305), wr = kit.material(true, true, .405);
    this.hi = { body: mk(kit.geo.body, mb, 1, 0), wf: mk(kit.geo.wheelF, wf, 2, 1), wr: mk(kit.geo.wheelR, wr, 2, 1), sw: mk(kit.geo.swheel, mb, 1, 0) };
    this.lo = { body: mk(kit.geo.bodyl, mb, max, 2), wf: mk(kit.geo.wheelFl, wf, max * 2, 3), wr: mk(kit.geo.wheelRl, wr, max * 2, 3) };
    this.decal = mk(kit.decalGeometry(decal), kit.decalMaterial(decalTex), max, 30);
    // depth-only copies for the sun shadow
    const dm = new THREE.ShaderMaterial({ vertexShader: 'void main(){ gl_Position=projectionMatrix*viewMatrix*instanceMatrix*vec4(position,1.); }', fragmentShader: 'void main(){ gl_FragColor=vec4(1.); }', side: THREE.DoubleSide, colorWrite: false });
    const sh = (g, c) => { const m = new THREE.InstancedMesh(g, dm, c); m.frustumCulled = false; m.count = 0; this.shadow.add(m); return m; }; this.sh = { body: sh(kit.geo.bodyl, max), wf: sh(kit.geo.wheelFl, max * 2), wr: sh(kit.geo.wheelRl, max * 2) };
    // ghost of the best lap
    const gm = mat('out vec3 vP,vN; uniform mat4 uG; void main(){ vec4 w=uG*vec4(position,1.); vP=w.xyz; vN=mat3(uG)*normal; gl_Position=projectionMatrix*viewMatrix*w; }', 'in vec3 vP,vN; out vec4 o; uniform float uA; void main(){ vec3 N=normalize(vN),V=normalize(uCam-vP); float f=pow(max(1.-abs(dot(N,V)),0.),1.6); o=vec4(mix(vec3(2.2,3.0,3.6),vec3(7.,9.,10.),f),dense((.08+.42*f)*uA)); }', { uG: { value: M() }, uA: { value: 0 } }, { transparent: true, depthWrite: false });
    this.ghost = new THREE.Mesh(kit.geo.bodyl, gm); this.ghost.frustumCulled = false; this.ghost.visible = false; this.ghost.renderOrder = 58; this.group.add(this.ghost);
    this.q = new THREE.Quaternion(); this.e = new THREE.Euler(0, 0, 0, 'YXZ'); this.m = M(); this.m2 = M(); this.t = V(0, 0, 0); this.one = V(1, 1, 1); this.flip = new THREE.Matrix4().makeRotationY(Math.PI); this.swBase = new THREE.Matrix4().makeTranslation(...kit.head.sw.c).multiply(new THREE.Matrix4().makeRotationX(-kit.head.sw.tilt * Math.PI / 180));
    this.bodyM = M(); this.fr = new THREE.Frustum(); this.ball = new THREE.Sphere(V(0, 0, 0), 4.0); this.all = [this.hi.body, this.hi.sw, this.hi.wf, this.hi.wr, this.lo.body, this.lo.wf, this.lo.wr, this.decal];
    for (const m of [this.hi.body, this.hi.sw, this.hi.wf, this.hi.wr, this.decal]) m.layers.set(1); // layer 1: not in the mirror
  }
  // slots: [{livery, num}] fixed for a session; hi = index drawn with full detail
  assign(slots, hi) { this.slots = slots; this.n = slots.length; this.hiIdx = hi; for (const m of this.all) m.userData.at = []; }
  // instance k of a mesh shows car i from now on
  tag(m, k, i) { const at = m.userData.at; if (at[k] === i) return; at[k] = i; const s = this.slots[i], q = m.geometry.attributes.iCol; q.setXYZW(k, s.livery, s.num, s.livery % 5, 0); q.needsUpdate = true; }
  pose(c, out) { this.e.set(-c.pitch, c.yaw, c.roll); return out.compose(this.t.set(c.x, c.hz, c.z), this.q.setFromEuler(this.e), this.one); }
  // Only cars that can be seen are drawn, only cars near the shadow map cast into it, and only seen cars darken the road.
  update(cars, dt, scenery, cam, centre, back) {
    SIDE.set(0, 1, 0).cross(SUN_DIR).normalize(); RISE.copy(SUN_DIR).cross(SIDE); let l = 0, n = 0, k2 = 0, a = 0; const { hi, lo, sh, decal, fr: F, ball } = this, ao = scenery.carAO.value, ex = cam.position; cam.updateMatrixWorld(); F.setFromProjectionMatrix(this.m2.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    for (let i = 0; i < this.n; i++) {
      const c = cars[i], main = i === this.hiIdx; if (c.out || back && main) continue; const gx = c.x - centre.x, gy = c.hz - centre.y, gz = c.z - centre.z, near = Math.abs(gx * SIDE.x + gz * SIDE.z) < 21 && Math.abs(gx * RISE.x + gy * RISE.y + gz * RISE.z) < 21; ball.center.set(c.x, c.hz + .4, c.z);
      const seen = main || F.intersectsSphere(ball); if (!seen && !near) continue; const B = this.pose(c, this.bodyM), k = main ? 0 : l, S = main ? hi : lo, aux = S.body.geometry.attributes.iAux;
      if (seen) { this.tag(S.body, k, i); S.body.setMatrixAt(k, B); aux.setXYZW(k, 0, 0, 0, c.brakeLight ?? 0); this.tag(decal, n, i); decal.setMatrixAt(n++, B); } if (near) sh.body.setMatrixAt(k2, B);
      if (main) { this.tag(hi.sw, 0, i); this.m.copy(B).multiply(this.swBase).multiply(this.m2.makeRotationZ(-(c.wheelTurn ?? 0))); hi.sw.setMatrixAt(0, this.m); }
      const sy = Math.sin(c.yaw), cy = Math.cos(c.yaw), blur = Math.min(1, Math.max(0, (Math.abs(c.w[2].omega) - 24) / 26));
      for (let w = 0; w < 4; w++) {
        const q = c.w[w], fr = w < 2, right = w % 2; this.e.set(q.spin % 6.2831853, c.yaw + (fr ? c.steer : 0), (fr ? .040 : .022) * (right ? 1 : -1) * -1); this.q.setFromEuler(this.e);
        const Y = q.Y + (q.pull ? (right ? -1 : 1) * q.pull * .92 : 0); this.m.compose(this.t.set(c.x + q.X * sy + Y * cy, Math.max(q.ground, q.h - .02) + .358 + (q.pull ? .05 * q.pull : 0), c.z + q.X * cy - Y * sy), this.q, this.one); if (right) this.m.multiply(this.flip);
        if (seen) { const mesh = fr ? S.wf : S.wr, idx = k * 2 + right; this.tag(mesh, idx, i); mesh.setMatrixAt(idx, this.m); mesh.geometry.attributes.iAux.setXYZW(idx, c.tyre ?? 0, blur, Math.min(1, q.heat), 0); } if (near) (fr ? sh.wf : sh.wr).setMatrixAt(k2 * 2 + right, this.m);
      }
      if (seen && (c.x - ex.x) ** 2 + (c.z - ex.z) ** 2 < 52900) ao[a++].set(c.x, c.z, sy, cy); if (near) k2++; if (seen && !main) l++;
    }
    scenery.carN.value = a; const own = back || cars[this.hiIdx]?.out ? 0 : 1; hi.body.count = hi.sw.count = own; hi.wf.count = hi.wr.count = own * 2; lo.body.count = l; lo.wf.count = lo.wr.count = l * 2; decal.count = n; sh.body.count = k2; sh.wf.count = sh.wr.count = k2 * 2;
    for (const m of this.all) if (m.count) { m.instanceMatrix.needsUpdate = true; m.geometry.attributes.iAux.needsUpdate = true; } for (const m of [sh.body, sh.wf, sh.wr]) m.instanceMatrix.needsUpdate = true;
  }
  setGhost(p) { if (!p) { this.ghost.visible = false; return; } this.ghost.visible = true; this.ghost.material.uniforms.uG.value.compose(this.t.set(p.x, p.y, p.z), this.q.setFromEuler(this.e.set(0, p.yaw, 0)), this.one); this.ghost.material.uniforms.uA.value = p.a; }
}
