// PBR material of everything that is built on the ground: plot paving, car parks, lawns, pools, sports courts,
// foundations, kerbs, footways, carriageways, runway. One shader and one texture array, so a whole tile of the city is
// a single draw call; the surface type and tone travel with the vertices.
// Lighting, fog and texture arrays are the ones of the terrain shader (island.ts), so both sit in the same light.
import * as T from 'three'
import { LAYERS } from './ground'

type V3 = [number, number, number]
type Look = {
  /** Ground texture layer and, optionally, a tile size other than the layer's own (metres). */
  layer: (typeof LAYERS)[number]['name']
  tile?: number
  rough?: number
  bump?: number
  /** Joint or slab grid: spacing in metres, half width of the joint, how much darker it reads, tone step from slab to slab. */
  joint?: [x: number, y: number, half: number, dark: number, vary: number]
  /** Second, rotated sampling that hides tiling. Off for laid patterns. */
  blend?: number
  /** Oil, tyre and weather stains. */
  stain?: number
  /** 1 striped turf, 2 water, 3 coloured coating (tone is the colour itself), 4 plaza banding, 5 garden lawn */
  special?: number
  /** Linear multipliers of the texture, one per tint index used by the planner. */
  tone: V3[]
}
const SURFACES = {
  concrete: { layer: 'concrete', joint: [3, 3, 0.008, 0.4, 0.09], blend: 0.3, stain: 0.35, tone: [[0.86, 0.87, 0.87], [0.7, 0.71, 0.72], [0.98, 0.95, 0.88]] },
  stone: { layer: 'stone', rough: 0.85, joint: [4.8, 4.8, 0.004, 0.2, 0.08], blend: 0, stain: 0.2, special: 4, tone: [[0.8, 0.81, 0.82], [0.96, 0.9, 0.8], [0.62, 0.64, 0.67]] },
  pavers: { layer: 'pavers', joint: [7.2, 7.2, 0.01, 0.16, 0.08], blend: 0.35, stain: 0.3, tone: [[1.08, 1.07, 1.04], [1.32, 1.24, 1.1], [0.84, 0.87, 0.91]] },
  brick: { layer: 'brick', blend: 0, stain: 0.2, tone: [[1.12, 1.08, 1.06], [0.96, 0.88, 0.85], [1.34, 1.36, 1.34]] },
  asphalt: { layer: 'asphalt', joint: [9, 14, 0.012, 0.22, 0.05], blend: 0.6, stain: 0.9, tone: [[0.72, 0.72, 0.74], [0.9, 0.9, 0.91], [0.62, 0.63, 0.65]] },
  service: { layer: 'asphalt', joint: [6, 9, 0.015, 0.3, 0.08], blend: 0.6, stain: 1, tone: [[1.32, 1.31, 1.27], [1.62, 1.59, 1.52], [1.2, 1.2, 1.18]] },
  yard: { layer: 'concrete', joint: [5, 5, 0.014, 0.5, 0.12], blend: 0.4, stain: 0.9, tone: [[0.56, 0.56, 0.56], [0.68, 0.67, 0.65], [0.48, 0.49, 0.5]] },
  gravel: { layer: 'gravel', blend: 0.6, tone: [[1.02, 0.99, 0.93], [0.82, 0.82, 0.81], [1.08, 0.97, 0.82]] },
  lawn: { layer: 'lawn', blend: 0.8, special: 5, tone: [[0.86, 0.9, 0.74], [0.76, 0.84, 0.66], [0.96, 0.94, 0.74]] },
  bed: { layer: 'shrub', blend: 0.6, bump: 1.3, tone: [[0.62, 0.7, 0.56], [0.74, 0.76, 0.54], [0.7, 0.6, 0.5]] },
  sand: { layer: 'sand', blend: 0.6, tone: [[1.25, 1.14, 0.94], [1.2, 1.1, 0.9], [1.2, 1.1, 0.9]] },
  dirt: { layer: 'dirt', blend: 0.7, tone: [[1.2, 1.12, 1], [1.38, 1.26, 1.1], [1.06, 1, 0.92]] },
  water: { layer: 'concrete', special: 2, tone: [[0.07, 0.47, 0.52], [0.07, 0.25, 0.22], [0.05, 0.36, 0.45]] },
  court: { layer: 'concrete', bump: 0.4, special: 3, stain: 0.2, tone: [[0.075, 0.19, 0.36], [0.11, 0.29, 0.17], [0.42, 0.1, 0.07]] },
  track: { layer: 'asphalt', special: 3, tone: [[0.33, 0.1, 0.065], [0.33, 0.1, 0.065], [0.33, 0.1, 0.065]] },
  rubber: { layer: 'asphalt', special: 3, tone: [[0.12, 0.28, 0.42], [0.46, 0.2, 0.07], [0.14, 0.33, 0.2]] },
  deck: { layer: 'deck', blend: 0, stain: 0.2, tone: [[1, 0.98, 0.95], [0.82, 0.8, 0.78], [1.15, 1.06, 0.94]] },
  pitch: { layer: 'lawn', blend: 0.6, special: 1, tone: [[0.8, 0.94, 0.6], [0.8, 0.94, 0.6], [0.8, 0.94, 0.6]] },
  granite: { layer: 'stone', rough: 0.7, blend: 0, tone: [[0.25, 0.25, 0.265], [0.38, 0.37, 0.375], [0.3, 0.29, 0.29]] },
  apron: { layer: 'concrete', joint: [7.5, 7.5, 0.03, 0.5, 0.1], blend: 0.3, stain: 0.6, tone: [[1, 1, 0.99], [1, 1, 0.99], [1, 1, 0.99]] },
  runway: { layer: 'asphalt', joint: [15, 30, 0.02, 0.2, 0.05], blend: 0.6, stain: 0.7, tone: [[0.6, 0.6, 0.62], [0.6, 0.6, 0.62], [0.6, 0.6, 0.62]] },
  taxi: { layer: 'asphalt', joint: [12, 24, 0.02, 0.2, 0.05], blend: 0.6, stain: 0.6, tone: [[0.86, 0.86, 0.88], [0.86, 0.86, 0.88], [0.86, 0.86, 0.88]] },
  // Not used by the planner: structure and street surfaces.
  // Tones: foundation, tower raft, derelict slab, tower podium.
  slab: { layer: 'concrete', tile: 7, bump: 0.6, joint: [5, 5, 0.012, 0.34, 0.035], blend: 0.12, stain: 0.06, tone: [[1.5, 1.5, 1.47], [1.72, 1.71, 1.66], [0.82, 0.76, 0.66], [0.98, 0.99, 1]] },
  kerb: { layer: 'concrete', joint: [1, 50, 0.006, 0.2, 0.04], blend: 0.4, tone: [[1.1, 1.08, 1.02], [0.9, 0.88, 0.84], [1.1, 1.08, 1.02]] },
  walk: { layer: 'concrete', joint: [1.5, 1.2, 0.006, 0.38, 0.09], blend: 0.5, stain: 0.4, tone: [[0.86, 0.84, 0.79], [0.72, 0.7, 0.66], [0.98, 0.95, 0.88]] },
  road: { layer: 'asphalt', joint: [3.5, 60, 0.008, 0.18, 0.05], blend: 0.6, stain: 0.7, tone: [[0.6, 0.6, 0.615], [0.6, 0.6, 0.615], [0.6, 0.6, 0.615]] },
  paint: { layer: 'asphalt', special: 3, tone: [[0.74, 0.73, 0.68], [0.76, 0.43, 0.02], [0.6, 0.06, 0.04]] },
} satisfies Record<string, Look>
export type SurfaceName = keyof typeof SURFACES
const NAMES = Object.keys(SURFACES) as SurfaceName[], N = NAMES.length

/** Vertex bytes for a surface: linear tone (0..2) and surface index. shade darkens the whole face (skirts, kerb sides). */
export function look(name: SurfaceName, tint = 0, shade = 1): [number, number, number, number] {
  const tone = (SURFACES[name] as Look).tone[tint] ?? SURFACES[name].tone[0], k = 127.5 * shade
  return [Math.min(255, tone[0] * k), Math.min(255, tone[1] * k), Math.min(255, tone[2] * k), NAMES.indexOf(name)]
}

const vertex = /* glsl */ `
	#include <common>
	#include <logdepthbuf_pars_vertex>
	attribute vec4 info;attribute vec4 tag;
	varying vec3 p;varying vec2 w;varying vec3 tone;varying float kind;varying vec4 plan;
	void main(){
	 p=(modelMatrix*vec4(position,1.)).xyz;w=uv;tone=info.rgb/127.5;kind=info.a;plan=tag;
	 gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
	 #include <logdepthbuf_vertex>
	}`
const fragment = /* glsl */ `
	#include <common>
	#include <logdepthbuf_pars_fragment>
	uniform sampler2D grain;
	uniform lowp sampler2DArray albedoMap;
	uniform lowp sampler2DArray detailMap;
	uniform float mist,overlay;
	uniform vec3 sunDir,sunColor,skyColor,groundColor;
	uniform vec3 mean[${LAYERS.length}];
	uniform vec4 A[${N}]; // layer, tile, roughness, bump
	uniform vec4 B[${N}]; // joint x, joint y, half width, darkness
	uniform vec4 C[${N}]; // slab tone step, blend, stain, special
	varying vec3 p;varying vec2 w;varying vec3 tone;varying float kind;varying vec4 plan;
	float hash(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
	void main(){
	 #include <logdepthbuf_fragment>
	 int m=int(kind+.5);
	 // Paint lies a centimetre above its surface; a relative depth bias keeps it on top from kilometres away too.
	 if(m==PAINT)gl_FragDepth=log2(vFragDepth*(1.-7e-5))*logDepthBufFC*.5;
	 vec4 a=A[m],b=B[m],c=C[m];
	 float d=length(cameraPosition-p);
	 vec3 V=(cameraPosition-p)/d,N=normalize(cross(dFdx(p),dFdy(p)));
	 if(dot(N,V)<0.)N=-N;
	 vec2 dx=dFdx(w),dy=dFdy(w);
	 float px=max(length(dx),length(dy)),s=a.y,afar=smoothstep(18.,150.,d);
	 vec3 fine=textureGrad(albedoMap,vec3(w/s,a.x),dx/s,dy/s).rgb;
	 vec4 dt=textureGrad(detailMap,vec3(w/s,a.x),dx/s,dy/s);
	 vec4 g1=texture2D(grain,p.xz/563.),g2=texture2D(grain,p.xz/2380.+.37),g3=texture2D(grain,p.xz/9470.+.71);
	 vec3 base=fine;
	 if(c.y>0.){
	  mat2 turn=mat2(.8,.6,-.6,.8);float s2=s*4.7;
	  vec3 wide=textureGrad(albedoMap,vec3(turn*w/s2+.31,a.x),turn*dx/s2,turn*dy/s2).rgb;
	  base=mix(fine*mix(vec3(1.),wide/mean[int(a.x)],c.y),wide,afar*c.y*.6);
	 }
	 float rough=dt.b*a.z;
	 int special=int(c.w+.5);
	 if(special==3)base=vec3(dot(base,vec3(.33))/dot(mean[int(a.x)],vec3(.33)))*.55+.45;
	 base*=tone;
	 // Weathering over metres to tens of metres, never the same twice.
	 base*=.87+.26*(g1.r*.16+g2.g*.46+g3.b*.38);
	 if(b.x>0.){
	  vec2 q=w/b.xy,e=(.5-abs(fract(q)-.5))*b.xy;
	  float line=(1.-smoothstep(b.z,b.z+max(px,.004),min(e.x,e.y)))*min(1.,b.z*2.4/max(px,.001));
	  base*=1.+(hash(floor(q)+kind*7.)-.5)*2.*c.x*(1.-smoothstep(.3,1.6,px));
	  base*=1.-b.w*line;
	 }
	 if(special==4){ // darker sett bands across a plaza
	  vec2 e=abs(fract(w/9.6+.25)-.5)*9.6;float band=1.-smoothstep(.2,.2+max(px,.03),min(e.x,e.y));
	  base*=1.-.3*band*min(1.,.5/max(px,.01));
	 }
	 if(special==1)base*=1.+.1*clamp(sin(w.x*3.14159/5.)*6.,-1.,1.)*(1.-smoothstep(1.,3.,px));
	 if(special==5||special==1)base=mix(base,base*vec3(1.22,1.06,.8),smoothstep(.5,.78,g2.b*.55+g1.g*.45)*.6);
	 if(c.z>0.){
	  float oil=smoothstep(.6,.86,g1.b*.45+g2.a*.55)*c.z;
	  base*=1.-.24*oil;rough*=1.-.16*oil;
	 }
	 base*=mix(1.,.62+.38*smoothstep(.12,.66,dt.a),.6*(1.-afar));
	 if(N.y>.5)N=normalize(N+vec3(dt.r*2.-1.,0.,dt.g*2.-1.)*a.w*mix(.9,.12,smoothstep(20.,180.,d)));
	 vec3 glint=vec3(0.);
	 if(special==2){
	  vec2 u=w*.9;float k=sin(u.x*2.3+sin(u.y*1.7)*1.4)+sin(u.y*2.6+sin(u.x*1.9)*1.6);
	  float net=pow(1.-abs(k)*.5,6.)*(1.-smoothstep(.1,.8,px));
	  vec2 e=(.5-abs(fract(w/.3)-.5))*.3;float tile=(1.-smoothstep(.006,.006+max(px,.003),min(e.x,e.y)))*(1.-smoothstep(.01,.06,px));
	  base=tone*(.82+.36*g1.r)*(1.-.12*tile)+tone*net*.55;
	  N=normalize(vec3(cos(u.x*2.3+u.y)*.03,1.,sin(u.y*2.6-u.x)*.03));rough=.12;
	  glint=vec3(.55,.74,.92)*(.04+.96*pow(1.-max(dot(N,V),0.),5.))*.8;
	 }
	 base=mix(base,plan.rgb*(.55+.9*dot(base,vec3(.33))),overlay*plan.a*.8);
	 vec3 Hv=normalize(V+sunDir);
	 float ndl=max(dot(N,sunDir),0.),ndv=max(dot(N,V),.001),ndh=max(dot(N,Hv),0.),vdh=max(dot(V,Hv),0.);
	 float a2=clamp(rough,.08,1.);a2*=a2;a2*=a2;
	 float dd=ndh*ndh*(a2-1.)+1.;
	 float spec=a2/(PI*dd*dd)*.5/(ndl*sqrt(ndv*ndv*(1.-a2)+a2)+ndv*sqrt(ndl*ndl*(1.-a2)+a2)+.0001)*(.04+.96*pow(1.-vdh,5.));
	 vec3 lit=base*(sunColor*ndl+mix(groundColor,skyColor,.5+.5*N.y))*RECIPROCAL_PI+sunColor*min(spec,6.)*ndl+glint;
	 gl_FragColor=vec4(mix(pow(lit,vec3(1./2.2)),vec3(.794,.902,.964),1.-exp(-mist*mist*d*d)),1.);
	}`

/** Shares the terrain material's uniforms (light, fog, texture arrays), so the two can never drift apart. */
export function cityMaterial(land: T.ShaderMaterial, mean: T.Vector3[]) {
  const table = (f: (l: Look, spec: (typeof LAYERS)[number], layer: number) => number[]) =>
    NAMES.map((n) => {
      const l: Look = SURFACES[n], i = LAYERS.findIndex((q) => q.name === l.layer)
      return new T.Vector4(...(f(l, LAYERS[i], i) as [number, number, number, number]))
    })
  const { grain, albedoMap, detailMap, mist, sunDir, sunColor, skyColor, groundColor } = land.uniforms
  return new T.ShaderMaterial({
    uniforms: {
      grain, albedoMap, detailMap, mist, sunDir, sunColor, skyColor, groundColor, mean: { value: mean }, overlay: { value: 0 },
      A: { value: table((l, spec, i) => [i, l.tile ?? spec.tile, l.rough ?? 1, l.bump ?? 1]) },
      B: { value: table((l) => (l.joint ? [l.joint[0], l.joint[1], l.joint[2], l.joint[3]] : [0, 0, 0, 0])) },
      C: { value: table((l) => [l.joint?.[4] ?? 0, l.blend ?? 0, l.stain ?? 0, l.special ?? 0]) },
    },
    vertexShader: vertex,
    fragmentShader: fragment.replace('PAINT', String(NAMES.indexOf('paint'))),
    side: T.DoubleSide,
  })
}
