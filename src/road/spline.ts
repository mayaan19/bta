import { pt, type Point, type Road } from './model'
export type Sample = { x: number; y: number; z: number; dx: number; dz: number; s: number; t: number }
export const dist = (a: { x: number; z: number }, b: { x: number; z: number }) =>
  Math.hypot(a.x - b.x, a.z - b.z)
export const mix = (a: number, b: number, t: number) => a + (b - a) * t
export const clamp = (x: number, max = 1) => Math.max(0, Math.min(max, x))
export const ease = (t: number) => clamp(t) ** 2 * (3 - 2 * clamp(t))
export function frame(p: Sample, w: number, h = 0): [number, number, number] {
  return [p.x - w * p.dz, p.y + h, p.z + w * p.dx]
}
export function controls({ a, b }: Road) {
  const x = (b.x - a.x) / 3,
    z = (b.z - a.z) / 3
  return [
    a,
    pt(a.x + (a.hx || a.hz ? a.hx : x), a.z + (a.hx || a.hz ? a.hz : z)),
    pt(b.x + (b.hx || b.hz ? b.hx : -x), b.z + (b.hx || b.hz ? b.hz : -z)),
    b,
  ]
}
export function sample(r: Road) {
  const [a, b, c, d] = controls(r)
  function evalAt(t: number) {
    const u = 1 - t
    const val = (k: 'x' | 'z') => u ** 3 * a[k] + 3 * u * u * t * b[k] + 3 * u * t * t * c[k] + t ** 3 * d[k]
    const der = (k: 'x' | 'z') => u * u * (b[k] - a[k]) + 2 * u * t * (c[k] - b[k]) + t * t * (d[k] - c[k])
    const angle = Math.atan2(der('z'), der('x'))
    return {
      x: val('x'),
      z: val('z'),
      // Leave the mouths of channel-bridge junctions level through the curb returns.
      y: mix(a.y, d.y, ease(r.bridge !== 'Bridge' ? t : a.y === 0 ? (t-.16)/.84 : t/.84)),
      dx: Math.cos(angle),
      dz: Math.sin(angle),
      s: 0,
      t,
    }
  }
  const list = [evalAt(0)]
  function split(p: Sample, q: Sample, n: number) {
    const m = evalAt((p.t + q.t) / 2)
    if (
      n < 16 &&
      (dist(p, q) > 1.9 ||
        p.dx * q.dx + p.dz * q.dz < 0.99993 ||
        m.dx * q.dx + m.dz * q.dz < 0.99993 ||
        n < 3)
    ) {
      split(p, m, n + 1)
      split(m, q, n + 1)
    } else {
      q.s = p.s + dist(p, q)
      list.push(q)
    }
  }
  split(list[0], evalAt(1), 0)
  return list
}
export function at(list: Sample[], s: number) {
  let a = 0,
    b = list.length - 1
  while (b - a > 1) {
    const i = (a + b) >> 1
    if (list[i].s < s) a = i
    else b = i
  }
  const p = list[a],
    q = list[b],
    t = clamp((s - p.s) / (q.s - p.s || 1))
  return {
    x: mix(p.x, q.x, t),
    z: mix(p.z, q.z, t),
    y: mix(p.y, q.y, t),
    dx: mix(p.dx, q.dx, t),
    dz: mix(p.dz, q.dz, t),
    s: mix(p.s, q.s, t),
    t: mix(p.t, q.t, t),
  }
}
export function divide(r: Road, t: number, id: number) {
  const [a, b, c, d] = controls(r),
    lerp = (a: Point, b: Point) => pt(mix(a.x, b.x, t), mix(a.z, b.z, t)),
    u = lerp(a, b),
    v = lerp(b, c),
    w = lerp(c, d),
    l = lerp(u, v),
    h = lerp(v, w),
    m = lerp(l, h)
  m.y = mix(a.y, d.y, ease(t))
  const handle = (p: Point, q: Point) => ({ ...p, hx: q.x - p.x, hz: q.z - p.z })
  return [
    { ...r, a: handle(a, u), b: handle(m, l), bumps: r.bumps.filter((x) => x < t).map((x) => x / t) },
    structuredClone({
      ...r,
      id,
      a: handle(m, h),
      b: handle(d, w),
      bumps: r.bumps.filter((x) => x >= t).map((x) => (x - t) / (1 - t)),
    }),
  ]
}
