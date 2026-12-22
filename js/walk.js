import * as THREE from './vendor/three.module.min.js';
import { Town, rustic } from './town.js';
import { M, over, Grid, ask, askKey, source, lon2u, lat2v, u2lon, v2lat, clamp, lerp, smooth } from './geo.js';

const BASE = new URL('../assets/', import.meta.url).href;
const CIRC = 40075016.7, CURV = 1 / (2 * 7.4e6);
const N = 256, NZ = new Float32Array(N * N); // CPU 노이즈(지형 미세기복)
{ let s = 987654; for (let i = 0; i < N * N; i++) NZ[i] = (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296; }
function nz(x, y) { const i = Math.floor(x), j = Math.floor(y); let a = x - i, b = y - j; a = a * a * (3 - 2 * a); b = b * b * (3 - 2 * b); const i0 = i & 255, i1 = (i + 1) & 255, j0 = (j & 255) << 8, j1 = ((j + 1) & 255) << 8; return (NZ[j0 + i0] * (1 - a) + NZ[j0 + i1] * a) * (1 - b) + (NZ[j1 + i0] * (1 - a) + NZ[j1 + i1] * a) * b; }
const ridge = (x, y) => 1 - Math.abs(nz(x, y) * 2 - 1);
const hash = (i, j, k = 0) => { let h = Math.imul(i, 374761393) + Math.imul(j, 668265263) + Math.imul(k, 974634777); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

const COMMON = `
precision highp float; precision highp sampler2DArray;
uniform vec3 sun, sunC, zen, hor, amb; uniform float time, haze; uniform vec3 cam;
vec3 tone(vec3 c){ c=(c*(2.51*c+.03))/(c*(2.43*c+.59)+.14); return pow(clamp(c,0.,1.),vec3(1./2.2)); }
vec3 skyBase(vec3 d){ float y=max(d.y,0.), mu=max(dot(d,sun),0.); vec3 c=mix(hor,zen,1.-exp(-y*4.2)); float lo=1.-smoothstep(0.,.5,sun.y); c+=sunC*(pow(mu,6.)*.10*(.35+lo)+pow(mu,48.)*.16)*(1.-.4*y); return c; }
vec3 fogIt(vec3 c, vec3 p){ vec3 v=p-cam; float d=length(v); vec3 dir=v/max(d,.001); float hh=exp(-max(0.,(p.y+cam.y)*.5)/2600.); vec3 t=exp(-d*haze*hh*vec3(.62,.86,1.25)); return c*t+skyBase(vec3(dir.x,max(.015,dir.y*.5),dir.z))*(1.-t); }
`;
const SKY = COMMON + `
uniform sampler2D noise; varying vec3 vD;
float fb(vec2 p){ return texture2D(noise,p).x*.5+texture2D(noise,p*2.13+.3).y*.28+texture2D(noise,p*4.7+.7).z*.15+texture2D(noise,p*9.3).w*.07; }
void main(){ vec3 d=normalize(vD); vec3 c=skyBase(d); float mu=max(dot(d,sun),0.);
 c+=sunC*smoothstep(.99985,.99994,mu)*22.*step(0.,d.y+.01);
 if(d.y>.005){ vec2 p=d.xz/(d.y+.10)*.055+cam.xz*2e-6+time*vec2(.00035,.0002); float n=fb(p), n2=fb(p+sun.xz*.012); float k=smoothstep(.52,.74,n)*smoothstep(.01,.16,d.y);
  float li=clamp(.75+(n-n2)*5.,.35,1.25); vec3 cc=(hor*.55+zen*.25+amb*.5)*.75+sunC*li*(.24+.5*pow(mu,8.)*(1.-k)); c=mix(c,cc,k*.86); }
 gl_FragColor=vec4(tone(c),1.); }`;
const TV = `attribute vec3 nrm; varying vec3 vP, vN; uniform vec3 cam; void main(){ vP=position; vN=nrm; vec3 p=position; vec2 d=p.xz-cam.xz; p.y-=dot(d,d)*${CURV.toExponential(5)}; gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); }`;
const ROAD = `uniform sampler2D gN,gF; uniform vec4 rN2,rF2; uniform float town;
vec3 gmask(vec2 p){ if(town<.5) return vec3(0.); vec2 a=(p-rF2.xy)*rF2.zw,b=(p-rN2.xy)*rN2.zw; vec3 f=(min(a.x,a.y)>0.&&max(a.x,a.y)<1.)?texture2D(gF,a).rgb*vec3(1.,1.,0.):vec3(0.); vec2 m=smoothstep(vec2(.5),vec2(.46),abs(b-.5)); return mix(f,texture2D(gN,b).rgb,m.x*m.y); }
`;
const MACRO = `
uniform sampler2D iN,sN,cN,iM,sM,cM,iF,sF,noise; uniform vec4 rN,rM,rF; uniform float hasN;
float inb(vec2 u,float f){ vec2 e=min(u,1.-u); return smoothstep(0.,f,min(e.x,e.y)); }
uniform sampler2D cg0,cg1; uniform vec4 cr0,cr1; vec2 crag(vec2 p){ vec2 a=(p-cr0.xy)*cr0.zw,b=(p-cr1.xy)*cr1.zw; vec2 r=vec2(0.); if(cr0.z>0.&&a.x>0.&&a.y>0.&&a.x<1.&&a.y<1.) r=texture2D(cg0,a).xy; if(cr1.z>0.&&b.x>0.&&b.y>0.&&b.x<1.&&b.y<1.) r=max(r,texture2D(cg1,b).xy); return r; }
struct Mac{ vec3 col; vec2 sl; float h, lake; vec4 cov; };
Mac macro(vec2 p){ Mac m; vec2 uF=(p-rF.xy)*rF.zw,uM=(p-rM.xy)*rM.zw,uN=(p-rN.xy)*rN.zw; float wM=inb(uM,.03), wN=hasN*inb(uN,.04);
 vec3 c=texture2D(iF,uF).rgb; vec4 s=texture2D(sF,uF); vec4 v=vec4(.6,.3,.1,0.);
 if(wM>0.){ c=mix(c,texture2D(iM,uM).rgb,wM); s=mix(s,texture2D(sM,uM),wM); v=mix(v,texture2D(cM,uM),wM); }
 if(wN>0.){ c=mix(c,texture2D(iN,uN).rgb,wN); s=mix(s,texture2D(sN,uN),wN); v=mix(v,texture2D(cN,uN),wN); }
 vec2 t=(s.xy*255.-128.)/127.; m.sl=sign(t)*t*t*2.; m.h=(s.z*255.-128.)/6.; m.lake=s.w; m.col=c; m.cov=v; return m; }
`;
const WATER = `
vec3 waterCol(vec3 P, vec3 base, float dep, out float fr){ vec3 V=normalize(cam-P); float d=distance(cam,P); vec2 q=P.xz; float a=1./(1.+d*.0016);
 vec2 q1=mat2(.8,.6,-.6,.8)*q, q2=mat2(.51,-.86,.86,.51)*q; vec2 n1=mix(texture2D(noise,q1*.0113+time*vec2(.010,.006)).xy,texture2D(noise,q2*.0071-time*vec2(.006,.004)).yz,.5)-.5, n2=texture2D(noise,q2*.037-time*vec2(.013,.017)).yz-.5, n3=texture2D(noise,q*.17+time*vec2(.04,.03)).zw-.5;
 vec2 n0=texture2D(noise,q*.0017+time*.0016).zw-.5; vec3 n=normalize(vec3(n1*.30/(1.+d/1800.)+n2*.26/(1.+d/600.)+n3*.16*a*a+n0*.05,1.).xzy); fr=.02+.98*pow(1.-max(dot(n,V),0.02),5.); fr*=mix(1.,.62,smoothstep(.0,1.,d/6000.));
 vec3 R=reflect(-V,n); R.y=abs(R.y); vec3 s=skyBase(normalize(R)); float sp=pow(max(dot(normalize(R),sun),0.),420.)*7.+pow(max(dot(normalize(R),sun),0.),40.)*.22;
 return mix(base*(amb*1.1+sunC*max(sun.y,0.)*.75),s,clamp(fr,0.,1.))+sunC*sp*step(0.,sun.y); }
`;
const TF = COMMON + MACRO + WATER + ROAD + `
uniform sampler2DArray det; uniform vec4 hole, pk; uniform float detOn, treeR; varying vec3 vP,vN;
vec3 T(vec2 p,float l){ return texture(det,vec3(p,l)).rgb; }
void main(){
 if(vP.x>hole.x&&vP.x<hole.z&&vP.z>hole.y&&vP.z<hole.w) discard;
 vec2 cg=crag(vP.xz);
 float d=distance(cam,vP); Mac m=macro(vP.xz); vec3 gN=normalize(vN), mN=normalize(mix(normalize(vec3(-m.sl.x,1.,-m.sl.y)),gN,cg.y));
 float st0=1.-gN.y; vec3 n=normalize(mix(gN,mN,smoothstep(60.,420.,d)*(1.-.75*smoothstep(.12,.35,st0)*(1.-smoothstep(1500.,4000.,d))))); vec4 k=vec4(0.); 
 vec4 nn=texture2D(noise,vP.xz*.013), n5=texture2D(noise,vP.xz*.0021); float steep=1.-n.y;
 float rock=smoothstep(.20,.36,steep+(nn.x-.5)*.16)*.95; rock=max(rock,m.cov.w*smoothstep(.03,.12,steep+(nn.y-.5)*.1));
 float h=vP.y, sand=(1.-smoothstep(2.2,5.5,h+(nn.z-.5)*3.))*(1.-smoothstep(.10,.2,steep)); sand=max(sand,smoothstep(.25,.6,m.cov.w)*(1.-smoothstep(9.,18.,h))*(1.-smoothstep(.10,.2,steep))); float grav=m.cov.w*(1.-rock)*(1.-sand);
 float alp=smoothstep(1500.,2000.,h);
 vec3 mc=m.col; float ml=dot(mc,vec3(.3,.6,.1)); mc/=1.+max(0.,ml-.10)*2.6*(1.-.6*smoothstep(1950.,2200.,vP.y)); mc=mix(vec3(ml),mc,.72)*vec3(1.,.95,1.05);
 { float gs=clamp(m.cov.y+m.cov.w*.7,0.,1.)*(1.-sand)*(1.-smoothstep(2050.,2300.,h)), mm=dot(mc,vec3(.3,.6,.1)), mo=texture2D(noise,vP.xz*.0057).w*.6+texture2D(noise,vP.xz*.031).z*.4; mc=mix(mc,mm*mix(vec3(.80,1.06,.40),vec3(1.22,1.08,.56),smoothstep(.3,.7,mo))*(.62+.62*mo),.68*gs); }
 rock=max(rock,smoothstep(.17,.30,ml)*smoothstep(.09,.20,steep+(nn.x-.5)*.08)*(1.-m.cov.z)*.9);
 float pd=length(vP.xz-pk.xy); if(pk.w>0.) rock=max(rock,pk.w*(1.-smoothstep(pk.z*.45,pk.z,pd+(nn.x-.5)*pk.z*1.1))*smoothstep(.40,.56,nn.z*.5+nn.w*.35+pk.w*.22+steep*.5)); rock=max(rock,cg.x*(.80+.20*smoothstep(.05,.30,steep+(nn.x-.5)*.2))); rock*=1.-m.lake;
 float fo=m.cov.x*(1.-rock)*(1.-sand); vec3 c=mc*.62; vec3 fc=vec3(.040,.066,.022)*(.55+ml*6.)*mix(vec3(1.),clamp(mc/(ml+.01),.6,1.5),.5); c=mix(c,fc,fo*.85);
 // 원경: 숲 캐노피 질감
 float can=fo*smoothstep(treeR*.30,treeR*.95,d)*(1.-smoothstep(3500.,13000.,d));
 if(can>.01){ vec2 cp=vP.xz*.0061, e=vec2(.0035,0.); float a0=texture2D(noise,cp).w, a1=texture2D(noise,cp*.37+.2).w; vec2 g=vec2(texture2D(noise,cp+e).w-texture2D(noise,cp-e).w,texture2D(noise,cp+e.yx).w-texture2D(noise,cp-e.yx).w); n=normalize(n+vec3(-g.x,0.,-g.y)*3.2*can); c*=mix(1.,(.30+1.35*a0)*(.70+.6*a1),can); }
  if(rock>.02){ vec2 q=vP.xz+vP.y*vec2(.45,-.3); float r0=texture2D(noise,q*.0043).z,r1=texture2D(noise,q*.021).z,r2=texture2D(noise,vec2(q.x*.055,q.y*.03+vP.y*.012)).w; float up=smoothstep(.22,.5,steep)*cg.y; if(up>0.){ float ax=smoothstep(.35,.65,abs(gN.x)/(abs(gN.x)+abs(gN.z)+.001)); vec2 v1=vec2(vP.z,vP.y*.22), v2=vec2(vP.x,vP.y*.22); r1=mix(r1,mix(texture2D(noise,v2*.021).z,texture2D(noise,v1*.021).z,ax),up); r2=mix(r2,mix(texture2D(noise,v2*.062+.3).w,texture2D(noise,v1*.062+.3).w,ax),up); } c=mix(c,vec3(.150,.140,.126)*(1.+.30*cg.x)*(.35+ml*1.3+r0*.35)*(.40+r1*.65+r2*.55),rock*.88);
  float fr=rock*smoothstep(25.,140.,d)*(1.-smoothstep(5000.,15000.,d)); vec2 e=vec2(.004,0.); vec2 g=vec2(texture2D(noise,q*.021+e).z-texture2D(noise,q*.021-e).z,texture2D(noise,q*.021+e.yx).z-texture2D(noise,q*.021-e.yx).z)+.7*vec2(texture2D(noise,q*.0043+e).z-texture2D(noise,q*.0043-e).z,texture2D(noise,q*.0043+e.yx).z-texture2D(noise,q*.0043-e.yx).z); n=normalize(n+vec3(-g.x,0.,-g.y)*3.*fr*(1.-.65*up)); }
 float near=detOn*(1.-smoothstep(120.,650.,d)); float ao=1.;
 if(near>0.){
  vec2 p=vP.xz; vec3 fl=T(p*.62,0.)*.6+T(p*.13+.37,0.)*.4, gr=mix(T(p*.55,1.),T(p*.13+.2,1.),.45);
  vec3 a=abs(gN); vec3 rk=mix(T(p*.14,2.),a.x>a.z?T(vP.zy*.14,2.):T(vP.xy*.14,2.),smoothstep(.25,.5,1.-gN.y)); float Lr=dot(rk,vec3(.33)); rk=mix(rk,(a.x>a.z?T(vP.zy*.031,2.):T(vP.xy*.031,2.)),.4);
  { float gy=dot(rk,vec3(.33)); rk=mix(rk,vec3(gy)*vec3(1.06,1.01,.94)*1.12,cg.x*.72); }
  float fw=m.cov.x*(.55+nn.y*.7), gw=clamp(m.cov.y+m.cov.z+(1.-m.cov.x)*.35,0.,1.); fw=clamp(fw*(1.-alp),0.,1.);
  gr=mix(gr,gr*vec3(1.25,1.02,.62),clamp(m.cov.z*.5+alp*.5+n5.x*.35,0.,.8));
  vec3 g=mix(gr,fl*vec3(.95,.92,.80),clamp(fw/(fw+gw+.001)*1.15,0.,1.)); g*=.50+nn.x*.55; g=mix(vec3(dot(g,vec3(.33))),g,.82);
  vec3 gv=T(p*.23,3.), sd=mix(T(p*.27,4.),T(p*.06,4.),.4); g=mix(g,gv*.55,grav*.85); g=mix(g,sd*mix(.34,.66,smoothstep(.4,1.8,h)),sand); g=mix(g,rk*rk*vec3(1.75,1.68,1.58)*(.55+nn.x*.6)*(.7+n5.w*.5),rock);
  g*=mix(vec3(1.),clamp(mc/(ml+.02),.7,1.35),.45);
  float L=mix(dot(g,vec3(.33)),Lr*Lr*1.1,smoothstep(.5,.9,rock)); vec3 sx=dFdx(vP), sy=dFdy(vP), r1=cross(sy,n), r2=cross(n,sx); float dt=dot(sx,r1); vec3 gg=sign(dt)*(dFdx(L)*r1+dFdy(L)*r2); float bn=(1.-smoothstep(8.,45.,d))*mix(1.,smoothstep(.3,5.,d),smoothstep(.2,.5,1.-gN.y)); n=normalize(abs(dt)*n-gg*bn*mix(.10,mix(.35,.11,smoothstep(.2,.45,1.-gN.y)),rock));
  c=mix(c,g,near*mix(.94,.94*(1.-smoothstep(90.,260.,d)),fo)); ao=1.-.28*fw*near*(1.-rock);
 }
 vec3 gm=vec3(0.); if(town>.5){
  // 들판: 논배미와 두렁
  float fl=m.cov.z*(1.-smoothstep(.05,.10,1.-gN.y))*(1.-rock)*(1.-sand)*(1.-smoothstep(2500.,9000.,d)); if(fl>.02){ vec2 q=vP.xz+(texture2D(noise,vP.xz*.0011).xy-.5)*110.; float rw=floor(q.y/19.); q.x+=texture2D(noise,vec2(rw*.137,.31)).x*90.; vec2 id=vec2(floor(q.x/34.),rw), e=min(fract(vec2(q.x/34.,q.y/19.)),1.-fract(vec2(q.x/34.,q.y/19.)))*vec2(34.,19.); float r=fract(sin(dot(id,vec2(12.98,78.23)))*4375.5), aa=max(.35,d*.0022), bd=1.-smoothstep(.45,.45+aa,min(e.x,e.y)); vec3 pc=mix(vec3(.105,.135,.040),vec3(.205,.175,.062),r); if(r>.82) pc=vec3(.150,.110,.070); pc*=.72+.55*texture2D(noise,vP.xz*.11).w; pc*=1.-.18*step(.5,fract(q.y/.9))*(1.-smoothstep(20.,60.,d)); pc=mix(pc,vec3(.085,.105,.035),bd*.8*(1.-smoothstep(300.,1600.,d)*.6)); c=mix(c,pc,fl*.72); }
  gm=gmask(vP.xz); gm.rg*=1.-m.lake; float wob=(texture2D(noise,vP.xz*.09).w-.5)*.55; float ro=smoothstep(.30,.62,gm.r+wob*step(.02,gm.r)), ya=smoothstep(.30,.62,gm.g+wob*step(.02,gm.g)); vec3 t0=d<400.?mix(T(vP.xz*.27,4.),T(vP.xz*.07,3.),.45):vec3(.30); float tl=dot(t0,vec3(.33)); vec3 rc=mix(vec3(.150,.108,.068),vec3(.212,.160,.106),texture2D(noise,vP.xz*.021).y)*(.45+1.5*tl); vec3 yc=mix(vec3(.205,.158,.106),vec3(.270,.216,.150),texture2D(noise,vP.xz*.013).z)*(.45+1.5*tl); c=mix(c,rc,ro*.93); c=mix(c,yc,ya*.95); n=normalize(mix(n,gN,max(ro,ya)*.55)); ao=mix(ao,1.,max(ro,ya)); }
 float nl=max(dot(n,sun),0.)*(1.-.86*gm.b); float mac=smoothstep(-.12,.18,dot(mN,sun)); vec3 li=sunC*nl*mix(1.,mac,.6)+amb*(.62+.38*n.y)*(1.-.22*gm.b)+hor*.05*max(0.,-n.y+.6);
 c*=li*ao;
 if(m.lake>.35&&steep<.12){ float fr; vec3 w=waterCol(vP,vec3(.022,.075,.085),30.,fr); c=mix(c,w,smoothstep(.35,.62,m.lake)); }
 gl_FragColor=vec4(tone(fogIt(c,vP)),1.);
}`;
const SV = `varying vec3 vP; uniform vec3 cam; void main(){ vec3 p=vec3(position.x+cam.x,0.,position.z+cam.z); vP=p; vec2 d=position.xz; float D=length(d); p.y+=(sin(p.x*.11+time*.9)*.10+sin(p.z*.17-time*1.1)*.07)*(1.-smoothstep(60.,300.,D)); p.y-=D*D*${CURV.toExponential(5)}; gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); }`;
const SF = COMMON + MACRO + WATER + `varying vec3 vP;
void main(){ Mac m=macro(vP.xz); float dep=max(0.,-m.h); if(m.h>1.2) discard; float D=distance(cam,vP); float fr; vec4 n=texture2D(noise,vP.xz*.02+time*.008);
 vec3 deep=mix(vec3(.030,.115,.125),vec3(.006,.045,.080),smoothstep(3.,20.,dep)); vec3 base=mix(vec3(.10,.24,.22),deep,smoothstep(.3,7.,dep)); base=mix(base,m.col*.8,.35*(1.-smoothstep(4.,18.,dep)));
 vec3 c=waterCol(vP,base,dep,fr); float sw=sin(dep*5.5+time*.8+n.x*5.)*.5+.5; float fo=(1.-smoothstep(.15,1.5,dep))*smoothstep(.45,.95,sw*.6+n.y*.65)+(1.-smoothstep(0.,.28,dep))*.55; fo*=smoothstep(.30,.62,texture2D(noise,vP.xz*.09+time*.01).w+.12); 
 c=mix(c,(amb+sunC*max(sun.y,.05))*.62,clamp(fo,0.,1.)*.85*(1.-smoothstep(400.,2500.,D))); float a=clamp(smoothstep(-.25,2.6,dep)+fr*.7+fo*.7,0.,1.); a*=smoothstep(-.35,.25,dep);
 gl_FragColor=vec4(tone(fogIt(c,vP)),a); }`;
const BV = `attribute vec4 a; attribute vec4 b; varying vec2 vUv; varying vec3 vP; varying vec4 vB; varying vec2 vR; uniform vec3 cam; uniform float R, time;
void main(){ vec2 to=cam.xz-a.xy; float d=length(to); vec2 f=to/max(d,.01), r=vec2(f.y,-f.x); float s=a.w*(1.-smoothstep(R*.86,R,d)); float q=position.y;
 float sway=sin(time*1.1+a.x*.3+a.y*.2)*.012*q*q*s; vec3 p=vec3(a.x,b.w,a.y); p.xz+=r*(position.x*s+sway); p.y+=(q-.022)*s; vP=p; vR=r; vB=b;
 float an=atan(to.x,to.y)+a.z; float vw=floor(mod(an/6.2831853*4.+.5,4.)); float fl=fract(a.z*7.3)>.5?-1.:1.; vUv=vec2((vw+.5+position.x*fl*.985)/4.,(b.x+1.-q*.985-.0075)/4.); vB.w=fl;
 p.y-=d*d*${CURV.toExponential(5)}; gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); }`;
const BF = COMMON + `uniform sampler2D tc,tn; varying vec2 vUv; varying vec3 vP; varying vec4 vB; varying vec2 vR;
void main(){ vec4 t=texture2D(tc,vUv); float al=(t.a-.42)/max(fwidth(t.a),.0001)+.5; if(al<.5) discard; vec3 m=texture2D(tn,vUv).xyz*2.-1.; m.x*=vB.w; vec3 r=vec3(vR.x,0.,vR.y), f=vec3(-vR.y,0.,vR.x); vec3 n=normalize(r*m.x+vec3(0.,1.,0.)*(m.y+.25)+f*m.z);
 vec3 c=t.rgb*vB.yzz*.80; c=mix(vec3(dot(c,vec3(.33))),c,.84); float nl=dot(n,sun); vec3 V=normalize(cam-vP); float bk=pow(max(dot(-V,sun),0.),3.)*.35; vec3 li=sunC*(max(nl,0.)*.95+max(0.,nl*.5+.5)*.16+bk)+amb*(.55+.45*n.y);
 gl_FragColor=vec4(tone(fogIt(c*li,vP)),1.); }`;
const GV = `attribute vec4 a; attribute vec4 b; varying vec3 vC,vP; varying float vT; uniform vec3 cam; uniform float time,R; void main(){ float d=distance(a.xz,cam.xz); float s=a.w*(1.-smoothstep(R*.6,R,d)); float c=cos(b.w),n=sin(b.w); vec3 p=position; p.xz=mat2(c,n,-n,c)*p.xz*mix(1.,.40,smoothstep(.7,.9,a.w)); float t=p.y; vec2 w=vec2(sin(time*1.7+a.x*.35+a.z*.2),cos(time*1.3+a.z*.3))*.14*t*t; p.xz+=w; p*=s; p+=a.xyz; vP=p; vT=t; vC=b.rgb; gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); }`;
const GF = COMMON + `varying vec3 vC,vP; varying float vT; void main(){ vec3 V=normalize(cam-vP); vec3 c=vC*(.38+.85*vT); float bk=pow(max(dot(-V,sun),0.),2.)*.5*vT; c*=sunC*(.18+.62*max(sun.y,0.)+bk)+amb*(.5+.4*vT); gl_FragColor=vec4(tone(fogIt(c,vP)),1.); }`;
const RV = `attribute vec4 a; attribute vec4 b; varying vec3 vP,vN,vL; uniform vec3 cam; uniform float R; void main(){ float d=distance(a.xz,cam.xz), s=a.w*(1.-smoothstep(R*.8,R,d)); float c=cos(b.w),n=sin(b.w); mat2 m=mat2(c,n,-n,c); vec3 p=position*vec3(1.,b.x,b.y), q=normal/vec3(1.,b.x,b.y); p.xz=m*p.xz; q.xz=m*q.xz; vN=normalize(q); vL=position*a.w+a.x; vP=p*s+a.xyz; gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.); }`;
const RF = COMMON + `uniform sampler2DArray det; varying vec3 vP,vN,vL; void main(){ vec3 n=normalize(vN),a=abs(n); a*=a; a*=a; a/=a.x+a.y+a.z; vec3 t=texture(det,vec3(vL.xz*.3,2.)).rgb*a.y+texture(det,vec3(vL.zy*.3,2.)).rgb*a.x+texture(det,vec3(vL.xy*.3,2.)).rgb*a.z; t=mix(t,vec3(dot(t,vec3(.33)))*vec3(1.05,1.,.93),.5); t=mix(t,texture(det,vec3(vP.xz*.5,1.)).rgb*.7,smoothstep(.72,.95,n.y)*.35); float L=dot(t,vec3(.33)); n=normalize(n-(normalize(dFdx(vP))*dFdx(L)+normalize(dFdy(vP))*dFdy(L))*2.); vec3 c=t*(sunC*max(dot(n,sun),0.)+amb*(.55+.45*n.y)); gl_FragColor=vec4(tone(fogIt(c,vP)),1.); }`;

const SEG = 88, LV = [.7, 1.75, 4.4, 11, 27, 68, 170, 420, 800, 1900];
export class WalkView {
  constructor(renderer, noise, mobile) {
    this.r = renderer; this.mobile = mobile; this.scene = new THREE.Scene(); this.cam = new THREE.PerspectiveCamera(62, 1, .15, 400); this.p = { x: 0, z: 0, y: 0, yaw: 0, pitch: 0 }; this.v = { x: 0, z: 0 }; this.in = { x: 0, y: 0, run: false }; this.hour = 10; this.bob = 0; this.crags = []; this.cHole = new THREE.Vector4(1, 1, -1, -1); this.rocky = 0;
    const v = x => ({ value: x }), T = () => v(null);
    this.U = { sun: v(new THREE.Vector3(0, 1, 0)), sunC: v(new THREE.Color()), zen: v(new THREE.Color()), hor: v(new THREE.Color()), amb: v(new THREE.Color()), time: v(0), haze: v(1 / 30000), cam: v(this.cam.position), noise: v(noise), iN: T(), sN: T(), cN: T(), iM: T(), sM: T(), cM: T(), iF: T(), sF: T(), rN: v(new THREE.Vector4()), rM: v(new THREE.Vector4()), rF: v(new THREE.Vector4()), cg0: T(), cg1: T(), cr0: v(new THREE.Vector4()), cr1: v(new THREE.Vector4()), pk: v(new THREE.Vector4()), hasN: v(0), det: T(), treeR: v(mobile ? 480 : 850), gN: T(), gF: T(), rN2: v(new THREE.Vector4()), rF2: v(new THREE.Vector4()), town: v(0), tc: T(), tn: T() };
    this.COMMON = COMMON; this.build();
  }
  mat(vs, fs, extra = {}, o = {}) { return new THREE.ShaderMaterial({ vertexShader: 'precision highp float;\n' + vs, fragmentShader: fs, uniforms: { ...this.U, ...extra }, ...o }); }
  build() {
    const S = this.scene, add = (g, m, order) => { const o = new THREE.Mesh(g, m); o.frustumCulled = false; o.renderOrder = order; S.add(o); return o; };
    this.sky = add(new THREE.SphereGeometry(1, 32, 24), this.mat('varying vec3 vD; void main(){ vD=position; vec4 p=projectionMatrix*mat4(mat3(viewMatrix))*vec4(position,1.); gl_Position=p.xyww; }', SKY, {}, { side: THREE.BackSide, depthWrite: false }), 15);
    const V = SEG + 1, ix = []; for (let j = 0; j < SEG; j++) for (let i = 0; i < SEG; i++) { const a = j * V + i; ix.push(a, a + V, a + 1, a + 1, a + V, a + V + 1); } const idx = new THREE.BufferAttribute(new Uint16Array(ix), 1);
    this.rings = LV.map((s, l) => { const g = new THREE.BufferGeometry(); g.setIndex(idx); for (const n of ['position', 'nrm']) { const b = new THREE.BufferAttribute(new Float32Array(V * V * 3), 3); b.setUsage(THREE.DynamicDrawUsage); g.setAttribute(n, b); } const hole = new THREE.Vector4(1, 1, -1, -1); return { s, l, g, hole, cx: 1e9, cz: 1e9, mesh: add(g, this.mat(TV, TF, { hole: { value: hole }, detOn: { value: l < 6 ? 1 : 0 } }), 10 - l * .1) }; });
    { const p = [0, 0, 0], i = [], n = 72; let k = 1; const rs = []; for (let r = 3; r < 100000; r *= 1.24) rs.push(r); rs.forEach((r, a) => { for (let q = 0; q < n; q++) { const t = (q + (a % 2) * .5) / n * 6.283185; p.push(Math.sin(t) * r, 0, Math.cos(t) * r); const q1 = (q + 1) % n, A = k + a * n + q, B = k + a * n + q1; if (a === 0) i.push(0, A, B); else { const C = A - n, D = B - n; i.push(C, A, B, C, B, D); } } }); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(i); this.sea = add(g, this.mat('uniform float time;' + SV, SF, {}, { transparent: true, side: THREE.DoubleSide }), 20); }
    const inst = (g, n, m, order) => { const q = new THREE.InstancedBufferGeometry(); q.index = g.index; for (const k in g.attributes) q.setAttribute(k, g.attributes[k]); for (const k of ['a', 'b']) { const b = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4); b.setUsage(THREE.DynamicDrawUsage); q.setAttribute(k, b); } q.instanceCount = 0; const o = add(q, m, order); o.cap = n; return o; };
    const quad = new THREE.BufferGeometry(); quad.setAttribute('position', new THREE.Float32BufferAttribute([-.5, 0, 0, .5, 0, 0, .5, 1, 0, -.5, 1, 0], 3)); quad.setIndex([0, 1, 2, 0, 2, 3]);
    this.trees = inst(quad, this.mobile ? 12000 : 26000, this.mat(BV, BF, { R: this.U.treeR }, { side: THREE.DoubleSide }), 5);
    const gp = [], gi = []; for (let b = 0; b < 14; b++) { const an = b * 2.4, r = .04 + .42 * hash(b, 1), x = Math.cos(an) * r, z = Math.sin(an) * r, le = .16 + .3 * hash(b, 2), h = .55 + .45 * hash(b, 3), dx = Math.cos(an) * le, dz = Math.sin(an) * le, wx = -Math.sin(an) * .017, wz = Math.cos(an) * .017, k = gp.length / 3; for (const [t, w] of [[0, 1], [.5, .75], [1, 0]]) { const y = h * t * (1 - .15 * t), bx = x + dx * t * t, bz = z + dz * t * t; gp.push(bx - wx * w, y, bz - wz * w); if (w) gp.push(bx + wx * w, y, bz + wz * w); } gi.push(k, k + 1, k + 2, k + 1, k + 3, k + 2, k + 2, k + 3, k + 4); }
    const gg = new THREE.BufferGeometry(); gg.setAttribute('position', new THREE.Float32BufferAttribute(gp, 3)); gg.setIndex(gi); this.gR = this.mobile ? 17 : 26; this.grass = inst(gg, this.mobile ? 6500 : 14000, this.mat(GV, GF, { R: { value: this.gR } }, { side: THREE.DoubleSide }), 4);
    const ro = new THREE.IcosahedronGeometry(1, 3), rp = ro.attributes.position; for (let i = 0; i < rp.count; i++) { const x = rp.getX(i), y = rp.getY(i), z = rp.getZ(i); let k = .72 + .42 * nz(x * 1.3 + 9, y * 1.3 + z * 1.7 + 5) + .16 * nz(x * 3.1 + 4, z * 3.3 + y * 2.9 + 7); const f = Math.max(Math.abs(x), Math.abs(y), Math.abs(z)); k *= lerp(1, .86 / f, .55); rp.setXYZ(i, x * k, y * k, z * k); } ro.computeVertexNormals(); { const nn = ro.attributes.normal, M2 = new Map(), ky = i => `${rp.getX(i).toFixed(3)},${rp.getY(i).toFixed(3)},${rp.getZ(i).toFixed(3)}`; for (let i = 0; i < rp.count; i++) { const k = ky(i), a = M2.get(k) || [0, 0, 0]; a[0] += nn.getX(i); a[1] += nn.getY(i); a[2] += nn.getZ(i); M2.set(k, a); } for (let i = 0; i < rp.count; i++) { const a = M2.get(ky(i)), l = Math.hypot(...a) || 1; nn.setXYZ(i, a[0] / l, a[1] / l, a[2] / l); } } this.rocks = inst(ro, this.mobile ? 350 : 900, this.mat(RV, RF, { R: { value: 130 } }), 3);
  }
  async assets() {
    if (this.det) return this.det;
    return this.det = (async () => {
      const load = async u => { const r = await fetch(BASE + u); if (!r.ok) throw new Error(u); return createImageBitmap(await r.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }); };
      const [g, c, n] = await Promise.all(['ground.webp', 'trees.webp', 'trees_n.webp'].map(load));
      const s = g.width, L = g.height / s, cv = document.createElement('canvas'); cv.width = s; cv.height = g.height; const x = cv.getContext('2d', { willReadFrequently: true }); x.drawImage(g, 0, 0); const t = new THREE.DataArrayTexture(new Uint8Array(x.getImageData(0, 0, s, g.height).data.buffer), s, s, L); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; this.U.det.value = t;
      this.U.tc.value = this.tex(c, true); this.U.tn.value = this.tex(n, false);
    })().catch(e => { this.det = null; throw e; });
  }
  tex(img, srgb) { const t = new THREE.Texture(img); t.flipY = false; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 4; t.needsUpdate = true; return t; }
  shore(g, cell) { // 피복 자료에는 물이지만 고도로는 비탈인 해안 바위를 바로잡는다
    const { w, h, H, L } = g, e = Math.max(1, Math.round(28 / cell)), D = [2, 5].map(k => Math.max(k, Math.round(k * 32 / cell))), fix = []; for (let j = e; j < h - e; j++) for (let i = e; i < w - e; i++) { const q = j * w + i; if (L[q] !== 1 || H[q] < M.off + 1 || H[q] > M.off + 60) continue; if (Math.hypot(H[q + e] - H[q - e], H[q + e * w] - H[q - e * w]) / (2 * e * cell) < .05) continue; let sea = 0; for (const d of D) for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1], [.7, .7], [-.7, .7], [.7, -.7], [-.7, -.7]]) { const x = i + Math.round(a * d), y = j + Math.round(b * d); if (x >= 0 && y >= 0 && x < w && y < h && L[y * w + x] === 0) sea = 1; } if (sea) fix.push(q); } for (const q of fix) L[q] = 6; return g;
  }
  soften(g) { // 정수 양자화 완화
    const { w, h, H, scale } = g, A = new Float32Array(w * h), B = new Float32Array(w * h), k = 1 / scale; for (let j = 0, q = 0; j < h; j++) for (let i = 0; i < w; i++, q++) A[q] = (H[q] * 2 + H[i ? q - 1 : q] + H[i < w - 1 ? q + 1 : q]) * .25 * k; for (let j = 0, q = 0; j < h; j++) for (let i = 0; i < w; i++, q++) B[q] = (A[q] * 2 + A[j ? q - w : q] + A[j < h - 1 ? q + w : q]) * .25; g.H = B; g.scale = 1; return g;
  }
  maps(g, cell, n, m) { // 경사·해발·호수 / 피복 텍스처
    const S = new Uint8Array(n * m * 4), C = new Uint8Array(n * m * 4), { w, h, H, L } = g, kx = (w - 1) / n, ky = (h - 1) / m, e = s => clamp(128 + 127 * Math.sign(s) * Math.sqrt(Math.min(1, Math.abs(s) / 2)), 0, 255);
    for (let j = 0, q = 0; j < m; j++) for (let i = 0; i < n; i++, q += 4) {
      const x = Math.min(w - 2, Math.max(1, (i + .5) * kx | 0)), y = Math.min(h - 2, Math.max(1, (j + .5) * ky | 0)), p = y * w + x, f = 2 * cell;
      S[q] = e((H[p + 1] - H[p - 1] + H[p + w + 1] - H[p + w]) / (1.5 * f)); S[q + 1] = e((H[p + w] - H[p - w] + H[p + w + 1] - H[p + 1]) / (1.5 * f)); S[q + 2] = clamp(128 + ((H[p] + H[p + 1] + H[p + w] + H[p + w + 1]) / 4 - M.off) * 6, 0, 255);
      let la = 0, a = 0, b = 0, c = 0, d = 0; for (const o of [p, p + 1, p + w, p + w + 1, p - 1, p - w]) { const l = L[o]; if (l === 1) la += 42; else if (l === 2) a += 42; else if (l === 3 || l === 7) b += 42; else if (l === 4) c += 42; else if (l === 5) { b += 20; d += 12; } else if (l === 6) d += 42; } S[q + 3] = la; C[q] = a; C[q + 1] = b; C[q + 2] = c; C[q + 3] = d;
    }
    const t = d => { const t = new THREE.DataTexture(d, n, m); t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t; }; return [t(S), t(C)];
  }
  async load(place, prog) {
    this.unload(); this.rocky = place.rock ? 1 : 0; this.bare = !!place.bare; this.reed = !!place.reed; const old = place.era, { lat, lon } = place, U = this.U; let done = 0, tot = 24; const step = () => prog(Math.min(1, ++done / tot)); const yieldUI = () => new Promise(r => setTimeout(r));
    this.u0 = lon2u(lon); this.v0 = lat2v(lat); this.S = CIRC * Math.cos(lat * Math.PI / 180); const rect = (r, g) => r.set((g.u0 - this.u0) * this.S, (g.v0 - this.v0) * this.S, 1 / (g.du * this.S), 1 / (g.dv * this.S));
    const as = this.assets().then(step);
    // 원경
    if (!this.far) { const im = await ask({ type: 'img', i: 'over.webp', ...(this.mobile ? { px: 1280, py: 1536 } : {}) }); this.far = new Grid(over.w, over.h, over.H, over.L, over.u0, over.v0, over.du, over.dv); this.soften(this.far); [U.sF.value] = this.maps(this.far, over.du * this.S / (over.w - 1), 1280, 1536); U.iF.value = this.tex(im.img, true); } step();
    rect(U.rF.value, this.far);
    // 중경: z10 타일 3×3
    const n10 = 1024, cx = Math.floor(this.u0 * n10), cy = Math.floor(this.v0 * n10), q = this.mobile ? 640 : 1024, cv = document.createElement('canvas'); cv.width = cv.height = q * 3; const ctx = cv.getContext('2d'); ctx.fillStyle = '#26424f'; ctx.fillRect(0, 0, q * 3, q * 3);
    const K = 512, w = K * 3 + 1, H = new Float32Array(w * w), L = new Uint8Array(w * w), cache = new Map();
    await Promise.all([...Array(9)].map(async (_, t) => { const i = t % 3, j = t / 3 | 0, x = cx - 1 + i, y = cy - 1 + j, s = source(10, x, y), key = askKey(s.fx, s.fy), hu = `h${s.f}/${s.fx}_${s.fy}.png`;
      if (!cache.has(hu)) cache.set(hu, ask({ type: 'grid', h: hu }, key)); const c = Math.round(s.iw * s.sub.w), [g, im] = await Promise.all([cache.get(hu), ask({ type: 'img', i: `i${s.f}/${s.fx}_${s.fy}.webp`, crop: [Math.round(s.iw * s.sub.x), Math.round(s.iw * s.sub.y), c, c], px: q }, key)]); ctx.drawImage(im.img, i * q, j * q); im.img.close();
      const n = (g.w - 1) * s.sub.w, X0 = (g.w - 1) * s.sub.x, Y0 = (g.h - 1) * s.sub.y; for (let b = 0; b <= K; b++) { const yy = Math.min(g.h - 1.001, Y0 + b / K * n), y0 = yy | 0, fy = yy - y0; for (let a = 0; a <= K; a++) { const xx = Math.min(g.w - 1.001, X0 + a / K * n), x0 = xx | 0, fx = xx - x0, p = y0 * g.w + x0, o = (j * K + b) * w + i * K + a; H[o] = (g.H[p] * (1 - fx) + g.H[p + 1] * fx) * (1 - fy) + (g.H[p + g.w] * (1 - fx) + g.H[p + g.w + 1] * fx) * fy; L[o] = g.L[Math.round(yy) * g.w + Math.round(xx)]; } } step(); step(); }));
    this.mid = this.soften(new Grid(w, w, H, L, (cx - 1) / n10, (cy - 1) / n10, 3 / n10, 3 / n10)); await yieldUI();
    if (old) { const c = 3 / n10 * this.S / (w - 1); rustic(this.mid, ctx, q * 3, old.year < 1395 ? null : old.R.city.w, old.seatsNear(this.u0, this.v0, 6000 / this.S).map(([u, v]) => [Math.round((u - this.mid.u0) / this.mid.du * (w - 1)), Math.round((v - this.mid.v0) / this.mid.dv * (w - 1)), Math.round(850 / c)])); }
    this.shore(this.mid, 3 / n10 * this.S / (w - 1)); const mt = this.mobile ? 1024 : 1536; [U.sM.value, U.cM.value] = this.maps(this.mid, 3 / n10 * this.S / (w - 1), mt, mt); U.iM.value = this.tex(cv, true); this.midCanvas = cv; rect(U.rM.value, this.mid); step(); await yieldUI();
    // 근경: 명소 고해상 자료
    this.near = null; U.hasN.value = 0; let sp = null, sd = 1e9; for (const id in M.spots) { const [x, y] = M.spots[id], k = 8192, m = .35 / k, d = Math.hypot(this.u0 - (x + 2) / k, this.v0 - (y + 2) / k); if (d < sd && this.u0 > x / k + m && this.u0 < (x + 4) / k - m && this.v0 > y / k + m && this.v0 < (y + 4) / k - m) { sp = { id, x, y }; sd = d; } }
    await this.loadCrags();
    if (sp) { const k = 8192, [g, im] = await Promise.all([ask({ type: 'grid', h: `spots/${sp.id}.png` }, 1), ask({ type: 'img', i: `spots/${sp.id}.webp` }, 2)]); this.near = this.soften(new Grid(g.w, g.h, g.H, g.L, sp.x / k, sp.y / k, 4 / k, 4 / k, 2)); const o = this.near; let pic = im.img; if (old) { pic = document.createElement('canvas'); pic.width = pic.height = im.img.width; const c = pic.getContext('2d'); c.drawImage(im.img, 0, 0); rustic(o, c, pic.width, old.year < 1395 ? null : old.R.city.w, []); im.img.close(); } this.shore(o, o.du * this.S / (o.w - 1)); [U.sN.value, U.cN.value] = this.maps(o, o.du * this.S / (o.w - 1), 1024, 1024); U.iN.value = this.tex(pic, true); U.hasN.value = 1; rect(U.rN.value, o); } else { U.sN.value = U.sM.value; U.cN.value = U.cM.value; U.iN.value = U.iM.value; }
    step(); await as; await yieldUI(); if (old) { this.town = new Town(this, old, this.mobile); this.town.open(place); } this.spawn(place); done = tot; prog(1);
  }
  // 암봉 정밀 지형(2.5m): 가까운 두 곳까지. 바위가 있는 구획만 따로 그리고 그 자리의 성긴 격자는 아래로 내려 틈 없이 겹친다
  async loadCrags() {
    const L = Object.entries(M.crags || {}).map(([id, [u, v, d]]) => ({ id, u, v, d, D: Math.hypot(u + d / 2 - this.u0, v + d / 2 - this.v0) * this.S })).filter(c => c.D < 9500).sort((a, b) => a.D - b.D).slice(0, 2);
    const G = await Promise.all(L.map((c, i) => ask({ type: 'grid', h: `crag/${c.id}.png` }, i)));
    G.forEach((g, n) => { const c = L[n], H = new Float32Array(g.H.length), T = g.w - 1, bk = 32, B = T / bk, on = new Uint8Array(B * B); for (let i = 0; i < H.length; i++) H[i] = g.H[i] / 20 - 200 + M.off; const G = new Grid(g.w, g.h, H, g.L, c.u, c.v, c.d, c.d);
      for (let j = 0; j < g.h; j++) for (let i = 0; i < g.w; i++) if (g.L[j * g.w + i] > 40) { for (const a of [i - 6, i + 6]) for (const b of [j - 6, j + 6]) if (a >= 0 && b >= 0 && a < T && b < T) on[(b / bk | 0) * B + (a / bk | 0)] = 1; }
      G.on = on; G.B = B; G.cell = c.d * this.S / T; G.x0 = (c.u - this.u0) * this.S; G.z0 = (c.v - this.v0) * this.S; this.crags.push(G);
      const m = 512, D = new Uint8Array(m * m * 4); for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) { const q = (j * m + i) * 4; D[q] = g.L[(j * 2 + 1) * g.w + i * 2 + 1]; D[q + 1] = on[(j / 16 | 0) * B + (i / 16 | 0)] * 255; } const t = new THREE.DataTexture(D, m, m); t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true; this.U['cg' + n].value = t; this.U['cr' + n].value.set(G.x0, G.z0, 1 / (T * G.cell), 1 / (T * G.cell)); this.cragMesh(G, n || c.D > 2500 ? 4 : 2); });
  }
  cragMesh(G, st) {
    G.mesh = new THREE.Group(); const m = this.mat(TV, TF, { hole: { value: this.cHole }, detOn: { value: 1 } }, { side: THREE.DoubleSide }); for (let b = 0; b < G.B; b += 4) for (let a = 0; a < G.B; a += 4) this.cragPart(G, st, a, b, m); this.scene.add(G.mesh);
  }
  cragPart(G, st, a0, b0, mat) { // 화면 밖 조각은 그리지 않도록 나눈다
    const { w, H, B, on, cell, x0, z0 } = G, q = 32 / st, V = q + 1, P = [], Q = [], I = [], at = (i, j) => H[clamp(j, 0, w - 1) * w + clamp(i, 0, w - 1)] - M.off;
    for (let b = b0; b < b0 + 4; b++) for (let a = a0; a < a0 + 4; a++) { if (!on[b * B + a]) continue; const k = P.length / 3; for (let j = 0; j < V; j++) for (let i = 0; i < V; i++) { const X = a * 32 + i * st, Z = b * 32 + j * st, e = st / 2; P.push(x0 + X * cell, at(X, Z), z0 + Z * cell); Q.push(at(X - e, Z) - at(X + e, Z), 2 * e * cell, at(X, Z - e) - at(X, Z + e)); }
      for (let j = 0; j < q; j++) for (let i = 0; i < q; i++) { const p = k + j * V + i; I.push(p, p + V, p + 1, p + 1, p + V, p + V + 1); }
      for (const [dx, dz, f] of [[0, -1, i => i], [0, 1, i => q * V + q - i], [-1, 0, i => (q - i) * V], [1, 0, i => i * V + q]]) { if (on[(b + dz) * B + a + dx] && a + dx >= 0 && a + dx < B && b + dz >= 0 && b + dz < B) continue; const s = P.length / 3; for (let i = 0; i <= q; i++) { const o = (k + f(i)) * 3; P.push(P[o], P[o + 1] - 60, P[o + 2]); Q.push(Q[o], Q[o + 1], Q[o + 2]); if (i < q) { const p = k + f(i), r = k + f(i + 1); I.push(p, r, s + i, r, s + i + 1, s + i); } } } }
    if (!I.length) return; const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('nrm', new THREE.Float32BufferAttribute(Q, 3)); g.setIndex(new THREE.BufferAttribute(new Uint32Array(I), 1)); g.computeBoundingSphere(); g.boundingSphere.radius += 12;
    const o = new THREE.Mesh(g, mat); o.renderOrder = 9.75; G.mesh.add(o);
  }
  rockAt(u, v) { for (const c of this.crags) if (c.has(u, v)) return c.lc(u, v) / 255; return 0; }
  onCrag(x, z) { for (const c of this.crags) { const i = Math.floor((x - c.x0) / c.cell / 32), j = Math.floor((z - c.z0) / c.cell / 32); if (i >= 0 && j >= 0 && i < c.B && j < c.B && c.on[j * c.B + i]) return true; } return false; }
  unload() { this.town?.dispose(); this.town = null; for (const c of this.crags) { this.scene.remove(c.mesh); for (const o of c.mesh.children) { o.geometry.dispose(); o.material.dispose(); } } this.crags = []; for (const n of [0, 1]) { this.U['cg' + n].value?.dispose(); this.U['cg' + n].value = null; this.U['cr' + n].value.set(0, 0, 0, 0); } const U = this.U; const s = new Set([U.sN, U.cN, U.iN, U.sM, U.cM, U.iM].map(u => u.value)); s.forEach(t => { if (t) { t.dispose(); t.image?.close?.(); } }); for (const u of [U.sN, U.cN, U.iN, U.sM, U.cM, U.iM]) u.value = null; this.near = this.mid = this.midCanvas = null; }
  base(x, z) {
    const u = this.u0 + x / this.S, v = this.v0 + z / this.S; for (const c of this.crags) if (c.has(u, v)) { const e = Math.min(u - c.u0, c.u0 + c.du - u, v - c.v0, c.v0 + c.dv - v) / (c.du * .04); if (e >= 1) return c.spl(u, v); return lerp(this.coarse(u, v), c.spl(u, v), e); } return this.coarse(u, v);
  }
  coarse(u, v) {
    let h, m = this.mid, a = m.has(u, v) ? clamp(Math.min(u - m.u0, m.u0 + m.du - u, v - m.v0, m.v0 + m.dv - v) / (m.du * .03), 0, 1) : 0;
    const nr = this.near; let b = nr && nr.has(u, v) ? clamp(Math.min(u - nr.u0, nr.u0 + nr.du - u, v - nr.v0, nr.v0 + nr.dv - v) / (nr.du * .04), 0, 1) : 0;
    if (b >= 1) return nr.spl(u, v); h = a >= 1 ? m.spl(u, v) : a > 0 ? lerp(this.far.lin(u, v), m.spl(u, v), a) : this.far.lin(u, v); return b > 0 ? lerp(h, nr.spl(u, v), b) : h;
  }
  lc(x, z) { const u = this.u0 + x / this.S, v = this.v0 + z / this.S; if (this.crags.length && this.rockAt(u, v) > .45) return 6; const g = this.near && this.near.has(u, v) ? this.near : this.mid.has(u, v) ? this.mid : this.far; return g.lc(u, v); }
  wet(x, z) { // 화면에 물로 보이는 곳인가. 물 그리는 식과 같은 기준을 쓴다
    if (this.base(x, z) < 1.5 && this.relief(x, z, .7) < .04) return true; const u = this.u0 + x / this.S, v = this.v0 + z / this.S, g = this.near && this.near.has(u, v) ? this.near : this.mid.has(u, v) ? this.mid : this.far, w = g.w, [X, Y] = g.xy(u, v), i = clamp(Math.floor(X - .5), 1, w - 3), j = clamp(Math.floor(Y - .5), 1, g.h - 3), a = clamp(X - .5 - i, 0, 1), b = clamp(Y - .5 - j, 0, 1), L = p => { let n = 0; for (const o of [p, p + 1, p + w, p + w + 1, p - 1, p - w]) if (g.L[o] === 1) n++; return n / 6; }, q = j * w + i;
    return lerp(lerp(L(q), L(q + 1), a), lerp(L(q + w), L(q + w + 1), a), b) > .5;
  }
  height(x, z, s = .7) { const h = this.relief(x, z, s); return this.town && s < 12 ? this.town.grade(x, z, h) : h; }
  relief(x, z, s) { // 원자료 + 실제 걸을 때의 미세기복. s: 격자 간격(그보다 작은 기복은 생략)
    let h = this.base(x, z); if (s > 60 || h < -2) return h; const e = 14, gx = this.base(x + e, z) - h, gz = this.base(x, z + e) - h, sl = Math.sqrt(gx * gx + gz * gz) / e; if (sl < .004 && this.lc(x, z) === 1) return h;
    const k = smooth(.4, 5, h), r = Math.max(smooth(.55, 1.15, sl), this.rocky * smooth(.22, .62, sl)), q = k * smooth(.004, .06, sl); let d = 0; if (s < 14) d += (nz(x / 23, z / 23) - .5) * 1.1 * (.35 + q); if (s < 5) d += (nz(x / 6.1 + 9, z / 6.1) - .5) * .42; if (s < 2) d += (nz(x / 1.7, z / 1.7 + 5) - .5) * .10;
    const ck = this.crags.length ? this.rockAt(this.u0 + x / this.S, this.v0 + z / this.S) : 0; if (ck > .02) { const f = ck / (1 + sl * .5); if (s < 14) d += f * (ridge(x / 11 + 2, z / 11) - .5) * 1.7; if (s < 5) d += f * (nz(x / 3.7 + 7, z / 3.7) - .5) * .6; }
    const r1 = r * (1 - ck); if (r1 > 0) { const r = r1; if (s < 40) d += r * (ridge(x / 71 + 3, z / 71) - .5) * 13; if (s < 14) d += r * (ridge(x / 21, z / 21 + 8) - .5) * 6; if (s < 5) d += r * (ridge(x / 6.5 + 2, z / 6.5) - .5) * 1.7; } return h + d * k;
  }
  ring(R, cx, cz) {
    const V = SEG + 1, P = V + 2, s = R.s, h = this.tmp || (this.tmp = new Float32Array(P * P)), x0 = cx - SEG / 2 * s, z0 = cz - SEG / 2 * s; for (let j = 0, q = 0; j < P; j++) for (let i = 0; i < P; i++, q++) h[q] = this.height(x0 + (i - 1) * s, z0 + (j - 1) * s, s);
    const nx = LV[R.l + 1], fine = R.l === 2 && this.crags.length; if (nx) { const C = new Map(), H = (i, j) => { const k = i * 100003 + j; let v = C.get(k); if (v === undefined) C.set(k, v = this.height(i * nx, j * nx, nx)); return v; }, B = 12; for (let j = 0; j < P; j++) for (let i = 0; i < P; i++) { const e = Math.min(i, j, P - 1 - i, P - 1 - j) - 1; if (e >= B) { if (j > B && j < P - 1 - B && i === B + 1) i = P - 2 - B; continue; } const x = (x0 + (i - 1) * s) / nx, z = (z0 + (j - 1) * s) / nx, a = Math.floor(x), b = Math.floor(z); if (fine && this.onCrag(x * nx, z * nx)) { h[j * P + i] = lerp(this.base(x * nx, z * nx), h[j * P + i], clamp((e - 2) / (B - 2), 0, 1)); continue; } const f = x - a, g = z - b, p = H(a + 1, b), q = H(a, b + 1), c = f + g < 1 ? H(a, b) * (1 - f - g) + p * f + q * g : H(a + 1, b + 1) * (f + g - 1) + q * (1 - f) + p * (1 - g); h[j * P + i] = lerp(c, h[j * P + i], clamp((e - 2) / (B - 2), 0, 1)); } }
    const sink = R.l > 2 && this.crags.length ? s * .8 : 0, p = R.g.attributes.position, n = R.g.attributes.nrm, A = p.array, D = n.array; for (let j = 0, q = 0; j < V; j++) for (let i = 0; i < V; i++, q += 3) { const o = (j + 1) * P + i + 1; A[q] = x0 + i * s; A[q + 1] = sink && this.onCrag(x0 + i * s, z0 + j * s) ? h[o] - sink : h[o]; A[q + 2] = z0 + j * s; D[q] = h[o - 1] - h[o + 1]; D[q + 1] = 2 * s; D[q + 2] = h[o - P] - h[o + P]; } p.needsUpdate = n.needsUpdate = true; R.cx = cx; R.cz = cz;
    const o = this.rings[R.l + 1]; if (o) { const m = s * .05, e = SEG / 2 * s; o.hole.set(cx - e + m, cz - e + m, cx + e - m, cz + e - m); if (R.l === 2) this.cHole.set(cx - e + s, cz - e + s, cx + e - s, cz + e - s); }
  }
  follow(all) { let n = 0; for (const R of this.rings) { const g = R.s * 4, m = R.s * SEG * .09, x = this.p.x, z = this.p.z; if (all || Math.abs(x - R.cx) > Math.max(g, m) || Math.abs(z - R.cz) > Math.max(g, m)) { const nx = LV[R.l + 1] || R.s; this.ring(R, Math.round(x / g) * g, Math.round(z / g) * g); if (!all && ++n >= 2) return; } } }
  spawn(pl) {
    const p = this.p; p.x = p.z = 0; if (pl.peak) { let b = -1e9; for (let r = 0; r <= (pl.snap || 260); r += 9) for (let a = 0; a < 6.28; a += r ? Math.min(.8, 9 / r) : 7) { const x = Math.cos(a) * r, z = Math.sin(a) * r, h = this.base(x, z) - r * .01; if (h > b) { b = h; p.x = x; p.z = z; } } }
    else { for (let r = 0; r < 6000 && (this.base(p.x, p.z) < 1.6 || this.lc(p.x, p.z) < 2); r += 12) { const a = r * .37; p.x = Math.cos(a) * r; p.z = Math.sin(a) * r; } }
    const inTown = this.town && !pl.free && this.town.spawn(p); if (this.town && !inTown) for (let r = 0; r < 120 && this.town.hit(p.x, p.z); r += 3) { p.x += Math.cos(r) * r * .4; p.z += Math.sin(r) * r * .4; }
    this.U.pk.value.set(p.x, p.z, pl.rock ? 150 : 48, pl.peak ? (pl.rock ? (this.rockAt(this.u0 + p.x / this.S, this.v0 + p.z / this.S) > .4 ? .5 : 1) : .55) : 0);
    this.home = { x: p.x, z: p.z, r: pl.peak ? (pl.rock ? 46 : 34) : pl.view ? 30 : 10 };
    { const a = (pl.look || 0) * Math.PI / 180; Object.assign(this.home, { lx: Math.sin(a), lz: -Math.cos(a), cone: !!(pl.peak || pl.view), cr: pl.view || 260 }); if (pl.shore) { let q = 0; while (q < 1500 && this.base(p.x + this.home.lx * q, p.z + this.home.lz * q) > 1.2) q += 6; if (q < 1500) { q = Math.max(0, q - pl.shore); p.x += this.home.lx * q; p.z += this.home.lz * q; this.home.x = p.x; this.home.z = p.z; } } }
    if (pl.peak) { const a = (pl.look || 0) * Math.PI / 180, dx = Math.sin(a), dz = -Math.cos(a), h0 = this.base(p.x, p.z); const f = q => this.base(p.x + dx * q, p.z + dz * q); let q = 0, bs = -1e9; for (let i = 0; i <= (pl.rim || 60); i += 3) { const hh = f(i); if (h0 - hh > (pl.rim ? 30 : 9)) break; const sc = hh - f(i + 70) - i * .06; if (sc > bs) { bs = sc; q = i; } } p.x += dx * q; p.z += dz * q; }
 if (!inTown) { p.yaw = -(pl.look || 0) * Math.PI / 180; p.pitch = pl.pitch ?? (pl.peak ? -.10 : -.03); } if (this.town) { this.town.refresh(p.x, p.z); while (this.town.queue.length) this.town.step(); this.town.refill(p.x, p.z); this.setHour(this.hour); this.town.paint(this.town.near); this.town.paint(this.town.far); } p.y = p.ground = this.height(p.x, p.z); this.v.x = this.v.z = 0; this.follow(true); this.jobs = null; this.tx = this.gx = 1e9; for (const g of [this.plant(), this.tuft()]) { let q; do q = g.next(); while (!q.done); q.value(); } this.job = null; this.setHour(this.hour);
  }
  *plant() { // 숲: 토지피복·고도·위도에 따라 수종 배치
    const X = this.p.x, Z = this.p.z, R = this.U.treeR.value, c = 6.4, n = Math.ceil(R / c), A = this.trees.geometry.attributes.a.array.slice(), B = this.trees.geometry.attributes.b.array.slice(), cap = this.trees.cap, ci = Math.round(X / c), cj = Math.round(Z / c), lat = v2lat(this.v0); let k = 0, t = 0;
    const RA = this.rocks.geometry.attributes.a.array.slice(), RB = this.rocks.geometry.attributes.b.array.slice(); let rk = 0;
    for (let r = 0; r <= n && k < cap; r++) for (let q = 0, per = r ? 8 * r : 1; q < per && k < cap; q++) { // 가까운 곳부터 나선형
      let i, j; if (!r) i = j = 0; else { const s = q / (2 * r) | 0, o = q % (2 * r) - r; [i, j] = s === 0 ? [o, -r] : s === 1 ? [r, o] : s === 2 ? [-o, r] : [-r, -o]; } i += ci; j += cj;
      const h1 = hash(i, j, 1), d = r * c, keep = d < 90 ? .92 : lerp(.62, .24, Math.sqrt(clamp((d - 90) / (R - 90), 0, 1))); if ((++t & 1023) === 0) yield;
      const x = (i + hash(i, j, 2) * .9) * c, z = (j + hash(i, j, 3) * .9) * c; if (this.town && this.town.tree(x, z)) continue;
      if (d < 130 && rk < this.rocks.cap && h1 > .60) { const l = this.lc(x, z), b = this.base(x, z); if (b > .3 && l !== 1) { const sl = (Math.abs(this.base(x + 8, z) - b) + Math.abs(this.base(x, z + 8) - b)) / 8, pr = (l === 6 ? (b < 14 ? .015 : .5) : .05) + smooth(.5, 1.3, sl) * .35 + (b < 6 ? this.rocky * .3 : 0) + (Math.hypot(x - this.home.x, z - this.home.z) < 60 && this.home.r > 20 ? .10 + this.rocky * .16 : 0) + smooth(1000, 1700, b) * .22; if (sl < 1.5 && hash(i, j, 8) < pr) { const s = .25 + 1.5 * hash(i, j, 9) ** 3 + (sl > .8 ? .5 : 0); RA.set([x, this.height(x, z) + s * .12, z, s], rk * 4); RB.set([.55 + .4 * hash(i, j, 10), .7 + .5 * hash(i, j, 11), 0, hash(i, j, 12) * 6.28], rk * 4); rk++; } } }
      const ho = this.home, vh = ho.cr > 260 ? Math.hypot(x - ho.x, z - ho.z) : 1e9, vw = vh < ho.cr ? smooth(.45, .75, ((x - ho.x) * ho.lx + (z - ho.z) * ho.lz) / vh) : 0; if (h1 > Math.max(keep, vw * .9)) continue; const l = this.lc(x + (hash(i, j, 14) - .5) * 14, z + (hash(i, j, 15) - .5) * 14); let den = this.bare ? 0 : l === 2 ? .95 : l === 3 ? .10 : l === 5 ? .05 : l === 4 ? .015 : l === 6 ? .02 : 0; if (!den || hash(i, j, 4) > den) continue; { const hx = x - this.home.x, hz = z - this.home.z, hd = Math.hypot(hx, hz); if (hd < this.home.r || (this.home.cone && hd < Math.min(260, this.home.cr > 260 ? 90 : 260) && (hx * this.home.lx + hz * this.home.lz) / hd > .78)) continue; }
      const b = this.base(x, z); if (b < 2.2) continue; const sl = Math.hypot(this.base(x + 8, z) - b, this.base(x, z + 8) - b) / 8; if (sl > 1.25 || (sl > .85 && hash(i, j, 5) < .6)) continue;
      const tl = 1650 - (lat - 37.5) * 45 + (nz(x / 90, z / 90) - .5) * 260; if (b > tl + 420) continue; const alp = smooth(tl - 260, tl + 150, b), cold = smooth(700, 1450, b + (lat - 37) * 130), g = nz(x / 70 + 3, z / 70), h7 = hash(i, j, 7);
      let ty = h7 < cold * .55 ? 2 : (g * .8 + h7 * .4 + (b < 60 ? .12 : 0) + (sl > .6 ? .15 : 0)) > .66 ? 0 : h7 > .5 ? 1 : 3; let s = (ty === 2 ? 11 : ty === 0 ? 11.5 : 10) * (.7 + .6 * hash(i, j, 6)) * lerp(1, .26, alp); if (l !== 2) s *= .6; s *= lerp(1, .5, vw); /* 바위를 가리지 않는 낮은 숲 */
      if (l === 2) s *= 1 + .55 * smooth(90, R * .8, d);
      const y = d < 260 ? this.height(x, z) : b; A.set([x, z, h1 * 50, s], k * 4); const w = .82 + .36 * hash(i, j, 13); B.set([ty, w * lerp(.95, 1.12, g), w, y - (d > 260 ? .8 : .12)], k * 4); k++;
    }
    return () => { const put = (o, a, b, c) => { const g = o.geometry.attributes; g.a.array.set(a); g.b.array.set(b); g.a.needsUpdate = g.b.needsUpdate = true; o.geometry.instanceCount = c; o.visible = c > 0; }; put(this.trees, A, B, k); put(this.rocks, RA, RB, rk); this.tx = X; this.tz = Z; };
  }
  *tuft() {
    const X = this.p.x, Z = this.p.z, c = this.mobile ? .40 : .42, R = this.gR, n = Math.ceil(R / c), ci = Math.round(X / c), cj = Math.round(Z / c), ga = this.grass.geometry.attributes, A = ga.a.array.slice(), B = ga.b.array.slice(), cap = this.grass.cap; let k = 0, t = 0;
    for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) { if (i * i + j * j > n * n) continue; if ((++t & 511) === 0) yield; const I = i + ci, J = j + cj, x = (I + hash(I, J, 21)) * c, z = (J + hash(I, J, 22)) * c, l = this.lc(x, z); if (this.town && this.town.bare(x, z) > .25) continue; let p = l === 3 || l === 7 ? .95 : l === 4 ? .85 : l === 2 ? .38 : l === 5 ? .4 : l === 6 ? .10 : 0; if (!p) continue; const pat = nz(x / 5.2, z / 5.2); p *= .45 + pat * 1.25; const b = this.base(x, z), rd = this.reed && b < 9; if (rd) p = pat * 1.5 - .12; if (hash(I, J, 23) > p || k >= cap) continue; if (b < (rd ? .5 : 3 + pat * 3)) continue; const e = 6, sl = Math.hypot(this.base(x + e, z) - b, this.base(x, z + e) - b) / e; if (sl > .8) continue;
      const v = hash(I, J, 24), dry = rd ? .75 + pat * .3 : clamp(nz(x / 19, z / 19) * .9 - .15 + smooth(1500, 2100, b) * .4, 0, 1); A.set([x, this.height(x, z) - .03, z, (.20 + .22 * v) * (l === 2 ? .8 : 1.05) * (b > 1600 ? .7 : 1) * (rd ? 4.6 : 1)], k * 4); B.set(rd ? [.15 + v * .05, .135 + v * .035, .062 + v * .02, v * 6.28] : [lerp(.070, .19, dry) + v * .03, lerp(.125, .155, dry) + v * .04, lerp(.028, .060, dry), v * 6.28], k * 4); k++; }
    return () => { ga.a.array.set(A); ga.b.array.set(B); ga.a.needsUpdate = ga.b.needsUpdate = true; this.grass.geometry.instanceCount = k; this.grass.visible = k > 0; this.gx = X; this.gz = Z; };
  }
  setHour(h) {
    this.hour = h; const U = this.U, a = (h - 12.4) / 12 * Math.PI, el = Math.sin(clamp((h - 5.6) / 13.6, -.05, 1.05) * Math.PI) * 1.08 - .02, az = a * 1.18; U.sun.value.set(-Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)).normalize();
    const y = U.sun.value.y, lo = 1 - smooth(.06, .62, y), nt = 1 - smooth(-.06, .10, y), c = (u, d, s, n) => u.value.setRGB(...[0, 1, 2].map(i => lerp(lerp(d[i], s[i], lo), n[i], nt)));
    c(U.sunC, [2.35, 2.18, 1.88], [2.7, 1.25, .50], [.55, .28, .18]); c(U.zen, [.115, .27, .60], [.13, .20, .40], [.03, .05, .13]); c(U.hor, [.50, .66, .86], [.92, .56, .34], [.30, .22, .26]); c(U.amb, [.40, .50, .66], [.36, .33, .42], [.12, .14, .22]); U.haze.value = lerp(1 / 30000, 1 / 19000, lo);
  }
  resize(w, h) { this.w = w; this.h = h; const c = this.cam; c.aspect = w / h; c.fov = clamp(2 * Math.atan(Math.tan(27 * Math.PI / 180) / c.aspect) * 180 / Math.PI, 56, 78); c.updateProjectionMatrix(); }
  run(gen, f) { if (this.job) return; this.job = gen; }
  update(now, dt) {
    const p = this.p, I = this.in, s = Math.min(.1, dt / 1000), sp = I.run ? 13 : 3.4, sy = Math.sin(p.yaw), cy = Math.cos(p.yaw); let mx = I.x, my = I.y; const l = Math.hypot(mx, my); if (l > 1) { mx /= l; my /= l; }
    const vx = (cy * mx - sy * my) * sp, vz = (-sy * mx - cy * my) * sp, k = 1 - Math.exp(-s * 7); this.v.x += (vx - this.v.x) * k; this.v.z += (vz - this.v.z) * k; const v = Math.hypot(this.v.x, this.v.z);
    if (v > .02 && !this.town?.ride) { const try_ = (dx, dz) => { const x = p.x + dx, z = p.z + dz, fl = this.town ? this.town.floor(x, z) : null, on = this.town ? this.town.floor(p.x, p.z) : null, h = fl ?? this.height(x, z), st = Math.hypot(dx, dz) || 1; if (on !== null && fl === null && (this.wet(x, z) || on - h > 1.6)) return false; /* 다리 옆으로 떨어지지 않는다 */ if (fl !== null && on === null && fl - p.ground > 1.3) return false; if (fl === null && this.town && this.town.hit(x, z) && !this.town.hit(p.x, p.z, .2)) return false; const gr = (h - p.ground) / st; if (h < -.9 || (this.crags.length && (dx || dz) && this.onCrag(x, z) && this.base(x + dx / st * 1.8, z + dz / st * 1.8) - p.ground > 3.4)) return false; /* 바위벽 앞에서 멈춘다 */ if (fl === null && h > 2 && (this.town ? this.wet(x, z) && !this.wet(p.x, p.z) : this.lc(x, z) === 1 && this.lc(p.x, p.z) !== 1)) return false; const f = gr > 0 ? 1 / (1 + gr * gr * 1.4) : 1; p.x += dx * f; p.z += dz * f; return true; }; const dx = this.v.x * s, dz = this.v.z * s; if (!try_(dx, dz)) if (!try_(dx, 0)) try_(0, dz); this.bob += v * s * (I.run ? 1.5 : 2.3); }
    p.ground = this.town?.floor(p.x, p.z) ?? Math.max(this.height(p.x, p.z), -.9); p.y += (p.ground - p.y) * (1 - Math.exp(-s * 11)); if (p.y < p.ground - .25) p.y = p.ground - .25; this.follow(false); this.town?.update(now);
    if (this.job) { const t = performance.now(); let r; do { r = this.job.next(); } while (!r.done && performance.now() - t < 3); if (r.done) { r.value(); this.job = null; } } else if (Math.hypot(p.x - this.gx, p.z - this.gz) > this.gR * .16) this.job = this.tuft(); else if (Math.hypot(p.x - this.tx, p.z - this.tz) > 14) this.job = this.plant();
    const c = this.cam, amp = Math.min(1, v / 3) * .035; c.position.set(p.x + Math.cos(this.bob * .5) * amp * .5 * cy, p.y + 1.66 + (this.lift || 0) + Math.sin(this.bob) * amp, p.z - Math.cos(this.bob * .5) * amp * .5 * sy); c.rotation.set(p.pitch, p.yaw, 0, 'YXZ'); this.U.time.value = now / 1000 % 3600;
    // 근경을 먼저 앞쪽 깊이 구간에 그려, 가려진 원경 픽셀은 계산하지 않는다
    const r = this.r, gl = r.getContext(); r.autoClear = false; r.clear();
    c.near = .12; c.far = 176; c.updateProjectionMatrix(); gl.depthRange(0, .5); this.sky.visible = false; this.grass.visible = this.grass.geometry.instanceCount > 0; this.rocks.visible = this.rocks.geometry.instanceCount > 0; for (const R of this.rings) R.mesh.visible = R.l < 6; this.town?.pass(true); r.render(this.scene, c);
    c.near = 170; c.far = 130000; c.updateProjectionMatrix(); gl.depthRange(.5, 1); this.sky.visible = true; this.grass.visible = this.rocks.visible = false; for (const R of this.rings) R.mesh.visible = R.s * SEG > 300; this.town?.pass(false); r.render(this.scene, c); gl.depthRange(0, 1); r.autoClear = true;
  }
  ll() { return [v2lat(this.v0 + this.p.z / this.S), u2lon(this.u0 + this.p.x / this.S)]; }
  // 봉우리 이름표: 지형에 가려지는지 확인
  sight(lat, lon, h) { const x = (lon2u(lon) - this.u0) * this.S, z = (lat2v(lat) - this.v0) * this.S, dx = x - this.p.x, dz = z - this.p.z, D = Math.hypot(dx, dz), y0 = this.p.y + 1.7; const g = Math.max(h, this.base(x, z)), y1 = g - D * D * CURV; let vis = true; for (let i = 1; i < 110 && vis; i++) { const t = (i / 110) ** 2.6, d = D * t; if (d > D - 700) break; const e = this.base(this.p.x + dx * t, this.p.z + dz * t) - d * d * CURV; if (e > y0 + (y1 + 25 - y0) * t) vis = false; } return { x, z, y: y1, D, vis }; }
  screen(x, y, z) { const c = this.cam, v = this._v || (this._v = new THREE.Vector3()); v.set(x, y, z).applyMatrix4(c.matrixWorldInverse); if (v.z > -1) return null; const t = Math.tan(c.fov * Math.PI / 360), a = v.x / -v.z / (t * c.aspect), b = v.y / -v.z / t; return Math.abs(a) < 1.1 ? [(a + 1) / 2 * this.w, (1 - b) / 2 * this.h] : null; }
}
