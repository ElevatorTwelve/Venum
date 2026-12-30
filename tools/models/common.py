"""Shared hard-surface modelling: parts, plates cut from shells, normals, UV charts, glTF objects.

Blender space throughout: +X right, +Y forward, +Z up, metres. The glTF exporter turns it into +Y up.
"""

import math

import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

SMOOTH_ANGLE = math.radians(50)


def linear(color):
    rgb = [int(color[i : i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple((c / 12.92 if c < 0.04045 else ((c + 0.055) / 1.055) ** 2.4) for c in rgb)


def material(name, color, metal, rough):
    mat = bpy.data.materials.get(name)
    if mat:
        return mat
    mat = bpy.data.materials.new(name)
    if mat.node_tree is None:
        mat.use_nodes = True
    shader = mat.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (*linear(color), 1)
    shader.inputs["Metallic"].default_value = metal
    shader.inputs["Roughness"].default_value = rough
    return mat


def interp(x, xs, ys):
    return float(np.interp(x, xs, ys))


class Part:
    def __init__(self, name, mat, verts, tris, bevel, chart):
        self.name, self.mat, self.chart = name, mat, chart
        self.v = np.array(verts, dtype=np.float64).reshape(-1, 3)
        self.t = np.array(tris, dtype=np.int64).reshape(-1, 3)
        self.bevel = np.array(bevel, dtype=bool)
        # Flat faces stay flat and a chamfer turns from one to the other, so that edges catch light.
        self.crisp = False
        # Outline of a plate in its own parameter plane, for wear and fasteners.
        self.outline = None
        self.tint = None
        # Triangles rewound after modelling, which keep the chart of the side they were laid out for.
        self.turned = None
        # The part as it was when slivers still belonged to it, so that dropping them moves no chart.
        self.layout = None


class Model:
    """A list of parts. `lod` 0 is the full model, 1 the middle one and 2 the far one."""

    def __init__(self, lod=0):
        self.name = ""
        self.lod = lod
        self.parts = []
        # Fastener positions, so that textures can ring them.
        self.bolts = []

    def seg(self, n, least=4):
        """A segment count for this level of detail."""
        return max(least, round(n * (1, 0.68, 0.24)[self.lod]))

    def add(self, name, mat, verts, faces, bevel=0.0, chart=True, angle=0.6, crisp=False):
        bm = bmesh.new()
        made = [bm.verts.new(tuple(v)) for v in verts]
        for face in faces:
            try:
                bm.faces.new([made[i] for i in face])
            except ValueError:
                pass
        bm.normal_update()
        bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
        rounded = set()
        if bevel and self.lod < 2:
            edges = [e for e in bm.edges if len(e.link_faces) == 2 and e.calc_face_angle(0) > angle]
            out = bmesh.ops.bevel(
                bm,
                geom=edges,
                offset=bevel,
                segments=1 if crisp or self.lod else 3,
                profile=0.6,
                affect="EDGES",
                clamp_overlap=True,
            )
            rounded = set(out["faces"])
        bm.faces.ensure_lookup_table()
        flags = [f in rounded for f in bm.faces]
        source = list(bm.faces)
        for f, flag in zip(source, flags):
            f.tag = flag
        bmesh.ops.triangulate(bm, faces=list(bm.faces))
        bm.verts.index_update()
        verts = [v.co.copy() for v in bm.verts]
        order = sorted(bm.faces, key=lambda f: tuple(sorted(v.index for v in f.verts)))
        tris = [[v.index for v in f.verts] for f in order]
        flags = [f.tag for f in order]
        bm.free()
        part = Part(name, mat, verts, tris, flags, chart)
        part.crisp = crisp
        self.parts.append(part)
        return part

    # Primitives ------------------------------------------------------------------------------

    def rings(self, name, mat, sections, caps=True, closed=True, **options):
        """Skin consecutive cross sections of equal length."""
        n = len(sections[0])
        verts = [v for ring in sections for v in ring]
        faces = []
        if caps and closed:
            faces += [tuple(range(n)), tuple(reversed(range(len(verts) - n, len(verts))))]
        for row in range(0, len(verts) - n, n):
            for i in range(n if closed else n - 1):
                a, b = row + i, row + (i + 1) % n
                faces.append((a, a + n, b + n, b))
        return self.add(name, mat, verts, faces, **options)

    def box(self, name, mat, center, size, yaw=0.0, pitch=0.0, roll=0.0, **options):
        a, b, h = (v / 2 for v in size)
        turn = euler(yaw, pitch, roll)
        at = Vector(center)
        sections = [
            [at + turn @ Vector((u, v, t)) for u, v in ((-a, -b), (a, -b), (a, b), (-a, b))] for t in (-h, h)
        ]
        return self.rings(name, mat, sections, **options)

    def lathe(self, name, mat, origin, axis, profile, n=24, caps=False, **options):
        """`profile` is (distance along axis, radius) pairs."""
        axis = Vector(axis).normalized()
        u = axis.orthogonal().normalized()
        v = axis.cross(u)
        at = Vector(origin)
        sections = [
            [at + axis * d + (u * math.cos(i * math.tau / n) + v * math.sin(i * math.tau / n)) * r for i in range(n)]
            for d, r in profile
        ]
        return self.rings(name, mat, sections, caps=caps, **options)

    def tube(self, name, mat, points, radius, n=8, samples=1, **options):
        """A round pipe or cable through `points`, smoothed with Catmull-Rom when `samples` > 1."""
        path = [Vector(p) for p in points]
        if samples > 1 and self.lod < 2:
            ends = [path[0] * 2 - path[1], *path, path[-1] * 2 - path[-2]]
            smooth = []
            steps = self.seg(samples, 2)
            for i in range(1, len(ends) - 2):
                p0, p1, p2, p3 = ends[i - 1 : i + 3]
                for k in range(steps):
                    t = k / steps
                    smooth.append(
                        0.5
                        * (
                            2 * p1
                            + (p2 - p0) * t
                            + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t
                            + (3 * p1 - p0 - 3 * p2 + p3) * t**3
                        )
                    )
            path = smooth + [path[-1]]
        sections = []
        u = None
        for i, p in enumerate(path):
            d = (path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]).normalized()
            u = d.orthogonal().normalized() if u is None else (u - d * u.dot(d)).normalized()
            v = d.cross(u)
            sections.append(
                [p + (u * math.cos(k * math.tau / n) + v * math.sin(k * math.tau / n)) * radius for k in range(n)]
            )
        return self.rings(name, mat, sections, **options)

    def bolt(self, name, mat, at, normal, r=0.008, h=0.0025):
        if self.lod:
            return
        self.bolts.append(tuple(at))
        self.lathe(name, mat, at, normal, [(-0.004, r), (h * 0.6, r), (h, r * 0.62)], n=12, caps=True, chart=False)

    def occupied(self):
        return sum(len(p.t) for p in self.parts)


def euler(yaw, pitch, roll):
    from mathutils import Euler

    return Euler((pitch, roll, yaw), "XYZ").to_matrix()


# Shells and plates ---------------------------------------------------------------------------


class Shell:
    """A faceted skin. Stations are (y, centre, half width, heights at each column).

    `flat` shells run across x with heights in z. Side shells run across z with offsets in x.
    """

    def __init__(self, columns, stations, side=1, flat=True):
        self.u = list(columns)
        self.y = [s[0] for s in stations]
        self.c = [s[1] for s in stations]
        self.w = [s[2] for s in stations]
        self.h = [s[3] for s in stations]
        self.side, self.flat = side, flat

    def breaks(self, y):
        c, w = interp(y, self.y, self.c), interp(y, self.y, self.w)
        return [c + u * w for u in self.u]

    def heights(self, y):
        return [interp(y, self.y, [h[j] for h in self.h]) for j in range(len(self.u))]

    def a(self, u, y):
        """Metric lateral coordinate of the normalised column `u` at `y`."""
        return interp(y, self.y, self.c) + u * interp(y, self.y, self.w)

    def height(self, a, y):
        return float(np.interp(a, self.breaks(y), self.heights(y)))

    def point(self, a, y, lift=0.0):
        h = self.height(a, y) + lift
        if self.flat:
            return Vector((a * self.side, y, h))
        return Vector((h * self.side, y, a))

    def normal(self, a, y):
        e = 0.004
        p = self.point(a, y)
        n = (self.point(a + e, y) - p).cross(self.point(a, y + e) - p).normalized()
        out = Vector((0, 0, 1)) if self.flat else Vector((self.side, 0, 0))
        return n if n.dot(out) > 0 else -n


def clip(polygon, planes):
    """Sutherland-Hodgman against half planes (nx, ny, d): keep nx*a + ny*y <= d."""
    for nx, ny, d in planes:
        out = []
        for i, p in enumerate(polygon):
            q = polygon[(i + 1) % len(polygon)]
            fp, fq = nx * p[0] + ny * p[1] - d, nx * q[0] + ny * q[1] - d
            if fp <= 0:
                out.append(p)
            if (fp < 0 < fq) or (fq < 0 < fp):
                t = fp / (fp - fq)
                out.append((p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t))
        polygon = out
        if len(polygon) < 3:
            return []
    return polygon


def inset(polygon, gap):
    """Offset a polygon inward by `gap` with mitred corners."""
    n = len(polygon)
    area = sum(polygon[i][0] * polygon[(i + 1) % n][1] - polygon[(i + 1) % n][0] * polygon[i][1] for i in range(n))
    turn = 1 if area > 0 else -1
    lines = []
    for i in range(n):
        p, q = polygon[i], polygon[(i + 1) % n]
        dx, dy = q[0] - p[0], q[1] - p[1]
        length = math.hypot(dx, dy)
        if length < 1e-6:
            continue
        nx, ny = -dy / length * turn, dx / length * turn
        lines.append(((p[0] + nx * gap, p[1] + ny * gap), (dx / length, dy / length)))
    out = []
    for i, (p, d) in enumerate(lines):
        o, e = lines[i - 1]
        det = e[0] * d[1] - e[1] * d[0]
        if abs(det) < 1e-5:
            out.append(p)
            continue
        t = ((p[0] - o[0]) * d[1] - (p[1] - o[1]) * d[0]) / det
        x, y = o[0] + e[0] * t, o[1] + e[1] * t
        if math.hypot(x - p[0], y - p[1]) > gap * 6:
            x, y = p
        out.append((x, y))
    return out


def plate(model, name, mat, shell, outline, gap=0.012, thick=0.035, lift=0.0, bevel=0.008, bolts=True, rise=0.0, crisp=False):
    """Cut an armour plate from a shell. `outline` is (u, y) points in the shell's columns."""
    # Follow the columns between points, so that a long edge stays on the same facet line.
    path = []
    for i, (u, y) in enumerate(outline):
        v, z = outline[(i + 1) % len(outline)]
        steps = [s for s in shell.y if min(y, z) < s < max(y, z)]
        steps.sort(reverse=z < y)
        for s in [y, *steps]:
            t = 0 if z == y else (s - y) / (z - y)
            path.append((shell.a(u + (v - u) * t, s), s))
    if gap and model.lod < 2:
        path = inset(path, gap / 2)
    low = min(p[1] for p in path)
    high = max(p[1] for p in path)
    ys = sorted({low, high, *[s for s in shell.y if low < s < high]})
    verts, faces, keys = [], [], {}

    def index(p):
        key = (round(p[0], 4), round(p[1], 4))
        if key not in keys:
            keys[key] = len(verts)
            verts.append(p)
        return keys[key]

    for y0, y1 in zip(ys, ys[1:]):
        b0, b1 = shell.breaks(y0), shell.breaks(y1)
        for j in range(len(shell.u) - 1):
            left = (b0[j], y0), (b1[j], y1)
            right = (b0[j + 1], y0), (b1[j + 1], y1)
            planes = [(0, -1, -y0), (0, 1, y1)]
            for (p, q), outward in ((left, -1), (right, 1)):
                dx, dy = q[0] - p[0], q[1] - p[1]
                nx, ny = dy * outward, -dx * outward
                planes.append((nx, ny, nx * p[0] + ny * p[1]))
            piece = clip(path, planes)
            if not piece:
                continue
            ring = []
            for p in piece:
                i = index(p)
                if not ring or ring[-1] != i:
                    ring.append(i)
            while len(ring) > 1 and ring[0] == ring[-1]:
                ring.pop()
            if len(set(ring)) == len(ring) and len(ring) > 2:
                faces.append(ring)
    if not faces:
        raise ValueError("Empty plate " + name)
    count = len(verts)
    middle = np.mean([p[1] for p in verts])
    top = [shell.point(a, y, lift + rise * max(0.0, 1 - abs(y - middle) * 2)) for a, y in verts]
    bottom = [shell.point(a, y, lift - thick) for a, y in verts]
    edges = {}
    for face in faces:
        for i, a in enumerate(face):
            b = face[(i + 1) % len(face)]
            edges[(a, b)] = True
    walls = [(a, b, b + count, a + count) for a, b in edges if (b, a) not in edges]
    under = [tuple(i + count for i in reversed(f)) for f in faces]
    angle = 0.45 if crisp else 0.75
    part = model.add(name, mat, top + bottom, faces + walls + under, bevel=bevel, angle=angle, crisp=crisp)
    part.outline = (shell.flat, shell.side, path)
    if bolts and model.lod == 0:
        fasten(model, name, shell, inset(path, 0.038), lift)
    return part


def fasten(model, name, shell, path, lift, spacing=1.1):
    """Fastener heads near the corners and along the long edges of a plate."""
    steel = material("Alloy", "86939d", 0.87, 0.31)
    placed = []
    for i, p in enumerate(path):
        q = path[(i + 1) % len(path)]
        length = math.dist(p, q)
        if length < 0.07:
            continue
        for k in range(max(1, int(length / spacing))):
            t = k / max(1, int(length / spacing))
            a, y = p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t
            if any(math.dist((a, y), o) < 0.3 for o in placed):
                continue
            placed.append((a, y))
            model.bolt(name + ".bolt", steel, shell.point(a, y, lift), shell.normal(a, y))


def core(model, name, mat, shell, depth, floor, inner=0.55, bevel=0.012):
    """The closed hull under a shell's plates: `depth` below the skin, `floor` as (y, z) pairs."""
    sections = []
    for i, y in enumerate(shell.y):
        cols = shell.breaks(y)
        ring = [shell.point(a, y, -depth) for a in cols]
        z = interp(y, *zip(*floor))
        c, w = shell.c[i], shell.w[i]
        edge = min(shell.h[i][0], shell.h[i][-1])
        low = [(c + w, min(edge - depth, z + 0.14)), (c + w * inner, z), (c - w * inner, z), (c - w, min(edge - depth, z + 0.14))]
        ring += [Vector((a * shell.side, y, h)) for a, h in low]
        sections.append(ring)
    return model.rings(name, mat, sections, bevel=bevel)


# Normals and UV charts -----------------------------------------------------------------------


def face_normals(v, t):
    cross = np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]])
    length = np.linalg.norm(cross, axis=1)
    return cross / np.maximum(length, 1e-12)[:, None], length / 2


def part_normals(part):
    """Corner normals of a part: smoothed by angle, or for crisp parts flat faces with soft chamfers."""
    if not part.crisp:
        return corner_normals(part.v, part.t)
    flat = ~part.bevel
    n, area = face_normals(part.v, part.t)
    if not flat.any():
        return corner_normals(part.v, part.t)
    out = np.zeros((len(part.t), 3, 3))
    hard = corner_normals(part.v, part.t[flat], math.radians(4))
    out[flat] = hard
    at = {}
    for f, tri in zip(np.nonzero(flat)[0], part.t[flat]):
        for k, i in enumerate(tri):
            # The largest flat face at a vertex gives the chamfer its normal there.
            if i not in at or area[f] > at[i][0]:
                at[i] = (area[f], out[f][k])
    for f in np.nonzero(part.bevel)[0]:
        for k, i in enumerate(part.t[f]):
            out[f][k] = at[i][1] if i in at else n[f]
    return out


def corner_normals(v, t, angle=SMOOTH_ANGLE):
    """Area-weighted normals per corner. Edges sharper than `angle` stay hard."""
    n, area = face_normals(v, t)
    around = [[] for _ in range(len(v))]
    for f, tri in enumerate(t):
        for i in tri:
            around[i].append(f)
    limit = math.cos(angle)
    out = np.zeros((len(t), 3, 3))
    weighted = n * np.maximum(area, 1e-9)[:, None]
    for i, faces in enumerate(around):
        if not faces:
            continue
        near = np.array(faces)
        same = (n[near] @ n[near].T) > limit
        total = same.astype(float) @ weighted[near]
        total /= np.maximum(np.linalg.norm(total, axis=1), 1e-12)[:, None]
        for k, f in enumerate(near):
            out[f][t[f] == i] = total[k]
    return out


# The two axes of each projection direction: +x -x +y -y +z -z.
AXES = [(1, 2), (1, 2), (0, 2), (0, 2), (0, 1), (0, 1)]


def directions(part):
    n, _ = face_normals(part.v, part.t)
    if part.turned is not None:
        n = np.where(part.turned[:, None], -n, n)
    score = np.stack([n[:, 0], -n[:, 0], n[:, 1], -n[:, 1], n[:, 2], -n[:, 2]], axis=1)
    return score


class Atlas:
    """One chart for each part and facing direction, shared by every level of detail."""

    def __init__(self, model, size, swatch=0.14, pad=6):
        self.size = size
        boxes = {}
        for part in model.parts:
            if not part.chart:
                continue
            part = part.layout or part
            best = np.argmax(directions(part), axis=1)
            for d in range(6):
                pick = part.t[best == d]
                if not len(pick):
                    continue
                points = part.v[pick.ravel()][:, AXES[d]]
                key = (part.name, d)
                low, high = points.min(0), points.max(0)
                if key in boxes:
                    low, high = np.minimum(low, boxes[key][0]), np.maximum(high, boxes[key][1])
                boxes[key] = (low, high)
        self.swatch = int(size * swatch)
        lo, hi = 10.0, 4000.0
        for _ in range(30):
            mid = (lo + hi) / 2
            if self.pack(boxes, mid, pad) is None:
                hi = mid
            else:
                lo = mid
        self.density = lo
        self.charts = self.pack(boxes, lo, pad)

    def pack(self, boxes, density, pad):
        items = []
        for key, (low, high) in boxes.items():
            w, h = (high - low) * density + 2
            turned = h > w
            if turned:
                w, h = h, w
            items.append((int(math.ceil(h)) + pad, int(math.ceil(w)) + pad, key, low, high, turned))
        items.sort(key=lambda i: (-i[0], -i[1], i[2]))
        charts = {}
        # A skyline packer: each column remembers how high it is filled.
        step = 4
        columns = np.zeros(self.size // step, dtype=np.int64)
        columns[: self.swatch // step + 2] = self.swatch + pad
        for h, w, key, low, high, turned in items:
            span = -(-w // step)
            if span > len(columns):
                return None
            tops = np.lib.stride_tricks.sliding_window_view(columns, span).max(axis=1)
            at = int(np.argmin(tops))
            y = int(tops[at])
            if y + h > self.size:
                return None
            columns[at : at + span] = y + h
            charts[key] = (at * step + pad // 2, y + pad // 2, low, high, turned)
        return charts

    def uvs(self, part, seed):
        """Per-corner UVs of a part."""
        score = directions(part)
        best = np.argmax(score, axis=1)
        out = np.zeros((len(part.t), 3, 2))
        if not part.chart:
            # Small machinery shares one patch of brushed metal.
            rng = np.random.default_rng(seed)
            scale = self.swatch / 1.4
            for d in range(6):
                pick = np.nonzero(best == d)[0]
                if not len(pick):
                    continue
                p = part.v[part.t[pick]][:, :, AXES[d]]
                local = np.minimum((p - p.reshape(-1, 2).min(0)) * scale, self.swatch * 0.45)
                off = rng.uniform(4, self.swatch * 0.5, size=2)
                out[pick] = (local + off) / self.size
            return out
        for f in range(len(part.t)):
            order = np.argsort(-score[f])
            d = next((int(d) for d in order if (part.name, int(d)) in self.charts), None)
            if d is None:
                out[f] = self.swatch * 0.5 / self.size
                continue
            px, py, low, high, turned = self.charts[(part.name, d)]
            p = np.clip(part.v[part.t[f]][:, AXES[d]], low, high)
            local = (p - low) * self.density
            if turned:
                local = np.stack([local[:, 1], (high[0] - low[0]) * self.density - local[:, 0]], axis=1)
            out[f] = (local + (px + 1, py + 1)) / self.size
        return out


def join(model, name, atlas, keep=lambda p: True, occlusion=None, zone=None):
    """Make one Blender object from the kept parts, with custom normals, UVs and vertex colours."""
    parts = [p for p in model.parts if keep(p)]
    verts, tris, uvs, normals, mats, colors = [], [], [], [], [], []
    slots = []
    offset = 0
    for i, part in enumerate(parts):
        if part.mat not in slots:
            slots.append(part.mat)
        verts.append(part.v)
        tris.append(part.t + offset)
        uvs.append(atlas.uvs(part, i) if atlas else part.uv)
        normals.append(part_normals(part))
        mats.append(np.full(len(part.t), slots.index(part.mat)))
        if occlusion:
            colors.append(occlusion(part))
        offset += len(part.v)
    verts, tris, uvs, normals, mats = (np.concatenate(a) for a in (verts, tris, uvs, normals, mats))
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts.tolist(), [], tris.tolist())
    for mat in slots:
        mesh.materials.append(mat)
    mesh.polygons.foreach_set("material_index", mats.astype(np.int32))
    mesh.polygons.foreach_set("use_smooth", np.ones(len(tris), dtype=bool))
    layer = mesh.uv_layers.new(name="UVMap")
    layer.data.foreach_set("uv", uvs.reshape(-1, 2).astype(np.float32).ravel())
    if occlusion:
        data = np.concatenate(colors)
        attribute = mesh.color_attributes.new(name="AO", type="BYTE_COLOR", domain="CORNER")
        rgba = np.ones((len(tris) * 3, 4), dtype=np.float32)
        rgba[:, :3] = data.reshape(-1, 1)
        attribute.data.foreach_set("color", rgba.ravel())
    mesh.normals_split_custom_set(normals.reshape(-1, 3).tolist())
    if zone:
        data = np.concatenate([np.full(len(p.v), zone(p), np.float32) for p in parts])
        mesh.attributes.new(name="_ZONE", type="FLOAT", domain="POINT").data.foreach_set("value", data)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    return obj


def vertex_occlusion(model, reach=0.45, strength=0.72, skip=()):
    """Return a function giving per-corner ambient occlusion of a part against the whole model."""
    verts, tris, offset = [], [], 0
    for part in model.parts:
        verts.extend(part.v.tolist())
        tris.extend((part.t + offset).tolist())
        offset += len(part.v)
    tree = BVHTree.FromPolygons(verts, tris)
    rays = []
    for s in (0.6, 1.8):
        for i in range(5):
            a = i * math.tau / 5 + s
            rays.append((math.cos(a) * s, math.sin(a) * s))

    def shade(part):
        normals = part_normals(part)
        out = np.ones((len(part.t), 3))
        if part.mat.name in skip:
            return out
        cache = {}
        for f, tri in enumerate(part.t):
            for k, i in enumerate(tri):
                n = Vector(normals[f][k])
                key = (int(i), round(n.x, 1), round(n.y, 1), round(n.z, 1))
                if key not in cache:
                    u = n.orthogonal().normalized()
                    w = n.cross(u)
                    origin = Vector(part.v[i]) + n * 0.012
                    hit = 0.0
                    for x, y in rays:
                        d = tree.ray_cast(origin, (n + u * x + w * y).normalized(), reach)[3]
                        if d is not None:
                            hit += 1 - d / reach
                    cache[key] = 1 - strength * hit / len(rays)
                out[f][k] = cache[key]
        return out

    return shade


def clear_scene():
    for obj in tuple(bpy.data.objects):
        bpy.data.objects.remove(obj, do_unlink=True)
    for mesh in tuple(bpy.data.meshes):
        bpy.data.meshes.remove(mesh)


def export(path, **options):
    bpy.ops.export_scene.gltf(
        filepath=str(path),
        export_format="GLB",
        export_normals=True,
        export_texcoords=True,
        export_animations=False,
        export_yup=True,
        **options,
    )
