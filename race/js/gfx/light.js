// Shared lighting: one physically based sun + sky setup used by every material in the game.
// Radiance units come from the offline sky render; EXPOSURE maps them to the screen.
import * as THREE from '../../lib/three.module.min.js';

export const SUN_AZ = 250, SUN_EL = 27, SKY_MAX = 40, SKY_POW = 1.6;
const az = SUN_AZ * Math.PI / 180, el = SUN_EL * Math.PI / 180;
export const SUN_DIR = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
export const SUN_COL = new THREE.Vector3(90, 79, 61); // irradiance on a surface facing the sun

export const U = { // uniforms shared by reference
  uSunDir: { value: SUN_DIR }, uSunCol: { value: SUN_COL }, uSH: { value: Array.from({ length: 9 }, () => new THREE.Vector3()) },
  uEnv: { value: null }, uHorizon: { value: null }, uFog: { value: new THREE.Vector4(1 / 3400, .74, .80, 0) }, // haze density, haze brightness, sky brightness
  uShadow: { value: null }, uShadowM: { value: new THREE.Matrix4() }, uShadowOn: { value: 0 }, uShadowPx: { value: 1 / 2048 },
  uStat: { value: null }, uStatBox: { value: new THREE.Vector4(0, 0, 1, 1) }, uTime: { value: 0 },
  uCam: { value: new THREE.Vector3() },
};

export const HEAD = /* glsl */`
precision highp float; precision highp int; precision highp sampler2D; precision highp sampler2DShadow;
#define PI 3.14159265
uniform vec3 uSunDir, uSunCol, uCam; uniform vec3 uSH[9]; uniform sampler2D uEnv, uHorizon, uStat; uniform vec4 uStatBox, uFog; uniform float uTime, uShadowOn, uShadowPx;
uniform sampler2DShadow uShadow; uniform mat4 uShadowM;
`;
export const LIGHT = /* glsl */`
vec3 shLight(vec3 n){ // irradiance / pi
  return max(vec3(0.), uSH[0] + uSH[1]*n.y + uSH[2]*n.z + uSH[3]*n.x + uSH[4]*(n.x*n.y) + uSH[5]*(n.y*n.z) + uSH[6]*(3.*n.z*n.z-1.) + uSH[7]*(n.x*n.z) + uSH[8]*(n.x*n.x-n.y*n.y)); }
// prefiltered environment stored in three.js' cube-UV layout
float faceOf(vec3 d){ vec3 a=abs(d); return a.x>a.z ? (a.x>a.y ? (d.x>0.?0.:3.) : (d.y>0.?1.:4.)) : (a.z>a.y ? (d.z>0.?2.:5.) : (d.y>0.?1.:4.)); }
vec2 faceUV(vec3 d,float f){ vec2 u; if(f==0.)u=vec2(d.z,d.y)/abs(d.x); else if(f==1.)u=vec2(-d.x,-d.z)/abs(d.y); else if(f==2.)u=vec2(-d.x,d.y)/abs(d.z); else if(f==3.)u=vec2(-d.z,d.y)/abs(d.x); else if(f==4.)u=vec2(-d.x,d.z)/abs(d.y); else u=vec2(d.x,d.y)/abs(d.z); return .5*(u+1.); }
vec3 cubeMip(vec3 d,float m){ float f=faceOf(d), fi=max(4.-m,0.); m=max(m,4.); float s=exp2(m); vec2 uv=faceUV(d,f)*(s-2.)+1.; if(f>2.){uv.y+=s;f-=3.;} uv.x+=f*s; uv.x+=fi*3.*16.; uv.y+=4.*(exp2(CUBE_MAX)-s); uv.x*=CUBE_TW; uv.y*=CUBE_TH; return texture(uEnv,uv).rgb; }
vec3 envSpec(vec3 d,float r){ float m; if(r>=.8)m=(1.-r)*(-1.+2.)/.2-2.; else if(r>=.4)m=(.8-r)*3./.4-1.; else if(r>=.305)m=(.4-r)/.095+2.; else if(r>=.21)m=(.305-r)/.095+3.; else m=-2.*log2(1.16*max(r,.001)); m=clamp(m,-2.,CUBE_MAX); float a=fract(m),b=floor(m); vec3 c=cubeMip(d,b); return a<.01?c:mix(c,cubeMip(d,b+1.),a); }
float p5(float x){ x=clamp(x,0.,1.); float y=x*x; return y*y*x; } // Fresnel falloff; rounding may push x just below zero, where pow() has no answer
// last line of defence: a value that is not a number would be smeared across the picture by the glow pass
vec3 safe(vec3 c){ uvec3 e=floatBitsToUint(c)&0x7f800000u; return any(equal(e,uvec3(0x7f800000u)))?vec3(1.):clamp(c,0.,6000.); }
float ggx(float nh,float r){ float a=r*r,d=nh*nh*(a*a-1.)+1.; return a*a/(PI*d*d); }
float smith(float nl,float nv,float r){ float k=r*r*.5; return .25/((nl*(1.-k)+k)*(nv*(1.-k)+k)); }
vec2 envBRDF(float nv,float r){ vec4 c0=vec4(-1.,-.0275,-.572,.022),c1=vec4(1.,.0425,1.04,-.04),q=r*c0+c1; float a=min(q.x*q.x,exp2(-9.28*nv))*q.x+q.y; return vec2(-1.04,1.04)*a+q.zw; }
float dynShadow(vec3 p,vec3 n){ if(uShadowOn<.5) return 1.; vec4 q=uShadowM*vec4(p+n*.018,1.); vec3 c=q.xyz*.5+.5; vec2 e=abs(q.xy); float ed=max(e.x,e.y); if(ed>.985||c.z>1.) return 1.; vec2 t=vec2(1.2,-1.2)*uShadowPx; float z=c.z-.0012,s=2.*texture(uShadow,vec3(c.xy,z))+texture(uShadow,vec3(c.xy+t.xx,z))+texture(uShadow,vec3(c.xy+t.xy,z))+texture(uShadow,vec3(c.xy+t.yx,z))+texture(uShadow,vec3(c.xy+t.yy,z)); return mix(s/6.,1.,smoothstep(.86,.985,ed)); }
vec2 statAt(vec2 xz){ vec2 u=(xz-uStatBox.xy)*uStatBox.zw; if(any(lessThan(u,vec2(0.)))||any(greaterThan(u,vec2(1.)))) return vec2(1.); vec2 t=texture(uStat,u).rg; float d=1.-t.g; t.g+=.24*d*d*d; return t; } /* light also gets in from the sides: ground under a stand is dim, not black */
// How the picture is stored until it is finished: close to what the eye sees. Edges come out even against the bright sky, and ten bits a colour are enough.
vec3 stow(vec3 c){ c=max(c,0.)*.125; return sqrt(c/(1.+c)); }
// Things one can see through are laid over what is behind them in that form, which makes dark ones too strong and light ones too weak
float thin(float a){ return a*(.55+.45*a); }
float dense(float a){ a=1.-a; return 1.-a*a; }
vec3 horizon(vec3 v){ return texture(uHorizon,vec2(atan(v.x,abs(v.z)<1e-6?1e-6:-v.z)/(2.*PI),.5)).rgb; }
vec3 fog(vec3 c,vec3 wp){ vec3 d=wp-uCam; float l=length(d); vec3 v=d/max(l,.001); float f=1.-exp(-l*uFog.x*exp(-max(0.,wp.y-10.)*.004)); return mix(safe(c),horizon(v)*uFog.y,clamp(f,0.,1.)); }
`;

export function cubeDefines(env) {
  const h = env.image.height, max = Math.log2(h) - 2;
  return { CUBE_MAX: max.toFixed(1), CUBE_TH: (1 / h).toFixed(9), CUBE_TW: (1 / (3 * Math.max(Math.pow(2, max), 7 * 16))).toFixed(9) };
}

// ---- sky ---------------------------------------------------------------------------
const skyVS = /* glsl */`out vec3 vDir; void main(){ vDir=(modelMatrix*vec4(position,0.)).xyz; vec4 p=projectionMatrix*mat4(mat3(viewMatrix))*vec4(vDir,1.); gl_Position=p.xyww; }`;
const skyFS = /* glsl */`
in vec3 vDir; out vec4 o; uniform sampler2D uSky; uniform float uDisc, uGround;
void main(){ vec3 d=normalize(vDir); float e=asin(clamp(d.y,-1.,1.)); float v=1.-pow(max(e,0.)/(PI*.5),1./${SKY_POW.toFixed(1)}); vec3 c=texture(uSky,vec2(atan(d.x,-d.z)/(2.*PI),clamp(v,.0005,.9985))).rgb; c=c*c*${SKY_MAX.toFixed(1)}*mix(uFog.z,1.,uGround);
  float s=dot(d,uSunDir); c+=uDisc*(vec3(2600.,2200.,1500.)*smoothstep(.99995,.99998,s)+vec3(34.,27.,17.)*pow(max(s,0.),900.)+vec3(5.,4.2,3.)*pow(max(s,0.),60.));
  vec3 h=horizon(d); float lo=smoothstep(.028,-.004,d.y); c=mix(c,h*uFog.y,lo*.85);
  if(uGround>.5){ float g=smoothstep(.0,-.02,d.y); vec3 gr=mix(vec3(1.7,2.0,1.15),vec3(1.60,1.58,1.55),smoothstep(-.02,-.15,d.y)); c=mix(c,gr,g); float tr=smoothstep(.055,.035,d.y+.018*sin(atan(d.x,-d.z)*23.)+.010*sin(atan(d.x,-d.z)*61.))*(1.-g); c=mix(c,vec3(.75,1.05,.5),tr*.9); }
  o=vec4(c,1./3.); }`; // the alpha value tells the motion blur what a pixel belongs to: 0 a car, a third the sky, more than half everything else. It has only four steps.

// With edge smoothing a pixel is shaded even if its middle lies outside the triangle, and values are then carried on past the
// edge. On triangles seen almost edge-on, near the horizon, that runs off to infinity. 'centroid' keeps every value inside.
const inside = (src, dir) => src.replace(new RegExp('\\b' + dir + '\\s+(float|vec[234])\\b', 'g'), `centroid ${dir} $1`);
// opt.raw: the result is wanted as it is (reflections). opt.pre: the colour has been multiplied with its opacity.
export function mat(vs, fs, uniforms = {}, opt = {}) {
  const { defines, raw, pre, ...rest } = opt; vs = inside(vs, 'out'); fs = inside(fs, 'in');
  if (!raw) fs = fs.replace('void main()', 'void draw()') + (pre ? '\nvoid main(){ draw(); o.rgb=o.a>0.?stow(o.rgb/o.a)*dense(o.a):stow(o.rgb); if(o.a>0.) o.a=dense(o.a); }' : '\nvoid main(){ draw(); o.rgb=stow(o.rgb); }');
  return new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: 'precision highp float; precision highp int;\n' + vs, fragmentShader: HEAD + LIGHT + fs, uniforms: { ...U, ...uniforms }, defines: { ...ENVDEF, ...defines }, ...rest });
}
let ENVDEF = { CUBE_MAX: '8.0', CUBE_TH: '0.001', CUBE_TW: '0.001' };

// Unpacked pictures take about 160 MB. Once the graphics chip has its copy they are let go, and fetched again in the rare
// case that the chip loses them.
const kept = [];
export async function loadImage(url) {
  const b = await (await fetch(url)).blob(); let im;
  try { im = await createImageBitmap(b, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }); }
  catch { im = new Image(); im.src = URL.createObjectURL(b); await im.decode(); }
  im.from = url; return im;
}
export const dropImages = () => { for (const t of kept) t.image?.close?.(); };
export const forget = t => { const i = kept.indexOf(t); if (i >= 0) kept.splice(i, 1); t.image?.close?.(); t.dispose(); };
export async function fetchImages() { const got = new Map(); for (const t of kept) if (!got.has(t.from)) got.set(t.from, loadImage(t.from)); for (const t of kept) { t.image = await got.get(t.from); t.needsUpdate = true; } }
export function texture(img, o = {}) {
  const t = new THREE.Texture(img); t.flipY = false; t.colorSpace = THREE.NoColorSpace; t.wrapS = o.wrapS ?? o.wrap ?? THREE.RepeatWrapping; t.wrapT = o.wrapT ?? o.wrap ?? THREE.RepeatWrapping;
  t.generateMipmaps = o.mips ?? true; t.minFilter = o.mips === false ? THREE.LinearFilter : THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = o.aniso ?? 1; if (o.format) { t.format = o.format; if (o.internal) t.internalFormat = o.internal; } if (img.from) { t.from = img.from; kept.push(t); } t.needsUpdate = true; return t;
}

export function buildSky(renderer, img) {
  const tex = texture(img, { mips: false, wrapT: THREE.ClampToEdgeWrapping });
  // read a small copy for ambient light and the haze colour
  const W = 128, H = 48, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, W, H);
  const px = g.getImageData(0, 0, W, H).data, lin = i => (px[i] / 255) ** 2 * SKY_MAX;
  const sh = Array.from({ length: 9 }, () => [0, 0, 0]);
  const add = (d, L, w) => { const [x, y, z] = d, b = [.282095, .488603 * y, .488603 * z, .488603 * x, 1.092548 * x * y, 1.092548 * y * z, .315392 * (3 * z * z - 1), 1.092548 * x * z, .546274 * (x * x - y * y)]; for (let k = 0; k < 9; k++) for (let c = 0; c < 3; c++) sh[k][c] += L[c] * b[k] * w; };
  for (let j = 0; j < H; j++) {
    const v = 1 - (j + .5) / H, e = Math.PI / 2 * v ** SKY_POW, de = Math.PI / 2 * SKY_POW * v ** (SKY_POW - 1) / H, w = Math.cos(e) * de * 2 * Math.PI / W;
    for (let i = 0; i < W; i++) { const a = (i + .5) / W * 2 * Math.PI, k = (j * W + i) * 4; add([Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)], [lin(k), lin(k + 1), lin(k + 2)], w); }
  }
  for (let j = 0; j < 12; j++) for (let i = 0; i < 24; i++) { const e = -(j + .5) / 12 * Math.PI / 2, a = (i + .5) / 24 * 2 * Math.PI, w = Math.cos(e) * (Math.PI / 24) * (2 * Math.PI / 24); add([Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)], [1.58, 1.60, 1.42], w); }
  const A = [1, 2 / 3, 2 / 3, 2 / 3, .25, .25, .25, .25, .25], B = [.282095, .488603, .488603, .488603, 1.092548, 1.092548, .315392, 1.092548, .546274];
  for (let k = 0; k < 9; k++) U.uSH.value[k].set(...sh[k].map(v => v * A[k] * B[k]));
  // haze colour by compass direction: average of the lowest few degrees
  const N = 64, raw = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) { let r = [0, 0, 0], n = 0; for (let j = Math.floor(H * .76); j < H - 1; j++) for (let q = -3; q <= 3; q++) { const k = (j * W + ((i * 2 + q + W) % W)) * 4; r[0] += lin(k); r[1] += lin(k + 1); r[2] += lin(k + 2); n++; } raw.set(r.map(v => v / n), i * 3); }
  const hd = new Float32Array(N * 4); for (let i = 0; i < N; i++) { for (let c = 0; c < 3; c++) { let s = 0; for (let q = -4; q <= 4; q++) s += raw[((i + q + N) % N) * 3 + c]; hd[i * 4 + c] = s / 9; } hd[i * 4 + 3] = 1; }
  const half = new Uint16Array(hd.length); for (let i = 0; i < hd.length; i++) half[i] = THREE.DataUtils.toHalfFloat(hd[i]);
  const ht = new THREE.DataTexture(half, N, 1, THREE.RGBAFormat, THREE.HalfFloatType); ht.wrapS = THREE.RepeatWrapping; ht.magFilter = ht.minFilter = THREE.LinearFilter; ht.needsUpdate = true; U.uHorizon.value = ht;
  const one = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); one.needsUpdate = true; if (!U.uStat.value) U.uStat.value = one;
  const geo = new THREE.SphereGeometry(1, 48, 24);
  const mk = (disc, ground) => mat(skyVS, skyFS, { uSky: { value: tex }, uDisc: { value: disc }, uGround: { value: ground } }, { side: THREE.BackSide, depthWrite: false, depthTest: true, raw: !!ground });
  const env = new THREE.Scene(), em = new THREE.Mesh(geo, mk(0, 1)); em.frustumCulled = false; env.add(em);
  const reflections = () => { const pm = new THREE.PMREMGenerator(renderer), rt = pm.fromScene(env, 0, .1, 10); U.uEnv.value = rt.texture; ENVDEF = cubeDefines(rt.texture); pm.dispose(); }; reflections();
  const sky = new THREE.Mesh(geo, mk(1, 0)); sky.frustumCulled = false; sky.renderOrder = 50; sky.name = 'sky'; sky.userData.remake = reflections;
  return sky;
}
