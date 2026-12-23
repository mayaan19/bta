import { freeway, type Config } from './model'
export function section(c: Config, d: number) {
  const s = d === 1 ? c.r : c.l
  const inner = c.mw / 2 + (c.type === 1 ? 1.2 : 0),
    travel = inner + Math.max(3, c.lane) * s.lanes,
    bus = travel + (s.bus ? 3.5 : 0),
    park = bus + [0, 2.4, 5, 5][s.parking],
    edge = park + s.shoulder + (freeway(c) ? 0 : 0.28)
  return {
    ...s,
    inner,
    travel,
    busEdge: bus,
    park,
    edge,
    total: edge + (s.walk ? s.width : 0),
  }
}
