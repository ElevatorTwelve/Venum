"""The builder of Polar Crown's modules: parts over four shared materials, box-projected UVs in
metres, tints and occlusion in vertex colours. Blender space: +X right, +Y forward, +Z up."""

import math

import numpy as np
from common import Model, Part, face_normals, join, material, vertex_occlusion
from mathutils import Vector

from .textures import LIGHTS

ice = material("po_ice", "7fa6bd", 0.05, 0.35)
snow = material("po_snow", "b8c6d6", 0.0, 0.8)
steel = material("po_steel", "39424f", 0.55, 0.45)
lights = material("po_lights", "101418", 0.2, 0.4)

# Metres covered by one repeat of each material.
TILE = {"po_ice": 16.0, "po_snow": 8.0, "po_steel": 4.0, "po_lights": 4.0}
# Vertex tints, as linear multipliers of the material's texture.
WHITE, MID, DARK, BLACK = (1.0, 1.0, 1.0), (0.55, 0.6, 0.68), (0.25, 0.28, 0.34), (0.07, 0.08, 0.1)


class Kit:
    """One module, over common.Model. `lod` 2 is its far form."""

    def __init__(self, name, lod=0):
        self.name = name + ("_far" if lod else "")
        self.lod = lod
        self.m = Model(lod)
        self.m.name = self.name
        self.rng = np.random.default_rng(sum(map(ord, name)))

    def _done(self, part, tint):
        part.tint = tint
        return part

    def box(self, mat, centre, size, tint=WHITE, bevel=0.0, **turn):
        return self._done(self.m.box("b", mat, centre, size, bevel=bevel, **turn), tint)

    def prism(self, mat, section, y0, y1, tint=WHITE, bevel=0.0):
        """A cross section of (x, z) pairs drawn out along y."""
        rings = [[Vector((x, y, z)) for x, z in section] for y in (y0, y1)]
        return self._done(self.m.rings("p", mat, rings, bevel=bevel), tint)

    def tube(self, mat, points, radius, n=6, tint=WHITE, samples=1):
        return self._done(self.m.tube("u", mat, points, radius, n, samples), tint)

    def lathe(self, mat, origin, axis, profile, n=12, tint=WHITE, caps=False):
        return self._done(self.m.lathe("l", mat, origin, axis, profile, n, caps), tint)

    def mesh(self, mat, verts, tris, tint=WHITE):
        """A mesh built by hand. `tint` is one colour or one per vertex; tris face as wound."""
        part = Part("m", mat, verts, tris, [False] * len(tris), False)
        tint = np.asarray(tint, np.float32)
        part.tint = tint if tint.ndim == 2 else tuple(tint)
        self.m.parts.append(part)
        return part

    def split(self, verts, tris, tint, top=0.62, low=ice, high=snow, keep=None):
        """A terrain-like mesh: what faces up carries snow, the rest ice."""
        verts, tris = np.asarray(verts, np.float64), np.asarray(tris, np.int64)
        n, area = face_normals(verts, tris)
        up = n[:, 2] > top
        if keep is not None:
            up &= keep
        tint = np.asarray(tint, np.float32)
        for mat, pick in ((low, ~up), (high, up)):
            if not pick.any():
                continue
            used, again = np.unique(tris[pick], return_inverse=True)
            shade = tint[used]
            if mat == high:
                # Snow keeps the depth of the tint but little of its blue.
                grey = shade.mean(1, keepdims=True)
                shade = np.clip(shade * 0.3 + grey * 0.8, 0, 1)
            self.mesh(mat, verts[used], again.reshape(-1, 3), shade)

    def panel(self, region, centre, right, up, size, flip=False):
        """A quad showing one region of the light atlas, facing right x up."""
        c, r, u = Vector(centre), Vector(right).normalized(), Vector(up).normalized()
        w, h = size[0] / 2, size[1] / 2
        quad = [c - r * w - u * h, c + r * w - u * h, c + r * w + u * h, c - r * w + u * h]
        part = self.mesh(lights, quad, [(0, 1, 2), (0, 2, 3)])
        u0, v0, u1, v1 = LIGHTS[region]
        at = np.array([(0, 0), (1, 0), (1, 1), (0, 1)], float)
        if flip:
            at[:, 0] = 1 - at[:, 0]
        part.uv = (at * (u1 - u0, v1 - v0) + (u0, v0))[part.t]
        return part

    def _lit(self, part, colour):
        u0, v0, u1, v1 = LIGHTS[colour]
        part.uv = np.tile(np.array(((u0 + u1) / 2, (v0 + v1) / 2)), (len(part.t), 3, 1))
        part.tint = WHITE
        return part

    def strip(self, colour, centre, size, **turn):
        return self._lit(self.m.box("g", lights, centre, size, **turn), colour)

    def glow(self, colour, path, radius, n=4):
        return self._lit(self.m.tube("g", lights, path, radius, n), colour)

    def icicles(self, at, count, along, length=(0.2, 0.9), radius=0.05):
        """Thin cones hung from a line that starts at `at` and runs `along`."""
        at, along = np.array(at, float), np.array(along, float)
        for _ in range(count if not self.lod else 0):
            t = self.rng.random()
            p = at + along * t
            long = self.rng.uniform(*length)
            r = radius * self.rng.uniform(0.6, 1.4)
            ring = [p + (r * math.cos(a), r * math.sin(a), 0) for a in (0, 2.1, 4.2)]
            tip = p + (0, 0, -long)
            self.mesh(ice, [*ring, tip], [(0, 3, 1), (1, 3, 2), (2, 3, 0)], (0.75, 0.9, 1.0))

    def project(self):
        for part in self.m.parts:
            # Authored UVs are continuous over a form; a projection per face would shatter them.
            if part.mat == lights or getattr(part, "uv", None) is not None:
                continue
            tile = TILE[part.mat.name]
            n, _ = face_normals(part.v, part.t)
            p = part.v[part.t]
            flat = np.abs(n[:, 2]) > 0.75
            tx, ty = -n[:, 1], n[:, 0]
            length = np.maximum(np.hypot(tx, ty), 1e-9)
            u = (p[:, :, 0] * (tx / length)[:, None] + p[:, :, 1] * (ty / length)[:, None]) / tile
            v = p[:, :, 2] / tile
            uv = np.stack((u, v), 2)
            uv[flat] = p[flat][:, :, :2] / tile
            part.uv = uv

    def build(self, occlude=True, reach=2.0):
        self.project()
        shade = vertex_occlusion(self.m, reach=reach, strength=0.65) if occlude and not self.lod else None

        def colour(part):
            # Hand-built forms carry their own depth in their tints.
            if shade and part.mat != lights and part.name != "m":
                return shade(part)
            return np.ones((len(part.t), 3))

        obj = join(self.m, self.name, None, occlusion=colour)
        data = obj.data.color_attributes["AO"].data
        rgba = np.empty(len(data) * 4, np.float32)
        data.foreach_get("color", rgba)
        tints = []
        for p in self.m.parts:
            t = np.asarray(p.tint, np.float32)
            tints.append(t[p.t].reshape(-1, 3) if t.ndim == 2 else np.tile(t, (len(p.t) * 3, 1)))
        rgba.reshape(-1, 4)[:, :3] *= np.concatenate(tints)
        data.foreach_set("color", rgba)
        print(self.name, len(obj.data.polygons), "triangles")
        return obj
