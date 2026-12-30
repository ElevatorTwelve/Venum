"""Halo Station's kit: the arcs, spokes and hub of the ring, the ships and mirrors off it, the
station masses and gantries along the course, its three pressurised halls and the track furniture.

Six shared materials for every module, so that they batch. Lofted work has UVs that run on round
it and along it; flat blocks are box projected. All in metres over tiling maps.
Built +Y forward, +Z up. See src/view/worlds/ring/kit.ts for the contract.
"""

import math

import numpy as np
from common import Model, clear_scene, export, face_normals, join, material, vertex_occlusion
from mathutils import Vector

from .textures import ATLAS

hull = material("rg_hull", "9a9da2", 0.3, 0.45)
rib = material("rg_rib", "6a6e74", 0.45, 0.55)
foil = material("rg_foil", "a08048", 0.85, 0.35)
cells = material("rg_cells", "202c50", 0.5, 0.2)
glowing = material("rg_glow", "101012", 0.2, 0.4)
leaf = material("rg_leaf", "2a3a1c", 0.0, 0.7)

TILE = {"rg_hull": 18, "rg_rib": 6, "rg_foil": 5, "rg_cells": 12, "rg_leaf": 2}
# Metres of one repeat of a window band.
WINDOWS = 48
LIGHT, MID, DARK, BLACK = (1.0, 1.0, 1.0), (0.66, 0.66, 0.68), (0.36, 0.37, 0.4), (0.1, 0.1, 0.11)
PALE = (0.86, 0.86, 0.87)
GILT = (1.0, 0.76, 0.42)
RADIUS = 2600.0


class Kit:
    """One module. Wraps a common.Model and records tints and UVs."""

    def __init__(self, name, lod=0):
        self.m = Model(lod)
        self.m.name = self.name = name
        self.lod = lod
        self.rng = np.random.default_rng(sum(map(ord, name)) * 7 + 3)

    def u(self, a, b):
        return float(self.rng.uniform(a, b))

    def _done(self, part, tint):
        part.tint = tint
        return part

    def box(self, mat, centre, size, tint=LIGHT, bevel=0.0, **turn):
        return self._done(self.m.box("b", mat, centre, size, bevel=0.0 if self.lod else bevel, **turn), tint)

    def loft(self, mat, sections, tint=LIGHT, closed=False, caps=True):
        """Skin rings of equal length into one welded solid with continuous UVs."""
        n, rows = len(sections[0]), len(sections)
        verts = np.array([v for ring in sections for v in ring], dtype=np.float64)
        faces = [tuple(range(n)), tuple(reversed(range(n * (rows - 1), n * rows)))] if caps and not closed else []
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

    def turned(self, mat, origin, axis, profile, sides, tint=LIGHT, caps=True):
        """A lathe: `profile` is (distance along `axis`, radius) pairs."""
        a = Vector(axis).normalized()
        u = a.orthogonal().normalized()
        v = a.cross(u)
        o = Vector(origin)
        sides = max(6, sides // 2) if self.lod else sides
        rings = [
            [o + a * d + (u * math.cos(k * math.tau / sides) + v * math.sin(k * math.tau / sides)) * r for k in range(sides)]
            for d, r in profile
        ]
        return self.loft(mat, rings, tint, caps=caps)

    def beam(self, mat, a, b, w, h=None, tint=LIGHT):
        a, b = Vector(a), Vector(b)
        d = (b - a).normalized()
        u = d.cross(Vector((0, 0, 1))).normalized() if abs(d.z) < 0.99 else d.orthogonal().normalized()
        v = d.cross(u)
        h = h or w
        ring = [(-w / 2, -h / 2), (w / 2, -h / 2), (w / 2, h / 2), (-w / 2, h / 2)]
        return self.loft(mat, [[p + u * x + v * y for x, y in ring] for p in (a, b)], tint)

    def pipe(self, mat, a, b, r, sides=8, tint=LIGHT):
        d = Vector(b) - Vector(a)
        return self.turned(mat, a, d, [(0, r), (d.length, r)], sides, tint)

    def truss(self, a, b, half, chord, step, tint=DARK):
        """A square lattice from a to b: four chords and a zigzag on each face."""
        a, b = Vector(a), Vector(b)
        d = (b - a).normalized()
        u = d.orthogonal().normalized()
        v = d.cross(u)
        corner = [u + v, v - u, -u - v, u - v]
        for c in corner:
            self.beam(rib, a + c * half, b + c * half, chord, tint=tint)
        if self.lod:
            return
        length = (b - a).length
        count = max(1, round(length / step))
        for i in range(count):
            p, q = a + d * (length * i / count), a + d * (length * (i + 1) / count)
            for k in range(4):
                c, e = corner[k], corner[(k + 1) % 4]
                self.beam(rib, p + (c if i % 2 else e) * half, q + (e if i % 2 else c) * half, chord * 0.55, tint=tint)

    def prism(self, mat, profile, y0, y1, tint=LIGHT):
        """An (x, z) outline extruded along y."""
        return self.loft(mat, [[Vector((x, y, z)) for x, z in profile] for y in (y0, y1)], tint)

    # Light ----------------------------------------------------------------------------------

    def lamp(self, region, centre, size, **turn):
        """A glowing block of one colour."""
        part = self.m.box("g", glowing, centre, size, **turn)
        u0, v0, u1, v1 = ATLAS[region]
        part.uv = np.tile(np.array(((u0 + u1) / 2, (v0 + v1) / 2)), (len(part.t), 3, 1))
        return self._done(part, LIGHT)

    def windows(self, centre, size, region="rows"):
        """A gallery of windows: a solid whose every face but its ends shows the band of panes."""
        part = self.m.box("w", glowing, centre, size)
        u0, v0, u1, v1 = ATLAS[region]
        normals, _ = face_normals(part.v, part.t)
        c, s = np.array(centre), np.array(size)
        long = int(np.argmax(s))
        uv = np.zeros((len(part.t), 3, 2))
        shift = self.u(0, 1)
        for f, tri in enumerate(part.t):
            p = part.v[tri]
            face = int(np.argmax(np.abs(normals[f])))
            across = [a for a in range(3) if a not in (face, long)]
            if face == long or not across:
                uv[f] = (u0 + 0.001, v0 + 0.001)
                continue
            a = across[0]
            uv[f, :, 0] = p[:, long] / WINDOWS + shift
            uv[f, :, 1] = v0 + np.clip((p[:, a] - c[a]) / s[a] + 0.5, 0.01, 0.99) * (v1 - v0)
        part.uv = uv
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
        # add() may turn a lone quad around; put its face back to the front.
        n, _ = face_normals(part.v, part.t)
        front = np.array(r.cross(u))
        for f in np.nonzero(n @ front < 0)[0]:
            part.t[f] = part.t[f][::-1]
            part.uv[f] = part.uv[f][::-1]
        return self._done(part, LIGHT)

    def fixture(self, at, down=(0, 0, -1), size=1.0, region="amber"):
        """A hooded work lamp: a dark cowl with its lens on the side it lights."""
        a, d = Vector(at), Vector(down).normalized()
        self.turned(rib, a - d * 0.5 * size, d, [(0, 0.18 * size), (0.2 * size, 0.5 * size), (0.55 * size, 0.62 * size)], 8, BLACK)
        self.turned(glowing, a + d * 0.06 * size, d, [(0, 0.44 * size), (0.14 * size, 0.36 * size)], 8)
        part = self.m.parts[-1]
        u0, v0, u1, v1 = ATLAS[region]
        part.uv = np.tile(np.array(((u0 + u1) / 2, (v0 + v1) / 2)), (len(part.t), 3, 1))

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

    def build(self, occlude=True, reach=3.0, bend=False):
        if self.name.startswith("Block"):
            for part in self.m.parts:
                if part.mat == foil:
                    part.mat, part.tint = hull, tuple(c * g for c, g in zip(part.tint, GILT))
        self.project()
        if bend:
            for part in self.m.parts:
                angle = part.v[:, 0] / RADIUS
                r = RADIUS - part.v[:, 2]
                part.v[:, 0] = np.sin(angle) * r
                part.v[:, 2] = RADIUS - np.cos(angle) * r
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


# The ring ------------------------------------------------------------------------------------
# An arc is built straight, x along the ring, z toward the hub and y along its axis (-y is the
# face that is uppermost over the course), then bent to the ring's radius.

ARC = RADIUS * math.tau / 48
SECTION = [(-66, -126), (66, -126), (98, -86), (98, 86), (66, 126), (-66, 126), (-98, 86), (-98, -86)]


def band(k, mat, x0, x1, grow, tint, steps=1):
    rings = [
        [Vector((x0 + (x1 - x0) * i / steps, y * grow, z * grow)) for y, z in SECTION]
        for i in range(steps + 1)
    ]
    return k.loft(mat, rings, tint)


def arc(name, seed):
    def make(lod):
        k = Kit(name)
        k.rng = np.random.default_rng(seed)
        half = ARC / 2
        band(k, hull, -half - 1, half + 1, 1.0, PALE, 5)
        # The bulkhead collar at one end, and lighter seams between.
        band(k, rib, -half, -half + 26, 1.1, MID)
        band(k, foil if seed % 2 else rib, -half + 26, -half + 34, 1.06, MID)
        for x in np.arange(-half + 76, half - 10, 44):
            band(k, rib, x, x + 4, 1.025, DARK)
        k.lamp("amber", (-half + 13, 0, 141), (12, 76, 6))
        # Habitat galleries standing off the inner face and both axial faces.
        for y in (-40, 2, 42):
            x = -half + 44 + k.u(0, 30)
            while x < half - 40:
                length = min(half - 12 - x, k.u(50, 150))
                k.windows((x + length / 2, y, 134), (length, 9, 15), "rows" if y == 2 else "sparse")
                x += length + k.u(14, 60)
        for face in (-1, 1):
            for z in (-48, 8, 56):
                x = -half + 44 + k.u(0, 40)
                while x < half - 40:
                    length = min(half - 12 - x, k.u(44, 130))
                    k.windows((x + length / 2, face * 104, z * 1.2), (length, 13, 11), "rows" if z == 8 else "sparse")
                    x += length + k.u(20, 80)
        # Plant and tanks on the faces, no two arcs alike.
        for i in range(12):
            x = k.u(-half + 50, half - 30)
            face = (-1, 1, 0)[i % 3]
            w, d, t = k.u(20, 70), k.u(16, 48), k.u(8, 22)
            mat = (hull, rib, hull, foil)[int(k.u(0, 4))]
            tint = (LIGHT, MID, DARK)[int(k.u(0, 3))]
            if face:
                k.box(mat, (x, face * (98 + t / 2), k.u(-70, 70)), (w, t, d), tint)
            else:
                k.box(mat, (x, k.u(-48, 48), 126 + t / 2), (w, d, t), tint)
        for i in range(3):
            x, z = k.u(-half + 60, half - 90), k.u(-90, -20)
            k.turned(foil if i == 0 else hull, (x, -114, z), (1, 0, 0), [(0, 5), (8, 13), (60, 13), (68, 5)], 10, MID)
        # Masts with their beacons.
        for i in range(3):
            x, y = k.u(-half + 40, half - 30), k.u(-60, 60)
            face = -1 if i < 2 else 1
            tall = k.u(40, 110)
            k.truss((x, face * 96, y * 0.8), (x, face * (96 + tall), y * 0.8), 3.0, 2.2, 14)
            k.lamp("red" if i else "amber", (x, face * (98 + tall), y * 0.8), (8, 8, 8))
        return k.build(True, 30, bend=True)

    return make


def hub(lod):
    k = Kit("Hub")
    profile = [(-330, 36), (-300, 110), (-214, 130), (-200, 236), (-148, 262), (-124, 196), (-46, 188), (-34, 318), (34, 318), (46, 188), (124, 196), (148, 262), (200, 236), (214, 130), (300, 110), (330, 36)]
    k.turned(hull, (0, 0, 0), (0, 1, 0), profile, 40, PALE)
    for y in (-290, -250, -100, -70, 70, 100, 250, 290):
        k.turned(rib, (0, y, 0), (0, 1, 0), [(-5, 196 if abs(y) < 200 else 136), (5, 196 if abs(y) < 200 else 136)], 40, DARK)
    for y, r, t in ((-174, 250, 16), (174, 250, 16), (0, 322, 22), (-85, 196, 12), (85, 196, 12), (262, 118, 10), (-262, 118, 10)):
        k.turned(glowing, (0, y, 0), (0, 1, 0), [(-t / 2, r), (-t / 2 + 1, r + 9), (t / 2 - 1, r + 9), (t / 2, r)], 40)
        part = k.m.parts[-1]
        u0, v0, u1, v1 = ATLAS["rows"]
        normals, _ = face_normals(part.v, part.t)
        for f, tri in enumerate(part.t):
            p = part.v[tri]
            angle = np.arctan2(p[:, 2], p[:, 0])
            if angle.max() - angle.min() > math.pi:
                angle[angle < 0] += math.tau
            part.uv[f, :, 0] = angle * r / WINDOWS
            part.uv[f, :, 1] = v0 + np.clip((p[:, 1] - y) / t + 0.5, 0.02, 0.98) * (v1 - v0)
    for s in (-1, 1):
        k.turned(rib, (0, s * 330, 0), (0, s, 0), [(0, 36), (40, 20), (190, 12), (320, 5)], 12, MID)
        for d, r in ((90, 70), (170, 44)):
            k.turned(foil, (0, s * (330 + d), 0), (0, s, 0), [(0, r), (7, r)], 20, MID)
        k.lamp("red", (0, s * 652, 0), (12, 12, 12))
        for i in range(8):
            a = i * math.tau / 8 + s
            x, z = math.cos(a), math.sin(a)
            k.truss((x * 240, s * 170, z * 240), (x * 420, s * 170, z * 420), 8, 4, 40)
            k.box(hull, (x * 440, s * 170, z * 440), (56, 40, 56), MID)
            k.lamp("amber", (x * 440, s * 193, z * 440), (20, 5, 5))
    return k.build(True, 40)


def spoke(lod):
    """240 m of a spoke, along z from 0."""
    k = Kit("Spoke")
    k.turned(hull, (0, 0, -1), (0, 0, 1), [(0, 24), (242, 24)], 12, PALE)
    k.turned(rib, (0, 0, 0), (0, 0, 1), [(0, 40), (16, 40)], 12, MID)
    for x, y in ((-44, -44), (44, -44), (44, 44), (-44, 44)):
        k.beam(rib, (x, y, 0), (x, y, 240), 6, tint=DARK)
        if y < 0:
            k.beam(rib, (x, y, 8), (-x, y, 120), 3.5, tint=DARK)
        if x > 0:
            k.beam(rib, (x, y, 128), (x, -y, 236), 3.5, tint=DARK)
    for z in (8, 122):
        for s in (-1, 1):
            k.beam(rib, (-44, s * 44, z), (44, s * 44, z), 5, tint=MID)
            k.beam(rib, (s * 44, -44, z), (s * 44, 44, z), 5, tint=MID)
    for s in (-1, 1):
        k.windows((0, s * 30, 92), (10, 14, 120))
        k.windows((s * 30, 0, 180), (14, 10, 74), "sparse")
    for x, y in ((-44, -44), (44, -44), (44, 44), (-44, 44)):
        k.lamp("amber", (x, y, 8), (12, 12, 7))
    return k.build(True, 20)


# Ships and arrays off the ring ----------------------------------------------------------------


def cap_ship(lod):
    """A carrier 760 m long, its bow toward +y, lit from within, moored off the course."""
    k = Kit("CapShip")

    def section(y, w, lo, hi):
        return [Vector(p) for p in ((-w * 0.5, y, lo), (w * 0.5, y, lo), (w, y, lo * 0.3), (w, y, hi * 0.4), (w * 0.62, y, hi), (-w * 0.62, y, hi), (-w, y, hi * 0.4), (-w, y, lo * 0.3))]

    stations = [(-380, 48, -40, 34), (-340, 66, -52, 46), (-120, 70, -56, 46), (-100, 52, -40, 34), (80, 56, -42, 36), (100, 46, -34, 30), (250, 36, -26, 22), (380, 8, -8, 6)]
    k.loft(hull, [section(*s) for s in stations], PALE)
    for y in (-300, -240, -180, -60, -10, 40, 150, 200):
        w = 74 if y < -100 else 60 if y < 90 else 44
        k.box(rib, (0, y, -2), (w * 2, 5, 22 if y < 90 else 16), DARK)
    k.box(rib, (0, -10, 42), (56, 170, 18), MID, bevel=2)
    k.box(hull, (0, -230, 60), (84, 180, 32), LIGHT, bevel=4)
    k.box(hull, (14, -270, 100), (30, 56, 50), MID, bevel=3)
    k.box(hull, (14, -262, 134), (58, 44, 18), PALE, bevel=4)
    k.windows((14, -239.5, 136), (56, 3, 6))
    k.truss((14, -285, 143), (14, -285, 220), 3, 2, 12)
    k.lamp("red", (14, -285, 224), (6, 6, 6))
    for s in (-1, 1):
        for z, y0, y1, x in ((8, -335, -125, 71), (-14, -325, -135, 71), (30, -320, -140, 71), (4, -95, 75, 56), (20, -80, 60, 55), (2, 105, 240, 40)):
            k.windows((s * x, (y0 + y1) / 2, z), (7, y1 - y0, 6), "rows" if z < 20 else "sparse")
        k.windows((s * 44, -230, 62), (5, 160, 16))
        k.box(foil, (s * 62, -240, -34), (26, 170, 24), MID, bevel=3)
        for y in (-200, -40, 130):
            k.truss((s * 56, y, 10), (s * 118, y, 10), 5, 3, 14)
            k.box(rib, (s * 122, y, 10), (10, 30, 14), MID)
            k.lamp("amber", (s * 122, y + 17, 10), (6, 3, 3))
    for x, z in ((-34, 0), (34, 0), (0, -30), (0, 22)):
        k.turned(rib, (x, -376, z), (0, -1, 0), [(0, 15), (30, 22), (48, 24)], 14, DARK)
        k.turned(glowing, (x, -404, z), (0, -1, 0), [(0, 14), (3, 10)], 14)
        part = k.m.parts[-1]
        u0, v0, u1, v1 = ATLAS["ember"]
        part.uv = np.tile(np.array(((u0 + u1) / 2, (v0 + v1) / 2)), (len(part.t), 3, 1))
    for y in range(-340, 340, 70):
        w = 70 if y < -100 else 52 if y < 90 else 30
        k.lamp("warm", (w * 0.63, y, 46 if y < 90 else 24), (3, 8, 3))
        k.lamp("warm", (-w * 0.63, y + 30, 46 if y < 90 else 24), (3, 8, 3))
    return k.build(True, 30)


def mirror_array(lod):
    """A solar mirror array in the x-z plane, about its own centre, on a mast toward -z."""
    k = Kit("MirrorArray")
    for i in range(-2, 3):
        x = i * 96
        for z in (-66, 66):
            k.box(cells, (x, 0, z), (88, 2.5, 118), LIGHT)
            k.box(rib, (x, 2.5, z), (90, 2.5, 3), MID)
            for dx in (-44, 44):
                k.box(rib, (x + dx, 1.5, z), (2.5, 3.5, 120), MID)
    k.truss((-250, 8, 0), (250, 8, 0), 6, 3, 24)
    k.truss((0, 10, -20), (0, 10, -230), 10, 4, 24)
    k.box(hull, (0, 14, 0), (44, 30, 36), MID, bevel=3)
    k.box(foil, (0, 14, -240), (50, 50, 40), MID, bevel=4)
    k.windows((0, 40, -240), (44, 4, 8))
    for x in (-252, 252):
        k.lamp("red", (x, 8, 0), (8, 8, 8))
    return k.build(True, 20)


# Station masses along the course --------------------------------------------------------------
# Pivot at road height; they reach far below it. -x is the face turned to the road.


def chamfered(cx, cy, w, d, c, z):
    a, b = w / 2, d / 2
    return [Vector((cx + x, cy + y, z)) for x, y in ((-a + c, -b), (a - c, -b), (a, -b + c), (a, b - c), (a - c, b), (-a + c, b), (-a, b - c), (-a, -b + c))]


def mass(k, mat, cx, cy, w, d, z0, z1, tint=PALE, c=3.0):
    k.loft(mat, [chamfered(cx, cy, w, d, c, z) for z in (z0, z1)], tint)


def floors(k, cx, cy, w, d, z0, z1, every=6.0, region="rows"):
    """Floor lines, and rows of windows on the faces in clusters."""
    z = z0
    while z < z1:
        if not k.lod:
            mass(k, rib, cx, cy, w + 0.9, d + 0.9, z, z + 0.45, DARK, 3.2)
        if k.u(0, 1) < 0.8:
            length = k.u(0.35, 0.8) * d
            k.windows((cx - w / 2 - 0.25, cy + k.u(-0.5, 0.5) * (d - length - 6), z + every * 0.55), (0.7, length, 1.7), region if k.u(0, 1) < 0.6 else "sparse")
        if k.u(0, 1) < 0.35:
            length = k.u(0.3, 0.7) * w
            face = -1 if k.u(0, 1) < 0.5 else 1
            k.windows((cx + k.u(-0.5, 0.5) * (w - length - 6), cy + face * (d / 2 + 0.25), z + every * 0.55), (length, 0.7, 1.7), "sparse")
        z += every


def roof_gear(k, cx, cy, w, d, z):
    for _ in range(3 if k.lod else 7):
        sx, sy, sz = k.u(3, w * 0.35), k.u(3, d * 0.25), k.u(1.2, 4.5)
        k.box(rib if k.u(0, 1) < 0.5 else hull, (cx + k.u(-0.5, 0.5) * (w - sx), cy + k.u(-0.5, 0.5) * (d - sy), z + sz / 2), (sx, sy, sz), MID, bevel=0.25)
    x, y = cx + k.u(-0.3, 0.3) * w, cy + k.u(-0.3, 0.3) * d
    tall = k.u(10, 22)
    k.truss((x, y, z), (x, y, z + tall), 0.7, 0.3, 3)
    k.lamp("red", (x, y, z + tall + 0.6), (0.9, 0.9, 0.9))
    if not k.lod:
        x, y = cx - w * 0.3, cy + k.u(-0.3, 0.3) * d
        k.pipe(rib, (x, y, z), (x, y, z + 4), 0.35)
        k.turned(hull, (x, y, z + 4.4), (-0.7, k.u(-0.4, 0.4), 0.6), [(0, 0.4), (0.9, 2.4), (1.5, 3.4)], 12, PALE)


def pilasters(k, cx, cy, w, d, z0, z1, count=4):
    for i in range(count):
        y = cy - d / 2 + d * (i + 0.5) / count
        k.box(rib, (cx - w / 2 - 0.7, y, (z0 + z1) / 2), (1.8, 1.6, z1 - z0), MID, bevel=0.3)
        if not k.lod and i % 2 == 0:
            z = z0 + (z1 - z0) * 0.7
            k.box(rib, (cx - w / 2 - 1.8, y, z + 0.9), (1.2, 2.2, 0.35), DARK)
            k.fixture((cx - w / 2 - 1.9, y, z + 0.35), (-0.35, 0, -1), 1.6)


def bays(k, cx, cy, w, d, z0, z1):
    """Proud ducts, hatches and buttresses on the faces the road does not see head on."""
    if k.lod:
        return
    for face, run, deep in (((0, -1), w, d), ((0, 1), w, d), ((1, 0), d, w)):
        nx, ny = face
        for i in range(max(2, int(run // 9))):
            along = -run / 2 + run * (i + 0.5) / max(2, int(run // 9))
            x = cx + (nx * (deep / 2 + 0.5) if nx else along)
            y = cy + (ny * (deep / 2 + 0.5) if ny else along)
            z = k.u(z0 + 4, z1 - 10)
            tall = k.u(5, min(22, z1 - z - 2))
            size = (1.4, k.u(2.4, 5.5), tall) if nx else (k.u(2.4, 5.5), 1.4, tall)
            k.box((rib, hull, rib, foil)[int(k.u(0, 3.4))], (x, y, z + tall / 2), size, (MID, DARK, PALE)[int(k.u(0, 3))], bevel=0.3)


def keel_under(k, cx, cy, w, d, z0, z1):
    """The closed foot of a mass, drawn in to where the booms take it."""
    k.loft(rib, [chamfered(cx, cy, w * s, d * s, min(w, d) * s * 0.2, z) for s, z in ((1.0, z0), (0.45, z1))], DARK)


def decks(k, cx, cy, w, d, z0, z1, pitch, windows=True):
    """Floors standing proud of a core, deep recesses between them with windows at the back."""
    mass(k, rib, cx, cy, w - 7, d - 7, z0, z1, DARK, 2.5)
    z, i = z0, 0
    while z < z1 - 2:
        thick = min(pitch * (0.62 if i % 3 else 0.4), z1 - z)
        grow = (1.0, 0.0, -2.4)[i % 3]
        mass(k, hull, cx, cy, w + grow, d + grow * 1.5, z, z + thick, (PALE, LIGHT, MID)[(i * 2 + i // 3) % 3], 3.5)
        gap = z + thick
        if windows and gap + 2 < z1:
            for face in (-1, 1):
                if k.u(0, 1) < 0.7:
                    n = k.u(0.3, 0.7) * (d - 9)
                    k.windows((cx + face * (w / 2 - 3.4), cy + k.u(-0.5, 0.5) * (d - 9 - n), gap + 1.6), (0.5, n, 1.5), "rows" if i % 2 else "sparse")
                if k.u(0, 1) < 0.45:
                    n = k.u(0.3, 0.7) * (w - 9)
                    k.windows((cx + k.u(-0.5, 0.5) * (w - 9 - n), cy + face * (d / 2 - 3.4), gap + 1.6), (n, 0.5, 1.5), "sparse")
        if not k.lod:
            # Struts across the recess, unevenly set.
            for _ in range(3):
                y = cy + k.u(-0.45, 0.45) * d
                k.box(rib, (cx - w / 2 + 1.0, y, gap + pitch * 0.2), (0.7, 0.7, pitch * 0.45), MID)
        z += pitch
        i += 1


def block_a(lod):
    k = Kit("BlockA", lod)
    decks(k, 0, 0, 30, 56, -30, 34, 9.0)
    keel_under(k, 0, 0, 24, 46, -30, -46)
    for y in (-24, 9):
        k.box(hull, (-14.6, y, 2), (3.4, 5.5, 62), PALE, bevel=0.6)
    mass(k, hull, 3, -8, 18, 28, 34, 46, MID, 3)
    k.windows((-6.1, -8, 41), (0.5, 18, 1.6))
    mass(k, foil, -4, 19, 10, 12, 34, 39, MID, 2)
    k.box(hull, (-16.5, 27, 24), (6, 3.2, 2.4), MID, bevel=0.4)
    k.box(hull, (-20.5, 27, 24), (4, 6, 3.4), PALE, bevel=0.6)
    roof_gear(k, 3, -8, 18, 28, 46)
    k.fixture((-17.3, 21.8, 10), (-0.35, 0, -1), 1.6)
    k.fixture((-17.3, -7.2, 10), (-0.35, 0, -1), 1.6)
    k.lamp("amber", (-15.6, 27, 34.4), (0.8, 3, 0.5))
    return k.build(True, 8)


def block_b(lod):
    """A stepped tower: stacked rotundas with a cantilevered platform."""
    k = Kit("BlockB", lod)
    decks(k, 0, 0, 24, 28, -30, 20, 8.5)
    keel_under(k, 0, 0, 20, 22, -30, -46)
    k.turned(hull, (0, 0, 20), (0, 0, 1), [(0, 9), (2, 15), (6, 15), (8, 11)], 20, PALE)
    k.turned(rib, (0, 0, 28), (0, 0, 1), [(0, 7.5), (12, 7.5)], 16, DARK)
    k.turned(hull, (0, 0, 40), (0, 0, 1), [(0, 8), (2, 12), (5, 12), (10, 5)], 20, LIGHT)
    for z, r in ((24.2, 15.3), (43.6, 12.3)):
        for a in range(6):
            x, y = math.cos(a * math.tau / 6 + 0.4) * r, math.sin(a * math.tau / 6 + 0.4) * r
            k.windows((x * 0.98, y * 0.98, z), (abs(y) * 0.35 + 1.2, abs(x) * 0.35 + 1.2, 1.3), "rows" if a % 2 else "sparse")
    for a in range(5):
        x, y = math.cos(a * math.tau / 5), math.sin(a * math.tau / 5)
        k.pipe(rib, (x * 9, y * 9, 28), (x * 11, y * 11, 40), 0.55, 6, MID)
    for s in (-1, 1):
        k.truss((0, s * 8, 25), (-19, s * 8, 25), 0.8, 0.35, 3)
        k.fixture((-19.5, s * 8, 24), (-0.2, 0, -1), 2.0)
    k.box(hull, (-18, 0, 27), (7, 22, 1.0), PALE, bevel=0.3)
    k.truss((0, 0, 50), (0, 0, 68), 0.7, 0.3, 3)
    k.lamp("red", (0, 0, 68.8), (0.9, 0.9, 0.9))
    roof_gear(k, 0, 0, 14, 14, 50)
    return k.build(True, 8)


def block_c(lod):
    """A low service deck: tanks, a winch house and pipe runs."""
    k = Kit("BlockC", lod)
    mass(k, hull, 0, 0, 40, 60, -4, 2, PALE, 6)
    mass(k, rib, 1, 0, 33, 52, -12, -4, DARK, 5)
    mass(k, hull, 0, 0, 39, 58, -16, -12, MID, 6)
    mass(k, rib, 2, 0, 28, 42, -38, -16, DARK, 6)
    keel_under(k, 4, 0, 18, 30, -38, -46)
    floors(k, 0, 0, 40, 60, -13, 0, 5)
    pilasters(k, 0, 0, 40, 60, -15, 1, 5)
    bays(k, 0, 0, 40, 60, -16, 4)
    for y in (-18, 0, 18):
        k.turned(foil if y == 0 else hull, (6, y - 7, 8.2), (0, 1, 0), [(0, 3), (2, 6.4), (12, 6.4), (14, 3)], 16, MID)
        for dy in (-3.5, 3.5):
            k.box(rib, (6, y + dy, 2.8), (9, 1.2, 2), DARK)
    for x, z in ((-12, 3.2), (-9.5, 3.2), (16, 4)):
        k.pipe(rib, (x, -29, z), (x, 29, z), 0.7, 8, MID)
    mass(k, hull, -13, 20, 9, 12, 2, 10, LIGHT, 2)
    k.windows((-17.7, 20, 7), (0.5, 9, 1.6))
    k.truss((-14, -24, 2), (-14, -24, 22), 0.9, 0.35, 3.5)
    k.truss((-14, -24, 21), (8, -12, 23), 0.7, 0.3, 3.5)
    k.pipe(rib, (8, -12, 23), (8, -12, 16), 0.12, 5, DARK)
    k.box(foil, (8, -12, 15), (3.5, 5, 2.6), MID, bevel=0.3)
    for y in (-26, -6, 14):
        k.pipe(rib, (-19, y, 2), (-19, y, 6), 0.18, 6, DARK)
        k.fixture((-19.4, y, 6.2), (-0.3, 0, -1), 1.3)
    roof_gear(k, -13, 20, 9, 12, 10)
    return k.build(True, 6)


def block_d(lod):
    """A spun habitat drum slung along the course on two pylons."""
    k = Kit("BlockD", lod)
    k.turned(hull, (0, -34, 12), (0, 1, 0), [(0, 6), (5, 15), (9, 17), (59, 17), (63, 15), (68, 6)], 28, PALE)
    for y in (-20, -2, 16):
        k.turned(rib, (0, y, 12), (0, 1, 0), [(0, 18.2), (2.6, 18.2)], 28, MID)
    for y, n in ((-18, 16), (0, 16), (18, 11)):
        for a in (math.pi * 0.86, math.pi * 1.02, math.pi * 1.22, math.pi * 0.66):
            x, z = math.cos(a) * 17.1, 12 + math.sin(a) * 17.1
            k.windows((x, y + 2.6 + n / 2, z), (1.0, n - 2, 1.5) if abs(x) > abs(z - 12) else (1.5, n - 2, 1.0), "rows" if a < math.pi else "sparse")
    for y in (-24, 22):
        mass(k, rib, 3, y, 9, 8, -34, -2, DARK, 2)
        keel_under(k, 3, y, 9, 8, -34, -46)
        k.truss((3, y, -36), (12, y, -4), 1.0, 0.45, 4)
    k.truss((3, -24, -34), (3, 22, -34), 1.4, 0.55, 5)
    k.turned(foil, (0, -40, 12), (0, 1, 0), [(0, 3), (6, 5)], 14, MID)
    k.turned(rib, (0, 34, 12), (0, 1, 0), [(0, 5), (7, 3)], 14, MID)
    k.lamp("amber", (0, 41.4, 12), (3, 0.6, 3))
    for y in (-27, 25):
        k.pipe(rib, (-4, y, 28), (-4, y, 40), 0.3, 6, DARK)
        k.lamp("red", (-4, y, 40.6), (0.9, 0.9, 0.9))
    return k.build(True, 6)


def bay(lod):
    """An open truss bay full of tanks, between two plated decks."""
    k = Kit("BlockF", lod)
    mass(k, hull, 0, 0, 32, 52, 16, 19.5, PALE, 5)
    mass(k, hull, 2, -4, 30, 40, -24, -20, MID, 7)
    keel_under(k, 2, -4, 20, 28, -24, -44)
    for x in (-13, 13):
        for y in (-23, 0, 23):
            k.truss((x, y, -22), (x, y, 17), 0.9, 0.4, 4)
    for x in (-13, 13):
        for y0, y1 in ((-23, 0), (0, 23)):
            k.beam(rib, (x, y0, -20), (x, y1, 16), 0.55, tint=DARK)
    for z, r, mat, tint in ((-12, 7.2, foil, MID), (4, 6.2, hull, PALE)):
        k.turned(mat, (1, -21, z), (0, 1, 0), [(0, r * 0.4), (2, r * 0.9), (5, r), (31, r), (34, r * 0.9), (36, r * 0.4)], 18, tint)
        for y in (-14, -2, 10):
            k.turned(rib, (1, y, z), (0, 1, 0), [(0, r + 0.5), (1.2, r + 0.5)], 18, DARK)
    k.turned(hull, (-2, 19.5, -6), (0, 0, 1), [(0, 2.5), (2, 6), (6, 7.2), (10, 6), (12, 2.5)], 18, LIGHT)
    mass(k, hull, -9, 14, 11, 16, 19.5, 27, LIGHT, 2.5)
    k.windows((-14.6, 14, 24), (0.5, 11, 1.7))
    k.pipe(rib, (-15, -26, 14), (-15, 26, 14), 0.8, 8, MID)
    for y in (-16, 10):
        k.pipe(rib, (-15, y, 15), (-17.5, y, 14), 0.2, 6, DARK)
        k.fixture((-17.8, y, 13.6), (-0.3, 0, -1), 1.8)
    roof_gear(k, 4, -8, 18, 26, 19.5)
    return k.build(True, 8)


def freighter(lod):
    """A hauler made fast in a cradle, bow toward +y, its cargo racked along its back."""
    k = Kit("BlockG", lod)

    def section(y, w, lo, hi):
        return [Vector(p) for p in ((-w * 0.55, y, lo), (w * 0.55, y, lo), (w, y, lo + 2), (w, y, hi - 2), (w * 0.55, y, hi), (-w * 0.55, y, hi), (-w, y, hi - 2), (-w, y, lo + 2))]

    k.loft(hull, [section(*v) for v in ((-36, 5, -5, 5), (-33, 8.5, -8, 8), (-19, 8.5, -8, 8), (-18, 5, -5, 2), (20, 5, -5, 2), (22, 7, -6, 5), (31, 7, -6, 5), (40, 2, -2, 1))], PALE)
    y = -15.0
    while y < 17:
        n = k.u(5.5, 9)
        for x, z, mat in ((-4.6, 5.0, rib), (4.6, 5.0, foil), (0, 10.2, hull), (-4.6, 10.2, hull)):
            if k.u(0, 1) < 0.68:
                k.box(mat, (x, y + n / 2, z), (8.6, n - 1.2, 4.8), (PALE, MID, DARK)[int(k.u(0, 3))], bevel=0.4)
        y += n
    mass(k, hull, 0, -28, 11, 10, 8, 17, LIGHT, 2.5)
    k.windows((0, -22.9, 14), (8, 0.5, 1.8))
    for s in (-1, 1):
        k.windows((s * 8.6, -27, 2), (0.5, 12, 1.6))
        k.windows((s * 7.1, 26, 0), (0.5, 8, 1.4), "sparse")
        k.turned(rib, (s * 4, -36, 0), (0, -1, 0), [(0, 2.6), (5, 3.6), (7, 3.8)], 12, DARK)
    for y in (-22, 16):
        k.truss((0, y, -40), (0, y, -8), 1.8, 0.7, 4)
        for s in (-1, 1):
            k.truss((0, y, -28), (s * 13, y, -4), 0.9, 0.4, 3)
            k.truss((s * 13, y, -4), (s * 10.5, y, 6), 0.7, 0.35, 3)
            k.box(foil, (s * 9.6, y, 6), (2.6, 3, 2), MID, bevel=0.3)
        k.fixture((-14, y, -3), (-0.4, 0, -1), 1.6)
    k.truss((0, -24, -38), (0, 18, -38), 1.4, 0.55, 5)
    k.lamp("red", (0, -28, 19), (0.8, 0.8, 0.8))
    return k.build(True, 6)


def radiator_fan(lod):
    """Fins spread like a fan from a mast, each a framed plate."""
    k = Kit("BlockH", lod)
    mass(k, hull, 2, 0, 11, 20, -12, 4, PALE, 3)
    keel_under(k, 2, 0, 9, 14, -12, -44)
    k.turned(rib, (-2.5, 0, 8), (1, 0, 0), [(0, 5.5), (9, 5.5)], 16, MID)
    for i, a in enumerate((-1.28, -0.82, -0.36, 0.1, 0.62, 1.02, 1.34)):
        long = (30, 42, 36, 50, 34, 44, 28)[i]
        d = Vector((0, math.sin(a), math.cos(a)))
        side = Vector((0, math.cos(a), -math.sin(a)))
        at = Vector((2 + (i % 2) * 2.6 - 1.3, 0, 8))
        ring = []
        for t, half in ((6, 1.2), (10, 4.2), (long, 6.4)):
            p = at + d * t
            ring.append([p + side * half + Vector((-0.5, 0, 0)), p - side * half + Vector((-0.5, 0, 0)), p - side * half + Vector((0.5, 0, 0)), p + side * half + Vector((0.5, 0, 0))])
        k.loft(rib if i % 2 else hull, ring, PALE if i % 3 else MID)
        for s in (-1, 1):
            k.pipe(rib, at + d * 5, at + d * long + side * s * 6.4, 0.6, 6, DARK)
        k.pipe(rib, at + d * long - side * 6.4, at + d * long + side * 6.4, 0.7, 6, MID)
        if i % 3 == 0:
            k.lamp("red", tuple(at + d * (long + 1.2)), (0.9, 0.9, 0.9))
    k.windows((-3.6, 0, -3), (0.6, 15, 1.8))
    k.fixture((-5.5, 7, 3), (-0.5, 0, -1), 1.6)
    k.fixture((-5.5, -7, 3), (-0.5, 0, -1), 1.6)
    return k.build(True, 8)


def half_built(lod):
    """A hull section on the stocks: bare ribs, stringers, plating part way up and a crane over it."""
    k = Kit("BlockI", lod)
    arc_at = lambda a, y, r=17.0: (math.sin(a) * r, y, 4 - math.cos(a) * r)
    steps = 6 if lod else 12
    for i, y in enumerate((-27, -18, -9, 0, 9, 18, 27)):
        top = (2.2, 2.6, 2.4, 1.9, 1.5, 1.2, 0.9)[i]
        points = [arc_at(-top + 2 * top * j / steps, y) for j in range(steps + 1)]
        for p, q in zip(points, points[1:]):
            k.beam(rib, p, q, 1.0, 1.6, tint=PALE if i % 2 else MID)
    for a in (-1.5, -0.75, 0, 0.75, 1.5):
        k.beam(rib, arc_at(a, -28), arc_at(a, 20 if abs(a) > 1 else 28), 0.7, tint=DARK)
    # Plates hung so far: more toward one end.
    for i in range(6):
        y = -22.5 + i * 9
        reach = (1.6, 1.1, 1.1, 0.75, 0.4, 0.4)[i]
        a = -reach
        while a < reach - 0.2:
            p, q = Vector(arc_at(a, y, 18.2)), Vector(arc_at(a + 0.37, y, 18.2))
            k.beam(hull, p, q, 8.6, 0.6, tint=(PALE, LIGHT, MID)[int(k.u(0, 3))])
            a += 0.37
    keel_under(k, 0, 0, 14, 40, -13, -44)
    k.truss((12, 24, -10), (12, 24, 34), 1.0, 0.45, 4)
    k.truss((14, 24, 33), (-12, -4, 30), 0.8, 0.35, 3)
    k.pipe(rib, (-12, -4, 30), (-12, -4, 14), 0.15, 5, DARK)
    k.box(hull, (-12, -4, 13), (7, 5, 0.8), PALE, bevel=0.2)
    for y in (-18, 0, 18):
        k.fixture((-13.5, y, 0), (0.5, 0, -1), 1.8)
        k.lamp("ember", (0, y, -12.4), (6, 0.8, 0.4))
    k.lamp("red", (12, 24, 35), (0.8, 0.8, 0.8))
    return k.build(True, 6)


def spine(lod):
    """40 m of the truss that the far rank is built along, its middle at the pivot."""
    k = Kit("Spine", lod)
    k.truss((0, -23, 0), (0, 23, 0), 3.4, 1.0, 9, MID)
    for x in (-1.6, 1.6):
        k.pipe(hull, (x, -23, 4.6), (x, 23, 4.6), 1.3, 8, PALE)
    k.box(rib, (0, 0, 2.6), (8.5, 2.2, 6.2), DARK, bevel=0.3)
    if not lod:
        k.windows((0, 9, 0), (4.4, 8, 2.6), "sparse")
        k.lamp("amber", (-4.6, 0, 3), (0.6, 1.4, 0.6))
    return k.build(True, 4)


def tower(lod):
    """An antenna mast 90 m over the road on a footing far below."""
    k = Kit("Tower", lod)
    k.truss((0, 0, -40), (0, 0, 46), 3.2, 0.7, 7)
    k.truss((0, 0, 46), (0, 0, 92), 1.6, 0.45, 5)
    mass(k, hull, 0, 0, 12, 12, -52, -40, PALE, 3)
    keel_under(k, 0, 0, 8, 8, -52, -60)
    for z, w in ((16, 11), (46, 9), (70, 6)):
        mass(k, rib, 0, 0, w, w, z, z + 0.7, MID, w * 0.3)
    mass(k, hull, 0, 0, 8.4, 8.4, 16.7, 21, LIGHT, 2.4)
    k.windows((-4.4, 0, 18.8), (0.5, 6, 1.5))
    k.windows((0, -4.4, 18.8), (6, 0.5, 1.5))
    if not lod:
        for z, a, r in ((47, 2.6, 5.0), (58, 4.4, 3.2), (33, 3.6, 3.8)):
            x, y = math.cos(a), math.sin(a)
            k.beam(rib, (0, 0, z + 2), (x * 5, y * 5, z + 2), 0.4, tint=DARK)
            k.turned(hull, (x * 5.2, y * 5.2, z + 2), (x, y, 0.35), [(0, 0.5), (1.1, r * 0.75), (1.7, r)], 14, PALE)
    for z in (46.8, 92.6):
        k.lamp("red", (0, 0, z), (1.2, 1.2, 1.2))
    for s in (-1, 1):
        k.fixture((s * 5.4, 0, 16), (s * 0.3, 0, -1), 1.8)
        k.beam(rib, (s * 3, 0, 17), (s * 5.4, 0, 17), 0.4, tint=DARK)
    return k.build(True, 5)


def tug(lod):
    """A yard tug of 18 m, nose toward +y."""
    k = Kit("Tug", lod)

    def section(y, w, h):
        return [Vector((x, y, z)) for x, z in ((-w * 0.6, -h), (w * 0.6, -h), (w, -h * 0.4), (w, h * 0.5), (w * 0.55, h), (-w * 0.55, h), (-w, h * 0.5), (-w, -h * 0.4))]

    k.loft(hull, [section(y, w, h) for y, w, h in ((-7, 2.6, 1.9), (-5, 3.4, 2.4), (4, 3.4, 2.4), (6, 2.6, 1.9), (9, 1.4, 1.0))], PALE)
    k.box(foil, (0, -2, 2.6), (4.4, 6, 1.2), MID, bevel=0.3)
    k.windows((0, 5.3, 1.8), (3.6, 1.4, 0.8))
    for s in (-1, 1):
        k.turned(rib, (s * 4.6, -7, -0.4), (0, 1, 0), [(0, 1.0), (1.5, 1.5), (8, 1.3), (9, 0.6)], 10, MID)
        k.lamp("warm", (s * 4.6, -7.1, -0.4), (1.1, 0.2, 1.1))
        k.beam(rib, (s * 3, -1, -0.4), (s * 4.6, -1, -0.4), 0.8, tint=DARK)
        k.beam(rib, (s * 2.4, 5, -1.6), (s * 3.4, 10, -2.6), 0.5, tint=DARK)
        k.beam(rib, (s * 3.4, 10, -2.6), (s * 2.2, 12.6, -1.8), 0.4, tint=DARK)
    k.lamp("red", (0, -3, 3.4), (0.5, 0.5, 0.5))
    k.lamp("amber", (0, 9.1, -0.3), (0.9, 0.3, 0.3))
    return k.build(True, 2)


def gantry(lod):
    """A service gantry over the road: clear for |x| < 17 up to 13 m."""
    k = Kit("Gantry", lod)
    for s in (-1, 1):
        k.truss((s * 19.5, 0, -7), (s * 19.5, 0, 17), 1.5, 0.55, 3.2)
        mass(k, hull, s * 19.5, 0, 6, 8, -9, -5, PALE, 1.5)
        mass(k, rib, s * 19.5, 0, 4.4, 5, 2.5, 8, MID, 1)
        k.windows((s * 17.2, 0, 6.2), (0.4, 4, 1.2))
        k.beam(rib, (s * 19.5, 0, 8), (s * 13, 0, 15), 0.8, tint=DARK)
        k.truss((s * 19.5, 0, 17), (s * 19.5, 0, 27), 0.5, 0.28, 2.5)
        k.lamp("red", (s * 19.5, 0, 27.8), (0.8, 0.8, 0.8))
    k.truss((-21.5, 0, 16.4), (21.5, 0, 16.4), 1.5, 0.6, 3.2)
    mass(k, hull, 0, 0, 14, 4.6, 17.8, 20.6, PALE, 1.4)
    k.windows((0, -2.5, 19.2), (11, 0.5, 1.3))
    for x in (-10, -3.5, 3.5, 10):
        k.box(rib, (x, 0, 14.6), (0.9, 0.9, 0.7), DARK)
        k.fixture((x, 0, 13.9), (0, 0, -1), 1.5)
    return k.build(True, 3)


def crane(lod):
    """A yard crane reaching over the road from its right, the load slung high."""
    k = Kit("Crane", lod)
    k.truss((28, 0, -50), (28, 0, 36), 2.6, 0.8, 6)
    mass(k, rib, 28, 0, 5, 5, -100, -50, DARK, 1)
    k.truss((34, 0, 33), (-18, 0, 30), 1.5, 0.55, 4)
    k.pipe(rib, (28, 0, 36), (28, 0, 46), 0.5, 6, DARK)
    k.beam(rib, (28, 0, 45.5), (-10, 0, 31.5), 0.3, tint=BLACK)
    k.beam(rib, (28, 0, 45.5), (34, 0, 34), 0.3, tint=BLACK)
    mass(k, hull, 33, 0, 7, 6, 27, 33, PALE, 1.5)
    k.windows((29.3, 0, 30.5), (0.5, 4.6, 1.5))
    k.pipe(rib, (-6, 0, 30), (-6, 0, 23), 0.14, 5, DARK)
    k.box(foil, (-6, 0, 20.6), (7, 4, 4.6), MID, bevel=0.5)
    for dx in (-3.6, 0, 3.6):
        k.box(rib, (-6 + dx, 0, 20.6), (0.4, 4.3, 4.9), DARK)
    k.lamp("amber", (-18.5, 0, 30), (0.6, 0.8, 0.8))
    k.lamp("red", (28, 0, 46.6), (0.8, 0.8, 0.8))
    k.fixture((-14, 0, 28.6), (0, 0, -1), 1.6)
    return k.build(True, 4)


def keel(lod):
    """12 m of the girder that carries the deck. Pivot on the road's centre, -12.6 to 0 along y."""
    k = Kit("Keel", lod)
    k.box(rib, (0, -6, -2.25), (27.6, 1.0, 0.6), MID)
    for s in (-1, 1):
        k.box(hull, (s * 14.0, -6, -1.2), (0.5, 12.7, 2.0), PALE, bevel=0.1)
        k.box(rib, (s * 14.2, -6, -0.28), (0.5, 12.7, 0.22), MID)
        k.box(rib, (s * 4.4, -6, -5.6), (0.7, 12.7, 0.7), DARK)
        k.box(rib, (s * 4.4, -6, -2.6), (0.7, 12.7, 0.7), DARK)
        if not lod:
            k.box(rib, (s * 14.35, -0.6, -1.2), (0.4, 0.5, 2.3), DARK)
            k.pipe(rib, (s * 8.5, -12.6, -2.6), (s * 8.5, 0, -2.6), 0.42, 8, MID)
            k.beam(rib, (s * 13.6, -6, -2.3), (s * 4.4, -6, -5.6), 0.45, tint=DARK)
            k.beam(rib, (s * 4.4, -0.3, -5.6), (s * 4.4, -6, -2.6), 0.35, tint=BLACK)
            k.beam(rib, (s * 4.4, -6, -2.6), (s * 4.4, -12.3, -5.6), 0.35, tint=BLACK)
            k.box(rib, (s * 4.4, -6, -4.1), (0.5, 0.5, 3.0), DARK)
    k.box(rib, (0, -6, -5.6), (9, 0.6, 0.6), DARK)
    if not lod:
        k.box(foil, (0, -3, -3.6), (5.5, 4.6, 2.0), MID, bevel=0.3)
        k.pipe(rib, (1.8, -12.6, -3.2), (1.8, 0, -3.2), 0.28, 8, DARK)
    return k.build(True, 2)


def trunk(lod):
    """12.6 m of the main the station hangs on, 34 m under the deck. Pivot under the road's centre."""
    k = Kit("Trunk", lod)
    for x in (-5, 5):
        k.pipe(hull, (x, -12.6, 0), (x, 0, 0), 2.6, 10, PALE)
        k.turned(rib, (x, -1.4, 0), (0, 1, 0), [(0, 3.3), (1.4, 3.3)], 10, DARK)
    k.pipe(foil, (0, -12.6, -3.4), (0, 0, -3.4), 1.1, 8, MID)
    k.box(rib, (0, -0.7, 0), (16, 1.4, 1.4), MID)
    k.truss((0, -6.3, 1), (0, -6.3, 29), 2.2, 0.55, 5)
    if not lod:
        k.windows((0, -6.3, 4.2), (4.6, 7, 3.4), "sparse")
        k.lamp("amber", (-7.8, -0.7, 0.9), (1.2, 0.8, 0.5))
    return k.build(True, 4)


def link(lod):
    """10 m of lattice boom, from its pivot toward +x."""
    k = Kit("Link", lod)
    k.truss((0, 0, 0), (10, 0, 0), 2.0, 0.6, 5)
    k.pipe(hull, (0, 0, 3), (10, 0, 3), 1.0, 8, PALE)
    k.turned(rib, (0, 0, 3), (1, 0, 0), [(0, 1.5), (0.8, 1.5)], 8, DARK)
    return k.build(False)


def mast(lod):
    """A work lamp on a mast outboard of the rail, its hood reaching toward -x."""
    k = Kit("Mast", lod)
    k.box(hull, (0.2, 0, -1.4), (1.6, 1.6, 2.4), PALE, bevel=0.2)
    k.truss((0.3, 0, -0.3), (0.3, 0, 8.2), 0.28, 0.14, 1.2)
    k.truss((0.3, 0, 8.0), (-2.6, 0, 8.4), 0.2, 0.1, 0.9)
    k.box(rib, (-2.7, 0, 8.35), (1.5, 0.8, 0.45), DARK, bevel=0.08)
    k.fixture((-2.8, 0, 7.8), (-0.25, 0, -1), 1.25)
    k.box(rib, (0.3, 0, 8.7), (0.5, 0.5, 0.5), MID)
    k.lamp("red", (0.3, 0, 9.05), (0.22, 0.22, 0.22))
    return k.build(False)


# The pressurised halls ------------------------------------------------------------------------
# Bays are 12.6 m along y about their centre, on the road's own frame.

BAY = 12.6


def hall_floor(k, x):
    for s in (-1, 1):
        k.box(hull, (s * (x + 14.2) / 2, 0, -2.6), (x - 14.2, BAY, 1.0), MID)
        k.box(rib, (s * (x + 0.4), 0, -3.6), (1.4, BAY, 1.6), DARK)


def hangar_bay(name, window):
    def make(lod):
        k = Kit(name, lod)
        hall_floor(k, 21)
        for s in (-1, 1):
            # The wall: solid, or cut by a long window that lets the sun in.
            if window and s > 0:
                k.box(hull, (s * 19.8, 0, 0.4), (2.2, BAY, 7.0), MID, bevel=0.15)
                k.box(hull, (s * 19.8, 0, 13.4), (2.2, BAY, 5.6), MID, bevel=0.15)
                for y in (-3.2, 3.2):
                    k.box(rib, (s * 19.4, y, 7.25), (0.7, 0.45, 6.7), DARK)
                for z in (3.95, 10.6):
                    k.box(rib, (s * 19.0, 0, z), (1.0, BAY, 0.4), MID)
            else:
                k.box(hull, (s * 20.2, 0, 7.1), (1.6, BAY, 20.4), MID)
                if not lod:
                    for z, h in ((0.8, 4.4), (8.6, 3.2)):
                        k.box(rib, (s * 19.25, 0, z), (0.3, 9.4, h), MID, bevel=0.12)
                    for y in (-4.7, 4.7):
                        k.box(rib, (s * 19.1, y, 4.2), (0.25, 0.3, 11.6), DARK)
            # Frames, their knees, and the catwalk.
            k.box(rib, (s * 18.6, -BAY / 2 + 0.4, 6.8), (1.6, 0.8, 19.8), PALE, bevel=0.2)
            k.beam(rib, (s * 18.8, -BAY / 2 + 0.4, 12.6), (s * 13.4, -BAY / 2 + 0.4, 16.8), 0.8, tint=PALE)
            k.box(rib, (s * 18.2, 0, 6.2), (1.9, BAY, 0.22), DARK)
            if not lod:
                k.pipe(rib, (s * 17.3, -6.3, 7.3), (s * 17.3, 6.3, 7.3), 0.07, 5, MID)
                for y in (-4.2, 0, 4.2):
                    k.pipe(rib, (s * 17.3, y, 6.2), (s * 17.3, y, 7.3), 0.05, 5, DARK)
                for i, z in enumerate((13.4, 14.1, 14.8)):
                    k.pipe(rib, (s * (18.9 - i * 0.2), -6.3, z), (s * (18.9 - i * 0.2), 6.3, z), 0.2 - i * 0.03, 6, DARK)
            # A lamp on a bracket down the frame, one side a bay.
            k.box(rib, (s * 17.6, -BAY / 2 + 0.4, 11.4), (1.2, 0.3, 0.3), DARK)
            k.fixture((s * 17.0, -BAY / 2 + 0.4, 11.0), (-s * 0.55, 0, -1), 1.3)
            k.lamp("ember", (s * 18.95, 0, -0.6), (0.2, 2.4, 0.22))
        # Roof: beams across, plates between, and a long lamp under the middle.
        k.box(hull, (0, 0, 18.2), (41.6, BAY, 1.0), DARK)
        k.box(rib, (0, -BAY / 2 + 0.4, 17.1), (38, 0.8, 1.3), PALE, bevel=0.2)
        k.box(rib, (0, 0, 17.4), (1.4, BAY, 0.6), MID)
        for x in (-9.5, 9.5):
            k.box(rib, (x, 0, 17.45), (1.5, 7.2, 0.5), DARK, bevel=0.1)
            k.lamp("warm", (x, 0, 17.14), (0.7, 6.4, 0.12))
        return k.build(True, 4)

    return make


def portal(lod):
    """The pressure frame at a hall's mouth, 4 m deep, its face toward -y."""
    k = Kit("Portal", lod)
    outline = [(18.6, -4), (26, -4), (30, 6), (30, 18), (21, 27), (9, 27), (9, 19.2), (18.6, 14)]
    for s in (-1, 1):
        k.prism(hull, [(s * x, z) for x, z in outline], -2, 2, PALE)
        k.box(rib, (s * 24, -2.2, 6), (5.5, 0.6, 13), MID, bevel=0.2)
        k.windows((s * 24.3, -2.35, 17), (7, 0.7, 2.0))
        for z in (1, 7, 13):
            k.box(rib, (s * 19.6, -2.3, z + 0.9), (1.4, 0.9, 0.3), DARK)
            k.fixture((s * 19.6, -2.7, z + 0.45), (0, -0.45, -1), 1.2)
        k.truss((s * 26, 0, 24), (s * 34, 0, 36), 0.8, 0.35, 3)
        k.lamp("red", (s * 34.2, 0, 36.6), (1, 1, 1))
        k.box(rib, (s * 29, 0, -14), (4, 4, 22), DARK, bevel=0.3)
    k.box(hull, (0, 0, 23.1), (18.2, 4, 7.8), PALE, bevel=0.3)
    k.box(rib, (0, -2.2, 20.6), (30, 0.7, 1.4), MID, bevel=0.2)
    k.windows((0, -2.35, 25), (15, 0.7, 2.0))
    k.panel("chevron", (-9.5, -2.62, 20.6), (-1, 0, 0), (0, 0, -1), (8, 1.0))
    k.panel("chevron", (9.5, -2.62, 20.6), (1, 0, 0), (0, 0, 1), (8, 1.0))
    for x in (-5, 0, 5):
        k.fixture((x, -2.6, 19.6), (0, -0.3, -1), 1.2)
    return k.build(True, 4)


def blade(k, path, widths, tint):
    """A leaf as a strip of quads along `path`, with two faces, broad as `widths` says."""
    path = [Vector(p) for p in path]
    side = (path[-1] - path[0]).cross(Vector((0, 0, 1)))
    side = side.normalized() if side.length > 1e-4 else Vector((0, 1, 0))
    left = [p - side * w for p, w in zip(path, widths)]
    right = [p + side * w for p, w in zip(path, widths)]
    mid = [p - Vector((0, 0, w * 0.35)) for p, w in zip(path, widths)]
    points = [*left, *mid, *right]
    n = len(path)
    faces = []
    for i in range(n - 1):
        for a, b in ((0, n), (n, 2 * n)):
            faces.append((a + i, b + i, b + i + 1, a + i + 1))
            faces.append((a + i + 1, b + i + 1, b + i, a + i))
    part = k.m.add("f", leaf, points, faces)
    part.tint = tint


def clump(k, at, size, kind):
    """A plant: 0 arching blades, 1 broad leaves on stems, 2 a low bush of small ones."""
    base = Vector(at)
    count = (5, 4, 7) if k.lod else (13, 9, 22)
    hue = ((0.8, 1.0, 0.55), (0.55, 0.9, 0.65), (1.1, 1.0, 0.45))[kind]
    for i in range(count[kind]):
        yaw, shade = k.u(0, math.tau), k.u(0.6, 1.5)
        out = Vector((math.cos(yaw), math.sin(yaw), 0))
        tint = tuple(c * shade for c in hue)
        start = base + Vector((k.u(-0.3, 0.3), k.u(-0.3, 0.3), 0))
        if kind == 0:
            reach, rise = size * k.u(0.7, 1.2), size * k.u(0.8, 1.6)
            path = [start + out * (reach * t) + Vector((0, 0, rise * (2.1 * t - 1.5 * t * t))) for t in (0, 0.25, 0.5, 0.75, 1.0)]
            blade(k, path, [size * w for w in (0.05, 0.09, 0.09, 0.06, 0.008)], tint)
        elif kind == 1:
            stem = start + out * size * k.u(0.15, 0.55) + Vector((0, 0, size * k.u(0.5, 1.3)))
            k.beam(leaf, start, stem, 0.05, tint=(0.5, 0.6, 0.3))
            path = [stem + out * (size * 0.55 * t) + Vector((0, 0, size * (0.12 * t - 0.3 * t * t))) for t in (0, 0.2, 0.55, 0.85, 1.0)]
            blade(k, path, [size * w for w in (0.02, 0.17, 0.24, 0.15, 0.01)], tint)
        else:
            p = start + out * size * k.u(0, 0.7) + Vector((0, 0, size * k.u(0.05, 0.7)))
            d = out * size * 0.24 + Vector((0, 0, size * k.u(-0.1, 0.18)))
            blade(k, [p, p + d * 0.5, p + d], [size * 0.01, size * 0.09, size * 0.008], tint)


def vine(k, at, long):
    """A trailing stem with small leaves, hung from a rack's lip."""
    p = Vector(at)
    step = long / (4 if k.lod else 9)
    for i in range(4 if k.lod else 9):
        q = p + Vector((k.u(-0.12, 0.12), k.u(-0.18, 0.18), -step))
        k.beam(leaf, p, q, 0.035, tint=(0.45, 0.6, 0.3))
        yaw = k.u(0, math.tau)
        d = Vector((math.cos(yaw), math.sin(yaw), -0.4)) * 0.34
        shade = k.u(0.7, 1.4)
        blade(k, [q, q + d * 0.5, q + d], [0.01, 0.11, 0.008], (0.75 * shade, shade, 0.5 * shade))
        p = q


def hydro_bay(lod):
    """A vaulted garden: ribs, haunches, a slot of sky along the crown and racks of crops."""
    k = Kit("HydroBay", lod)
    hall_floor(k, 21)
    arch = [(20.5, -2), (20.5, 7), (19, 12), (15, 16.5), (9, 19.5), (3.5, 21)]
    for s in (-1, 1):
        for (x0, z0), (x1, z1) in zip(arch, arch[1:]):
            k.beam(rib, (s * x0, -BAY / 2 + 0.35, z0), (s * x1, -BAY / 2 + 0.35, z1), 0.7, 1.1, PALE)
        k.box(hull, (s * 21.2, 0, 2.5), (1.0, BAY, 9.6), MID)
        for (x0, z0), (x1, z1) in zip(arch[1:3], arch[2:4]):
            k.beam(hull, (s * (x0 + 0.8), 0, z0 + 0.3), (s * (x1 + 0.8), 0, z1 + 0.3), BAY, 0.5, MID)
        for x, z in ((9, 19.5), (15, 16.5), (3.5, 21)):
            k.beam(rib, (s * x, -BAY / 2, z), (s * x, BAY / 2, z), 0.4, tint=MID)
        # Three racks of crops, each with its grow lamp under the one above.
        for level, (z, x) in enumerate(((0.2, 18.2), (4.6, 18.6), (9.0, 18.4))):
            k.box(rib, (s * (x + 0.5), 0, z), (3.0, BAY - 1.0, 0.45), MID, bevel=0.1)
            k.box(rib, (s * (x - 1.0), 0, z + 0.45), (0.18, BAY - 1.0, 0.55), PALE)
            for i, y in enumerate((-4.9, -3.3, -1.7, 0, 1.6, 3.3, 4.9)):
                kind = (i + level + (s > 0) + int(k.u(0, 1.6))) % 3
                clump(k, (s * (x + 0.3 + k.u(-0.5, 0.5)), y + k.u(-0.6, 0.6), z + 0.35), k.u(1.5, 2.6), kind)
            for _ in range(3 if level else 1):
                vine(k, (s * (x - 1.2), k.u(-5, 5), z + 0.3), k.u(0.8, 2.6) if level else 0.5)
            k.box(rib, (s * (x - 0.9), 0, z - 0.3), (0.7, BAY - 2.0, 0.2), DARK)
            if level:
                k.lamp("amber", (s * (x - 0.9), 0, z - 0.45), (0.3, BAY - 2.6, 0.1))
    k.box(rib, (0, -BAY / 2 + 0.35, 21.2), (7.6, 0.7, 0.8), PALE)
    return k.build(True, 3)


def glaze_bay(lod):
    """A glazed gallery: slender frames and mullions, all of space between them."""
    k = Kit("GlazeBay", lod)
    hall_floor(k, 19)
    arch = [(17.6, -2), (18.6, 5), (17.4, 10), (14, 14.4), (8, 17), (0, 18)]
    for s in (-1, 1):
        for (x0, z0), (x1, z1) in zip(arch, arch[1:]):
            k.beam(rib, (s * x0, -BAY / 2 + 0.25, z0), (s * x1, -BAY / 2 + 0.25, z1), 0.5, 0.9, PALE)
        for x, z in ((18.6, 5), (14, 14.4)):
            k.beam(rib, (s * x, -BAY / 2, z), (s * x, BAY / 2, z), 0.36, tint=MID)
        k.box(hull, (s * 17.9, 0, -0.9), (1.0, BAY, 3.0), PALE, bevel=0.15)
        k.box(rib, (s * 17.3, 0, 0.7), (0.5, BAY, 0.25), MID)
        for y in (-3.1, 3.1):
            k.box(rib, (s * 17.3, y, 0.9), (0.5, 0.5, 0.3), DARK)
            k.lamp("amber", (s * 17.1, y, 0.95), (0.16, 0.34, 0.16))
    k.box(rib, (0, 0, 18.3), (1.0, BAY, 0.6), MID)
    k.box(rib, (0, -BAY / 2 + 0.25, 17.4), (1.4, 0.5, 0.5), DARK)
    k.fixture((0, -BAY / 2 + 0.25, 16.8), (0, 0, -1), 1.6)
    return k.build(True, 2)


def hoop(name, radius, lift):
    """A collar round a narrow way, centred `lift` above its road."""

    def make(lod):
        k = Kit(name, lod)
        points = [(math.cos(i * math.tau / 12 + math.pi / 12) * radius, math.sin(i * math.tau / 12 + math.pi / 12) * radius + lift) for i in range(12)]
        for i in range(12):
            (x0, z0), (x1, z1) = points[i], points[(i + 1) % 12]
            k.beam(hull, (x0, 0, z0), (x1, 0, z1), 1.4, 0.9, PALE)
            k.box(rib, (x0, 0, z0), (1.3, 1.9, 1.3), DARK, bevel=0.2)
        for a in (math.pi / 2, math.pi * 7 / 6, -math.pi / 6):
            x, z = math.cos(a) * (radius - 0.9), math.sin(a) * (radius - 0.9) + lift
            k.fixture((x, 0, z), (-math.cos(a), 0, -math.sin(a)), 0.9)
        k.truss((0, 0, lift - radius), (0, 0, lift - radius - 14), 0.7, 0.3, 3.5)
        return k.build(True, 2)

    return make


# Track furniture ------------------------------------------------------------------------------


def mouth_frame(lod):
    """A frame over the mouth of the wider fork, lit amber all round: 16 m between its posts."""
    k = Kit("MouthFrame", lod)
    for x in (-8.5, 8.5):
        mass(k, hull, x, 0, 1.0, 1.8, -2.0, 9.6, PALE, 0.25)
        k.lamp("amber", (x, -0.98, 4.6), (0.42, 0.18, 8.2))
        k.lamp("amber", (x - math.copysign(0.55, x), 0, 4.6), (0.14, 0.7, 8.2))
    k.box(hull, (0, 0, 10.4), (18.2, 1.8, 1.7), PALE, bevel=0.3)
    k.lamp("amber", (0, -0.98, 10.0), (16.2, 0.18, 0.4))
    k.panel("chevron", (-4.2, -0.93, 10.8), (1, 0, 0), (0, 0, 1), (6.4, 0.8))
    k.panel("chevron", (4.2, -0.93, 10.8), (1, 0, 0), (0, 0, 1), (6.4, 0.8))
    k.truss((0, 0, -16), (0, 0, -2.6), 0.9, 0.35, 3)
    return k.build(False)


def mouth_nose(lod):
    """The head of the divider: a slim lit blade standing between the two roads."""
    k = Kit("MouthNose", lod)
    k.prism(hull, [(x, z) for x, z in ((-0.55, -1), (0.55, -1), (0.4, 6.4), (0, 7.6), (-0.4, 6.4))], -0.7, 0.7, PALE)
    k.lamp("amber", (0, -0.74, 3.2), (0.46, 0.1, 5.6))
    for z in (0.9, 1.9, 2.9):
        k.panel("chevron", (0, -0.82, z), (1, 0, 0), (0, 0, 1), (1.05, 0.55))
    k.lamp("amber", (0, 0, 7.7), (0.36, 0.36, 0.36))
    return k.build(False)


def stud(lod):
    """A low lit bar of the divide painted in light, 3 m along y."""
    k = Kit("Stud", lod)
    k.box(rib, (0, 0, 0.03), (0.55, 3.0, 0.08), DARK)
    k.lamp("amber", (0, 0, 0.09), (0.26, 2.5, 0.06))
    return k.build(False)


def barrier(lod, side=1):
    """4 m of parapet: a hull plate coaming with a lit panel let into it and a rail on top.
    `side` 1 has the road on -x. Arrows point along +y."""
    name = "Barrier" if side > 0 else "BarrierLeft"
    k = Kit(name, lod)
    profile = [(-0.14, 0), (0.5, 0), (0.5, 0.6), (0.24, 0.98), (-0.06, 0.98), (-0.14, 0.9)]
    if lod:
        k.prism(hull, profile, -2, 2, PALE)
        k.panel("chevron", (-0.155, 0, 0.5), (0, -1, 0), (0, 0, 1), (2.9, 0.46))
    else:
        k.prism(hull, profile, -1.96, 1.96, PALE)
        k.box(rib, (-0.13, 0, 0.5), (0.04, 3.2, 0.58), BLACK)
        k.panel("chevron", (-0.156, 0, 0.5), (0, -1, 0), (0, 0, 1), (3.0, 0.46))
        for y in (-1.9, 1.9):
            k.box(rib, (-0.04, y, 0.62), (0.3, 0.16, 1.24), DARK, bevel=0.025)
        k.beam(rib, (0.1, -2, 1.24), (0.1, 2, 1.24), 0.1, tint=MID)
        k.box(rib, (0.54, 0, 0.2), (0.14, 4, 0.34), DARK)
    if side < 0:
        k.project()
        mirror(k)
    return k.build(not lod, 0.5)


def kerb(lod):
    """4 m of the deck's edge: a drain slot and a strip of deck plate."""
    k = Kit("Kerb", lod)
    k.box(hull, (0.3, 0, 0.03), (0.26, 3.96, 0.1), MID, bevel=0.018)
    k.box(rib, (-0.05, 0, -0.03), (0.44, 4, 0.04), BLACK)
    for i in range(8):
        k.box(rib, (-0.05, -1.75 + i * 0.5, 0.0), (0.4, 0.12, 0.028), DARK)
    return k.build(False)


def start_gate(lod):
    """The station's departure gate: two pylons and a box lintel carrying the lettering."""
    k = Kit("StartGate", lod)
    for s in (-1, 1):
        k.prism(hull, [(s * x, z) for x, z in ((14.2, -3), (18.6, -3), (18.0, 14), (15.6, 16.5), (14.4, 14))], -1.4, 1.4, PALE)
        k.box(rib, (s * 16.4, -1.5, 4), (2.4, 0.4, 7), MID, bevel=0.1)
        k.windows((s * 16.3, -1.6, 10.4), (2.6, 0.4, 1.1))
        for z in (2.0, 4.4, 6.8):
            k.lamp("amber", (s * 16.4, -1.75, z), (1.6, 0.12, 0.22))
        k.truss((s * 16.6, 0, 15), (s * 16.6, 0, 27), 0.6, 0.26, 2.4)
        k.lamp("red", (s * 16.6, 0, 27.6), (0.7, 0.7, 0.7))
        mass(k, rib, s * 16.4, 0, 3.4, 3.6, -12, -3, DARK, 0.8)
        k.fixture((s * 13.8, 0, 13.4), (-s * 0.35, 0, -1), 1.3)
    k.box(hull, (0, 0, 9.45), (28.6, 1.6, 2.5), MID, bevel=0.2)
    k.truss((-15, 0, 12.6), (15, 0, 12.6), 0.8, 0.3, 2.4)
    for x in (-9, -3, 3, 9):
        k.box(rib, (x, 0, 8.0), (0.7, 0.7, 0.5), DARK)
        k.fixture((x, 0, 7.55), (0, 0, -1), 0.8)
    return k.build(True, 3)


def route_arch(lod):
    k = Kit("RouteArch", lod)
    for s in (-1, 1):
        k.truss((s * 13.3, 0, 0), (s * 13.3, 0, 10.4), 0.45, 0.2, 1.4)
        mass(k, hull, s * 13.3, 0, 1.6, 1.8, -1.6, 0.5, PALE, 0.4)
        k.lamp("amber", (s * 13.3, 0, 11.0), (0.6, 0.6, 0.35))
    k.truss((-13.3, 0, 10.4), (13.3, 0, 10.4), 0.45, 0.2, 1.6)
    k.box(rib, (0, 0.3, 8.7), (11, 0.3, 2.0), BLACK, bevel=0.06)
    for x in (-4, 4):
        k.beam(rib, (x, 0.2, 9.6), (x, 0, 10.2), 0.16, tint=DARK)
    return k.build(False)


def arrow_post(lod):
    k = Kit("ArrowPost", lod)
    k.truss((0, 0.4, 0), (0, 0.4, 4.8), 0.3, 0.14, 1.0)
    k.box(rib, (0, 0.12, 3.6), (6.0, 0.24, 2.3), BLACK, bevel=0.06)
    mass(k, hull, 0, 0.4, 1.4, 1.4, -1.2, 0.3, PALE, 0.3)
    for x in (-2.9, 2.9):
        k.lamp("amber", (x, -0.05, 4.9), (0.3, 0.25, 0.3))
    return k.build(False)


def jump_lip(lod):
    """The broken end of a deck: a girder under the break with its docking lights."""
    k = Kit("JumpLip", lod)
    k.box(hull, (0, -0.9, -1.0), (26.6, 1.4, 1.7), MID, bevel=0.15)
    for x in np.linspace(-12.4, 12.4, 9):
        k.box(rib, (x, -0.2, -1.1), (0.5, 0.5, 1.9), DARK)
        k.lamp("amber", (x + 1.4, -0.12, -0.9), (1.1, 0.14, 0.22))
    for x in (-10, 0, 10):
        k.truss((x, -1.6, -1.6), (x, -8, -3.6), 0.4, 0.2, 1.6)
    for x in (-13.5, 13.5):
        k.box(hull, (x, -0.55, 0.4), (0.5, 0.7, 3.4), PALE, bevel=0.1)
        k.lamp("amber", (x, -0.16, 1.1), (0.3, 0.14, 2.0))
        k.lamp("amber", (x - math.copysign(0.27, x), -0.55, 1.1), (0.08, 0.4, 2.0))
    return k.build(False)


def dock_tower(lod):
    """A docking tower beside a jump, its foot far below. -x faces the road."""
    k = Kit("DockTower", lod)
    k.truss((0, 0, -30), (0, 0, 24), 1.6, 0.5, 4)
    mass(k, rib, 0, 0, 4, 4, -90, -30, DARK, 1)
    mass(k, hull, 0, 0, 7, 7, 14, 20, PALE, 2)
    k.windows((-3.6, 0, 18), (0.4, 5, 1.6))
    for z in (2.0, 8.0):
        k.truss((0, 0, z), (-4.5, 0, z), 0.4, 0.18, 1.2)
        k.box(rib, (-4.8, 0, z), (0.8, 2.6, 1.2), MID, bevel=0.1)
        k.lamp("amber", (-5.25, 0, z), (0.14, 2.0, 0.5))
    for z in (24.6, 28.0):
        k.lamp("red" if z > 25 else "amber", (0, 0, z), (1.1, 1.1, 1.1))
    k.pipe(rib, (0, 0, 24), (0, 0, 27.6), 0.25, 6, DARK)
    return k.build(True, 2)


def cargo_pylon(lod):
    """Stacked cargo drums lashed round a post, radius 1."""
    k = Kit("CargoPylon", lod)
    k.turned(rib, (0, 0, 0), (0, 0, 1), [(0, 1.0), (0.28, 1.0), (0.36, 0.8)], 8, DARK)
    for z, tint in ((0.36, PALE), (1.34, MID)):
        k.turned(foil if tint == MID else hull, (0, 0, z), (0, 0, 1), [(0, 0.74), (0.1, 0.86), (0.82, 0.86), (0.92, 0.74)], 12, tint)
        k.turned(rib, (0, 0, z + 0.42), (0, 0, 1), [(0, 0.9), (0.12, 0.9)], 12, BLACK)
    k.turned(rib, (0, 0, 2.3), (0, 0, 1), [(0, 0.45), (0.5, 0.2), (0.9, 0.16)], 8, MID)
    k.lamp("amber", (0, 0, 3.32), (0.4, 0.4, 0.3))
    return k.build(True, 0.8)


def service_drone(lod):
    """A repair drone: a foil-wrapped body, four thruster pods and a warning eye, radius 1."""
    k = Kit("ServiceDrone", lod)
    k.turned(hull, (0, 0, 0.75), (0, 0, 1), [(0, 0.3), (0.3, 0.68), (0.95, 0.68), (1.25, 0.32)], 12, PALE)
    k.turned(foil, (0, 0, 1.15), (0, 0, 1), [(0, 0.72), (0.34, 0.72)], 12, MID)
    for a in range(4):
        x, y = math.cos(a * math.pi / 2 + math.pi / 4), math.sin(a * math.pi / 2 + math.pi / 4)
        k.beam(rib, (x * 0.5, y * 0.5, 1.3), (x * 1.05, y * 1.05, 1.3), 0.14, tint=DARK)
        k.turned(rib, (x * 1.1, y * 1.1, 1.05), (0, 0, 1), [(0, 0.2), (0.5, 0.26)], 8, MID)
        k.lamp("white", (x * 1.1, y * 1.1, 1.0), (0.2, 0.2, 0.08))
    for s in (-1, 1):
        k.lamp("amber", (0, s * 0.7, 1.33), (0.7, 0.08, 0.16))
    k.pipe(rib, (0, 0, 2.0), (0, 0, 2.55), 0.05, 5, DARK)
    k.lamp("red", (0, 0, 2.62), (0.16, 0.16, 0.16))
    return k.build(True, 0.6)


def crate_barrier(lod):
    """Two lashed freight crates left on the deck, radius 1."""
    k = Kit("CrateBarrier", lod)
    for x, y, w, h, mat, tint in ((-0.48, 0.02, 0.98, 1.15, hull, PALE), (0.52, -0.04, 0.92, 0.86, foil, MID)):
        k.box(mat, (x, y, h / 2 + 0.12), (w, 1.1, h), tint, bevel=0.07)
        for dx in (-w / 2 + 0.06, w / 2 - 0.06):
            k.box(rib, (x + dx, y, h / 2 + 0.12), (0.1, 1.18, h + 0.08), BLACK)
        k.lamp("amber", (x, y - 0.56, h * 0.8), (w * 0.6, 0.05, 0.09))
    k.box(rib, (0, 0, 0.06), (2.05, 1.3, 0.12), DARK)
    k.lamp("red", (-0.48, 0, 1.36), (0.2, 0.2, 0.14))
    return k.build(True, 0.8)


MODULES = [
    ("ArcA", arc("ArcA", 11), False),
    ("ArcB", arc("ArcB", 22), False),
    ("ArcC", arc("ArcC", 33), False),
    ("ArcD", arc("ArcD", 44), False),
    ("ArcE", arc("ArcE", 57), False),
    ("Hub", hub, False),
    ("Spoke", spoke, False),
    ("CapShip", cap_ship, False),
    ("MirrorArray", mirror_array, False),
    ("BlockA", block_a, True),
    ("BlockB", block_b, True),
    ("BlockC", block_c, True),
    ("BlockD", block_d, True),
    ("BlockF", bay, True),
    ("BlockG", freighter, True),
    ("BlockH", radiator_fan, True),
    ("BlockI", half_built, True),
    ("Spine", spine, True),
    ("Tower", tower, True),
    ("Tug", tug, False),
    ("Gantry", gantry, True),
    ("Crane", crane, True),
    ("Keel", keel, True),
    ("Mast", mast, True),
    ("Trunk", trunk, True),
    ("Link", link, False),
    ("HangarBay", hangar_bay("HangarBay", False), True),
    ("HangarWindow", hangar_bay("HangarWindow", True), True),
    ("Portal", portal, False),
    ("HydroBay", hydro_bay, True),
    ("GlazeBay", glaze_bay, True),
    ("TubeRing", hoop("TubeRing", 11.0, 3.0), False),
    ("SpokeRing", hoop("SpokeRing", 8.6, 2.4), False),
    ("MouthFrame", mouth_frame, False),
    ("MouthNose", mouth_nose, False),
    ("Stud", stud, False),
    ("Barrier", lambda lod: barrier(lod, 1), True),
    ("BarrierLeft", lambda lod: barrier(lod, -1), True),
    ("Kerb", kerb, False),
    ("StartGate", start_gate, False),
    ("RouteArch", route_arch, False),
    ("ArrowPost", arrow_post, False),
    ("JumpLip", jump_lip, False),
    ("DockTower", dock_tower, False),
    ("CargoPylon", cargo_pylon, False),
    ("ServiceDrone", service_drone, False),
    ("CrateBarrier", crate_barrier, False),
]


def build(glb):
    clear_scene()
    for name, make, far in MODULES:
        make(0)
        if far:
            obj = make(1)
            obj.name = obj.data.name = name + "_far"
    export(glb, export_vertex_color="ACTIVE", export_all_vertex_colors=False)
