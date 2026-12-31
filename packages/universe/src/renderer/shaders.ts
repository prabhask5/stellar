/**
 * GLSL ES 3.00 sources. The anti-flicker rules live here:
 *  - a point smaller than `uMinPx` is drawn at `uMinPx` with its light scaled down by area,
 *    so nothing pops or crawls as it shrinks below a pixel;
 *  - no star twinkles;
 *  - the first bloom downsample averages 4×4 source pixels, so one star cannot strobe the glow;
 *  - point sizes are clamped to what the device can draw.
 */

import { LANDING_S } from "./collision.ts";

export const HEADER = "#version 300 es\nprecision highp float;\n";

/**
 * Stars, haze, knots, dust, the far sky and the cosmic web share this program. Positions
 * come from each point's orbit and the scene time, so the galaxy turns with no CPU work. Up
 * to four waves (`uW`: centre, radius, strength; `uWc`: colour, width) cross the disk, and
 * stars rise and brighten as one passes. In a collision (tide.ts) a star is where its simulation
 * has it, `aS`: `uSim` says so (1), or that it lands (2), and then for how many seconds it has, at
 * what time of the scene it began to, and how brightly new stars burn. `uAt` is the disk's core.
 */
export const ORBIT = `vec3 orbit(float t){ bool ell=aO.y<1.0; float turn=aP.x*t; float th=aO.w+(ell?0.0:turn), tl=aO.z+(ell?turn:0.0);
 vec2 q=vec2(aO.x*cos(th),aO.x*aO.y*sin(th)); float c=cos(tl),s=sin(tl); return vec3(q.x*c-q.y*s,aP.y,q.x*s+q.y*c); }`;

export const STAR_VS = `
layout(location=0) in vec4 aO; layout(location=1) in vec4 aP; layout(location=2) in vec3 aS; layout(location=3) in vec3 aV;
uniform mat4 uV,uPr; uniform vec2 uShift; uniform float uT,uPx,uMinPx,uMaxPx,uBright,uKind,uLilac,uNear,uDust; uniform vec3 uYoung,uDisk,uBulge,uTint,uLil;
uniform vec4 uW[4]; uniform vec4 uWc[4]; uniform vec3 uAt; uniform vec4 uSim; out vec3 vC; out float vA;
${ORBIT}
void main(){ vec3 p=orbit(uT); float a=aO.x, born=0.0;
 if(uSim.x>0.0){ float h=fract(sin(aO.w*91.7+aO.x*37.3)*4373.1); born=uSim.w*pow(h,9.0);
  if(uSim.x<1.5) p=aS+uAt;
  else { float T=${LANDING_S.toFixed(2)}*(.6+.4*h), t=min(1.0,uSim.y/T), k=t*t*(3.0-2.0*t), on=T*t*(1.0-t)*(1.0-t); vec3 e=orbit(uSim.z);
   float way=atan(e.z,e.x)-aS.z; way-=6.2831853*(floor(way/6.2831853+.5)-floor(aV.z*T*.06+.5));
   float th=aS.z+(way+aP.x*(uT-uSim.z))*k+aV.z*on, r=abs(mix(aS.x,length(p.xz),k)+aV.x*on);
   p=vec3(r*cos(th),mix(aS.y,p.y,k)+aV.y*on,r*sin(th)); } }
 vC=uKind>.5?uTint:(aP.z<.5?mix(uYoung,uDisk,aP.z*2.0):mix(uDisk,uBulge,aP.z*2.0-1.0));
 vC=mix(vC,uLil,uLilac*smoothstep(.25,1.0,a));
 float gain=0.0; for(int i=0;i<4;i++){ if(uW[i].w<=0.0) continue; float d=(length(p.xz-uW[i].xy)-uW[i].z)/uWc[i].w; float g=exp(-d*d)*uW[i].w; p.y+=g*.028; gain+=g; vC=mix(vC,uWc[i].rgb,min(.7,g*.6)); }
 vC=mix(vC,vec3(.62,.78,1.0),min(.8,born)); vec4 v=uV*vec4(p,1.0); gl_Position=uPr*v; gl_Position.xy+=uShift*gl_Position.w;
 float want=aP.w*uPx/max(.05,-v.z), px=clamp(want,uMinPx,uMaxPx), e=want/px; gl_PointSize=px; vA=uBright*min(1.0,e*e)*(1.0+(uDust>.5?0.0:gain*3.4+born*5.0))*(uNear>0.0?smoothstep(uNear*.4,uNear,-v.z):1.0)*(uSim.x>0.0?smoothstep(.35,1.5,-v.z):1.0); }`;

export const STAR_FS = `
in vec3 vC; in float vA; uniform float uDust; out vec4 o;
void main(){ vec2 d=gl_PointCoord*2.0-1.0; float r2=dot(d,d); if(r2>1.0) discard; float f=exp(-r2*4.5)*(1.0-r2);
 o=uDust>.5?vec4(0.0,0.0,0.0,f*vA):vec4(vC*f*vA,1.0); }`;

/**
 * Event particles: world position, colour × intensity, size. A particle the device cannot
 * draw as large as asked (Apple GPUs stop at 64 px) keeps its light, up to a point.
 */
export const FX_VS = `
layout(location=0) in vec3 aPos; layout(location=1) in vec4 aCol; layout(location=2) in float aSize;
uniform mat4 uV,uPr; uniform vec2 uShift; uniform float uPx,uMinPx,uMaxPx,uGain; out vec3 vC;
void main(){ vec4 v=uV*vec4(aPos,1.0); gl_Position=uPr*v; gl_Position.xy+=uShift*gl_Position.w;
 float want=aSize*uPx/max(.05,-v.z), px=clamp(want,uMinPx,uMaxPx), e=want/px; gl_PointSize=px; vC=aCol.rgb*aCol.a*uGain*min(4.0,e*e); }`;

export const FX_FS = `
in vec3 vC; out vec4 o;
void main(){ vec2 d=gl_PointCoord*2.0-1.0; float r2=dot(d,d); if(r2>1.0) discard;
 o=vec4(vC*(exp(-r2*5.0)*(1.0-r2)+.6*exp(-r2*40.0)),1.0); }`;

/** A satellite and the stream it leaves behind: points on one tilted orbit. */
export const SAT_VS = `
layout(location=0) in vec4 aA; layout(location=1) in vec4 aB; uniform mat4 uV,uPr; uniform vec2 uShift;
uniform float uPx,uMinPx,uMaxPx,uTh,uR,uGain; uniform vec3 uU,uVv,uC1,uC2; out vec3 vC;
void main(){ float th=uTh-aA.w; vec3 p=(uU*cos(th)+uVv*sin(th))*uR+aA.xyz; vec4 v=uV*vec4(p,1.0); gl_Position=uPr*v; gl_Position.xy+=uShift*gl_Position.w;
 float want=aB.x*uPx/max(.05,-v.z), px=clamp(want,uMinPx,uMaxPx), e=want/px; gl_PointSize=px; vC=mix(uC1,uC2,aB.z)*aB.y*uGain*min(1.0,e*e); }`;

/** The beacon at the core during a focus phase: matter thrown out along the poles. */
export const JET_VS = `
layout(location=0) in vec4 aA; uniform mat4 uV,uPr; uniform vec2 uShift; uniform float uPx,uMinPx,uMaxPx,uT,uOn,uLen; uniform vec3 uC1,uC2; out vec3 vC;
void main(){ float f=fract(aA.x+uT*(.07+.10*aA.z)); float r=(.003+.15*pow(f,1.15))*sqrt(aA.z)*(.55+.45*sin(aA.y*40.0)); float an=aA.y*6.2832+f*5.0+uT*.35;
 vec3 p=vec3(cos(an)*r,aA.w*pow(f,.85)*uLen,sin(an)*r); vec4 v=uV*vec4(p,1.0); gl_Position=uPr*v; gl_Position.xy+=uShift*gl_Position.w;
 float want=(.010+.085*f*(.3+.7*aA.z))*uPx/max(.05,-v.z), px=clamp(want,uMinPx,uMaxPx), e=want/px; gl_PointSize=px;
 vC=mix(uC1,uC2,smoothstep(0.0,.6,f))*uOn*pow(1.0-f,2.2)*.075*min(1.0,e*e); }`;

/**
 * Other galaxies: one quad each, turned in space and drawn from its kind (spiral, elliptical,
 * ring, irregular). They light up one after another as a wave (`uPulse`) reaches them.
 */
export const GAL_VS = `
layout(location=0) in vec2 aQ; layout(location=1) in vec3 aC; layout(location=2) in vec3 aU; layout(location=3) in vec3 aW; layout(location=4) in vec4 aK; layout(location=5) in vec3 aCol;
uniform mat4 uV,uPr; uniform vec2 uShift; uniform vec4 uPulse; uniform float uT,uGain; out vec2 vQ; out vec4 vK; out vec3 vC; out float vL;
void main(){ vec3 p=aC+(aU*aQ.x+aW*aQ.y)*aK.x; vec4 v=uV*vec4(p,1.0); gl_Position=uPr*v; gl_Position.xy+=uShift*gl_Position.w; vQ=aQ; vK=aK; vC=aCol;
 float d=length(aC); float g=exp(-pow((d-uPulse.x)/uPulse.y,2.0))*uPulse.z; float after=uPulse.z*smoothstep(0.0,1.5,uPulse.x-d)*exp(-max(0.0,uPulse.x-d)*.35); vL=aK.w*uGain*(1.0+9.0*g+3.2*after); }`;

export const GAL_FS = `
in vec2 vQ; in vec4 vK; in vec3 vC; in float vL; uniform float uT; out vec4 o;
float h(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
float n(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+1.0),f.x),f.y); }
void main(){ float r=length(vQ); if(r>1.0) discard; float a=atan(vQ.y,vQ.x)+uT*.006; float k=vK.y; float edge=pow(1.0-r,1.4); vec3 warm=vec3(1.0,.80,.58); vec3 c;
 if(k<.5){ float s=log(max(r,.03))*(2.6+1.6*vK.z); float arm=pow(.5+.5*cos((a-s)*2.0),3.0); float g=n(vec2(cos(a),sin(a))*r*16.0+vK.z*40.0); float g2=n(vec2(cos(a),sin(a))*r*38.0+vK.z*90.0);
  c=warm*(1.5*exp(-r*r*70.0)+.34*exp(-r*7.0))+vC*(arm*(.35+.9*g)*(.6+.8*g2)*exp(-r*3.0)*.62+.09*exp(-r*3.2)); c+=vec3(1.0,.38,.55)*smoothstep(.66,.9,g*arm)*exp(-r*2.6)*.22; }
 else if(k<1.5){ c=mix(vC,warm,.65)*(1.1*exp(-r*r*46.0)+.4*exp(-r*5.4)); }
 else if(k<2.5){ float ring=exp(-pow((r-.62)*6.5,2.0)); float g=n(vec2(cos(a),sin(a))*5.0+vK.z*50.0); float g2=n(vQ*22.0); c=warm*1.1*exp(-r*r*70.0)+mix(vC,vec3(.66,.78,1.0),g)*ring*(.12+.75*g*g2*1.6)+warm*.07*exp(-r*3.0); }
 else { vec2 q=vQ*2.2; float g=n(q*2.4+vK.z*30.0); float g2=n(q*6.0+vK.z*70.0); c=vC*exp(-r*3.0)*(g*g*1.3+.5*g2*g)*.8; }
 o=vec4(c*edge*vL,1.0); }`;

/** Faint pastel gas far behind everything, by view direction. Drawn small and enlarged. */
export const GAS_FS = `
in vec2 vUv; uniform vec3 uRight,uUp,uBack; uniform vec2 uTan,uShift; uniform float uAmt,uT; out vec4 o;
float h(vec3 p){ p=fract(p*.3183099+.1); p*=17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float n(vec3 x){ vec3 i=floor(x),f=fract(x); f=f*f*(3.0-2.0*f); return mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x),mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x),f.y),mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x),mix(h(i+vec3(0,1,1)),h(i+1.0),f.x),f.y),f.z); }
float fbm(vec3 p){ float a=.5,s=0.0; for(int i=0;i<5;i++){ s+=a*n(p); p=p*2.03+vec3(1.7,9.2,3.1); a*=.5; } return s; }
void main(){ vec2 q=vUv*2.0-1.0-uShift; vec3 d=normalize(uRight*q.x*uTan.x+uUp*q.y*uTan.y-uBack);
 vec3 w=vec3(fbm(d*1.6+3.0),fbm(d*1.6+11.0),fbm(d*1.6+21.0)); float a=fbm(d*2.1+w*1.5), b=fbm(d*1.7+w*1.2+31.0), c=fbm(d*2.6+w+57.0);
 float wisp=1.0-abs(2.0*fbm(d*3.4+w*2.4)-1.0); wisp=pow(smoothstep(.62,1.0,wisp),1.6); float veil=.35+.65*wisp;
 vec3 g=vec3(.42,.34,.78)*pow(smoothstep(.46,.82,a),1.8)+vec3(1.0,.42,.44)*pow(smoothstep(.45,.80,b),1.7)*.85+vec3(.20,.56,.58)*pow(smoothstep(.46,.78,c),1.7)*.55;
 g*=veil*(1.0-.6*smoothstep(.42,.66,fbm(d*6.0+w*2.0+5.0))); o=vec4(g*uAmt,1.0); }`;

/**
 * One triangle that covers the screen. Its corners come from attribute 0, not gl_VertexID:
 * a program that leaves attribute 0 unused makes desktop OpenGL emulate it on every draw.
 */
export const QUAD_VS = `
layout(location=0) in vec2 aPos; out vec2 vUv;
void main(){ vUv = aPos*.5+.5; gl_Position = vec4(aPos,0.0,1.0); }`;

/** Four bilinear taps = a 4×4 box. With a threshold it is also the bloom's bright pass. */
export const DOWN_FS = `
in vec2 vUv; uniform sampler2D uSrc; uniform vec2 uTx; uniform float uThr; out vec4 o;
void main(){ vec3 c = .25*(texture(uSrc,vUv+uTx*vec2(-1,-1)).rgb+texture(uSrc,vUv+uTx*vec2(1,-1)).rgb+texture(uSrc,vUv+uTx*vec2(-1,1)).rgb+texture(uSrc,vUv+uTx*vec2(1,1)).rgb);
  float l = max(c.r,max(c.g,c.b)); o = vec4(c*max(0.0,l-uThr)/max(l,1e-4),1.0); }`;

export const BLUR_FS = `
in vec2 vUv; uniform sampler2D uSrc; uniform vec2 uDir; out vec4 o;
void main(){ vec3 c = texture(uSrc,vUv).rgb*.2270;
  c += (texture(uSrc,vUv+uDir*1.3846).rgb+texture(uSrc,vUv-uDir*1.3846).rgb)*.3162;
  c += (texture(uSrc,vUv+uDir*3.2308).rgb+texture(uSrc,vUv-uDir*3.2308).rgb)*.0703; o = vec4(c,1.0); }`;

/**
 * Scene + gas + bloom + the analytic core glow → ACES tone mapping, vignette, gamma, dither.
 * `uFx` and `uFxBloom` carry the event particles over a still sky, where the galaxy itself
 * is a cached frame; they are black textures otherwise.
 */
export const COMPOSITE_FS = `
in vec2 vUv; uniform sampler2D uScene, uBloom, uFx, uFxBloom, uGas;
uniform vec2 uCore, uRes; uniform float uCoreR, uCoreB, uExp, uBl;
uniform vec3 uCoreC, uBg; out vec4 o;
vec3 aces(vec3 x){ return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.0,1.0); }
void main(){
  vec3 c = texture(uScene,vUv).rgb + texture(uGas,vUv).rgb + texture(uFx,vUv).rgb + (texture(uBloom,vUv).rgb + texture(uFxBloom,vUv).rgb)*uBl;
  vec2 d = (vUv-uCore)*uRes; float r2 = dot(d,d)/(uCoreR*uCoreR);
  c += uCoreC*uCoreB*(.9*exp(-r2*9.0) + .35*exp(-r2*1.6) + .08*exp(-r2*.25));
  c = aces(c*uExp + uBg); vec2 q = vUv-.5; c *= 1.0 - .35*dot(q,q);
  c = pow(c, vec3(1.0/2.2)); c += (fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453)-.5)/255.0;
  o = vec4(c,1.0); }`;

/** A pane of frosted glass: the blurred sky inside a rounded box. uHow: radius, level, saturation. */
export const FROST_FS = `
in vec2 vUv; uniform sampler2D uSrc; uniform vec4 uBox; uniform vec3 uHow; out vec4 o;
void main(){ vec2 p = abs(gl_FragCoord.xy-uBox.xy)-uBox.zw+uHow.x;
  float d = length(max(p,0.0))+min(max(p.x,p.y),0.0)-uHow.x;
  vec3 c = texture(uSrc,vUv).rgb; c = mix(vec3(dot(c,vec3(.213,.715,.072))),c,uHow.z);
  c += (fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453)-.5)/255.0;
  o = vec4(c,uHow.y*clamp(.5-d,0.0,1.0)); }`;

/** A finished frame drawn as it is, with an opacity: the outgoing side of a cross-fade. */
export const COPY_FS = `
in vec2 vUv; uniform sampler2D uSrc; uniform float uAlpha; out vec4 o;
void main(){ o = vec4(texture(uSrc,vUv).rgb, uAlpha); }`;
