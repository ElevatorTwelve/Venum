"""Ember Rift's environment kit: canyon walls, mesas, the rock arch, the refinery on its mesa,
track furniture and the mine's clutter.

Four shared materials for every module, so that they batch: sandstone (mapped by the game in
world space, so strata stay level whatever the scale), painted steel, concrete and one atlas of
lamps. Vertex colours tint and occlude. Pivot at the base centre of each module; the list with
sizes is in src/view/worlds/rift/kit.ts.
"""

import math

import common
import numpy as np
from common import Model, clear_scene, export, face_normals, join, material, vertex_occlusion
from mathutils import Vector

from . import rocks
from .textures import LIT

rock = material("er_rock", "a86c48", 0.0, 0.9)
steel = material("er_steel", "6a5248", 0.55, 0.5)
concrete = material("er_concrete", "8a7a6c", 0.0, 0.85)
lit = material("er_lit", "181210", 0.1, 0.5)

# Metres covered by one repeat of the materials mapped here.
TILE = {"er_steel": 4, "er_concrete": 4}
WHITE, LIGHT, MID, DARK, BLACK = (1.0, 1.0, 1.0), (0.72, 0.68, 0.66), (0.4, 0.37, 0.36), (0.18, 0.16, 0.17), (0.055, 0.05, 0.055)
RUST, OCHRE, PALE = (0.5, 0.22, 0.12), (0.8, 0.46, 0.16), (1.15, 1.02, 0.86)


class Kit:
    def __init__(self, name, lod=0):
        self.name = name if not lod else name + "_far"
        self.m = Model(lod)
        self.lod = lod

    def _done(self, part, tint):
        part.tint = tint
        return part

    def add(self, mat, verts, faces, tint=WHITE):
        return self._done(self.m.add("a", mat, verts, faces), tint)

    def box(self, mat, centre, size, tint=LIGHT, bevel=0.0, **turn):
        return self._done(self.m.box("b", mat, centre, size, bevel=bevel if not self.lod else 0.0, **turn), tint)

    def prism(self, mat, profile, y0, y1, tint=LIGHT, bevel=0.0):
        sections = [[Vector((x, y, z)) for x, z in profile] for y in (y0, y1)]
        return self._done(self.m.rings("p", mat, sections, bevel=bevel if not self.lod else 0.0), tint)

    def beam(self, mat, a, b, w, h=None, tint=LIGHT):
        a, b = Vector(a), Vector(b)
        d = (b - a).normalized()
        u = d.orthogonal().normalized()
        if abs(d.z) < 0.99:
            u = d.cross(Vector((0, 0, 1))).normalized()
        v = d.cross(u)
        h = h or w
        ring = [(-w / 2, -h / 2), (w / 2, -h / 2), (w / 2, h / 2), (-w / 2, h / 2)]
        sections = [[p + u * x + v * y for x, y in ring] for p in (a, b)]
        return self._done(self.m.rings("s", mat, sections), tint)

    def tube(self, mat, points, radius, n=8, tint=LIGHT, samples=1, caps=True):
        return self._done(self.m.tube("u", mat, points, radius, n, samples, caps=caps), tint)

    def lathe(self, mat, origin, profile, n, tint=LIGHT, caps=False, axis=(0, 0, 1)):
        return self._done(self.m.lathe("l", mat, origin, axis, profile, n, caps), tint)

    def glow(self, region, centre, size, **turn):
        """A glowing block that shows one chip of the atlas."""
        part = self.m.box("g", lit, centre, size, **turn)
        u0, v0, u1, v1 = LIT[region]
        part.uv = np.tile(np.array(((u0 + u1) / 2, (v0 + v1) / 2)), (len(part.t), 3, 1))
        part.tint = WHITE
        return part

    def panel(self, region, centre, right, up, size, flip=False):
        """A quad showing one atlas region, facing right x up."""
        c, r, u = Vector(centre), Vector(right).normalized(), Vector(up).normalized()
        w, h = size[0] / 2, size[1] / 2
        quad = [c - r * w - u * h, c + r * w - u * h, c + r * w + u * h, c - r * w + u * h]
        part = self.m.add("q", lit, quad, [(0, 1, 2, 3)])
        u0, v0, u1, v1 = LIT[region]
        at = np.array([[(v - quad[0]).dot(r) / (2 * w), (v - quad[0]).dot(u) / (2 * h)] for v in map(Vector, part.v)])
        if flip:
            at[:, 0] = 1 - at[:, 0]
        part.uv = (at * (u1 - u0, v1 - v0) + (u0, v0))[part.t]
        n, _ = face_normals(part.v, part.t)
        for f in np.nonzero(n @ np.array(r.cross(u)) < 0)[0]:
            part.t[f] = part.t[f][::-1]
            part.uv[f] = part.uv[f][::-1]
        part.tint = WHITE
        return part

    def project(self):
        """Box-project the tiling materials in metres, V up. Sandstone is mapped by the game."""
        for part in self.m.parts:
            if part.mat == lit:
                continue
            tile = TILE.get(part.mat.name, 4)
            n, _ = face_normals(part.v, part.t)
            uv = np.zeros((len(part.t), 3, 2))
            for f, tri in enumerate(part.t):
                p = part.v[tri]
                nx, ny, nz = n[f]
                if abs(nz) > 0.75:
                    uv[f] = p[:, :2] / tile
                else:
                    tangent = np.array((-ny, nx)) / max(1e-9, math.hypot(nx, ny))
                    uv[f, :, 0] = p[:, :2] @ tangent / tile
                    uv[f, :, 1] = p[:, 2] / tile
            part.uv = uv

    def build(self, reach=2.0, strength=0.62, mirror=False):
        self.project()
        if mirror:
            for part in self.m.parts:
                part.v[:, 0] *= -1
                part.t = part.t[:, ::-1].copy()
                part.uv = part.uv[:, ::-1].copy()
        shade = vertex_occlusion(self.m, reach=reach, strength=strength) if self.lod == 0 else None

        def colour(part):
            return shade(part) if shade and part.mat != lit else np.ones((len(part.t), 3))

        obj = join(self.m, self.name, None, occlusion=colour)
        data = obj.data.color_attributes["AO"].data
        rgba = np.empty(len(data) * 4, np.float32)
        data.foreach_get("color", rgba)
        tint = np.concatenate([np.tile(np.minimum(p.tint, 1.0), (len(p.t) * 3, 1)) for p in self.m.parts])
        rgba.reshape(-1, 4)[:, :3] *= tint
        data.foreach_set("color", rgba)
        print(self.name, len(obj.data.polygons), "triangles")
        return obj


# Sandstone ------------------------------------------------------------------------------------


def stone(k, pile, voxel, target, seed, rough=0.32, tint=WHITE, behind=None, at=(0, 0, 0), cracks=0.0):
    """Weld a pile into one skin and add it, without the loose chips the welding leaves.
    `behind` drops the faces past that x that look away."""
    verts, faces = pile.weld(voxel, target, seed, rough, cracks)
    faces = anchored(verts, faces)
    keep = []
    for f in faces:
        a, b, c = (verts[i] for i in f)
        n = (b - a).cross(c - a)
        if n.length < 1e-6:
            continue
        n.normalize()
        mid = (a + b + c) / 3
        # Nothing is ever seen from underneath, nor from behind a cliff.
        if (n.z < -0.8 and mid.z < 1.5) or (behind is not None and n.x > 0.6 and mid.x > behind):
            continue
        keep.append(f)
    used = sorted({i for f in keep for i in f})
    index = {old: new for new, old in enumerate(used)}
    offset = Vector(at)
    k.add(rock, [verts[i] + offset for i in used], [tuple(index[i] for i in f) for f in keep], tint)


def anchored(verts, faces, least=36):
    """The faces of every piece with at least `least` of them: nothing floats on its own."""
    parent = list(range(len(verts)))

    def root(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    for a, b, c in faces:
        parent[root(b)] = root(a)
        parent[root(c)] = root(a)
    size = {}
    for f in faces:
        size[root(f[0])] = size.get(root(f[0]), 0) + 1
    return [f for f in faces if size[root(f[0])] >= least]


def built(k, pile, voxel, target, seed, far, rough=0.32, behind=None, strength=0.66):
    """A module of rock alone: welded fine, or coarse for its far form."""
    if k.lod:
        stone(k, pile, far[0], far[1], seed, 0.0, behind=behind)
    else:
        stone(k, pile, voxel, target, seed, rough, behind=behind)
    return crisp(lambda: k.build(reach=12.0, strength=strength))


def crisp(make):
    """Stone keeps its corners: edges sharper than 32 degrees stay hard."""
    before = common.corner_normals.__defaults__
    common.corner_normals.__defaults__ = (math.radians(32),)
    try:
        return make()
    finally:
        common.corner_normals.__defaults__ = before


def wall_module(name, lod, seed, tall, kind):
    """A cliff, closed all round. Its triangles go where the lens is: coarse under the deck and
    far overhead, dense and cracked from the deck (28 m up the module) to 30 m above it."""
    k = Kit(name, lod)
    pile = rocks.wall(seed, tall, kind)
    if lod:
        stone(k, pile, 1.8, 1100, seed, 0.0)
    else:
        for low, high, voxel, target, rough, cracks in ((-1, 27.5, 1.6, 900, 0.32, 0.0), (26.9, 57, 0.55, 7600, 0.26, 0.55), (56.4, 200, 1.15, 2500, 0.3, 0.0)):
            stone(k, pile.band(low, high), voxel, target, seed, rough, cracks=cracks)
    return crisp(lambda: k.build(reach=12.0, strength=0.66))


def mesa(lod):
    """A kidney-shaped table with a lower shoulder."""
    plan = [(0, 0, 62, 44, 0.15, 1.0), (-38, 26, 34, 30, 0.6, 0.93), (30, -22, 30, 40, -0.4, 0.84),
            (-20, -34, 26, 22, 0.2, 0.6), (46, 18, 20, 26, 0.5, 0.52), (-52, -4, 18, 22, -0.2, 0.42)]
    return built(Kit("Mesa", lod), rocks.cluster(601, 96, plan, talus=0.34), 1.6, 8500, 601, (6.0, 500), rough=0.55)


def butte(lod):
    """Two blades at a corner, with a pillar come away from them."""
    plan = [(0, 0, 40, 18, 0.1, 0.84), (16, 16, 17, 30, 0.0, 0.72), (-13, 1, 14, 15, 0.3, 1.0), (27, -15, 9, 9, 0.5, 0.62), (-30, -12, 12, 14, -0.3, 0.38)]
    return built(Kit("Butte", lod), rocks.cluster(611, 100, plan, talus=0.34), 1.1, 6500, 611, (4.5, 420), rough=0.45)


def spire(lod):
    """A pillar under its caprock."""
    pile = rocks.cluster(621, 60, [(0, 0, 11, 10, 0.3, 0.9), (5, 3, 6, 6, 0.1, 0.5), (-4, -4, 7, 5, 0.6, 0.34)], talus=0.3)
    pile.solid(rocks.footprint(0.4, 0, 13, 12, 0.3, 2.0), rocks.footprint(0.4, 0, 11, 10.5, 0.3, 2.0), 53, 60)
    return built(Kit("Spire", lod), pile, 0.7, 2400, 621, (2.8, 200), rough=0.35)


def fin(lod):
    """A thin blade with two joints right through it."""
    plan = [(0, -18, 8, 20, 0.04, 0.82), (1, 3.5, 9, 18, -0.03, 1.0), (-1, 20, 7, 11, 0.06, 0.6), (0, 31, 6, 7, 0.0, 0.34)]
    return built(Kit("Fin", lod), rocks.cluster(631, 68, plan, talus=0.22), 0.8, 3800, 631, (3.0, 240), rough=0.35)


def plinth(lod):
    """The footing a cliff stands on, from the valley floor to its foot: rock in a skirt of scree."""
    rng = np.random.default_rng(641)
    pile = rocks.Pile()
    beds = rocks.bedding(rng, 40, massive=0)
    for i in range(4):
        pile.block(rocks.footprint(13 + rng.uniform(-2, 2), -19.5 + i * 13, 24, 13.6, 0.0, 1.4, rng, 0.6), beds, 41)
    pile.scree(rocks.footprint(14, 0, 22, 48, 0.0, 4.0), 22, slope=1.1)
    return built(Kit("Plinth", lod), pile, 1.5, 1600, 641, (5.0, 220), rough=0.6, behind=17)


def chock(lod):
    """Blocks fallen into a slot and jammed there, 46 m from end to end."""
    rng = np.random.default_rng(645)
    pile = rocks.Pile()
    beds = [(-20, 40, 0.0)]
    for x, wide, low, high in ((-18, 14, 1.0, 9), (-8, 9, -0.5, 6.5), (1, 11, -2.5, 5), (10.5, 10, 0.5, 8), (19, 12, 2.0, 11)):
        pile.block(rocks.footprint(x, rng.uniform(-1.5, 1.5), wide, rng.uniform(8, 12), rng.uniform(-0.15, 0.15), 2.0, rng, 1.0), beds, high, foot=low, rim=1.6)
    return built(Kit("Chock", lod), pile, 0.8, 2400, 645, (2.8, 220), rough=0.45, strength=0.65)


def boulder(name, lod, seed, size, target):
    rng = np.random.default_rng(seed)
    pile = rocks.Pile()
    beds = [(-5, 20, 0.0)]
    pile.block(rocks.footprint(0, 0, size * 1.9, size * 1.5, 0.3, size * 0.4, rng, size * 0.18), beds, size, rim=size * 0.3)
    pile.block(rocks.footprint(size * 0.5, size * 0.3, size, size * 0.9, 0.9, size * 0.2, rng, size * 0.1), beds, size * 1.35, rim=size * 0.25)
    return built(Kit(name, lod), pile, size * 0.16, target, seed, (size * 0.5, target // 3), rough=size * 0.08, strength=0.6)


def ridge(lod):
    """370 m of far mesa country, broken into tables, buttes and a needle or two."""
    plan = [(0, -150, 60, 70, 0.1, 0.6), (-8, -80, 34, 40, 0.3, 1.0), (10, -38, 26, 24, 0.0, 0.34), (0, 20, 70, 76, -0.1, 0.72),
            (6, 80, 12, 14, 0.2, 0.9), (-4, 130, 46, 52, 0.2, 0.52), (4, 172, 20, 24, 0.0, 0.8)]
    k = Kit("Ridge", 1)
    stone(k, rocks.cluster(651, 105, plan, talus=0.3), 5.0, 1100, 651, 0.0)
    k.name = "Ridge"
    return k.build(reach=12.0, strength=0.4)


def arch(lod):
    return built(Kit("Arch", lod), rocks.natural_arch(661), 1.0, 7000, 661, (3.4, 460), rough=0.45)


# Track furniture ------------------------------------------------------------------------------


def barrier(lod, side=1):
    """4 m of rail. `side` 1 has the road on -X. Chevrons point along +Y."""
    k = Kit("Barrier" if side > 0 else "BarrierLeft", lod)
    body = [(-0.2, 0), (0.46, 0), (0.46, 0.92), (0.3, 1.2), (0.0, 1.26), (-0.16, 1.12), (-0.06, 0.9), (-0.1, 0.32), (-0.2, 0.22)]
    if lod:
        k.prism(concrete, [(-0.16, 0), (0.46, 0), (0.46, 1.2), (-0.16, 1.2)], -2, 2, MID)
        k.panel("chevron", (-0.17, 0, 0.62), (0, -1, 0), (0, 0, 1), (2.6, 0.5), flip=True)
        return k.build(mirror=side < 0)
    k.prism(concrete, body, -1.97, 1.97, PALE, bevel=0.02)
    # Forged steel end posts, bolted and rusting.
    for y in (-1.88, 1.88):
        k.prism(steel, [(-0.25, 0), (0.5, 0), (0.5, 0.96), (0.33, 1.28), (-0.03, 1.34), (-0.22, 1.16), (-0.13, 0.34), (-0.25, 0.24)], y - 0.12, y + 0.12, RUST, bevel=0.022)
        for z in (0.18, 0.62, 1.05):
            k.box(steel, (-0.2 if z < 1 else -0.21, y, z), (0.07, 0.07, 0.07), LIGHT)
    # The hooded chevron panel.
    k.box(steel, (-0.1, 0, 0.62), (0.08, 2.9, 0.74), BLACK)
    # The foot the sand has scoured pale, and the dust that lies along the top.
    k.box(steel, (-0.13, 0, 0.13), (0.08, 3.5, 0.24), PALE, bevel=0.015)
    k.box(rock, (0.2, 0, 1.31), (0.5, 3.8, 0.06), WHITE)
    k.box(steel, (-0.1, 0, 1.235), (0.14, 3.7, 0.05), PALE, bevel=0.012)
    k.panel("chevron", (-0.146, 0, 0.62), (0, -1, 0), (0, 0, 1), (2.7, 0.56), flip=True)
    k.prism(steel, [(-0.25, 0.97), (-0.07, 0.95), (-0.07, 1.04), (-0.23, 1.02)], -1.52, 1.52, DARK)
    k.box(steel, (-0.14, 0, 0.29), (0.14, 3.02, 0.06), MID, bevel=0.012)
    for y in (-1.45, 1.45):
        k.box(steel, (-0.14, y, 0.62), (0.13, 0.09, 0.72), MID)
    # A steel rubbing rail low down, scoured bright.
    k.tube(steel, [(-0.21, -2, 0.16), (-0.21, 2, 0.16)], 0.045, 8, PALE)
    # Rail cap, and the pipes that run behind.
    k.tube(steel, [(0.18, -2, 1.37), (0.18, 2, 1.37)], 0.055, 8, MID)
    for y in (-1.3, 0, 1.3):
        k.box(steel, (0.18, y, 1.28), (0.06, 0.08, 0.16), DARK)
    k.tube(steel, [(0.52, -2, 0.4), (0.52, 2, 0.4)], 0.12, 8, RUST)
    k.tube(steel, [(0.52, -2, 0.72), (0.52, 2, 0.72)], 0.065, 8, DARK)
    for y in (-1.2, 0.3, 1.35):
        k.box(steel, (0.55, y, 0.46), (0.12, 0.1, 0.72), DARK)
    return k.build(reach=0.5, mirror=side < 0)


def kerb(lod):
    k = Kit("Kerb", lod)
    k.box(concrete, (0.36, 0, 0.03), (0.16, 4, 0.1), LIGHT, bevel=0.012)
    k.box(steel, (-0.02, 0, -0.04), (0.6, 4, 0.04), BLACK)
    k.box(steel, (-0.34, 0, 0.015), (0.06, 4, 0.05), MID, bevel=0.008)
    for i in range(20):
        k.box(steel, (-0.02, -1.9 + i * 0.2, 0.012), (0.58, 0.06, 0.028), DARK)
    return k.build(reach=0.3)


def lattice(k, x, y, z0, z1, half0, half1, bays, leg=0.22, brace=0.11, tint=MID):
    """A four-legged steel tower that narrows from `half0` to `half1`."""
    if k.lod:
        bays, leg = max(2, bays // 3), leg * 1.8
    corners = ((-1, -1), (1, -1), (1, 1), (-1, 1))
    at = []
    for i in range(bays + 1):
        t = i / bays
        h = half0 + (half1 - half0) * t
        at.append([Vector((x + a * h, y + b * h, z0 + (z1 - z0) * t)) for a, b in corners])
    for c in range(4):
        k.beam(steel, at[0][c], at[-1][c], leg, tint=tint)
    for i in range(bays):
        for c in range(4):
            d = (c + 1) % 4
            if k.lod:
                k.beam(steel, at[i][c], at[i + 1][d], brace * 2.2, tint=DARK)
                continue
            k.beam(steel, at[i][c], at[i + 1][d], brace, tint=DARK)
            k.beam(steel, at[i + 1][c], at[i][d], brace, tint=DARK)
            k.beam(steel, at[i + 1][c], at[i + 1][d], brace, tint=tint)


def gantry(lod):
    """The start gate, two drill derricks and a truss: 26 m clear, 8 m under the sign."""
    k = Kit("StartGate", lod)
    for s in (-1, 1):
        x = s * 15.0
        k.prism(concrete, [(x - 1.8, 0), (x + 1.8, 0), (x + 1.3, 1.6), (x - 1.3, 1.6)], -2.0, 2.0, MID, bevel=0.1)
        lattice(k, x, 0, 1.6, 17.5, 1.3, 0.55, 8, leg=0.3, brace=0.13, tint=RUST)
        k.box(steel, (x, 0, 17.8), (1.7, 1.7, 0.5), DARK, bevel=0.06)
        k.lathe(steel, (x, 0, 18.6), [(-0.45, 0.2), (-0.4, 0.95), (0.4, 0.95), (0.45, 0.2)], 14, MID, axis=(0, 1, 0))
        k.beam(steel, (x, 0, 18), (x, 0, 20.6), 0.14, tint=DARK)
        k.glow("red", (x, 0, 20.75), (0.26, 0.26, 0.26))
        for i in range(2):
            k.tube(steel, [(x + s * 0.9, -0.6 + i * 1.2, 1.6), (x + s * 1.5, -0.6 + i * 1.2, 6), (x + s * 0.5, -0.4 + i * 0.8, 17.5)], 0.09, 6, BLACK, samples=1 if lod else 6)
        # Work lamps on the inner faces, hooded.
        for z in (4.2, 6.6):
            k.box(steel, (x - s * 1.28, -1.0, z + 0.22), (0.5, 0.42, 0.12), DARK, bevel=0.03)
            k.glow("amber", (x - s * 1.26, -1.0, z), (0.34, 0.3, 0.26))
        k.beam(steel, (x - s * 1.0, 0, 8.4), (x - s * 3.8, 0, 10.2), 0.4, tint=MID)
    for y in (-0.55, 0.55):
        for z in (10.35, 12.0):
            k.beam(steel, (-15, y, z), (15, y, z), 0.3, tint=RUST)
    for i in range(21):
        x = -15 + i * 1.5
        for y in (-0.55, 0.55):
            k.beam(steel, (x, y, 10.35), (x, y, 12.0), 0.13, tint=MID)
            if i < 20:
                a, b = (10.35, 12.0) if i % 2 else (12.0, 10.35)
                k.beam(steel, (x, y, a), (x + 1.5, y, b), 0.11, tint=DARK)
    # The sign's frame, hung under the truss.
    k.box(steel, (0, -0.72, 9.45), (13.5, 0.18, 1.8), BLACK, bevel=0.03)
    for z in (8.45, 10.45):
        k.box(steel, (0, -0.8, z), (14.0, 0.3, 0.16), RUST, bevel=0.02)
    for s in (-1, 1):
        k.box(steel, (s * 7.0, -0.8, 9.45), (0.4, 0.34, 2.3), RUST, bevel=0.04)
        for i in range(3):
            x = s * (8.3 + i * 1.3)
            k.box(steel, (x, -0.66, 9.7), (0.8, 0.45, 0.66), DARK, bevel=0.06)
            k.glow("amber" if i else "red", (x, -0.91, 9.7), (0.46, 0.05, 0.36))
    return k.build(reach=1.2)


def pier_head(lod):
    k = Kit("PierHead", lod)
    k.box(steel, (0, 0, 3.6), (11.0, 2.2, 0.8), MID, bevel=0.08)
    k.prism(concrete, [(-1.8, 0), (1.8, 0), (5.3, 3.2), (-5.3, 3.2)], -1.3, 1.3, MID, bevel=0.14)
    for s in (-1, 1):
        for y in (-1.45, 1.45):
            k.beam(steel, (s * 1.7, y, 0.3), (s * 4.9, y, 3.0), 0.32, tint=RUST)
            k.box(steel, (s * 4.6, y, 3.3), (1.0, 0.22, 0.6), DARK, bevel=0.03)
        k.tube(steel, [(s * 0.6, 1.5, 0), (s * 0.7, 1.55, 2.2), (s * 3.2, 1.5, 3.5), (s * 5.4, 1.45, 3.6)], 0.16, 8, BLACK, samples=1 if lod else 5)
    return k.build(reach=2.0)


def pier_shaft(lod):
    """10 m of pier, stackable and scalable in height."""
    k = Kit("PierShaft", lod)
    k.prism(concrete, [(-1.5, 0), (1.5, 0), (1.5, 10), (-1.5, 10)], -1.0, 1.0, MID, bevel=0.12)
    for x in (-1.6, 1.6):
        k.box(steel, (x, 0, 5), (0.24, 0.8, 10), RUST, bevel=0.03)
    for z in (1.2, 5.0, 8.8):
        k.box(steel, (0, 0, z), (3.5, 2.3, 0.34), DARK, bevel=0.05)
    if not lod:
        for z0, z1 in ((1.2, 5.0), (5.0, 8.8)):
            for y in (-1.06, 1.06):
                k.beam(steel, (-1.4, y, z0), (1.4, y, z1), 0.14, tint=DARK)
                k.beam(steel, (1.4, y, z0), (-1.4, y, z1), 0.14, tint=DARK)
    return k.build(reach=1.5)


def gallery_bay(lod):
    """12 m of the mine's shored cutting: steel sets on outriggers, a roof with plates missing."""
    k = Kit("GalleryBay", lod)
    y = 6.0
    bend = [(15.2, -2.6), (15.2, 9.6), (11.2, 13.2), (4.5, 14.8), (-4.5, 14.8), (-11.2, 13.2), (-15.2, 9.6), (-15.2, -2.6)]
    for (x0, z0), (x1, z1) in zip(bend, bend[1:]):
        for dy in (-0.34, 0.34):
            k.beam(steel, (x0, y + dy - 0.34, z0), (x1, y + dy - 0.34, z1), 0.5, 0.1, tint=RUST)
        k.beam(steel, (x0, y - 0.34, z0), (x1, y - 0.34, z1), 0.12, 0.62, tint=DARK)
    k.box(steel, (0, y - 0.34, -2.8), (31.4, 0.8, 0.8), DARK, bevel=0.06)
    for s in (-1, 1):
        k.box(concrete, (s * 15.2, y - 0.34, -2.2), (1.7, 1.5, 1.2), MID, bevel=0.1)
        k.beam(steel, (s * 15.2, -6, 9.2), (s * 15.2, 6, 9.2), 0.34, tint=MID)
        if not lod:
            k.beam(steel, (s * 15.2, -6, 0), (s * 15.2, 6, 9.2), 0.14, tint=DARK)
            k.beam(steel, (s * 15.2, 6, 0), (s * 15.2, -6, 9.2), 0.14, tint=DARK)
            for z in (3.0, 6.0):
                k.tube(steel, [(s * 14.8, -6, z), (s * 14.8, 6, z)], 0.14, 6, BLACK)
    # Purlins, and plates laid on them with gaps that let the low sun through.
    seams = [(11.2, 13.3), (4.5, 14.95), (-4.5, 14.95), (-11.2, 13.3)]
    for x, z in seams:
        k.beam(steel, (x, -6, z), (x, 6, z), 0.24, tint=MID)
    rng = np.random.default_rng(661)
    for (x0, z0), (x1, z1) in zip(seams, seams[1:]):
        for i in range(4):
            if rng.random() < 0.42:
                continue
            a = Vector((x0, -6 + i * 3 + 0.12, z0 + 0.18))
            b = Vector((x1, -6 + i * 3 + 0.12, z1 + 0.18))
            wide = Vector((0, 2.7, 0))
            thick = Vector((0, 0, 0.09))
            k.add(steel, [a, b, b + wide, a + wide, a + thick, b + thick, b + wide + thick, a + wide + thick],
                  [(0, 1, 2, 3), (7, 6, 5, 4), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)], RUST if rng.random() < 0.5 else MID)
            if not lod:
                for j in range(1, 6):
                    k.beam(steel, a + wide * j / 6 - thick, b + wide * j / 6 - thick, 0.14, 0.06, tint=DARK)
    # Hooded strip lamps, and the braces that hang them.
    for s in (-1, 1):
        x = s * 8.6
        k.box(steel, (x, 1.5, 11.25), (0.55, 5.6, 0.22), DARK, bevel=0.05)
        k.glow("warm", (x, 1.5, 11.11), (0.24, 5.2, 0.08))
        for yy in (-0.8, 3.8):
            k.beam(steel, (x, yy, 11.3), (x, yy, 14.0), 0.09, tint=DARK)
            k.beam(steel, (x, yy, 14.0), (s * 4.5, yy, 14.9), 0.09, tint=DARK)
    return k.build(reach=1.5)


def gallery_end(lod):
    k = Kit("GalleryEnd", lod)
    for s in (-1, 1):
        k.prism(concrete, [(s * 14.4, -3.2), (s * 18.2, -3.2), (s * 17.2, 11.5), (s * 14.6, 10.2)], -1.1, 1.1, MID, bevel=0.14)
        k.glow("amber", (s * 14.45, -1.14, 6.4), (0.24, 0.1, 1.5))
        k.box(steel, (s * 14.45, -0.98, 7.35), (0.6, 0.46, 0.14), DARK, bevel=0.03)
    k.prism(concrete, [(-17.2, 11.5), (-11.6, 14.2), (-4.6, 16.0), (4.6, 16.0), (11.6, 14.2), (17.2, 11.5), (14.6, 10.2), (10.8, 12.9), (4.3, 14.4), (-4.3, 14.4), (-10.8, 12.9), (-14.6, 10.2)], -1.0, 1.0, LIGHT, bevel=0.14)
    for x in (-13.0, -8.0, 0.0, 8.0, 13.0):
        z = 16.0 if abs(x) < 4.6 else 14.6 if abs(x) < 9 else 12.6
        k.box(steel, (x, -1.12, z - 0.8), (0.5, 0.24, 2.2), RUST, bevel=0.04)
    k.box(steel, (0, -1.1, 15.2), (6.4, 0.2, 0.9), BLACK, bevel=0.03)
    for i in range(7):
        k.glow("amber" if i % 2 == 0 else "dim", (-2.4 + i * 0.8, -1.22, 15.2), (0.5, 0.05, 0.34))
    return k.build(reach=2.0)


def fixture_strip(lod):
    k = Kit("FixtureStrip", lod)
    k.box(steel, (0, 0, -0.08), (2.5, 0.3, 0.14), DARK, bevel=0.03)
    k.glow("warm", (0, 0, -0.17), (2.3, 0.16, 0.05))
    return k.build(reach=0.3)


def fixture_bracket(lod):
    k = Kit("FixtureBracket", lod)
    k.box(steel, (0.05, 0, 0), (0.1, 0.4, 0.6), DARK, bevel=0.02)
    k.beam(steel, (0.05, 0, 0.2), (2.0, 0, 0.3), 0.09, tint=MID)
    k.beam(steel, (0.05, 0, -0.22), (1.4, 0, 0.26), 0.07, tint=DARK)
    k.lathe(steel, (2.1, 0, 0.1), [(-0.14, 0.34), (0.12, 0.2), (0.22, 0.08)], 12, RUST, caps=True)
    k.glow("amber", (2.1, 0, -0.06), (0.34, 0.34, 0.07))
    return k.build(reach=0.4)


def mast(lod):
    """A floodlight mast, 22 m, with a head of three lamps facing -X."""
    k = Kit("Mast", lod)
    k.prism(concrete, [(-0.9, 0), (0.9, 0), (0.6, 0.9), (-0.6, 0.9)], -0.9, 0.9, MID, bevel=0.08)
    lattice(k, 0, 0, 0.9, 22, 0.55, 0.3, 11, leg=0.14, brace=0.07, tint=MID)
    k.box(steel, (-0.3, 0, 22.1), (0.9, 3.4, 0.24), DARK, bevel=0.05)
    for y in (-1.15, 0, 1.15):
        k.box(steel, (-0.82, y, 21.75), (0.5, 0.8, 0.55), DARK, bevel=0.08)
        k.glow("warm", (-1.09, y, 21.72), (0.05, 0.62, 0.38))
    k.glow("red", (0, 0, 22.45), (0.2, 0.2, 0.2))
    return k.build(reach=1.0)


# The mine -------------------------------------------------------------------------------------


def pipeline(lod):
    """12 m of the line that follows the course, along y, on two saddles."""
    k = Kit("Pipeline", lod)
    n = 7 if lod else 14
    k.tube(steel, [(0, -6, 2.2), (0, 6, 2.2)], 1.05, n, RUST, caps=False)
    k.tube(steel, [(-1.6, -6, 1.3), (-1.6, 6, 1.3)], 0.42, n, MID, caps=False)
    for y in (-5.9, 0.0):
        k.tube(steel, [(0, y, 2.2), (0, y + 0.4, 2.2)], 1.2, n, DARK)
    for y in (-3, 3):
        k.prism(concrete, [(-2.1, 0), (1.2, 0), (0.8, 1.35), (-1.9, 1.0)], y - 0.4, y + 0.4, MID, bevel=0.06)
    return k.build(reach=1.0)


def conveyor(lod):
    """48 m of covered belt on a truss, along y, pivot at the middle of its underside."""
    k = Kit("Conveyor", lod)
    bays = 6 if lod else 16
    for x in (-1.9, 1.9):
        for z in (0, 3.0):
            k.beam(steel, (x, -24, z), (x, 24, z), 0.3 if not lod else 0.6, tint=RUST)
        for i in range(bays + 1):
            y = -24 + 48 * i / bays
            k.beam(steel, (x, y, 0), (x, y, 3.0), 0.16, tint=MID)
            if i < bays:
                a, b = (0, 3.0) if i % 2 else (3.0, 0)
                k.beam(steel, (x, y, a), (x, y + 48 / bays, b), 0.14 if not lod else 0.3, tint=DARK)
    k.box(steel, (0, 0, 0.3), (3.4, 48, 0.16), BLACK)
    k.prism(steel, [(-2.1, 3.0), (0, 4.4), (2.1, 3.0), (2.1, 3.16), (0, 4.58), (-2.1, 3.16)], -24, 24, MID)
    if not lod:
        k.tube(steel, [(-1.0, -24, 0.9), (-1.0, 24, 0.9)], 0.34, 8, BLACK)
        for i in range(24):
            k.box(steel, (0, -23 + i * 2, -0.06), (4.2, 0.22, 0.2), DARK)
        for i in range(4):
            y = -18 + i * 12
            k.box(steel, (2.15, y, 1.9), (0.3, 0.5, 0.16), DARK, bevel=0.03)
            k.glow("amber", (2.15, y, 1.77), (0.2, 0.34, 0.08))
            k.box(steel, (-2.15, y, 1.9), (0.3, 0.5, 0.16), DARK, bevel=0.03)
            k.glow("amber", (-2.15, y, 1.77), (0.2, 0.34, 0.08))
    return k.build(reach=1.0)


def trestle(lod):
    """A 10 m leg for conveyors and pipe racks, scalable in height."""
    k = Kit("Trestle", lod)
    for x in (-2.0, 2.0):
        for y in (-0.9, 0.9):
            k.beam(steel, (x * 1.35, y * 1.3, 0), (x * 0.9, y, 10), 0.32, tint=RUST)
    for z0, z1 in ((0, 3.4), (3.4, 6.8), (6.8, 10)) if not lod else ((3.4, 6.8),):
        for y in (-1.0, 1.0):
            k.beam(steel, (-2.4, y, z0), (2.2, y, z1), 0.13, tint=DARK)
            k.beam(steel, (2.4, y, z0), (-2.2, y, z1), 0.13, tint=DARK)
            k.beam(steel, (-2.3, y, z1), (2.3, y, z1), 0.18, tint=MID)
    k.box(steel, (0, 0, 9.9), (4.6, 2.2, 0.3), DARK, bevel=0.05)
    return k.build(reach=1.0)


def tank(k, x, y, z, r, h, tint=MID):
    n = 10 if k.lod else 16
    k.lathe(steel, (x, y, z), [(0, r), (h, r), (h + r * 0.16, r * 0.8), (h + r * 0.3, r * 0.3), (h + r * 0.32, 0.05)], n, tint)
    if k.lod:
        return
    for zz in (0.3, h * 0.5, h - 0.2):
        k.lathe(steel, (x, y, z + zz), [(-0.16, r + 0.04), (-0.12, r + 0.2), (0.12, r + 0.2), (0.16, r + 0.04)], n, RUST)
    k.beam(steel, (x - r - 0.3, y, z), (x - r - 0.3, y, z + h), 0.1, tint=DARK)


def platform(k, x, y, z, r, lamps=0, turn=0.0):
    """A ringed walkway round a column, with a handrail and a few lamps under it."""
    n = 10 if k.lod else 14
    k.lathe(steel, (x, y, z), [(-0.2, r), (-0.2, r + 1.3), (0.05, r + 1.3), (0.05, r)], n, DARK)
    if k.lod:
        return
    ring = [(x + math.cos(i / n * math.tau) * (r + 1.25), y + math.sin(i / n * math.tau) * (r + 1.25), z + 1.15) for i in range(n + 1)]
    k.tube(steel, ring, 0.07, 4, MID, caps=False)
    for p in ring[:-1]:
        k.beam(steel, (p[0], p[1], z), p, 0.09, tint=MID)
    for i in range(lamps):
        a = turn + i / lamps * math.tau
        k.glow("amber", (x + math.cos(a) * (r + 1.1), y + math.sin(a) * (r + 1.1), z - 0.34), (0.34, 0.34, 0.2))


def stack(k, x, y, z0, z1, r=0.9, guyed=True):
    """A flare stack: the pipe, a lattice that steadies it and the burner's collar."""
    n = 6 if k.lod else 12
    k.tube(steel, [(x, y, z0), (x, y, z1)], r, n, RUST)
    if guyed:
        lattice(k, x, y, z0, z0 + (z1 - z0) * 0.8, r * 3.6, r * 1.5, 9, leg=0.34, brace=0.16, tint=MID)
    k.lathe(steel, (x, y, z1), [(-1.6, r), (-1.2, r * 1.7), (0.4, r * 1.7), (0.5, r * 1.2), (-0.2, r * 1.0)], n, BLACK)
    if not k.lod:
        platform(k, x, y, z1 - 6, r * 1.2, lamps=2)


def boom(k, root, tip, half, bays, tint=RUST):
    """A triangular lattice jib between two points."""
    root, tip = Vector(root), Vector(tip)
    d = (tip - root).normalized()
    side = d.cross(Vector((0, 0, 1))).normalized()
    up = side.cross(d).normalized()
    if k.lod:
        bays = max(3, bays // 3)

    def ring(t):
        p = root.lerp(tip, t)
        h = half * (1 - 0.55 * t)
        return [p + side * h - up * h * 0.6, p - side * h - up * h * 0.6, p + up * h]

    thick = 0.42 if not k.lod else 0.9
    for i in range(3):
        k.beam(steel, ring(0)[i], ring(1)[i], thick, tint=tint)
    for i in range(bays):
        a, b = ring(i / bays), ring((i + 1) / bays)
        for c in range(3):
            k.beam(steel, a[c], b[(c + 1) % 3], thick * 0.45, tint=DARK)
            if not k.lod:
                k.beam(steel, a[c], a[(c + 1) % 3], thick * 0.4, tint=MID)


def bucket_wheel(k, at, radius, turn):
    """The excavator's wheel, in the plane that holds the direction `turn`."""
    at = Vector(at)
    u, v = Vector((math.cos(turn), math.sin(turn), 0)), Vector((0, 0, 1))
    n = 14 if k.lod else 30
    ring = [at + (u * math.cos(i / n * math.tau) + v * math.sin(i / n * math.tau)) * radius for i in range(n + 1)]
    for a, b in zip(ring, ring[1:]):
        k.beam(steel, a, b, 1.1, 2.2, tint=RUST)
    for i in range(8):
        a = i / 8 * math.tau
        k.beam(steel, at, at + (u * math.cos(a) + v * math.sin(a)) * radius, 0.55, tint=DARK)
    for i in range(12):
        a = i / 12 * math.tau
        p = at + (u * math.cos(a) + v * math.sin(a)) * (radius + 1.2)
        k.box(steel, p, (2.6, 2.2, 2.0), MID, bevel=0.3, yaw=turn)
    k.tube(steel, [at - u.cross(v) * 2, at + u.cross(v) * 2], 2.2, 12, DARK)


# The terraces of the refinery's mesa: (top of the bench, radius).
BENCHES = [(34, 104), (60, 78), (84, 54), (102, 34)]


def refinery_mesa(lod):
    """The quarried table the works stand on: benches with broken, blocky edges."""
    rng = np.random.default_rng(701)
    pile = rocks.Pile()
    low = 0
    for top, radius in BENCHES:
        beds = [(z + low, b + low, p) for z, b, p in rocks.bedding(rng, top - low, massive=0.5)]
        core = [(math.cos(a) * radius * 0.86, math.sin(a) * radius * 0.86) for a in np.linspace(0, math.tau, 13)[:-1]]
        pile.solid(core, core, max(0, low - 3), top - 0.3)
        count = int(radius * math.tau / 19)
        for i in range(count):
            a = i / count * math.tau + rng.uniform(-0.08, 0.08)
            # The face toward the course was cut square by the quarry.
            out = radius * (0.92 if -2.3 < a - math.tau < -0.9 or 3.98 < a < 5.4 else rng.uniform(0.86, 1.09))
            x, y = math.cos(a) * (out - 9), math.sin(a) * (out - 9)
            pile.block(rocks.footprint(x, y, 18, rng.uniform(13, 21), a, 1.4, rng, 0.7), beds, top + rng.uniform(-2.5, 0.6), foot=max(0, low - 3))
        low = top
    pile.scree([(math.cos(a) * BENCHES[0][1], math.sin(a) * BENCHES[0][1]) for a in np.linspace(0, math.tau, 17)[:-1]], 17, slope=0.75)
    k = Kit("RefineryMesa", lod)
    return built(k, pile, 2.2, 12000, 701, (7.0, 700), rough=0.7)


def refinery(lod):
    """The rig on its mesa: columns, flares, tanks, conveyors and the excavator's long arm.
    It faces -Y; the flare tips are listed in kit.ts."""
    k = Kit("Refinery", lod)
    top = BENCHES[-1][0]
    # Distillation columns beside the great block.
    for x, y, r, h in ((30, -16, 3.6, 62), (22, -22, 2.6, 46), (-30, -18, 4.2, 40)):
        tank(k, x, y, top, r, h, MID)
        for j, zz in enumerate(np.arange(14, h - 4, 14.0)):
            platform(k, x, y, top + float(zz), r, lamps=3, turn=j * 0.9)
        k.glow("red", (x, y, top + h + r * 0.32 + 0.6), (0.9, 0.9, 0.9))
    # The headframe: a tall derrick with its sheaves.
    lattice(k, -48, 6, top - 18, top + 74, 7.5, 2.0, 11, leg=0.7, brace=0.28, tint=RUST)
    k.box(steel, (-48, 6, top + 75), (6, 6, 2), DARK, bevel=0.3)
    for dx in (-1.6, 1.6):
        k.lathe(steel, (-48 + dx, 6, top + 79), [(-0.3, 0.6), (-0.25, 3.0), (0.25, 3.0), (0.3, 0.6)], 8 if lod else 18, MID, axis=(1, 0, 0))
    k.beam(steel, (-48, 6, top + 76), (-80, 6, BENCHES[1][0]), 0.6, tint=DARK)
    k.glow("red", (-48, 6, top + 84), (1.0, 1.0, 1.0))
    # Flare stacks, the warm lights of the valley.
    stack(k, 58, -26, BENCHES[1][0], 176, 1.5)
    stack(k, -66, -30, BENCHES[1][0], 140, 1.1)
    # Tank farm on the second bench, facing front.
    for i, a in enumerate((-2.45, -2.1, -1.75, -1.32)):
        r = 8.6 - (i % 2) * 1.8
        tank(k, math.cos(a) * 65, math.sin(a) * 65, BENCHES[1][0], r, 10 + (i % 3) * 3, MID if i % 2 else LIGHT)
        if not lod:
            platform(k, math.cos(a) * 65, math.sin(a) * 65, BENCHES[1][0] + 10 + (i % 3) * 3, r - 1.2, lamps=3, turn=a)
    # Process halls stepping up the front, with rows of small windows.
    for bench, a, wide, deep, tall in ((0, -2.2, 30, 14, 11), (0, -1.15, 22, 12, 15), (2, -1.9, 24, 12, 12), (1, -0.55, 26, 13, 13)):
        z, r = BENCHES[bench][0], BENCHES[bench][1] - deep * 0.7 - 2
        x, y = math.cos(a) * r, math.sin(a) * r
        yaw = a + math.pi / 2
        along, out = Vector((math.cos(yaw), math.sin(yaw), 0)), Vector((math.cos(a), math.sin(a), 0))
        k.box(steel, (x, y, z + tall / 2), (wide, deep, tall), MID, bevel=0.4, yaw=yaw)
        k.box(steel, (x, y, z + tall + 0.6), (wide + 1.6, deep + 1.6, 1.2), DARK, bevel=0.3, yaw=yaw)
        for i in range(int(wide / 3.4)):
            p = Vector((x, y, z + 1)) + along * (-wide / 2 + 2 + i * 3.4) + out * (deep / 2 + 0.3)
            k.beam(steel, p, p + Vector((0, 0, tall - 1)), 0.7, tint=DARK)
            if not lod and (i + bench) % 3 == 0:
                q = p + along * 1.7 + out * -0.18
                k.glow("amber", (q.x, q.y, z + tall * 0.62), (1.5, 0.16, 0.5), yaw=yaw)
    # Pipe racks ringing the benches.
    for (z, r), span in zip(BENCHES[:3], ((-3.6, 0.5), (-3.0, -0.2), (-2.9, 0.9))):
        steps = 8 if lod else 26
        for j, (dr, dz, thick) in enumerate(((-3, 2.6, 0.9), (-5.4, 2.6, 0.55), (-3.6, 4.6, 0.4))):
            if lod and j:
                continue
            pts = [(math.cos(a) * (r + dr), math.sin(a) * (r + dr), z + dz) for a in np.linspace(*span, steps)]
            k.tube(steel, pts, thick, 5 if lod else 8, RUST if j != 1 else MID, caps=False)
        for a in np.linspace(*span, 6 if lod else 14):
            x, y = math.cos(a) * (r - 4), math.sin(a) * (r - 4)
            k.beam(steel, (x, y, z), (x, y, z + 5), 0.6, tint=DARK)
    # Inclined conveyors feeding the benches, with their trestles.
    for a0, a1, b0, b1 in ((-2.75, -2.2, 0, 1), (-0.9, -1.5, 0, 2), (-3.3, -2.7, 1, 2)):
        p0 = Vector((math.cos(a0) * 118 if b0 == 0 else math.cos(a0) * 88, math.sin(a0) * (118 if b0 == 0 else 88), 6 if b0 == 0 else BENCHES[0][0] + 2))
        p1 = Vector((math.cos(a1) * (BENCHES[b1][1] - 6), math.sin(a1) * (BENCHES[b1][1] - 6), BENCHES[b1][0] + 6))
        d = (p1 - p0)
        side = d.cross(Vector((0, 0, 1))).normalized()
        for s in (-2.2, 2.2):
            k.beam(steel, p0 + side * s, p1 + side * s, 0.9, tint=RUST)
            k.beam(steel, p0 + side * s + Vector((0, 0, 3.4)), p1 + side * s + Vector((0, 0, 3.4)), 0.6, tint=MID)
            for i in range(10 if not lod else 4):
                t0, t1 = i / (10 if not lod else 4), (i + 1) / (10 if not lod else 4)
                k.beam(steel, p0 + d * t0 + side * s, p0 + d * t1 + side * s + Vector((0, 0, 3.4)), 0.34, tint=DARK)
        k.beam(steel, p0 + Vector((0, 0, 3.9)), p1 + Vector((0, 0, 3.9)), 5.2, 0.4, tint=MID)
        k.beam(steel, p0, p1, 3.4, 0.3, tint=BLACK)
        for t in (0.3, 0.62):
            p = p0 + d * t
            floor = 0 if math.hypot(p.x, p.y) > BENCHES[0][1] else BENCHES[0][0]
            for s in (-2.0, 2.0):
                k.beam(steel, (p.x + side.x * s * 1.6, p.y + side.y * s * 1.6, floor), p + side * s, 0.8, tint=DARK)
            k.glow("amber", (p.x, p.y, p.z + 4.4), (0.8, 0.8, 0.4))
    # The bucket-wheel excavator: mast, the long arm out over the valley and its counterweight.
    pivot = Vector((BENCHES[2][1] - 8, 6, BENCHES[2][0]))
    reach = pivot + Vector((86, -30, 16))
    head = pivot + Vector((2, -1, 46))
    k.box(steel, (pivot.x, pivot.y, pivot.z + 4), (16, 14, 8), RUST, bevel=0.6)
    k.box(steel, (pivot.x - 2, pivot.y, pivot.z + 11), (9, 9, 6), MID, bevel=0.5)
    k.glow("amber", (pivot.x + 2.6, pivot.y - 4.6, pivot.z + 12), (2.2, 0.2, 1.2))
    lattice(k, pivot.x, pivot.y, pivot.z + 8, head.z, 4.0, 1.0, 6, leg=0.6, brace=0.26, tint=RUST)
    boom(k, pivot + Vector((6, -2, 8)), reach, 4.2, 18)
    tail = pivot + Vector((-34, 12, 14))
    boom(k, pivot + Vector((-4, 2, 9)), tail, 3.0, 7, tint=MID)
    k.box(steel, tail, (9, 9, 8), DARK, bevel=1.0, yaw=-0.34)
    for p in (reach, pivot.lerp(reach, 0.55) + Vector((0, 0, 8)), tail):
        k.tube(steel, [head, p], 0.28, 5, BLACK)
    bucket_wheel(k, reach + Vector((2, -1.0, -3)), 10, math.pi / 2)
    k.glow("red", (head.x, head.y, head.z + 1), (1.0, 1.0, 1.0))
    return k.build(reach=3.0, strength=0.55)


def lights(k, centre, across, up, rows, columns, seed, share=0.45, size=(0.9, 0.55)):
    """Rows of tiny work lights on a face: the measure by which its size is read."""
    rng = np.random.default_rng(seed)
    c, a, u = Vector(centre), Vector(across), Vector(up)
    yaw = math.atan2(a.y, a.x)
    for i in range(rows):
        for j in range(columns):
            if rng.random() > share:
                continue
            p = c + a * (j - (columns - 1) / 2) + u * i
            k.glow("amber" if rng.random() < 0.75 else "warm", p, (size[0], 0.2, size[1]), yaw=yaw)


def furnace(lod):
    """The works' great block: a slab-sided blast house with its shoulder stepping down, ducts
    and galleries over it, and the stacks growing out of its crown. Same pivot as the refinery;
    it faces -Y."""
    k = Kit("Furnace", lod)
    top = BENCHES[-1][0] - 2
    # Three masses, the tallest left of centre, each slab battered and capped.
    masses = ((-10, 6, 34, 30, 118), (18, 4, 24, 28, 82), (38, 0, 18, 24, 52), (-34, 2, 16, 24, 64))
    for i, (x, y, wide, deep, tall) in enumerate(masses):
        low = [(x - wide / 2, y - deep / 2), (x + wide / 2, y - deep / 2), (x + wide / 2, y + deep / 2), (x - wide / 2, y + deep / 2)]
        k.prism(steel, [(x - wide / 2, top), (x + wide / 2, top), (x + wide * 0.42, top + tall), (x - wide * 0.42, top + tall)], y - deep / 2, y + deep / 2, MID if i % 2 else DARK, bevel=0.6)
        k.box(steel, (x, y, top + tall + 1.4), (wide * 0.92, deep + 1.5, 2.8), DARK, bevel=0.3)
        front = y - deep / 2 - 0.5
        ribs = int(wide / 6)
        for j in range(ribs + 1):
            px = x - wide * 0.4 + j * wide * 0.8 / max(1, ribs)
            k.beam(steel, (px, front, top), (px, front, top + tall - 2), 1.1, tint=BLACK)
        for z in np.arange(12, tall - 4, 15.0):
            k.box(steel, (x, front - 0.6, top + float(z)), (wide * 0.94, 1.8, 0.7), RUST)
            if not lod:
                lights(k, (x, front - 1.6, top + float(z) - 1.0), (2.3, 0, 0), (0, 0, 3.2), 1, int(wide * 0.9 / 2.3), 800 + i * 37 + int(z), 0.6)
        if not lod:
            lights(k, (x, front - 0.3, top + 5), (2.9, 0, 0), (0, 0, 7.5), int((tall - 8) / 7.5), int(wide * 0.75 / 2.9), 900 + i, 0.16, (0.6, 1.2))
    # Ducts the width of a street, running down from crown to shoulder.
    for a, b, r in (((-10, -10, top + 112), (18, -12, top + 80), 2.6), ((18, -11, top + 70), (38, -13, top + 50), 2.0), ((-26, -8, top + 92), (-34, -12, top + 62), 2.2)):
        a, b = Vector(a), Vector(b)
        k.tube(steel, [a, a + Vector((0, -5, 2)), b + Vector((0, -5, 6)), b], r, 8 if lod else 12, RUST, samples=1 if lod else 5)
    # The stacks, a cluster of unequal height.
    for x, y, high, r in ((-18, 8, 176, 3.4), (-6, 14, 154, 2.8), (6, 8, 134, 2.3), (27, 12, 104, 1.8)):
        k.tube(steel, [(x, y, top + 60), (x, y, top + high)], r, 8 if lod else 14, DARK)
        k.lathe(steel, (x, y, top + high), [(-4, r), (-3, r * 1.45), (1, r * 1.4), (1.2, r)], 8 if lod else 14, BLACK)
        for z in np.arange(top + 96, top + high - 8, 22.0):
            platform(k, x, y, float(z), r, lamps=2)
    # The stair tower up the face: a scale that anyone knows.
    lattice(k, -27, -13, top, top + 116, 2.4, 2.4, 29, leg=0.45, brace=0.22, tint=RUST)
    if not lod:
        for i in range(24):
            k.glow("warm", (-27, -15.6, top + 4 + i * 4.7), (0.5, 0.2, 0.5))
    k.glow("red", (-10, 6, top + 122), (1.4, 1.4, 1.4))
    return k.build(reach=8.0, strength=0.6)


def flare_stack(lod):
    """A lone flare, 46 m, for the valley."""
    k = Kit("FlareStack", lod)
    k.prism(concrete, [(-4, 0), (4, 0), (3, 2), (-3, 2)], -4, 4, MID, bevel=0.2)
    stack(k, 0, 0, 2, 46, 0.7)
    tank(k, 6.5, 2, 0, 2.6, 8, MID)
    k.tube(steel, [(6.5, 2, 5), (2.5, 1, 6), (0.6, 0, 9)], 0.35, 8, DARK)
    return k.build(reach=2.0)


def crawler(lod):
    """A haul truck left on a bench: tracks, a hopper heaped with ore and a lit cab."""
    k = Kit("Crawler", lod)
    for x in (-3.2, 3.2):
        k.prism(steel, [(x - 1.0, 0), (x + 1.0, 0), (x + 1.0, 2.1), (x - 1.0, 2.1)], -5.2, 5.2, BLACK, bevel=0.5)
        for i in range(5):
            k.lathe(steel, (x, -4 + i * 2, 1.05), [(-1.1, 0.2), (-1.08, 0.8), (1.08, 0.8), (1.1, 0.2)], 8 if lod else 14, DARK, axis=(1, 0, 0))
    k.box(steel, (0, 0, 2.7), (6.0, 11.4, 1.2), OCHRE, bevel=0.2)
    k.prism(steel, [(-3.4, 3.3), (3.4, 3.3), (4.3, 6.8), (-4.3, 6.8)], -5.4, 1.8, OCHRE, bevel=0.2)
    k.box(steel, (-1.9, 4.2, 4.9), (2.6, 2.8, 3.0), MID, bevel=0.3)
    k.glow("amber", (-1.9, 5.64, 5.4), (2.0, 0.06, 0.9))
    k.tube(steel, [(2.3, 3.6, 3.3), (2.3, 3.6, 7.6)], 0.4, 8, BLACK)
    if not lod:
        heap = rocks.Pile()
        heap.scree(rocks.footprint(0, 0, 3, 3, 0.4, 0.8), 2.0, slope=0.7)
        stone(k, heap, 0.5, 160, 771, 0.25, tint=DARK, at=(0, -1.8, 6.4))
    return k.build(reach=1.5)


def carrier(name):
    """A module of one speck of geometry, under the valley floor wherever it is placed."""
    k = Kit(name)
    k.add(concrete, [(0, 0, 0), (0.001, 0, 0), (0, 0.001, 0)], [(0, 1, 2)])
    k.project()
    obj = join(k.m, name, None, occlusion=lambda part: np.ones((len(part.t), 3)))
    print(name, len(obj.data.polygons), "triangles")


def pair(name, make):
    return [make(0), make(1)]


def build(out):
    clear_scene()
    for name, seed, tall, kind in (("WallA", 501, 110, 0), ("WallB", 511, 112, 1), ("WallC", 521, 104, 2)):
        pair(name, lambda lod: wall_module(name, lod, seed, tall, kind))
    for make in (mesa, butte, spire, fin, arch, plinth, chock):
        pair("", make)
    ridge(1)
    pair("Boulder", lambda lod: boulder("Boulder", lod, 661, 3.0, 220))
    boulder("Rubble", 0, 671, 1.1, 70)
    pair("", barrier)
    pair("", lambda lod: barrier(lod, -1))
    kerb(0)
    pair("", gantry)
    for make in (pier_head, pier_shaft):
        make(0)
    pair("", gallery_bay)
    gallery_end(0)
    fixture_strip(0)
    fixture_bracket(0)
    for make in (mast, pipeline, conveyor, trestle, refinery_mesa, refinery, furnace, flare_stack, crawler):
        pair("", make)
    for name in ("DeckMaps", "DustMaps", "SandstoneSample"):
        carrier(name)
    export(out, export_vertex_color="ACTIVE")
    clear_scene()
