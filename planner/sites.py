# Site plans: what happens on the ground of each plot. One function per establishment type.
#
# A site is a planar partition of its plot. Foundations are placed first, then drives, parking, paths, terraces,
# pools and planting are added in order of priority; each new piece only takes ground nothing else has claimed, and
# whatever is left becomes the plot's base paving. So nothing overlaps, nothing z-fights, and there is never an
# unfinished patch of ground inside a developed plot.
import math

import numpy as np
import shapely
from shapely import LineString, Point, Polygon, box
from shapely.affinity import rotate, scale
from shapely.ops import unary_union

from forms import EMPTY, arc, biggest, common, disc, footprint, inscribed, join, minus, parts, seg, smooth_line, soften, solid, tidy

STALL, DEEP, AISLE = 2.6, 5.0, 6.1


def pick(rng, items, p=None):
    return items[int(rng.choice(len(items), p=None if p is None else np.array(p) / sum(p)))]


class Site:
    def __init__(s, lot, rng):
        s.lot, s.rng, s.zone, s.form = lot, rng, lot.zone, lot.form
        s.L, s.fronts = lot.local, lot.flocal
        s.fl = s.fronts[0].length
        s.depth = s.L.bounds[3]
        s.corner = len(s.fronts) > 1
        s.side = s.L.boundary - unary_union([f.buffer(.7) for f in s.fronts])
        s.base, s.raised = ('pavers', 0), True
        s.items, s.plates, s.marks, s.cuts, s.trees = [], [], [], [], []
        s.U, s.stalls = EMPTY, 0

    # ---- claiming ground
    def put(s, mat, g, tint=0, ang=0, kerb=0, least=1.2):
        g = minus(common(solid(g), s.L), s.U)
        g = solid(unary_union([p for p in parts(tidy(g, .14)) if p.area > least]))
        if g.is_empty:
            return EMPTY
        for p in parts(g):
            s.items.append((mat, tint, ang, kerb, p))
        s.U = join(s.U, g)
        return g

    def plate(s, P, label, up=.3, role=''):
        s.plates.append((P, label, up, role))
        s.U = join(s.U, P)

    def line(s, *pts, w=.12, color=0):
        for a, b in zip(pts, pts[1:]):
            s.marks.append((a[0], a[1], b[0], b[1], w, color))

    def outline(s, g, w=.12, color=0):
        for p in parts(g):
            s.line(*p.exterior.coords, w=w, color=color)

    # ---- streets
    def at(s, k, t):
        """Point, tangent and inward normal at fraction t of street front k."""
        f = s.fronts[min(k, len(s.fronts) - 1)]
        d = min(max(t, 0), 1) * f.length
        p, a, b = f.interpolate(d), f.interpolate(max(0, d - 1.5)), f.interpolate(min(f.length, d + 1.5))
        l = math.hypot(b.x - a.x, b.y - a.y) or 1
        tx, ty = (b.x - a.x) / l, (b.y - a.y) / l
        nx, ny = -ty, tx
        if not s.L.contains(Point(p.x + nx * 1.3, p.y + ny * 1.3)):
            nx, ny = -nx, -ny
        return (p.x, p.y), (tx, ty), (nx, ny)

    def access(s, k, t, w, length, mat='asphalt', tint=0):
        """Vehicle entrance: a lane into the plot plus a kerb crossing over the footway."""
        p, _, n = s.at(k, t)
        s.cuts.append((p, n, w))
        return s.put(mat, seg((p[0] - n[0] * 2, p[1] - n[1] * 2), (p[0] + n[0] * length, p[1] + n[1] * length), w), tint)

    def env(s, fs, ss, vmax=1e4, vmin=-1e4):
        """Where a building may stand: setback fs from every street, ss from the neighbours, clear of claimed ground."""
        g = s.L & box(-1e4, vmin, 1e4, vmax)
        g = g - unary_union([f.buffer(fs) for f in s.fronts]) - s.side.buffer(ss)
        if not s.U.is_empty:
            g = g - s.U.buffer(.7, join_style='mitre')
        return biggest(tidy(g, 1.4))

    def building(s, form, E, wmax, dmax, flip=1, least=36, up=.3, role=''):
        P, label = footprint(form, E, s.rng, wmax, dmax, flip, least, (s.L, s.fronts, E, 6 + dmax * .72))
        if P is None:
            return None
        s.plate(P, label, up, role)
        return P

    def near_cut(s, x, y, r):
        return any(math.hypot(x - c[0][0], y - c[0][1]) < c[2] / 2 + r for c in s.cuts)

    # ---- planting
    def street_trees(s, step, off=1.8, cls='street', pit=True):
        for k, f in enumerate(s.fronts):
            n = int((f.length - 5) // step)
            for i in range(n + 1):
                (x, y), (tx, ty), (nx, ny) = s.at(k, ((f.length - n * step) / 2 + i * step) / f.length)
                x, y = x + nx * off, y + ny * off
                if s.near_cut(x - nx * off, y - ny * off, 2.4) or s.U.intersects(disc(x, y, .95, 4)):
                    continue
                if pit:
                    q = .8
                    s.put('bed', Polygon([(x + a * q * tx + b * q * nx, y + a * q * ty + b * q * ny) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))]), kerb=1)
                s.trees.append((x, y, cls))

    def edge_bed(s, w=1.3, step=0, cls='small', tint=0, kerb=1):
        """Planted strip along the boundaries with the neighbours."""
        s.put('bed', tidy(s.side.buffer(w) & s.L, .3), tint, kerb=kerb)
        if step:
            inner = s.L.buffer(-w * .55)
            for ln in getattr(s.side & s.L.boundary, 'geoms', [s.side]):
                if ln.length < 3:
                    continue
                for i in range(int(ln.length // step)):
                    p = ln.interpolate((i + .5) * step)
                    q = shapely.shortest_line(p, inner).coords[-1]
                    s.trees.append((q[0], q[1], cls))

    def front_bed(s, w=1.0, off=0., kerb=1):
        s.put('bed', unary_union([f.buffer(off + w) - f.buffer(off) if off else f.buffer(w) for f in s.fronts]), kerb=kerb)

    def scatter(s, region, gap, cls, most=99, clear=.9):
        """Natural tree group: random, but never closer than gap."""
        g = biggest(region.buffer(-clear)) if region.geom_type == 'Polygon' else region.buffer(-clear)
        if g.is_empty:
            return
        x0, y0, x1, y1 = g.bounds
        n = int(min(900, 14 * (x1 - x0) * (y1 - y0) / gap ** 2)) + 8
        P = s.rng.random((n, 2)) * (x1 - x0, y1 - y0) + (x0, y0)
        P = P[shapely.contains_xy(g, P)]
        kept = [(t[0], t[1]) for t in s.trees]
        k = 0
        for x, y in P:
            if k >= most:
                break
            if all((x - a) ** 2 + (y - b) ** 2 > gap * gap for a, b in kept):
                kept.append((x, y))
                s.trees.append((x, y, cls))
                k += 1

    def islands(s, n, least=3.6, cls='palm', most=9, mat='lawn'):
        """Break up large paved areas with round planted islands wherever there is still room."""
        for _ in range(n):
            g = biggest(tidy(minus(s.L.buffer(-1.6), s.U.buffer(1.7) if not s.U.is_empty else s.U), least * .6))
            if g.is_empty or g.area < 30:
                return
            q = shapely.maximum_inscribed_circle(g, tolerance=.4)
            m = min(most, q.length * .92)
            if m < least:
                return
            x, y = q.coords[0]
            c = disc(x, y, m, 8)
            s.put('bed', c - disc(x, y, m - 1.1, 8), 1, kerb=0)
            s.put(mat, disc(x, y, m - 1.1, 8), 1, kerb=1)
            for a in np.arange(3 if m > 5 else 1) * 2.1 + s.rng.uniform(0, 6):
                s.trees.append((x + (m * .5 if m > 5 else 0) * math.cos(a), y + (m * .5 if m > 5 else 0) * math.sin(a), cls))

    # ---- vehicles
    def parking(s, region, mat='asphalt', tint=0, islands=True, cls='shade', most=1e9):
        """Pave a region and mark out as many reachable stalls as really fit, with planted islands."""
        got = 0
        for A in parts(tidy((region & s.L) - s.U, 2.3)):
            if A.area < 85:
                continue
            c = A.centroid
            v = np.array(A.minimum_rotated_rectangle.exterior.coords)
            a1 = math.degrees(math.atan2(v[1][1] - v[0][1], v[1][0] - v[0][0])) % 90
            best = (0, 0, None, None, None)
            for ang in {0., 90., round(a1, 1), round(a1 + 90, 1)}:
                R = rotate(A, -ang, origin=c)
                inner, wide = R.buffer(-.15), R.buffer(.3)
                shapely.prepare(inner)
                shapely.prepare(wide)
                x0, y0, x1, y1 = R.bounds
                pitch = 2 * DEEP + AISLE
                for off in np.arange(0, pitch, 1.3):
                    base = np.arange(y0 + off - pitch, y1, pitch)
                    rows = np.concatenate([base, base + DEEP + AISLE])
                    face = np.concatenate([np.ones(len(base)), -np.ones(len(base))])
                    for xo in (.2, 1.5):
                        xs = np.arange(x0 + xo, x1 - STALL, STALL)
                        if not len(xs):
                            continue
                        X, Y = np.meshgrid(xs, rows)
                        S = np.where(face > 0, rows + DEEP, rows - AISLE + .5)[:, None] + 0 * X
                        ok = shapely.contains(inner, shapely.box(X, Y, X + STALL, Y + DEEP)) & shapely.contains(wide, shapely.box(X, S, X + STALL, S + AISLE - .5))
                        if ok.sum() > best[0]:
                            best = (int(ok.sum()), ang, xs, list(zip(rows, face)), ok)
            n, ang, xs, rows, ok = best
            ca, sa = math.cos(math.radians(ang)), math.sin(math.radians(ang))
            W = lambda x, y: (c.x + (x - c.x) * ca - (y - c.y) * sa, c.y + (x - c.x) * sa + (y - c.y) * ca)
            if n >= 2:
                for r, (y, face) in enumerate(rows):
                    i = 0
                    while i < len(xs):
                        if not ok[r, i]:
                            i += 1
                            continue
                        j = i
                        while j + 1 < len(xs) and ok[r, j + 1]:
                            j += 1
                        run = j - i + 1
                        isl = set()
                        if islands and run >= 6:
                            m = max(1, round(run / 9))
                            isl = {i + round(q * (run - 1) / m) for q in range(m + 1)}
                        for q in range(i, j + 1):
                            x = xs[q]
                            if q in isl:
                                g = box(x + .3, y + .2, x + STALL - .3, y + DEEP - .2).buffer(-.6).buffer(.6, quad_segs=3)
                                s.put('bed', Polygon([W(*p) for p in g.exterior.coords]), kerb=1)
                                s.trees.append((*W(x + STALL / 2, y + DEEP / 2), cls))
                            else:
                                got += 1
                            back, front = (y + .1, y + DEEP - .1) if face > 0 else (y + DEEP - .1, y + .1)
                            if q == i or (q - 1) not in isl or q not in isl:
                                s.line(W(x, back), W(x, front))
                            if q == j:
                                s.line(W(x + STALL, back), W(x + STALL, front))
                        i = j + 1
            s.put(mat, A, tint)
        s.stalls += got
        return got

    def arrow(s, k, t, off, out=False):
        """Painted lane arrow at an entrance."""
        (x, y), (tx, ty), (nx, ny) = s.at(k, t)
        d = -1 if out else 1
        p = lambda u, v: (x + nx * (off + d * v) + tx * u, y + ny * (off + d * v) + ty * u)
        s.line(p(0, -1.2), p(0, .5), w=.16)
        s.line(p(-.42, .25), p(0, 1.25), p(.42, .25), w=.16)

    # ---- outdoor facilities
    def pool(s, cx, cy, w, d, style, ang=0):
        if style == 'round':
            g = disc(cx, cy, d / 2)
        elif style == 'kidney':
            g = unary_union([disc(cx - w * .24, cy, d * .46), disc(cx + w * .22, cy + d * .1, d * .38), disc(cx, cy - d * .06, d * .34)]).buffer(2.2).buffer(-2.2)
        elif style == 'lagoon':
            g = unary_union([scale(disc(cx - w * .27, cy, 1), w * .23, d * .42), scale(disc(cx + w * .05, cy + d * .12, 1), w * .2, d * .34), scale(disc(cx + w * .32, cy - d * .05, 1), w * .18, d * .4), box(cx - w * .3, cy - d * .12, cx + w * .3, cy + d * .16)]).buffer(3).buffer(-3)
            g = g - disc(cx + w * .05, cy + d * .06, d * .1)
        else:
            g = box(cx - w / 2, cy - d / 2, cx + w / 2, cy + d / 2)
        g = rotate(g, ang, origin=(cx, cy))
        if not (s.L - s.U).buffer(.3).contains(g):
            return EMPTY
        rim = g.buffer(.55) - g
        s.put('water', g)
        s.put('stone', rim, 1)
        return g

    def court(s, cx, cy, w, d, tint=0, ang=0, kind='basket'):
        g = rotate(box(cx - w / 2, cy - d / 2, cx + w / 2, cy + d / 2), ang, origin=(cx, cy))
        if not (s.L - s.U).buffer(.3).contains(g):
            return False
        s.put('court', g, tint, ang)
        T = lambda x, y: tuple(rotate(Point(cx + x, cy + y), ang, origin=(cx, cy)).coords[0])
        a, b = w / 2 - .7, d / 2 - .7
        s.line(T(-a, -b), T(a, -b), T(a, b), T(-a, b), T(-a, -b), w=.09)
        L = w >= d
        s.line(*(T(0, -b), T(0, b)) if L else (T(-a, 0), T(a, 0)), w=.09)
        if kind == 'basket':
            s.line(*[T(*p) for p in arc(0, 0, 1.8, 0, 2 * math.pi, 15)], w=.09)
            for e in (-1, 1):
                q = arc(0, 0, min(a, b) * .82, -math.pi / 2, math.pi / 2, 11)
                s.line(*[T(e * (a - 1.2 - x), y) if L else T(y, e * (b - 1.2 - x)) for x, y in q], w=.09)
                s.line(*[T(e * (a - x), y) if L else T(y, e * (b - x)) for x, y in ((0, -2.4), (5.6, -2.4), (5.6, 2.4), (0, 2.4))], w=.09)
        return True

    def pitch(s, R, ang=0):
        """Grass sports field with full markings on rectangle R."""
        x0, y0, x1, y1 = R
        s.put('pitch', box(*R), 0, 0 if x1 - x0 > y1 - y0 else 90)
        a, b, c, d = x0 + 1.5, y0 + 1.5, x1 - 1.5, y1 - 1.5
        L = c - a > d - b
        s.line((a, b), (c, b), (c, d), (a, d), (a, b), w=.14)
        mx, my = (a + c) / 2, (b + d) / 2
        s.line(*((mx, b), (mx, d)) if L else ((a, my), (c, my)), w=.14)
        s.line(*arc(mx, my, min(c - a, d - b) * .15, 0, 2 * math.pi, 25), w=.14)
        for e in (-1, 1):
            q, h = min(c - a, d - b) * .28, max(c - a, d - b) * .14
            if L:
                X = a if e < 0 else c
                s.line((X, my - q), (X - e * h, my - q), (X - e * h, my + q), (X, my + q), w=.14)
            else:
                Y = b if e < 0 else d
                s.line((mx - q, Y), (mx - q, Y - e * h), (mx + q, Y - e * h), (mx + q, Y), w=.14)


# ---------------------------------------------------------------------------------------------------- homes
def house(s):
    rng, r = s.rng, s.rng.uniform
    rural, big = s.zone == 'rural', s.zone in ('villa', 'tourist', 'rural')
    side = pick(rng, [-1, 1])
    dw, fs = r(3.1, 3.6), r(4.4, 6.2) + 3 * rural
    t = .5 + side * max(0, .5 - (dw / 2 + 1.2) / s.fl)
    style = 'wild' if rural else pick(rng, ['lawn', 'paved', 'dry'], [.38, .36, .26])
    if rural:
        s.raised, s.base = False, None
        s.access(0, t, dw, fs + r(7, 12), 'dirt', int(rng.integers(3)))
    else:
        m = pick(rng, ['concrete', 'pavers', 'brick', 'stone'], [.4, .25, .2, .15]) if style != 'paved' else pick(rng, ['asphalt', 'concrete'])
        s.access(0, t, dw, fs + r(5, 9), m, int(rng.integers(3)))
    E = s.env(fs, 1.5, fs + (17 if big else 14.5))
    form = pick(rng, ['rect', 'L', 'T', 'U', 'square', 'step', 'Z', 'round', 'Ufront'], [.13, .27, .12, .1, .07, .1, .09, .06, .06])
    if E.area > 20 and E.area / E.minimum_rotated_rectangle.area < .74:
        form = 'env'
    P = s.building(form, E, r(14, 18.5) if big else r(9.5, 13.5), r(11, 14.5) if big else r(8.5, 12), -side, 34, .26)
    if P is None:
        P = s.building('env', s.env(3, 1), 14, 12, 1, 30, .26)
        if P is None:
            return False
    x0, y0, x1, y1 = P.bounds
    px = (x0 + x1) / 2 + r(-.2, .2) * (x1 - x0)
    if rural:
        s.put('concrete', box(px - 2.2, y1 - .4, px + 2.2, y1 + r(2.4, 3.6)), 2)
        s.put('dirt', seg((px, y0 + .5), (px - side * 1.5, -2), 1.2), 1)
        if r(0, 1) < .5:
            s.put('bed', box(x0 + 1, y1 + 5, x0 + 6, y1 + 9), 1)
        s.scatter(s.L - s.U.buffer(2.2), 6.5, 'forest', 7)
        return True
    s.put(pick(rng, ['pavers', 'stone', 'brick']), seg((px, -3), (px, y0 + .4), 1.25), int(rng.integers(3)))
    tm = pick(rng, ['stone', 'deck', 'brick', 'pavers', 'concrete'], [.28, .24, .16, .2, .12])
    pw = min(x1 - x0, r(4, 7.5))
    terrace = box(px - pw / 2, y1 - 3, px + pw / 2, y1 + r(2.6, 4.2))
    room = s.depth - y1
    if room > 11 and r(0, 1) < (.62 if big else .16):
        w, d = (r(8, 11), r(3.6, 5)) if big else (r(5, 7), r(2.8, 3.4))
        g = s.pool(px, y1 + 4.6 + d / 2, w, d, pick(rng, ['rect', 'kidney', 'rect', 'round']))
        if not g.is_empty:
            terrace = terrace | g.buffer(1.7, join_style='mitre')
    s.put(tm, terrace, int(rng.integers(3)))
    s.base = {'lawn': ('lawn', int(rng.integers(3))), 'paved': (pick(rng, ['pavers', 'concrete', 'brick', 'stone'], [.4, .3, .15, .15]), int(rng.integers(3))), 'dry': ('gravel', int(rng.integers(3)))}[style]
    s.edge_bed(r(.7, 1.2), 0, tint=int(rng.integers(2)), kerb=0)
    if r(0, 1) < .65:
        s.front_bed(r(.6, 1), kerb=0)
    if style == 'paved':
        s.put('lawn', soften(tidy(s.L & box(x0, y1 + 4.4, x1, y1 + 10), 1.4), 1.2), 1, kerb=1)
    free = s.L - s.U.buffer(1.1)
    s.scatter(free & box(-99, y1, 99, 999), 5, 'yard', 2)
    s.scatter(free & box(-99, 1, 99, y0), 5, 'small', 1)


def abandoned(s):
    r = s.rng.uniform
    s.raised, s.base = False, None
    s.access(0, r(.3, .7), 3.2, 9, 'dirt', 1)
    P = s.building(s.form or 'broken', s.env(8, 3, 26), 15, 12, 1, 30, .16)
    if P is None:
        return False
    x0, y0, x1, y1 = P.bounds
    s.put('gravel', soften(P.buffer(r(1.6, 2.6)), 1.5), 2)
    s.put('dirt', soften(P.buffer(r(4, 5)) & s.L.buffer(-1), 3), 2)
    s.put('dirt', seg((x0 + 2, y1), (x0 - 3, y1 + 9), 1.1), 0)
    s.scatter(s.L - s.U.buffer(1.4), 5, 'forest', 8)


def seafront(s):
    """Apartment house on the waterfront: cars on the street side, pool garden and palms towards the water."""
    rng, r = s.rng, s.rng.uniform
    side = pick(rng, [-1, 1])
    deep = s.depth > 34
    lo = 14.6 if deep else 6
    if deep:
        for q in ((-1, 1) if s.fl > 36 else (side,)):
            s.access(0, .5 + q * max(0, .5 - 4.4 / s.fl), 5.8, 5)
    else:
        s.access(0, .5 + side * max(0, .5 - 4 / s.fl), 5.6, 10)
    s.base = pick(rng, [('stone', 1), ('pavers', 1), ('stone', 2), ('concrete', 1), ('brick', 1)], [.3, .25, .2, .15, .1])
    P = s.building(pick(rng, ['bow', 'crescent', 'wave', 'U', 'L', 'step', 'T', 'Z', 'chamfer', 'rect', 'H']), s.env(lo, 2.6, lo + 21), r(28, 42), r(15, 20), side, 90, .32) or s.building('env', s.env(5, 1.6, 30), 40, 18, 1, 60, .32)
    if P is None:
        return False
    x0, y0, x1, y1 = P.bounds
    px = P.representative_point().x
    s.put('stone', seg((px, -4), (px, y0 + 1), 2.4), 2)
    s.front_bed(1.3)
    s.edge_bed(1.3, 7, 'palm')
    if deep:
        s.parking((s.L & box(-999, 1.4, 999, y0 - 1.8)) - s.side.buffer(1.3), cls='palm', islands=s.fl > 34)
    s.put('stone', P.buffer(1.6, join_style='mitre') - P, 0)
    room = tidy((s.L & box(-999, y0 + (y1 - y0) * .5, 999, 999)) - s.U, 2.4)
    q = inscribed(biggest(room), 30, 15, front=.15) if room.area > 90 else None
    if q and min(q[2] - q[0], q[3] - q[1]) > 6.5:
        w, d = q[2] - q[0], q[3] - q[1]
        g = s.pool((q[0] + q[2]) / 2, (q[1] + q[3]) / 2, min(18, w * .66), min(7, d * .56), pick(rng, ['kidney', 'rect', 'lagoon', 'kidney']) if w > 14 else 'rect')
        if not g.is_empty:
            s.put(pick(rng, ['deck', 'deck', 'stone', 'brick']), soften(g.buffer(2.6), 1.5), int(rng.integers(3)))
    garden = tidy(minus(s.L & box(-999, y1 - 2, 999, 999), s.U), 1.4)
    lawn = soften(garden.buffer(-.9), 1.5)
    s.put('lawn', lawn, 1, kerb=1)
    s.scatter(garden, 5.5, 'palm', 9, .8)


def apartment(s):
    if s.lot.sea:
        return seafront(s)
    rng, r = s.rng, s.rng.uniform
    side = pick(rng, [-1, 1])
    fs = r(5.4, 8)
    k = 1 if s.corner and s.fronts[1].length > 14 else 0
    f = s.fronts[k].length
    t = .5 + side * max(0, .5 - 4.2 / f) if k == 0 else r(.6, .72)
    deep = s.depth > 34
    lane = s.access(k, t, 5.6, (min(s.depth - 4, fs + 27) if k == 0 else 15) if deep else 9, tint=int(rng.integers(2)))
    E = s.env(fs, 2.4, fs + (22 if deep else 17))
    form = pick(rng, ['corner', 'corner', 'round', 'env']) if s.corner else pick(rng, ['rect', 'L', 'U', 'T', 'H', 'Z', 'bow', 'step', 'court', 'chamfer', 'Ufront', 'wave', 'trapezoid'])
    if not s.corner and E.area > 40 and E.area / E.minimum_rotated_rectangle.area < .72:
        form = 'env'
    P = s.building(form, E, r(30, 44), r(16, 23), -side, 90, .32) or s.building('env', s.env(3.4, 1.5), 40, 20, 1, 60, .32)
    if P is None:
        return False
    x0, y0, x1, y1 = P.bounds
    s.base = pick(rng, [('pavers', 0), ('pavers', 1), ('concrete', 1), ('stone', 0), ('brick', 1)], [.3, .25, .2, .15, .1])
    px = P.representative_point().x
    s.put('stone', seg((px, -4), (px, y0 + 1), 2.6), 2)
    s.edge_bed(1.3, 7.5, 'small')
    s.street_trees(r(8.5, 11))
    # Garden: courts between the wings and a planted apron along the facade.
    yard = tidy((P.convex_hull.buffer(.2) - P) & s.L, 1.6)
    s.put('lawn', soften(tidy(yard.buffer(-1.3), .8), 1), 1, kerb=1)
    s.put('bed', (P.buffer(1.7, join_style='mitre') - P) & box(-999, -99, 999, y0 + 3) - seg((px, -4), (px, y0 + 4), 3.4), kerb=1)
    rest = (s.L & box(-999, y1 + 3.2, 999, 999)) - s.side.buffer(1.3)
    if s.parking(rest) < 4:
        s.put('lawn', soften(tidy(rest, 1.5), 1.2), 0, kerb=1)
        s.scatter(rest - lane.buffer(1.5) - s.U.buffer(-.1) if not lane.is_empty else rest, 6, 'yard', 4)
    front = tidy((s.L & box(-999, 3.4, 999, y0 - 1)) - s.U, 1.3)
    s.put('lawn', soften(front.buffer(-.4), .8), 0, kerb=1)
    if r(0, 1) < .4:
        q = inscribed(biggest(tidy(s.L - s.U, 3)) if not (s.L - s.U).is_empty else EMPTY) if (s.L - s.U).area > 60 else None
        if q and min(q[2] - q[0], q[3] - q[1]) > 7:
            s.put('rubber', disc((q[0] + q[2]) / 2, (q[1] + q[3]) / 2, 3.2), int(rng.integers(3)))
    for g in parts(yard):
        if g.area > 60:
            s.scatter(g, 6, 'yard', 3, 1.6)


# ---------------------------------------------------------------------------------------------------- downtown
def plaza(s, P, y0, accent='granite', water=True):
    """Finish the open ground in front of a tower or office: planters, trees, a fountain, dark stone trim."""
    rng = s.rng
    s.put(accent, P.buffer(1.5, join_style='mitre') - P)
    gap = y0 - 2.4
    px = P.centroid.x
    s.put(accent, seg((px, -4), (px, y0 + 2), 4), 1)
    if water and gap > 5.5:
        q = pick(rng, [-1, 1])
        x = px + q * rng.uniform(8, 12)
        if (s.L - s.U).contains(disc(x, y0 / 2 + .9, 3.1)):
            s.put('water', disc(x, y0 / 2 + .9, 2.1))
            s.put('granite', disc(x, y0 / 2 + .9, 2.8), kerb=1)
    s.street_trees(rng.uniform(7.5, 9.5), 2.1)
    for k, f in enumerate(s.fronts):
        for i in range(int(f.length // 13)):
            p, t, n = s.at(k, (i + .5) * 13 / f.length)
            c = (p[0] + n[0] * 5, p[1] + n[1] * 5)
            g = LineString([(c[0] - t[0] * 2.6, c[1] - t[1] * 2.6), (c[0] + t[0] * 2.6, c[1] + t[1] * 2.6)]).buffer(.95, quad_segs=2)
            if not s.near_cut(*p, 4) and (s.L - s.U.buffer(.5)).contains(g):
                s.put('bed', g, 1, kerb=1)
                if i % 2 == 0:
                    s.trees.append((*c, 'small'))


def skyscraper(s):
    rng, r = s.rng, s.rng.uniform
    side = pick(rng, [-1, 1])
    k = 1 if s.corner and s.fronts[1].length > 16 else 0
    f = s.fronts[k].length
    s.base = pick(rng, [('stone', 0), ('stone', 1), ('stone', 2), ('pavers', 2)])
    fs = r(6.5, 9)
    if s.L.area > 1050:
        s.access(k, .5 + side * max(0, .5 - 4 / f) if k == 0 else r(.62, .78), 5, 11 if k else min(s.depth - 3, fs + 38), 'service', 0)
    E = s.env(fs, 2.8, fs + 42)
    odd = E.area / max(1, E.minimum_rotated_rectangle.area) < .8
    podium = 'env' if odd or s.corner else pick(rng, ['chamfer', 'env', 'round', 'rect'])
    P = s.building(podium, E, 50, 38, side, 150, .3, 'podium') or s.building('env', s.env(4.5, 1.6), 50, 40, side, 110, .3, 'podium')
    if P is None:
        return False
    # The tower raft sits inside the podium and is what names the footprint.
    I = biggest(P.buffer(-3.4, join_style='mitre'))
    tri = P.area / P.minimum_rotated_rectangle.area < .66
    T, label = (None, '')
    if not I.is_empty and I.area > 90:
        if tri:
            T = soften(I, 2.6)
            label = 'Triangular'
        else:
            T, label = footprint(s.form or pick(rng, ['circle', 'octagon', 'square', 'octagon', 'circle', 'hexagon', 'ellipse', 'chamfer', 'cross', 'bow', 'semicircle', 'round', 'L', 'env']), I, rng, r(26, 34), r(24, 32), side, 90)
    if T is not None:
        s.plates.append((T, label, .62, 'tower'))
    x0, y0, x1, y1 = P.bounds
    plaza(s, P, y0)
    rear = (s.L & box(-999, y1 + 2.4, 999, 999)) - s.side.buffer(.8)
    s.parking(rear, 'service', cls='small')
    s.edge_bed(.9, 0)


def office(s):
    rng, r = s.rng, s.rng.uniform
    side = pick(rng, [-1, 1])
    k = 1 if s.corner and s.fronts[1].length > 16 else 0
    f = s.fronts[k].length
    s.base = pick(rng, [('stone', 1), ('stone', 0), ('pavers', 0), ('pavers', 2), ('concrete', 0)])
    fs = r(5.6, 8)
    deep = s.depth > fs + 28
    s.access(k, .5 + side * max(0, .5 - 4.2 / f) if k == 0 else r(.62, .75), 5.6, (min(s.depth - 3, fs + 30) if k == 0 else 15) if deep else 8, 'asphalt', 1)
    E = s.env(fs, 2.2, fs + (25 if deep else 40))
    form = s.form or (pick(rng, ['corner', 'env', 'round', 'corner']) if s.corner else pick(rng, ['L', 'U', 'bow', 'chamfer', 'court', 'T', 'Z', 'trapezoid', 'env', 'step', 'Ufront', 'H']))
    if E.area > 40 and not s.corner and E.area / E.minimum_rotated_rectangle.area < .74:
        form = 'env'
    P = s.building(form, E, r(32, 46), r(20, 27), -side, 110, .34) or s.building('env', s.env(3.6, 1.4), 46, 30, 1, 70, .34)
    if P is None:
        return False
    x0, y0, x1, y1 = P.bounds
    hole = [Polygon(h) for h in P.interiors]
    for h in hole:
        s.put('stone', h - h.buffer(-1.8), 2)
        s.put('lawn', h.buffer(-1.8), 1, kerb=1)
        s.trees.append((h.centroid.x, h.centroid.y, 'yard'))
    plaza(s, P, y0, 'granite' if r(0, 1) < .6 else 'brick', r(0, 1) < .35)
    court = tidy((P.convex_hull - P) & s.L, 2)
    s.put('lawn', soften(tidy(court.buffer(-1.4), .8), 1), 1, kerb=1)
    s.parking((s.L & box(-999, y1 + 2.4, 999, 999)) - s.side.buffer(1.2))
    s.edge_bed(1.2, 8, 'small')


# ---------------------------------------------------------------------------------------------------- shops
def store(s, fs, size, base, accent, front=False, least=40, lanes=5.2, up=.28):
    """Shared layout of the smaller businesses. front=True puts the car park between the street and the shop."""
    rng, r = s.rng, s.rng.uniform
    side = 1 if s.lot.n % 2 else -1
    s.base = base
    if front:
        deep = max(12.6, min(18.2, s.depth - size[1] - 6))
        two = s.fl > 38
        for q in ((-1, 1) if two else (side,)):
            s.access(0, .5 + q * max(0, .5 - (4.6 if two else 5.4) / s.fl), 6, 6)
            s.arrow(0, .5 + q * max(0, .5 - (4.6 if two else 5.4) / s.fl), 4.4, out=two and q > 0)
        E = s.env(deep, 1.8, deep + size[1] + 4)
    else:
        k = 1 if s.corner and s.fronts[1].length > 12 else 0
        f = s.fronts[k].length
        w = lanes if f > 19 else 3.4
        s.access(k, .5 + side * max(0, .5 - (w / 2 + 1.3) / f) if k == 0 else .72, w, min(s.depth - 2.5, fs + size[1] + 9) if k == 0 else 11)
        E = s.env(fs, 1.6, fs + size[1] + 3)
    P = s.building(s.form or 'rect', E, size[0], size[1], -side, least, up) or s.building('env', s.env(3, 1.2), size[0], size[1], 1, 26, up)
    if P is None:
        return None
    x0, y0, x1, y1 = P.bounds
    px = P.centroid.x
    s.put(accent[0], (P.buffer(1.7, join_style='mitre') - P) & box(-999, -99, 999, y0 + 2), accent[1])
    if front:
        s.front_bed(1.5)
        s.edge_bed(1.2, 8, 'small')
        s.parking(s.L & box(-999, 1.4, 999, y0 - 1.9), cls='small', islands=s.fl > 34)
        s.put('service', (s.L & box(-999, y1 + 1.4, 999, 999)) - s.side.buffer(1.2), 0)
    else:
        s.put(accent[0], seg((px, -4), (px, y0 + 1), 3), accent[1])
        s.edge_bed(1.1, 8, 'small')
        s.street_trees(r(7, 9))
        s.parking(s.L & box(-999, y1 + 1.8, 999, 999), 'service', cls='small')
    return P


def clothing(s):
    P = store(s, 5.6, (19, 15), [('brick', 0), ('stone', 1), ('pavers', 1)][s.lot.n % 3], ('granite', 0))
    if P is not None:
        for q in (-1, 1):
            s.put('bed', disc(P.centroid.x + q * 4.2, P.bounds[1] / 2 + .6, 1.1), 1, kerb=1)
    return P is not None


def jewellery(s):
    P = store(s, 5, (15, 13), [('stone', 2), ('stone', 1), ('brick', 1)][s.lot.n % 3], ('granite', 1))
    if P is not None:
        g = P.buffer(3.4) - P.buffer(1.7)
        s.put('stone', g & box(-99, -99, 99, P.bounds[1] + 3), 0)
    return P is not None


def barber(s):
    return store(s, 3.6, (10.5, 13), [('pavers', 1), ('concrete', 1), ('brick', 2)][s.lot.n % 3], ('brick', 0), lanes=3.4) is not None


def convenience(s):
    return store(s, 5, (17, 12), [('concrete', 0), ('pavers', 0), ('concrete', 2), ('pavers', 2), ('concrete', 1)][s.lot.n % 5], ('pavers', 1), front=True) is not None


def gym(s):
    P = store(s, 6, (30, 21), [('concrete', 1), ('pavers', 2), ('stone', 0)][s.lot.n % 3], ('rubber', s.lot.n % 3), front=True, least=120, up=.32)
    if P is None:
        return False
    free = tidy(s.L - s.U, 3)
    q = inscribed(biggest(free)) if free.area > 60 else None
    if q and min(q[2] - q[0], q[3] - q[1]) > 6:
        s.put('rubber', box(q[0] + .8, q[1] + .8, q[2] - .8, q[3] - .8), (s.lot.n + 1) % 3)  # outdoor training deck


def cafe(s):
    r = s.rng.uniform
    side = 1 if s.lot.n % 2 else -1
    s.base = [('stone', 1), ('brick', 0)][s.lot.n % 2]
    s.access(0, .5 + side * (.5 - 3 / s.fl), 3.4, min(24, s.depth - 3))
    P = s.building(s.form, s.env(10.5, 1.8, 27), 17, 13, -side, 40, .28) or s.building('env', s.env(8, 1.4), 15, 12, 1, 30, .28)
    if P is None:
        return False
    x0, y0, x1, y1 = P.bounds
    # Terrace: deck and stone around the building, table bays marked by planters.
    t = soften(P.buffer(6.2) & s.L.buffer(-1.4), 2)
    s.put('deck', t & box(-99, -99, 99, y0 + 1.5), 0, 90)
    s.put('granite', seg((P.centroid.x, -4), (P.centroid.x, y0 + 1), 2.2), 0)
    for i in range(6):
        x = x0 - 3 + i * (x1 - x0 + 6) / 5
        s.put('bed', disc(x, y0 - 6.9, .7), 1, kerb=1)
    s.street_trees(7.5)
    s.edge_bed(1.2, 7, 'small')
    s.parking(s.L & box(-99, y1 + 2.2, 99, 999), 'service', cls='small')
    s.scatter(s.L - s.U.buffer(1), 6, 'palm', 4)


def bank(s):
    P = store(s, 7.5, (25, 18), [('stone', 0), ('stone', 2)][s.lot.n % 2], ('granite', 0), least=90, up=.36)
    if P is None:
        return False
    x0, y0, x1, y1 = P.bounds
    for q in (-1, 1):
        s.put('bed', box(P.centroid.x + q * 6.5 - 3, y0 / 2 - .6, P.centroid.x + q * 6.5 + 3, y0 / 2 + 1.8), 0, kerb=1)


def fastfood(s):
    r = s.rng.uniform
    side = 1 if s.lot.n % 2 else -1
    s.base = ('concrete', 1)
    for q in (-1, 1):
        s.access(0, .5 + q * max(0, .5 - 5 / s.fl), 6.2, 9)
        s.arrow(0, .5 + q * max(0, .5 - 5 / s.fl), 4.6, out=q != side)
    lo = min(17, s.depth * .42)
    P = s.building(s.form, s.env(lo, 6.4, lo + 17), 21, 14, side, 70, .3)
    if P is None:
        return False
    x0, y0, x1, y1 = P.bounds
    # Drive-through: a lane wraps the kitchen side and rear, with its own kerbed island.
    ring = soften(P.buffer(5.6, join_style='mitre'), 3) - P.buffer(1.5, join_style='mitre')
    s.put('stone', P.buffer(1.5, join_style='mitre') - P, 1)
    patio = box(x0 if side > 0 else x1 - 9, y0 - 5.2, x0 + 9 if side > 0 else x1, y0 + 1)
    s.put('deck', patio, 0)
    lane = s.put('asphalt', ring & box(-99, y0 - 1, 99, 99), 1)
    s.line(*[p for p in (P.buffer(3.6, join_style='mitre') & box(-99, y0 + 2, 99, 99)).exterior.coords][1:-1], w=.1, color=1)
    s.front_bed(1.5)
    s.edge_bed(1.3, 7, 'small')
    s.parking(s.L & box(-99, 1.5, 99, y0 - .4))
    s.parking(s.L & box(-99, y0 - .4, 99, 999), cls='small')


def cinema(s):
    rng = s.rng
    s.base = ('stone', 0)
    k = 1 if s.corner else 0
    s.access(k, .78, 6.6, 16)
    P = s.building(s.form or 'fan', s.env(17, 3.5, 62), 52, 38, 1, 600, .42)
    if P is None:
        return False
    x0, y0, x1, y1 = P.bounds
    # Entrance plaza: radial stone rings in front of the foyer.
    c = (P.centroid.x, y0 - .5)
    for i, (a, b, m, t) in enumerate(((0, 3.2, 'water', 0), (3.2, 4.2, 'granite', 0), (4.2, 8, 'brick', 0), (8, 9, 'granite', 1), (9, 13.5, 'pavers', 1), (13.5, 14.5, 'granite', 0))):
        g = disc(c[0], c[1] - 7, b, 16) - (disc(c[0], c[1] - 7, a, 16) if a else EMPTY)
        s.put(m, g, t, kerb=1 if m == 'granite' and i == 1 else 0)
    s.put('granite', P.buffer(1.6, join_style='mitre') - P)
    s.street_trees(8, 2)
    s.edge_bed(1.4, 8, 'small')
    s.parking(s.L - P.buffer(3) - disc(c[0], c[1] - 7, 15) - box(-999, -99, 999, 6))
    s.islands(3, 3.2)
    s.scatter(s.L - s.U.buffer(1.2), 7, 'palm', 8)


# ---------------------------------------------------------------------------------------------------- hotels
def hotel(s):
    rng, r = s.rng, s.rng.uniform
    n = s.lot.n
    s.base = [('stone', 1), ('pavers', 1), ('stone', 2), ('pavers', 0), ('stone', 0)][n % 5]
    # Arrival loop: in one end, out the other, round a planted island.
    f = s.fl
    a, b = .5 - min(.36, 21 / f), .5 + min(.36, 21 / f)
    pa, _, na = s.at(0, a)
    pb, _, nb = s.at(0, b)
    s.cuts += [(pa, na, 5.6), (pb, nb, 5.6)]
    ln = smooth_line([(pa[0] - na[0] * 3, pa[1] - na[1] * 3), (pa[0] + na[0] * 3, pa[1] + na[1] * 3), (pa[0] * .72 + pb[0] * .28, max(pa[1], pb[1]) + 10), ((pa[0] + pb[0]) / 2, max(pa[1], pb[1]) + 12), (pa[0] * .28 + pb[0] * .72, max(pa[1], pb[1]) + 10), (pb[0] + nb[0] * 3, pb[1] + nb[1] * 3), (pb[0] - nb[0] * 3, pb[1] - nb[1] * 3)])
    loop = ln.buffer(2.9, cap_style='flat')
    mid = (ln.centroid.x, max(pa[1], pb[1]) + 4.6)
    s.put('brick', loop, 1)
    s.put('water', disc(*mid, 1.9))
    s.put('granite', disc(*mid, 2.5), kerb=1)
    s.put('bed', scale(disc(*mid, 1), 10.5, 3.6), 1, kerb=1)
    for q in (-7, 7):
        s.trees.append((mid[0] + q, mid[1], 'palm'))
    # Guest car park down one side, screened by planting.
    side = 1 if n % 2 else -1
    x0, y0, x1, y1 = s.L.bounds
    lot = box(x1 - 20, -99, 999, y1 - 14) if side > 0 else box(-999, -99, x0 + 20, y1 - 14)
    E = biggest(tidy(s.env(17.5, 4, 17.5 + min(36, s.depth * .5)) - lot.buffer(3), 2))
    P = s.building(s.form, E, 78, 34, -side, 420, .42)
    if P is None:
        return False
    x0, y0, x1, y1 = P.bounds
    px = P.centroid.x
    s.put('granite', seg((mid[0], mid[1] + 8), (px, y0 + 6), 7), 1)
    s.edge_bed(2, 7, 'palm')
    s.front_bed(1.6)
    s.parking((lot & box(-999, 5, 999, 999)) - s.side.buffer(2) - loop.buffer(2.5), cls='palm')
    # Pool terrace on the far side of the building.
    room = s.L & box(-999, y1 - 14, 999, 999)
    free = biggest(tidy(room - s.U - P.buffer(3.4), 3))
    if free.area > 160:
        q = inscribed(free, 46, 20, front=.1)
        if q:
            cx, cy, w, d = (q[0] + q[2]) / 2, (q[1] + q[3]) / 2, q[2] - q[0], q[3] - q[1]
            g = s.pool(cx, cy, min(30, w * .74), min(12, d * .66), ['lagoon', 'kidney', 'rect', 'lagoon', 'kidney'][n % 5])
            if not g.is_empty:
                s.put('deck' if n % 2 else 'stone', soften(g.buffer(3.8), 2), 0 if n % 2 else 2)
            if w > 34:
                s.pool(q[0] + 3, cy, 4.4, 4.4, 'round')
        g = tidy(minus(free, s.U), 1)
        lawn = soften(tidy(g & box(-999, (q[1] + q[3]) / 2 if q else y1 + 4, 999, 999), 2).buffer(-.8), 2)
        s.put('lawn', lawn, 1, kerb=1)
        s.scatter(tidy(free - s.U.buffer(.4) | lawn, 1), 6.5, 'palm', 22, 1)
    if s.lot.n % 2 == 0:
        q = inscribed(biggest(tidy(s.L - s.U, 5)), 24, 12) if tidy(s.L - s.U, 5).area > 280 else None
        if q and min(q[2] - q[0], q[3] - q[1]) > 10.5:
            s.court((q[0] + q[2]) / 2, (q[1] + q[3]) / 2, min(24, q[2] - q[0]) - .6, min(11.4, q[3] - q[1]) - .4, 1, kind='tennis')
    s.islands(7)
    s.scatter(s.L - s.U.buffer(1), 7, 'palm', 10)


# ---------------------------------------------------------------------------------------------------- civic
def police(s):
    s.base = [('stone', 0), ('pavers', 0)][s.lot.n % 2]
    side = 1 if s.lot.n % 2 else -1
    s.access(0, .5 + side * (.5 - 5 / s.fl), 6.4, min(s.depth - 4, 34))
    P = s.building(s.form or 'U', s.env(8.5, 2.6, 8.5 + 23), 34, 21, -side, 180, .36)
    if P is None:
        return False
    x0, y0, x1, y1 = P.bounds
    # Separate garage for the patrol fleet at the back of the secure yard.
    G = s.building('rect', s.env(12, 2, vmin=y1 + 15 if s.depth - y1 > 24 else y1 + 6), 24, 8.5, 1, 60, .24, 'garage')
    s.put('granite', P.buffer(1.5, join_style='mitre') - P)
    s.put('granite', seg((P.centroid.x, -4), (P.centroid.x, y0 + 8), 5), 1)
    s.front_bed(1.4, 3.2)
    s.street_trees(9, 1.7)
    s.edge_bed(1.1)
    if G is not None:
        s.put('yard', G.buffer(2, join_style='mitre') - G)
    s.parking(s.L & box(-999, y1 + 1.8, 999, 999), tint=1, cls='small')
    s.parking(s.L & box(-999, 5, 999, y1 + 1.8), cls='small')


def hospital(s):
    s.base = ('concrete', 0)
    x0, y0, x1, y1 = s.L.bounds
    k = len(s.fronts) - 1
    E = s.env(26, 12)
    P = s.building(s.form or 'H', E, 96, 66, 1, 2500, .5)
    if P is None:
        return False
    a0, b0, a1, b1 = P.bounds
    # Emergency: a dedicated ambulance entrance from the arterial, red apron and marked bays.
    f = s.fl
    t = min(.86, max(.14, .5 + (a1 - 12 - sum(s.L.bounds[::2]) / 2) / f))
    s.access(0, t, 7, b0 + 6, 'asphalt', 1)
    p, _, n = s.at(0, t)
    ex = p[0] + n[0] * (b0 - 4)
    er = box(ex - 19, b0 - 15, ex + 15, b0 - .4)
    s.put('court', er & box(ex - 15, b0 - 8.4, ex + 12, b0), 2)
    for i in range(6):
        x = ex - 15 + i * 4.4
        s.line((x, b0 - 8), (x, b0 - 1), w=.16)
    s.put('asphalt', er, 1)
    A = s.building('rect', s.env(12, 8, vmin=b1 + 8), 22, 11, 1, 90, .3, 'plant')
    s.put('stone', P.buffer(3, join_style='mitre') - P, 1)
    # Main entrance forecourt.
    m = P.centroid.x - 8
    s.access(0, .32, 6.6, 12)
    s.put('stone', seg((m, 2), (m, b0 + 4), 12), 0)
    s.put('water', disc(m, b0 - 9, 2.4))
    s.put('granite', disc(m, b0 - 9, 3.2), kerb=1)
    for q in range(1, len(s.fronts)):
        if s.fronts[q].length > 50:
            s.access(q, .5, 6.6, 12)
    # Helipad.
    free = biggest(tidy(s.L - s.U - P.buffer(16), 8))
    if free.area > 700:
        q = shapely.maximum_inscribed_circle(free, tolerance=.5)
        hx, hy = q.coords[0]
        if q.length > 11:
            s.put('granite', disc(hx, hy, 9.5, 16), 1)
            s.line(*arc(hx, hy, 8.4, 0, 2 * math.pi, 41), w=.35)
            for q in (-1.9, 1.9):
                s.line((hx + q, hy - 2.8), (hx + q, hy + 2.8), w=.7)
            s.line((hx - 1.9, hy), (hx + 1.9, hy), w=.7)
            s.put('lawn', disc(hx, hy, 13, 16), 1)
    # Healing garden between the wings.
    yard = tidy((P.convex_hull - P).buffer(-3) & s.L, 2)
    for g in parts(yard):
        c = g.centroid
        s.put('pavers', disc(c.x, c.y, 3), 1)
        s.put('pavers', seg((c.x, c.y - 40), (c.x, c.y + 40), 1.8) & g, 1)
        s.put('lawn', soften(g, 2), 1, kerb=1)
        s.scatter(g - disc(c.x, c.y, 4), 7, 'shade', 7, 1.4)
    s.front_bed(2.6, 0)
    s.street_trees(11, 1.4, 'shade', pit=False)
    s.edge_bed(2, 9, 'shade')
    s.parking((s.L - unary_union([f.buffer(4) for f in s.fronts])) - P.buffer(6) - s.U.buffer(.6, join_style='mitre'))


def fire(s):
    s.base = ('concrete', 1)
    side = 1 if s.lot.n % 2 else -1
    P = s.building(s.form or 'L', s.env(14.5, 3, 14.5 + 24), 34, 20, -side, 200, .34)
    if P is None:
        return False
    x0, y0, x1, y1 = P.bounds
    px = (x0 + x1) / 2 - side * (x1 - x0) * .12
    # Appliance apron: the full width of the engine bays opens straight onto the street.
    t = min(.8, max(.2, .5 + (px - (s.at(0, .5)[0][0])) / s.fl))
    w = min(17., (x1 - x0) * .7)
    s.access(0, t, w, y0 + 2, 'yard')
    for i in range(1, 4):
        p, tv, n = s.at(0, t)
        o = (i - 2) * w / 4
        s.line((p[0] + tv[0] * o + n[0] * 2, p[1] + tv[1] * o + n[1] * 2), (p[0] + tv[0] * o + n[0] * (y0 - 1), p[1] + tv[1] * o + n[1] * (y0 - 1)), w=.18, color=1)
    s.access(0, .5 + side * (.5 - 4 / s.fl), 5.6, min(s.depth - 4, y1 + 5))
    s.building('square', s.env(10, 2.4, vmin=y1 + 5), 7, 7, 1, 30, .4, 'drill tower')
    s.put('yard', P.buffer(2, join_style='mitre') - P)
    s.edge_bed(1.2, 8, 'small')
    s.street_trees(9)
    s.parking(s.L & box(-999, y1 + 2, 999, 999), tint=1, cls='small')
    s.put('lawn', soften(tidy((s.L & box(-999, 3.4, 999, y0 - 1)) - s.U, 1.5), 1), 1, kerb=1)


def school(s):
    s.base = [('pavers', 1), ('concrete', 1)][s.lot.n % 2]
    P = s.building(s.form or 'comb', s.env(16, 5, 16 + 40), 74, 36, 1, 700, .4)
    if P is None:
        return False
    x0, y0, x1, y1 = P.bounds
    # Bus bay along the street, set back from the footway.
    f = s.fl
    a, b = .5 - min(.36, 24 / f), .5 + min(.36, 24 / f)
    pa, _, na = s.at(0, a)
    pb, _, nb = s.at(0, b)
    s.cuts += [(pa, na, 6), (pb, nb, 6)]
    ln = smooth_line([(pa[0] - na[0] * 3, pa[1] - na[1] * 3), (pa[0] + na[0] * 4, pa[1] + na[1] * 4), (pa[0] * .8 + pb[0] * .2, max(pa[1], pb[1]) + 8), (pa[0] * .2 + pb[0] * .8, max(pa[1], pb[1]) + 8), (pb[0] + nb[0] * 4, pb[1] + nb[1] * 4), (pb[0] - nb[0] * 3, pb[1] - nb[1] * 3)])
    bay = s.put('asphalt', ln.buffer(3, cap_style='flat'))
    s.put('lawn', tidy(Polygon(ln.coords).buffer(-3.6), .8) if Polygon(ln.coords).is_valid else EMPTY, 1, kerb=1)
    s.put('stone', P.buffer(2.2, join_style='mitre') - P, 1)
    s.put('stone', seg((P.centroid.x, 9), (P.centroid.x, y0 + 4), 6), 0)
    for h in parts(tidy((P.convex_hull - P).buffer(-2.6), 1.5)):
        s.put('lawn', soften(h, 1.5), 0, kerb=1)
        s.scatter(h, 6, 'yard', 3, 1.5)
    # Sports ground on whatever is really free, then courts, then a playground.
    s.edge_bed(1.6, 8, 'shade')
    F = tidy(s.L - s.U.buffer(1.2) - unary_union([q.buffer(3.4) for q in s.fronts]), 4)
    best = None
    for g in parts(F):
        q = inscribed(g, 92, 60, front=0)
        if q and (best is None or (q[2] - q[0]) * (q[3] - q[1]) > (best[2] - best[0]) * (best[3] - best[1])):
            best = q
    if best and min(best[2] - best[0], best[3] - best[1]) > 18:
        w, d = best[2] - best[0], best[3] - best[1]
        if min(w, d) > 34:
            c, e = (best[0] + best[2]) / 2, (best[1] + best[3]) / 2
            q = min(w, d) / 2 - 1
            h = (max(w, d) / 2 - q)
            spine = LineString([(c - h, e), (c + h, e)]) if w > d else LineString([(c, e - h), (c, e + h)])
            t = spine.buffer(q, quad_segs=16)
            s.pitch((c - h + 1, e - q + 6.4, c + h - 1, e + q - 6.4) if w > d else (c - q + 6.4, e - h + 1, c + q - 6.4, e + h - 1))
            for i in range(1, 4):
                s.line(*spine.buffer(q - i * 1.4, quad_segs=16).exterior.coords, w=.08)
            s.put('track', t - spine.buffer(q - 5.6, quad_segs=16))
            s.put('lawn', spine.buffer(q - 5.6, quad_segs=16), 1)
        else:
            s.pitch(best)
    for i in range(3):
        F = tidy(s.L - s.U.buffer(1) - unary_union([q.buffer(3) for q in s.fronts]), 3)
        q = max((q for q in (inscribed(g, 28, 28, front=0) for g in parts(F)) if q), key=lambda q: (q[2] - q[0]) * (q[3] - q[1]), default=None)
        if not q:
            break
        w, d, c, e = q[2] - q[0], q[3] - q[1], (q[0] + q[2]) / 2, (q[1] + q[3]) / 2
        if max(w, d) > 19 and min(w, d) > 11.5 and i < 2:
            s.court(c, e, min(26, w) - .4 if w > d else min(14.5, w) - .4, min(14.5, d) - .4 if w > d else min(26, d) - .4, i)
        elif min(w, d) > 7:
            m = min(w, d) / 2 - .5
            s.put('sand', disc(c + m * .3, e, m * .42), kerb=1)
            s.put('rubber', disc(c, e, min(7, m)), i)
    k = 1 if s.corner else 0
    s.access(k, .82, 6, 9)
    s.parking(s.L - unary_union([q.buffer(3) for q in s.fronts]) - s.U.buffer(.8, join_style='mitre'), most=30)
    s.street_trees(10, 1.8, 'shade')
    s.put('lawn', soften(tidy(s.L.buffer(-2.2) - s.U.buffer(.8, join_style='mitre'), 1.5), 1.2), 0, kerb=1)
    s.scatter(s.L - unary_union([g for m, _, _, _, g in s.items if m != 'lawn'] + [p[0] for p in s.plates]).buffer(1.5), 8, 'shade', 24, 1.2)


def park(s):
    """Landscape only: no foundation. Paths, a central plaza, a pond, play areas, lawns and groves."""
    rng, r = s.rng, s.rng.uniform
    s.base = ('lawn', 1)
    n = s.lot.n
    q = shapely.maximum_inscribed_circle(s.L, tolerance=.5)
    c, R = q.coords[0], q.length
    pr = min(10, R * .3)
    for a, b, m, t in ((0, pr * .3, 'water', 0), (pr * .3, pr * .42, 'granite', 0), (pr * .42, pr, 'stone', 0), (pr, pr + .9, 'granite', 1)):
        s.put(m, disc(*c, b, 14) - (disc(*c, a, 14) if a else EMPTY), t, kerb=1 if b == pr * .42 else 0)
    # Gently winding walks from every street to the plaza, then a loop just inside the trees.
    paths = []
    for k, f in enumerate(s.fronts):
        for t in ((.5,) if f.length < 70 else (.2, .8)):
            p, tv, nv = s.at(k, t)
            d = math.hypot(c[0] - p[0], c[1] - p[1])
            bend = pick(rng, [-1, 1]) * d * r(.1, .2)
            ux, uy = (c[0] - p[0]) / d, (c[1] - p[1]) / d
            paths.append(smooth_line([(p[0] - nv[0], p[1] - nv[1]), (p[0] + nv[0] * 4, p[1] + nv[1] * 4), ((p[0] + c[0]) / 2 - uy * bend, (p[1] + c[1]) / 2 + ux * bend), c]))
    ring = soften(biggest(s.L.buffer(-7.5)), 9)
    s.put('pavers', unary_union([p.buffer(1.5) for p in paths] + [ring - ring.buffer(-2.4)]), 1)
    # Pond with a shingle edge in the largest lawn.
    lawns = sorted(parts(tidy(s.L - s.U, 5)), key=lambda g: -g.area)
    if lawns:
        q = shapely.maximum_inscribed_circle(lawns[0], tolerance=.5)
        x, y, m = *q.coords[0], q.length * .74
        if m > 5:
            g = unary_union([disc(x, y, m * .74), disc(x + m * .5, y + m * .2, m * .5), disc(x - m * .42, y - m * .3, m * .54)]).buffer(2).buffer(-2) & lawns[0].buffer(-1.5)
            s.put('water', g, 1)
            s.put('gravel', soften(g.buffer(1.3), 1), 1)
            s.put('bed', soften(g.buffer(3), 1) & box(x - 99, y - 99, x + 99, y - m * .1), 1)
    for i, g in enumerate(sorted(parts(tidy(s.L - s.U.buffer(1), 4)), key=lambda g: -g.area)[1:4]):
        q = shapely.maximum_inscribed_circle(g, tolerance=.5)
        x, y, m = *q.coords[0], min(8, q.length - 1.5)
        if m > 3.4:
            if (i + n) % 3 == 0:
                s.put('sand', disc(x + m * .42, y + m * .2, m * .4), kerb=1)
                s.put('rubber', disc(x, y, m), n % 3, kerb=1)
            elif (i + n) % 3 == 1:
                s.put('bed', disc(x, y, m * .8) - disc(x, y, m * .45), kerb=1)
                s.put('brick', disc(x, y, m * .45), 0)
            elif m > 6.4:
                s.court(x, y, m * 1.5, m * 1.05, 1)
    s.front_bed(1, 1.2)
    grove = s.L - unary_union([g for m, _, _, _, g in s.items if m != 'bed'] or [EMPTY]).buffer(1.1)
    s.scatter(grove, 4.6, 'shade', int(s.L.area / 95))
    s.scatter(grove, 3.4, 'small', int(s.L.area / 300))


# ---------------------------------------------------------------------------------------------------- vehicles
def petrol(s):
    s.base = ('yard', s.lot.n % 3)
    n = s.lot.n
    side = 1 if n % 2 else -1
    if s.corner:
        s.access(0, .5, 8, 4, 'yard', 0)
        s.access(1, .55, 8, 4, 'yard', 0)
    else:
        for q in (.17, .83):
            s.access(0, q, 8, 4, 'yard', 0)
            s.arrow(0, q, 3.4, out=q > .5)
    lo = max(13, s.depth - 15)
    P = s.building(s.form or 'rect', s.env(12, 2, vmin=min(lo, s.depth * .56)), 19, 10.5, side, 55, .28) or s.building('env', s.env(9, 1.5, vmin=s.depth * .5), 16, 9, 1, 40, .28)
    if P is None:
        return False
    F = biggest(tidy(s.L - P.buffer(6.5) - unary_union([f.buffer(5) for f in s.fronts]) - s.side.buffer(5), 2.5))
    q = inscribed(F, 23, 13, front=.1)
    if q is None:
        return False
    # Canopy pad with pump islands; the canopy itself comes with the building stage.
    C, lab = footprint(['rect', 'chamfer', 'hexagon', 'round', 'ellipse'][n % 5], box(*q), s.rng, 23, 13)
    s.plate(C, lab, .1, 'canopy')
    x0, y0, x1, y1 = C.bounds
    m = max(2, int((x1 - x0) // 6))
    for i in range(m):
        x = x0 + (i + .5) * (x1 - x0) / m
        g = box(x - .6, (y0 + y1) / 2 - 2.6, x + .6, (y0 + y1) / 2 + 2.6).buffer(-.3).buffer(.3, quad_segs=3)
        s.plates.append((g, '', .24, 'pump island'))
    s.put('stone', P.buffer(1.5, join_style='mitre') - P, 1)
    s.front_bed(1.8)
    s.edge_bed(1.4, 7, 'small')
    a0, b0, a1, b1 = P.bounds
    for q in (-1, 1):
        g = box(a1 + 2.4, b0 - 2, a1 + 14, b1) if q > 0 else box(a0 - 14, b0 - 2, a0 - 2.4, b1)
        s.parking(g - s.side.buffer(1.6), islands=False)
    for i in range(3):
        s.put('granite', box(x0 - 5 + i * 2.2, y1 + 2.2, x0 - 3.6 + i * 2.2, y1 + 3.6), 1)
    s.street_trees(12, 1, 'palm', pit=False)


def dealership(s):
    n = s.lot.n
    side = 1 if n % 2 else -1
    s.base = [('pavers', 2), ('stone', 0), ('concrete', 0)][n % 3]
    for q in (-1, 1):
        s.access(0, .5 + q * max(0, .5 - 6 / s.fl), 6.4, 19 if q == side else 17)
    P = s.building(s.form or 'bow', s.env(19, 3, 19 + 26), 44, 21, side, 260, .34)
    if P is None:
        return False
    x0, y0, x1, y1 = P.bounds
    s.building('rect', s.env(26, 3, vmin=y1 + 8), 22, 11, 1, 90, .26, 'workshop')
    # Display line: angled bays on polished paving facing the street, every third one on a dark plinth.
    show = (s.L & box(-999, 2.6, 999, 11.4)) - s.side.buffer(2)
    if not s.U.is_empty:
        show = show - s.U.buffer(1, join_style='mitre')
    g = biggest(tidy(show, 2))
    if not g.is_empty:
        a, _, b, _ = g.bounds
        i = 0
        x = a + 1.5
        while x + 6.5 < b:
            bay = Polygon([(x, 3.6), (x + 3, 3.6), (x + 6.2, 9.6), (x + 3.2, 9.6)])
            if g.contains(bay):
                if i % 3 == 0:
                    s.put('granite', bay, 1)
                s.line((x, 3.6), (x + 3.2, 9.6), w=.1)
                s.line((x + 3, 3.6), (x + 6.2, 9.6), w=.1)
                i += 1
            x += 3.4
        s.put('stone', g, 1)
    s.put('granite', P.buffer(1.8, join_style='mitre') - P)
    s.front_bed(1.6)
    s.edge_bed(1.4, 9, 'palm')
    s.parking(s.L & box(-999, 12.4, 999, y1 + 2))
    s.parking(s.L & box(-999, y1 + 2, 999, 999), tint=1)


def motorcycle(s):
    P = store(s, 8.4, (21, 14), [('pavers', 0), ('concrete', 0), ('stone', 2)][s.lot.n % 3], ('granite', 1), least=70)
    if P is None:
        return False
    x0, y0, x1, y1 = P.bounds
    # Motorcycles on show: short slanted bays in front of the shop.
    x = x0
    while x + 2.6 < x1:
        a, b = (x, y0 - 5.2), (x + 1.4, y0 - 2.4)
        if (s.L - s.U).contains(LineString([a, b]).buffer(.4)):
            s.line(a, b, w=.08)
        x += 1.5


def boat(s):
    n = s.lot.n
    side = 1 if n % 2 else -1
    s.base = ('yard', n % 3)
    s.access(0, .5 + side * max(0, .5 - 5.4 / s.fl), 7, min(s.depth - 3, 30), 'asphalt', 1)
    P = s.building(s.form or 'L', s.env(7.5, 2.4, 7.5 + 20), 30, 17, -side, 140, .3)
    if P is None:
        return False
    x0, y0, x1, y1 = P.bounds
    s.put('deck', P.buffer(2, join_style='mitre') - P, 0)
    s.front_bed(1.2)
    s.edge_bed(1, 9, 'palm')
    # Hardstand: cradle positions for stored boats, long side to the water.
    yard = tidy(s.L & box(-999, y1 + 3.4, 999, 999) - s.side.buffer(1.8) - s.U.buffer(.8), 2)
    for g in parts(yard):
        a, b, c, d = g.bounds
        shapely.prepare(g)
        y = b + .6
        while y + 9 < d:
            x = a + .6
            while x + 3.4 < c:
                hull = Polygon([(x, y + 9), (x, y + 3), (x + 1.7, y), (x + 3.4, y + 3), (x + 3.4, y + 9)])
                if g.contains(hull):
                    s.line(*hull.exterior.coords, w=.1, color=1)
                x += 5
            y += 15
        if d - b < 10.5:  # shallow yard: store the hulls side-on
            x = a + 1
            while x + 9 < c:
                y = (b + d) / 2 - 1.7
                hull = Polygon([(x, y), (x + 6, y), (x + 9, y + 1.7), (x + 6, y + 3.4), (x, y + 3.4)])
                if g.contains(hull):
                    s.line(*hull.exterior.coords, w=.1, color=1)
                x += 10.5
        s.put('yard', g, (n + 1) % 3)
    s.scatter(s.L & box(-999, 1, 999, y1) - s.U.buffer(1), 6, 'palm', 4)


def repair(s):
    n = s.lot.n
    side = 1 if n % 2 else -1
    s.base = ('yard', n % 3)
    s.access(0, .5 + side * max(0, .5 - 5.2 / s.fl), 6.6, 8, 'yard', (n + 1) % 3)
    if s.fl > 34:
        s.access(0, .5 - side * max(0, .5 - 5.2 / s.fl), 6.6, 8, 'yard', (n + 1) % 3)
    lo = min(16, s.depth * .42)
    P = s.building(s.form or 'rect', s.env(lo, 2.4, lo + 19), 31, 15.5, side, 120, .28)
    if P is None:
        return False
    x0, y0, x1, y1 = P.bounds
    m = int((x1 - x0) // 4.6)
    for i in range(m + 1):  # bay lines in front of the workshop doors
        x = x0 + i * (x1 - x0) / m
        s.line((x, y0 - 6.5), (x, y0 - .8), w=.12, color=1)
    s.front_bed(1.4)
    s.edge_bed(1, 9, 'small')
    s.parking(s.L & box(-999, y1 + 1.6, 999, 999), 'service', cls='small')
    s.parking((s.L & box(-999, 2, 999, y0 - 7)) - s.side.buffer(1), 'service', 1, islands=False)


def airport_parking(s):
    """Landside block of the airport: public car park, hire cars and a planted walk to the terminal crossing."""
    s.base = ('pavers', 0)
    s.access(0, .3, 7, 12)
    s.access(0, .72, 7, 12)
    if s.corner:
        s.access(1, .5, 7, 12)
    p, _, n = s.at(0, .5)
    s.put('stone', seg((p[0] - n[0] * 2, p[1] - n[1] * 2), (p[0] + n[0] * s.depth * .8, p[1] + n[1] * s.depth * .8), 4.5), 1)
    s.front_bed(1.6, 2.2)
    s.edge_bed(2, 8, 'palm')
    s.street_trees(9, 1.2, 'palm', pit=False)
    s.parking(s.L - unary_union([f.buffer(4.4) for f in s.fronts]) - s.side.buffer(2.4), cls='shade')


PROGRAM = {k: v for k, v in globals().items() if k in (
    'house', 'abandoned', 'apartment', 'skyscraper', 'office', 'clothing', 'jewellery', 'barber', 'convenience', 'gym', 'cafe', 'bank', 'fastfood',
    'cinema', 'hotel', 'police', 'hospital', 'fire', 'school', 'park', 'petrol', 'dealership', 'motorcycle', 'boat', 'repair', 'airport_parking')}
