// Aeródromo Isla Mujeres – ground layout of the airport on the Sac Bajo spit.
//
// The spit is the only part of the island long, straight and flat enough for a runway without cutting through
// the town, and both approaches are over water. The existing Sac Bajo collector is re-aligned to the seaward
// shore as a perimeter road (network.ts) so the airside is one uninterrupted strip on the lagoon side, and the
// terminal area sits in the block where the spit meets the mainland, on Airport Road.
//
// Two frames are used:
//   spit(x, y)   – fitted to the land centreline of the spit. x metres north-west, y metres toward the lagoon.
//   field(s, l)  – the runway frame. s metres from the 33 threshold toward the 15 threshold, l metres toward the lagoon.
// Airport Road runs along l ≈ 191 in front of the terminal (kerbs at l ≈ 187 and 195).
// Everything here is ground infrastructure and foundation plates only – no buildings.
import type { Rect } from './catalog'

export const AXIS = { cx: -336.5, cz: 785.9, tx: -0.5724, tz: -0.8199 }
const nx = -AXIS.tz, nz = AXIS.tx
export const spit = (x: number, y: number) => ({ x: AXIS.cx + x * AXIS.tx + y * nx, z: AXIS.cz + x * AXIS.tz + y * nz })

// Runway 15/33. The centreline is skewed 1.2° off the spit axis: seaward at the wide south-east end to leave
// room for the parallel taxiway, toward the lagoon at the narrow north-west end to clear the perimeter road.
const A = spit(-715, -10), B = spit(245, 10)
export const LENGTH = Math.hypot(B.x - A.x, B.z - A.z)
const ux = (B.x - A.x) / LENGTH, uz = (B.z - A.z) / LENGTH
export const field = (s: number, l: number) => ({ x: A.x + s * ux - l * uz, z: A.z + s * uz + l * ux })
/** Inverse of field(): world position → runway frame. */
export const unfield = (x: number, z: number) => ({ s: (x - A.x) * ux + (z - A.z) * uz, l: -(x - A.x) * uz + (z - A.z) * ux })
export const HEADING = Math.atan2(uz, ux)
export const fieldRect = (s0: number, s1: number, l0: number, l1: number): Rect => {
  const c = field((s0 + s1) / 2, (l0 + l1) / 2)
  return [c.x, c.z, s1 - s0, l1 - l0, HEADING]
}
/** Runway designators from the true bearing of each landing direction. */
const bearing = ((Math.atan2(ux, -uz) * 180) / Math.PI + 360) % 360
export const DESIGNATOR = { nw: Math.round(bearing / 10) || 36, se: Math.round(((bearing + 180) % 360) / 10) || 36 }

const L = LENGTH
export type AirSurface = { kind: 'runway' | 'taxiway' | 'apron'; id: string; rect: Rect; note: string }
export const AIRPORT = {
  name: 'Aeródromo Isla Mujeres',
  runway: { length: L, width: 30 },
  surfaces: [
    { kind: 'runway', id: `Runway ${DESIGNATOR.se}/${DESIGNATOR.nw}`, rect: fieldRect(0, L, -15, 15), note: `${Math.round(L)} × 30 m asphalt` },
    { kind: 'taxiway', id: 'Taxiway A (parallel)', rect: fieldRect(-8, 600, 34, 46), note: '608 × 12 m, 40 m from the runway centreline' },
    { kind: 'taxiway', id: 'Taxiway B (threshold link)', rect: fieldRect(0, 16, 14, 35), note: 'runway 33 threshold' },
    { kind: 'taxiway', id: 'Taxiway C (mid link)', rect: fieldRect(292, 308, 14, 35), note: 'mid-field exit' },
    { kind: 'taxiway', id: 'Taxiway D (north link)', rect: fieldRect(584, 600, 14, 35), note: 'end of the parallel taxiway' },
    { kind: 'taxiway', id: 'Turn pad 15', rect: fieldRect(L - 36, L - 2, 14, 24), note: 'backtrack turnaround' },
    { kind: 'apron', id: 'Main apron', rect: fieldRect(-88, -8, 27, 138), note: '80 × 111 m aircraft parking' },
    { kind: 'apron', id: 'GA apron', rect: fieldRect(78, 118, 46, 50), note: 'hangar 3 frontage' },
  ] as AirSurface[],
  /** Foundation plates. No structures are built on them yet. */
  plates: [
    { id: 'Terminal foundation', rect: fieldRect(-76, -24, 141, 165), terminal: true },
    { id: 'Hangar 1 foundation', rect: fieldRect(-111, -91, 62, 96), terminal: false },
    { id: 'Hangar 2 foundation', rect: fieldRect(-112, -80, 141, 165), terminal: false },
    { id: 'Hangar 3 foundation', rect: fieldRect(82, 114, 50, 69), terminal: false },
  ],
  /** Landside: kerbside forecourt in front of the terminal and the public car park across Airport Road. */
  forecourt: fieldRect(-76, -22, 166, 181.5),
  parking: fieldRect(-78, -14, 201.5, 233),
  parkingLot: fieldRect(-80, -12, 200.6, 235),
  parkingFront: field(-46, 200.6),
  /** Kerb crossings onto Airport Road: start point on the edge of the paved area, side of the road, metres to the kerb. */
  drives: [
    { ...field(-68, 181.5), toward: 1, kerb: 5.9, w: 7 },
    { ...field(-30, 181.5), toward: 1, kerb: 5.4, w: 7 },
    { ...field(-70, 201.5), toward: -1, kerb: 5.6, w: 7 },
    { ...field(-22, 201.5), toward: -1, kerb: 6.4, w: 7 },
  ],
  /** Graded airfield land (shares the road subgrade surface) and its ground cover: [zone channel, value]. */
  pads: [
    { rect: fieldRect(-24, L + 26, -60, 60), cover: [[1, 105], [2, 70]] as [number, number][] },
    { rect: fieldRect(60, 136, 40, 76), cover: [[1, 105], [2, 70]] as [number, number][] },
    { rect: fieldRect(-124, 4, 18, 184), cover: [[3, 235]] as [number, number][] },
  ],
}
export const airportRects = () => [
  ...AIRPORT.surfaces.map((s) => ({ id: s.id, rect: s.rect })),
  ...AIRPORT.plates.map((p) => ({ id: p.id, rect: p.rect })),
  { id: 'Terminal forecourt', rect: AIRPORT.forecourt },
  { id: 'Airport car park', rect: AIRPORT.parking },
]
