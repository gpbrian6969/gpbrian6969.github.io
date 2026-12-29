// The race car: one instanced draw for all bodies, one for all wheels. Paint is evaluated in
// object space in the shader, so liveries stay sharp at any distance.
import * as THREE from '../../lib/three.module.min.js';
import { mat, U } from './light.js';

const VS = /* glsl */`
in vec4 aMisc; // ao, material
#ifdef INST
in vec4 iCol; in vec4 iAux; // livery index, wheel blur, brake glow, rain light
#endif
uniform float uOne;
out vec3 vP,vN,vO; out vec2 vUv; out float vM; out float vAO; out vec4 vAux; out float vLiv; out vec3 vON;
void main(){ mat4 m=modelMatrix;
#ifdef INST
  m=modelMatrix*instanceMatrix; vAux=iAux; vLiv=iCol.x;
#else
  vAux=vec4(0.); vLiv=0.;
#endif
  vec4 w=m*vec4(position,1.); vP=w.xyz; vN=mat3(m)*normal; vON=normal; vO=position; vUv=uv; vM=aMisc.y*255.; vAO=aMisc.x; gl_Position=projectionMatrix*viewMatrix*w; }`;

const FS = /* glsl */`
in vec3 vP,vN,vO,vON; in vec2 vUv; in float vM; in float vAO; in vec4 vAux; in float vLiv; out vec4 o;
uniform vec3 uLiv[40]; uniform float uGround, uKeep, uRearOn; uniform sampler2D uScreen, uTyre, uRear;
float aa(float d){ float w=fwidth(d)*.75+1e-5; return smoothstep(-w,w,d); }
vec3 livery(vec3 p,vec3 n,out float metal,out float rough){ // p: x left, y up, z forward. metal<0 marks bare carbon
  int k=int(vLiv+.5)*5; vec3 A=uLiv[k],B=uLiv[k+1],C=uLiv[k+2],D=uLiv[k+3]; float st=uLiv[k+4].x; float ax=abs(p.x);
  metal=uLiv[k+4].y; rough=.32; vec3 c=A; float cb=0.;
  bool rwing=p.z<-1.84&&p.y>.60, rplate=rwing&&ax>.4735, fwing=p.z>2.34&&p.z<3.0&&ax>.128&&p.y<.36&&p.y<.5-.10*p.z+ax*.6, fplate=fwing&&ax>.968, mirr=p.z>.80&&p.z<.93&&ax>.44&&p.y>.68;
  // below this line the bodywork is left unpainted to save weight
  float L=mix(.262,.318,smoothstep(2.1,.7,p.z))-.085*smoothstep(-.35,-1.55,p.z); cb=aa(L-p.y)*step(p.z,2.35);
  if(st<.5){ // light nose, dark tail, joined by raked stripes that thin out
    float s=(.34-p.z)+(p.y-.42)*1.30-.10*smoothstep(.28,.02,ax)*step(.5,p.y); float w=clamp(s/.42,0.,1.); float f=fract(s*15.); float fw=fwidth(s*15.)+1e-4; float hat=clamp((w*1.06-f)/fw+.5,0.,1.); c=mix(A,B,s<0.?0.:s>.42?1.:hat);
    c=mix(c,C,aa(s-.470)*(1.-aa(s-.500))); float tip=aa(p.z-2.72-ax*.35); c=mix(c,B,tip); c=mix(c,C,aa(p.z-2.690-ax*.35)*(1.-aa(p.z-2.715-ax*.35)));
    c=mix(c,B,aa(.010-abs(ax-(.058+.014*(p.z-1.3))))*step(1.05,p.z)*step(.5,n.y)*(1.-tip)*(1.-aa(s+.02)));
    float sp=aa(.012-ax+.02*smoothstep(-.6,-1.9,p.z)); if(p.z<-.05&&p.y>.6) c=mix(c,C,sp*step(p.z,-.30));
  } else if(st<1.5){ // one deep colour, a spear from the nose over the airbox, a swept flank
    float w=.034+.060*smoothstep(3.0,.4,p.z)+.05*smoothstep(-.2,-1.9,p.z); float s=w-ax; c=mix(A,B,aa(s)*step(.30,p.y)); c=mix(c,C,aa(s+.016)*(1.-aa(s+.005))*step(.30,p.y));
    float f=p.y-(.365+.13*smoothstep(.75,-1.3,p.z)-.05*smoothstep(.2,1.9,p.z)); if(p.z<1.9) c=mix(c,B,aa(.030-abs(f))*step(.13,ax)); if(p.z<1.9) c=mix(c,C,aa(.006-abs(f+.046))*step(.13,ax)); if(p.z>2.80&&ax<.2) c=mix(c,B,aa(p.z-2.86));
  } else if(st<2.5){ // light above, dark below, cut by a rising edge
    float s=p.y-(.452+.045*p.z-.12*smoothstep(-.3,-1.7,p.z)+.06*smoothstep(1.6,3.,p.z)); c=mix(B,A,aa(s)); c=mix(c,C,aa(.011-abs(s+.002))); float g=fract((p.z+p.y*.6)*9.); float q=smoothstep(.10,-.16,s); c=mix(c,C,aa(.10-g)*step(s,-.02)*step(-.30,s)*step(p.z,.55)*step(-1.2,p.z)*q*.9); if(p.z<-.5&&p.y>.9&&ax<.03) c=C;
  } else if(st<3.5){ // two broad stripes along the car, a thin one on each side
    c=mix(A,B,aa(.052-abs(ax-.082))*step(.30,p.y)); c=mix(c,C,aa(.007-abs(ax-.158))*step(.30,p.y)); float f=p.y-(.335+.05*smoothstep(1.6,-1.2,p.z)); if(p.z<1.9) c=mix(c,B,aa(-f)*step(.16,ax)); if(p.z<1.9) c=mix(c,C,aa(.007-abs(f))*step(.16,ax)); if(p.z>2.80) c=mix(c,C,aa(p.z-2.90));
  } else { // squares that grow denser towards the tail
    vec2 g=vec2(p.z,p.y+ax*.55)*8.5,ce=floor(g); float r=fract(sin(dot(ce,vec2(12.9898,78.233)))*43758.5453),q=smoothstep(1.7,-1.5,p.z),far=smoothstep(.25,.9,fwidth(g.x)+fwidth(g.y)); vec3 h=r<q*1.12-.06?(fract(r*7.3)>.86?C:B):A; c=mix(h,mix(A,B,q),far); }
  if(rwing){ cb=0.; bool flap=p.y>.852&&!rplate; c=flap?(st<.5?C:B):B; if(!flap&&!rplate) cb=1.; if(rplate){ c=st<.5?B:A; float e=p.y-(.80+(p.z+2.1)*.30); c=mix(c,st<.5?A:B,aa(e)); c=mix(c,C,aa(.006-abs(e+.012))); } }
  if(fwing){ cb=0.; float q=(ax-.55)*2.4; c=st<.5?A:st<1.5?A:B; c=mix(c,st<.5?B:st<1.5?B:A,aa(ax-.74-(p.z-2.6)*.5)); c=mix(c,C,aa(.007-abs(ax-.728-(p.z-2.6)*.5))); if(p.y<.118&&!fplate) cb=1.; if(fplate){ c=st<1.5?B:A; c=mix(c,C,aa(.082-p.y)); } }
  if(mirr){ cb=0.; c=st<.5?B:C; }
  if(p.z<-.70&&ax<.0052&&p.y>.45&&!rwing) c=mix(c,C,aa(-1.93-p.z));
  // gaps between panels and the quick-release fasteners along them
  if(!rwing&&!fwing&&!mirr){ float e=1e3; e=min(e,abs(p.z-2.035+ax*.10)+step(.24,ax)); e=min(e,abs(p.z-.055+(p.y-.6)*.35)+step(p.y,.60)); e=min(e,abs(p.z+1.02-(p.y-.5)*.30)+step(p.y,.24)); e=min(e,abs(p.y-(.560-.10*smoothstep(-.4,-1.7,p.z)))+step(-.05,p.z)+step(ax,.10)); e=min(e,abs(p.z-1.34)+step(.30,ax)+step(p.y,.40));
    float pw=max(fwidth(p.z)+fwidth(p.y),.0004); float gap=clamp((.0016+pw*.5-e)/pw,0.,1.)*min(1.,.0032/pw); c*=1.-.80*gap; cb*=1.-.4*gap;
    float t=abs(p.z-2.035+ax*.10)<.05?ax:p.z; float d=length(vec2(e-.016,(fract(t/.095)-.5)*.095)); float dot_=clamp((.0044-d)/pw+.5,0.,1.)*min(1.,.0088/pw)*step(e,.03); c=mix(c,vec3(.10),dot_*.75); }
  if(cb>.5){ metal=-1.; return vec3(.018); }
  return c; }
void main(){ int m=int(vM+.5); if((m==6||m==7)&&distance(uCam,vP)<.32) discard; vec3 N=normalize(vN); if(!gl_FrontFacing) N=-N; // no helmet around the camera in the cockpit
  vec3 V=normalize(uCam-vP); float ao=vAO; vec3 alb=vec3(.03); float rough=.5,metal=0.,coat=0.; vec3 emit=vec3(0.);
#ifdef WHEEL
  bool disc=m>=64&&m<100; if(m>=100) m-=100; if(disc) m-=64; float bl=vAux.y; float dn=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453); if(disc){ if(bl<=dn) discard; } 
  float r=length(vO.yz);
#else
  if(m>=100){ m-=100; }
#endif
  bool cf=m==1;
  if(m==0){ float me,ro; alb=livery(vO,vON,me,ro); if(me<0.) cf=true; else { metal=me; rough=ro; coat=1.; if(uLiv[int(vLiv+.5)*5+4].z>.5){ coat=.05; rough=.60; } float px=length(fwidth(vO)); vec3 g=floor(vO*1400.); float fl=fract(sin(dot(g,vec3(12.9898,78.233,37.719)))*43758.5453); alb*=1.+(fl-.5)*.55*me*smoothstep(.0014,.0003,px); }
    float in_=smoothstep(.35,.65,vUv.x); if(in_>.01){ alb=mix(alb,vec3(.010),in_); metal*=1.-in_; coat*=1.-in_; rough=mix(rough,.75,in_); if(in_>.5) cf=false; }
  }
  if(cf){ // two-by-two twill: strands run both ways and catch the light in turn
    vec2 q=(abs(vON.y)>.6?vO.xz:(abs(vON.x)>.6?vO.zy:vO.xy))*230.; float f=clamp(1.35-max(fwidth(q.x),fwidth(q.y))*1.5,0.,1.); vec2 i=floor(q),r=fract(q)-.5; float over=step(1.5,mod(i.x+i.y,4.)); float bow=over>.5?r.x:r.y; alb=vec3(.0165)*(1.+.55*f*(over-.5)); vec3 T=normalize(cross(N,vec3(0.,1.,.01))+1e-5),Bt=cross(N,T); N=normalize(N+(over>.5?T:Bt)*bow*.34*f);
    float fl=step(vO.y,.16)*step(.6,abs(vON.y)); rough=mix(.40,.60,fl); coat=mix(.80,.14,fl); metal=0.; }
  if(m<2){ float dust=smoothstep(.34,.08,vO.y)*.28+smoothstep(.55,.0,abs(vO.z+1.05))*smoothstep(.55,.2,vO.y)*.14; alb=mix(alb,vec3(.085,.078,.068),dust*(cf?.14:.5)); coat*=1.-dust*.9; rough+=dust*.25; }
  else if(m==2){ alb=vec3(.017); rough=.52; coat=.25; }
  else if(m==3){ alb=vec3(.42,.40,.37); rough=.33; metal=1.; }
  else if(m==4){
#ifdef WHEEL
    float a=vUv.x, sw=smoothstep(.349,.340,r), wv=vO.x/uKeep; vec2 tu=vec2(a*2.,clamp((r-.252)/(.334-.252),0.,1.)); vec4 t=texture(uTyre,tu); if(bl>.02){ vec4 tb=vec4(0.); for(int i=0;i<8;i++){ vec4 q=textureLod(uTyre,vec2(tu.x+(float(i)+dn)*.125,tu.y),3.); tb+=vec4(q.rgb*q.a,q.a); } tb.rgb/=max(tb.a,.01); tb.a*=.125; t=mix(t,tb,smoothstep(0.,.5,bl)); } float on=step(.252,r)*step(r,.334);
    alb=vec3(.0125); rough=.62; coat=.06; vec3 ring=vAux.x<.5?vec3(.66,.025,.02):vAux.x<1.5?vec3(.80,.52,.02):vAux.x<2.5?vec3(.74):vAux.x<3.5?vec3(.02,.42,.07):vec3(.02,.14,.72); alb=mix(alb,mix(ring,vec3(.70),t.g),t.a*on*sw); rough=mix(rough,.55,t.a*on);
    // moulded ribs near the rim, then the worn tread: streaked along the direction of travel, shoulders grained
    alb*=1.-.30*step(r,.262)*step(.5,fract(r*320.)); float scr=smoothstep(.343,.3545,r); float n1=fract(sin(floor(wv*46.)*91.7)*4375.5),n2=fract(sin(floor(wv*15.+3.)*47.3)*7533.1); float gr=mix(fract(sin(dot(floor(vec2(a*260.,wv*30.)),vec2(12.99,78.23)))*43758.5),.5,clamp(bl*2.+smoothstep(.0012,.004,length(fwidth(vO))),0.,1.));
    vec3 worn=vec3(.031,.030,.0295)*(.88+.10*n1+.20*n2+.18*gr); worn*=mix(1.,.72,smoothstep(.40,.50,abs(wv))); if(vAux.x>2.5){ float tg=a*46.+abs(wv)*(vAux.x>3.5?9.:6.), cn=smoothstep(.045,.02,abs(abs(wv)-.17))+smoothstep(.03,.012,abs(wv)); float gv=max(cn,smoothstep(.34,.22,abs(fract(tg)-.5))*step(.17,abs(wv))*step(abs(wv),.47)*(vAux.x>3.5?1.:.8)); worn*=1.-.82*gv*(1.-smoothstep(.15,.6,bl)*.75); } /* channels that carry the water away */ alb=mix(alb,worn,scr); rough=mix(rough,.70,scr); coat*=1.-scr;
#endif
  }
  else if(m==5){ alb=vec3(.022,.023,.025); rough=.38; metal=.35; coat=.45;
#ifdef WHEEL
    vec3 K=uLiv[int(vLiv+.5)*5+2]; float an=atan(vO.z,vO.y)/6.2831853; float w3=mix(step(.5,fract(an*3.)),.5,smoothstep(0.,.35,bl)); alb=mix(alb,K,aa(.0032-abs(r-.2085))*.95); alb=mix(alb,K*.9,aa(.0085-abs(r-.128))*w3*.9); if(r>.2255) { alb=vec3(.075); metal=.8; rough=.30; }
#endif
  }
  else if(m==6){ alb=vec3(.01); rough=.12; coat=1.; }
  else if(m==7){ vec3 h=vO-vec3(0.,.732,.340); vec2 c=vec2(h.z,h.y); float vis=min(min(h.z-(.026+.10*abs(h.y-.010)),h.y+.030),.044-h.y); int k=int(vLiv+.5)*5; vec3 A=uLiv[k],B=uLiv[k+1],C=uLiv[k+2]; alb=mix(B,A,aa(h.y-.052+.20*h.z)); alb=mix(alb,C,aa(.010-abs(h.y-.052+.20*h.z))); alb=mix(alb,C,aa(.016-abs(h.x))*step(.03,h.y)); float v=aa(vis); float rim=aa(vis+.008); alb=mix(alb,vec3(.012),rim); rough=mix(.3,.10,v); coat=1.; if(v>.5){ metal=.9; alb=mix(vec3(.10,.055,.02),vec3(.03,.05,.12),clamp(h.y*9.+.5,0.,1.)); } }
  else if(m==8){ int k=int(vLiv+.5)*5; alb=mix(uLiv[k+1],vec3(.02),.35)*.8; rough=.9; }
  else if(m==9){ alb=vec3(.02); rough=.85; if(vON.z<-.2) alb=mix(alb,uLiv[int(vLiv+.5)*5+2]*.6,.35); }
  else if(m==10){ alb=vec3(.20,.01,.01); rough=.25; coat=1.; emit=vec3(60.,1.8,1.2)*vAux.w; }
  else if(m==11){ vec4 s=texture(uScreen,vUv); alb=vec3(.01); rough=.18; emit=s.rgb*s.rgb*9.; coat=.6; if(vUv.x<.001&&vUv.y<.001){ alb=vec3(.7); metal=1.; rough=.04; emit=vec3(0.); if(uRearOn>.5){ vec2 q=vec2((abs(vO.x)-.476)/.168,(vO.y-.714)/.042); alb=vec3(.004); metal=0.; rough=.4; coat=.15; vec3 g=texture(uRear,vec2(.5+sign(vO.x)*(.015+.47*q.x),.1875+.625*q.y)).rgb; g=min(g*g,.998); emit=g/(1.-g)*6.56; } } }
  else if(m==12){ alb=mix(vec3(.02,.03,.09),uLiv[int(vLiv+.5)*5+2]*.5,.35); rough=.85; }
  else if(m==14){ alb=mod(floor(vLiv+.5),2.)<.5?vec3(.62,.46,.02):vec3(.016); rough=.35; coat=.8; }
  else if(m==13){ alb=vec3(.10,.095,.09); rough=.55; metal=.6; float g=vAux.z; emit=vec3(38.,6.5,.7)*g*g; }
  else if(m==15){ alb=uLiv[int(vLiv+.5)*5+2]; rough=.35; metal=.3; coat=.8; }
  float gy=uGround; float st=statAt(vP-uSunDir/uSunDir.y*(vP.y-gy)).r; float sh=dynShadow(vP,N)*st; float NL=max(dot(N,uSunDir),0.),NV=max(dot(N,V),.02); vec3 H=normalize(V+uSunDir); float NH=max(dot(N,H),0.),VH=max(dot(V,H),0.);
  vec3 amb=shLight(N)*ao*mix(mix(.72,1.,st),.06+.94*st,uNight); vec3 bounce=vec3(1.1,1.08,1.0)*max(-N.y,0.)*.35*ao*st; vec3 F0=mix(vec3(.04),alb,metal); vec3 dif=alb*(1.-metal);
  vec3 c=dif*(amb+bounce+uSunCol/PI*NL*sh); float r2=max(rough,.06); float sp=ggx(NH,r2)*smith(max(NL,.001),NV,r2); vec3 F=F0+(1.-F0)*p5(1.-VH); c+=uSunCol*NL*sh*sp*F; vec2 b=envBRDF(NV,rough); vec3 R=reflect(-V,N); float so=clamp(pow(NV+ao,exp2(-16.*rough-1.))-1.+ao,0.,1.); so*=mix(.35,1.,smoothstep(-.35,.25,R.y+.25)); c+=envSpec(R,rough)*(F0*b.x+b.y)*so*mix(mix(.6,1.,st),.12+.88*st,uNight);
  if(coat>0.){ float Fc=(.04+.96*p5(1.-NV))*coat; c*=1.-Fc*.8; c+=(envSpec(R,.06)*mix(mix(.6,1.,st),.12+.88*st,uNight)+lampsIn(vP,R)*st)*Fc*clamp(so*1.2,0.,1.); float sc=ggx(NH,.10)*smith(max(NL,.001),NV,.10); c+=uSunCol*NL*sh*min(sc,60.)*(.04+.96*p5(1.-VH))*coat; }
  c+=emit; o=vec4(fog(c,vP),uAlpha); }`;

const DVS = /* glsl */`
in vec3 aC; in float aK; in vec4 iCol,iAux; uniform vec4 uRect[8]; out vec3 vP,vN,vC,vON; out vec2 vUv; out float vK; out float vLiv; out vec4 vAux;
void main(){ mat4 m=modelMatrix*instanceMatrix; vec4 w=m*vec4(position,1.); vP=w.xyz; vN=mat3(m)*normal; vON=normal; vC=aC; vAux=iAux; vLiv=iCol.x; vK=floor(aK/10.); float k=aK-vK*10.; vec2 u=uv; float num=iCol.y; float tens=floor(num/10.),ones=num-tens*10.; if(k>4.5) u.y+=iCol.z*62./1024.; else if(k>2.5) u.x+=(k<3.5?tens:ones)*100./1024.; else if(k>1.5) u.y+=iCol.z*98./1024.; else if(k>.5) u.y+=mod(iCol.x,5.)*98./1024.; vUv=u; gl_Position=projectionMatrix*viewMatrix*w; gl_Position.z-=.00002*gl_Position.w; }`;
const DFS = /* glsl */`
in vec3 vP,vN,vC,vON; in vec2 vUv; in float vK; in float vLiv; in vec4 vAux; out vec4 o; uniform vec3 uLiv[40]; uniform sampler2D uDecal; uniform float uGround;
float aa(float d){ float w=fwidth(d)*.75+1e-5; return smoothstep(-w,w,d); }
//LIVERY
void main(){ vec4 t=texture(uDecal,vUv); if(t.r<.02) discard; float a=smoothstep(.12,.80,t.r); vec3 N=normalize(vN),V=normalize(uCam-vP); float me,ro; vec3 under=livery(vC,vON,me,ro); float l=dot(under,vec3(.25,.65,.10)); vec3 ink; if(vK<.5) ink=vec3(.008); else if(vK<1.5) ink=l<.20?vec3(.80,.79,.76):vec3(.012,.014,.018); else if(vK>3.5) ink=vec3(.74); else if(vK<2.5) ink=mix(vec3(.55,.01,.01),vec3(.8),t.g); else ink=mix(vec3(.02,.09,.45),vec3(.85),t.g);
  float st=statAt(vP-uSunDir/uSunDir.y*(vP.y-uGround)).r,sh=dynShadow(vP,N)*st; float NL=max(dot(N,uSunDir),0.),NV=max(dot(N,V),.02); vec3 H=normalize(V+uSunDir); vec3 c=ink*(shLight(N)*.85+uSunCol/PI*NL*sh); float Fc=.04+.96*p5(1.-NV); c=c*(1.-Fc*.8)+envSpec(reflect(-V,N),.08)*Fc*.8+uSunCol*NL*sh*min(ggx(max(dot(N,H),0.),.12)*smith(max(NL,.001),NV,.12),40.)*.05; o=vec4(fog(c,vP),a); }`;

export class CarKit {
  constructor(bin, head) {
    this.head = head; this.geo = {};
    for (const k of ['body', 'bodyl', 'swheel', 'wheelF', 'wheelR', 'wheelFl', 'wheelRl']) {
      const h = head[k], b = new THREE.InterleavedBuffer(new Int16Array(bin, h.v, h.nv * 8), 8), g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.InterleavedBufferAttribute(b, 3, 0, false));
      const src = new DataView(bin, h.v), ix = new Uint16Array(bin, h.i, h.ni).slice(), kind = i => src.getUint8(i * 16 + 7), from = [], own = new Map();
      // Every triangle is of one material. Where its corners disagree it gets corners of its own, so that the shader can do without 'flat' values: iPhones and Windows rebuild every such triangle list first, which is slow.
      for (let t = 0; t < ix.length; t += 3) { const k = kind(ix[t + 2]); for (let c = t; c < t + 2; c++) if (kind(ix[c]) !== k) { const w = ix[c] * 256 + k; if (!own.has(w)) { own.set(w, h.nv + from.length); from.push(w); } ix[c] = own.get(w); } }
      const N = h.nv + from.length, n = new Int8Array(N * 4), q = new Uint8Array(N * 4), uv = new Uint16Array(N * 2), p = new Float32Array(N * 3);
      for (let i = 0; i < N; i++) { const w = from[i - h.nv], o = (i < h.nv ? i : w >> 8) * 16; for (let c = 0; c < 3; c++) { p[i * 3 + c] = src.getInt16(o + c * 2, true) / 8000; n[i * 4 + c] = src.getInt8(o + 8 + c); } q[i * 4] = src.getUint8(o + 6); q[i * 4 + 1] = i < h.nv ? src.getUint8(o + 7) : w & 255; uv[i * 2] = src.getUint16(o + 12, true); uv[i * 2 + 1] = src.getUint16(o + 14, true); }
      g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.BufferAttribute(n, 4, true)); g.setAttribute('aMisc', new THREE.BufferAttribute(q, 4, true)); /* in steps of four bytes, as a phone's graphics chip wants them */ g.setAttribute('uv', new THREE.BufferAttribute(uv, 2, true));
      g.setIndex(new THREE.BufferAttribute(ix, 1)); g.computeBoundingSphere(); this.geo[k] = g;
    }
    this.liv = { value: Array.from({ length: 40 }, () => new THREE.Vector3(.5, .5, .5)) };
    this.ground = { value: 0 }; this.screen = { value: null }; this.tyre = { value: null }; this.rear = { value: null }; this.rearOn = { value: 0 };
  }
  setLivery(i, l) { const c = h => { const q = new THREE.Color(h); return new THREE.Vector3(q.r, q.g, q.b); }; [c(l.a), c(l.b), c(l.c), c(l.d ?? l.b), new THREE.Vector3(l.style, l.metal ?? .15, l.matte ?? 0)].forEach((v, k) => this.liv.value[i * 5 + k].copy(v)); }
  decalGeometry(d) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(d.p), 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(d.n), 3)); g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(d.u), 2)); g.setAttribute('aC', new THREE.BufferAttribute(new Float32Array(d.c), 3)); g.setAttribute('aK', new THREE.BufferAttribute(new Float32Array(d.k), 1)); g.setIndex(d.i); return g; }
  decalMaterial(tex) { const a = FS.indexOf('vec3 livery('), b = FS.indexOf('return c; }', a) + 11; return mat(DVS, DFS.replace('//LIVERY', FS.slice(a, b)), { uLiv: this.liv, uGround: this.ground, uDecal: { value: tex } }, { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor /* still a part of the car, which the motion blur leaves alone */ }); }
  material(wheel, inst, width = .28) { const d = { ...(wheel ? { WHEEL: 1 } : {}), ...(inst ? { INST: 1 } : {}) }; return mat(VS, 'uniform float uAlpha;' + FS, { uLiv: this.liv, uGround: this.ground, uScreen: this.screen, uTyre: this.tyre, uRear: this.rear, uRearOn: this.rearOn, uKeep: { value: width }, uAlpha: { value: 0 } }, { defines: d }); }
}
