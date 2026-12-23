# Isla Mujeres — open-world city plan: ground, plots and building foundations

Interactive 3D island for a GTA-style open-world game. The land shape and dimensions are Isla Mujeres; the city on it is
fictional. This stage delivers the complete **ground of the city, with no buildings**:

- every road-enclosed block planned as a whole and developed edge to edge: paving, parking, paths, planting, pools, courts;
- exactly the required **60 fixed establishments** plus flexible houses, apartments, offices and skyscrapers, each with its
  own named foundation whose footprint follows its plot (30 shapes in use);
- a zoned city: downtown towers around the Centro roundabout, offices and apartments around them, waterfront quarters,
  local centres, suburbs, and rural land that stays natural;
- an airport (runway, taxiways, apron, terminal, hangars, control tower, car park);
- placeholder trees: cylinder trunk, flat disc crown.

Numbers and every placement are in **[REPORT.md](REPORT.md)**, generated from the plan. Screenshots are in `verification/`.

## Run

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # dist/index.html — one self-contained file, works from any static host or straight from disk
```

**Aerial / Street / Map** change the view. Point at any plot to see its foundation name, footprint and areas. The clipboard
button opens the city plan (every establishment, click to fly there); the layers button cycles name tags, plot-type colours
and a clean view. Cameras can be linked: `#aerial/x/z/yaw/pitch/distance`, `#street/x/z/yaw/pitch`.

## Working with the foundations

Each plot is a `THREE.Group` named after its establishment, holding two separate things:

```
Hotel_01                      userData: type, district, zone, footprint, name, plate m², lot m², parking …
├─ Hotel_01_Ground            finished surface of the whole plot
└─ Hotel_01_Foundation        base plate for the future building  (+ _Tower, _Canopy, _Garage, _Workshop … where present)
```

`scene.getObjectByName('Hotel_01_Foundation')` finds one. Names: `ClothingShop_01`, `PoliceStation_01`, `Skyscraper_001`,
`Apartment_001`, `Office_001`, `House_0001` … The same records are in `src/city/plan.json`.

## How it fits together

```
src/network.ts ──► road generator (src/road/*)        data/coast.png (surveyed ground)
        │                                                     │
   bake.ts ── exact road geometry, catalogue ──► planner/ ◄───┘
                                                    │  plan.py     blocks → zones → frontage → plots
                                                    │  sites.py    ground plan of each establishment type
                                                    │  forms.py    footprint library
                                                    ▼  publish.py  courts, promenade, airport, trees, checks, export
             src/city/plan.json · src/city/site.json · REPORT.md
                                                    │
                              terrain.py ──► src/assets/{bed,zones,beach}.png
                                                    ▼
   app: island.ts (natural ground) + city/foundations.ts (plots, foundations) + city/trees.ts
```

- **Blocks first.** The union of every built road triangle is cut out of the land. What remains are the real blocks and
  coastal strips. Their street frontage is shared out (fixed establishments, then corners, then infill) and each share
  grows into a plot by a Voronoi partition, so plots are wedges, trapezoids and curved fronts where the streets make them so.
- **A site is a partition.** Foundation, drives, parking, paths, planting and base paving never overlap; nothing is left raw.
- **Grading.** Streets and plots share one long-wave street grade. Surfaces are cut along the terrain lattice, so they lie
  exactly on it. The terrain is not drawn under finished plots.
- **One city material** (`src/render/city.ts`): 26 PBR surfaces in one shader and texture array.

## Regenerate (do not hand-edit generated files)

```bash
bash bake.sh              # network → plan → terrain (about 1.5 min; the first run also builds the road union cache)
bash check.sh             # independent audit of roads, plan and scene objects
npm run build && node verify.mjs   # headless load, console errors, screenshots
```

Needs Python 3 with `numpy scipy Pillow shapely>=2.1 contourpy`. `PLAN_DRAFT=1 bash bake.sh` reports every planning problem of
a run at once. `python3 planner/preview.py name u0 v0 u1 v1 scale` draws any part of the last plan as a flat map in `.work/`.

| Generated file | By | What it is |
| --- | --- | --- |
| `src/city/plan.json` | `planner/publish.py` | registry: name, type, district, zone, footprint, areas of every plot |
| `src/city/site.json` | `planner/publish.py` | packed geometry: surfaces, foundations, markings, crossings, trees |
| `REPORT.md` | `planner/publish.py` | final report |
| `src/assets/bed.png` | `terrain.py` | graded height lattice (R·256+G = cm + 20000) and ground hidden by the city (B) |
| `src/assets/zones.png`, `beach.png` | `terrain.py` | woodland floor / bare soil / airfield turf; beach sand / wave exposure |
| `src/assets/ground/*.jpg` | `tools/textures.py`, `tools/surfaces.py` | natural photographs; synthesised city surfaces |
| `data/coast.png` | `tools/coast.py` | surveyed elevation and depth, rebuilt from the `isla` repository's 16-bit heightmap |

`src/assets/shore.jpg` and `isle.png` carry the surveyed coastline and are never regenerated.

## Changing the plan

- **Fixed establishments**: `FIXED` in `src/city/catalog.ts`: type, name, anchor on the survey sheet, whole block / corner /
  frontage, size and footprint form. Quantities in `KINDS` are final.
- **Zoning**: `ZONED` and `strip_zone` in `planner/plan.py`; infill mix in `choose`.
- **What a plot of some type looks like**: its function in `planner/sites.py`. **New footprint**: `shape` in `planner/forms.py`.
- **Surface look**: `SURFACES` in `src/render/city.ts`. **Roads**: `src/network.ts`, then bake and audit.

## Credits

Ground photographs from Pexels (free licence): Engin Akyurt, Michael Fallarme, Tom Fisk, Tara Winstead, Pavel Danilyuk, Eva
Bronzini, Seamlesstextures. Elevation: INEGI CEM 4.0. Coastline and beaches: OpenStreetMap contributors (ODbL).
