import * as T from 'three'
import { at, frame, type Sample } from '../road/spline'
import type { Palette } from './materials'
export type Mat = keyof Palette
export type V = [number, number, number]
export type Offset = number | ((s: number) => number)
const value = (v: Offset, s: number) => (typeof v === 'number' ? v : v(s))
class Batch {
  pos: number[] = []
  uv: number[] = []
  idx: number[] = []
  instances: T.Matrix4[] = []
  vertex(p: V, u = p[0], v = p[2]) {
    this.pos.push(...p)
    this.uv.push(u, v)
  }
}
export class Meshes {
  data = new Map<Mat, Batch>()
  batch(m: Mat) {
    if (!this.data.has(m)) this.data.set(m, new Batch())
    return this.data.get(m)!
  }
  poly(m: Mat, points: V[]) {
    const b = this.batch(m),
      i = b.pos.length / 3
    points.forEach((p) => b.vertex(p))
    for (let j = 2; j < points.length; j++) b.idx.push(i, i + j, i + j - 1)
  }
  box(m: Mat, p: V, width: number, height: number, length: number, angle = 0) {
    const a = new T.Matrix4().makeRotationY(-angle)
    a.scale(new T.Vector3(length, height, width))
    a.setPosition(...p)
    this.batch(m).instances.push(a)
  }
  strip(m: Mat, list: Sample[], a: number, b: number, l: Offset, r: Offset, h: Offset = 0, k: Offset = h) {
    if (b <= a) return
    const batch = this.batch(m)
    let prev = false
    const row = (p: Sample) => {
      const s = p.s,
        i = batch.pos.length / 3,
        x = value(l, s),
        y = value(r, s),
        u = value(h, s),
        v = value(k, s)
      batch.vertex(frame(p, x, u), s, x + u)
      batch.vertex(frame(p, y, v), s, y + v)
      if (prev) batch.idx.push(i - 2, i - 1, i, i, i - 1, i + 1)
      prev = true
    }
    row(at(list, a))
    let i = 0,
      j = list.length
    while (i < j) {
      const mid = (i + j) >> 1
      if (list[mid].s <= a) i = mid + 1
      else j = mid
    }
    for (; i < list.length && list[i].s < b; i++) row(list[i])
    row(at(list, b))
  }
  group(palette: Palette) {
    const root = new T.Group()
    for (const [key, b] of this.data) {
      if (b.pos.length) {
        const g = new T.BufferGeometry()
        g.setAttribute('position', new T.Float32BufferAttribute(b.pos, 3))
        g.setAttribute('uv', new T.Float32BufferAttribute(b.uv, 2))
        g.setIndex(b.idx)
        g.computeVertexNormals()
        const mesh = new T.Mesh(g, palette[key])
        mesh.castShadow = !['white', 'yellow', 'tire', 'wear', 'red'].includes(key)
        mesh.receiveShadow = true
        root.add(mesh)
      }
      if (b.instances.length) {
        const mesh = new T.InstancedMesh(new T.BoxGeometry(), palette[key], b.instances.length)
        b.instances.forEach((mat, i) => mesh.setMatrixAt(i, mat))
        mesh.castShadow = mesh.receiveShadow = true
        root.add(mesh)
      }
    }
    return root
  }
}
export function clear(group: T.Group) {
  group.traverse((o) => {
    if (o instanceof T.Mesh || o instanceof T.Line) o.geometry.dispose()
    if (o instanceof T.InstancedMesh) o.dispose()
  })
  group.clear()
}
