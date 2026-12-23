// Minimal reader for the 8-bit RGB PNGs the terrain pipeline exchanges (Node only, used by the audit).
import fs from 'node:fs'
import { inflateSync } from 'node:zlib'
export function readPng(file: string) {
  const b = fs.readFileSync(file), w = b.readUInt32BE(16), h = b.readUInt32BE(20), bpp = b[25] === 2 ? 3 : b[25] === 6 ? 4 : 1, idat: Buffer[] = []
  for (let i = 8; i < b.length; i += 12 + b.readUInt32BE(i)) if (b.toString('latin1', i + 4, i + 8) === 'IDAT') idat.push(b.subarray(i + 8, i + 8 + b.readUInt32BE(i)))
  const raw = inflateSync(Buffer.concat(idat)), n = w * bpp, out = new Uint8Array(n * h)
  for (let y = 0; y < h; y++) {
    const f = raw[y * (n + 1)], at = y * n
    for (let x = 0; x < n; x++) {
      const v = raw[y * (n + 1) + 1 + x], a = x >= bpp ? out[at + x - bpp] : 0, u = y ? out[at + x - n] : 0, c = x >= bpp && y ? out[at + x - n - bpp] : 0
      const p = a + u - c, pa = Math.abs(p - a), pu = Math.abs(p - u), pc = Math.abs(p - c)
      out[at + x] = v + (f === 1 ? a : f === 2 ? u : f === 3 ? (a + u) >> 1 : f === 4 ? (pa <= pu && pa <= pc ? a : pu <= pc ? u : c) : 0)
    }
  }
  return { w, h, bpp, data: out }
}
