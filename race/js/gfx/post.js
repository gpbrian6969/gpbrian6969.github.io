// The drawn scene -> glow, motion blur, tone mapping and grading -> fitted to the pixels of the screen.
import * as THREE from '../../lib/three.module.min.js';
const FS = body => ({ glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, vertexShader: 'out vec2 u; void main(){ u=position.xy*.5+.5; gl_Position=vec4(position.xy,0.,1.); }', fragmentShader: 'precision highp float; in vec2 u; out vec4 o;\n' + body });
const TONE = /* glsl */`
      vec3 tone(vec3 x){ // fitted filmic curve with a gentle shoulder, applied after a hue-preserving mix
        const mat3 A=mat3(.59719,.07600,.02840,.35458,.90834,.13383,.04823,.01566,.83777),B=mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602);
        vec3 v=A*x; v=(v*(v+.0245786)-.000090537)/(v*(.983729*v+.4329510)+.238081); return clamp(B*v,0.,1.); }
      vec3 agx(vec3 v){ const mat3 A=mat3(.842479062253094,.0423282422610123,.0423756549057051,.0784335999999992,.878468636469772,.0784336,.0792237451477643,.0791661274605434,.879142973793104),B=mat3(1.19687900512017,-.0528968517574562,-.0529716355144438,-.0980208811401368,1.15190312990417,-.0980434501171241,-.0990297440797205,-.0989611768448433,1.15107367264116); v=A*v; v=clamp((log2(max(v,1e-10))+12.47393)/(4.026069+12.47393),0.,1.); vec3 x2=v*v,x4=x2*x2; v=15.5*x4*x2-40.14*x4*v+31.96*x4-6.868*x2*v+.4298*x2+.1191*v-.00232; v=pow(max(v,0.),vec3(1.22)); float l=dot(v,vec3(.2126,.7152,.0722)); v=l+(v-l)*1.32; v=B*v; return pow(clamp(v,0.,1.),vec3(2.2)); }
      vec3 grade(vec3 x){ x=mix(tone(x*uExp*1.9),agx(x*uExp*2.25),uTone); float l=dot(x,vec3(.2126,.7152,.0722)); return pow(mix(vec3(l),x,uSat),vec3(1./2.2)); }
`;
// Ten bits a colour in the form that stow() in light.js makes, and four bytes a pixel: half of what half floats take, on the way out and back in.
export const STORE = { format: THREE.RGBAFormat, type: 'UNSIGNED_INT_2_10_10_10_REV', internalFormat: 'RGB10_A2' };
const OPEN = 'vec3 open(vec3 e){ e=min(e*e,.9985); return e/(1.-e)*8.; }\n';
// A smoothed picture needs a depth buffer only while it is drawn. The library gives one to the finished copy as well, and a phone would read and
// write that for every picture. It also reads the old copy back before painting it over; clearing it first spares that.
export function slim(r, t) {
  r.initRenderTarget(t); const q = r.properties.get(t), gl = r.getContext(); if (!q.__webglMultisampledFramebuffer || !q.__webglDepthbuffer) return t;
  r.state.bindFramebuffer(gl.FRAMEBUFFER, q.__webglFramebuffer); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, null); r.state.bindFramebuffer(gl.FRAMEBUFFER, null); gl.deleteRenderbuffer(q.__webglDepthbuffer); q.__webglDepthbuffer = undefined;
  if (!Object.hasOwn(gl, 'blitFramebuffer')) { const copy = gl.blitFramebuffer; gl.blitFramebuffer = function (...a) { gl.clear(gl.COLOR_BUFFER_BIT); copy.apply(gl, a); }; } return t;
}
export class Post {
  constructor(renderer) {
    this.r = renderer; this.q = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)), null); this.q.frustumCulled = false;
    this.sc = new THREE.Scene(); this.sc.add(this.q); this.cam = new THREE.Camera();
    this.opt = { bloom: true, blur: true, samples: 4 };
    this.uni = { uScene: { value: null }, uCamP: { value: new THREE.Vector3() }, uG: { value: new THREE.Vector4(0, 1, 0, 1) }, uW: { value: new THREE.Vector4(1, 0, 20, 20) }, uSharp: { value: .22 }, uBloom: { value: null }, uExp: { value: .072 }, uVig: { value: .32 }, uInv: { value: new THREE.Matrix4() }, uPrev: { value: new THREE.Matrix4() }, uBlur: { value: 0 }, uRes: { value: new THREE.Vector2() }, uTime: { value: 0 }, uFade: { value: 0 }, uBK: { value: .143 }, uTone: { value: .42 }, uSat: { value: 1.06 } };
    this.down = new THREE.ShaderMaterial({ ...FS(OPEN + 'uniform sampler2D t; uniform vec2 p; uniform float first; void main(){ vec3 a=texture(t,u+p*vec2(-1,-1)).rgb,b=texture(t,u+p*vec2(1,-1)).rgb,c=texture(t,u+p*vec2(-1,1)).rgb,d=texture(t,u+p).rgb,s; if(first>.5){ s=(open(a)+open(b)+open(c)+open(d))*.25; float l=max(s.r,max(s.g,s.b)); s*=smoothstep(14.,42.,l)*min(1.,90./max(l,1.)); } else s=(a+b+c+d)*.25; o=vec4(s,1.); }'), uniforms: { t: { value: null }, p: { value: new THREE.Vector2() }, first: { value: 0 } } });
    this.up = new THREE.ShaderMaterial({ ...FS('uniform sampler2D t; uniform vec2 p; uniform float k; void main(){ vec3 s=texture(t,u).rgb*4.; s+=(texture(t,u+vec2(p.x,0)).rgb+texture(t,u-vec2(p.x,0)).rgb+texture(t,u+vec2(0,p.y)).rgb+texture(t,u-vec2(0,p.y)).rgb)*2.; s+=texture(t,u+p).rgb+texture(t,u-p).rgb+texture(t,u+vec2(p.x,-p.y)).rgb+texture(t,u+vec2(-p.x,p.y)).rgb; o=vec4(s/16.*k,1.); }'), uniforms: { t: { value: null }, p: { value: new THREE.Vector2() }, k: { value: 1 } }, blending: THREE.AdditiveBlending, transparent: true });
    // without and with motion blur
    this.outs = [{}, { BLUR: 1 }].map(defines => new THREE.ShaderMaterial({ ...FS(OPEN + /* glsl */`
      uniform sampler2D uScene,uBloom; uniform vec3 uCamP; uniform vec4 uG,uW; uniform float uSharp; uniform float uExp,uVig,uBlur,uTime,uFade,uSat,uBK,uTone; uniform mat4 uInv,uPrev; uniform vec2 uRes;
      ${TONE}
      float h(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233))+uTime*7.)*43758.5453); }
      void main(){ vec4 c=texture(uScene,u); float moved=0.;
      #ifdef BLUR
        // How far a pixel has moved since the last frame depends on how far away it is. Reading that from the depth buffer means storing
        // and unpacking it for every picture, so the distance comes from what the place looks like: a road below, barriers on both sides, and behind them things that stand the
        // further away the higher they reach.
        if(uBlur>.01){ float amp=smoothstep(.05,.3,c.a); vec4 f=uInv*vec4(u*2.-1.,1.,1.); vec3 r=f.xyz/f.w-uCamP; float dn=dot(uG.xyz,r),sd=dot(uW.xy,r.xz),t=1.; if(c.a>.5){ if(dn<-1e-4) t=min(t,-uG.w/dn); float tw=(sd>0.?uW.z:uW.w)/max(abs(sd),1e-3); tw*=1.+.35*max(uG.w+dn*tw-3.5,0.); t=min(t,tw); } // the sky only turns
          vec4 q=uPrev*vec4(uCamP+r*t,1.); vec2 v=(u-(q.xy/q.w*.5+.5))*uBlur*amp; float l=length(v); v*=min(1.,.045/max(l,1e-5)); if(l>.0006){ moved=1.; vec3 s=open(c.rgb); float n=1.; float j=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))-.5; for(int i=1;i<7;i++){ vec4 t=texture(uScene,u-v*((float(i)+j)/6.-.5)); float k=mix(.02,1.,smoothstep(.05,.3,t.a)); s+=open(t.rgb)*k; n+=k; } c.rgb=s/n; } }
      #endif
        if(moved<.5){
          // edges are steepened, never beyond what is next to them, so nothing gets a halo
          if(uSharp>0.){ vec2 p=1./uRes; vec3 a=texture(uScene,u+vec2(p.x,0.)).rgb,b=texture(uScene,u-vec2(p.x,0.)).rgb,d=texture(uScene,u+vec2(0.,p.y)).rgb,e=texture(uScene,u-vec2(0.,p.y)).rgb; vec3 lo=min(min(min(a,b),min(d,e)),c.rgb),hi=max(max(max(a,b),max(d,e)),c.rgb); c.rgb=clamp(c.rgb+(c.rgb*4.-a-b-d-e)*uSharp,lo,hi); }
          c.rgb=open(c.rgb); }
        vec3 x=c.rgb+texture(uBloom,u).rgb*uBK; vec2 e=u-.5; e.x*=min(1.5,uRes.x/uRes.y)*.8; x*=1.-uVig*smoothstep(.12,.95,dot(e,e)*1.9); x=grade(x); x+=(h(gl_FragCoord.xy+.5)-.5)/170.; o=vec4(x*(1.-uFade),1.); }`), uniforms: this.uni, defines })); this.out = this.outs[1];
    // The finished picture is brought to the pixels of the screen. Around every new pixel the direction of the edge there is looked for;
    // values are then taken from along the edge rather than from across it, which keeps slanted lines smooth and crisp.
    this.fit = new THREE.ShaderMaterial({ ...FS(/* glsl */`
      uniform sampler2D t; uniform vec2 uFrom; uniform float uEdge;
      float lu(vec3 c){ return dot(c,vec3(.3,.6,.1)); }
      void main(){ vec2 p=u*uFrom-.5,b=floor(p),f=p-b; ivec2 i=ivec2(b),m=ivec2(uFrom)-1;
        #define G(X,Y) texelFetch(t,clamp(i+ivec2(X,Y),ivec2(0),m),0).rgb
        vec3 c01=G(0,-1),c02=G(1,-1),c10=G(-1,0),c11=G(0,0),c12=G(1,0),c13=G(2,0),c20=G(-1,1),c21=G(0,1),c22=G(1,1),c23=G(2,1),c31=G(0,2),c32=G(1,2);
        float l01=lu(c01),l02=lu(c02),l10=lu(c10),l11=lu(c11),l12=lu(c12),l13=lu(c13),l20=lu(c20),l21=lu(c21),l22=lu(c22),l23=lu(c23),l31=lu(c31),l32=lu(c32);
        // slope of the brightness at the four nearest points, weighted by how near they are
        vec4 w=vec4((1.-f.x)*(1.-f.y),f.x*(1.-f.y),(1.-f.x)*f.y,f.x*f.y); vec2 g=w.x*vec2(l12-l10,l21-l01)+w.y*vec2(l13-l11,l22-l02)+w.z*vec2(l22-l20,l31-l11)+w.w*vec2(l23-l21,l32-l12);
        float gl=length(g),hi=max(max(l11,l12),max(l21,l22)),lo=min(min(l11,l12),min(l21,l22)); vec2 n=gl>1e-4?g/gl:vec2(1.,0.); float e=clamp(gl/max(hi-lo+.02,.02)*.75,0.,1.)*smoothstep(.02,.10,gl)*uEdge;
        // the kernel is drawn out along the edge and pulled together across it
        vec2 sc=vec2(1.+.18*e,1.-.45*e); vec4 a=vec4(0.);
        #define T(X,Y,C) { vec2 d=vec2(X,Y)-f; d=vec2(dot(d,n),dot(d,vec2(-n.y,n.x)))*sc; float r=min(dot(d,d),4.),z=1.-.25*r; z*=z; float k=(1.-r)*z*z; a+=vec4(C*k,k); }
        T(0.,-1.,c01) T(1.,-1.,c02) T(-1.,0.,c10) T(0.,0.,c11) T(1.,0.,c12) T(2.,0.,c13) T(-1.,1.,c20) T(0.,1.,c21) T(1.,1.,c22) T(2.,1.,c23) T(0.,2.,c31) T(1.,2.,c32)
        vec3 mi=min(min(c11,c12),min(c21,c22)),ma=max(max(c11,c12),max(c21,c22)); o=vec4(clamp(a.rgb/a.a,mi,ma),1.); }`), uniforms: { t: { value: null }, uFrom: { value: new THREE.Vector2() }, uEdge: { value: 1 } } });
    // The mirror. Seen in glass, left stays left, so the view back is turned over; the housing shades its rim.
    this.glass = new THREE.ShaderMaterial({ ...FS(OPEN + 'uniform sampler2D t; uniform vec3 uBox; uniform float uExp,uSat,uTone;' + TONE + `
      void main(){ vec2 q=abs((u-.5)*uBox.xy)-uBox.xy*.5+uBox.z; float d=length(max(q,0.))+min(max(q.x,q.y),0.)-uBox.z; if(d>.8) discard; vec3 c=open(texture(t,vec2(1.-u.x,u.y)).rgb);
        o=vec4(grade(c*(.94-.5*smoothstep(-.09*uBox.y,0.,d))),1.-smoothstep(-.8,.8,d)); }`), uniforms: { t: { value: null }, uBox: { value: new THREE.Vector3() }, uExp: this.uni.uExp, uSat: this.uni.uSat, uTone: this.uni.uTone }, transparent: true });
    this.rts = []; this.setSize(64, 64, 64, 64);
  }
  configure(o) { Object.assign(this.opt, o); this.out = this.outs[this.opt.blur ? 1 : 0]; const w = this.w, h = this.h; this.w = 0; this.setSize(w, h, this.W, this.H); }
  // w, h: how large the scene is drawn. W, H: pixels of the page
  setSize(w, h, W, H) {
    w = Math.max(16, Math.round(w)); h = Math.max(16, Math.round(h)); if (w === this.w && h === this.h && W === this.W && H === this.H) return; const again = w !== this.w || h !== this.h; this.w = w; this.h = h; this.W = W; this.H = H; const lin = { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
    if (again) {
      this.rt?.dispose(); this.rts.forEach(r => r.dispose()); this.rts = [];
      this.rt = slim(this.r, new THREE.WebGLRenderTarget(w, h, { ...STORE, ...lin, samples: this.opt.samples, depthBuffer: true, resolveDepthBuffer: false }));
      // The glow is worked out on small pictures of the same size on every device, so that it looks the same everywhere
      let b = Math.min(h >> 2, 196), a = Math.round(b * w / h); for (let i = 0; i < 4 && a > 4 && b > 4; i++) { this.rts.push(new THREE.WebGLRenderTarget(a, b, { type: THREE.HalfFloatType, depthBuffer: false })); a >>= 1; b >>= 1; }
      this.uni.uRes.value.set(w, h);
    }
    // drawn smaller than the screen: finished at that size first, then fitted
    const step = w < W * .97; if (step && (again || !this.mid)) { this.mid?.dispose(); this.mid = new THREE.WebGLRenderTarget(w, h, { ...lin, depthBuffer: false }); } else if (!step && this.mid) { this.mid.dispose(); this.mid = null; }
  }
  // a picture that is painted over completely is cleared first: that spares a phone from reading the old one back
  pass(m, t, keep) { this.q.material = m; this.r.setRenderTarget(t); this.r.autoClear = !keep; this.r.render(this.sc, this.cam); }
  // every shader once, so that none has to be prepared when the size or the level changes in the middle of a race
  warm() { const t = new THREE.WebGLRenderTarget(8, 8, { depthBuffer: false }), ac = this.r.autoClear; this.uni.uScene.value = this.rt.texture; this.uni.uBloom.value = this.fit.uniforms.t.value = this.rts[0].texture; this.fit.uniforms.uFrom.value.set(this.rts[0].width, this.rts[0].height); for (const m of [...this.outs, this.fit]) { this.pass(m, t); this.pass(m, null); } t.dispose(); this.r.autoClear = ac; }
  finish() {
    const r = this.r, R = this.rts, ac = r.autoClear;
    if (this.opt.bloom && R.length) {
      let src = this.rt.texture, sw = this.w, sh = this.h;
      R.forEach((t, i) => { this.down.uniforms.t.value = src; const k = i ? .5 : Math.max(1, sh / t.height * .25); this.down.uniforms.p.value.set(k / sw, k / sh); this.down.uniforms.first.value = i ? 0 : 1; this.pass(this.down, t); src = t.texture; sw = t.width; sh = t.height; });
      for (let i = R.length - 1; i > 0; i--) { this.up.uniforms.t.value = R[i].texture; const q = i === R.length - 1 ? 1.4 : 1; this.up.uniforms.p.value.set(q / R[i].width, q / R[i].height); this.up.uniforms.k.value = .85; this.pass(this.up, R[i - 1], true); }
      this.uni.uBloom.value = R[0].texture;
    }
    this.uni.uScene.value = this.rt.texture; this.pass(this.out, this.mid || null);
    if (this.mid) { this.fit.uniforms.t.value = this.mid.texture; this.fit.uniforms.uFrom.value.set(this.w, this.h); this.pass(this.fit, null); } r.autoClear = ac;
  }
  // lays the mirror over the finished picture. b: its place in points from the top left, k: pixels per point, W and H: pixels of the page
  inset(tex, b, k, W, H) {
    const r = this.r, ac = r.autoClear, e = 1.5, w = Math.round((b.w + e * 2) * k), h = Math.round((b.h + e * 2) * k); this.glass.uniforms.t.value = tex; this.glass.uniforms.uBox.value.set(w, h, (7 + e) * k); // it reaches a little way under its housing
    r.setViewport(Math.round((b.x - e) * k), H - h - Math.round((b.y - e) * k), w, h); this.pass(this.glass, null, true); r.setViewport(0, 0, W, H); r.autoClear = ac;
  }
}
