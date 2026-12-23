import { nearest, type Path } from './junctions'
import { at, ease, frame, sample, type Sample } from './spline'
import { section } from './section'
import type { Meshes, V } from '../render/mesh'
import { barrier, elevated } from './bridges'
import { paint } from './markings'

export type Opening = { start: number; end: number; side?: number }
// Split the work at the nose: taper and running lane in mainline stations,
// non-traversable gore between corresponding stations on the two alignments.
export function auxiliary(m: Meshes, roads: Path[], main: Path, cuts?: Map<Path, Opening[]>) {
  const openings: Opening[] = []
  if (main.r.type !== 1) return openings
  const { list, len } = main,
    cross = section(main.r, 1),
    edge = cross.edge,
    lane = cross.travel
  for (const ramp of roads.filter((q) => q.r.type === 2))
    for (const merge of [false, true]) {
      const sign = merge ? 1 : -1,
        origin = merge ? ramp.len : 0,
        q = at(ramp.list, origin),
        n = nearest(main, q.x, q.z),
        p = n.p
      const offset = p.dx * (q.z - p.z) - p.dz * (q.x - p.x),
        room = merge ? len - p.s : p.s
      if (
        Math.min(Math.abs(offset - lane), Math.abs(offset - edge)) > 2 ||
        Math.abs(p.y - q.y) > 0.55 ||
        p.dx * q.dx + p.dz * q.dz < 0.95 ||
        n.distance > edge + 2 ||
        room < 45
      )
        continue
      const length = Math.min(room, 112),
        run = Math.min(34, length - 45),
        start = merge ? p.s : p.s - length,
        end = merge ? p.s + length : p.s
      const rs = section(ramp.r, 1),
        w = rs.travel,
        lip = rs.edge
      const f = (s: number) => ease((length - Math.abs(s - p.s)) / (length - run)),
        outer = (s: number) => edge + (lip - cross.shoulder) * f(s)
      openings.push({ start, end })
      m.strip('road', list, start, end, edge, outer)
      if (elevated(main.r)) {
        m.strip('wall', list, start, end, edge, outer, -0.88)
        m.strip('wall', list, start, end, outer, outer, 0, -0.88)
      }
      const path = [at(list, start), ...list.filter((r) => r.s > start && r.s < end), at(list, end)].map(
        (r) => ({ ...r, x: r.x - r.dz * outer(r.s), z: r.z + r.dx * outer(r.s) }),
      )
      barrier(m, path, start, end, -0.35, !elevated(main.r))
      if (main.r.paint !== 'Off') {
        m.strip(
          'white',
          list,
          start,
          end,
          (s) => lane + w * f(s) - 0.085,
          (s) => lane + w * f(s) + 0.085,
          0.03,
        )
        for (let i = 2; i < length - 2; i += 5) {
          const s = p.s + i * sign
          if (f(s) * w > 0.42)
            m.strip(
              'white',
              list,
              Math.min(s, s + sign * 2),
              Math.max(s, s + sign * 2),
              lane - 0.085,
              lane + 0.085,
              0.032,
            )
        }
      }
      if (!cuts) continue
      const highways = roads.filter((r) => r.r.type === 1),
        span = Math.min(50, ramp.len * 0.43)
      // Tie the ramp's left lane boundary to the nose, retaining a full lane on its right.
      const target = frame(p, lane),
        key = merge ? 'b' : 'a',
        anchor = ramp.r[key]
      const handle = Math.hypot(anchor.hx, anchor.hz) || ramp.len / 3
      const fixed = {
        ...ramp.r,
        [key]: { x: target[0], z: target[2], y: p.y, hx: -sign * handle * p.dx, hz: -sign * handle * p.dz },
      }
      ramp.list = sample(fixed)
      const newLength = ramp.list[ramp.list.length - 1].s
      for (const row of ramp.list) row.s *= ramp.len / newLength
      const rows: { a: Sample; b: Sample; width: number }[] = []
      let owner = main,
        stop = 0
      for (let t = 0; t <= span; t++) {
        const b = at(ramp.list, origin - sign * t)
        const match = highways
          .map((r) => ({ r, ...nearest(r, b.x, b.z) }))
          .sort((a, b) => a.distance - b.distance)[0]
        if (t > 0) owner = match.r
        const a = t ? match.p : p,
          width = t ? match.distance - lane : 0
        if (width < -0.25 || Math.abs(a.y - b.y) > 2.8) break
        rows.push({ a, b, width })
        stop = t
        if (width >= cross.shoulder + section(ramp.r, -1).edge + 1.1) break
      }
      if (stop < 2) continue
      // Keep overlapping shoulders coplanar while they separate.
      for (const row of ramp.list) {
        const t = Math.abs(row.s - origin),
          grade = nearest(owner, row.x, row.z).p.y
        const far = merge ? ramp.r.a.y : ramp.r.b.y
        const y = rows[stop].a.y
        // Tangent parabolic vertical curves with a constant central grade.
        const f=(t-stop)/(ramp.len-stop), k=.16
        const rise=f<k ? f*f/(2*k) : f>1-k ? 1-k-(1-f)**2/(2*k) : f-k/2
        row.y = t <= stop ? grade : y + (far - y) * rise/(1-k)
      }
      for (const row of rows) row.b.y = at(ramp.list, row.b.s).y
      const last = rows[stop],
        lo = Math.min(origin, origin - sign * stop),
        hi = Math.max(origin, origin - sign * stop)
      cuts.get(ramp)!.push({ side: -1, start: lo, end: hi })
      const first = owner === main ? p.s : merge ? owner.len : 0
      cuts.get(owner)!.push({ start: Math.min(first, last.a.s), end: Math.max(first, last.a.s) })
      function point(i: number, k: number, h: number): V {
        const { a, b } = rows[i],
          v = frame(a, lane)
        return [v[0] + (b.x - v[0]) * k, v[1] + (b.y - v[1]) * k + h, v[2] + (b.z - v[2]) * k]
      }
      for (let i = 1; i <= stop; i++) {
        const band = (
          x: number,
          y: number,
          u: number,
          v: number,
          h: number,
          mat: 'road' | 'white' | 'wall',
        ) => m.poly(mat, [point(i - 1, x, h), point(i - 1, y, h), point(i, v, h), point(i, u, h)])
        band(0, 1, 0, 1, 0.009, 'road')
        if (elevated(main.r)) band(0, 1, 0, 1, -0.88, 'wall')
        if (main.r.paint === 'Off') continue
        // Clip the unit station quad by both parallel edges of each stripe.
        // Interpolate intersections on the border, not by clamping endpoints,
        // so the stripe stays straight even when it starts between samples.
        const slope = 0.86
        for (let t = 6; t + slope * rows[stop].width < stop; t += 2.55) {
          if (t > i + 0.3 || t < i - 1 - slope * rows[i].width) continue
          const vertex = (station: number, k: number) => ({
            pos: point(station, k, 0.052),
            q: station - slope * k * rows[station].width - t,
          })
          let polygon = [vertex(i - 1, 0), vertex(i - 1, 1), vertex(i, 1), vertex(i, 0)]
          for (const limit of [-0.27, 0]) {
            polygon = polygon.flatMap((v, index, poly) => {
              const u = poly[(index + poly.length - 1) % poly.length],
                inside = (q: number) => (limit === 0 ? q <= limit : q >= limit)
              const result = []
              if (inside(u.q) !== inside(v.q)) {
                const t = (limit - u.q) / (v.q - u.q)
                result.push({ pos: u.pos.map((x, i) => x + (v.pos[i] - x) * t) as V, q: limit })
              }
              if (inside(v.q)) result.push(v)
              return result
            })
          }
          if (polygon.length >= 3)
            m.poly(
              'white',
              polygon.map((v) => v.pos),
            )
        }
      }
      const arr = cuts.get(owner)!,
        cut = arr[arr.length - 1]
      if (main.r.paint !== 'Off') {
        paint(m, owner.list).line(cut.start, cut.end, lane, 0.18, 'white', 0.05)
        paint(m, ramp.list).line(lo, hi, 0, 0.18, 'white', 0.05)
        if (merge)
          paint(m, ramp.list).symbol(
            origin - Math.min(stop + 6, ramp.len * 0.7),
            w / 2,
            1,
            'merge',
            ramp.r.lane,
          )
      }
      // Paired striped impact attenuators set back from the painted nose.
      for (let i = 0; i < 4; i++) {
        const r = at(owner.list, last.a.s + sign * (1.6 - i * 0.45))
        m.box(
          i % 2 ? 'dirt' : 'yellow',
          frame(r, edge - 0.35, 0.4),
          0.64 + i * 0.06,
          0.8,
          0.46,
          Math.atan2(r.dz, r.dx),
        )
        const tail = at(ramp.list, origin - sign * (stop - 1.6 + i * 0.45))
        m.box(
          i % 2 ? 'dirt' : 'yellow',
          frame(tail, -section(ramp.r, -1).edge + 0.35, 0.4),
          0.64 + i * 0.06,
          0.8,
          0.46,
          Math.atan2(tail.dz, tail.dx),
        )
      }
      m.poly('wall', [point(stop, 0, 0), point(stop, 1, 0), point(stop, 1, -0.88), point(stop, 0, -0.88)])
    }
  return openings
}
