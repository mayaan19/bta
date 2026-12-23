// PBR ground material set for the terrain shader.
// The ground albedo layers (tools/textures.py, tools/surfaces.py) are packed into one texture array; a second array carries, per layer, a
// tangent-space normal (RG), roughness (B) and height (A) derived here from the albedo. The height drives
// height-blended transitions (grass tufts over soil, sand over rock) and the cavity shading that gives the
// ground its depth.
import * as T from 'three'

/** Layer order is fixed: it matches ASSET.ground and the indices used in the terrain shader. */
export const LAYERS = [
  // name, tile size in metres, normal strength, base roughness, linear tint
  { name: 'grass', tile: 3.4, bump: 2.6, rough: 0.93, tint: [1, 1, 1] },
  { name: 'lawn', tile: 3.0, bump: 2.0, rough: 0.9, tint: [0.92, 0.96, 0.86] },
  { name: 'scrub', tile: 5.6, bump: 2.8, rough: 0.96, tint: [0.96, 1, 0.9] },
  { name: 'dirt', tile: 4.4, bump: 3.0, rough: 0.96, tint: [1.04, 0.99, 0.92] },
  { name: 'sand', tile: 3.2, bump: 1.6, rough: 0.9, tint: [1.3, 1.19, 0.97] },
  { name: 'rock', tile: 7.0, bump: 3.4, rough: 0.82, tint: [1.02, 1, 0.96] },
  { name: 'gravel', tile: 2.6, bump: 2.6, rough: 0.9, tint: [1.42, 1.4, 1.36] },
  { name: 'pavers', tile: 3.6, bump: 1.5, rough: 0.72, tint: [1.12, 1.1, 1.05] },
  { name: 'litter', tile: 3.4, bump: 2.2, rough: 0.96, tint: [0.92, 0.95, 0.84] },
  // City surfaces (render/city.ts). Tile sizes match the laying pattern: 6 slabs, 24 half bricks, 14 boards.
  { name: 'concrete', tile: 5.2, bump: 0.8, rough: 0.84, tint: [1, 1, 1] },
  { name: 'asphalt', tile: 3.1, bump: 1.5, rough: 0.93, tint: [1, 1, 1] },
  { name: 'stone', tile: 4.8, bump: 0.9, rough: 0.7, tint: [1, 1, 1] },
  { name: 'brick', tile: 2.4, bump: 1.3, rough: 0.86, tint: [1, 1, 1] },
  { name: 'deck', tile: 2.1, bump: 1.4, rough: 0.8, tint: [1, 1, 1] },
  { name: 'shrub', tile: 3.2, bump: 2.6, rough: 0.92, tint: [1, 1, 1] },
] as const
/** Layers the terrain shader blends; the rest belong to the city. */
export const NATURAL = 9

const N = 512
export function groundSet(images: HTMLImageElement[], anisotropy: number) {
  const layers = images.length, albedo = new Uint8Array(N * N * 4 * layers), detail = new Uint8Array(N * N * 4 * layers)
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = N
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  const mean: T.Vector3[] = []
  const linear = (v: number) => (v / 255) ** 2.2
  images.forEach((image, layer) => {
    ctx.drawImage(image, 0, 0, N, N)
    const px = ctx.getImageData(0, 0, N, N).data, base = layer * N * N * 4
    albedo.set(px, base)
    const lum = new Float32Array(N * N)
    let r = 0, g = 0, b = 0, avg = 0
    for (let i = 0; i < N * N; i++) {
      lum[i] = (0.3 * px[i * 4] + 0.59 * px[i * 4 + 1] + 0.11 * px[i * 4 + 2]) / 255
      avg += lum[i]
      r += linear(px[i * 4])
      g += linear(px[i * 4 + 1])
      b += linear(px[i * 4 + 2])
    }
    avg /= N * N
    mean.push(new T.Vector3(r, g, b).divideScalar(N * N))
    // Height: luminance, smoothed over 3 × 3 texels so the normal map follows forms rather than JPEG grain.
    const at = (x: number, y: number) => lum[((y + N) % N) * N + ((x + N) % N)]
    const h = new Float32Array(N * N)
    let lo = 1, hi = 0
    for (let y = 0; y < N; y++)
      for (let x = 0; x < N; x++) {
        let v = 0
        for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) v += at(x + i, y + j)
        h[y * N + x] = v /= 9
        lo = Math.min(lo, v)
        hi = Math.max(hi, v)
      }
    const H = (x: number, y: number) => h[((y + N) % N) * N + ((x + N) % N)]
    const spec = LAYERS[layer]
    for (let y = 0; y < N; y++)
      for (let x = 0; x < N; x++) {
        const gx = H(x + 1, y - 1) + 2 * H(x + 1, y) + H(x + 1, y + 1) - H(x - 1, y - 1) - 2 * H(x - 1, y) - H(x - 1, y + 1)
        const gy = H(x - 1, y + 1) + 2 * H(x, y + 1) + H(x + 1, y + 1) - H(x - 1, y - 1) - 2 * H(x, y - 1) - H(x + 1, y - 1)
        const nx = -gx * spec.bump, ny = -gy * spec.bump, len = Math.hypot(nx, ny, 1), i = base + (y * N + x) * 4
        detail[i] = 127.5 + (127.5 * nx) / len
        detail[i + 1] = 127.5 + (127.5 * ny) / len
        detail[i + 2] = 255 * Math.min(1, Math.max(0.15, spec.rough - (lum[y * N + x] - avg) * 0.35))
        detail[i + 3] = (255 * (h[y * N + x] - lo)) / (hi - lo || 1)
      }
  })
  const array = (data: Uint8Array<ArrayBuffer>, srgb: boolean) => {
    const t = new T.DataArrayTexture(data, N, N, layers)
    t.format = T.RGBAFormat
    t.type = T.UnsignedByteType
    t.colorSpace = srgb ? T.SRGBColorSpace : T.NoColorSpace
    t.wrapS = t.wrapT = T.RepeatWrapping
    t.minFilter = T.LinearMipmapLinearFilter
    t.magFilter = T.LinearFilter
    t.generateMipmaps = true
    t.anisotropy = anisotropy
    t.needsUpdate = true
    return t
  }
  return { albedo: array(albedo, true), detail: array(detail, false), mean }
}

/** Four channels of tileable value noise. Sampled at several scales it replaces dozens of per-pixel hashes. */
export function grainTexture() {
  const n = 256, data = new Uint8Array(n * n * 4)
  let seed = 9173
  for (let i = 0; i < data.length; i++) data[i] = ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 24) & 255
  const t = new T.DataTexture(data, n, n, T.RGBAFormat)
  t.wrapS = t.wrapT = T.RepeatWrapping
  t.minFilter = T.LinearMipmapLinearFilter
  t.magFilter = T.LinearFilter
  t.generateMipmaps = true
  t.needsUpdate = true
  return t
}
