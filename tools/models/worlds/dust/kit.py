"""Redwall Switchbacks' kit: a strip mine on a red mesa. Track furniture of dusty plate,
sandstone in eight forms, and the machines: a bucket wheel excavator, a walking dragline, lamp
masts, conveyors and haul trucks.

Three shared materials, so that modules batch. UVs are box projections in metres over tiling
textures; anything that glows maps onto a region of the atlas. Vertex colours tint, occlude and
lay dust on what faces up. Built +Y forward, +Z up. See src/view/worlds/dust/kit.ts.
"""

import math

import numpy as np
from common import Model, clear_scene, export, face_normals, join, material, vertex_occlusion
from mathutils import Vector
from tex import noise3

from .textures import ATLAS

steel = material("rw_steel", "8a7a70", 0.5, 0.5)
rock = material("rw_rock", "7a4434", 0.0, 0.9)
glowing = material("rw_glow", "101012", 0.2, 0.4)

TILE = {"rw_steel": 8, "rw_rock": 12}
# On the giants a plate is many metres: at the small size their sides read as brickwork.
BIG = {"Excavator": 56, "Dragline": 56, "Bridge": 56, "HaulTruck": 34}
# Weathered nearly black, for what stands against the sky.
SOOT = (0.34, 0.25, 0.19)
LIGHT, MID, DARK, BLACK = (1.0, 1.0, 1.0), (0.55, 0.53, 0.52), (0.26, 0.24, 0.24), (0.08, 0.075, 0.075)
# Old mine paint, a tired ochre, on the machines.
PAINT = (0.82, 0.6, 0.34)
DUSTY = np.array((1.5, 1.05, 0.8))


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

    def lathe(self, mat, origin, axis, profile, n, tint=LIGHT, caps=True):
        return self._done(self.m.lathe("l", mat, origin, axis, profile, n, caps), tint)

    def truss(self, a, b, wide, high, bays, chord, brace, tint=PAINT, end=1.0):
        """A four chord lattice from `a` to `b`, `end` times as large in section at `b`."""
        a, b = Vector(a), Vector(b)
        d = (b - a).normalized()
        u = d.cross(Vector((0, 0, 1))).normalized() if abs(d.z) < 0.99 else Vector((1, 0, 0))
        v = d.cross(u)
        if v.z < 0:
            v = -v

        def corners(t):
            s = 1 + (end - 1) * t
            p = a.lerp(b, t)
            return [p + u * (x * wide / 2 * s) + v * (y * high / 2 * s) for x, y in ((-1, -1), (1, -1), (1, 1), (-1, 1))]

        for p, q in zip(corners(0), corners(1)):
            self.beam(steel, p, q, chord, tint=tint)
        for i in range(bays + 1):
            here = corners(i / bays)
            for k in range(4):
                self.beam(steel, here[k], here[(k + 1) % 4], brace, tint=tint)
            if i == bays or self.lod:
                continue
            there = corners((i + 1) / bays)
            for k in range(4):
                first, second = (k, (k + 1) % 4) if i % 2 else ((k + 1) % 4, k)
                self.beam(steel, here[first], there[second], brace, tint=tint)

    def _atlas(self, part, region):
        u0, v0, u1, v1 = ATLAS[region]
        part.uv = np.tile(np.array(((u0 + u1) / 2, (v0 + v1) / 2)), (len(part.t), 3, 1))
        part.tint = LIGHT
        return part

    def lamp(self, region, centre, size, **turn):
        """A glowing block of one colour."""
        return self._atlas(self.m.box("g", glowing, centre, size, **turn), region)

    def panel(self, region, centre, right, up, size, repeat=1.0, offset=0.0):
        """A quad showing an atlas region, facing right x up."""
        c, r, u = Vector(centre), Vector(right).normalized(), Vector(up).normalized()
        w, h = size[0] / 2, size[1] / 2
        quad = [c - r * w - u * h, c + r * w - u * h, c + r * w + u * h, c - r * w + u * h]
        part = self.m.add("sg", glowing, quad, [(0, 1, 2, 3)])
        u0, v0, u1, v1 = ATLAS[region]
        at = np.array([[(v - quad[0]).dot(r) / (2 * w), (v - quad[0]).dot(u) / (2 * h)] for v in map(Vector, part.v)])
        inset = np.array((2 / 1024, 2 / 1024))
        uv = at * (np.array((u1 - u0, v1 - v0)) - 2 * inset) * (repeat, 1) + (u0 + offset, v0) + inset
        part.uv = uv[part.t]
        # add() may turn a lone quad around; put its face back to the front.
        n, _ = face_normals(part.v, part.t)
        front = np.array(r.cross(u))
        for f in np.nonzero(n @ front < 0)[0]:
            part.t[f] = part.t[f][::-1]
            part.uv[f] = part.uv[f][::-1]
        part.tint = LIGHT
        return part

    def lamp_box(self, centre, facing, size=(0.9, 0.55), region="white"):
        """A floodlight: a dark housing with its bright face toward `facing`."""
        c, f = Vector(centre), Vector(facing).normalized()
        u = f.cross(Vector((0, 0, 1))).normalized() if abs(f.z) < 0.99 else Vector((1, 0, 0))
        v = u.cross(f)
        w, h = size[0] / 2, size[1] / 2
        back = [c - f * 0.35 + u * x * 0.7 + v * y * 0.7 for x, y in ((-w, -h), (w, -h), (w, h), (-w, h))]
        front = [c + u * x + v * y for x, y in ((-w, -h), (w, -h), (w, h), (-w, h))]
        self.rings(steel, [back, front], BLACK)
        self.panel(region, c + f * 0.02, u, v, (size[0] * 0.86, size[1] * 0.82))

    def project(self):
        for part in self.m.parts:
            if part.mat == glowing:
                continue
            tile = BIG.get(self.name, TILE[part.mat.name]) if part.mat == steel else TILE[part.mat.name]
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

    def build(self, occlude=True, reach=2.0, dust=True):
        if not any(hasattr(p, "uv") for p in self.m.parts if p.mat != glowing):
            self.project()
        shade = vertex_occlusion(self.m, reach=reach, strength=0.7) if occlude and self.lod == 0 else None

        def colour(part):
            return shade(part) if shade and part.mat != glowing else np.ones((len(part.t), 3))

        obj = join(self.m, self.name, None, occlusion=colour)
        data = obj.data.color_attributes["AO"].data
        rgba = np.empty(len(data) * 4, np.float32)
        data.foreach_get("color", rgba)
        tint = []
        for part in self.m.parts:
            own = np.tile(np.array(part.tint, np.float32), (len(part.t), 1))
            if dust and part.mat != glowing:
                n, _ = face_normals(part.v, part.t)
                up = np.clip((n[:, 2] - 0.45) * 2.2, 0, 1)[:, None]
                own = own * (1 + (DUSTY - 1) * up) + up * np.array((0.06, 0.02, 0.0))
            tint.append(np.repeat(own, 3, axis=0))
        rgba.reshape(-1, 4)[:, :3] *= np.concatenate(tint)
        data.foreach_set("color", np.clip(rgba, 0, 1))
        print(self.name, len(obj.data.polygons), "triangles")
        return obj


def mirror(k):
    for part in k.m.parts:
        part.v[:, 0] *= -1
        part.t = part.t[:, ::-1].copy()
        if hasattr(part, "uv"):
            part.uv = part.uv[:, ::-1].copy()


# Sandstone -----------------------------------------------------------------------------------


def mesa(k, cx, cy, rx, ry, height, seed, sides=34, apron=0.4, clefts=3, broken=True, lean=(0.0, 0.0), dip=0.0,
         crest=0.12, foot=-3.0, tint=LIGHT):
    """One closed mass of sandstone in three parts: a talus apron at about 35 degrees, a stepped
    middle and a sheer cap. Its clefts run the full height, a corner may have fallen, and the
    beds are anything from thin to ten times as thick. The far form keeps every vertex of the
    outline and drops only the bed lines."""
    rng = np.random.default_rng(seed)
    a = (np.arange(sides) + rng.uniform(-0.35, 0.35, sides)) * math.tau / sides
    # The plan: two or three unequal lobes, roughened.
    plan = 1 + 0.22 * np.sin(a * 2 + rng.uniform(0, 6)) + 0.14 * np.sin(a * 3 + rng.uniform(0, 6)) + rng.uniform(-0.09, 0.09, sides)
    tops = 1 + crest * np.sin(a * 2 + rng.uniform(0, 6)) + rng.uniform(-crest, crest * 0.5, sides) * 0.7
    cut = np.zeros(sides)
    for i in rng.choice(sides, clefts, replace=False):
        cut[i] = rng.uniform(0.28, 0.45)
        cut[(i + 1) % sides] = cut[i] * 0.4
        tops[i] *= rng.uniform(0.7, 0.86)
    if broken:
        first = rng.integers(sides)
        for n in range(sides // 5):
            i = (first + n) % sides
            tops[i] *= 0.62 + 0.1 * rng.random()
            plan[i] *= 0.92
    gully = rng.uniform(0.75, 1.25, sides)

    # Beds: thickness spread widely, each standing proud or cut back.
    levels = [apron]
    proud = []
    while levels[-1] < 0.999:
        step = 0.012 * 10 ** rng.random() * (1.0 if levels[-1] < 0.72 else 1.6)
        levels.append(min(1.0, levels[-1] + step))
        proud.append(rng.uniform(-0.05, 0.035))
    rows = [(0.0, "apron", 0.0), (apron * 0.45, "apron", 0.0), (apron * 0.8, "apron", 0.0)]
    if k.lod:
        rows += [(apron, "wall", 0.0), ((apron + 0.72) / 2, "wall", 0.0), (0.74, "wall", 0.0), (1.0, "wall", 0.0)]
    else:
        for low, high, out in zip(levels, levels[1:], proud):
            rows += [(low + 0.001, "wall", out), (high, "wall", out)]

    def ring(t, part, out):
        points = []
        for i in range(sides):
            wall = plan[i] * (1 - cut[i])
            # Stepped middle, sheer cap.
            stepped = 1.1 - 0.09 * (t > 0.54) - 0.11 * (t > 0.72) - 0.04 * max(0.0, t - 0.72) * 3.5
            s = wall * (stepped + out)
            z = min(t, 1.0) * height * tops[i] + dip * math.cos(a[i]) * rx * min(1.0, t / apron if apron else 1.0)
            x, y = math.cos(a[i]) * rx * s, math.sin(a[i]) * ry * s
            if part == "apron":
                # Run out 1.43 m for each metre down, the angle of fallen stone.
                run = (apron - t) * height * 1.43 * gully[i]
                x += math.cos(a[i]) * run
                y += math.sin(a[i]) * run
                z = foot + (z - foot) * (t / apron)
            jitter = noise3(np.float32(x * 0.23), np.float32(y * 0.23), np.float32(z * 0.31), seed) - 0.5
            swell = 1 + float(jitter) * 0.14
            points.append(Vector((cx + x * swell + lean[0] * max(0.0, z), cy + y * swell + lean[1] * max(0.0, z), z + float(jitter) * height * 0.012)))
        return points

    rings = [ring(*row) for row in rows]
    last = rings[-1]
    middle = Vector((sum(p.x for p in last) / sides, sum(p.y for p in last) / sides, sum(p.z for p in last) / sides))
    rings.append([p.lerp(middle, 0.45) + Vector((0, 0, float(rng.uniform(-0.03, 0.05)) * height)) for p in last])
    return k.rings(rock, rings, tint)


def block(k, centre, size, tint=LIGHT, turn=0.0, jag=0.16):
    """A fallen joint block: a sheared, chipped cuboid."""
    rng = k.rng
    c, (a, b, h) = Vector(centre), (s / 2 for s in size)
    cos, sin = math.cos(turn), math.sin(turn)
    tilt = rng.uniform(-0.18, 0.18, 2)

    def ring(t, scale):
        out = []
        for u, v in ((-1, -0.6), (-0.6, -1), (0.6, -1), (1, -0.55), (1, 0.6), (0.55, 1), (-0.6, 1), (-1, 0.55)):
            x = u * a * scale * (1 + rng.uniform(-jag, jag))
            y = v * b * scale * (1 + rng.uniform(-jag, jag))
            z = t * h + x * tilt[0] + y * tilt[1] + rng.uniform(-jag, jag) * h * 0.4
            out.append(c + Vector((x * cos - y * sin, x * sin + y * cos, z)))
        return out

    return k.rings(rock, [ring(-1, 0.9), ring(-0.7, 1.05), ring(0.1, 1.0), ring(0.14, 0.9), ring(0.24, 1.0), ring(0.8, 0.94), ring(1, 0.72)], tint)


def scree(k, cx, cy, spread, count, size, z=0.0):
    rng = k.rng
    for i in range(count if not k.lod else count // 3):
        a, r = rng.uniform(0, math.tau), rng.uniform(0.3, 1.0)
        s = size * rng.uniform(0.35, 1.0) * (1.3 - r * 0.6)
        block(k, (cx + math.cos(a) * spread[0] * r, cy + math.sin(a) * spread[1] * r, z + s * 0.28), (s, s * rng.uniform(0.7, 1.4), s * rng.uniform(0.45, 0.8)), turn=a)


def fin(lod):
    """A split blade: two long thin walls with a jagged crest, leaning apart."""
    k = Kit("Fin", lod)
    mesa(k, -1.4, -2, 2.6, 10.5, 30, 11, 30, 0.34, 4, True, (-0.05, 0), crest=0.32)
    mesa(k, 4.2, 9, 1.7, 5.5, 19, 12, 18, 0.34, 2, False, (0.09, 0.02), crest=0.25)
    scree(k, 0, 0, (9, 16), 14, 2.6)
    return k.build(True, 3.0)


def hoodoo(lod):
    """A broken pinnacle cluster: three needles of unlike height leaning from one heap."""
    k = Kit("Hoodoo", lod)
    for x, y, r, h, lean, seed in ((0, 0, 2.6, 28, (0.04, 0.02), 21), (5.0, 2.2, 1.7, 17, (0.14, 0.03), 22), (-3.8, 4.0, 2.0, 11, (-0.12, 0.06), 23)):
        mesa(k, x, y, r, r * 0.8, h, seed, 14, 0.36, 2, seed == 22, lean, crest=0.2)
    scree(k, 0, 2, (10, 10), 12, 2.2)
    return k.build(True, 2.5)


def blocks(lod):
    """A fall of house sized blocks."""
    k = Kit("Blocks", lod)
    for c, size, turn in (((0, 0, 3.4), (9, 8, 7.4), 0.3), ((7.5, 3, 1.9), (5.5, 6, 4.4), -0.5), ((-6, -4, 2.1), (6, 4.6, 4.8), 1.1), ((-1, 7, 1.2), (4.4, 5, 2.8), 0.8),
                          ((1.2, -1.4, 8.2), (4.6, 4, 2.6), -0.3)):
        block(k, c, size, turn=turn, jag=0.2)
    scree(k, 0, 0, (13, 12), 22, 2.2)
    return k.build(True, 2.5)


def slab(lod):
    """A cuesta: beds tipped up, a long back slope ending in a broken cliff."""
    k = Kit("Slab", lod)
    mesa(k, 0, 0, 9, 12, 23, 31, 30, 0.34, 3, False, (0.02, 0), dip=0.62, crest=0.14)
    mesa(k, -6, 10, 4, 5, 13, 32, 16, 0.4, 2, True, (-0.08, 0), dip=0.3)
    scree(k, -8, 0, (7, 16), 12, 2.4)
    return k.build(True, 3.0)


def butte(lod):
    """A mesa: sheer cap, stepped middle, wide apron, one corner fallen."""
    k = Kit("Butte", lod)
    mesa(k, 0, 0, 26, 20, 60, 41, 40, 0.4, 3, True, foot=-6)
    mesa(k, 36, 17, 9, 8, 37, 42, 20, 0.42, 2, False, (0.03, 0.02), crest=0.2, foot=-6)
    scree(k, 0, 0, (58, 50), 18, 6)
    return k.build(True, 8.0)


def ridge(lod):
    """A comb of pinnacles on one long talus: nothing about it is flat."""
    k = Kit("Ridge", lod)
    rng = np.random.default_rng(51)
    y = -66.0
    for i, h in enumerate((24, 47, 33, 66, 29, 52, 20)):
        r = float(rng.uniform(5, 10))
        mesa(k, float(rng.uniform(-6, 6)), y, r * 0.62, r, h, 52 + i, 16, 0.46, 2, i % 3 == 1, (float(rng.uniform(-0.08, 0.08)), float(rng.uniform(-0.04, 0.04))), crest=0.34, foot=-6)
        y += r + float(rng.uniform(9, 15))
    return k.build(True, 8.0)


def cuesta(lod):
    """A tipped table, its beds rising to a prow: the sky line runs on the slant."""
    k = Kit("Cuesta", lod)
    mesa(k, 0, 0, 48, 24, 36, 61, 40, 0.38, 3, False, dip=0.55, crest=0.08, foot=-6)
    mesa(k, -52, 18, 12, 14, 17, 62, 18, 0.45, 2, True, (-0.06, 0), dip=0.25, foot=-6)
    mesa(k, 50, -10, 6, 7, 58, 63, 14, 0.4, 2, False, (0.07, 0), crest=0.25, foot=-6)
    return k.build(True, 8.0)


def escarpment(lod):
    """500 m of one unbroken wall along Y, its crest rising and falling, buttressed and cleft."""
    k = Kit("Escarpment", lod)
    mesa(k, 0, 0, 30, 236, 52, 71, 92, 0.42, 9, True, crest=0.2, foot=-6)
    mesa(k, 14, -120, 26, 62, 68, 72, 34, 0.4, 3, False, crest=0.14, foot=-6)
    mesa(k, -30, 150, 10, 15, 39, 73, 18, 0.45, 2, True, (-0.05, 0), crest=0.25, foot=-6)
    return k.build(True, 10.0)


def talus(lod):
    """Low rubble along the foot of a wall."""
    k = Kit("Talus", lod)
    scree(k, 0, 0, (2.6, 5.5), 13, 1.7)
    return k.build(True, 1.0)


# Track furniture -----------------------------------------------------------------------------


def barrier(lod, side=1):
    """4 m of mine rail: a heavy kicked plate on posts with a cable over it, chevrons in a
    hooded recess. `side` 1 has the road on -X."""
    name = "Barrier" if side > 0 else "BarrierLeft"
    k = Kit(name, lod)
    body = [(-0.2, 0), (0.42, 0), (0.3, 0.74), (0.14, 1.0), (-0.1, 1.02), (-0.18, 0.9), (-0.08, 0.74), (-0.1, 0.28), (-0.2, 0.18)]
    if lod:
        k.prism(steel, [(-0.16, 0), (0.4, 0), (0.2, 1.02), (-0.16, 1.02)], -2, 2, MID)
        k.panel("chevron", (-0.17, 0, 0.52), (0, -1, 0), (0, 0, 1), (2.7, 0.34), repeat=0.5)
        if side < 0:
            mirror(k)
        return k.build(False)
    k.prism(steel, body, -1.96, 1.96, (0.46, 0.34, 0.28), bevel=0.018)
    for y in (-1.95, 0.0):
        k.prism(steel, [(-0.23, 0), (0.56, 0), (0.34, 0.9), (0.16, 1.14), (-0.12, 1.14), (-0.21, 0.94), (-0.13, 0.28), (-0.23, 0.2)], y - 0.08, y + 0.08, DARK, bevel=0.012)
    k.box(steel, (-0.1, 0, 0.52), (0.07, 2.9, 0.46), BLACK)
    k.panel("chevron", (-0.142, 0, 0.52), (0, -1, 0), (0, 0, 1), (2.76, 0.34), repeat=0.5)
    k.box(steel, (-0.16, 0, 0.79), (0.14, 3.0, 0.05), DARK, bevel=0.01)
    k.box(steel, (-0.14, 0, 0.26), (0.1, 3.0, 0.04), DARK)
    k.beam(steel, (0.02, -2, 1.28), (0.02, 2, 1.28), 0.07, tint=MID)
    for y in (-1.95, 0.0):
        k.box(steel, (0.02, y, 1.19), (0.11, 0.11, 0.22), DARK)
        k.beam(steel, (0.5, y, 0), (0.24, y, 0.86), 0.1, tint=DARK)
    for y in (-1.3, -0.65, 0.65, 1.3):
        k.box(steel, (0.36, y, 0.4), (0.05, 0.07, 0.7), BLACK)
    if side < 0:
        k.project()
        mirror(k)
    return k.build(True, 0.5)


def kerb(lod):
    """4 m of grating at the rail's foot, choked with sand."""
    k = Kit("Kerb", lod)
    k.box(steel, (0.34, 0, 0.02), (0.2, 4, 0.09), (0.62, 0.4, 0.28), bevel=0.012)
    k.box(steel, (-0.04, 0, -0.035), (0.58, 4, 0.03), BLACK)
    k.box(steel, (-0.35, 0, 0.012), (0.06, 4, 0.045), MID, bevel=0.008)
    for i in range(14):
        k.box(steel, (-0.04, -1.86 + i * 0.286, 0.01), (0.54, 0.1, 0.022), DARK)
    k.lamp("dim", (-0.385, 0, 0.022), (0.012, 1.1, 0.018))
    return k.build(False, dust=False)


def lattice_leg(k, x, z1, wide, y=0.0, chord=0.34):
    k.truss((x, y, -9), (x, y, z1), wide, wide, max(2, int((z1 + 9) / wide / 1.2)), chord, chord * 0.55, MID)


def floods(k, centre, facing, count, gap, along=(0, 1, 0), size=(1.0, 0.62)):
    c, a = Vector(centre), Vector(along).normalized()
    for i in range(count):
        k.lamp_box(c + a * (i - (count - 1) / 2) * gap, facing, size)


def gate(lod):
    """The start gantry: two lattice towers carrying a truss and a plated sign wall."""
    k = Kit("StartGate", lod)
    for x in (-15.2, 15.2):
        lattice_leg(k, x, 14.6, 2.4)
        k.box(steel, (x, 0, -0.2), (3.4, 3.4, 0.6), DARK, bevel=0.06)
        k.lamp("red", (x, 0, 15.0), (0.3, 0.3, 0.3))
    k.truss((-16.4, 0, 12.4), (16.4, 0, 12.4), 2.0, 2.2, 10, 0.3, 0.16, PAINT)
    # The sign wall behind the banner, ribbed on the side the grid does not see.
    k.box(steel, (0, 0.35, 9.45), (13.8, 0.22, 2.3), MID, bevel=0.05)
    for i in range(9):
        k.box(steel, (-6.4 + i * 1.6, 0.52, 9.45), (0.16, 0.14, 2.3), DARK)
    for x in (-6.2, 6.2):
        k.beam(steel, (x, 0.35, 10.5), (x, 0, 11.4), 0.3, tint=MID)
    for x in (-11.0, -3.6, 3.6, 11.0):
        floods(k, (x, -1.1, 11.0), (0, -0.55, -0.83), 2, 1.15, (1, 0, 0))
    return k.build(True, 1.5)


def route_arch(lod):
    """The portal of the BOOST and ALT ROUTE boards: posts, a truss and a plate behind."""
    k = Kit("RouteArch", lod)
    for x in (-13.3, 13.3):
        lattice_leg(k, x, 10.4, 0.9, chord=0.17)
    k.truss((-13.8, -0.35, 10.6), (13.8, -0.35, 10.6), 0.8, 0.9, 9, 0.17, 0.09, PAINT)
    k.box(steel, (0, 0.04, 8.75), (25.6, 0.16, 2.75), LIGHT, bevel=0.03)
    for i in range(14):
        k.box(steel, (-12.4 + i * 1.91, 0.17, 8.75), (0.12, 0.12, 2.75), DARK)
    for x in (-8, 0, 8):
        floods(k, (x, -0.9, 10.3), (0, -0.4, -0.92), 1, 1, size=(0.7, 0.4))
    return k.build(True, 1.0)


def arrow_post(lod):
    k = Kit("ArrowPost", lod)
    for x in (-2.2, 2.2):
        k.beam(steel, (x, 0.3, -1), (x * 0.92, 0.2, 4.7), 0.24, tint=MID)
    k.box(steel, (0, 0.08, 3.6), (6.0, 0.14, 2.2), MID, bevel=0.03)
    for i in range(5):
        k.box(steel, (-2.4 + i * 1.2, 0.2, 3.6), (0.1, 0.1, 2.2), DARK)
    k.beam(steel, (-2.0, 0.25, 1.0), (2.0, 0.25, 2.6), 0.12, tint=DARK)
    k.lamp_box((0, -0.6, 4.95), (0, 0.3, -0.95), (0.7, 0.3))
    k.beam(steel, (0, 0.1, 4.7), (0, -0.7, 5.05), 0.1, tint=DARK)
    return k.build(True, 0.6)


def jump_lip(lod):
    """A broken end of the road: a girder and buckled plate hung under the deck."""
    k = Kit("JumpLip", lod)
    k.box(steel, (0, -0.9, -0.9), (27.4, 1.7, 1.5), (0.5, 0.36, 0.28), bevel=0.08)
    k.truss((-13.6, -0.9, -2.7), (13.6, -0.9, -2.7), 1.4, 1.6, 16, 0.24, 0.13, MID)
    for x in (-12, -4, 4, 12):
        k.beam(steel, (x, -1.6, -0.9), (x, -0.2, -5.4), 0.4, tint=DARK)
    for i in range(18):
        x = -12.8 + i * 1.5
        k.beam(steel, (x, -0.1, -0.5), (x + k.rng.uniform(-0.4, 0.4), 0.3 + k.rng.uniform(0, 0.4), -1.0 - k.rng.uniform(0, 1.2)), 0.09, tint=(0.5, 0.25, 0.14))
    for x in (-13.2, 13.2):
        floods(k, (x, 0.0, -0.8), (-x / 26, 0.7, -0.3), 1, 1, size=(0.7, 0.45))
    # A beacon post at each corner of the break, to be seen from far up the road.
    for x in (-13.55, 13.55):
        k.beam(steel, (x, 0.4, -1.6), (x, 0.4, 3.4), 0.3, tint=PAINT)
        k.lamp("red", (x, 0.4, 3.7), (0.55, 0.55, 0.55))
        k.lamp("white", (x, 0.4, 2.3), (0.34, 0.34, 1.6))
    return k.build(True, 1.5)


def pylon(lod):
    """Obstacle at radius 1: a survey marker cast into a drum of concrete."""
    k = Kit("SurveyPylon", lod)
    k.lathe(steel, (0, 0, 0), (0, 0, 1), [(0, 1.0), (0.5, 1.0), (0.66, 0.82)], 12, MID)
    k.lathe(steel, (0, 0, 0), (0, 0, 1), [(0.6, 0.44), (2.9, 0.3)], 10, PAINT)
    for z in (1.0, 1.9):
        k.lathe(steel, (0, 0, z), (0, 0, 1), [(0, 0.52), (0.24, 0.52)], 10, BLACK)
    for i in range(3):
        a = i * math.tau / 3 + 0.4
        k.beam(steel, (math.cos(a) * 0.9, math.sin(a) * 0.9, 0.5), (math.cos(a) * 0.28, math.sin(a) * 0.28, 2.4), 0.12, tint=MID)
    k.lathe(glowing, (0, 0, 2.95), (0, 0, 1), [(0, 0.26), (0.3, 0.26)], 10)
    k._atlas(k.m.parts[-1], "cold")
    k.lathe(steel, (0, 0, 3.4), (0, 0, 1), [(0, 0.4), (0.14, 0.12)], 10, DARK)
    return k.build(True, 0.6)


def boulder(lod):
    """Obstacle at radius 1: a joint block just down off the wall, broken in two."""
    k = Kit("Boulder", lod)
    block(k, (-0.14, 0.0, 0.66), (1.28, 1.42, 1.4), turn=0.3, jag=0.1)
    block(k, (0.48, -0.18, 0.42), (0.68, 0.94, 0.9), turn=-0.4, jag=0.12)
    block(k, (0.1, 0.1, 1.46), (0.9, 0.8, 0.45), turn=0.9, jag=0.14)
    scree(k, 0, 0, (0.78, 0.78), 14, 0.36)
    return k.build(True, 0.6)


# The mine ------------------------------------------------------------------------------------


def mast(lod):
    """22 m floodlight mast, its head of six lamps looking down toward -X."""
    k = Kit("FloodMast", lod)
    k.box(steel, (0, 0, 0), (2.2, 2.2, 1.0), DARK, bevel=0.08)
    k.truss((0, 0, 0), (0, 0, 20.6), 1.5, 1.5, 9, 0.2, 0.1, MID, end=0.5)
    k.beam(steel, (0, -2.3, 20.8), (0, 2.3, 20.8), 0.24, tint=MID)
    k.beam(steel, (0, -2.1, 22.0), (0, 2.1, 22.0), 0.18, tint=MID)
    for y in (-2.0, 0.0, 2.0):
        k.beam(steel, (0, y, 20.6), (0, y, 22.1), 0.14, tint=MID)
    for z in (20.9, 21.9):
        floods(k, (-0.45, 0, z), (-0.72, 0, -0.7), 3, 1.45, size=(1.05, 0.66))
    return k.build(False)


def excavator(lod):
    """The colossus: a bucket wheel excavator, 260 m from wheel to counterweight and 110 m to
    the head of its mast. The wheel is forward (+Y), the pivot under the turntable."""
    k = Kit("Excavator", lod)
    far = lod > 0
    # Six crawlers in two rows, rounded at the ends, with their grousers.
    for x in (-22, 22):
        for y in (-27, 0, 27):
            k.prism(steel, [(x - 5, 1.6), (x - 4, 0), (x + 4, 0), (x + 5, 1.6), (x + 5, 5.6), (x + 4, 7), (x - 4, 7), (x - 5, 5.6)], y - 11, y + 11, BLACK, bevel=0.3)
            for e in (-11.6, 11.6):
                k.lathe(steel, (x - 4.6, y + e, 3.5), (1, 0, 0), [(0, 3.2), (9.2, 3.2)], 10, BLACK)
            if not far:
                for i in range(12):
                    k.box(steel, (x, y - 10 + i * 1.82, 7.15), (10.6, 0.8, 0.5), BLACK)
        k.box(steel, (x, 0, 9), (8, 70, 4), SOOT, bevel=0.5)
    k.box(steel, (0, 0, 10.5), (40, 26, 5), MID, bevel=0.6)
    k.lathe(steel, (0, 0, 12), (0, 0, 1), [(0, 19), (4, 19), (4.2, 16), (7, 16)], 28, DARK)
    # The deck house, in three stepped blocks with galleries and lit panes.
    for (cx, cy, cz), (sx, sy, sz) in (((0, -10, 25), (34, 52, 12)), ((-4, -24, 35), (22, 24, 9)), ((9, 8, 34), (13, 16, 7))):
        k.box(steel, (cx, cy, cz), (sx, sy, sz), SOOT, bevel=0.7)
        k.box(steel, (cx, cy, cz + sz / 2 + 0.3), (sx + 2.4, sy + 2.4, 0.6), DARK)
        for side in (-1, 1):
            k.panel("windows", (cx + side * (sx / 2 + 0.06), cy, cz), (0, side, 0), (0, 0, 1), (sy * 0.86, sz * 0.62), repeat=sy / 90, offset=0.13 * (side + 1))
            if not far:
                for i in range(int(sy / 5)):
                    k.box(steel, (cx + side * (sx / 2 + 0.45), cy - sy / 2 + 3 + i * 5, cz), (0.6, 0.7, sz), MID)
        k.panel("windows", (cx, cy + sy / 2 + 0.06, cz), (-1, 0, 0), (0, 0, 1), (sx * 0.8, sz * 0.6), repeat=sx / 90, offset=0.4)
    for x in (-10, 2, 12):
        k.lathe(steel, (x, -30, 39), (0, 0, 1), [(0, 2.2), (11, 1.8), (11.4, 2.3), (12.4, 2.3)], 12, DARK)
    # Mast: an A frame of two lattice legs.
    for x in (-11, 11):
        k.truss((x, 14, 31), (x * 0.28, -2, 108), 3.6, 3.6, 12, 0.9, 0.45, SOOT)
        k.truss((x, -22, 31), (x * 0.28, -4, 108), 2.4, 2.4, 10, 0.7, 0.36, SOOT)
    k.box(steel, (0, -3, 109), (10, 6, 3.4), MID, bevel=0.4)
    k.lamp("red", (0, -3, 112), (1.4, 1.4, 1.4))
    # The wheel boom: twice as deep at its root as a man would guess, tapering to the wheel.
    root, tip = Vector((0, 14, 30)), Vector((0, 142, 27))
    k.truss(root, tip, 13, 19, 14, 1.5, 0.75, SOOT, end=0.4)

    def top_of(y):
        t = (y - root.y) / (tip.y - root.y)
        s = 1 - 0.6 * t
        return root.z + (tip.z - root.z) * t + 9.5 * s, 6.5 * s

    deck = [(y, top_of(y)[0] + 0.9) for y in (16, 140)]
    k.beam(steel, (0, deck[0][0], deck[0][1]), (0, deck[1][0], deck[1][1]), 4.0, 0.6, DARK)

    # The wheel: a disc web with cut-outs, deep toothed buckets over its rim, a drive and a chute.
    hub = Vector((0, 150, 24))

    def on(a, r, x=0.0):
        return hub + Vector((x, math.cos(a) * r, math.sin(a) * r))

    def sector(a0, a1, r0, r1, thick, tint):
        ring = [(a0, r0), (a1, r0), (a1, r1), ((a0 + a1) / 2, r1 * 1.004), (a0, r1)]
        k.rings(steel, [[on(a, r, x) for a, r in ring] for x in (-thick, thick)], tint)

    for i in range(24):
        a0, a1 = i * math.tau / 24, (i + 1) * math.tau / 24
        sector(a0, a1, 17.5, 23.5, 1.8, (0.55, 0.38, 0.22))
        sector(a0, a1, 4.5, 9.5, 1.6, SOOT)
        # Six broad webs, and six holes between them.
        if i % 4 < 2:
            sector(a0, a1, 9.4, 17.6, 1.1, SOOT)
    k.lathe(steel, hub - Vector((6.5, 0, 0)), (1, 0, 0), [(0, 2.6), (1.4, 5.6), (11.6, 5.6), (13, 2.6)], 16, DARK)
    # The drive housing and its motor, on the boom's side.
    k.box(steel, hub + Vector((8.6, -7, 1.5)), (6, 15, 10), PAINT, bevel=0.8)
    k.lathe(steel, hub + Vector((11.4, -7, 2.0)), (1, 0, 0), [(0, 3.4), (4.6, 3.4), (5.4, 2.0)], 12, DARK)
    for i in range(12):
        a = i * math.tau / 12 + 0.1
        profile = [(a - 0.02, 21.0, 4.2), (a + 0.14, 20.6, 5.6), (a + 0.31, 22.6, 5.8)]
        sections = []
        for n, (angle, r, wide) in enumerate(profile):
            high = (3.0, 9.0, 11.6)[n]
            sections.append([on(angle, r, -wide), on(angle, r, wide), on(angle, r + high, wide * 0.86), on(angle, r + high, -wide * 0.86)])
        k.rings(steel, sections, (0.5, 0.34, 0.22), bevel=0.3)
        # Teeth on the digging lip.
        for x in (-3.8, 0.0, 3.8):
            angle = a + 0.31
            k.rings(steel, [[on(angle, 33.6, x - 0.8), on(angle, 33.6, x + 0.8), on(angle + 0.02, 32.0, x + 0.8), on(angle + 0.02, 32.0, x - 0.8)],
                            [on(angle + 0.14, 34.6, x - 0.15), on(angle + 0.14, 34.6, x + 0.15), on(angle + 0.145, 34.3, x + 0.15), on(angle + 0.145, 34.3, x - 0.15)]], MID)
    k.rings(steel, [[Vector((x, y, z)) for x, z in ((-4, 37), (4, 37), (4, 30), (-4, 30))] for y in (136, 122)], DARK, bevel=0.4)
    # Counterweight boom and its ballast, and the discharge boom out to the side.
    k.truss((0, -34, 36), (0, -100, 47), 12, 13, 8, 1.3, 0.65, SOOT, end=0.7)
    k.box(steel, (0, -106, 43), (24, 20, 21), SOOT, bevel=1.4)
    for i in range(3):
        k.box(steel, (0, -106, 34 + i * 8.6), (25, 21, 1.1), DARK)
    k.truss((15, -12, 26), (96, -46, 40), 5.4, 6, 12, 0.7, 0.36, SOOT)
    k.box(steel, (55.5, -29, 36.8), (3.4, 88, 0.8), DARK, yaw=math.radians(67.2))
    lattice_leg(k, 70, 33, 4.4, -35, 0.7)
    # Stays from the mast head, each pinned to a lug on a top chord.
    top = Vector((0, -3, 108))
    ends = []
    for y in (134.0, 94.0, 56.0):
        z, wide = top_of(y)
        ends.append((Vector((0, y, z)), wide))
    ends.append((Vector((0, -96, 51.4)), 4.2))
    ends.append((Vector((70, -35.4, 38.4)), 2.4))
    for end, wide in ends:
        for side in (-1, 1):
            x = side * wide
            at = end + Vector((x, 0, 0))
            k.beam(steel, top + Vector((side * 3, 0, 0)), at, 0.75, tint=DARK)
            k.box(steel, at, (1.5, 2.6, 2.0), MID, bevel=0.2)
    # Small lamps along the walkway, and floods only at the wheel, the cab and the mast head.
    for i in range(6):
        y = 26 + i * 21
        z, wide = top_of(y)
        k.lamp("cold", (-wide - 0.3, y, z + 1.6), (0.6, 0.9, 0.6))
    floods(k, (0, 137, 44), (0, 0.55, -0.84), 3, 3.2, (1, 0, 0), (2.4, 1.5))
    floods(k, (0, 1.4, 103), (0, 0.72, -0.7), 4, 2.6, (1, 0, 0), (2.2, 1.4))
    floods(k, (0, 17.6, 32), (0, 0.7, -0.7), 3, 4.0, (1, 0, 0), (1.8, 1.1))
    return k.build(True, 9.0)


def dragline(lod):
    """A walking dragline on the far rim: a round tub, a house, a long raised boom and its
    bucket on ropes."""
    k = Kit("Dragline", lod)
    k.lathe(steel, (0, 0, 0), (0, 0, 1), [(0, 20), (5, 20), (5.6, 16), (8, 16)], 24, DARK)
    for x in (-23, 23):
        k.prism(steel, [(x - 4, 0.6), (x + 4, 0.6), (x + 3, 4), (x - 3, 4)], -26, 22, MID, bevel=0.3)
        k.box(steel, (x * 0.85, 0, 11), (5, 8, 12), MID, bevel=0.3)
    k.box(steel, (0, -8, 17), (36, 44, 17), SOOT, bevel=1.0)
    k.box(steel, (0, -16, 28), (26, 24, 6), SOOT, bevel=0.8)
    for side in (-1, 1):
        k.panel("windows", (side * 18.08, -8, 18), (0, side, 0), (0, 0, 1), (38, 9), repeat=0.4, offset=0.2 * (side + 1))
    k.panel("windows", (0, 14.08, 19), (-1, 0, 0), (0, 0, 1), (26, 8), repeat=0.3)
    k.truss((0, 14, 12), (0, 96, 86), 7, 6, 13, 0.9, 0.45, end=0.45)
    for x in (-9, 9):
        k.truss((x, -10, 30), (x * 0.3, -20, 66), 2.2, 2.2, 7, 0.6, 0.3)
    for x in (-2.0, 2.0):
        k.beam(steel, (x, -20, 66), (x, 96, 87), 0.45, tint=DARK)
        k.beam(steel, (x, -20, 66), (x, -32, 25), 0.45, tint=DARK)
        k.beam(steel, (x, 96, 86), (x * 2.4, 98, 30), 0.3, tint=DARK)
        k.beam(steel, (x, 16, 22), (x * 2.4, 90, 28), 0.3, tint=DARK)
    k.prism(steel, [(-7, 18), (7, 18), (8.4, 30), (-8.4, 30)], 88, 102, (0.5, 0.36, 0.26), bevel=0.6)
    for i in range(5):
        k.box(steel, (-6 + i * 3, 103, 18.4), (1.2, 4, 1.4), DARK)
    k.lamp("red", (0, 97, 89), (1.2, 1.2, 1.2))
    floods(k, (0, 15.4, 28), (0, 0.75, -0.66), 4, 6.0, (1, 0, 0), (2.0, 1.3))
    floods(k, (0, 56, 46), (0, 0.3, -0.95), 2, 3.6, (1, 0, 0), (1.6, 1.0))
    floods(k, (0, -31, 24), (0, -0.7, -0.7), 3, 8, (1, 0, 0), (1.8, 1.1))
    return k.build(True, 6.0)


# The bridge's line in the world: see places.ts. Lengths along it, and the feet of its towers.
BRIDGE_LENGTH = 844.0
BRIDGE_TOWERS = ((0.0, 40.0), (261.0, 20.0), (522.0, 14.0), (844.0, 60.0))


def bridge(lod):
    """One unbroken belt bridge from the excavator across the pit: a lattice 14 m deep with its
    deck at 140, on A frames, ending in a transfer tower on the central block. Along +Y."""
    k = Kit("Bridge", lod)
    low, high = 132.0, 146.0
    wide = 10.0
    for x in (-wide / 2, wide / 2):
        for z in (low, high):
            k.beam(steel, (x, -6, z), (x, BRIDGE_LENGTH + 4, z), 1.6, tint=SOOT)
    bays = 52
    for i in range(bays + 1):
        y = i * BRIDGE_LENGTH / bays
        for x in (-wide / 2, wide / 2):
            k.beam(steel, (x, y, low), (x, y, high), 0.8, tint=SOOT)
            if i < bays:
                z0, z1 = (low, high) if i % 2 else (high, low)
                k.beam(steel, (x, y, z0), (x, y + BRIDGE_LENGTH / bays, z1), 0.8, tint=SOOT)
        k.beam(steel, (-wide / 2, y, high), (wide / 2, y, high), 0.6, tint=DARK)
    # The covered belt along the top, and the walkway under it.
    k.prism(steel, [(-3.2, 146.6), (3.2, 146.6), (2.2, 149.4), (-2.2, 149.4)], -6, BRIDGE_LENGTH + 4, SOOT)
    k.box(steel, (0, BRIDGE_LENGTH / 2, 131.0), (6.0, BRIDGE_LENGTH + 8, 0.6), DARK)
    for i in range(int(BRIDGE_LENGTH // 40) + 1):
        y = 14 + i * 40
        for x in (-wide / 2 - 0.8, wide / 2 + 0.8):
            k.lamp("white", (x, y, 130.4), (0.9, 2.2, 0.9))
    for n, (y, foot) in enumerate(BRIDGE_TOWERS):
        for x in (-1, 1):
            for dy in (-9, 9):
                k.beam(steel, (x * 16, y + dy * 1.6, foot - 14), (x * 5.4, y + dy * 0.5, low), 2.2, tint=SOOT)
        for level in (0.3, 0.62):
            z = foot + (low - foot) * level
            half = 16 - 10.6 * level
            k.beam(steel, (-half, y, z), (half, y, z), 1.2, tint=DARK)
            for x in (-1, 1):
                k.beam(steel, (x * half, y - 10, z), (-x * half * 0.7, y + 10, z + 16), 0.8, tint=DARK)
        head = high + (14 if n in (0, 3) else 7)
        k.box(steel, (0, y, (high + head) / 2 + 2), (13, 13 if n == 3 else 7, head - high), SOOT, bevel=0.6)
        k.lamp("red", (0, y, head + 4), (1.8, 1.8, 1.8))
    # The transfer tower's house, and its lit panes.
    k.box(steel, (0, BRIDGE_LENGTH, 120), (20, 22, 24), SOOT, bevel=0.8)
    for side in (-1, 1):
        k.panel("windows", (side * 10.08, BRIDGE_LENGTH, 120), (0, side, 0), (0, 0, 1), (18, 14), repeat=0.2, offset=0.2 * (side + 1))
    # The belt that climbs from the machine to the bridge's head.
    k.truss((0, -84, 98), (0, -4, 136), 6, 7, 8, 0.9, 0.45, SOOT)
    k.box(steel, (0, -44, 122), (3.6, 90, 0.8), DARK, pitch=math.atan2(38, 80))
    return k.build(False)


def conveyor(lod):
    """24 m of covered belt on a trestle, running along Y."""
    k = Kit("Conveyor", lod)
    k.truss((0, -12, 8), (0, 12, 8), 3.2, 1.6, 6, 0.22, 0.12, MID)
    k.prism(steel, [(-1.4, 9.0), (1.4, 9.0), (1.0, 10.1), (-1.0, 10.1)], -12, 12, (0.5, 0.36, 0.28), bevel=0.06)
    for y in (-8, 4):
        for x in (-1.6, 1.6):
            k.beam(steel, (x * 1.7, y, -3), (x, y, 7.4), 0.3, tint=DARK)
        k.beam(steel, (-2.4, y, 1.6), (2.4, y, 4.6), 0.16, tint=DARK)
    k.lamp("white", (-1.75, 0, 9.0), (0.18, 0.5, 0.18))
    return k.build(True, 1.0)


def truck(lod):
    """A haul truck of the mine, 15 m long, parked and waiting out the storm."""
    k = Kit("HaulTruck", lod)
    for x in (-3.6, 3.6):
        for y in (-4.6, 4.4):
            k.lathe(steel, (x - 1.1, y, 2.3), (1, 0, 0), [(0, 1.6), (0.3, 2.3), (1.9, 2.3), (2.2, 1.6)], 14 if not lod else 8, BLACK)
            k.lathe(steel, (x - 1.15, y, 2.3), (1, 0, 0), [(0, 0.9), (2.3, 0.9)], 10, MID)
    k.box(steel, (0, 0, 3.2), (5.6, 14, 1.8), DARK, bevel=0.2)
    body = []
    for y, x0, z0, z1 in ((-8.4, 4.8, 5.4, 8.4), (-3, 4.6, 3.9, 8.6), (2.6, 4.4, 3.9, 8.2)):
        body.append([Vector((-x0 * 0.7, y, z0)), Vector((x0 * 0.7, y, z0)), Vector((x0, y, z1)), Vector((-x0, y, z1))])
    k.rings(steel, body, SOOT, bevel=0.2)
    # The canopy runs out of the body's front wall and rests on the cab and a post.
    k.box(steel, (0, 3.9, 8.45), (9.0, 3.4, 0.4), SOOT, bevel=0.08)
    k.box(steel, (-2.2, 5.2, 6.1), (3.2, 3.2, 4.4), SOOT, bevel=0.3)
    k.beam(steel, (3.4, 5.2, 3.9), (3.4, 5.2, 8.3), 0.45, tint=DARK)
    k.box(steel, (0, 5.6, 4.2), (7.6, 3.6, 0.7), DARK, bevel=0.1)
    k.panel("windows", (-2.2, 6.82, 7.0), (-1, 0, 0), (0, 0, 1), (2.4, 1.2), repeat=0.03, offset=0.3)
    k.box(steel, (0, 7.2, 3.8), (7.6, 0.8, 1.8), DARK, bevel=0.15)
    for x in (-2.9, 2.9):
        k.lamp_box((x, 7.66, 4.1), (0, 1, -0.1), (0.8, 0.45))
    return k.build(True, 2.0)


def portal(lod):
    """The rock gate of the smugglers' slot: two jambs and a fallen lintel, 30 m up, 13 m clear."""
    k = Kit("Portal", lod)
    for x, seed, height in ((-9.0, 81, 30), (9.0, 82, 27)):
        mesa(k, x, 0, 2.4, 5.5, height, seed, 20, 0.04, 2, False, crest=0.14, foot=-4)
    block(k, (-0.5, 0.0, 27.0), (20, 8, 6.0), turn=0.04, jag=0.1)
    block(k, (4.0, 0.6, 31.4), (9, 6, 3.2), turn=-0.1, jag=0.16)
    return k.build(True, 4.0)


def carrier(name):
    def make(lod):
        """A scrap of nothing for the loader to hang maps of its own on. Never placed."""
        k = Kit(name, lod)
        k.box(steel, (0, 0, 0), (0.1, 0.1, 0.1))
        return k.build(False)

    return make


# Name, builder, has a far level.
MODULES = [
    ("Barrier", barrier, True),
    ("BarrierLeft", lambda lod: barrier(lod, -1), True),
    ("Kerb", kerb, False),
    ("StartGate", gate, False),
    ("RouteArch", route_arch, False),
    ("ArrowPost", arrow_post, False),
    ("JumpLip", jump_lip, False),
    ("SurveyPylon", pylon, False),
    ("Boulder", boulder, False),
    ("Fin", fin, True),
    ("Hoodoo", hoodoo, True),
    ("Blocks", blocks, True),
    ("Slab", slab, True),
    ("Butte", butte, True),
    ("Ridge", ridge, True),
    ("Cuesta", cuesta, True),
    ("Escarpment", escarpment, True),
    ("Talus", talus, True),
    ("FloodMast", mast, True),
    ("Excavator", excavator, False),
    ("Dragline", dragline, False),
    ("Bridge", bridge, False),
    ("Portal", portal, False),
    ("Conveyor", conveyor, True),
    ("HaulTruck", truck, True),
    ("rw_deck", carrier("rw_deck"), False),
    ("rw_sand", carrier("rw_sand"), False),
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
