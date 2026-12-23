// Network, terrain and city-plan audit. `bash check.sh`. Exits non-zero on any failure.
import { readPng } from './tools/png'
import { network } from './src/network'
import { build } from './src/road/build'
import { section } from './src/road/section'
import { at } from './src/road/spline'
import { nearest } from './src/road/junctions'
import { left, top, dx, dz } from './src/geo'
import { field, LENGTH } from './src/city/airport'
import { FIXED, KINDS, ORDER } from './src/city/catalog'
import * as T from 'three'
import { installCity } from './src/city/foundations'
import plan from './src/city/plan.json'
import site from './src/city/site.json'

function fail(...info: unknown[]) {
  console.error('FAIL', ...info)
  process.exitCode = 1
}
const survey = readPng('data/coast.png'), dem = (i: number) => (survey.data[i * 3] * 256 + survey.data[i * 3 + 1] - 20000) / 100
console.time('build')
const { paths, js, m } = build(network())
console.timeEnd('build')
console.log('paths', paths.length, 'junctions', js.length, 'km', (paths.reduce((a, p) => a + p.len, 0) / 1000).toFixed(2), 'vertices', Array.from(m.data.values()).reduce((a, b) => a + b.pos.length / 3, 0))
const uv = ({ x, z }: any) => [Math.round(442 + x / 5), Math.round(716 + z / 5)].join(',')

// ---- Road network (unchanged rules from the original project) -------------------------------------------------
for (const p of paths) {
  const { r, list, cuts, len } = p
  let min = 100, where = ''
  for (const q of list)
    for (const k of [-1, 0, 1]) {
      const w = k * section(r, k).total, x = q.x - w * q.dz, z = q.z + w * q.dx
      const y = dem(Math.floor(((z + 3580.76) * 3886) / 7161.18) * 2400 + Math.floor(((x + 2211.66) * 2400) / 4423.31)) + q.y
      if (y < min) {
        min = y
        where = uv(q)
      }
    }
  if (min <= 0) fail('wet', r.id, uv(r.a), uv(r.b), min, where)
  if (r.type !== 2 && (!cuts.length || cuts[0].s > 1 || (!r.bulb && cuts.at(-1)!.s < len - 1))) fail('end', r.id, uv(r.a), uv(r.b))
  for (let i = 1; i < cuts.length; i++) if (cuts[i].s - cuts[i - 1].s < cuts[i].j.radius + cuts[i - 1].j.radius + 3) fail('tight', r.id, uv(r.a), uv(r.b))
}
for (const j of js) {
  if (j.join) continue
  const headings = j.legs
    .flatMap(({ path: p, s }) => [-1, 1].filter((k) => (k === 1 ? p.len > s + 1 : s > 1)).map((k) => { const a = at(p.list, s + k * j.radius); return Math.atan2(a.z - j.z, a.x - j.x) }))
    .sort((a, b) => a - b)
  const angle = (Math.min(...headings.map((a, i) => (headings[i + 1] ?? headings[0] + 2 * Math.PI) - a)) * 180) / Math.PI
  if (angle < 48) fail('acute', uv(j), angle.toFixed(1))
}
// Cross-section normals must not fold back on the inside of a tight bend.
for (const { list, cuts, r } of paths)
  for (let i = 1; i < list.length; i++) {
    const a = list[i - 1], b = list[i]
    if (cuts.some((c) => Math.abs(c.s - b.s) < c.j.radius)) continue
    const turn = Math.atan2(a.dx * b.dz - a.dz * b.dx, a.dx * b.dx + a.dz * b.dz)
    if (Math.abs(turn) * section(r, Math.sign(turn)).total > b.s - a.s + 0.001) {
      fail('folded offset', r.id, uv(b))
      break
    }
  }
for (const j of js.filter((j) => j.circle)) {
  const slab = m.data.get('slab')!.pos
  for (let i = 0; i < slab.length; i += 3)
    if (Math.hypot(slab[i] - j.x, slab[i + 2] - j.z) < j.radius - 5 - 0.05) {
      fail('sidewalk inside roundabout', uv(j))
      break
    }
}
const seen = new Set([paths[0]])
for (const path of seen) for (const { j } of path.cuts) for (const { path: p } of j.legs) seen.add(p)
console.log('connected component', seen.size, 'of', paths.length)
if (seen.size !== paths.length) fail('Disconnected graph', paths.filter((p) => !seen.has(p)).map((p) => [p.r.type, p.r.id, uv(p.r.a)]))
const lattice = readPng('src/assets/bed.png'), bed = Int16Array.from({ length: lattice.w * lattice.h }, (_, i) => lattice.data[i * 3] * 256 + lattice.data[i * 3 + 1] - 20000)
function ground(x: number, z: number) {
  const u = ((x - left) / dx - 0.5) / 2, v = ((z - top) / dz - 0.5) / 2, i = (u | 0) + (v | 0) * 1200, a = u % 1, b = v % 1
  return ((bed[i] * (1 - a) + bed[i + 1] * a) * (1 - b) + (bed[i + 1200] * (1 - a) + bed[i + 1201] * a) * b) * 0.01
}
let worst = 0, spot = '', count = 0
const road = m.data.get('road')!
for (let i = 0; i < road.idx.length; i += 3) {
  let x = 0, y = 0, z = 0
  for (let j = 0; j < 3; j++) {
    const k = road.idx[i + j] * 3
    x += road.pos[k]
    z += road.pos[k + 2]
    y += road.pos[k + 1] + ground(road.pos[k], road.pos[k + 2]) + 0.066
  }
  const clip = ground(x / 3, z / 3) - y / 3
  if (clip > 0) count++
  if (clip > worst) {
    worst = clip
    spot = uv({ x: x / 3, z: z / 3 })
  }
}
if (count) fail('terrain intrusions', count, worst, spot)
else console.log('No terrain above asphalt at sampled triangle centers.')
let maxGrade = 0
for (const p of paths) {
  let g = 0
  for (let i = 1; i < p.list.length; i++) {
    const a = p.list[i - 1], b = p.list[i]
    g = Math.max(g, Math.abs(a.y + ground(a.x, a.z) - b.y - ground(b.x, b.z)) / (b.s - a.s))
  }
  maxGrade = Math.max(maxGrade, g)
  if (g > 0.08) fail('grade', p.r.id, uv(p.r.a), g)
}
console.log('Maximum sample grade:', (maxGrade * 100).toFixed(2) + '%')
for (const p of paths.filter((p) => p.r.type === 2)) {
  // An incoming ramp shares mainline grade before the nose. Test the nose itself.
  const q = p.r.a.y > p.r.b.y ? p.list[0] : p.list.at(-1)
  if (!q || !paths.filter((m) => m.r.type === 1).some((m) => { const { p: a, distance, s } = nearest(m, q.x, q.z); return Math.abs(distance - section(m.r, 1).travel) < 0.18 && Math.abs(q.dx * a.dx + q.dz * a.dz) > 0.99 && Math.min(s, m.len - s) > 111 })) fail('unmatched ramp', p.r.id)
}
for (const [mat, b] of m.data) if (!b.pos.every(Number.isFinite) || !b.uv.every(Number.isFinite) || !b.idx.every((i) => i >= 0 && i < b.pos.length / 3)) fail('bad buffer', mat)

// ---- City plan ------------------------------------------------------------------------------------------------
// Independent of the planner: works on the published files the app loads.
const bytes = (v: string) => Uint8Array.from(Buffer.from(v, 'base64')).buffer
const frames = new Float32Array(bytes(site.frames)), plate = new Int16Array(bytes(site.plate)), prings = new Uint16Array(bytes(site.prings)), pxy = new Int16Array(bytes(site.pxy)), tree = new Uint16Array(bytes(site.treeXZ))
const counts: Record<string, number> = { airport: 1 }
for (const p of plan.plots) if (p.kind !== 'airport') counts[p.kind] = (counts[p.kind] ?? 0) + 1
for (const k of ORDER) {
  const need = KINDS[k].qty
  if (need !== null && counts[k] !== need) fail('fixed quantity', k, 'has', counts[k] ?? 0, 'requires', need)
  if ((counts[k] ?? 0) !== plan.counts[k]) fail('count mismatch', k)
}
const named = plan.plots.filter((p) => 'name' in p && p.kind !== 'airport')
for (const f of FIXED) if (named.filter((p) => p.name === f.name && p.kind === f.kind).length !== 1) fail('missing establishment', f.name)
const ids = plan.plots.map((p) => p.id)
if (new Set(ids).size !== ids.length) fail('duplicate foundation names')
for (const k of ORDER) {
  // Within a fixed type no two establishments share a footprint area and shape.
  const own = named.filter((p) => p.kind === k && p.plate)
  if (KINDS[k].qty !== null && new Set(own.map((p) => p.shape + p.plate)).size !== own.length) fail('identical footprints', k)
}
type Slab = { id: string; ring: number[][]; holes: number[][][]; lo: number; hi: number; box: number[] }
const slabs: Slab[] = []
let r = 0, c = 0
for (let i = 0; i < plate.length; i += 4) {
  const k = plate[i] * 6, ref = frames[k + 5], cos = Math.cos(frames[k + 2]), sin = Math.sin(frames[k + 2]), rings: number[][][] = []
  for (let n = 0; n < plate[i + 1]; n++) {
    const len = prings[r++]
    rings.push(Array.from({ length: len }, (_, q) => {
      const x = pxy[c + q * 2] * site.unit, y = pxy[c + q * 2 + 1] * site.unit
      return [frames[k] + x * cos - y * sin, frames[k + 1] + x * sin + y * cos]
    }))
    c += len * 2
  }
  if (plate[i + 3] === 1 || plate[i + 3] === 3) continue // tower rafts and pump islands stand on another plate
  const e = rings[0].map(([x, z]) => ground(x, z)), xs = rings[0].map((p) => p[0]), zs = rings[0].map((p) => p[1])
  slabs.push({ id: ref === -2 ? 'Airport_01' : plan.plots[ref].id, ring: rings[0], holes: rings.slice(1), lo: Math.min(...e), hi: Math.max(...e), box: [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)] })
}
const inside = (ring: number[][], x: number, z: number) => ring.reduce((hit, p, i) => { const q = ring[(i + ring.length - 1) % ring.length]; return p[1] > z !== q[1] > z && x < ((q[0] - p[0]) * (z - p[1])) / (q[1] - p[1]) + p[0] ? !hit : hit }, false)
const cross = (a: number[], b: number[], p: number[], q: number[]) => { const o = (u: number[], v: number[], w: number[]) => (v[0] - u[0]) * (w[1] - u[1]) - (v[1] - u[1]) * (w[0] - u[0]); return o(a, b, p) * o(a, b, q) < -1e-6 && o(p, q, a) * o(p, q, b) < -1e-6 }
const with_ = new Set(slabs.map((q) => q.id))
for (const p of plan.plots) if (p.kind !== 'park' && !p.id.startsWith('Airport') && !with_.has(p.id)) fail('no foundation', p.id)
let clash = 0, onRoad = 0, low = 99, steep = 0, deepest = ''
const boxes = paths.map((p) => { const xs = p.list.map((q) => q.x), zs = p.list.map((q) => q.z); return [Math.min(...xs) - 16, Math.max(...xs) + 16, Math.min(...zs) - 16, Math.max(...zs) + 16] })
const corridor = (x: number, z: number, full: boolean) => paths.some((p, i) => {
  const b = boxes[i]
  if (x < b[0] || x > b[1] || z < b[2] || z > b[3]) return false
  const n = nearest(p, x, z), side = section(p.r, (x - n.p.x) * -n.p.dz + (z - n.p.z) * n.p.dx > 0 ? 1 : -1)
  // Inside a junction the footway follows the corner return, not the parallel offset of either street.
  if (p.cuts.some((c) => Math.abs(c.s - n.s) < c.j.radius + 1)) return n.p.y < 0.6 && n.distance < side.edge - 0.05
  return n.p.y < 0.6 && n.distance < (full ? side.total : side.edge) - 0.05
})
slabs.sort((a, b) => a.box[0] - b.box[0])
slabs.forEach((a, i) => {
  for (let j = i + 1; j < slabs.length && slabs[j].box[0] < a.box[1]; j++) {
    const b = slabs[j]
    if (b.box[2] > a.box[3] || b.box[3] < a.box[2]) continue
    if (a.ring.some((p, k) => b.ring.some((q, l) => cross(p, a.ring[(k + 1) % a.ring.length], q, b.ring[(l + 1) % b.ring.length]))) || inside(a.ring, b.ring[0][0], b.ring[0][1]) || inside(b.ring, a.ring[0][0], a.ring[0][1])) if (++clash < 8) fail('foundations overlap', a.id, b.id)
  }
  const pts = a.ring.flatMap((p, k) => { const q = a.ring[(k + 1) % a.ring.length], n = Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / 5); return Array.from({ length: n }, (_, t) => [p[0] + ((q[0] - p[0]) * t) / n, p[1] + ((q[1] - p[1]) * t) / n]) })
  if (pts.some(([x, z]) => corridor(x, z, true))) if (++onRoad < 8) fail('foundation on a road or footway', a.id, uv({ x: a.ring[0][0], z: a.ring[0][1] }))
  low = Math.min(low, a.lo)
  if (a.hi - a.lo > steep) { steep = a.hi - a.lo; deepest = a.id }
})
if (low < 0.9) fail('foundation too close to the sea level', low)
if (steep > 2.6) fail('foundation on a slope', steep, deepest)
const bins = new Map<string, number[][]>()
for (let i = 0; i < tree.length; i += 2) {
  const x = -2211.658 + (tree[i] / 65535) * 4423.31, z = -3580.761 + (tree[i + 1] / 65535) * 7161.183, key = `${Math.floor(x / 40)},${Math.floor(z / 40)}`
  bins.set(key, [...(bins.get(key) ?? []), [x, z]])
}
const near = (x0: number, x1: number, z0: number, z1: number) => { const out: number[][] = []; for (let a = Math.floor(x0 / 40); a <= Math.floor(x1 / 40); a++) for (let b = Math.floor(z0 / 40); b <= Math.floor(z1 / 40); b++) out.push(...(bins.get(`${a},${b}`) ?? []).filter((t) => t[0] > x0 && t[0] < x1 && t[1] > z0 && t[1] < z1)); return out }
let inRoad = 0
for (let i = 0; i < tree.length; i += 2) {
  const x = -2211.658 + (tree[i] / 65535) * 4423.31, z = -3580.761 + (tree[i + 1] / 65535) * 7161.183
  if (slabs.some((q) => x > q.box[0] && x < q.box[1] && z > q.box[2] && z < q.box[3] && inside(q.ring, x, z) && !q.holes.some((o) => inside(o, x, z)))) fail('tree on a foundation', uv({ x, z }))
  // Trees on central reservations stand inside the corridor by design: tell them apart by their distance to the axis.
  if (corridor(x, z, false) && !paths.some((p, k) => x > boxes[k][0] && x < boxes[k][1] && z > boxes[k][2] && z < boxes[k][3] && nearest(p, x, z).distance < 1.6) && !js.some((j) => j.circle && Math.hypot(j.x - x, j.z - z) < j.radius)) inRoad++
}
// Nor may a tree stand in a pool, on a court or on a parking bay lane.
const surf = new Int16Array(bytes(site.surf)), rings = new Uint16Array(bytes(site.rings)), xy = new Int16Array(bytes(site.xy)), solid = new Set(['asphalt', 'service', 'water', 'court', 'track', 'pitch'].map((n) => site.mats.indexOf(n)))
let wrong = 0
for (let i = 0, a = 0, b = 0; i < surf.length; i += 6) {
  const k = surf[i] * 6, cos = Math.cos(frames[k + 2]), sin = Math.sin(frames[k + 2]), list: number[][][] = []
  for (let n = 0; n < surf[i + 4]; n++) {
    const len = rings[a++]
    if (solid.has(surf[i + 1])) list.push(Array.from({ length: len }, (_, q) => { const x = xy[b + q * 2] * site.unit, y = xy[b + q * 2 + 1] * site.unit; return [frames[k] + x * cos - y * sin, frames[k + 1] + x * sin + y * cos] }))
    b += len * 2
  }
  if (!list.length) continue
  const xs = list[0].map((p) => p[0]), zs = list[0].map((p) => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs)
  for (const t of near(x0, x1, z0, z1)) if (inside(list[0], t[0], t[1]) && !list.slice(1).some((h) => inside(h, t[0], t[1]))) if (++wrong < 6) fail('tree on', site.mats[surf[i + 1]], uv({ x: t[0], z: t[1] }), surf[i] < plan.plots.length ? plan.plots[frames[k + 5]]?.id : '')
}
if (inRoad) fail('trees on the carriageway', inRoad)
let run = 0
for (let t = 10; t < LENGTH; t += 10) { const a = field(t - 10, 0), b = field(t, 0); run = Math.max(run, Math.abs(ground(a.x, a.z) - ground(b.x, b.z)) / 10) }
if (run > 0.015) fail('runway gradient', run)
// ---- The scene itself: build it as the app does and look for every named object ------------------------------
const scene = new T.Scene(), dummy = new T.MeshBasicMaterial()
installCity(scene, { mat: dummy as never, mean: [], height: ground, lattice: { bed, w: lattice.w, h: lattice.h } }, dummy as never, dummy)
let objects = 0, tallest = 0, tallestName = ''
for (const p of [...plan.plots, plan.airport]) {
  const group = scene.getObjectByName(p.id)
  if (!group || !scene.getObjectByName(p.id + '_Ground')) { fail('missing scene object', p.id); continue }
  const d = group.userData
  if (!d.type || !d.district || !d.footprint || !d.zone) fail('missing metadata', p.id)
  const plates = group.children.filter((o) => !o.name.endsWith('_Ground')) as T.Mesh[]
  if (p.plate && !plates.length) fail('missing foundation object', p.id)
  for (const mesh of plates) {
    objects++
    const pos = mesh.geometry.attributes.position, idx = mesh.geometry.index!, { start, count } = mesh.geometry.drawRange
    let up = -9, under = 9
    for (let i = start; i < start + count; i++) { const k = idx.getX(i), e = pos.getY(k) - ground(pos.getX(k), pos.getZ(k)); up = Math.max(up, e); under = Math.min(under, e) }
    if (under > -0.05 && !/Tower|PumpIsland/.test(mesh.name)) fail('foundation floats', mesh.name, under)
    if (up > tallest) { tallest = up; tallestName = mesh.name }
  }
}
if (tallest > 2.8) fail('too tall for a base plate', tallestName, tallest)
const shapes = new Set(plan.plots.map((p) => p.shape))
console.log(`plan: ${plan.plots.length} plots, ${named.length + 1} fixed establishments (${ORDER.reduce((n, k) => n + (KINDS[k].qty ?? 0), 0)} required), ${ORDER.filter((k) => KINDS[k].qty === null).map((k) => `${KINDS[k].label.toLowerCase()} ${counts[k]}`).join(', ')}`)
console.log(`foundations: ${slabs.length} base plates, ${shapes.size} footprint shapes, overlaps ${clash}, on roads ${onRoad}, lowest ${low.toFixed(2)} m, largest level difference under one plate ${steep.toFixed(2)} m (${deepest}), runway max gradient ${(run * 100).toFixed(2)}%, ${tree.length / 2} trees, ${inRoad} on a carriageway, ${wrong} on hard surfaces`)
console.log(`scene: ${objects} individually named foundation objects with type, district, zone and footprint; highest point above ground ${tallest.toFixed(2)} m (${tallestName}, slope side)`)
console.log(process.exitCode ? 'AUDIT FAILED' : 'AUDIT PASSED')
