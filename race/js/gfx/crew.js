// The people in the pits: three at every wheel, one at each jack, two who hold the car. They stand ready when a car is called in.
import * as THREE from '../../lib/three.module.min.js';
import { mat } from './light.js';
const V = (x, y, z) => new THREE.Vector3(x, y, z), UP = V(0, 1, 0);
// parts of a figure, x to its right, z ahead. what: 0 overalls, 1 black, 2 helmet, 3 visor, 4 metal
function figure(parts) {
  const P = [], N = [], K = [], I = []; const add = (g, what) => { const b = P.length / 3, p = g.attributes.position, n = g.attributes.normal; for (let i = 0; i < p.count; i++) { P.push(p.getX(i), p.getY(i), p.getZ(i)); N.push(n.getX(i), n.getY(i), n.getZ(i)); K.push(what); } for (const i of g.index.array) I.push(i + b); g.dispose(); };
  for (const [kind, what, ...a] of parts) {
    if (kind === 'l') { const [p, q, r, sx = 1, sz = 1] = a, A = V(...p), B = V(...q), d = B.clone().sub(A), g = new THREE.CapsuleGeometry(r, d.length(), 2, 7); g.scale(sx, 1, sz); g.applyMatrix4(new THREE.Matrix4().compose(A.clone().add(B).multiplyScalar(.5), new THREE.Quaternion().setFromUnitVectors(UP, d.normalize()), V(1, 1, 1))); add(g, what); }
    else if (kind === 'b') { const [c, r, sy = 1, sz = 1] = a, g = new THREE.SphereGeometry(r, 9, 6); g.scale(1, sy, sz); g.translate(...c); add(g, what); }
    else { const [c, h] = a, g = new THREE.BoxGeometry(...h); g.translate(...c); add(g, what); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P), 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(N), 3)); g.setAttribute('aK', new THREE.BufferAttribute(new Float32Array(K), 1)); g.setIndex(I); return g;
}
const head = (x, y, z) => [['b', 2, [x, y, z], .145, 1.06, 1.12], ['b', 3, [x, y + .005, z + .055], .118, .62, 1.02]];
const POSE = {
  gun: [['l', 0, [-.16, .10, -.30], [-.17, .44, -.02], .075], ['l', 0, [-.17, .46, .00], [-.10, .42, -.36], .088], ['l', 0, [.17, .10, .22], [.17, .47, .20], .075], ['l', 0, [.17, .48, .18], [.10, .42, -.34], .088], ['l', 1, [-.16, .05, -.40], [-.16, .05, -.24], .055], ['l', 1, [.17, .05, .16], [.17, .05, .34], .055], ['l', 0, [0, .46, -.34], [0, .88, -.02], .165, 1.05, .86], ['l', 0, [-.21, .90, .00], [-.24, .72, .26], .058], ['l', 0, [-.24, .72, .26], [-.05, .52, .46], .050], ['l', 0, [.21, .90, .00], [.24, .68, .22], .058], ['l', 0, [.24, .68, .22], [.06, .44, .42], .050], ['b', 1, [-.05, .51, .48], .055], ['b', 1, [.06, .43, .44], .055], ['l', 4, [0, .44, .36], [0, .40, .64], .052], ['l', 1, [0, .44, .40], [0, .26, .34], .032], ...head(0, 1.12, .12)],
  carry: [['l', 0, [-.17, .10, -.10], [-.19, .50, .06], .078], ['l', 0, [-.19, .50, .06], [-.10, .82, -.14], .092], ['l', 0, [.17, .10, .10], [.19, .50, .16], .078], ['l', 0, [.19, .50, .16], [.10, .82, -.14], .092], ['l', 1, [-.17, .05, -.14], [-.17, .05, .04], .055], ['l', 1, [.17, .05, .06], [.17, .05, .24], .055], ['l', 0, [0, .84, -.12], [0, 1.24, .12], .165, 1.05, .84], ['l', 0, [-.21, 1.26, .12], [-.32, 1.02, .28], .058], ['l', 0, [-.32, 1.02, .28], [-.30, .76, .42], .050], ['l', 0, [.21, 1.26, .12], [.32, 1.02, .28], .058], ['l', 0, [.32, 1.02, .28], [.30, .76, .42], .050], ['b', 1, [-.30, .74, .43], .058], ['b', 1, [.30, .74, .43], .058], ...head(0, 1.50, .24)],
  stand: [['l', 0, [-.12, .10, 0], [-.12, .48, .02], .076], ['l', 0, [-.12, .48, .02], [-.09, .88, 0], .092], ['l', 0, [.12, .10, 0], [.12, .48, .02], .076], ['l', 0, [.12, .48, .02], [.09, .88, 0], .092], ['l', 1, [-.12, .05, -.04], [-.12, .05, .12], .055], ['l', 1, [.12, .05, -.04], [.12, .05, .12], .055], ['l', 0, [0, .92, 0], [0, 1.36, .02], .165, 1.06, .78], ['l', 0, [-.22, 1.38, .02], [-.26, 1.12, .16], .057], ['l', 0, [-.26, 1.12, .16], [-.17, 1.02, .40], .049], ['l', 0, [.22, 1.38, .02], [.26, 1.12, .16], .057], ['l', 0, [.26, 1.12, .16], [.17, 1.02, .40], .049], ['b', 1, [-.17, 1.02, .42], .055], ['b', 1, [.17, 1.02, .42], .055], ...head(0, 1.66, .05)],
  jack: [['l', 0, [-.14, .10, -.20], [-.15, .47, -.02], .076], ['l', 0, [-.15, .47, -.02], [-.09, .74, -.26], .092], ['l', 0, [.14, .10, .12], [.15, .48, .12], .076], ['l', 0, [.15, .48, .12], [.09, .74, -.26], .092], ['l', 1, [-.14, .05, -.26], [-.14, .05, -.08], .055], ['l', 1, [.14, .05, .08], [.14, .05, .26], .055], ['l', 0, [0, .76, -.26], [0, 1.12, .04], .165, 1.05, .84], ['l', 0, [-.21, 1.14, .04], [-.20, .92, .28], .058], ['l', 0, [-.20, .92, .28], [-.08, .74, .50], .050], ['l', 0, [.21, 1.14, .04], [.20, .92, .28], .058], ['l', 0, [.20, .92, .28], [.08, .74, .50], .050], ['b', 1, [-.08, .73, .52], .055], ['b', 1, [.08, .73, .52], .055], ['l', 4, [-.10, .74, .52], [.10, .74, .52], .022], ['l', 4, [0, .74, .52], [0, .12, .92], .026], ['x', 4, [0, .09, 1.02], [.62, .07, .26]], ...head(0, 1.38, .16)],
};
// who stands where: pose, along the car, distance from its middle, turned by, steps back while the car is moving. side: +1 left, -1 right, 0 middle
const CREW = []; for (const [x, w] of [[1.92, 0], [-1.68, 2]]) for (const sd of [1, -1]) { const k = w + (sd < 0 ? 1 : 0); CREW.push(['gun', x, sd * 1.72, sd, .55, k, 0], ['carry', x + .92, sd * 1.80, sd, .75, k, 1], ['carry', x - .94, sd * 1.86, sd, .80, k, 2]); }
CREW.push(['jack', 4.35, 0, 'f', .9, -1, 0], ['jack', -3.75, 0, 'r', 1.3, -1, 0], ['stand', .15, 1.55, 1, .7, -1, 0], ['stand', .15, -1.55, -1, .7, -1, 0]);

export class Crew {
  // colours: overalls and helmet of every livery
  constructor(colours, boxes = 8) {
    this.group = new THREE.Group(); this.col = colours.map(([a, b]) => [new THREE.Color(a), new THREE.Color(b)]); this.paint = (i, [a, b]) => { this.col[i] = [new THREE.Color(a), new THREE.Color(b)]; };
    const m = mat(`in float aK; in vec4 iA,iB; in vec3 iC; out vec3 vP,vN,vC; out float vK; void main(){ float c=cos(iB.x),s=sin(iB.x); vec3 p=position; p.y*=iB.y; vec3 q=vec3(p.x*c+p.z*s,p.y,-p.x*s+p.z*c); vN=vec3(normal.x*c+normal.z*s,normal.y,-normal.x*s+normal.z*c); vP=q+iA.xyz; vK=aK; vC=aK<.5?iC:aK<1.5?vec3(.018):aK<2.5?vec3(iB.z,iB.w,iA.w):aK<3.5?vec3(.012):vec3(.24); gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.); }`,
      `in vec3 vP,vN,vC; in float vK; out vec4 o; void main(){ vec3 N=normalize(vN),V=normalize(uCam-vP); vec2 st=statAt(vP); float sun=st.r*mix(.55,1.,smoothstep(.2,1.2,vP.y-uCam.y+1.2)); float NL=max(dot(N,uSunDir),0.); vec3 c=vC*(shLight(N)*mix(st.g,1.,.25*(1.-uNight))+uSunCol/PI*NL*sun); float r=vK>1.5?.22:.75; float f=.04+.96*p5(1.-max(dot(N,V),0.)); c+=envSpec(reflect(-V,N),r)*f*(vK>1.5?.8:.25)*st.g; o=vec4(fog(c,vP),1.); }`, {});
    this.m = {}; const many = {}; for (const c of CREW) many[c[0]] = (many[c[0]] || 0) + 1; for (const k in many) { const g = figure(POSE[k]), q = new THREE.InstancedBufferGeometry(); q.setIndex(g.index); for (const a of ['position', 'normal', 'aK']) q.setAttribute(a, g.attributes[a]); const n = many[k] * boxes; for (const [a, z] of [['iA', 4], ['iB', 4], ['iC', 3]]) q.setAttribute(a, new THREE.InstancedBufferAttribute(new Float32Array(n * z), z).setUsage(THREE.DynamicDrawUsage)); q.instanceCount = 0; const mesh = new THREE.Mesh(q, m); mesh.frustumCulled = false; mesh.renderOrder = 5; this.group.add(mesh); this.m[k] = mesh; }
    this.group.visible = false; this.o = {};
  }
  // cars that have been called in or are in their box; cam: only boxes that are near are drawn
  update(sim, cam, t) {
    const T = sim.pits; let any = 0; const n = {}; for (const k in this.m) n[k] = 0; if (sim.live && T.on) for (const c of sim.cars) {
      const at = T.box(c), p = c.pit, here = p && p.ph !== 'in' ? 1 : 0; let wait = c.box != null && !c.finished && (p || c.lead || T.ahead(c) < 1500); if (p && p.ph === 'out' && p.t > 0 && p.d < at + 40) wait = true; if (!wait && !(p && p.ph === 'stop')) continue;
      const o = T.at(at, this.o), off = T.P.over * T.side, cx = o.x + o.tz * off, cz = o.z - o.tx * off; if ((cx - cam.x) ** 2 + (cz - cam.z) ** 2 > 200 * 200) continue; any = 1; const [body, hat] = this.col[c.meta.livery % this.col.length], work = p?.ph === 'stop' ? Math.min(1, p.t * 5) * Math.min(1, Math.max(0, (p.T - p.t) * 6)) : 0, yaw = Math.atan2(o.tx, o.tz);
      CREW.forEach(([pose, x, y, sd, back, k, role], i) => {
        const mesh = this.m[pose], j = n[pose]++, A = mesh.geometry.attributes, near = here ? work : 0; let u = x, v = y, h = 1, turn; const w = k >= 0 ? c.w[k] : null, pull = w?.pull || 0;
        if (sd === 'f') { u = x + back * (1 - near); turn = yaw + Math.PI; if (p && p.ph === 'out') v = 1.9; } else if (sd === 'r') { u = x; v = p && (p.ph === 'stop') ? 0 : -1.9 * -1; if (p?.ph === 'stop') { const e = Math.min(1, p.t / .25); v = 1.9 * (1 - e); } turn = yaw; }
        else { v = y + sd * back * (1 - near); turn = yaw - sd * Math.PI / 2; if (role === 1 && near) { u = x - .92 * Math.min(1, pull * 1.6) * (p.t < p.T * .5 ? 1 : 0); v += sd * (.10 + .55 * pull); } if (role === 2 && near) { u = x + .94 * Math.min(1, pull * 1.6) * (p.t >= p.T * .5 ? 1 : 0); v += sd * (.10 + .55 * pull); } }
        h = 1 - .015 * Math.sin(t * 2.1 + i * 1.7 + c.idx); A.iA.setXYZW(j, cx + o.tx * u + o.tz * v, o.y, cz + o.tz * u - o.tx * v, hat.b); A.iB.setXYZW(j, turn + .05 * Math.sin(t * 1.3 + i * 2.3), h, hat.r, hat.g); A.iC.setXYZ(j, body.r, body.g, body.b);
      });
    }
    this.group.visible = !!any; for (const k in this.m) { const g = this.m[k].geometry; g.instanceCount = n[k]; if (n[k]) for (const a of ['iA', 'iB', 'iC']) { const q = g.attributes[a]; q.clearUpdateRanges(); q.addUpdateRange(0, n[k] * q.itemSize); q.needsUpdate = true; } }
  }
}
