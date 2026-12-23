import type { Junction, Path } from './junctions'
import { section } from './section'
import { at, ease } from './spline'
import { freeway } from './model'

// Interpolate dimensions independently. Only the extra, outside lane can
// disappear. Never redistribute the remaining width over all the lanes.
export function profile(path: Path, d: number, a: number, b: number, start?: Junction, end?: Junction) {
  const { r } = path,
    base = section(r, d)
  function target(j?: Junction) {
    if (!j?.join) return
    const leg = j.legs.find((l) => l.path !== path)
    if (!leg) return
    const other = leg.path.r,
      side = section(other, leg.s < 1 === (j === end) ? d : -d)
    return {
      side,
      median: other.mw / 2,
      lane: other.lane,
      length: Math.max(freeway(r) ? 55 : 24, Math.abs(base.edge - side.edge) * 9),
    }
  }
  const first = target(start),
    last = target(end)
  return (s: number) => {
    const useFirst = !!first && (!last || s - a < b - s),
      t = useFirst ? first : last
    const dist = useFirst ? s - a : b - s
    const k = t ? ease(1 - dist / Math.min(t.length, (b - a) / (first && last ? 2 : 1))) : 0
    const other = t?.side ?? base
    const blend = (x: number, y: number) => x + (y - x) * k * 0.5
    const flare =
      0.84 * Math.max(start?.circle ? ease(1 - (s - a) / 22) : 0, end?.circle ? ease(1 - (b - s) / 22) : 0)
    const lane = blend(r.lane, t?.lane ?? r.lane),
      inner = blend(base.inner, other.inner) + flare
    const count = base.lanes - k * Math.max(0, base.lanes - other.lanes)
    const travel = inner + lane * count
    const bus = travel + (base.bus ? 3.5 : 0)
    const edge = travel + blend(base.edge - base.travel, other.edge - other.travel)
    return {
      edge,
      travel,
      bus,
      inner,
      lane,
      count,
      walk:
        base.walk && other.walk
          ? blend(base.width, other.width)
          : base.walk
            ? base.width * ease(dist / 8)
            : 0,
      median: blend(r.mw / 2, t?.median ?? r.mw / 2),
    }
  }
}
export function stallAllowed(path: Path, s: number, end: number, a: number, b: number) {
  const { r, len, list } = path
  if (
    freeway(r) ||
    r.bridge === 'Bridge' ||
    Math.max(r.a.y, r.b.y) > 0.2 ||
    s < a + 15 ||
    end > b - 15 ||
    r.bumps.some((t) => t * len > s - 11 && t * len < end + 11) ||
    (r.mid && s < len / 2 + 12 && end > len / 2 - 12)
  )
    return false
  for (let i = s; i <= end + 1; i++) {
    const u = at(list, i - 1),
      v = at(list, i + 1)
    if (Math.hypot(u.dx - v.dx, u.dz - v.dz) > (v.s - u.s) / 75) return false
  }
  return true
}
