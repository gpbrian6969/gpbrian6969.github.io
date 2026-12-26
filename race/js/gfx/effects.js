// Tyre smoke, dust, sparks and fresh skid marks.
import * as THREE from '../../lib/three.module.min.js';
import { mat, U } from './light.js';
const PVS = /* glsl */`in vec4 iP; in vec4 iQ; in vec4 iC; uniform vec3 uCam; out vec2 vUv; out vec4 vC; out vec3 vP; flat out float vK; void main(){ vec3 f=normalize(iP.xyz-uCam); vec3 r=normalize(cross(f,vec3(0.,1.,0.))),u=cross(r,f); vec2 p=position.xy; float s=iP.w; vK=iQ.w; if(iQ.w>1.5){ vec3 d=vec3(iQ.x,iQ.y,iQ.z); float l=length(d); vec3 t=d/max(l,.001); vec3 sd=cross(t,f); sd/=max(length(sd),1e-4); vP=iP.xyz+t*p.y*l+sd*p.x*s; } else { float c=cos(iQ.x),z=sin(iQ.x); p=mat2(c,z,-z,c)*p; vP=iP.xyz+(r*p.x+u*p.y)*s; } vUv=position.xy; vC=iC; gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.); }`;
const PFS = /* glsl */`in vec2 vUv; in vec4 vC; in vec3 vP; flat in float vK; out vec4 o; uniform sampler2D uNoise; void main(){ float r=length(vUv)*2.; if(vK>1.5){ float a=smoothstep(1.,.0,abs(vUv.x)*2.)*smoothstep(1.,.2,abs(vUv.y)*2.); o=vec4(vC.rgb*a*vC.a,0.); return; } if(r>1.) discard; if(vK>.5){ float a=smoothstep(1.,.7,r)*vC.a; vec3 c=vC.rgb*(shLight(vec3(0.,1.,0.))+uSunCol/PI*.5*statAt(vP.xz).r); o=vec4(fog(c,vP)*a,a); return; } float n=texture(uNoise,vUv*.35+vC.rg*3.+vP.xz*.013).r; float a=smoothstep(1.,.15,r)*(.35+1.2*(n-.25)); a=clamp(a,0.,1.)*vC.a; vec3 V=normalize(uCam-vP); float ph=.55+.9*pow(max(dot(-V,uSunDir),0.),3.); vec3 c=vC.rgb*(shLight(vec3(0.,.8,0.))+uSunCol/PI*ph*statAt(vP.xz).r*(.75+.25*vUv.y)); o=vec4(fog(c,vP)*a,a); }`;
export class Effects {
  constructor(noise, max = 520) {
    this.max = max; this.head = 0; this.group = new THREE.Group(); this.p = Array.from({ length: max }, () => ({ life: 0 }));
    const g = this.g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-.5, -.5, 0, .5, -.5, 0, .5, .5, 0, -.5, .5, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    for (const k of ['iP', 'iQ', 'iC']) { const a = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(k, a); } g.instanceCount = 0;
    const m = mat(PVS, PFS, { uNoise: { value: noise } }, { transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor }); this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.renderOrder = 70; this.group.add(this.mesh);
    // skid ribbon: ring buffer of quads
    this.sMax = 1800; this.sHead = 0; const sg = this.sg = new THREE.BufferGeometry(); this.sp = new Float32Array(this.sMax * 12); this.sa = new Float32Array(this.sMax * 8); const ix = new Uint16Array(this.sMax * 6); for (let i = 0; i < this.sMax; i++) ix.set([i * 4, i * 4 + 2, i * 4 + 1, i * 4 + 1, i * 4 + 2, i * 4 + 3], i * 6);
    sg.setAttribute('position', new THREE.BufferAttribute(this.sp, 3).setUsage(THREE.DynamicDrawUsage)); sg.setAttribute('aA', new THREE.BufferAttribute(this.sa, 2).setUsage(THREE.DynamicDrawUsage)); sg.setIndex(new THREE.BufferAttribute(ix, 1));
    const sm = mat('in vec2 aA; out vec2 vA; out vec3 vP; void main(){ vP=position; vA=aA; gl_Position=projectionMatrix*viewMatrix*vec4(position,1.); }', 'in vec2 vA; in vec3 vP; out vec4 o; uniform sampler2D uNoise; void main(){ float e=smoothstep(0.,.25,vA.y)*smoothstep(1.,.75,vA.y); float n=texture(uNoise,vP.xz*.31).g; vec2 st=statAt(vP.xz); vec3 c=vec3(.011)*(shLight(vec3(0.,1.,0.))+uSunCol/PI*uSunDir.y*st.r); o=vec4(fog(c,vP),vA.x*e*(.6+.8*(n-.25))); }', { uNoise: { value: noise } }, { transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }); this.skid = new THREE.Mesh(sg, sm); this.skid.frustumCulled = false; this.skid.renderOrder = 41; this.group.add(this.skid); this.trail = new Map(); this.sNew = 0; this.sAll = false;
  }
  reset() { for (const q of this.p) q.life = 0; this.sp.fill(0); this.sa.fill(0); this.sHead = this.sNew = 0; this.sAll = true; this.trail.clear(); }
  spawn(o) { const q = this.p[this.head]; this.head = (this.head + 1) % this.max; Object.assign(q, { vx: 0, vy: 0, vz: 0, size: .4, grow: 1, life: 1, max: 1, a: .5, r: .5, g: .5, b: .5, kind: 0, grav: 0, drag: 1.5, rot: Math.random() * 6.3 }, o); q.max = q.life; }
  // one call per car and frame
  car(c, dt, near) {
    const v = c.speed, sy = Math.sin(c.yaw), cy = Math.cos(c.yaw);
    for (let i = 0; i < 4; i++) {
      const w = c.w[i], x = c.x + w.X * sy + w.Y * cy, z = c.z + w.X * cy - w.Y * sy, y = w.ground, slide = Math.hypot(w.kappa * v, w.alpha * v), key = c.idx * 4 + i; const hard = w.surf <= 2, mark = hard && w.Fz > 300 && w.slip > 1.12 && slide > 1.6 ? Math.min(.8, (w.slip - 1.05) * .75) : 0;
      this.mark(key, x, y + .012, z, cy, -sy, i < 2 ? .15 : .19, mark, v);
      if (!near) continue;
      if (hard && w.slip > 1.35 && slide > 3 && Math.random() < dt * 34 * Math.min(1.6, w.slip - .7)) this.spawn({ x, y: y + .12, z, vx: (Math.random() - .5) * 1.2 + (c.vx * sy) * .10, vy: .5 + Math.random() * .7, vz: (Math.random() - .5) * 1.2 + (c.vx * cy) * .10, size: .35, grow: 1.9, life: .7 + Math.random() * .7, a: Math.min(.42, .10 + (w.slip - 1.3) * .16), r: .62, g: .62, b: .64 });
      if (w.surf === 3 && v > 9 && Math.random() < dt * 20) { this.spawn({ x, y: y + .1, z, vx: c.vx * sy * .25, vy: .8 + Math.random(), vz: c.vx * cy * .25, size: .4, grow: 1.7, life: .8, a: .20, r: .30, g: .26, b: .17 }); this.spawn({ x, y: y + .1, z, vx: c.vx * sy * .45 + (Math.random() - .5) * 3, vy: 1.5 + Math.random() * 3, vz: c.vx * cy * .45 + (Math.random() - .5) * 3, size: .05, grow: 0, life: .7, a: .9, r: .10, g: .15, b: .04, kind: 1, grav: 9.8, drag: .6 }); }
      if (w.surf === 4 && v > 5) { if (Math.random() < dt * 36) this.spawn({ x, y: y + .12, z, vx: c.vx * sy * .3, vy: 1 + Math.random() * 1.5, vz: c.vx * cy * .3, size: .55, grow: 2.6, life: 1.1, a: .34, r: .52, g: .45, b: .34 }); for (let k = 0; k < 2; k++) if (Math.random() < dt * 60) this.spawn({ x, y: y + .06, z, vx: c.vx * sy * .55 + (Math.random() - .5) * 5, vy: 1.5 + Math.random() * 4.5, vz: c.vx * cy * .55 + (Math.random() - .5) * 5, size: .035 + Math.random() * .03, grow: 0, life: .9, a: 1, r: .42, g: .36, b: .27, kind: 1, grav: 9.8, drag: .3 }); }
      if (w.surf === 0 && v > 45 && Math.random() < dt * 1.2) this.spawn({ x, y: y + .05, z, vx: c.vx * sy * .5, vy: .3, vz: c.vx * cy * .5, size: .3, grow: 1.4, life: .5, a: .05, r: .5, g: .48, b: .45 });
    }
    if (near && c.scrape > .05 && Math.random() < dt * 90 * c.scrape) for (let k = 0; k < 2; k++) this.spark(c.x - sy * .9 + (Math.random() - .5) * cy * .7, c.hz + .03, c.z - cy * .9 - (Math.random() - .5) * sy * .7, c.vx * sy * .72, c.vx * cy * .72);
  }
  spark(x, y, z, vx, vz, n = 1) { for (let i = 0; i < n; i++) this.spawn({ x, y, z, vx: vx + (Math.random() - .5) * 5, vy: 1 + Math.random() * 3.2, vz: vz + (Math.random() - .5) * 5, size: .022, grow: 0, life: .22 + Math.random() * .4, a: 1, r: 90, g: 42, b: 10, kind: 2, grav: 9.8, drag: .8 }); }
  mark(key, x, y, z, rx, rz, hw, a, v) {
    let t = this.trail.get(key); if (a <= 0) { if (t) t.on = false; return; } const lx = x - rx * hw, lz = z - rz * hw, qx = x + rx * hw, qz = z + rz * hw; if (!t || !t.on) { this.trail.set(key, { on: true, x, z, lx, lz, qx, qz, y, a: 0 }); return; }
    if ((x - t.x) ** 2 + (z - t.z) ** 2 < .30 + v * .004) return; const i = this.sHead; this.sHead = (i + 1) % this.sMax; this.sp.set([t.lx, t.y, t.lz, t.qx, t.y, t.qz, lx, y, lz, qx, y, qz], i * 12); this.sa.set([t.a, 0, t.a, 1, a, 0, a, 1], i * 8); t.x = x; t.z = z; t.lx = lx; t.lz = lz; t.qx = qx; t.qz = qz; t.y = y; t.a = a; this.sNew++;
  }
  update(dt) {
    const g = this.g.attributes, P = g.iP.array, Q = g.iQ.array, C = g.iC.array; let n = 0;
    for (const q of this.p) { if (q.life <= 0) continue; q.life -= dt; const d = Math.exp(-q.drag * dt); q.vx *= d; q.vz *= d; q.vy = q.vy * d - q.grav * dt; q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt; q.size += q.grow * dt; const f = Math.max(0, q.life / q.max), al = q.a * (q.kind ? Math.min(1, f * 3) : f * Math.min(1, (1 - f) * 9 + .25)); const k = n++ * 4, line = q.kind === 2; P[k] = q.x; P[k + 1] = q.y; P[k + 2] = q.z; P[k + 3] = q.size; Q[k] = line ? q.vx * .022 : q.rot; Q[k + 1] = line ? q.vy * .022 : 0; Q[k + 2] = line ? q.vz * .022 : 0; Q[k + 3] = q.kind; C[k] = q.r; C[k + 1] = q.g; C[k + 2] = q.b; C[k + 3] = al; }
    this.g.instanceCount = n; if (n) for (const k of ['iP', 'iQ', 'iC']) { g[k].clearUpdateRanges(); g[k].addUpdateRange(0, n * 4); g[k].needsUpdate = true; } this.mesh.visible = n > 0;
    if (this.sNew || this.sAll) {
      const a = this.sg.attributes, m = Math.min(this.sNew, this.sMax), from = this.sHead - m; for (const [q, w] of [[a.position, 12], [a.aA, 8]]) { if (this.sAll) q.clearUpdateRanges(); else if (from >= 0) q.addUpdateRange(from * w, m * w); else { q.addUpdateRange((from + this.sMax) * w, -from * w); if (this.sHead) q.addUpdateRange(0, this.sHead * w); } q.needsUpdate = true; } this.sNew = 0; this.sAll = false;
    }
  }
}
