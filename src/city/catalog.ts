// Establishment catalogue: what the city is made of and where each fixed establishment belongs.
// Single source of truth for the planner (bake.ts exports it to planner/plan.py), the audit and the app.

/** World rectangle: centre, width along (cos a, sin a), depth along (-sin a, cos a). */
export type Rect = [cx: number, cz: number, w: number, d: number, a: number]
export const corners = ([cx, cz, w, d, a]: Rect): [number, number][] => {
  const c = Math.cos(a), s = Math.sin(a)
  return [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]].map(([u, v]) => [cx + u * c - v * s, cz + u * s + v * c])
}
export type Group = 'Commercial' | 'Residential & hospitality' | 'Public services & infrastructure' | 'Vehicles & transport' | 'Flexible development'
/** id: object name prefix in the scene (Hotel → Hotel_01). qty: fixed quantity required by the brief, null = flexible infill. */
type Spec = { label: string; id: string; group: Group; qty: number | null; color: string }
const C = 'Commercial', R = 'Residential & hospitality', P = 'Public services & infrastructure', V = 'Vehicles & transport', F = 'Flexible development'
const spec = (label: string, id: string, group: Group, qty: number | null, color: string): Spec => ({ label, id, group, qty, color })

export const KINDS = {
  clothing: spec('Clothing shop', 'ClothingShop', C, 3, '#ec5fa0'),
  convenience: spec('Convenience store', 'ConvenienceStore', C, 5, '#f4a340'),
  jewellery: spec('Jewellery shop', 'JewelleryShop', C, 3, '#c9a2ff'),
  barber: spec('Barber shop', 'BarberShop', C, 3, '#7fd3ff'),
  fastfood: spec('Fast food restaurant', 'FastFood', C, 2, '#ff6d4d'),
  cafe: spec('Café', 'Cafe', C, 2, '#c98f5e'),
  gym: spec('Gym', 'Gym', C, 3, '#5bd3a2'),
  cinema: spec('Cinema', 'Cinema', C, 1, '#b450d6'),
  abandoned: spec('Abandoned house', 'AbandonedHouse', R, 3, '#9a8468'),
  hotel: spec('Hotel', 'Hotel', R, 5, '#ffd266'),
  police: spec('Police station', 'PoliceStation', P, 2, '#4680ff'),
  hospital: spec('Hospital', 'Hospital', P, 1, '#ff5252'),
  fire: spec('Fire station', 'FireStation', P, 2, '#ff7d1f'),
  bank: spec('Bank', 'Bank', P, 2, '#35c477'),
  school: spec('School', 'School', P, 2, '#ffe352'),
  park: spec('Park', 'Park', P, 3, '#52b556'),
  airport: spec('Airport', 'Airport', P, 1, '#a9b8cc'),
  petrol: spec('Petrol station', 'PetrolStation', V, 5, '#12c2d8'),
  dealership: spec('Car dealership', 'CarDealership', V, 3, '#4f96e0'),
  motorcycle: spec('Motorcycle shop', 'MotorcycleShop', V, 3, '#de5050'),
  boat: spec('Boat shop', 'BoatShop', V, 3, '#2a90ea'),
  repair: spec('Auto service / repair shop', 'AutoService', V, 3, '#8298a6'),
  house: spec('House', 'House', F, null, '#e6dcc4'),
  apartment: spec('Apartment building', 'Apartment', F, null, '#b9c8de'),
  office: spec('Office building', 'Office', F, null, '#7fa3b8'),
  skyscraper: spec('Skyscraper', 'Skyscraper', F, null, '#93a8cf'),
} satisfies Record<string, Spec>
export type Kind = keyof typeof KINDS
export const ORDER = Object.keys(KINDS) as Kind[]
export const GROUPS: Group[] = [C, R, P, V, F]

/**
 * The fixed establishments, on the survey sheet (5 m cells, the same sheet src/network.ts is drawn on).
 *  site  'block'  the establishment develops its whole road-enclosed block
 *        'corner' it wraps the street corner nearest to the anchor
 *        'front'  it takes w metres of street frontage at the anchor, d metres deep
 *  form  architectural footprint (planner/forms.py). No two of a kind share one.
 * Quantities are FINAL: the planner refuses to write a plan and the audit fails if any count differs.
 */
type Fixed = { kind: Kind; name: string; at: [number, number]; site: 'block' | 'corner' | 'front'; w?: number; d?: number; form?: string }
export const FIXED: Fixed[] = [
  // Centro – commercial and civic plots inside and around downtown
  { kind: 'cinema', name: 'Cine Mujeres', at: [115, 184], site: 'corner', w: 122, d: 86, form: 'fan' },
  { kind: 'bank', name: 'Banco del Caribe', at: [95, 153], site: 'corner', w: 72, d: 50, form: 'bow' },
  { kind: 'police', name: 'Policía – Comandancia Centro', at: [130, 203], site: 'front', w: 62, d: 60, form: 'U' },
  { kind: 'petrol', name: 'Gasolinera Centro', at: [145, 221], site: 'corner', w: 84, d: 46, form: 'rect' },
  { kind: 'gym', name: 'Iron Reef Gym', at: [135, 184], site: 'front', w: 50, d: 52, form: 'trapezoid' },
  { kind: 'motorcycle', name: 'Moto Centro', at: [130, 200], site: 'front', w: 36, d: 40, form: 'rect' },
  { kind: 'clothing', name: 'Coral Threads', at: [150, 215], site: 'block', form: 'env' },
  { kind: 'clothing', name: 'Brisa Boutique', at: [90, 179], site: 'front', w: 27, d: 32, form: 'step' },
  { kind: 'jewellery', name: 'Joyería del Faro', at: [77, 137], site: 'corner', w: 54, d: 34, form: 'env' },
  { kind: 'jewellery', name: 'Perla Negra', at: [78, 180], site: 'front', w: 27, d: 31, form: 'octagon' },
  { kind: 'barber', name: 'Barbería Hidalgo', at: [97, 197], site: 'front', w: 18, d: 26, form: 'rect' },
  { kind: 'convenience', name: 'Mini Súper Centro', at: [78, 122], site: 'front', w: 36, d: 38, form: 'square' },
  { kind: 'fire', name: 'Bomberos – Estación Norte', at: [38, 156], site: 'front', w: 62, d: 58, form: 'L' },
  { kind: 'park', name: 'Parque Caribe', at: [93, 118], site: 'block' },
  // Centro – beach front
  { kind: 'hotel', name: 'Hotel Playa Norte', at: [50, 122], site: 'front', w: 118, d: 78, form: 'crescent' },
  { kind: 'hotel', name: 'Hotel Arena Blanca', at: [37, 180], site: 'front', w: 118, d: 74, form: 'L' },
  { kind: 'cafe', name: 'Café Playa', at: [44, 139], site: 'front', w: 36, d: 44, form: 'circle' },
  { kind: 'boat', name: 'Náutica El Muelle', at: [159, 204], site: 'front', w: 56, d: 62, form: 'T' },
  // El Istmo
  { kind: 'convenience', name: 'Mini Súper Istmo', at: [184, 288], site: 'front', w: 36, d: 38, form: 'L' },
  { kind: 'petrol', name: 'Gasolinera del Istmo', at: [223, 366], site: 'block', form: 'trapezoid' },
  { kind: 'repair', name: 'Taller del Istmo', at: [256, 428], site: 'block', form: 'rect' },
  // Salina Chica
  { kind: 'dealership', name: 'Autos del Caribe', at: [303, 557], site: 'front', w: 96, d: 62, form: 'bow' },
  { kind: 'school', name: 'Escuela Salinas', at: [310, 595], site: 'block', form: 'comb' },
  { kind: 'park', name: 'Parque de la Salina', at: [372, 608], site: 'front', w: 150, d: 96 },
  { kind: 'motorcycle', name: 'Moto Salinas', at: [366, 656], site: 'front', w: 38, d: 40, form: 'trapezoid' },
  // Salina Grande
  { kind: 'convenience', name: 'Mini Súper Salinas', at: [364, 663], site: 'front', w: 36, d: 38, form: 'chamfer' },
  { kind: 'hospital', name: 'Hospital General de la Isla', at: [392, 706], site: 'block', form: 'H' },
  { kind: 'fastfood', name: 'Burger Shack', at: [432, 714], site: 'front', w: 52, d: 48, form: 'T' },
  { kind: 'petrol', name: 'Gasolinera Salina Grande', at: [438, 717], site: 'front', w: 62, d: 46, form: 'L' },
  { kind: 'repair', name: 'Taller Laguna', at: [446, 691], site: 'front', w: 50, d: 44, form: 'U' },
  { kind: 'gym', name: 'Laguna Fitness', at: [416, 744], site: 'front', w: 52, d: 52, form: 'Z' },
  { kind: 'barber', name: 'Barbería Salina', at: [474, 726], site: 'front', w: 18, d: 26, form: 'square' },
  { kind: 'hotel', name: 'Hotel Laguna Makax', at: [495, 765], site: 'block', form: 'Y' },
  // Sac Bajo marina and the arm
  { kind: 'hotel', name: 'Marina Sac Bajo Resort', at: [231, 622], site: 'front', w: 124, d: 86, form: 'wave' },
  { kind: 'boat', name: 'Sac Bajo Marine', at: [288, 656], site: 'front', w: 64, d: 66, form: 'hexagon' },
  { kind: 'cafe', name: 'Café Marina', at: [268, 603], site: 'front', w: 32, d: 38, form: 'crescent' },
  { kind: 'abandoned', name: 'Abandoned house – Sac Bajo arm', at: [152, 541], site: 'front', w: 36, d: 44, form: 'broken' },
  // La Gloria
  { kind: 'dealership', name: 'Bypass Motors', at: [493, 935], site: 'front', w: 92, d: 62, form: 'env' },
  { kind: 'petrol', name: 'Gasolinera Bypass', at: [514, 957], site: 'corner', w: 88, d: 48, form: 'chamfer' },
  { kind: 'police', name: 'Policía – Sector Sur', at: [521, 979], site: 'front', w: 64, d: 62, form: 'T' },
  { kind: 'bank', name: 'Banco del Sur', at: [525, 998], site: 'corner', w: 70, d: 48, form: 'round' },
  { kind: 'fastfood', name: 'Pollo Caribe', at: [516, 1001], site: 'front', w: 54, d: 50, form: 'hexagon' },
  { kind: 'repair', name: 'Servicio Automotriz Sur', at: [489, 1021], site: 'front', w: 50, d: 46, form: 'L' },
  { kind: 'boat', name: 'Astillero del Sur', at: [482, 1026], site: 'front', w: 60, d: 64, form: 'L' },
  { kind: 'convenience', name: 'Mini Súper La Gloria', at: [506, 1049], site: 'front', w: 36, d: 38, form: 'rect' },
  { kind: 'fire', name: 'Bomberos – Estación Sur', at: [524, 1064], site: 'front', w: 64, d: 58, form: 'env' },
  { kind: 'abandoned', name: 'Abandoned house – east shore', at: [557, 878], site: 'front', w: 36, d: 44, form: 'L' },
  // Garrafón
  { kind: 'school', name: 'Escuela La Gloria', at: [632, 1082], site: 'block', form: 'court' },
  { kind: 'dealership', name: 'Sur Auto Plaza', at: [634, 1134], site: 'front', w: 94, d: 62, form: 'L' },
  { kind: 'gym', name: 'South Shore Gym', at: [668, 1152], site: 'front', w: 52, d: 52, form: 'hexagon' },
  { kind: 'motorcycle', name: 'Moto Garrafón', at: [620, 1153], site: 'front', w: 38, d: 40, form: 'step' },
  { kind: 'clothing', name: 'Sur Outfitters', at: [650, 1174], site: 'front', w: 28, d: 32, form: 'round' },
  { kind: 'jewellery', name: 'Oro Caribe', at: [648, 1159], site: 'corner', w: 46, d: 32, form: 'semicircle' },
  { kind: 'barber', name: 'Barbería del Sur', at: [663, 1150], site: 'front', w: 18, d: 26, form: 'trapezoid' },
  { kind: 'petrol', name: 'Gasolinera Garrafón', at: [691, 1242], site: 'corner', w: 90, d: 48, form: 'semicircle' },
  { kind: 'hotel', name: 'Hotel Garrafón', at: [639, 1211], site: 'front', w: 124, d: 88, form: 'U' },
  // Punta Sur
  { kind: 'convenience', name: 'Mini Súper Punta Sur', at: [724, 1300], site: 'front', w: 36, d: 38, form: 'trapezoid' },
  { kind: 'park', name: 'Parque Punta Sur', at: [787, 1342], site: 'block' },
  { kind: 'abandoned', name: 'Abandoned house – Punta Sur', at: [776, 1332], site: 'front', w: 36, d: 44, form: 'rect' },
]

/** Land-use zones the planner develops differently (planner/plan.py). */
export const ZONES = {
  core: 'Downtown core', centro: 'Downtown edge', hub: 'Local commercial centre', tourist: 'Tourist waterfront', resid: 'Residential', villa: 'Low-density residential', rural: 'Rural / natural',
} as const
export type Zone = keyof typeof ZONES

/** Named districts on the survey sheet; a plot belongs to the nearest one. */
export const DISTRICTS: [string, number, number][] = [
  ['Centro', 91, 159], ['Playa Norte', 62, 100], ['El Istmo', 215, 335], ['Salina Chica', 340, 560], ['Salina Grande', 423, 720],
  ['Sac Bajo Marina', 254, 648], ['Aeropuerto', 430, 950], ['La Gloria', 573, 1006], ['Garrafón', 643, 1155], ['Punta Sur', 765, 1322],
]
