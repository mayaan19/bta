import { Meshes } from '../render/mesh'
import { at, frame, type Sample } from './spline'
import { nearest, type Path } from './junctions'
import type { Road } from './model'
import type { profile } from './transitions'
import type { Opening } from './ramps'
import { section } from './section'
export function barrier(m: Meshes, list: Sample[], a: number, b: number, x: number, metal: boolean) {
  if (b <= a) return
  const profile = metal
    ? [
        [-0.04, 0.47],
        [0.05, 0.54],
        [-0.04, 0.64],
        [0.05, 0.73],
        [-0.04, 0.83],
      ]
    : [
        [-0.34, 0],
        [-0.34, 0.13],
        [-0.17, 0.39],
        [-0.14, 0.94],
        [-0.1, 0.98],
        [0.1, 0.98],
        [0.14, 0.94],
        [0.17, 0.39],
        [0.34, 0.13],
        [0.34, 0],
      ]
  profile
    .slice(1)
    .forEach(([w, h], i) =>
      m.strip(
        metal ? 'metal' : i === 0 || i === 8 ? 'dirt' : 'wall',
        list,
        a,
        b,
        x + profile[i][0],
        x + w,
        profile[i][1],
        h,
      ),
    )
  if (!metal) {
    for (const t of [a, b])
      m.poly(
        'wall',
        profile.map(([w, h]) => frame(at(list, t), x + w, h)),
      )
  }
  for (let s = a; s <= b; s += metal ? 2.6 : 4) {
    const p = at(list, s),
      angle = Math.atan2(p.dz, p.dx)
    if (metal) {
      m.box('metal', frame(p, x, 0.415), 0.14, 0.83, 0.13, angle)
      m.box('dirt', frame(p, x, 0.64), 0.18, 0.05, 0.05, angle)
      if (s === a || s > b - 2.6) m.box('metal', frame(p, x, 0.59), 0.21, 0.48, 0.48, angle)
    } else {
      m.box('dirt', frame(p, x, 0.985), 0.21, 0.012, 0.035, angle)
      m.box('dirt', frame(p, x, 0.62), 0.325, 0.62, 0.022, angle)
      if (x) m.box('tire', frame(p, x, 0.085), 0.69, 0.09, 0.35, angle)
    }
    if (Math.round((s - a) / (metal ? 2.6 : 4)) % 3 === 0)
      m.box('yellow', frame(p, x, metal ? 0.85 : 1), 0.15, 0.064, 0.18, angle)
  }
}
export const elevated = (r: Road) =>
  r.bridge === 'Bridge' || (r.bridge !== 'Ground' && Math.max(r.a.y, r.b.y) > 0.2)
export function structure(
  m: Meshes,
  paths: Path[],
  path: Path,
  a: number,
  b: number,
  openings: Opening[],
  profiles: ReturnType<typeof profile>[],
) {
  const { r, list } = path,
    l = -section(r, -1).total,
    h = section(r, 1).total,
    mid = (l + h) / 2,
    wide = h - l > 13
  const outer = (d: number) => (s: number) => {
    const q = profiles[d < 0 ? 0 : 1](s)
    return d * (q.edge + q.walk)
  }
  if (elevated(r)) {
    m.strip('wall', list, a, b, outer(-1), outer(1), -0.88)
    for (const d of [-1, 1]) m.strip('wall', list, a, b, outer(d), outer(d), 0, -0.88)
    const count = Math.max(2, Math.ceil((h - l) / 4)),
      girders = Array.from({ length: count }, (_, i) => l + ((h - l) * (i + 0.5)) / count)
    for (const x of girders) {
      for (const d of [-1, 1]) m.strip('wall', list, a, b, x + d * 0.46, x + d * 0.32, -0.88, -1.53)
      m.strip('dirt', list, a, b, x - 0.32, x + 0.32, -1.53)
    }
    for (let s = a + 14; s < b - 2; s += 30) {
      const p = at(list, s),
        angle = Math.atan2(p.dz, p.dx),
        columns = wide ? [l + (h - l) * 0.24, h - (h - l) * 0.24] : [mid]
      if (
        p.y < 3.65 ||
        columns.some((x) =>
          paths.some((other) => {
            if (other === path) return false
            const [px, , pz] = frame(p, x),
              n = nearest(other, px, pz)
            return (
              n.p.y < p.y - 2 &&
              n.distance < Math.max(section(other.r, 1).total, section(other.r, -1).total) + 2.9
            )
          }),
        )
      )
        continue
      m.box('wall', frame(p, mid, -1.2), h - l - 1, 0.64, 0.52, angle)
      for (const x of girders) {
        m.box('metal', frame(p, x, -1.59), 0.77, 0.12, 0.7, angle)
        m.box('wall', frame(p, x, -1.73), 1.08, 0.16, 0.98, angle)
      }
      // Chamfered crosshead with a recessed lower arris.
      const beam = (d: number, t: number, y: number, w: number) => {
        const v = frame(p, mid + d * ((h - l) / 2 - w), y)
        v[0] += p.dx * t
        v[2] += p.dz * t
        return v
      }
      const profile = [
        [-0.84, -1.81, 0.54],
        [0.84, -1.81, 0.54],
        [0.96, -1.93, 0.42],
        [0.96, -2.37, 0.42],
        [0.82, -2.51, 0.56],
        [-0.82, -2.51, 0.56],
        [-0.96, -2.37, 0.42],
        [-0.96, -1.93, 0.42],
      ]
      const face = (d: number) => profile.map(([t, y, w]) => beam(d, t, y, w))
      const left = face(-1),
        right = face(1)
      m.poly('wall', left)
      m.poly('wall', right)
      for (let i = 0; i < left.length; i++) {
        const j = (i + 1) % left.length
        m.poly('wall', [left[i], right[i], right[j], left[j]])
      }
      m.box('dirt', frame(p, mid, -2.51), h - l - 1.04, 0.05, 1.8, angle)
      for (const x of columns) {
        const top = p.y - 2.53
        function shell(
          y: number,
          z: number,
          r0: number,
          r1: number,
          mat: 'wall' | 'dirt' | 'metal',
          pipe = false,
        ) {
          function v(i: number, height: number, radius: number) {
            const t = (i * Math.PI) / 32,
              along = radius * Math.cos(t),
              across = radius * Math.sin(t)
            const q = frame(p, x + (pipe ? 1.42 : 0) + across * (pipe ? 1 : 1.32), height - p.y)
            q[0] += along * p.dx
            q[2] += along * p.dz
            return q
          }
          for (let i = 0; i < 64; i++)
            m.poly(mat, [v(i, y, r0), v(i + 1, y, r0), v(i + 1, z, r1), v(i, z, r1)])
        }
        m.box('wall', frame(p, x, 0.115 - p.y), 3.5, 0.38, 2.84, angle)
        shell(0.305, 0.43, 1.09, 0.9, 'dirt')
        shell(0.43, top - 0.46, 0.9, 0.79, 'wall')
        shell(top - 0.46, top, 0.79, 1.19, 'wall')
        for (let y = 0.95; y < top - 0.46; y += 1.4) {
          const rad = 0.907 - (0.11 * (y - 0.43)) / (top - 0.89)
          shell(y, y + 0.018, rad, rad, 'dirt')
        }
        if (x === columns[0]) {
          shell(0.31, p.y - 0.88, 0.09, 0.09, 'metal', true)
          for (let y = 0.6; y < top; y += 1.5)
            m.box('dirt', frame(p, x + 1.29, y - p.y), 0.5, 0.066, 0.21, angle)
        }
      }
    }
  }
  if (elevated(r) || r.type === 1 || r.type === 2)
    for (const side of [-1, 1]) {
      const x = -side * 0.35,
        edge = outer(side)
      const rail = list.map((p) => ({ ...p, x: p.x - p.dz * edge(p.s), z: p.z + p.dx * edge(p.s) }))
      if (!elevated(r))
        for (const { s, j } of path.cuts)
          if (j.join && j.legs.some((l) => elevated(l.path.r))) {
            const p = at(rail, s)
            m.box('metal', frame(p, x, 0.71), 0.29, 0.47, 1.35, Math.atan2(p.dz, p.dx))
          }
      let begin = a
      for (const cut of openings.filter((o) => (o.side ?? 1) === side)) {
        if (cut.end <= a || cut.start >= b) continue
        barrier(m, rail, begin, Math.min(b, cut.start), x, !elevated(r))
        begin = Math.max(begin, cut.end)
      }
      barrier(m, rail, begin, b, x, !elevated(r))
    }
}
