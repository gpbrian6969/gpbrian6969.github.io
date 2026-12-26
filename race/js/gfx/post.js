// HDR frame -> bloom, optional motion blur, tone mapping and grading.
import * as THREE from '../../lib/three.module.min.js';
const FS = body => ({ glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, vertexShader: 'out vec2 u; void main(){ u=position.xy*.5+.5; gl_Position=vec4(position.xy,0.,1.); }', fragmentShader: 'precision highp float; in vec2 u; out vec4 o;\n' + body });
const TONE = /* glsl */`
      vec3 tone(vec3 x){ // fitted filmic curve with a gentle shoulder, applied after a hue-preserving mix
        const mat3 A=mat3(.59719,.07600,.02840,.35458,.90834,.13383,.04823,.01566,.83777),B=mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602);
        vec3 v=A*x; v=(v*(v+.0245786)-.000090537)/(v*(.983729*v+.4329510)+.238081); return clamp(B*v,0.,1.); }
      vec3 agx(vec3 v){ const mat3 A=mat3(.842479062253094,.0423282422610123,.0423756549057051,.0784335999999992,.878468636469772,.0784336,.0792237451477643,.0791661274605434,.879142973793104),B=mat3(1.19687900512017,-.0528968517574562,-.0529716355144438,-.0980208811401368,1.15190312990417,-.0980434501171241,-.0990297440797205,-.0989611768448433,1.15107367264116); v=A*v; v=clamp((log2(max(v,1e-10))+12.47393)/(4.026069+12.47393),0.,1.); vec3 x2=v*v,x4=x2*x2; v=15.5*x4*x2-40.14*x4*v+31.96*x4-6.868*x2*v+.4298*x2+.1191*v-.00232; v=pow(max(v,0.),vec3(1.22)); float l=dot(v,vec3(.2126,.7152,.0722)); v=l+(v-l)*1.32; v=B*v; return pow(clamp(v,0.,1.),vec3(2.2)); }
      vec3 grade(vec3 x){ x=mix(tone(x*uExp*1.9),agx(x*uExp*2.25),uTone); float l=dot(x,vec3(.2126,.7152,.0722)); return pow(mix(vec3(l),x,uSat),vec3(1./2.2)); }
`;
export class Post {
  constructor(renderer) {
    this.r = renderer; this.q = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)), null); this.q.frustumCulled = false;
    this.sc = new THREE.Scene(); this.sc.add(this.q); this.cam = new THREE.Camera();
    this.opt = { bloom: true, blur: true, samples: 4 };
    this.uni = { uScene: { value: null }, uCamP: { value: new THREE.Vector3() }, uG: { value: new THREE.Vector4(0, 1, 0, 1) }, uW: { value: new THREE.Vector4(1, 0, 20, 20) }, uSharp: { value: .22 }, uBloom: { value: null }, uExp: { value: .072 }, uVig: { value: .32 }, uInv: { value: new THREE.Matrix4() }, uPrev: { value: new THREE.Matrix4() }, uBlur: { value: 0 }, uRes: { value: new THREE.Vector2() }, uTime: { value: 0 }, uFade: { value: 0 }, uBK: { value: .143 }, uTone: { value: .42 }, uSat: { value: 1.06 } };
    this.down = new THREE.ShaderMaterial({ ...FS('uniform sampler2D t; uniform vec2 p; uniform float first; vec4 ok(vec4 c){ uvec4 e=floatBitsToUint(c)&0x7f800000u; return any(equal(e,uvec4(0x7f800000u)))?vec4(0.):c; } void main(){ vec4 a=ok(texture(t,u+p*vec2(-1,-1))),b=ok(texture(t,u+p*vec2(1,-1))),c=ok(texture(t,u+p*vec2(-1,1))),d=ok(texture(t,u+p)); vec3 s=(a.rgb+b.rgb+c.rgb+d.rgb)*.25; if(first>.5){ float l=max(s.r,max(s.g,s.b)); s*=smoothstep(14.,42.,l)*min(1.,90./max(l,1.)); } o=vec4(s,1.); }'), uniforms: { t: { value: null }, p: { value: new THREE.Vector2() }, first: { value: 0 } } });
    this.up = new THREE.ShaderMaterial({ ...FS('uniform sampler2D t; uniform vec2 p; uniform float k; void main(){ vec3 s=texture(t,u).rgb*4.; s+=(texture(t,u+vec2(p.x,0)).rgb+texture(t,u-vec2(p.x,0)).rgb+texture(t,u+vec2(0,p.y)).rgb+texture(t,u-vec2(0,p.y)).rgb)*2.; s+=texture(t,u+p).rgb+texture(t,u-p).rgb+texture(t,u+vec2(p.x,-p.y)).rgb+texture(t,u+vec2(-p.x,p.y)).rgb; o=vec4(s/16.*k,1.); }'), uniforms: { t: { value: null }, p: { value: new THREE.Vector2() }, k: { value: 1 } }, blending: THREE.AdditiveBlending, transparent: true });
    this.out = new THREE.ShaderMaterial({ ...FS(/* glsl */`
      uniform sampler2D uScene,uBloom; uniform vec3 uCamP; uniform vec4 uG,uW; uniform float uSharp; uniform float uExp,uVig,uBlur,uTime,uFade,uSat,uBK,uTone; uniform mat4 uInv,uPrev; uniform vec2 uRes;
      ${TONE}
      float h(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233))+uTime*7.)*43758.5453); }
      void main(){ vec4 c=texture(uScene,u); uvec4 bad=floatBitsToUint(c)&0x7f800000u; if(any(equal(bad,uvec4(0x7f800000u)))) c=texture(uScene,u+vec2(2.,2.)/uRes);
        float moved=0.;
      #ifdef BLUR
        // How far a pixel has moved since the last frame depends on how far away it is. Reading that from the depth buffer means storing
        // and unpacking it for every picture, so the distance comes from what the place looks like: a road below, barriers on both sides, and behind them things that stand the
        // further away the higher they reach.
        if(uBlur>.01){ float amp=smoothstep(.1,.4,c.a); vec4 f=uInv*vec4(u*2.-1.,1.,1.); vec3 r=f.xyz/f.w-uCamP; float dn=dot(uG.xyz,r),sd=dot(uW.xy,r.xz),t=1.; if(c.a>.75){ if(dn<-1e-4) t=min(t,-uG.w/dn); float tw=(sd>0.?uW.z:uW.w)/max(abs(sd),1e-3); tw*=1.+.35*max(uG.w+dn*tw-3.5,0.); t=min(t,tw); } // the sky only turns
          vec4 q=uPrev*vec4(uCamP+r*t,1.); vec2 v=(u-(q.xy/q.w*.5+.5))*uBlur*amp; float l=length(v); v*=min(1.,.045/max(l,1e-5)); if(l>.0006){ moved=1.; vec3 s=c.rgb; float n=1.; float j=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))-.5; for(int i=1;i<7;i++){ vec4 t=texture(uScene,u-v*((float(i)+j)/6.-.5)); float k=mix(.02,1.,smoothstep(.1,.4,t.a)); s+=t.rgb*k; n+=k; } c.rgb=s/n; } }
      #endif
        // edges are steepened, never beyond what is next to them, so nothing gets a halo
        if(moved<.5&&uSharp>0.){ vec2 p=1./uRes; vec3 a=texture(uScene,u+vec2(p.x,0.)).rgb,b=texture(uScene,u-vec2(p.x,0.)).rgb,d=texture(uScene,u+vec2(0.,p.y)).rgb,e=texture(uScene,u-vec2(0.,p.y)).rgb; vec3 lo=min(min(min(a,b),min(d,e)),c.rgb),hi=max(max(max(a,b),max(d,e)),c.rgb); c.rgb=clamp(c.rgb+(c.rgb*4.-a-b-d-e)*uSharp,lo,hi); }
        vec3 x=c.rgb+texture(uBloom,u).rgb*uBK; vec2 e=u-.5; e.x*=min(1.5,uRes.x/uRes.y)*.8; x*=1.-uVig*smoothstep(.12,.95,dot(e,e)*1.9); x=grade(x); x+=(h(gl_FragCoord.xy+.5)-.5)/170.; o=vec4(x*(1.-uFade),1.); }`), uniforms: this.uni });
    // The mirror. Seen in glass, left stays left, so the view back is turned over; the housing shades its rim.
    this.glass = new THREE.ShaderMaterial({ ...FS('uniform sampler2D t; uniform vec3 uBox; uniform float uExp,uSat,uTone;' + TONE + `
      void main(){ vec2 q=abs((u-.5)*uBox.xy)-uBox.xy*.5+uBox.z; float d=length(max(q,0.))+min(max(q.x,q.y),0.)-uBox.z; if(d>.8) discard; vec4 c=texture(t,vec2(1.-u.x,u.y)); uvec4 bad=floatBitsToUint(c)&0x7f800000u; if(any(equal(bad,uvec4(0x7f800000u)))) c=vec4(0.);
        o=vec4(grade(c.rgb*(.94-.5*smoothstep(-.09*uBox.y,0.,d))),1.-smoothstep(-.8,.8,d)); }`), uniforms: { t: { value: null }, uBox: { value: new THREE.Vector3() }, uExp: this.uni.uExp, uSat: this.uni.uSat, uTone: this.uni.uTone }, transparent: true });
    this.rts = []; this.setSize(64, 64);
  }
  configure(o) { Object.assign(this.opt, o); if (this.opt.blur) this.out.defines = { BLUR: 1 }; else this.out.defines = {}; this.out.needsUpdate = true; const w = this.w, h = this.h; this.w = 0; this.setSize(w, h); }
  setSize(w, h) {
    w = Math.max(16, Math.round(w)); h = Math.max(16, Math.round(h)); if (w === this.w && h === this.h) return; this.w = w; this.h = h;
    this.rt?.dispose(); this.rts.forEach(r => r.dispose()); this.rts = [];
    this.rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: this.opt.samples, depthBuffer: true, resolveDepthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    // the glow starts at a quarter of the size: seven small pictures instead of eleven, two of them large
    let a = w >> 2, b = h >> 2; for (let i = 0; i < 4 && a > 4 && b > 4; i++) { this.rts.push(new THREE.WebGLRenderTarget(a, b, { type: THREE.HalfFloatType, depthBuffer: false })); a >>= 1; b >>= 1; }
    this.uni.uRes.value.set(w, h);
  }
  // a picture that is painted over completely is cleared first: that spares a phone from reading the old one back
  pass(m, t, keep) { this.q.material = m; this.r.setRenderTarget(t); this.r.autoClear = !keep; this.r.render(this.sc, this.cam); }
  finish(target = null) {
    const r = this.r, R = this.rts, ac = r.autoClear;
    if (this.opt.bloom && R.length) {
      let src = this.rt.texture, sw = this.w, sh = this.h;
      R.forEach((t, i) => { this.down.uniforms.t.value = src; this.down.uniforms.p.value.set((i ? .5 : 1) / sw, (i ? .5 : 1) / sh); this.down.uniforms.first.value = i ? 0 : 1; this.pass(this.down, t); src = t.texture; sw = t.width; sh = t.height; });
      for (let i = R.length - 1; i > 0; i--) { this.up.uniforms.t.value = R[i].texture; const q = i === R.length - 1 ? 1.4 : 1; this.up.uniforms.p.value.set(q / R[i].width, q / R[i].height); this.up.uniforms.k.value = .85; this.pass(this.up, R[i - 1], true); }
      this.uni.uBloom.value = R[0].texture;
    }
    this.uni.uScene.value = this.rt.texture;
    this.pass(this.out, target); r.autoClear = ac;
  }
  // lays the mirror over the finished picture. b: its place in points from the top left, k: pixels per point, W and H: pixels of the page
  inset(tex, b, k, W, H) {
    const r = this.r, ac = r.autoClear, e = 1.5, w = Math.round((b.w + e * 2) * k), h = Math.round((b.h + e * 2) * k); this.glass.uniforms.t.value = tex; this.glass.uniforms.uBox.value.set(w, h, (7 + e) * k); // it reaches a little way under its housing
    r.setViewport(Math.round((b.x - e) * k), H - h - Math.round((b.y - e) * k), w, h); this.pass(this.glass, null, true); r.setViewport(0, 0, W, H); r.autoClear = ac;
  }
}
