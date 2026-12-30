"""Sandstone built the way it fails: flat beds cut by upright joints into square blocks.

A form is a pile of closed prisms (one for each bed of each block), welded into one skin by a
voxel remesh, weathered a little and decimated. Beds run level through a whole module, a hard
bed stands proud of the soft one under it, slots open between blocks and every crown is cut
flat with a rounded rim. Nothing is displaced row by row, so nothing can shear into flaps.
"""

import math

import bpy
import numpy as np
from common import inset
from mathutils import Vector
from tex import noise3


def footprint(cx, cy, wide, deep, turn=0.0, cut=0.7, rng=None, ragged=0.0):
    """A block's plan: a rectangle with chamfered corners, a little out of square."""
    x, y = wide / 2, deep / 2
    c = min(cut, x * 0.45, y * 0.45)
    points = [(-x + c, -y), (x - c, -y), (x, -y + c), (x, y - c), (x - c, y), (-x + c, y), (-x, y - c), (-x, -y + c)]
    if rng is not None and ragged:
        points = [(a + rng.uniform(-ragged, ragged), b + rng.uniform(-ragged, ragged)) for a, b in points]
    s, k = math.sin(turn), math.cos(turn)
    return [(cx + a * k - b * s, cy + a * s + b * k) for a, b in points]


class Pile:
    """Closed solids waiting to be welded."""

    def __init__(self):
        self.verts = []
        self.faces = []
        # Where each solid begins and ends, so that a band of the pile can be cut from it.
        self.parts = []
        self.rng = np.random.default_rng(97)

    def solid(self, low, high, z0, z1):
        """A prism from plan `low` at z0 to plan `high` at z1. z may be a number or one per corner."""
        n = len(low)
        start = len(self.verts)
        self.parts.append((len(self.faces), len(self.faces) + n + 2, start, start + 2 * n))
        for plan, z in ((low, z0), (high, z1)):
            zs = z if isinstance(z, (list, tuple)) else [z] * n
            self.verts += [(x, y, h) for (x, y), h in zip(plan, zs)]
        self.faces.append(tuple(start + i for i in reversed(range(n))))
        self.faces.append(tuple(start + n + i for i in range(n)))
        for i in range(n):
            a, b = start + i, start + (i + 1) % n
            self.faces.append((a, b, b + n, a + n))

    def band(self, low, high):
        """The same solids between two heights, each still closed."""
        out = Pile()
        out.rng = self.rng
        for face_from, face_to, v0, v1 in self.parts:
            zs = [v[2] for v in self.verts[v0:v1]]
            if min(zs) >= high - 0.3 or max(zs) <= low + 0.3:
                continue
            shift = len(out.verts) - v0
            out.verts += [(x, y, min(high, max(low, z))) for x, y, z in self.verts[v0:v1]]
            out.faces += [tuple(i + shift for i in f) for f in self.faces[face_from:face_to]]
        return out

    def block(self, plan, beds, top, foot=0.0, lean=(0.0, 0.0), rim=1.4):
        """A joint-bounded column: `beds` are (from, to, proud) shared by its whole module."""

        def shifted(g, z):
            grown = inset(plan, -g) if g else plan
            return [(x + lean[0] * z, y + lean[1] * z) for x, y in grown]

        rng = self.rng
        across = max(x for x, _ in plan) - min(x for x, _ in plan)
        deep = max(y for _, y in plan) - min(y for _, y in plan)
        chip = min(1.1, min(across, deep) * 0.1)
        for z0, z1, proud in beds:
            if z0 >= top - rim or z1 <= foot:
                continue
            a, b = max(z0, foot), min(z1, top - rim)
            # A hard bed overhangs the undercut beneath it; a soft one is worn back.
            fallen = rng.uniform(1.0, 2.2) if rng.random() < 0.1 and min(across, deep) > 8 else 0.0
            sx, sy = rng.uniform(-0.45, 0.45), rng.uniform(-0.45, 0.45)
            jitter = [(rng.uniform(-chip, chip) * 0.8, rng.uniform(-chip, chip) * 0.8) for _ in plan]

            def stone(g, z):
                return [(x + sx + j[0], y + sy + j[1]) for (x, y), j in zip(shifted(g - fallen, z), jitter)]

            self.solid(stone(proud, a), stone(proud * 0.8, b), a - 0.25, b + 0.25)
            # The core holds a block together where a stone has fallen back.
            if fallen:
                self.solid(shifted(-fallen - 0.6, a), shifted(-fallen - 0.6, b), a - 0.6, b + 0.6)
        # The crown: a rounded rim and a cap that sheds to one side.
        last = next((p for z0, z1, p in beds if z0 <= top - rim < z1), 0.0)
        self.solid(shifted(last, top - rim), shifted(-rim * 0.45, top - rim * 0.35), top - rim - 0.3, top - rim * 0.35)
        ring = shifted(-rim * 0.45, top - rim * 0.35)
        cap = shifted(-rim * 1.5, top)
        xs = [p[0] for p in cap]
        low, span = min(xs), max(1e-3, max(xs) - min(xs))
        self.solid(ring, cap, top - rim * 0.4, [top - 0.4 + 0.9 * (x - low) / span for x, _ in cap])

    def scree(self, plan, height, foot=0.0, slope=0.67, waist=0.0):
        """A cone of fallen rock at its angle of rest, littered with the blocks that made it."""
        rng = self.rng
        base, head = inset(plan, -(height / slope)), inset(plan, -waist) if waist else plan
        self.solid(base, inset(head, 0.5), foot - 0.5, foot + height * 0.82)
        for _ in range(int(9 + height * 0.5)):
            i = int(rng.integers(len(base)))
            j = (i + 1) % len(base)
            t, up = rng.random(), rng.random() ** 1.5
            out = Vector(base[i]).lerp(Vector(base[j]), t)
            inner = Vector(head[i % len(head)]).lerp(Vector(head[j % len(head)]), t)
            at = out.lerp(inner, up)
            size = rng.uniform(1.6, 4.6) * (1.2 - up * 0.6)
            z = foot + height * 0.82 * up
            tip = rng.uniform(-0.5, 0.5)
            self.solid(footprint(at.x, at.y, size * 1.5, size, rng.uniform(0, 3), size * 0.3, rng, size * 0.25), footprint(at.x + tip, at.y - tip, size, size * 0.7, rng.uniform(0, 3), size * 0.3, rng, size * 0.2), z - size, z + size * rng.uniform(0.45, 0.9))

    def weld(self, voxel, target, seed, rough=0.32, cracks=0.0):
        """One skin over all of it: (vertices, triangles)."""
        mesh = bpy.data.meshes.new("pile")
        mesh.from_pydata(self.verts, [], self.faces)
        obj = bpy.data.objects.new("pile", mesh)
        bpy.context.collection.objects.link(obj)
        remesh = obj.modifiers.new("weld", "REMESH")
        remesh.mode = "VOXEL"
        remesh.voxel_size = voxel
        welded = bpy.data.meshes.new_from_object(obj.evaluated_get(bpy.context.evaluated_depsgraph_get()))
        obj.modifiers.clear()
        n = len(welded.vertices)
        co = np.empty(n * 3, np.float32)
        welded.vertices.foreach_get("co", co)
        co = co.reshape(-1, 3)
        normals = np.array([v.normal for v in welded.vertices], np.float32)
        # Weathering, last and small: pockets a few metres across, finer where the mesh can hold it.
        x, y, z = co[:, 0], co[:, 1], co[:, 2]
        pits = noise3(x / 4.5, y / 4.5, z / 3.0, seed) - 0.5
        swell = noise3(x / 13, y / 13, z / 19, seed + 1) - 0.5
        chips = noise3(x / 1.9, y / 1.9, z / 1.2, seed + 2) - 0.5
        push = pits * rough * 2.4 + swell * rough * 3 + chips * rough * 1.1
        if cracks:
            # The ridge lines of two slow noises: upright joints that run on, and a few that slant.
            wob = (noise3(x / 3.1, y / 3.1, z / 2.3, seed + 3) - 0.5) * 1.6
            up = np.abs(noise3((x + wob) / 7.5, (y + wob) / 7.5, z / 26, seed + 4) - 0.5)
            slant = np.abs(noise3((x + y * 0.6) / 17, (y - z) / 12, (z + wob) / 9, seed + 5) - 0.5)
            push = push - cracks * np.maximum(1 - np.minimum(up / 0.028, 1), (1 - np.minimum(slant / 0.02, 1)) * 0.7)
        co = co + normals * push[:, None]
        welded.vertices.foreach_set("co", co.ravel().astype(np.float32))
        welded.update()
        obj.data = welded
        tris = sum(len(p.vertices) - 2 for p in welded.polygons)
        thin = obj.modifiers.new("thin", "DECIMATE")
        thin.ratio = min(1.0, target / max(1, tris))
        done = bpy.data.meshes.new_from_object(obj.evaluated_get(bpy.context.evaluated_depsgraph_get()))
        done.calc_loop_triangles()
        verts = [Vector(v.co) for v in done.vertices]
        faces = [tuple(t.vertices) for t in done.loop_triangles]
        bpy.data.objects.remove(obj)
        for m in (mesh, welded, done):
            bpy.data.meshes.remove(m)
        return verts, faces


def bedding(rng, height, massive=0.34):
    """Uneven beds: one great massive one, thin ones in groups, hard ones standing proud."""
    beds, z = [], 0.0
    great = rng.uniform(0.25, 0.5) * height
    while z < height:
        if massive and z >= great:
            step, massive = height * massive, 0
        else:
            step = float(rng.choice([2.6, 4.5, 8.0, 13.0], p=[0.25, 0.3, 0.3, 0.15]))
        top = min(height, z + step)
        hard = rng.random() < 0.34 and step < 9
        proud = rng.uniform(0.7, 1.5) if hard else rng.uniform(-0.15, 0.25)
        if hard and beds:
            a, b, _ = beds[-1]
            beds[-1] = (a, b, -rng.uniform(0.5, 0.9))
        beds.append((z, top, proud))
        z = top
    return beds


def wall(seed, height, kind, length=52.0):
    """A cliff along y, face toward -x at x = 0, pivot at its foot. Slots part its blocks."""
    rng = np.random.default_rng(seed)
    pile = Pile()
    beds = bedding(rng, height * 1.15)
    y = -length / 2 - 1
    i = 0
    while y < length / 2:
        wide = float(rng.choice([6.0, 9.0, 13.0, 17.0], p=[0.22, 0.3, 0.3, 0.18]))
        wide = min(wide, length / 2 + 1 - y)
        if wide < 3:
            wide = 3.0
        back = rng.uniform(0.0, 7.0) if i % 2 else rng.uniform(0.0, 2.5)
        tall = height * (rng.uniform(0.82, 1.0) if kind != 1 else rng.uniform(0.62, 1.1))
        if kind == 2 and rng.random() < 0.45:
            tall = height * rng.uniform(0.45, 0.66)
        lean = (rng.uniform(-0.012, 0.028), 0.0)
        if wide > 10:
            # A wide block is cracked through: two stones side by side, one standing back.
            part = wide * rng.uniform(0.38, 0.62)
            pile.block(footprint(back + 6.5, y + part / 2, 13, part - 0.45, 0.0, 0.8, rng, 0.35), beds, tall, lean=lean)
            pile.block(footprint(back + 6.5 + rng.uniform(0.6, 2.2), y + part + (wide - part) / 2, 13, wide - part - 0.45, 0.0, 0.8, rng, 0.35), beds, tall * rng.uniform(0.86, 0.98), lean=lean)
        else:
            pile.block(footprint(back + 6.5, y + wide / 2, 13, wide, 0.0, 0.8, rng, 0.35), beds, tall, lean=lean)
        # A slab spalled off the face, standing on a ledge of its own.
        if rng.random() < 0.55:
            z = next((b for _, b, p in beds if p > 0.5 and 30 < b < tall * 0.5), min(48.0, tall * 0.45))
            thin = rng.uniform(3.2, 4.6)
            pile.block(footprint(back + 0.3, y + wide * rng.uniform(0.3, 0.7), thin, wide * rng.uniform(0.35, 0.7), 0.0, 0.5, rng, 0.2), beds, z, rim=0.9)
        y += wide
        # The joint: an upright slot, deep and black.
        slot = rng.uniform(0.6, 2.0)
        y += slot
        i += 1
    # The mass behind, which closes the backs of the slots.
    pile.solid(
        [(13, -length / 2), (24, -length / 2), (24, length / 2), (13, length / 2)],
        [(14, -length / 2), (21, -length / 2), (21, length / 2), (14, length / 2)],
        -0.5,
        height * 0.74,
    )
    # Seen from across the loop: a few great blocks on the far side, closed and solid.
    y = -length / 2
    while y < length / 2 - 4:
        wide = min(float(rng.uniform(13, 19)), length / 2 - y)
        pile.block(footprint(21 + rng.uniform(-1.5, 2.5), y + wide / 2, 9, wide - 0.8, 0.0, 1.2, rng, 0.5), beds, height * rng.uniform(0.62, 0.86), rim=2.0)
        y += wide
    if kind == 2:
        # A second, taller rank behind the benches.
        for j in range(3):
            wide = rng.uniform(12, 18)
            pile.block(footprint(19, -length / 2 + 9 + j * 17, 12, wide, 0.0, 1.0, rng, 0.5), beds, height * rng.uniform(0.95, 1.12))
    return pile


def cluster(seed, height, blocks, talus=0.3, top_beds=1.15):
    """A free mass from a plan of blocks: (x, y, wide, deep, turn, share of the height)."""
    rng = np.random.default_rng(seed)
    pile = Pile()
    beds = bedding(rng, height * top_beds)
    for x, y, wide, deep, turn, share in blocks:
        plan = footprint(x, y, wide, deep, turn, min(wide, deep) * 0.14, rng, min(wide, deep) * 0.04)
        pile.block(plan, beds, height * share, lean=(rng.uniform(-0.01, 0.01), rng.uniform(-0.01, 0.01)))
        if talus and share > 0.4:
            pile.scree(inset(plan, min(wide, deep) * 0.12), height * talus * rng.uniform(0.7, 1.15))
    return pile


def natural_arch(seed):
    """A fin pierced: thick haunches, a thin crown, a flat top, running on into a wall at one side.
    The pivot is the road's centre at deck height; clear inside |x| <= 19 below 18 m."""
    rng = np.random.default_rng(seed)
    pile = Pile()

    def slab(points, deep_low, deep_high):
        """A prism in the x-z plane, extruded along y."""
        start = len(pile.verts)
        n = len(points)
        for side in (-1, 1):
            pile.verts += [(x, side * (deep_low if z < 12 else deep_high), z) for x, z in points]
        pile.faces.append(tuple(start + i for i in range(n)))
        pile.faces.append(tuple(start + n + i for i in reversed(range(n))))
        for i in range(n):
            a, b = start + i, start + (i + 1) % n
            pile.faces.append((a, a + n, b + n, b))

    # Haunches from the valley floor, then the bow in short stones, inner edge and outer.
    slab([(-36, -88), (-23, -88), (-19.5, 2), (-20, 14), (-33, 13), (-35, -10)], 9.5, 7.5)
    slab([(22, -88), (40, -88), (36, -6), (33, 16), (19.5, 14), (19.5, 0)], 10.5, 8.0)
    inner = [(-20, 10), (-18, 18), (-13, 24), (-6, 27.5), (2, 28), (10, 26), (16, 21.5), (19.5, 14), (20, 8)]
    outer = [(-34, 8), (-32, 22), (-24, 32), (-12, 36), (0, 34), (11, 35.5), (22, 34), (30, 27), (34, 10)]
    inner = [(x + rng.uniform(-0.6, 0.6), z + rng.uniform(-0.3, 0.9)) for x, z in inner]
    outer = [(x + rng.uniform(-1.6, 1.6), z + rng.uniform(-1.4, 1.4)) for x, z in outer]
    for i in range(len(inner) - 1):
        thick = 7.5 - 3.6 * math.sin((i + 0.5) / (len(inner) - 1) * math.pi) + rng.uniform(-0.7, 0.7)
        slab([inner[i], inner[i + 1], outer[i + 1], outer[i]], thick, thick)
    # Stumps of the fin's harder cap, left standing on the back of the bow.
    for x, z, wide, tall in ((-25, 29, 7, 9), (-14, 33, 5, 5), (17, 32, 9, 8), (27, 28, 6, 12)):
        pile.block(footprint(x, rng.uniform(-1, 1), wide, rng.uniform(6, 9), rng.uniform(-0.3, 0.3), 1.6, rng, 0.8), [(0, 80, 0.0)], z + tall, foot=z - 4, rim=2.2)
    # The fin it was cut from runs on to the +x side.
    beds = bedding(rng, 46, massive=0)
    x = 36.0
    for tall in (34, 39, 27, 31, 18):
        wide = rng.uniform(9, 13)
        pile.block(footprint(x + wide / 2, rng.uniform(-1.5, 1.5), wide, rng.uniform(10, 15), 0.0, 1.0, rng, 0.4), beds, tall)
        pile.solid(*(footprint(x + wide / 2, 0, wide + 1, 17),) * 2, -86, 2)
        x += wide + rng.uniform(0.5, 1.4)
    return pile
