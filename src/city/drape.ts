// Laying flat polygons on the ground.
//
// The ground is a lattice of planar triangles. A polygon is triangulated and then cut along that lattice, so every
// piece lies exactly in one ground plane: surfaces follow the terrain with no gap, no poke-through and no z-fighting,
// however large they are. Developed plots use every fourth lattice line (14.7 m) - the street grade is that smooth -
// and natural ground uses all of them.
import * as T from 'three'
import earcut from 'earcut'
import { dx, dz, left, top } from '../geo'

export type Lattice = { bed: Int16Array; w: number; h: number }
/** Lattice position and, once the vertex exists, its index. Shared points are emitted once. */
type P = { u: number; v: number; k: number }

/** Growing vertex buffers. info = tone and surface index (render/city.ts look()), tag = plan colour for the overlay. */
export class Mesh3 {
  n = 0
  pos = new Float32Array(3072)
  uv = new Float32Array(2048)
  info = new Uint8Array(4096)
  tag = new Uint8Array(4096)
  idx = new Uint32Array(6144)
  m = 0
  /** Plan colour of what is being written. Alpha 0 = never tinted. */
  ink: number[] = [0, 0, 0, 0]
  vertex(x: number, y: number, z: number, u: number, v: number, c: readonly number[]) {
    const n = this.n++
    if (n * 3 + 3 > this.pos.length)
      for (const key of ['pos', 'uv', 'info', 'tag'] as const) {
        const old = this[key], next = new (old.constructor as Float32ArrayConstructor)(old.length * 2)
        next.set(old as Float32Array)
        ;(this[key] as unknown) = next
      }
    this.pos.set([x, y, z], n * 3)
    this.uv[n * 2] = u
    this.uv[n * 2 + 1] = v
    this.info.set(c, n * 4)
    this.tag.set(this.ink, n * 4)
    return n
  }
  tri(a: number, b: number, c: number) {
    if (this.m + 3 > this.idx.length) {
      const next = new Uint32Array(this.idx.length * 2)
      next.set(this.idx)
      this.idx = next
    }
    this.idx[this.m++] = a
    this.idx[this.m++] = b
    this.idx[this.m++] = c
  }
  quad(a: number, b: number, c: number, d: number) {
    this.tri(a, b, c)
    this.tri(a, c, d)
  }
  geometry() {
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.BufferAttribute(this.pos.slice(0, this.n * 3), 3))
    g.setAttribute('uv', new T.BufferAttribute(this.uv.slice(0, this.n * 2), 2))
    g.setAttribute('info', new T.BufferAttribute(this.info.slice(0, this.n * 4), 4))
    g.setAttribute('tag', new T.BufferAttribute(this.tag.slice(0, this.n * 4), 4, true))
    g.setIndex(new T.BufferAttribute(this.n < 65536 ? new Uint16Array(this.idx.subarray(0, this.m)) : this.idx.slice(0, this.m), 1))
    g.computeBoundingSphere()
    return g
  }
}

export function drape({ bed, w, h }: Lattice, step: number) {
  const ku = 1 / (dx * 2 * step), kv = 1 / (dz * 2 * step), u0 = (left + dx * 0.5) * ku, v0 = (top + dz * 0.5) * kv
  const at = (i: number, j: number) => bed[Math.min(h - 1, Math.max(0, j * step)) * w + Math.min(w - 1, Math.max(0, i * step))] * 0.01
  /** Height of the ground plane under a point. */
  function height(x: number, z: number) {
    const u = x * ku - u0, v = z * kv - v0, i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j
    if (a + b <= 1) {
      const o = at(i, j)
      return o + a * (at(i + 1, j) - o) + b * (at(i, j + 1) - o)
    }
    const o = at(i + 1, j + 1)
    return o + (1 - a) * (at(i, j + 1) - o) + (1 - b) * (at(i + 1, j) - o)
  }
  /** Split a convex polygon by the line nu * u + nv * v = d. Shared edges always cut at the identical point. */
  function split(poly: P[], nu: number, nv: number, d: number): [P[], P[]] {
    const lo: P[] = [], hi: P[] = []
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i], q = poly[(i + 1) % poly.length], a = nu * p.u + nv * p.v - d, b = nu * q.u + nv * q.v - d
      if (a <= 0) lo.push(p)
      if (a >= 0) hi.push(p)
      if ((a < 0 && b > 0) || (a > 0 && b < 0)) {
        const flip = p.u > q.u || (p.u === q.u && p.v > q.v), s = flip ? q : p, e = flip ? p : q, k = flip ? b / (b - a) : a / (a - b)
        const c = { u: s.u + (e.u - s.u) * k, v: s.v + (e.v - s.v) * k, k: -1 }
        lo.push(c)
        hi.push(c)
      }
    }
    return [lo.length > 2 ? lo : [], hi.length > 2 ? hi : []]
  }
  /** Lay one polygon (world x,z pairs, hole starts as for earcut) on the ground, lift metres above it. (ox, oz, c, s) is the texture frame. */
  function lay(m: Mesh3, xz: number[], holes: number[] | undefined, lift: number, ox: number, oz: number, c: number, s: number, color: readonly number[]) {
    const emit = (poly: P[], i: number, j: number, upper: boolean) => {
      if (poly.length < 3) return
      const o = upper ? at(i + 1, j + 1) : at(i, j), e = (upper ? at(i, j + 1) : at(i + 1, j)) - o, f = (upper ? at(i + 1, j) : at(i, j + 1)) - o
      for (const p of poly)
        if (p.k < 0) {
          const x = (p.u + u0) / ku, z = (p.v + v0) / kv, a = upper ? 1 - (p.u - i) : p.u - i, b = upper ? 1 - (p.v - j) : p.v - j
          p.k = m.vertex(x, o + a * e + b * f + lift, z, (x - ox) * c + (z - oz) * s, (z - oz) * c - (x - ox) * s, color)
        }
      for (let k = 2; k < poly.length; k++) m.tri(poly[0].k, poly[k - 1].k, poly[k].k)
    }
    const pts: P[] = []
    for (let i = 0; i < xz.length; i += 2) pts.push({ u: xz[i] * ku - u0, v: xz[i + 1] * kv - v0, k: -1 })
    const tri = pts.length === 4 && !holes?.length ? [0, 1, 2, 0, 2, 3] : earcut(xz, holes)
    for (let t = 0; t < tri.length; t += 3) {
      let rest = [pts[tri[t]], pts[tri[t + 1]], pts[tri[t + 2]]]
      const hi = Math.max(rest[0].u, rest[1].u, rest[2].u)
      for (let i = Math.floor(Math.min(rest[0].u, rest[1].u, rest[2].u)); i < hi && rest.length; i++) {
        let col = rest
        if (i + 1 < hi) [col, rest] = split(rest, 1, 0, i + 1)
        else rest = []
        if (!col.length) continue
        let a = Infinity, b = -Infinity
        for (const q of col) (a = Math.min(a, q.v)), (b = Math.max(b, q.v))
        for (let j = Math.floor(a); j < b && col.length; j++) {
          let cell = col
          if (j + 1 < b) [cell, col] = split(col, 0, 1, j + 1)
          else col = []
          if (!cell.length) continue
          const [below, above] = split(cell, 1, 1, i + j + 1)
          emit(below, i, j, false)
          emit(above, i, j, true)
        }
      }
    }
  }
  return { height, lay }
}
export type Drape = ReturnType<typeof drape>
