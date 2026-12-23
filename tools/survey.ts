// Planning survey: renders annotated maps of the DEM, the solved road network and the baked city plan, so the
// layout can be designed and reviewed without opening the 3D view. Numbers on the map are fixed establishments
// in the order printed by bake.ts.
//   node_modules/.bin/esbuild tools/survey.ts --bundle --platform=node --outfile=/tmp/survey.cjs && node /tmp/survey.cjs [outDir] [views...]
//   then: convert out/A.ppm A.png
import fs from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { network } from '../src/network'
import { build } from '../src/road/build'
import { section } from '../src/road/section'
import { AIRPORT } from '../src/city/airport'
import { corners, expand, type Plan, type Rect } from '../src/city/catalog'

const out = process.argv[2] ?? '/tmp/survey'
fs.mkdirSync(out, { recursive: true })
const { paths, js } = build(network())
const raw = gunzipSync(fs.readFileSync('data/coast.dat'))
const GW = 2400, GH = 3886, W = 4423.310306344174, H = 7161.183208922503, left = -2211.6581937431483, top = -3580.7613537629127
const height = (x: number, z: number) => {
  const i = Math.floor(((x - left) / W) * GW), j = Math.floor(((z - top) / H) * GH)
  return i < 0 || j < 0 || i >= GW || j >= GH ? -5 : (raw.readUInt16BE((j * GW + i) * 4) - 20000) / 100
}
const FONT: Record<string, string> = {
  '0': '111101101101111', '1': '010110010010111', '2': '111001111100111', '3': '111001111001111', '4': '101101111001001',
  '5': '111100111001111', '6': '111100111101111', '7': '111001001001001', '8': '111101111101111', '9': '111101111001111',
  ' ': '000000000000000', ',': '000000000010100', '-': '000000111000000',
}
const plan: Plan | null = fs.existsSync('src/city/plan.json') ? JSON.parse(fs.readFileSync('src/city/plan.json', 'utf8')) : null
const hex = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16))

function render(name: string, u0: number, v0: number, u1: number, v1: number, S: number, grid = 50) {
  const w = Math.round((u1 - u0) * S), h = Math.round((v1 - v0) * S), px = new Uint8Array(w * h * 3)
  const set = (x: number, y: number, c: number[], a = 1) => {
    x |= 0
    y |= 0
    if (x < 0 || y < 0 || x >= w || y >= h) return
    const i = (y * w + x) * 3
    for (let k = 0; k < 3; k++) px[i + k] = px[i + k] * (1 - a) + c[k] * a
  }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const e = height(5 * (u0 + x / S) - 2210, 5 * (v0 + y / S) - 3580)
      let c: number[]
      if (e <= 0) c = e < -3 ? [38, 84, 128] : [70, 130, 170]
      else if (e < 1) c = [226, 214, 170]
      else {
        const t = Math.min(1, e / 16)
        c = [120 + 90 * t, 168 - 40 * t, 96 - 20 * t]
        if (Math.floor(e) % 2 === 0) c = c.map((v) => v * 0.94)
      }
      set(x, y, c)
    }
  const disc = (cx: number, cy: number, r: number, c: number[], a = 1) => {
    for (let y = Math.floor(cy - r); y <= cy + r; y++) for (let x = Math.floor(cx - r); x <= cx + r; x++) if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) set(x, y, c, a)
  }
  const X = (x: number) => ((x + 2210) / 5 - u0) * S, Y = (z: number) => ((z + 3580) / 5 - v0) * S
  for (const p of paths) {
    const r = Math.max(section(p.r, 1).total, section(p.r, -1).total)
    for (const q of p.list) disc(X(q.x), Y(q.z), (r / 5) * S, [58, 60, 66])
  }
  for (const j of js) if (j.circle) disc(X(j.x), Y(j.z), (j.radius / 5) * S, [58, 60, 66])
  for (const p of paths) {
    const c = [[255, 255, 255], [255, 70, 60], [255, 160, 40], [250, 226, 90], [190, 196, 204], [150, 220, 255]][p.r.type]
    for (const q of p.list) disc(X(q.x), Y(q.z), Math.max(0.7, S * 0.18), q.y > 0.8 ? [255, 60, 220] : c)
  }
  const line = (a: number[], b: number[], c: number[]) => {
    const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]))
    for (let i = 0; i <= n; i++) set(a[0] + ((b[0] - a[0]) * i) / (n || 1), a[1] + ((b[1] - a[1]) * i) / (n || 1), c)
  }
  const fill = (poly: number[][], c: number[], a = 1) => {
    const ys = poly.map((p) => p[1])
    for (let y = Math.max(0, Math.floor(Math.min(...ys))); y <= Math.min(h - 1, Math.ceil(Math.max(...ys))); y++) {
      const xs: number[] = []
      for (let i = 0; i < poly.length; i++) {
        const p = poly[i], q = poly[(i + 1) % poly.length]
        if (p[1] <= y + 0.5 !== q[1] <= y + 0.5) xs.push(p[0] + ((y + 0.5 - p[1]) * (q[0] - p[0])) / (q[1] - p[1]))
      }
      xs.sort((a, b) => a - b)
      for (let i = 0; i + 1 < xs.length; i += 2) for (let x = Math.ceil(xs[i] - 0.5); x <= xs[i + 1] - 0.5; x++) set(x, y, c, a)
    }
  }
  const text = (s: string, x: number, y: number, c = [255, 255, 255], k = 2, bg = [0, 0, 0]) => {
    for (let j = -1; j < 5 * k + 1; j++) for (let i = -1; i < s.length * 4 * k; i++) set(x + i, y + j, bg, 0.7)
    ;[...s].forEach((ch, n) => {
      const g = FONT[ch] ?? FONT[' ']
      for (let j = 0; j < 5; j++) for (let i = 0; i < 3; i++) if (g[j * 3 + i] === '1') for (let a = 0; a < k; a++) for (let b = 0; b < k; b++) set(x + (n * 4 + i) * k + a, y + j * k + b, c)
    })
  }
  const quad = (r: Rect) => corners(r).map(([x, z]) => [X(x), Y(z)])
  const outline = (q: number[][], c: number[]) => q.forEach((p, i) => line(p, q[(i + 1) % q.length], c))
  for (const s of AIRPORT.surfaces) fill(quad(s.rect), s.kind === 'runway' ? [36, 36, 40] : s.kind === 'taxiway' ? [78, 78, 84] : [128, 128, 132])
  fill(quad(AIRPORT.parking), [86, 88, 94])
  fill(quad(AIRPORT.forecourt), [176, 176, 170])
  for (const p of AIRPORT.plates) {
    fill(quad(p.rect), [236, 236, 230])
    outline(quad(p.rect), [30, 30, 30])
  }
  if (plan) {
    const plots = plan.plots.map(expand)
    for (const p of plots) {
      const c = hex(p.spec.color), q = quad(p.lot)
      fill(q, c, 0.45)
      outline(q, c.map((v) => v * 0.55))
      for (const s of p.surfaces) fill(quad(s.rect), s.kind === 'concrete' ? [186, 186, 180] : [84, 86, 92], 0.9)
      if (p.plate) {
        fill(quad(p.plate), p.spec.qty === null ? [240, 240, 234] : c)
        outline(quad(p.plate), [24, 24, 24])
      }
      for (const d of p.drives) disc(X(d.x), Y(d.z), Math.max(1, S * 0.25), [255, 255, 255])
    }
    plan.fixed.forEach(({ i }, n) => text(String(n + 1), X(plots[i].lot[0]) - 6, Y(plots[i].lot[1]) - 5, [255, 255, 255], S >= 3 ? 2 : 1, [170, 0, 70]))
  }
  for (let u = Math.ceil(u0 / grid) * grid; u <= u1; u += grid) for (let y = 0; y < h; y += 2) set((u - u0) * S, y, [255, 255, 255], 0.4)
  for (let v = Math.ceil(v0 / grid) * grid; v <= v1; v += grid) for (let x = 0; x < w; x += 2) set(x, (v - v0) * S, [255, 255, 255], 0.4)
  for (let u = Math.ceil(u0 / grid) * grid; u <= u1; u += grid) for (let v = Math.ceil(v0 / grid) * grid; v <= v1; v += grid) text(`${u},${v}`, (u - u0) * S + 3, (v - v0) * S + 3, [255, 255, 160], S >= 2 ? 2 : 1)
  fs.writeFileSync(`${out}/${name}.ppm`, Buffer.concat([Buffer.from(`P6\n${w} ${h}\n255\n`), Buffer.from(px.buffer)]))
  console.log('wrote', name, w, h)
}
const views: Record<string, [number, number, number, number, number, number?]> = {
  all: [0, 0, 885, 1432, 0.8, 100],
  A: [10, 60, 240, 300, 4.6, 25], // Centro
  B: [130, 215, 420, 560, 3.2], // El Istmo
  C: [110, 480, 520, 830, 2.7], // Salinas, Sac Bajo marina
  D: [240, 700, 680, 1080, 2.6], // airport, La Gloria
  E: [440, 950, 860, 1400, 2.5], // Garrafón, Punta Sur
  S: [290, 745, 515, 1045, 4.4, 25], // airfield detail
  M: [330, 620, 520, 800, 5.4, 25], // Salina Grande detail
  G: [490, 960, 700, 1200, 4.8, 25], // southern hub detail
}
const only = process.argv.slice(3)
for (const [k, v] of Object.entries(views)) if (!only.length || only.includes(k)) render(k, ...v)
