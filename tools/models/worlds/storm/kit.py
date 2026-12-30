"""Thunderhead Run's kit: a sky causeway between floating refinery platforms, the collector spire
and the great ring it holds up.

Four shared materials for every module, so that they batch. UVs are box projections in metres
over tiling textures; anything that glows maps onto a region of the atlas. Vertex colours tint
and occlude. Built +Y forward, +Z up. See src/view/worlds/storm/kit.ts for the contract.
"""

import math

import numpy as np
from common import Model, clear_scene, export, face_normals, join, material, vertex_occlusion
from mathutils import Euler, Vector

from .textures import ATLAS

plate = material("st_plate", "59616e", 0.45, 0.4)
pipe = material("st_pipe", "4c525c", 0.65, 0.36)
metal = material("st_metal", "262a32", 0.6, 0.45)
glowing = material("st_glow", "101012", 0.2, 0.4)

TILE = {"st_plate": 8, "st_pipe": 4, "st_metal": 8}
LIGHT, MID, DARK, BLACK = (1.0, 1.0, 1.0), (0.55, 0.56, 0.6), (0.26, 0.27, 0.32), (0.07, 0.07, 0.09)
RUST = (0.62, 0.4, 0.3)
PALE = (0.85, 0.86, 0.9)


class Kit:
    """One module. Wraps a common.Model and records tints and atlas regions."""

    def __init__(self, name, lod=0):
        self.name = name
        self.m = Model(lod)
        self.m.name = name
        self.lod = lod
        self.rng = np.random.default_rng(sum(map(ord, name)) * 7 + 3)

    def _done(self, part, tint):
        part.tint = tint
        return part

    def box(self, mat, centre, size, tint=LIGHT, bevel=0.0, **turn):
        return self._done(self.m.box("b", mat, centre, size, bevel=bevel, **turn), tint)

    def prism(self, mat, profile, y0, y1, tint=LIGHT, bevel=0.0):
        """An (x, z) outline extruded along y."""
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

    def rings(self, mat, sections, tint=LIGHT, **options):
        return self._done(self.m.rings("r", mat, sections, **options), tint)

    def tube(self, mat, points, radius, n=6, tint=LIGHT, samples=1):
        return self._done(self.m.tube("u", mat, points, radius, n, samples), tint)

    def lathe(self, mat, origin, axis, profile, n, tint=LIGHT, caps=False):
        return self._done(self.m.lathe("l", mat, origin, axis, profile, n, caps), tint)

    def _atlas(self, part, region):
        u0, v0, u1, v1 = ATLAS[region]
        part.uv = np.tile(np.array(((u0 + u1) / 2, (v0 + v1) / 2)), (len(part.t), 3, 1))
        part.tint = LIGHT
        return part

    def lamp(self, region, centre, size, **turn):
        """A glowing bar of one colour."""
        return self._atlas(self.m.box("g", glowing, centre, size, **turn), region)

    def panel(self, region, centre, right, up, size, repeat=1.0):
        """A quad showing an atlas region, facing right x up."""
        c, r, u = Vector(centre), Vector(right).normalized(), Vector(up).normalized()
        w, h = size[0] / 2, size[1] / 2
        quad = [c - r * w - u * h, c + r * w - u * h, c + r * w + u * h, c - r * w + u * h]
        part = self.m.add("sg", glowing, quad, [(0, 1, 2, 3)])
        u0, v0, u1, v1 = ATLAS[region]
        at = np.array([[(v - quad[0]).dot(r) / (2 * w), (v - quad[0]).dot(u) / (2 * h)] for v in map(Vector, part.v)])
        inset = np.array((2 / 1024, 2 / 1024))
        uv = at * (np.array((u1 - u0, v1 - v0)) - 2 * inset) * (repeat, 1) + (u0, v0) + inset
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
        for part in self.m.parts:
            if part.mat == glowing:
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

    def build(self, occlude=True, reach=2.0, project=True):
        if project:
            self.project()
        shade = vertex_occlusion(self.m, reach=reach, strength=0.7) if occlude and self.lod == 0 else None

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


def euler_(x, y, z):
    return Euler((x, y, z), "XYZ").to_matrix()


def mirror(k):
    for part in k.m.parts:
        part.v[:, 0] *= -1
        part.t = part.t[:, ::-1].copy()
        if hasattr(part, "uv"):
            part.uv = part.uv[:, ::-1].copy()


def mirror(k):
    for part in k.m.parts:
        part.v[:, 0] *= -1
        part.t = part.t[:, ::-1].copy()
        if hasattr(part, "uv"):
            part.uv = part.uv[:, ::-1].copy()


def octagon(k, mat, x, y, radius, z0, z1, tint=MID, top=None, bevel=0.0, sides=8, turn=None):
    """A closed prism with `sides` faces standing from z0 to z1, its top `top` times as wide."""
    turn = math.pi / sides if turn is None else turn
    ring = lambda z, r: [Vector((x + math.cos(turn + i * math.tau / sides) * r, y + math.sin(turn + i * math.tau / sides) * r, z)) for i in range(sides)]
    return k.rings(mat, [ring(z0, radius), ring(z1, radius * (1 if top is None else top))], tint, bevel=bevel)


def hoop(k, mat, centre, radius, thick, tall, n, tint=MID, a0=0.0, a1=math.tau, plane="xy"):
    """A closed rectangular section bent round an arc: flat (xy) or upright across the road (xz)."""
    c = Vector(centre)
    sections = []
    full = a1 - a0 > math.tau - 1e-3
    steps = n if full else n + 1
    for i in range(steps):
        a = a0 + (a1 - a0) * i / n
        section = []
        for dr, dh in ((-thick / 2, -tall / 2), (thick / 2, -tall / 2), (thick / 2, tall / 2), (-thick / 2, tall / 2)):
            r = radius + dr
            if plane == "xy":
                section.append(c + Vector((math.cos(a) * r, math.sin(a) * r, dh)))
            else:
                section.append(c + Vector((math.cos(a) * r, dh, math.sin(a) * r)))
        sections.append(section)
    if full:
        sections.append(sections[0])
    return k.rings(mat, sections, tint, caps=not full)


def lattice(k, x, y, z0, z1, w0, w1, bays, chord, brace, tint=MID):
    """A four legged tapering mast with diagonals."""
    at = lambda t, sx, sy: (x + sx * (w0 + (w1 - w0) * t) / 2, y + sy * (w0 + (w1 - w0) * t) / 2, z0 + (z1 - z0) * t)
    corners = ((-1, -1), (1, -1), (1, 1), (-1, 1))
    for sx, sy in corners:
        k.beam(metal, at(0, sx, sy), at(1, sx, sy), chord, tint=tint)
    for i in range(bays):
        t0, t1 = i / bays, (i + 1) / bays
        for c, (sx, sy) in enumerate(corners):
            nx, ny = corners[(c + 1) % 4]
            k.beam(metal, at(t1, sx, sy), at(t1, nx, ny), brace, tint=DARK)
            a, b = (at(t0, sx, sy), at(t1, nx, ny)) if (i + c) % 2 else (at(t0, nx, ny), at(t1, sx, sy))
            k.beam(metal, a, b, brace * 0.8, tint=MID)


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


def tank(k, x, y, radius, z0, z1, tint=MID, sides=16, bands=3):
    """A domed storage tank with hoops."""
    lift = z1 - z0
    profile = [(0, radius * 0.9), (lift * 0.04, radius), (lift * 0.82, radius), (lift * 0.93, radius * 0.72), (lift, radius * 0.2)]
    k.lathe(pipe, (x, y, z0), (0, 0, 1), profile, sides, tint, True)
    for i in range(bands):
        hoop(k, metal, (x, y, z0 + lift * (0.16 + 0.6 * i / max(1, bands - 1))), radius + 0.15, 0.4, 0.5, sides, DARK)
    k.lathe(metal, (x, y, z1 - 0.1), (0, 0, 1), [(0, radius * 0.24), (radius * 0.12, radius * 0.2)], 8, DARK, True)


def column(k, x, y, radius, z0, z1, tint=MID, sides=12, rings=5, lamps=True):
    """A cracking column: a stepped cylinder with platforms, a riser pipe and a marker lamp."""
    lift = z1 - z0
    k.lathe(pipe, (x, y, z0), (0, 0, 1), [(0, radius), (lift * 0.62, radius), (lift * 0.66, radius * 0.74), (lift * 0.96, radius * 0.74), (lift, radius * 0.3)], sides, tint, True)
    for i in range(1, rings + 1):
        z = z0 + lift * i / (rings + 0.7)
        r = radius if i / (rings + 0.7) < 0.63 else radius * 0.74
        hoop(k, metal, (x, y, z), r + 0.55, 1.1, 0.22, sides, DARK)
        hoop(k, metal, (x, y, z + 1.05), r + 1.05, 0.1, 0.1, sides, MID)
        if lamps and i % 2:
            k.lamp("cyan", (x, y - r - 1.0, z + 0.3), (0.9, 0.12, 0.14))
    k.tube(pipe, [(x + radius + 0.7, y, z0), (x + radius + 0.7, y, z0 + lift * 0.9), (x, y, z0 + lift * 0.99)], radius * 0.14, 6, RUST)
    if lamps:
        k.lamp("red", (x, y, z1 + 0.35), (0.6, 0.6, 0.7))


def hull(k, x, y, rx, ry, z, depth, sides=8, glow=True):
    """The floating body of a platform: a deck slab, a keel tapering under it and lift rings."""
    turn = math.pi / sides
    ring = lambda zz, s: [Vector((x + math.cos(turn + i * math.tau / sides) * rx * s, y + math.sin(turn + i * math.tau / sides) * ry * s, zz)) for i in range(sides)]
    k.rings(plate, [ring(z - 2.6, 0.96), ring(z - 2.2, 1.0), ring(z - 0.3, 1.0), ring(z, 0.97)], DARK, bevel=0.12)
    k.rings(metal, [ring(z - depth * 0.42, 0.55), ring(z - 2.55, 0.9)], BLACK)
    k.rings(plate, [ring(z - depth * 0.55, 0.34), ring(z - depth * 0.42, 0.6)], BLACK, bevel=0.1)
    k.rings(metal, [ring(z - depth, 0.06), ring(z - depth * 0.55, 0.28)], BLACK)
    # Fascia windows and the deck's rail lamps.
    for i in range(sides):
        a, b = ring(z - 1.25, 1.004)[i], ring(z - 1.25, 1.004)[(i + 1) % sides]
        mid = (a + b) / 2
        along = (b - a).normalized()
        if glow and i % 3 != 1:
            k.panel("windows", mid, along, (0, 0, 1), ((b - a).length * 0.86, 1.5), 1.0)
        k.beam(metal, a + Vector((0, 0, 1.25)), a + Vector((0, 0, 2.6)), 0.14, tint=DARK)
        k.beam(metal, a + Vector((0, 0, 2.55)), b + Vector((0, 0, 2.55)), 0.12, tint=MID)
    for i in range(0, sides, 2):
        p = ring(z - depth * 0.42 - 0.2, 0.57)[i]
        k.lamp("cyan", p, (1.1, 1.1, 0.35))
    if glow:
        hoop(k, metal, (x, y, z - depth * 0.6), min(rx, ry) * 0.36, 0.9, 0.7, 16, MID)
        hoop_glow(k, (x, y, z - depth * 0.6 - 0.4), min(rx, ry) * 0.36, 0.35, 16, "deep")


def hoop_glow(k, centre, radius, thick, n, region):
    u0, v0, u1, v1 = ATLAS[region]
    part = hoop(k, glowing, centre, radius, thick, 0.12, n, LIGHT)
    part.uv = np.tile(np.array(((u0 + u1) / 2, (v0 + v1) / 2)), (len(part.t), 3, 1))
    return part


def pipes(k, points, radius, tint=MID, n=8):
    k.tube(pipe, points, radius, n, tint)
    for p in points[1:-1]:
        k.box(metal, p, (radius * 2.6, radius * 2.6, radius * 2.6), DARK)


# Floating platforms --------------------------------------------------------------------------


def refinery(lod):
    """A column farm on an eight sided hull."""
    k = Kit("Refinery", lod)
    s = 8 if not lod else 6
    hull(k, 0, 0, 27, 21, 0, 26, 8, not lod)
    for x, y, r, h in ((-14, 4, 3.4, 40), (-6, -7, 2.4, 30), (3, 6, 4.2, 52), (13, -4, 2.8, 34), (19, 6, 1.6, 24)):
        if lod:
            octagon(k, pipe, x, y, r, 0, h, MID, 0.8, sides=6)
        else:
            column(k, x, y, r, 0, h, MID if r > 3 else PALE, s + 4, 5 if h > 35 else 3)
    if not lod:
        pipes(k, [(-14, 4, 14), (-6, 4, 14), (-6, -7, 14)], 0.55, RUST)
        pipes(k, [(3, 6, 22), (13, 6, 22), (13, -4, 22)], 0.7)
        pipes(k, [(-20, -9, 2), (18, -9, 2), (18, 4, 2)], 0.9, DARK)
        for x in (-21, 21):
            tank(k, x, -6, 3.2, 0, 7, PALE, 12, 2)
    k.box(plate, (-19, 8, 3), (7, 6, 6), MID, bevel=0.15)
    k.panel("windows", (-19, 4.98, 3.8), (1, 0, 0), (0, 0, 1), (6, 2.2))
    return k.build(not lod, 5.0)


def stacks(lod):
    """Flare stacks in a braced mast over a long barge."""
    k = Kit("Stacks", lod)
    hull(k, 0, 0, 32, 14, 0, 20, 8, not lod)
    for x, h, r in ((-18, 62, 2.2), (-9, 48, 1.8), (-13.5, 34, 3.4)):
        octagon(k, pipe, x, 0, r, 0, h, MID, 0.72, sides=12 if not lod else 6)
        for z in (h * 0.55, h * 0.8, h):
            if not lod:
                hoop(k, metal, (x, 0, z), r * 0.9, 0.7, 0.8, 12, DARK)
        k.lamp("red", (x, 0, h + 0.8), (0.7, 0.7, 0.7))
    if not lod:
        lattice(k, -13.5, 0, 0, 46, 16, 9, 5, 0.6, 0.35)
    for x, w, h in ((6, 14, 9), (20, 10, 14), (25, 5, 6)):
        k.box(plate, (x, 0, h / 2), (w, 17, h), MID if h < 10 else DARK, bevel=0.3)
        for z in np.arange(3, h - 1, 3.5):
            k.panel("windows", (x, -8.53, z), (1, 0, 0), (0, 0, 1), (w * 0.86, 1.3))
    if not lod:
        for y in (-6, 6):
            pipes(k, [(-4, y, 10.5), (6, y, 10.5), (20, y, 15.6), (28, y, 15.6)], 0.8, RUST if y < 0 else MID)
        for x in (2, 9):
            k.lathe(metal, (x, 0, 9), (0, 0, 1), [(0, 2.6), (1.8, 2.6), (2.4, 3.1)], 12, DARK, True)
    return k.build(not lod, 5.0)


def spheres(lod):
    """Gas spheres cradled on a round hull."""
    k = Kit("Spheres", lod)
    hull(k, 0, 0, 24, 24, 0, 30, 8, not lod)
    n = 16 if not lod else 8
    for x, y, r in ((-10, -9, 8.5), (11, -6, 7), (-2, 11, 10)):
        profile = [(r - r * math.cos(a), r * math.sin(a)) for a in np.linspace(0.08, math.pi - 0.08, 9 if not lod else 5)]
        k.lathe(plate, (x, y, 3), (0, 0, 1), profile, n, PALE, True)
        for i in range(6):
            a = i * math.tau / 6
            k.beam(metal, (x + math.cos(a) * r, y + math.sin(a) * r, 0), (x + math.cos(a) * r * 0.94, y + math.sin(a) * r * 0.94, 3 + r), 0.8, tint=DARK)
        if not lod:
            hoop(k, metal, (x, y, 3 + r), r + 0.35, 0.8, 0.45, n, DARK)
            hoop_glow(k, (x, y, 3 + r + 0.4), r + 0.45, 0.2, n, "deep")
            k.beam(metal, (x, y, 3 + r * 2), (x, y, 6 + r * 2), 0.5, tint=MID)
        k.lamp("red", (x, y, 6.4 + r * 2), (0.6, 0.6, 0.6))
    if not lod:
        pipes(k, [(-10, -9, 2), (11, -9, 2), (11, 11, 2), (-2, 11, 2)], 0.9, RUST)
    return k.build(not lod, 6.0)


def derrick(lod):
    """A drilling derrick with a crane boom over the side."""
    k = Kit("Derrick", lod)
    hull(k, 0, 0, 20, 18, 0, 24, 8, not lod)
    lattice(k, -4, 0, 0, 58, 17, 4, 6 if not lod else 2, 0.9, 0.5)
    k.box(plate, (-4, 0, 59), (6, 6, 2), MID, bevel=0.2)
    k.lamp("red", (-4, 0, 60.6), (0.8, 0.8, 0.9))
    k.box(plate, (10, 6, 4), (11, 10, 8), MID, bevel=0.3)
    for z in (3, 6.2):
        k.panel("windows", (10, 0.97, z), (1, 0, 0), (0, 0, 1), (9.4, 1.4))
    a, b = Vector((9, -6, 8)), Vector((36, -16, 30))
    k.beam(metal, a, b, 1.3, tint=MID)
    k.beam(metal, a + Vector((0, 0, 9)), b, 0.3, tint=DARK)
    k.beam(metal, (9, -6, 0), a + Vector((0, 0, 9)), 1.2, tint=MID)
    if not lod:
        k.beam(metal, b, b - Vector((0, 0, 18)), 0.15, tint=DARK)
        k.box(metal, b - Vector((0, 0, 19)), (2.4, 2.4, 2), DARK, bevel=0.2)
        k.lamp("white", b - Vector((0, 0, 0.9)), (1.2, 0.5, 0.3))
        for y in (-12, 12):
            tank(k, 9, y * 0.95, 3.6, 0, 9, MID, 12, 2)
        pipes(k, [(-4, 0, 30), (9, 11, 9)], 0.6, RUST)
    return k.build(not lod, 5.0)


def stores(lod):
    """A terraced plant house with ducts, fans and tanks."""
    k = Kit("Stores", lod)
    hull(k, 0, 0, 30, 19, 0, 22, 8, not lod)
    for x, y, w, d, z0, h in ((-10, 2, 30, 24, 0, 10), (-14, 3, 18, 18, 10, 9), (-17, 3, 9, 10, 19, 11)):
        k.box(plate, (x, y, z0 + h / 2), (w, d, h), MID, bevel=0.45)
        k.box(metal, (x, y, z0 + h + 0.25), (w + 0.8, d + 0.8, 0.5), DARK)
        for z in np.arange(z0 + 3, z0 + h - 1, 3.2):
            k.panel("windows", (x, y - d / 2 - 0.03, z), (1, 0, 0), (0, 0, 1), (w * 0.9, 1.3))
        if not lod:
            for i in range(int(w // 4) + 1):
                k.box(metal, (x - w / 2 + 0.3 + i * (w - 0.6) / (int(w // 4)), y - d / 2 - 0.15, z0 + h / 2), (0.4, 0.4, h), DARK)
    for x in (12, 22):
        tank(k, x, 0, 4.6, 0, 16 if x < 20 else 11, PALE, 16 if not lod else 8, 3 if not lod else 1)
    if not lod:
        for y in (-12.5, -10.5):
            pipes(k, [(-25, y, 1.4), (5, y, 1.4), (12, y + 6, 8), (22, y + 8, 8)], 0.7, RUST if y < -11 else MID)
        for x in (-5, 0):
            k.lathe(metal, (x, 4, 10), (0, 0, 1), [(0, 2.2), (1.4, 2.2), (2.0, 2.6)], 12, DARK, True)
            k.panel("slots", (x, 1.75, 10.7), (1, 0, 0), (0, 0, 1), (2.4, 1.0))
    k.lamp("red", (-17, 3, 31), (0.6, 0.6, 0.8))
    return k.build(not lod, 5.0)


def rod(lod):
    """A lightning rod: a guyed mast over a small float, its crown at 120 m."""
    k = Kit("Rod", lod)
    hull(k, 0, 0, 9, 9, 0, 16, 8, False)
    octagon(k, plate, 0, 0, 5, 0, 8, MID, 0.7, 0.3)
    k.panel("slots", (0, -4.3, 4), (1, 0, 0), (0, 0, 1), (3.6, 2.0))
    lattice(k, 0, 0, 8, 86, 5.0, 1.6, 9 if not lod else 3, 0.55, 0.3)
    octagon(k, pipe, 0, 0, 0.9, 86, 108, MID, 0.6, sides=8)
    octagon(k, metal, 0, 0, 0.45, 108, 120, LIGHT, 0.1, sides=6)
    for z, r in ((88, 5.0), (96, 3.8), (103, 2.8)):
        hoop(k, pipe, (0, 0, z), r, 0.55, 0.55, 16 if not lod else 8, PALE)
        for i in range(4):
            a = i * math.tau / 4
            k.beam(metal, (0, 0, z - 1.5), (math.cos(a) * r, math.sin(a) * r, z), 0.25, tint=MID)
        if not lod:
            hoop_glow(k, (0, 0, z - 0.35), r, 0.2, 16, "cyan")
    if not lod:
        for i in range(4):
            a = i * math.tau / 4 + math.pi / 4
            k.beam(metal, (math.cos(a) * 8, math.sin(a) * 8, 0), (0, 0, 66), 0.14, tint=DARK)
    k.lamp("white", (0, 0, 120.2), (0.7, 0.7, 0.9))
    return k.build(False)


def float_(lod):
    """The pontoon that holds the causeway up: saddle at the top (the pivot), lift ring below."""
    k = Kit("Pontoon", lod)
    for x in (-9, 9):
        k.prism(plate, [(x - 1.8, -9), (x + 1.8, -9), (x + 1.1, 0), (x - 1.1, 0)], -2.2, 2.2, MID, bevel=0.2)
    k.box(metal, (0, 0, -1.3), (21, 2.2, 1.6), DARK, bevel=0.2)
    octagon(k, plate, 0, 0, 13, -13, -9, MID, 1.0, 0.35, turn=math.pi / 8)
    octagon(k, metal, 0, 0, 5, -20, -13, DARK, 1.7)
    octagon(k, plate, 0, 0, 2.2, -27, -20, DARK, 2.0, 0.2)
    octagon(k, metal, 0, 0, 0.3, -34, -27, BLACK, 7.0, sides=6)
    for i in range(8):
        a = i * math.tau / 8
        p = (math.cos(a) * 12.6, math.sin(a) * 12.6, -11)
        k.box(metal, p, (1.4, 1.4, 2.2), DARK, yaw=a)
        k.lamp("cyan", (p[0] * 1.02, p[1] * 1.02, -12.3), (0.9, 0.9, 0.25), yaw=a)
    hoop(k, metal, (0, 0, -16), 8.5, 0.9, 0.8, 20, MID)
    hoop_glow(k, (0, 0, -16.5), 8.5, 0.5, 20, "deep")
    return k.build(True, 3.0)


# The landmark -------------------------------------------------------------------------------


def spire(lod):
    """The collector: a 480 m mast through three rings, on a keel that hangs into the cloud.
    The pivot is the lowest ring's deck."""
    k = Kit("Spire", lod)
    n = 32 if not lod else 16
    # The keel.
    profile = [(-260, 2), (-200, 9), (-190, 20), (-120, 24), (-108, 44), (-40, 52), (-16, 80), (0, 84)]
    k.lathe(plate, (0, 0, 0), (0, 0, 1), profile, 12, DARK, True)
    for z, r in ((-190, 26), (-108, 50), (-40, 60)):
        hoop(k, metal, (0, 0, z), r, 6, 4, n, MID)
        hoop_glow(k, (0, 0, z - 2.3), r + 1.5, 2.0, n, "deep")
    # The mast in four tiers, each with buttress fins and a crown of window bands.
    tiers = [(0, 130, 48, 30), (130, 250, 28, 18), (250, 350, 17, 10), (350, 420, 10, 4)]
    for i, (z0, z1, r0, r1) in enumerate(tiers):
        octagon(k, plate, 0, 0, r0, z0, z1, MID, r1 / r0, 0.8)
        for f in range(4):
            a = f * math.tau / 4 + i * math.tau / 8
            at = lambda r, z: (math.cos(a) * r, math.sin(a) * r, z)
            k.beam(metal, at(r0 * 1.75, z0), at(r1 * 1.05, z1 - 8), 5 - i, 3, DARK)
            for t in (0.25, 0.55, 0.85):
                z = z0 + (z1 - z0) * t
                r = r0 + (r1 - r0) * t
                k.beam(metal, at(r * 0.9, z), at(r0 * 1.75 + (r1 * 1.05 - r0 * 1.75) * t * (z1 - z0) / (z1 - 8 - z0), z), 1.4, tint=MID)
            # A lit seam running up each face between the fins.
            b = a + math.tau / 8
            for t in (0.12, 0.42, 0.72):
                za, zb = z0 + (z1 - z0) * t, z0 + (z1 - z0) * (t + 0.2)
                ra = (r0 + (r1 - r0) * t) * 0.95
                rb = (r0 + (r1 - r0) * (t + 0.2)) * 0.95
                part = k.beam(glowing, (math.cos(b) * ra, math.sin(b) * ra, za), (math.cos(b) * rb, math.sin(b) * rb, zb), 1.3 - i * 0.2, tint=LIGHT)
                u0, v0, u1, v1 = ATLAS["cyan"]
                part.uv = np.tile(np.array(((u0 + u1) / 2, (v0 + v1) / 2)), (len(part.t), 3, 1))
        hoop(k, metal, (0, 0, z1), r1 * 1.5, r1 * 0.5, 3, n, DARK)
    # The needle.
    octagon(k, metal, 0, 0, 3, 420, 505, PALE, 0.08, sides=6)
    k.lamp("white", (0, 0, 506), (3, 3, 4))
    # Ring platforms, carried on spokes.
    for z, radius, wide, tall, spokes in ((14, 118, 18, 8, 8), (168, 72, 9, 5, 6), (292, 42, 6, 3.5, 4)):
        hoop(k, plate, (0, 0, z), radius, wide, tall, n * 2, MID)
        hoop(k, metal, (0, 0, z + tall / 2 + 0.8), radius + wide * 0.3, wide * 0.18, 1.6, n * 2, DARK)
        hoop_glow(k, (0, 0, z - tall / 2 - 0.4), radius + wide * 0.36, wide * 0.14, n * 2, "cyan")
        hoop_glow(k, (0, 0, z), radius + wide / 2 + 0.05, 0.1, n * 2, "dim")
        for i in range(spokes):
            a = i * math.tau / spokes
            out = Vector((math.cos(a), math.sin(a), 0))
            k.beam(metal, out * 16 + Vector((0, 0, z + 34)), out * radius + Vector((0, 0, z)), 2.2, tint=MID)
            k.beam(metal, out * 14 + Vector((0, 0, z - 8)), out * radius + Vector((0, 0, z - 2)), 3.2, tint=DARK)
            p = out * (radius + wide * 0.5)
            # Insulator stacks and their tips.
            octagon(k, pipe, p.x, p.y, wide * 0.16, z + tall / 2, z + tall / 2 + wide * 0.7, PALE, 0.6, sides=8)
            k.lamp("white", (p.x, p.y, z + tall / 2 + wide * 0.75), (1.6, 1.6, 1.6))
            if not lod:
                for j in range(1, 4):
                    hoop(k, pipe, (p.x, p.y, z + tall / 2 + wide * 0.16 * j), wide * 0.22, wide * 0.08, 0.4, 8, PALE)
    if not lod:
        for i in range(40):
            a = i * math.tau / 40
            p = (math.cos(a) * 127.4, math.sin(a) * 127.4, 13)
            k.panel("windows", p, (-math.sin(a), math.cos(a), 0), (0, 0, 1), (17, 5))
    return k.build(not lod, 30.0)


def span(lod):
    """124 m of the great ring along X, centred: a deep truss, a bus pipe and a lit keel."""
    k = Kit("Span", lod)
    if lod:
        k.box(plate, (0, 0, 0), (124, 9, 7), MID)
        k.lamp("deep", (0, 0, -3.9), (96, 3.0, 0.7))
        k.box(plate, (0, 0, 1), (12, 16, 15), DARK)
        k.lamp("white", (0, 0, 9), (2.4, 2.4, 2))
        return k.build(False)
    truss(k, -62, 62, -4, 4, 11, 8, 1.6, 0.9)
    k.box(plate, (0, 0, -4.6), (124, 7, 1.6), MID, bevel=0.2)
    k.lamp("deep", (-31, 0, -5.6), (44, 1.6, 0.4))
    k.lamp("deep", (31, 0, -5.6), (44, 1.6, 0.4))
    pipes(k, [(-62, 0, 6), (-20, 0, 6), (20, 0, 6), (62, 0, 6)], 1.4, PALE, 10)
    # The collar in the middle: an insulator knuckle with its own fins and lamp.
    k.box(plate, (0, 0, 0.5), (11, 15, 13), DARK, bevel=0.8)
    for x in (-8, -6.5, 6.5, 8):
        k.box(pipe, (x, 0, 6), (0.7, 6, 6), PALE, bevel=0.2)
    for y in (-7.55, 7.55):
        k.panel("windows", (0, y, 0), (-1 if y > 0 else 1, 0, 0), (0, 0, 1), (9, 5))
    octagon(k, metal, 0, 0, 1.6, 7, 18, MID, 0.2, sides=6)
    k.lamp("white", (0, 0, 18.4), (1.6, 1.6, 1.6))
    return k.build(True, 6.0)


def mooring(lod):
    """A hanger of the ring: a mast down into the cloud under one collar. The pivot is its top."""
    k = Kit("Mooring", lod)
    octagon(k, plate, 0, 0, 5, -90, -4, DARK, 1.0, 0.3)
    octagon(k, metal, 0, 0, 12, -108, -90, DARK, 0.45)
    octagon(k, plate, 0, 0, 3, -300, -108, DARK, 1.4)
    for z in (-30, -60, -90):
        hoop(k, metal, (0, 0, z), 7, 2.4, 1.6, 12, MID)
        hoop_glow(k, (0, 0, z - 1), 7.6, 0.8, 12, "deep")
    return k.build(False)


# Track furniture ----------------------------------------------------------------------------


def barrier(lod, side=1):
    """4 m of causeway rail. `side` 1 has the road on -X. Chevrons point along +Y."""
    name = "Barrier" if side > 0 else "BarrierLeft"
    k = Kit(name, lod)
    body = [(-0.2, 0), (0.42, 0), (0.42, 0.8), (0.22, 1.14), (-0.06, 1.2), (-0.18, 1.04), (-0.08, 0.9), (-0.1, 0.3), (-0.2, 0.18)]
    if lod:
        k.prism(plate, [(-0.16, 0), (0.42, 0), (0.42, 1.14), (-0.16, 1.14)], -2, 2, MID)
        k.panel("chevron", (-0.17, 0, 0.6), (0, -1, 0), (0, 0, 1), (2.7, 0.5))
        if side < 0:
            mirror(k)
        return k.build(False)
    k.prism(plate, body, -1.94, 1.94, MID, bevel=0.018)
    for y in (-1.9, 1.9):
        k.prism(metal, [(-0.25, 0), (0.47, 0), (0.47, 0.84), (0.25, 1.21), (-0.07, 1.28), (-0.22, 1.08), (-0.13, 0.32), (-0.25, 0.2)], y - 0.09, y + 0.09, MID)
    k.box(metal, (-0.1, 0, 0.6), (0.08, 2.95, 0.66), BLACK)
    k.panel("chevron", (-0.146, 0, 0.6), (0, -1, 0), (0, 0, 1), (2.8, 0.52))
    k.box(metal, (-0.16, 0, 0.92), (0.18, 3.1, 0.055), DARK, bevel=0.012)
    k.box(metal, (-0.14, 0, 0.29), (0.12, 3.1, 0.05), DARK, bevel=0.012)
    k.lamp("cyan", (-0.206, 0, 0.11), (0.02, 1.1, 0.035))
    k.tube(pipe, [(0.14, -2, 1.34), (0.14, 2, 1.34)], 0.065, 8, PALE)
    for y in (-1.3, 0, 1.3):
        k.box(metal, (0.14, y, 1.24), (0.1, 0.1, 0.16), DARK)
    for i in range(5):
        k.box(metal, (0.5, -1.5 + i * 0.75, 0.5), (0.18, 0.1, 0.84), DARK)
    k.tube(pipe, [(0.56, -2, 0.24), (0.56, 2, 0.24)], 0.14, 8, RUST)
    if side < 0:
        k.project()
        mirror(k)
    return k.build(True, 0.5, project=side > 0)


def kerb(lod):
    """4 m of the deck's edge: a drain grating with a cold line under it."""
    k = Kit("Kerb", lod)
    k.box(plate, (0.36, 0, 0.03), (0.16, 4, 0.1), DARK, bevel=0.012)
    k.box(metal, (-0.02, 0, -0.045), (0.6, 4, 0.03), BLACK)
    k.panel("slots", (-0.02, 0, -0.027), (0, -1, 0), (1, 0, 0), (3.9, 0.5))
    k.box(metal, (-0.34, 0, 0.015), (0.06, 4, 0.05), MID, bevel=0.008)
    for i in range(20):
        k.box(metal, (-0.02, -1.9 + i * 0.2, 0.015), (0.58, 0.12, 0.025), DARK)
    return k.build(False)


def gate(lod):
    """The start gate: 27 m clear between the legs, a lit truss 9 m up."""
    k = Kit("StartGate", lod)
    for s in (-1, 1):
        x = s * 15.0
        k.prism(plate, [(x - 1.3, -1), (x + 1.7, -1), (x + 1.1, 12), (x - 0.8, 12)], -1.3, 1.3, MID, bevel=0.16)
        k.prism(metal, [(x - 1.7, -1), (x + 2.1, -1), (x + 1.6, 1.5), (x - 1.3, 1.5)], -1.8, 1.8, DARK, bevel=0.1)
        for z in (2.2, 4.4, 6.6):
            k.lamp("cyan", (x - s * 1.15, -0.9, z), (0.12, 0.22, 1.4))
        lattice(k, x, 0, 12, 24, 1.8, 0.4, 4, 0.18, 0.1)
        k.lamp("red", (x, 0, 24.3), (0.35, 0.35, 0.45))
        k.tube(pipe, [(x + s * 1.6, 0.6, -1), (x + s * 1.6, 0.6, 10), (x, 0.6, 12.6)], 0.34, 8, RUST)
        for y in (-0.7, 0.7):
            k.beam(metal, (x, y, 7), (x - s * 4, y, 8.5), 0.4, tint=MID)
    truss(k, -15.6, 15.6, 8.5, 11.5, 2.0, 10, 0.34, 0.18)
    k.box(metal, (0, -0.55, 9.45), (13.8, 0.2, 2.0), BLACK)
    k.box(plate, (0, -0.55, 10.55), (14.4, 0.6, 0.18), MID)
    for x in (-10.5, -8.5, 8.5, 10.5):
        k.box(metal, (x, -1.1, 8.5), (0.9, 0.5, 0.3), DARK)
        k.lamp("white", (x, -1.1, 8.33), (0.7, 0.34, 0.05))
    return k.build(True, 2.0)


def mast(lod):
    """A lamp mast outside the rail, its hooded head reaching 2 m toward -X."""
    k = Kit("LampMast", lod)
    k.prism(plate, [(-0.35, -1.5), (0.35, -1.5), (0.22, 0.9), (-0.22, 0.9)], -0.35, 0.35, DARK, bevel=0.05)
    k.tube(pipe, [(0, 0, 0.8), (0, 0, 8.2), (-0.6, 0, 9.1), (-1.9, 0, 9.2)], 0.13, 8, MID)
    k.box(metal, (-2.0, 0, 9.1), (1.1, 0.5, 0.24), DARK, bevel=0.05)
    k.lamp("white", (-2.05, 0, 8.965), (0.8, 0.32, 0.03))
    k.lamp("cyan", (-0.12, 0, 5.4), (0.04, 0.08, 1.8))
    return k.build(False)


def bay(lod):
    """12 m of a covered refinery pass: heavy frames, a slatted roof that shows the sky, pipe
    runs and lamps. Clear inside |x| <= 15.5 and 10 m up."""
    k = Kit("Bay", lod)
    for y in (-3, 3):
        for s in (-1, 1):
            k.prism(plate, [(s * 15.6, -2), (s * 17.6, -2), (s * 17.0, 11), (s * 15.9, 11)], y - 0.6, y + 0.6, DARK, bevel=0.1 if not lod else 0)
            k.beam(metal, (s * 16.4, y, 10.6), (s * 8, y, 13.4), 0.9, tint=MID)
        k.box(plate, (0, y, 13.6), (17, 1.0, 1.0), DARK)
    for x in (-13.5, -9, -4.5, 0, 4.5, 9, 13.5):
        z = 13.8 - max(0, abs(x) - 8) * 0.33
        k.box(plate, (x, 0, z), (2.6, 12, 0.35), DARK)
    for x in (-11.2, 11.2):
        k.lamp("cyan", (x, 0, 12.55), (0.34, 11.6, 0.1))
    for y in (-3, 3):
        k.lamp("deep", (0, y, 12.9), (16.4, 0.2, 0.2))
    for s in (-1, 1):
        k.lamp("deep", (s * 15.55, 0, 2.6), (0.08, 11.6, 0.18))
    if lod:
        for s in (-1, 1):
            k.box(plate, (s * 17.4, 0, 3), (0.6, 12, 7), DARK)
        return k.build(False)
    for s in (-1, 1):
        for z, r, tone in ((1.2, 0.8, MID), (3.2, 0.55, RUST), (4.6, 0.4, PALE), (7.6, 0.3, MID)):
            k.tube(pipe, [(s * 17.3, -6, z), (s * 17.3, 6, z)], r, 8, tone)
        k.box(plate, (s * 18.2, 0, 2.5), (0.5, 12, 8), DARK)
        k.box(metal, (s * 15.75, 0, 6.2), (0.22, 4.4, 0.3), DARK)
        k.lamp("cyan", (s * 15.62, 0, 6.2), (0.04, 3.8, 0.12))
    for x in (-6, 6):
        k.box(metal, (x, 0, 13.15), (1.4, 3.0, 0.3), DARK)
        k.lamp("white", (x, 0, 12.98), (0.7, 2.4, 0.04))
    return k.build(True, 2.5)


def rack(name, seed, tall):
    """24 m of pipe rack wall along Y, its face toward -X: columns, decks, tanks and runs."""

    def make(lod):
        k = Kit(name, lod)
        rng = np.random.default_rng(seed)
        k.box(plate, (6.5, 0, (tall - 14) / 2), (3, 23.6, tall + 14), DARK)
        levels = list(np.arange(0, tall - 3, 6.5))
        for y in (-11.4, -3.8, 3.8, 11.4):
            k.box(plate, (0.4, y, (tall - 14) / 2), (0.9, 0.9, tall + 14), MID)
        for i, z in enumerate(levels):
            k.box(plate, (2.6, 0, z), (5.4, 24, 0.5), MID)
            if lod:
                continue
            k.beam(metal, (-0.2, -12, z + 1.3), (-0.2, 12, z + 1.3), 0.14, tint=MID)
            for y in np.arange(-11, 12, 2.0):
                k.beam(metal, (-0.2, y, z), (-0.2, y, z + 1.3), 0.09, tint=DARK)
            choice = rng.integers(4)
            if choice == 0:
                for r, dz, tone in ((1.3, 2.0, MID), (0.6, 4.2, RUST)):
                    k.tube(pipe, [(2.4, -12, z + dz), (2.4, 12, z + dz)], r, 10, tone)
                for y in (-7, 0, 7):
                    k.box(metal, (2.4, y, z + 2.0), (3.0, 0.5, 3.0), DARK)
            elif choice == 1:
                for y in (-7.6, 0, 7.6):
                    tank(k, 2.8, y + rng.uniform(-0.6, 0.6), 2.3, z + 0.2, z + 5.6, PALE if rng.random() < 0.4 else MID, 12, 2)
            elif choice == 2:
                k.box(plate, (3.4, 0, z + 3.0), (3.4, 21, 5.2), MID, bevel=0.25)
                k.panel("windows", (1.67, 0, z + 3.6), (0, -1, 0), (0, 0, 1), (19, 1.6))
                for y in (-8, -2, 5):
                    k.box(metal, (1.55, y, z + 1.6), (0.3, 3.2, 1.8), DARK)
            else:
                for j in range(5):
                    y = -9 + j * 4.5
                    k.tube(pipe, [(1.2, y, z), (1.2, y, z + 4.5), (3.2, y + 1.4, z + 6)], 0.45, 8, RUST if j % 2 else MID)
                k.panel("slots", (4.93, 0, z + 3), (0, -1, 0), (0, 0, 1), (14, 2.4))
            if i % 2 == 0:
                y = rng.uniform(-9, 9)
                k.box(metal, (-0.35, y, z + 5.6), (0.5, 1.7, 0.3), DARK)
                k.lamp("cyan" if rng.random() < 0.7 else "white", (-0.38, y, z + 5.43), (0.3, 1.4, 0.05))
        for y, extra in ((-7, rng.uniform(5, 14)), (6, rng.uniform(3, 9))):
            column(k, 4, y, 2.0, tall - 6, tall + extra, DARK, 8, 2, not lod)
        return k.build(not lod, 3.0)

    return make


def coil(lod):
    """A charge coil hoop about the corkscrew, radius 22, upright across the road, centred."""
    k = Kit("Coil", lod)
    n = 48 if not lod else 20
    hoop(k, plate, (0, 0, 0), 22.5, 2.0, 3.0, n, MID, plane="xz")
    hoop(k, pipe, (0, 0, 0), 24.0, 1.0, 1.2, n, PALE, plane="xz")
    for dy in (-1.62, 1.62):
        part = hoop(k, glowing, (0, dy, 0), 22.0, 0.55, 0.14, n, LIGHT, plane="xz")
        u0, v0, u1, v1 = ATLAS["cyan"]
        part.uv = np.tile(np.array(((u0 + u1) / 2, (v0 + v1) / 2)), (len(part.t), 3, 1))
    for i in range(8):
        a = i * math.tau / 8 + math.pi / 8
        c, s = math.cos(a), math.sin(a)
        k.box(metal, (c * 23.4, 0, s * 23.4), (3.4, 4.2, 2.6), DARK, pitch=0.0, roll=-a, bevel=0.3)
        if not lod:
            k.beam(metal, (c * 24.5, 0, s * 24.5), (c * 30, 0, s * 30), 0.8, tint=MID)
            k.lamp("white", (c * 30.2, 0, s * 30.2), (0.7, 0.7, 0.7))
    return k.build(False)


def abutment(name, towers):
    """Where the causeway breaks. The road is at +Y' = three +Z, the void beyond."""

    def make(lod):
        k = Kit(name, lod)
        k.prism(plate, [(-16, -9), (16, -9), (18.5, -1.6), (-18.5, -1.6)], -13, -0.3, MID, bevel=0.3)
        for x in (-15, -5, 5, 15):
            k.box(metal, (x, -0.2, -5.4), (1.2, 1.0, 7.0), DARK, bevel=0.15)
        for x in (-10, 0, 10):
            k.panel("slots", (x, -0.28, -4.4), (-1, 0, 0), (0, 0, 1), (5.6, 1.1))
            k.box(plate, (x, -0.35, -6.6), (6.4, 0.3, 2.2), DARK, bevel=0.1)
        k.lamp("cyan", (0, 0.04, -1.9), (33, 0.14, 0.22))
        octagon(k, metal, 0, -7, 6, -22, -9, DARK, 1.8)
        hoop_glow(k, (0, -7, -16), 8.2, 0.6, 16, "cyan")
        if towers:
            for s in (-1, 1):
                k.prism(plate, [(s * 17.5, -16), (s * 21.5, -16), (s * 20.4, 15), (s * 18.6, 15)], -8.6, -2.4, DARK, bevel=0.25)
                for y in (-9, -2):
                    for x in (17.7, 21.2):
                        k.beam(metal, (s * x, y, -16), (s * (x * 0.55 + 8.8), y, 15.5), 0.55, tint=MID)
                for z in (-12, -5, 2, 9, 15):
                    k.box(metal, (s * 19.5, -5.5, z), (4.6 - (z + 16) * 0.06, 7.6, 0.7), MID, bevel=0.1)
                    k.panel("windows", (s * 19.5, -1.95, z - 2.6), (-1, 0, 0), (0, 0, 1), (2.6, 0.8))
                lattice(k, s * 19.5, -5.5, 15, 34, 2.4, 0.5, 4, 0.25, 0.15)
                k.lamp("white", (s * 19.5, -5.5, 34.4), (0.6, 0.6, 0.8))
                for z in (2, 6, 10):
                    k.lamp("cyan", (s * 18.2, -1.9, z), (0.6, 0.12, 2.4))
                for z in (-10, -6):
                    k.tube(pipe, [(s * 22, -13, z), (s * 22, 0, z)], 0.9, 10, RUST)
        return k.build(True, 3.0)

    return make


def fork_pylon(lod):
    """A beacon on a float between two roads: its pivot is 6 m under the deck."""
    k = Kit("ForkPylon", lod)
    octagon(k, plate, 0, 0, 3.4, -2, 3, MID, 0.8, 0.2)
    octagon(k, metal, 0, 0, 1.0, -16, -2, DARK, 2.8)
    hoop_glow(k, (0, 0, -3), 3.6, 0.4, 12, "cyan")
    lattice(k, 0, 0, 3, 24, 3.0, 1.0, 5, 0.34, 0.18)
    for z, r in ((24, 2.6), (27, 1.8)):
        hoop(k, pipe, (0, 0, z), r, 0.45, 0.45, 12, PALE)
        hoop_glow(k, (0, 0, z - 0.3), r, 0.2, 12, "cyan")
    octagon(k, metal, 0, 0, 0.4, 22, 33, MID, 0.1, sides=6)
    k.lamp("white", (0, 0, 33.3), (0.7, 0.7, 0.8))
    return k.build(True, 2.0)


def arrester(lod):
    """Obstacle, radius 1: a ground arrester post with stacked insulators."""
    k = Kit("Arrester", lod)
    octagon(k, plate, 0, 0, 1.02, 0, 0.55, MID, 0.86, 0.08)
    octagon(k, pipe, 0, 0, 0.48, 0.5, 2.9, PALE, sides=10)
    for z in (0.95, 1.4, 1.85, 2.3):
        k.lathe(pipe, (0, 0, z), (0, 0, 1), [(0, 0.5), (0.1, 0.82), (0.24, 0.5)], 12, PALE, True)
    hoop(k, metal, (0, 0, 3.05), 0.74, 0.14, 0.14, 16, MID)
    hoop_glow(k, (0, 0, 0.62), 0.92, 0.09, 16, "orange")
    octagon(k, metal, 0, 0, 0.22, 2.9, 3.6, DARK, 0.4, sides=6)
    k.lamp("orange", (0, 0, 3.66), (0.2, 0.2, 0.2))
    return k.build(True, 0.6)


def drone(lod):
    """Obstacle, radius 1: a survey drone, hovering with its eye toward the ships."""
    k = Kit("SurveyDrone", lod)
    octagon(k, plate, 0, 0, 0.62, 1.1, 2.0, MID, 0.8, 0.08)
    octagon(k, metal, 0, 0, 0.34, 0.6, 1.1, DARK, 1.6)
    k.box(metal, (0, -0.56, 1.55), (0.5, 0.18, 0.34), BLACK, bevel=0.04)
    k.lamp("orange", (0, -0.66, 1.55), (0.42, 0.04, 0.2))
    for x in (-0.44, 0.44):
        k.lamp("orange", (x, -0.53, 1.55), (0.16, 0.04, 0.56))
    k.lamp("orange", (0, -0.56, 1.18), (0.9, 0.04, 0.12))
    for s in (-1, 1):
        k.beam(metal, (0, 0, 1.6), (s * 0.68, 0, 1.75), 0.14, tint=MID)
        hoop(k, pipe, (s * 0.68, 0, 1.78), 0.26, 0.1, 0.2, 12, PALE)
        hoop_glow(k, (s * 0.68, 0, 1.66), 0.24, 0.05, 12, "orange")
    k.beam(metal, (0, 0, 2.0), (0, 0, 2.6), 0.07, tint=MID)
    k.lamp("red", (0, 0, 2.65), (0.14, 0.14, 0.14))
    return k.build(True, 0.5)


def barricade(lod):
    """Obstacle, radius 1: a ballasted barricade with a lit bar."""
    k = Kit("Barricade", lod)
    k.prism(plate, [(-1.02, 0), (1.02, 0), (0.82, 0.7), (-0.82, 0.7)], -0.5, 0.5, MID, bevel=0.07)
    for x in (-0.62, -0.2, 0.22, 0.64):
        k.lamp("orange", (x, -0.52, 0.4), (0.2, 0.03, 0.42), pitch=0.0, roll=0.6)
    for x in (-0.66, 0.66):
        k.box(metal, (x, 0, 1.05), (0.16, 0.3, 0.8), DARK, bevel=0.03)
    k.box(metal, (0, 0, 1.4), (1.9, 0.34, 0.34), DARK, bevel=0.05)
    k.lamp("orange", (0, -0.18, 1.4), (1.6, 0.03, 0.13))
    k.lamp("orange", (0, -0.51, 0.34), (1.5, 0.03, 0.16))
    return k.build(True, 0.5)


def route_arch(lod):
    """Gantry for the BOOST and ALT ROUTE boards."""
    k = Kit("RouteArch", lod)
    for s in (-1, 1):
        x = s * 13.3
        k.prism(plate, [(x - 0.5, -1), (x + 0.7, -1), (x + 0.45, 10.4), (x - 0.35, 10.4)], -0.5, 0.5, MID, bevel=0.08)
        lattice(k, x, 0, 10.4, 15, 0.8, 0.2, 3, 0.1, 0.06)
        k.lamp("red", (x, 0, 15.2), (0.25, 0.25, 0.3))
        k.lamp("cyan", (x - s * 0.55, -0.4, 3.4), (0.1, 0.1, 3.6))
    truss(k, -13.6, 13.6, 9.4, 10.8, 0.9, 9, 0.22, 0.12)
    return k.build(True, 1.0)


def arrow_post(lod):
    """Mast of a fork's arrow board."""
    k = Kit("ArrowPost", lod)
    for x in (-2.4, 2.4):
        k.prism(plate, [(x - 0.22, -1), (x + 0.22, -1), (x + 0.14, 4.9), (x - 0.14, 4.9)], -0.2, 0.2, DARK, bevel=0.03)
        k.lamp("cyan", (x, 0, 5.05), (0.2, 0.2, 0.3))
    k.box(metal, (0, 0.02, 3.6), (5.9, 0.16, 2.2), BLACK, bevel=0.05)
    k.box(plate, (0, 0, 4.82), (6.1, 0.4, 0.18), MID)
    return k.build(True, 0.5)


def jump_lip(lod):
    """Lip at either end of a jump: pivot on the break, the solid side toward three +Z."""
    k = Kit("JumpLip", lod)
    k.box(plate, (0, -0.9, -0.85), (27.6, 1.7, 1.5), MID, bevel=0.2)
    for i in range(14):
        k.box(metal, (-12.6 + i * 1.94, -0.04, -0.85), (0.3, 0.2, 1.5), DARK)
    k.lamp("cyan", (0, -0.02, -0.34), (26.4, 0.06, 0.16))
    for s in (-1, 1):
        k.box(plate, (s * 13.9, -0.9, 0.5), (0.8, 1.7, 2.6), MID, bevel=0.12)
        k.lamp("white", (s * 13.9, -0.9, 1.92), (0.4, 0.9, 0.16))
        k.lamp("cyan", (s * 13.45, -0.02, 0.6), (0.14, 0.06, 1.8))
    return k.build(True, 1.0)


def carrier(name):
    def make(lod):
        """A scrap of nothing for the loader to hang maps of its own on. Never placed."""
        k = Kit(name, lod)
        k.box(metal, (0, 0, 0), (0.1, 0.1, 0.1))
        return k.build(False)

    return make


# Name, builder, has a far level.
MODULES = [
    ("Barrier", barrier, True),
    ("BarrierLeft", lambda lod: barrier(lod, -1), True),
    ("Kerb", kerb, False),
    ("StartGate", gate, False),
    ("LampMast", mast, False),
    ("Bay", bay, True),
    ("Pontoon", float_, False),
    ("Refinery", refinery, True),
    ("Stacks", stacks, True),
    ("Spheres", spheres, True),
    ("Derrick", derrick, True),
    ("Stores", stores, True),
    ("Rod", rod, True),
    ("RackA", rack("RackA", 7, 26), True),
    ("RackB", rack("RackB", 19, 34), True),
    ("RackC", rack("RackC", 31, 19), True),
    ("Spire", spire, True),
    ("Span", span, True),
    ("Mooring", mooring, False),
    ("Coil", coil, True),
    ("GapAbutment", abutment("GapAbutment", True), False),
    ("JumpAbutment", abutment("JumpAbutment", False), False),
    ("ForkPylon", fork_pylon, False),
    ("Arrester", arrester, False),
    ("SurveyDrone", drone, False),
    ("Barricade", barricade, False),
    ("RouteArch", route_arch, False),
    ("ArrowPost", arrow_post, False),
    ("JumpLip", jump_lip, False),
    ("st_deck", carrier("st_deck"), False),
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
