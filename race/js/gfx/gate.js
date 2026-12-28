// A gate of light across the road: where the clock is topped up, or where a practice run ends.
import * as THREE from '../../lib/three.module.min.js';
import { mat } from './light.js';
const H = 5.2, YELLOW = [1, .70, .02], GREEN = [.10, .95, .42];
export class Gate {
  constructor() {
    const col = { uC: { value: new THREE.Vector3() }, uA: { value: 1 } }, VS = 'out vec3 vP; out vec3 vL; void main(){ vP=(modelMatrix*vec4(position,1.)).xyz; vL=vec3(uv,position.x*length(modelMatrix[0].xyz)+position.y*length(modelMatrix[1].xyz)); gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.); }'; this.u = col;
    // unit frame: posts at x = -1 and 1, a beam on top. The width of the road is put in as scale, so posts are thin in x
    this.frame = new THREE.Group(); const box = new THREE.BoxGeometry(1, 1, 1), M = mat(VS, 'in vec3 vP; in vec3 vL; out vec4 o; uniform vec3 uC; void main(){ float q=vL.z/1.5,w=fwidth(q),st=smoothstep(.5-w,.5+w,abs(fract(q)-.5)*2.); st=mix(st,.5,smoothstep(.35,.9,w)); o=vec4(fog(mix(uC*mix(22.,11.,uNight),vec3(.12),st*.92),vP),1.); }', col);
    this.bars = [0, 1, 2].map(() => new THREE.Mesh(box, M)); for (const b of this.bars) { b.renderOrder = 6; b.layers.set(1); this.frame.add(b); }
    // the curtain of light between them, rising and fading towards the top
    this.veil = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat(VS, 'in vec3 vP; in vec3 vL; out vec4 o; uniform vec3 uC; uniform float uA; void main(){ float h=vL.y,w=abs(vL.x-.5)*2.; float st=fract(h*3.2-uTime*.55+w*.42); float s=smoothstep(.0,.10,st)*smoothstep(.42,.30,st); float a=pow(1.-h,.9)*(.12+.62*s)+exp(-h*22.)*.7; float d=length(uCam-vP); a*=uA*smoothstep(2.,16.,d); o=vec4(uC*mix(26.,12.,uNight),dense(clamp(a,0.,.86))); }', col, { transparent: true, depthWrite: false, side: THREE.DoubleSide })); this.veil.renderOrder = 47; this.veil.layers.set(1); this.frame.add(this.veil);
    this.frame.matrixAutoUpdate = false; this.frame.visible = false; this.m = new THREE.Matrix4(); this.a = {}; this.b = {}; this.at = -1;
  }
  hide() { this.frame.visible = false; this.at = -1; }
  // s: where on the lap; goal: green, the end of a run
  place(T, s, goal) {
    if (this.at === s && this.frame.visible) return; this.at = s; const i = Math.floor(T.wrapS(s)) % T.N, L = T.point(s, T.wl[i] + .9, this.a), R = T.point(s, -T.wr[i] - .9, this.b), w = Math.hypot(L.x - R.x, L.y - R.y, L.z - R.z) / 2, V = (x, y, z) => new THREE.Vector3(x, y, z);
    const X = V(L.x - R.x, L.y - R.y, L.z - R.z).normalize(), Z = V(T.tx[i], T.grade[i], T.tz[i]).normalize(), Y = Z.clone().cross(X).normalize(); Z.copy(X).cross(Y); this.frame.matrix.makeBasis(X, Y, Z).setPosition((L.x + R.x) / 2, (L.y + R.y) / 2, (L.z + R.z) / 2);
    const [l, r, t] = this.bars; l.position.set(w, H / 2 - .3, 0); r.position.set(-w, H / 2 - .3, 0); for (const b of [l, r]) b.scale.set(.46, H + .6, .46); t.position.set(0, H, 0); t.scale.set(w * 2 + .46, .80, .46); this.veil.position.set(0, H * .5, 0); this.veil.scale.set(w * 2, H, 1);
    this.u.uC.value.set(...(goal ? GREEN : YELLOW)); this.frame.visible = true; this.frame.updateMatrixWorld(true);
  }
}
