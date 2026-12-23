import { Meshes, type Mat } from '../render/mesh'
import { at, frame, type Sample } from './spline'
export function paint(m: Meshes, list: Sample[]) {
  function line(a: number, b: number, x: number, width = 0.15, mat: Mat = 'white', h = 0.026) {
    m.strip(mat, list, a, b, x - width / 2, x + width / 2, h)
  }
  function dash(a: number, b: number, x: number) {
    for (let s = a; s < b; s += 9) line(s, Math.min(b, s + 3), x, 0.17)
  }
  function hatch(a: number, b: number, x: number, y: number) {
    const w = Math.abs(y - x)
    if (w < 0.4) return
    line(a, b, x)
    line(a, b, y)
    const dir = Math.sign(y - x)
    for (let s = a - w; s < b; s += 1.9) {
      const pos = (t: number) => x + dir * Math.max(0, Math.min(w, t - s))
      const stops = [Math.max(a, s - 0.22), Math.max(a, s), Math.min(b, s + w - 0.22), Math.min(b, s + w)]
      for (let i = 1; i < 4; i++) {
        const p = stops[i - 1],
          q = stops[i]
        if (p >= a && q <= b && q > p) m.strip('white', list, p, q, pos, (t) => pos(t + 0.22), 0.027)
      }
    }
  }
  function cross(s: number, l: number, r: number) {
    for (let x = l + 0.38; x < r - 0.3; x += 1.03) line(s, s + 3.6, x, 0.57)
  }
  function symbol(s: number, x: number, d: number, kind: string, lane = 3.5) {
    const scale = ['yield', 'bus'].includes(kind) ? 1 : Math.min(1, (lane / 2 - 0.22) / 1.49)
    const p = (u: number, v: number) => frame(at(list, s + v * d), x + u * d * scale, 0.043)
    const rect = (u: number, v: number, w: number, h: number) =>
      m.poly('white', [p(u, v), p(u + w, v), p(u + w, v + h), p(u, v + h)])
    if (kind === 'bus') {
      const font: Record<string, string> = {
        B: '110101110101110',
        U: '101101101101111',
        S: '111100111001111',
        O: '111101101101111',
        N: '101111111111101',
        L: '100100100100111',
        Y: '101101010010010',
      }
      ;['BUS', 'ONLY'].forEach((text, j) =>
        [...text].forEach((c, i) =>
          [...font[c]].forEach((v, k) => {
            if (v === '1')
              rect(
                (i * 4 + (k % 3) - text.length * 2) * 0.18,
                2 - j * 2.65 - Math.floor(k / 3) * 0.4,
                0.18,
                0.4,
              )
          }),
        ),
      )
      return
    }
    if (kind === 'yield') {
      m.poly('white', [p(-0.34, 0.42), p(0.34, 0.42), p(0, -0.42)])
      return
    }
    // Offset both sides of an elliptical bend along its local normal.
    function bend(k: number, base: number, rx: number, ry: number, half: number, limit: number, offset = 0) {
      function point(i: number, w: number) {
        const a = (i * limit) / 32,
          c = Math.cos(a),
          sn = Math.sin(a),
          len = Math.hypot(ry * c, rx * sn)
        return p(offset + k * (rx * (1 - c) + (w * ry * c) / len), base + ry * sn - (w * rx * sn) / len)
      }
      for (let i = 0; i < 32; i++)
        m.poly('white', [point(i, -half), point(i, half), point(i + 1, half), point(i + 1, -half)])
    }
    if (kind === 'merge') {
      rect(0.49, -3.65, 0.32, 2.83)
      bend(-1, -0.82, 3.7, 4, 0.16, Math.PI / 4, 0.65)
      m.poly('white', [p(-1.33, 3.72), p(-1.08, 1.53), p(0.21, 2.49)])
      return
    }
    if (kind === 'u') {
      rect(0.31, -2.75, 0.32, 3.45)
      bend(-1, 0.7, 0.66, 1.08, 0.16, Math.PI, 0.47)
      rect(-1.01, -0.95, 0.32, 1.65)
      m.poly('white', [p(-1.47, -0.8), p(-0.85, -2.43), p(-0.23, -0.8)])
      return
    }
    const through = kind.includes('straight'),
      base = through ? -1.52 : 0.73
    rect(-0.16, -2.75, 0.32, through ? 3.86 : base + 2.75)
    if (through) m.poly('white', [p(-0.74, 1.05), p(0, 2.75), p(0.74, 1.05)])
    for (const k of [-1, 1])
      if (kind.includes(k < 0 ? 'left' : 'right')) {
        const rise = through ? 1.12 : 1.28,
          y = base + rise
        bend(k, base, 0.66, rise, 0.15, Math.PI / 2)
        rect(k * 0.66, y - 0.15, k * 0.17, 0.3)
        m.poly('white', [p(0.8 * k, y - 0.56), p(1.49 * k, y), p(0.8 * k, y + 0.56)])
      }
  }
  function bump(s: number, x: number, y: number) {
    for (let i = 0; i < 20; i++) {
      const h = (i: number) => 0.009 + 0.115 * Math.sin((i * Math.PI) / 20) ** 2
      for (let w = x, j = 0; w < y; w += 0.45, j++)
        m.strip(
          j % 2 ? 'tire' : 'yellow',
          list,
          s - 1 + i * 0.1,
          s - 0.9 + i * 0.1,
          w,
          Math.min(y, w + 0.45),
          (t) => h(i + (t - (s - 1 + i * 0.1)) * 10),
        )
    }
  }
  return { line, dash, hatch, cross, symbol, bump }
}
