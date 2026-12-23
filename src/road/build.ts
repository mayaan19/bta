import { profile, stallAllowed } from './transitions'
import { auxiliary, type Opening } from './ramps'
import { Meshes } from '../render/mesh'
import { barrier, elevated, structure } from './bridges'
import { junction, solve, type Path, type Junction } from './junctions'
import { paint } from './markings'
import { normalize, freeway, type World } from './model'
import { ring, roundabout } from './roundabouts'
import { section } from './section'
import { at, ease, frame } from './spline'
function span(
  m: Meshes,
  paths: Path[],
  path: Path,
  a: number,
  b: number,
  openings: Opening[],
  start?: Junction,
  end?: Junction,
) {
  if (b - a < 0.2) return
  const { r, list, len } = path,
    { line, dash, cross, symbol, hatch, bump } = paint(m, list),
    marked = r.paint !== 'Off',
    high = freeway(r),
    A = start && !start.join,
    B = end && !end.join,
    mid = len * (r.opening ? 0.68 : 0.5)
  // Angles are signed in the horizontal XZ plane. A positive angle turns right.
  function exits(j: Junction, d: number) {
    return j.legs.flatMap((l) =>
      [...(l.s > 1 ? [-1] : []), ...(l.s < l.path.len - 1 ? [1] : [])]
        .filter((k) => (l.path !== path || k === d) && section(l.path.r, k).lanes > 0)
        .map((k) => {
          const p = at(list, d === 1 ? b : a),
            q = at(l.path.list, l.s)
          return Math.atan2(d * k * (p.dx * q.dz - p.dz * q.dx), d * k * (p.dx * q.dx + p.dz * q.dz))
        }),
    )
  }
  const pocket = (j?: Junction) =>
    !!j &&
    !j.join &&
    !j.circle &&
    !high &&
    r.turn !== 'Off' &&
    (r.type === 0 || r.turn === 'On') &&
    r.mw >= 3 &&
    b - a > 40 &&
    exits(j, j === end ? 1 : -1).some((angle) => angle < -0.7)
  const left = section(r, -1),
    right = section(r, 1)
  const profiles = [profile(path, -1, a, b, start, end), profile(path, 1, a, b, start, end)]
  const L = (s: number) => -profiles[0](s).edge,
    R = (s: number) => profiles[1](s).edge
  const ink = (
    lo: number,
    hi: number,
    pos: (s: number) => number,
    width = 0.17,
    color: 'white' | 'yellow' = 'white',
  ) =>
    m.strip(
      color,
      list,
      lo,
      hi,
      (s) => pos(s) - width / 2,
      (s) => pos(s) + width / 2,
      0.03,
    )
  m.strip('road', list, a, b, L, R)
  structure(m, paths, path, a, b, openings, profiles)
  const opening = (r.opening || r.mid) && mid > a + 12 && mid < b - 12
  const ma = a + (start?.circle ? 14 : pocket(start) ? Math.min(35, (b - a) * 0.42) : A ? 5.6 : 0),
    mb = b - (end?.circle ? 14 : pocket(end) ? Math.min(35, (b - a) * 0.42) : B ? 5.6 : 0)
  for (const [u, v] of opening
    ? [
        [ma, mid - 6],
        [mid + 6, mb],
      ]
    : [[ma, mb]]) {
    if (v <= u) continue
    const x = r.mw / 2
    if (r.median === 3 || r.median === 4) barrier(m, list, u, v, 0, r.median === 4 && !elevated(r))
    if (r.median === 1 && marked) hatch(u, v, -x, x)
    if (r.median === 2 || r.median === 5) {
      const rounded = [...list.filter((p) => p.s > u + 2 && p.s < v - 2)]
      for (let n = 1; n <= 20; n++)
        for (const s of [u + n * 0.1, v - n * 0.1]) if (s > u && s < v) rounded.push(at(list, s))
      rounded.push(at(list, u), at(list, v))
      rounded.sort((a, b) => a.s - b.s)
      const w = (s: number) => {
        const radius = Math.min(2, x),
          dist = Math.min(s - u, v - s)
        return profiles[0](s).median * Math.sqrt(Math.max(0, 1 - Math.max(0, 1 - dist / radius) ** 2))
      }
      m.strip('slab', rounded, u, v, (s) => -w(s), w, 0.2)
      if (r.median === 5)
        m.strip(
          'grass',
          rounded,
          u,
          v,
          (s) => -w(s) + 0.18,
          (s) => w(s) - 0.18,
          0.215,
        )
      for (const d of [-1, 1]) {
        m.strip(
          'wall',
          rounded,
          u,
          v,
          (s) => w(s) * d,
          (s) => w(s) * d,
          0,
          0.2,
        )
      }
    }
    if (marked && ((r.l.lanes && r.r.lanes) || r.type === 2))
      for (const d of [-1, 1])
        if (r.type !== 2) ink(u, v, (s) => d * (profiles[0](s).median + 0.16), 0.145, 'yellow')
        else if (d === -1) {
          const lo = openings.find((o) => o.side === -1 && o.start < 1)?.end ?? u,
            hi = openings.find((o) => o.side === -1 && o.end > len - 1)?.start ?? v
          line(Math.max(lo, u), Math.min(hi, v), 0, 0.16, 'yellow')
        }
  }
  if (marked && r.mid && !high && mid > a + 6 && mid < b - 6) cross(mid - 1.8, -left.edge, right.edge)
  for (const d of [-1, 1]) {
    const side = section(r, d),
      dims = profiles[d === 1 ? 1 : 0],
      e = d === 1 ? R : L,
      j = d === 1 ? end : start,
      from = d === 1 ? a : b,
      to = d === 1 ? b : a
    const height = (s: number) =>
      side.height *
      Math.min(1, dims(s).walk / 0.9) *
      ease(Math.min(A ? s - a - 4.7 : 8, B ? b - s - 4.7 : 8, r.mid ? Math.abs(s - mid) - 1.6 : 8) / 1.8)
    if (side.walk) {
      const curb = (w: number) => (s: number) =>
        e(s) + (w === side.width ? dims(s).walk : Math.min(w, dims(s).walk)) * d
      m.strip('slab', list, a, b, e, curb(0.03), 0, (s) => height(s) * 0.83)
      m.strip('slab', list, a, b, curb(0.03), curb(0.07), (s) => height(s) * 0.83, height)
      m.strip('slab', list, a, b, curb(0.07), curb(side.width), height)
      m.strip('wall', list, a, b, curb(side.width), curb(side.width), height, -0.08)
      m.strip('wall', list, a, b, curb(-0.26), e, 0.009)
    }
    if (!side.lanes) {
      if (marked && !high && j && !j.join && r.cross !== 'Off' && b - a > 6)
        cross(d === 1 ? b - 4.5 : a + 0.9, L(to), R(to))
      continue
    }
    const u = a + (A ? 5 : 0),
      v = b - (B ? 5 : 0),
      x = side.travel * d
    for (let i = 0; i < side.lanes; i++) {
      const pos = (s: number) => d * (dims(s).inner + (i + 0.5) * dims(s).lane)
      let lo = a,
        hi = b
      while (lo < hi && dims(lo).count < i + 0.99) lo += 0.5
      while (hi > lo && dims(hi).count < i + 0.99) hi -= 0.5
      for (const t of [-0.87, 0.87]) {
        m.strip(
          'tire',
          list,
          lo,
          hi,
          (s) => pos(s) + t - 0.22,
          (s) => pos(s) + t + 0.22,
          0.008,
        )
        if (marked)
          m.strip(
            'wear',
            list,
            lo,
            hi,
            (s) => pos(s) + t - 0.23,
            (s) => pos(s) + t + 0.23,
            0.036,
          )
      }
      if (marked && i) {
        const phase = path.phase ?? 0
        for (let t = Math.floor((u + phase) / 9) * 9 - phase; t < v; t += 9) {
          const l = Math.max(u, t),
            h = Math.min(v, t + 3)
          if (dims((l + h) / 2).count > i + 0.12)
            ink(l, h, (s) => {
              const { inner, count, lane } = dims(s)
              // Open the new outside lane from a 3 m through-lane envelope.
              const shift = Math.min(0.45, lane - 3) * ease(i + 1 - count)
              return d * (inner + i * lane - shift)
            })
        }
      }
    }
    if (!high)
      for (const t of r.bumps)
        if (t * len > u + 2 && t * len < v - 2)
          bump(t * len, Math.min(x, side.inner * d), Math.max(x, side.inner * d))
    if (!marked) continue
    const track = (s: number) => d * dims(s).travel
    let begin = u
    for (const o of openings.filter((o) => (o.side ?? 1) === d)) {
      ink(begin, Math.min(o.start, v), track)
      begin = Math.max(begin, o.end)
    }
    ink(begin, v, track)
    if (side.bus) {
      m.strip('red', list, u, v, track, (s) => d * dims(s).bus, 0.011)
      ink(u, v, (s) => d * dims(s).bus, 0.18)
      for (let t = from + d * 20; (to - t) * d > 9; t += d * 43) symbol(t, x + d * 1.75, d, 'bus')
    }
    if (side.parking && !side.bus) {
      const near = d * side.busEdge,
        far = d * side.park,
        step = [0, 6.4, 3.1, 2.7][side.parking],
        slant = side.parking === 2 ? 2.7 : 0
      const stripes = new Set<number>()
      for (let t = a + 15; t <= b - 15 - step - slant; t += step)
        if (stallAllowed(path, t, t + step + slant, a, b) && Math.abs(dims(t).edge - side.edge) < 0.01) {
          stripes.add(t)
          stripes.add(t + step)
        }
      for (const s of stripes) {
        const p = at(list, s + (d === 1 ? 0 : slant)),
          q = at(list, s + (d === 1 ? slant : 0))
        m.poly('white', [
          frame(p, near, 0.028),
          frame(q, far, 0.028),
          frame(at(list, q.s + 0.13), far, 0.028),
          frame(at(list, p.s + 0.13), near, 0.028),
        ])
      }
    }
    if (opening && r.opening && Math.min(mid - a, b - mid) > 27)
      symbol(mid - d * 10, d * (side.inner + r.lane * 0.5), d, 'u', r.lane)
    if (r.type === 2 && j && !j.join && v - u > 8) {
      if (j.circle) continue
      line(to - d * 1.9, to - d * 1.9 + 0.38, (d * side.travel) / 2, side.travel)
    }
    if (!j || j.join || high || v - u < 3) continue
    const zebra = r.cross !== 'Off'
    if (zebra) cross(d === 1 ? b - 4.5 : a + 0.9, L(to), R(to))
    const stop = to - d * (zebra ? 5.3 : 1.6)
    if (j.circle) {
      const atStop = dims(stop)
      for (let t = atStop.inner + 0.48; t < atStop.travel - 0.34; t += 0.85) symbol(stop, t * d, d, 'yield')
      const low = Math.min(stop, stop - d * 8),
        high = Math.max(stop, stop - d * 8)
      const island = Array.from({ length: 65 }, (_, i) => at(list, low + ((high - low) * i) / 64))
      const width = (s: number) =>
        Math.min(0.7, dims(s).inner) *
        Math.sqrt(Math.max(0, 1 - Math.max(0, 1 - Math.min(s - low, high - s) / 0.74) ** 2))
      m.strip('slab', island, low, high, (s) => -width(s), width, 0.15)
      for (const k of [-1, 1])
        m.strip(
          'wall',
          island,
          low,
          high,
          (s) => k * width(s),
          (s) => k * width(s),
          0,
          0.15,
        )
    } else line(stop - 0.23, stop + 0.23, (d * (side.travel + side.inner)) / 2, side.travel - side.inner)
    if (pocket(j)) {
      const t = to - d * 10
      symbol(t, 0, d, 'left', r.mw)
      line(stop - 0.2, stop + 0.2, 0, r.mw)
      const opening = d === 1 ? mb : ma,
        enter = opening + d * Math.min(13, Math.abs(opening - stop) * 0.46),
        min = Math.min(stop, opening),
        max = Math.max(stop, opening)
      line(min, max, (-d * r.mw) / 2, 0.145, 'yellow')
      dash(Math.min(enter, stop), Math.max(enter, stop), (d * r.mw) / 2)
    }
    if (!j.circle && b - a > 21) {
      const turns = exits(j, d),
        through = turns.some((t) => Math.abs(t) < 0.7)
      for (let i = 0; i < side.lanes; i++) {
        let kind = through ? 'straight' : ''
        if (i === 0 && !pocket(j) && turns.some((t) => t < -0.7)) kind += '+left'
        if (i === side.lanes - 1 && turns.some((t) => t > 0.7)) kind += '+right'
        if (!kind || kind === 'straight+left+right' || (side.lanes === 1 && through && kind !== 'straight'))
          continue
        for (const delta of [5.6, 34]) {
          const t = stop - d * delta,
            section = dims(t)
          if (
            (t - from) * d < 12 ||
            section.count < i + 1 ||
            section.count !== side.lanes ||
            (opening && Math.abs(t - mid) < 18) ||
            r.bumps.some((f) => Math.abs(t - len * f) < 5)
          )
            continue
          symbol(t, d * (section.inner + (i + 0.5) * section.lane), d, kind, section.lane)
        }
      }
    }
  }
}
export function build(w: World) {
  // Keep transient restrictions (e.g. an automatic bridge) out of editor history.
  w = { ...w, roads: w.roads.map((r) => ({ ...r, l: { ...r.l }, r: { ...r.r } })) }
  for (const r of w.roads) {
    normalize(r)
    if (elevated(r))
      for (const side of [r.l, r.r]) {
        side.parking = 0
      }
  }
  const graph = solve(w),
    m = new Meshes()
  const gaps = new Map<Path, Opening[]>(graph.paths.map((p) => [p, []]))
  for (const p of graph.paths) gaps.get(p)!.push(...auxiliary(m, graph.paths, p, gaps))
  // Run the same taper, gore and attenuator generator in the opposing
  // carriageway frame. Convert cuts back to original path stations.
  const reverse=new Map<Path,Path>()
  for(const p of graph.paths)if(p.r.type===1){
    reverse.set(p,{...p,r:{...p.r,l:p.r.r,r:p.r.l},list:[...p.list].reverse().map(q=>({...q,s:p.len-q.s,dx:-q.dx,dz:-q.dz}))})
  }
  const opposed=graph.paths.map(p=>reverse.get(p)??p)
  for(const p of reverse.values())gaps.set(p,[])
  for(const p of reverse.values())gaps.get(p)!.push(...auxiliary(m,opposed,p,gaps))
  for(const [original,p] of reverse)for(const cut of gaps.get(p)!)gaps.get(original)!.push({start:p.len-cut.end,end:p.len-cut.start,side:-1})
  for (const p of graph.paths) {
    const openings = gaps.get(p)!.sort((a, b) => a.start - b.start)
    let a = 0,
      last: Junction | undefined
    for (const { s, j } of p.cuts) {
      span(m, graph.paths, p, a, s - j.radius, openings, last, j)
      a = s + j.radius
      last = j
    }
    const bulb = p.r.bulb && !p.cuts.some((c) => c.s > p.len - 1),
      radius = Math.max(12, section(p.r, 1).edge + 3, section(p.r, -1).edge + 3),
      throat = Math.sqrt(radius ** 2 - section(p.r, 1).edge ** 2)
    span(m, graph.paths, p, a, p.len - (bulb ? throat : 0), openings, last)
    if (bulb) {
      const { x, z, y } = p.r.b,
        q = at(p.list, p.len),
        heading = Math.atan2(-q.dz, -q.dx)
      ring(m, x, z, y + 0.012, radius, radius, 'road')
      ring(m, x, z, y + 0.01, radius + 2, 2, 'slab', 0.14, Math.acos(throat / radius), heading)
    }
  }
  for (const j of graph.js) {
    junction(m, j)
    if (j.circle) roundabout(m, j)
  }
  return { ...graph, m }
}
