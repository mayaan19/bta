import type { World, Road, Circle } from './model'
import { at, controls, dist, frame, sample, type Sample } from './spline'
import { section } from './section'
import { Meshes, type V } from '../render/mesh'
export type Cut = { s: number; j: Junction }
export type Path = { r: Road; list: Sample[]; len: number; cuts: Cut[]; phase?: number }
export type Junction = {
  x: number
  z: number
  y: number
  legs: { path: Path; s: number }[]
  radius: number
  circle?: Circle
  join?: boolean
}
export function nearest(path: Path, x: number, z: number) {
  let distance = Infinity,
    s = 0
  for (let i = 1; i < path.list.length; i++) {
    const a = path.list[i - 1],
      b = path.list[i],
      l = b.s - a.s || 1,
      t = Math.min(1, Math.max(0, ((x - a.x) * (b.x - a.x) + (z - a.z) * (b.z - a.z)) / (l * l))),
      d = Math.hypot(x - a.x - t * (b.x - a.x), z - a.z - t * (b.z - a.z))
    if (d < distance) {
      s = a.s + l * t
      distance = d
    }
  }
  return { distance, s, p: at(path.list, s) }
}
export function solve(w: World) {
  // Resolve nearby, nearly opposed endpoint tangents into one common frame.
  // Work on copies so solving a preview never changes the editor handles.
  const ends = w.roads.flatMap((r) =>
    [r.a, r.b].map((p, i) => {
      const q = controls(r)[i ? 2 : 1],
        len = Math.hypot(q.x - p.x, q.z - p.z) || 1
      return { p, len, x: (q.x - p.x) / len, z: (q.z - p.z) / len }
    }),
  )
  const aligned = ends.map((e) => {
    const near = ends.filter((o) => dist(e.p, o.p) < 0.38 && Math.abs(o.p.y - e.p.y) < 0.65)
    const other = near.find((o) => o !== e)
    if (near.length !== 2 || !other || e.x * other.x + e.z * other.z > -0.85) return e.p
    const angle = Math.atan2(e.z - other.z, e.x - other.x)
    return {
      x: (e.p.x + other.p.x) / 2,
      z: (e.p.z + other.p.z) / 2,
      y: (e.p.y + other.p.y) / 2,
      hx: e.len * Math.cos(angle),
      hz: e.len * Math.sin(angle),
    }
  })
  const paths: Path[] = w.roads.map((r, i) => {
      const list = sample({ ...r, a: aligned[2 * i], b: aligned[2 * i + 1] })
      return { list, r, len: list[list.length - 1].s, cuts: [] }
    }),
    js: Junction[] = w.circles.map((circle) => ({ ...circle, y: 0, circle, legs: [] }))
  function connect(j: Junction, path: Path, s: number) {
    if (!j.legs.some((l) => l.path === path)) {
      j.legs.push({ path, s })
      path.cuts.push({ j, s })
    }
  }
  for (const j of js)
    for (const p of paths) {
      const n = nearest(p, j.x, j.z)
      if (n.distance < j.radius * 0.68 && n.p.y < 0.7) connect(j, p, n.s)
    }
  const bounds = new Map(paths.map(p=>{
    const x=p.list.map(v=>v.x),z=p.list.map(v=>v.z)
    return [p,[Math.min(...x)-.4, Math.max(...x)+.4, Math.min(...z)-.4,Math.max(...z)+.4]]
  }))
  paths.forEach((a, i) => {
    for (const b of paths.slice(i + 1)) {
      const u=bounds.get(a)!,v=bounds.get(b)!
      if(u[1]<v[0]||v[1]<u[0]||u[3]<v[2]||v[3]<u[2])continue
      function hit(s: number, t: number) {
        const p = at(a.list, s),
          q = at(b.list, t)
        if (Math.abs(p.y - q.y) > 0.65) return
        let j = js.find((j) => dist(j, p) < (j.circle ? j.radius : 1) && Math.abs(j.y - p.y) < 0.7)
        if (!j) {
          j = { ...p, legs: [], radius: 0 }
          js.push(j)
        }
        connect(j, a, s)
        connect(j, b, t)
      }
      for (const s of [0, a.len]) {
        const p = at(a.list, s),
          n = nearest(b, p.x, p.z)
        if (n.distance < 0.38) hit(s, n.s)
      }
      for (const t of [0, b.len]) {
        const p = at(b.list, t),
          n = nearest(a, p.x, p.z)
        if (n.distance < 0.38) hit(n.s, t)
      }
      for (let k = 1; k < a.list.length; k++) {
        const p = a.list[k - 1],
          q = a.list[k],
          dx = q.x - p.x,
          dz = q.z - p.z
        for (let h = 1; h < b.list.length; h++) {
          const u = b.list[h - 1]
          if (Math.abs(u.x - p.x) > 4 || Math.abs(u.z - p.z) > 4) continue
          const v = b.list[h],
            ex = v.x - u.x,
            ez = v.z - u.z,
            det = dx * ez - dz * ex
          if (Math.abs(det) < 1e-7) continue
          const x = u.x - p.x,
            z = u.z - p.z,
            s = (x * ez - z * ex) / det,
            t = (x * dz - z * dx) / det
          if (s >= 0 && s <= 1 && t >= 0 && t <= 1) hit(p.s + s * (q.s - p.s), u.s + t * (v.s - u.s))
        }
      }
    }
  })
  for (const j of js) {
    if (j.circle) {
      j.radius += 5
      continue
    }
    const count = j.legs.reduce((n, { s, path }) => n + (s > 1 && s < path.len - 1 ? 2 : 1), 0)
    j.join = count === 2
    const dir = j.legs.map(({ path, s }) => {
      const q = at(path.list, s),
        d = s > 1 ? -1 : 1
      return [q.dx * d, q.dz * d]
    })
    const bend = j.join && dir.length === 2 && dir[0][0] * dir[1][0] + dir[0][1] * dir[1][1] > -0.998
    const width = Math.max(
      ...j.legs.map(({ path: { r } }) => Math.max(section(r, -1).edge, section(r, 1).edge)),
    )
    j.radius = j.join && !bend ? 0 : width + 7
  }
  // Replace a sharp two-leg node by two halves of one tangent cubic. Rebase
  // every downstream cut before propagating dash phase through the chain.
  for (const j of js) {
    if (!j.join || !j.radius || j.legs.length !== 2) continue
    const ends = j.legs.map((l) => {
      const { path, s } = l,
        d = s < 1 ? 1 : -1
      const free = Math.min(
        path.len,
        ...path.cuts.filter((c) => c.j !== j).map((c) => Math.abs(c.s - s) - c.j.radius),
      )
      const run = Math.min(j.radius * 1.6, free * 0.42)
      const q = at(path.list, s + run * d)
      return {
        l,
        q,
        d,
        run,
        p: { x: q.x, z: q.z, y: q.y, hx: -d * q.dx * run * 0.56, hz: -d * q.dz * run * 0.56 },
      }
    })
    if (ends.some((e) => e.run < 2)) continue
    const curve = sample({ ...ends[0].l.path.r, a: ends[0].p, b: ends[1].p })
    const index = curve.findIndex((q) => q.t >= 0.5)
    for (const [i, { l, q, d }] of ends.entries()) {
      const p = l.path,
        old = p.len
      const part = (i === 0 ? curve.slice(0, index + 1).reverse() : curve.slice(index)).map((v) => ({
        ...v,
        dx: v.dx * d * (i ? 1 : -1),
        dz: v.dz * d * (i ? 1 : -1),
      }))
      if (d < 0) part.reverse()
      const rest = p.list.filter((v) => d * (v.s - q.s) > 1e-5)
      p.list = d > 0 ? [...part, ...rest] : [...rest, ...part]
      let length = 0
      p.list.forEach((v, i) => {
        if (i) length += dist(v, p.list[i - 1])
        v.s = length
      })
      p.len = length
      for (const cut of p.cuts) {
        if (cut.j === j) cut.s = d > 0 ? 0 : length
        else if (d > 0) cut.s += length - old
        cut.j.legs.find((leg) => leg.path === p)!.s = cut.s
      }
    }
    Object.assign(j, { x: curve[index].x, z: curve[index].z, y: curve[index].y, radius: 0 })
  }
  for (const p of paths) p.cuts.sort((a, b) => a.s - b.s)
  for (const initial of paths) {
    if (initial.phase !== undefined) continue
    initial.phase = 0
    const queue = [initial]
    for (const p of queue)
      for (const { s, j } of p.cuts)
        if (j.join)
          for (const leg of j.legs) {
            const q = leg.path
            if (q.phase !== undefined) continue
            const phase = p.phase! + s
            q.phase = (s < 1 === leg.s < 1 ? 3 - phase : phase) - leg.s
            queue.push(q)
          }
  }
  return { paths, js }
}
export function junction(mesh: Meshes, j: Junction) {
  if (!j.radius) return
  function armSection(r: Road, d: number) {
    const side = section(r, d)
    if (j.circle) {
      side.total += 0.84
      side.edge += 0.84
      side.travel += 0.84
      side.inner += 0.84
    }
    return side
  }
  const arms = j.legs
    .flatMap(({ path, s }) =>
      [-1, 1].flatMap((d) => {
        if ((d < 0 ? s : path.len - s) < j.radius * 0.5) return []
        const p = at(path.list, s + d * j.radius)
        p.dx *= d
        p.dz *= d
        return [
          {
            p,
            lane: path.r.lane,
            marked: path.r.paint !== 'Off',
            l: armSection(path.r, -d),
            r: armSection(path.r, d),
            angle: Math.atan2(p.dz, p.dx),
          },
        ]
      }),
    )
    .sort((a, b) => a.angle - b.angle)
  const center: V = [j.x, j.y, j.z]
  arms.forEach((a, i) => {
    const b = arms[(i + 1) % arms.length],
      u = frame(a.p, a.r.edge),
      v = frame(b.p, -b.l.edge),
      U = frame(a.p, a.r.total),
      V = frame(b.p, -b.l.total)
    mesh.poly('road', [center, frame(a.p, -a.l.edge), u])
    if (j.circle) {
      const point = (x: number, t: number, y: number): V => {
        const v = frame(a.p, x, y)
        v[0] += a.p.dx * t
        v[2] += a.p.dz * t
        return v
      }
      const tip = 0.65
      for (let n = 0; n < 24; n++) {
        const t = (i: number) => -4.7 + (i * (tip + 4.7)) / 24
        const width = (s: number) =>
          Math.sqrt(Math.max(0, 0.68 ** 2 - Math.max(0, 0.68 - Math.min(s + 4.7, tip - s)) ** 2))
        const l = t(n),
          r = t(n + 1),
          x = width(l),
          z = width(r)
        mesh.poly('slab', [point(-x, l, 0.15), point(x, l, 0.15), point(z, r, 0.15), point(-z, r, 0.15)])
        for (const d of [-1, 1])
          mesh.poly('wall', [
            point(x * d, l, 0.15),
            point(z * d, r, 0.15),
            point(z * d, r, 0),
            point(x * d, l, 0),
          ])
      }
    }
    if (!j.circle && a.l.lanes > 1) {
      const opposite = arms.find((o) => o.p.dx * a.p.dx + o.p.dz * a.p.dz < -0.94)
      if (opposite) {
        for (let n = 1; n < Math.min(a.l.lanes, opposite.r.lanes); n++) {
          const p = frame(a.p, -a.l.inner - n * a.lane, 0.035),
            q = frame(opposite.p, opposite.r.inner + n * opposite.lane, 0.035)
          const guide = (t: number, w: number): V => [
            p[0] * (1 - t) + q[0] * t + w * a.p.dz,
            p[1] * (1 - t) + q[1] * t,
            p[2] * (1 - t) + q[2] * t - w * a.p.dx,
          ]
          const count = Math.ceil(j.radius * 0.5)
          for (let i = 0; i < count; i++)
            mesh.poly('white', [
              guide(i / count, 0),
              guide((i + 0.35) / count, 0),
              guide((i + 0.35) / count, 0.135),
              guide(i / count, 0.135),
            ])
        }
      }
    }
    // Exact tangent circular returns with a parallel, normal-offset outer curb.
    const points: V[] = [u]
    const addArc = (cx: number, cz: number, r: number, start: number, sweep: number) => {
      const count = Math.max(10, Math.ceil(Math.abs(sweep) * 24))
      for (let n = 0; n <= count; n++) {
        const angle = start + (sweep * n) / count
        points.push([cx + r * Math.cos(angle), j.y, cz + r * Math.sin(angle)])
      }
    }
    const gap = (b.angle - a.angle + Math.PI * 2) % (2 * Math.PI)
    if (j.circle) {
      const radius = j.radius - 5,
        fillet = 5
      function tangent(p: Sample, c: V, d: number) {
        const x = c[0] - p.dz * d * fillet - j.x,
          z = c[2] + p.dx * d * fillet - j.z,
          project = x * p.dx + z * p.dz
        const t = project - Math.sqrt(Math.max(0, (radius + fillet) ** 2 - (x * p.dz - z * p.dx) ** 2))
        const cx = x - t * p.dx,
          cz = z - t * p.dz
        return { x: j.x + cx, z: j.z + cz, angle: Math.atan2(cz, cx) }
      }
      const left = tangent(a.p, u, 1),
        right = tangent(b.p, v, -1),
        wrap = (t: number) => Math.atan2(Math.sin(t), Math.cos(t))
      addArc(left.x, left.z, fillet, a.angle - Math.PI / 2, wrap(left.angle - a.angle - Math.PI / 2))
      // Only the exposed interval between adjacent mouths belongs to this curb.
      const sweep = gap + wrap(right.angle-b.angle) - wrap(left.angle-a.angle)
      if (sweep > 0) addArc(j.x, j.z, radius, left.angle, sweep)
      addArc(right.x, right.z, fillet, right.angle + Math.PI, wrap(b.angle - right.angle - Math.PI / 2))
    } else if (gap > 0.2 && gap < Math.PI - 0.15) {
      const dx = u[0] - v[0],
        dz = u[2] - v[2],
        det = Math.sin(gap),
        ta = (dx * b.p.dz - dz * b.p.dx) / det,
        tb = (dx * a.p.dz - dz * a.p.dx) / det
      const run = Math.max(0, Math.min(ta, tb, 7 / Math.tan((Math.PI - gap) / 2))),
        radius = run * Math.tan(gap / 2)
      if (radius > 0.1)
        addArc(
          u[0] - (ta - run) * a.p.dx - radius * a.p.dz,
          u[2] - (ta - run) * a.p.dz + radius * a.p.dx,
          radius,
          a.angle - Math.PI / 2,
          gap - Math.PI,
        )
    }
    points.push(v)
    const clean = points.filter(
      (p, i) => !i || Math.hypot(p[0] - points[i - 1][0], p[2] - points[i - 1][2]) > 0.001,
    )
    let prev = u,
      out = U,
      top = u
    for (let i = 1; i < clean.length; i++) {
      const p = clean[i],
        next = clean[i + 1] ?? p,
        t = i / (clean.length - 1),
        dx = next[0] - prev[0],
        dz = next[2] - prev[2],
        norm = Math.hypot(dx, dz) || 1
      const width = (a.r.total - a.r.edge) * (1 - t) + (b.l.total - b.l.edge) * t
      const height = (a.r.height * (1 - t) + b.l.height * t) * Math.min(1, Math.min(t, 1 - t) * 16)
      const e: V = [p[0], p[1] + height, p[2]],
        q: V = i === clean.length - 1 ? V : [p[0] + (width * dz) / norm, e[1], p[2] - (width * dx) / norm]
      mesh.poly('road', [center, prev, p])
      if (a.r.walk || b.l.walk) {
        mesh.poly('slab', [top, e, q, out])
        mesh.poly('wall', [prev, p, e, top])
        mesh.poly('wall', [out, q, [q[0], p[1] - 0.08, q[2]], [out[0], prev[1] - 0.08, out[2]]])
      }
      prev = p
      out = q
      top = e
    }
  })
}
