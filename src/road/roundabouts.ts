import { Meshes, type Mat, type V } from '../render/mesh'
import { at } from './spline'
import { section } from './section'
import type { Junction } from './junctions'
export function ring(
  m: Meshes,
  x: number,
  z: number,
  y: number,
  r: number,
  w: number,
  mat: Mat,
  height = 0,
  gap = 0,
  heading = 0,
) {
  const p = (a: number, d: number, h: number): V => [x + d * Math.cos(a), y + h, z + d * Math.sin(a)]
  for (let i = 0; i < 144; i++) {
    const a = heading + gap + (i * (Math.PI - gap)) / 72,
      b = heading + gap + ((i + 1) * (Math.PI - gap)) / 72
    m.poly(mat, [p(a, r - w, height), p(b, r - w, height), p(b, r, height), p(a, r, height)])
    if (height) m.poly('wall', [p(a, r, 0), p(b, r, 0), p(b, r, height), p(a, r, height)])
  }
}
export function roundabout(m: Meshes, j: Junction) {
  const { x, z, y } = j,
    r = j.radius - 5
  // The junction fan already fills the entire circulatory surface.
  const lanes = r >= 16 ? 2 : 1,
    inner = r - lanes * 3.6
  ring(m, x, z, y + 0.01, inner, inner, 'wall', 0.11)
  ring(m, x, z, y + 0.12, inner - .25, inner - .25, 'grass', 0.19)
  ring(m, x, z, y + 0.024, inner + 0.28, 0.16, 'yellow')
  if (lanes === 1) return
  const conflict = j.legs.flatMap(({ path, s }) =>
    [-1, 1].flatMap((d) => {
      if ((d < 0 ? s : path.len - s) < j.radius * 0.5) return []
      const p = at(path.list, s + d * j.radius)
      return [
        {
          angle: Math.atan2(p.z - z, p.x - x),
          width: Math.max(section(path.r, d).travel, section(path.r, -d).travel),
        },
      ]
    }),
  )
  const mid = r - 3.6,
    count = Math.round((2 * Math.PI * mid) / 4)
  const point = (angle: number, d: number): V => [x + d * Math.cos(angle), y + 0.046, z + d * Math.sin(angle)]
  for (let i = 0; i < count; i++) {
    const angle = (i * 2 * Math.PI) / count
    if (
      conflict.some(
        (c) =>
          Math.abs(Math.atan2(Math.sin(angle - c.angle), Math.cos(angle - c.angle))) * mid < c.width + 0.5,
      )
    )
      continue
    for (let n = -3; n < 3; n++) {
      const a = angle + (n * 0.35) / mid,
        b = a + 0.35 / mid
      m.poly('white', [
        point(a, mid - 0.09),
        point(a, mid + 0.09),
        point(b, mid + 0.09),
        point(b, mid - 0.09),
      ])
    }
  }
}
