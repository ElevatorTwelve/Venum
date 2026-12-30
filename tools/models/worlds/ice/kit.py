"""Glass Tide's kit: ice formations, the cryo-harvesting rig and the track furniture.

Four shared materials, so that modules batch: ice, snow, frosted metal and one sign atlas.
UVs are box projections in metres over tiling textures; lights map onto the atlas. Vertex
colours tint (deep blue in the hollows, frost white on what faces up) and occlude.
The list of modules with their sizes is in src/view/worlds/ice/kit.ts.
"""

import math

import bmesh
import numpy as np
from common import Model, clear_scene, export, face_normals, join, material, vertex_occlusion
from mathutils import Vector, noise

from .textures import SIGNS

ICE = material("ic_ice", "5c92b8", 0.0, 0.2)
SNOW = material("ic_snow", "c4d8ea", 0.0, 0.8)
METAL = material("ic_metal", "6a7686", 0.6, 0.45)
SIGN = material("ic_signs", "101418", 0.2, 0.4)

# Metres covered by one repeat of each material.
TILE = {"ic_ice": 12, "ic_snow": 8, "ic_metal": 4}
# Vertex tints, as linear multipliers of the material's texture.
WHITE, PALE, MID, DARK, BLACK = (1, 1, 1), (0.72, 0.78, 0.86), (0.42, 0.46, 0.53), (0.17, 0.19, 0.23), (0.05, 0.055, 0.07)
FROST = (0.95, 1.0, 1.0)
# Insulation and rust.
HULL, COPPER = (0.55, 0.6, 0.66), (0.62, 0.34, 0.2)


class Kit:
    """One module: parts of a common.Model with tints and atlas regions."""

    def __init__(self, name, lod=0):
        self.name = name + ("_far" if lod else "")
        self.lod = lod
        self.m = Model(lod)
        self.m.name = self.name
        self.rng = np.random.default_rng(sum(map(ord, name)) * 7 + len(name))
        # One-segment chamfers, for modules that stand by the hundred.
        self.crisp = False

    def _done(self, part, tint):
        part.tint = tint
        return part

    # Hard surfaces ----------------------------------------------------------------------------

    def box(self, mat, centre, size, tint=WHITE, bevel=0.0, **turn):
        return self._done(self.m.box("b", mat, centre, size, bevel=0 if self.lod else bevel, crisp=self.crisp, **turn), tint)

    def prism(self, mat, profile, y0, y1, tint=WHITE, bevel=0.0):
        """An (x, z) outline extruded along y."""
        sections = [[Vector((x, y, z)) for x, z in profile] for y in (y0, y1)]
        return self._done(self.m.rings("p", mat, sections, bevel=0 if self.lod else bevel, crisp=self.crisp), tint)

    def beam(self, mat, a, b, w, h=None, tint=WHITE):
        a, b = Vector(a), Vector(b)
        d = (b - a).normalized()
        u = d.cross(Vector((0, 0, 1))).normalized() if abs(d.z) < 0.99 else d.orthogonal().normalized()
        v = d.cross(u)
        h = h or w
        ring = [(-w / 2, -h / 2), (w / 2, -h / 2), (w / 2, h / 2), (-w / 2, h / 2)]
        return self._done(self.m.rings("s", mat, [[p + u * x + v * y for x, y in ring] for p in (a, b)]), tint)

    def tube(self, mat, points, radius, n=6, tint=WHITE, samples=1):
        return self._done(self.m.tube("u", mat, points, radius, n, samples), tint)

    def lathe(self, mat, origin, axis, profile, n, tint=WHITE, caps=True):
        return self._done(self.m.lathe("l", mat, origin, axis, profile, n, caps), tint)

    # Lights ------------------------------------------------------------------------------------

    def panel(self, region, centre, right, up, size):
        """A quad showing one atlas region, facing right x up."""
        c, r, u = Vector(centre), Vector(right).normalized(), Vector(up).normalized()
        w, h = size[0] / 2, size[1] / 2
        quad = [c - r * w - u * h, c + r * w - u * h, c + r * w + u * h, c - r * w + u * h]
        part = self.m.add("sg", SIGN, quad, [(0, 1, 2, 3)])
        u0, v0, u1, v1 = SIGNS[region]
        at = np.array([[(v - quad[0]).dot(r) / (2 * w), (v - quad[0]).dot(u) / (2 * h)] for v in map(Vector, part.v)])
        uv = at * (u1 - u0, v1 - v0) + (u0, v0)
        part.uv = uv[part.t]
        n, _ = face_normals(part.v, part.t)
        front = np.array(r.cross(u))
        for f in np.nonzero(n @ front < 0)[0]:
            part.t[f] = part.t[f][::-1]
            part.uv[f] = part.uv[f][::-1]
        part.tint = WHITE
        return part

    def _flat(self, part, region):
        u0, v0, u1, v1 = SIGNS[region]
        part.uv = np.tile(np.array(((u0 + u1) / 2, (v0 + v1) / 2)), (len(part.t), 3, 1))
        part.tint = WHITE
        return part

    def strip(self, colour, centre, size, **turn):
        return self._flat(self.m.box("g", SIGN, centre, size, **turn), colour)

    def glow(self, colour, path, radius, n=4):
        return self._flat(self.m.tube("g", SIGN, path, radius, n), colour)

    # Ice ----------------------------------------------------------------------------------------

    def hull(self, points, mat=None, tint=None, rough=0.0, cuts=0):
        """A broken block: the convex hull of `points`, its facets split and pushed about."""
        bm = bmesh.new()
        for p in points:
            bm.verts.new(tuple(p))
        bmesh.ops.convex_hull(bm, input=list(bm.verts))
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
        bmesh.ops.triangulate(bm, faces=list(bm.faces))
        if cuts and not self.lod:
            bmesh.ops.subdivide_edges(bm, edges=list(bm.edges), cuts=cuts, use_grid_fill=True)
            bmesh.ops.triangulate(bm, faces=list(bm.faces))
        bm.normal_update()
        if rough and not self.lod:
            for v in bm.verts:
                p = v.co * (1.7 / max(rough, 0.1) * 0.22)
                v.co += v.normal * (noise.noise(p) * rough + noise.noise(p * 2.7) * rough * 0.45)
        bm.verts.index_update()
        verts = [v.co.copy() for v in bm.verts]
        faces = sorted([tuple(v.index for v in f.verts) for f in bm.faces], key=lambda f: tuple(sorted(f)))
        bm.free()
        part = self.m.add("h", mat or ICE, verts, faces, crisp=True)
        part.tint = tint
        return part

    def block(self, centre, size, n=14, tilt=(0, 0, 0), mat=None, rough=0.0, cuts=0, tint=None, taper=1.0):
        """A random broken block filling about `size`, turned by (yaw, pitch, roll)."""
        from common import euler

        turn = euler(*tilt)
        c = Vector(centre)
        sx, sy, sz = (s / 2 for s in size)
        points = []
        for i in range(n):
            # Corners first, pulled in by chance, so that the block keeps flat broken faces.
            if i < 8:
                k = np.array((1 if i & 1 else -1, 1 if i & 2 else -1, 1 if i & 4 else -1)) * self.rng.uniform(0.6, 1.05, 3)
            else:
                k = self.rng.uniform(-1.1, 1.1, 3) * (0.8, 0.8, 1.0)
            shrink = taper if k[2] > 0 else 1.0
            points.append(c + turn @ Vector((k[0] * sx * shrink, k[1] * sy * shrink, k[2] * sz)))
        return self.hull(points, mat, tint, rough, cuts)

    def cap(self, centre, size, tilt=(0, 0, 0)):
        """A crust of wind-packed snow on top of a block."""
        return self.block(centre, size, 12, tilt, SNOW, 0, 0, WHITE)

    # Finishing ------------------------------------------------------------------------------------

    def project(self):
        for part in self.m.parts:
            if part.mat == SIGN:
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
        shade = vertex_occlusion(self.m, reach=reach, strength=0.7) if occlude and not self.lod else None
        low = min(p.v[:, 2].min() for p in self.m.parts)
        high = max(p.v[:, 2].max() for p in self.m.parts)

        def colour(part):
            return shade(part) if shade and part.mat != SIGN else np.ones((len(part.t), 3))

        obj = join(self.m, self.name, None, occlusion=colour)
        data = obj.data.color_attributes["AO"].data
        rgba = np.empty(len(data) * 4, np.float32)
        data.foreach_get("color", rgba)
        tints = []
        for p in self.m.parts:
            if p.tint is not None:
                tints.append(np.tile(p.tint, (len(p.t) * 3, 1)))
                continue
            # Ice: deep blue low down and underneath, frost where it faces the sky.
            n, _ = face_normals(p.v, p.t)
            z = p.v[p.t][:, :, 2]
            h = np.clip((z - low) / max(1.0, high - low), 0, 1)[..., None]
            up = np.clip((n[:, 2] - 0.45) / 0.45, 0, 1)[:, None, None]
            deep, body = np.array((0.16, 0.29, 0.42)), np.array((0.66, 0.78, 0.87))
            t = deep + (body - deep) * np.clip(h * 1.5, 0, 1)
            t = t + (np.array((1.25, 1.22, 1.18)) - t) * up * 0.85
            facet = 1 + 0.16 * np.sin(n[:, 0] * 23.1 + n[:, 1] * 17.7 + n[:, 2] * 11.3)[:, None, None]
            tints.append((t * facet).reshape(-1, 3))
        rgba.reshape(-1, 4)[:, :3] *= np.clip(np.concatenate(tints), 0, 1)
        data.foreach_set("color", rgba)
        print(self.name, len(obj.data.polygons), "triangles")
        return obj


# Track furniture -----------------------------------------------------------------------------


def mirror(k):
    for part in k.m.parts:
        part.v[:, 0] *= -1
        part.t = part.t[:, ::-1].copy()
        if hasattr(part, "uv"):
            part.uv = part.uv[:, ::-1].copy()


def chevrons(k, x, z, length, height):
    """The lit panel, read from the road (-X) with its arrows pointing forward."""
    # The atlas arrows point toward +u; facing -X, "right" for the viewer is -Y, so the
    # panel is laid with u running forward and its face turned to the road.
    part = k.panel("chevron", (x, 0, z), (0, -1, 0), (0, 0, 1), (length, height))
    u0, _, u1, _ = SIGNS["chevron"]
    part.uv[:, :, 0] = u0 + u1 - part.uv[:, :, 0]


def barrier(lod, side=1):
    """4 m of cryogenic rail: an insulated sill, a heated pipe on stanchions and a lit panel."""
    name = "Barrier" if side > 0 else "BarrierLeft"
    k = Kit(name, lod)
    k.crisp = True
    if lod:
        k.prism(METAL, [(-0.14, 0), (0.42, 0), (0.42, 1.0), (-0.14, 1.0)], -2, 2, MID)
        chevrons(k, -0.15, 0.56, 2.6, 0.46)
        k.strip("amber", (0.02, 0, 1.22), (0.07, 4, 0.07))
        if side < 0:
            mirror(k)
        return k.build(False)
    body = [(-0.18, 0), (0.4, 0), (0.4, 0.8), (0.24, 0.98), (-0.02, 1.0), (-0.13, 0.88), (-0.06, 0.74), (-0.09, 0.26), (-0.18, 0.18)]
    k.prism(METAL, body, -1.96, 1.96, MID, bevel=0.02)
    for y in (-1.88, 1.88):
        k.prism(METAL, [(-0.23, 0), (0.45, 0), (0.45, 0.84), (0.28, 1.05), (-0.04, 1.08), (-0.18, 0.92), (-0.12, 0.28), (-0.23, 0.2)], y - 0.11, y + 0.11, HULL, bevel=0.025)
        k.beam(METAL, (0.1, y, 0.95), (0.04, y, 1.34), 0.09, 0.12, DARK)
    k.box(METAL, (-0.09, 0, 0.56), (0.08, 2.82, 0.6), BLACK)
    chevrons(k, -0.14, 0.56, 2.62, 0.48)
    for z, h in ((0.89, 0.07), (0.23, 0.06)):
        k.box(METAL, (-0.13, 0, z), (0.14, 2.96, h), HULL, bevel=0.012)
    # Frost packed on the sill, ice teeth below it.
    k.box(SNOW, (0.12, 0, 1.0), (0.36, 3.5, 0.05), PALE, bevel=0.02)
    # The heated rail: a dark tube with a low ember line under it, sheathed at the joints.
    k.tube(METAL, [(0.04, -2, 1.3), (0.04, 2, 1.3)], 0.07, 6, HULL)
    k.strip("heat", (0.0, 0, 1.225), (0.025, 3.3, 0.025))
    for y in (-0.7, 0.7):
        k.tube(METAL, [(0.04, y - 0.09, 1.3), (0.04, y + 0.09, 1.3)], 0.1, 6, DARK)
    # Insulated pipework behind.
    for z, r in ((0.24, 0.1), (0.52, 0.07), (0.72, 0.045)):
        k.tube(METAL, [(0.52, -2, z), (0.52, 2, z)], r, 5, HULL if r > 0.06 else COPPER)
    for y in (-1.25, 0.15, 1.4):
        k.box(METAL, (0.5, y, 0.45), (0.14, 0.1, 0.72), DARK, bevel=0.01)
    k.strip("cyan", (-0.19, 0, 0.1), (0.015, 1.4, 0.03))
    if side < 0:
        k.project()
        mirror(k)
        shade = vertex_occlusion(k.m, reach=0.5, strength=0.65)
        obj = join(k.m, k.name, None, occlusion=lambda p: shade(p) if p.mat != SIGN else np.ones((len(p.t), 3)))
        data = obj.data.color_attributes["AO"].data
        rgba = np.empty(len(data) * 4, np.float32)
        data.foreach_get("color", rgba)
        rgba.reshape(-1, 4)[:, :3] *= np.concatenate([np.tile(p.tint, (len(p.t) * 3, 1)) for p in k.m.parts])
        data.foreach_set("color", rgba)
        print(k.name, len(obj.data.polygons), "triangles")
        return obj
    return k.build(True, 0.5)


def kerb(lod):
    """4 m of heated drain channel. The road is on -X."""
    k = Kit("Kerb", lod)
    k.box(METAL, (0.36, 0, 0.03), (0.16, 4, 0.1), MID, bevel=0.012)
    k.box(METAL, (-0.02, 0, -0.04), (0.6, 4, 0.04), BLACK)
    k.box(METAL, (-0.34, 0, 0.015), (0.06, 4, 0.05), HULL, bevel=0.008)
    for i in range(10):
        k.box(METAL, (-0.02, -1.8 + i * 0.4, 0.015), (0.58, 0.08, 0.03), MID)
    k.strip("cyan", (0.272, 0, 0.05), (0.012, 2.4, 0.018))
    return k.build(False)


def floodhead(k, x, y, z, aim):
    """A work light's hooded head at (x, y, z), looking toward `aim` (-1 or 1 along x) and down."""
    k.box(METAL, (x, y, z), (0.55, 1.05, 0.62), DARK, bevel=0.06)
    k.box(METAL, (x + aim * 0.34, y, z + 0.34), (0.5, 1.12, 0.07), HULL, bevel=0.01)
    k.panel("amber", (x + aim * 0.285, y, z - 0.03), (0, aim, 0), (0, 0, 1), (0.8, 0.36))


def beacon(lod):
    """An obstacle on a unit radius, 3.6 m tall before scaling: a frosted survey mast on a crushed
    ice footing, lamp panels at two heights so that it reads from far off."""
    k = Kit("Beacon", lod)
    rng = k.rng
    for i in range(0, 8, 2 if lod else 1):
        a = i * math.tau / 8
        k.block((math.cos(a) * 0.55, math.sin(a) * 0.55, 0.18), (0.55, 0.5, 0.42), 9, tuple(rng.uniform(-0.5, 0.5, 3)), tint=PALE)
    for dx, dy in ((-0.3, -0.3), (0.3, -0.3), (-0.3, 0.3), (0.3, 0.3)):
        k.beam(METAL, (dx, dy, 0.1), (dx * 0.45, dy * 0.45, 3.2), 0.1, tint=HULL)
    for z in (1.0, 2.0):
        k.box(METAL, (0, 0, z), (0.6, 0.6, 0.1), DARK, bevel=0.02)
    for z, half in ((1.5, 0.27), (2.62, 0.2)):
        k.box(METAL, (0, 0, z), (half * 2, half * 2, 0.62), BLACK, bevel=0.03)
        for s in (-1, 1):
            k.panel("amber", (0, s * (half + 0.012), z), (-s, 0, 0), (0, 0, 1), (half * 1.6, 0.46))
            k.panel("amber", (s * (half + 0.012), 0, z), (0, s, 0), (0, 0, 1), (half * 1.6, 0.46))
    k.box(SNOW, (0, 0, 3.25), (0.42, 0.42, 0.1), PALE, bevel=0.03)
    k.strip("red", (0, 0, 3.45), (0.18, 0.18, 0.24))
    return k.build(True, 0.6)


def work_light(lod):
    """A 9 m work light on a lattice mast, its arm toward +X."""
    k = Kit("WorkLight", lod)
    k.box(METAL, (0, 0, 0.3), (1.1, 1.1, 0.6), MID, bevel=0.08)
    for dx, dy in ((-0.24, -0.24), (0.24, -0.24), (-0.24, 0.24), (0.24, 0.24)):
        k.beam(METAL, (dx, dy, 0.5), (dx * 0.6, dy * 0.6, 8.8), 0.09, tint=HULL)
    if not lod:
        for i in range(8):
            z = 0.7 + i
            a = 0.24 - i * 0.012
            k.beam(METAL, (-a, -a, z), (a, -a, z + 1), 0.05, tint=MID)
            k.beam(METAL, (a, a, z), (-a, a, z + 1), 0.05, tint=MID)
            k.beam(METAL, (a, -a, z), (a, a, z + 1), 0.05, tint=MID)
        k.tube(METAL, [(0.3, 0, 0.5), (0.34, 0, 5), (0.2, 0, 8.8)], 0.05, 6, BLACK, samples=4)
    k.beam(METAL, (0, 0, 8.7), (1.5, 0, 9.05), 0.16, tint=MID)
    floodhead(k, 1.65, 0, 9.0, 1)
    k.box(SNOW, (1.65, 0, 9.36), (0.5, 1.0, 0.09), PALE, bevel=0.03)
    k.strip("red", (0, 0, 9.25), (0.12, 0.12, 0.12))
    return k.build(True, 0.8)


def start_gate(lod):
    """The start gate: two insulated towers on the ice and a heated truss, 26 m clear."""
    k = Kit("StartGate", lod)
    for s in (-1, 1):
        x = s * 15.9
        k.prism(METAL, [(x - 1.7, 0), (x + 1.7, 0), (x + 1.15, 1.9), (x - 1.15, 1.9)], -1.9, 1.9, MID, bevel=0.1)
        for dx in (-0.66, 0.66):
            for dy in (-0.66, 0.66):
                k.beam(METAL, (x + dx, dy, 1.6), (x + dx * 0.9, dy * 0.9, 12.2), 0.26, tint=HULL)
        for i in range(7):
            z = 1.9 + i * 1.45
            a, b = (-0.62, 0.62) if i % 2 else (0.62, -0.62)
            for dy in (-0.64, 0.64):
                k.beam(METAL, (x + a, dy, z), (x + b, dy, z + 1.45), 0.11, tint=MID)
                k.beam(METAL, (x - 0.66, dy, z), (x + 0.66, dy, z), 0.13, tint=DARK)
        # Insulated feed pipes up the outside, banded.
        for i, (dy, r) in enumerate(((-0.45, 0.26), (0.25, 0.19), (0.66, 0.1))):
            k.tube(METAL, [(x + s * 1.2, dy, 0.2), (x + s * 1.2, dy, 9.6), (x + s * 0.4, dy, 11.0), (x - s * 2.8, dy, 11.3)], r, 10 if not lod else 5, HULL if i < 2 else COPPER, samples=4)
            if not lod:
                for z in (1.5, 3.4, 5.3, 7.2, 9.0):
                    k.lathe(METAL, (x + s * 1.2, dy, z), (0, 0, 1), [(0, r * 1.22), (0.16, r * 1.22)], 12, DARK)
        k.prism(METAL, [(x - s * 1.0, 1.9), (x - s * 0.7, 1.9), (x - s * 0.7, 8.6), (x - s * 1.0, 7.9)], -0.9, -0.5, DARK, bevel=0.03)
        k.strip("amber", (x - s * 1.03, -0.72, 4.8), (0.07, 0.1, 5.2))
        k.beam(METAL, (x - s * 0.6, 0, 8.7), (x - s * 3.6, 0, 10.2), 0.45, tint=MID)
        k.box(METAL, (x, 0, 12.4), (2.0, 2.0, 0.34), DARK, bevel=0.06)
        k.box(SNOW, (x, 0, 12.62), (1.9, 1.9, 0.14), PALE, bevel=0.05)
        k.beam(METAL, (x, 0, 12.6), (x, 0, 17.5), 0.18, tint=HULL)
        k.strip("red", (x, 0, 17.6), (0.24, 0.24, 0.24))
    # The truss.
    for y in (-0.7, 0.7):
        for z in (10.2, 11.7):
            k.beam(METAL, (-15.9, y, z), (15.9, y, z), 0.3, tint=HULL)
    for i in range(19):
        x = -15.9 + 31.8 * i / 18
        for y in (-0.7, 0.7):
            k.beam(METAL, (x, y, 10.2), (x, y, 11.7), 0.14, tint=MID)
            if i < 18:
                n = -15.9 + 31.8 * (i + 1) / 18
                a, b = (10.2, 11.7) if i % 2 else (11.7, 10.2)
                k.beam(METAL, (x, y, a), (n, y, b), 0.11, tint=MID)
    k.tube(METAL, [(-15.2, 0, 11.95), (15.2, 0, 11.95)], 0.22, 10, HULL)
    k.box(SNOW, (0, 0, 12.2), (29.8, 0.5, 0.1), PALE, bevel=0.03)
    # Sign plate and lamps hung beneath.
    k.box(METAL, (0, -0.72, 9.45), (13.6, 0.2, 1.8), BLACK, bevel=0.03)
    for z in (8.45, 10.45):
        k.box(METAL, (0, -0.8, z), (13.9, 0.3, 0.14), HULL, bevel=0.02)
    for s in (-1, 1):
        for i in range(4):
            x = s * (8.2 + i * 1.45)
            k.box(METAL, (x, -0.72, 9.75), (0.75, 0.45, 0.62), DARK, bevel=0.05)
            k.panel("amber" if i % 2 else "red", (x, -0.96, 9.72), (1, 0, 0), (0, 0, 1), (0.46, 0.34))
            k.beam(METAL, (x, -0.6, 9.9), (x, -0.6, 10.2), 0.08, tint=MID)
        # Icicles of frost under the chord.
        if not lod:
            for i in range(22):
                x = s * (1.0 + i * 0.58)
                h = 0.15 + 0.45 * abs(math.sin(i * 7.3 + s))
                k.hull([(x - 0.06, 0.66, 10.08), (x + 0.06, 0.66, 10.08), (x, 0.76, 10.08), (x, 0.7, 10.08 - h)], tint=WHITE)
    return k.build(True, 1.2)


def pier_head(lod):
    """Under the deck: an insulated cross-head with its pipes. The pivot is its underside."""
    k = Kit("PierHead", lod)
    k.box(METAL, (0, 0, 3.6), (11.0, 2.2, 0.8), HULL, bevel=0.1)
    k.prism(METAL, [(-1.7, 0), (1.7, 0), (5.2, 3.2), (-5.2, 3.2)], -1.15, 1.15, MID, bevel=0.12)
    for s in (-1, 1):
        for y in (-1.3, 1.3):
            k.beam(METAL, (s * 1.6, y, 0.3), (s * 4.9, y, 3.0), 0.3, tint=DARK)
        k.box(METAL, (s * 3.9, 0, 4.12), (1.3, 1.4, 0.24), DARK, bevel=0.03)
        k.tube(METAL, [(s * 0.6, 1.4, 0), (s * 0.7, 1.45, 2.2), (s * 3.2, 1.4, 3.5), (s * 5.4, 1.35, 3.6)], 0.2, 10 if not lod else 5, COPPER, samples=5)
        if not lod:
            for i in range(9):
                x = s * (1.8 + i * 0.42)
                h = 0.4 + 0.9 * abs(math.sin(i * 5.1 + s * 2))
                k.hull([(x - 0.12, -1.2, 3.2), (x + 0.12, -1.2, 3.2), (x, -1.05, 3.2), (x, -1.14, 3.2 - h)], tint=WHITE)
    k.strip("amber", (0, -1.18, 2.6), (1.2, 0.05, 0.12))
    return k.build(True, 2.0)


def pier_shaft(lod):
    """10 m of pier, scalable in height: a sheathed column with two feed pipes."""
    k = Kit("PierShaft", lod)
    k.lathe(METAL, (0, 0, 0), (0, 0, 1), [(0, 1.35), (10, 1.35)], 16 if not lod else 8, MID, caps=False)
    for x in (-1.55, 1.55):
        k.tube(METAL, [(x, 0, 0), (x, 0, 10)], 0.22, 8 if not lod else 4, HULL)
    for z in (0.6, 3.6, 6.6, 9.4):
        k.lathe(METAL, (0, 0, z), (0, 0, 1), [(0, 1.5), (0.35, 1.5)], 16 if not lod else 8, HULL)
    k.strip("amber", (0, -1.4, 7.6), (0.1, 0.06, 1.4))
    return k.build(True, 1.5)


# Ice formations --------------------------------------------------------------------------------


def floe(lod):
    """Loose rubble, 7 m across and knee to head high."""
    k = Kit("Floe", lod)
    rng = k.rng
    for i in range(0, 9, 3 if lod else 1):
        s = rng.uniform(0.5, 2.4)
        k.block((rng.uniform(-3, 3), rng.uniform(-3, 3), s * 0.22), (s * 1.7, s * 1.5, s), 10, tuple(rng.uniform(-0.5, 0.5, 3)))
    return k.build(True, 1.0)


def boulder(lod):
    """An obstacle of ice on a unit radius: shards of a fallen plate, all leaning one way, frozen
    into a collar of crushed ice, dark at the core and pale where they have broken, with an amber
    warning lamp frozen among them."""
    k = Kit("Boulder", lod)
    rng = k.rng
    lean = 0.3

    def shard(x, y, w, t, h, yaw, tint):
        # Dark frozen ice without the light through it, which lays flat blue on a near face.
        from common import euler

        turn = euler(yaw, 0, lean + rng.uniform(-0.08, 0.08))
        points = []
        # A blade: a ragged foot, shoulders at uneven heights and an off-centre point.
        outline = ((-0.5, 0), (0.5, 0), (0.46, 0.45), (rng.uniform(0.05, 0.3), 1.0), (-0.12, 0.78), (-0.44, 0.62))
        for u, v in outline:
            for side in (-0.5, 0.5):
                thin = 1 - 0.7 * v
                points.append(Vector((x, y, 0)) + turn @ Vector((u * w, side * t * thin + rng.uniform(-0.03, 0.03), v * h)))
        k.hull(points, METAL, tint, rough=0.07, cuts=1)
        if not lod:
            # Frost crusted over the broken point.
            tip = [p for p in points if (p - Vector((x, y, 0))).length > h * 0.72]
            if len(tip) >= 4:
                k.hull(tip + [sum(tip, Vector()) / len(tip) - Vector((0, 0, h * 0.2))], SNOW, FROST)

    shard(-0.05, 0.0, 1.15, 0.6, 2.2, 0.1, BLACK)
    shard(0.45, -0.3, 0.7, 0.4, 1.45, 0.7, DARK)
    shard(-0.5, 0.3, 0.65, 0.35, 1.2, -0.5, DARK)
    if not lod:
        shard(0.2, 0.45, 0.55, 0.3, 0.9, 1.4, MID)
        shard(-0.35, -0.42, 0.5, 0.3, 0.75, -1.2, MID)
    for i in range(0, 14, 7 if lod else 1):
        a = i * 0.449 * 2
        s = rng.uniform(0.16, 0.36)
        k.block((math.cos(a) * 0.76, math.sin(a) * 0.66, s * 0.3), (s * 1.3, s * 1.1, s), 9, tuple(rng.uniform(-0.6, 0.6, 3)), mat=SNOW, tint=PALE)
    # The warning lamp: a slim lantern standing clear of the ice, seen from either way.
    for y in (-0.72, 0.72):
        k.beam(METAL, (0.12, y, 0.0), (0.12, y, 1.1), 0.1, tint=DARK)
        k.strip("amber", (0.12, y, 1.5), (0.22, 0.22, 0.68))
        k.box(METAL, (0.12, y, 1.96), (0.36, 0.36, 0.1), DARK)
    # Drawn within its collision radius.
    for part in k.m.parts:
        part.v[:, :2] *= 0.92
    return k.build(True, 0.6)


# The landmark and its works ----------------------------------------------------------------------


def lattice(k, base, top, z0, z1, bays, chord, brace):
    """A square lattice mast tapering from half width `base` to `top`."""
    def at(i, sx, sy):
        t = i / bays
        a = base + (top - base) * t
        return (sx * a, sy * a, z0 + (z1 - z0) * t)

    corners = ((-1, -1), (1, -1), (1, 1), (-1, 1))
    for sx, sy in corners:
        k.beam(METAL, at(0, sx, sy), at(bays, sx, sy), chord, tint=HULL)
    for i in range(bays):
        for j, (sx, sy) in enumerate(corners):
            tx, ty = corners[(j + 1) % 4]
            k.beam(METAL, at(i, sx, sy), at(i + 1, tx, ty), brace, tint=MID)
            if not k.lod:
                k.beam(METAL, at(i + 1, tx, ty), at(i + 1, sx, sy), brace, tint=DARK)


def drum(k, centre, radius, length, n, axis=(1, 0, 0)):
    """An ice-processing drum on saddles: banded, with a lit inspection line."""
    c, a = Vector(centre), Vector(axis).normalized()
    across = a.cross(Vector((0, 0, 1))).normalized()
    start = c - a * (length / 2)
    k.lathe(METAL, start, a, [(0, radius * 0.6), (0.06 * length, radius), (0.94 * length, radius), (length, radius * 0.6)], n, MID)
    for t in (0.14, 0.38, 0.62, 0.86):
        k.lathe(METAL, start + a * (t * length), a, [(0, radius * 1.07), (0.05 * length, radius * 1.07)], n, HULL)
    for t in (-0.3, 0.3):
        p = c + a * (t * length)
        for s in (-1, 1):
            k.beam(METAL, p + across * (s * radius * 0.9) - Vector((0, 0, radius * 1.9)), p + across * (s * radius * 0.45) - Vector((0, 0, radius * 0.5)), radius * 0.22, tint=DARK)
    for s in (-1, 1):
        k.strip("amber", tuple(c + across * (s * radius * 1.02)), (length * 0.2 if abs(a.x) > 0.5 else 0.3, 0.3 if abs(a.x) > 0.5 else length * 0.2, 0.3))


def tower(lod):
    """The cryo-harvester: a drill tower and a cable-stayed mast over their drums, 250 m high.

    The pivot is at the melt pool's surface; the drill string goes down into it.
    """
    k = Kit("Tower", lod)
    n = 24 if not lod else 10
    # Four splayed legs on pontoons, round the pool.
    for sx in (-1, 1):
        for sy in (-1, 1):
            foot, knee = (sx * 66, sy * 66, -6), (sx * 21, sy * 21, 62)
            k.lathe(METAL, (sx * 66, sy * 66, -8), (0, 0, 1), [(0, 10), (10, 10), (13, 7)], n, MID)
            for d in (-2.2, 2.2):
                k.beam(METAL, (foot[0] + d, foot[1], 4), (knee[0] + d * 0.6, knee[1], knee[2]), 3.8, tint=HULL)
                k.beam(METAL, (foot[0], foot[1] + d, 4), (knee[0], knee[1] + d * 0.6, knee[2]), 3.8, tint=HULL)
            if not lod:
                for i in range(6):
                    t, u = i / 6, (i + 1) / 6
                    p = [Vector(foot) * (1 - x) + Vector(knee) * x for x in (t, u)]
                    k.beam(METAL, p[0] + Vector((-2.2, 0, 0)), p[1] + Vector((2.2, 0, 0)), 0.8, tint=MID)
                    k.beam(METAL, p[0] + Vector((0, -2.2, 0)), p[1] + Vector((0, 2.2, 0)), 0.8, tint=MID)
            k.strip("amber", (sx * 66, sy * 76.4, 1.0), (2.4, 0.4, 1.0))
    # Bracing across the splayed legs: the lower third reads as one dark mass.
    if not lod:
        for z, half in ((20, 50), (42, 34)):
            for s in (-1, 1):
                k.beam(METAL, (-half, s * half, z), (half, s * half, z), 2.6, tint=DARK)
                k.beam(METAL, (s * half, -half, z), (s * half, half, z), 2.6, tint=DARK)
    # The working deck.
    k.box(METAL, (0, 0, 64), (48, 48, 5), MID, bevel=0.8)
    k.box(METAL, (0, 0, 60), (40, 40, 3), DARK, bevel=0.5)
    k.box(SNOW, (0, 0, 66.8), (46, 46, 0.6), PALE)
    for s in (-1, 1):
        k.panel("window", (s * 13, -24.1, 64), (1, 0, 0), (0, 0, 1), (16, 3.2))
        k.panel("window", (24.1, s * 13, 64), (0, 1, 0), (0, 0, 1), (16, 3.2))
        k.panel("window", (-24.1, s * 13, 64), (0, -1, 0), (0, 0, 1), (16, 3.2))
    for i in range(-5, 6):
        k.beam(METAL, (i * 4.6, -24, 66), (i * 4.6, -24, 69), 0.3, tint=MID)
    k.tube(METAL, [(-24, -24, 69), (24, -24, 69), (24, 24, 69), (-24, 24, 69), (-24, -24, 69)], 0.3, 6, HULL)
    # One strong amber level at mid height, lit on every face.
    k.box(METAL, (0, 0, 118), (30, 30, 7), DARK, bevel=0.6)
    for s in (-1, 1):
        for i in (-1, 0, 1):
            k.strip("amber", (i * 8.5, s * 15.2, 118), (6.4, 0.4, 2.6))
            k.strip("amber", (s * 15.2, i * 8.5, 118), (0.4, 6.4, 2.6))
    # Processing drums on the deck and hung below it.
    drum(k, (-13, -10, 75), 6.0, 20, n)
    drum(k, (13, 11, 74), 5.0, 22, n, (0, 1, 0))
    drum(k, (0, 0, 48), 7.5, 30, n)
    k.box(METAL, (15, -14, 72), (13, 11, 11), HULL, bevel=0.8)
    k.panel("window", (15, -19.6, 74), (1, 0, 0), (0, 0, 1), (10, 3))
    # The derrick and the mast.
    lattice(k, 14, 5, 66, 182, 8 if not lod else 4, 3.4, 1.5)
    # The process column up the derrick's heart, banded and lit: what reads from far off.
    k.lathe(METAL, (0, 0, 66), (0, 0, 1), [(0, 7.5), (40, 7.5), (48, 4.2), (116, 3.4)], n, MID)
    for z, r in ((76, 8.2), (92, 8.2), (108, 7.4), (140, 4.6), (168, 4.2)):
        k.lathe(METAL, (0, 0, z), (0, 0, 1), [(0, r), (2.2, r)], n, HULL)
        for s in (-1, 1):
            k.strip("amber", (s * r * 0.55, -r * 0.92, z - 2.5), (2.6, 0.6, 1.3))
    k.box(METAL, (0, 0, 183), (13, 13, 4), MID, bevel=0.6)
    lattice(k, 3.4, 1.0, 185, 246, 7 if not lod else 3, 1.7, 0.8)
    for z in (122, 183):
        k.box(METAL, (0, 0, z), (20 - (z - 122) * 0.1, 20 - (z - 122) * 0.1, 1.2), DARK, bevel=0.3)
        for s in (-1, 1):
            k.strip("amber", (s * 8, -10 + (z - 122) * 0.05, z), (2.2, 0.3, 0.7))
    k.strip("red", (0, 0, 247.5), (1.6, 1.6, 1.6))
    # Stays from the mast to anchors on the ice.
    for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
        anchor = (sx * 118, sy * 118, -2)
        k.box(METAL, anchor, (9, 9, 7), DARK, bevel=0.8)
        for z, r in ((182, 1.0), (232, 0.7)):
            k.beam(METAL, (sx * 2, sy * 2, z), anchor, r, tint=MID)
    # The drill string into the pool, its guides and the feed lines out to shore.
    k.tube(METAL, [(0, 0, -30), (0, 0, 66)], 2.4, 12 if not lod else 6, HULL)
    for z in (4, 18, 32):
        k.lathe(METAL, (0, 0, z), (0, 0, 1), [(0, 3.6), (1.6, 3.6)], 14 if not lod else 8, MID)
    for s in (-1, 1):
        k.tube(METAL, [(s * 6, 6, 50), (s * 22, 20, 30), (s * 48, 30, 6), (s * 95, 34, 1)], 1.6, 10 if not lod else 5, COPPER, samples=6)
    return k.build(True, 6.0)


def pylon(lod):
    """A 122 m relay mast that carries the harvester's line, its crossarm along x."""
    k = Kit("Pylon", lod)
    k.box(METAL, (0, 0, 3), (30, 30, 6), DARK, bevel=1.0)
    lattice(k, 12, 2.6, 6, 112, 7 if not lod else 3, 2.4, 1.1)
    k.box(METAL, (0, 0, 118), (24, 3.5, 3), MID, bevel=0.3)
    for s in (-1, 1):
        k.beam(METAL, (s * 11, 0, 118), (s * 2, 0, 103), 0.9, tint=HULL)
        k.tube(METAL, [(s * 9, 0, 117), (s * 9, 0, 111)], 0.7, 6, DARK)
    for z in (30, 85):
        half = 12 - (z - 6) / 106 * 9.4
        k.box(METAL, (0, 0, z), (half * 2 + 3, half * 2 + 3, 1.4), DARK, bevel=0.2)
        for s in (-1, 1):
            k.strip("amber", (s * half * 0.5, -half - 1.6, z + 1.4), (2.6, 0.5, 1.6))
            k.strip("amber", (-half - 1.6, s * half * 0.5, z + 1.4), (0.5, 2.6, 1.6))
    k.strip("red", (0, 0, 122), (1.4, 1.4, 1.4))
    return k.build(True, 4.0)


def tank(lod):
    """A field drum on the ice beside the course, 14 m long, with its lines."""
    k = Kit("Drum", lod)
    drum(k, (0, 0, 6.2), 3.4, 14, 20 if not lod else 9)
    if not lod:
        k.box(SNOW, (0, 0, 9.55), (12, 2.6, 0.4), PALE, bevel=0.15)
        k.tube(METAL, [(-7, 0, 6.2), (-9.5, 0, 6), (-10, 0, 3), (-10, 0, 0)], 0.5, 8, COPPER, samples=5)
        k.tube(METAL, [(7, 0, 5), (9, 0, 4), (9.4, 0, 0)], 0.35, 8, HULL, samples=5)
    k.box(METAL, (0, 0, 0.35), (15, 8, 0.7), DARK, bevel=0.1)
    return k.build(True, 2.0)


def pipe(lod):
    """16 m of insulated line on trestles, running along y."""
    k = Kit("Pipe", lod)
    for x, r, z in ((-0.7, 0.55, 2.0), (0.75, 0.38, 1.85)):
        k.tube(METAL, [(x, -8, z), (x, 8, z)], r, 12 if not lod else 5, HULL if x < 0 else COPPER)
        for y in (-5, 0, 5):
            k.tube(METAL, [(x, y - 0.14, z), (x, y + 0.14, z)], r * 1.18, 12 if not lod else 5, DARK)
    for y in (-6, 6):
        for x in (-1.2, 1.2):
            k.beam(METAL, (x, y, 0), (x * 0.8, y, 1.4), 0.22, tint=MID)
        k.box(METAL, (0, y, 1.35), (2.6, 0.4, 0.25), MID, bevel=0.04)
    return k.build(True, 1.0)


def gap_lip(lod):
    """The broken deck's end. Pivot at the deck's centre, its face toward +y (over the drop)."""
    k = Kit("GapLip", lod)
    k.strip("amber", (0, -0.14, 0.1), (26.8, 0.16, 0.08))
    for s in (-1, 1):
        k.box(METAL, (s * 13.75, -0.45, 0.55), (0.42, 0.7, 1.5), DARK, bevel=0.08)
        k.panel("amber", (s * 13.75, -0.09, 0.8), (-1, 0, 0), (0, 0, 1), (0.26, 0.7))
    # A deep box beam under the slab, then raking struts back to the structure.
    k.box(METAL, (0, -1.6, -2.35), (29, 2.6, 1.3), MID, bevel=0.15)
    k.box(METAL, (0, -0.25, -1.9), (28.6, 0.2, 0.5), DARK, bevel=0.03)
    for i in range(10):
        k.panel("hazard", (-12.6 + i * 2.8, -0.12, -1.9), (-1, 0, 0), (0, 0, 1), (2.4, 0.36))
    for x in (-12, -6, 0, 6, 12):
        k.beam(METAL, (x, -2, -2.8), (x, -11, -6.8), 0.55, tint=HULL)
        k.beam(METAL, (x, -11, -6.8), (x, -15, -1.8), 0.45, tint=MID)
        k.beam(METAL, (x, -8, -1.8), (x, -11, -6.8), 0.3, tint=DARK)
    k.tube(METAL, [(-14, -11, -6.8), (14, -11, -6.8)], 0.4, 10 if not lod else 5, COPPER)
    for x in (-10, 10):
        k.box(METAL, (x, -0.55, -2.9), (1.1, 0.7, 0.7), DARK, bevel=0.08)
        k.panel("cyan", (x, -0.18, -2.95), (-1, 0, 0), (0, 0, 1), (0.8, 0.4))
    if not lod:
        for i in range(34):
            x = -14 + i * 0.85
            h = 0.5 + 2.4 * abs(math.sin(i * 3.7)) ** 3
            k.hull([(x - 0.2, -0.5, -3.0), (x + 0.2, -0.5, -3.0), (x, -0.1, -3.0), (x, -0.3, -3.0 - h)], tint=WHITE)
    return k.build(True, 2.0)


def maps(lod):
    """Never placed: the loader hangs the ground's, the deck's and the slick sheets' maps on it."""
    k = Kit("Maps", lod)
    k.box(METAL, (0, 0, 0), (0.1, 0.1, 0.1), MID)
    return k.build(False)


def under_deck(lod):
    """12 m of coffered structure under the main deck, where the channel passes beneath it."""
    k = Kit("Underdeck", lod)
    # The deck's underside is at z = 0. Insulated soffit panels cover it from edge to edge.
    for i, x in enumerate((-12.1, -8.65, -3.5, 0, 3.5, 8.65, 12.1)):
        w = 3.3 if abs(x) > 7 else 3.36
        for j, y in enumerate((-4, 0, 4)):
            k.box(METAL, (x, y, -0.06), (w, 3.75, 0.08), (0.1, 0.12, 0.16) if (i + j) % 3 else (0.17, 0.2, 0.25), bevel=0.02)
    # Cross beams every 4 m and two deep girders.
    for y in (-6, -2, 2):
        k.box(METAL, (0, y, -0.42), (28.4, 0.34, 0.66), DARK, bevel=0.05)
        k.box(METAL, (0, y, -0.78), (28.4, 0.5, 0.08), MID, bevel=0.02)
    for x in (-6.9, 6.9):
        k.box(METAL, (x, 0, -0.75), (0.55, 12, 1.3), MID, bevel=0.07)
        k.box(METAL, (x, 0, -1.42), (0.85, 12, 0.1), HULL, bevel=0.02)
    for x, r in ((-10.6, 0.4), (-9.7, 0.2), (-9.2, 0.12), (10.3, 0.4), (1.3, 0.16)):
        k.tube(METAL, [(x, -6, -0.95), (x, 6, -0.95)], r, 10 if not lod else 5, COPPER if r < 0.25 else HULL)
    # Cold lamps in hoods between the girders.
    for x in (-4.2, 4.2):
        k.box(METAL, (x, 0, -0.34), (0.66, 3.4, 0.4), BLACK, bevel=0.05)
        k.panel("cyan", (x, 0, -0.55), (1, 0, 0), (0, -1, 0), (0.3, 3.0))
    return k.build(True, 1.2)


def channel_rib(lod):
    """A frame across the secret channel, 9.6 m clear and 7.1 m high, with two lamps.

    Nothing over the deck hangs below 6.3 m: ships fly under 6."""
    k = Kit("ChannelRib", lod)
    for s in (-1, 1):
        k.box(METAL, (s * 5.5, 0, 3.35), (0.65, 0.9, 7.3), MID, bevel=0.08)
        k.box(METAL, (s * 5.7, 0, 0.2), (0.9, 1.4, 0.7), DARK, bevel=0.1)
        k.beam(METAL, (s * 5.3, 0, 6.1), (s * 3.2, 0, 7.45), 0.4, tint=HULL)
        k.panel("cyan", (s * 5.16, 0, 2.6), (0, s, 0), (0, 0, 1), (0.2, 3.4))
        k.tube(METAL, [(s * 5.95, -0.2, 0), (s * 5.95, -0.2, 6.9)], 0.17, 8 if not lod else 4, COPPER)
    k.box(METAL, (0, 0, 7.55), (11.6, 0.8, 0.55), MID, bevel=0.08)
    k.tube(METAL, [(-5.6, 0, 8.0), (5.6, 0, 8.0)], 0.2, 8 if not lod else 4, HULL)
    k.box(SNOW, (0, 0, 8.25), (10.5, 0.5, 0.1), PALE)
    for x in (-2.6, 2.6):
        k.box(METAL, (x, 0, 7.2), (0.9, 0.5, 0.2), DARK, bevel=0.03)
        k.panel("amber", (x, 0, 7.08), (1, 0, 0), (0, -1, 0), (0.66, 0.3))
    if not lod:
        for i in range(30):
            x = -4.8 + i * 0.33
            h = 0.1 + 0.5 * abs(math.sin(i * 2.9)) ** 4
            k.hull([(x - 0.07, 0.3, 7.3), (x + 0.07, 0.3, 7.3), (x, 0.42, 7.3), (x, 0.36, 7.3 - h)], tint=WHITE)
    return k.build(True, 1.0)


def marker(lod):
    """A 2.4 m ice-survey post with an amber cap, for the edges of the slick sheets."""
    k = Kit("Marker", lod)
    k.box(METAL, (0, 0, 0.12), (0.5, 0.5, 0.24), DARK, bevel=0.05)
    k.beam(METAL, (0, 0, 0.1), (0, 0, 2.2), 0.12, tint=HULL)
    k.box(METAL, (0, 0, 1.55), (0.2, 0.2, 0.5), BLACK, bevel=0.02)
    k.strip("amber", (0, 0, 2.32), (0.17, 0.17, 0.24))
    k.box(METAL, (0, 0, 2.48), (0.24, 0.24, 0.07), MID)
    return k.build(True, 0.4)


def build(out):
    clear_scene()
    far = (floe, boulder, beacon, tower, pylon, tank, pipe, work_light, under_deck, channel_rib)
    for lod in (0, 1):
        barrier(lod, 1)
        barrier(lod, -1)
        for make in far:
            make(lod)
    for make in (kerb, start_gate, pier_head, pier_shaft, gap_lip, marker, maps):
        make(0)
    export(out, export_vertex_color="ACTIVE")
    clear_scene()
