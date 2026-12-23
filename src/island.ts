import * as T from 'three'
import { left, top, dx, dz } from './geo'
import { ASSET, assetImage, assetLattice, assetTexture } from './assets'
import { grainTexture, groundSet, LAYERS, NATURAL } from './render/ground'
import { look, type SurfaceName } from './render/city'
import type { Mat, Meshes } from './render/mesh'
import type { Palette } from './render/materials'

// Terrain shader.
// Sea: unchanged from the original project (colour, surf and ripples keyed to the baked coast field).
// Land: a lit PBR surface for everything that is NOT developed; finished plots bring their own surfaces and the
// terrain is left out beneath them. Nine natural materials are blended per pixel by
//   - the baked cover maps (zones.png: woodland floor / bare soil / airfield turf, beach.png: sand / wave exposure),
//   - the coast distance field (sand on surveyed beaches, limestone rim on exposed shores, mud on lagoon banks),
//   - terrain slope and elevation, and multi-scale noise for dry patches and bare soil in the wild ground,
// with height-blended transitions, two sampling scales plus macro tone variation to hide tiling, derived normal
// and roughness maps, cavity shading, a wet band at the waterline, and the same sun and sky light as the roads.
const vertex = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
attribute vec3 slope;
varying vec3 p;
varying vec3 nrm;
void main(){
 p=(modelMatrix*vec4(position,1.)).xyz; nrm=slope;
 gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
 #include <logdepthbuf_vertex>
}`
const fragment = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
uniform sampler2D shore,beach,zones,grain;
uniform lowp sampler2DArray albedoMap;
uniform lowp sampler2DArray detailMap;
uniform float mist;
uniform vec3 sunDir,sunColor,skyColor,groundColor;
uniform vec3 mean[8];
uniform vec3 tint[8];
uniform float tile[8];
varying vec3 p;
varying vec3 nrm;
float hash(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float noise(vec2 v){vec2 i=floor(v),f=fract(v); f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);}
void main(){
 #include <logdepthbuf_fragment>
 vec2 q=p.xz;vec2 uv=vec2(.5+q.x/4423.31,.5-q.y/7161.18);
 vec3 field=texture2D(shore,uv).rgb;
 vec2 edge=max(abs(uv-.5)-.5,vec2(0.))*vec2(4423.,7161.);
 float ocean=min(1.,length(edge)/380.);
 field=mix(field,vec3(0.,.5,1.),ocean);
 float d=length(cameraPosition-p);
 // Value noise at 2 m, 9 m, 37 m, 140 m and 520 m. Mip-mapping fades each octave out before it can alias.
 vec4 g1=texture2D(grain,q/563.),g2=texture2D(grain,q/2380.+.37),g3=texture2D(grain,q/9470.+.71),g4=texture2D(grain,q/35840.+.13),g5=texture2D(grain,q/133000.+.53);
 float n=(g1.r+g2.r+g3.r+g4.r+g5.r-2.5)*.27;
 float w=noise(q*.23)*.6+noise(q*.84)*.28+noise(q*3.)*.12-.5;
 float coast=(field.r-.5)*85.+w*4.;w*=1.-smoothstep(500.,2200.,d);
 vec3 col;
 if(coast>0.){
  vec3 zone=texture2D(zones,uv).rgb,bch=texture2D(beach,uv).rgb;
  // Cover weights. Plot and yard edges are broken up by fine noise where they are in transition.
  vec3 zw=clamp(zone+(g1.gba-.5)*1.7*zone*(1.-zone),0.,1.);
  float yard=clamp(bch.b+(g1.r-.5)*1.7*bch.b*(1.-bch.b),0.,1.);
  float dev=min(1.,zw.g+zw.b+yard);
	  float litter=smoothstep(.2,.8,zw.r+(g2.b-.5)*.6+(g1.r-.5)*.3)*(1.-dev);
  float sandy=bch.r*(1.-smoothstep(9.,22.,coast+n*22.+w*11.));
  float rim=(1.-smoothstep(3.,12.,coast+(g2.r-.5)*7.))*(1.-sandy);
  float steep=smoothstep(.03,.15,1.-nrm.y);
  float dry=smoothstep(.4,.7,g4.g*.5+g3.g*.32+g2.g*.18+(p.y-7.)*.011+rim*.25);
  float bare=smoothstep(.58,.8,g3.b*.55+g2.b*.45)*.85;
  float wild=(1.-dev)*(1.-sandy),open=1.-sandy;
  float W[9];
  W[0]=wild*(1.-dry)*(1.-bare)*(1.-steep)*(1.-rim)*(1.-.8*litter);
  W[1]=zw.b*open*(1.-.4*bare);
  W[2]=wild*dry*(1.-.6*bare)*(1.-rim)*(1.-.75*litter)+zw.g*open*.3*g2.a;
  W[3]=wild*((bare+steep*.5)*(1.-rim)+rim*(1.-bch.g))+zw.g*open+zw.b*open*.4*bare;
  W[4]=sandy;
  W[5]=wild*(steep*.7*(1.-rim)+rim*bch.g);
  W[6]=yard*open;
  W[7]=0.;
	  W[8]=wild*litter*.95*(1.-rim);
  vec2 dqx=dFdx(q),dqy=dFdy(q);
  float afar=smoothstep(16.,120.,d);
  mat2 turn=mat2(.8,.6,-.6,.8);
  vec3 base=vec3(0.);vec2 bump=vec2(0.);float rough=0.,relief=0.,total=0.;
  for(int i=0;i<9;i++){
   if(W[i]<.004)continue;
   float s=tile[i],layer=float(i);
   vec3 c=vec3(q/s,layer);
   vec4 dt=textureGrad(detailMap,c,dqx/s,dqy/s);
   vec3 fine=textureGrad(albedoMap,c,dqx/s,dqy/s).rgb;
   // Second, rotated sampling 5.7× larger: tone variation up close, the whole material from the air.
   float s2=s*5.7;
   vec3 wide=textureGrad(albedoMap,vec3(turn*q/s2+.31,layer),turn*dqx/s2,turn*dqy/s2).rgb;
   vec3 a=mix(fine*mix(vec3(1.),wide/mean[i],.7),wide,afar*.85)*tint[i];
   // Height blend: where two materials meet, the one standing proud wins.
   float k=pow(W[i],1.4)*(.04+pow(dt.a,3.));
   base+=a*k;bump+=(dt.rg*2.-1.)*k;rough+=dt.b*k;relief+=dt.a*k;total+=k;
  }
  base/=total;bump/=total;rough/=total;relief/=total;
  // Macro tone and hue drift across tens to hundreds of metres.
  base*=.84+.3*(g4.r*.55+g5.g*.45)+n*.3;
  base=mix(base,base*vec3(1.08,1.,.86),clamp((g4.a-.45)*1.2,0.,1.)*(1.-dev));
  // Cavities read darker; fades with distance so it never turns into shimmer.
  base*=mix(1.,.5+.5*smoothstep(.15,.7,relief),.7*(1.-afar));
  // Wet band where the sea reaches the shore.
  float wet=(1.-smoothstep(.3,2.8,coast))*bch.g;
  base*=1.-.42*wet;rough=mix(rough,.18,wet);
  vec3 N=normalize(nrm+vec3(bump.x,0.,bump.y)*mix(1.25,.2,smoothstep(30.,260.,d)));
  vec3 V=normalize(cameraPosition-p),Hv=normalize(V+sunDir);
  float ndl=max(dot(N,sunDir),0.),ndv=max(dot(N,V),.001),ndh=max(dot(N,Hv),0.),vdh=max(dot(V,Hv),0.);
  vec3 irradiance=sunColor*ndl+mix(groundColor,skyColor,.5+.5*N.y);
  float a2=rough*rough;a2*=a2;
  float dd=ndh*ndh*(a2-1.)+1.;
  float spec=a2/(PI*dd*dd)*.5/(ndl*sqrt(ndv*ndv*(1.-a2)+a2)+ndv*sqrt(ndl*ndl*(1.-a2)+a2)+.0001)*(.04+.96*pow(1.-vdh,5.));
  vec3 lit=base*irradiance*RECIPROCAL_PI+sunColor*spec*ndl;
  col=pow(lit,vec3(1./2.2));
 }else{
  float deep=clamp(field.b*1.16+n*.33+w*.04,0.,1.);
  vec3 sea=mix(vec3(.18,.83,.79),vec3(.0,.54,.67),smoothstep(.0,.52,deep));
  sea=mix(sea,vec3(.023,.29,.49),smoothstep(.36,1.,deep));
  sea=mix(vec3(.59,.91,.814),sea,smoothstep(0.,31.,-coast));
  float ripple=noise(q*vec2(.35,1.4)+noise(q*.18)*2.);
  float exposure=texture2D(beach,uv).g;
  sea=mix(mix(vec3(.21,.56,.47),vec3(.04,.46,.51),smoothstep(0.,26.,-coast)),sea,exposure);
  float surf=exposure*pow(.5+.5*cos(coast*1.53+noise(q*.24)*4.),4.)*(1.-smoothstep(1.,18.,-coast));
  col=sea+vec3(.77,.94,1.)*(.13*w+.12*n+(.25+ripple*.72)*surf+(.23*pow(ripple,9.)+.07*(ripple-.5))*(1.-smoothstep(600.,1900.,d)));
 }
 float fog=1.-exp(-mist*mist*d*d);
 gl_FragColor=vec4(mix(col,vec3(.794,.902,.964),fog),1.);
}`

export async function island(scene: T.Scene, sun: T.DirectionalLight, hemi: T.HemisphereLight, anisotropy: number) {
  const [{ bed, cover, w: cols, h: lines }, shore, beach, zones, clouds, ...photos] = await Promise.all([
    assetLattice(ASSET.bed, 'bed.png'),
    assetTexture(ASSET.shore, 'shore.jpg'),
    assetTexture(ASSET.beach, 'beach.png'),
    assetTexture(ASSET.zones, 'zones.png'),
    assetTexture(ASSET.sky, 'sky.jpg'),
    ...ASSET.ground.map((url, i) => assetImage(url, `ground/${LAYERS[i].name}.jpg`)),
  ])
  shore.anisotropy = zones.anisotropy = 4
  const ground = groundSet(photos, anisotropy), grain = grainTexture()
  function height(x: number, z: number) {
    const u = T.MathUtils.clamp(((x - left) / dx - 0.5) / 2, 0, 1198.999), v = T.MathUtils.clamp(((z - top) / dz - 0.5) / 2, 0, 1941.999), i = (u | 0) + (v | 0) * 1200, a = u % 1, b = v % 1
    return ((bed[i] * (1 - a) + bed[i + 1] * a) * (1 - b) + (bed[i + 1200] * (1 - a) + bed[i + 1201] * a) * b) * 0.01
  }
  const mat = new T.ShaderMaterial({
    uniforms: {
      beach: { value: beach }, shore: { value: shore }, zones: { value: zones }, grain: { value: grain },
      albedoMap: { value: ground.albedo }, detailMap: { value: ground.detail },
      mean: { value: ground.mean.slice(0, NATURAL) }, tint: { value: LAYERS.slice(0, NATURAL).map((l) => new T.Vector3(...l.tint)) }, tile: { value: LAYERS.slice(0, NATURAL).map((l) => l.tile) },
      sunDir: { value: sun.position.clone().normalize() },
      sunColor: { value: sun.color.clone().multiplyScalar(sun.intensity) },
      skyColor: { value: hemi.color.clone().multiplyScalar(hemi.intensity) },
      groundColor: { value: hemi.groundColor.clone().multiplyScalar(hemi.intensity) },
      mist: { value: 0.0004 },
    },
    vertexShader: vertex,
    fragmentShader: fragment,
  })
  // A shared georeferenced height lattice. Keep only near-shore tiles in the detailed mesh.
  // Normals come from the lattice itself (central differences), so shading is continuous across tile seams.
  const tile = 64, e = dx * 2
  for (let v = 0; v < 1943; v += tile)
    for (let u = 0; u < 1200; u += tile) {
      let water = true
      for (let j = v; j <= v + tile && water; j += 4)
        for (let i = u; i <= u + tile; i += 4)
          if (bed[j * 1200 + i] > -99) {
            water = false
            break
          }
      if (water) continue
      const g = new T.PlaneGeometry(tile * dx * 2, tile * dz * 2, tile, tile)
      g.rotateX(-Math.PI / 2)
      const x = left + (u * 2 + tile + 0.5) * dx, z = top + (v * 2 + tile + 0.5) * dz, pos = g.attributes.position, slope = new Float32Array(pos.count * 3)
      for (let i = 0; i < pos.count; i++) {
        const px = x + pos.getX(i), pz = z + pos.getZ(i)
        pos.setY(i, Math.max(-0.9, height(px, pz)))
        const sx = Math.max(-0.9, height(px - e, pz)) - Math.max(-0.9, height(px + e, pz)), sz = Math.max(-0.9, height(px, pz - e)) - Math.max(-0.9, height(px, pz + e)), len = Math.hypot(sx, 2 * e, sz)
        slope[i * 3] = sx / len
        slope[i * 3 + 1] = (2 * e) / len
        slope[i * 3 + 2] = sz / len
      }
      g.setAttribute('slope', new T.BufferAttribute(slope, 3))
      g.deleteAttribute('normal')
      g.deleteAttribute('uv')
      // Ground that finished plots cover completely is not drawn: nothing can poke through, and no pixel is shaded twice.
      const all = g.index!.array, keep: number[] = [], under = (k: number) => cover[(v + ((k / (tile + 1)) | 0)) * cols + u + (k % (tile + 1))]
      for (let i = 0; i < all.length; i += 3) if (!(under(all[i]) && under(all[i + 1]) && under(all[i + 2]))) keep.push(all[i], all[i + 1], all[i + 2])
      if (!keep.length) continue
      g.setIndex(keep)
      const mesh = new T.Mesh(g, mat)
      mesh.position.set(x, 0, z)
      scene.add(mesh)
      mesh.userData.terrain = true
    }
  const flat = new T.PlaneGeometry(44000, 44000)
  flat.setAttribute('slope', new T.BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]), 3))
  const sea = new T.Mesh(flat, mat)
  sea.rotation.x = -Math.PI / 2
  sea.position.y = -1
  scene.add(sea)
  const sky = new T.Mesh(
    new T.SphereGeometry(16000, 40, 24),
    new T.ShaderMaterial({
      uniforms: { clouds: { value: clouds } },
      side: T.BackSide,
      depthWrite: false,
      vertexShader: `varying vec3 dir;void main(){dir=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `uniform sampler2D clouds;varying vec3 dir;void main(){vec3 n=normalize(dir);float y=max(n.y,0.);vec3 c=mix(vec3(.794,.902,.964),vec3(.145,.531,.888),pow(y,.54));vec3 sky=texture2D(clouds,vec2(.5+.48*sin(atan(n.x,n.z)*2.),min(1.,y*1.7))).rgb; c=mix(c,sky,smoothstep(.0,.1,y)*(1.-smoothstep(.49,.9,y)));gl_FragColor=vec4(c+pow(max(0.,dot(n,normalize(vec3(-.8,.5,-.4)))),60.)*.36,1.);}`,
    }),
  )
  sky.renderOrder = -10
  scene.add(sky)
  const textures = [beach, shore, zones, clouds, grain, ground.albedo, ground.detail]
  return { height, mat, sky, mean: ground.mean, lattice: { bed, w: cols, h: lines }, dispose: () => textures.forEach((t) => t.dispose()) }
}

/**
 * Put the generated road network into the scene. The generator's material batches are split into 350 m tiles for
 * frustum and distance culling and draped on the terrain. (This used to be baked to public/roads.dat by bake.ts.)
 */
const PBR: Partial<Record<Mat, SurfaceName>> = { road: 'road', slab: 'walk', wall: 'kerb', grass: 'lawn' }
export function installRoads(scene: T.Scene, m: Meshes, palette: Palette, height: (x: number, z: number) => number, city: T.Material, shadow: T.Material) {
  const shades: number[] = []
  function shade(x: number, z: number, u: number, v: number, w: number, lift = 0.335) {
    const l = Math.hypot(x - u, z - v)
    if (!l) return
    const a = ((z - v) * w * 0.5) / l, b = ((u - x) * w * 0.5) / l
    for (const [px, pz] of [[x + a, z + b], [x - a, z - b], [u + a, v + b], [u + a, v + b], [u - a, v - b], [x - a, z - b]]) shades.push(px, height(px, pz) + lift, pz)
  }
  for (const [key, all] of m.data as Map<Mat, (typeof m.data extends Map<Mat, infer B> ? B : never)>) {
    const source = palette[key]
    const surface = PBR[key], tone = surface && look(surface)
    const material = new T.MeshLambertMaterial({ map: source.map, color: source.color, side: T.DoubleSide, polygonOffset: source.polygonOffset, polygonOffsetUnits: source.polygonOffsetUnits, polygonOffsetFactor: source.polygonOffsetFactor, transparent: source.transparent, opacity: source.opacity, depthWrite: source.depthWrite })
    const tiles = new Map<number, number[]>()
    for (let i = 0; i < all.idx.length; i += 3) {
      const a = all.idx[i] * 3, id = Math.floor(all.pos[a] / 350) * 100 + Math.floor(all.pos[a + 2] / 350)
      let list = tiles.get(id)
      if (!list) tiles.set(id, (list = []))
      list.push(all.idx[i], all.idx[i + 1], all.idx[i + 2])
    }
    const lookup = new Int32Array(all.pos.length / 3)
    for (const indices of tiles.values()) {
      let count = 0
      for (const a of indices) if (!lookup[a]) lookup[a] = ++count
      const pos = new Float32Array(count * 3), uv = new Float32Array(count * 2), idx = new Uint32Array(indices.length)
      indices.forEach((a, n) => {
        const k = lookup[a] - 1
        idx[n] = k
        pos[k * 3] = all.pos[a * 3]
        pos[k * 3 + 2] = all.pos[a * 3 + 2]
        pos[k * 3 + 1] = all.pos[a * 3 + 1] + height(all.pos[a * 3], all.pos[a * 3 + 2]) + 0.066
        uv[k * 2] = all.uv[a * 2]
        uv[k * 2 + 1] = all.uv[a * 2 + 1]
      })
      for (const a of indices) lookup[a] = 0
      const g = new T.BufferGeometry()
      g.setAttribute('position', new T.BufferAttribute(pos, 3))
      g.setAttribute('uv', new T.BufferAttribute(uv, 2))
      g.setIndex(new T.BufferAttribute(idx, 1))
      if (tone) {
        const info = new Uint8Array(count * 4)
        for (let i = 0; i < count; i++) info.set(tone, i * 4)
        g.setAttribute('info', new T.BufferAttribute(info, 4))
        g.setAttribute('tag', new T.BufferAttribute(new Uint8Array(count * 4), 4, true))
      } else g.computeVertexNormals()
      g.computeBoundingSphere()
      const mesh = new T.Mesh(g, tone ? city : material)
      mesh.userData.layer = key
      scene.add(mesh)
    }
    if (all.instances.length) {
      const mesh = new T.InstancedMesh(new T.BoxGeometry(), material, all.instances.length)
      all.instances.forEach((matrix, i) => {
        const a = matrix.clone()
        a.elements[13] += height(a.elements[12], a.elements[14]) + 0.066
        mesh.setMatrixAt(i, a)
        if (key === 'metal' && a.elements[5] > 8) {
          const x = a.elements[12], z = a.elements[14]
          shade(x, z, x + 7.4, z + 5.1, 0.22)
        }
        if (key === 'metal' && Math.abs(a.elements[5] - 0.14) < 0.01) {
          const x = a.elements[12] + 7.4, z = a.elements[14] + 5.1, ox = a.elements[8] * 0.5, oz = a.elements[10] * 0.5
          shade(x - ox, z - oz, x + ox, z + oz, 0.26)
        }
        if (key === 'dirt' && Math.abs(a.elements[5] - 0.2) < 0.01) {
          const x = a.elements[12] + 7.4, z = a.elements[14] + 5.1, ox = a.elements[8] * 0.5, oz = a.elements[10] * 0.5
          shade(x - ox, z - oz, x + ox, z + oz, 0.55)
        }
      })
      mesh.frustumCulled = false
      scene.add(mesh)
    }
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(shades, 3))
  const cast = new T.Mesh(g, shadow)
  cast.renderOrder = 4
  scene.add(cast)
}
