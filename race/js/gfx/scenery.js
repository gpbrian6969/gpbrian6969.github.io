// Circuit surroundings: road, kerbs, ground, barriers, stands, trees. Geometry and baked light
// come from the world files; the road itself is built here from the centreline.
import * as THREE from '../../lib/three.module.min.js';
import { mat, U, texture, loadImage, forget, mood } from './light.js';
import { Pieces, join, unpack } from './pieces.js';
import { Pits } from '../pit.js';

const FSQ = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));

// height map -> tangent-space normal (rg), height (b), done once on the GPU
function normalFromHeight(renderer, img, strength, gray = true) {
  const src = texture(img, { mips: false }), w = img.width, h = img.height;
  const rt = new THREE.WebGLRenderTarget(w, h, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, depthBuffer: false, anisotropy: 4 });
  const m = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, depthTest: false, uniforms: { t: { value: src }, k: { value: strength } }, vertexShader: 'void main(){gl_Position=vec4(position.xy,0.,1.);}', fragmentShader: `precision highp float; uniform sampler2D t; uniform float k; out vec4 o; float H(ivec2 p,ivec2 s){ p=(p+s)%s; vec3 c=texelFetch(t,p,0).rgb; return ${gray ? 'c.r' : 'dot(c,vec3(.4,.5,.1))'}; } void main(){ ivec2 s=textureSize(t,0),p=ivec2(gl_FragCoord.xy); float a=H(p+ivec2(1,0),s)-H(p-ivec2(1,0),s),b=H(p+ivec2(0,1),s)-H(p-ivec2(0,1),s); vec3 n=normalize(vec3(-a*k,-b*k,1.)); o=vec4(n.xy*.5+.5,H(p,s),1.); }` });
  const sc = new THREE.Scene(), q = new THREE.Mesh(FSQ, m); q.frustumCulled = false; sc.add(q); const draw = () => { renderer.setRenderTarget(rt); renderer.render(sc, new THREE.Camera()); renderer.setRenderTarget(null); m.dispose(); src.dispose(); }; draw(); rt.texture.userData = { draw };
  return rt.texture;
}

const COMMON = /* glsl */`
vec3 dec(vec4 t){ return t.rgb*t.rgb; }
vec3 surf(vec3 alb,vec3 N,vec3 V,float rough,float ao,float sun,vec3 F0){ float NL=max(dot(N,uSunDir),0.),NV=max(dot(N,V),.03); vec3 H=normalize(V+uSunDir); float NH=max(dot(N,H),0.),VH=max(dot(V,H),0.);
  vec3 c=alb*(shLight(N)*ao+uSunCol/PI*NL*sun); vec3 F=F0+(1.-F0)*p5(1.-VH); c+=uSunCol*NL*sun*ggx(NH,rough)*smith(max(NL,.001),NV,rough)*F; vec2 b=envBRDF(NV,rough); c+=envSpec(reflect(-V,N),rough)*(F0*b.x+b.y)*ao; return c; }
`;

// water on hard ground: f how much of the surface is covered, p standing water. Darkens, smooths, and lets rings run over it while it rains
const WET = /* glsl */`
void soak(inout vec3 a,inout vec3 N,inout float rough,vec3 up,vec2 w,float f,float p,float dist){ a*=mix(1.,.46,f)*(1.-.30*p); rough=mix(rough,.36,f); rough=mix(rough,.09,p); N=normalize(mix(N,up,clamp(f*.70+p*.30,0.,1.)));
  if(uAir.y>.02&&dist<34.){ vec2 q=w*2.6,id=floor(q); vec3 h=fract(sin(vec3(dot(id,vec2(127.1,311.7)),dot(id,vec2(269.5,183.3)),dot(id,vec2(419.2,371.9))))*43758.5453); float t=fract(uTime*(1.1+h.z*.6)+h.x),r=t*.46; vec2 e=fract(q)-.5-(h.xy-.5)*.35; float l=length(e); N=normalize(N+vec3(e.x,0.,e.y)/max(l,.02)*sin((l-r)*48.)*smoothstep(.10,.0,abs(l-r))*(1.-t)*.42*min(1.,uAir.y*1.4)*max(f,p)*smoothstep(34.,12.,dist)); } }
vec3 lampStreaks(vec3 p,vec3 N,vec3 V,float f){ vec3 r=reflect(-V,N); r.y=max(r.y,.125); return lampsIn(p,normalize(r))*(.03+.97*p5(1.-max(dot(N,V),0.)))*f*.55; }
`;
const ROAD_VS = /* glsl */`in vec4 aT; in vec3 aX; out vec3 vP,vN; out vec4 vT; out vec3 vX; void main(){ vP=position; vN=normal; vT=aT; vX=aX; gl_Position=projectionMatrix*viewMatrix*vec4(position,1.); }`;
const ROAD_FS = COMMON + WET + /* glsl */`
in vec3 vP,vN; in vec4 vT; in vec3 vX; out vec4 o; // vT: s, n, half widths left/right. vX: offset from racing line, braking, corner load
uniform sampler2D uAsp,uAspN,uNoise; uniform float uLen,uStart; uniform vec3 uTone; uniform vec2 uDry;
void main(){ vec2 w=vP.xz; vec3 V=normalize(uCam-vP); float dist=length(uCam-vP); vec3 N=normalize(vN);
  vec2 uv=w/2.4; vec3 a1=texture(uAsp,uv).rgb; vec3 a2=texture(uAsp,mat2(.8,.6,-.6,.8)*w/7.7).rgb; vec3 a=pow(a1,vec3(2.2))/2.6; float lum=dot(pow(a2,vec3(2.2)),vec3(.333))/2.6/.0855; a*=mix(1.,lum,.55);
  vec3 nt=texture(uAspN,uv).rgb; vec2 nn=(nt.rg*2.-1.)*smoothstep(26.,3.,dist); N=normalize(N+vec3(nn.x,0.,nn.y)*.85);
  vec3 m1=texture(uNoise,w/83.).rgb,m2=texture(uNoise,w/17.).rgb; vec3 st=texture(uNoise,vec2(vT.y*.21,vT.x*.0021)).rgb; float st2=texture(uNoise,vec2(vT.y*.61+.3,vT.x*.0065)).b;
  float s=vT.x,n=vT.y; float patch_=floor(s/173.)+floor((s+57.)/311.)*7.; float tone=fract(sin(patch_*12.9898)*43758.545); a*=(.93+.13*tone)*uTone; a*=1.+(m1.r-.5)*.55+(m2.g-.5)*.22;
  // rubber laid down along the driven line, darker where cars brake and corner
  float d=vX.x; float g=exp(-pow(abs(d)/(1.55+.5*vX.z),2.2)); float g2=exp(-pow(abs(abs(d)-.78)/.34,2.)); float wear=clamp(.40+.42*vX.y+.30*vX.z,0.,.92); float streak=.72+.9*(st.b-.5)+.6*(st2-.5); float rub=clamp((g*.80+g2*.45*vX.y)*wear*streak*1.25,0.,.86); 
  a*=1.-rub*.62; a=mix(a,a*vec3(1.05,1.0,.93)*1.10,(1.-g)*.55*smoothstep(1.5,4.5,abs(d)));
  float rough=mix(.90,.56,rub)-.05*(nt.b-.5);
  // longitudinal paving joint and patch seams
  float j=smoothstep(.026,.010,abs(n-.15-.05*sin(s*.02)))*.22*smoothstep(.35,.6,m1.g); float sm=smoothstep(.05,.02,abs(fract(s/173.)*173.-.0))+smoothstep(.05,.02,abs(fract((s+57.)/311.)*311.)); a*=1.-clamp(j+sm*.4,0.,.5)*smoothstep(90.,20.,dist);
  // edge lines
  float el=vT.z-n,er=n+vT.w; float e=min(el,er); float fw=max(fwidth(e)*.8,.006); float ln=smoothstep(.05-fw,.05+fw,e)*smoothstep(.205+fw,.205-fw,e); float worn=smoothstep(.20,.52,m2.g*.55+nt.b*.35+.12); ln*=mix(.72,1.,worn);
  // finish line and start line
  float ds=min(abs(s),uLen-s); float fl=smoothstep(.46,.44,ds)*step(.12,e); vec2 ck=floor(vec2(s/.45+100.,n/.45+50.)); float chk=mod(ck.x+ck.y,2.); vec3 pc=vec3(.62,.615,.59); a=mix(a,mix(vec3(.02),pc,chk),fl*.93); float sl=smoothstep(.17,.15,abs(s-uStart))*step(.12,e); ln=max(ln,sl);
  a=mix(a,pc*(.80+.25*m2.r),ln*.93); rough=mix(rough,.62,max(ln,fl));
  float film=0.,pud=0.; if(uAir.z>.004){ float dry=exp(-d*d/5.5)*smoothstep(.95,.30,uAir.z)*(1.-uAir.y*.8); film=clamp(uAir.z*1.75-.06-dry*.42+(m1.g-.5)*.8*(1.-uAir.z)+(m2.r-.5)*.3*(1.-uAir.z*.6),0.,1.); film*=1.-.86*smoothstep(uDry.x-4.,uDry.x+26.,s)*smoothstep(uDry.y+4.,uDry.y-26.,s); pud=smoothstep(.61,.80,m1.b*.50+m2.g*.34+uAir.z*.26-.04-dry*.12)*smoothstep(.40,.95,uAir.z)*step(.5,film); soak(a,N,rough,normalize(vN),w,film,pud,dist); } // the driven line dries first
  vec2 stt=statAt(vP); float sun=stt.r*dynShadow(vP,normalize(vN)); float ao=stt.g*uAO(w); if(film>0.) ao*=mix(1.,uAO(w)*mix(.55,1.,stt.g),film);
  vec3 c=surf(a,N,V,clamp(rough,film>0.?.08:.3,1.),ao,sun,vec3(.035)); if(film>0.&&uNight>.5) c+=lampStreaks(vP,N,V,max(film*.55,pud)*ao);
  o=vec4(fog(c,vP),1.); }`;

const GR_VS = /* glsl */`in vec2 aK; out float vK; out float vE; out vec3 vP,vN; void main(){ vP=position; vN=normal; vK=floor(aK.x*255.+.5); vE=aK.y*255./4.; gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.); }`;
const GR_FS = COMMON + WET + /* glsl */`
in float vK; in float vE; in vec3 vP,vN; out vec4 o; uniform sampler2D uAsp,uAspN,uGrass,uGrassN,uGrav,uGravN,uNoise; uniform float uFar,uWood,uSand; uniform vec3 uTint,uPaintC,uSandC,uWater; uniform vec4 uRock,uPaint2;
float h21(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
void main(){ vec2 w=vP.xz; vec3 V=normalize(uCam-vP); float dist=length(uCam-vP); vec3 N=normalize(vN); vec3 a; float rough=.95; vec3 F0=vec3(.02); float aoT=1.; vec3 m1=texture(uNoise,w/131.).rgb,m2=texture(uNoise,w/23.).rgb,m3=texture(uNoise,w/6.1).rgb;
  if(vK>5.5&&vK<6.5){ // open water: small waves in the texture, the sky in it, the sun on it
    vec3 n1=texture(uNoise,w/11.+uTime*vec2(.017,.011)).rgb,n2=texture(uNoise,mat2(.31,.95,-.95,.31)*w/5.3+uTime*vec2(-.024,.030)).rgb,n3=texture(uNoise,w/63.-uTime*vec2(.004,.005)).rgb; vec2 g=(n1.rg-.5)*(.10+.20*n3.g)+(n2.gb-.5)*.17*smoothstep(110.,12.,dist)+(n3.rb-.5)*.12; g*=mix(1.,.30,smoothstep(80.,900.,dist)); N=normalize(vec3(g.x,1.,g.y)); float nv=max(dot(N,V),.03),sun=statAt(vP).r; vec3 r=reflect(-V,N); r.y=abs(r.y)+.01; float f=.02+.98*p5(1.-nv);
    vec3 body=uWater*(.75+.5*n3.g)*(shLight(vec3(0.,1.,0.))+uSunCol/PI*max(uSunDir.y,0.)*.8*sun); vec3 H=normalize(V+uSunDir); vec3 c=body*(1.-f)+envSpec(normalize(r),.12)*f*.92+uSunCol*sun*ggx(max(dot(N,H),0.),.20)*.030*(1.-uAir.x); o=vec4(fog(c,vP),1.); return; }
  float st=uRock.w*(vK>2.5?smoothstep(.975,.92,N.y):smoothstep(.84,.70,N.y+(m2.g-.5)*.10)); vec3 rk3=vec3(0.); // steep ground is bare rock where a circuit has any
  if(st>.004&&vK<3.5){ vec3 n0=normalize(vN),n=abs(n0); vec2 q=n.x>n.z?vec2(w.y,vP.y):vec2(w.x,vP.y); vec3 r1=texture(uNoise,q/vec2(47.,23.)).rgb,r2=texture(uNoise,q/vec2(13.,8.)).rgb,r3=texture(uNoise,q.yx/vec2(61.,29.)).rgb; vec2 gq=q/vec2(9.,5.4); float g4=pow(dot(texture(uGrav,gq).rgb,vec3(.333)),2.2),g5=pow(dot(texture(uGrav,q.yx/vec2(23.,31.)).rgb,vec3(.333)),2.2); float ly=smoothstep(.25,.75,.5+.5*sin(vP.y*.92+r1.r*11.+r3.g*6.)); float cr=smoothstep(.055,.0,abs(r1.g-.5))*.7+smoothstep(.05,.0,abs(r2.r-.5))*.35*smoothstep(400.,60.,dist);
    float br=(.30+1.9*mix(g4,.21,smoothstep(60.,420.,dist))+1.5*g5)*(.62+.62*r1.b+.22*ly); rk3=uRock.rgb*br*(1.-min(cr,.8)*.62); rk3=mix(rk3,rk3*vec3(1.12,.92,.74),smoothstep(.45,.7,r3.b)); rk3=mix(rk3,vec3(.050,.070,.024)*uTint*(.6+.9*r2.b),smoothstep(.55,.64,r3.r*.55+r1.r*.45)*.9);
    vec3 nt=texture(uGravN,gq).rgb,tx=normalize(vec3(n0.z,1e-4,-n0.x)),ty=cross(n0,tx); N=normalize(N+(tx*((nt.r*2.-1.)*1.1*smoothstep(160.,20.,dist)+(r1.r-.5)*2.2+(r2.g-.5)*1.1)+ty*((nt.g*2.-1.)*1.1*smoothstep(160.,20.,dist)+(r1.b-.5)*1.8+(r2.b-.5)*.9))*st); }
  if(vK<.5){
    vec3 g1=texture(uGrass,w/1.9).rgb; g1=pow(g1,vec3(2.2))*.5; vec3 g2=texture(uGrass,mat2(.6,.8,-.8,.6)*w/11.).rgb; g2=pow(g2,vec3(2.2))*.5; a=mix(g1,g2,smoothstep(6.,70.,dist)*.65); vec3 gm=vec3(.119,.157,.046); a=mix(a,gm,smoothstep(50.,300.,dist)*.6);
    // mown stripes run parallel to the circuit, plus broad natural variation
    float mow=smoothstep(-.25,.25,sin(vE*PI/3.6)); float mk=smoothstep(60.,34.,vE); a*=1.+(mow-.5)*.20*mk; a*=1.+(m1.r-.5)*.75+(m2.g-.5)*.45; vec3 dry=vec3(.205,.180,.075); a=mix(a,dry*(.7+.6*m3.g),clamp((m1.g-.52)*1.9+(m2.r-.5)*1.1,0.,.55)); float lum=dot(a,vec3(.3,.6,.1)); a=mix(vec3(lum)*vec3(1.02,1.05,.72),a,.80)*uTint;
    // tired, dusty strip beside the asphalt
    float dirt=smoothstep(1.3,.0,vE+(m3.r-.5)*1.6)*.75; a=mix(a,vec3(.15,.125,.085)*(.7+.6*m3.g),dirt);
    vec3 nt=texture(uGrassN,w/1.9).rgb; N=normalize(N+vec3(nt.r*2.-1.,0.,nt.g*2.-1.)*.55*smoothstep(30.,4.,dist)); aoT=mix(1.,.62+.6*nt.b,smoothstep(40.,5.,dist)); rough=.86;
    if(uFar>.5){ float e=vE*16.; vec2 q=mat2(.94,.34,-.34,.94)*w; vec2 cs=vec2(310.,230.); vec2 id=floor(q/cs); vec2 f=fract(q/cs); float r=h21(id); vec3 cr=r<.34?vec3(.115,.165,.05):r<.55?vec3(.24,.21,.085):r<.72?vec3(.16,.19,.055):r<.84?vec3(.30,.255,.12):vec3(.10,.145,.045); cr=mix(cr,vec3(.105,.155,.05),step(.01,uWood)); float fd=smoothstep(110.,250.,e); a=mix(a,cr*uTint*(.86+.3*m1.r)*(1.+.10*sin(q.x*.9)*smoothstep(500.,100.,dist)*step(uWood,.01)),fd); vec2 ed=min(f,1.-f)*cs; float hd=smoothstep(5.,2.,min(ed.x,ed.y)); a=mix(a,vec3(.035,.05,.02),hd*fd*step(uWood,.5));
      // wooded hills: crowns seen from far away are a dark, mottled green
      vec3 n4=texture(uNoise,w/970.).rgb; float wd=smoothstep(.02,-.02,(n4.r*.65+n4.g*.35)-uWood*1.05+.02)*smoothstep(90.,170.,e)*step(.01,uWood); vec3 cw=mix(vec3(.020,.033,.012),vec3(.040,.062,.020),texture(uNoise,w/19.).b*.7+m2.r*.5); a=mix(a,cw,wd*.94); }
    if(uSand>0.){ vec3 s1=texture(uGrav,w/3.1).rgb,s2=texture(uGrav,mat2(.6,.8,-.8,.6)*w/13.).rgb; float gr=dot(s1,vec3(.333))*.6+dot(s2,vec3(.333))*.4; float th=1.02-uSand*1.08; float mk=smoothstep(th,th+.16,m1.r*.45+m2.g*.35+m3.b*.2+(1.-normalize(vN).y)*2.2*step(uSand,.99)); vec3 sc=uSandC*(.60+.80*gr)*(.84+.32*m1.g); float rp=sin(dot(w,vec2(.83,.55))*1.7+m2.r*6.+m3.r*2.)*smoothstep(90.,12.,dist); sc*=1.+rp*.05; a=mix(a,sc,mk); aoT=mix(aoT,1.,mk); N=normalize(mix(N,normalize(vN),mk*.7)); }
    a=mix(a,rk3,st);
    a*=mix(1.,.70,uAir.z);
    vec2 stt=statAt(vP); float sun=stt.r*dynShadow(vP,normalize(vN)); float ao=stt.g*aoT*uAO(w);
    // grass glows a little when it is lit from behind
    float tr=pow(max(dot(-V,uSunDir),0.),3.)*.5; vec3 c=a*(shLight(N)*ao+uSunCol/PI*(max(dot(N,uSunDir),0.)*.92+tr*.35+.06)*sun); c+=envSpec(reflect(-V,N),.9)*envBRDF(max(dot(N,V),.1),.9).y*.35*ao; o=vec4(fog(c,vP),1.); return; }
  if(vK<1.5){ a=pow(texture(uGrav,w/2.).rgb,vec3(2.2)); vec3 a2=pow(texture(uGrav,mat2(.6,.8,-.8,.6)*w/6.7).rgb,vec3(2.2)); a=mix(a,a2,.35+.3*smoothstep(10.,60.,dist)); a*=1.+(m2.g-.5)*.35+(m1.r-.5)*.3; a*=vec3(.98,.95,.90); float rk=sin((w.x*.8+w.y*.6)*2.2+m2.r*3.)*smoothstep(70.,15.,dist); a*=1.+rk*.05; vec3 nt=texture(uGravN,w/2.).rgb; N=normalize(N+vec3(nt.r*2.-1.,0.,nt.g*2.-1.)*1.1*smoothstep(40.,4.,dist)); aoT=mix(1.,.55+.7*nt.b,smoothstep(45.,5.,dist)); }
  else { vec3 a1=pow(texture(uAsp,w/2.4).rgb,vec3(2.2))/2.6; float l2=dot(pow(texture(uAsp,mat2(.8,.6,-.6,.8)*w/7.7).rgb,vec3(2.2)),vec3(.333))/2.6/.0855; a=a1*mix(1.,l2,.6)*vec3(1.52,1.57,1.62); a*=1.+(m1.r-.5)*.5+(m2.g-.5)*.3; vec3 nt=texture(uAspN,w/2.4).rgb; N=normalize(N+vec3(nt.r*2.-1.,0.,nt.g*2.-1.)*.8*smoothstep(26.,3.,dist)); rough=.90; F0=vec3(.035);
    if(vK>2.5&&vK<3.5){ a=mix(a*1.5,vec3(.25,.24,.22),.6); vec2 q=mat2(.75,-.66,.66,.75)*w; vec2 sl=abs(fract(q/6.)-.5)*6.; a*=1.-.35*smoothstep(2.94,2.98,max(sl.x,sl.y))*smoothstep(160.,30.,dist); a=mix(a,vec3(.10,.13,.045),smoothstep(.55,.72,m2.r*.6+m3.g*.4)*.6); a=mix(a,rk3,st); }
    else if(vK>6.5){ float q=fract((vE-2.)/8.4),fw=max(fwidth(vE)/8.4,.004); vec3 bn=mix(uPaintC*1.25,uPaint2.rgb,smoothstep(.5-fw,.5+fw,q)*smoothstep(1.+fw,1.-fw,q)); float wl=max(smoothstep(.030+fw,.030-fw,min(q,1.-q)),smoothstep(.030+fw,.030-fw,abs(q-.5))); bn=mix(bn,vec3(.62,.61,.58),wl); a=mix(a,bn*(.78+.45*m3.g),.90*smoothstep(.10,.34,m3.r*.6+m2.g*.5)); rough=.78; }
    else if(vK>3.5){ a=mix(a,uPaintC*(.8+.45*m3.g),.78*smoothstep(.22,.50,m3.r*.6+m2.g*.5)); rough=.75; } }
  float film=0.; if(uAir.z>.004){ if(vK<1.5) a*=mix(1.,.62,uAir.z); else { film=clamp(uAir.z*1.7-.02+(m1.g-.5)*.6*(1.-uAir.z),0.,1.); soak(a,N,rough,normalize(vN),w,film,smoothstep(.60,.78,m1.b*.5+m2.g*.34+uAir.z*.26-.03)*smoothstep(.35,.9,uAir.z),dist); } }
  vec2 stt=statAt(vP); float sun=stt.r*dynShadow(vP,normalize(vN)); vec3 c=surf(a,N,V,rough,stt.g*aoT*uAO(w),sun,F0); if(film>0.&&uNight>.5) c+=lampStreaks(vP,N,V,film*.6*stt.g); o=vec4(fog(c,vP),1.); }`;

const KERB_VS = /* glsl */`in vec3 aT; out vec3 vP,vN,vT; void main(){ vP=position; vN=normal; vT=aT; gl_Position=projectionMatrix*viewMatrix*vec4(position,1.); }`;
const KERB_FS = COMMON + WET + /* glsl */`
in vec3 vP,vN,vT; out vec4 o; uniform sampler2D uAspN,uNoise;
void main(){ vec3 V=normalize(uCam-vP); float dist=length(uCam-vP); vec3 N=normalize(vN); vec2 w=vP.xz; float s=vT.x,u=vT.y,W=vT.z; vec3 m=texture(uNoise,w/5.).rgb,m2=texture(uNoise,w/31.).rgb; vec3 nt=texture(uAspN,w/2.4).rgb; float fs=fwidth(s)+1e-4; float ph=fract(s/2.5); float k=clamp(.5+(.25-abs(ph-.5))*2.5/fs,0.,1.); vec3 red=vec3(.46,.035,.028),wh=vec3(.66,.65,.62); vec3 a=mix(wh,red,k); if(u>1.02) a=vec3(.10,.098,.094);
  float rib=cos(s*7.854)*smoothstep(28.,6.,dist)*step(.05,u)*step(u,1.); vec3 T=normalize(cross(vec3(0.,1.,0.),N)+vec3(1e-5)); vec3 fwd=normalize(cross(N,dFdx(vP)*dFdy(u)-dFdy(vP)*dFdx(u))); if(dot(fwd,fwd)>.5) N=normalize(N+fwd*rib*.32); a*=1.-.16*(1.-rib*rib)*smoothstep(28.,6.,dist);
  // tyre marks and wear on the paint
  float wear=smoothstep(.42,.78,m.g*.5+m2.r*.5+.10*nt.b); a=mix(a,vec3(.05),wear*.55); float tyre=smoothstep(.65,.05,u)*.42*(.6+m.b*.8); a*=1.-clamp(tyre,0.,.6);
  float rk=.62; if(uAir.z>.004) soak(a,N,rk,normalize(vN),w,clamp(uAir.z*1.6,0.,1.)*.8,0.,dist);
  vec2 stt=statAt(vP); float sun=stt.r*dynShadow(vP,normalize(vN)); vec3 c=surf(a,N,V,rk,stt.g*uAO(w),sun,vec3(.04)); o=vec4(fog(c,vP),1.); }`;

const PROP_VS = /* glsl */`in vec2 aL; in vec3 color; out vec3 vP,vN,vC; out vec2 vUv,vL; void main(){ vP=position; vN=normal; vC=color*2.; vUv=uv; vL=aL; gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.); }`;
const PROP_FS = COMMON + /* glsl */`
in vec3 vP,vN,vC; in vec2 vUv,vL; out vec4 o; uniform sampler2D uAtlas; uniform vec4 uScr,uCity;
// rooms with the light on: a pattern of windows in the size of real ones, evened out where they get smaller than a pixel
vec3 rooms(vec3 p,vec3 n,vec2 sz,float share,float seed,float rib){ vec2 tg=normalize(vec2(n.z,-n.x)+1e-5); vec2 q=vec2(dot(p.xz,tg),p.y)/sz; vec2 f=fract(q),id=floor(q); if(rib>.5) id.x=floor(id.x*.34+fract(id.y*.37)); /* rib: bands of glass where a room has several panes */ float r=fract(sin(dot(id+seed*17.,vec2(12.9898,78.233)))*43758.5453),r2=fract(r*57.31),flr=fract(sin(id.y*7.13+seed*31.7)*4375.85); float on=step(r,share+.45*step(.90,flr)); vec2 w=fwidth(q); float e=rib>.5?.035:.15; float win=smoothstep(e-w.x*.5,e+w.x*.5,f.x)*smoothstep(1.-e+w.x*.5,1.-e-w.x*.5,f.x)*smoothstep(.24-w.y*.5,.24+w.y*.5,f.y)*smoothstep(.84+w.y*.5,.84-w.y*.5,f.y); float far=smoothstep(.45,1.3,max(w.x,w.y)); vec3 c=mix(vec3(1.,.70,.40),vec3(.82,.92,1.),step(.60,r2))*(.30+.95*fract(r*131.7))*(.62+.55*f.y); /* brighter towards the ceiling, a blind here and there */ c*=mix(1.,smoothstep(.42,.40,f.y)*.8+.2,step(.72,fract(r*771.3))*step(f.y,2.)); return mix(win*mix(vec3(.030,.042,.060),c,on),vec3(.86,.78,.66)*share*.40,far); }
void main(){ vec3 V=normalize(uCam-vP); vec3 N=normalize(vN); if(!gl_FrontFacing) N=-N; vec3 t=pow(texture(uAtlas,vUv).rgb,vec3(2.2)); vec3 a=t*vC*.86; bool scr=all(greaterThan(vUv,uScr.xy))&&all(lessThan(vUv,uScr.zw)); float gls=smoothstep(.02,.0,abs(t.b-t.r*1.45-.028))*step(t.r,.17)*step(t.r+.004,t.b); // window glass in the atlas is the only blue-grey dark tone
  float rough=mix(.72,.12,gls); vec3 F0=mix(vec3(.04),vec3(.09),gls); float oc=mix(mix(.22,.62,clamp(-N.y,0.,1.)),1.,vL.x); /* faces turned to the ground are lit by it, here mostly asphalt and concrete rather than grass */ a*=mix(vec3(1.),vec3(1.06,.95,1.32),clamp(-N.y,0.,1.)*(1.-uNight)); vec3 c=surf(a*(1.-.5*gls),N,V,rough,oc,uNight>.5?0.:vL.y,F0); if(gls>.0) c+=envSpec(reflect(-V,N),.12)*.10*gls*oc; if(scr) c=t*22.;
  if(uNight<.5&&min(vC.r,min(vC.g,vC.b))>1.97) c=vec3(1.,.97,.90)*46.;
  if(uNight>.5&&!scr){ c+=a*(1.-.6*gls)*uSunCol/PI*vL.y; /* the light of the lamps is baked in with its direction */ bool city=all(greaterThan(vUv,uCity.xy))&&all(lessThan(vUv,uCity.zw)); if(city&&abs(N.y)<.5){ float k=fract(vC.g*91.7+vC.b*37.1); c+=a*vec3(1.,.82,.62)*(.30+1.5*exp(-max(vP.y,0.)/11.)); c*=1.+.35*step(.88,fract(vP.y/mix(3.3,4.1,fract(k*3.1)))); c+=rooms(vP,N,vec2(mix(1.7,3.6,fract(k*7.3)),mix(3.3,4.1,fract(k*3.1))),.14+.28*fract(vC.r*37.7+vC.b*11.3),floor(vC.g*400.),step(.5,k))*2.7; } else if(!city) c+=rooms(vP,N,vec2(2.6,3.4),.62,3.,0.)*3.2*step(t.r,.17)*smoothstep(.004,.016,t.b-t.r); if(min(vC.r,min(vC.g,vC.b))>1.97) c=vec3(1.,.97,.90)*120.; } o=vec4(fog(c,vP),1.); }`;

const CUT_VS = /* glsl */`in vec2 aL; in vec3 color; out vec3 vP,vN,vC; out vec2 vUv,vL; void main(){ vP=position; vUv=uv*vec2(4.,1.); vN=normal; vC=color*2.; vL=aL; float cr=step(uv.y,.391); float top=step(.55,aL.x)*cr; float ph=floor(vP.x*.9)*1.7+floor(vP.z*.9)*2.3; vP.y+=top*cr*.028*max(0.,sin(uTime*5.+ph))*step(.45,fract(ph*.37)); gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.); }`;
const CUT_FS = COMMON + /* glsl */`
in vec3 vP,vN,vC; in vec2 vUv,vL; out vec4 o; uniform sampler2D uCut,uMask;
void main(){ float al=texture(uMask,vec2(vUv.x,vUv.y*.75)).g; float l=length(fwidth(vUv)*vec2(2048.,1536.)); float th=.5-.18*smoothstep(1.,6.,l); al=clamp((al-th)/max(fwidth(al),.08)+.5,0.,1.); if(al<.04) discard; vec3 V=normalize(uCam-vP); vec3 t=pow(texture(uCut,vUv).rgb,vec3(2.2)); float lm=dot(t,vec3(.3,.6,.1)); bool crowd=vUv.y<.391; if(crowd) t=mix(vec3(lm),t,.80); vec3 a=t*vC*(crowd?.62:.8); vec3 N=normalize(vN); if(!crowd&&vUv.y<.73&&dot(N,V)<0.) N=-N; float NL=max(dot(N,uSunDir),0.); if(crowd) NL=mix(NL,.62,.45); vec3 c=a*(shLight(N)*(uNight>.5?vL.x:mix(.36,1.,vL.x))+uSunCol/PI*(uNight>.5?vL.y:NL*vL.y*mix(1.,vL.x,.5))); /* people under a roof are lit from the open side */ o=vec4(fog(c,vP),al); }`;

const FENCE_VS = /* glsl */`out vec3 vP,vN; out vec2 vUv; void main(){ vP=position; vN=normal; vUv=uv; gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.); }`;
const FENCE_FS = COMMON + /* glsl */`
in vec3 vP,vN; in vec2 vUv; out vec4 o; void main(){ vec2 q=vUv*vec2(2.,2.); vec2 f=fwidth(q)+1e-5; vec2 g=q/vec2(.10,.10); vec2 gf=f/.10; vec2 l=abs(fract(g-.5)-.5); vec2 ln=clamp((.045+gf*.5-l)/max(gf,vec2(.001)),0.,1.); vec2 cov=mix(ln,vec2(.075),smoothstep(.5,1.6,gf)); float a=max(cov.x,cov.y); a=max(a,1.-(1.-cov.x)*(1.-cov.y)); float cb=abs(fract(vUv.y*2./.62-.5)-.5)*.62; float cw=clamp((.011+f.y*.5-cb)/max(f.y,.001),0.,1.); cw=mix(cw,.035,smoothstep(.3,1.,f.y/.3)); a=max(a*.75,cw); vec3 V=normalize(uCam-vP); float gr=1.+.8*(1.-abs(dot(normalize(vN),V))); a=min(a*gr,.9); vec2 s2=statAt(vP-uSunDir/uSunDir.y*2.); float st=s2.r; vec3 c=vec3(.23,.24,.245)*(shLight(vec3(0.,.6,0.))*(uNight>.5?s2.g:1.)+uSunCol/PI*.45*st); o=vec4(fog(c,vP),a*.68); }`;

const TREE_VS = /* glsl */`in vec4 iA; in vec4 iB; // position + height, type, flip, tint, aspect; the same for all four corners
out vec2 vUv; out vec3 vP; out vec3 vW; out float vT,vSt; void main(){ vec3 b=iA.xyz; vec2 d=b.xz-uCam.xz; float L=length(d); d/=max(L,.01); vec2 r=vec2(-d.y,d.x); float h=iA.w,w=h*iB.w; int q=gl_VertexID&3; vec2 p=vec2(q==1||q==2?.5:-.5,q>1?1.:0.); float sway=sin(uTime*1.3+b.x*.21+b.z*.17)*.010*h*p.y*p.y; vP=vec3(b.x+r.x*(p.x*w+sway),b.y-.12*h*step(iB.x,7.5)*.55-.15+p.y*h,b.z+r.y*(p.x*w+sway)); float u=p.x+.5; if(iB.y>.5) u=1.-u; float t=iB.x; vUv=(vec2(mod(t,4.),floor(t/4.))+vec2(u*.978+.011,(1.-p.y)*.978+.011))*.25; vec2 s=normalize(uSunDir.xz); float fr=-dot(s,d),ri=dot(s,r); if(iB.y>.5) ri=-ri; vW=vec3(max(fr,0.)*max(fr,0.),ri*abs(ri),max(-fr,0.)*max(-fr,0.)); vT=iB.z; vSt=0.; gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.); }`;
const TREE_FS = COMMON + /* glsl */`
in vec2 vUv; in vec3 vP,vW; in float vT; out vec4 o; uniform sampler2D uTree,uTreeL,uMask;
void main(){ float al=texture(uMask,vUv).r; vec2 f=fwidth(vUv)*2048.; float l=max(f.x,f.y); float th=.46-.20*smoothstep(1.,8.,l); al=clamp((al-th)/max(fwidth(al),.10)+.5,0.,1.); if(al<.05) discard; vec3 a=dec(texture(uTree,vUv))/1.6*vT; vec3 L=dec(texture(uTreeL,vUv))/.8; float back=(L.g+L.b)*.5*1.15; float s=vW.x*L.r+max(vW.y,0.)*L.g+max(-vW.y,0.)*L.b+vW.z*back; vec3 V=normalize(uCam-vP); vec3 amb=shLight(normalize(vec3(V.x,.75,V.z))); vec3 c=a*(amb*.92+uSunCol/PI*s*vec3(1.,1.,.92)); if(uNight>.5){ vec2 ts=statAt(vP); c=a*(amb*ts.g+uSunCol/PI*ts.r*(.30+.45*(L.r+back)))+a*vec3(.10,.12,.16); } o=vec4(fog(c,vP),al); }`;
const RIB_VS = /* glsl */`in vec3 aN; out vec2 vUv; out vec3 vP,vW; out float vT; void main(){ vP=position; vUv=uv; vec2 d=normalize(vP.xz-uCam.xz); vec2 r=vec2(-d.y,d.x); vec2 s=normalize(uSunDir.xz); float fr=-dot(s,d),ri=dot(s,r)*aN.x; vW=vec3(max(fr,0.)*max(fr,0.),ri*abs(ri),max(-fr,0.)*max(-fr,0.)); vT=aN.y; gl_Position=projectionMatrix*viewMatrix*vec4(position,1.); }`;

// Pictures and materials that every circuit shares. Shader programs stay alive here when the circuit changes.
export class SceneryKit {
  static async load(onp) {
    const names = ['asphalt', 'asphalt_h', 'grass', 'gravel', 'gravel_h', 'noise', 'atlas', 'cut', 'trees', 'trees_l', 'mask', 'sky'], out = {}; let done = 0; const tick = () => onp?.(++done / (names.length + 1));
    await Promise.all([...names.map(async n => { out[n] = await loadImage(`assets/${n}.webp`); tick(); }), fetch('assets/atlas.json').then(r => r.json()).then(j => { out.atlasMap = j; tick(); })]); return out;
  }
  constructor(r, f) {
    this.r = r; this.f = f; const A = Math.min(4, r.capabilities.getMaxAnisotropy());
    const T = this.T = { asp: texture(f.asphalt, { aniso: A }), grass: texture(f.grass, { aniso: A }), grav: texture(f.gravel, { aniso: 4 }), noise: texture(f.noise, { aniso: 2 }), atlas: texture(f.atlas, { aniso: 4, wrap: THREE.ClampToEdgeWrapping }), cut: texture(f.cut, { aniso: 4 }), tree: texture(f.trees, {}), treeL: texture(f.trees_l, {}), mask: texture(f.mask, { aniso: 2, format: THREE.RGFormat }) };
    T.aspN = normalFromHeight(r, f.asphalt_h, 2.2); T.gravN = normalFromHeight(r, f.gravel_h, 3.0); T.grassN = normalFromHeight(r, f.grass, 1.6, false);
    this.carAO = { value: Array.from({ length: 10 }, () => new THREE.Vector4(1e6, 1e6, 0, 1)) }; this.carN = { value: 0 }; this.contact = { value: null };
    // contact shadow of up to ten cars, evaluated by every ground material
    const AO = /* glsl */`uniform vec4 uCars[10]; uniform int uCarN; uniform sampler2D uContact; float uAO(vec2 w){ float a=1.; for(int i=0;i<uCarN;i++){ vec2 d=w-uCars[i].xy; if(dot(d,d)>16.) continue; vec2 q=vec2(d.x*uCars[i].w-d.y*uCars[i].z,d.x*uCars[i].z+d.y*uCars[i].w); vec2 u=vec2(q.x/3.4+.5,q.y/7.2+.5); if(all(greaterThan(u,vec2(0.)))&&all(lessThan(u,vec2(1.)))) a*=texture(uContact,u).r; } return a; }\nfloat uPaint(vec2 w,float n){ return smoothstep(.30,.55,n+.18); }\n`;
    // values that change with the circuit
    const P = this.P = { uLen: { value: 1 }, uStart: { value: 0 }, uTone: { value: new THREE.Vector3() }, uTint: { value: new THREE.Vector3() }, uPaintC: { value: new THREE.Vector3() }, uWood: { value: 0 }, uSand: { value: 0 }, uSandC: { value: new THREE.Vector3() }, uWater: { value: new THREE.Vector3() }, uRock: { value: new THREE.Vector4() }, uPaint2: { value: new THREE.Vector4() }, uDry: { value: new THREE.Vector2(-9, -9) }, uScr: { value: new THREE.Vector4() }, uCity: { value: new THREE.Vector4() } };
    const S = { ...P, uCars: this.carAO, uCarN: this.carN, uContact: this.contact, uAsp: { value: T.asp }, uAspN: { value: T.aspN }, uGrass: { value: T.grass }, uGrassN: { value: T.grassN }, uGrav: { value: T.grav }, uGravN: { value: T.gravN }, uNoise: { value: T.noise } };
    this.road = mat(ROAD_VS, AO + ROAD_FS, S); this.kerb = mat(KERB_VS, AO + KERB_FS, S); this.ground = mat(GR_VS, AO + GR_FS, { ...S, uFar: { value: 0 } }); this.groundFar = mat(GR_VS, AO + GR_FS, { ...S, uFar: { value: 1 } });
    this.prop = mat(PROP_VS, PROP_FS, { uAtlas: { value: T.atlas }, uScr: P.uScr, uCity: P.uCity }); this.cut = mat(CUT_VS.replace('void main', 'uniform float uTime; void main'), CUT_FS, { uCut: { value: T.cut }, uMask: { value: T.mask } }, { side: THREE.DoubleSide, alphaToCoverage: true });
    this.fence = mat(FENCE_VS, FENCE_FS, {}, { side: THREE.DoubleSide, transparent: true, depthWrite: false }); const W = { uTree: { value: T.tree }, uTreeL: { value: T.treeL }, uMask: { value: T.mask } }, two = { side: THREE.DoubleSide, alphaToCoverage: true };
    this.tree = mat(TREE_VS.replace('out vec2 vUv;', 'uniform vec3 uSunDir,uCam; uniform float uTime; out vec2 vUv;'), TREE_FS, W, two); this.ribbon = mat(RIB_VS.replace('out vec2 vUv;', 'uniform vec3 uSunDir,uCam; out vec2 vUv;'), TREE_FS, W, two);
    this.paint = mat('in vec4 aC; out vec4 vC; out vec3 vP; out vec2 vUv; void main(){ vP=position; vC=aC; vUv=uv; gl_Position=projectionMatrix*viewMatrix*vec4(position,1.); }', AO + COMMON + 'in vec4 vC; in vec3 vP; in vec2 vUv; out vec4 o; uniform sampler2D uNoise; void main(){ vec3 n=vec3(0.,1.,0.); vec3 m=texture(uNoise,vP.xz/7.).rgb; vec2 st=statAt(vP); float sun=st.r*dynShadow(vP,n); vec3 V=normalize(uCam-vP); vec3 c=surf(vC.rgb*(.8+.4*m.g),n,V,.6,st.g*uAO(vP.xz),sun,vec3(.035)); float e=smoothstep(0.,.22,vUv.x)*smoothstep(1.,.78,vUv.x); float br=vC.r<.1?(.55+.9*(texture(uNoise,vec2(vUv.x*.7,vUv.y*.05)).b-.2)):(.70+.5*m.r); float al=clamp(vC.a*(vC.r<.1?e:1.)*br,0.,1.); o=vec4(fog(c,vP),vC.r<.1?thin(al):dense(al)); }', S, { transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  }
  remake() { for (const k of ['aspN', 'gravN', 'grassN']) this.T[k].userData.draw(); }
}

export class Scenery {
  constructor(kit, track, place) { this.kit = kit; this.track = track; this.f = place; this.carAO = kit.carAO; this.carN = kit.carN; this.group = new THREE.Group(); this.light = texture(place.light, { wrap: THREE.ClampToEdgeWrapping, format: THREE.RGFormat }); this.small = {}; this.build(); }
  // hand this circuit's values to the shared materials
  activate() {
    const { P } = this.kit, H = this.f.head, C = this.f.C, m = this.kit.f.atlasMap, [x, y, w, h] = m[H.screen] || m.screen, q = m.city; mood(!!C.night, C.glow); if (q) P.uCity.value.set((q[0] + .5) / 2048, (q[1] + .5) / 2560, (q[0] + q[2] - .5) / 2048, (q[1] + q[3] - .5) / 2560); P.uSand.value = C.sand ?? 0; P.uSandC.value.set(...(C.sandc ?? [.42, .34, .22])); P.uWater.value.set(...(C.water ?? [.014, .060, .078])); P.uRock.value.set(...(C.rock ?? [0, 0, 0]), C.rock ? 1 : 0); P.uPaint2.value.set(...(C.paint2 ?? [.1, .1, .1]), 1); P.uDry.value.set(...(C.tunnel ?? [-9, -9])); if (H.lamps) U.uLamp.value.set(0, H.lamps.gap, H.lamps.off, H.lamps.h); const k = H.deck, T = this.track; if (k) { U.uDeck.value.set(T.x[k.s], T.z[k.s], T.y[k.s] - 1.1, k.half + 9); U.uDeckD.value.set(T.tx[k.s], T.tz[k.s], 8.6); } else U.uDeck.value.set(0, 0, 1e6, 0); U.uStat.value = this.light; U.uStatBox.value.set(H.light.x, H.light.z, 1 / H.light.w, 1 / H.light.h); U.uFog.value.x = C.haze;
    P.uLen.value = this.track.N; P.uStart.value = this.track.startLine + .6; P.uTone.value.set(...C.tone); P.uTint.value.set(...C.tint); P.uPaintC.value.set(...C.paint); P.uWood.value = H.far?.wood ?? 0; P.uScr.value.set((x + 3) / 2048, (y + 3) / 2560, (x + w - 3) / 2048, (y + h - 3) / 2560);
  }
  // metres up to which small things are drawn. At level 2 they are left out where they would be about a pixel high; a phone that cannot keep up gets less
  setReach(n) { const S = this.small, R = { cut: [420, 700, 1200], fence: [260, 480, 900], kerb: [600, 900, 1500], tree: [900, 1600, 1e5] }; for (const k in S) if (S[k]) S[k].reach = R[k][n]; }
  dispose() { this.group.traverse(o => o.geometry?.dispose()); forget(this.light); this.group.clear(); this.f = null; }
  build() {
    const K = this.kit, H = this.f.head, bin = this.f.bin; this.buildRoad(K.road); this.buildKerbs(K.kerb);
    const put = (list, st, kind, m, order, sort) => { if (!list.length) return null; const { g, parts } = unpack(bin, list, st, kind), q = new Pieces(g, m, parts, order, sort); this.group.add(q); return q; }, of = (a, k) => a.filter(c => c.k === k), C = H.chunks;
    put(of(C, 'prop'), 20, 'thing', K.prop, 4); put(H.ground.filter(c => c.k !== 'far'), 12, 'ground', K.ground, 10); put(of(H.ground, 'far'), 12, 'ground', K.groundFar, 12);
    this.small.cut = put(of(C, 'cut'), 20, 'thing', K.cut, 14, 1); this.small.fence = put(of(C, 'fence'), 24, 'fence', K.fence, 60, -1); // whatever has holes in it comes after everything solid
    this.buildTrees(H, bin); this.buildPaint(); this.setReach(2);
  }
  buildRoad(m) {
    const T = this.track, N = T.N, step = 3, cols = [-1, -.72, -.45, -.18, .1, .36, .62, .83, 1], rows = Math.floor(N / step), per = 98;
    const prof = this.brakeMap = new Float32Array(N), load = new Float32Array(N); // filled from geometry: tight corners -> load
    for (let i = 0; i < N; i++) load[i] = Math.min(1, Math.abs(T.k[i]) * 70);
    for (let i = 0; i < N; i++) { let b = 0; for (let d = 6; d < 120; d += 6) b = Math.max(b, Math.min(1, Math.abs(T.k[(i + d) % N]) * 38 - .25) * (1 - d / 125)); prof[i] = Math.max(0, b - load[i] * .4); }
    const sm = (a, w) => { const o = new Float32Array(N); for (let i = 0; i < N; i++) { let s = 0; for (let j = -w; j <= w; j++) s += a[(i + j + N) % N]; o[i] = s / (2 * w + 1); } return o; }; const br = sm(prof, 12), ld = sm(load, 10);
    const o = {}, nC = cols.length + 2, list = [];
    for (let c0 = 0; c0 < rows; c0 += per) {
      const n = Math.min(per, rows - c0), V = (n + 1) * nC, p = new Float32Array(V * 3), nn = new Float32Array(V * 3), t = new Float32Array(V * 4), x = new Float32Array(V * 3), ix = []; let k = 0;
      for (let r = 0; r <= n; r++) {
        const last = c0 + r >= rows, s = last ? N : (c0 + r) * step, i = s % N, gy = T.grade[i], bk = T.bank[i], tx = T.tx[i], tz = T.tz[i], nl = Math.hypot(1, gy, bk);
        const Nx = (-gy * tx - bk * tz) / nl, Nz = (-gy * tz + bk * tx) / nl, Ny = 1 / nl;
        for (let c = 0; c < nC; c++, k++) {
          const sk = c === 0 || c === nC - 1, u = sk ? (c ? 1 : -1) : cols[c - 1]; let q = u < 0 ? u * T.wr[i] : u * T.wl[i]; const y0 = T.y[i] + q * bk; if (sk) q += u * .25;
          p[k * 3] = T.x[i] + tz * q; p[k * 3 + 1] = y0 - (sk ? .12 : 0); p[k * 3 + 2] = T.z[i] - tx * q; nn.set([Nx, Ny, Nz], k * 3); t.set([s, q, T.wl[i], T.wr[i]], k * 4); x.set([q - T.rl[i], br[i], ld[i]], k * 3);
          if (r < n && c < nC - 1) { const a = k, b = k + 1, d = k + nC, e = d + 1; ix.push(a, d, b, b, d, e); }
        }
      }
      list.push({ position: p, normal: nn, aT: t, aX: x, index: ix });
    }
    const { g, parts } = join(list, { position: 3, normal: 3, aT: 4, aX: 3 }); this.group.add(new Pieces(g, m, parts, 8));
  }
  kerbTables() { if (this._kt) return this._kt; const H = this.f.head, b = this.f.bin, rd = o => new Uint16Array(b, o, this.track.N); return this._kt = { L: H.zonesL.map(rd), R: H.zonesR.map(rd) }; }
  buildKerbs(m) {
    const T = this.track, N = T.N, K = this.kerbTables(), p = [], nn = [], t = [], ix = []; const us = [0, .18, .55, 1, 1.0001, 1.28];
    for (const side of [1, -1]) {
      const kw = (side > 0 ? K.L : K.R)[4], w = side > 0 ? T.wl : T.wr; let prev = -1;
      for (let s = 0; s <= N; s += 1) {
        const i = s % N, W = kw[i] / 100, on = W > .08; if (!on) { prev = -1; continue; }
        const base = p.length / 3, bk = T.bank[i], h0 = T.y[i] + side * w[i] * bk;
        const hh = us.map(u => { const e = Math.min(u, 1) * W + (u > 1 ? (u - 1) * 1.25 : 0); return [e, h0 - .012 * Math.min(e, 8) + (u <= 1.001 ? .052 * Math.min(u, 1) * (1.35 - .35 * Math.min(u, 1)) * Math.min(1, W) : .052 * Math.max(0, 1 - (u - 1) / .28) - (u > 1.2 ? .03 : 0)) + .004]; });
        us.forEach((u, c) => { const [e, y] = hh[c], n = side * (w[i] - .02 + e); p.push(T.x[i] + T.tz[i] * n, y, T.z[i] - T.tx[i] * n); const a = hh[Math.max(0, c - (c === 4 ? 0 : 1))], b = hh[Math.min(us.length - 1, c + (c === 3 ? 0 : 1))], sl = (b[1] - a[1]) / Math.max(.01, b[0] - a[0]), l = Math.hypot(1, sl); nn.push(-sl / l * side * T.tz[i], 1 / l, sl / l * side * T.tx[i]); t.push(s, u, W); });
        if (prev >= 0) for (let c = 0; c < us.length - 1; c++) { if (c === 3) continue; const a = prev + c, b = a + 1, d = base + c, e = d + 1; if (side > 0) ix.push(a, d, b, b, d, e); else ix.push(a, b, d, b, e, d); }
        prev = base;
      }
    }
    const g = new THREE.BufferGeometry(), parts = [], per = 3000; g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(p), 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nn), 3)); g.setAttribute('aT', new THREE.BufferAttribute(new Float32Array(t), 3)); g.setIndex(new THREE.BufferAttribute(new Uint32Array(ix), 1));
    for (let a = 0; a < ix.length; a += per) { const n = Math.min(per, ix.length - a), b = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]; for (let q = a; q < a + n; q++) for (let c = 0; c < 3; c++) { const v = p[ix[q] * 3 + c]; if (v < b[c]) b[c] = v; if (v > b[c + 3]) b[c + 3] = v; } parts.push([a, n, ...b]); }
    this.small.kerb = new Pieces(g, m, parts, 7); this.group.add(this.small.kerb);
  }
  buildTrees(H, bin) {
    const a = new Float32Array(bin, H.trees.o, H.trees.n * 7), cells = new Map(), S = 280;
    for (let i = 0; i < H.trees.n; i++) { const k = Math.floor(a[i * 7] / S) + ',' + Math.floor(a[i * 7 + 2] / S); (cells.get(k) || cells.set(k, []).get(k)).push(i); }
    const n = H.trees.n, A = new Float32Array(n * 16), B = new Float32Array(n * 16), ti4 = new Uint32Array(n * 6), parts = []; let k = 0;
    for (const list of cells.values()) {
      const b = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9], first = k * 6;
      for (const i of list) { const [x, y, z, h, t, fl, ti] = a.subarray(i * 7, i * 7 + 7), w = h * .6; for (let c = 0; c < 4; c++) { A.set([x, y, z, h], (k * 4 + c) * 4); B.set([t, fl, ti, H.trees.aspect[t] ?? 1], (k * 4 + c) * 4); } ti4.set([k * 4, k * 4 + 1, k * 4 + 2, k * 4, k * 4 + 2, k * 4 + 3], k * 6); k++; b[0] = Math.min(b[0], x - w); b[1] = Math.min(b[1], y - 1); b[2] = Math.min(b[2], z - w); b[3] = Math.max(b[3], x + w); b[4] = Math.max(b[4], y + h); b[5] = Math.max(b[5], z + w); }
      parts.push([first, list.length * 6, ...b]);
    }
    { const g = new THREE.BufferGeometry(); g.setAttribute('iA', new THREE.BufferAttribute(A, 4)); g.setAttribute('iB', new THREE.BufferAttribute(B, 4)); g.setIndex(new THREE.BufferAttribute(ti4, 1)); this.small.tree = new Pieces(g, this.kit.tree, parts, 20, 1); this.group.add(this.small.tree); }
    const R = new Float32Array(bin, H.ribbons.o, H.ribbons.n * 10), p = [], uv = [], nn = [], ix = [];
    for (let i = 0; i < H.ribbons.n; i++) { const [ax, ay, az, bx, by, bz, h, row, u0, ti] = R.subarray(i * 10, i * 10 + 10), L = Math.hypot(bx - ax, bz - az), du = L / 190, k = p.length / 3, v0 = .75 + row * .125; p.push(ax, ay - 2, az, bx, by - 2, bz, bx, by + h, bz, ax, ay + h, az); uv.push(u0, v0 + .1245, u0 + du, v0 + .1245, u0 + du, v0 + .001, u0, v0 + .001); for (let c = 0; c < 4; c++) nn.push(1, ti * .92, 0); ix.push(k, k + 1, k + 2, k, k + 2, k + 3); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(p), 3)); g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uv), 2)); g.setAttribute('aN', new THREE.BufferAttribute(new Float32Array(nn), 3)); g.setIndex(ix); const q = new THREE.Mesh(g, this.kit.ribbon); q.renderOrder = 24; q.frustumCulled = false; this.group.add(q);
  }
  // grid slots and worn tyre marks as thin decals that hug the road
  buildPaint() {
    const T = this.track, p = [], c = [], u = [], ix = [], o = {};
    const strip = (s0, s1, n0, n1, w, col, al0, al1, seg = 4) => { const len = s1 - s0, k = Math.max(1, Math.round(len / seg)); for (let i = 0; i <= k; i++) { const f = i / k, s = s0 + len * f, n = typeof n0 === 'function' ? n0(s) : n0 + (n1 - n0) * f, b = p.length / 3; for (const e of [-w / 2, w / 2]) { T.point(s, n + e, o); p.push(o.x, o.y + .004, o.z); u.push(e / w + .5, s); c.push(...col, al0 + (al1 - al0) * f); } if (i < k) ix.push(b, b + 2, b + 1, b + 1, b + 2, b + 3); } };
    const W = [.62, .615, .59];
    for (let i = 0; i < 20; i++) { const s = this.track.startLine - 8 * i - 1, n = i % 2 ? -3.3 : 3.3; strip(s - .14, s, n, n, 2.5, W, .92, .92, 1); for (const e of [-1.2, 1.2]) strip(s - 1.0, s - .1, n + e, n + e, .12, W, .9, .9, 1); }
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647; const N = T.N;
    for (let i = 0; i < 230; i++) { let s = rnd() * N, tries = 0; while (this.brakeMap[Math.floor(s)] < .22 + rnd() * .5 && tries++ < 40) s = rnd() * N; const L = 14 + rnd() * 62, off = (rnd() - .5) * 2.6, dr = (rnd() - .5) * 1.2, a = .10 + rnd() * .22, two = rnd() < .75; const f = sg => q => { const j = Math.floor(T.wrapS(q)), n = T.rl[j] + off + dr * (q - s) / L + sg * .78; return Math.max(-T.wr[j] + .3, Math.min(T.wl[j] - .3, n)); }; strip(s, s + L * .7, f(-1), 0, .24, [.012, .012, .013], a * .2, a, 5); strip(s + L * .7, s + L, f(-1), 0, .24, [.012, .012, .013], a, 0, 5); if (two) { strip(s, s + L * .7, f(1), 0, .24, [.012, .012, .013], a * .2, a, 5); strip(s + L * .7, s + L, f(1), 0, .24, [.012, .012, .013], a, 0, 5); } }
    for (let i = 0; i < 16; i++) { const s = this.track.startLine - 8 * i - 4.5, n = i % 2 ? -3.3 : 3.3; for (const e of [-.77, .77]) strip(s, s + 9 + rnd() * 10, n + e, n + e, .33, [.012, .012, .013], .34, 0, 3); }
    const way = new Pits({ track: T }); if (way.on) { // the pit lane: its edges, the line between lane and boxes, the boxes, where the limit begins and ends
      const Q = way.P, sd = way.side, line = (d0, d1, n0, n1, w, col, al, seg = 5) => { const k = Math.max(1, Math.round(Math.abs(d1 - d0) / seg)); for (let i = 0; i <= k; i++) { const f = i / k, b = p.length / 3; way.at(d0 + (d1 - d0) * f, o); const n = n0 + (n1 - n0) * f; for (const e of [-w / 2, w / 2]) { p.push(o.x + o.tz * (n + e), o.y + .02, o.z - o.tx * (n + e)); u.push(e / w + .5, d0 + (d1 - d0) * f); c.push(...col, al); } if (i < k) ix.push(b, b + 2, b + 1, b + 1, b + 2, b + 3); } }, over = Q.over * sd, [l0, l1] = Q.lim, Y = [.70, .50, .03];
      const out = d => Q.e[Math.min(way.n - 1, Math.max(0, Math.round(d / way.st)))], clear = (from, dir) => { let d = from; while (d > 0 && d < way.L && out(d) < 4.2) d += dir * way.st; return d; }, a0 = clear(way.d0, 1), a1 = clear(way.d1, -1); for (const n of [-3.5, 3.5]) { line(a0, l0, n, n, .13, W, .85); line(l1, a1, n, n, .13, W, .85); }
      line(l0, l1, over * .47, over * .47, .13, W, .88); line(l0, l1, -sd * 1.9, -sd * 1.9, .12, W, .8); for (const d of [l0, l0 + .55, l1, l1 + .55]) line(d, d + .28, sd * 1.4, sd * 1.4, 7, d < l1 - 1 ? Y : W, .92, 1);
      const digit = (d, n, on) => { const h = 1.5, w = .62, t = .20; for (const [k, a, b, m0] of [[0, 2 * h, 2 * h + t, 0], [1, h, h + t, 0], [2, 0, t, 0], [3, h, 2 * h + t, 1], [4, h, 2 * h + t, -1], [5, 0, h + t, 1], [6, 0, h + t, -1]]) if (on.includes(k)) m0 ? line(d + a, d + b, n + m0 * w / 2, n + m0 * w / 2, t * .8, W, .9, 1) : line(d + a, d + b, n, n, w + t * .8, W, .9, 1); }; digit(l0 - 7, .62, [0, 1, 2, 3, 4, 5, 6]); digit(l0 - 7, -.62, [0, 2, 3, 4, 5, 6]);
      for (let k = 0; k < Q.n; k++) { const d = Q.box + k * Q.step; for (const e of [-1.38, 1.38]) line(d - 3.3, d + 3.9, over + e, over + e, .11, Y, .9, 4); line(d + 3.8, d + 3.95, over, over, 2.9, Y, .92, 1); for (const e of [-.86, .86]) line(d + 2.32, d + 2.42, over + e, over + e, .75, W, .9, 1); line(d - 20, d - 3, over * .47 + 0, over, .30, [.012, .012, .013], .30, 3); line(d + 2, d + 15, over + .8, .8, .33, [.012, .012, .013], .34, 3); line(d + 2, d + 15, over - .8, -.8, .33, [.012, .012, .013], .34, 3); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(p), 3)); g.setAttribute('aC', new THREE.BufferAttribute(new Float32Array(c), 4)); g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(u), 2)); g.setIndex(ix);
    const q = new THREE.Mesh(g, this.kit.paint); q.renderOrder = 40; q.frustumCulled = false; q.layers.set(1); this.group.add(q);
  }
}
