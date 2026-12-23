// Placeholder trees: a cylinder trunk and a flat, wide cylinder for the crown. They only mark positions and sizes for
// the final vegetation models. Instanced per 320 m tile; a flat disc throws a disc-shaped shadow, so the shadows are
// exact discs laid on the ground along the sun direction.
import * as T from 'three'
import { H, left, top, W } from '../geo'
import type { Drape } from './drape'

const WOODS: [number, number, number][] = [[0.045, 0.115, 0.03], [0.062, 0.145, 0.034], [0.085, 0.165, 0.045], [0.052, 0.128, 0.05], [0.1, 0.165, 0.04], [0.07, 0.15, 0.062], [0.038, 0.1, 0.034]]
const PALMS: [number, number, number][] = [[0.11, 0.2, 0.05], [0.13, 0.205, 0.06], [0.095, 0.185, 0.062], [0.145, 0.2, 0.05]]
/** Shadow offset on level ground per metre of height, from the sun position in explorer.ts. */
export const CAST = [65 / 90, 45 / 90] as const

export function plantTrees(scene: T.Scene, xz: Uint16Array, hr: Uint8Array, town: Drape, wild: Drape, shade: T.Material) {
  const n = xz.length / 2, tiles = new Map<string, number[]>()
  const X = (i: number) => left + (xz[i * 2] / 65535) * W, Z = (i: number) => top + (xz[i * 2 + 1] / 65535) * H
  for (let i = 0; i < n; i++) {
    const key = `${Math.floor(X(i) / 320)},${Math.floor(Z(i) / 320)}`
    const list = tiles.get(key)
    if (list) list.push(i)
    else tiles.set(key, [i])
  }
  const trunkShape = new T.CylinderGeometry(0.42, 0.5, 1, 7, 1, true), crownShape = new T.CylinderGeometry(1, 0.94, 1, 11, 1), disc = new T.CircleGeometry(1, 11), bar = new T.PlaneGeometry(1, 1)
  disc.rotateX(-Math.PI / 2)
  bar.rotateX(-Math.PI / 2)
  bar.translate(0, 0, 0.5)
  const bark = new T.MeshLambertMaterial({ color: new T.Color().setRGB(0.105, 0.062, 0.036) }), leaf = new T.MeshLambertMaterial()
  const M = new T.Matrix4(), C = new T.Color()
  const out: { near: T.Object3D[]; mid: T.Object3D; far: T.Object3D; center: T.Vector3; radius: number }[] = []
  for (const [key, list] of tiles) {
    const trunks = new T.InstancedMesh(trunkShape, bark, list.length), crowns = new T.InstancedMesh(crownShape, leaf, list.length)
    const shadows = new T.InstancedMesh(disc, shade, list.length), stems = new T.InstancedMesh(bar, shade, list.length)
    list.forEach((i, k) => {
      const x = X(i), z = Z(i), h = hr[i * 4] / 10, r = hr[i * 4 + 1] / 50, tint = hr[i * 4 + 2], raised = hr[i * 4 + 3] & 1, palm = hr[i * 4 + 3] & 2
      const g = raised ? town : wild, y = g.height(x, z) + (raised ? 0.2 : 0), t = palm ? 0.34 + r * 0.1 : 0.42 + r * 0.2, d = 0.2 + r * 0.075
      trunks.setMatrixAt(k, M.makeScale(d, h - t * 0.5 + 0.3, d).setPosition(x, y + (h - t * 0.5 - 0.3) / 2, z))
      crowns.setMatrixAt(k, M.makeScale(r, t, r).setPosition(x, y + h - t / 2, z))
      const set = palm ? PALMS : WOODS, c = set[tint % set.length], v = 0.84 + ((tint * 37) % 256) / 256 * 0.36
      crowns.setColorAt(k, C.setRGB(c[0] * v, c[1] * v, c[2] * v))
      // The disc follows the slope of the ground it falls on.
      const sx = x + h * CAST[0], sz = z + h * CAST[1], o = g.height(sx, sz), gx = (g.height(sx + 2, sz) - g.height(sx - 2, sz)) / 4, gz = (g.height(sx, sz + 2) - g.height(sx, sz - 2)) / 4
      const up = o + (raised ? 0.232 : 0.075)
      shadows.setMatrixAt(k, M.set(r, 0, 0, sx, gx * r, 1, gz * r, up, 0, 0, r, sz, 0, 0, 0, 1))
      const l = Math.hypot(h * CAST[0], h * CAST[1]), ux = (h * CAST[0]) / l, uz = (h * CAST[1]) / l
      stems.setMatrixAt(k, M.set(uz * d * 0.9, 0, ux * l, x, 0, 1, up + 0.004 - y - (raised ? 0.032 : 0.075), y + (raised ? 0.032 : 0.075), -ux * d * 0.9, 0, uz * l, z, 0, 0, 0, 1))
    })
    const [a, b] = key.split(',').map(Number), center = new T.Vector3((a + 0.5) * 320, wild.height((a + 0.5) * 320, (b + 0.5) * 320), (b + 0.5) * 320)
    trunks.name = `Trees_${key}_Trunks`
    crowns.name = `Trees_${key}_Crowns`
    for (const mesh of [trunks, crowns, shadows, stems]) {
      mesh.computeBoundingSphere()
      mesh.matrixAutoUpdate = false
      scene.add(mesh)
    }
    shadows.renderOrder = stems.renderOrder = 4
    out.push({ near: [trunks, stems], mid: shadows, far: crowns, center, radius: 240 })
  }
  return {
    count: n,
    update(eye: T.Vector3, reach: number) {
      for (const t of out) {
        const d = t.center.distanceTo(eye) - t.radius
        for (const o of t.near) o.visible = d < 900
        t.mid.visible = d < 1900
        t.far.visible = d < reach
      }
    },
  }
}
