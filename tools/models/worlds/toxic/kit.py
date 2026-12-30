"""Vitriol Mire's kit: a drowned chemical works and the dead mangroves round it.

Four shared materials for every module, so that they batch. Flat work has box projected UVs in
metres; everything turned (tanks, pipes, roots, the reactor's shell) is skinned with UVs that run
continuously round and along it. Vertex colours tint and occlude. Built +Y forward, +Z up.
See src/view/worlds/toxic/kit.ts for the contract.
"""

import math

import numpy as np
from common import Model, clear_scene, export, face_normals, join, material, vertex_occlusion
from mathutils import Euler, Vector

from .textures import ATLAS

rust = material("tx_rust", "332c29", 0.45, 0.55)
concrete = material("tx_concrete", "55524c", 0.02, 0.85)
bark = material("tx_root", "2e2822", 0.0, 0.7)
glowing = material("tx_glow", "101012", 0.2, 0.4)

TILE = {"tx_rust": 4, "tx_concrete": 8, "tx_root": 3}
LIGHT, MID, DARK, BLACK = (1.0, 1.0, 1.0), (0.6, 0.6, 0.62), (0.34, 0.33, 0.34), (0.12, 0.12, 0.13)
PALE = (1.5, 1.46, 1.38)
TAU = math.tau


class Kit:
    """One module. Wraps a common.Model and records tints, UVs and atlas regions."""

    def __init__(self, name, lod=0):
        self.name = name
        self.m = Model(lod)
        self.m.name = name
        self.lod = lod
        self.rng = np.random.default_rng(sum(map(ord, name)) * 11 + 5)

    def n(self, full, far=None):
        return full if not self.lod else (far or max(5, full // 3))

    def _done(self, part, tint):
        part.tint = tint
        return part

    # Flat work ------------------------------------------------------------------------------

    def box(self, mat, centre, size, tint=LIGHT, bevel=0.0, **turn):
        return self._done(self.m.box("b", mat, centre, size, bevel=0 if self.lod else bevel, **turn), tint)

    def prism(self, mat, profile, y0, y1, tint=LIGHT, bevel=0.0):
        """An (x, z) outline extruded along y."""
        sections = [[Vector((x, y, z)) for x, z in profile] for y in (y0, y1)]
        return self._done(self.m.rings("p", mat, sections, bevel=0 if self.lod else bevel), tint)

    def beam(self, mat, a, b, w, h=None, tint=LIGHT):
        a, b = Vector(a), Vector(b)
        d = (b - a).normalized()
        u = d.cross(Vector((0, 0, 1))).normalized() if abs(d.z) < 0.99 else d.orthogonal().normalized()
        v = d.cross(u)
        h = h or w
        ring = [(-w / 2, -h / 2), (w / 2, -h / 2), (w / 2, h / 2), (-w / 2, h / 2)]
        return self._done(self.m.rings("s", mat, [[p + u * x + v * y for x, y in ring] for p in (a, b)]), tint)

    # Turned work ----------------------------------------------------------------------------

    def skin(self, mat, sections, tint=LIGHT, caps=True):
        """Skin closed cross sections. u runs round them in metres, v along them, so that the
        texture is continuous over the whole surface."""
        n = len(sections[0])
        verts = [Vector(v) for ring in sections for v in ring]
        faces = []
        for row in range(0, len(verts) - n, n):
            for i in range(n):
                a, b = row + i, row + (i + 1) % n
                faces.append((a, a + n, b + n, b))
        if caps:
            faces += [tuple(range(n)), tuple(reversed(range(len(verts) - n, len(verts))))]
        part = self.m.add("k", mat, verts, faces)
        tile = TILE.get(mat.name, 1)
        girth = max(sum((Vector(r[(i + 1) % n]) - Vector(r[i])).length for i in range(n)) for r in sections)
        girth = max(1, round(girth / tile))
        along = [0.0]
        for a, b in zip(sections, sections[1:]):
            mid = lambda r: sum((Vector(v) for v in r), Vector()) / n
            step = max((mid(b) - mid(a)).length, (Vector(b[0]) - Vector(a[0])).length)
            along.append(along[-1] + step)
        uv = np.zeros((len(part.t), 3, 2))
        for f, tri in enumerate(part.t):
            rows = [int(i) // n for i in tri]
            if len(set(rows)) == 1:
                uv[f] = part.v[tri][:, :2] / tile
                continue
            ks = [int(i) % n for i in tri]
            if max(ks) - min(ks) > n / 2:
                ks = [k + n if k < n / 2 else k for k in ks]
            uv[f] = [(k / n * girth, along[r] / tile) for k, r in zip(ks, rows)]
        part.uv = uv
        return self._done(part, tint)

    def lathe(self, mat, at, profile, n, tint=LIGHT, caps=True, squash=1.0, turn=0.0):
        """`profile` is (height, radius) pairs about a vertical axis through `at`."""
        at = Vector(at)
        sections = [
            [at + Vector((math.cos(turn + i * TAU / n) * r, math.sin(turn + i * TAU / n) * r * squash, z)) for i in range(n)]
            for z, r in profile
        ]
        return self.skin(mat, sections, tint, caps)

    def pipe(self, mat, points, radius, n=8, tint=LIGHT, samples=1, caps=True):
        """A round pipe or root through `points`; `radius` may run along it as a list."""
        path = [Vector(p) for p in points]
        radii = list(radius) if isinstance(radius, (list, tuple)) else [radius] * len(path)
        if samples > 1:
            steps = samples if not self.lod else 1
            ends = [path[0] * 2 - path[1], *path, path[-1] * 2 - path[-2]]
            smooth, wide = [], []
            for i in range(1, len(ends) - 2):
                p0, p1, p2, p3 = ends[i - 1 : i + 3]
                for k in range(steps):
                    t = k / steps
                    smooth.append(0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t**3))
                    wide.append(radii[i - 1] * (1 - t) + radii[i] * t)
            path, radii = smooth + [path[-1]], wide + [radii[-1]]
        if self.lod:
            n = 5
        sections = []
        u = None
        for i, (p, r) in enumerate(zip(path, radii)):
            d = (path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]).normalized()
            u = d.orthogonal().normalized() if u is None else (u - d * u.dot(d)).normalized()
            v = d.cross(u)
            sections.append([p + (u * math.cos(k * TAU / n) + v * math.sin(k * TAU / n)) * r for k in range(n)])
        return self.skin(mat, sections, tint, caps)

    def hoop(self, mat, centre, radius, thick, n=24, tint=LIGHT, axis="z", part=1.0, start=0.0):
        """A ring, or an arc of one, of square bar."""
        cx, cy, cz = centre
        n = self.n(n, max(8, n // 2))
        points = []
        for i in range(n + 1):
            a = start + i * TAU * part / n
            c, s = math.cos(a) * radius, math.sin(a) * radius
            points.append((cx + c, cy + s, cz) if axis == "z" else (cx + c, cy, cz + s))
        sections = []
        for i, p in enumerate(points):
            a = start + i * TAU * part / n
            out = Vector((math.cos(a), math.sin(a), 0)) if axis == "z" else Vector((math.cos(a), 0, math.sin(a)))
            up = Vector((0, 0, 1)) if axis == "z" else Vector((0, 1, 0))
            sections.append([Vector(p) + out * x + up * y for x, y in ((-thick, -thick), (thick, -thick), (thick, thick), (-thick, thick))])
        return self.skin(mat, sections, tint)

    # Light ----------------------------------------------------------------------------------

    def _atlas(self, part, region):
        u0, v0, u1, v1 = ATLAS[region]
        part.uv = np.tile(np.array(((u0 + u1) / 2, (v0 + v1) / 2)), (len(part.t), 3, 1))
        part.tint = LIGHT
        return part

    def lamp(self, region, centre, size, **turn):
        """A glowing bar of one colour, in its own housing."""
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
        part.uv = (at * (np.array((u1 - u0, v1 - v0)) - 2 * inset) + (u0, v0) + inset)[part.t]
        n, _ = face_normals(part.v, part.t)
        front = np.array(r.cross(u))
        for f in np.nonzero(n @ front < 0)[0]:
            part.t[f] = part.t[f][::-1]
            part.uv[f] = part.uv[f][::-1]
        part.tint = LIGHT
        return part

    def liquor(self, centre, radius, n=28, ring=1):
        """The lit surface of a vat: a flat disc mapped over the acid's region."""
        cx, cy, cz = centre
        n = self.n(n, 10)
        verts = [Vector((cx + math.cos(i * TAU / n) * radius, cy + math.sin(i * TAU / n) * radius, cz)) for i in range(n)]
        part = self.m.add("sg", glowing, verts, [tuple(range(n))])
        u0, v0, u1, v1 = ATLAS["acid"]
        at = (part.v[:, :2] - (cx, cy)) / (2.05 * radius) + 0.5
        part.uv = (at * (u1 - u0, v1 - v0) + (u0, v0))[part.t]
        n_, _ = face_normals(part.v, part.t)
        for f in np.nonzero(n_[:, 2] < 0)[0]:
            part.t[f] = part.t[f][::-1]
            part.uv[f] = part.uv[f][::-1]
        part.tint = LIGHT
        return part

    # Assemblies -----------------------------------------------------------------------------

    def lattice(self, mat, x, y, z0, z1, half0, half1, bay, chord=0.25, tint=MID):
        """A braced four-legged mast."""
        bays = max(1, round((z1 - z0) / bay))
        if self.lod:
            bays = max(1, bays // 3)
        corner = lambda i, z: Vector((x + (-1 if i in (0, 3) else 1) * np.interp(z, (z0, z1), (half0, half1)),
                                      y + (-1 if i < 2 else 1) * np.interp(z, (z0, z1), (half0, half1)), z))
        for i in range(4):
            self.beam(mat, corner(i, z0), corner(i, z1), chord, tint=tint)
        for b in range(bays):
            low, high = z0 + (z1 - z0) * b / bays, z0 + (z1 - z0) * (b + 1) / bays
            for i in range(4):
                j = (i + 1) % 4
                self.beam(mat, corner(i, high), corner(j, high), chord * 0.6, tint=tint)
                if not self.lod:
                    a, c = (i, j) if b % 2 else (j, i)
                    self.beam(mat, corner(a, low), corner(c, high), chord * 0.45, tint=DARK)

    def railing(self, points, high=1.1, mat=rust):
        for a, b in zip(points, points[1:]):
            a, b = Vector(a), Vector(b)
            posts = max(1, int((b - a).length / 2.2))
            self.beam(mat, a + Vector((0, 0, high)), b + Vector((0, 0, high)), 0.09, tint=MID)
            if self.lod:
                continue
            self.beam(mat, a + Vector((0, 0, high * 0.55)), b + Vector((0, 0, high * 0.55)), 0.05, tint=DARK)
            for i in range(posts + 1):
                p = a.lerp(b, i / posts)
                self.beam(mat, p, p + Vector((0, 0, high)), 0.07, tint=MID)

    def catwalk_ring(self, centre, radius, width=1.3):
        cx, cy, cz = centre
        n = self.n(20, 8)
        inner = [Vector((cx + math.cos(i * TAU / n) * radius, cy + math.sin(i * TAU / n) * radius, cz)) for i in range(n + 1)]
        outer = [Vector((cx + math.cos(i * TAU / n) * (radius + width), cy + math.sin(i * TAU / n) * (radius + width), cz)) for i in range(n + 1)]
        for i in range(n):
            self.beam(rust, (inner[i] + outer[i]) / 2, (inner[i + 1] + outer[i + 1]) / 2, width, 0.18, tint=DARK)
            self.beam(rust, inner[i] + Vector((0, 0, -width)), outer[i], 0.14, tint=DARK)
        self.railing(outer)

    # Finishing ------------------------------------------------------------------------------

    def project(self):
        for part in self.m.parts:
            if part.mat == glowing or hasattr(part, "uv"):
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
        shade = vertex_occlusion(self.m, reach=reach, strength=0.7) if occlude and self.lod == 0 else None

        def colour(part):
            return shade(part) if shade and part.mat != glowing else np.ones((len(part.t), 3))

        obj = join(self.m, self.name, None, occlusion=colour)
        data = obj.data.color_attributes["AO"].data
        rgba = np.empty(len(data) * 4, np.float32)
        data.foreach_get("color", rgba)
        tint = np.concatenate([p.paint if hasattr(p, "paint") else np.tile(p.tint, (len(p.t) * 3, 1)) for p in self.m.parts])
        rgba.reshape(-1, 4)[:, :3] *= tint
        data.foreach_set("color", rgba)
        print(self.name, len(obj.data.polygons), "triangles")
        return obj


# Track furniture -----------------------------------------------------------------------------


def barrier(lod, side=1):
    """4 m of the works' rail: a rusted channel on stanchions with a main along its top.
    `side` 1 has the road on -X. Chevrons point along +Y."""
    k = Kit("Barrier" if side > 0 else "BarrierLeft", lod)
    m = lambda x: x * side

    def profile(points):
        out = [(m(x), z) for x, z in points]
        return out if side > 0 else out[::-1]

    if lod:
        k.prism(rust, profile([(-0.16, 0), (0.4, 0), (0.4, 1.15), (-0.16, 1.15)]), -2, 2, MID)
        k.panel("chevron", (m(-0.17), 0, 0.58), (0, -side, 0), (0, 0, 1), (2.7, 0.46))
        return k.build(False)
    k.prism(concrete, profile([(-0.22, 0), (0.46, 0), (0.4, 0.22), (-0.16, 0.22)]), -2, 2, MID, bevel=0.02)
    k.prism(rust, profile([(-0.1, 0.2), (0.14, 0.2), (0.14, 0.92), (-0.1, 0.92)]), -1.96, 1.96, MID, bevel=0.02)
    for z in (0.27, 0.9):
        k.box(rust, (m(-0.12), 0, z), (0.12, 3.96, 0.09), DARK, bevel=0.012)
    for y in (-1.93, 0.0, 1.93):
        k.prism(rust, profile([(0.14, 0.2), (0.44, 0.2), (0.3, 1.12), (0.14, 1.12)]), y - 0.06, y + 0.06, MID, bevel=0.01)
        k.hoop(rust, (m(0.16), y, 1.17), 0.14, 0.035, 8, DARK, axis="y")
    k.box(rust, (m(-0.11), 0, 0.58), (0.05, 2.9, 0.58), BLACK)
    k.panel("chevron", (m(-0.142), 0, 0.58), (0, -side, 0), (0, 0, 1), (2.8, 0.48))
    for y in (-1.45, 1.45):
        k.box(rust, (m(-0.15), y, 0.58), (0.09, 0.09, 0.66), MID, bevel=0.012)
    k.pipe(rust, [(m(0.16), -2, 1.17), (m(0.16), 2, 1.17)], 0.11, 8, PALE, caps=False)
    k.pipe(rust, [(m(0.34), -2, 0.62), (m(0.34), 2, 0.62)], 0.07, 6, DARK, caps=False)
    k.lamp("dim", (m(-0.175), -1.7, 0.14), (0.02, 0.22, 0.05))
    return k.build(True, 0.5)


def rail_open(lod):
    """4 m of open rail: two stanchions and one low main, the drop seen over it."""
    k = Kit("RailOpen", lod)
    for y in (-2.0, 0.0):
        k.prism(rust, [(-0.12, 0), (0.2, 0), (0.12, 0.5), (-0.05, 0.5)], y - 0.06, y + 0.06, MID, bevel=0.008)
    k.pipe(rust, [(0.03, -2, 0.52), (0.03, 2, 0.52)], 0.07, 8, PALE, caps=False)
    k.lamp("dim", (-0.1, -2.0, 0.36), (0.03, 0.2, 0.07))
    return k.build(False)


def kerb(lod):
    """4 m of the deck's edge: a drain under a grating."""
    k = Kit("Kerb", lod)
    k.box(concrete, (0.36, 0, 0.03), (0.16, 4, 0.1), MID, bevel=0.012)
    k.box(rust, (-0.02, 0, -0.045), (0.6, 4, 0.03), BLACK)
    k.box(rust, (-0.33, 0, 0.012), (0.07, 4, 0.045), MID, bevel=0.008)
    for i in range(16):
        k.box(rust, (-0.02, -1.875 + i * 0.25, 0.012), (0.55, 0.09, 0.025), DARK)
    return k.build(False)


def mast(k, x, z1, half=1.1):
    k.prism(concrete, [(x - 1.7, 0), (x + 1.7, 0), (x + 1.4, 1.2), (x - 1.4, 1.2)], -1.7, 1.7, MID, bevel=0.1)
    k.lattice(rust, x, 0, 1.2, z1, half, half * 0.85, 2.4, 0.28)


def gate(lod):
    """The start gate: a pipe rack over the road on two braced masts, a catwalk on top."""
    k = Kit("StartGate", lod)
    for s in (-1, 1):
        x = s * 15.2
        mast(k, x, 12.4, 1.15)
        k.lathe(rust, (x + s * 2.6, 0, 0), [(0, 1.05), (7.4, 1.05), (8.1, 0.75), (8.5, 0.2)], 14, MID)
        for z in (1.6, 4.0, 6.4):
            k.hoop(rust, (x + s * 2.6, 0, z), 1.08, 0.07, 14, DARK)
        k.pipe(rust, [(x + s * 2.6, 0, 8.3), (x + s * 2.6, 0, 11.0), (x, 0.9, 11.0), (s * 9, 0.9, 11.0)], 0.26, 8, DARK, samples=5)
        # A hooded work lamp on the inner face of each mast.
        k.box(rust, (x - s * 1.35, -0.6, 6.4), (0.4, 0.5, 0.2), BLACK, bevel=0.03)
        k.lamp("white", (x - s * 1.42, -0.6, 6.28), (0.26, 0.34, 0.04))
        k.beam(rust, (x, 0, 12.4), (x, 0, 15.6), 0.2, tint=MID)
        k.lamp("red", (x, 0, 15.7), (0.22, 0.22, 0.22))
        for i in range(10):
            k.box(rust, (x, -1.2, 1.8 + i * 1.0), (0.55, 0.06, 0.06), PALE)
    for y in (-0.75, 0.75):
        for z in (10.5, 12.3):
            k.beam(rust, (-15.2, y, z), (15.2, y, z), 0.26, tint=MID)
        for i in range(13):
            a = -15.2 + i * 30.4 / 13
            b = a + 30.4 / 13
            k.beam(rust, (a, y, 10.5), (a, y, 12.3), 0.15, tint=MID)
            k.beam(rust, (a, y, 10.5 if i % 2 else 12.3), (b, y, 12.3 if i % 2 else 10.5), 0.11, tint=DARK)
    for y, r in ((-0.3, 0.34), (0.42, 0.22)):
        k.pipe(rust, [(-17, y, 12.62), (17, y, 12.62)], r, 10, PALE if r < 0.3 else MID)
    k.railing([(-15, -1.0, 12.35), (15, -1.0, 12.35)])
    k.box(rust, (0, -0.72, 9.45), (14.0, 0.2, 1.9), BLACK, bevel=0.04)
    for x in (-6.6, 6.6):
        k.beam(rust, (x, -0.72, 10.4), (x, -0.72, 10.6), 0.2, tint=MID)
    for x in (-10.5, -8.5, 8.5, 10.5):
        k.box(rust, (x, -0.85, 10.35), (0.8, 0.4, 0.3), DARK, bevel=0.05)
        k.lamp("amber", (x, -1.07, 10.35), (0.5, 0.04, 0.18))
    return k.build(True, 1.2)


def pier_head(lod):
    """Under the deck: a concrete cap. Its top meets the deck's underside."""
    k = Kit("PierHead", lod)
    k.prism(concrete, [(-1.6, 0), (1.6, 0), (5.4, 2.8), (5.4, 3.9), (-5.4, 3.9), (-5.4, 2.8)], -1.2, 1.2, MID, bevel=0.14)
    for s in (-1, 1):
        k.pipe(rust, [(s * 0.9, 1.4, 0), (s * 1.1, 1.45, 2.0), (s * 3.6, 1.4, 3.3), (s * 5.6, 1.35, 3.5)], 0.22, 8, DARK, samples=5)
        k.beam(rust, (s * 4.6, -1.24, 3.1), (s * 1.4, -1.24, 0.4), 0.22, tint=MID)
    return k.build(True, 2.0)


def pier_shaft(lod):
    """10 m of caisson, stacked or scaled in height."""
    k = Kit("PierShaft", lod)
    k.lathe(concrete, (0, 0, 0), [(0, 1.5), (10, 1.5)], k.n(10), DARK, turn=math.pi / 10)
    for z in (0.3, 5.0, 9.7):
        k.hoop(rust, (0, 0, z), 1.56, 0.12, 10, MID)
    k.pipe(rust, [(1.75, 0, 0), (1.75, 0, 10)], 0.2, 6, MID, caps=False)
    return k.build(True, 1.5)


def pipe_bridge(lod):
    """A rack of mains over the road: 9.6 m clear, legs outside the rails."""
    k = Kit("PipeBridge", lod)
    for s in (-1, 1):
        mast(k, s * 16.6, 12.2, 0.9)
        k.box(rust, (s * 7.5, -0.6, 10.05), (0.9, 0.5, 0.25), BLACK, bevel=0.04)
        k.lamp("white", (s * 7.5, -0.6, 9.9), (0.7, 0.32, 0.04))
        k.beam(rust, (s * 7.5, -0.6, 10.15), (s * 7.5, -0.6, 10.6), 0.1, tint=MID)
    for y in (-1.1, 1.1):
        for z in (10.6, 12.2):
            k.beam(rust, (-19, y, z), (19, y, z), 0.28, tint=DARK)
        for i in range(14):
            x = -19 + i * 38 / 14
            k.beam(rust, (x, y, 10.6), (x, y, 12.2), 0.14, tint=MID)
            k.beam(rust, (x, y, 10.6 if i % 2 else 12.2), (x + 38 / 14, y, 12.2 if i % 2 else 10.6), 0.1, tint=DARK)
    for y, r, t in ((-0.75, 0.5, MID), (0.35, 0.36, PALE), (1.05, 0.22, DARK)):
        k.pipe(rust, [(-21, y, 12.3 + r), (21, y, 12.3 + r)], r, 12, t)
        for x in (-13, -3, 8, 17):
            k.pipe(rust, [(x - 0.14, y, 12.3 + r), (x + 0.14, y, 12.3 + r)], r + 0.09, 12, DARK)
    # One main torn open, its end sagging beyond the rail.
    k.pipe(rust, [(19, -1.6, 12.0), (20.5, -1.6, 11.6), (21.5, -1.6, 9.6), (21.6, -1.6, 8.0)], 0.4, 10, MID, samples=5)
    return k.build(True, 1.5)


def roll_ring(lod):
    """A ring of the corkscrew's cage about the deck's centre, and the mains along it."""
    k = Kit("RollRing", lod)
    k.hoop(rust, (0, 0, 0), 19.6, 0.55, 40, MID, axis="y")
    k.hoop(rust, (0, 0, 0), 21.4, 0.28, 40, DARK, axis="y")
    for i in range(16):
        a = i * TAU / 16
        c, s = math.cos(a), math.sin(a)
        k.beam(rust, (c * 19.6, 0, s * 19.6), (c * 21.4, 0, s * 21.4), 0.3, tint=MID)
    for i in (1, 3, 5, 7):
        a = i * TAU / 8
        c, s = math.cos(a), math.sin(a)
        k.pipe(rust, [(c * 20.5, -14.5, s * 20.5), (c * 20.5, 14.5, s * 20.5)], 0.32, 8, PALE if i == 1 else MID)
        k.box(rust, (c * 18.9, 0, s * 18.9), (0.8, 0.8, 0.8), BLACK, bevel=0.1)
        k.lamp("white", (c * 18.45, -0.1, s * 18.45), (0.24, 0.24, 0.24))
    return k.build(True, 1.5)


def roll_leg(lod):
    k = Kit("RollLeg", lod)
    for s in (-1, 1):
        k.prism(concrete, [(s * 16 - 1.6, -46), (s * 16 + 1.6, -46), (s * 16 + 1.1, -40), (s * 16 - 1.1, -40)], -1.4, 1.4, MID, bevel=0.1)
        k.beam(rust, (s * 16, 0, -40), (s * 12.5, 0, -16.6), 1.1, tint=MID)
        k.beam(rust, (s * 16, 0, -40), (s * -6, 0, -20), 0.4, tint=DARK)
    k.beam(rust, (-13.5, 0, -23), (13.5, 0, -23), 0.6, tint=DARK)
    return k.build(True, 2.0)


def abutment(name, pylons):
    def make(lod):
        """Where the road breaks. The road is at -Y, the void at +Y."""
        k = Kit(name, lod)
        rng = k.rng
        k.prism(concrete, [(-13.6, -1.5), (13.6, -1.5), (12.4, -5.2), (-12.4, -5.2)], -7, -0.6, MID, bevel=0.2)
        # The broken face: lumps hanging from it, reinforcement bent out over the drop.
        for i in range(14):
            x = -12 + i * 24 / 13
            deep = rng.uniform(0.8, 2.6)
            k.box(concrete, (x, -0.7, -1.3 - deep), (1.9, rng.uniform(0.5, 1.4), deep * 1.6), MID, bevel=0.12, roll=rng.uniform(-0.3, 0.3), pitch=rng.uniform(-0.2, 0.2))
        for i in range(22):
            x = -12.6 + i * 1.2 + rng.uniform(-0.3, 0.3)
            z = rng.uniform(-3.4, -0.9)
            reach = rng.uniform(0.9, 2.8)
            k.pipe(rust, [(x, -0.8, z), (x + rng.uniform(-0.3, 0.3), reach * 0.6, z - 0.1), (x + rng.uniform(-0.7, 0.7), reach, z - rng.uniform(0.5, 1.8))], 0.07, 5, PALE, samples=3)
        # A dashed amber line along the broken edge, so that the far side reads as an edge.
        k.lamp("amber", (0, -0.3, -0.62), (24.6, 0.08, 0.26))
        for x in (-9.0, 9.0):
            k.box(rust, (x, -0.1, -2.6), (0.7, 0.5, 0.4), DARK, bevel=0.04)
            k.lamp("white", (x, 0.18, -2.6), (0.5, 0.06, 0.24))
        for s in (-1, 1):
            k.pipe(rust, [(s * 14.6, -7, -2.6), (s * 14.6, 0.6, -2.6), (s * 14.7, 1.8, -4.4)], 0.55, 12, MID, samples=4)
            if pylons:
                x = s * 18.4
                k.lattice(rust, x, -3.5, -30, 16, 1.6, 0.9, 4, 0.34)
                k.box(rust, (x, -3.5, 16.3), (2.4, 2.4, 0.5), DARK, bevel=0.08)
                k.box(rust, (x, -3.5, 17.0), (1.0, 1.0, 0.9), BLACK, bevel=0.1)
                k.lamp("red", (x, -3.5, 17.65), (0.55, 0.55, 0.4))
                for z in (4.0, 9.0):
                    k.lamp("amber", (x - s * 1.35, -4.5, z), (0.14, 0.3, 1.2))
        return k.build(True, 2.0)

    return make


def jump_lip(lod):
    """The end of a jump, 26.6 wide, the solid side toward -Y."""
    k = Kit("JumpLip", lod)
    k.box(rust, (0, -0.75, -0.62), (26.4, 1.5, 0.5), DARK, bevel=0.06)
    k.box(rust, (0, -0.08, -0.22), (26.4, 0.16, 0.28), MID, bevel=0.02)
    for i in range(12):
        x = -12.1 + i * 2.2
        k.beam(rust, (x, -1.6, -0.9), (x, -0.05, -0.3), 0.16, tint=MID)
    for s in (-1, 1):
        x = s * 13.9
        k.beam(rust, (x, -0.6, -1.0), (x, -0.6, 3.6), 0.36, tint=MID)
        k.beam(rust, (x, -2.2, 0), (x, -0.6, 2.8), 0.16, tint=DARK)
        for z in (1.2, 2.3, 3.4):
            k.box(rust, (x, -0.82, z), (0.5, 0.16, 0.36), BLACK, bevel=0.04)
            k.lamp("amber", (x, -0.92, z), (0.3, 0.04, 0.2))
    return k.build(True, 0.8)


def route_arch(lod):
    k = Kit("RouteArch", lod)
    for s in (-1, 1):
        k.prism(concrete, [(s * 13.3 - 0.7, 0), (s * 13.3 + 0.7, 0), (s * 13.3 + 0.55, 0.9), (s * 13.3 - 0.55, 0.9)], -0.8, 0.8, MID, bevel=0.06)
        k.pipe(rust, [(s * 13.3, 0, 0.8), (s * 13.3, 0, 9.4), (s * 12.3, 0, 10.6), (s * 9.5, 0, 10.9)], 0.36, 10, MID, samples=5)
        k.lamp("amber", (s * 13.3, -0.42, 6.2), (0.16, 0.06, 1.4))
    k.pipe(rust, [(-9.8, 0, 10.9), (9.8, 0, 10.9)], 0.36, 10, MID)
    k.pipe(rust, [(-12.6, 0, 9.9), (12.6, 0, 9.9)], 0.14, 8, DARK)
    for i in range(12):
        x = -9 + i * 18 / 11
        k.beam(rust, (x, 0, 9.9), (x, 0, 10.9), 0.1, tint=DARK)
    return k.build(True, 1.0)


def arrow_post(lod):
    k = Kit("ArrowPost", lod)
    for s in (-1, 1):
        k.pipe(rust, [(s * 2.3, 0.24, 0), (s * 2.3, 0.24, 4.9)], 0.16, 8, MID)
        k.prism(concrete, [(s * 2.3 - 0.5, 0), (s * 2.3 + 0.5, 0), (s * 2.3 + 0.35, 0.5), (s * 2.3 - 0.35, 0.5)], -0.3, 0.7, MID, bevel=0.05)
    k.box(rust, (0, 0.14, 3.6), (6.0, 0.12, 2.2), BLACK, bevel=0.03)
    k.beam(rust, (-2.3, 0.3, 1.2), (2.3, 0.3, 2.4), 0.1, tint=DARK)
    k.box(rust, (0, 0.1, 5.0), (0.7, 0.4, 0.3), DARK, bevel=0.05)
    k.lamp("amber", (0, -0.12, 5.0), (0.44, 0.04, 0.16))
    return k.build(True, 0.6)


def fork_prow(lod):
    """The wedge of a fork: nose at the pivot, widening along +Y and toward +X."""
    k = Kit("ForkProw", lod)
    foot = [(-0.3, 0.0), (1.0, -0.2), (10.5, 24.0), (8.5, 27.0), (0.0, 26.0), (-1.0, 14.0)]
    ring = lambda z, s: [Vector((x * s, y, z)) for x, y in foot]
    k.skin(concrete, [ring(-22, 1.0), ring(-4, 0.9), ring(0.4, 0.82), ring(2.6, 0.74)], MID)
    k.lathe(rust, (2.6, 17, 2.4), [(0, 2.7), (7.0, 2.7), (8.4, 2.0), (9.0, 0.4)], 16, MID)
    k.lathe(rust, (3.8, 23, 2.4), [(0, 1.9), (10.5, 1.9), (11.4, 1.3), (11.9, 0.3)], 12, DARK)
    k.pipe(rust, [(2.6, 17, 11.0), (2.4, 12, 11.6), (1.0, 6, 9.0), (0.5, 3, 2.5)], 0.45, 10, PALE, samples=6)
    for z in (4.0, 6.5):
        k.hoop(rust, (2.6, 17, z), 2.75, 0.1, 18, DARK)
    k.beam(rust, (0.35, 1.2, 2.5), (0.35, 1.2, 6.5), 0.24, tint=MID)
    k.lamp("amber", (0.35, 1.05, 6.7), (0.4, 0.4, 0.4))
    return k.build(True, 2.5)


def lamp_mast(lod):
    """A work lamp on a crooked mast, its head reaching toward -X."""
    k = Kit("LampMast", lod)
    k.prism(concrete, [(-0.5, 0), (0.5, 0), (0.35, 0.8), (-0.35, 0.8)], -0.5, 0.5, MID, bevel=0.05)
    k.pipe(rust, [(0, 0, 0.6), (0.1, 0, 5.5), (-0.1, 0, 8.6), (-1.0, 0, 9.6), (-2.0, 0, 9.6)], 0.14, 6, MID, samples=4)
    k.box(rust, (-2.3, 0, 9.55), (0.9, 0.5, 0.26), DARK, bevel=0.05)
    k.lamp("white", (-2.35, 0, 9.4), (0.6, 0.34, 0.05))
    k.beam(rust, (0.05, 0, 3.0), (-0.45, 0, 4.0), 0.07, tint=DARK)
    k.box(rust, (0.05, 0, 2.4), (0.5, 0.36, 0.8), DARK, bevel=0.04)
    return k.build(True, 0.6)


def fork_arrow(lod):
    """A board on a fork's nose with three cold chevrons pointing +X, 9 x 3.6, centred."""
    k = Kit("ForkArrow", lod)
    k.box(rust, (0, 0.12, 0), (9.2, 0.2, 3.8), BLACK, bevel=0.05)
    for x in (-2.8, -0.1, 2.6):
        for s in (-1, 1):
            k.lamp("white", (x + 0.1, -0.02, s * 0.74), (2.15, 0.08, 0.5), roll=s * 0.74)
    for x in (-3.4, 3.4):
        k.beam(rust, (x, 0.3, -1.8), (x, 0.3, -5.4), 0.3, tint=MID)
    return k.build(False)


def under_rib(lod):
    """What carries the deck: a cross girder and two mains slung under it, 8 m along Y. The pivot is 3 m under the deck."""
    k = Kit("UnderRib", lod)
    k.box(rust, (0, 0, 0.45), (24.0, 0.45, 0.7), DARK)
    for x in (-10.5, -3.5, 3.5, 10.5):
        k.beam(rust, (x, 0, 0.8), (x, 0, 1.9), 0.3, tint=DARK)
    for x, r in ((-7.0, 0.55), (6.0, 0.34)):
        k.pipe(rust, [(x, -4, -0.2), (x, 4, -0.2)], r, 6, MID, caps=False)
    k.beam(rust, (-11.5, 0, 0.1), (-4, 4, 1.0), 0.18, tint=BLACK)
    k.beam(rust, (11.5, 0, 0.1), (4, 4, 1.0), 0.18, tint=BLACK)
    return k.build(False)


def slick_board(lod):
    k = Kit("SlickBoard", lod)
    for x in (-1.9, 1.9):
        k.pipe(rust, [(x, 0.15, 0), (x, 0.15, 7.6)], 0.14, 8, MID)
    k.box(rust, (0, 0.1, 8.3), (5.0, 0.18, 2.6), BLACK, bevel=0.04)
    k.panel("hazard", (0, -0.02, 8.3), (1, 0, 0), (0, 0, 1), (4.6, 2.2))
    for s in (-1, 1):
        k.box(rust, (s * 2.1, 0, 9.85), (0.4, 0.3, 0.3), DARK, bevel=0.05)
        k.lamp("amber", (s * 2.1, -0.18, 9.85), (0.24, 0.04, 0.18))
    return k.build(False)


# Obstacles -----------------------------------------------------------------------------------


def lump(k, mat, centre, size, tint=MID):
    """A broken chunk: a closed, knocked about polyhedron."""
    rng = k.rng
    c = Vector(centre)
    n = 7
    rough = rng.uniform(0.75, 1.15, n)
    sections = []
    tilt = rng.uniform(-0.25, 0.25, 2)
    for z, s in ((-0.5, 0.82), (-0.1, 1.0), (0.3, 0.86), (0.5, 0.45)):
        sections.append([
            c + Vector((math.cos(i * TAU / n) * size[0] / 2 * s * rough[i], math.sin(i * TAU / n) * size[1] / 2 * s * rough[i],
                        size[2] * (z + math.cos(i * TAU / n) * tilt[0] * s + math.sin(i * TAU / n) * tilt[1] * s + rng.uniform(-0.05, 0.05))))
            for i in range(n)
        ])
    part = k.m.rings("c", mat, sections)
    return k._done(part, tint)


def slab(k, centre, size, turn, tint):
    """A flat faced piece of broken concrete: a box with its corners knocked off unevenly."""
    rng = k.rng
    mat = euler_(*turn)
    c = Vector(centre)
    ring = lambda z: [
        c + mat @ Vector((u * size[0] / 2 * rng.uniform(0.72, 1.08), v * size[1] / 2 * rng.uniform(0.72, 1.08), z * size[2] / 2 * rng.uniform(0.8, 1.15)))
        for u, v in ((-1, -0.6), (-0.5, -1), (1, -1), (1, 0.4), (0.4, 1), (-1, 1))
    ]
    return k._done(k.m.rings("c", concrete, [ring(-1), ring(1)]), tint)


def euler_(x, y, z):
    return Euler((x, y, z), "XYZ").to_matrix()


def boulder(lod):
    """Obstacle, radius 1: slabs of shuttered concrete fallen across one another, their steel
    torn out."""
    k = Kit("Boulder", lod)
    slab(k, (-0.12, 0.05, 1.0), (1.55, 0.55, 2.15), (0.12, 0.3, 0.3), PALE)
    slab(k, (0.3, -0.15, 0.55), (1.6, 1.1, 0.5), (-0.1, -0.42, -0.4), LIGHT)
    slab(k, (-0.2, -0.5, 0.25), (1.2, 0.75, 0.55), (0.3, 0.1, 0.7), MID)
    slab(k, (0.55, 0.45, 0.3), (0.8, 0.8, 0.65), (0.2, 0.4, 0.2), PALE)
    for a, b in (((-0.6, 0.0, 1.85), (-0.95, -0.15, 2.3)), ((-0.25, 0.05, 1.95), (-0.2, -0.2, 2.45)), ((0.8, -0.3, 0.75), (1.05, -0.45, 1.1))):
        k.pipe(rust, [a, ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - 0.1, (a[2] + b[2]) / 2 + 0.1), b], 0.045, 4, LIGHT)
    return k.build(True, 0.7)


def drum(k, x, y, z, tint, lean=0.0):
    profile = [(0, 0.42), (0.06, 0.46), (0.36, 0.45), (0.4, 0.48), (0.46, 0.45), (0.86, 0.45), (0.9, 0.48), (0.96, 0.45), (1.14, 0.46), (1.2, 0.4)]
    sections = [[Vector((x + math.cos(i * TAU / 12) * r + lean * h, y + math.sin(i * TAU / 12) * r, z + h)) for i in range(12)] for h, r in profile]
    k.skin(rust, sections, tint)


def drums(lod):
    """Obstacle, radius 1: chemical drums lashed on a skid, a hazard plate and a lamp."""
    k = Kit("Drums", lod)
    k.box(rust, (0, 0, 0.09), (2.1, 1.2, 0.18), DARK, bevel=0.03)
    drum(k, -0.55, 0.05, 0.18, PALE)
    drum(k, 0.47, 0.1, 0.18, MID)
    drum(k, -0.08, -0.02, 1.38, LIGHT, 0.03)
    k.box(rust, (0, -0.56, 0.72), (2.05, 0.07, 0.46), BLACK, bevel=0.02)
    k.panel("hazard", (0, -0.6, 0.72), (1, 0, 0), (0, 0, 1), (1.9, 0.36))
    k.box(rust, (0.75, 0, 1.55), (0.28, 0.28, 0.2), DARK, bevel=0.04)
    k.lamp("amber", (0.75, 0, 1.74), (0.18, 0.18, 0.2))
    return k.build(True, 0.6)


def work_drone(lod):
    """Obstacle: a sampling drone that still flies its rounds."""
    k = Kit("WorkDrone", lod)
    k.lathe(rust, (0, 0, 1.0), [(0, 0.2), (0.25, 0.55), (0.75, 0.62), (1.05, 0.35), (1.2, 0.15)], 12, PALE)
    k.hoop(rust, (0, 0, 1.55), 0.95, 0.09, 20, MID)
    for i in range(4):
        a = i * TAU / 4 + 0.78
        k.beam(rust, (0, 0, 1.55), (math.cos(a) * 0.95, math.sin(a) * 0.95, 1.55), 0.1, tint=DARK)
    k.pipe(rust, [(0, 0, 1.0), (0.05, 0, 0.55), (-0.1, -0.1, 0.25)], 0.07, 6, MID, samples=3)
    k.lamp("amber", (0, -0.6, 1.55), (0.5, 0.08, 0.14))
    k.lamp("red", (0, 0, 2.3), (0.14, 0.14, 0.14))
    k.beam(rust, (0, 0, 2.2), (0, 0, 2.25), 0.1, tint=DARK)
    return k.build(True, 0.6)


# The works -----------------------------------------------------------------------------------


def shell(k, mat, radius, height, turns, lifts, thick, hole, top, tint=MID, inside=BLACK):
    """A closed concrete shell of revolution broken through, `turns` its meridians in radians and
    `lifts` its levels as shares of the height, closer where it breaks. Returns the broken edges
    as (from, to, into the gap) for what was torn out of them."""
    around, up = len(turns), len(lifts) - 1
    turns = list(turns) + [turns[0] + TAU]
    centre = lambda i: (turns[i % around] + turns[i % around + 1]) / 2
    solid = {(i, j) for i in range(around) for j in range(up) if not hole(centre(i), (lifts[j] + lifts[j + 1]) / 2)}
    near = lambda i, j: (((i + 1) % around, j), ((i - 1) % around, j), (i, j + 1), (i, j - 1))
    # No chips and no teeth of one cell: what hangs by one side goes, what is all but closed shuts.
    for _ in range(4):
        thin = {c for c in solid if c[1] and sum(n in solid for n in near(*c)) < 2}
        solid -= thin
        solid |= {(i, j) for i in range(around) for j in range(up) if (i, j) not in solid and (i, j) not in thin and sum(n in solid for n in near(i, j)) > 2}
    standing = {c for c in solid if c[1] == 0}
    front = list(standing)
    while front:
        for c in near(*front.pop()):
            if c in solid and c not in standing:
                standing.add(c)
                front.append(c)
    there = lambda i, j: (i % around, j) in standing
    jog = k.rng.uniform(-0.3, 0.3, (around, up + 1, 2))
    jog[:, 0] = 0
    if k.lod:
        jog *= 0

    def point(i, j, deep):
        da, dt = jog[i % around, j]
        base = turns[i % around] + TAU * (i // around)
        step = turns[i % around + 1] - turns[i % around]
        a = base + da * step
        rise = lifts[min(j + 1, up)] - lifts[j] if j < up else lifts[j] - lifts[j - 1]
        t = lifts[j] + dt * rise * (1 if j < up else 0.5)
        r = radius(t * top(a)) - (thick if deep else 0)
        return Vector((math.cos(a) * r, math.sin(a) * r, t * height * top(a)))

    verts, faces, uvs, tints, edges = [], [], [], [], []
    tile = TILE[mat.name]
    girth = max(1, round(TAU * radius(0) / tile))
    stain = k.rng.random(around) ** 2
    reach = k.rng.uniform(0.25, 0.9, around)

    def quad(corners, uv, colour):
        base = len(verts)
        verts.extend(corners)
        faces.append((base, base + 1, base + 2, base + 3))
        uvs.append(uv)
        tints.append(colour)

    for i in range(around):
        u0, u1 = turns[i] / TAU * girth, turns[i + 1] / TAU * girth
        for j in range(up):
            if not there(i, j):
                continue
            v0, v1 = lifts[j] * height / tile, lifts[j + 1] * height / tile
            corner = lambda di, dj, deep: point(i + di, j + dj, deep)
            t = (lifts[j] + lifts[j + 1]) / 2
            # Pour lifts of two tones, and long stains run down from the lip and the galleries.
            band = 1.0 if int(t * 26) % 2 else 0.88
            run = 1 - 0.6 * stain[i] * max(0.0, 1 - abs(t - reach[i]) / 0.3)
            out = tuple(c * band * run for c in tint)
            torn = not all(there(*c) for c in near(i, j) if c[1] >= 0)
            quad([corner(0, 0, False), corner(1, 0, False), corner(1, 1, False), corner(0, 1, False)], [(u0, v0), (u1, v0), (u1, v1), (u0, v1)], out)
            quad([corner(1, 0, True), corner(0, 0, True), corner(0, 1, True), corner(1, 1, True)], [(u1, v0), (u0, v0), (u0, v1), (u1, v1)], MID if torn else inside)
            edge = thick / tile
            for di, dj, a, b in ((-1, 0, (0, 1), (0, 0)), (1, 0, (1, 0), (1, 1)), (0, -1, (0, 0), (1, 0)), (0, 1, (1, 1), (0, 1))):
                if there(i + di, j + dj) or (dj == -1 and j == 0):
                    continue
                quad([corner(*a, True), corner(*b, True), corner(*b, False), corner(*a, False)], [(0, v0), (0, v1), (edge, v1), (edge, v0)], MID)
                if t > 0.08:
                    gap = corner(0.5 + di, 0.5 + dj, False) - corner(0.5, 0.5, False) if False else point(i + di, j + max(dj, 0), False) - point(i, j + max(dj, 0), False)
                    if dj:
                        gap = Vector((0, 0, dj * (lifts[j + 1] - lifts[j]) * height))
                    elif di < 0:
                        gap = point(i, j, False) - point(i + 1, j, False)
                    else:
                        gap = point(i + 2, j, False) - point(i + 1, j, False)
                    edges.append(((corner(*a, True) + corner(*a, False)) / 2, (corner(*b, True) + corner(*b, False)) / 2, gap.normalized()))
    part = k.m.add("shell", mat, verts, faces)
    # add() keeps the vertices' order, so each triangle finds its quad by any of its corners.
    uv = np.zeros((len(part.t), 3, 2))
    colour = []
    # Unwelded quads have no outside of their own for add() to find: each keeps the winding
    # it was given.
    normals, _ = face_normals(part.v, part.t)
    for f, tri in enumerate(part.t):
        q = int(tri[0]) // 4
        c = [np.array(verts[q * 4 + i]) for i in range(4)]
        if normals[f] @ np.cross(c[2] - c[0], c[3] - c[1]) < 0:
            part.t[f] = tri = tri[::-1].copy()
        uv[f] = [uvs[q][int(i) % 4] for i in tri]
        colour.append(tints[q])
    part.uv = uv
    part.tint = LIGHT
    part.paint = np.repeat(np.array(colour), 3, axis=0)
    return edges


def lines(n, low, high, finer):
    """`n` even steps from low to high, halved where `finer(x)` says."""
    step = (high - low) / n
    out = []
    for i in range(n):
        a = low + i * step
        out.append(a)
        if finer(a + step / 2):
            out.append(a + step / 2)
    return out


def crack_at(a, t, centre, lean, width, rng_phase):
    """Whether (a, t) lies in a jagged crack running up from t = 0.04 to the lip."""
    path = centre + lean * t + 0.09 * math.sin(t * 17 + rng_phase) + 0.05 * math.sin(t * 43 + rng_phase * 2)
    d = math.atan2(math.sin(a - path), math.cos(a - path))
    return abs(d) < width * (0.45 + 0.75 * t + 0.35 * math.sin(t * 29 + rng_phase))


def reactor(lod, north=False):
    """The broken reactor: 250 m of cooling tower split to its foot, the liquor standing in it.
    `north` is its sister: the same shell, broken the other way."""
    k = Kit("ReactorNorth" if north else "Reactor", lod)
    height = 250.0
    radius = lambda t: 62 + 38 * ((t - 0.74) / 0.74) ** 2
    face = -math.pi / 2
    # Where the main split runs (offset, lean, jag), and which side the bite is.
    split, lean, jag, side = (0.14, -0.3, 3.9, -1) if north else (-0.12, 0.32, 1.3, 1)

    def hole(a, t):
        if t < 0.055:
            return False
        if crack_at(a, t, face + split, lean, 0.19, jag):
            return True
        if t > 0.42 and crack_at(a, t, face + 0.95 * side, -0.4 * side, 0.05 * (t - 0.42) * 3, 4.1):
            return True
        # A bite out of the shell high on one side.
        d = math.atan2(math.sin(a - face + 0.55 * side), math.cos(a - face + 0.55 * side))
        return (d / 0.34) ** 2 + ((t - (0.78 if north else 0.86)) / 0.11) ** 2 < 1 + 0.5 * math.sin(a * 23 + t * 61)

    def top(a):
        d = math.atan2(math.sin(a - face + 0.2 * side), math.cos(a - face + 0.2 * side))
        notch = (0.3 if north else 0.2) * math.exp(-((d / (0.4 if north else 0.55)) ** 2))
        return 1 - notch - 0.022 * math.sin(a * 11) - 0.014 * math.sin(a * 29 + 2)

    def broken(a):
        d = math.atan2(math.sin(a - face - split), math.cos(a - face - split))
        e = math.atan2(math.sin(a - face + 0.55 * side), math.cos(a - face + 0.55 * side))
        return abs(d) < 0.55 or abs(e) < 0.45

    turns = lines(64 if not lod else 40, 0, TAU, lambda a: not lod and broken(a))
    lifts = lines(30 if not lod else 14, 0, 1, lambda t: not lod and t > 0.7) + [1.0]
    edges = shell(k, concrete, radius, height, turns, lifts, 7.5, hole, top, LIGHT)
    # The steel of it, bent out of the break.
    if not lod:
        for n, (a, b, gap) in enumerate(edges):
            if n % max(1, len(edges) // 62):
                continue
            at = a.lerp(b, k.rng.uniform(0.15, 0.85))
            out = Vector((at.x, at.y, 0)).normalized()
            long = k.rng.uniform(2.0, 5.5)
            mid = at + gap * long * 0.6 + out * k.rng.uniform(-0.5, 1.4)
            end = mid + gap * long * 0.3 + out * k.rng.uniform(0.0, 1.6) + Vector((0, 0, -long * k.rng.uniform(0.2, 0.7)))
            k.pipe(rust, [at - gap * 0.8, mid, end], [0.28, 0.22, 0.12], 4, PALE, samples=2)
    # Ribs up the shell, broken off where it is broken.
    for r in range(16 if not lod else 0):
        a = face + (r + 0.5) * TAU / 16
        d = math.atan2(math.sin(a - face - split), math.cos(a - face - split))
        if abs(d) < 0.6:
            continue
        for j in range(24):
            t0, t1 = 0.06 + j * 0.035, 0.06 + (j + 1) * 0.035
            if hole(a, (t0 + t1) / 2) or t1 > 0.9 * top(a):
                continue
            p = lambda t: Vector((math.cos(a) * (radius(t) + 0.5), math.sin(a) * (radius(t) + 0.5), t * height))
            k.beam(concrete, p(t0), p(t1), 1.3, 1.0, tint=MID)
    # The liquor inside, seen through the split and lighting it from within.
    core = radius(0.1) - 14
    k.liquor((0, 0, height * 0.075), core + 8, 40)
    for i in range(k.n(22, 10)):
        a = face + k.rng.uniform(-0.7, 0.7)
        r = core * k.rng.uniform(0.25, 0.8)
        z = k.rng.uniform(0.08, 0.3) * height
        k.pipe(rust, [(math.cos(a) * r, math.sin(a) * r, 0), (math.cos(a) * r, math.sin(a) * r, z)], 1.4, 6, DARK)
    # The lit inside of the split: what stands behind the crack glows with the liquor below,
    # one ragged tongue that thins as it climbs.
    steps = k.n(22, 8)
    edges = []
    for i in range(steps + 1):
        t = 0.05 + i * 0.58 / steps
        mid = face + split + lean * t + 0.09 * math.sin(t * 17 + jag) + 0.05 * math.sin(t * 43 + jag * 2)
        r = radius(t) - 15.0
        half = max(0.01, 0.17 * (1 - t * 1.35))
        edges.append([Vector((math.cos(mid + s * half) * r, math.sin(mid + s * half) * r, t * height)) for s in (-1, 1)])
    for low, high in zip(edges, edges[1:]):
        wide = (low[1] - low[0]).length
        centre = (low[0] + low[1] + high[0] + high[1]) / 4
        quad = [low[0], low[1], high[1], high[0]]
        part = k.m.add("sg", glowing, quad, [(0, 1, 2), (0, 2, 3)])
        u0, v0, u1, v1 = ATLAS["acid"]
        at = np.array([((q % 4) in (1, 2), (q % 4) > 1) for q in range(4)], float)
        part.uv = (at * ((u1 - u0) * 0.5, (v1 - v0) * 0.5) + (u0 + 0.1, v0 + 0.05))[part.t]
        n_, _ = face_normals(part.v, part.t)
        out = np.array((centre.x, centre.y, 0.0))
        for f in np.nonzero(n_ @ out < 0)[0]:
            part.t[f] = part.t[f][::-1]
            part.uv[f] = part.uv[f][::-1]
        part.tint = LIGHT
    # The legs it stands on, a ring beam over them, and two galleries.
    legs = k.n(44, 16)
    for i in range(legs):
        a, b = i * TAU / legs, (i + 0.5) * TAU / legs
        foot = radius(0) + 7
        head = radius(0.055) - 2
        for c in (a, a + TAU / legs):
            k.beam(concrete, (math.cos(c) * foot, math.sin(c) * foot, 0), (math.cos(b) * head, math.sin(b) * head, height * 0.058), 2.6, tint=MID)
    k.hoop(concrete, (0, 0, height * 0.058), radius(0.058) + 0.5, 2.2, 56, MID)
    for t in (0.3, 0.62):
        k.catwalk_ring((0, 0, height * t), radius(t) + 0.4, 3.0)
        for i in range(9):
            a = face + (i - 4) * 0.42 + 0.2
            d = math.atan2(math.sin(a - face), math.cos(a - face))
            if abs(d + 0.12 - 0.32 * t) < 0.3:
                continue
            r = radius(t) + 3.2
            k.lamp("red", (math.cos(a) * r, math.sin(a) * r, height * t + 1.8), (1.3, 1.3, 1.3))
    for a, r, tall in ((face + 1.9, 7, 0.34), (face - 1.6, 5.5, 0.46), (face + 2.6, 4, 0.22)):
        x, y = math.cos(a) * (radius(0) + 14), math.sin(a) * (radius(0) + 14)
        k.lathe(rust, (x, y, 0), [(0, r), (height * tall * 0.3, r), (height * tall * 0.33, r * 0.8), (height * tall, r * 0.7)], k.n(16), MID)
        for j in range(1, 6):
            k.hoop(rust, (x, y, height * tall * j / 6), r * 0.82, 0.5, 16, DARK)
        k.pipe(rust, [(x, y, height * tall * 0.9), (x * 0.82, y * 0.82, height * tall * 1.02), (x * 0.66, y * 0.66, height * tall * 0.9)], 1.3, 8, DARK, samples=6)
    return k.build(not lod, 14.0)


def tank_sphere(lod):
    k = Kit("TankSphere", lod)
    r, z = 9.0, 13.0
    rows = k.n(14, 7)
    k.lathe(rust, (0, 0, 0), [(z - math.cos(i * math.pi / rows) * r, max(0.25, math.sin(i * math.pi / rows) * r)) for i in range(rows + 1)], k.n(24, 10), MID)
    for i in range(6):
        a = i * TAU / 6
        c, s = math.cos(a), math.sin(a)
        k.pipe(rust, [(c * 8.6, s * 8.6, -6), (c * 8.6, s * 8.6, z)], 0.55, 8, DARK)
        b = (i + 1) * TAU / 6
        k.beam(rust, (c * 8.6, s * 8.6, 0.5), (math.cos(b) * 8.6, math.sin(b) * 8.6, 8), 0.24, tint=DARK)
    k.hoop(rust, (0, 0, z), r + 0.15, 0.3, 32, DARK)
    k.catwalk_ring((0, 0, z + r * 0.62), r * 0.78, 1.2)
    k.pipe(rust, [(0, 0, z + r), (0, 0, z + r + 2.4), (7, 0, z + r + 1.6), (11.5, 0, z), (11.5, 0, -6)], 0.55, 8, PALE, samples=5)
    k.lamp("amber", (0, -r * 0.82, z + r * 0.62 + 1.4), (0.5, 0.5, 0.5))
    return k.build(True, 3.0)


def tank_tall(lod):
    k = Kit("TankTall", lod)
    n = k.n(22, 10)
    profile = [(-6, 7.4), (8, 7.2), (8.4, 6.95), (18, 7.15), (24, 7.2), (25, 7.0), (28.5, 4.6), (29.8, 1.4), (30, 0.3)]
    k.lathe(rust, (0, 0, 0), profile, n, MID)
    for z in (0.5, 5.5, 11, 16.5, 22, 25):
        k.hoop(rust, (0, 0, z), 7.3, 0.2, 28, DARK)
    k.catwalk_ring((0, 0, 25.2), 7.2, 1.3)
    turns = k.n(26, 8)
    stair = [(math.cos(i / turns * 3.4 - 2.6) * 7.9, math.sin(i / turns * 3.4 - 2.6) * 7.9, i / turns * 25) for i in range(turns + 1)]
    for a, b in zip(stair, stair[1:]):
        k.beam(rust, a, b, 1.1, 0.16, tint=DARK)
    k.railing(stair)
    for x, r in ((8.3, 0.6), (9.6, 0.3)):
        k.pipe(rust, [(x, 1.5, -6), (x, 1.5, 22), (x - 1.6, 1.0, 26), (3, 0.5, 29.5)], r, 8, PALE if r < 0.5 else DARK, samples=5)
    for s in (-1, 1):
        k.box(rust, (s * 3.4, -6.4, 25.9), (0.5, 0.5, 0.4), BLACK, bevel=0.08)
    k.lamp("amber", (-3.4, -6.75, 25.9), (0.36, 0.1, 0.26))
    k.lamp("red", (0, 0, 30.6), (0.6, 0.6, 0.6))
    return k.build(True, 3.0)


def vat(lod):
    """An open vat, 14 m to its brim, the liquor standing just under it."""
    k = Kit("Vat", lod)
    n = k.n(32, 14)
    ring = lambda r, z: [Vector((math.cos(i * TAU / n) * r, math.sin(i * TAU / n) * r, z)) for i in range(n)]
    k.skin(rust, [ring(8.6, -8), ring(10.0, 2), ring(10.0, 14), ring(10.45, 14.1), ring(10.4, 14.55), ring(9.3, 14.5), ring(9.25, 12.4)], MID, caps=False)
    k.liquor((0, 0, 13.6), 9.45, 32)
    for z in (1.5, 6.0, 10.5):
        k.hoop(rust, (0, 0, z), 10.1, 0.28, 36, DARK)
    for i in range(k.n(16, 8)):
        a = i * TAU / k.n(16, 8)
        k.beam(rust, (math.cos(a) * 10.25, math.sin(a) * 10.25, -8), (math.cos(a) * 10.25, math.sin(a) * 10.25, 13.8), 0.45, tint=DARK)
    k.catwalk_ring((0, 0, 10.6), 10.3, 1.4)
    k.pipe(rust, [(9, 4, 14.8), (12.5, 4, 14.6), (13.5, 4, 11), (13.5, 4, -8)], 0.8, 10, MID, samples=6)
    # Work lamps on the gallery, and a boiling pipe across the brim.
    for a in (-2.2, -0.9):
        x, y = math.cos(a) * 11.7, math.sin(a) * 11.7
        k.beam(rust, (x, y, 10.6), (x, y, 16.2), 0.18, tint=MID)
        k.box(rust, (x, y, 16.3), (0.8, 0.8, 0.3), BLACK, bevel=0.06)
        k.lamp("white", (x, y, 16.08), (0.55, 0.55, 0.06))
    k.pipe(rust, [(-12, -2, 8), (-10.8, -2, 15.6), (-4, -2, 16.0), (-2.5, -2, 14.2)], 0.55, 10, PALE, samples=6)
    return k.build(True, 3.0)


def massif(lod):
    """A quarter of the works fallen into one block, stepped up to 80 m: halls, a retort house,
    tanks on its shoulders, mains between them and two stacks together."""
    k = Kit("Massif", lod)
    k.box(concrete, (0, 0, 6), (74, 40, 28), MID, bevel=0.6)
    k.box(concrete, (-12, 2, 30), (38, 30, 22), DARK, bevel=0.5)
    k.box(rust, (20, -3, 27), (26, 26, 16), MID, bevel=0.4)
    k.box(concrete, (-18, 4, 51), (20, 20, 22), MID, bevel=0.4)
    k.prism(rust, [(-28, 62), (-8, 62), (-13, 70), (-23, 70)], -6, 14, DARK)
    for x in (-30, -15, 0, 15, 30):
        k.box(concrete, (x, -20.6, 6), (2.4, 1.4, 28), LIGHT)
        if not lod:
            k.box(rust, (x + 6, -20.3, 13), (6, 0.4, 3.2), BLACK)
    for x, y, z0, r, h in ((20, -3, 35, 8, 18), (33, 8, 20, 6, 24), (-34, -4, 20, 5.5, 30), (5, 6, 41, 4.5, 13)):
        k.lathe(rust, (x, y, z0), [(0, r), (h, r), (h + r * 0.4, r * 0.7), (h + r * 0.6, 0.4)], k.n(18, 8), MID)
        for j in (0.25, 0.6, 0.95):
            k.hoop(rust, (x, y, z0 + h * j), r + 0.15, 0.3, 20, DARK)
    for y, z, r in ((-17, 24, 1.6), (-13, 21.5, 1.0), (12, 43, 1.3)):
        k.pipe(rust, [(-38, y, z), (38, y, z)], r, k.n(10, 5), PALE if r > 1.2 else DARK)
    k.pipe(rust, [(20, -16, 35), (20, -16, 22), (8, -22, 14), (8, -22, -8)], 1.7, k.n(10, 5), MID, samples=4)
    for x, h in ((-4, 84), (4.5, 72)):
        k.lathe(concrete, (x, 12, 20), [(0, 3.4), (h - 20, 2.6)], k.n(14, 8), MID)
        for j in (0.55, 0.93):
            k.hoop(rust, (x, 12, 20 + (h - 20) * j), 3.0, 0.3, 16, DARK)
    k.lamp("red", (-4, 9.2, 83), (1.0, 1.0, 1.0))
    if not lod:
        k.catwalk_ring((20, -3, 35), 9, 1.2)
        k.railing([(-37, -20, 20.2), (37, -20, 20.2)])
        k.railing([(-31, -13, 41.2), (7, -13, 41.2)])
        for i in range(7):
            k.lamp("dim", (-30 + i * 9.3, -20.45, 2 + (i % 3) * 5), (1.6, 0.12, 0.9))
    return k.build(True, 5.0)


def trestle(k, y, half, high):
    for s in (-1, 1):
        k.beam(rust, (s * (half + 1.2), y, -9), (s * half, y, high), 0.55, tint=MID)
    for z in (high * 0.45, high * 0.72, high):
        k.beam(rust, (-half - 0.6, y, z), (half + 0.6, y, z), 0.4, tint=MID)
    k.beam(rust, (-half - 0.8, y, 0), (half, y, high * 0.45), 0.24, tint=DARK)
    k.beam(rust, (half + 0.8, y, 0), (-half, y, high * 0.45), 0.24, tint=DARK)


def pipe_rack(lod):
    """40 m of pipe rack along Y on trestles."""
    k = Kit("PipeRack", lod)
    for y in (-20, -7, 7, 20):
        trestle(k, y, 3.6, 16)
    for x, z, r, t in ((-2.6, 16.9, 0.75, MID), (-0.6, 16.75, 0.55, PALE), (1.0, 16.6, 0.4, DARK), (2.8, 16.9, 0.7, DARK), (-2.0, 12.3, 0.6, DARK), (1.8, 12.1, 0.45, MID)):
        k.pipe(rust, [(x, -22, z), (x, 22, z)], r, k.n(10, 5), t)
        for y in k.rng.uniform(-18, 18, 3):
            k.pipe(rust, [(x, y - 0.16, z), (x, y + 0.16, z)], r + 0.12, k.n(10, 5), DARK)
    # A main that has broken loose and sags into the mire.
    k.pipe(rust, [(3.8, -8, 12), (4.6, 0, 10.5), (5.4, 5, 6), (5.0, 9, -4)], 0.62, 10, MID, samples=6)
    k.box(rust, (-4.9, 0, 11.3), (1.7, 40, 0.16), DARK)
    k.railing([(-5.7, -20, 11.35), (-5.7, 20, 11.35)])
    for y in (-13, 13):
        k.box(rust, (-4.3, y, 14.1), (0.6, 0.6, 0.24), BLACK, bevel=0.05)
        k.lamp("white", (-4.3, y, 13.94), (0.4, 0.4, 0.05))
    return k.build(True, 2.0)


def sheet(k, x, y, z0, z1, wide, tint, lean=0.0):
    """A panel of corrugated sheet facing along X, its lower edge torn."""
    if k.lod:
        k.box(rust, (x, y, (z0 + z1) / 2), (0.2, wide, z1 - z0), tint)
        return
    ribs = 8
    for edge in (0,):
        front, back = [], []
        for i in range(ribs * 2 + 1):
            v = y - wide / 2 + wide * i / (ribs * 2)
            u = x + (0.16 if i % 2 else -0.16)
            front.append((u, v))
        low = [z0 + k.rng.uniform(0, 1.1) * (k.rng.random() < 0.4) for _ in front]
        outline = front + [(u + 0.06, v) for u, v in reversed(front)]
        foot = low + list(reversed(low))
        sections = [
            [Vector((u, v, f)) for (u, v), f in zip(outline, foot)],
            [Vector((u + lean, v, z1)) for u, v in outline],
        ]
        k.skin(rust, sections, tint, caps=False)


def shed(lod):
    """A derelict process hall: corrugated sheet on steel frames, bays torn open, a broken band
    of glazing and half its roof gone."""
    k = Kit("Shed", lod)
    rng = k.rng
    for side, x in ((-1, -11), (1, 11)):
        for i in range(0, 9, 4 if lod else 1):
            y = -20 + i * 5
            k.box(rust, (x, y, 5), (0.45, 0.45, 24), MID)
        for z in (2.0, 9.0, 12.4, 16.0) if not lod else (16.0,):
            k.beam(rust, (x, -20, z), (x, 20, z), 0.3, tint=DARK)
        for i in range(8):
            y = -17.5 + i * 5
            gone = (i * 3 + side) % 7
            out = x + side * 0.3
            if gone != 1:
                sheet(k, out, y, -6 if gone != 4 else 3.5, 9.2, 4.7, MID if i % 3 else PALE, side * 0.7 if gone == 5 else 0.0)
            # The glazing: small dark frames, a few panes still lit, many gone.
            for j in range(4 if not lod else 0):
                k.box(rust, (out, y - 1.8 + j * 1.2, 10.7), (0.14, 0.12, 3.2), DARK)
                if (i * 4 + j + side) % 11 == 0:
                    k.lamp("dim", (out, y - 1.2 + j * 1.2, 10.7), (0.05, 1.0, 2.9))
                elif (i + j) % 3 == 0:
                    k.box(rust, (out - side * 0.1, y - 1.2 + j * 1.2, 11.4), (0.06, 1.0, 1.4), BLACK)
            if gone != 3:
                sheet(k, out, y, 12.4, 16.2, 4.7, DARK if i % 2 else MID)
    for y in (-20, -10, 0, 10, 20):
        k.beam(rust, (-11, y, 16), (0, y, 22), 0.45, tint=MID)
        k.beam(rust, (11, y, 16), (0, y, 22), 0.45, tint=MID)
        k.beam(rust, (-11, y, 16), (11, y, 16), 0.35, tint=DARK)
        for x in (-5.5, 0, 5.5):
            k.beam(rust, (x, y, 16), (x * 0.5, y, 19 if x else 22), 0.2, tint=DARK)
    k.beam(rust, (0, -20, 22), (0, 20, 22), 0.4, tint=MID)
    for side in (-1, 1):
        for i in range(8):
            y = -17.5 + i * 5
            if rng.random() < 0.4:
                k.beam(rust, (side * 7, y, 18.2), (side * 3, y, 20.4), 0.15, tint=DARK)
                continue
            for r in range(5 if not lod else 1):
                off = (r - 2) * 0.95 if not lod else 0
                k.beam(rust, (side * 11.4, y + off, 15.9 + (r % 2) * 0.18), (side * 0.4, y + off, 22.1 + (r % 2) * 0.18), 0.9 if not lod else 4.6, 0.12, tint=MID if r % 2 else DARK)
    for y in (-20, 20):
        for i in range(4):
            sheet_x = -8 + i * 5.2
            k.box(rust, (sheet_x, y, 3 + (i % 2) * 2), (4.8, 0.3, 18 + (i % 2) * 4), MID if i % 2 else DARK)
    for x in (-4, 4):
        k.lathe(rust, (x, -6 + x, -6), [(0, 2.6), (14, 2.6), (15.5, 1.2)], k.n(14), MID)
    return k.build(True, 3.0)


def chimney(lod):
    k = Kit("Chimney", lod)
    n = k.n(16, 8)
    k.prism(concrete, [(-6, -6), (6, -6), (5, 5), (-5, 5)], -5, 5, DARK, bevel=0.2)
    k.lathe(concrete, (0, 0, 0), [(4, 3.8), (30, 3.3), (55, 2.7), (68, 2.5)], n, MID, caps=False)
    k.lathe(concrete, (0, 0, 0), [(68, 2.5), (68, 1.9), (60, 1.9)], n, BLACK, caps=False)
    for z, r in ((22, 3.55), (44, 3.0), (63, 2.65)):
        k.hoop(rust, (0, 0, z), r, 0.3, 20, DARK)
    k.catwalk_ring((0, 0, 50), 2.9, 1.2)
    k.pipe(rust, [(4.4, 0, 0), (4.0, 0, 30), (3.2, 0, 50)], 0.4, 6, DARK)
    k.lamp("red", (0, -2.85, 63), (0.7, 0.7, 0.7))
    return k.build(True, 3.0)


def crane(lod):
    k = Kit("Crane", lod)
    k.prism(concrete, [(-4, -7), (4, -7), (3, 3), (-3, 3)], -4, 4, DARK, bevel=0.15)
    k.lattice(rust, 0, 0, 3, 52, 1.8, 1.5, 3.6, 0.36)
    for y in (-0.9, 0.9):
        k.beam(rust, (-13, y, 52), (36, y, 52), 0.34, tint=MID)
    k.beam(rust, (-13, 0, 54.6), (36, 0, 52.4), 0.34, tint=MID)
    for i in range(k.n(17, 6)):
        x = -12 + i * 48 / k.n(17, 6)
        k.beam(rust, (x, -0.9, 52), (x + 1.4, 0, 54.4), 0.18, tint=DARK)
        k.beam(rust, (x, 0.9, 52), (x + 1.4, 0, 54.4), 0.18, tint=DARK)
    k.box(rust, (-12, 0, 50.6), (4, 2.6, 2.4), DARK, bevel=0.2)
    k.beam(rust, (26, 0, 52), (27.5, 0, 30), 0.12, tint=DARK)
    k.box(rust, (27.6, 0, 28.6), (2.2, 2.2, 2.8), MID, bevel=0.3)
    k.lamp("red", (36.2, 0, 52.4), (0.6, 0.6, 0.6))
    return k.build(True, 1.5)


def walkway(lod):
    """A catwalk tower: a braced mast with three landings and a tank on top."""
    k = Kit("Walkway", lod)
    k.lattice(rust, 0, 0, -9, 30, 4.2, 3.0, 4.5, 0.42)
    for z, h in ((10, 4.6), (20, 4.1), (30, 3.6)):
        k.box(rust, (0, 0, z), (h * 2, h * 2, 0.22), DARK)
        k.railing([(-h, -h, z), (h, -h, z), (h, h, z), (-h, h, z), (-h, -h, z)])
    k.lathe(rust, (0, 0, 30), [(0.2, 2.8), (6.5, 2.8), (8.6, 0.5)], k.n(16), MID)
    k.pipe(rust, [(2.9, 0, 33), (5, 0, 32), (5.2, 0, 0), (5.2, 0, -9)], 0.45, 8, PALE, samples=4)
    for z in (10, 20):
        k.lamp("amber", (-3.0, -4.3, z + 1.5), (0.36, 0.16, 0.36))
    return k.build(True, 1.5)


def broken_pipe(lod):
    """A main on trestles, torn off: its mouth is at (0, 0, 12), pouring toward -X."""
    k = Kit("BrokenPipe", lod)
    for x in (7, 19):
        for y in (-2.2, 2.2):
            k.beam(rust, (x, y * 1.5, -9), (x, y * 0.7, 10.2), 0.5, tint=MID)
        k.beam(rust, (x, -2.6, 9.9), (x, 2.6, 9.9), 0.6, tint=MID)
        k.beam(rust, (x, -2.6, 1), (x, 2.2, 9), 0.26, tint=DARK)
    path = [(26, 0, 12.6), (12, 0, 12.4), (2.6, 0, 12.3), (0, 0, 11.9)]
    n = k.n(18, 8)
    k.pipe(rust, path, 2.0, n, MID, samples=4, caps=False)
    k.pipe(rust, [(2.0, 0, 12.2), (0.06, 0, 11.92)], 1.72, n, BLACK, caps=False)
    for x in (2.4, 9, 16, 23):
        k.pipe(rust, [(x - 0.3, 0, 12.35), (x + 0.3, 0, 12.35)], 2.24, n, DARK)
    # The torn lip and the glow of what runs in it.
    for i in range(9):
        a = i * TAU / 9 + 0.2
        y, z = math.cos(a) * 1.85, 11.9 + math.sin(a) * 1.85
        k.beam(rust, (0.15, y, z), (-k.rng.uniform(0.3, 1.1), y * 1.12, z + math.sin(a) * 0.25), 0.36, 0.14, tint=MID)
    k.box(glowing, (0.55, 0, 10.75), (0.8, 2.0, 0.12))
    k._atlas(k.m.parts[-1], "acid")
    k.pipe(rust, [(21, 0, 13.6), (21, 0, 16), (25, 1, 16.5)], 0.7, 8, PALE, samples=4)
    return k.build(True, 2.0)


# The dead mangroves --------------------------------------------------------------------------


def buttress(k, at, radius, high, flutes):
    """The flared foot of a trunk: fins running down into the tar."""
    n = 18 if not k.lod else 8
    phase = k.rng.uniform(0, TAU)
    sections = []
    for z, s, fin in ((-4, 3.4, 0.55), (0.3, 2.4, 0.5), (high * 0.25, 1.5, 0.34), (high * 0.6, 1.12, 0.16), (high, 0.9, 0.05)):
        sections.append([
            Vector(at) + Vector((math.cos(i * TAU / n), math.sin(i * TAU / n), 0)) * radius * s * (1 + fin * math.cos(i * TAU / n * flutes + phase)) + Vector((0, 0, z))
            for i in range(n)
        ])
    k.skin(bark, sections, MID)


def hang(k, at, long):
    """A beard of moss or slack cable from a limb, ragged against the sky."""
    for i in range(2 if not k.lod else 1):
        p = Vector(at) + Vector((k.rng.uniform(-0.4, 0.4), k.rng.uniform(-0.4, 0.4), 0))
        q = p + Vector((k.rng.uniform(-0.6, 0.6), k.rng.uniform(-0.6, 0.6), -long * k.rng.uniform(0.6, 1.2)))
        k.pipe(bark, [p, p.lerp(q, 0.4) + Vector((0.25, 0.1, 0)), q], [0.2, 0.28, 0.02], 3, DARK, samples=2, caps=False)


def roots(k, height, spread, count, lean=(0.0, 0.0), trunk=True):
    """Stilt roots arching out of a flared foot, and a dead crown over it, every limb drawn
    out to a point."""
    rng = k.rng
    knot = Vector((lean[0] * height * 0.3, lean[1] * height * 0.3, height * 0.3))
    thick = spread * 0.13
    n = 6 if not k.lod else 4
    many = count if not k.lod else count // 2 + 1
    for i in range(many):
        a = i * TAU / many + rng.uniform(-0.45, 0.45)
        out = spread * rng.uniform(0.55, 1.15)
        c, s = math.cos(a), math.sin(a)
        high = knot.z * rng.uniform(0.3, 0.95)
        twist = rng.uniform(-0.3, 0.3) * out
        path = [
            Vector((knot.x * 0.6, knot.y * 0.6, high)),
            Vector((c * out * 0.34 - s * twist, s * out * 0.34 + c * twist, high * rng.uniform(0.75, 1.1))),
            Vector((c * out * 0.7 + s * twist * 0.5, s * out * 0.7 - c * twist * 0.5, high * rng.uniform(0.2, 0.5))),
            Vector((c * out, s * out, -0.3)),
            Vector((c * out * 1.07, s * out * 1.07, -4)),
        ]
        k.pipe(bark, path, [thick, thick * 0.6, thick * 0.4, thick * 0.3, thick * 0.1], n, MID if i % 3 else LIGHT, samples=3)
        if i % 2 == 0 and not k.lod:
            start = path[1]
            tip = start + Vector((c * out * 0.3 - s * out * 0.25, s * out * 0.3 + c * out * 0.25, rng.uniform(1, 4)))
            k.pipe(bark, [start, (start + tip) / 2 + Vector((0, 0, 2.2)), tip], [thick * 0.3, thick * 0.17, 0.03], 4, DARK, samples=3)
    if not trunk:
        return
    buttress(k, (0, 0, 0), thick * 1.15, knot.z, 5)
    top = Vector((lean[0] * height, lean[1] * height, height))
    mid = knot.lerp(top, 0.5) + Vector((rng.uniform(-3, 3), rng.uniform(-3, 3), 0))
    crook = knot.lerp(mid, 0.5) + Vector((rng.uniform(-2, 2), rng.uniform(-2, 2), 0))
    k.pipe(bark, [knot - Vector((0, 0, 2)), crook, mid, top], [thick * 1.1, thick * 0.8, thick * 0.55, thick * 0.12], n + 2, MID, samples=4)
    # A splinter left standing beside the break.
    k.pipe(bark, [mid, mid + Vector((1.6, -0.8, height * 0.2))], [thick * 0.35, 0.02], 4, LIGHT)
    for i in range(8 if not k.lod else 3):
        base = knot.lerp(top, rng.uniform(0.2, 0.95))
        a = rng.uniform(0, TAU)
        long = height * rng.uniform(0.18, 0.36)
        elbow = base + Vector((math.cos(a) * long * 0.55, math.sin(a) * long * 0.55, long * rng.uniform(0.05, 0.45)))
        tip = elbow + Vector((math.cos(a + 0.8) * long * 0.5, math.sin(a + 0.8) * long * 0.5, long * rng.uniform(-0.15, 0.6)))
        k.pipe(bark, [base, elbow, tip], [thick * 0.42, thick * 0.22, 0.04], 4, DARK, samples=3)
        if not k.lod:
            k.pipe(bark, [elbow, elbow + Vector((math.cos(a - 1) * long * 0.32, math.sin(a - 1) * long * 0.32, long * 0.34))], [thick * 0.16, 0.02], 3, DARK)
            if i % 2 == 0:
                hang(k, base.lerp(elbow, 0.7), height * 0.13)


def root_a(lod):
    k = Kit("RootA", lod)
    roots(k, 27, 11, 11, (0.18, 0.05))
    return k.build(True, 2.5)


def root_b(lod):
    """Broad and low: a tangle with two broken stems."""
    k = Kit("RootB", lod)
    roots(k, 15, 14, 14, (-0.3, 0.1))
    k.pipe(bark, [(5, 3, -3), (6.5, 3.5, 6), (9.5, 4, 10.5)], [1.4, 0.7, 0.04], 6, DARK, samples=4)
    hang(k, (7, 3.6, 7), 4)
    return k.build(True, 2.5)


def root_c(lod):
    """A tall drowned tree on a few stilts."""
    k = Kit("RootC", lod)
    roots(k, 44, 8, 8, (-0.1, -0.16))
    return k.build(True, 2.5)


def hummock(lod):
    """A bank of tar and felled roots lying low on the mire."""
    k = Kit("Hummock", lod)
    rng = k.rng
    for _ in range(5 if not lod else 4):
        lump(k, bark, (rng.uniform(-9, 9), rng.uniform(-6, 6), 0.1), (rng.uniform(7, 13), rng.uniform(6, 10), rng.uniform(1.6, 3.4)), DARK)
    for i in range(9):
        a = rng.uniform(0, TAU)
        x, y = rng.uniform(-9, 9), rng.uniform(-7, 7)
        dx, dy = math.cos(a) * rng.uniform(4, 9), math.sin(a) * rng.uniform(4, 9)
        k.pipe(bark, [(x - dx / 2, y - dy / 2, -1), (x, y, rng.uniform(1.2, 3.8)), (x + dx / 2, y + dy / 2, -1)], [0.6, 0.35, 0.08], 5, MID, samples=4)
    for _ in range(4):
        x, y = rng.uniform(-8, 8), rng.uniform(-6, 6)
        k.pipe(bark, [(x, y, -1), (x + rng.uniform(-1, 1), y + rng.uniform(-1, 1), rng.uniform(3, 8))], [0.8, 0.04], 5, LIGHT)
    return k.build(True, 2.0)


# The horizon ---------------------------------------------------------------------------------


def skyline(lod):
    """240 m of the far works along X: halls, stacks, tanks and a gantry, for the horizon."""
    k = Kit("Skyline", lod)
    rng = k.rng
    x = -120.0
    i = 0
    while x < 120:
        wide = rng.uniform(16, 34)
        kind = i % 4
        cx, y = x + wide / 2, rng.uniform(-10, 10)
        if kind == 0:
            high = rng.uniform(18, 34)
            k.box(concrete, (cx, y, high / 2 - 4), (wide, 18, high + 8), DARK)
            k.prism(concrete, [(cx - wide / 2, high), (cx + wide / 2, high), (cx - wide / 4, high + 7)], y - 9, y + 9, DARK)
            k.lathe(concrete, (cx + wide / 4, y, high), [(0, 2.4), (rng.uniform(24, 40), 1.8)], 8, DARK)
        elif kind == 1:
            for j in (-1, 1):
                r = wide / 4.6
                high = rng.uniform(20, 46)
                k.lathe(rust, (cx + j * wide / 4, y, -8), [(0, r), (high, r), (high + r * 0.6, r * 0.35)], 10, DARK)
            k.beam(rust, (x, y, 24), (x + wide, y, 24), 1.4, tint=DARK)
        elif kind == 2:
            high = rng.uniform(55, 95)
            k.lathe(concrete, (cx, y, -8), [(0, wide / 2.4), (high * 0.7, wide / 4), (high, wide / 3.4)], 12, DARK)
        else:
            high = rng.uniform(30, 48)
            k.lattice(rust, cx, y, -8, high, wide / 4, wide / 7, 10, 1.2, DARK)
            k.beam(rust, (x - 8, y, high), (x + wide + 8, y, high - 3), 2.0, tint=DARK)
            k.lamp("red", (cx, y - 2, high + 2), (1.4, 1.4, 1.4))
        x += wide + rng.uniform(-2, 8)
        i += 1
    return k.build(False)


def carrier(name):
    def make(lod):
        """A scrap of nothing for the loader to hang maps of its own on. Never placed."""
        k = Kit(name, lod)
        k.box(rust, (0, 0, 0), (0.1, 0.1, 0.1))
        return k.build(False)

    return make


# Name, builder, has a far level.
MODULES = [
    ("Barrier", barrier, True),
    ("BarrierLeft", lambda lod: barrier(lod, -1), True),
    ("Kerb", kerb, False),
    ("RailOpen", rail_open, False),
    ("StartGate", gate, False),
    ("PierHead", pier_head, False),
    ("PierShaft", pier_shaft, False),
    ("PipeBridge", pipe_bridge, False),
    ("RollRing", roll_ring, False),
    ("RollLeg", roll_leg, False),
    ("GapAbutment", abutment("GapAbutment", True), False),
    ("JumpAbutment", abutment("JumpAbutment", False), False),
    ("JumpLip", jump_lip, False),
    ("RouteArch", route_arch, False),
    ("ArrowPost", arrow_post, False),
    ("ForkProw", fork_prow, False),
    ("LampMast", lamp_mast, False),
    ("SlickBoard", slick_board, False),
    ("ForkArrow", fork_arrow, False),
    ("UnderRib", under_rib, False),
    ("Boulder", boulder, False),
    ("Drums", drums, False),
    ("WorkDrone", work_drone, False),
    ("Reactor", reactor, True),
    ("ReactorNorth", lambda lod: reactor(lod, True), True),
    ("TankSphere", tank_sphere, True),
    ("TankTall", tank_tall, True),
    ("Vat", vat, True),
    ("PipeRack", pipe_rack, True),
    ("Shed", shed, True),
    ("Massif", massif, True),
    ("Chimney", chimney, True),
    ("Crane", crane, True),
    ("Walkway", walkway, True),
    ("BrokenPipe", broken_pipe, True),
    ("RootA", root_a, True),
    ("RootB", root_b, True),
    ("RootC", root_c, True),
    ("Hummock", hummock, True),
    ("Skyline", skyline, False),
    ("tx_mire", carrier("tx_mire"), False),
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
