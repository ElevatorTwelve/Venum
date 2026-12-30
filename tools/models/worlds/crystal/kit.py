"""Prism Hollow's kit: fractured near-black rock, giant crystals, natural arches and the mine's steel.

Four shared materials so that instances batch: cy_rock (triplanar in the engine, no UVs), cy_gem
(vertex colour is data: R edge, G height along the crystal, B a number per crystal), cy_metal (box
UVs, 4 m) and cy_glow (atlas). Built +Y forward, +Z up. See src/view/worlds/crystal/kit.ts.
"""

import math

import numpy as np
from common import Model, Part, clear_scene, export, face_normals, join, material, vertex_occlusion
from mathutils import Vector
from tex import noise3

from .textures import ATLAS

rock = material("cy_rock", "1c1b20", 0.0, 0.8)
gem = material("cy_gem", "2a1045", 0.1, 0.15)
metal = material("cy_metal", "3a3d44", 0.6, 0.45)
glowing = material("cy_glow", "101012", 0.2, 0.4)

LIGHT, MID, DARK, BLACK = (1.0, 1.0, 1.0), (0.6, 0.6, 0.62), (0.32, 0.32, 0.35), (0.09, 0.09, 0.1)


def v3(x, y, z):
    return np.array((x, y, z), np.float64)


def fbm3(p, freq, seed, octaves=3):
    q = (p * freq).astype(np.float32) + np.float32(17.3)
    total, weight = 0.0, 0.0
    for i in range(octaves):
        w = 0.55**i
        total = total + noise3(q[:, 0] * 2**i, q[:, 1] * 2**i, q[:, 2] * 2**i, seed + i) * w
        weight += w
    return (total / weight).astype(np.float64)


class Kit:
    def __init__(self, name, lod=0):
        self.name = name
        self.m = Model(lod)
        self.m.name = name
        self.lod = lod
        self.rng = np.random.default_rng(sum(map(ord, name)) * 13 + 5)

    def _done(self, part, tint):
        part.tint = tint
        return part

    def box(self, mat, centre, size, tint=LIGHT, bevel=0.0, **turn):
        return self._done(self.m.box("b", mat, centre, size, bevel=bevel, **turn), tint)

    def prism(self, mat, profile, y0, y1, tint=LIGHT, bevel=0.0):
        sections = [[Vector((x, y, z)) for x, z in profile] for y in (y0, y1)]
        return self._done(self.m.rings("p", mat, sections, bevel=bevel), tint)

    def beam(self, mat, a, b, w, h=None, tint=LIGHT):
        a, b = Vector(a), Vector(b)
        d = (b - a).normalized()
        u = d.cross(Vector((0, 0, 1))).normalized() if abs(d.z) < 0.99 else d.orthogonal().normalized()
        v = d.cross(u)
        h = h or w
        ring = [(-w / 2, -h / 2), (w / 2, -h / 2), (w / 2, h / 2), (-w / 2, h / 2)]
        return self._done(self.m.rings("s", mat, [[p + u * x + v * y for x, y in ring] for p in (a, b)]), tint)

    def tube(self, mat, points, radius, n=6, tint=LIGHT, samples=1):
        return self._done(self.m.tube("u", mat, points, radius, n, samples), tint)

    def lamp(self, region, centre, size, **turn):
        part = self.m.box("g", glowing, centre, size, **turn)
        u0, v0, u1, v1 = ATLAS[region]
        part.uv = np.tile(np.array(((u0 + u1) / 2, (v0 + v1) / 2)), (len(part.t), 3, 1))
        part.tint = LIGHT
        return part

    def panel(self, region, centre, right, up, size, repeat=1.0):
        c, r, u = Vector(centre), Vector(right).normalized(), Vector(up).normalized()
        w, h = size[0] / 2, size[1] / 2
        quad = [c - r * w - u * h, c + r * w - u * h, c + r * w + u * h, c - r * w + u * h]
        part = self.m.add("sg", glowing, quad, [(0, 1, 2, 3)])
        u0, v0, u1, v1 = ATLAS[region]
        at = np.array([[(v - quad[0]).dot(r) / (2 * w), (v - quad[0]).dot(u) / (2 * h)] for v in map(Vector, part.v)])
        inset = np.array((2 / 512, 2 / 512))
        uv = at * (np.array((u1 - u0, v1 - v0)) - 2 * inset) * (repeat, 1) + (u0, v0) + inset
        part.uv = uv[part.t]
        n, _ = face_normals(part.v, part.t)
        front = np.array(r.cross(u))
        for f in np.nonzero(n @ front < 0)[0]:
            part.t[f] = part.t[f][::-1]
            part.uv[f] = part.uv[f][::-1]
        part.tint = LIGHT
        return part

    # Rock -------------------------------------------------------------------------------------

    def rock(self, levels, n=24, rough=0.3, freq=0.12, cuts=0, depth=0.22, tint=MID, strata=0.0, squash=None):
        """A closed lump lofted through `levels` of (z, rx, ry, cx, cy), pushed about by noise and
        then broken by planes, which leave the flat faces and sharp arrises of fractured stone."""
        rng = self.rng
        n = max(7, n // 2) if self.lod else n
        zs = np.array([l[0] for l in levels], float)
        if self.lod and len(levels) > 4:
            keep = sorted({0, len(levels) - 1, *range(0, len(levels), 2)})
            levels = [levels[i] for i in keep]
            zs = np.array([l[0] for l in levels], float)
        phase = rng.uniform(0, math.tau)
        rings = []
        for z, rx, ry, cx, cy in levels:
            a = np.arange(n) * math.tau / n + phase + rng.uniform(-0.25, 0.25, n) * math.tau / n
            rings.append(np.stack((cx + np.cos(a) * rx, cy + np.sin(a) * ry, np.full(n, z)), 1))
        v = np.concatenate(rings)
        centre = np.concatenate([np.tile((l[3], l[4], l[0]), (n, 1)) for l in levels])
        out = v - centre
        seed = int(rng.integers(1, 9999))
        push = (fbm3(v, freq, seed) - 0.5) * 2 * rough
        push += (fbm3(v, freq * 3.7, seed + 7, 2) - 0.5) * rough * 0.7
        if strata:
            push += strata * np.sin(v[:, 2] * 0.55 + fbm3(v, freq, seed + 3) * 5) * 0.5
        v = centre + out * (1 + push)[:, None]
        v[:, 2] += (fbm3(v, freq * 1.9, seed + 11) - 0.5) * rough * np.abs(np.gradient(zs)).mean() * 0.8
        size = max(max(l[1], l[2]) for l in levels)
        for _ in range(cuts if not self.lod else cuts // 2):
            a = rng.uniform(0, math.tau)
            d = v3(math.cos(a), math.sin(a), rng.uniform(-0.45, 0.45))
            d /= np.linalg.norm(d)
            # Cut near one level, so that a face breaks a part of the mass and not all of it.
            h = rng.uniform(zs[0], zs[-1])
            span = (zs[-1] - zs[0]) * rng.uniform(0.18, 0.5)
            reach = np.clip(1 - np.abs(v[:, 2] - h) / span, 0, 1)
            local = reach > 0.02
            if not local.any():
                continue
            s = (v - centre) @ d
            limit = np.percentile(s[local], 100) - size * depth * rng.uniform(0.4, 1.0)
            over = np.clip(s - limit, 0, None) * np.clip(reach * 3, 0, 1)
            v -= d * over[:, None] * 0.93
        if squash:
            v = squash(v)
        sections = [[Vector(p) for p in v[i * n : (i + 1) * n]] for i in range(len(levels))]
        return self._done(self.m.rings("r", rock, sections), tint)

    def boulder(self, at, size, tint=MID, cuts=7, n=12):
        x, y, z = at
        sx, sy, sz = size
        rng = self.rng
        levels = []
        for t, s in ((0, 0.55), (0.18, 0.92), (0.45, 1.0), (0.72, 0.82), (1.0, 0.36)):
            levels.append((z + t * sz, sx / 2 * s, sy / 2 * s, x + rng.uniform(-0.08, 0.08) * sx, y + rng.uniform(-0.08, 0.08) * sy))
        return self.rock(levels, n=n, rough=0.3, freq=1.6 / max(sx, sy), cuts=cuts, depth=0.4, tint=tint)

    # Crystal ----------------------------------------------------------------------------------

    def crystal(self, base, axis, length, radius, sides=6, tip=0.24, waist=1.08, growth=0):
        """A closed prism with a stepped, chipped termination. Its corners wander from station to
        station, so that every side is broken into facets that take the light each their own way,
        and its arrises are cut as narrow faces of their own, never more than a hand wide.
        Colour: (arris, height along it, a number of its own)."""
        rng = self.rng
        base, axis = np.array(base, float), np.array(axis, float)
        axis /= np.linalg.norm(axis)
        u = np.cross(axis, (0, 0, 1) if abs(axis[2]) < 0.9 else (1, 0, 0))
        u /= np.linalg.norm(u)
        w = np.cross(axis, u)
        number = float(rng.uniform(0, 1))
        turn = rng.uniform(0, math.tau)
        angles = [turn + i * math.tau / sides + rng.uniform(-0.2, 0.2) for i in range(sides)]
        radii = [radius * rng.uniform(0.76, 1.2) for _ in range(sides)]
        bevel = 0.0 if self.lod else min(0.022, 0.12 / radius)
        shoulder = length * (1 - tip * rng.uniform(0.75, 1.25))
        slope = rng.uniform(-0.45, 0.45, 2) * radius
        head = length - shoulder
        stations = [(0.0, 0.86), (shoulder * 0.24, waist * 1.03), (shoulder * 0.47, waist * 0.98),
                    (shoulder * 0.71, waist), (shoulder, 0.94)]
        if not self.lod and radius > 0.6:
            # A chip and a ledge in the termination.
            stations += [(shoulder + head * 0.34, 0.66), (shoulder + head * 0.37, 0.5)]
        if self.lod:
            stations = [stations[0], stations[4]]

        def corner(i, z, scale, wander):
            lean = math.cos(angles[i]) * slope[0] + math.sin(angles[i]) * slope[1] if z > 0 else 0
            return (base + axis * (z + lean * min(1, z / max(shoulder, 1e-3)))
                    + (u * math.cos(angles[i]) + w * math.sin(angles[i])) * radii[i] * scale * wander)

        rows = []
        for row_at, (z, s) in enumerate(stations):
            ragged = head * 0.16 if row_at >= 5 else 0
            ring = [corner(i, z + rng.uniform(-ragged, ragged), s, rng.uniform(0.9, 1.09) if row_at else 1) for i in range(sides)]
            row = []
            for i in range(sides):
                p, before, after = ring[i], ring[i - 1], ring[(i + 1) % sides]
                row.append((p + (before - p) * bevel, p + (after - p) * bevel) if bevel else (p, p))
            rows.append(row)
        apex = base + axis * length + (u * rng.uniform(-0.45, 0.45) + w * rng.uniform(-0.45, 0.45)) * radius
        plain, edges = [], []
        for low, high in zip(rows, rows[1:]):
            for i in range(sides):
                j = (i + 1) % sides
                plain.append((low[i][1], low[j][0], high[j][0], high[i][1]))
                if bevel:
                    edges.append((low[i][0], low[i][1], high[i][1], high[i][0]))
        top = rows[-1]
        for i in range(sides):
            j = (i + 1) % sides
            plain.append((top[i][1], top[j][0], apex))
            if bevel:
                edges.append((top[i][0], top[i][1], apex))
        plain.append(tuple(p for i in reversed(range(sides)) for p in (rows[0][i][1], rows[0][i][0])[: 2 if bevel else 1]))

        def add(faces, edge):
            verts, tris, index = [], [], {}
            for face in faces:
                ids = []
                for p in face:
                    key = tuple(np.round(p, 4))
                    if key not in index:
                        index[key] = len(verts)
                        verts.append(p)
                    ids.append(index[key])
                for k in range(1, len(ids) - 1):
                    tris.append((ids[0], ids[k], ids[k + 1]))
            part = Part("x", gem, verts, tris, [False] * len(tris), False)
            h = np.clip((part.v - base) @ axis / length, 0, 1)
            part.tint = np.stack((np.full(part.t.shape, edge), h[part.t], np.full(part.t.shape, number)), 2)
            self.m.parts.append(part)

        add(plain, 0.0)
        if edges:
            add(edges, 1.0)
        # Second growth standing out of the faces: what gives a big prism its size.
        for _ in range(0 if self.lod else growth):
            a = rng.uniform(0, math.tau)
            z = rng.uniform(0.04, 0.82) ** 1.4 * shoulder
            out = u * math.cos(a) + w * math.sin(a)
            long = radius * rng.uniform(0.6, 1.9)
            self.crystal(base + axis * z + out * radius * 0.82, axis * rng.uniform(0.7, 1.4) + out * rng.uniform(0.35, 0.8),
                         long, long * rng.uniform(0.09, 0.15), 5, 0.26)

    def druse(self, at, count, length, radius, spread, lean=0.6, up=(0, 0, 1)):
        """A clump of crystals growing out of one root."""
        rng = self.rng
        at, up = np.array(at, float), np.array(up, float)
        up /= np.linalg.norm(up)
        for i in range(count if not self.lod else max(2, count // 2)):
            off = rng.uniform(-1, 1, 3) * spread
            off -= up * (off @ up)
            direction = up + off / max(spread, 1e-3) * lean + rng.uniform(-0.15, 0.15, 3)
            k = 1.0 if i == 0 else rng.uniform(0.28, 0.7)
            self.crystal(at + off * 0.6 - up * radius * 0.6, direction, length * k, radius * (0.45 + 0.55 * k))

    # Finishing ------------------------------------------------------------------------------

    def project(self):
        for part in self.m.parts:
            if part.mat == glowing:
                continue
            uv = np.zeros((len(part.t), 3, 2))
            if part.mat == metal:
                n, _ = face_normals(part.v, part.t)
                for f, tri in enumerate(part.t):
                    p = part.v[tri]
                    nx, ny, nz = n[f]
                    if abs(nz) > 0.7:
                        uv[f] = p[:, :2] / 4
                    else:
                        tangent = np.array((-ny, nx)) / max(1e-9, math.hypot(nx, ny))
                        uv[f, :, 0] = p[:, :2] @ tangent / 4
                        uv[f, :, 1] = p[:, 2] / 4
            part.uv = uv

    def build(self, occlude=True, reach=2.0):
        self.project()
        shade = vertex_occlusion(self.m, reach=reach, strength=0.75) if occlude and self.lod == 0 else None

        def colour(part):
            if shade and part.mat in (rock, metal):
                return shade(part)
            return np.ones((len(part.t), 3))

        obj = join(self.m, self.name, None, occlusion=colour)
        data = obj.data.color_attributes["AO"].data
        rgba = np.empty(len(data) * 4, np.float32)
        data.foreach_get("color", rgba)
        tint = []
        for p in self.m.parts:
            t = p.tint
            tint.append(t.reshape(-1, 3) if isinstance(t, np.ndarray) else np.tile(t, (len(p.t) * 3, 1)))
        rgba.reshape(-1, 4)[:, :3] *= np.concatenate(tint)
        data.foreach_set("color", rgba)
        print(self.name, len(obj.data.polygons), "triangles")
        return obj


def mirror(k):
    for part in k.m.parts:
        part.v[:, 0] *= -1
        part.t = part.t[:, ::-1].copy()
        if hasattr(part, "uv"):
            part.uv = part.uv[:, ::-1].copy()
        if isinstance(part.tint, np.ndarray):
            part.tint = part.tint[:, ::-1].copy()


# Cavern rock -----------------------------------------------------------------------------------


def pillar(name, seed):
    def make(lod):
        """A column from floor to roof, 112 m tall and 60 through: trunks grown into one another,
        flared at foot and head, darkening into the roof's black. Scaled to fit where it stands."""
        k = Kit(name, lod)
        rng = k.rng
        for _ in range(seed):
            rng.random()
        count = 15
        for trunk in range(3):
            a = trunk * math.tau / 3 + rng.uniform(-0.5, 0.5)
            off = 0 if trunk == 0 else 17
            thick = 21 if trunk == 0 else rng.uniform(11, 14)
            lean = rng.uniform(-5, 5, 2)
            levels = []
            for i in range(count):
                t = i / (count - 1)
                waist = 0.7 + 0.3 * abs(2 * t - 1) ** 1.6 + 1.3 * max(0, t - 0.8) * 2.5 + 0.8 * max(0, 0.18 - t) * 3
                r = thick * waist * rng.uniform(0.82, 1.18)
                sway = math.sin(t * math.pi)
                spread = off * (1 + 0.25 * abs(2 * t - 1))
                levels.append((-6 + t * 112, r, r * rng.uniform(0.75, 1.05), math.cos(a) * spread + lean[0] * sway,
                               math.sin(a) * spread + lean[1] * sway))
            k.rock(levels, n=26 if trunk == 0 else 16, rough=0.3, freq=0.08, cuts=18 if trunk == 0 else 9, depth=0.4, strata=0.16)
        for part in k.m.parts:
            part.tint = np.array(part.tint) * np.clip((96 - part.v[part.t][:, :, 2:]) / 45, 0.1, 1)
        return k.build(True, 8.0)

    return make


def stalagmite(name, seed, fallen=True):
    def make(lod):
        """34 m of dripstone and broken rock. Turned over, it hangs."""
        k = Kit(name, lod)
        rng = k.rng
        for _ in range(seed * 3):
            rng.random()

        def spike(x, y, height, base):
            count = 9
            levels = []
            drift = rng.uniform(-0.08, 0.08, 2) * height
            for i in range(count):
                t = i / (count - 1)
                r = base * ((1 - t) ** 1.25 * rng.uniform(0.82, 1.18) + 0.07)
                levels.append((-4 + t * (height + 4), r, r * rng.uniform(0.75, 1.1), x + drift[0] * t * t, y + drift[1] * t * t))
            k.rock(levels, n=16, rough=0.26, freq=0.25, cuts=10, depth=0.3, strata=0.14)

        spike(0, 0, 34, 7.5)
        for i in range(2 + seed % 3):
            a = rng.uniform(0, math.tau)
            spike(math.cos(a) * 7, math.sin(a) * 7, rng.uniform(9, 20), rng.uniform(2.6, 4.6))
        for i in range((8 if not lod else 3) if fallen else 0):
            a, d = rng.uniform(0, math.tau), rng.uniform(5, 11)
            s = rng.uniform(2, 5)
            k.boulder((math.cos(a) * d, math.sin(a) * d, -2), (s, s * rng.uniform(0.6, 1.3), s * 0.8), DARK)
        if not fallen:
            # Hung from the roof it fades into the roof's own black toward its root.
            for part in k.m.parts:
                part.tint = np.array(part.tint) * np.clip(part.v[part.t][:, :, 2:] / 26, 0.06, 1)
        return k.build(True, 3.0)

    return make


def rubble(name, seed):
    def make(lod):
        """A heap of broken blocks, about 14 m across."""
        k = Kit(name, lod)
        rng = k.rng
        for _ in range(seed * 5):
            rng.random()
        k.boulder((0, 0, -1.5), (9, 8, 6 + seed), MID, 9, 16)
        for i in range(11 if not lod else 4):
            a, d = rng.uniform(0, math.tau), rng.uniform(3, 8)
            s = rng.uniform(1.4, 5.0)
            k.boulder((math.cos(a) * d, math.sin(a) * d, -0.8), (s, s * rng.uniform(0.6, 1.4), s * rng.uniform(0.5, 1.0)), MID if i % 3 else DARK)
        return k.build(True, 2.0)

    return make


def wall(name, seed):
    def make(lod):
        """64 m of canyon wall along Y, its broken face toward -X, from 34 m under the deck to
        about 34 m over it: ledges, chimneys and jutting blocks, closed behind."""
        k = Kit(name, lod)
        rng = k.rng
        for _ in range(seed * 7):
            rng.random()
        # Each station is one cross section; the face is stepped in bands.
        stations = 39 if not lod else 9
        heights = np.array((-34, -27, -20, -14, -9, -5, -2, 1, 3, 6, 8, 11, 13, 16, 19, 22, 25, 28, 31, 36), float)
        if lod:
            heights = heights[[0, 4, 8, 12, 16, 19]]
        band = np.interp(heights, (-34, -9, -2, 3, 13, 19, 31, 36), (0.5, 1.6, 0.2, 1.4, 0.0, 2.4, 0.6, 4.0))
        band = band + rng.uniform(-0.8, 0.8, len(heights))
        crest = rng.uniform(0, 6.28, 3)
        sections = []
        for s in range(stations):
            y = -34 + 68 * s / (stations - 1)
            lift = 1 + 0.2 * math.sin(y * 0.09 + crest[0]) + 0.13 * math.sin(y * 0.23 + crest[1]) + rng.uniform(-0.07, 0.07)
            face = [(band[i], y, z * (lift if z > 8 else 1)) for i, z in enumerate(heights)]
            back = [(11 + rng.uniform(-2, 2), y, face[-1][2] - 2), (17, y, 10), (18, y, -34)]
            sections.append(face + back)
        v = np.array(sections, float)
        shape = v.shape
        p = v.reshape(-1, 3)
        front = np.tile(np.arange(shape[1]) < len(heights), shape[0])
        push = (fbm3(p, 0.11, 40 + seed) - 0.5) * 7 + (fbm3(p, 0.34, 50 + seed, 2) - 0.5) * 3.2
        push += (fbm3(p, 0.8, 55 + seed, 2) - 0.5) * 1.3
        # Chimneys and ribs: the face folds in and out along its length.
        push += np.abs(((p[:, 1] * 0.085 + fbm3(p, 0.05, 60 + seed) * 2.4) % 1) - 0.5) * 6 - 1.5
        p[:, 0] += push * front
        p[:, 2] += (fbm3(p, 0.2, 70 + seed) - 0.5) * 3 * front
        # Fracture faces.
        for _ in range(34 if not lod else 8):
            yc, zc = rng.uniform(-30, 30), rng.uniform(-14, 30)
            ry, rz = rng.uniform(4, 11), rng.uniform(3, 10)
            d = v3(-1, rng.uniform(-0.6, 0.6), rng.uniform(-0.5, 0.5))
            d /= np.linalg.norm(d)
            reach = np.clip(2 - 2 * np.maximum(np.abs(p[:, 1] - yc) / ry, np.abs(p[:, 2] - zc) / rz), 0, 1) * front
            inside = reach > 0.5
            if not inside.any():
                continue
            s = p @ d
            limit = np.median(s[inside]) + rng.uniform(-0.4, 1.4)
            over = s - limit
            p -= d * (np.clip(over, -1.2, None) * reach * 0.9)[:, None]
        v = p.reshape(shape)
        k._done(k.m.rings("w", rock, [[Vector(q) for q in ring] for ring in v]), MID)
        # Blocks standing proud of the face and lying on the ledges.
        for i in range(14 if not lod else 3):
            y, z = rng.uniform(-30, 30), rng.uniform(-20, 24)
            s = rng.uniform(2.5, 7)
            k.boulder((rng.uniform(1.5, 4.5), y, z), (s * 0.8, s, s * rng.uniform(0.7, 1.7)), MID if i % 3 else DARK)
        return k.build(True, 4.0)

    return make


def arch(name, seed):
    def make(lod):
        """A natural bridge over the road: clear inside |x| <= 16 and 12 m up, 10 to 16 m deep."""
        k = Kit(name, lod)
        rng = k.rng
        for _ in range(seed * 11):
            rng.random()
        steps = 31 if not lod else 9
        ring = 18 if not lod else 7
        sections = []
        for i in range(steps):
            t = i / (steps - 1)
            a = math.pi * t
            # The inner curve of the arch, squared off to keep the corners clear.
            cx, cz = -math.cos(a), math.sin(a)
            x = math.copysign(abs(cx) ** 0.6, cx) * 21
            z = cz**0.55 * 17 if cz > 0 else 0
            if i in (0, steps - 1):
                z = -30
            out = v3(x, 0, max(z, 0) * 1.2 + 0.001)
            out /= np.linalg.norm(out)
            thick = 4.0 + 4.0 * abs(cx) ** 2 + rng.uniform(-0.6, 1.8)
            deep = 5.5 + 3 * abs(cx) + rng.uniform(-1.2, 1.2)
            section = []
            for j in range(ring):
                b = j / ring * math.tau
                radial = (math.cos(b) * 0.5 + 0.5) * thick * 2
                p = v3(x, math.sin(b) * deep + math.sin(t * 7 + seed) * 2, z) + out * radial
                section.append(p)
            sections.append(section)
        v = np.array(sections)
        shape = v.shape
        p = v.reshape(-1, 3)
        noise = np.stack([fbm3(p, 0.16, 80 + seed + i) - 0.5 for i in range(3)], 1)
        inner = np.tile(np.cos(np.arange(ring) / ring * math.tau) < 0.2, steps)
        p += noise * np.where(inner, 2.4, 6.0)[:, None]
        v = p.reshape(shape)
        k._done(k.m.rings("a", rock, [[Vector(q) for q in r] for r in v]), MID)
        for i in range(16 if not lod else 5):
            a = rng.uniform(0.15, math.pi - 0.15)
            cx, cz = -math.cos(a), math.sin(a)
            x = math.copysign(abs(cx) ** 0.6, cx) * 24
            z = cz**0.55 * 22
            s = rng.uniform(3, 7)
            if i % 3 == 0 and z > 17:
                # Dripstone under the span, clear of the road's height.
                k.rock([(z - 2, 1.6, 1.6, x, 0), (z - 5, 0.9, 0.9, x, 0), (max(12.8, z - 9), 0.15, 0.15, x, 0)][::-1], n=8, cuts=2, tint=DARK)
            else:
                k.boulder((x, rng.uniform(-4, 4), z - s / 3), (s, s, s * 0.9), MID if i % 2 else DARK)
        return k.build(True, 4.0)

    return make


# Crystals ------------------------------------------------------------------------------------


def cluster(name, seed, main, lean):
    def make(lod):
        """A big cluster on its root of rock."""
        k = Kit(name, lod)
        rng = k.rng
        for _ in range(seed * 13):
            rng.random()
        k.boulder((0, 0, -3), (16, 14, 7), DARK, 9, 18)
        for i in range(5 if not lod else 2):
            a = rng.uniform(0, math.tau)
            k.boulder((math.cos(a) * 8, math.sin(a) * 8, -3), (rng.uniform(5, 9), rng.uniform(4, 8), rng.uniform(3, 6)), DARK)
        k.druse((0, 0, 3), 9, main, main * 0.11, 5.0, lean)
        k.druse((5, -3, 2), 5, main * 0.45, main * 0.055, 2.5, lean, (0.6, -0.3, 1))
        k.druse((-5, 2, 2), 5, main * 0.38, main * 0.05, 2.5, lean, (-0.7, 0.2, 1))
        return k.build(True, 3.0)

    return make


def shards(lod):
    """A small clump for ledges and the foot of the rail, 3 m."""
    k = Kit("Shards", lod)
    k.boulder((0, 0, -0.8), (3.2, 2.8, 1.5), DARK)
    k.druse((0, 0, 0.4), 7, 3.6, 0.42, 0.9, 0.8)
    return k.build(False)


def heart(lod):
    """The one monument: a single crystal 250 m tall and 60 m through, split into a crown of three
    unequal blades, two great attendants leaning from its foot, on a mound of broken rock."""
    k = Kit("Heart", lod)
    rng = k.rng
    k.rock([(-8, 76, 70, 0, 0), (8, 62, 58, 0, 0), (22, 46, 42, 0, 0), (36, 32, 30, 0, 0), (46, 16, 15, 0, 0)],
           n=48, rough=0.32, freq=0.06, cuts=24, depth=0.32, tint=MID)
    k.crystal((0, 0, 16), (0.02, 0.0, 1), 176, 29, 7, 0.12, 1.02, 26)
    # The crown.
    k.crystal((-9, 2, 140), (-0.07, 0.01, 1), 128, 14, 6, 0.3, 1.03, 8)
    k.crystal((11, -6, 146), (0.13, -0.06, 1), 90, 10.5, 6, 0.3, 1.03, 6)
    k.crystal((3, 12, 138), (0.05, 0.2, 1), 58, 8, 5, 0.34)
    k.crystal((30, -8, 14), (0.42, -0.1, 1), 132, 12, 6, 0.2, 1.05, 10)
    k.crystal((-27, 10, 14), (-0.34, 0.14, 1), 104, 11, 6, 0.2, 1.05, 8)
    k.crystal((-6, -28, 16), (-0.1, -0.6, 1), 66, 7.5, 6, 0.26, 1.05, 4)
    for i in range(16):
        a = i / 16 * math.tau + rng.uniform(-0.2, 0.2)
        d = rng.uniform(32, 52)
        length = rng.uniform(14, 46)
        k.crystal((math.cos(a) * d, math.sin(a) * d, 12), (math.cos(a) * rng.uniform(0.4, 1.0), math.sin(a) * rng.uniform(0.4, 1.0), 1),
                  length, length * 0.09 + 0.8, 6, 0.3)
    for i in range(18 if not lod else 6):
        a, d = i / 18 * math.tau + rng.uniform(-0.2, 0.2), rng.uniform(48, 70)
        s = rng.uniform(10, 24)
        k.boulder((math.cos(a) * d, math.sin(a) * d, -6), (s, s * rng.uniform(0.7, 1.2), s * rng.uniform(0.6, 1.3)), DARK, 8, 14)
    return k.build(True, 9.0)


def stumps(lod):
    """A spire that has broken: thick stubs with torn heads among their own splinters."""
    k = Kit("Stumps", lod)
    rng = k.rng
    k.boulder((0, 0, -5), (42, 38, 14), DARK, 11, 20)
    for x, y, long, r in ((0, 0, 30, 9), (13, -6, 18, 6), (-11, 7, 22, 6.5), (-5, -13, 11, 4.5)):
        k.crystal((x, y, 1), (x * 0.014, y * 0.014, 1), long, r, 6, 0.07, 1.0, 5)
    for i in range(14 if not lod else 5):
        a, d = rng.uniform(0, math.tau), rng.uniform(14, 28)
        long = rng.uniform(4, 13)
        k.crystal((math.cos(a) * d, math.sin(a) * d, 0.5), (rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(0.05, 0.3)), long, long * 0.11, 6, 0.3)
    return k.build(True, 4.0)


def prone(lod):
    """A fallen prism, 110 m of it, snapped in two across a heap."""
    k = Kit("Prone", lod)
    k.boulder((0, 0, -6), (34, 30, 20), DARK, 10, 20)
    k.boulder((48, 6, -6), (30, 26, 14), DARK, 9, 16)
    k.crystal((-30, -2, 4), (1, 0.05, 0.19), 70, 8.5, 6, 0.08, 1.0, 12)
    k.crystal((48, 3, 13), (1, 0.16, -0.14), 46, 7.5, 6, 0.3, 1.0, 8)
    k.druse((-24, 12, 0), 5, 15, 2.0, 4, 0.8)
    return k.build(True, 4.0)


def geode_rib(lod):
    """A broken ring of rock lined with crystals that point inward, for the geode gallery and the
    landmark's approaches: clear inside |x| <= 13 and 11 m up, 9 m deep."""
    k = Kit("GeodeRib", lod)
    rng = k.rng
    steps = 25 if not lod else 11
    ring = 10 if not lod else 6
    sections = []
    for i in range(steps):
        a = math.radians(-22 + 224 * i / (steps - 1))
        out = v3(math.cos(a), 0, math.sin(a))
        inner = 17.5 + rng.uniform(-0.8, 0.8)
        thick = 4.2 + rng.uniform(-1, 2)
        section = []
        for j in range(ring):
            b = j / ring * math.tau
            p = out * (inner + (math.cos(b) * 0.5 + 0.5) * thick)
            section.append(p + v3(0, math.sin(b) * (3.8 + rng.uniform(-0.8, 0.8)), 3.0 + rng.uniform(-0.5, 0.5)))
        sections.append(section)
    k._done(k.m.rings("g", rock, [[Vector(q) for q in r] for r in sections]), MID)
    for i in range(15):
        a = math.radians(8 + 164 * i / 14 + rng.uniform(-4, 4))
        at = v3(math.cos(a) * 18.4, rng.uniform(-2, 2), math.sin(a) * 18.4 + 3)
        inward = -v3(math.cos(a), rng.uniform(-0.5, 0.5), math.sin(a))
        length = rng.uniform(2.2, 5.0)
        k.crystal(at, inward, length, length * 0.14 + 0.15, 6, 0.3)
        if i % 2:
            k.crystal(at + v3(0, 1.2, 0), inward + rng.uniform(-0.5, 0.5, 3), length * 0.55, length * 0.09, 5, 0.3)
    for i in range(9 if not lod else 3):
        a = math.radians(rng.uniform(5, 175))
        s = rng.uniform(3, 6)
        k.boulder((math.cos(a) * 22.5, rng.uniform(-3, 3), math.sin(a) * 22.5 + 2), (s, s, s), DARK)
    return k.build(True, 3.0)


# Track furniture -----------------------------------------------------------------------------


def barrier(lod, side=1):
    """4 m of rail: a cast steel wall with a hooded chevron panel. `side` 1 has the road on -X."""
    name = "Barrier" if side > 0 else "BarrierLeft"
    k = Kit(name, lod)
    body = [(-0.2, 0), (0.42, 0), (0.46, 0.8), (0.26, 1.12), (-0.04, 1.2), (-0.16, 1.04), (-0.08, 0.88), (-0.1, 0.3), (-0.2, 0.2)]
    if lod:
        k.prism(metal, [(-0.16, 0), (0.44, 0), (0.44, 1.16), (-0.16, 1.16)], -2, 2, DARK)
        k.panel("chevron", (-0.17, 0, 0.58), (0, -1, 0), (0, 0, 1), (2.6, 0.46))
    else:
        k.prism(metal, body, -1.95, 1.95, MID, bevel=0.018)
        for y in (-1.9, 1.9):
            k.prism(metal, [(-0.25, 0), (0.5, 0), (0.52, 0.84), (0.29, 1.2), (-0.05, 1.28), (-0.21, 1.08), (-0.13, 0.32), (-0.25, 0.22)], y - 0.09, y + 0.09, DARK, bevel=0.012)
        k.box(metal, (-0.1, 0, 0.58), (0.08, 2.8, 0.6), BLACK)
        k.panel("chevron", (-0.146, 0, 0.58), (0, -1, 0), (0, 0, 1), (2.6, 0.46))
        k.box(metal, (-0.16, 0, 0.9), (0.18, 3.0, 0.06), DARK, bevel=0.012)
        k.lamp("dim", (-0.208, 0, 0.11), (0.02, 1.2, 0.035))
        for i in range(5):
            k.box(metal, (0.54, -1.4 + i * 0.7, 0.5), (0.2, 0.12, 0.9), DARK)
        k.tube(metal, [(0.2, -2, 1.3), (0.2, 2, 1.3)], 0.07, 6, MID)
        for y in (-1.35, 1.35):
            k.box(metal, (0.2, y, 1.22), (0.16, 0.12, 0.12), DARK)
    if side < 0:
        k.project()
        mirror(k)
        shade = vertex_occlusion(k.m, reach=0.5, strength=0.75)
        obj = join(k.m, k.name, None, occlusion=lambda p: shade(p) if p.mat == metal and not lod else np.ones((len(p.t), 3)))
        tint_(k, obj)
        return obj
    return k.build(True, 0.5)


def tint_(k, obj):
    data = obj.data.color_attributes["AO"].data
    rgba = np.empty(len(data) * 4, np.float32)
    data.foreach_get("color", rgba)
    rgba.reshape(-1, 4)[:, :3] *= np.concatenate([np.tile(p.tint, (len(p.t) * 3, 1)) for p in k.m.parts])
    data.foreach_set("color", rgba)


def kerb(lod):
    """4 m of the deck's edge: a steel drain grating with a faint violet strip beneath."""
    k = Kit("Kerb", lod)
    k.box(metal, (0.36, 0, 0.03), (0.16, 4, 0.1), DARK, bevel=0.012)
    k.box(metal, (-0.02, 0, -0.045), (0.6, 4, 0.03), BLACK)
    k.lamp("dim", (0.2, 0, -0.022), (0.03, 3.9, 0.012))
    k.box(metal, (-0.34, 0, 0.015), (0.06, 4, 0.05), MID, bevel=0.008)
    for i in range(16):
        k.box(metal, (-0.02, -1.9 + i * 0.253, 0.012), (0.58, 0.14, 0.022), DARK)
    return k.build(False)


def truss(k, x0, x1, z0, z1, depth, bays, chord=0.34, brace=0.18):
    for y in (-depth / 2, depth / 2):
        for z in (z0, z1):
            k.beam(metal, (x0, y, z), (x1, y, z), chord, tint=MID)
    for i in range(bays + 1):
        x = x0 + (x1 - x0) * i / bays
        for y in (-depth / 2, depth / 2):
            k.beam(metal, (x, y, z0), (x, y, z1), brace, tint=MID)
        for z in (z0, z1):
            k.beam(metal, (x, -depth / 2, z), (x, depth / 2, z), brace, tint=DARK)
        if i < bays:
            n = x0 + (x1 - x0) * (i + 1) / bays
            a, b = (z0, z1) if i % 2 else (z1, z0)
            for y in (-depth / 2, depth / 2):
                k.beam(metal, (x, y, a), (n, y, b), brace * 0.8, tint=LIGHT)


def tower(k, x, y, z0, z1, wide, bays):
    """A braced square lattice."""
    h = wide / 2
    for sx in (-h, h):
        for sy in (-h, h):
            k.beam(metal, (x + sx, y + sy, z0), (x + sx * 0.7, y + sy * 0.7, z1), wide * 0.09, tint=MID)
    for i in range(bays):
        a, b = z0 + (z1 - z0) * i / bays, z0 + (z1 - z0) * (i + 1) / bays
        ha = h * (1 - 0.3 * i / bays)
        hb = h * (1 - 0.3 * (i + 1) / bays)
        for s in (-1, 1):
            k.beam(metal, (x - ha, y + s * ha, a), (x + hb, y + s * hb, b), wide * 0.04, tint=DARK)
            k.beam(metal, (x + s * ha, y - ha, a), (x + s * hb, y + hb, b), wide * 0.04, tint=DARK)
            k.beam(metal, (x - hb, y + s * hb, b), (x + hb, y + s * hb, b), wide * 0.05, tint=DARK)
            k.beam(metal, (x + s * hb, y - hb, b), (x + s * hb, y + hb, b), wide * 0.05, tint=DARK)


def gate(lod):
    """The start gate: a mine headframe over the road, 27 m clear between the legs."""
    k = Kit("StartGate", lod)
    for s in (-1, 1):
        x = s * 15.0
        k.box(metal, (x, 0, 0.6), (3.2, 3.2, 1.2), DARK, bevel=0.15)
        tower(k, x, 0, 1.0, 13.4, 2.4, 5)
        k.beam(metal, (x + s * 1.2, 0, 1), (x + s * 4.2, 0, -5), 0.5, tint=DARK)
        k.beam(metal, (x, 0, 13.4), (x, 0, 17.5), 0.26, tint=MID)
        k.lamp("red", (x, 0, 17.6), (0.24, 0.24, 0.24))
        k.lamp("white", (x - s * 1.2, -1.15, 6.4), (0.1, 0.08, 5.2))
        # A winding wheel on each head.
        ring = [(x + math.cos(a) * 1.7, 0, 14.6 + math.sin(a) * 1.7) for a in np.linspace(0, math.tau, 15)]
        k.tube(metal, ring, 0.14, 6, MID)
        for a in range(6):
            b = a * math.tau / 6
            k.beam(metal, (x, 0, 14.6), (x + math.cos(b) * 1.6, 0, 14.6 + math.sin(b) * 1.6), 0.09, tint=DARK)
    truss(k, -15, 15, 10.4, 12.2, 1.6, 18, 0.42, 0.2)
    k.box(metal, (0, -0.74, 9.45), (14.2, 0.2, 1.9), BLACK, bevel=0.04)
    for z in (8.42, 10.5):
        k.box(metal, (0, -0.78, z), (14.6, 0.34, 0.18), MID, bevel=0.03)
    k.lamp("white", (0, -0.6, 8.3), (13.0, 0.12, 0.07))
    for s in (-1, 1):
        for i in range(3):
            x = s * (8.4 + i * 1.6)
            k.box(metal, (x, -0.8, 9.85), (1.0, 0.5, 0.7), DARK, bevel=0.07)
            k.lamp("white", (x, -1.07, 9.85), (0.62, 0.04, 0.38))
            k.beam(metal, (x, -0.75, 10.2), (x, -0.6, 10.5), 0.1, tint=MID)
    return k.build(True, 1.2)


def pier_head(lod):
    """Under the deck: a steel saddle. Its top meets the deck's underside."""
    k = Kit("PierHead", lod)
    k.box(metal, (0, 0, 3.75), (11.0, 2.0, 0.5), MID, bevel=0.08)
    k.prism(metal, [(-1.8, 0), (1.8, 0), (5.3, 2.6), (5.3, 3.5), (-5.3, 3.5), (-5.3, 2.6)], -1.1, 1.1, DARK, bevel=0.12)
    for s in (-1, 1):
        for i in range(5):
            k.box(metal, (s * (2.6 + i * 0.5), 0, 1.0 + i * 0.37), (0.12, 2.6, 0.9), MID)
    return k.build(True, 2.0)


def pier_shaft(lod):
    """10 m of pier: a column of rock shot through with a steel frame, stackable."""
    k = Kit("PierShaft", lod)
    k.prism(rock, [(-1.5, 0), (-0.4, 0), (1.3, 0), (1.55, 3), (1.2, 10), (-1.1, 10), (-1.6, 6)], -1.0, 1.0, MID, bevel=0.2)
    for x in (-1.7, 1.7):
        k.beam(metal, (x, 0, 0), (x, 0, 10), 0.28, tint=MID)
    k.box(metal, (0, 0, 9.7), (3.9, 2.5, 0.36), MID, bevel=0.06)
    k.beam(metal, (-1.7, -1.1, 0.2), (1.7, -1.1, 9.6), 0.16, tint=DARK)
    return k.build(True, 1.5)


def lamp_mast(lod):
    """A mine lamp on a lattice mast beside the road, its head reaching toward -X, on a rock
    shelf that runs down into the dark."""
    k = Kit("LampMast", lod)
    tower(k, 0, 0, -1.0, 8.6, 0.9, 6)
    k.beam(metal, (0, 0, 8.4), (-2.6, 0, 9.0), 0.22, tint=MID)
    k.beam(metal, (0, 0, 7.0), (-1.6, 0, 8.7), 0.1, tint=DARK)
    k.box(metal, (-2.75, 0, 8.9), (1.1, 1.3, 0.34), DARK, bevel=0.08)
    k.lamp("white", (-2.75, 0, 8.7), (0.82, 1.0, 0.07))
    k.lamp("red", (0, 0, 9.4), (0.16, 0.16, 0.16))
    k.box(metal, (0, 0, -1.2), (2.2, 2.2, 0.5), DARK, bevel=0.08)
    k.rock([(-22, 0.4, 0.4, 2.0, 0), (-9, 1.8, 2.2, 1.0, 0), (-1.4, 2.0, 2.4, 0.6, 0)], n=10, cuts=5, depth=0.35)
    return k.build(True, 1.0)


def derrick(lod):
    """A mining derrick 46 m tall with its jib, for scale: stands on floor or ledge."""
    k = Kit("Derrick", lod)
    tower(k, 0, 0, 0, 44, 8, 9 if not lod else 4)
    k.box(metal, (0, 0, 44.6), (7, 7, 0.7), DARK, bevel=0.1)
    k.box(metal, (0, 0, 46.6), (3.6, 3.6, 3.2), MID, bevel=0.2)
    truss(k, -30, 8, 45.4, 47.2, 1.4, 14 if not lod else 6, 0.3, 0.16)
    k.beam(metal, (0, 0, 54), (-26, 0, 47.2), 0.14, tint=DARK)
    k.beam(metal, (0, 0, 54), (7, 0, 47.2), 0.14, tint=DARK)
    k.beam(metal, (0, 0, 46), (0, 0, 54), 0.34, tint=MID)
    k.beam(metal, (-28, 0, 45.4), (-28, 0, 31), 0.09, tint=DARK)
    k.box(metal, (-28, 0, 30), (2.4, 2.4, 2.0), MID, bevel=0.2)
    for x, z in ((-29.8, 45.0), (-16, 45.0), (-4, 45.0)):
        k.lamp("white", (x, 0, z), (0.9, 0.9, 0.3))
    for z in (14, 29):
        for s in (-1, 1):
            k.lamp("violet" if z > 20 else "white", (s * 3.9, -s * 3.9, z), (0.4, 0.4, 0.9))
    k.lamp("red", (0, 0, 54.3), (0.6, 0.6, 0.6))
    return k.build(False)


def mine_deck(lod):
    """A working platform on a frame: deck, rail, shed and floods. 24 x 14 m, floor at z 0."""
    k = Kit("MineDeck", lod)
    k.box(metal, (0, 0, -0.3), (24, 14, 0.6), MID, bevel=0.1)
    for x in (-10, 0, 10):
        for y in (-5.5, 5.5):
            k.beam(metal, (x, y, -0.6), (x * 0.9, y * 0.8, -22), 0.6, tint=DARK)
        k.beam(metal, (x, -5.5, -0.8), (x * 0.9, 4.4, -12), 0.24, tint=DARK)
    for i in range(13):
        x = -12 + i * 2
        for y in (-6.9, 6.9):
            k.beam(metal, (x, y, 0), (x, y, 1.2), 0.1, tint=MID)
    for y in (-6.9, 6.9):
        k.beam(metal, (-12, y, 1.2), (12, y, 1.2), 0.14, tint=MID)
    k.box(metal, (-6, 1.5, 2.0), (8, 6, 4), DARK, bevel=0.25)
    for i in range(3):
        k.lamp("white", (-8.4 + i * 2.4, -1.53, 2.4), (1.1, 0.06, 0.7))
    k.box(metal, (7, -2, 1.2), (3, 3, 2.4), MID, bevel=0.3)
    k.tube(metal, [(2, 3, 0), (2, 3, 6), (10, 3, 8), (11, 3, 0)], 0.3, 8, DARK, samples=4)
    for x in (-11.5, 11.5):
        k.beam(metal, (x, 6.5, 0), (x, 6.5, 6), 0.2, tint=MID)
        k.box(metal, (x, 6.1, 6.1), (1.0, 0.7, 0.5), DARK, bevel=0.1)
        k.lamp("white", (x, 5.72, 6.05), (0.7, 0.05, 0.34))
    return k.build(True, 2.0)


def obstacle_rock(lod):
    """Obstacle, radius 1: a slab fallen from the roof on to its own chips, dark and angular, one
    seam of crystal running across its face."""
    k = Kit("Fallen", lod)
    narrow = 0.94
    k.rock([(0, 0.85, 0.75, 0, 0), (0.5, 1.02, 0.9, 0.05, 0), (1.05, 0.86, 0.72, 0.12, -0.05), (1.45, 0.62, 0.5, 0.25, -0.05)],
           n=9, rough=0.16, freq=0.9, cuts=9, depth=0.4, tint=MID)
    k.boulder((-0.6, -0.5, 0), (0.75, 0.6, 0.55), DARK)
    k.boulder((0.65, 0.35, 0), (0.6, 0.7, 0.7), DARK)
    for x, z, lean in ((-0.55, 0.55, 0.35), (-0.05, 0.78, 0.5), (0.42, 1.04, 0.3)):
        k.crystal((x, -0.72, z), (1, -0.05, lean), 0.55, 0.11, 5, 0.3)
    for part in k.m.parts:
        part.v[:, :2] *= narrow
    return k.build(False)


def bollard(lod):
    """Obstacle: a survey beacon bolted to the deck."""
    k = Kit("Beacon", lod)
    k.prism(metal, [(-0.9, 0), (0.9, 0), (0.7, 0.5), (-0.7, 0.5)], -0.9, 0.9, DARK, bevel=0.08)
    tower(k, 0, 0, 0.45, 2.9, 0.95, 3)
    k.box(metal, (0, 0, 3.05), (0.8, 0.8, 0.3), DARK, bevel=0.06)
    k.lamp("white", (0, 0, 3.4), (0.45, 0.45, 0.4))
    for y in (-0.91, 0.91):
        k.panel("hazard", (0, y, 0.25), (-math.copysign(1, y), 0, 0), (0, 0, 1), (1.4, 0.36), repeat=0.3)
    return k.build(False)


def route_arch(lod):
    """A gantry over the road for the BOOST and ALT ROUTE boards: posts at |x| = 13.3."""
    k = Kit("RouteArch", lod)
    for s in (-1, 1):
        x = s * 14.1
        k.box(metal, (x, 0, 0.4), (2.0, 1.7, 0.8), DARK, bevel=0.12)
        tower(k, x, 0, 0.6, 10.8, 1.1, 6)
        k.beam(metal, (x, 0, 7.6), (s * 10.5, 0, 10.0), 0.3, tint=DARK)
        k.lamp("red", (x, 0, 11.3), (0.24, 0.24, 0.24))
        k.lamp("white", (x - s * 0.62, -0.5, 4.4), (0.08, 0.08, 3.0))
    truss(k, -14.1, 14.1, 10.1, 11.0, 0.8, 16, 0.26, 0.14)
    k.box(metal, (0, 0.25, 10.0), (24, 0.3, 0.3), MID)
    return k.build(True, 1.0)


def arrow_post(lod):
    k = Kit("ArrowPost", lod)
    tower(k, 0, 0.45, -3, 3.0, 0.7, 4)
    k.box(metal, (0, 0.14, 3.6), (6.1, 0.24, 2.3), DARK, bevel=0.06)
    for x in (-2.8, 2.8):
        k.lamp("white", (x, -0.02, 4.85), (0.4, 0.12, 0.1))
    return k.build(False)


def jump_lip(lod):
    """A steel lip at either end of the jump, 26.6 wide: pivot on the break, solid side to -Y."""
    k = Kit("JumpLip", lod)
    k.box(metal, (0, -0.95, 0.03), (26.0, 1.7, 0.14), MID, bevel=0.04)
    for i in range(13):
        k.box(metal, (-12 + i * 2, -1.0, 0.11), (0.3, 1.5, 0.04), DARK)
    k.lamp("violet", (0, -0.1, 0.14), (27.0, 0.22, 0.08))
    k.lamp("violet", (0, -0.06, -1.5), (26.0, 0.1, 0.12))
    for x in range(-12, 13, 4):
        k.beam(metal, (x, -0.3, -0.1), (x, -2.6, -3.4), 0.34, tint=DARK)
    for s in (-1, 1):
        x = s * 13.8
        k.prism(metal, [(x - 0.4, -2), (x + 0.4, -2), (x + 0.22, 2.8), (x - 0.22, 2.8)], -0.9, -0.1, MID, bevel=0.06)
        k.lamp("white", (x, -0.93, 1.6), (0.18, 0.05, 1.8))
        k.lamp("violet", (x, -0.5, 2.95), (0.4, 0.4, 0.22))
    return k.build(False)


def loop_rib(lod):
    """A saddle under the deck of the loop, with claws outside |x| 14."""
    k = Kit("LoopRib", lod)
    truss(k, -15.4, 15.4, -3.6, -2.2, 1.4, 14, 0.4, 0.22)
    for s in (-1, 1):
        x = s * 14.8
        k.prism(metal, [(x - 0.7, -3.8), (x + 0.9, -3.8), (x + 0.5, 1.6), (x - 0.3, 1.6)], -0.8, 0.8, DARK, bevel=0.12)
        k.beam(metal, (x, 0, 1.4), (s * 13.4, 0, 2.0), 0.3, tint=MID)
        k.lamp("white", (s * 13.4, 0, 2.05), (0.3, 0.8, 0.16))
    return k.build(True, 1.0)


def wall_flood(lod):
    """A work lamp on an outrigger off the deck's edge, its lens tipped up at the rock (+X). The
    pivot is 3.4 m outside the road and 0.3 above it."""
    k = Kit("WallFlood", lod)
    k.beam(metal, (-3.0, 0, -1.0), (0.1, 0, -0.2), 0.22, tint=MID)
    k.beam(metal, (-3.0, 0, -2.4), (0.0, 0, -0.3), 0.14, tint=DARK)
    k.beam(metal, (0, 0, -0.3), (0, 0, 0.2), 0.14, tint=MID)
    k.box(metal, (0.05, 0, 0.45), (0.45, 0.9, 0.6), DARK, pitch=0.0, roll=0.0, bevel=0.06)
    k.lamp("white", (0.29, 0, 0.5), (0.03, 0.7, 0.36))
    return k.build(False)


def carrier(name):
    def make(lod):
        k = Kit(name, lod)
        k.box(metal, (0, 0, 0), (0.1, 0.1, 0.1))
        return k.build(False)

    return make


# Name, builder, has a far level.
MODULES = [
    ("PillarA", pillar("PillarA", 1), True),
    ("PillarB", pillar("PillarB", 23), True),
    ("WallFlood", wall_flood, False),
    ("SpikeA", stalagmite("SpikeA", 1), True),
    ("SpikeB", stalagmite("SpikeB", 2), True),
    ("DripA", stalagmite("DripA", 4, False), True),
    ("RubbleA", rubble("RubbleA", 1), True),
    ("WallA", wall("WallA", 1), True),
    ("WallB", wall("WallB", 2), True),
    ("WallC", wall("WallC", 3), True),
    ("ArchA", arch("ArchA", 1), True),
    ("ArchB", arch("ArchB", 2), True),
    ("ClusterA", cluster("ClusterA", 1, 30, 0.55), True),
    ("ClusterB", cluster("ClusterB", 2, 22, 0.9), True),
    ("ClusterC", cluster("ClusterC", 3, 42, 0.35), True),
    ("Shards", shards, False),
    ("Heart", heart, True),
    ("Stumps", stumps, True),
    ("Prone", prone, True),
    ("GeodeRib", geode_rib, True),
    ("Barrier", barrier, True),
    ("BarrierLeft", lambda lod: barrier(lod, -1), True),
    ("Kerb", kerb, False),
    ("StartGate", gate, False),
    ("PierHead", pier_head, False),
    ("PierShaft", pier_shaft, False),
    ("LampMast", lamp_mast, False),
    ("Derrick", derrick, True),
    ("MineDeck", mine_deck, False),
    ("Fallen", obstacle_rock, False),
    ("Beacon", bollard, False),
    ("RouteArch", route_arch, False),
    ("ArrowPost", arrow_post, False),
    ("JumpLip", jump_lip, False),
    ("LoopRib", loop_rib, False),
    ("cy_deck", carrier("cy_deck"), False),
]


def build(glb):
    clear_scene()
    for name, make, far in MODULES:
        for lod in (0, 2) if far else (0,):
            obj = make(lod)
            obj.name = obj.data.name = name + ("_far" if lod else "")
            size = obj.dimensions
            print("size", obj.name, f"{size.x:.1f} x {size.z:.1f} x {size.y:.1f}")
    export(glb, export_vertex_color="ACTIVE")
    clear_scene()
