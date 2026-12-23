// Bake step 1 of 3. Builds the road network from src/network.ts with the same generator the app uses and hands its
// exact geometry, the establishment catalogue and the airport layout to the planner (plan.py) and the terrain
// pipeline (terrain.py) through /tmp/isla. Nothing here is written into the project.
import fs from 'node:fs'
import { network } from './src/network'
import { build } from './src/road/build'
import { lights } from './src/road/lights'
import { section } from './src/road/section'
import { AIRPORT, AXIS, field, LENGTH, HEADING } from './src/city/airport'
import { DISTRICTS, FIXED, GROUPS, KINDS } from './src/city/catalog'

const OUT = '/tmp/isla/'
fs.mkdirSync(OUT, { recursive: true })
const { paths, m, js } = build(network())
lights(paths, m)
// Every triangle of the built network, as x, y, z per vertex (y is the height above the ground).
for (const [key, b] of m.data) {
  if (!b.idx.length) continue
  const out = new Float32Array(b.idx.length * 3)
  b.idx.forEach((k, i) => {
    out[i * 3] = b.pos[k * 3]
    out[i * 3 + 1] = b.pos[k * 3 + 1]
    out[i * 3 + 2] = b.pos[k * 3 + 2]
  })
  fs.writeFileSync(`${OUT}tri_${String(key)}.f32`, Buffer.from(out.buffer))
}
const poles: number[][] = []
for (const matrix of m.data.get('metal')?.instances ?? []) if (matrix.elements[5] > 8) poles.push([matrix.elements[12], matrix.elements[14]])
const r2 = (v: number) => Math.round(v * 100) / 100
fs.writeFileSync(`${OUT}net.json`, JSON.stringify({
  paths: paths.map((p) => {
    const l = section(p.r, -1), r = section(p.r, 1)
    return { id: p.r.id, type: p.r.type, bulb: !!p.r.bulb, bridge: p.r.bridge ?? null, len: p.len, l: [l.edge, l.total, l.walk ? 1 : 0], r: [r.edge, r.total, r.walk ? 1 : 0], list: p.list.map((q) => [r2(q.x), r2(q.z), r2(q.y), r2(q.s)]), cuts: p.cuts.map((c) => [c.s, js.indexOf(c.j)]) }
  }),
  js: js.map((j) => ({ x: j.x, z: j.z, y: j.y, radius: j.radius, circle: j.circle ? j.circle.radius : 0, join: !!j.join })),
  poles,
}))
fs.writeFileSync(`${OUT}catalog.json`, JSON.stringify({ kinds: KINDS, groups: GROUPS, fixed: FIXED, districts: DISTRICTS }))
fs.writeFileSync(`${OUT}airport.json`, JSON.stringify({ ...AIRPORT, axis: AXIS, length: LENGTH, heading: HEADING, origin: field(0, 0), ds: field(1, 0), dl: field(0, 1) }))
console.log(`network: ${paths.length} roads, ${js.length} junctions, ${(paths.reduce((a, p) => a + p.len, 0) / 1000).toFixed(2)} km`)
