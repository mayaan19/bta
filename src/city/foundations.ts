// Puts the baked city plan on the ground.
//
// Every plot becomes a group named after its establishment (Hotel_01, House_0412 …) that holds two separate things:
//   <id>_Ground       the finished surface of the whole plot, all its paving, parking, planting and pools
//   <id>_Foundation   the base plate the building will stand on (plus _Tower, _Canopy, _Garage … where it has them)
// with the plot record in userData: type, district, zone, footprint shape, areas. Groups of a tile share one vertex
// buffer. From a distance the tile is drawn as a single merged mesh instead, so 2 200 plots stay cheap.
// There are deliberately NO buildings here - nothing rises more than about half a metre above its ground.
import * as T from 'three'
import earcut from 'earcut'
import { cityMaterial, look, type SurfaceName } from '../render/city'
import { KINDS, type Kind, type Zone } from './catalog'
import { drape, Mesh3, type Lattice } from './drape'
import registry from './plan.json'
import packed from './site.json'
import { CAST, plantTrees } from './trees'

export type Plot = { id: string; kind: Kind; name?: string; district: string; zone: Zone; shape: string; podium?: string; x: number; z: number; lot: number; plate: number; stalls: number; annex?: string[] }
export const PLAN = registry as unknown as {
  counts: Record<Kind, number>
  totals: { blocks: number; surfaces: number; foundations: number; stalls: number; trees: number; planted: number; courts: number; tracks: number; developed: number; medians: number }
  airport: Plot
  plots: Plot[]
}
export type Site = Plot & { name: string; label: string; color: string; size: number }
const site = (p: Plot): Site => ({ ...p, name: p.name!, label: KINDS[p.kind].label, color: KINDS[p.kind].color, size: p.kind === 'airport' ? 330 : Math.sqrt(p.lot) })
/** Every fixed establishment: the legend, the report and the fly-to list are built from this. */
export const SITES: Site[] = [...PLAN.plots.filter((p) => p.name && p.kind !== 'airport').map(site), site(PLAN.airport)]

const bytes = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0)).buffer
const i16 = (s: string) => new Int16Array(bytes(s)), u16 = (s: string) => new Uint16Array(bytes(s)), f32 = (s: string) => new Float32Array(bytes(s))
const RAISED = 0.2 // finished plots lie flush with the back of the footway
type Range = [start: number, count: number]
type Part = { plot: Plot; ground?: Range; plates: { name: string; range: Range }[]; x: number; z: number; r: number; rings: number[][] }
type Tile = { ground: Mesh3; plates: Mesh3; detail: Mesh3; shade: number[]; parts: Part[] }

export function installCity(scene: T.Scene, land: { mat: T.ShaderMaterial; lattice: Lattice; mean: T.Vector3[]; height: (x: number, z: number) => number }, material: T.ShaderMaterial, shade: T.Material) {
  const town = drape(land.lattice, 4), wild = drape(land.lattice, 1), { mats, unit } = packed
  const frames = f32(packed.frames), surf = i16(packed.surf), rings = u16(packed.rings), xy = i16(packed.xy), plate = i16(packed.plate), prings = u16(packed.prings), pxy = i16(packed.pxy), marks = i16(packed.marks), cuts = f32(packed.cuts)
  const tiles = new Map<string, Tile>()
  const tileAt = (x: number, z: number, own = '') => {
    const key = own || `${Math.floor(x / 320)},${Math.floor(z / 320)}`
    let t = tiles.get(key)
    if (!t) tiles.set(key, (t = { ground: new Mesh3(), plates: new Mesh3(), detail: new Mesh3(), shade: [], parts: [] }))
    return t
  }
  const inkOf = (kind: Kind) => {
    const c = new T.Color(KINDS[kind].color).convertLinearToSRGB().convertSRGBToLinear()
    return [c.r * 255, c.g * 255, c.b * 255, 255]
  }
  const count = frames.length / 6
  const F = Array.from({ length: count }, (_, k) => {
    const [ox, oz, a, lift, fine, ref] = frames.subarray(k * 6, k * 6 + 6), plot = ref >= 0 ? PLAN.plots[ref] : ref === -2 ? PLAN.airport : undefined
    const tile = tileAt(ox, oz, ref === -2 ? 'airport' : '')
    const part: Part | undefined = plot && { plot, plates: [], x: ox, z: oz, r: 0, rings: [] }
    if (part) tile.parts.push(part)
    return { ox, oz, a, c: Math.cos(a), s: Math.sin(a), lift: lift / 100, d: fine ? wild : town, tile, part, ink: plot ? inkOf(plot.kind) : [0, 0, 0, 0], tone: 0.95 + 0.1 * ((k * 0.618034) % 1) }
  })
  type Frame = (typeof F)[number]
  /** World x,z of one ring of packed local coordinates. */
  const ring = (f: Frame, src: Int16Array, at: number, n: number) => {
    const out = new Array<number>(n * 2)
    for (let i = 0; i < n; i++) {
      const x = src[at + i * 2] * unit, y = src[at + i * 2 + 1] * unit
      out[i * 2] = f.ox + x * f.c - y * f.s
      out[i * 2 + 1] = f.oz + x * f.s + y * f.c
    }
    return out
  }
  const area = (r: number[]) => {
    let a = 0
    for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) a += r[j] * r[i + 1] - r[i] * r[j + 1]
    return a / 2
  }
  /** Low concrete edging along a ring: planting beds, lawns, islands. */
  function edging(f: Frame, r: number[], up: number, half: number, color: readonly number[]) {
    const n = r.length / 2, m = f.tile.detail, side = [color[0] * 0.8, color[1] * 0.8, color[2] * 0.8, color[3]], rows: number[][] = []
    let run = 0
    for (let i = 0; i <= n; i++) {
      const k = (i % n) * 2, p = ((i + n - 1) % n) * 2, q = ((i + 1) % n) * 2, x = r[k], z = r[k + 1]
      let ax = x - r[p], az = z - r[p + 1], bx = r[q] - x, bz = r[q + 1] - z
      const la = Math.hypot(ax, az) || 1, lb = Math.hypot(bx, bz) || 1
      ax /= la, az /= la, bx /= lb, bz /= lb
      const nx = -(az + bz), nz = ax + bx, l = Math.hypot(nx, nz) || 1, w = half / Math.max(0.45, (nx / l) * -az + (nz / l) * ax), g = f.d.height(x, z) + f.lift
      if (i) run += la
      const X0 = x - (nx / l) * w, Z0 = z - (nz / l) * w, X1 = x + (nx / l) * w, Z1 = z + (nz / l) * w
      rows.push([m.vertex(X0, g - 0.03, Z0, run, 0, side), m.vertex(X0, g + up, Z0, run, 0.1, color), m.vertex(X1, g + up, Z1, run, 0.24, color), m.vertex(X1, g - 0.03, Z1, run, 0.34, side)])
    }
    for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) m.quad(rows[i][k], rows[i + 1][k], rows[i + 1][k + 1], rows[i][k + 1])
  }

  // ---- Ground surfaces
  let ri = 0, ci = 0
  const kerb = look('kerb'), skirt = look('kerb', 1, 0.85), loose = new Map<number, [number, number, number, number]>()
  /** Outer edge of a finished plot: edges that belong to one surface only get a kerb face down to the natural ground. */
  const closeEdges = (f: Frame) => {
    for (const [ax, ay, bx, by] of loose.values()) {
      const m = f.tile.detail, [x0, z0, x1, z1] = ring(f, Int16Array.of(ax, ay, bx, by), 0, 2), y0 = f.d.height(x0, z0), y1 = f.d.height(x1, z1), l = Math.hypot(x1 - x0, z1 - z0)
      m.quad(m.vertex(x0, y0 + f.lift, z0, 0, 0, skirt), m.vertex(x1, y1 + f.lift, z1, l, 0, skirt), m.vertex(x1, y1 - 0.3, z1, l, 0.5, skirt), m.vertex(x0, y0 - 0.3, z0, 0, 0.5, skirt))
    }
    loose.clear()
  }
  for (let i = 0; i < surf.length; i += 6) {
    const f = F[surf[i]], name = mats[surf[i + 1]] as SurfaceName, tint = surf[i + 2], edged = surf[i + 3] === 1, n = surf[i + 4], th = f.a + (surf[i + 5] / 1800) * Math.PI
    const m = f.tile.ground, start = m.m, pts: number[] = [], holes: number[] = [], own: number[][] = []
    for (let r = 0; r < n; r++) {
      const len = rings[ri++], world = ring(f, xy, ci, len)
      if (r) holes.push(pts.length / 2)
      for (const v of world) pts.push(v)
      own.push(world)
      if (f.lift === RAISED || f.lift > 0.19)
        for (let k = 0; k < len; k++) {
          const a = ci + k * 2, b = ci + ((k + 1) % len) * 2, ax = xy[a], ay = xy[a + 1], bx = xy[b], by = xy[b + 1], flip = ax > bx || (ax === bx && ay > by)
          const key = flip ? ((bx + 32768) * 65536 + by + 32768) * 1048576 + (((ax * 73856093) ^ (ay * 19349663)) >>> 12) : ((ax + 32768) * 65536 + ay + 32768) * 1048576 + (((bx * 73856093) ^ (by * 19349663)) >>> 12)
          if (!loose.delete(key)) loose.set(key, [ax, ay, bx, by])
        }
      ci += len * 2
    }
    m.ink = f.ink
    f.d.lay(m, pts, holes.length ? holes : undefined, f.lift, f.ox, f.oz, Math.cos(th), Math.sin(th), look(name, tint, name === 'water' ? 1 : f.tone))
    if (edged && f.lift < 0.3) for (const r of own) edging(f, r, 0.1, 0.075, kerb)
    if (f.part) {
      if (f.part.ground) f.part.ground[1] = m.m - f.part.ground[0]
      else f.part.ground = [start, m.m - start]
      for (let k = 0; k < own[0].length; k += 2) f.part.r = Math.max(f.part.r, Math.hypot(own[0][k] - f.ox, own[0][k + 1] - f.oz))
      f.part.rings.push(own[0])
    }
    if (i + 6 >= surf.length || surf[i + 6] !== surf[i]) closeEdges(f)
  }

  // ---- Painted markings: thin ones are street-level detail, runway-size ones belong to the ground
  for (let i = 0; i < marks.length; i += 7) {
    const f = F[marks[i]], w = marks[i + 5] / 100, [x0, z0, x1, z1] = ring(f, marks, i + 1, 2), l = Math.hypot(x1 - x0, z1 - z0)
    if (l < 0.02) continue
    const nx = (-(z1 - z0) / l) * w * 0.5, nz = ((x1 - x0) / l) * w * 0.5, m = w >= 0.28 ? f.tile.ground : f.tile.detail
    m.ink = [0, 0, 0, 0]
    f.d.lay(m, [x0 + nx, z0 + nz, x1 + nx, z1 + nz, x1 - nx, z1 - nz, x0 - nx, z0 - nz], undefined, f.lift + 0.013, x0, z0, 1, 0, look('paint', marks[i + 6]))
  }

  // ---- Kerb crossings: from the plot edge over the footway and down into the gutter
  for (let i = 0; i < cuts.length; i += 7) {
    const [x, z, ex, ez, w, at, lift] = cuts.subarray(i, i + 7), m = tileAt(x, z).detail, tone = look('concrete', 1), low = lift < 10, foot = at > 1.2
    const rows: [number, number, number][] = foot ? [[-0.25, low ? 0.06 : 0.206, 0], [0.05, 0.232, 0], [at - 0.9, 0.234, 0.1], [at, 0.234, 0.55], [at + 0.6, 0.086, 0.75]] : [[-0.25, low ? 0.06 : 0.206, 0], [at + 0.45, 0.086, 0.3]]
    let prev: number[] | undefined
    m.ink = [0, 0, 0, 0]
    for (const [t, up, flare] of rows) {
      const row = [-1, 1].map((k) => {
        const px = x + ex * t - ez * k * (w / 2 + flare), pz = z + ez * t + ex * k * (w / 2 + flare)
        return m.vertex(px, land.height(px, pz) + up, pz, k * (w / 2 + flare), t, tone)
      })
      if (prev) m.quad(prev[0], row[0], row[1], prev[1])
      prev = row
    }
  }

  // ---- Foundations
  let pi = 0, qi = 0, base = 0, annex = 0, islands = 0
  for (let i = 0; i < plate.length; i += 4) {
    const f = F[plate[i]], n = plate[i + 1], up = plate[i + 2] / 100, role = plate[i + 3], part = f.part!, plot = part.plot, m = f.tile.plates
    const pts: number[] = [], holes: number[] = [], own: number[][] = []
    for (let r = 0; r < n; r++) {
      const len = prings[pi++], world = ring(f, pxy, qi, len)
      if (r) holes.push(pts.length / 2)
      for (const v of world) pts.push(v)
      own.push(world)
      qi += len * 2
    }
    if (!part.plates.length) (annex = 0), (islands = 0)
    let lo = Infinity, hi = -Infinity
    for (let k = 0; k < pts.length; k += 2) {
      const y = f.d.height(pts[k], pts[k + 1])
      lo = Math.min(lo, y)
      hi = Math.max(hi, y)
    }
    // Interior high points of large plates.
    let bx0 = Infinity, bx1 = -Infinity, bz0 = Infinity, bz1 = -Infinity
    for (let k = 0; k < own[0].length; k += 2) (bx0 = Math.min(bx0, own[0][k])), (bx1 = Math.max(bx1, own[0][k])), (bz0 = Math.min(bz0, own[0][k + 1])), (bz1 = Math.max(bz1, own[0][k + 1]))
    for (let a = bx0; a <= bx1; a += 7) for (let b = bz0; b <= bz1; b += 7) if (inside(own[0], a, b)) hi = Math.max(hi, f.d.height(a, b))
    if (role !== 1 && role !== 3) base = hi
    const y = base + f.lift + up, bottom = (role === 1 || role === 3 ? base + f.lift : lo) - 0.35, tint = plot.kind === 'abandoned' ? 2 : role === 1 ? 1 : plot.podium || role === 2 ? 3 : 0, shadeOf = role === 2 ? 0.78 : tint === 3 ? 0.84 + 0.3 * ((plate[i] * 0.754877) % 1) : 0.95 + 0.08 * ((plate[i] * 0.754877) % 1), color = look('slab', tint, shadeOf), sideTone = look('slab', tint, 0.74 * shadeOf), start = m.m
    m.ink = [f.ink[0], f.ink[1], f.ink[2], 150]
    const uv = (x: number, z: number): [number, number] => [(x - f.ox) * f.c + (z - f.oz) * f.s, (z - f.oz) * f.c - (x - f.ox) * f.s]
    const first = m.n
    for (let k = 0; k < pts.length; k += 2) m.vertex(pts[k], y, pts[k + 1], ...uv(pts[k], pts[k + 1]), color)
    for (const [a, b, c] of triples(pts, holes)) m.tri(first + a, first + b, first + c)
    for (const r of own) {
      const turn = Math.sign(area(r)) * (r === own[0] ? 1 : -1)
      let run = 0
      for (let k = 0; k < r.length; k += 2) {
        const q = (k + 2) % r.length, l = Math.hypot(r[q] - r[k], r[q + 1] - r[k + 1])
        m.quad(m.vertex(r[k], y, r[k + 1], run, 0, sideTone), m.vertex(r[q], y, r[q + 1], run + l, 0, sideTone), m.vertex(r[q], bottom, r[q + 1], run + l, y - bottom, sideTone), m.vertex(r[k], bottom, r[k + 1], run, y - bottom, sideTone))
        run += l
        // Shadow of the slab edge on the side away from the sun.
        if (((r[q + 1] - r[k + 1]) * CAST[0] - (r[q] - r[k]) * CAST[1]) * turn > 0) {
          const P = [[r[k], r[k + 1]], [r[q], r[q + 1]]].map(([x, z]) => {
            const g = (role === 1 || role === 3 ? base + up * 0 + f.lift + (role === 1 ? 0.3 : 0.1) : f.d.height(x, z) + f.lift) + 0.016, d = Math.max(0, y - g)
            return [x, g, z, x + d * CAST[0], g, z + d * CAST[1]]
          })
          f.tile.shade.push(...P[0].slice(0, 3), ...P[1].slice(0, 3), ...P[1].slice(3), ...P[0].slice(0, 3), ...P[1].slice(3), ...P[0].slice(3))
        }
      }
    }
    const title = role === 1 ? 'Tower' : role === 2 ? 'Canopy' : role === 3 ? `PumpIsland_${++islands}` : role >= 4 ? (role === 5 ? (part.plates.length ? plot.annex![annex++] : 'Terminal') : plot.annex!.filter((v) => v !== 'canopy')[annex++].replace(/(^|\s)\w/g, (c) => c.trim().toUpperCase())) : 'Foundation'
    part.plates.push({ name: `${plot.id}_${title}`, range: [start, m.m - start] })
    if (role !== 1 && role !== 3) part.rings.unshift(own[0])
  }

  // ---- Scene objects
  const root = new T.Group()
  root.name = 'City'
  const live: { near: T.Group; far: T.Group; detail: T.Mesh; shade: T.Mesh; center: T.Vector3; radius: number }[] = []
  const index: { plot: Plot; x: number; z: number; r: number; rings: number[][] }[] = []
  /** A mesh that draws a range of a shared buffer. */
  const slice = (g: T.BufferGeometry, [start, n]: Range, name: string, x: number, z: number, r: number) => {
    const own = new T.BufferGeometry()
    for (const key of ['position', 'uv', 'info', 'tag']) own.setAttribute(key, g.attributes[key])
    own.setIndex(g.index)
    own.setDrawRange(start, n)
    own.boundingSphere = new T.Sphere(new T.Vector3(x, land.height(x, z), z), r + 2)
    const mesh = new T.Mesh(own, material)
    mesh.name = name
    mesh.matrixAutoUpdate = false
    return mesh
  }
  for (const [key, t] of tiles) {
    const g = t.ground.geometry(), p = t.plates.geometry(), near = new T.Group(), far = new T.Group()
    near.name = `Plots_${key}`
    far.name = `Plots_${key}_merged`
    far.add(new T.Mesh(g, material))
    if (t.plates.m) far.add(new T.Mesh(p, material))
    // Common ground (courts, promenades, medians) is not part of any plot; it stays with the detail level.
    const plotRange = t.parts.map((q) => q.ground).filter((q): q is Range => !!q).sort((a, b) => a[0] - b[0])
    let at = 0
    for (const [s, n] of [...plotRange, [t.ground.m, 0] as Range]) {
      if (s > at) near.add(slice(g, [at, s - at], `Common_${key}`, g.boundingSphere!.center.x, g.boundingSphere!.center.z, g.boundingSphere!.radius))
      at = Math.max(at, s + n)
    }
    for (const q of t.parts) {
      const group = new T.Group()
      group.name = q.plot.id
      group.userData = { ...q.plot, type: KINDS[q.plot.kind].label, footprint: q.plot.shape }
      if (q.ground) group.add(slice(g, q.ground, `${q.plot.id}_Ground`, q.x, q.z, q.r))
      for (const e of q.plates) {
        const mesh = slice(p, e.range, e.name, q.x, q.z, q.r)
        mesh.userData = { plot: q.plot.id, type: KINDS[q.plot.kind].label, district: q.plot.district, footprint: q.plot.shape }
        group.add(mesh)
      }
      group.matrixAutoUpdate = false
      near.add(group)
      index.push({ plot: q.plot, x: q.x, z: q.z, r: q.r, rings: q.rings })
    }
    const detail = new T.Mesh(t.detail.geometry(), material), sg = new T.BufferGeometry()
    sg.setAttribute('position', new T.Float32BufferAttribute(t.shade, 3))
    const dark = new T.Mesh(sg, shade)
    dark.renderOrder = 4
    near.matrixWorldAutoUpdate = far.matrixWorldAutoUpdate = false
    root.add(near, far, detail, dark)
    live.push({ near, far, detail, shade: dark, center: g.boundingSphere!.center, radius: g.boundingSphere!.radius })
  }
  scene.add(root)
  const trees = plantTrees(scene, u16(packed.treeXZ), new Uint8Array(bytes(packed.treeHR)), town, wild, shade)
  const outline = new T.LineLoop(new T.BufferGeometry(), new T.LineBasicMaterial({ color: 0x64efcd, depthTest: false, transparent: true }))
  outline.renderOrder = 9
  outline.visible = false
  outline.frustumCulled = false
  scene.add(outline)
  return {
    root, trees,
    sites: SITES.map((s) => ({ ...s, y: land.height(s.x, s.z) + 4 })),
    /** Plan overlay: tint every plot by establishment type. */
    tint(on: boolean) {
      material.uniforms.overlay.value = on ? 1 : 0
    },
    update(eye: T.Vector3, range: number) {
      const reach = Math.max(5200, range * 6)
      for (const t of live) {
        const d = t.center.distanceTo(eye) - t.radius
        t.near.visible = d < 240
        t.far.visible = !t.near.visible && d < reach
        t.detail.visible = d < 620
        t.shade.visible = d < 900
      }
      trees.update(eye, reach)
    },
    /** The plot under a ground point; its foundation outline is highlighted. */
    pick(x: number, z: number): Plot | undefined {
      const hit = index.find((q) => Math.hypot(q.x - x, q.z - z) < q.r && q.rings.some((r) => inside(r, x, z)))
      outline.visible = !!hit
      if (hit) {
        const r = hit.rings[0], v: number[] = []
        for (let i = 0; i < r.length; i += 2) v.push(r[i], land.height(r[i], r[i + 1]) + 0.75, r[i + 1])
        outline.geometry.dispose()
        outline.geometry = new T.BufferGeometry().setAttribute('position', new T.Float32BufferAttribute(v, 3))
      }
      return hit?.plot
    },
  }
}

function inside(r: number[], x: number, z: number) {
  let hit = false
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2)
    if (r[i + 1] > z !== r[j + 1] > z && x < ((r[j] - r[i]) * (z - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) hit = !hit
  return hit
}
function triples(pts: number[], holes: number[]) {
  const t = earcut(pts, holes.length ? holes : undefined), out: [number, number, number][] = []
  for (let i = 0; i < t.length; i += 3) out.push([t[i], t[i + 1], t[i + 2]])
  return out
}
export { cityMaterial }
