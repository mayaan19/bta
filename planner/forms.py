# Geometry helpers and the architectural footprint library of the city planner.
#
# Everything here works in plot-local metres: x along the main street front, y from the street into the plot, so
# "front" is always the low-y side. A footprint is drawn on the largest rectangle that fits the plot's setback
# envelope and is then cut to that envelope, so no foundation can leave its plot whatever the plot looks like.
import math

import numpy as np
import shapely
from shapely import LineString, MultiPolygon, Point, Polygon, box
from shapely.affinity import rotate, scale, translate
from shapely.ops import unary_union

EMPTY = Polygon()

# GEOS rounds every corner with 16 segments per quarter turn. Kerb returns and planting beds are a metre or two
# across, so 3 look the same and keep the baked plan several times smaller. Large shapes ask for more explicitly.
_buffer = shapely.geometry.base.BaseGeometry.buffer
shapely.geometry.base.BaseGeometry.buffer = lambda s, distance, quad_segs=3, **k: _buffer(s, distance, quad_segs=quad_segs, **k)

LABEL = {
    'rect': 'Rectangular', 'square': 'Square', 'L': 'L-shaped', 'U': 'U-shaped', 'Ufront': 'U-shaped', 'T': 'T-shaped', 'Trear': 'T-shaped',
    'H': 'H-shaped', 'cross': 'Cruciform', 'Z': 'Z-shaped', 'step': 'Stepped', 'octagon': 'Octagonal', 'chamfer': 'Chamfered', 'hexagon': 'Hexagonal',
    'circle': 'Circular', 'ellipse': 'Elliptical', 'semicircle': 'Semicircular', 'bow': 'Curved front', 'crescent': 'Crescent', 'wave': 'Curved S-plan',
    'fan': 'Fan-shaped', 'trapezoid': 'Trapezoidal', 'Y': 'Three-wing', 'comb': 'Comb-shaped', 'court': 'Courtyard', 'round': 'Rounded corner',
    'corner': 'L-shaped', 'broken': 'Irregular',
}


def parts(g):
    """Polygon parts of any geometry."""
    if g is None or g.is_empty:
        return []
    if g.geom_type == 'Polygon':
        return [g]
    if hasattr(g, 'geoms'):
        return [p for q in g.geoms for p in parts(q)]
    return []


def solid(g):
    """Areas only: snap-rounded overlays can leave stray lines and points behind."""
    p = parts(g)
    return p[0] if len(p) == 1 else MultiPolygon(p) if p else EMPTY


def _robust(op, a, b):
    if a.is_empty or b.is_empty:
        return a if op is not shapely.intersection and not a.is_empty else b if op is shapely.union else EMPTY
    try:
        return solid(op(a, b, grid_size=.001))
    except shapely.errors.GEOSException:
        return solid(op(solid(a.buffer(0)), solid(b.buffer(0)), grid_size=.002))


minus = lambda a, b: _robust(shapely.difference, a, b)
common = lambda a, b: _robust(shapely.intersection, a, b)
join = lambda a, b: _robust(shapely.union, a, b)


def lines(g):
    if g is None or g.is_empty:
        return []
    if g.geom_type in ('LineString', 'LinearRing'):
        return [LineString(g.coords)]
    if hasattr(g, 'geoms'):
        return [p for q in g.geoms for p in lines(q)]
    return []


def biggest(g):
    p = parts(g)
    return max(p, key=lambda q: q.area) if p else EMPTY


def tidy(g, r=1.0):
    """Morphological opening with square corners: drops slivers and necks narrower than 2r."""
    if g.is_empty:
        return EMPTY
    q = g.buffer(-r, join_style='mitre', mitre_limit=3)
    return EMPTY if q.is_empty else q.buffer(r, join_style='mitre', mitre_limit=3).intersection(g)


def soften(g, r):
    """Round the convex corners of a shape."""
    n = 3 if r < 3 else 5 if r < 8 else 10
    return g.buffer(-r, quad_segs=n).buffer(r, quad_segs=n)


def arc(cx, cy, r, a0, a1, n=20):
    return [(cx + r * math.cos(a), cy + r * math.sin(a)) for a in np.linspace(a0, a1, n)]


def disc(x, y, r, n=0):
    return Point(x, y).buffer(r, quad_segs=n or min(12, max(2, int(1.5 + r * 1.1))))


def seg(p, q, w):
    return LineString([p, q]).buffer(w / 2, cap_style='flat')


def smooth_line(pts, closed=False, n=10):
    """Catmull-Rom through the points: garden paths and promenades."""
    P = [np.array(p, float) for p in pts]
    if closed:
        P = [P[-1]] + P + [P[0], P[1]]
    else:
        P = [2 * P[0] - P[1]] + P + [2 * P[-1] - P[-2]]
    out = []
    for i in range(1, len(P) - 2):
        a, b, c, d = P[i - 1:i + 3]
        for t in np.linspace(0, 1, n, endpoint=False):
            out.append(tuple(.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3)))
    out.append(tuple(P[-2]))
    return LineString(out)


def inscribed(E, wmax=1e9, dmax=1e9, front=.35, square=False):
    """Largest street-aligned rectangle in E (histogram method on a sampled mask), slightly preferring the front."""
    if E.is_empty:
        return None
    x0, y0, x1, y1 = E.bounds
    cell = max(.6, max(x1 - x0, y1 - y0) / 80)
    nx, ny = int((x1 - x0) / cell), int((y1 - y0) / cell)
    if nx < 3 or ny < 3:
        return None
    X, Y = np.meshgrid(x0 + (np.arange(nx) + .5) * cell, y0 + (np.arange(ny) + .5) * cell)
    M = shapely.contains_xy(E, X, Y)
    H = [0] * (nx + 1)
    best, out = 0, None
    for j in range(ny):
        row = M[j]
        for i in range(nx):
            H[i] = H[i] + 1 if row[i] else 0
        stack = []
        for i in range(nx + 1):
            s = i
            while stack and stack[-1][1] > H[i]:
                s, k = stack.pop()
                w, d = (i - s) * cell, k * cell
                a, b = min(w, wmax), min(d, dmax)
                if square:
                    a = b = min(a, b)
                score = a * b * (1 - front * (j + 1 - k) / ny) * (.55 if min(a, b) < .28 * max(a, b) else 1)
                if score > best:
                    best, out = score, (x0 + s * cell, y0 + (j + 1 - k) * cell, x0 + i * cell, y0 + (j + 1) * cell)
            if not stack or stack[-1][1] < H[i]:
                stack.append((s, H[i]))
    if out is None:
        return None
    a, b, c, d = out
    if c - a > wmax:
        m = (a + c) / 2
        a, c = m - wmax / 2, m + wmax / 2
    if d - b > dmax:
        d = b + dmax
    return a, b, c, d


def shape(name, R, E, rng, flip=1):
    """Draw footprint `name` on rectangle R. flip = which side the asymmetry goes to."""
    x0, y0, x1, y1 = R
    w, d, cx, cy = x1 - x0, y1 - y0, (x0 + x1) / 2, (y0 + y1) / 2
    B, m = box(*R), min(w, d)
    mirror = lambda g: g if flip > 0 else scale(g, -1, 1, origin=(cx, cy))
    r = lambda lo, hi: float(rng.uniform(lo, hi))
    if name == 'square':
        return box(cx - m / 2, y0, cx + m / 2, y0 + m)
    if name == 'L':
        return mirror(B - box(x1 - w * r(.42, .58), y1 - d * r(.42, .56), x1 + 1, y1 + 1))
    if name == 'U':
        k = r(.27, .32)
        return B - box(x0 + w * k, y0 + d * r(.4, .48), x1 - w * k, y1 + 1)
    if name == 'Ufront':
        k = r(.27, .32)
        return B - box(x0 + w * k, y0 - 1, x1 - w * k, y0 + d * r(.42, .52))
    if name == 'T':
        return box(x0, y0, x1, y0 + d * .44) | box(cx - w * .17, y0, cx + w * .17, y1)
    if name == 'Trear':
        return box(x0, y1 - d * .44, x1, y1) | box(cx - w * .19, y0, cx + w * .19, y1)
    if name == 'H':
        return box(x0, y0, x0 + w * .28, y1) | box(x1 - w * .28, y0, x1, y1) | box(x0, cy - d * .17, x1, cy + d * .17)
    if name == 'cross':
        return box(x0, cy - d * .19, x1, cy + d * .19) | box(cx - w * .16, y0, cx + w * .16, y1)
    if name == 'Z':
        k = d * r(.5, .56)
        return mirror(box(x0, y0, cx + w * .16, y0 + k) | box(cx - w * .16, y1 - k, x1, y1))
    if name == 'step':
        return mirror(box(x0, y0, x0 + w * .4, y0 + d * .72) | box(x0 + w * .3, y0 + d * .14, x0 + w * .72, y0 + d * .88) | box(x0 + w * .6, y0 + d * .3, x1, y1))
    if name in ('octagon', 'chamfer'):
        c = m * (.293 if name == 'octagon' else .17)
        return Polygon([(x0 + c, y0), (x1 - c, y0), (x1, y0 + c), (x1, y1 - c), (x1 - c, y1), (x0 + c, y1), (x0, y1 - c), (x0, y0 + c)])
    if name == 'hexagon':
        c = min(w * .27, d * .5)
        return Polygon([(x0 + c, y0), (x1 - c, y0), (x1, cy), (x1 - c, y1), (x0 + c, y1), (x0, cy)])
    if name == 'circle':
        return disc(cx, y0 + m / 2, m / 2, 14)
    if name == 'ellipse':
        return scale(disc(cx, cy, 1, 14), w / 2, d / 2)
    if name == 'semicircle':
        q = min(w / 2, d)
        return Polygon(arc(cx, y0 + q, q, math.pi, 2 * math.pi, 28))
    if name == 'bow':
        s = min(d * .3, w * .22)
        q = (w * w / 4 + s * s) / (2 * s)
        a = math.asin(w / 2 / q)
        return Polygon(arc(cx, y0 + q, q, -math.pi / 2 - a, -math.pi / 2 + a, 22) + [(x1, y1), (x0, y1)])
    if name == 'crescent':
        # Concave side to the rear: hotels wrap their pool terrace, cafes their garden.
        t = min(d * .5, w * .24)
        q = (w * w / 4 + (d - t * .55) ** 2) / (2 * (d - t * .55))
        a = math.asin(min(.97, w / 2 / q))
        return Polygon(arc(cx, y0 + q, q, -math.pi / 2 - a, -math.pi / 2 + a, 30) + arc(cx, y0 + q, q - t, -math.pi / 2 + a, -math.pi / 2 - a, 30))
    if name == 'wave':
        t = min(d * .42, 17)
        amp = (d - t) / 2
        xs = np.linspace(x0, x1, 40)
        ys = cy + flip * amp * np.sin((xs - cx) / w * 2 * math.pi)
        return LineString(list(zip(xs, ys))).buffer(t / 2, cap_style='flat') & B
    if name == 'fan':
        a = min(1.02, math.atan2(w / 2, d * .9))
        q = d / (1 - .32)
        return Polygon(arc(cx, y0 - .32 * q, q, math.pi / 2 - a * .92, math.pi / 2 + a * .92, 26) + arc(cx, y0 - .32 * q, .32 * q, math.pi / 2 + a * .92, math.pi / 2 - a * .92, 12))
    if name == 'trapezoid':
        k = w * r(.14, .24)
        return mirror(Polygon([(x0, y0), (x1, y0), (x1 - k * .25, y1), (x0 + k, y1)]))
    if name == 'Y':
        c, t = (cx, y0 + d * .52), m * .3
        arm = lambda a, l: seg(c, (c[0] + l * math.cos(a), c[1] + l * math.sin(a)), t)
        return unary_union([arm(-math.pi / 2, d * .52), arm(math.pi / 5.2, w * .56), arm(math.pi - math.pi / 5.2, w * .56), disc(*c, t * .62)])
    if name == 'comb':
        n = 3 if w < 70 else 4
        t = w / (2 * n - 1)
        return unary_union([box(x0, y0, x1, y0 + d * .36)] + [box(x0 + 2 * i * t, y0, x0 + (2 * i + 1) * t, y1) for i in range(n)])
    if name == 'court':
        t = min(m * .3, 15)
        return B - box(x0 + t, y0 + t, x1 - t, y1 - t)
    if name == 'round':
        q = m * .62
        g = B - box(x1 - q, y0 - 1, x1 + 1, y0 + q)
        return mirror(g | Polygon([(x1 - q, y0 + q)] + arc(x1 - q, y0 + q, q, -math.pi / 2, 0, 16)))
    if name == 'broken':
        # The surviving slab of a derelict house: bites out of two corners.
        return mirror(B - Polygon([(x1 + 1, y1 + 1), (x1 + 1, y1 - d * .42), (x1 - w * .2, y1 - d * .3), (x1 - w * .28, y1 - d * .12), (x1 - w * .5, y1 + 1)]) - box(x0 - 1, y0 - 1, x0 + w * .3, y0 + d * .22))
    if name == 'env':
        return E
    return B


def corner_wings(L, fronts, E, depth):
    """Two (or three) wings, one along each street the plot fronts on."""
    near = unary_union([f.buffer(depth) for f in fronts])
    return biggest(tidy(E & near, 2.2))


def straight(p, tol=1.6):
    """Principal corners of a footprint, ignoring curve tessellation."""
    return np.array(p.exterior.simplify(tol).coords)[:-1]


def classify(P):
    """Name an envelope-following footprint from its actual geometry."""
    size = math.sqrt(P.area)
    raw = np.array(P.exterior.simplify(.08).coords)[:-1]
    e = np.roll(raw, -1, 0) - raw
    turn = np.angle(np.exp(1j * (np.arctan2(*np.roll(e, 1, 0).T[::-1]) - np.arctan2(*e.T[::-1]))))
    gentle = np.abs(turn) < .32
    curved = np.hypot(*e.T)[gentle & np.roll(gentle, -1)].sum() / P.exterior.length
    v = straight(P, max(1.2, size * .075))
    if curved > .38:
        return 'Curved frontage'
    if len(v) == 3:
        return 'Triangular'
    if len(v) == 4:
        a = np.roll(v, -1, 0) - v
        a /= np.linalg.norm(a, axis=1, keepdims=True)
        dots = np.abs((a * np.roll(a, -1, 0)).sum(1))
        if dots.max() < .13:
            s = np.linalg.norm(np.roll(v, -1, 0) - v, axis=1)
            return 'Square' if s.min() / s.max() > .88 else 'Rectangular'
        par = max(abs(float(a[0] @ a[2])), abs(float(a[1] @ a[3])))
        return 'Trapezoidal' if par > .955 else 'Irregular'
    return 'Polygonal' if P.area / P.convex_hull.area > .93 else 'Irregular'


def footprint(name, E, rng, wmax=1e9, dmax=1e9, flip=1, least=30, wings=None):
    """(polygon, label) of footprint `name` inside envelope E, or (None, '') if E cannot hold a building."""
    E = biggest(E)
    if E.is_empty or E.area < least:
        return None, ''
    if name == 'corner' and wings:
        P = corner_wings(*wings)
        if P.area > max(least, .3 * E.area) and P.area < .88 * E.area:
            return P, 'L-shaped'
        name = 'env'
    if name == 'env':
        P = E & box(-1e4, -1e4, 1e4, E.bounds[1] + dmax)
        if P.bounds[2] - P.bounds[0] > wmax:
            c = (P.bounds[0] + P.bounds[2]) / 2
            P = P & box(c - wmax / 2, -1e4, c + wmax / 2, 1e4)
        P = biggest(tidy(P, 1.6)).simplify(.12)
        return (P, classify(P)) if P.area > least else (None, '')
    R = inscribed(E, wmax, dmax, square=name in ('circle', 'square', 'octagon'))
    if R is None or min(R[2] - R[0], R[3] - R[1]) < 4:
        return footprint('env', E, rng, wmax, dmax, flip, least)
    raw = shape(name, R, E, rng, flip)
    P = biggest(tidy(raw & E, min(1.2, .09 * min(R[2] - R[0], R[3] - R[1]))))
    if P.area < max(least, .4 * raw.area):
        return footprint('env', E, rng, wmax, dmax, flip, least)
    return P.simplify(.04), LABEL[name] if P.area > .9 * raw.area else classify(P)
