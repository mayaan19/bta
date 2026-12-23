# 2D drawing of a baked plan, for reviewing a layout without opening the app: python3 planner/preview.py name u0 v0 u1 v1 scale
import glob, pickle, sys, os
import numpy as np
from PIL import Image, ImageDraw
from shapely.affinity import affine_transform
sys.path.insert(0, os.path.dirname(__file__))
from forms import parts
COL = dict(concrete=(176, 172, 163), stone=(196, 190, 178), pavers=(160, 152, 140), brick=(156, 104, 82), asphalt=(78, 80, 84), service=(104, 105, 106), yard=(148, 146, 140), gravel=(172, 164, 146), lawn=(104, 134, 72), bed=(66, 96, 50), sand=(222, 208, 170), dirt=(150, 122, 90), water=(70, 170, 190), court=(70, 110, 150), track=(168, 84, 66), rubber=(92, 128, 150), deck=(150, 122, 92), pitch=(92, 138, 66), granite=(96, 94, 94), apron=(168, 166, 160), runway=(62, 64, 68), taxi=(80, 82, 86))
T = '/tmp/isla/'
G = pickle.load(open(sorted(glob.glob(T + 'geo_*.pkl'), key=os.path.getmtime)[-1], 'rb'))


def draw(D, name, u0, v0, u1, v1, k):
    x0, z0, x1, z1 = u0 * 5 - 2210, v0 * 5 - 3580, u1 * 5 - 2210, v1 * 5 - 3580
    S = 2
    im = Image.new('RGB', (int((x1 - x0) * k * S), int((z1 - z0) * k * S)), (58, 120, 158))
    d = ImageDraw.Draw(im)
    P = lambda c: [((x - x0) * k * S, (z - z0) * k * S) for x, z in c]

    def fill(g, col, hole=None):
        for p in parts(g):
            b = p.bounds
            if b[2] < x0 or b[0] > x1 or b[3] < z0 or b[1] > z1:
                continue
            if p.interiors and hole is None:
                m = Image.new('L', im.size)
                q = ImageDraw.Draw(m)
                q.polygon(P(p.exterior.coords), 255)
                for r in p.interiors:
                    q.polygon(P(r.coords), 0)
                im.paste(col, None, m)
            else:
                d.polygon(P(p.exterior.coords), col)
    fill(G['coast'], (214, 200, 158), 1)
    fill(G['dry'], (124, 140, 82), 1)
    fill(G['corr'], (186, 183, 174))
    fill(G['road'], (66, 68, 72))
    for m, tint, g in D.get('world', []):
        fill(g, COL[m])
    for q in D['plans']:
        for m, tint, ang, kerb, g in q['items']:
            fill(affine_transform(g, q['to']), tuple(int(c * (1 + .05 * (tint - 1))) for c in COL[m]))
        for g, label, up, role in q['plates']:
            w = affine_transform(g, q['to'])
            fill(w, (240, 238, 230) if role not in ('canopy',) else (214, 226, 230))
            for p in parts(w):
                d.line(P(p.exterior.coords), (90, 86, 80), 2)
        for x, y, X, Y, w, c in q['marks']:
            a, b, cc, e, ox, oz = q['to']
            pts = P([(a * x + b * y + ox, cc * x + e * y + oz), (a * X + b * Y + ox, cc * X + e * Y + oz)])
            d.line(pts, (245, 245, 238) if c == 0 else (240, 190, 60), max(1, int(w * k * S)))
    for x, z, r in D.get('trees', []) or [(q['to'][0] * t[0] + q['to'][1] * t[1] + q['to'][4], q['to'][2] * t[0] + q['to'][3] * t[1] + q['to'][5], 2) for q in D['plans'] for t in q['trees']]:
        a, b, r = (x - x0) * k * S, (z - z0) * k * S, r * k * S
        d.ellipse((a - r, b - r, a + r, b + r), (52, 92, 44), (34, 62, 30))
    im.resize((im.width // S, im.height // S), Image.LANCZOS).save(name)


if __name__ == '__main__':
    D = pickle.load(open(T + 'draft.pkl', 'rb'))
    a = sys.argv[1:]
    for i in range(0, len(a), 6):
        draw(D, f'.work/{a[i]}.png', *map(float, a[i + 1:i + 6]))


def contact(D, names, path, half=62, px=300, cols=6):
    """One tile per named establishment, for reviewing every fixed plot at a glance."""
    G2 = [q for q in D['plans'] if q['name']]
    rows = [q for k in names for q in G2 if q['kind'] == k]
    sheet_ = Image.new('RGB', (cols * px, ((len(rows) + cols - 1) // cols) * px))
    for i, q in enumerate(rows):
        xs = [affine_transform(p[0], q['to']) for p in q['plates']] or [affine_transform(p[4], q['to']) for p in q['items']]
        from shapely.ops import unary_union
        c = unary_union(xs).centroid
        h = 95 if q['kind'] in ('hospital', 'school', 'park', 'hotel') else 58 if q['kind'] in ('cinema', 'dealership') else 34 if q['kind'] in ('barber', 'clothing', 'jewellery', 'cafe') else 44
        u, v = (c.x + 2210) / 5, (c.y + 3580) / 5
        draw(D, '.work/_t.png', u - h / 5, v - h / 5, u + h / 5, v + h / 5, px / (2 * h))
        t = Image.open('.work/_t.png').resize((px, px))
        ImageDraw.Draw(t).text((5, 4), f"{q['kind']}: {q['name']}", (255, 255, 0), stroke_width=2, stroke_fill=(0, 0, 0))
        sheet_.paste(t, ((i % cols) * px, (i // cols) * px))
    sheet_.save(path)
