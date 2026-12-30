"""Neon Harbor's environment kit: barriers, gate, piers, towers, megastructures and clutter.

Five shared materials for every module, so that they batch: concrete, painted metal, two
facades and one sign atlas. UVs are box projections in metres over tiling textures; signs
and light strips map onto regions of the atlas. Vertex colours tint and occlude.
Pivot at the base centre of each module; see src/view/kit.ts for the list.
"""

import math

import numpy as np
from common import Model, clear_scene, export, face_normals, join, material, vertex_occlusion
from mathutils import Vector

from .textures import SIGNS

concrete = material("hb_concrete", "8a9098", 0.04, 0.78)
metal = material("hb_metal", "3a424e", 0.55, 0.45)
wall_a = material("hb_facade_a", "20262e", 0.6, 0.3)
wall_b = material("hb_facade_b", "241f22", 0.5, 0.35)
wall_c = material("hb_facade_c", "1c2228", 0.6, 0.35)
sign = material("hb_signs", "101418", 0.2, 0.4)

# Metres covered by one repeat of each material: (across, up).
TILE = {"hb_concrete": (4, 4), "hb_metal": (4, 4), "hb_facade_a": (19.2, 48), "hb_facade_b": (19.2, 48), "hb_facade_c": (19.2, 48), "hb_signs": (4, 4)}
# Vertex tints, as linear multipliers of the material's texture.
LIGHT, MID, DARK, BLACK, RUST = (1.0, 1.0, 1.0), (0.5, 0.52, 0.56), (0.2, 0.22, 0.26), (0.06, 0.07, 0.09), (0.55, 0.16, 0.06)


class Kit:
    """One module. Wraps a common.Model and records tints and atlas regions."""

    def __init__(self, name, lod=0):
        self.name = name
        self.m = Model(lod)
        self.m.name = name

    def _done(self, part, tint):
        part.tint = tint
        return part

    def box(self, mat, centre, size, tint=LIGHT, bevel=0.0, **turn):
        return self._done(self.m.box("b", mat, centre, size, bevel=bevel, **turn), tint)

    def prism(self, mat, profile, y0, y1, tint=LIGHT, bevel=0.0):
        """An (x, z) outline extruded along y."""
        sections = [[Vector((x, y, z)) for x, z in profile] for y in (y0, y1)]
        return self._done(self.m.rings("p", mat, sections, bevel=bevel), tint)

    def tower(self, mat, outline, z0, z1, tint=LIGHT, taper=1.0, shift=(0, 0)):
        """An (x, y) footprint extruded upward, with a metal roof."""
        low = [Vector((x, y, z0)) for x, y in outline]
        high = [Vector((x * taper + shift[0], y * taper + shift[1], z1)) for x, y in outline]
        part = self._done(self.m.rings("t", mat, [low, high], caps=False), tint)
        self._done(self.m.add("r", metal, high, [tuple(range(len(high)))]), DARK)
        return part

    def beam(self, mat, a, b, w, h=None, tint=LIGHT):
        """A square bar from a to b."""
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

    def sweep(self, mat, path, section, tint=LIGHT, up=(0, 1, 0), caps=True):
        """Carry a cross section of (side, up) pairs along a path. `section` may vary: f(t)."""
        path = [Vector(p) for p in path]
        up = Vector(up)
        sections = []
        for i, p in enumerate(path):
            d = (path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]).normalized()
            side = up.cross(d).normalized()
            over = d.cross(side)
            outline = section(i / (len(path) - 1)) if callable(section) else section
            sections.append([p + side * x + over * y for x, y in outline])
        return self._done(self.m.rings("w", mat, sections, caps=caps), tint)

    def tube(self, mat, points, radius, n=6, tint=LIGHT, samples=1):
        return self._done(self.m.tube("u", mat, points, radius, n, samples), tint)

    def lathe(self, mat, origin, axis, profile, n, tint=LIGHT, caps=False):
        return self._done(self.m.lathe("l", mat, origin, axis, profile, n, caps), tint)

    def panel(self, region, centre, right, up, size, back=True, flip=False):
        """A sign quad showing one atlas region, facing right x up, with a dark back."""
        c, r, u = Vector(centre), Vector(right).normalized(), Vector(up).normalized()
        w, h = size[0] / 2, size[1] / 2
        quad = [c - r * w - u * h, c + r * w - u * h, c + r * w + u * h, c - r * w + u * h]
        part = self.m.add("sg", sign, quad, [(0, 1, 2, 3)])
        u0, v0, u1, v1 = SIGNS[region]
        at = np.array([[(v - quad[0]).dot(r) / (2 * w), (v - quad[0]).dot(u) / (2 * h)] for v in map(Vector, part.v)])
        if flip:
            at[:, 0] = 1 - at[:, 0]
        uv = at * (u1 - u0, v1 - v0) + (u0, v0)
        part.uv = uv[part.t]
        # add() may turn a lone quad around; put its face back to the front.
        n, _ = face_normals(part.v, part.t)
        front = np.array(r.cross(u))
        for f in np.nonzero(n @ front < 0)[0]:
            part.t[f] = part.t[f][::-1]
            part.uv[f] = part.uv[f][::-1]
        part.tint = LIGHT
        if back:
            n2 = r.cross(u)
            rear = [v - n2 * 0.06 for v in quad]
            self._done(self.m.add("bk", metal, rear, [(3, 2, 1, 0)]), BLACK)
            for p in self.m.parts[-1:]:
                m, _ = face_normals(p.v, p.t)
                for f in np.nonzero(m @ front > 0)[0]:
                    p.t[f] = p.t[f][::-1]
        return part

    def strip(self, colour, centre, size, **turn):
        """A glowing bar."""
        part = self.m.box("g", sign, centre, size, **turn)
        u0, v0, u1, v1 = SIGNS[colour]
        part.uv = np.tile(np.array(((u0 + u1) / 2, (v0 + v1) / 2)), (len(part.t), 3, 1))
        part.tint = LIGHT
        return part

    def glow(self, colour, path, radius, n=4):
        part = self.m.tube("g", sign, path, radius, n)
        u0, v0, u1, v1 = SIGNS[colour]
        part.uv = np.tile(np.array(((u0 + u1) / 2, (v0 + v1) / 2)), (len(part.t), 3, 1))
        part.tint = LIGHT
        return part

    # Finishing ------------------------------------------------------------------------------

    def project(self):
        """Box-project the tiling materials in metres, V up."""
        rng = np.random.default_rng(sum(map(ord, self.name)))
        for part in self.m.parts:
            if part.mat == sign:
                continue
            across, up = TILE[part.mat.name]
            facade = part.mat in (wall_a, wall_b, wall_c)
            # Facades shift by whole bays and floors, so that no two walls show the same windows.
            shift = (rng.integers(16) / 16, rng.integers(16) / 16) if facade else (0, 0)
            n, _ = face_normals(part.v, part.t)
            uv = np.zeros((len(part.t), 3, 2))
            for f, tri in enumerate(part.t):
                p = part.v[tri]
                nx, ny, nz = n[f]
                if abs(nz) > 0.75:
                    uv[f] = p[:, :2] / across
                else:
                    tangent = np.array((-ny, nx)) / max(1e-9, math.hypot(nx, ny))
                    uv[f, :, 0] = p[:, :2] @ tangent / across + shift[0]
                    uv[f, :, 1] = p[:, 2] / up + shift[1]
            part.uv = uv

    def build(self, occlude=True, reach=2.0, project=True):
        if project:
            self.project()
        shade = vertex_occlusion(self.m, reach=reach, strength=0.65) if occlude and self.m.lod == 0 else None
        low = min(p.v[:, 2].min() for p in self.m.parts)

        def colour(part):
            out = shade(part) if shade and part.mat != sign else np.ones((len(part.t), 3))
            if part.mat in (concrete, metal):
                # Splash and soot gather low down.
                h = np.clip((part.v[part.t][:, :, 2] - low) / 2.5, 0, 1)
                out = out * (0.72 + 0.28 * h)
            return out

        obj = join(self.m, self.name, None, occlusion=colour)
        data = obj.data.color_attributes["AO"].data
        rgba = np.empty(len(data) * 4, np.float32)
        data.foreach_get("color", rgba)
        tint = np.concatenate([np.tile(p.tint, (len(p.t) * 3, 1)) for p in self.m.parts])
        rgba.reshape(-1, 4)[:, :3] *= tint
        data.foreach_set("color", rgba)
        print(self.name, len(obj.data.polygons), "triangles")
        return obj


def rect(w, d, cut=0.0, at=(0, 0)):
    """A rectangular footprint with chamfered corners."""
    x, y = w / 2, d / 2
    cx, cy = at
    if not cut:
        return [(cx - x, cy - y), (cx + x, cy - y), (cx + x, cy + y), (cx - x, cy + y)]
    pts = [(-x + cut, -y), (x - cut, -y), (x, -y + cut), (x, y - cut), (x - cut, y), (-x + cut, y), (-x, y - cut), (-x, -y + cut)]
    return [(cx + a, cy + b) for a, b in pts]


# Track furniture -----------------------------------------------------------------------------


def mirror(k):
    """The same module for the other side of the road."""
    for part in k.m.parts:
        part.v[:, 0] *= -1
        part.t = part.t[:, ::-1].copy()
        if hasattr(part, "uv"):
            part.uv = part.uv[:, ::-1].copy()


def barrier(lod, side=1):
    """4 m of rail. `side` 1 has the road on -X. Chevrons point along +Y (forward, glTF -Z)."""
    name = "Barrier" if side > 0 else "BarrierLeft"
    k = Kit(name if not lod else name + "_far", lod)
    body = [(-0.2, 0), (0.42, 0), (0.42, 0.95), (0.28, 1.2), (-0.02, 1.26), (-0.16, 1.14), (-0.06, 0.92), (-0.1, 0.3), (-0.2, 0.2)]
    if lod:
        k.prism(concrete, [(-0.16, 0), (0.42, 0), (0.42, 1.2), (-0.16, 1.2)], -2, 2, MID)
        k.panel("chevron", (-0.17, 0, 0.62), (0, -1, 0), (0, 0, 1), (2.6, 0.5), back=False, flip=True)
        k.strip("coral", (-0.12, 0, 1.2), (0.05, 4, 0.05))
        if side < 0:
            mirror(k)
        return k.build(False)
    k.prism(concrete, body, -1.97, 1.97, MID, bevel=0.018)
    # End ribs, proud of the body.
    for y in (-1.88, 1.88):
        k.prism(metal, [(-0.24, 0), (0.46, 0), (0.46, 0.98), (0.3, 1.27), (-0.04, 1.33), (-0.21, 1.17), (-0.13, 0.32), (-0.24, 0.22)], y - 0.11, y + 0.11, MID, bevel=0.02)
    # The recessed chevron panel in its hooded frame.
    k.box(metal, (-0.1, 0, 0.62), (0.08, 2.9, 0.72), BLACK)
    k.panel("chevron", (-0.146, 0, 0.62), (0, -1, 0), (0, 0, 1), (2.7, 0.56), back=False, flip=True)
    for z, h in ((0.95, 0.07), (0.29, 0.06)):
        k.box(metal, (-0.14, 0, z), (0.14, 3.02, h), DARK, bevel=0.012)
    for y in (-1.45, 1.45):
        k.box(metal, (-0.14, y, 0.62), (0.13, 0.09, 0.72), DARK, bevel=0.012)
    for i in range(9):
        k.box(metal, (-0.175, -1.44 + i * 0.36, 1.0), (0.05, 0.05, 0.03), LIGHT)
    # A continuous light line along the top, and a low one at deck height.
    k.strip("coral", (-0.105, 0, 1.185), (0.045, 4.0, 0.045), roll=-0.7)
    k.strip("amber", (-0.21, 0, 0.11), (0.02, 1.5, 0.05))
    k.box(metal, (-0.19, 0, 0.11), (0.04, 1.62, 0.1), BLACK)
    # Rail cap, cable duct and conduits behind.
    k.tube(metal, [(0.16, -2, 1.34), (0.16, 2, 1.34)], 0.045, 8, LIGHT)
    for y in (-1.3, 0, 1.3):
        k.box(metal, (0.16, y, 1.27), (0.06, 0.08, 0.14), DARK)
    k.box(metal, (0.47, 0, 0.62), (0.1, 3.5, 0.28), DARK, bevel=0.02)
    for z in (0.22, 0.34):
        k.tube(metal, [(0.46, -2, z), (0.46, 2, z)], 0.04, 6, BLACK)
    for y in (-1.2, 0.2, 1.3):
        k.box(metal, (0.49, y, 0.4), (0.08, 0.1, 0.56), MID)
    if side < 0:
        k.project()
        mirror(k)
    return k.build(True, 0.5, project=side > 0)


def kerb(lod):
    """4 m of road-edge channel: a grating with a low lit lip. The road is on -X."""
    k = Kit("Kerb", lod)
    k.box(concrete, (0.36, 0, 0.03), (0.16, 4, 0.1), MID, bevel=0.012)
    k.box(metal, (-0.02, 0, -0.04), (0.6, 4, 0.04), BLACK)
    k.box(metal, (-0.34, 0, 0.015), (0.06, 4, 0.05), MID, bevel=0.008)
    for i in range(32):
        k.box(metal, (-0.02, -1.94 + i * 0.125, 0.015), (0.58, 0.04, 0.03), MID)
    k.strip("teal", (0.272, 0, 0.05), (0.014, 3.2, 0.022))
    return k.build(False)


def truss(k, x0, x1, z0, z1, depth, bays, chord=0.34, brace=0.18):
    """A box truss along x."""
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


def gantry(lod):
    """The start gate: 26 m clear between the legs, 8 m clear under the sign."""
    k = Kit("StartGate", lod)
    for s in (-1, 1):
        x = s * 14.6
        # Plinth, latticed leg and shoulder.
        k.prism(concrete, [(x - 1.6, 0), (x + 1.6, 0), (x + 1.1, 1.8), (x - 1.1, 1.8)], -1.8, 1.8, MID, bevel=0.08)
        for dx in (-0.62, 0.62):
            for dy in (-0.62, 0.62):
                k.beam(metal, (x + dx, dy, 1.6), (x + dx, dy, 11.6), 0.26, tint=MID)
        for i in range(7):
            z = 1.8 + i * 1.4
            a, b = (-0.62, 0.62) if i % 2 else (0.62, -0.62)
            for dy in (-0.62, 0.62):
                k.beam(metal, (x + a, dy, z), (x + b, dy, z + 1.4), 0.12, tint=LIGHT)
                k.beam(metal, (x - 0.62, dy, z), (x + 0.62, dy, z), 0.14, tint=DARK)
            for dx in (-0.62, 0.62):
                k.beam(metal, (x + dx, a, z), (x + dx, b, z + 1.4), 0.12, tint=DARK)
        # Service ladder, cable run and a cladding blade with a light line.
        for i in range(30):
            k.box(metal, (x + s * 0.86, 0, 1.9 + i * 0.32), (0.04, 0.5, 0.04), LIGHT)
        for dy in (-0.25, 0.25):
            k.beam(metal, (x + s * 0.86, dy, 1.6), (x + s * 0.86, dy, 11.6), 0.06, tint=LIGHT)
        for i in range(3):
            k.tube(metal, [(x + 0.3 - i * 0.2, 0.72, 1.7), (x + 0.3 - i * 0.2, 0.74, 9.8), (x - s * (1.2 + i * 0.3), 0.6, 10.6 + i * 0.1), (x - s * 7, 0.5, 10.5), (0, 0.5, 10.4)], 0.07, 8, BLACK, samples=6)
        k.prism(metal, [(x - s * 0.9, 1.9), (x - s * 0.62, 1.9), (x - s * 0.62, 8.6), (x - s * 0.9, 8.0)], -0.9, -0.55, DARK, bevel=0.03)
        k.strip("coral", (x - s * 0.93, -0.74, 4.9), (0.07, 0.09, 5.6))
        k.strip("teal", (x - s * 0.66, -0.9, 3.4), (0.05, 0.05, 2.6))
        k.beam(metal, (x - s * 0.6, 0, 8.6), (x - s * 3.4, 0, 10.0), 0.42, tint=MID)
        k.box(metal, (x, 0, 11.75), (1.9, 1.9, 0.3), DARK, bevel=0.05)
        k.beam(metal, (x, 0, 11.9), (x, 0, 15.2), 0.16, tint=MID)
        k.strip("red", (x, 0, 15.3), (0.2, 0.2, 0.2))
        k.panel("blade0" if s > 0 else "blade1", (x + s * 1.35, -0.7, 6.4), (1, 0, 0), (0, 0, 1), (0.9, 3.6))
    truss(k, -14.6, 14.6, 10.1, 11.6, 1.3, 18)
    # Sign frame and light bars hung under the truss.
    k.box(metal, (0, -0.72, 9.45), (13.4, 0.18, 1.75), BLACK, bevel=0.03)
    k.panel("billboard1", (-3.3, -0.83, 9.45), (1, 0, 0), (0, 0, 1), (6.3, 1.55), back=False)
    k.panel("billboard2", (3.3, -0.83, 9.45), (1, 0, 0), (0, 0, 1), (6.3, 1.55), back=False)
    for z in (8.5, 10.4):
        k.box(metal, (0, -0.78, z), (13.7, 0.28, 0.14), DARK, bevel=0.02)
    k.strip("white", (0, -0.62, 8.34), (13.2, 0.12, 0.08))
    for s in (-1, 1):
        for i in range(5):
            x = s * (7.6 + i * 1.15)
            k.box(metal, (x, -0.7, 9.7), (0.7, 0.45, 0.6), DARK, bevel=0.05)
            k.strip("red" if i < 3 else "amber", (x, -0.95, 9.7), (0.42, 0.04, 0.34))
            k.beam(metal, (x, -0.6, 9.9), (x, -0.6, 10.2), 0.08, tint=MID)
        for i in range(4):
            k.beam(metal, (s * (1.2 + i * 1.75), 0.2, 11.6), (s * (1.2 + i * 1.75), 0.2, 12.4), 0.08, tint=LIGHT)
        k.tube(metal, [(s * 14, 0.2, 12.4), (0, 0.2, 12.4)], 0.05, 8, LIGHT)
        k.strip("coral", (s * 10.2, -0.78, 10.05), (6.8, 0.08, 0.07))
    return k.build(True, 1.2)


def pier_head(lod):
    """Under the deck: the cross beam and brackets. Its top is at y = 0 of the deck's underside."""
    k = Kit("PierHead", lod)
    k.box(metal, (0, 0, 3.6), (11.0, 2.2, 0.8), MID, bevel=0.08)
    k.prism(concrete, [(-1.7, 0), (1.7, 0), (5.2, 3.2), (-5.2, 3.2)], -1.2, 1.2, MID, bevel=0.1)
    for s in (-1, 1):
        for y in (-1.3, 1.3):
            k.beam(metal, (s * 1.6, y, 0.3), (s * 4.9, y, 3.0), 0.3, tint=DARK)
            k.box(metal, (s * 4.6, y, 3.3), (0.9, 0.2, 0.5), LIGHT, bevel=0.03)
        k.box(metal, (s * 3.9, 0, 4.12), (1.3, 1.4, 0.24), DARK, bevel=0.03)
        k.tube(metal, [(s * 0.6, 1.35, 0), (s * 0.7, 1.4, 2.2), (s * 3.2, 1.36, 3.5), (s * 5.4, 1.3, 3.6)], 0.14, 8, BLACK, samples=6)
    k.strip("teal", (0, -1.23, 3.1), (8.6, 0.06, 0.1))
    k.strip("red", (0, -1.23, 0.35), (0.5, 0.06, 0.14))
    return k.build(True, 2.0)


def pier_shaft(lod):
    """10 m of pier, stackable and scalable in height."""
    k = Kit("PierShaft", lod)
    k.tower(concrete, rect(3.0, 2.2, 0.45), 0, 10, MID)
    for x in (-1.55, 1.55):
        k.box(metal, (x, 0, 5), (0.22, 0.9, 10), DARK, bevel=0.03)
        k.tube(metal, [(x * 1.1, 0.6, 0), (x * 1.1, 0.6, 10)], 0.11, 6, BLACK)
    for z in (1.2, 5.0, 8.8):
        k.box(metal, (0, 0, z), (3.3, 2.5, 0.3), MID, bevel=0.04)
    for i in range(24):
        k.box(metal, (0, -1.14, 0.3 + i * 0.4), (0.5, 0.05, 0.05), LIGHT)
    k.strip("coral", (0.9, -1.13, 6.9), (0.08, 0.05, 3.2))
    return k.build(True, 1.5)


# Towers ---------------------------------------------------------------------------------------


def blade_sign(k, index, x, y, z, height, facing):
    """A vertical sign standing off a wall, two sided."""
    f = Vector(facing)
    r = Vector((0, 0, 1)).cross(f)
    c = Vector((x, y, z))
    out = c + f * 1.9
    for side in (1, -1):
        k.panel(f"blade{index % 8}", tuple(out + r * 0.12 * side), tuple(f * -side), (0, 0, 1), (3.0, height), back=False)
    for dz in (-height / 2 + 0.5, height / 2 - 0.5):
        k.beam(metal, c + Vector((0, 0, dz)), out + Vector((0, 0, dz)), 0.22, tint=DARK)
    k.beam(metal, out + f * 1.6 + Vector((0, 0, -height / 2)), out + f * 1.6 + Vector((0, 0, height / 2)), 0.16, tint=BLACK)


def crown(k, z, w, rng, tall=14):
    """Plant rooms, ducts, a dish and masts on a roof."""
    for _ in range(6):
        x, y = rng.uniform(-w * 0.32, w * 0.32, 2)
        sx, sy, sz = rng.uniform(1.6, w * 0.28), rng.uniform(1.6, w * 0.28), rng.uniform(1.0, 3.4)
        k.box(metal, (x, y, z + sz / 2), (sx, sy, sz), DARK, bevel=0.12)
        k.box(metal, (x, y, z + sz + 0.12), (sx * 0.8, sy * 0.8, 0.24), MID)
    for i, (x, y) in enumerate(((-w * 0.2, w * 0.15), (w * 0.24, -w * 0.2))):
        h = tall * (1 - i * 0.4)
        k.beam(metal, (x, y, z), (x, y, z + h), 0.34, tint=MID)
        for j in range(1, 5):
            k.beam(metal, (x - 1.2 + j * 0.18, y, z + h * j / 5), (x + 1.2 - j * 0.18, y, z + h * j / 5), 0.12, tint=LIGHT)
        k.strip("red", (x, y, z + h + 0.2), (0.45, 0.45, 0.45))
    k.lathe(metal, (w * 0.22, w * 0.22, z + 2.6), (0.4, -0.5, 1), [(0, 0.3), (0.5, 2.0), (0.8, 2.6)], 16, LIGHT)


def mechanical(k, z, w, d, cut=2.0):
    """A dark louvred floor with a lit slot."""
    k.tower(metal, rect(w - 1.6, d - 1.6, cut), z, z + 4, BLACK)
    for i in range(5):
        k.tower(metal, rect(w - 0.4, d - 0.4, cut), z + 0.3 + i * 0.75, z + 0.55 + i * 0.75, DARK)
    k.tower(sign, rect(w - 1.5, d - 1.5, cut), z + 3.9, z + 4.0)
    part = k.m.parts[-2]
    u0, v0, u1, v1 = SIGNS["dim"]
    part.uv = np.tile(np.array(((u0 + u1) / 2, (v0 + v1) / 2)), (len(part.t), 3, 1))


def ribs(k, z0, z1, w, d, count, depth=0.7, tint=MID, thick=0.55):
    """Vertical fins standing proud of all four walls."""
    for i in range(count):
        t = -0.5 + (i + 0.5) / count
        for s in (-1, 1):
            k.box(metal, (t * w * 0.92, s * (d / 2 + depth / 2 - 0.05), (z0 + z1) / 2), (thick, depth, z1 - z0), tint)
            k.box(metal, (s * (w / 2 + depth / 2 - 0.05), t * d * 0.92, (z0 + z1) / 2), (depth, thick, z1 - z0), tint)


def bands(k, z0, z1, w, d, every, cut=0.0, depth=0.9, tint=MID, height=0.45):
    z = z0 + every
    while z < z1 - 1:
        k.tower(metal, rect(w + depth, d + depth, cut), z - height / 2, z + height / 2, tint)
        z += every


def ledges(k, z0, z1, w, d, cut=0.0, every=4.0, proud=0.24, taper=1.0):
    """A thin slab edge at each floor, so that walls have real relief."""
    z = z0 + every
    while z < z1 - 0.5:
        s = 1 - (1 - taper) * (z - z0) / (z1 - z0)
        k.tower(metal, rect(w * s + proud, d * s + proud, cut * s), z - 0.09, z + 0.09, MID)
        z += every


def plant(k, z0, z1, w, d, rng, count):
    """Air units, ducts and service boxes stuck to the walls."""
    for i in range(count):
        axis, s = i % 2, 1 if i % 4 < 2 else -1
        along, z = rng.uniform(-0.38, 0.38), rng.uniform(z0 + 2, z1 - 3)
        size = (1.3, 0.6, 0.9)
        if axis:
            k.box(metal, (along * w, s * (d / 2 + 0.3), z), size, LIGHT, bevel=0.06)
            k.box(metal, (along * w, s * (d / 2 + 0.62), z), (0.9, 0.06, 0.55), BLACK)
        else:
            k.box(metal, (s * (w / 2 + 0.3), along * d, z), (size[1], size[0], size[2]), LIGHT, bevel=0.06)
            k.box(metal, (s * (w / 2 + 0.62), along * d, z), (0.06, 0.9, 0.55), BLACK)


def tower_a(lod):
    """Stepped office block, 24 x 24 m, 104 m to its roof."""
    k = Kit("TowerA" if not lod else "TowerA_far", lod)
    rng = np.random.default_rng(101)
    stages = [(0, 8, 27, concrete), (8, 48, 24, wall_a), (52, 80, 19.5, wall_a), (84, 104, 15, wall_a)]
    for z0, z1, w, mat in stages:
        k.tower(mat, rect(w, w, 2.4), z0, z1, MID if mat == concrete else LIGHT)
    for z, w in ((48, 24), (80, 19.5)):
        if lod:
            k.tower(metal, rect(w, w, 2.4), z, z + 4, BLACK)
        else:
            mechanical(k, z, w, w, 2.4)
    if not lod:
        for z0, z1, w, _ in stages[1:]:
            ribs(k, z0, z1 + 1.5, w, w, 4, 0.8)
            bands(k, z0, z1, w, w, 16, 2.4)
            ledges(k, z0, z1, w, w, 2.4)
            plant(k, z0, z1, w, w, rng, 14)
            k.tower(metal, rect(w + 1.4, w + 1.4, 2.4), z1, z1 + 0.7, LIGHT)
        # Street front: a canopy, doors and pipework.
        k.tower(metal, rect(29, 29, 3), 7.4, 8.4, DARK)
        for s in (-1, 1):
            k.strip("coral", (0, s * 14.55, 7.9), (20, 0.12, 0.2))
            k.strip("amber", (s * 13.56, 0, 3.2), (0.1, 12, 4.6))
        blade_sign(k, 0, 12, -5, 32, 22, (1, 0, 0))
        blade_sign(k, 1, -5, -9.7, 66, 17, (0, -1, 0))
        crown(k, 104, 15, rng)
    else:
        for s in (-1, 1):
            k.panel("blade0", (s * 14.0, -5, 32), (0, s, 0), (0, 0, 1), (3, 22), back=False)
    return k.build(not lod, 3.0)


def tower_b(lod):
    """Residential slab with balconies, 24 x 15 m, 80 m."""
    k = Kit("TowerB" if not lod else "TowerB_far", lod)
    rng = np.random.default_rng(202)
    k.tower(concrete, rect(26, 17), 0, 8, MID)
    k.tower(wall_b, rect(24, 15, 1.2), 8, 72)
    k.tower(wall_b, rect(16, 12, 1.2), 72, 80)
    if not lod:
        for floor in range(2, 18):
            z = floor * 4
            for s in (-1, 1):
                for bay in (-7.5, 0, 7.5):
                    if (floor + int(bay)) % 7 == 0:
                        continue
                    k.box(concrete, (bay, s * 8.1, z + 0.1), (5.4, 1.5, 0.22), MID)
                    k.box(metal, (bay, s * 8.82, z + 0.72), (5.4, 0.08, 1.0), DARK)
        for x in (-12.1, -4, 4, 12.1):
            for s in (-1, 1):
                k.box(concrete, (x, s * 7.9, 40), (0.7, 1.6, 66), MID)
        for s in (-1, 1):
            bands(k, 8, 72, 24, 15, 32, 1.2, 0.5, DARK, 0.9)
            ledges(k, 8, 72, 24, 15, 1.2)
            plant(k, 8, 72, 24, 15, rng, 12)
            for i in range(9):
                k.box(metal, (s * 12.35, -5 + i * 1.3, 20 + (i % 3) * 17), (0.7, 1.0, 0.8), LIGHT)
            k.tube(metal, [(s * 12.3, 6, 8), (s * 12.3, 6, 72)], 0.28, 8, BLACK)
        k.tower(metal, rect(27, 18), 7.3, 8.3, DARK)
        k.strip("teal", (0, -9.05, 7.8), (22, 0.12, 0.2))
        blade_sign(k, 3, 12, -2, 46, 26, (1, 0, 0))
        blade_sign(k, 2, -12, 3, 28, 16, (-1, 0, 0))
        crown(k, 80, 13, rng, 9)
        k.panel("billboard0", (0, -6.4, 76.5), (1, 0, 0), (0, 0, 1), (13, 5.6))
    return k.build(not lod, 3.0)


def tower_c(lod):
    """Slim spire of a tower, 18 m square tapering, 176 m with its antenna crown."""
    k = Kit("TowerC" if not lod else "TowerC_far", lod)
    cut = 4.0
    k.tower(concrete, rect(22, 22, 5), 0, 10, MID)
    k.tower(wall_a, rect(18, 18, cut), 10, 60, taper=0.94)
    k.tower(wall_a, rect(16.4, 16.4, cut), 64, 108, taper=0.9)
    k.tower(wall_a, rect(13.6, 13.6, cut), 112, 144, taper=0.82)
    for z, w in ((60, 17.0), (108, 14.8)):
        k.tower(metal, rect(w, w, cut), z, z + 4, BLACK)
        if not lod:
            k.tower(metal, rect(w + 1.6, w + 1.6, cut), z + 1.6, z + 2.4, MID)
    for x, y in ((1, 1), (1, -1), (-1, 1), (-1, -1)):
        # Corner blades that rise past the roof as a crown.
        k.beam(metal, (x * 8.4, y * 8.4, 8), (x * 5.2, y * 5.2, 158), 0.9, 1.6, tint=MID)
    k.beam(metal, (0, 0, 144), (0, 0, 176), 0.8, tint=MID)
    k.strip("red", (0, 0, 176.4), (0.8, 0.8, 0.8))
    if not lod:
        for z0, z1, w, t in ((10, 60, 18, 0.94), (64, 108, 16.4, 0.9), (112, 144, 13.6, 0.82)):
            ledges(k, z0, z1, w, w, cut, taper=t)
            z = z0 + 8
            while z < z1:
                s = 1 - (1 - t) * (z - z0) / (z1 - z0)
                k.tower(metal, rect(w * s + 0.5, w * s + 0.5, cut * s), z - 0.18, z + 0.18, DARK)
                z += 8
            for x in (-4.4, -1.5, 1.5, 4.4):
                for s in (-1, 1):
                    k.beam(metal, (x, s * (w / 2 + 0.25), z0), (x * t, s * (w * t / 2 + 0.25), z1), 0.4, 0.5, tint=LIGHT)
                    k.beam(metal, (s * (w / 2 + 0.25), x, z0), (s * (w * t / 2 + 0.25), x * t, z1), 0.5, 0.4, tint=LIGHT)
        for i in range(6):
            z = 148 + i * 4
            r = 5.2 - i * 0.7
            k.tower(metal, rect(r, r, r * 0.25), z, z + 0.3, LIGHT)
        plant(k, 10, 60, 17.5, 17.5, np.random.default_rng(303), 16)
        blade_sign(k, 5, 9, 0, 40, 24, (1, 0, 0))
        blade_sign(k, 4, 0, -8.4, 88, 18, (0, -1, 0))
        k.tower(metal, rect(24, 24, 5.5), 9.4, 10.4, DARK)
        k.tower(sign, rect(22.2, 22.2, 5), 2.0, 2.5)
        u0, v0, u1, v1 = SIGNS["amber"]
        k.m.parts[-2].uv = np.tile(np.array(((u0 + u1) / 2, (v0 + v1) / 2)), (len(k.m.parts[-2].t), 3, 1))
    return k.build(not lod, 3.0)


def tower_d(lod):
    """Twin slabs tied by sky bridges, 39 x 18 m, 132 m."""
    k = Kit("TowerD" if not lod else "TowerD_far", lod)
    rng = np.random.default_rng(404)
    k.tower(concrete, rect(42, 22, 3), 0, 12, MID)
    for x, h in ((-12, 132), (12, 108)):
        k.tower(wall_a if x < 0 else wall_b, rect(15, 18, 2, (x, 0)), 12, h)
        k.tower(metal, rect(16.2, 19.2, 2, (x, 0)), h, h + 1.6, MID)
        if not lod:
            for dx in (-7.8, 7.8):
                for dy in (-4, 4):
                    k.box(metal, (x + dx, dy, (12 + h) / 2), (0.8, 1.1, h - 10), MID)
            ledges(k, 12, h, 15, 18, 2, proud=0.3)
            for i in range(16):
                z = 16 + i * (h - 24) / 16
                k.box(metal, (x + (7.9 if x > 0 else -7.9), -6 + (i % 5) * 3, z), (0.6, 1.3, 0.9), LIGHT, bevel=0.06)
            for z in range(28, h, 20):
                k.tower(metal, rect(16, 19, 2, (x, 0)), z, z + 0.7, DARK)
    for z in (44, 76, 96):
        k.box(metal, (0, 0, z), (9.4, 8, 4.4), DARK, bevel=0.2)
        k.box(wall_a, (0, 0, z + 0.2), (9.0, 8.4, 2.6))
        k.strip("teal", (0, -4.25, z - 2.3), (9, 0.15, 0.2))
    if not lod:
        for x, h in ((-12, 133.6), (12, 109.6)):
            for _ in range(3):
                bx, by = rng.uniform(-5, 5), rng.uniform(-6, 6)
                sz = rng.uniform(1.4, 4)
                k.box(metal, (x + bx, by, h + sz / 2), (rng.uniform(3, 7), rng.uniform(3, 6), sz), DARK, bevel=0.15)
            k.beam(metal, (x, 0, h), (x, 0, h + 18), 0.4, tint=MID)
            k.strip("red", (x, 0, h + 18.3), (0.5, 0.5, 0.5))
        blade_sign(k, 6, -19.5, -3, 70, 30, (-1, 0, 0))
        blade_sign(k, 7, 19.5, 2, 42, 22, (1, 0, 0))
        k.panel("billboard3", (12, -9.3, 30), (1, 0, 0), (0, 0, 1), (12, 7))
        k.tower(metal, rect(44, 24, 3.5), 11.2, 12.4, DARK)
        k.strip("coral", (0, -12.1, 11.8), (36, 0.14, 0.22))
    return k.build(not lod, 3.0)


# Megastructures -------------------------------------------------------------------------------


def box_section(w, h, cut=0.3):
    x, y = w / 2, h / 2
    c = min(x, y) * cut
    return [(-x + c, -y), (x - c, -y), (x, -y + c), (x, y - c), (x - c, y), (-x + c, y), (-x, y - c), (-x, -y + c)]


def arch(lod):
    """A great sweeping arch: 220 m between its feet, 180 m high, standing in the XZ plane."""
    k = Kit("Arch" if not lod else "Arch_far", lod)
    n = 28 if lod else 192

    def curve(i, scale=1.0, y=0.0, drop=0.0):
        t = i / n
        a = math.pi * (1 - t)
        return (math.cos(a) * 110 * scale, y, math.sin(a) ** 0.78 * (180 - drop) if 0 < t < 1 else 0)

    for y, scale, drop, w in ((-7, 1.0, 0, 9.0), (7, 0.9, 16, 7.0)):
        path = [curve(i, scale, y * (1 - 0.6 * math.sin(math.pi * i / n)), drop) for i in range(n + 1)]
        k.sweep(metal, path, lambda t, w=w: box_section(w * (1.9 - 1.1 * math.sin(math.pi * t)), w * 0.7 * (1.6 - 0.8 * math.sin(math.pi * t))), MID)
        k.glow("coral" if y < 0 else "teal", [(p[0], p[1] - w * 0.75, p[2] + 0.4) for p in path[3:-3]], 0.35, 4)
    for i in range(3, n - 2, 5 if not lod else 4):
        a = curve(i, 1.0, -7 * (1 - 0.6 * math.sin(math.pi * i / n)))
        b = curve(i, 0.9, 7 * (1 - 0.6 * math.sin(math.pi * i / n)), 16)
        k.beam(metal, a, b, 1.6, 1.2, tint=DARK)
        if not lod:
            j = min(n, i + 5)
            k.beam(metal, a, curve(j, 0.9, 7 * (1 - 0.6 * math.sin(math.pi * j / n)), 16), 0.8, tint=LIGHT)
    if not lod:
        # A service walk with posts and rails up the back of the front rib.
        for i in range(6, n - 5, 2):
            t = i / n
            swell = math.sin(math.pi * t)
            base = Vector(curve(i, 1.0, -7 * (1 - 0.6 * swell)))
            back = base + Vector((0, 9.0 * (1.9 - 1.1 * swell) / 2 + 0.6, 0))
            next_ = Vector(curve(i + 2, 1.0, -7 * (1 - 0.6 * math.sin(math.pi * (i + 2) / n))))
            after = next_ + Vector((0, 9.0 * (1.9 - 1.1 * math.sin(math.pi * (i + 2) / n)) / 2 + 0.6, 0))
            out = Vector((base.x, 0, base.z)).normalized()
            k.beam(metal, back, after, 1.4, 0.2, tint=DARK)
            k.beam(metal, back, back + out * 2.2, 0.16, tint=LIGHT)
            k.beam(metal, back + out * 2.2, after + out * 2.2, 0.12, tint=LIGHT)
        # Collars where the segments of each rib are bolted together.
        for y, scale, drop, w in ((-7, 1.0, 0, 9.0), (7, 0.9, 16, 7.0)):
            for i in range(8, n - 6, 8):
                a, b = (Vector(curve(j, scale, y * (1 - 0.6 * math.sin(math.pi * j / n)), drop)) for j in (i, i + 1))
                swell = math.sin(math.pi * i / n)
                k.sweep(metal, [a, a.lerp(b, 0.8)], box_section(w * (1.9 - 1.1 * swell) + 1.1, w * 0.7 * (1.6 - 0.8 * swell) + 1.1), LIGHT)
    for s in (-1, 1):
        k.tower(concrete, rect(34, 34, 8, (s * 104, 0)), 0, 12, MID)
        k.tower(wall_a, rect(16, 20, 4, (s * 112, 0)), 12, 52, taper=1.0)
        k.tower(metal, rect(19, 23, 4, (s * 112, 0)), 52, 56, DARK)
        if not lod:
            for y in (-12, 12):
                k.beam(metal, (s * 126, y, 4), (s * 96, y * 0.6, 92), 3.0, tint=DARK)
    if not lod:
        # An observation deck slung under the crown.
        for x0 in (-26, -13, 0, 13):
            k.box(metal, (x0 + 6.5, 0, 148), (12.6, 11, 1.6), MID, bevel=0.2)
            k.box(wall_b, (x0 + 6.5, 0, 151), (11, 8, 4.4))
            k.box(metal, (x0 + 6.5, 0, 153.6), (12, 9, 0.8), DARK)
            k.strip("white", (x0 + 6.5, -5.6, 147.4), (12, 0.2, 0.3))
        for x in (-24, -8, 8, 24):
            for y in (-4, 4):
                k.beam(metal, (x, y, 153), (x * 1.1, y * 0.4, 176 - abs(x) * 0.25), 0.45, tint=LIGHT)
    return k.build(False)


def ring(lod):
    """A stadium ring 150 m across on raking legs, its deck 62 m up."""
    k = Kit("Ring" if not lod else "Ring_far", lod)
    n = 32 if lod else 160
    circle = lambda r, z: [(math.cos(i * math.tau / n) * r, math.sin(i * math.tau / n) * r, z) for i in range(n + 1)]
    deck = [(-10, -2), (4, -5), (10, -1), (11, 6), (8, 7), (6, 2), (-6, 3), (-10, 1)]
    k.sweep(metal, circle(66, 62), deck, MID, up=(0, 0, 1), caps=False)
    k.sweep(wall_a, circle(73, 70), [(-1.5, -4), (1.5, -4), (3.5, 5), (0.5, 5)], LIGHT, up=(0, 0, 1), caps=False)
    k.sweep(metal, circle(78, 77), box_section(5, 2.4), DARK, up=(0, 0, 1), caps=False)
    k.glow("coral", circle(77.4, 59.6), 0.55)
    k.glow("teal", circle(81, 76.4), 0.4)
    k.glow("white", circle(56.4, 63.4), 0.3)
    if not lod:
        for r, z in ((56.2, 66.4), (75.5, 70)):
            k.sweep(metal, circle(r, z), box_section(0.3, 0.2), LIGHT, up=(0, 0, 1), caps=False)
    legs = 8 if lod else 16
    for i in range(legs):
        a = i * math.tau / legs
        c, s = math.cos(a), math.sin(a)
        k.beam(metal, (c * 84, s * 84, 0), (c * 70, s * 70, 58), 4.2, 3.0, tint=MID)
        if not lod:
            k.beam(metal, (c * 54, s * 54, 0), (c * 68, s * 68, 57), 1.8, tint=DARK)
            k.tower(concrete, rect(9, 9, 2, (c * 84, s * 84)), 0, 5, MID)
            k.beam(metal, (c * 79, s * 79, 77), (c * 84, s * 84, 96), 0.7, tint=LIGHT)
            k.strip("white", (c * 84, s * 84, 96.5), (1.6, 1.6, 0.9))
            b = a + math.tau / legs
            k.tube(metal, [(c * 80, s * 80, 20), (math.cos(b) * 72, math.sin(b) * 72, 52)], 0.45, 5, BLACK)
    if not lod:
        for i in range(96):
            a = i * math.tau / 96
            c, s = math.cos(a), math.sin(a)
            k.beam(metal, (c * 62, s * 62, 59), (c * 76, s * 76, 58), 0.8, 1.4, tint=DARK)
            for j in (0, 0.5):
                e = a + j * math.tau / 96
                k.beam(metal, (math.cos(e) * 75.5, math.sin(e) * 75.5, 68), (math.cos(e) * 75.5, math.sin(e) * 75.5, 70), 0.14, tint=LIGHT)
                k.beam(metal, (math.cos(e) * 56.2, math.sin(e) * 56.2, 64), (math.cos(e) * 56.2, math.sin(e) * 56.2, 66.4), 0.14, tint=LIGHT)
            k.beam(metal, (c * 68, s * 68, 68.5), (c * 72.5, s * 72.5, 68.5), 1.8, 0.5, tint=LIGHT)
            k.beam(metal, (c * 75, s * 75, 64), (c * 77.6, s * 77.6, 77), 0.9, tint=LIGHT)
    return k.build(False)


def causeway(lod):
    """60 m of aerial bridge along +Y with lit underside. Its pivot is at deck height."""
    k = Kit("Causeway" if not lod else "Causeway_far", lod)
    profile = [(-6, 0), (-4.4, -2.6), (4.4, -2.6), (6, 0), (6, 0.5), (-6, 0.5)]
    k.prism(metal, profile, -30, 30, MID, bevel=0.15 if not lod else 0)
    for s in (-1, 1):
        k.box(concrete, (s * 5.8, 0, 1.0), (0.4, 60, 1.1), MID)
        k.strip("coral", (s * 6.03, 0, 0.25), (0.08, 60, 0.22))
        k.strip("white", (s * 3.4, 0, -2.66), (0.35, 56, 0.1))
    if lod:
        return k.build(False)
    for i in range(13):
        y = -30 + i * 5
        k.prism(metal, [(-6.4, 0.3), (-4.8, -3.2), (4.8, -3.2), (6.4, 0.3), (5.9, 0.3), (4.4, -2.7), (-4.4, -2.7), (-5.9, 0.3)], y - 0.25, y + 0.25, DARK)
        for s in (-1, 1):
            k.beam(metal, (s * 5.8, y, 1.5), (s * 5.8, y, 4.0), 0.18, tint=LIGHT)
            k.strip("teal", (s * 5.8, y, 4.1), (0.2, 0.5, 0.16))
    for s in (-1, 1):
        # Hanging arch ribs below.
        path = [(s * 4.6, -30 + i * 2.5, -3 - math.sin(math.pi * i / 24) * -0 - (1 - math.sin(math.pi * i / 24)) * 7) for i in range(25)]
        k.sweep(metal, path, box_section(0.9, 1.3), MID, up=(1, 0, 0))
        for i in range(2, 23, 2):
            p = path[i]
            k.beam(metal, p, (s * 4.6, p[1], -2.6), 0.3, tint=DARK)
        k.tube(metal, [(s * 2, -30, -3.0), (s * 2, 30, -3.0)], 0.5, 10, BLACK)
        k.tube(metal, [(s * 1, -30, -2.9), (s * 1, 30, -2.9)], 0.22, 8, LIGHT)
    return k.build(False)


def spire(lod):
    """The landmark: a fluted organic spire with flying buttresses, 320 m."""
    k = Kit("Spire" if not lod else "Spire_far", lod)
    n = 20 if lod else 128
    legs = 3

    def radius(t):
        return 30 * (1 - t) ** 1.7 + 6 - 4 * t

    k.lathe(wall_a, (0, 0, 0), (0, 0, 1), [(i / 24 * 250, radius(i / 24 * 0.95) * 0.62) for i in range(25)], 12 if lod else 48)
    if not lod:
        for i in range(1, 46):
            z = i * 5.4
            r = radius(z / 250 * 0.95) * 0.62 + 0.35
            k.lathe(metal, (0, 0, z), (0, 0, 1), [(0, r), (0.45, r)], 48, DARK)
    for leg in range(legs):
        a0 = leg * math.tau / legs + 0.3
        for side in (-0.34, 0.34):
            path = []
            for i in range(n + 1):
                t = i / n
                a = a0 + side * (1 - t) + 0.9 * math.sin(t * math.pi) * side + t * 1.3
                r = radius(t) * (1.0 + 0.5 * (1 - t) ** 4 + 0.22 * math.sin(t * 5.5) * (1 - t))
                path.append((math.cos(a) * r, math.sin(a) * r, t * 268))
            k.sweep(metal, path, lambda t: box_section(5.6 * (1 - t) + 1.1, 3.2 * (1 - t) + 0.8), MID, up=(1, 0.2, 0))
            if side > 0:
                k.glow("teal" if leg else "coral", [(p[0] * 1.09, p[1] * 1.09, p[2]) for p in path[2 : n - 4]], 0.32)
        # A buttress springing away to the ground.
        a = a0 + 0.55
        c, s = math.cos(a), math.sin(a)
        arc = [(c * (74 - 62 * math.sin(i / 16 * math.pi / 2)), s * (74 - 62 * math.sin(i / 16 * math.pi / 2)), 128 * (1 - math.cos(i / 16 * math.pi / 2))) for i in range(17)]
        k.sweep(metal, arc, lambda t: box_section(7 - 4.6 * t, 5 - 3 * t), DARK, up=(-s, c, 0))
        if not lod:
            for i in range(3, 15, 2):
                p = arc[i]
                k.beam(metal, p, (c * radius(p[2] / 268), s * radius(p[2] / 268), p[2] + 8), 1.0, tint=LIGHT)
    for z in (44, 96, 150, 204):
        r = radius(z / 268) * 1.12
        circle = [(math.cos(i * math.tau / (16 if lod else 48)) * r, math.sin(i * math.tau / (16 if lod else 48)) * r, z) for i in range((16 if lod else 48) + 1)]
        k.sweep(metal, circle, box_section(4.4, 1.8), MID, up=(0, 0, 1), caps=False)
        k.glow("white" if z % 100 > 40 else "coral", [(x * 1.14, y * 1.14, z - 0.6) for x, y, _ in circle], 0.3)
    k.beam(metal, (0, 0, 248), (0, 0, 320), 1.4, tint=MID)
    k.strip("red", (0, 0, 320.6), (1.3, 1.3, 1.3))
    if not lod:
        for i in range(9):
            z = 262 + i * 6
            r = 7 - i * 0.6
            k.tower(metal, rect(r, r, r * 0.3), z, z + 0.5, LIGHT)
    return k.build(False)


# Roof and street clutter ----------------------------------------------------------------------


def vent(lod):
    k = Kit("Vent", lod)
    k.box(metal, (0, 0, 0.7), (2.4, 1.8, 1.4), MID, bevel=0.08)
    for i in range(7):
        k.box(metal, (0, -0.93, 0.3 + i * 0.16), (2.0, 0.1, 0.07), DARK, pitch=0.5)
    k.lathe(metal, (-0.45, 0, 1.4), (0, 0, 1), [(0, 0.55), (0.3, 0.55), (0.34, 0.62), (0.42, 0.62)], 16, LIGHT)
    k.lathe(metal, (-0.45, 0, 1.4), (0, 0, 1), [(0.3, 0.5), (0.31, 0.02)], 16, BLACK)
    k.tube(metal, [(0.7, 0, 1.4), (0.7, 0, 2.2), (0.9, 0, 2.45), (1.55, 0, 2.45)], 0.26, 10, LIGHT, samples=5)
    k.strip("amber", (0.9, -0.92, 1.15), (0.14, 0.04, 0.09))
    return k.build(True, 0.8)


def tank(lod):
    """A rooftop cooling plant (the name is kept for placements that still ask for a tank)."""
    k = Kit("Tank", lod)
    k.box(metal, (0, 0, 0.2), (4.0, 3.6, 0.4), BLACK, bevel=0.05)
    k.box(metal, (0, 0, 1.45), (3.6, 3.2, 2.1), DARK, bevel=0.14)
    for i in range(8):
        for s in (-1, 1):
            k.box(metal, (0, s * 1.63, 0.65 + i * 0.22), (3.1, 0.08, 0.09), MID, pitch=0.45 * s)
    for x in (-0.9, 0.9):
        k.lathe(metal, (x, 0, 2.5), (0, 0, 1), [(0, 0.8), (0.45, 0.8), (0.5, 0.86), (0.6, 0.86)], 16, MID)
        k.lathe(metal, (x, 0, 2.5), (0, 0, 1), [(0.4, 0.72), (0.42, 0.02)], 16, BLACK)
        k.box(metal, (x, 0, 3.08), (1.6, 0.1, 0.06), LIGHT)
    k.tube(metal, [(1.8, 0.8, 0.5), (2.2, 0.8, 0.7), (2.2, 0.8, 3.4), (1.6, 0.8, 3.9)], 0.16, 8, LIGHT, samples=4)
    k.beam(metal, (-1.5, 1.2, 2.5), (-1.5, 1.2, 5.2), 0.1, tint=MID)
    k.strip("red", (-1.5, 1.2, 5.25), (0.14, 0.14, 0.14))
    return k.build(True, 0.8)


def billboard(lod):
    """A 12 x 6 m billboard on a steel frame, facing -Y (glTF +Z)."""
    k = Kit("Billboard", lod)
    for x in (-4.2, 4.2):
        for y in (0, 1.6):
            k.beam(metal, (x, y, 0), (x, y * 0.3, 9.6), 0.28, tint=MID)
        for i in range(5):
            z = i * 1.6
            k.beam(metal, (x, 0, z), (x, 1.6 * (1 - 0.7 * (z + 1.6) / 9.6), z + 1.6), 0.12, tint=DARK)
    k.box(metal, (0, -0.1, 6.6), (12.4, 0.34, 6.4), BLACK, bevel=0.06)
    k.panel("billboard0", (0, -0.3, 6.6), (1, 0, 0), (0, 0, 1), (12, 6), back=False)
    k.box(metal, (0, -0.7, 3.3), (12.4, 0.9, 0.12), MID)
    for i in range(7):
        x = -5.4 + i * 1.8
        k.beam(metal, (x, -1.1, 3.3), (x, -1.1, 4.1), 0.05, tint=LIGHT)
        k.beam(metal, (x, -0.1, 9.9), (x, -1.0, 10.1), 0.07, tint=LIGHT)
        k.strip("white", (x, -1.0, 10.02), (0.45, 0.16, 0.08))
    k.tube(metal, [(-6.2, -1.1, 4.1), (6.2, -1.1, 4.1)], 0.04, 6, LIGHT)
    return k.build(True, 1.0)


def crane(lod):
    """A tower crane: 48 m mast, 34 m jib along +X."""
    k = Kit("Crane", lod)
    for dx in (-0.9, 0.9):
        for dy in (-0.9, 0.9):
            k.beam(metal, (dx, dy, 0), (dx, dy, 48), 0.24, tint=RUST)
    for i in range(24):
        z = i * 2
        a, b = (-0.9, 0.9) if i % 2 else (0.9, -0.9)
        for y in (-0.9, 0.9):
            k.beam(metal, (a, y, z), (b, y, z + 2), 0.1, tint=RUST)
            k.beam(metal, (y, a, z), (y, b, z + 2), 0.1, tint=RUST)
    for y in (-0.7, 0.7):
        k.beam(metal, (-12, y, 48.4), (34, y, 48.4), 0.26, tint=RUST)
    k.beam(metal, (-12, 0, 50.4), (33, 0, 49.4), 0.26, tint=RUST)
    for i in range(22):
        x = -11 + i * 2
        for y in (-0.7, 0.7):
            k.beam(metal, (x, y, 48.4), (x + 1, 0, 50.2 - max(0, x) * 0.02), 0.09, tint=RUST)
            k.beam(metal, (x + 1, 0, 50.2 - max(0, x) * 0.02), (x + 2, y, 48.4), 0.09, tint=RUST)
    k.beam(metal, (0, 0, 48), (0, 0, 57), 0.5, tint=RUST)
    for x in (-11, 20, 32):
        k.tube(metal, [(0, 0, 57), (x, 0, 50)], 0.06, 4, BLACK)
    k.box(concrete, (-10, 0, 47), (4, 2.4, 2.2), DARK, bevel=0.1)
    k.box(wall_b, (1.9, -0.9, 46.6), (2.0, 1.8, 2.0))
    k.tube(metal, [(26, 0, 48.2), (26, 0, 30)], 0.04, 4, BLACK)
    k.box(metal, (26, 0, 29.4), (0.9, 0.9, 1.2), MID, bevel=0.1)
    for p in ((33.6, 0, 49.6), (0, 0, 57.3), (-12, 0, 50.9)):
        k.strip("red", p, (0.4, 0.4, 0.4))
    return k.build(False)


def blade(lod):
    """A free vertical sign, 3 x 16 m, two sided, on a slim bracket."""
    k = Kit("SignBlade", lod)
    for side in (1, -1):
        k.panel("blade2", (0, -0.14 * side, 8), (side, 0, 0), (0, 0, 1), (3.0, 16), back=False)
    for x in (-1.6, 1.6):
        k.box(metal, (x, 0, 8), (0.22, 0.4, 16.4), DARK, bevel=0.03)
    for z in (-0.1, 16.1):
        k.box(metal, (0, 0, z), (3.5, 0.5, 0.24), MID, bevel=0.04)
    return k.build(False)


# Name, builder, has a far level.
MODULES = [
    ("Barrier", barrier, True),
    ("BarrierLeft", lambda lod: barrier(lod, -1), True),
    ("Kerb", kerb, False),
    ("StartGate", gantry, False),
    ("PierHead", pier_head, False),
    ("PierShaft", pier_shaft, False),
    ("TowerA", tower_a, True),
    ("TowerB", tower_b, True),
    ("TowerC", tower_c, True),
    ("TowerD", tower_d, True),
    ("Arch", arch, True),
    ("Ring", ring, True),
    ("Causeway", causeway, True),
    ("Spire", spire, True),
    ("Vent", vent, False),
    ("Tank", tank, False),
    ("Billboard", billboard, False),
    ("Crane", crane, False),
    ("SignBlade", blade, False),
]


def build(glb):
    from . import blocks

    clear_scene()
    for name, make, far in [*MODULES, *blocks.MODULES]:
        for lod in (0, 2) if far else (0,):
            obj = make(lod)
            size = obj.dimensions
            print("size", obj.name, f"{size.x:.1f} x {size.z:.1f} x {size.y:.1f}")
    export(glb, export_vertex_color="ACTIVE")
    clear_scene()
