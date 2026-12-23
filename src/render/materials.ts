import * as T from 'three'
export type Palette = ReturnType<typeof materials>
export function materials(aniso: number) {
  let seed = 4123
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  function surface(kind: string, base: number[], meter: number, noise: number) {
    const grass = kind === 'grass',
      paint = kind === 'paint',
      road = kind === 'road',
      n = 512
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = n
    const ctx = canvas.getContext('2d')!,
      img = ctx.createImageData(n, n),
      data = img.data
    const cloud = new Float32Array(n * n)
    for (let g = 4; g <= 256; g *= 2) {
      const cells = Float32Array.from({ length: g * g }, () => rand() - 0.5)
      for (let y = 0; y < n; y++) {
        const v = (y * g) / n,
          j = Math.floor(v),
          b = v - j
        for (let x = 0; x < n; x++) {
          const u = (x * g) / n,
            i = Math.floor(u),
            a = u - i,
            k = j * g,
            l = ((j + 1) % g) * g,
            m = (i + 1) % g
          cloud[y * n + x] +=
            ((cells[k + i] * (1 - a) + cells[k + m] * a) * (1 - b) +
              (cells[l + i] * (1 - a) + cells[l + m] * a) * b) *
            (grass ? 11 : 6)
        }
      }
    }
    for (let i = 0; i < n * n; i++) {
      const v = cloud[i] + (rand() - 0.5) * noise
      for (let c = 0; c < 3; c++) data[i * 4 + c] = base[c] + v
      if (paint && (v < -noise * 0.37 || cloud[i] < -7.8)) for (let c = 0; c < 3; c++) data[i * 4 + c] *= 0.7
      data[i * 4 + 3] = 255
    }
    ctx.putImageData(img, 0, 0)
    if (!grass) {
      for (let i = 0; i < (road ? 32 : 90); i++) {
        let x = rand() * n,
          y = rand() * n
        ctx.strokeStyle = `rgba(25,21,18,${rand() * 0.27})`
        ctx.lineWidth = rand() * 1.6
        ctx.beginPath()
        ctx.moveTo(x, y)
        for (let j = 0; j < (road && i < 5 ? 50 : 5); j++)
          ctx.lineTo((x += rand() * 8), (y += rand() * 12 - 6))
        ctx.stroke()
      }
      if (road) {
        ctx.fillStyle = '#15171a28'
        ctx.fillRect(96, 158, 46, 90)
        ctx.fillRect(95, 158, 2, 91)
        ctx.fillRect(0, 0, 2, 512)
        ctx.fillRect(0, 280, 512, 1)
      }
      if (kind === 'slab') {
        ctx.fillStyle = '#25232795'
        ctx.fillRect(0, 0, 512, 4)
        ctx.fillRect(0, 0, 3, 512)
      }
      if (kind === 'wall') {
        for (let i = 0; i < 48; i++) {
          ctx.fillStyle = '#3c271516'
          ctx.fillRect(rand() * 512, 0, rand() * 8, rand() * 120)
        }
        ctx.fillStyle = '#34282077'
        ctx.fillRect(0, 0, 3, 512)
      }
    }
    const map=new T.DataTexture(new Uint8Array(ctx.getImageData(0,0,n,n).data.buffer),n,n)
    map.generateMipmaps=true;map.magFilter=T.LinearFilter;map.minFilter=T.LinearMipMapLinearFilter;map.flipY=true;map.needsUpdate=true
    map.wrapS = map.wrapT = T.RepeatWrapping
    map.repeat.set(1 / meter, 1 / meter)
    map.anisotropy = aniso
    map.colorSpace = T.SRGBColorSpace
    return new T.MeshStandardMaterial({
      map,
      bumpMap: map,
      bumpScale: grass ? 0.035 : 0.024,
      roughnessMap: map,
      roughness: grass ? 2 : 3.7,
      metalness: kind === 'metal' ? 0.46 : 0.015,
      side: T.DoubleSide,
      polygonOffset: paint,
      polygonOffsetFactor: paint ? -1 : 0,
      polygonOffsetUnits: paint ? -2 : 0,
      alphaTest: paint ? 0.35 : 0,
    })
  }
  const grass = surface('grass', [112, 128, 89], 118, 60),
    road = surface('road', [65, 67, 69], 10, 42),
    slab = surface('slab', [167, 165, 155], 2.4, 26),
    wall = surface('wall', [150, 148, 141], 3, 31),
    metal = surface('metal', [187, 186, 179], 2, 39),
    white = surface('paint', [211, 209, 198], 3, 82),
    yellow = white.clone(),
    tire = road.clone(),
    red = road.clone(),
    dirt = wall.clone()
  yellow.color.set('#ffca40')
  tire.color.set('#ededed')
  red.color.setRGB(2.12,.58,.42)
  dirt.color.set('#928979')
  const wear = road.clone()
  wear.transparent = true
  wear.opacity = 0.18
  wear.depthWrite = false
  wear.polygonOffset = true
  wear.polygonOffsetFactor = -2
  wear.polygonOffsetUnits = -3
  return { grass, road, slab, metal, wall, white, yellow, tire, red, dirt, wear }
}
