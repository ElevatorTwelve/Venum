"""Leviathan Causeway's kit: the sea causeway and its parapets, the bones of the leviathan it
runs through, the lighthouse and the sea gate.

Five shared materials for every module, so that they batch. Curved work is lofted with UVs that
run on round it and along it; flat blocks are box projected. All in metres over tiling maps.
Built +Y forward, +Z up. See src/view/worlds/ocean/kit.ts for the contract.
"""

import math

import numpy as np
from common import Model, clear_scene, export, face_normals, join, material, vertex_occlusion
from mathutils import Vector
from tex import noise3

from .textures import ATLAS

stone = material("lv_stone", "3a4246", 0.02, 0.7)
bone = material("lv_bone", "6a6a62", 0.04, 0.6)
iron = material("lv_iron", "333a40", 0.6, 0.45)
basalt = material("lv_rock", "2c3236", 0.02, 0.55)
glowing = material("lv_glow", "101012", 0.2, 0.4)

TILE = {"lv_stone": 8, "lv_rock": 8, "lv_bone": 10, "lv_iron": 4}
LIGHT, MID, DARK, BLACK = (1.0, 1.0, 1.0), (0.6, 0.6, 0.62), (0.32, 0.33, 0.36), (0.07, 0.075, 0.085)
OLD = (0.72, 0.7, 0.66)


def rough(points, amount, size, seed):
    """Push points about by smooth noise, `amount` metres over features of `size` metres."""
    p = np.array(points, dtype=np.float32)
    if not amount:
        return p
    out = p.copy()
    for k in range(3):
        a = noise3(p[:, 0] / size, p[:, 1] / size, p[:, 2] / size, seed + k) - 0.5
        b = noise3(p[:, 0] / size * 3.1, p[:, 1] / size * 3.1, p[:, 2] / size * 3.1, seed + 7 + k) - 0.5
        out[:, k] += (a * 2 + b * 0.7) * amount
    return out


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
        return self._done(self.m.box("b", mat, centre, size, bevel=0.0 if self.lod else bevel, **turn), tint)

    def loft(self, mat, sections, tint=LIGHT, amount=0.0, size=4.0, seed=1, closed=False):
        """Skin rings of equal length into one welded, capped solid with continuous UVs.
        `closed` joins the last ring to the first instead of capping."""
        n, rows = len(sections[0]), len(sections)
        verts = rough([v for ring in sections for v in ring], amount, size, seed)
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
        # Distance round the ring and along the skin, from the mean ring, so that rows line up.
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

    def spine(self, mat, points, radii, sides=12, tint=LIGHT, squash=1.0, amount=0.0, size=4.0, seed=1, samples=4, up=(0, 0, 1)):
        """A tapering, curving solid through `points`, its radius from `radii` at each of them.
        `squash` flattens it along the side that faces `up`."""
        pts = [Vector(p) for p in points]
        steps = 2 if self.lod else samples
        ends = [pts[0] * 2 - pts[1], *pts, pts[-1] * 2 - pts[-2]]
        path, thick = [], []
        for i in range(1, len(ends) - 2):
            p0, p1, p2, p3 = ends[i - 1 : i + 3]
            for s in range(steps):
                t = s / steps
                path.append(0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t**3))
                thick.append(radii[i - 1] + (radii[i] - radii[i - 1]) * t)
        path.append(pts[-1])
        thick.append(radii[-1])
        sides = self.n(sides)
        sections, u = [], None
        for i, p in enumerate(path):
            d = (path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]).normalized()
            if u is None:
                u = Vector(up).cross(d)
                u = d.orthogonal() if u.length < 1e-3 else u
            u = (u - d * u.dot(d)).normalized()
            v = d.cross(u)
            sections.append([p + (u * math.cos(k * math.tau / sides) + v * math.sin(k * math.tau / sides) * squash) * thick[i] for k in range(sides)])
        return self.loft(mat, sections, tint, amount if not self.lod else amount * 0.5, size, seed)

    def turned(self, mat, origin, profile, sides, tint=LIGHT, amount=0.0, seed=1, size=6.0, stretch=(1, 1), phase=0.0):
        """A lathe about the vertical: `profile` is (height, radius) pairs."""
        x, y, z = origin
        sides = self.n(sides, 8)
        sections = [
            [Vector((x + math.cos(phase + k * math.tau / sides) * r * stretch[0], y + math.sin(phase + k * math.tau / sides) * r * stretch[1], z + h)) for k in range(sides)]
            for h, r in profile
        ]
        return self.loft(mat, sections, tint, amount, size, seed)

    def extrude(self, mat, outline, x0, x1, tint=LIGHT):
        """A (y, z) outline extruded along x."""
        return self.loft(mat, [[Vector((x, y, z)) for y, z in outline] for x in (x0, x1)], tint)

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

    def _atlas(self, part, region):
        u0, v0, u1, v1 = ATLAS[region]
        part.uv = np.tile(np.array(((u0 + u1) / 2, (v0 + v1) / 2)), (len(part.t), 3, 1))
        part.tint = LIGHT
        return part

    def lamp(self, region, centre, size, **turn):
        """A glowing bar of one colour."""
        return self._atlas(self.m.box("g", glowing, centre, size, **turn), region)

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
        # add() may turn a lone quad around; put its face back to the front.
        n, _ = face_normals(part.v, part.t)
        front = np.array(r.cross(u))
        for f in np.nonzero(n @ front < 0)[0]:
            part.t[f] = part.t[f][::-1]
            part.uv[f] = part.uv[f][::-1]
        part.tint = LIGHT
        return part

    # Finishing ------------------------------------------------------------------------------

    def project(self):
        """Box projection for the parts that have no UVs of their own: flat blocks."""
        for part in self.m.parts:
            if part.mat == glowing or getattr(part, "uv", None) is not None:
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
        shade = vertex_occlusion(self.m, reach=reach, strength=0.75) if occlude and self.lod == 0 else None

        def colour(part):
            return shade(part) if shade and part.mat != glowing else np.ones((len(part.t), 3))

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
    """4 m of parapet: a coped stone wall with iron stanchions and a recess for the chevrons.
    `side` 1 has the road on -X. Arrows point along +Y."""
    name = "Barrier" if side > 0 else "BarrierLeft"
    k = Kit(name, lod)
    wall = [(-0.14, 0), (0.46, 0), (0.46, 0.9), (0.4, 0.96), (-0.04, 0.96), (-0.04, 0.3), (-0.14, 0.2)]
    if lod:
        k.prism(stone, [(-0.14, 0), (0.46, 0), (0.46, 1.18), (-0.14, 1.18)], -2, 2, MID)
        k.panel("chevron", (-0.155, 0, 0.62), (0, -1, 0), (0, 0, 1), (2.9, 0.46))
        if side < 0:
            mirror(k)
        return k.build(False)
    k.prism(stone, wall, -1.97, 1.97, MID)
    # Coping stones, each a little out of line.
    for i in range(3):
        y = -1.32 + i * 1.32
        lift = k.rng.uniform(-0.015, 0.015)
        k.box(stone, (0.19, y, 1.05 + lift), (0.72, 1.28, 0.18), LIGHT, bevel=0.035)
    # Stanchions at the joints.
    for y in (-1.93, 1.93):
        k.box(iron, (-0.09, y, 0.6), (0.2, 0.13, 1.2), DARK, bevel=0.02)
        k.box(iron, (-0.09, y, 1.22), (0.26, 0.18, 0.07), MID, bevel=0.012)
    k.box(iron, (-0.075, 0, 0.62), (0.08, 3.2, 0.58), BLACK)
    k.panel("chevron", (-0.12, 0, 0.62), (0, -1, 0), (0, 0, 1), (3.0, 0.46))
    k.box(iron, (-0.13, 0, 0.89), (0.16, 3.3, 0.05), DARK, bevel=0.01)
    k.box(iron, (-0.13, 0, 0.35), (0.1, 3.3, 0.04), DARK)
    k.spine(iron, [(0.05, -2, 1.34), (0.05, 2, 1.34)], [0.055, 0.055], 6, MID, samples=1)
    for y in (-0.7, 0.7):
        k.box(iron, (0.05, y, 1.23), (0.08, 0.08, 0.2), DARK)
    # Outside: a scupper spout and a corbel course that catch the moon.
    k.box(stone, (0.52, 0, 0.12), (0.2, 4, 0.22), MID, bevel=0.03)
    k.box(iron, (0.56, 0.9, 0.34), (0.3, 0.34, 0.16), BLACK, bevel=0.02)
    for y in (-1.0, 1.0):
        k.box(stone, (0.42, y, -0.5), (0.5, 0.42, 0.55), MID)
    if side < 0:
        k.project()
        mirror(k)
    return k.build(True, 0.5)


def kerb(lod):
    """4 m of the deck's edge: an iron drain grating beside a granite set."""
    k = Kit("Kerb", lod)
    k.box(stone, (0.34, 0, 0.03), (0.2, 3.96, 0.1), MID, bevel=0.018)
    k.box(iron, (-0.05, 0, -0.05), (0.6, 4, 0.04), BLACK)
    k.box(iron, (-0.36, 0, 0.012), (0.07, 4, 0.045), MID, bevel=0.008)
    for i in range(20):
        k.box(iron, (-0.05, -1.9 + i * 0.2, 0.01), (0.56, 0.085, 0.028), DARK)
    return k.build(False)


def rail_low(lod):
    """4 m of open edge for the RIGHT side, road at -X: iron posts, a slung chain and the corbels
    under the deck's lip, so that the sea is seen through."""
    k = Kit("RailLow", lod)
    for y in (-1.95, 0.0):
        k.turned(iron, (0.12, y, 0), [(0, 0.14), (0.14, 0.14), (0.22, 0.085), (0.62, 0.075), (0.68, 0.13), (0.8, 0.05)], 8, MID)
        k.box(stone, (0.42, y + 0.98, -0.5), (0.5, 0.42, 0.55), MID, bevel=0.05)
    if not lod:
        for y0 in (-1.95, 0.0):
            k.spine(iron, [(0.12, y0, 0.58), (0.12, y0 + 0.97, 0.36), (0.12, y0 + 1.95, 0.58)], [0.035, 0.035, 0.035], 5, DARK)
        k.box(stone, (0.14, 0, 0.06), (0.62, 3.96, 0.14), MID, bevel=0.03)
    return k.build(False)


def deck_rib(lod):
    """An iron frame under the deck and up both of its edges. Pivot on the road's centre."""
    k = Kit("DeckRib", lod)
    k.box(iron, (0, 0, -2.0), (27.9, 0.7, 0.45), DARK)
    for s in (-1, 1):
        k.box(iron, (s * 13.92, 0, -1.05), (0.36, 0.7, 2.1), DARK)
        if not lod:
            k.box(iron, (s * 14.0, 0, -0.1), (0.46, 0.95, 0.2), MID)
            k.beam(iron, (s * 13.8, 0, -2.1), (s * 9.5, 0, -2.75), 0.3, tint=BLACK)
            for z in (-0.6, -1.55):
                k.box(iron, (s * 14.14, 0, z), (0.1, 0.16, 0.16), MID)
    return k.build(False)


def lamp_post(lod):
    """A sea-wall lamp: a cast iron mast, its head reaching toward -X over the road."""
    k = Kit("LampPost", lod)
    k.turned(stone, (0, 0, -2.4), [(0, 0.7), (2.4, 0.62), (3.0, 0.42), (3.3, 0.36)], 8, MID)
    k.spine(iron, [(0, 0, 0.8), (0, 0, 5.6), (-0.35, 0, 6.9), (-1.6, 0, 7.45), (-2.5, 0, 7.25)], [0.2, 0.14, 0.11, 0.09, 0.08], 8, MID, samples=5)
    for z in (1.0, 2.2, 5.5):
        k.turned(iron, (0, 0, z), [(0, 0.26), (0.14, 0.26)], 8, DARK)
    k.spine(iron, [(-0.08, 0, 5.2), (-0.7, 0, 6.3), (-1.5, 0, 7.25)], [0.05, 0.05, 0.05], 6, DARK)
    # Hood and lantern.
    k.turned(iron, (-2.5, 0, 6.75), [(0, 0.52), (0.14, 0.56), (0.42, 0.3), (0.55, 0.08)], 10, DARK)
    k.lamp("hot", (-2.5, 0, 6.68), (0.42, 0.42, 0.12))
    k.lamp("sodium", (-2.5, 0, 6.6), (0.26, 0.26, 0.06))
    return k.build(True, 0.6)


def start_gate(lod):
    """The sea gate over the grid: two battered stone towers with lantern rooms, an iron lintel."""
    k = Kit("StartGate", lod)
    for s in (-1, 1):
        x = s * 16.6
        k.turned(stone, (x, 0, -12), [(0, 5.0), (12, 4.2), (13, 3.6), (27, 3.0), (27.6, 3.7), (28.8, 3.7)], 8, MID, phase=math.pi / 8)
        for z in (3.0, 8.0, 13.0):
            k.turned(stone, (x, 0, z), [(0, 4.0 - z * 0.04), (0.35, 4.0 - z * 0.04)], 8, LIGHT, phase=math.pi / 8)
        # Lantern room, mullions and a domed cap.
        k.turned(iron, (x, 0, 16.8), [(0, 2.75), (0.4, 2.75)], 8, DARK)
        for j in range(8):
            a = j * math.tau / 8 + math.pi / 8
            k.beam(iron, (x + math.cos(a) * 2.55, math.sin(a) * 2.55, 16.8), (x + math.cos(a) * 2.55, math.sin(a) * 2.55, 20.4), 0.22, tint=DARK)
        k.turned(iron, (x, 0, 20.4), [(0, 3.1), (0.45, 3.1), (1.8, 1.7), (2.7, 0.3), (4.6, 0.1)], 8, DARK)
        k._atlas(k.turned(glowing, (x, 0, 17.3), [(0, 1.2), (2.8, 1.2)], 8), "hot")
        # Slit windows toward the grid.
        for z in (5.4, 10.4):
            k.lamp("sodium", (x - s * 1.2, -3.78 + z * 0.03, z), (0.34, 0.2, 1.5))
    # The lintel: a riveted box girder, the sign's recess, sodium strips under it.
    k.box(iron, (0, 0, 9.45), (26.2, 1.6, 2.3), MID, bevel=0.12)
    k.box(iron, (0, 0, 10.85), (27.4, 2.3, 0.4), DARK, bevel=0.06)
    k.box(iron, (0, -0.85, 9.45), (13.6, 0.12, 1.85), BLACK)
    for i in range(-6, 7):
        k.box(iron, (i * 2.1, 0, 8.28), (0.24, 1.9, 0.16), DARK)
    for s in (-1, 1):
        k.spine(iron, [(s * 13.4, 0, 6.0), (s * 11.4, 0, 8.0), (s * 8.6, 0, 8.45)], [0.35, 0.3, 0.2], 8, DARK)
        k.lamp("sodium", (s * 9.8, -0.86, 9.45), (4.6, 0.08, 0.2))
        for i in range(3):
            k.turned(iron, (s * (3 + i * 3.6), 0, 11.05), [(0, 0.5), (0.5, 0.35), (1.3, 0.08)], 6, DARK)
    return k.build(True, 2.5)


# The causeway --------------------------------------------------------------------------------


def outline_pier(half, thick, point):
    """A pier's plan: pointed cutwaters at either side."""
    return [(-half, -thick), (half, -thick), (half + point, 0), (half, thick), (-half, thick), (-half - point, 0)]


def pier(name, seed, thick, courses, niches):
    def make(lod):
        """A pier under the deck: pivot at its TOP, 110 m down into the sea."""
        k = Kit(name, lod)
        rows = [(0.0, 12.6, thick + 0.8, 1.6), (-1.6, 12.6, thick + 0.8, 1.6), (-2.2, 11.4, thick, 3.2), (-18, 11.8, thick + 0.2, 3.6), (-46, 12.6, thick + 0.9, 4.4), (-110, 14.5, thick + 2.0, 6)]
        k.loft(stone, [[Vector((x, y, z)) for x, y in outline_pier(h, t, p)] for z, h, t, p in reversed(rows)], MID)
        if lod:
            return k.build(False)
        for z in courses:
            h = 11.4 + (-z) * 0.03
            k.loft(stone, [[Vector((x, y, z + dz)) for x, y in outline_pier(h + grow, thick + 0.1 + grow, 3.4)] for dz, grow in ((0, 0.3), (0.55, 0.3), (0.85, 0))], LIGHT)
        for i in range(-3, 4):
            for s in (-1, 1):
                k.box(stone, (i * 3.3, s * (thick + 0.55), -2.35), (0.9, 1.0, 1.1), MID)
        for x, z in niches:
            for s in (-1, 1):
                y = s * (thick + 0.28 + (-z) * 0.008)
                k.box(iron, (x, y, z), (2.0, 0.5, 2.8), BLACK, bevel=0.1)
                k.box(stone, (x, y + s * 0.18, z + 1.6), (2.6, 0.7, 0.45), LIGHT, bevel=0.06)
        # Iron mooring rings and a drain stain down the face.
        for s in (-1, 1):
            k.spine(iron, [(s * 4.0, -(thick + 0.45), -3), (s * 4.1, -(thick + 0.7), -12), (s * 4.0, -(thick + 0.8), -24)], [0.34, 0.34, 0.34], 8, DARK)
        return k.build(True, 3.0)

    return make


def span(name, crown, spring, arches, seed):
    def make(lod):
        """36 m of arched masonry between two piers, under the deck: pivot on its top."""
        k = Kit(name, lod)
        half = 18.0
        steps = 4 if lod else 12
        curve = []
        for a in range(arches):
            w = half * 2 / arches
            mid = -half + w * (a + 0.5)
            r = w / 2 - (1.6 if arches > 1 else 3.2)
            curve.append([(mid - math.cos(math.pi * i / steps) * r, spring + math.sin(math.pi * i / steps) * (crown - spring)) for i in range(steps + 1)])
        outline = [(-half, 0), (-half, spring - 1.4)]
        for c in curve:
            outline += [(c[0][0], spring - 1.4), *c, (c[-1][0], spring - 1.4)]
        outline += [(half, spring - 1.4), (half, 0)]
        k.extrude(stone, outline, -11.2, 11.2, MID)
        if lod:
            return k.build(False)
        k.box(stone, (0, 0, -0.45), (24.6, 36.0, 0.5), LIGHT, bevel=0.08)
        for side in (-1, 1):
            x = side * 11.25
            for c in curve:
                # Voussoirs round the arch, proud of the face.
                for i in range(len(c) - 1):
                    (y0, z0), (y1, z1) = c[i], c[i + 1]
                    mid_y, mid_z = (y0 + y1) / 2, (z0 + z1) / 2
                    length = math.hypot(y1 - y0, z1 - z0)
                    angle = math.atan2(z1 - z0, y1 - y0)
                    lift = k.rng.uniform(0.0, 0.18)
                    k.box(stone, (x + side * lift, mid_y - math.sin(angle) * 0.45, mid_z + math.cos(angle) * 0.45), (0.5, length * 0.92, 1.15), LIGHT, pitch=angle)
            for y in range(-15, 16, 5):
                k.box(stone, (x + side * 0.35, y, -1.15), (0.9, 0.9, 0.95), MID)
        # Drain spouts and a hanging pipe under the deck.
        for y in (-9, 9):
            k.spine(iron, [(12.1, y, -1.6), (13.0, y, -1.9), (13.3, y, -2.7)], [0.22, 0.2, 0.2], 8, DARK)
            k.spine(iron, [(-12.1, y, -1.6), (-13.0, y, -1.9), (-13.3, y, -2.7)], [0.22, 0.2, 0.2], 8, DARK)
        return k.build(True, 3.0)

    return make


def tetrapod(k, at, size, turn):
    centre = Vector(at)
    corners = [Vector((0, 0, 1)), Vector((0.943, 0, -0.333)), Vector((-0.471, 0.816, -0.333)), Vector((-0.471, -0.816, -0.333))]
    a, b, c = turn
    ca, sa, cb, sb, cc, sc = math.cos(a), math.sin(a), math.cos(b), math.sin(b), math.cos(c), math.sin(c)
    for v in corners:
        x, y, z = v
        x, y = x * ca - y * sa, x * sa + y * ca
        y, z = y * cb - z * sb, y * sb + z * cb
        z, x = z * cc - x * sc, z * sc + x * cc
        d = Vector((x, y, z))
        k.spine(basalt, [centre, centre + d * size], [size * 0.42, size * 0.2], 8, (0.45, 0.48, 0.5), samples=1, seed=int(size * 7))


def breaker(name, seed, count):
    def make(lod):
        """Wave breaking concrete heaped at a pier's foot. Pivot at the waterline."""
        k = Kit(name, lod)
        rng = np.random.default_rng(seed)
        for i in range(max(3, count // 2) if lod else count):
            a = i * 2.39 + rng.random()
            r = 1.6 + 5.4 * math.sqrt((i + 0.5) / count)
            z = 2.0 - r * 0.42 + rng.uniform(-0.6, 0.8)
            tetrapod(k, (math.cos(a) * r * 1.2, math.sin(a) * r, z), rng.uniform(2.3, 3.2), rng.uniform(0, math.tau, 3))
        return k.build(True, 2.0)

    return make


def column(k, x, y, radius, top, turn, lean, sides):
    """One column of basalt: a many sided prism in three drums, each a little out of line, with a
    broken, bevelled head. Dark and wet up to the tide line."""
    rng = k.rng
    angles = [turn + i * math.tau / sides + rng.uniform(-0.18, 0.18) for i in range(sides)]
    radii = [radius * rng.uniform(0.85, 1.12) for _ in angles]
    slope = (rng.uniform(-0.28, 0.28), rng.uniform(-0.28, 0.28))
    cuts = [-12.0, min(2.6, top * 0.3), top * rng.uniform(0.45, 0.7), top]
    for n, (low, high) in enumerate(zip(cuts, cuts[1:])):
        dx, dy = (rng.uniform(-0.09, 0.09) * radius, rng.uniform(-0.09, 0.09) * radius) if n else (0, 0)
        grow = (1.08, 0.98, 0.9)[n]

        def ring(z, scale, tilt):
            return [
                Vector((x + dx + lean[0] * z + math.cos(a) * r * scale * grow, y + dy + lean[1] * z + math.sin(a) * r * scale * grow,
                        z + tilt * (math.cos(a) * r * slope[0] + math.sin(a) * r * slope[1])))
                for a, r in zip(angles, radii)
            ]

        lip = min(0.9, (high - low) * 0.18)
        shade = (0.3, 0.33, 0.38) if n == 0 else (rng.uniform(0.62, 0.9),) * 3
        k.loft(basalt, [ring(low, 1, 0), ring(high - lip, 1, 1), ring(high, 0.8, 1)], shade)


def rock(name, seed, radius, height, count):
    def make(lod):
        """A sea stack: a bundle of basalt columns, the tallest in the middle. Pivot at the
        waterline."""
        k = Kit(name, lod)
        k.rng = np.random.default_rng(seed)
        for i in range(max(3, count // 3) if lod else count):
            a = i * 2.39996 + seed
            out = radius * 0.86 * math.sqrt(i / count)
            top = height * (1.0 - 0.72 * (out / radius) ** 1.3) * k.rng.uniform(0.72, 1.08)
            wide = radius * k.rng.uniform(0.27, 0.4) * (1.7 if lod else 1)
            x, y = math.cos(a) * out, math.sin(a) * out
            column(k, x, y, wide, max(2.5, top), k.rng.uniform(0, 1), (x * 0.0022, y * 0.0022), 5 if lod else 7)
        return k.build(True, radius * 0.4)

    return make


# The leviathan -------------------------------------------------------------------------------


def disc(k, at, rx, rz, depth, tint=OLD, seed=1):
    """A vertebra's body: a waisted drum along Y."""
    x, y, z = at
    sides = k.n(16, 8)
    sections = []
    for d, grow in ((-0.5, 0.86), (-0.42, 1.0), (-0.2, 0.74), (0.2, 0.74), (0.42, 1.0), (0.5, 0.86)):
        sections.append([Vector((x + math.cos(i * math.tau / sides) * rx * grow, y + d * depth, z + math.sin(i * math.tau / sides) * rz * grow)) for i in range(sides)])
    k.loft(bone, sections, tint, 0.0 if k.lod else rx * 0.07, rx * 0.5, seed)


def ruin(lod):
    """A drowned sea fort's tower, its crown broken, one lamp still lit. Pivot at the waterline."""
    k = Kit("Ruin", lod)
    rng = np.random.default_rng(64)
    sides = 10 if lod else 24
    crown = [50 + 18 * max(0, math.sin(i / sides * math.tau + 0.6)) + rng.uniform(-4, 4) for i in range(sides)]

    def ring(r, z):
        return [Vector((math.cos(i * math.tau / sides) * r, math.sin(i * math.tau / sides) * r, z if z is not None else crown[i])) for i in range(sides)]

    # Out up to the broken crown and back down its inside, one closed skin.
    k.loft(stone, [ring(11.5, -12), ring(10.2, 6), ring(8.6, 34), ring(8.2, None), ring(6.2, None), ring(6.6, 34), ring(8.0, -12)], (0.55, 0.58, 0.62))
    for z, r in ((3.0, 11.6), (30.0, 9.6), (44.0, 9.2)):
        k.turned(stone, (0, 0, z), [(0, r - 0.6), (0.8, r), (1.8, r - 0.6)], 24, MID)
    if not lod:
        for j in range(14):
            a = j * 2.4
            z = 9 + (j * 7) % 38
            r = float(np.interp(z, [6, 34, 60], [10.2, 8.6, 8.2]))
            k.box(iron, (math.cos(a) * r, math.sin(a) * r, z), (0.7, 1.7, 3.0), BLACK, yaw=a)
            k.box(stone, (math.cos(a) * (r + 0.1), math.sin(a) * (r + 0.1), z + 1.8), (0.9, 2.3, 0.5), LIGHT, yaw=a)
        for j in range(9):
            a = j * 1.9 + 0.5
            k.box(stone, (math.cos(a) * 13, math.sin(a) * 13, -0.5 + j % 3), (4.5, 3.2, 3.0), MID, bevel=0.3, yaw=a, pitch=rng.uniform(-0.5, 0.5))
    # A gallery bracket and its lamp, on the side toward -X.
    k.spine(iron, [(-8.6, 0, 36), (-12.5, 0, 39.5), (-13.5, 0, 39.2)], [0.45, 0.35, 0.3], 8, MID)
    k.turned(iron, (-13.5, 0, 38.0), [(0, 1.0), (0.4, 1.1), (1.2, 0.3)], 10, DARK)
    k.lamp("hot", (-13.5, 0, 37.6), (1.1, 1.1, 0.9))
    return k.build(True, 4.0)


def vertebra(name, seed, tall, fins):
    def make(lod):
        """One vertebra of the great back, along Y, about its own centre: drum, blade, processes."""
        k = Kit(name, lod)
        disc(k, (0, 0, 0), 5.2, 4.6, 7.4, seed=seed)
        # The neural arch and its blade, raked back.
        k.spine(bone, [(0, 0.8, 3.0), (0, -0.2, 7.0), (0, -2.0, 4.5 + tall * 0.6), (0, -4.6, 4.0 + tall)], [2.6, 1.5, 1.05, 0.3], 10, OLD, squash=2.1, amount=0.25, size=3, seed=seed + 1, up=(0, 1, 0))
        for s in (-1, 1):
            k.spine(bone, [(s * 3.6, 0, 1.0), (s * 8.2, -0.8, 1.8), (s * 11.4, -2.4, 1.0)], [1.9, 1.0, 0.25], 10, OLD, squash=0.55, amount=0.2, size=2.5, seed=seed + 3 + s)
            if fins:
                k.spine(bone, [(s * 1.6, -1.0, 3.6), (s * 4.4, -3.6, 4.0 + tall * 0.55), (s * 5.4, -7.0, 3.8 + tall * 0.7)], [0.9, 0.55, 0.12], 8, MID, squash=1.4, seed=seed + 5)
        return k.build(True, 3.0)

    return make


def rib_arch(name, seed, broken=0, lean=0.0):
    def make(lod):
        """One pair of ribs over the causeway and the vertebra that carries them. Pivot on the
        deck's centre; clear inside |x| 17 below 16 m. The tips run down into the sea."""
        k = Kit(name, lod)
        rng = np.random.default_rng(seed)
        top = 37.0
        disc(k, (0, 0, top), 4.6, 4.0, 6.6, seed=seed)
        k.spine(bone, [(0, 0.4, top + 2), (0, -1.4, top + 8), (lean * 0.5, -4.4, top + 13)], [2.0, 1.0, 0.2], 10, OLD, squash=2.0, amount=0.2, size=3, seed=seed, up=(0, 1, 0))
        for s in (-1, 1):
            w = rng.uniform(0.96, 1.08)
            y = rng.uniform(-1.2, 1.2)
            points = [(s * 3.0, 0, top), (s * 13 * w, y * 0.4, top - 2), (s * 22.5 * w, y, top - 11), (s * 26.5 * w, y * 1.4, top - 27), (s * 26 * w, y * 1.6 - 1, top - 45), (s * 21.5, y * 2 - 2, top - 66), (s * 17.5, y * 2.4 - 3, top - 92)]
            radii = [2.7, 2.5, 2.15, 1.75, 1.4, 1.0, 0.4]
            if broken == s:
                # Snapped off: a stump with a splintered end, the rest fallen into the sea.
                k.spine(bone, points[:3], [2.7, 2.4, 1.7], 12, OLD, squash=1.35, amount=0.3, size=2.2, seed=seed + 2, up=(0, 1, 0))
                k.spine(bone, [points[2], (s * 23.6 * w, y + 0.6, top - 15), (s * 23 * w, y + 1.0, top - 18.5)], [1.6, 0.8, 0.15], 8, MID, squash=1.3, amount=0.5, size=1.2, seed=seed + 4, up=(0, 1, 0))
                k.spine(bone, [points[4], points[5], points[6]], [1.3, 1.0, 0.4], 10, MID, squash=1.3, amount=0.2, size=2.4, seed=seed + 5, up=(0, 1, 0))
            else:
                k.spine(bone, points[:5], radii[:5], 18, OLD, squash=1.4, amount=0.16, size=3.4, seed=seed + 2 + s, samples=9, up=(0, 1, 0))
                k.spine(bone, points[4:], radii[4:], 14, (0.36, 0.45, 0.4), squash=1.4, amount=0.16, size=3.4, seed=seed + 2 + s, samples=6, up=(0, 1, 0))
                if not lod:
                    # Where a rib was jointed: a knotted, lopsided swelling.
                    for i in (1, 3, 4):
                        p, q = Vector(points[i]), Vector(points[i + 1])
                        way = (q - p).normalized()
                        r = radii[i]
                        k.spine(bone, [p - way * r * 1.8, p - way * r * 0.3, p + way * r * 0.5, p + way * r * 1.7], [r * 0.95, r * 1.2, r * 1.12, r * 0.9], 14, OLD, squash=1.45, amount=0.45, size=1.6, seed=seed + 20 + i, samples=3, up=(0, 1, 0))
            # The head of the rib and the flange where it meets the spine.
            k.spine(bone, [(s * 3.2, 0.3, top - 0.6), (s * 7.6, 0.8, top + 1.6), (s * 10.5, 1.2, top + 0.6)], [1.8, 1.3, 0.4], 10, OLD, squash=0.8, amount=0.2, size=2, seed=seed + 8)
        return k.build(True, 4.0)

    return make


def rib_stray(lod):
    """A rib that has fallen and stands alone in the sea. Pivot at the waterline."""
    k = Kit("RibStray", lod)
    k.spine(bone, [(6, 0, -16), (2, 0, 6), (-3, 0.8, 22), (-11, 1.6, 33), (-21, 2.0, 36)], [3.4, 3.0, 2.2, 1.4, 0.3], 12, MID, squash=1.3, amount=0.4, size=3, seed=41, samples=5, up=(0, 1, 0))
    return k.build(True, 3.0)


def loop_bone(k, points, radii, seed, sides=10, tint=OLD):
    """A closed ring of bone through `points`, thick and thin as `radii` say."""
    sides = k.n(sides, 6)
    pts = [Vector(p) for p in points]
    n = len(pts)
    steps = 2 if k.lod else 5
    path, thick = [], []
    for i in range(n):
        p0, p1, p2, p3 = (pts[(i + d) % n] for d in (-1, 0, 1, 2))
        for s in range(steps):
            t = s / steps
            path.append(0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t**3))
            thick.append(radii[i] + (radii[(i + 1) % n] - radii[i]) * t)
    sections = []
    for i, p in enumerate(path):
        d = (path[(i + 1) % len(path)] - path[i - 1]).normalized()
        u = d.cross(Vector((0, 1, 0))).normalized()
        v = d.cross(u)
        sections.append([p + (u * math.cos(j * math.tau / sides) + v * math.sin(j * math.tau / sides) * 0.75) * thick[i] for j in range(sides)])
    k.loft(bone, sections, tint, 0.0 if k.lod else 0.5, 3.0, seed, closed=True)


def fluke(lod):
    """The tail: a stalk reared out of the sea and the two great fins it carried, ray by ray.
    Pivot at the waterline; the fins spread along X."""
    k = Kit("Fluke", lod)
    k.spine(bone, [(4, 14, -14), (1, 6, 18), (0, 0, 40), (0, -3, 56)], [9.5, 7.5, 5.5, 4.0], 16, OLD, amount=0.8, size=5, seed=121, samples=5, up=(0, 1, 0))
    for i in range(6):
        t = i / 5
        z, y = 2 + t * 46, 9 - t * 11
        for s in (-1, 1):
            k.spine(bone, [(s * 4, y, z), (s * (11 - t * 3), y - 1, z + 3)], [2.0, 0.4], 8, MID, seed=130 + i, up=(0, 1, 0))
    for s in (-1, 1):
        fans = []
        for j, (tipx, tipz, r) in enumerate(((66, 112, 3.6), (68, 90, 3.0), (60, 72, 2.6), (47, 60, 2.2), (32, 54, 1.9), (17, 52, 1.6))):
            tipx *= 1.0 if s > 0 else 0.86
            tipz *= 1.0 if s > 0 else 0.93
            root = (s * (1.5 + j * 0.3), -2, 52 - j * 1.2)
            knee = (s * tipx * 0.45, -3 - j * 0.3, root[2] + (tipz - root[2]) * 0.72 + 9)
            ray = [root, knee, (s * tipx * 0.8, -3, tipz + 4), (s * tipx, -3, tipz - 5)]
            fans.append([Vector(p) for p in ray])
            k.spine(bone, ray, [r * 1.25, r, r * 0.6, 0.25], 10, LIGHT, amount=0.3, size=2.5, seed=140 + j, samples=5, up=(0, 1, 0))
            # The knuckles where each ray was jointed.
            if not lod:
                k.spine(bone, [(knee[0] - s * 1.0, knee[1], knee[2] - 1.4), (knee[0] + s * 1.0, knee[1], knee[2] + 0.2)], [r * 1.05, r * 1.05], 10, OLD, samples=1)
        # The web between the rays, its trailing edge torn back to a different reach in each bay.
        for j, (a, b) in enumerate(zip(fans, fans[1:])):
            reach = (0.86, 0.7, 0.8, 0.58, 0.66)[j]

            def along(ray, u):
                x = min(u * 3, 2.999)
                i = int(x)
                return ray[i].lerp(ray[i + 1], x - i)

            steps = 3 if lod else 8
            sections = []
            for n in range(steps + 1):
                u = reach * n / steps
                ragged = 1 - 0.1 * ((n + j) % 2) if n == steps else 1
                p, q = along(a, u * ragged), along(b, u)
                sections.append([p, q, q + Vector((0, 1.1, 0)), p + Vector((0, 1.1, 0))])
            k.loft(bone, sections, MID, 0.0 if lod else 0.6, 3.0, 150 + j)
    return k.build(True, 6.0)


def pelvis(lod):
    """The hips, fallen on their edge: two great eyed blades and the fused bone between them.
    Pivot at the waterline; broad along X."""
    k = Kit("Pelvis", lod)
    for s in (-1, 1):
        lean = 1.0 if s > 0 else 0.82
        ring = [(s * 6, 0, 8), (s * 24, 2, -8), (s * 46, 0, 8), (s * 55, -4, 40), (s * 44, -8, 74 * lean), (s * 24, -5, 66 * lean), (s * 9, -2, 36)]
        loop_bone(k, ring, [8.0, 5.0, 6.5, 4.5, 6.0, 3.2, 6.0], 161 + s)
        k.spine(bone, [(s * 44, -8, 74 * lean), (s * 58, -11, 90 * lean), (s * 61, -12, 108 * lean)], [4.5, 2.4, 0.3], 10, LIGHT, amount=0.4, size=3, seed=165, up=(0, 1, 0))
        k.spine(bone, [(s * 9, -2, 36), (s * 30, -4, 44), (s * 54, -5, 42)], [3.6, 2.2, 3.0], 10, OLD, amount=0.4, size=3, seed=167, up=(0, 1, 0))
    for i in range(6):
        z = 4 + i * 9.5
        disc(k, (0, -i * 0.8, z), 8.6 - i * 0.7, 4.6, 6.0, seed=170 + i)
        k.spine(bone, [(0, 2, z + 1), (0, 8, z + 5), (0, 11 - i * 0.4, z + 11)], [2.4, 1.4, 0.3], 8, OLD, squash=2.0, seed=180 + i, up=(1, 0, 0))
    return k.build(True, 7.0)


def teeth(k, along, side, count, down, size, seed):
    """Curved teeth along a jaw line: `along(t)` gives the root at share `t`."""
    rng = np.random.default_rng(seed)
    for i in range(count):
        t = (i + 0.5) / count
        root = Vector(along(t))
        long = size * (0.55 + 0.75 * abs(math.sin(t * 9.0 + seed))) * rng.uniform(0.85, 1.15)
        tip = root + Vector((side * long * 0.12, -long * 0.38, down * long))
        mid = root + Vector((side * long * 0.3, -long * 0.04, down * long * 0.58))
        k.spine(bone, [root - Vector((0, 0, down * 1.0)), mid, tip], [long * 0.17, long * 0.12, 0.06], 8, (1.0, 0.99, 0.92), samples=3, seed=seed + i)


def skull(lod):
    """The leviathan's head, jaws agape. Pivot at the neck's joint; it looks along +Y."""
    k = Kit("Skull", lod)
    sides = k.n(28, 10)
    # (y, half width, top, bottom): a heavy brain case drawn out into a long beaked snout.
    frame = [(-6, 9, 9, -7), (4, 17, 17, -8), (16, 20, 19, -5), (27, 18, 15.5, -3.5), (36, 12.5, 11.5, -2.5), (48, 9.5, 9, -2), (62, 8.6, 7.4, -1.6), (76, 7.4, 6.4, -1.8), (88, 6, 5.2, -2.6), (97, 3.4, 2.6, -4.6), (101, 0.6, -2.4, -5.6)]
    if not lod:
        fine = []
        for a, b in zip(frame, frame[1:]):
            fine.append(a)
            fine.append(tuple((p + q) / 2 for p, q in zip(a, b)))
        frame = [*fine, frame[-1]]
    sections = []
    for y, w, t, b in frame:
        ring = []
        for i in range(sides):
            a = i * math.tau / sides
            c, s = math.cos(a), math.sin(a)
            # A flat palate under a ridged roof.
            x = w * math.copysign(abs(c) ** 0.8, c)
            z = t * abs(s) ** 0.75 if s >= 0 else b * abs(s) ** 0.5
            if s > 0.9:
                z *= 1.12
            ring.append(Vector((x, y, z)))
        sections.append(ring)
    k.loft(bone, sections, OLD, 0.0 if lod else 1.1, 7.0, 71)
    for s in (-1, 1):
        # Brow and cheek bars round a deep eye socket.
        ring = [Vector((s * (16.8 + 1.2 * math.sin(a)), 17 + math.cos(a) * 9.5, 4.5 + math.sin(a) * 8)) for a in np.linspace(0, math.tau, 8 if lod else 18, endpoint=False)]
        tube = []
        for i, p in enumerate(ring):
            d = (ring[(i + 1) % len(ring)] - ring[i - 1]).normalized()
            u = d.cross(Vector((1, 0, 0))).normalized()
            v = d.cross(u)
            tube.append([p + (u * math.cos(j * math.tau / k.n(10, 5)) + v * math.sin(j * math.tau / k.n(10, 5))) * 2.5 for j in range(k.n(10, 5))])
        k.loft(bone, tube, LIGHT, 0.0 if lod else 0.5, 3.0, 73, closed=True)
        k.spine(bone, [(s * 16.8, 18, 4.5), (s * 18.2, 17.5, 4.5)], [7.6, 7.0], 14, BLACK, squash=1.0, samples=1)
        # The brow's ridge running out along the snout, and the cheek arch below.
        k.spine(bone, [(s * 16, 4, 14), (s * 17, 20, 14.5), (s * 11, 40, 11), (s * 8, 66, 7.4), (s * 5.4, 90, 3.4)], [3.4, 3.8, 2.6, 1.8, 0.7], 12, LIGHT, amount=0.4, size=3, seed=74 + s)
        k.spine(bone, [(s * 14, -4, -2), (s * 19.5, 10, -5.5), (s * 15, 30, -3.5), (s * 9.4, 52, -2)], [4.0, 3.0, 2.4, 1.6], 12, OLD, amount=0.4, size=3, seed=76 + s)
        # Three horns swept back off the crown, the longest outermost.
        for j, (x0, z0, reach, rise, r) in enumerate(((13, 13, 40, 17, 4.6), (8, 17, 27, 17, 3.4), (16, 3, 26, 3, 3.0))):
            k.spine(bone, [(s * x0, 8, z0), (s * (x0 + 6), -8, z0 + rise * 0.55), (s * (x0 + 9), -reach * 0.75, z0 + rise * 0.85), (s * (x0 + 9), -reach, z0 + rise * 1.35)], [r, r * 0.66, r * 0.4, 0.15], 10, LIGHT, amount=0.3, size=2.5, seed=80 + j, samples=5)
        # Nostril.
        k.spine(bone, [(s * 4.0, 82, 5.0), (s * 4.6, 87, 4.6)], [1.6, 0.9], 8, BLACK, samples=1)

        def upper(t, s=s):
            y = 34 + t * 60
            return (s * float(np.interp(y, [34, 48, 62, 76, 88, 97], [11.6, 8.6, 7.8, 6.7, 5.4, 3.0])), y, -2.0)

        if not lod:
            teeth(k, upper, s, 13, -1, 9.5, 91 + s)
        # The lower jaw, dropped open.
        jaw = [(s * 15, 2, -7), (s * 14, 16, -19), (s * 10, 40, -29), (s * 6.4, 64, -37), (s * 2.6, 86, -43), (s * 0.4, 93, -43)]
        k.spine(bone, jaw, [4.4, 4.6, 3.6, 2.8, 2.2, 1.6], 14, OLD, squash=1.25, amount=0.5, size=4, seed=95 + s)

        def lower(t, jaw=jaw):
            y = 34 + t * 56
            ys = [p[1] for p in jaw]
            return (float(np.interp(y, ys, [p[0] for p in jaw])), y, float(np.interp(y, ys, [p[2] for p in jaw])) + 2.2)

        if not lod:
            teeth(k, lower, s, 11, 1, 8.0, 97 + s)
    return k.build(True, 7.0)


# The light -----------------------------------------------------------------------------------


def lighthouse(lod):
    """The great light on its rock. Pivot at the waterline; the lantern's centre is 131 m up."""
    k = Kit("Lighthouse", lod)
    k.turned(stone, (0, 0, -14), [(0, 46), (17, 40), (22, 30), (26, 27), (27, 21)], 18, (0.3, 0.33, 0.36), amount=0.0 if lod else 4.5, seed=55, size=9)
    k.turned(stone, (0, 0, 10), [(0, 22), (6, 21), (7, 17.5), (12, 16)], 8, MID, phase=math.pi / 8)
    tower = [(0, 14.5), (22, 12.2), (50, 10.6), (80, 9.6), (106, 9.0), (108, 11.0)]
    k.turned(stone, (0, 0, 20), tower, 20, MID)
    for z, r in ((42, 12.2), (70, 10.9), (100, 9.9)):
        k.turned(stone, (0, 0, z), [(0, r), (1.2, r + 0.6), (2.0, r - 0.2)], 20, LIGHT)
    # Gallery, lantern and dome.
    k.turned(stone, (0, 0, 128), [(0, 10.6), (1.6, 13.0), (2.6, 13.0)], 16, LIGHT)
    for j in range(16):
        a = j * math.tau / 16
        k.beam(iron, (math.cos(a) * 12.6, math.sin(a) * 12.6, 130.6), (math.cos(a) * 12.6, math.sin(a) * 12.6, 133.0), 0.3, tint=DARK)
        k.beam(iron, (math.cos(a) * 9.6, math.sin(a) * 9.6, 125.0), (math.cos(a) * 11.8, math.sin(a) * 11.8, 128.2), 0.9, tint=MID)
    k.turned(iron, (0, 0, 132.8), [(0, 12.8), (0.4, 12.8)], 16, DARK)
    k.turned(iron, (0, 0, 130.6), [(0, 7.8), (1.6, 7.8)], 16, DARK)
    glass = k.turned(glowing, (0, 0, 132.2), [(0, 6.6), (7.6, 6.6)], 16)
    k._atlas(glass, "hot")
    for j in range(12):
        a = j * math.tau / 12
        k.beam(iron, (math.cos(a) * 7.1, math.sin(a) * 7.1, 132.2), (math.cos(a) * 7.1, math.sin(a) * 7.1, 139.8), 0.55, tint=BLACK)
    k.turned(iron, (0, 0, 139.8), [(0, 8.8), (1.0, 8.8), (4.6, 6.0), (7.4, 2.4), (8.6, 1.4), (10, 1.6), (11.4, 0.4), (18, 0.15)], 16, DARK)
    # Windows climbing the shaft, and the keeper's block at the foot.
    for i, z in enumerate(range(36, 120, 14)):
        a = i * 2.2
        r = float(np.interp(z - 20, [p[0] for p in tower], [p[1] for p in tower]))
        k.lamp("sodium", (math.cos(a) * r, math.sin(a) * r, z), (0.9, 0.9, 2.2), yaw=a)
    for x, y, w, d, h in ((18, -6, 14, 11, 12), (-14, 14, 11, 9, 9)):
        k.box(stone, (x, y, 14 + h / 2), (w, d, h), MID, bevel=0.3)
        k.box(iron, (x, y, 14 + h + 0.6), (w + 1.2, d + 1.2, 1.2), DARK, bevel=0.3)
        for j in range(3):
            k.lamp("sodium", (x - w / 4 + j * w / 4, y - d / 2 - 0.05, 14 + h * 0.55), (0.9, 0.15, 1.3))
    return k.build(True, 8.0)


# Obstacles and markings ----------------------------------------------------------------------


def boulder(lod):
    """Obstacle, radius 1: a lump of the sea wall thrown on to the deck, iron cramp and all."""
    k = Kit("Boulder", lod)
    k.turned(stone, (0, 0, -0.1), [(0, 0.76), (0.5, 0.93), (1.2, 0.85), (1.75, 0.55), (2.05, 0.2)], 11, (0.62, 0.66, 0.7), amount=0.13, seed=11, size=0.8)
    k.box(stone, (0.34, -0.22, 1.0), (0.95, 0.9, 0.8), MID, bevel=0.06, yaw=0.5, pitch=0.4)
    k.spine(iron, [(-0.7, -0.5, 1.2), (-0.1, -0.85, 1.6), (0.5, -0.72, 1.55)], [0.09, 0.09, 0.09], 6, DARK)
    return k.build(True, 0.8)


def bollard(lod):
    """Obstacle: a great mooring bollard with a lit sodium band."""
    k = Kit("Bollard", lod)
    k.turned(iron, (0, 0, 0), [(0, 1.0), (0.3, 1.0), (0.45, 0.64), (2.3, 0.56), (2.55, 0.98), (2.95, 0.96), (3.15, 0.5)], 14, MID)
    for z in (1.25, 1.85):
        k.turned(iron, (0, 0, z), [(0, 0.7), (0.14, 0.7)], 14, BLACK)
    k._atlas(k.turned(glowing, (0, 0, 1.45), [(0, 0.66), (0.34, 0.66)], 14), "sodium")
    k.lamp("hot", (0, 0, 3.2), (0.3, 0.3, 0.14))
    return k.build(True, 0.8)


def buoy(lod):
    """Obstacle: a marker drone in the shape of a channel buoy, hovering."""
    k = Kit("BuoyDrone", lod)
    k.turned(iron, (0, 0, 0.5), [(0, 0.3), (0.4, 1.0), (1.0, 1.0), (1.3, 0.5), (1.5, 0.42)], 14, MID)
    for j in range(3):
        a = j * math.tau / 3
        k.beam(iron, (math.cos(a) * 0.5, math.sin(a) * 0.5, 1.8), (math.cos(a) * 0.14, math.sin(a) * 0.14, 2.7), 0.1, tint=DARK)
    k.turned(iron, (0, 0, 2.66), [(0, 0.34), (0.1, 0.34)], 10, DARK)
    k.lamp("hot", (0, 0, 2.9), (0.36, 0.36, 0.36))
    k._atlas(k.turned(glowing, (0, 0, 1.16), [(0, 1.02), (0.2, 1.02)], 14), "sodium")
    k.turned(iron, (0, 0, 0.15), [(0, 0.12), (0.4, 0.3)], 8, BLACK)
    return k.build(True, 0.8)


def skid(lod):
    """Obstacle: a ballasted surge barrier."""
    k = Kit("Skid", lod)
    k.prism(stone, [(-1.05, 0), (1.05, 0), (0.8, 0.45), (0.55, 1.5), (-0.55, 1.5), (-0.8, 0.45)], -0.55, 0.55, MID)
    k.box(iron, (0, 0, 1.56), (1.3, 1.2, 0.14), DARK, bevel=0.02)
    for y in (-0.57, 0.57):
        k.panel("chevron", (0, y, 0.95), (1 if y < 0 else -1, 0, 0), (0, 0, 1), (1.05, 0.34))
    k.lamp("hot", (0, 0, 1.72), (0.2, 0.2, 0.2))
    return k.build(True, 0.6)


def route_arch(lod):
    """An iron gantry over the road, posts at |x| 13.3, for the BOOST and ALT ROUTE boards."""
    k = Kit("RouteArch", lod)
    for s in (-1, 1):
        x = s * 13.3
        k.turned(stone, (x, 0, -3), [(0, 1.2), (3.6, 1.0), (4.0, 0.7)], 8, MID)
        k.spine(iron, [(x, 0, 0.8), (x, 0, 9.2), (x - s * 1.0, 0, 10.4), (x - s * 3.0, 0, 10.7)], [0.42, 0.34, 0.28, 0.26], 10, MID)
        k.spine(iron, [(x, 0, 7.0), (x - s * 2.6, 0, 10.6)], [0.16, 0.16], 8, DARK)
        k.lamp("sodium", (x - s * 0.34, 0, 5.0), (0.12, 0.3, 2.4))
    k.box(iron, (0, 0, 10.7), (21.4, 0.5, 0.5), MID, bevel=0.06)
    k.box(iron, (0, 0, 9.9), (20.6, 0.26, 0.26), DARK)
    for i in range(-10, 10):
        a, b = (9.9, 10.7) if i % 2 else (10.7, 9.9)
        k.beam(iron, (i, 0, a), (i + 1, 0, b), 0.14, tint=DARK)
    for x in (-5.4, 0, 5.4):
        k.box(iron, (x, 0, 10.2), (0.22, 0.3, 1.0), DARK)
    return k.build(True, 1.5)


def arrow_post(lod):
    """The mast of a fork's arrow board: the arrows hang 3.6 m up, 0.14 m in front."""
    k = Kit("ArrowPost", lod)
    for s in (-1, 1):
        k.spine(iron, [(s * 2.6, 0, 0), (s * 2.5, 0, 4.8), (s * 2.1, 0, 5.8)], [0.24, 0.18, 0.1], 8, MID)
        k.turned(stone, (s * 2.6, 0, -2), [(0, 0.6), (2.6, 0.45)], 8, MID)
        k.lamp("hot", (s * 2.1, 0, 5.95), (0.22, 0.22, 0.22))
    k.box(iron, (0, -0.06, 3.6), (5.9, 0.2, 2.2), BLACK, bevel=0.05)
    k.box(iron, (0, 0, 4.85), (6.2, 0.34, 0.2), DARK, bevel=0.04)
    return k.build(True, 0.8)


def jump_lip(lod):
    """The break in the causeway at either end of a jump: an iron nosing over broken masonry.
    Pivot on the break at road height, the solid side toward +Z of the world (our -Y)."""
    k = Kit("JumpLip", lod)
    k.box(iron, (0, -0.55, -0.32), (26.6, 1.2, 0.5), MID, bevel=0.08)
    rng = np.random.default_rng(19)
    for i in range(12):
        x = -12.1 + i * 2.2
        deep = rng.uniform(1.6, 4.4)
        k.box(stone, (x, -1.0 + rng.uniform(-0.3, 0.5), -0.6 - deep / 2), (2.15, 1.7, deep), MID, bevel=0.18, roll=rng.uniform(-0.06, 0.06))
        if i % 3 == 0:
            k.spine(iron, [(x, -0.6, -1.0), (x + 0.3, 0.5, -1.7), (x + 0.2, 0.9, -3.0)], [0.1, 0.1, 0.07], 6, DARK)
    for s in (-1, 1):
        k.box(stone, (s * 13.9, -1.2, -1.0), (1.6, 3.0, 5.0), LIGHT, bevel=0.3)
        k.spine(iron, [(s * 13.9, -0.6, 1.4), (s * 13.9, -0.6, 3.6)], [0.22, 0.16], 8, MID)
        k.lamp("hot", (s * 13.9, -0.6, 3.8), (0.4, 0.4, 0.4))
    return k.build(True, 1.5)


def fork_marker(lod):
    """Where the causeway parts: a stone cutwater in the wedge of the two roads carrying a split
    arrow, one half for each way. Pivot at deck height; the lit face meets what comes along +Y."""
    k = Kit("ForkMarker", lod)
    k.prism(stone, [(-2.2, -6), (2.2, -6), (1.6, 3.6), (-1.6, 3.6)], -0.9, 1.4, MID)
    k.loft(stone, [[Vector((x, y, z)) for x, y in ((-1.6, -0.9), (0, -3.4), (1.6, -0.9))] for z in (-6, 2.4)], MID)
    k.box(stone, (0, 0.25, 3.8), (3.8, 2.8, 0.45), LIGHT, bevel=0.08)
    for s in (-1, 1):
        k.spine(iron, [(s * 1.2, 0.3, 3.8), (s * 2.0, 0.3, 6.4)], [0.28, 0.2], 8, MID)
    k.box(iron, (0, 0.3, 7.6), (7.4, 0.4, 2.9), BLACK, bevel=0.1)
    k.box(iron, (0, 0.3, 9.2), (7.8, 0.7, 0.3), DARK, bevel=0.05)
    k.panel("chevron", (1.9, 0.06, 7.6), (1, 0, 0), (0, 0, 1), (3.3, 2.2))
    k.panel("chevron", (-1.9, 0.06, 7.6), (-1, 0, 0), (0, 0, -1), (3.3, 2.2))
    for s in (-1, 1):
        k.lamp("hot", (s * 1.5, -0.95, 3.2), (0.7, 0.2, 0.45))
        k.lamp("sodium", (s * 0.8, -2.2, 1.2), (0.2, 0.2, 2.0))
    k.turned(iron, (0, 0.3, 9.3), [(0, 0.7), (0.3, 0.7)], 8, DARK)
    k.lamp("hot", (0, 0.3, 10.2), (0.8, 0.8, 1.1))
    k.turned(iron, (0, 0.3, 10.8), [(0, 0.9), (0.7, 0.1)], 8, DARK)
    return k.build(True, 1.5)


def gap_tower(lod):
    """One leg of a lifting span that never came down, for either side of a break: a braced iron
    tower with a lantern, lit down its face. Pivot beside the road at deck height."""
    k = Kit("GapTower", lod)
    k.prism(stone, [(-2.2, -30), (2.2, -30), (1.8, 0.8), (-1.8, 0.8)], -2.2, 2.2, MID)
    legs = [(x, y) for x in (-1.3, 1.3) for y in (-1.3, 1.3)]
    for x, y in legs:
        k.beam(iron, (x, y, 0.8), (x * 0.62, y * 0.62, 22), 0.42, tint=MID)
    for j in range(1 if lod else 5):
        z0, z1 = 0.8 + j * 4.2, 0.8 + (j + 1) * 4.2
        g0, g1 = 1.3 - 0.5 * (z0 / 22), 1.3 - 0.5 * (z1 / 22)
        for s in (-1, 1):
            k.beam(iron, (-g0, s * g0, z0), (g1, s * g1, z1), 0.2, tint=DARK)
            k.beam(iron, (s * g0, -g0, z0), (s * g1, g1, z1), 0.2, tint=DARK)
            k.beam(iron, (-g1, s * g1, z1), (g1, s * g1, z1), 0.24, tint=MID)
    # The wheel the leaf hung from, and its stub still raised.
    k.turned(iron, (0, 0, 20.4), [(0, 1.5), (0.6, 1.5)], 12, DARK)
    k.turned(iron, (0, 0, 22), [(0, 1.3), (0.4, 1.5), (0.8, 1.5)], 8, DARK)
    k.turned(glowing, (0, 0, 22.8), [(0, 0.95), (1.7, 0.95)], 8)
    k._atlas(k.m.parts[-1], "hot")
    k.turned(iron, (0, 0, 24.5), [(0, 1.5), (0.3, 1.5), (1.6, 0.2)], 8, DARK)
    for z in (4.0, 8.5, 13.0, 17.5):
        g = 1.3 - 0.5 * (z / 22)
        k.lamp("sodium", (0, -g - 0.28, z), (0.34, 0.14, 2.2))
    return k.build(True, 2.0)


def warn_post(lod):
    """A lamp on a short post with a board that sends a ship to the right, ahead of the oil."""
    k = Kit("WarnPost", lod)
    k.turned(iron, (0, 0, 0), [(0, 0.3), (0.2, 0.3), (0.3, 0.13), (3.4, 0.11)], 8, MID)
    k.box(iron, (0, 0, 2.5), (2.3, 0.14, 1.1), BLACK, bevel=0.04)
    k.panel("chevron", (0, -0.085, 2.5), (1, 0, 0), (0, 0, 1), (2.1, 0.9))
    k.lamp("hot", (0, 0, 3.65), (0.55, 0.55, 0.55))
    k.turned(iron, (0, 0, 3.95), [(0, 0.42), (0.3, 0.05)], 8, DARK)
    return k.build(False)


MODULES = [
    ("Barrier", lambda lod: barrier(lod, 1), True),
    ("BarrierLeft", lambda lod: barrier(lod, -1), True),
    ("Kerb", kerb, False),
    ("RailLow", rail_low, True),
    ("DeckRib", deck_rib, True),
    ("LampPost", lamp_post, True),
    ("StartGate", start_gate, False),
    ("PierA", pier("PierA", 1, 3.4, (-9.0,), ((0, -13),)), True),
    ("PierB", pier("PierB", 2, 2.8, (-6.0, -22.0), ((-5, -12), (5, -12))), True),
    ("PierC", pier("PierC", 3, 4.4, (-15.0,), ((0, -8), (0, -24))), True),
    ("SpanA", span("SpanA", -3.6, -15.0, 1, 1), True),
    ("SpanB", span("SpanB", -5.0, -13.0, 2, 2), True),
    ("SpanC", span("SpanC", -2.8, -9.0, 1, 3), True),
    ("BreakerA", breaker("BreakerA", 5, 11), True),
    ("BreakerB", breaker("BreakerB", 9, 8), True),
    ("RockA", rock("RockA", 3, 14, 26, 19), True),
    ("RockB", rock("RockB", 8, 9, 46, 13), True),
    ("RockC", rock("RockC", 12, 24, 14, 30), True),
    ("Vertebra", vertebra("Vertebra", 21, 9.0, False), True),
    ("VertebraFin", vertebra("VertebraFin", 23, 17.0, True), True),
    ("VertebraLow", vertebra("VertebraLow", 25, 4.0, False), True),
    ("RibA", rib_arch("RibA", 31), True),
    ("RibB", rib_arch("RibB", 33, broken=1, lean=2.0), True),
    ("RibC", rib_arch("RibC", 35, broken=-1, lean=-2.0), True),
    ("RibStray", rib_stray, True),
    ("Ruin", ruin, True),
    ("Skull", skull, True),
    ("Fluke", fluke, True),
    ("Pelvis", pelvis, True),
    ("Lighthouse", lighthouse, True),
    ("Boulder", boulder, False),
    ("Bollard", bollard, False),
    ("BuoyDrone", buoy, False),
    ("Skid", skid, False),
    ("RouteArch", route_arch, False),
    ("ArrowPost", arrow_post, False),
    ("JumpLip", jump_lip, False),
    ("ForkMarker", fork_marker, False),
    ("GapTower", gap_tower, True),
    ("WarnPost", warn_post, False),
]


def build(glb):
    clear_scene()
    for name, make, far in MODULES:
        make(0)
        if far:
            obj = make(1)
            obj.name = obj.data.name = name + "_far"
    export(glb, export_vertex_color="ACTIVE", export_all_vertex_colors=False)
