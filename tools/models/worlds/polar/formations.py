"""Glacier walls, serac towers, pressure ridges and far peaks. Real relief from seeded noise."""

import math

import numpy as np
from tex import noise3

from .parts import Kit, ice, snow


def lerp(a, b, t):
    return a + (b - a) * t


def noise(x, y, z, seed):
    x, y, z = np.broadcast_arrays(x, y, z)
    return noise3(x.astype(np.float32), y.astype(np.float32), z.astype(np.float32), seed).astype(np.float64)


def ridged(x, y, z, seed):
    return 1 - np.abs(2 * noise(x, y, z, seed) - 1)


def grid(rows, cols):
    """Triangles of a (rows x cols) lattice of vertices laid row by row."""
    out = []
    for j in range(rows - 1):
        for i in range(cols - 1):
            a = j * cols + i
            out += [(a, a + 1, a + cols + 1), (a, a + cols + 1, a + cols)]
    return out


def clip(faces, n, d):
    """Cut a convex solid (a list of (polygon, fresh)) by the plane n.x = d, keeping n.x <= d."""
    out, rim = [], []
    for poly, fresh in faces:
        side = poly @ n - d
        kept = []
        for i in range(len(poly)):
            j = (i + 1) % len(poly)
            if side[i] <= 0:
                kept.append(poly[i])
            if (side[i] <= 0) != (side[j] <= 0):
                p = poly[i] + (poly[j] - poly[i]) * (side[i] / (side[i] - side[j]))
                kept.append(p)
                rim.append(p)
        if len(kept) > 2:
            out.append((np.array(kept), fresh))
    if len(rim) > 2:
        rim = np.array(rim)
        mid = rim.mean(0)
        a = rim[0] - mid
        a /= np.linalg.norm(a)
        b = np.cross(n, a)
        ring = rim[np.argsort(np.arctan2((rim - mid) @ b, (rim - mid) @ a))]
        keep = [p for i, p in enumerate(ring) if np.linalg.norm(p - ring[i - 1]) > 0.05]
        if len(keep) > 2:
            out.append((np.array(keep), True))
    return out


def solid(rng, size, cuts):
    """A block of glacier ice: a box with its corners and edges broken away."""
    w, d, h = np.array(size, float) / 2
    c = np.array([(x, y, z) for x in (-w, w) for y in (-d, d) for z in (-h, h)])
    quads = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
    faces = [(c[list(q)], False) for q in quads]
    for i in range(cuts):
        n = rng.normal(size=3)
        n[2] = abs(n[2]) * (1.4 if i == 0 else 0.6)
        n /= np.linalg.norm(n)
        reach = np.abs(n) @ (w, d, h)
        faces = clip(faces, n, reach * rng.uniform(0.6, 0.84))
    return faces


def turned(yaw, lean_x, lean_y):
    c, s = math.cos(yaw), math.sin(yaw)
    z = np.array(((c, -s, 0), (s, c, 0), (0, 0, 1)))
    c, s = math.cos(lean_x), math.sin(lean_x)
    x = np.array(((1, 0, 0), (0, c, -s), (0, s, c)))
    c, s = math.cos(lean_y), math.sin(lean_y)
    y = np.array(((c, 0, s), (0, 1, 0), (-s, 0, c)))
    return x @ y @ z


def block(k, at, size, turn, levels, seed, cuts=4, cap=True):
    """One broken block: weathered sides in layers, clean blue where it has lately split, and a
    rounded cap of snow on what faces up."""
    rng = np.random.default_rng(seed)
    matrix = turned(*turn)
    at = np.array(at, float)
    faces = [(poly @ matrix.T + at, fresh) for poly, fresh in solid(rng, size, cuts)]
    for poly, fresh in faces:
        mid = poly.mean(0)
        normal = np.cross(poly[1] - poly[0], poly[2] - poly[0])
        normal /= max(np.linalg.norm(normal), 1e-9)
        if normal @ (mid - at) < 0:
            poly, normal = poly[::-1], -normal
        verts = [*poly, mid]
        hub = len(poly)
        tris = [(hub, i, (i + 1) % len(poly)) for i in range(len(poly))]
        for _ in range(levels):
            halves, next_ = {}, []

            def half(i, j):
                key = (min(i, j), max(i, j))
                if key not in halves:
                    halves[key] = len(verts)
                    verts.append((verts[i] + verts[j]) / 2)
                return halves[key]

            for a, b, c in tris:
                ab, bc, ca = half(a, b), half(b, c), half(c, a)
                next_ += [(a, ab, ca), (ab, b, bc), (ca, bc, c), (ab, bc, ca)]
            tris = next_
        v = np.array(verts)
        # One field of displacement over space, so that faces stay joined at their edges. It
        # breaks every plane into facets a few metres across.
        warp = np.stack([noise(v[:, 0] / 3.7, v[:, 1] / 3.7, v[:, 2] / 3.7, seed % 97 + a) - 0.5 for a in (0, 1, 2)], 1)
        bite = noise(v[:, 0] / 9, v[:, 1] / 9, v[:, 2] / 9, seed % 89 + 5) - 0.5
        v = v + warp * min(2.8, 0.26 * min(size)) + normal * (bite * 0.12 * min(size))[:, None]
        # Beds of old snow, a few metres apart and tipped with the block.
        local = (v - at) @ matrix
        bed = ridged(local[:, 0] / 40, local[:, 2] / 2.6, 0.3, seed % 83 + 9)
        depth = np.clip((v[:, 2] + 4) / 34, 0, 1)
        if fresh:
            tint = np.stack([c * (0.68 + 0.36 * depth) for c in (0.56, 0.78, 0.96)], 1)
        else:
            pale = np.clip((bed - 0.55) * 2.6, 0, 1)
            tint = np.stack([lerp(dark, light, pale) * (0.45 + 0.55 * depth) for dark, light in ((0.5, 1.0), (0.66, 1.04), (0.82, 1.08))], 1)
        k.mesh(ice, v, tris, tint)
        if cap and normal[2] > 0.6 and not (k.lod and size[0] < 6):
            snow_cap(k, poly, normal, rng)


def snow_cap(k, poly, normal, rng):
    """Snow lying on a face, rounded over its edges."""
    mid = poly.mean(0)
    across = np.linalg.norm(poly - mid, axis=1).mean()
    if across < 1.6:
        return
    thick = min(1.7, 0.2 * across) * rng.uniform(0.7, 1.15)
    n = len(poly)
    rings = [
        mid + (poly - mid) * 1.04 - (0, 0, 0.45),
        mid + (poly - mid) * 0.93 + normal * thick * 0.6,
        mid + (poly - mid) * 0.55 + normal * thick * 1.0,
    ]
    if k.lod:
        rings = rings[::2]
    verts = [p for ring in rings for p in ring] + [mid + normal * thick * 1.12]
    tris = []
    for j in range(len(rings) - 1):
        for i in range(n):
            a, b = j * n + i, j * n + (i + 1) % n
            tris += [(a, b, b + n), (a, b + n, a + n)]
    last = (len(rings) - 1) * n
    tris += [(len(verts) - 1, last + i, last + (i + 1) % n) for i in range(n)]
    k.mesh(snow, verts, tris, (0.86, 0.9, 0.98))


def tower(k, centre, radius, height, seed):
    """A leaning serac: blocks standing on one another, each a little off the one below."""
    rng = np.random.default_rng(seed)
    lean = rng.uniform(-0.17, 0.17, 2)
    count = 2 if height < 24 else 3 if height < 36 else 4
    z, yaw = -10.0, rng.uniform(0, 3)
    for i in range(count):
        share = (height + 10) / count
        tall = share * (1.22 if i < count - 1 else 1.3)
        wide = radius * (1.95 - 0.3 * i) * rng.uniform(0.85, 1.12)
        # Each stands a little off the one below: ledges, overhangs and a broken outline.
        off = rng.uniform(-0.22, 0.22, 2) * radius * min(i, 2)
        at = (centre[0] + lean[0] * (z + 10) + off[0], centre[1] + lean[1] * (z + 10) + off[1], z + share / 2)
        yaw += rng.uniform(-0.9, 0.9)
        turn = (yaw, -lean[1] + rng.uniform(-0.09, 0.09), lean[0] + rng.uniform(-0.09, 0.09))
        levels = 0 if k.lod else (2 if wide > 13 and i == 0 else 1)
        block(k, at, (wide, wide * rng.uniform(0.6, 0.9), tall), turn, levels, seed * 13 + i, 4 if i < count - 1 else 5, i == count - 1 or i == 1)
        z += share


def fallen(k, centre, reach, count, seed, size=(3.0, 7.5)):
    """What has broken off, lying tipped about the foot."""
    rng = np.random.default_rng(seed)
    for i in range(count if not k.lod else min(2, count)):
        a, far = rng.uniform(0, math.tau), rng.uniform(0.7, 1.15) * reach
        side = rng.uniform(*size)
        at = (centre[0] + math.cos(a) * far, centre[1] + math.sin(a) * far, side * 0.15)
        turn = (rng.uniform(0, 3), rng.uniform(-0.6, 0.6), rng.uniform(-0.6, 0.6))
        block(k, at, (side, side * rng.uniform(0.5, 1), side * rng.uniform(0.45, 0.8)), turn, 0 if k.lod or side < 4.5 else 1, seed * 7 + i, 3)


def serac(name, seed, towers, lod):
    k = Kit(name, lod)
    for i, (x, y, r, h) in enumerate(towers):
        tower(k, (x, y), r, h, seed + i * 7)
    fallen(k, (0, 0), 14, 5, seed + 90)
    return k.build(False)


def calf(lod):
    """Ice broken from a lip: a few tipped blocks, to stand along a crevasse's edge."""
    k = Kit("Calf", lod)
    block(k, (0, 0, 1.6), (7.5, 5.5, 7.0), (0.4, 0.2, -0.12), 0 if lod else 1, 401, 4)
    block(k, (4.6, 2.4, 0.4), (4.4, 3.6, 4.2), (1.3, -0.45, 0.2), 0, 409, 3)
    block(k, (-4.4, -1.6, 0.2), (5.0, 3.0, 3.4), (2.2, 0.15, 0.5), 0, 419, 3)
    return k.build(False)


def ridge(lod):
    """40 m of pressure ridge: floe plates shoved up on end, snow caught on their backs."""
    k = Kit("Ridge", lod)
    rng = np.random.default_rng(311)
    for i in range(7 if lod else 26):
        y = -18 + (i / (6 if lod else 25)) * 36 + rng.uniform(-1.5, 1.5)
        size = (rng.uniform(1.0, 2.2), rng.uniform(4, 9) * (1.6 if lod else 1), rng.uniform(4, 10))
        x = rng.uniform(-3, 3)
        turn = dict(yaw=rng.uniform(-0.5, 0.5), roll=rng.uniform(-0.9, 0.9), pitch=rng.uniform(-0.3, 0.3))
        height = size[2] * 0.3
        k.box(ice, (x, y, height), size, (0.5, 0.62, 0.74), **turn)
        if not lod and i % 2 == 0:
            k.box(snow, (x - 1.5, y + 1, 0.4), (rng.uniform(3, 6), rng.uniform(3, 6), 1.4), (0.8, 0.85, 0.95), yaw=rng.uniform(0, 3))
    return k.build(True, 3.0)


MODULES = [
    ("SeracA", lambda lod: serac("SeracA", 201, [(0, 0, 11, 37), (11, 6, 7, 24), (-10, -6, 6, 16)], lod), True),
    ("SeracB", lambda lod: serac("SeracB", 251, [(-10, 0, 8, 20), (2, 2, 10, 28), (13, -3, 6, 15)], lod), True),
    ("Ridge", ridge, True),
    ("Calf", calf, True),
]
