# City planner (bake step 2 of 3). Reads the road geometry exported by bake.ts and writes
#   src/city/plan.json   registry of every plot: name, type, district, zone, footprint shape, areas
#   src/city/site.json   the ground itself: surfaces, foundations, markings, crossings, trees (packed)
#   REPORT.md            the final report
#   /tmp/isla/plan.pkl   grading and cover input for terrain.py
#
# Method. The unit of planning is the road-enclosed block, not the single building:
#   1. land minus the real road corridor gives the blocks and the open coastal strips;
#   2. every block gets a land-use zone;
#   3. the street frontage of the block is shared out - fixed establishments first, corners next, infill last - and
#      each share grows into a plot by a Voronoi partition, so plots meet along the middle of the block and follow
#      its true shape: wedges, trapezoids and curved fronts included;
#   4. sites.py plans the ground of each plot completely and fits a footprint into it;
#   5. ground no plot claimed becomes courts, gardens and promenades in town and stays natural elsewhere.
import base64, hashlib, json, math, os, pickle, sys, time

import numpy as np
import shapely
from contourpy import contour_generator
from PIL import Image, ImageDraw
from scipy.ndimage import distance_transform_edt as edt, gaussian_filter as blur
from shapely import LineString, MultiPoint, Point, Polygon, STRtree, box
from shapely.affinity import affine_transform
from shapely.ops import linemerge, nearest_points, substring, unary_union

sys.path.insert(0, os.path.dirname(__file__))
import sites
from forms import EMPTY, biggest, disc, join, lines, minus, parts, seg, smooth_line, soften, solid, tidy

T = '/tmp/isla/'
t0 = time.time()
say = lambda *a: print(f'{time.time() - t0:6.1f}s', *a, flush=True)
net, cat, air = (json.load(open(T + f + '.json')) for f in ('net', 'catalog', 'airport'))
KINDS = cat['kinds']
sheet = lambda x, z: ((x + 2210) / 5, (z + 3580) / 5)
world = lambda u, v: (5 * u - 2210, 5 * v - 3580)

# ---- 1. Land and roads -------------------------------------------------------------------------------------------
W, H = 2400, 3886
CX, CZ = 4423.310306344174 / W, 7161.183208922503 / H
X0, Z0 = -2211.6581937431483, -3580.7613537629127
raw = open('data/coast.png', 'rb').read()
img = np.asarray(Image.open('data/coast.png'))
h = (img[:, :, 0].astype(np.float32) * 256 + img[:, :, 1] - 20000) / 100
del img
land = h > 0
sd = edt(land).astype(np.float32)
sd -= edt(~land).astype(np.float32)
sd *= 1.843


def raster(geoms, value=1, into=None):
    im = into or Image.new('L', (W, H))
    d = ImageDraw.Draw(im)
    c = lambda r: [((x - X0) / CX, (z - Z0) / CZ) for x, z in r.coords]
    # Largest first: whatever lies inside a hole of a bigger polygon is drawn after that hole is cut.
    for p in sorted((p for g in geoms for p in parts(g)), key=lambda p: -Polygon(p.exterior).area):
        d.polygon(c(p.exterior), value)
        for r in p.interiors:
            d.polygon(c(r), 0)
    return im


def tri(name, ymax=.6):
    a = np.fromfile(T + f'tri_{name}.f32', np.float32).reshape(-1, 3, 3)
    a = a[a[:, :, 1].max(1) < ymax][:, :, [0, 2]].astype(np.float64)
    e, f = a[:, 1] - a[:, 0], a[:, 2] - a[:, 0]
    return a[abs(e[:, 0] * f[:, 1] - e[:, 1] * f[:, 0]) > 4e-3]


def merge(t):
    """Union of triangles, one 180 m tile at a time to keep memory flat."""
    c = t.mean(1)
    k = (np.floor(c[:, 0] / 180) * 1000 + np.floor(c[:, 1] / 180)).astype(int)
    o = np.argsort(k)
    t, k = t[o], k[o]
    s = np.flatnonzero(np.r_[True, k[1:] != k[:-1]])
    out = []
    for a, b in zip(s, np.r_[s[1:], len(k)]):
        q = t[a:b]
        out.append(unary_union(shapely.buffer(shapely.polygons(np.concatenate([q, q[:, :1]], 1)), .03, cap_style='flat', join_style='mitre', mitre_limit=2)).simplify(.01))
    return unary_union(out)


def geometry():
    """Exact union of every ground-level road triangle. Slow, so it is cached on the network's own bytes."""
    key = hashlib.md5(raw + b''.join(open(T + f'tri_{n}.f32', 'rb').read() for n in ('road', 'slab'))).hexdigest()[:12]
    path = T + f'geo_{key}.pkl'
    if os.path.exists(path):
        return pickle.load(open(path, 'rb'))
    X, Z = X0 + (np.arange(W) + .5) * CX, Z0 + (np.arange(H) + .5) * CZ

    def region(f, lo):
        out = []
        for p, o in zip(*contour_generator(x=X, y=Z, z=f, fill_type='OuterOffset').filled(lo, 1e9)):
            r = [p[o[i]:o[i + 1]] for i in range(len(o) - 1)]
            q = Polygon(r[0], [k for k in r[1:] if len(k) > 3])
            out.append(q if q.is_valid else q.buffer(0))
        return unary_union(out)
    sm = blur(sd, 1.2)
    road = merge(tri('road'))
    slab = merge(tri('slab'))
    corr = unary_union([road, slab]).buffer(.4, join_style='mitre').buffer(-.8).buffer(.4).simplify(.05)
    g = dict(coast=region(sm, 0).simplify(.5), dry=region(sm, 8).simplify(.6), road=road, slab=slab, corr=unary_union([corr, road, slab]).buffer(.05).simplify(.04))
    pickle.dump(g, open(path, 'wb'))
    return g


G = geometry()
coast, dry, road, slab, corr = (G[k] for k in ('coast', 'dry', 'road', 'slab', 'corr'))
for g in (road, corr, coast):
    shapely.prepare(g)
beach = []
la0, lo0 = np.radians([21.233534812927246, -86.73171997070312])
for f in json.load(open('beaches.geojson', encoding='utf8'))['features']:
    if f['properties']['class'] == 'beach':
        lon, lat = np.radians(np.array(f['geometry']['coordinates'][0])[:, :2]).T
        p = Polygon(np.stack([6378137 * np.arctanh(np.cos(lat) * np.sin(lon - lo0)), 6378137 * (la0 - np.arctan2(np.tan(lat), np.cos(lon - lo0)))], 1))
        beach.append(p.buffer(0))
beach = unary_union(beach)
# Bridges, the raised bypass and its ramps keep an embankment strip nothing is planned on.
raised = unary_union([LineString([q[:2] for q in p['list']]).buffer(max(p['l'][1], p['r'][1]) + 6.5) for p in net['paths'] if p['type'] in (1, 2) or any(q[2] > .5 for q in p['list'])])
centre = [LineString([q[:2] for q in p['list']]) for p in net['paths']]
ctree, ctype = STRtree(centre), [p['type'] for p in net['paths']]
A = air['heading']
FIELD = (math.cos(A), -math.sin(A), math.sin(A), math.cos(A), air['origin']['x'], air['origin']['z'])
fld = lambda g: affine_transform(g, FIELD)
airfield = fld(unary_union([box(-150, -62, air['length'] + 60, 62), box(-126, 10, 8, 186), box(56, 30, 140, 80)]))
say(f'land {coast.area / 1e6:.2f} km2, road corridor {corr.area / 1e6:.2f} km2')

# Waterfront promenade of the two tourist quarters: a continuous band just behind the beach. Plots stop short of it.
quay = unary_union([soften(p.buffer(6).buffer(-6), 14) for p in parts(tidy((coast.buffer(-15) - beach.buffer(2)) & unary_union([box(*world(0, 88), *world(172, 243)), box(*world(212, 584), *world(304, 690))]), 9)) if p.area > 2e4])
promenade = quay - quay.buffer(-5.2)
promenade = promenade - box(*world(0, 239), *world(400, 260)) - box(*world(200, 683), *world(320, 700)) - box(*world(205, 580), *world(214, 700)) - box(*world(205, 636), *world(236, 650)) - box(*world(60, 84), *world(104, 90)) - corr.buffer(1.5) - raised
free = dry - corr - raised - airfield - beach.buffer(1) - promenade
blocks = sorted((p for p in free.geoms if p.area > 260), key=lambda p: (p.centroid.y, p.centroid.x))

# ---- 2. Zoning ---------------------------------------------------------------------------------------------------
ZONED = {
    'core': [(92, 141), (109, 143), (75, 154), (112, 172), (80, 171), (95, 176), (129, 175)],
    'centro': [(91, 101), (68, 106), (93, 118), (71, 129), (58, 133), (45, 157), (53, 169), (67, 189), (110, 200), (137, 198), (90, 201), (148, 201), (150, 215), (126, 213)],
    'hub': [(384, 655), (369, 670), (412, 677), (451, 693), (428, 701), (392, 706), (425, 740), (408, 744), (501, 936), (518, 946), (500, 977), (531, 977), (514, 983), (506, 1017), (516, 1030), (534, 1032), (614, 1123), (624, 1137), (668, 1138), (645, 1179)],
    'tourist': [(247, 611), (265, 614), (246, 628), (271, 646), (249, 656), (264, 661), (495, 765)],
    'resid': [(177, 251), (272, 477), (301, 480), (311, 559), (294, 560), (325, 576), (310, 595), (383, 619), (325, 630), (351, 673), (385, 744), (478, 738), (522, 804), (511, 820), (440, 837), (449, 877), (466, 889), (481, 939), (528, 1055), (554, 1076), (575, 1067), (583, 1097), (594, 1126), (632, 1082), (645, 1116), (623, 1166), (662, 1168), (639, 1064)],
    'villa': [(531, 842), (552, 886), (577, 932), (619, 978), (616, 1002), (630, 1028), (658, 1074), (673, 1119), (685, 1160), (680, 1194), (705, 1205), (653, 1210), (692, 1219), (684, 1245), (718, 1247)],
}
SEEDS = [(Point(world(*p)), z) for z, ps in ZONED.items() for p in ps]


WIDE = corr.buffer(.6)


def zone_of(b):
    """Zone of an enclosed block; None for coastal strips, which are zoned metre by metre along the road."""
    ring = b.exterior
    if b.area > 4e5 or ring.intersection(WIDE).length < .9 * ring.length:
        return None
    for p, z in SEEDS:
        if b.contains(p):
            return z
    best = min(SEEDS, key=lambda q: b.distance(q[0]))
    return best[1] if b.distance(best[0]) < 12 and b.area < 6000 else 'rural'


ZB = [zone_of(b) for b in blocks]


def strip_zone(x, z):
    u, v = sheet(x, z)
    if v < 88 or (u < 215 and 455 < v < 645):
        return 'rural'
    if v < 243:
        return 'tourist'
    if v < 452:
        return 'rural'
    if u < 305 and 585 < v < 688 and u < 300:
        return 'tourist'
    if u < .69 * v - 205 and v > 690 and u < 480:
        return 'rural'
    if v < 800:
        return 'resid'
    if 985 < v < 1055 and u < 530:
        return 'hub'
    if v < 1255:
        return 'villa'
    return 'rural'


def district(x, z):
    u, v = sheet(x, z)
    if math.hypot(u - 92, v - 162) < 62 and v > 118:
        return 'Centro'
    return min(cat['districts'], key=lambda p: math.hypot(u - p[1], v - p[2]))[0]


# ---- 3. Plots ----------------------------------------------------------------------------------------------------
class Lot:
    def __init__(s, kind, zone, poly, fronts, name=None, form=None, block=None, corner=False):
        s.kind, s.zone, s.poly, s.fronts, s.name, s.form, s.block, s.wrap, s.n, s.sea = kind, zone, poly, fronts, name, form, block, corner, 0, False

    def frame(s):
        """Street-aligned local frame: x along the main front, y into the plot."""
        c = np.array(s.fronts[0].coords)
        a, b = c[0], c[-1]
        if np.hypot(*(b - a)) < 4:
            a, b = c[0], c[len(c) // 2]
        u = (b - a) / np.hypot(*(b - a))
        m = (a + b) / 2
        q = s.poly.representative_point()
        k = s.poly.centroid
        if (k.x - m[0]) * -u[1] + (k.y - m[1]) * u[0] + .001 * ((q.x - m[0]) * -u[1] + (q.y - m[1]) * u[0]) < 0:
            u = -u
        s.o, s.a = m, math.atan2(u[1], u[0])
        c, d = u
        s.to = (c, -d, d, c, m[0], m[1])
        inv = (c, d, -d, c, -c * m[0] - d * m[1], d * m[0] - c * m[1])
        s.local = affine_transform(s.poly, inv)
        s.flocal = [affine_transform(f, inv) for f in s.fronts]


def road_type(p):
    return ctype[int(ctree.nearest(p))]


def choose(zone, coastal, rt, rng):
    """Infill use and frontage for the next plot along a street."""
    r, u = rng.random(), rng.uniform
    if zone == 'core':
        return ('skyscraper', u(46, 58)) if r < .74 else ('office', u(34, 42))
    if zone == 'centro':
        return ('office', u(34, 44)) if r < (.6 if rt == 0 else .32) else ('apartment', u(34, 46))
    if zone == 'hub':
        if rt in (0, 3):
            return ('office', u(34, 42)) if r < .22 else ('apartment', u(34, 44)) if r < .78 else ('house', u(16, 19))
        return ('apartment', u(33, 42)) if r < .42 else ('house', u(16, 19))
    if zone == 'tourist' and coastal and r > .9:
        return 'lane', u(8, 10)
    if zone == 'tourist':
        return ('apartment', u(38, 50)) if r < (.62 if rt != 4 else .4) else ('house', u(23, 29))
    if zone == 'resid':
        return ('apartment', u(33, 42)) if r < (.3 if rt == 0 else .13 if rt == 3 else .05) else ('house', u(16, 19.5))
    if zone == 'villa':
        return ('house', u(24, 31)) if r < .86 else ('wild', u(24, 46))
    return ('house', u(32, 40)) if r < .15 else ('wild', u(50, 90))


CORNER = {'core': 30, 'centro': 25, 'hub': 22, 'tourist': 23, 'resid': 15.5, 'villa': 21, 'rural': 24}
DEPTH = {'skyscraper': 64, 'office': 54, 'apartment': 47, 'house': 33, 'wild': 60, 'lane': 160}
LEAST = {'skyscraper': 620, 'office': 380, 'apartment': 360, 'house': 165}
WEIGHT = {0: 1.5, 3: 1.2, 4: 1., 1: .3, 2: .3}


def corners_of(ln, inside):
    """Street corners along a frontage line: (station, interior angle)."""
    L, n = ln.length, max(12, int(ln.length / 2))
    s = np.linspace(0, L, n, endpoint=False) if ln.is_closed else np.linspace(0, L, n)
    P = lambda t: shapely.get_coordinates(shapely.line_interpolate_point(ln, t % L if ln.is_closed else np.clip(t, 0, L)))
    a, b, c = P(s - 11), P(s), P(s + 11)
    d, e = b - a, c - b
    turn = np.arctan2(d[:, 0] * e[:, 1] - d[:, 1] * e[:, 0], (d * e).sum(1)) * inside
    out = []
    for i in np.argsort(-turn):
        if turn[i] < .62:
            break
        if not ln.is_closed and (s[i] < 9 or s[i] > L - 9):
            continue
        if all(min(abs(s[i] - t), L - abs(s[i] - t) if ln.is_closed else 1e9) > 20 for t, _ in out):
            out.append((float(s[i]), math.pi - float(min(2.4, turn[i]))))
    return sorted(out)


def cut(ln, a, b):
    L = ln.length
    if b <= L + 1e-6:
        return substring(ln, a, min(b, L))
    return LineString(list(substring(ln, a, L).coords) + list(substring(ln, 0, b - L).coords)[1:])


def allocate(ln, zone, wanted, rng, whole=False):
    """Share a frontage line out: [(a, b, kind, name, form, depth, corner)] in stations."""
    L, closed = ln.length, ln.is_closed
    m = ln.interpolate(L * .31)
    q = ln.interpolate(L * .31 + .5)
    nx, ny = -(q.y - m.y), q.x - m.x
    inside = 1 if BLOCK.contains(Point(m.x + nx * 2.4, m.y + ny * 2.4)) else -1
    cs = corners_of(ln, inside)
    res = []
    for f in wanted:
        c = ln.project(Point(world(*f['at'])))
        w = min(f['w'], L * (.9 if closed else 1))
        if f['site'] == 'corner' and cs:
            c = min(cs, key=lambda q: min(abs(q[0] - c), L - abs(q[0] - c)))[0]
        elif f['site'] == 'front':
            for t, _ in cs:
                for t in ((t - L, t, t + L) if closed else (t,)):
                    if abs(t - c) < w / 2 + 3:
                        side = 1 if c >= t else -1
                        nxt = min([abs(o - t) for o, _ in cs for o in ((o - L, o, o + L) if closed else (o,)) if (o - t) * side > 1] or [1e9])
                        if nxt > w + 8:
                            c = t + side * (w / 2 + 4)
        res.append([c - w / 2, c + w / 2, f])
    res.sort(key=lambda r: r[0])
    for i in range(1, len(res)):
        over = res[i - 1][1] - res[i][0]
        if over > 0:
            res[i][0] += over
            res[i][1] += over
    if not closed and res:
        res[0][0], res[0][1] = (max(0, res[0][0]), max(0, res[0][0]) + res[0][1] - res[0][0])
        if res[-1][1] > L:
            d = res[-1][1] - L
            res[-1][0] -= d
            res[-1][1] = L
    wide = lambda t, th: CORNER[zone if zone else strip_zone(*ln.interpolate(t % L).coords[0])] * min(1.75, 1 / max(.4, math.sin(min(th, math.pi / 2))))
    if closed:
        start = res[0][0] if res else (cs[0][0] - wide(*cs[0]) if cs else 0)
        span = [(start, start + L)]
    else:
        start, span = 0, [(0, L)]
    out, at = [], start
    gaps = []
    for a, b, f in res:
        if closed and a < start - 1e-6:
            a, b = a + L, b + L
        gaps.append((at, a))
        out.append((a, b, f['kind'], f['name'], f.get('form'), f.get('d', 50), f['site'] == 'corner'))
        at = b
    gaps.append((at, start + L))
    spots = sorted((t + k * L, th) for t, th in cs for k in ((-1, 0, 1, 2) if closed else (0,)))

    def run(a, b):
        z0 = zone or strip_zone(*ln.interpolate(((a + b) / 2) % L).coords[0])
        t, seq = a, []
        while t < b - 1:
            p = ln.interpolate(t % L)
            z = zone or strip_zone(p.x, p.y)
            k, w = choose(z, zone is None, road_type(p), rng)
            seq.append([k, w, z])
            t += w
        if not seq:
            return
        if len(seq) > 1 and t - b > seq[-1][1] * .5:
            t -= seq.pop()[1]
        k = (b - a) / (t - a)
        if k < .62:
            return
        t = a
        for kind, w, z in seq:
            out.append((t, t + w * k, kind, None, None, DEPTH[kind] * (1.3 if z in ('villa', 'rural', 'tourist') and kind == 'house' else 1.12 if z == 'tourist' else 1), False, z))
            t += w * k

    for a, b in gaps:
        if b - a < 9:
            continue
        inner = [(t, th) for t, th in spots if a + 5 < t < b - 5]
        groups = []
        for t, th in inner:
            w = wide(t, th)
            if groups and t - groups[-1][1] < w * 1.25:
                groups[-1][1] = t
                groups[-1][2] = max(w, groups[-1][2])
            else:
                groups.append([t, t, w])
        c = a
        for t1, t2, w in groups:
            z = zone or strip_zone(*ln.interpolate(t1 % L).coords[0])
            lo, hi = max(c, t1 - w), min(b, t2 + w)
            if lo - c < 13:
                lo = c
            if b - hi < 13:
                hi = b
            if lo > c:
                run(c, lo)
            kind = {'core': 'skyscraper', 'centro': 'office' if rng.random() < .5 else 'apartment', 'hub': 'apartment' if rng.random() < .7 else 'office', 'tourist': 'apartment', 'resid': 'house' if rng.random() < .72 else 'apartment', 'villa': 'house', 'rural': 'wild'}[z]
            out.append((lo, hi, kind, None, None, DEPTH[kind] * 1.1, True, z))
            c = hi
        if b - c > 9:
            run(c, b)
    return out


BLOCK, LANES = None, []
NEAR = corr.buffer(.35)
shapely.prepare(NEAR)


def subdivide(i, b, rng):
    """Turn one block into plots. Returns (lots, unclaimed ground, zone)."""
    global BLOCK
    BLOCK = b
    zone = ZB[i]
    want = [f for f in cat['fixed'] if f['at'] and OWNER[id(f)] == i]
    street = [g for g in lines(b.boundary & NEAR) if g.length > 0]
    fr = [ln for ln in lines(linemerge(street) if len(street) > 1 else street[0]) if ln.length > 12] if street else []
    if not fr:
        return [], b, zone or 'rural'
    solo = [f for f in want if f['site'] == 'block']
    if solo or (zone in ('core', 'centro', 'hub', 'tourist') and b.area < 2300 and not want):
        ln = max(fr, key=lambda q: q.length)
        nx = ln.interpolate(.31 * ln.length)
        q = ln.interpolate(.31 * ln.length + .5)
        cs = corners_of(ln, 1 if b.contains(Point(nx.x - (q.y - nx.y) * 2.4, nx.y + (q.x - nx.x) * 2.4)) else -1)
        f = solo[0] if solo else dict(kind='office' if zone in ('core', 'centro') else 'apartment', name=None, form=None)
        return [make(ln, 0, ln.length, cs, f['kind'], zone, b, f['name'], f.get('form'), i, True)], EMPTY, zone
    pts, lab, chunks = [], [], []
    for ln in fr:
        mine = [f for f in want if min(fr, key=lambda q: q.distance(Point(world(*f['at'])))) is ln]
        m = ln.interpolate(ln.length * .31)
        q = ln.interpolate(ln.length * .31 + .5)
        ins = 1 if b.contains(Point(m.x - (q.y - m.y) * 2.4, m.y + (q.x - m.x) * 2.4)) else -1
        cs = corners_of(ln, ins)
        for c in allocate(ln, zone, mine, rng):
            a, e = c[0], c[1]
            n = max(3, int(round((e - a) / 2)))
            s = (a + (np.arange(n) + .5) * (e - a) / n) % ln.length
            pts.append(shapely.get_coordinates(shapely.line_interpolate_point(ln, s)))
            lab += [len(chunks)] * n
            chunks.append((ln, cs, c))
    if not pts:
        return [], b, zone or 'rural'
    P = np.concatenate(pts)
    _, u = np.unique(np.round(P, 3), axis=0, return_index=True)
    u.sort()
    P, lab = P[u], np.array(lab)[u]
    V = shapely.get_parts(shapely.voronoi_polygons(MultiPoint(P), extend_to=b.buffer(60).envelope, ordered=True))
    order = np.argsort(lab, kind='stable')
    cells = [shapely.coverage_union_all(V[order[lab[order] == k]]) for k in range(len(chunks))]
    cells = shapely.coverage_simplify(np.array(cells, dtype=object), 1.5)
    lots = []
    taken = []
    for k, (ln, cs, c) in enumerate(chunks):
        a, e, kind, name, form, depth, corner = c[:7]
        z = zone or (c[7] if len(c) > 7 else strip_zone(*ln.interpolate(((a + e) / 2) % ln.length).coords[0]))
        if kind == 'wild':
            continue
        front = cut(ln, a % ln.length if a < 0 or a >= ln.length else a, (a % ln.length if a < 0 or a >= ln.length else a) + e - a)
        g = cells[k] & b & front.buffer(depth)
        g = biggest(tidy(g, 1.1))
        if kind == 'lane':
            LANES.append((g, front))
            taken.append(g)
            continue
        if name is None and g.area < LEAST[kind]:
            down = {'skyscraper': 'office', 'office': 'apartment', 'apartment': 'house'}
            while kind in down and g.area < LEAST[kind]:
                kind = down[kind]
            if g.area < LEAST[kind]:
                continue
        lots.append(make(ln, a, e, cs, kind, z, g, name, form, i, corner))
        taken.append(g)
    return lots, b - unary_union(taken), zone


def make(ln, a, e, cs, kind, zone, g, name, form, block, corner):
    L = ln.length
    k = [t for t in sorted({t + q * L for t, _ in cs for q in ((-1, 0, 1, 2) if ln.is_closed else (0,))}) if a + 4 < t < e - 4]
    f = []
    for p, q in zip([a] + k, k + [e]):
        x, y = p + (5.5 if p != a else 0), q - (5.5 if q != e else 0)
        if y - x > 7:
            x0 = x % L
            f.append(cut(ln, x0, x0 + y - x) if ln.is_closed else cut(ln, max(0, x), min(L, y)))
    if not f:
        f = [cut(ln, a % L, a % L + e - a)]
    f = [q for q in f if q.length > 5] or f
    f.sort(key=lambda q: -q.length * WEIGHT[road_type(q.interpolate(.5, normalized=True))])
    return Lot(kind, zone, g, f, name, form, block, corner)


DRAFT, ERRORS = bool(os.environ.get('PLAN_DRAFT')), {}


def attempt_(fn, *a):
    """PLAN_DRAFT=1 reports every problem of a run at once instead of stopping at the first."""
    if not DRAFT:
        return fn(*a)
    try:
        return fn(*a)
    except Exception as e:
        import traceback
        k = traceback.format_exc().strip().split('\n')
        k = ' | '.join(x.strip() for x in k[-7:])
        ERRORS[k] = ERRORS.get(k, 0) + 1
        return ([], EMPTY, 'rural') if fn is subdivide else False


OWNER = {}
for f in cat['fixed']:
    p = Point(world(*f['at']))
    OWNER[id(f)] = min(range(len(blocks)), key=lambda i: blocks[i].distance(p))
lots, rest = [], []
airpark = next(i for i, b in enumerate(blocks) if b.contains(Point(world(500, 977))))
for i, b in enumerate(blocks):
    if i == airpark:
        ln = max(lines(linemerge(lines(b.boundary & NEAR))), key=lambda q: q.length)
        far = fld(Point(-46, 200))
        cs = corners_of(ln, 1 if Polygon(ln.coords).exterior.is_ccw else -1)
        lots.append(make(ln, 0, ln.length, cs, 'airport_parking', 'hub', b, 'Airport car park', None, i, True))
        lots[-1].fronts.sort(key=lambda q: q.distance(far))
        continue
    ls, r, z = attempt_(subdivide, i, b, np.random.default_rng(40000 + int(b.centroid.x) + 7 * int(b.centroid.y)))
    lots += ls
    rest += [(p, z, i) for p in parts(r)]
say(f'{len(blocks)} development areas, {len(lots)} plots')

# ---- 4. Sites ----------------------------------------------------------------------------------------------------
plans = []
for n, lot in enumerate(sorted(lots, key=lambda q: (q.name is None, q.poly.centroid.y))):
    if lot.name and lot.kind in KINDS:
        lot.n = [f['name'] for f in cat['fixed'] if f['kind'] == lot.kind].index(lot.name)
    else:
        lot.n = n
    lot.sea = lot.zone == 'tourist' and ZB[lot.block] is None
    lot.frame()
    ok = False
    for attempt in range(3):
        s = sites.Site(lot, np.random.default_rng(77 + n * 13 + attempt))
        if attempt_(sites.PROGRAM[lot.kind], s) is not False:
            ok = True
            break
        if not lot.name and lot.kind in ('skyscraper', 'office', 'apartment'):
            lot.kind = {'skyscraper': 'office', 'office': 'apartment', 'apartment': 'house'}[lot.kind]
    if not ok:
        if lot.name:
            if not DRAFT:
                raise SystemExit(f'No layout for {lot.name} on {lot.poly.area:.0f} m2')
            say(f'!! no layout for {lot.name} ({lot.kind}) on {lot.poly.area:.0f} m2')
        rest.append((lot.poly, lot.zone, lot.block))
        continue
    if s.raised:
        for g in parts(tidy(minus(s.L, s.U), .05)):
            if g.area > .4:
                s.items.append((*s.base, 0, 0, g))
    lot.site = s
    plans.append(lot)
say(f'{len(plans)} site plans, {sum(len(q.site.items) for q in plans)} surfaces')
for k, n in ERRORS.items():
    say(f'!! x{n} {k}')
with open(T + 'draft.pkl', 'wb') as f:
    pickle.dump(dict(plans=[dict(to=q.to, kind=q.kind, name=q.name, zone=q.zone, items=q.site.items, plates=q.site.plates, marks=q.site.marks, trees=q.site.trees) for q in plans]), f)
