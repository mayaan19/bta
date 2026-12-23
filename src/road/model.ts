export const presets = ['Urban Arterial', 'Highway', 'Ramp', 'Collector', 'Residential', 'Frontage']
export const medians = ['Double yellow', 'Hatched', 'Raised concrete', 'Jersey barrier', 'Guardrail', 'Grass']
export const parking = ['None', 'Parallel', 'Angled', 'Perpendicular']
export type Point = { x: number; z: number; y: number; hx: number; hz: number }
export const pt = (x: number, z: number, y = 0, hx = 0, hz = 0): Point => ({ x, z, y, hx, hz })
export function side() {
  return {
    lanes: 1,
    shoulder: 0.35,
    bus: false,
    parking: 0,
    walk: true,
    width: 2.4,
    height: 0.15,
  }
}
export function settings(type = 0) {
  const l = side(),
    r = side()
  for (const s of [l, r]) {
    if (type === 0) Object.assign(s, { lanes: 2, width: 3, shoulder: 0.5 })
    if (type === 1) Object.assign(s, { lanes: 3, shoulder: 3, walk: false })
    if (type === 2) Object.assign(s, { lanes: s === l ? 0 : 1, shoulder: s === l ? 1 : 2, walk: false })
    if (type === 4) s.parking = 1
    if (type === 5) s.parking = s === l ? 2 : 3
  }
  return {
    type,
    l,
    r,
    lane: type === 1 ? 3.6 : 3.5,
    median: [2, 3, 0, 0, 0, 0][type],
    mw: type === 0 ? 3 : type === 1 ? 1 : 0,
    bridge: 'Automatic',
    cross: 'Automatic',
    turn: 'Automatic',
    paint: 'Automatic',
    opening: false,
    mid: false,
    bulb: type === 4,
  }
}
export type Config = ReturnType<typeof settings>
export type Road = Config & { a: Point; b: Point; id: number; bumps: number[] }
export type Circle = { x: number; z: number; radius: number; id: number }
export type World = { roads: Road[]; circles: Circle[]; next: number }
export const freeway = (c: Config) => c.type === 1 || c.type === 2
export function normalize(c: Config) {
  c.lane = Number.isFinite(c.lane) ? Math.max(3, c.lane) : 3.5
  for (const s of [c.l, c.r]) {
    if (freeway(c)) {
      s.bus = s.walk = false
      s.parking = 0
    }
    if (c.bridge === 'Bridge') {
      s.parking = 0
    }
    if (s.bus) s.parking = 0
  }
  if (!c.r.lanes && !c.l.lanes) c.r.lanes = 1
  if (c.median === 0) c.mw = 0
  else c.mw = Math.max(c.mw, c.median === 3 ? 0.68 : 0.55)
}
