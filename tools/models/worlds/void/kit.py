"""Event Horizon's kit: the deck's furniture and the broken megastructure in orbit.

Five shared materials for every module, so that they batch: vd_hull (armour plate), vd_frame
(structural steel), vd_torn (broken faces), vd_glow (chevrons, lit modules only) and vd_lamp
(strips and beacons). Every solid is closed. Curved work is lofted with UVs that run on round and
along it; flat blocks are box projected. All in metres over tiling maps. Built +Y forward, +Z up.
See src/view/worlds/void/kit.ts for the contract.
"""

import math

import numpy as np
from common import Model, clear_scene, export, face_normals, join, material, vertex_occlusion
from mathutils import Vector
from tex import noise3

from .textures import ATLAS

hull = material("vd_hull", "4a4a56", 0.5, 0.42)
frame = material("vd_frame", "33323c", 0.7, 0.4)
torn = material("vd_torn", "2e2a2a", 0.4, 0.6)
glowing = material("vd_glow", "101012", 0.2, 0.4)
lamps = material("vd_lamp", "101013", 0.2, 0.4)
plates = material("vd_deck", "2a2a34", 0.4, 0.3)
trim = material("vd_trim", "c8c2b8", 0.2, 0.35)

TILE = {"vd_hull": 12, "vd_frame": 6, "vd_torn": 8, "vd_deck": 8, "vd_trim": 6}
LIGHT, MID, DARK, BLACK = (1.0, 1.0, 1.0), (0.66, 0.66, 0.7), (0.4, 0.4, 0.44), (0.1, 0.1, 0.12)


class Kit:
    """One module. Wraps a common.Model and records tints, UVs and atlas regions."""

    def __init__(self, name, lod=0):
        self.name = name
        self.m = Model(lod)
        self.m.name = name
        self.lod = lod
        self.rng = np.random.default_rng(sum(map(ord, name)) * 7 + 3)

    def n(self, full, far=5):
        return far if self.lod else full

    def _done(self, part, tint):
        part.tint = tint
        return part

    def box(self, mat, centre, size, tint=LIGHT, bevel=0.0, **turn):
        return self._done(self.m.box("b", mat, centre, size, bevel=0.0 if self.lod else bevel, crisp=True, **turn), tint)

    def loft(self, mat, sections, tint=LIGHT, amount=0.0, size=4.0, seed=1, closed=False):
        """Skin rings of equal length into one welded, capped solid with continuous UVs."""
        n, rows = len(sections[0]), len(sections)
        verts = np.array([v for ring in sections for v in ring], dtype=np.float32)
        if amount:
            moved = verts.copy()
            for k in range(3):
                moved[:, k] += (noise3(verts[:, 0] / size, verts[:, 1] / size, verts[:, 2] / size, seed + k) - 0.5) * 2 * amount
            verts = moved
        faces = []
        if not closed:
            faces += [tuple(range(n)), tuple(reversed(range(n * (rows - 1), n * rows)))]
        for r in range(rows if closed else rows - 1):
            a0, a1 = r * n, ((r + 1) % rows) * n
            for i in range(n):
                j = (i + 1) % n
                faces.append((a0 + i, a1 + i, a1 + j, a0 + j))
        part = self.m.add("l", mat, [Vector(v.tolist()) for v in verts], faces)
        tile = TILE.get(mat.name, 1)
        ring = verts.reshape(rows, n, 3)
        step = np.linalg.norm(np.roll(ring, -1, 1) - ring, axis=2).mean(0)
        around = np.concatenate([[0], np.cumsum(step)])
        along = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(ring, axis=0), axis=2).mean(1))])
        end = along[-1] + np.linalg.norm(ring[0] - ring[-1], axis=1).mean()
        uv = np.zeros((len(part.t), 3, 2))
        normals, _ = face_normals(part.v, part.t)
        for f, tri in enumerate(part.t):
            row, k = tri // n, tri % n
            if not closed and (row == row[0]).all():
                axis = int(np.argmax(np.abs(normals[f])))
                uv[f] = part.v[tri][:, [a for a in range(3) if a != axis]] / tile
                continue
            u = around[k].copy()
            if k.max() - k.min() > n / 2:
                u[k < n / 2] += around[-1]
            v = along[row].copy()
            if closed and row.max() - row.min() > rows / 2:
                v[row < rows / 2] += end
            uv[f, :, 0], uv[f, :, 1] = u / tile, v / tile
        part.uv = uv
        return self._done(part, tint)

    def extrude(self, mat, outline, z0, z1, tint=LIGHT):
        """An (x, y) outline extruded up."""
        return self.loft(mat, [[Vector((x, y, z)) for x, y in outline] for z in (z0, z1)], tint)

    def prism(self, mat, profile, y0, y1, tint=LIGHT):
        """An (x, z) outline extruded along y."""
        return self.loft(mat, [[Vector((x, y, z)) for x, z in profile] for y in (y0, y1)], tint)

    def beam(self, mat, a, b, w, h=None, tint=LIGHT):
        a, b = Vector(a), Vector(b)
        d = (b - a).normalized()
        u = d.cross(Vector((0, 0, 1))).normalized() if abs(d.z) < 0.99 else d.orthogonal().normalized()
        v = d.cross(u)
        h = h or w
        ring = [(-w / 2, -h / 2), (w / 2, -h / 2), (w / 2, h / 2), (-w / 2, h / 2)]
        return self.loft(mat, [[p + u * x + v * y for x, y in ring] for p in (a, b)], tint)

    def turned(self, mat, origin, profile, sides, tint=LIGHT, phase=0.0):
        """A lathe about the vertical: `profile` is (height, radius) pairs."""
        x, y, z = origin
        sides = self.n(sides, 6) if sides > 6 else sides
        sections = [
            [Vector((x + math.cos(phase + k * math.tau / sides) * r, y + math.sin(phase + k * math.tau / sides) * r, z + h)) for k in range(sides)]
            for h, r in profile
        ]
        return self.loft(mat, sections, tint)

    def _atlas(self, part, region):
        u0, v0, u1, v1 = ATLAS[region]
        part.uv = np.tile(np.array(((u0 + u1) / 2, (v0 + v1) / 2)), (len(part.t), 3, 1))
        part.tint = LIGHT
        return part

    def lamp(self, region, centre, size, **turn):
        """A glowing bar of one colour."""
        return self._atlas(self.m.box("g", lamps, centre, size, **turn), region)

    def strip(self, region, a, b, w=0.2):
        """A glowing bar from `a` to `b`."""
        part = self.beam(lamps, a, b, w, w)
        return self._atlas(part, region)

    def quad(self, mat, centre, right, up, size, front):
        """A flat quad facing `front`."""
        r, u = Vector(right).normalized() * size[0] / 2, Vector(up).normalized() * size[1] / 2
        c = Vector(centre)
        part = self.m.add("q", mat, [c - r - u, c + r - u, c + r + u, c - r + u], [(0, 1, 2, 3)])
        n, _ = face_normals(part.v, part.t)
        for f in np.nonzero(n @ np.array(front) < 0)[0]:
            part.t[f] = part.t[f][::-1]
        return self._done(part, LIGHT)

    def panel(self, region, centre, right, up, size):
        """A quad showing an atlas region, facing right x up."""
        c, r, u = Vector(centre), Vector(right).normalized(), Vector(up).normalized()
        w, h = size[0] / 2, size[1] / 2
        quad = [c - r * w - u * h, c + r * w - u * h, c + r * w + u * h, c - r * w + u * h]
        part = self.m.add("sg", glowing, quad, [(0, 1, 2, 3)])
        u0, v0, u1, v1 = ATLAS[region]
        at = np.array([[(v - quad[0]).dot(r) / (2 * w), (v - quad[0]).dot(u) / (2 * h)] for v in map(Vector, part.v)])
        inset = np.array((2 / 1024, 2 / 1024))
        uv = at * (np.array((u1 - u0, v1 - v0)) - 2 * inset) + (u0, v0) + inset
        part.uv = uv[part.t]
        n, _ = face_normals(part.v, part.t)
        front = np.array(r.cross(u))
        for f in np.nonzero(n @ front < 0)[0]:
            part.t[f] = part.t[f][::-1]
            part.uv[f] = part.uv[f][::-1]
        part.tint = LIGHT
        return part

    def project(self):
        """Box projection for the parts that have no UVs of their own: flat blocks."""
        for part in self.m.parts:
            if part.mat in (glowing, lamps) or getattr(part, "uv", None) is not None:
                continue
            tile = TILE[part.mat.name]
            n, _ = face_normals(part.v, part.t)
            uv = np.zeros((len(part.t), 3, 2))
            for f, tri in enumerate(part.t):
                p = part.v[tri]
                nx, ny, nz = n[f]
                if abs(nz) > 0.7:
                    uv[f] = p[:, :2] / tile
                else:
                    tangent = np.array((-ny, nx)) / max(1e-9, math.hypot(nx, ny))
                    uv[f, :, 0] = p[:, :2] @ tangent / tile
                    uv[f, :, 1] = p[:, 2] / tile
            part.uv = uv

    def build(self, occlude=True, reach=2.0):
        self.project()
        shade = vertex_occlusion(self.m, reach=reach, strength=0.8) if occlude and self.lod == 0 else None

        def colour(part):
            return shade(part) if shade and part.mat not in (glowing, lamps) else np.ones((len(part.t), 3))

        obj = join(self.m, self.name, None, occlusion=colour)
        data = obj.data.color_attributes["AO"].data
        rgba = np.empty(len(data) * 4, np.float32)
        data.foreach_get("color", rgba)
        tint = np.concatenate([np.tile(p.tint, (len(p.t) * 3, 1)) for p in self.m.parts])
        rgba.reshape(-1, 4)[:, :3] *= tint
        data.foreach_set("color", rgba)
        print(self.name, len(obj.data.polygons), "triangles")
        return obj


def mirror(k):
    for part in k.m.parts:
        part.v[:, 0] *= -1
        part.t = part.t[:, ::-1].copy()
        if getattr(part, "uv", None) is not None:
            part.uv = part.uv[:, ::-1].copy()


# Track furniture -----------------------------------------------------------------------------


def barrier(lod, side=1):
    """4 m of containment rail: an armoured sill, a recess for the chevrons and a tube on posts
    above it, so that space is seen through. `side` 1 has the road on -X."""
    name = "Barrier" if side > 0 else "BarrierLeft"
    k = Kit(name, lod)
    sill = [(-0.14, 0), (0.5, 0), (0.5, 0.72), (0.3, 0.9), (-0.06, 0.9), (-0.14, 0.78)]
    # The light form closes to its neighbours: the near one has its posts over the joint.
    end = 2.0 if lod else 1.97
    k.prism(hull, sill, -end, end, DARK)
    if lod:
        k.beam(frame, (0.14, -2, 1.3), (0.14, 2, 1.3), 0.14, tint=MID)
        k.panel("chevron", (-0.155, 0, 0.5), (0, -1, 0), (0, 0, 1), (2.9, 0.42))
        if side < 0:
            mirror(k)
        return k.build(False)
    for y in (-1.9, 1.9):
        k.box(frame, (0.12, y, 0.7), (0.56, 0.2, 1.46), MID, bevel=0.04)
    k.box(frame, (-0.11, 0, 0.5), (0.08, 3.3, 0.54), BLACK)
    k.panel("chevron", (-0.157, 0, 0.5), (0, -1, 0), (0, 0, 1), (3.0, 0.42))
    k.beam(frame, (0.14, -2, 1.34), (0.14, 2, 1.34), 0.14, 0.12, LIGHT)
    for y in (-0.66, 0.66):
        k.beam(frame, (0.2, y, 0.86), (0.14, y, 1.32), 0.1, tint=MID)
    k.box(frame, (0.54, 0, 0.36), (0.14, 3.6, 0.5), MID, bevel=0.03)
    if side < 0:
        k.project()
        mirror(k)
    return k.build(True, 0.5)


def kerb(lod):
    """4 m of the deck's edge: a recessed emergency strip behind slats."""
    k = Kit("Kerb", lod)
    k.box(frame, (0.34, 0, 0.03), (0.2, 3.96, 0.1), MID, bevel=0.018)
    k.box(frame, (-0.04, 0, -0.04), (0.56, 4, 0.04), BLACK)
    k.strip("violet", (-0.04, -1.6, -0.005), (-0.04, 0.4, -0.005), 0.07)
    for i in range(10):
        k.box(frame, (-0.04, -1.8 + i * 0.4, 0.02), (0.56, 0.12, 0.03), DARK)
    return k.build(False)


def keel(lod):
    """8 m of the structure that carries the deck: a box spine, cross frames and edge stringers.
    Pivot on the road's centre; nothing rises above -0.9 m."""
    k = Kit("Keel", lod)
    k.prism(hull, [(-2.6, -7.4), (2.6, -7.4), (3.8, -5.6), (3.8, -4.4), (-3.8, -4.4), (-3.8, -5.6)], -4.02, 4.02, DARK)
    for s in (-1, 1):
        k.beam(frame, (s * 13.2, -4.02, -1.7), (s * 13.2, 4.02, -1.7), 0.9, 1.1, MID)
        k.beam(frame, (s * 13.2, 0, -1.9), (s * 3.4, 0, -6.0), 0.6, tint=MID)
    k.box(frame, (0, 0, -1.7), (27.0, 0.6, 0.8), MID)
    k.beam(frame, (0, 0, -2.0), (0, 0, -4.5), 0.8, tint=DARK)
    if not lod:
        for s in (-1, 1):
            k.beam(frame, (s * 13.2, -4, -1.7), (s * 3.6, 0, -5.4), 0.34, tint=DARK)
            k.beam(frame, (s * 7.4, 0, -4.3), (s * 8.6, 0, -1.9), 0.3, tint=DARK)
            k.box(hull, (s * 13.75, 1.2, -1.75), (0.3, 4.6, 1.5), LIGHT, bevel=0.08)
            k.strip("dim", (s * 13.93, -0.4, -1.5), (s * 13.93, 2.6, -1.5), 0.12)
        for y in (-3.0, 3.0):
            k.turned(frame, (2.0, y, -8.0), [(0, 0.35), (0.6, 0.55)], 8, DARK)
    return k.build(True, 2.5)


def pylon(lod):
    """A containment pylon beside the deck, its strip lights and head toward -X: the fixture of the
    accent. Pivot at deck height, at the foot of the mast; a bracket runs in under the deck."""
    k = Kit("Pylon", lod)
    k.beam(frame, (0, 0, -1.8), (-4.2, 0, -1.9), 0.9, 1.0, MID)
    k.beam(frame, (0, 0, -5.0), (-3.6, 0, -2.0), 0.4, tint=DARK)
    mast = [(-0.7, -0.9), (0.7, -0.55), (0.7, 0.55), (-0.7, 0.9)]
    rows = [(-6.0, 0.7), (0.0, 1.0), (11.0, 0.78), (15.0, 0.6)]
    k.loft(hull, [[Vector((x * s, y * s, z)) for x, y in mast] for z, s in rows], MID)
    k.box(frame, (-0.5, 0, 15.6), (2.4, 1.5, 1.0), MID, bevel=0.16)
    k.strip("violet", (-0.86, 0, 2.6), (-0.66, 0, 11.6), 0.24)
    k.lamp("hot", (-1.55, 0, 15.3), (0.5, 0.9, 0.3))
    k.lamp("violet", (-0.5, 0, 17.3), (0.4, 0.4, 0.5))
    k.beam(frame, (-0.5, 0, 16.0), (-0.5, 0, 17.1), 0.16, tint=DARK)
    if not lod:
        for z in (1.6, 6.0, 12.4):
            k.box(frame, (0, 0, z), (1.7, 2.0 - z * 0.05, 0.45), LIGHT, bevel=0.08)
        for y in (-0.95, 0.95):
            k.beam(frame, (0.3, y, -0.6), (0.2, y * 0.6, 13.8), 0.18, tint=DARK)
        k.beam(frame, (0.7, 0, 9.0), (2.4, 0, 9.6), 0.3, tint=DARK)
        k.turned(frame, (2.6, 0, 8.4), [(0, 0.4), (2.6, 0.6), (3.0, 0.2)], 8, MID)
    return k.build(True, 1.5)


def collar_segment(k, a0, a1, radius, centre, lod, lit=True, jagged=(False, False)):
    """One welded arc of a containment ring in the X-Z plane, the road running along Y."""
    steps = 2 if lod else 5
    section = [(-1.8, -2.2), (-1.8, 2.2), (-0.6, 3.2), (2.4, 3.2), (3.6, 1.6), (3.6, -1.6), (2.4, -3.2), (-0.6, -3.2)]
    rows = []
    for i in range(steps + 1):
        a = a0 + (a1 - a0) * i / steps
        ring = []
        for j, (r, y) in enumerate(section):
            shift = 0.0
            if (i == 0 and jagged[0]) or (i == steps and jagged[1]):
                shift = k.rng.uniform(-0.09, 0.09)
            ring.append(Vector((math.cos(a + shift) * (radius + r), y, centre + math.sin(a + shift) * (radius + r))))
        rows.append(ring)
    k.loft(hull, rows, MID)

    def at(a, r, y=0.0):
        return Vector((math.cos(a) * (radius + r), y, centre + math.sin(a) * (radius + r)))

    if lit:
        for y in (-1.3, 1.3):
            for i in range(steps):
                b0 = a0 + (a1 - a0) * (i + 0.15) / steps
                b1 = a0 + (a1 - a0) * (i + 0.85) / steps
                if not lod:
                    k.strip("violet", at(b0, -1.86, y), at(b1, -1.86, y), 0.2)
                elif i == 0:
                    k.strip("violet", at(a0, -1.86, y), at(a1, -1.86, y), 0.3)
    if not lod:
        for a in (a0 + (a1 - a0) * 0.04, a0 + (a1 - a0) * 0.96):
            k.beam(frame, at(a, -2.1, 0), at(a, 4.4, 0), 1.0, 7.0, LIGHT)
        mid = (a0 + a1) / 2
        k.beam(frame, at(mid - 0.05, 3.9, 1.6), at(mid + 0.05, 3.9, 1.6), 1.1, 1.6, DARK)
        for j in range(3):
            a = a0 + (a1 - a0) * (0.2 + 0.27 * j)
            k.beam(frame, at(a, 3.4, -2.0), at(a + 0.02, 6.0 + k.rng.uniform(0, 2.5), -2.6), 0.5, tint=DARK)


def collar(name, keep, seed):
    def make(lod):
        """A containment ring the road passes through. Pivot on the deck's centre, ring centre 6 m
        up, clear inside a radius of 21 m about it. `keep` lists the segments still there."""
        k = Kit(name, lod)
        k.rng = np.random.default_rng(seed)
        count = 12
        for i in range(count):
            if i not in keep:
                continue
            a0 = -math.pi / 2 + i * math.tau / count
            a1 = a0 + math.tau / count * 0.975
            jag = ((i - 1) % count not in keep, (i + 1) % count not in keep)
            collar_segment(k, a0, a1, 23.0, 6.0, lod, True, jag)
            if not lod:
                for end, broken in zip((a0, a1), jag):
                    if broken:
                        way = Vector((-math.sin(end), 0, math.cos(end))) * (-1 if end == a0 else 1)
                        for _ in range(5):
                            r = k.rng.uniform(-1.4, 3.0)
                            p = Vector((math.cos(end) * (23 + r), k.rng.uniform(-2.6, 2.6), 6 + math.sin(end) * (23 + r)))
                            q = p + way * k.rng.uniform(1.0, 6.0) + Vector((0, k.rng.uniform(-1, 1), k.rng.uniform(-1, 1)))
                            k.beam(torn, p - way * 0.6, q, k.rng.uniform(0.25, 0.8), tint=MID)
        return k.build(True, 3.0)

    return make


# The megastructure ---------------------------------------------------------------------------

# Sections cut from one parent ring: stacked decks, bulkheads and a curved armoured skin open
# toward the ring's centre, with rows of small windows to read its size by.


def section(name, length, height, depth, decks, seed, torn_ends=(True, False), radius=900.0):
    def make(lod):
        """An arc in the X-Y plane, pivot at its middle, its centre of curvature toward +Y. The
        outer skin faces -Y, the decks lie open toward +Y. `torn_ends` says which ends are."""
        k = Kit(name, lod)
        rng = np.random.default_rng(seed)
        span = length / radius
        steps = max(3, int(length / (90 if lod else 34)))
        h, d = height / 2, depth / 2
        skin = 3.2

        def at(a, y, z):
            r = radius - y
            return Vector((math.sin(a) * r, radius - math.cos(a) * r, z))

        def arc(mat, profile, a0, a1, tint, n=steps):
            rows = [[at(a0 + (a1 - a0) * i / n, y, z) for y, z in profile] for i in range(n + 1)]
            k.loft(mat, rows, tint)

        lo, hi = -span / 2, span / 2
        c = [(-d, -h * 0.72), (-d, h * 0.72), (-d * 0.55, h), (d * 0.15, h), (d * 0.15, h - skin), (-d * 0.5, h - skin),
             (-d + skin, h * 0.7), (-d + skin, -h * 0.7), (-d * 0.5, -h + skin), (d * 0.45, -h + skin), (d * 0.45, -h), (-d * 0.55, -h)]
        arc(hull, c, lo, hi, MID)
        # The decks: black inside, their edges pale enough to be counted.
        level = [-h + height * (i + 1) / (decks + 1) for i in range(decks)]
        for i, z in enumerate(level):
            if lod and i % 2:
                continue
            a0 = lo + (rng.uniform(0.02, 0.16) * span if torn_ends[0] else 0.004)
            a1 = hi - (rng.uniform(0.02, 0.16) * span if torn_ends[1] else 0.004)
            front = d * rng.uniform(0.55, 0.95)
            arc(torn, [(-d + skin, z - 0.7), (front, z - 0.7), (front, z + 0.7), (-d + skin, z + 0.7)], a0, a1, DARK)
            arc(frame, [(front, z - 1.0), (front + 0.8, z - 1.0), (front + 0.8, z + 1.0), (front, z + 1.0)], a0, a1, LIGHT)
            # Lamps still burning along a few of the open decks.
            for _ in range(int(length / 90)):
                a = rng.uniform(a0 + 0.02 * span, a1 - 0.02 * span)
                k.strip("violet" if rng.random() < 0.4 else "dim", at(a - 3 / radius, front + 0.9, z), at(a + 3 / radius, front + 0.9, z), 0.7)
        # Bulkheads between the decks.
        for j in range(int(length / (120 if lod else 46))):
            a = lo + span * (j + 0.5) / int(length / (120 if lod else 46))
            a += rng.uniform(-8, 8) / radius
            deep = d * rng.uniform(0.0, 0.5)
            arc(torn, [(-d + skin, -h + skin), (deep, -h + skin), (deep, h * 0.55), (-d + skin, h * 0.7)], a, a + 1.6 / radius, MID, 1)
        # Great frames proud of the skin, forty to sixty metres apart.
        bands = max(2, int(length / 52))
        loop = [(d * 0.5, -h - 1.2), (-d * 0.57, -h - 1.2), (-d - 1.6, -h * 0.73), (-d - 1.6, h * 0.73), (-d * 0.57, h + 1.2), (d * 0.2, h + 1.2)]
        for j in range(bands + 1):
            a = lo + span * (0.02 + 0.96 * j / bands)
            for (y0, z0), (y1, z1) in zip(loop, loop[1:]):
                k.beam(frame, at(a, y0, z0), at(a, y1, z1), 3.4, 2.2, MID)
        if not lod:
            # Panels of eight to twelve metres on the outer face and the roof, a few in ceramic.
            for j in range(int(length * height / 420)):
                a = rng.uniform(lo, hi) * 0.96
                w, t = rng.uniform(7, 13), rng.uniform(0.5, 1.5)
                mat = trim if j % 11 == 0 else hull
                tint = LIGHT if j % 3 else DARK
                if j % 3 == 2:
                    y = rng.uniform(-d * 0.45, d * 0.05)
                    k.box(mat, at(a, y, h + t / 2 - 0.1), (w, min(w, d * 0.4), t), tint, yaw=a)
                else:
                    z = rng.uniform(-h * 0.62, h * 0.62)
                    k.box(mat, at(a, -d - t / 2 + 0.1, z), (w, t, rng.uniform(4, 9)), tint, yaw=a)
        # Windows in rows a deck apart: the thing that gives the size away. Few are lit.
        pitch = 5.4
        for i, z in enumerate(level):
            if abs(z) > h * 0.68:
                continue
            count = int(length / pitch)
            for j in range(count):
                if (j // 7 + i) % 3 == 0:
                    continue
                lit = rng.random() < 0.055
                if lod and not lit:
                    continue
                a = lo + span * (j + 0.5) / count
                out = Vector((math.sin(a), -math.cos(a), 0))
                along = Vector((math.cos(a), math.sin(a), 0))
                centre = at(a, -d - 0.14, z + 2.4)
                part = k.quad(lamps if lit else torn, centre, along, Vector((0, 0, 1)), (2.6, 1.3), out)
                if lit:
                    k._atlas(part, "violet" if j % 2 else "hot")
                else:
                    part.tint = BLACK
        # Ends: a torn one stands full of floors, girders and hanging plate; a clean one is capped.
        for end, ragged in ((lo, torn_ends[0]), (hi, torn_ends[1])):
            sign = 1 if end > 0 else -1
            way = Vector((math.cos(end) * sign, math.sin(end) * sign, 0))
            if not ragged:
                loop_end = [(-d, -h * 0.72), (-d, h * 0.72), (-d * 0.55, h), (d * 0.15, h), (d * 0.45, -h), (-d * 0.55, -h)]
                for (y0, z0), (y1, z1) in zip(loop_end, loop_end[1:] + loop_end[:1]):
                    k.beam(frame, at(end, y0, z0), at(end, y1, z1), 4.0, 3.0, LIGHT)
                continue
            for j in range(8 if lod else 46):
                y, z = rng.uniform(-d * 0.9, d * 0.5), rng.uniform(-h * 0.92, h * 0.92)
                p = at(end, y, z) - way * rng.uniform(2, 26)
                long = rng.uniform(16, 60) if j % 7 == 0 else rng.uniform(5, 24)
                q = p + way * long + Vector((0, rng.uniform(-4, 4), rng.uniform(-9, 3)))
                k.beam(frame if j % 4 == 0 else torn, p, q, rng.uniform(0.6, 2.8), rng.uniform(0.5, 1.6), MID)
            if not lod:
                for j in range(9):
                    y, z = rng.uniform(-d * 0.7, d * 0.3), rng.uniform(-h * 0.85, h * 0.85)
                    c = at(end, y, z) + way * rng.uniform(-6, 10)
                    k.box(hull if j % 2 else torn, c, (rng.uniform(8, 22), rng.uniform(5, 16), 1.0), DARK, yaw=end, roll=rng.uniform(-0.5, 0.5), pitch=rng.uniform(-0.4, 0.4))
        return k.build(not lod, 10.0)

    return make


def girder(name, seed, length, side, bent):
    def make(lod):
        """A box truss along Y about its own centre, one end wrenched aside."""
        k = Kit(name, lod)
        rng = np.random.default_rng(seed)
        bays = 6 if lod else 14
        half = length / 2

        def joint(i, sx, sz):
            y = -half + length * i / bays
            over = max(0.0, i / bays - 0.68) / 0.32
            return Vector((sx * side / 2 + bent * over * over, y, sz * side / 2 - bent * 0.5 * over * over))

        corners = ((-1, -1), (1, -1), (1, 1), (-1, 1))
        for c, (sx, sz) in enumerate(corners):
            cut = bays - (c % 3)
            for i in range(cut):
                k.beam(frame, joint(i, sx, sz), joint(i + 1, sx, sz), side * 0.14, tint=MID)
        for i in range(bays - 2):
            for c, (sx, sz) in enumerate(corners):
                tx, tz = corners[(c + 1) % 4]
                k.beam(frame, joint(i, sx, sz), joint(i, tx, tz), side * 0.08, tint=DARK)
                if not lod:
                    a, b = ((sx, sz), (tx, tz)) if i % 2 else ((tx, tz), (sx, sz))
                    k.beam(frame, joint(i, *a), joint(i + 1, *b), side * 0.06, tint=DARK)
        for i in (1, bays // 2):
            y = -half + length * (i + 0.5) / bays
            k.box(hull, (0, y, 0), (side * 0.9, length / bays * 0.8, side * 0.9), MID, bevel=side * 0.08)
            k.strip("violet", (side * 0.47, y - 3, 0), (side * 0.47, y + 3, 0), 0.6)
        return k.build(True, side * 0.4)

    return make


def spire(lod):
    """A broken mast of the structure with its decks, about 170 m, pivot at its middle."""
    k = Kit("Spire", lod)
    k.turned(hull, (0, 0, -90), [(0, 2), (18, 9), (60, 11), (66, 7), (130, 6), (136, 4), (168, 3.2), (176, 0.8)], 8, MID)
    for z, r, h in ((-66, 26, 4), (-40, 18, 3), (6, 22, 5), (44, 12, 2.4), (62, 9, 2)):
        k.turned(hull, (0, 0, z), [(0, r * 0.5), (h * 0.35, r), (h * 0.65, r), (h, r * 0.45)], 10, LIGHT)
        for j in range(5 if lod else 10):
            a = j * math.tau / (5 if lod else 10)
            d = Vector((math.cos(a), math.sin(a), 0))
            k.strip("violet" if j % 3 else "dim", d * (r * 0.98) + Vector((0, 0, z + h * 0.42)), d * (r * 0.98) + Vector((0, 0, z + h * 0.6)), 0.8)
    for j in range(4):
        a = j * math.tau / 4 + 0.4
        d = Vector((math.cos(a), math.sin(a), 0))
        k.beam(frame, d * 7 + Vector((0, 0, -30)), d * 34 + Vector((0, 0, -58)), 3.0, tint=MID)
        k.beam(frame, d * 25 + Vector((0, 0, -64)), d * 34 + Vector((0, 0, -20 - j * 6)), 2.0, tint=DARK)
    k.beam(frame, (0, 0, 86), (3, 1, 108), 1.2, tint=DARK)
    k.lamp("hot", (3, 1, 109), (2.0, 2.0, 2.0))
    return k.build(True, 10.0)


def chunk(name, seed, pieces):
    def make(lod):
        """A small wreck for the streams, about 6 m, about its own centre."""
        k = Kit(name, lod)
        rng = np.random.default_rng(seed)
        for i in range(2 if lod else pieces):
            c = Vector((rng.uniform(-2, 2), rng.uniform(-2, 2), rng.uniform(-1.2, 1.2))) * (0.3 if i == 0 else 1)
            turn = dict(yaw=rng.uniform(0, 6), pitch=rng.uniform(-0.6, 0.6), roll=rng.uniform(-0.6, 0.6))
            if i % 3 == 2:
                k.beam(frame, c, c + Vector((rng.uniform(-4, 4), rng.uniform(-4, 4), rng.uniform(-2, 2))), rng.uniform(0.25, 0.6), tint=LIGHT)
            else:
                k.box(hull if i % 3 else torn, c, (rng.uniform(2, 5.5), rng.uniform(1.4, 4), rng.uniform(0.3, 1.4)), LIGHT, bevel=0.18, **turn)
        return k.build(False)

    return make


def mirror_frame(lod):
    """The lattice behind a polished plate, 460 x 260 m, pivot at its middle; the glass faces the
    world's +Z (our -Y)."""
    k = Kit("MirrorFrame", lod)
    w, h = 232, 132
    for x in (-w, w):
        k.box(hull, (x, 6, 0), (9, 14, h * 2 + 9), MID, bevel=1.5)
    for z in (-h, h):
        k.box(hull, (0, 6, z), (w * 2 + 9, 14, 9), MID, bevel=1.5)
    for i in range(1, 10):
        x = -w + i * w / 5
        k.beam(frame, (x, 8, -h), (x, 8, h), 3.0, 4.0, DARK)
        k.strip("violet" if i % 3 == 0 else "dim", (x, -0.5, -h - 4.6), (x, -0.5, -h + 3), 1.4)
    for i in range(1, 6):
        z = -h + i * h / 3
        k.beam(frame, (-w, 11, z), (w, 11, z), 3.0, 4.0, DARK)
    if not lod:
        for i in range(10):
            x = -w + i * w / 5
            k.beam(frame, (x, 10, -h if i % 2 else h), (x + w / 5, 26, h if i % 2 else -h), 2.0, tint=DARK)
    for x, z in ((-w, -h), (w, -h), (w, h), (-w, h)):
        k.box(hull, (x, 12, z), (22, 30, 22), LIGHT, bevel=3)
        k.lamp("hot", (x, -4, z), (3.0, 1.5, 3.0))
    return k.build(False)


# Gate, markings and obstacles ----------------------------------------------------------------


def start_gate(lod):
    """Two containment towers and a trussed bridge over the grid, 26 m clear between."""
    k = Kit("StartGate", lod)
    for s in (-1, 1):
        x = s * 16.6
        foot = [(-3.2, -3.6), (3.2, -3.6), (3.6, 0), (3.2, 3.6), (-3.2, 3.6), (-3.6, 0)]
        rows = [(-14, 0.8), (-2, 1.0), (11, 0.72), (13.6, 0.84), (17, 0.3)]
        k.loft(hull, [[Vector((x + a * w, b * w, z)) for a, b in foot] for z, w in rows], MID)
        for z in (-1.0, 8.0, 13.0):
            k.turned(frame, (x, 0, z), [(0, 3.5), (0.7, 3.6), (1.0, 3.0)], 6, MID)
        for y in (-3.0, 3.0):
            k.strip("violet", (x - s * 2.6, y * 0.95, 2.0), (x - s * 2.2, y * 0.82, 12.6), 0.4)
        k.lamp("hot", (x, 0, 17.4), (0.7, 0.7, 0.7))
    k.box(frame, (0, 0, 9.45), (26.6, 1.6, 2.3), MID, bevel=0.14)
    k.box(frame, (0, -0.85, 9.45), (13.6, 0.12, 1.85), BLACK)
    for s in (-1, 1):
        k.strip("violet", (s * 7.6, -0.86, 9.45), (s * 11.4, -0.86, 9.45), 0.14)
        k.strip("violet", (s * 8.0, 0, 8.22), (s * 11.8, 0, 8.22), 0.1)
        k.beam(frame, (s * 14.4, 0, 4.0), (s * 9.6, 0, 8.3), 0.7, tint=MID)
    return k.build(True, 2.5)


def route_arch(lod):
    """A gantry over the road, posts at |x| 13.3, for the BOOST and ALT ROUTE boards."""
    k = Kit("RouteArch", lod)
    for s in (-1, 1):
        x = s * 13.3
        k.prism(hull, [(x - 0.7, -2.4), (x + 0.7, -2.4), (x + 0.4, 10.2), (x - 0.4, 10.2)], -0.6, 0.6, MID)
        k.beam(frame, (x, 0, 7.4), (x - s * 3.0, 0, 10.5), 0.34, tint=MID)
        k.strip("violet", (x - s * 0.62, 0, 1.4), (x - s * 0.5, 0, 7.0), 0.18)
        k.lamp("hot", (x, 0, 10.9), (0.5, 0.5, 0.4))
    k.box(frame, (0, 0, 10.7), (26.8, 0.6, 0.55), MID, bevel=0.08)
    k.box(frame, (0, 0, 9.9), (25.4, 0.26, 0.26), DARK)
    for i in range(-12, 12):
        a, b = (9.9, 10.6) if i % 2 else (10.6, 9.9)
        k.beam(frame, (i, 0, a), (i + 1, 0, b), 0.13, tint=DARK)
    return k.build(True, 1.5)


def arrow_post(lod):
    """The mast of a fork's arrow board: the arrows hang 3.6 m up, 0.14 m in front."""
    k = Kit("ArrowPost", lod)
    for s in (-1, 1):
        k.beam(frame, (s * 2.7, 0.1, -1.6), (s * 2.5, 0.1, 5.6), 0.34, tint=MID)
        k.lamp("hot", (s * 2.5, 0.1, 5.8), (0.28, 0.28, 0.3))
    k.box(frame, (0, 0.1, 3.6), (5.9, 0.2, 2.2), BLACK, bevel=0.05)
    k.box(hull, (0, 0.12, 4.86), (6.2, 0.4, 0.22), MID, bevel=0.05)
    return k.build(True, 0.8)


def jump_lip(lod):
    """The torn end of the deck at a break. Pivot on the break at road height, the solid side
    toward +Z of the world (our -Y)."""
    k = Kit("JumpLip", lod)
    k.box(frame, (0, -0.6, -0.36), (26.6, 1.3, 0.6), MID, bevel=0.1)
    # A jump is a danger: the disk's own amber, standing proud of the deck so that it reads far off.
    for i in range(-6, 6):
        k.strip("ember", (i * 2.1 + 0.25, -0.2, 0.06), (i * 2.1 + 1.65, -0.2, 0.06), 0.34)
    k.strip("ember", (-12.6, 0.07, -0.42), (12.6, 0.07, -0.42), 0.16)
    rng = np.random.default_rng(23)
    for i in range(14):
        x = -12.4 + i * 1.9
        long = rng.uniform(1.0, 5.2)
        k.beam(torn if i % 2 else frame, (x, -1.6, -1.1 - rng.uniform(0, 0.6)), (x + rng.uniform(-0.7, 0.7), long * 0.5, -1.4 - long * 0.55), rng.uniform(0.3, 0.9), tint=MID)
    for i in range(6):
        k.box(hull, (-11 + i * 4.4, -1.6, -1.5 - rng.uniform(0, 0.8)), (4.2, 2.0, 0.5), MID, roll=rng.uniform(-0.16, 0.16), pitch=rng.uniform(-0.3, 0.1))
    for s in (-1, 1):
        k.box(hull, (s * 13.9, -1.4, -0.8), (1.5, 2.8, 4.4), LIGHT, bevel=0.3)
        k.beam(frame, (s * 13.9, -0.8, 1.2), (s * 13.9, -0.8, 5.6), 0.36, tint=MID)
        k.strip("ember", (s * 13.62, -0.6, 1.6), (s * 13.62, -0.6, 5.2), 0.24)
        k.lamp("ember", (s * 13.9, -0.8, 5.9), (0.8, 0.8, 0.7))
    return k.build(True, 1.5)


def beacon(k, z, size=0.7):
    """An amber lantern on a short mast under a hood: amber means danger."""
    k.beam(frame, (0, 0, z), (0, 0, z + 0.45), 0.14, tint=MID)
    r = size * 0.42
    k._atlas(k.turned(lamps, (0, 0, z + 0.45), [(0, r * 0.6), (size * 0.25, r), (size * 0.6, r * 0.8)], 8), "ember")
    k.turned(frame, (0, 0, z + 0.45 + size * 0.6), [(0, r * 1.5), (0.08, r * 1.3), (size * 0.35, r * 0.2)], 8, MID)


def wreck(lod):
    """Obstacle, radius 1: a solid lump of hull and ceramic jammed into the deck."""
    k = Kit("Wreck", lod)
    k.turned(trim, (0, 0, -0.1), [(0, 0.86), (0.5, 0.95), (1.2, 0.8), (1.6, 0.42)], 7, MID)
    k.box(trim, (0.1, 0.02, 1.05), (1.5, 0.5, 1.2), LIGHT, bevel=0.1, yaw=0.5, roll=0.4)
    k.box(trim, (-0.28, -0.2, 0.75), (1.0, 1.1, 0.34), MID, bevel=0.08, yaw=-0.4, pitch=0.35)
    k.beam(frame, (-0.5, 0.3, 0.3), (0.3, -0.4, 2.1), 0.24, tint=LIGHT)
    for a in (0.0, 2.09, 4.19):
        k.lamp("ember", (math.cos(a) * 0.9, math.sin(a) * 0.9, 0.5), (0.3, 0.3, 0.75))
    beacon(k, 1.55, 0.85)
    return k.build(True, 0.8)


def bollard(lod):
    """Obstacle: a containment post with a lit amber band."""
    k = Kit("Bollard", lod)
    k.turned(hull, (0, 0, 0), [(0, 1.0), (0.3, 1.0), (0.45, 0.66), (2.3, 0.58), (2.55, 0.94), (2.95, 0.92), (3.15, 0.45)], 12, LIGHT)
    for z in (0.9, 2.0):
        k.turned(trim, (0, 0, z), [(0, 0.78), (0.16, 0.78)], 12, LIGHT)
    k._atlas(k.turned(lamps, (0, 0, 1.1), [(0, 0.66), (0.8, 0.66)], 12), "ember")
    beacon(k, 3.1)
    return k.build(True, 0.8)


def drone(lod):
    """Obstacle: a hovering sentry, its ring turning."""
    k = Kit("SentryDrone", lod)
    k.turned(hull, (0, 0, 0.6), [(0, 0.2), (0.35, 0.72), (0.9, 0.72), (1.25, 0.24)], 8, LIGHT)
    for j in range(4):
        a = j * math.tau / 4
        d = Vector((math.cos(a), math.sin(a), 0))
        k.beam(frame, d * 0.5 + Vector((0, 0, 1.2)), d * 0.98 + Vector((0, 0, 1.2)), 0.22, tint=MID)
        k.box(trim, d * 0.95 + Vector((0, 0, 1.2)), (0.2, 0.42, 0.7), MID, bevel=0.05, yaw=a)
    k._atlas(k.turned(lamps, (0, 0, 1.04), [(0, 0.76), (0.28, 0.76)], 12), "ember")
    beacon(k, 1.85)
    return k.build(True, 0.8)


def skid(lod):
    """Obstacle: a fallen containment block with a lamp at either end."""
    k = Kit("Skid", lod)
    k.prism(hull, [(-1.05, 0), (1.05, 0), (0.85, 0.5), (0.55, 1.6), (-0.55, 1.6), (-0.85, 0.5)], -0.55, 0.55, LIGHT)
    k.box(trim, (0, 0, 1.66), (1.3, 1.2, 0.16), LIGHT, bevel=0.02)
    for y in (-0.57, 0.57):
        k._atlas(k.box(lamps, (0, y, 1.0), (1.2, 0.06, 0.34)), "ember")
    for x in (-0.52, 0.52):
        k.beam(frame, (x, 0, 1.7), (x, 0, 2.15), 0.12, tint=MID)
        k.lamp("ember", (x, 0, 2.3), (0.3, 0.3, 0.32))
    return k.build(True, 0.6)


def torn_stub(lod):
    """The end of the rail torn out at the secret way: bent steel and a lamp still burning. Pivot at
    deck height on the rail's line."""
    k = Kit("TornStub", lod)
    k.box(hull, (0.2, 0, 0.5), (0.9, 0.8, 1.0), MID, bevel=0.1)
    for y, lean in ((-0.3, 0.9), (0.25, -0.5)):
        k.beam(frame, (0.2, y, 0.9), (-0.25, y + lean, 2.0), 0.2, tint=LIGHT)
    k.beam(frame, (0.35, 0, 1.0), (0.35, 0, 2.3), 0.18, tint=MID)
    k.lamp("ember", (0.35, 0, 2.6), (0.55, 0.55, 0.6))
    return k.build(True, 0.6)


def deck_sample(lod):
    """Never placed: it brings the deck's material into the kit."""
    k = Kit("DeckSample", lod)
    k.box(plates, (0, 0, -0.5), (1, 1, 1))
    return k.build(False)


MODULES = [
    ("DeckSample", deck_sample, False),
    ("TornStub", torn_stub, False),
    ("Barrier", lambda lod: barrier(lod, 1), True),
    ("BarrierLeft", lambda lod: barrier(lod, -1), True),
    ("Kerb", kerb, False),
    ("Keel", keel, True),
    ("Pylon", pylon, True),
    ("CollarA", collar("CollarA", set(range(12)) - {4}, 5), True),
    ("CollarB", collar("CollarB", {0, 1, 2, 5, 6, 8, 9, 10, 11}, 9), True),
    ("ArcA", section("ArcA", 760, 92, 70, 9, 11), True),
    ("ArcB", section("ArcB", 520, 72, 56, 7, 17, (True, True)), True),
    ("HullA", section("HullA", 230, 80, 60, 8, 41, (False, True)), True),
    ("HullB", section("HullB", 140, 56, 46, 5, 43, (True, False)), True),
    ("HullC", section("HullC", 84, 40, 34, 4, 47, (True, True)), True),
    ("MirrorFrame", mirror_frame, False),
    ("GirderA", girder("GirderA", 51, 130, 14, 16), True),
    ("GirderB", girder("GirderB", 53, 84, 8, -12), True),
    ("Spire", spire, True),
    ("ChunkA", chunk("ChunkA", 61, 6), True),
    ("ChunkB", chunk("ChunkB", 63, 4), True),
    ("ChunkC", chunk("ChunkC", 67, 8), True),
    ("StartGate", start_gate, False),
    ("RouteArch", route_arch, False),
    ("ArrowPost", arrow_post, False),
    ("JumpLip", jump_lip, False),
    ("Wreck", wreck, False),
    ("Bollard", bollard, False),
    ("SentryDrone", drone, False),
    ("Skid", skid, False),
]


def build(glb):
    clear_scene()
    for name, make, far in MODULES:
        make(0)
        if far:
            obj = make(1)
            obj.name = obj.data.name = name + "_far"
    export(glb, export_vertex_color="ACTIVE", export_all_vertex_colors=False)
