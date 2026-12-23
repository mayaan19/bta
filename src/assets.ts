// Runtime assets. Everything the scene needs is imported through the module graph and inlined into the bundle,
// so the built index.html is fully self-contained: no public/ folder, no fetches, nothing to 404.
// Generated files (bake.sh): bed.png, beach.png, zones.png. shore.jpg and isle.png carry the surveyed coastline.
// Ground textures: tools/textures.py (photographs) and tools/surfaces.py (city surfaces).
import * as T from 'three'
import bed from './assets/bed.png?inline'
import shore from './assets/shore.jpg?inline'
import beach from './assets/beach.png?inline'
import zones from './assets/zones.png?inline'
import isle from './assets/isle.png?inline'
import sky from './assets/sky.jpg?inline'
import grass from './assets/ground/grass.jpg?inline'
import lawn from './assets/ground/lawn.jpg?inline'
import scrub from './assets/ground/scrub.jpg?inline'
import dirt from './assets/ground/dirt.jpg?inline'
import sand from './assets/ground/sand.jpg?inline'
import rock from './assets/ground/rock.jpg?inline'
import gravel from './assets/ground/gravel.jpg?inline'
import pavers from './assets/ground/pavers.jpg?inline'
import litter from './assets/ground/litter.jpg?inline'
import concrete from './assets/ground/concrete.jpg?inline'
import asphalt from './assets/ground/asphalt.jpg?inline'
import stone from './assets/ground/stone.jpg?inline'
import brick from './assets/ground/brick.jpg?inline'
import deck from './assets/ground/deck.jpg?inline'
import shrub from './assets/ground/shrub.jpg?inline'

export const ASSET = { bed, shore, beach, zones, isle, sky, ground: [grass, lawn, scrub, dirt, sand, rock, gravel, pavers, litter, concrete, asphalt, stone, brick, deck, shrub] }

export function assetImage(url: string, name: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(Error(`Missing asset ${name}. Regenerate it with \`bash bake.sh\` (see README.md).`))
    image.src = url
  })
}
/** The baked height lattice: centimetres per node, and which nodes lie fully under the city's own surfaces. */
export async function assetLattice(url: string, name: string) {
  const image = await assetImage(url, name), w = image.naturalWidth, h = image.naturalHeight, canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(image, 0, 0)
  const px = ctx.getImageData(0, 0, w, h).data, bed = new Int16Array(w * h), cover = new Uint8Array(w * h)
  for (let i = 0; i < bed.length; i++) {
    bed[i] = px[i * 4] * 256 + px[i * 4 + 1] - 20000
    cover[i] = px[i * 4 + 2] >> 7
  }
  return { bed, cover, w, h }
}
export async function assetTexture(url: string, name: string) {
  const texture = new T.Texture(await assetImage(url, name))
  texture.needsUpdate = true
  return texture
}
