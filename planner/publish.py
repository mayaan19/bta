# Second half of the planner: ground that belongs to no plot, the airport, vegetation, validation and export.
import base64
import re

from plan import *  # noqa: F401,F403 - runs the block, plot and site planning
from scipy.ndimage import zoom

import sites as S
from forms import LABEL, arc

rng = np.random.default_rng(5)
WORLD = []   # (name, polygons [(mat, tint, ang, kerb, geom)], marks, trees, lift cm, fine) in world coordinates
TREES = []   # x, z, class, raised
SLIPS = []


def common(name, items, trees=(), lift=20, fine=0, marks=()):
    items = [q for q in items if not q[4].is_empty]
    if items:
        WORLD.append(dict(name=name, items=items, marks=list(marks), lift=lift, fine=fine))
    TREES.extend((x, z, c, 1 if lift >= 20 else 0) for x, z, c in trees)


class Ground(S.Site):
    """The site toolkit applied to ground without a street front, in world coordinates."""

    def __init__(s, L, base):
        s.L, s.fronts, s.rng, s.base = L, [], rng, base
        s.side, s.items, s.plates, s.marks, s.cuts, s.trees, s.U, s.stalls = L.boundary, [], [], [], [], [], EMPTY, 0

    def close(s):
        for g in parts(tidy(minus(s.L, s.U), .05)):
            if g.area > .4:
                s.items.append((*s.base, 0, 0, g))
        return s


# ---- 5. Ground no plot claimed -------------------------------------------------------------------------------------
town = {'core', 'centro', 'hub', 'tourist'}
claimed = STRtree([q.poly for q in plans])
gardens = 0
for g, z, i in rest:
    enclosed = ZB[i]
    if enclosed is None:
        # Coastal strip: only close the slits between neighbouring plots, everything else is landscape.
        if g.area < 90 and len(claimed.query(g, 'dwithin', .5)) > 1:
            common('Verge', [('bed', 0, 0, 0, g)])
        continue
    if z in ('villa', 'rural') or (z == 'resid' and g.area > 5200):
        if g.area < 60:
            common('Verge', [('bed', 1, 0, 0, g)])
        continue
    if g.area < 70:
        common('Verge', [('bed', 0, 0, 0, g)])
        continue
    c = Ground(g, ('pavers', 1) if z in town else ('lawn', 0))
    inner = biggest(g.buffer(-3))
    if g.area > 420 and not inner.is_empty:
        q = shapely.maximum_inscribed_circle(inner, tolerance=.5)
        x, y, m = *q.coords[0], min(8, q.length * .6)
        c.put('stone', disc(x, y, m), 1)
        far = [p for p in (inner.exterior.interpolate(t, normalized=True) for t in np.linspace(0, 1, 6)[:-1])]
        for p in far[::2]:
            c.put('stone' if z in town else 'gravel', smooth_line([(p.x, p.y), ((p.x + x) / 2 + rng.normal(0, 3), (p.y + y) / 2 + rng.normal(0, 3)), (x, y)]).buffer(1.2), 1)
        if z in town:
            c.put('lawn', soften(tidy(g.buffer(-3.2), 1.5), 2), 1, kerb=1)
        c.put('bed', disc(x, y, m + 1.6), 1)
    elif z in town:
        c.put('lawn', soften(tidy(g.buffer(-1.8), 1), 1.5), 1, kerb=1)
    hard = unary_union([k[4] for k in c.items if k[0] in ('stone', 'gravel')] or [EMPTY]).buffer(1)
    c.scatter(g - hard, 6.2 if z in town else 5.4, 'yard' if z in town else 'shade', int(g.area / 60), 1.6)
    gardens += 1
    c.close()
    common(f'Court_{gardens:02d}', c.items, c.trees)
for g, f in LANES:
    # Beach accesses: a planted boardwalk between the plots, from the street to the promenade.
    c = Ground(g, ('bed', 0))
    axis = LineString([f.interpolate(.5, normalized=True), nearest_points(f.interpolate(.5, normalized=True), g.boundary)[1]])
    c.put('deck', g.buffer(-2.4), 0, 0)
    c.put('deck', f.interpolate(.5, normalized=True).buffer(4.6), 0, 0)
    ring = g.buffer(-1.1)
    for p in parts(ring):
        for t in np.arange(5, p.exterior.length, 8):
            q = p.exterior.interpolate(t)
            if f.distance(q) > 4:
                c.trees.append((q.x, q.y, 'palm'))
    c.close()
    common('BeachAccess', c.items, c.trees)
# Promenade, in 160 m lengths for culling.
n = 0
for u in np.arange(-2240, 2240, 160):
    for v in np.arange(-3600, 3600, 160):
        for g in parts(promenade & box(u, v, u + 160, v + 160)):
            if g.area > 12:
                n += 1
                marina = v > -1200
                edge = g & quay.buffer(-4.3)
                common(f'Promenade_{n:02d}', [('stone' if marina else 'deck', 1 if marina else 0, 0, 0, tidy(minus(g, edge), .1)), ('granite', 1, 0, 0, edge)])
walk = quay.buffer(-6.4)
for p in parts(walk):
    for r in [p.exterior]:
        for t in np.arange(0, r.length, 9.5):
            q = r.interpolate(t)
            if promenade.distance(q) < 3 and not claimed.query(q, 'dwithin', 1.4).size and corr.distance(q) > 3:
                TREES.append((q.x, q.y, 'palm', 0))
# Central reservations and roundabouts: planted instead of bare concrete.
medians = []
for p in parts(slab):
    if 14 < p.area < 1200 and road.contains(p.representative_point()):
        g = tidy(p.buffer(-.55), .35)
        if g.area > 6:
            medians.append(g)
            common('Median', [('bed', 1, 0, 0, q) for q in parts(g)], lift=29, fine=1)
mt = STRtree(medians)
for p, ln in zip(net['paths'], centre):
    if p['type'] == 0:
        for t in np.arange(9, ln.length - 6, 13):
            q = ln.interpolate(t)
            if len(mt.query(q.buffer(.4), 'covered_by')) or any(medians[k].contains(q.buffer(.35)) for k in mt.query(q)):
                TREES.append((q.x, q.y, 'palm', 1))
for j in net['js']:
    if j['circle'] >= 16:
        R, x, y = j['circle'] - 7.2 - .3, j['x'], j['z']
        ring = lambda a, b: disc(x, y, b, 24) - disc(x, y, a, 24) if a else disc(x, y, b, 24)
        k = R * .3
        common('Roundabout', [('bed', 1, 0, 0, ring(R - 2.2, R - .15)), ('granite', 1, 0, 0, ring(R - 3, R - 2.2)), ('stone', 1, 0, 0, ring(k, k + 2.2)), ('water', 0, 0, 0, ring(0, k - .8)), ('granite', 0, 0, 1, ring(k - .8, k))] +
               [('bed', 0, 0, 0, g & disc(x, y, R - 3.6, 24)) for g in [unary_union([disc(x + R * .62 * math.cos(a), y + R * .62 * math.sin(a), R * .15) for a in np.arange(6) * math.pi / 3])]],
               [(x + R * .62 * math.cos(a), y + R * .62 * math.sin(a), 'palm') for a in np.arange(6) * math.pi / 3] + [(x + (R - 1.2) * math.cos(a), y + (R - 1.2) * math.sin(a), 'small') for a in np.arange(12) * math.pi / 6], lift=40, fine=1)
say(f'common ground: {gardens} courts and gardens, {len(LANES)} beach accesses, {len(medians)} planted medians')

# ---- 6. Airport, in the runway frame: s along the runway from the 33 threshold, l towards the lagoon ---------------
L = air['length']
inv = (FIELD[0], FIELD[2], FIELD[1], FIELD[3], -(FIELD[0] * FIELD[4] + FIELD[2] * FIELD[5]), -(FIELD[1] * FIELD[4] + FIELD[3] * FIELD[5]))
local = lambda g: affine_transform(g, inv)
firm = local((coast.buffer(-7) - corr.buffer(.6)) & fld(box(-200, -90, L + 90, 210)))
P = []
AIRPLATES = []


def aput(mat, g, tint=0, ang=0, kerb=0):
    global AU
    g = minus(solid(g & firm), AU)
    for p in parts(tidy(g, .14)):
        if p.area > 1:
            P.append((mat, tint, ang, kerb, p))
    AU = join(AU, g)


def aplate(name, g, up=.45):
    global AU
    AIRPLATES.append((name, g, up))
    AU = join(AU, g)


AU = EMPTY
runway = box(0, -15, L, 15)
apron = Polygon([(-88, 33), (-82, 27), (-14, 27), (-8, 33), (-8, 122), (-14, 128), (-82, 128), (-88, 122)])
hall = box(-74, 147, -20, 166) | (disc(-47, 149, 17, 20) & box(-99, 0, 99, 149))
aplate('Terminal', soften(hall, .8))
aplate('Hangar_A', box(-113, 62, -91, 96))
aplate('Hangar_B', Polygon([(-117, 139), (-84, 139), (-84, 158), (-90, 165), (-111, 165), (-117, 158)]))
aplate('Hangar_C', box(82, 52, 114, 70))
aplate('ControlTower', Polygon(arc(-101, 118, 6.2, math.pi / 8, 2 * math.pi + math.pi / 8, 9)), .5)
aplate('FuelStore_A', disc(-95, 52, 4.2, 8))
aplate('FuelStore_B', disc(-95, 41, 4.2, 8))
taxi = unary_union([box(-8, 34, 600, 46), box(0, 14, 16, 35), box(292, 14, 308, 35), box(584, 14, 600, 35), box(L - 38, 14, L - 2, 26), box(-10, 34, 0, 46), box(74, 44, 122, 51)])
flow = (runway | taxi | apron).buffer(12).buffer(-12)
aput('runway', runway)
aput('apron', apron)
aput('taxi', flow)
aput('service', unary_union([box(-22, -18, L + 22, 18), box(-10, 31, 603, 49)]), 1)
aput('service', box(4, 52.5, 560, 57) & firm, 0)                      # airside service road
aput('stone', AIRPLATES[0][1].buffer(3.4, join_style='mitre'), 1)
aput('yard', unary_union([g.buffer(3.2, join_style='mitre') for n, g, _ in AIRPLATES[1:]]), 2)
kerbside = box(-80, 170, -14, 178.4)
aput('asphalt', kerbside | box(-71.5, 178, -64.5, 187) | box(-33.5, 178, -26.5, 187))
aput('stone', box(-80, 166, -14, 170), 0)
aput('bed', box(-63, 180, -35, 183.4) | box(-80, 180, -73, 183.4) | box(-25, 180, -14, 183.4), 1, 0, 1)
aput('service', box(-124, 100, -118.5, 183) | box(-124, 168, -82, 173), 1)
aput('yard', box(-124, 20, 4, 184), 0)
am = []
line = lambda a, b, c, d, w=.3, col=0: am.append((a, b, c, d, w, col))
for l in (-14.2, 14.2):
    line(0, l, L, l, .5)
for s in np.arange(80, L - 100, 50):
    line(s, 0, s + 30, 0, .5)
DIG = {'1': '010110010010111', '3': '111001111001111', '5': '111100111001111'}
for s0, d, text in ((0, 1, '33'), (L, -1, '15')):
    for k in range(4):
        for e in (-1, 1):
            line(s0 + d * 6, e * (2.6 + k * 3.2), s0 + d * 36, e * (2.6 + k * 3.2), 1.7)
    for e in (-1, 1):
        line(s0 + d * 150, e * 6, s0 + d * 195, e * 6, 4)
        for k in range(3):
            line(s0 + d * 80, e * (5 + k * 2.4), s0 + d * 102, e * (5 + k * 2.4), 1.6)
    for n, ch in enumerate(text):
        for row in range(5):
            for c in range(3):
                if DIG[ch][row * 3 + c] == '1':
                    q, far = d * (-5.25 + n * 6 + c * 1.5 + .75), s0 + d * (56 - row * 2.4)
                    line(far - d * 2.4, q, far, q, 1.5)
    for k in range(3):  # blast pad chevrons
        line(s0 - d * (4 + k * 6), 0, s0 - d * (12 + k * 6), 11, .7, 1)
        line(s0 - d * (4 + k * 6), 0, s0 - d * (12 + k * 6), -11, .7, 1)
line(-80, 40, 598, 40, .3, 1)
for s in (8, 300, 592):
    line(s, 15, s, 40, .3, 1)
    line(s - 8, 27, s + 8, 27, .4, 1)
    line(s - 8, 28, s + 8, 28, .2, 1)
for i, s in enumerate((-26, -47, -68)):
    line(s, 40, s, 112, .3, 1)
    line(s - 2.4, 112, s + 2.4, 112, .3, 1)
    for a, b in ((-9.4, 58), (9.4, 58)):
        line(s + a, b, s + a, 122, .2, 2)
line(-80, 124, -14, 124, .2, 0)
for s in np.arange(8, 552, 9):
    line(s, 54.75, s + 3, 54.75, .12)
line(98, 46, 98, 51, .3, 1)
for s in np.arange(-78, -18, 6.4):
    line(s, 170.2, s, 172.6, .12)
line(-78, 172.6, -16, 172.6, .12)
for q in range(6):  # crossing to the car park
    line(-50.4 + q * 1.2, 170.2, -50.4 + q * 1.2, 178.2, .6)
O = (430., 60.)
airbase = fld(Point(*O)).coords[0]
airto = (*FIELD[:4], *airbase)
shift = lambda g: affine_transform(g, (1, 0, 0, 1, -O[0], -O[1]))
airitems = [(m, t, a, k, shift(g)) for m, t, a, k, g in P]
airplates = [(n, shift(g), u) for n, g, u in AIRPLATES]
airmarks = [(a - O[0], b - O[1], c - O[0], d - O[1], w, k) for a, b, c, d, w, k in am]
aircuts = [((s, 184.), (0., -1.), 7.) for s in (-68, -30)]
for s in np.arange(-79, -14, 8):
    if abs(s + 68) > 6 and abs(s + 30) > 6:
        q = fld(Point(s, 181.7))
        TREES.append((q.x, q.y, 'palm', 0))
AIRGROUND = fld(AU)
say(f'airport: {len(airitems)} surfaces, {len(airplates)} foundations, {len(airmarks)} markings')

# ---- 7. Dirt tracks -------------------------------------------------------------------------------------------------
developed = unary_union([q.poly for q in plans if q.site.raised] + [g for w in WORLD if w['lift'] == 20 for *_, g in w['items']]).buffer(.05)
pads = [(q, affine_transform(q.site.plates[0][0], q.to)) for q in plans if not q.site.raised]
solidland = coast.buffer(-9) - corr.buffer(.3) - developed.buffer(3) - airfield - raised - unary_union([p.buffer(7) for _, p in pads])
tracks = []
WILD = unary_union([b for b, z in zip(blocks, ZB) if z == 'rural' and b.area < 4e5])
for p, ln in zip(net['paths'], centre):
    if p['type'] in (1, 2) or any(q[2] > .5 for q in p['list']):
        continue
    for t in np.arange(60, ln.length - 40, 105):
        a, b = ln.interpolate(t), ln.interpolate(t + 1)
        if strip_zone(a.x, a.y) != 'rural' and WILD.distance(a) > 20:
            continue
        for e in (-1, 1):
            nx, nz = -(b.y - a.y) * e, (b.x - a.x) * e
            off = (p['l'] if e < 0 else p['r'])[1]
            q = [(a.x + nx * off, a.y + nz * off)]
            w = rng.uniform(-.5, .5)
            for k in range(1, 9):
                th = w * math.sin(k * .8)
                q.append((q[-1][0] + 14 * (nx * math.cos(th) - nz * math.sin(th)), q[-1][1] + 14 * (nx * math.sin(th) + nz * math.cos(th))))
            path = smooth_line(q, n=5)
            body = path.buffer(1.7) - corr
            clear = body & solidland.buffer(.4)
            g = next((k for k in parts(clear) if k.distance(Point(q[0])) < 1.2), EMPTY)
            if g.is_empty or g.area < 150 or any(g.distance(o) < 45 for o in tracks):
                continue
            end = max(np.array(g.exterior.coords), key=lambda c: math.hypot(c[0] - q[0][0], c[1] - q[0][1]))
            head = soften(Point(*end).buffer(rng.uniform(4.5, 7)) & solidland, 2)
            g = soften(biggest(g | head).buffer(1.2).buffer(-1.2), 1)
            tracks.append(g)
            common('Track', [('dirt', int(rng.integers(3)), 0, 2, g)], lift=4, fine=1)
say(f'{len(tracks)} dirt tracks, developed ground {developed.area / 1e6:.2f} km2')

# ---- 8. Trees -------------------------------------------------------------------------------------------------------
SIZE = {  # height range, canopy radius range
    'street': (5.2, 6.8, 1.6, 2.2), 'shade': (6, 8.4, 2.5, 3.6), 'yard': (4.2, 6.4, 1.8, 2.8), 'small': (2.8, 4, 1, 1.5), 'palm': (7, 10.5, 1.6, 2.3), 'forest': (5.6, 10.5, 2.1, 3.7)}
# Slipways: every boat yard reaches the water.
for q in plans:
    if q.kind == 'boat':
        a, b = nearest_points(q.poly, coast.boundary)
        l = math.hypot(b.x - a.x, b.y - a.y)
        ux, uy = (b.x - a.x) / l, (b.y - a.y) / l
        ramp = seg((a.x - ux * 2, a.y - uy * 2), (b.x + ux * 5, b.y + uy * 5), 7) - corr - developed.buffer(.02)
        ramp = unary_union([g for g in parts(ramp) if g.area > 8])
        common('Slipway', [('yard', 1, 0, 0, g) for g in parts(ramp)], lift=5, fine=1)
        TREES = [t for t in TREES if ramp.distance(Point(t[0], t[1])) > 1.5]
        SLIPS.append(ramp.buffer(2))
for q in plans:
    a, b, c, d, ox, oz = q.to
    TREES += [(a * x + b * y + ox, c * x + d * y + oz, k, int(q.site.raised)) for x, y, k in q.site.trees]
hardgeo = [g for w in WORLD for m, _, _, _, g in w['items'] if m == 'water']
for q in plans:
    hardgeo += [affine_transform(g, q.to) for m, _, _, _, g in q.site.items if m in ('asphalt', 'service', 'water', 'court', 'track', 'pitch')] + [affine_transform(p[0], q.to).buffer(.5) for p in q.site.plates]
hard = STRtree(hardgeo)
pts = shapely.points([(t[0], t[1]) for t in TREES])
bad = set(hard.query(pts, 'dwithin', .15)[0].tolist()) | set(np.flatnonzero(shapely.contains(corr.buffer(.15), pts) & np.array([t[3] == 0 or t[2] not in ('palm', 'small') for t in TREES])).tolist())
town_trees = [t for i, t in enumerate(TREES) if i not in bad]
grid = {}


def room(x, z, gap):
    i, j = int(x // 8), int(z // 8)
    for a in (-1, 0, 1):
        for b in (-1, 0, 1):
            for p in grid.get((i + a, j + b), ()):
                if (p[0] - x) ** 2 + (p[1] - z) ** 2 < gap * gap:
                    return False
    grid.setdefault((i, j), []).append((x, z))
    return True


trees = [t for t in town_trees if room(t[0], t[1], 2.1)]
planted = len(trees)
# Woodland and open country. Density comes from terrain, land use and noise; nothing within reach of a road, a
# foundation, the beach or the runway's obstacle-free strip.
keep = raster([unary_union([corr.buffer(2.2), raised.buffer(5), developed.buffer(2.6), promenade.buffer(1.5), beach.buffer(2), fld(box(-160, -75, L + 120, 75)), fld(box(-130, 15, 12, 186)), fld(box(50, 30, 146, 84))] + [p.buffer(3.4) for _, p in pads] + [g.buffer(1.6) for g in tracks] + SLIPS + [affine_transform(g, q.to).buffer(1) for q in plans if not q.site.raised for *_, g in q.site.items])])
open_ = (np.asarray(keep) == 0) & (sd > 6)
noise = sum(a * zoom(np.random.default_rng(9 + i).standard_normal((j, round(j * W / H) + 1)), (H / j, W / (round(j * W / H) + 1)), order=3)[:H, :W] for i, (j, a) in enumerate(((36, .8), (90, .5), (220, .25))))
wood = np.clip((blur(noise.astype(np.float32), 2) + .1) * 1.5, 0, 1)
V = (np.arange(H) + .5) * CZ / 5
wood *= np.interp(V, [0, 60, 100, 240, 260, 440, 470, 690, 800, 950, 1100, 1240, 1300, 1440], [.35, .4, .3, .35, .75, .75, .5, .6, .8, 1, 1, 1, 1.15, 1.1])[:, None]
wood *= np.clip((sd - 5) / 22, .25, 1)
forest = np.zeros((H, W), np.float32)
cell = 5.4
gx, gz = np.meshgrid(np.arange(X0, X0 + W * CX, cell), np.arange(Z0, Z0 + H * CZ, cell))
gx = (gx + rng.uniform(-2.3, 2.3, gx.shape)).ravel()
gz = (gz + rng.uniform(-2.3, 2.3, gz.shape)).ravel()
i, j = np.clip(((gx - X0) / CX).astype(int), 0, W - 1), np.clip(((gz - Z0) / CZ).astype(int), 0, H - 1)
p = np.where(wood[j, i] > .34, .34 + .62 * wood[j, i], .045)
hit = open_[j, i] & (rng.random(len(gx)) < p)
order = rng.permutation(np.flatnonzero(hit))
for k in order:
    if room(gx[k], gz[k], 4.3):
        near = sd[j[k], i[k]] < 34 and rng.random() < .75
        trees.append((gx[k], gz[k], 'palm' if near else 'forest' if rng.random() < .86 else 'small', 0))
        forest[j[k], i[k]] = 1
# The mask is a 1.8 m raster; settle every landscape tree exactly.
wildpts = shapely.points([(t[0], t[1]) for t in trees])
solidground = developed.buffer(.6)
shapely.prepare(solidground)
gone = set(hard.query(wildpts, 'dwithin', .15)[0].tolist()) | set(np.flatnonzero(shapely.contains(solidground, wildpts) & (np.arange(len(trees)) >= planted)).tolist())
trees = [t for i, t in enumerate(trees) if i not in gone]
forest = np.clip(blur(forest, 2.6) * 17, 0, 1)
say(f'{len(trees)} trees: {planted} planted in town, {len(trees) - planted} in the landscape; {len(bad)} misplaced ones dropped')

# ---- 9. Registry, checks and export ---------------------------------------------------------------------------------
number = {}
for q in sorted(plans, key=lambda q: (q.name is None, q.poly.centroid.y)):
    if q.kind in KINDS:
        number[q.kind] = number.get(q.kind, 0) + 1
        n = q.n + 1 if q.name else number[q.kind]
        q.id = f"{KINDS[q.kind]['id']}_{n:0{4 if q.kind == 'house' else 3 if KINDS[q.kind]['qty'] is None else 2}d}"
    else:
        q.id = 'Airport_01_CarPark'
counts = {k: sum(q.kind == k for q in plans) for k in KINDS}
counts['airport'] = 1
problems = [f"{k}: {counts[k]} placed, {v['qty']} required" for k, v in KINDS.items() if v['qty'] is not None and counts[k] != v['qty']]
worldplates = [(q, r, affine_transform(g, q.to)) for q in plans for g, _, _, r in q.site.plates if r not in ('tower', 'pump island')]
wp = [g for *_, g in worldplates] + [fld(g) for _, g, _ in AIRPLATES]
off = shapely.intersects(corr, np.array(wp, dtype=object))
for k in np.flatnonzero(off):
    a = wp[k].intersection(corr).area
    if a > .05:
        problems.append(f"foundation on road corridor: {worldplates[k][0].id if k < len(worldplates) else 'airport'} {a:.2f} m2")
a, b = STRtree(wp).query(wp, 'intersects')
for i_, j_ in zip(a, b):
    if i_ < j_ and wp[i_].intersection(wp[j_]).area > .05:
        problems.append(f'foundations overlap: {i_} {j_}')
for q in plans:
    for g, *_ in q.site.plates:
        if not np.isfinite(shapely.get_coordinates(g)).all() or (g - q.local.buffer(.05)).area > .2:
            problems.append(f'foundation outside its plot: {q.id}')
if problems:
    print('PLAN PROBLEMS\n ' + '\n '.join(problems[:30]))
    if not DRAFT:
        raise SystemExit(1)

registry = []
for q in plans:
    w = affine_transform(q.site.plates[0][0], q.to) if q.site.plates else q.poly
    c = w.centroid
    lab = [p for p in q.site.plates if p[3] == 'tower'] or q.site.plates
    e = dict(id=q.id, kind=q.kind if q.kind in KINDS else 'airport', district=district(c.x, c.y), zone=q.zone, shape=lab[0][1] if lab else ('Landscape' if q.kind == 'park' else 'Car park'),
             x=round(c.x, 1), z=round(c.y, 1), lot=round(q.poly.area), plate=round(sum(p[0].area for p in q.site.plates if p[3] not in ('tower', 'pump island'))), stalls=q.site.stalls)
    if q.name:
        e['name'] = q.name
    extra = [p[3] for p in q.site.plates[1:] if p[3] not in ('tower', 'pump island')]
    if extra:
        e['annex'] = extra
    if q.site.plates and q.site.plates[-1][3] == 'tower':
        e['podium'] = q.site.plates[0][1]
    registry.append(e)
t = fld(AIRPLATES[0][1]).centroid
airentry = dict(id='Airport_01', kind='airport', district='Aeropuerto', zone='rural', shape='Curved concourse', x=round(t.x, 1), z=round(t.y, 1), lot=round(AIRGROUND.area), plate=round(sum(g.area for _, g, _ in AIRPLATES)), stalls=next(q.site.stalls for q in plans if q.kind not in KINDS), name=air['name'], annex=[n for n, _, _ in AIRPLATES[1:]])

MATS = ['concrete', 'stone', 'pavers', 'brick', 'asphalt', 'service', 'yard', 'gravel', 'lawn', 'bed', 'sand', 'dirt', 'water', 'court', 'track', 'rubber', 'deck', 'pitch', 'granite', 'apron', 'runway', 'taxi']
UNIT = .02
b64 = lambda v, t: base64.b64encode(np.asarray(v, t).tobytes()).decode()
frames, surf, rings, xy = [], [], [], []
psurf, prings, pxy = [], [], []
marks, cuts = [], []


def push(g, R, C):
    n = 0
    for r in [g.exterior, *g.interiors]:
        c = np.round(shapely.get_coordinates(r)[:-1] / UNIT).astype(int)
        keepc = np.any(c != np.roll(c, 1, 0), axis=1)
        c = c[keepc]
        if len(c) < 3:
            if n == 0:
                return 0
            continue
        R.append(len(c))
        C.append(c.ravel())
        n += 1
    return n


def emit(to, a, items, lift, fine, ref):
    k = len(frames)
    frames.append((to[4], to[5], a, lift, fine, ref))
    for m, t, ang, kerb, g in items:
        for p in parts(g):
            n = push(p, rings, xy)
            if n:
                surf.append((k, MATS.index(m), t, kerb, n, int(round(ang * 10))))
    return k


for i, q in enumerate(plans):
    s = q.site
    k = emit(q.to, q.a, s.items, 20 if s.raised else 4, 0 if s.raised else 1, i)
    for g, _, up, role in s.plates:
        for p in parts(g):
            n = push(p, prings, pxy)
            psurf.append((k, n, round(up * 100), {'': 0, 'podium': 0, 'tower': 1, 'canopy': 2, 'pump island': 3}.get(role, 4)))
    marks += [(k, *(round(v / UNIT) for v in m[:4]), round(m[4] * 100), m[5]) for m in s.marks]
    a, b, c, d, ox, oz = q.to
    for (x, y), (nx, ny), w in s.cuts:
        px, pz, ex, ez = a * x + b * y + ox, c * x + d * y + oz, -(a * nx + b * ny), -(c * nx + d * ny)
        kerb = road.distance(Point(px, pz))
        if kerb < 9:
            cuts.append((px, pz, ex, ez, w, kerb, 20 if s.raised else 4))
k = emit(airto, A, airitems, 6, 1, -2)
for n, g, up in airplates:
    psurf.append((k, push(g, prings, pxy), round(up * 100), 5))
marks += [(k, *(round(v / UNIT) for v in m[:4]), round(m[4] * 100), m[5]) for m in airmarks]
for (x, y), (nx, ny), w in aircuts:
    p, e = fld(Point(x, y)), fld(Point(x - nx, y - ny))
    cuts.append((p.x, p.y, e.x - p.x, e.y - p.y, w, road.distance(p), 6))
for w in WORLD:
    c = unary_union([g for *_, g in w['items']]).centroid
    emit((1, 0, 0, 1, c.x, c.y), 0, [(m, t, a, kb, affine_transform(g, (1, 0, 0, 1, -c.x, -c.y))) for m, t, a, kb, g in w['items']], w['lift'], w['fine'], -1)
allxy = np.concatenate(xy + pxy)
assert np.abs(allxy).max() < 32767, 'plot too large for 16-bit coordinates'
tr = np.array([(x, z) for x, z, *_ in trees])
sz = []
for x, z, c, up in trees:
    h0, h1, r0, r1 = SIZE[c]
    f = rng.random()
    sz.append((round((h0 + (h1 - h0) * (.7 * f + .3 * rng.random())) * 10), round((r0 + (r1 - r0) * (.6 * f + .4 * rng.random())) * 50), int(rng.integers(256)), up | (2 if c == 'palm' else 0)))
out = dict(mats=MATS, unit=UNIT, frames=b64(frames, '<f4'), surf=b64(surf, '<i2'), rings=b64(rings, '<u2'), xy=b64(np.concatenate(xy), '<i2'), plate=b64(psurf, '<i2'), prings=b64(prings, '<u2'), pxy=b64(np.concatenate(pxy), '<i2'),
           marks=b64(marks, '<i2'), cuts=b64(cuts, '<f4'), treeXZ=b64(np.stack([(tr[:, 0] - X0) / (W * CX) * 65535, (tr[:, 1] - Z0) / (H * CZ) * 65535], 1).round(), '<u2'), treeHR=b64(sz, '<u1'))
json.dump(out, open('src/city/site.json', 'w'), separators=(',', ':'))
stalls = sum(q.site.stalls for q in plans)
json.dump(dict(generated='planner/publish.py. Regenerate with `bash bake.sh`; do not hand-edit.', counts=counts, totals=dict(blocks=len(blocks), surfaces=len(surf), foundations=len(psurf) - sum(p[3] in (1, 3) for p in psurf), stalls=stalls, trees=len(trees), planted=planted, courts=gardens, tracks=len(tracks), developed=round(developed.area), medians=len(medians)), airport=airentry,
               plots=registry), open('src/city/plan.json', 'w'), ensure_ascii=False, separators=(',', ':'))
pickle.dump(dict(developed=developed, pads=[p for _, p in pads], airground=AIRGROUND, airzone=fld(unary_union([box(-26, -60, L + 28, 60), box(60, 40, 136, 78), box(-126, 18, 6, 186)])), airgrass=fld(box(-26, -56, L + 28, 60)), forest=forest, tracks=tracks, promenade=promenade, yards=[p.buffer(5) for _, p in pads]), open(T + 'plan.pkl', 'wb'))
D = dict(plans=[dict(to=q.to, kind=q.kind, name=q.name, zone=q.zone, items=q.site.items, plates=q.site.plates, marks=q.site.marks, trees=[]) for q in plans] + [dict(to=airto, kind='airport', name='', zone='', items=airitems, plates=[(g, '', u, '') for _, g, u in airplates], marks=airmarks, trees=[])],
         world=[(m, t_, g) for w in WORLD for m, t_, _, _, g in w['items']], trees=[(x, z, sz[i][1] / 50) for i, (x, z, *_) in enumerate(trees)])
pickle.dump(D, open(T + 'draft.pkl', 'wb'))
say(f"site.json {os.path.getsize('src/city/site.json') / 1e6:.2f} MB, plan.json {os.path.getsize('src/city/plan.json') / 1e6:.2f} MB, {len(marks)} markings, {len(cuts)} kerb crossings, {stalls} parking bays")

# ---- 10. Report, written from the plan so it cannot drift from the scene ---------------------------------------------
def table(head, rows):
    return '\n'.join(['| ' + ' | '.join(head) + ' |', '| ' + ' | '.join('---' for _ in head) + ' |'] + ['| ' + ' | '.join(f'{v:,}' if isinstance(v, int) else str(v) for v in r) + ' |' for r in rows])


where = lambda e: '{:.0f}, {:.0f}'.format(*sheet(e['x'], e['z']))
fixed = sorted([e for e in registry if e.get('name') and e['kind'] != 'airport'], key=lambda e: (list(KINDS).index(e['kind']), e['id'])) + [airentry]
flex = [k for k, v in KINDS.items() if v['qty'] is None]
names = [d[0] for d in cat['districts']]
hist = {}
for e in registry + [airentry]:
    if e['plate']:
        hist.setdefault(e['shape'], {}).setdefault(e['kind'], 0)
        hist[e['shape']][e['kind']] += 1
surface = {}
for q in plans:
    for m, *_, g in q.site.items:
        surface[m] = surface.get(m, 0) + g.area
for w in WORLD:
    for m, *_, g in w['items']:
        surface[m] = surface.get(m, 0) + g.area
for m, *_, g in airitems:
    surface[m] = surface.get(m, 0) + g.area
SURF = dict(concrete='Concrete', stone='Stone plaza paving', pavers='Paving stones', brick='Clay pavers', asphalt='Asphalt: car parks and drives', service='Service yards', yard='Industrial concrete', gravel='Crushed limestone', lawn='Lawn', bed='Planting beds', sand='Play sand', dirt='Dirt tracks and yards', water='Pools, ponds, fountains', court='Sports courts and ambulance bays', track='Running track', rubber='Playground and training surfaces', deck='Boardwalk and decking', pitch='Sports turf', granite='Dark stone trim', apron='Aircraft apron', runway='Runway', taxi='Taxiways')
tw = [e for e in registry if e['kind'] == 'skyscraper']
hub_ = world(91, 159)
reach = max(math.hypot(e['x'] - hub_[0], e['z'] - hub_[1]) for e in tw)
paved = sum(v for k, v in surface.items() if k not in ('lawn', 'bed', 'dirt', 'water', 'pitch', 'sand'))
soft_ = surface.get('lawn', 0) + surface.get('bed', 0)
plates_n = sum(p[3] not in (1, 3) for p in psurf)
open('REPORT.md', 'w').write(f"""# Isla Mujeres – city development plan: final report

Generated by `planner/publish.py` from the plan the app loads. Do not edit; run `bash bake.sh` to regenerate.
Positions are on the project survey sheet (5 m cells, the sheet `src/network.ts` is drawn on).

## Totals

{table(['Item', 'Count'], [
    ('Fixed establishments placed', f"{len(fixed)} of {sum(v['qty'] or 0 for v in KINDS.values())} required"),
    *[(KINDS[k]['label'] + ' foundations (flexible)', counts[k]) for k in flex],
    ('Separately named foundation plates, including annexes', plates_n),
    ('Road-enclosed blocks and coastal strips planned', len(blocks)),
    ('Developed ground', f'{developed.area / 1e6:.2f} km²'),
    ('Marked parking bays', stalls), ('Kerb crossings (plot entrances)', len(cuts)),
    ('Placeholder trees', f'{len(trees):,} ({planted:,} planted in town, {len(trees) - planted:,} in the landscape)'),
    ('Buildings', '0 – none, by design'),
])}

## Fixed quantities

{table(['Group', 'Establishment', 'Required', 'Placed'], [(v['group'], v['label'], v['qty'], counts[k]) for k, v in KINDS.items() if v['qty'] is not None])}

## Every fixed establishment

{table(['Object', 'Name', 'District', 'Sheet (u, v)', 'Footprint', 'Foundation m²', 'Plot m²', 'Parking', 'Separate plates'], [(e['id'], e['name'], e['district'], where(e), e['shape'], e['plate'] or '–', e['lot'], e['stalls'] or '–', ', '.join(e.get('annex', [])) or '–') for e in fixed])}

## Flexible foundations by district

{table(['District', *[KINDS[k]['label'] + 's' for k in flex], 'Fixed establishments'], [(d, *[sum(e['kind'] == k and e['district'] == d for e in registry) for k in flex], sum(e['district'] == d for e in fixed)) for d in names])}

All {len(tw)} skyscraper foundations stand within {reach:.0f} m of the Centro roundabout. Offices step down from there to the ring
road; the rest of the island has none taller than an apartment building or a small office.

## Footprint shapes

{table(['Shape', 'Foundations', 'Used by'], [(k, sum(v.values()), ', '.join(KINDS[q]['label'].lower() for q in sorted(v, key=lambda q: -v[q])[:5])) for k, v in sorted(hist.items(), key=lambda q: -sum(q[1].values()))])}

## Finished ground surfaces

{table(['Surface', 'm²'], [(SURF[k], round(v)) for k, v in sorted(surface.items(), key=lambda q: -q[1])])}

Hard surfaces and foundations cover {(paved + sum(e['plate'] for e in registry)) / (paved + soft_ + sum(e['plate'] for e in registry)):.0%} of the developed ground; the rest is planned lawn and planting.

## Airport

Runway 15/33 (960 × 30 m, blast pads), parallel taxiway with three links and filleted turns, turn pad, main apron with
three stands, GA apron, airside service road; foundations for the terminal (curved concourse), three hangars, the control
tower and two fuel stores; kerbside drop-off, and a {airentry['stalls']}-bay car park across Airport Road.

## Roads and access

The street network is unchanged: same alignments, junctions and widths. Added around it: {len(cuts):,} kerb crossings, planted
central reservations ({len(medians)}) and roundabouts, a waterfront promenade at Centro and the Sac Bajo marina, {len(LANES)} beach
accesses, {len(SLIPS)} slipways for the boat yards, {len(tracks)} dirt tracks in the rural zones and the airside service road.

## Checks

`bash check.sh` re-reads the published files independently of the planner: road-network rules, exact quantities, unique
names, no overlapping foundations, none on a road or footway, no two footprints alike within a fixed type, no tree on a
foundation, carriageway, court, pool or car park, level differences under every plate, runway gradient.
`npm run build && node verify.mjs` loads the build headlessly, fails on any console error and saves the views in `verification/`.
""")
say('wrote REPORT.md')
