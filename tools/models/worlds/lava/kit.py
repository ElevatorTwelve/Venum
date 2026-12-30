"""Cinder Halo's kit: heat shielded track furniture, columnar basalt, lava tubes and the Halo,
a ring shaped heat harvesting citadel that the loop is built through.

Four shared materials for every module, so that they batch. UVs are box projections in metres
over tiling textures; anything that glows maps onto a region of the atlas. Vertex colours tint
and occlude. Built +Y forward, +Z up. See src/view/worlds/lava/kit.ts for the contract.
"""

import math

import numpy as np
from common import Model, clear_scene, export, face_normals, join, material, vertex_occlusion
from mathutils import Euler, Vector

from .textures import ATLAS

basalt = material("ls_basalt", "3a3539", 0.02, 0.8)
shield = material("ls_shield", "7a6f68", 0.18, 0.5)
metal = material("ls_metal", "2a2a30", 0.6, 0.45)
glowing = material("ls_glow", "101012", 0.2, 0.4)

TILE = {"ls_basalt": 8, "ls_shield": 8, "ls_metal": 8}
LIGHT, MID, DARK, BLACK = (1.0, 1.0, 1.0), (0.55, 0.54, 0.56), (0.25, 0.24, 0.27), (0.07, 0.07, 0.08)
SCORCH = (0.5, 0.33, 0.24)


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

    def column(self, x, y, radius, z0, z1, tint=MID, joint=9.0, mat=basalt, lean=(0, 0)):
        """A column of basalt: hexagonal drums, each a little out of line, with chamfered tops."""
        rng = self.rng
        turn = rng.uniform(-0.25, 0.25)
        angles = [turn + i * math.tau / 6 + rng.uniform(-0.16, 0.16) for i in range(6)]
        radii = [radius * rng.uniform(0.86, 1.08) for _ in range(6)]
        slope = rng.uniform(-0.5, 0.5, 2)
        drums = 1 if self.lod else max(1, min(4, int((z1 - z0) / joint + rng.random())))
        cuts = [z0, *sorted(z0 + (z1 - z0) * (i + rng.uniform(-0.25, 0.25)) / drums for i in range(1, drums)), z1]
        for i, (low, high) in enumerate(zip(cuts, cuts[1:])):
            dx, dy = rng.uniform(-0.07, 0.07, 2) * radius if i else (0, 0)
            grow = rng.uniform(0.94, 1.02)

            def ring(z, scale, tilt):
                return [
                    Vector((x + dx + lean[0] * z + math.cos(a) * r * scale * grow, y + dy + lean[1] * z + math.sin(a) * r * scale * grow,
                            z + tilt * (math.cos(a) * r * slope[0] + math.sin(a) * r * slope[1])))
                    for a, r in zip(angles, radii)
                ]

            lip = min(0.45, (high - low) * 0.2)
            sections = [ring(low, 1, 0), ring(high - lip, 1, 1), ring(high, 0.84, 1)]
            shade = rng.uniform(0.82, 1.1)
            self.rings(mat, sections, tuple(c * shade for c in tint))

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


# Track furniture -----------------------------------------------------------------------------


def barrier(lod, side=1):
    """4 m of heat shielded rail. `side` 1 has the road on -X. Chevrons point along +Y."""
    name = "Barrier" if side > 0 else "BarrierLeft"
    k = Kit(name, lod)
    body = [(-0.2, 0), (0.44, 0), (0.44, 0.86), (0.24, 1.16), (-0.05, 1.24), (-0.18, 1.08), (-0.08, 0.9), (-0.1, 0.3), (-0.2, 0.2)]
    if lod:
        k.prism(shield, [(-0.16, 0), (0.44, 0), (0.44, 1.18), (-0.16, 1.18)], -2, 2, MID)
        k.panel("chevron", (-0.17, 0, 0.6), (0, -1, 0), (0, 0, 1), (2.7, 0.5))
        if side < 0:
            mirror(k)
        return k.build(False)
    k.prism(shield, body, -1.95, 1.95, MID, bevel=0.018)
    for y in (-1.9, 1.9):
        k.prism(metal, [(-0.25, 0), (0.48, 0), (0.48, 0.9), (0.27, 1.23), (-0.06, 1.31), (-0.22, 1.12), (-0.13, 0.32), (-0.25, 0.22)], y - 0.09, y + 0.09, MID)
    # The chevron panel, hooded against falling ash.
    k.box(metal, (-0.1, 0, 0.6), (0.08, 2.95, 0.68), BLACK)
    k.panel("chevron", (-0.146, 0, 0.6), (0, -1, 0), (0, 0, 1), (2.8, 0.54))
    k.box(metal, (-0.16, 0, 0.93), (0.18, 3.1, 0.06), DARK, bevel=0.012)
    k.box(metal, (-0.14, 0, 0.29), (0.12, 3.1, 0.05), DARK, bevel=0.012)
    k.lamp("amber", (-0.208, 0, 0.12), (0.02, 0.9, 0.04))
    # Radiator fins behind, a coolant main along the top.
    for i in range(7):
        k.box(metal, (0.56, -1.62 + i * 0.54, 0.55), (0.24, 0.07, 0.82), DARK)
    k.box(metal, (0.45, 0, 0.55), (0.06, 3.7, 0.9), BLACK)
    k.tube(metal, [(0.18, -2, 1.33), (0.18, 2, 1.33)], 0.075, 6, MID)
    for y in (-1.35, 0, 1.35):
        k.box(metal, (0.18, y, 1.26), (0.2, 0.12, 0.1), DARK)
    if side < 0:
        k.project()
        mirror(k)
    return k.build(True, 0.5, project=side > 0)


def rail_open(lod, side=1):
    """4 m of open rail: posts, two tubes and a lit capping, with the drop seen through."""
    k = Kit("RailOpen", lod)
    for y in (-1.95, 0.0):
        k.prism(metal, [(-0.14, 0), (0.22, 0), (0.16, 0.98), (-0.08, 0.98)], y - 0.07, y + 0.07, MID, bevel=0.01)
    k.tube(metal, [(0.02, -2, 0.98), (0.02, 2, 0.98)], 0.085, 8, MID)
    k.tube(metal, [(0.04, -2, 0.52), (0.04, 2, 0.52)], 0.05, 6, DARK)
    k.beam(metal, (0.08, -1.95, 0.05), (0.04, 0, 0.95), 0.05, tint=DARK)
    k.lamp("orange", (-0.075, 0, 0.99), (0.02, 3.4, 0.05))
    k.lamp("amber", (-0.12, -1.95, 0.55), (0.02, 0.07, 0.6))
    if side < 0:
        k.project()
        mirror(k)
    return k.build(False, project=side > 0)


def kerb(lod):
    """4 m of the deck's edge: a slotted heat vent with a dim glow under the grating."""
    k = Kit("Kerb", lod)
    k.box(shield, (0.36, 0, 0.03), (0.16, 4, 0.1), DARK, bevel=0.012)
    k.box(metal, (-0.02, 0, -0.045), (0.6, 4, 0.03), BLACK)
    k.panel("slots", (-0.02, 0, -0.027), (0, -1, 0), (1, 0, 0), (3.9, 0.5))
    k.box(metal, (-0.34, 0, 0.015), (0.06, 4, 0.05), MID, bevel=0.008)
    for i in range(20):
        k.box(metal, (-0.02, -1.9 + i * 0.2, 0.015), (0.58, 0.11, 0.025), DARK)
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


def gate(lod):
    """The start gate: 26 m clear between the legs, 8.3 m under the sign."""
    k = Kit("StartGate", lod)
    for s in (-1, 1):
        x = s * 15.0
        k.prism(shield, [(x - 1.4, 0), (x + 1.8 * 1, 0), (x + 1.1, 11.8), (x - 0.9, 11.8)], -1.3, 1.3, MID, bevel=0.14)
        k.prism(metal, [(x - 1.8, 0), (x + 2.2, 0), (x + 1.7, 1.5), (x - 1.4, 1.5)], -1.8, 1.8, DARK, bevel=0.1)
        # Radiators on the outer face, a lit heat channel on the inner.
        for i in range(16):
            k.box(metal, (x + s * 1.75, 0, 2.2 + i * 0.55), (0.9, 2.2, 0.12), DARK)
        k.box(metal, (x - s * 1.05, -0.9, 5.2), (0.3, 0.5, 7.0), BLACK, bevel=0.04)
        k.lamp("orange", (x - s * 1.22, -0.9, 5.2), (0.04, 0.16, 6.4))
        for z in (2.6, 5.4, 8.2):
            k.box(metal, (x, 0, z), (2.9, 2.85, 0.28), DARK, bevel=0.05)
        k.beam(metal, (x, 0, 11.8), (x, 0, 16.5), 0.3, tint=MID)
        k.beam(metal, (x + s * 0.7, 0, 11.8), (x, 0, 15.0), 0.14, tint=DARK)
        k.lamp("red", (x, 0, 16.6), (0.24, 0.24, 0.24))
        for i in range(2):
            k.tube(metal, [(x + s * 0.5, 0.9 + i * 0.3, 0), (x + s * 0.5, 0.9 + i * 0.3, 11), (x - s * 3, 0.9, 12.2), (0, 0.9, 12.2)], 0.16, 8, BLACK, samples=5)
    truss(k, -15, 15, 10.2, 11.9, 1.5, 20, 0.4, 0.2)
    k.box(metal, (0, -0.72, 9.45), (14.2, 0.2, 1.9), BLACK, bevel=0.04)
    for z in (8.42, 10.5):
        k.box(shield, (0, -0.76, z), (14.6, 0.34, 0.18), MID, bevel=0.03)
    k.lamp("white", (0, -0.6, 8.3), (13.0, 0.12, 0.07))
    for s in (-1, 1):
        for i in range(4):
            x = s * (8.0 + i * 1.45)
            k.box(metal, (x, -0.75, 9.75), (1.0, 0.5, 0.75), DARK, bevel=0.07)
            k.lamp("orange" if i < 2 else "amber", (x, -1.02, 9.75), (0.6, 0.04, 0.42))
            k.beam(metal, (x, -0.7, 10.1), (x, -0.6, 10.4), 0.1, tint=MID)
    return k.build(True, 1.2)


def pier_head(lod):
    """Under the deck: a cross beam clad in shield tiles. Its top meets the deck's underside."""
    k = Kit("PierHead", lod)
    k.box(metal, (0, 0, 3.75), (11.0, 2.0, 0.5), DARK, bevel=0.08)
    k.prism(shield, [(-1.8, 0), (1.8, 0), (5.3, 2.6), (5.3, 3.5), (-5.3, 3.5), (-5.3, 2.6)], -1.25, 1.25, MID, bevel=0.12)
    for s in (-1, 1):
        for i in range(7):
            k.box(metal, (s * (2.6 + i * 0.36), 0, 1.0 + i * 0.27), (0.1, 2.9, 0.9), DARK)
        k.tube(metal, [(s * 0.7, 1.4, 0), (s * 0.8, 1.45, 2.0), (s * 3.4, 1.4, 3.4), (s * 5.4, 1.35, 3.6)], 0.2, 8, SCORCH, samples=6)
    return k.build(True, 2.0)


def pier_shaft(lod):
    """10 m of pier, stackable and scalable in height."""
    k = Kit("PierShaft", lod)
    k.prism(shield, [(-1.3, 0), (1.3, 0), (1.3, 10), (-1.3, 10)], -0.9, 0.9, DARK, bevel=0.2)
    for x in (-1.55, 1.55):
        k.tube(metal, [(x, 0, 0), (x, 0, 10)], 0.34, 10, MID)
    for y in (-1.05, 1.05):
        k.box(metal, (0, y, 5), (1.0, 0.24, 10), DARK, bevel=0.05)
    for z in (0.4, 5.0, 9.6):
        k.box(metal, (0, 0, z), (3.9, 2.5, 0.36), MID, bevel=0.06)
    return k.build(True, 1.5)


# Basalt ---------------------------------------------------------------------------------------


def mound(k, x, y, rx, ry, tall, foot=-6.0, flare=1.3):
    """A heap of broken rock: rings of rough stone closing toward a ragged top."""
    rng = k.rng
    n = 19 if not k.lod else 9
    rough = rng.uniform(0.75, 1.2, n)
    sections = []
    for z, s in ((foot, flare), (tall * 0.18, 1.02), (tall * 0.45, 0.8), (tall * 0.74, 0.66), (tall, 0.42)):
        sections.append([
            Vector((x + math.cos(i * math.tau / n) * rx * s * rough[i] * rng.uniform(0.88, 1.12),
                    y + math.sin(i * math.tau / n) * ry * s * rough[i] * rng.uniform(0.88, 1.12),
                    z + (rng.uniform(-0.16, 0.16) * tall if z > 0 else 0)))
            for i in range(n)
        ])
    k.rings(basalt, sections, MID)


def prism5(k, x, y, out, radius, z0, z1, lean=(0.0, 0.0), tint=MID):
    """One basalt column of a colonnade: five faces and a tilted head, its back against the mass.
    `out` is the way its face looks, in radians."""
    rng = k.rng
    angles = [out + math.radians(a) + rng.uniform(-0.1, 0.1) for a in (-100, -34, 34, 100, 180)]
    radii = [radius * rng.uniform(0.85, 1.15) for _ in range(5)]
    tilt = rng.uniform(-0.45, 0.45, 2)
    ring = lambda z, head: [
        Vector((x + lean[0] * (z - z0) + math.cos(a) * r, y + lean[1] * (z - z0) + math.sin(a) * r,
                z + head * (math.cos(a) * r * tilt[0] + math.sin(a) * r * tilt[1])))
        for a, r in zip(angles, radii)
    ]
    shade = rng.uniform(0.8, 1.15)
    k.rings(basalt, [ring(z0, 0), ring(z1, 1)], tuple(c * shade for c in tint))


def colonnade(k, at, length, z0, top, closed=False):
    """Bundles of fine columns along a path: `at(s)` gives (x, y, facing) at `s` metres. Each
    bundle shares a height, a lean and a setback, so that the wall reads as strata of fans, not
    as a row of towers."""
    rng = k.rng
    s = 0.0
    while s < length - 0.5:
        run = min(length - s, rng.uniform(5.0, 12.0))
        share = rng.uniform(0.66, 1.0) if rng.random() > 0.1 else rng.uniform(0.25, 0.45)
        proud = rng.uniform(-1.3, 1.6)
        fan = rng.uniform(-0.09, 0.09)
        sway = rng.uniform(-0.07, 0.07)
        if k.lod:
            x, y, out = at(s + run / 2)
            prism5(k, x + math.cos(out) * proud, y + math.sin(out) * proud, out, run * 0.55, z0, top(s) * share,
                 (-math.sin(out) * sway, math.cos(out) * sway))
            s += run
            continue
        t = 0.0
        while t < run:
            radius = rng.uniform(0.56, 0.86)
            x, y, out = at(s + t + radius)
            bend = sway + fan * (t / run - 0.5) * 2
            h = z0 + (top(s) * share - z0) * rng.uniform(0.95, 1.05)
            if rng.random() < 0.07:
                h = z0 + (h - z0) * rng.uniform(0.4, 0.8)
            step = proud + rng.uniform(-0.22, 0.22)
            prism5(k, x + math.cos(out) * step, y + math.sin(out) * step, out, radius, z0 - rng.uniform(0, 1.5), h,
                 (-math.sin(out) * bend, math.cos(out) * bend))
            t += radius * 1.66
        s += run + rng.uniform(0, 0.5)


def block(k, centre, size, tint=MID):
    """A broken lump: a box with its corners knocked about and turned every way."""
    rng = k.rng
    turn = euler_(*rng.uniform(-0.5, 0.5, 3))
    c = Vector(centre)
    corners = lambda z: [
        c + turn @ Vector((u * size[0] * rng.uniform(0.55, 1.1), v * size[1] * rng.uniform(0.55, 1.1), z * size[2] * rng.uniform(0.6, 1.15)))
        for u, v in ((-0.5, -0.5), (0.5, -0.5), (0.6, 0.0), (0.5, 0.5), (-0.5, 0.5), (-0.62, 0.0))
    ]
    shade = rng.uniform(0.75, 1.1)
    k.rings(basalt, [corners(-0.5), corners(0.5)], tuple(v * shade for v in tint))


def massif(k, rx, ry, height, tiers=2):
    """A mesa: a talus skirt, one or two colonnades round it and a broken cap over their heads."""
    rng = k.rng
    mound(k, 0, 0, rx * 0.93, ry * 0.93, height * (0.52 if tiers == 1 else 0.64))

    def ring(scale):
        phase = rng.uniform(0, 6.28, 2)

        def at(s):
            a = s / (scale * (rx + ry) / 2)
            wob = scale * (1 + 0.14 * math.sin(3 * a + phase[0]) + 0.08 * math.sin(7 * a + phase[1]))
            x, y = math.cos(a) * rx * wob, math.sin(a) * ry * wob
            return x, y, math.atan2(y / ry**2, x / rx**2)

        return at, math.tau * scale * (rx + ry) / 2

    bands = ((1.04, 0.1, 0.62), (0.76, 0.52, 0.92)) if tiers == 2 else ((1.0, 0.18, 0.86),)
    for scale, low, high in bands:
        at, length = ring(scale)
        phase = rng.uniform(0, 6.28)
        colonnade(k, at, length, height * low, lambda s: height * high * (1 + 0.1 * math.sin(s * 0.13 + phase)), True)
    scale, _, high = bands[-1]
    mound(k, 0, 0, rx * scale * 0.82, ry * scale * 0.82, height * (high + 0.07), foot=height * (high - 0.3), flare=1.06)
    for _ in range(26 if not k.lod else 7):
        a, d = rng.uniform(0, math.tau), rng.uniform(0.45, 1.0) * scale
        size = rng.uniform(1.6, 5.0) * min(1.5, rx / 14)
        block(k, (math.cos(a) * rx * d * 0.62, math.sin(a) * ry * d * 0.62, height * high * rng.uniform(0.82, 0.96)), (size, size, size * rng.uniform(0.5, 0.9)))


def columns_a(lod):
    k = Kit("ColumnsA", lod)
    massif(k, 15, 13, 30)
    return k.build(True, 3.0)


def columns_b(lod):
    """A tall mesa."""
    k = Kit("ColumnsB", lod)
    massif(k, 11, 10, 50)
    return k.build(True, 3.0)


def columns_c(lod):
    """A broad low shelf: an island in the lake."""
    k = Kit("ColumnsC", lod)
    massif(k, 20, 14, 15, tiers=1)
    return k.build(True, 3.0)


def crag(lod):
    """A long sloping shield of rock with a banded cliff near its flat top: what stands far out."""
    k = Kit("Crag", lod)
    rng = k.rng
    n = 23 if not lod else 11
    rough = rng.uniform(0.75, 1.25, n)
    sections = []
    for z, s in ((-6, 1.25), (9, 0.86), (20, 0.6), (30, 0.43), (33, 0.4), (44, 0.33), (45, 0.2)):
        sections.append([
            Vector((math.cos(i * math.tau / n) * 52 * s * rough[i] * rng.uniform(0.92, 1.08),
                    math.sin(i * math.tau / n) * 40 * s * rough[i] * rng.uniform(0.92, 1.08),
                    z + (rng.uniform(-2, 2) if 0 < z < 44 else 0)))
            for i in range(n)
        ])
    k.rings(basalt, sections, MID)
    at = lambda s: (math.cos(s / 20) * 22, math.sin(s / 20) * 17, math.atan2(math.sin(s / 20) / 17, math.cos(s / 20) / 22))
    colonnade(k, at, math.tau * 20, 26, lambda s: 43 + 4 * math.sin(s * 0.11), True)
    return k.build(True, 4.0)


def cliff(name, seed, height):
    def make(lod):
        """96 m of cliff along Y, its face toward -X, in bands: a talus fan, two colonnades of
        bundled columns, and a broken overhanging cap that hides their heads."""
        k = Kit(name, lod)
        rng = k.rng
        phase = rng.uniform(0, 6.28, 4)
        wave = lambda y, a, f, p: a * math.sin(y * f + phase[p])
        count = 20 if not lod else 7

        def ridge(profile, tint=MID):
            sections = []
            for i in range(count + 1):
                y = -48 + i * 96 / count
                lift = 1 + wave(y, 0.13, 0.071, 0) + wave(y, 0.08, 0.19, 1)
                sections.append([
                    Vector((x + (rng.uniform(-1.3, 1.3) if 0 < z < 1 else 0) + wave(y, 1.2, 0.11, 2),
                            y, z * height * (lift if z > 0.3 else 1) * (rng.uniform(0.93, 1.07) if z > 0 else 1) if z >= 0 else z))
                    for x, z in profile
                ])
            k.rings(basalt, sections, tint)

        # Talus, then the mass behind the columns with its ragged crown.
        ridge(((-4, -6), (0.5, 0.06), (6.5, 0.22), (13, 0.2), (15, -6)), DARK)
        ridge(((7.5, -6), (8.5, 0.5), (10.5, 0.62), (11, 0.8), (13.5, 0.93), (17, 0.84), (20, 0.35), (21, -6)))
        for tier, (face, low, high) in enumerate(((6.4, 0.13, 0.6), (9.6, 0.55, 0.86))):
            at = lambda s, face=face: (face + wave(s - 48, 1.6, 0.093, 2 + tier), s - 48, math.pi)
            top = lambda s, high=high: height * high * (1 + wave(s - 48, 0.12, 0.071, 0) + wave(s - 48, 0.07, 0.23, 3))
            colonnade(k, at, 96, height * low, top)
        # The cap: blocks of every size along the lip, some hung out over the columns.
        for _ in range(70 if not lod else 16):
            y = rng.uniform(-47, 47)
            lift = 1 + wave(y, 0.13, 0.071, 0) + wave(y, 0.08, 0.19, 1)
            upper = rng.random() < 0.65
            size = rng.uniform(1.8, 5.5)
            # Bedded in the mass behind, never hung in the air.
            block(k, (rng.uniform(11.8, 14.5) if upper else rng.uniform(8.4, 10), y, height * lift * (rng.uniform(0.74, 0.82) if upper else rng.uniform(0.48, 0.55))),
                  (size, size * rng.uniform(0.8, 1.6), size * rng.uniform(0.4, 0.8)), MID if upper else DARK)
        # A dyke cutting up through it all, and rubble at the foot.
        y = rng.uniform(-30, 30)
        k.rings(basalt, [[Vector((x, y + d + z * 0.35, z)) for x, d in ((3.0, -0.7), (12, -0.9), (12, 0.9), (3.0, 0.7))] for z in (-2, height * 0.8)], DARK)
        for _ in range(26 if not lod else 0):
            size = rng.uniform(1.0, 4.2)
            block(k, (rng.uniform(-2.5, 4), rng.uniform(-47, 47), rng.uniform(0, height * 0.1)), (size, size, size * 0.8), DARK)
        return k.build(True, 3.0)

    return make


def rim(lod):
    """A stretch of the caldera's rim for the horizon, 260 m along X: long slopes and flat tops."""
    k = Kit("Rim", lod)
    rng = k.rng
    count = 26 if not lod else 11
    sections = []
    level = 46.0
    for i in range(count + 1):
        x = -130 + i * 260 / count
        if i % (4 if not lod else 2) == 0:
            level = rng.uniform(24, 68)
        h = level * min(1, (1 - (abs(x) / 134) ** 2) * 2.2) * rng.uniform(0.95, 1.05)
        sections.append([
            Vector((x, y, z))
            for y, z in ((-52, -8), (-24, h * 0.45), (-12, h * 0.62), (-9, h * 0.96), (6, h), (24, h * 0.4), (40, -8))
        ])
    k.rings(basalt, sections, MID)
    return k.build(False)


# Lava tubes -----------------------------------------------------------------------------------


def arch(k, y0, y1, a0, a1, half=17.0, tall=14.5, thick=5.5, steps=22, slices=4, wave=1.1, wild=1.0):
    """A rough shell of rock from angle a0 to a1 (degrees, 0 is the right foot), along Y. Its ends
    wander fore and aft round the arch, so that no two segments meet on a plane."""
    rng = k.rng
    n = max(4, int(steps * (a1 - a0) / 180)) if not k.lod else max(3, int(8 * (a1 - a0) / 180))
    count = slices if not k.lod else 1
    bumps = rng.uniform(-1, 1, (count + 1, n + 1, 2))
    phase = rng.uniform(0, 6.28, 2)
    sections = []
    for j in range(count + 1):
        y = y0 + (y1 - y0) * j / count
        inner, outer = [], []
        for i in range(n + 1):
            t = math.radians(a0 + (a1 - a0) * i / n)
            c, s = math.cos(t), math.sin(t)
            # A tube that collapsed is squarer than a circle.
            sx, sz = math.copysign(abs(c) ** 0.78, c), math.copysign(abs(s) ** 0.72, s)
            out = 1 + max(-0.03, bumps[j][i][0]) * 0.13 * wild
            end = 0 if 0 < j < count else math.sin(5 * t + phase[min(j, 1)]) * wave
            inner.append(Vector((sx * half * out, y + end, sz * tall * out - (2.5 if s < 0.02 else 0))))
            big = thick + bumps[j][i][1] * thick * 0.55
            outer.append(Vector((sx * (half * out + big), y + end, sz * (tall * out + big) - (2.5 if s < 0.02 else 0))))
        sections.append(inner + outer[::-1])
    return k.rings(basalt, sections, MID)


def roof_at(x, half=17.0, tall=14.5):
    return tall * math.sin(math.acos(min(0.99, abs(x) / half) ** (1 / 0.78))) ** 0.72


def seep(k, y0, y1, side):
    """A crack at the wall's foot with lava in it."""
    points = [(side * (16.2 + k.rng.uniform(-0.35, 0.35)), y0 + (y1 - y0) * i / 5, k.rng.uniform(0.15, 1.1)) for i in range(6)]
    part = k.tube(glowing, points, 0.11, 4)
    k._atlas(part, "orange")


def bench(k, side, high=2.2):
    """A shelf of frozen rock along one wall with a little river still running on it."""
    rng = k.rng
    sections = []
    for i in range(5):
        y = -6.6 + i * 3.3
        lip = 13.9 + rng.uniform(0, 0.4)
        sections.append([Vector((side * x, y, z)) for x, z in ((lip, -2.5), (lip + 0.2, high), (lip + 0.7, high + 0.25), (lip + 1.0, high - 0.15), (17.6, high - 0.15), (18.5, -2.5))])
    k.rings(basalt, sections, MID)
    river = k.box(glowing, (side * 15.9, 0, high - 0.08), (1.7, 13.2, 0.05))
    k._atlas(river, "molten")


def curtain(k, count):
    """Frozen drips: thin blades of rock hugging the roof, longest at the sides."""
    rng = k.rng
    for _ in range(count):
        x = rng.uniform(5, 14) * (1 if rng.random() < 0.5 else -1)
        y = rng.uniform(-6, 6)
        top = roof_at(x) + 1.0
        long = min(top - 10.6, rng.uniform(1.0, 3.4))
        if long < 0.6:
            continue
        w = rng.uniform(0.5, 2.2)
        lean = -x * 0.04
        k.rings(basalt, [[Vector((x - 0.5, y - w / 2, top)), Vector((x + 0.5, y - w / 2, top)), Vector((x + 0.3, y + w / 2, top)), Vector((x - 0.3, y + w / 2, top))],
                         [Vector((x + lean - 0.06, y - 0.08, top - long)), Vector((x + lean + 0.06, y - 0.08, top - long)), Vector((x + lean + 0.06, y + 0.08, top - long)), Vector((x + lean - 0.06, y + 0.08, top - long))]], DARK)


def tube_a(lod):
    """12 m of lava tube, closed overhead, with the old flow's shelf along the right wall."""
    k = Kit("TubeA", lod)
    arch(k, -6.8, 6.8, 0, 180)
    if not lod:
        bench(k, 1)
        curtain(k, 6)
        seep(k, -6, 6, -1)
    return k.build(True, 4.0)


def tube_c(lod):
    """A swelling in the tube: wider, higher, ribbed with old tide marks."""
    k = Kit("TubeC", lod)
    arch(k, -6.8, 6.8, 0, 180, half=19.5, tall=17.0, thick=6.0, wave=2.0, wild=1.6)
    if not lod:
        for side in (-1, 1):
            for z in (2.0, 4.8):
                points = [(side * (19.0 - z * 0.1 + k.rng.uniform(-0.3, 0.3)), -6.8 + i * 3.4, z + k.rng.uniform(-0.3, 0.3)) for i in range(5)]
                k.tube(basalt, points, 0.6, 5, MID)
        curtain(k, 10)
        seep(k, -6, 6, 1)
    return k.build(True, 4.0)


def tube_d(lod):
    """A skylight: the roof broken through, its rim ragged."""
    k = Kit("TubeD", lod)
    arch(k, -6.8, 6.8, 0, 66, thick=6.5)
    arch(k, -6.8, 6.8, 112, 180, thick=6.5)
    arch(k, -6.8, -3.4, 66, 112, thick=4.5, steps=40)
    arch(k, 4.0, 6.8, 66, 112, thick=4.0, steps=40)
    if not lod:
        bench(k, -1, 3.0)
        for _ in range(12):
            a = math.radians(k.rng.choice((66, 112)) + k.rng.uniform(-3, 3))
            block(k, (math.cos(a) * 17.6, k.rng.uniform(-3.4, 4.0), math.sin(a) ** 0.72 * 15.6), tuple(k.rng.uniform(0.8, 2.2, 3)), DARK)
    return k.build(True, 4.0)


def tube_b(lod):
    """12 m where the roof and a wall have fallen in, open to the lake."""
    k = Kit("TubeB", lod)
    arch(k, -6.8, 6.8, 52, 180, thick=6.0, wave=2.2)
    if not lod:
        seep(k, -6, 6, -1)
        for _ in range(16):
            size = k.rng.uniform(0.8, 3.6)
            block(k, (k.rng.uniform(15.5, 19), k.rng.uniform(-6, 6), k.rng.uniform(-1.5, 0.6)), (size, size, size * 0.7), MID)
        for _ in range(8):
            a = math.radians(52 + k.rng.uniform(-4, 3))
            block(k, (math.cos(a) * 18.5, k.rng.uniform(-6, 6), math.sin(a) ** 0.72 * 16), tuple(k.rng.uniform(1.0, 3.0, 3)), DARK)
    return k.build(True, 4.0)


def tube_e(lod):
    """Where the works have shored the roof: a steel arch with its lamps, inside the rock."""
    k = Kit("TubeE", lod)
    arch(k, -6.8, 6.8, 0, 180, half=18.0, tall=15.6)
    frame = [(16.6, -2.5), (16.2, 7.0), (12.0, 11.8), (5.0, 13.4), (-5.0, 13.4), (-12.0, 11.8), (-16.2, 7.0), (-16.6, -2.5)]
    for y in (-4.0, 4.0) if not lod else (0.0,):
        for (x0, z0), (x1, z1) in zip(frame, frame[1:]):
            k.beam(shield, (x0, y, z0), (x1, y, z1), 0.7, 0.55, tint=MID)
    if not lod:
        for x, z in frame[1:-1]:
            k.beam(metal, (x, -4, z), (x, 4, z), 0.3, tint=DARK)
        for x in (-12.2, 12.2):
            k.lamp("amber", (x, 0, 11.45), (0.3, 4.5, 0.14))
    return k.build(True, 4.0)


def tube_mouth(lod):
    """The collar at a tube's mouth: a thick broken lip crowned with columns."""
    k = Kit("TubeMouth", lod)
    arch(k, -3.5, 3.5, 0, 180, half=17.4, tall=15.0, thick=10.0, slices=3)
    rng = k.rng
    for i in range(22 if not lod else 9):
        t = math.radians(8 + i * (164 / (21 if not lod else 8)))
        c, s = math.cos(t), math.sin(t)
        x, z = math.copysign(abs(c) ** 0.78, c) * 26, s**0.72 * 23
        k.column(x + rng.uniform(-1, 1), rng.uniform(-2, 2), rng.uniform(2.0, 3.4), max(-4, z - 9), z + rng.uniform(1, 7) * s, MID)
    return k.build(True, 4.0)


# The Halo ---------------------------------------------------------------------------------------

INNER, OUTER = 62.0, 72.0


def arc(k, mat, a0, a1, r0, r1, y0, y1, tint, steps=1, bevel=0.0):
    """A block of the ring between two angles (radians), radii and depths."""
    sections = []
    for i in range(steps + 1):
        a = a0 + (a1 - a0) * i / steps
        c, s = math.cos(a), math.sin(a)
        sections.append([Vector((c * r, y, s * r)) for r, y in ((r0, y0), (r1, y0), (r1, y1), (r0, y1))])
    return k.rings(mat, sections, tint, bevel=bevel)


def pour(part, a0, span):
    """Lay a channel of molten metal along an arc, so that its slag and heat run with it."""
    u0, v0, u1, v1 = ATLAS["molten"]
    p = part.v[part.t]
    a = np.arctan2(p[:, :, 2], p[:, :, 0])
    a = np.clip(((a - a0 + math.pi) % math.tau - math.pi) / span, 0, 1)
    r = np.hypot(p[:, :, 0], p[:, :, 2])
    across = np.clip((r - r.min()) / max(1e-3, r.max() - r.min()), 0, 1) if r.max() - r.min() > 0.5 else (p[:, :, 1] + 3) / 6
    part.uv = np.stack((u0 + (u1 - u0) * (0.02 + 0.96 * a), v0 + (v1 - v0) * (0.05 + 0.9 * across)), 2)
    part.tint = LIGHT


def halo_ring(lod, lit=True):
    """One ring of the citadel, in the XZ plane about the origin, 144 m across. The lit one is the
    Halo itself, thick, with a molten channel unbroken round it; the others are dark structure."""
    k = Kit("HaloRing" if lit else "HaloFrame", lod)
    n = 36 if not lod else 18
    step = math.tau / n
    for i in range(n):
        a = i * step
        deep = 8.0 if lit else 4.0
        arc(k, shield, a + 0.006, a + step - 0.006, INNER + 0.6, OUTER - (0 if i % 3 else -1.2), -deep, deep,
            MID if i % 2 else (0.68, 0.63, 0.6), 2 if not lod else 1, bevel=0.3)
        arc(k, metal, a - step * 0.06, a + step * 0.06, INNER, OUTER + 1.6, -deep - 0.9, deep + 0.9, DARK)
        # One channel of molten metal round both flanks and the inner face, never broken.
        if lit:
            for y0, y1 in ((-deep - 1.0, -deep - 0.85), (deep + 0.85, deep + 1.0)):
                arc(k, glowing, a, a + step, INNER + 0.6, INNER + 4.8, y0, y1, LIGHT, 2)
                pour(k.m.parts[-1], a, step)
            arc(k, glowing, a, a + step, INNER - 0.15, INNER + 0.05, -3.0, 3.0, LIGHT, 2)
            pour(k.m.parts[-1], a, step)
        if i % 3 == 1:
            for y in (-deep - 0.1, deep + 0.1):
                mid = a + step / 2
                r = (INNER + OUTER) / 2
                k.lamp("white", (math.cos(mid) * (r + 1.5), y, math.sin(mid) * (r + 1.5)), (0.5, 0.1, 2.2), pitch=-mid)
        if i % 2 == 0 and not lod:
            for j in range(3):
                b = a + step * (0.25 + 0.25 * j)
                arc(k, metal, b, b + 0.006, OUTER, OUTER + 7.5 - (j % 2) * 1.6, -4.6, 4.6, DARK)
    for y in (-3.2, 3.2):
        points = [(math.cos(i * step) * (OUTER + 3.0), y, math.sin(i * step) * (OUTER + 3.0)) for i in range(n + 1)]
        k.tube(metal, points, 0.9, 8 if not lod else 4, SCORCH)
    for a in (0.0, math.pi / 2, math.pi, -math.pi / 2):
        d = 9.8 if lit else 5.6
        arc(k, shield, a - 0.075, a + 0.075, INNER + 4.4, OUTER + 4.5, -d, d, MID, 2, bevel=0.6)
        for y in (-d - 0.1, d + 0.1):
            k.lamp("amber", (math.cos(a) * (OUTER + 2), y, math.sin(a) * (OUTER + 2)), (1.6, 0.2, 1.6))
    return k.build(True, 6.0)


def halo_span(lod):
    """A tie between the two rings, 88 m along X."""
    k = Kit("HaloSpan", lod)
    truss(k, -44, 44, -2.2, 2.2, 5.0, 11 if not lod else 5, 0.9, 0.45)
    k.tube(metal, [(-44, 0, 0), (44, 0, 0)], 1.1, 8 if not lod else 4, SCORCH)
    for x in (-22, 0, 22):
        k.box(shield, (x, 0, 0), (4.0, 6.0, 5.2), MID, bevel=0.4)
        k.lamp("white", (x, 0, -2.65), (2.4, 0.4, 0.1))
    return k.build(False)


def halo_foot(lod):
    """A buttress from the lava to the ring's underside: 0 to 46 m, the ring along Y."""
    k = Kit("HaloFoot", lod)
    for s in (-1, 1):
        k.prism(shield, [(s * 9, -6), (s * 30, -6), (s * 12, 42), (s * 4, 42)][::s], -7, 7, MID, bevel=0.6)
        for i in range(9):
            z = 2 + i * 4.2
            k.box(metal, (s * (27 - i * 1.75), 0, z), (3.0, 15.0, 0.7), DARK, bevel=0.08)
        k.tube(metal, [(s * 26, -8, -6), (s * 20, -8.4, 14), (s * 8, -8, 38), (s * 3, -7, 45)], 1.3, 8, SCORCH, samples=5)
    k.prism(basalt, [(-34, -10), (34, -10), (27, 4), (-27, 4)], -13, 13, MID, bevel=1.2)
    k.box(metal, (0, 0, 41), (30, 17, 3), DARK, bevel=0.4)
    k.box(metal, (0, 0, 18), (16, 13, 24), DARK, bevel=0.6)
    for y, up in ((-6.6, 1), (6.6, -1)):
        k.panel("slots", (0, y, 16), (up, 0, 0), (0, 0, 1), (12, 7), repeat=1)
    for x in (-13, 13):
        k.lamp("white", (x, -8.7, 40.6), (2.4, 0.2, 0.5))
    return k.build(True, 4.0)


def cool_tower(lod):
    """A cooling tower, 130 m: a waisted shell with ribs, its mouth lit by the heat inside."""
    k = Kit("CoolTower", lod)
    n = 40 if not lod else 16
    profile = [(0, 34), (8, 31.5), (30, 26), (60, 21), (92, 18.5), (112, 19.5), (130, 22.5)]
    k.lathe(shield, (0, 0, 0), (0, 0, 1), profile, n, DARK)
    k.lathe(metal, (0, 0, 0), (0, 0, 1), [(130, 22.5), (130, 21), (116, 18.4)], n, BLACK)
    for z, r in ((8, 31.5), (60, 21), (112, 19.5), (129, 22.4)):
        k.lathe(metal, (0, 0, 0), (0, 0, 1), [(z, r + 0.2), (z, r + 1.6), (z + 2.2, r + 1.4), (z + 2.2, r - 0.2)], n, MID)
    for i in range(16 if not lod else 8):
        a = i * math.tau / (16 if not lod else 8)
        points = [(math.cos(a) * (r + 0.4), math.sin(a) * (r + 0.4), z) for z, r in profile]
        k.tube(metal, points, 0.75, 5 if not lod else 3, DARK)
    # The heat it is bleeding off, seen inside the mouth and through the intakes at the foot.
    disc = k.lathe(glowing, (0, 0, 0), (0, 0, 1), [(117, 18.3), (117.1, 0.5)], n, caps=False)
    k._atlas(disc, "molten")
    for i in range(10 if not lod else 5):
        a = i * math.tau / (10 if not lod else 5) + 0.2
        c, s = math.cos(a), math.sin(a)
        k.panel("slots", (c * 34.2, s * 34.2, 3.4), (-s, c, 0), (-c * 0.3, -s * 0.3, 1), (9, 5), repeat=0.5)
    for a in (0.4, 2.5, 4.6):
        k.lamp("red", (math.cos(a) * 24.4, math.sin(a) * 24.4, 131), (0.9, 0.9, 0.9))
    return k.build(True, 6.0)


def foundry(lod):
    """A block of the works: furnace halls, tanks, stacks and the pipes between them."""
    k = Kit("Foundry", lod)
    k.box(shield, (0, 0, 10), (44, 34, 20), DARK, bevel=1.0)
    k.box(shield, (-8, 3, 27), (22, 22, 16), MID, bevel=0.8)
    k.box(metal, (14, -4, 24), (12, 18, 8), DARK, bevel=0.6)
    for i in range(9):
        k.box(metal, (-22.5, -14 + i * 3.5, 10), (1.6, 0.8, 20), MID)
        k.box(metal, (22.5, -14 + i * 3.5, 10), (1.6, 0.8, 20), MID)
    for x, y, h, r in ((-16, -8, 58, 3.2), (-4, 10, 68, 2.6), (12, 10, 48, 3.8)):
        k.lathe(metal, (x, y, 18), (0, 0, 1), [(0, r * 1.2), (h * 0.7, r), (h, r * 0.9), (h, r * 1.15), (h + 1.6, r * 1.1)], 14 if not lod else 7, DARK)
        k.lamp("red", (x, y - r * 1.2, 18 + h + 1), (0.8, 0.5, 0.8))
    for x, y in ((26, 8), (26, -9)):
        k.lathe(shield, (x, y, 0), (0, 0, 1), [(0, 6), (15, 6), (19, 4), (20.5, 0.3)], 16 if not lod else 8, MID)
    if not lod:
        for z, y in ((21.5, -13), (23.0, 14)):
            k.tube(metal, [(-20, y, z), (8, y, z), (20, y * 0.6, z - 3), (26, y * 0.6, 17)], 1.0, 8, SCORCH, samples=4)
    for s in (-1, 1):
        k.panel("slots", (s * 9, s * 17.1, 7), (s, 0, 0), (0, 0, 1), (14, 8), repeat=1)
        for x in (-15, 4, 16):
            k.lamp("white", (x, s * 17.15, 16.5), (1.8, 0.15, 0.35))
    return k.build(True, 4.0)


def crucible(lod):
    """A ladle of molten metal slung from a gantry, pouring into the lake. Feet at 0."""
    k = Kit("Crucible", lod)
    for s in (-1, 1):
        for y in (-7, 7):
            k.beam(metal, (s * 19, y, 0), (s * 14, y * 0.4, 44), 1.6, tint=MID)
        for z in (12, 24, 36):
            k.beam(metal, (s * (19 - z * 0.114), -7 + z * 0.095, z), (s * (19 - z * 0.114), 7 - z * 0.095, z), 0.7, tint=DARK)
        k.box(shield, (s * 19, 0, 1), (6, 18, 4), DARK, bevel=0.4)
    truss(k, -17, 17, 43, 47, 5.6, 8, 1.1, 0.6)
    k.box(metal, (0, 0, 48.2), (7, 7, 2.4), DARK, bevel=0.3)
    for x in (-5.4, 5.4):
        k.beam(metal, (x * 0.3, 0, 47), (x, 0, 30), 0.45, tint=LIGHT)
    k.lathe(metal, (0, 0, 20), (0, 0, 1), [(0, 2.5), (2, 5.2), (10, 7), (12, 7.4), (12, 6.6), (11, 6.4)], 20 if not lod else 9, SCORCH)
    disc = k.lathe(glowing, (0, 0, 20), (0, 0, 1), [(11.1, 6.45), (11.2, 0.3)], 20 if not lod else 9)
    k._atlas(disc, "molten")
    pour = k.tube(glowing, [(6.8, 0, 31.6), (9.2, 0, 30), (10.4, 0, 22), (10.8, 0, 0)], 0.55, 6, samples=3)
    k._atlas(pour, "molten")
    for x in (-9, 9):
        k.lamp("white", (x, -3, 42.4), (1.2, 0.8, 0.2))
    return k.build(True, 3.0)


# Track structures -------------------------------------------------------------------------------


def loop_rib(lod):
    """A saddle under the deck of the loop, clawed up outside both rails. Deck level is 0."""
    k = Kit("LoopRib", lod)
    k.box(shield, (0, 0, -2.75), (30.4, 1.9, 1.5), MID, bevel=0.2)
    k.box(metal, (0, 0, -3.75), (22, 1.3, 0.6), DARK, bevel=0.1)
    for s in (-1, 1):
        k.prism(shield, [(s * 14.1, -3.4), (s * 16.2, -3.0), (s * 15.4, 1.5), (s * 14.2, 1.7)][::s], -1.1, 1.1, MID, bevel=0.14)
        k.box(metal, (s * 15.9, 0, -1.6), (1.2, 2.6, 2.0), DARK, bevel=0.15)
        # A marker on the tip of each claw, seen from the approach: the loop drawn in light.
        k.lamp("white", (s * 14.75, -1.14, 0.85), (0.34, 0.08, 0.95))
        k.lamp("orange", (s * 14.75, -1.16, -0.55), (0.34, 0.06, 0.7))
        for x in (4.0, 9.0):
            k.beam(metal, (s * x, 0, -3.6), (s * (x + 4), 0, -2.0), 0.4, tint=DARK)
    k.tube(metal, [(-15, 0.6, -3.7), (15, 0.6, -3.7)], 0.3, 8, SCORCH)
    # Keels running on to the next saddle: the belly reads plated and ribbed.
    for x in (-11.0, -4.0, 4.0, 11.0):
        k.beam(metal, (x, -6.6, -2.35), (x, 6.6, -2.35), 0.55, 0.8, tint=MID)
    for x in (-13.6, 13.6):
        k.tube(metal, [(x, -6.6, -2.6), (x, 6.6, -2.6)], 0.34, 6, SCORCH)
    return k.build(True, 1.5)


def roll_cage(lod):
    """29 m of the cage the corkscrew turns inside: a deep hoop with a cold line all round its
    inner face, and six stringers about the road."""
    k = Kit("RollCage", lod)
    n = 24
    step = math.tau / n
    for i in range(n):
        arc(k, shield, i * step, (i + 1) * step, 19.9, 23.4, -1.4, 1.4, MID if i % 2 else DARK)
        arc(k, glowing, i * step, (i + 1) * step, 19.72, 19.9, -0.4, -0.25, LIGHT)
        k._atlas(k.m.parts[-1], "dim" if i % 6 == 5 else "white")
        if i % 4 == 2:
            mid = (i + 0.5) * step
            k.box(metal, (math.cos(mid) * 19.6, 0.7, math.sin(mid) * 19.6), (0.5, 1.0, 2.2), DARK, pitch=-mid)
    for i in range(6):
        a = math.tau * (i + 0.5) / 6
        c, s = math.cos(a), math.sin(a)
        k.beam(metal, (c * 22.4, -14.5, s * 22.4), (c * 22.4, 14.5, s * 22.4), 1.0, tint=MID)
    return k.build(False)


def roll_leg(lod):
    """A forked leg under a cage ring, 40 m from the lava side up to the hoop."""
    k = Kit("RollLeg", lod)
    for s in (-1, 1):
        k.beam(metal, (s * 16, 0, -44), (s * 9, 0, -18.6), 1.5, tint=MID)
        k.beam(metal, (s * 16, 0, -44), (0, 0, -21.5), 0.6, tint=DARK)
    k.box(shield, (0, 0, -21.6), (20, 2.4, 2.0), DARK, bevel=0.2)
    return k.build(False)


def abutment(name, towers):
    def make(lod):
        """Where the deck ends over nothing. Pivot on the road at the edge; the road is on -Y."""
        k = Kit(name, lod)
        deep = 11.0 if towers else 6.0
        side = [(-15.6, -1.9), (15.6, -1.9), (15.6, -3.6), (10, -deep), (-10, -deep), (-15.6, -3.6)]
        k.prism(shield, side, -15 if towers else -9, -0.7, MID, bevel=0.35)
        # The broken face: heat channel, hazard band and torn coolant mains.
        k.panel("hazard", (0, -0.66, -2.75), (-1, 0, 0), (0, 0, 1), (28, 1.0), repeat=1)
        k.lamp("orange", (0, -0.66, -4.1), (20, 0.06, 0.22))
        rng = k.rng
        for i in range(12):
            x = -11 + i * 2 + rng.uniform(-0.4, 0.4)
            z = rng.uniform(-deep + 1, -4.8)
            k.tube(metal, [(x, -1, z), (x + rng.uniform(-0.5, 0.5), rng.uniform(0.2, 1.8), z - rng.uniform(0, 1.2))], rng.uniform(0.12, 0.34), 6, SCORCH)
        if towers:
            # The torn end: plates folded down off the lip, girders bent into the void and slag
            # still running off them.
            for i in range(8):
                x = -12.2 + i * 3.5 + rng.uniform(-0.6, 0.6)
                long = rng.uniform(1.4, 3.6)
                droop = rng.uniform(0.5, 1.15)
                c = (x, -0.6 + math.cos(droop) * long / 2, -0.55 - math.sin(droop) * long / 2)
                k.box(shield if i % 3 else metal, c, (rng.uniform(1.4, 3.0), long, 0.22), SCORCH if i % 2 else DARK, bevel=0.04, roll=-droop, yaw=rng.uniform(-0.25, 0.25))
            for i in range(5):
                x = -10 + i * 5 + rng.uniform(-1, 1)
                z = rng.uniform(-3.4, -1.9)
                elbow = (x + rng.uniform(-0.5, 0.5), rng.uniform(0.6, 1.6), z - rng.uniform(0.1, 0.7))
                tip = (elbow[0] + rng.uniform(-1.4, 1.4), elbow[1] + rng.uniform(0.5, 2.2), elbow[2] - rng.uniform(1.0, 3.2))
                k.beam(metal, (x, -1.2, z), elbow, 0.5, 0.36, tint=DARK)
                k.beam(metal, elbow, tip, 0.42, 0.3, tint=SCORCH)
                drip = k.tube(glowing, [tip, (tip[0], tip[1] + 0.05, tip[2] - rng.uniform(1.2, 3.5))], 0.07, 4)
                k._atlas(drip, "molten")
            for i in range(14):
                x = -13 + i * 2 + rng.uniform(-0.6, 0.6)
                slag = k.box(glowing, (x, -0.66, -1.9 - rng.uniform(0.0, 0.9)), (rng.uniform(0.2, 0.8), 0.1, rng.uniform(0.15, 0.9)))
                k._atlas(slag, "molten" if i % 3 else "orange")
        for s in (-1, 1):
            for i in range(10):
                k.box(metal, (s * 16.0, -2 - i * 1.1, -4.0), (1.0, 0.18, 3.6), DARK)
            if not towers:
                k.lamp("amber", (s * 14.9, -0.8, 0.4), (0.5, 0.3, 0.5))
                k.beam(metal, (s * 14.9, -1, -2.2), (s * 14.9, -0.8, 0.2), 0.3, tint=MID)
                continue
            x = s * 19.5
            k.prism(shield, [(x - 2.3, -16), (x + 2.3, -16), (x + 1.2, 20), (x - 1.2, 20)], -6.5, -1.6, MID, bevel=0.4)
            for z in (-6, 1, 8, 15):
                k.box(metal, (x, -4.05, z), (4.6, 5.4, 0.5), DARK, bevel=0.08)
            k.box(metal, (x, -4.0, 21.4), (3.4, 3.4, 2.6), DARK, bevel=0.3)
            for y in (-5.75, -2.25):
                k.lamp("orange", (x, y, 21.4), (2.0, 0.1, 1.2))
            k.lamp("amber", (x - s * 1.72, -4.0, 9.0), (0.1, 0.5, 14.0))
            # Seen from the approach, on either bank: two uprights of light that frame the leap.
            for y in (-6.62, -1.48):
                for i in range(6):
                    k.lamp("amber", (x, y, 1.6 + i * 2.7), (0.75 - i * 0.05, 0.12, 1.5))
            k.beam(metal, (x, -4, 23), (x, -4, 29), 0.35, tint=MID)
            k.lamp("red", (x, -4, 29.1), (0.45, 0.45, 0.45))
            k.beam(metal, (x, -4, 19), (s * 15.5, -13, -2.5), 0.3, tint=BLACK)
            k.beam(metal, (s * 15.4, -3, -3), (x, -3, -3), 1.1, tint=DARK)
        return k.build(True, 2.0)

    return make


def pylon(lod):
    """A beacon on an island between the two roads of a fork."""
    k = Kit("ForkPylon", lod)
    for i in range(7):
        a = i * math.tau / 6
        r = 0 if i == 6 else 2.4
        k.column(math.cos(a) * r, math.sin(a) * r, 1.5, -4, k.rng.uniform(4, 9) if i < 6 else 12, joint=6)
    k.prism(shield, [(-0.9, 10), (0.9, 10), (0.45, 34), (-0.45, 34)], -0.7, 0.7, MID, bevel=0.12)
    for z in (18, 25, 32):
        k.box(metal, (0, 0, z), (2.4, 2.0, 0.3), DARK, bevel=0.04)
    k.lamp("white", (0, -0.78, 28.5), (0.3, 0.08, 6.0))
    k.lamp("white", (0, 0.78, 28.5), (0.3, 0.08, 6.0))
    k.lamp("red", (0, 0, 34.4), (0.5, 0.5, 0.5))
    return k.build(True, 1.5)


def flood(lod):
    """A work lamp: a hooded head on a short arm below its pivot, lens down."""
    k = Kit("Flood", lod)
    k.beam(metal, (0, 0, 0), (0, 0, -0.5), 0.12, tint=MID)
    k.box(metal, (0, 0, -0.62), (1.1, 0.6, 0.3), DARK, bevel=0.06)
    k.lamp("white", (0, 0, -0.79), (0.85, 0.4, 0.05))
    return k.build(False)


def post(lod):
    """A warning post at the slick glass: banded, with an amber head."""
    k = Kit("Post", lod)
    k.box(shield, (0, 0, 1.4), (0.5, 0.5, 2.8), MID, bevel=0.06)
    for z in (0.7, 1.4, 2.1):
        k.box(metal, (0, 0, z), (0.56, 0.56, 0.22), BLACK)
    k.box(metal, (0, 0, 3.0), (0.8, 0.8, 0.4), DARK, bevel=0.05)
    k.lamp("amber", (0, 0, 3.32), (0.5, 0.5, 0.24))
    k.panel("hazard", (0, -0.29, 1.9), (1, 0, 0), (0, 0, 1), (0.46, 0.9), repeat=0.2)
    return k.build(False)


def boulder(lod):
    """A rock just down, split open on a molten core, with its spill and scorch round it. Built
    at radius 1 for the engine's obstacle hook: foot at the origin."""
    k = Kit("Boulder", lod)
    rng = k.rng
    for side in (-1, 1):
        k.column(side * 0.46, 0, 0.36, 0, 2.5 if side < 0 else 2.1, MID, joint=1.2, lean=(side * 0.03, 0.02))
        for y in (-0.46, 0.46):
            k.column(side * 0.4, y, 0.31, 0, rng.uniform(1.3, 2.2), MID, joint=1.1, lean=(side * 0.04, y * 0.08))
    core = k.lathe(glowing, (0, 0, 0), (0, 0, 1), [(0, 0.55), (0.6, 0.46), (1.15, 0.26), (1.45, 0.02)], 7)
    k._atlas(core, "molten")
    for i in range(7):
        a = i * math.tau / 7 + 0.3
        d = rng.uniform(0.62, 0.72)
        spill = k.lathe(glowing, (math.cos(a) * d, math.sin(a) * d, 0), (0, 0, 1), [(0.02, rng.uniform(0.14, 0.2)), (0.07, 0.03)], 6)
        k._atlas(spill, "molten" if i % 2 else "orange")
    k.lathe(metal, (0, 0, 0), (0, 0, 1), [(0.006, 0.98), (0.012, 0.6)], 14, BLACK)
    for _ in range(9):
        a = rng.uniform(0, math.tau)
        block(k, (math.cos(a) * 0.76, math.sin(a) * 0.76, 0.08), tuple(rng.uniform(0.12, 0.22, 3)), DARK)
    return k.build(False)


def bollard(lod):
    """A cast bollard of the works: dark, ribbed, one amber band and a small lamp."""
    k = Kit("Bollard", lod)
    k.lathe(metal, (0, 0, 0), (0, 0, 1), [(0, 1.0), (0.3, 1.0), (0.45, 0.8), (2.9, 0.6), (3.1, 0.72), (3.45, 0.66), (3.7, 0.2)], 12, MID, caps=True)
    for z in (0.95, 2.45):
        k.lathe(shield, (0, 0, 0), (0, 0, 1), [(z, 0.82), (z + 0.22, 0.82)], 12, DARK, caps=True)
    band = k.lathe(glowing, (0, 0, 0), (0, 0, 1), [(1.75, 0.745), (2.05, 0.73)], 12)
    k._atlas(band, "amber")
    for i in range(4):
        a = i * math.tau / 4
        k.beam(shield, (math.cos(a) * 0.95, math.sin(a) * 0.95, 0.1), (math.cos(a) * 0.58, math.sin(a) * 0.58, 2.8), 0.14, tint=MID)
    k.lamp("red", (0, 0, 3.78), (0.22, 0.22, 0.16))
    return k.build(False)


def work_drone(lod):
    """A survey drone: an armoured body on two ducts, two cold lamps and a small red strobe.
    Hovers with its middle 1.7 up."""
    k = Kit("WorkDrone", lod)
    k.lathe(shield, (0, 0, 1.7), (0, 0, 1), [(-0.55, 0.2), (-0.35, 0.55), (0.25, 0.6), (0.55, 0.2)], 10, MID, caps=True)
    k.beam(metal, (-0.95, 0, 1.7), (0.95, 0, 1.7), 0.2, tint=MID)
    for x in (-0.68, 0.68):
        k.lathe(metal, (x, 0, 1.62), (0, 0, 1), [(-0.1, 0.24), (-0.1, 0.32), (0.18, 0.32), (0.18, 0.24)], 12, DARK)
        glow = k.lathe(glowing, (x, 0, 1.55), (0, 0, 1), [(0, 0.22), (0.01, 0.04)], 10)
        k._atlas(glow, "orange")
    for x in (-0.28, 0.28):
        k.lamp("white", (x, -0.6, 1.7), (0.2, 0.08, 0.16))
    k.beam(metal, (0, 0, 2.2), (0, 0, 2.75), 0.07, tint=LIGHT)
    k.lamp("red", (0, 0, 2.82), (0.14, 0.14, 0.14))
    return k.build(False)


def skid(lod):
    """A low barrier left by the works: a ballasted skid with a hazard face."""
    k = Kit("Skid", lod)
    k.box(shield, (0, 0, 0.75), (1.95, 0.5, 1.2), DARK, bevel=0.08)
    k.panel("hazard", (0, -0.26, 0.85), (1, 0, 0), (0, 0, 1), (1.7, 0.6), repeat=0.3)
    for x in (-0.82, 0.82):
        k.box(metal, (x, 0, 0.75), (0.2, 0.7, 1.6), MID, bevel=0.04)
        k.box(metal, (x, 0, 0.08), (0.36, 1.2, 0.16), DARK, bevel=0.03)
        k.lamp("amber", (x, 0, 1.66), (0.16, 0.16, 0.14))
    return k.build(False)


def route_arch(lod):
    """The works' gantry over the road, for BOOST and ALT ROUTE boards: posts at |x| = 13.3, the
    board's place at 8.6 to 8.9 up, clear below 7.4."""
    k = Kit("RouteArch", lod)
    for s in (-1, 1):
        x = s * 14.1
        k.prism(shield, [(x - 0.75, 0), (x + 0.75, 0), (x + 0.45, 10.6), (x - 0.45, 10.6)], -0.6, 0.6, MID, bevel=0.1)
        k.box(metal, (x, 0, 0.4), (2.0, 1.7, 0.8), DARK, bevel=0.12)
        k.lamp("orange", (x - s * 0.66, -0.35, 4.4), (0.06, 0.12, 5.6))
        k.beam(metal, (x, 0, 7.6), (s * 10.5, 0, 10.0), 0.3, tint=DARK)
        k.lamp("red", (x, 0, 10.85), (0.24, 0.24, 0.24))
    truss(k, -14.1, 14.1, 10.1, 11.0, 0.8, 16, 0.26, 0.14)
    k.box(metal, (0, 0.25, 10.0), (24, 0.3, 0.3), MID)
    return k.build(True, 1.0)


def arrow_post(lod):
    """A mast for the fork's arrow board: the arrow plane at 3.6 up."""
    k = Kit("ArrowPost", lod)
    k.beam(metal, (0, 0.25, -3), (0, 0.25, 3.0), 0.4, tint=MID)
    k.box(shield, (0, 0.14, 3.6), (6.1, 0.24, 2.3), DARK, bevel=0.06)
    for x in (-2.8, 2.8):
        k.lamp("white", (x, -0.02, 4.85), (0.4, 0.12, 0.1))
    return k.build(False)


def jump_lip(lod):
    """A heat shielded lip at either end of a jump, 26.6 wide: pivot on the break, the solid
    side toward Blender -Y. A lit edge, and a short post each side."""
    k = Kit("JumpLip", lod)
    k.box(shield, (0, -0.95, 0.03), (26.0, 1.7, 0.14), MID, bevel=0.04)
    for i in range(13):
        k.box(metal, (-12 + i * 2, -1.0, 0.11), (0.3, 1.5, 0.04), DARK)
    k.lamp("orange", (0, -0.1, 0.14), (27.0, 0.22, 0.08))
    k.lamp("orange", (0, -0.06, -1.5), (26.0, 0.1, 0.12))
    for s in (-1, 1):
        x = s * 13.8
        k.prism(shield, [(x - 0.4, -2), (x + 0.4, -2), (x + 0.22, 2.8), (x - 0.22, 2.8)], -0.9, -0.1, MID, bevel=0.06)
        k.lamp("amber", (x, -0.93, 1.6), (0.18, 0.05, 1.8))
        k.lamp("amber", (x, -0.5, 2.95), (0.4, 0.4, 0.22))
    return k.build(False)


def fork_prow(lod):
    """The mass the two roads part round: a ridge of rock that widens and climbs from the nose.
    Its right face, toward the high road, carries cold lamps; its left is lit molten."""
    k = Kit("ForkProw", lod)
    rng = k.rng
    sections = []
    for i in range(9):
        y = i * 3.0
        c, half = 0.145 * y, 0.5 * (1.5 + 0.29 * y)
        h = (2.5 + 6.5 * (i / 8) ** 0.8) * rng.uniform(0.75, 1.15)
        jitter = lambda: rng.uniform(-0.3, 0.1)
        sections.append([
            Vector((c - half, y, -8)), Vector((c - half * (0.95 + jitter() * 0.2), y, h * 0.45)),
            Vector((c - half * 0.45, y, h * rng.uniform(0.8, 1.0))), Vector((c + jitter(), y, h * rng.uniform(1.0, 1.2))),
            Vector((c + half * 0.45, y, h * rng.uniform(0.8, 1.0))), Vector((c + half * (0.95 + jitter() * 0.2), y, h * 0.45)),
            Vector((c + half, y, -8)),
        ])
    k.rings(basalt, sections, MID)
    # Columns standing out of both faces and a broken crown, so that it is rock and not a slab.
    for i in range(36):
        y = 2.0 + i * 0.62
        c, half = 0.145 * y, 0.5 * (1.5 + 0.29 * y)
        h = (2.5 + 6.5 * (y / 24) ** 0.8)
        for side in (-1, 1):
            prism5(k, c + side * (half - 0.55), y + rng.uniform(-0.2, 0.2), 0 if side > 0 else math.pi, rng.uniform(0.4, 0.62), -4, h * rng.uniform(0.55, 1.2))
    for i in range(20):
        y = rng.uniform(4, 23)
        size = rng.uniform(0.8, 2.6)
        block(k, (0.145 * y + rng.uniform(-1, 1), y, (2.5 + 6.5 * (y / 24) ** 0.8) * rng.uniform(0.8, 1.05)), (size, size, size * 0.7), MID)
    # A blade of white at the very nose, and a light line along each face.
    k.box(shield, (0, -0.3, 2.2), (0.9, 0.7, 4.4), MID, bevel=0.12)
    k.lamp("white", (0, -0.68, 2.6), (0.2, 0.06, 3.4))
    for i in range(7):
        y = 1.5 + i * 3.0
        c, half = 0.145 * y, 0.5 * (1.5 + 0.29 * y)
        k.lamp("white", (c + half - 0.02, y, 1.9), (0.12, 1.7, 0.3))
        k.lamp("orange", (c - half + 0.02, y, 1.9), (0.12, 1.7, 0.3))
    return k.build(False)


def lamp_post(lod):
    """A work lamp on a mast beside the high road: its head reaches in from +X."""
    k = Kit("LampPost", lod)
    k.beam(metal, (0, 0, -3), (0, 0, 7.2), 0.32, tint=MID)
    k.beam(metal, (0, 0, 7.0), (-1.8, 0, 7.4), 0.2, tint=MID)
    k.box(metal, (-1.9, 0, 7.3), (0.9, 1.3, 0.34), DARK, bevel=0.06)
    k.lamp("white", (-1.9, 0, 7.1), (0.7, 1.05, 0.06))
    k.lamp("white", (0, -0.18, 5.2), (0.12, 0.06, 2.2))
    return k.build(False)


def slick_board(lod):
    """The warning ahead of the glass: a lit hazard board with three bars, on a mast."""
    k = Kit("SlickBoard", lod)
    k.beam(metal, (0, 0, -3), (0, 0, 5.2), 0.36, tint=MID)
    k.box(metal, (0, 0.1, 6.0), (5.0, 0.3, 2.4), BLACK, bevel=0.06)
    k.panel("hazard", (0, -0.07, 5.35), (1, 0, 0), (0, 0, 1), (4.7, 0.9), repeat=0.45)
    for x in (-1.5, 0, 1.5):
        k.lamp("amber", (x, -0.08, 6.55), (1.1, 0.05, 0.8), roll=0.3)
    return k.build(False)


def shard(lod):
    """Broken glass thrown up at the edge of the vitrified patch, under a third of a metre."""
    k = Kit("Shard", lod)
    rng = k.rng
    for i in range(7):
        y = -1.4 + i * 0.46
        x, h = rng.uniform(-0.18, 0.18), rng.uniform(0.12, 0.34)
        k.rings(metal, [[Vector((x - 0.22, y - 0.25, 0)), Vector((x + 0.22, y - 0.2, 0)), Vector((x + 0.14, y + 0.25, 0)), Vector((x - 0.2, y + 0.2, 0))],
                        [Vector((x + rng.uniform(-0.1, 0.1) + dx, y + dy, h)) for dx, dy in ((-0.02, -0.03), (0.03, -0.02), (0.02, 0.03), (-0.03, 0.02))]], LIGHT)
    k.lamp("amber", (0, 0, 0.035), (0.14, 2.9, 0.05))
    return k.build(False)


def crack(lod):
    """A fissure on a shelf of rock with the heat showing: what glows inside the secret way."""
    k = Kit("Crack", lod)
    rng = k.rng
    block(k, (0, 0, -0.6), (2.6, 4.0, 1.4), DARK)
    points = [(rng.uniform(-0.5, 0.5), -1.9 + i * 0.76, rng.uniform(0.1, 0.35)) for i in range(6)]
    part = k.tube(glowing, points, 0.17, 4)
    k._atlas(part, "molten")
    return k.build(False)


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
    ("RailOpen", rail_open, False),
    ("RailOpenLeft", lambda lod: rail_open(lod, -1), False),
    ("StartGate", gate, False),
    ("PierHead", pier_head, False),
    ("PierShaft", pier_shaft, False),
    ("ColumnsA", columns_a, True),
    ("ColumnsB", columns_b, True),
    ("ColumnsC", columns_c, True),
    ("Crag", crag, True),
    ("CliffA", cliff("CliffA", 1, 46), True),
    ("CliffB", cliff("CliffB", 2, 62), True),
    ("Rim", rim, True),
    ("TubeA", tube_a, True),
    ("TubeB", tube_b, True),
    ("TubeC", tube_c, True),
    ("TubeD", tube_d, True),
    ("TubeE", tube_e, True),
    ("TubeMouth", tube_mouth, True),
    ("HaloRing", halo_ring, True),
    ("HaloFrame", lambda lod: halo_ring(lod, False), True),
    ("HaloSpan", halo_span, False),
    ("HaloFoot", halo_foot, False),
    ("CoolTower", cool_tower, True),
    ("Foundry", foundry, True),
    ("Crucible", crucible, False),
    ("LoopRib", loop_rib, False),
    ("RollCage", roll_cage, False),
    ("RollLeg", roll_leg, False),
    ("GapAbutment", abutment("GapAbutment", True), False),
    ("JumpAbutment", abutment("JumpAbutment", False), False),
    ("ForkPylon", pylon, False),
    ("Flood", flood, False),
    ("Post", post, False),
    ("Boulder", boulder, False),
    ("ForkProw", fork_prow, False),
    ("Bollard", bollard, False),
    ("WorkDrone", work_drone, False),
    ("Skid", skid, False),
    ("RouteArch", route_arch, False),
    ("ArrowPost", arrow_post, False),
    ("JumpLip", jump_lip, False),
    ("LampPost", lamp_post, False),
    ("SlickBoard", slick_board, False),
    ("Shard", shard, False),
    ("Crack", crack, False),
    ("ls_deck", carrier("ls_deck"), False),
    ("ls_crust", carrier("ls_crust"), False),
    ("ls_slick", carrier("ls_slick"), False),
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
