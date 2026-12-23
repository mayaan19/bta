import type { Meshes } from '../render/mesh'
import type { Path } from './junctions'
import { section } from './section'
import { at, frame } from './spline'

/** Twin-arm lights on raised medians and single-arm lights on collectors, placed outside intersection pockets. */
export function lights(paths: Path[], m: Meshes) {
  for (const p of paths) {
    const r = p.r
    if (r.type !== 0 && r.type !== 3) continue
    const interval = r.type === 0 ? 40 : 63
    for (let s = interval * 0.6; s < p.len - 15; s += interval) {
      if (p.cuts.some((c) => !c.j.join && Math.abs(c.s - s) < c.j.radius + 10)) continue
      const q = at(p.list, s), d = r.type === 0 ? 1 : s % 2 < 1 ? 1 : -1, side = section(r, d), pos = d * (side.edge + 0.78), heading = Math.atan2(q.dz, q.dx)
      if (!side.walk || r.l.lanes === 0) continue
      if (r.type === 3 && (r.a.y || r.b.y)) continue
      for (const sign of r.type === 0 ? [-1, 1] : [1]) {
        const x = pos * sign, k = d * sign
        m.box('metal', frame(q, x, 4.32), 0.16, 8.55, 0.16, heading)
        m.box('dirt', frame(q, x, 0.58), 0.28, 1.06, 0.28, heading)
        m.box('metal', frame(q, x - 1.25 * k, 8.56), 2.65, 0.14, 0.15, heading)
        m.box('dirt', frame(q, x - 2.72 * k, 8.52), 1.23, 0.2, 0.48, heading)
        m.box('white', frame(q, x - 2.72 * k, 8.41), 1.1, 0.045, 0.43, heading)
      }
    }
  }
}
