// Weather that can be seen: clouds over the sun, rain in the air, water on the road and thrown up by the wheels.
import * as THREE from '../../lib/three.module.min.js';
import { mat, U, veil } from './light.js';
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export class Air {
  constructor(max = 900) {
    this.max = max; this.cloud = this.rain = this.wet = 0; this.last = new THREE.Vector3(); this.vel = { value: new THREE.Vector3() }; const g = this.g = new THREE.InstancedBufferGeometry(), S = new Float32Array(max * 3); let q = 77; for (let i = 0; i < S.length; i++) S[i] = (q = (q * 16807) % 2147483647) / 2147483647;
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-.5, 0, 0, .5, 0, 0, .5, 1, 0, -.5, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.setAttribute('iS', new THREE.InstancedBufferAttribute(S, 3)); g.instanceCount = 0;
    const m = mat(`in vec3 iS; uniform vec3 uCam,uVel; uniform float uTime; out float vA; out vec2 vU; void main(){ vec3 B=vec3(30.,14.,30.),wind=vec3(1.3,-9.6,.7),c=uCam+vec3(uVel.x,0.,uVel.z)*.10; vec3 p=iS*B+wind*(uTime*(.88+.24*iS.y)); p=mod(p-c+B*.5,B)-B*.5+c; vec3 rel=wind-uVel; float s=length(rel); vec3 dir=rel/s; float len=clamp(s*.0125,.13,.95); vec3 e=p-uCam; float l=length(e); vec3 side=cross(dir,e/max(l,.01)); side/=max(length(side),.05); vec3 q=p+dir*(position.y-.5)*len+side*position.x*(.0060+l*.00125); vA=smoothstep(.7,2.2,l)*smoothstep(15.,9.,l)*mix(.62,1.,iS.x); vU=position.xy; gl_Position=projectionMatrix*viewMatrix*vec4(q,1.); }`,
      `in float vA; in vec2 vU; out vec4 o; void main(){ float a=vA*smoothstep(0.,.5,vU.y)*smoothstep(1.,.6,vU.y)*(1.-abs(vU.x)*1.2)*.46; vec3 c=uNight>.5?vec3(4.2,4.3,4.5):vec3(.98,1.,1.04)*uAir.w*.62; o=vec4(c,dense(a)); }`, { uVel: this.vel }, { transparent: true, depthWrite: false, side: THREE.DoubleSide });
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.renderOrder = 80; this.mesh.visible = false; this.mesh.layers.set(1);
  }
  // sky: what the simulation says. Without one it is a fine day. at once: no slow change
  update(dt, cam, sky, t, wet, haze, now, share = 1) {
    const c = sky ? sky.cloud(t) : 0, r = sky ? sky.rain(t) : 0, k = now ? 1 : 1 - Math.exp(-dt * 1.2); this.cloud += (c - this.cloud) * k; this.rain += (r - this.rain) * k; this.wet += (wet - this.wet) * (now ? 1 : 1 - Math.exp(-dt * 2)); if (this.wet < .002) this.wet = 0; if (this.rain < .004) this.rain = 0;
    veil(this.cloud, this.rain, this.wet, haze); const p = cam.position; if (dt > 0) { const v = this.vel.value; v.copy(p).sub(this.last).divideScalar(dt); if (v.length() > 130) v.set(0, 0, 0); } this.last.copy(p); const n = Math.round(this.max * clamp(this.rain * 1.15, 0, 1) * share); this.g.instanceCount = n; this.mesh.visible = n > 0;
  }
}
