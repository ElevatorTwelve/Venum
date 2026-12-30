"""Bake a racer's texture set over the UV atlas of its full-detail model.

Ambient occlusion is traced by Cycles. Everything else is composed from the surface position of
each texel, so panel lines, chips, droplets and markings cross chart borders without seams.

base    neutral multiplier for the part colour: grime, streaks, weave and scratches
normal  engraved panel lines, hatches, fastener rings, weave and rain droplets
orm     occlusion, roughness (0.6 is the finish's own value), metalness multiplier
mask    R swaps hull and panel colour (stripes), G dark ink and paint chips, B wear

Race numbers are not printed here: the game draws each pilot's own. ships/<hull>.json says where,
and every part that takes one carries the decals it takes as bits of its _ZONE attribute.
"""

import json
import math
import zlib

import bpy
import numpy as np
from common import AXES, clear_scene, join, part_normals
from stratos import design as stratos_design
from tex import dilate, hashed, noise3, normals_from, save, smooth

# Rasterising -----------------------------------------------------------------------------------


def rasterize(model, atlas):
    """Surface position, normal, part and material of every covered texel."""
    size = atlas.size
    pos = np.zeros((size, size, 3), np.float32)
    nrm = np.zeros((size, size, 3), np.float32)
    part = np.full((size, size), -1, np.int32)
    for index, p in enumerate(model.parts):
        if not p.chart:
            continue
        uvs = atlas.uvs(p, index) * size - 0.5
        normals = part_normals(p)
        for f, tri in enumerate(p.t):
            uv = uvs[f]
            low = np.maximum(np.floor(uv.min(0)).astype(int), 0)
            high = np.minimum(np.ceil(uv.max(0)).astype(int), size - 1)
            a, b, c = uv
            det = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])
            if abs(det) < 1e-9 or np.any(high < low):
                continue
            x = np.arange(low[0], high[0] + 1) - a[0]
            y = (np.arange(low[1], high[1] + 1) - a[1])[:, None]
            u = (x * (c[1] - a[1]) - (c[0] - a[0]) * y) / det
            v = ((b[0] - a[0]) * y - x * (b[1] - a[1])) / det
            # A little past the edge, so that neighbouring triangles leave no pinholes.
            edge = 0.7 / math.sqrt(abs(det))
            inside = (u >= -edge) & (v >= -edge) & (u + v <= 1 + edge)
            rows, cols = np.nonzero(inside)
            if not len(rows):
                continue
            uu, vv = u[rows, cols][:, None], v[rows, cols][:, None]
            rows, cols = rows + low[1], cols + low[0]
            verts, n = p.v[tri], normals[f]
            pos[rows, cols] = verts[0] + (verts[1] - verts[0]) * uu + (verts[2] - verts[0]) * vv
            nrm[rows, cols] = n[0] + (n[1] - n[0]) * uu + (n[2] - n[0]) * vv
            part[rows, cols] = index
    return pos, nrm, part


def trace_occlusion(model, atlas, size, reach=0.55, samples=48):
    """Cycles ambient occlusion of the charted parts, with the machinery as occluders."""
    clear_scene()
    target = join(model, "bake", atlas, keep=lambda p: p.chart)
    join(model, "occluders", atlas, keep=lambda p: not p.chart)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = samples
    scene.cycles.seed = 7
    scene.cycles.use_adaptive_sampling = False
    scene.cycles.use_denoising = False
    if scene.world is None:
        scene.world = bpy.data.worlds.new("bake")
    scene.world.light_settings.distance = reach
    image = bpy.data.images.new("ao", width=size, height=size, alpha=False, float_buffer=True)
    nodes = []
    for mat in target.data.materials:
        node = mat.node_tree.nodes.new("ShaderNodeTexImage")
        node.image = image
        mat.node_tree.nodes.active = node
        nodes.append((mat, node))
    bpy.ops.object.select_all(action="DESELECT")
    target.select_set(True)
    bpy.context.view_layer.objects.active = target
    bpy.ops.object.bake(type="AO", margin=8, use_clear=True)
    data = np.empty(size * size * 4, np.float32)
    image.pixels.foreach_get(data)
    for mat, node in nodes:
        mat.node_tree.nodes.remove(node)
    bpy.data.images.remove(image)
    clear_scene()
    return data.reshape(size, size, 4)[..., 0]


def upscale(image, size):
    factor = size // image.shape[0]
    big = image.repeat(factor, 0).repeat(factor, 1)
    for _ in range(factor - 1):
        big = (big + np.roll(big, 1, 0) + np.roll(big, 1, 1) + np.roll(big, (1, 1), (0, 1))) / 4
    return big


# Lettering -------------------------------------------------------------------------------------


def fill(triangles, width, height):
    """Coverage of 2D triangles given in [0, 1] units."""
    out = np.zeros((height, width), np.float32)
    for tri in triangles:
        p = np.array(tri) * (width, height) - 0.5
        a, b, c = p
        det = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])
        if abs(det) < 1e-9:
            continue
        low = np.maximum(np.floor(p.min(0)).astype(int), 0)
        high = np.minimum(np.ceil(p.max(0)).astype(int), (width - 1, height - 1))
        x = np.arange(low[0], high[0] + 1) - a[0]
        y = (np.arange(low[1], high[1] + 1) - a[1])[:, None]
        u = (x * (c[1] - a[1]) - (c[0] - a[0]) * y) / det
        v = ((b[0] - a[0]) * y - x * (b[1] - a[1])) / det
        inside = (u >= -0.002) & (v >= -0.002) & (u + v <= 1.004)
        region = out[low[1] : high[1] + 1, low[0] : high[0] + 1]
        region[inside] = 1
    return out


def lettering(text, width=768):
    """A bitmap of `text` in Blender's built-in face, emboldened, and its width over height."""
    curve = bpy.data.curves.new("label", "FONT")
    curve.body = text
    curve.size = 1
    curve.offset = 0.022
    curve.shear = 0.22
    obj = bpy.data.objects.new("label", curve)
    bpy.context.collection.objects.link(obj)
    mesh = bpy.data.meshes.new_from_object(obj.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    points = np.array([v.co[:2] for v in mesh.vertices])
    mesh.calc_loop_triangles()
    faces = [list(t.vertices) for t in mesh.loop_triangles]
    bpy.data.objects.remove(obj)
    bpy.data.meshes.remove(mesh)
    low, high = points.min(0), points.max(0)
    points = (points - low) / (high - low)
    aspect = (high[0] - low[0]) / (high[1] - low[1])
    return fill([points[f] for f in faces], width, max(8, int(width / aspect))), aspect


def number(text):
    """Heavy slanted racing digits, drawn as polygons."""
    shapes = {
        "0": [[(0.18, 0), (0.82, 0), (1, 0.14), (1, 0.86), (0.82, 1), (0.18, 1), (0, 0.86), (0, 0.14)], [(0.32, 0.2), (0.32, 0.8), (0.68, 0.8), (0.68, 0.2)]],
        "7": [[(0, 1), (1, 1), (1, 0.78), (0.56, 0), (0.2, 0), (0.66, 0.78), (0, 0.78)]],
        "1": [[(0.12, 0.8), (0.46, 1), (0.74, 1), (0.74, 0), (0.42, 0), (0.42, 0.72), (0.12, 0.6)]],
        "3": [[(0, 1), (0.84, 1), (1, 0.86), (1, 0.62), (0.86, 0.5), (1, 0.38), (1, 0.14), (0.84, 0), (0, 0), (0, 0.2), (0.68, 0.2), (0.68, 0.4), (0.24, 0.4), (0.24, 0.6), (0.68, 0.6), (0.68, 0.8), (0, 0.8)]],
        "8": [[(0.16, 0), (0.84, 0), (1, 0.14), (1, 0.38), (0.88, 0.5), (1, 0.62), (1, 0.86), (0.84, 1), (0.16, 1), (0, 0.86), (0, 0.62), (0.12, 0.5), (0, 0.38), (0, 0.14)], [(0.32, 0.18), (0.32, 0.4), (0.68, 0.4), (0.68, 0.18)], [(0.32, 0.6), (0.32, 0.82), (0.68, 0.82), (0.68, 0.6)]],
    }
    width, height = 768, 512
    y = (np.arange(height) + 0.5) / height
    x = (np.arange(width) + 0.5) / width
    gx, gy = np.meshgrid(x, y)
    out = np.zeros((height, width), bool)
    slant, gap = 0.16, 0.07
    each = (1 - slant - gap * (len(text) - 1)) / len(text)
    for i, digit in enumerate(text):
        px = (gx - slant * gy - i * (each + gap)) / each
        for ring in shapes[digit]:
            inside = np.zeros_like(out)
            for k, (ax, ay) in enumerate(ring):
                bx, by = ring[(k + 1) % len(ring)]
                if ay == by:
                    continue
                cross = (ay > gy) != (by > gy)
                inside ^= cross & (px < (bx - ax) * (gy - ay) / (by - ay) + ax)
            out ^= inside
    return out.astype(np.float32)


def sample(bitmap, u, v):
    h, w = bitmap.shape
    return bitmap[np.clip((v * h).astype(int), 0, h - 1), np.clip((u * w).astype(int), 0, w - 1)]


# Composition -----------------------------------------------------------------------------------


def segment_distance(p, a, b):
    d = np.subtract(b, a)
    t = np.clip(((p - a) @ d) / max(1e-9, d @ d), 0, 1)
    return np.linalg.norm(p - a - t[:, None] * d, axis=1)


def droplets(x, y, z, cell, chance, seed):
    """Height of sessile water drops in metres, and their coverage."""
    ix, iy, iz = (np.floor(c / cell).astype(np.int32) for c in (x, y, z))
    present = hashed(ix, iy, iz, seed) < chance
    r = (0.16 + 0.3 * hashed(ix, iy, iz, seed + 1) ** 2) * cell
    d2 = 0
    for k, (c, i) in enumerate(zip((x, y, z), (ix, iy, iz))):
        centre = (i + 0.3 + 0.4 * hashed(ix, iy, iz, seed + 2 + k)) * cell
        d2 = d2 + (c - centre) ** 2
    inside = present & (d2 < r * r)
    height = np.where(inside, np.sqrt(np.maximum(r * r - d2, 0)), 0) * 0.55
    return height.astype(np.float32), inside


def features(model, pid, pos, nrm, seed):
    """Per-part features in the plate's own plane: edge distance, grooves and hatches."""
    count = len(pid)
    edge = np.full(count, 1.0, np.float32)
    groove = np.zeros(count, np.float32)
    order = np.argsort(pid, kind="stable")
    ids, starts = np.unique(pid[order], return_index=True)
    for index, start, stop in zip(ids, starts, [*starts[1:], count]):
        part = model.parts[index]
        if part.outline is None:
            continue
        pick = order[start:stop]
        flat, side, path = part.outline
        p = pos[pick]
        q = np.stack((p[:, 0] * side, p[:, 1]) if flat else (p[:, 2], p[:, 1]), axis=1).astype(np.float64)
        path = np.array(path)
        best = np.full(len(pick), 9.0)
        for i in range(len(path)):
            best = np.minimum(best, segment_distance(q, path[i], path[(i + 1) % len(path)]))
        edge[pick] = best
        rng = np.random.default_rng(zlib.crc32(part.name.encode()) + seed)
        low, high = path.min(0), path.max(0)
        span = high - low
        lines = np.zeros(len(pick), np.float32)
        # An inner seam following the outline on larger plates.
        if min(span) > 0.3:
            lines = np.maximum(lines, smooth(0.0055, 0.0025, np.abs(best - 0.062)) * (rng.random() < 0.7))
        # One or two cross seams.
        for _ in range(int(min(2, max(span) * 1.1))):
            y = low[1] + span[1] * rng.uniform(0.2, 0.8)
            tilt = rng.uniform(-0.6, 0.6)
            d = np.abs(q[:, 1] - y - tilt * (q[:, 0] - low[0] - span[0] / 2)) / math.hypot(1, tilt)
            lines = np.maximum(lines, smooth(0.0055, 0.0025, d))
        # Access hatches with rounded corners.
        for _ in range(int(min(2, span[0] * span[1] * 3.5))):
            centre = low + span * rng.uniform(0.2, 0.8, 2)
            half = np.array((rng.uniform(0.035, 0.08), rng.uniform(0.04, 0.12)))
            k = np.abs(q - centre) - half + 0.02
            d = np.linalg.norm(np.maximum(k, 0), axis=1) + np.minimum(k.max(1), 0) - 0.02
            keep = best > 0.03
            lines = np.maximum(lines, smooth(0.005, 0.0022, np.abs(d)) * keep)
            for corner in ((-1, -1), (-1, 1), (1, -1), (1, 1)):
                r = np.linalg.norm(q - centre - half * 0.7 * corner, axis=1)
                lines = np.maximum(lines, smooth(0.008, 0.004, r) * keep)
        groove[pick] = lines
    return edge, groove


def compose(model, atlas, design, seed, out, ao_size):
    name, size = model.name, atlas.size
    occlusion = upscale(trace_occlusion(model, atlas, ao_size), size)
    pos, nrm, part = rasterize(model, atlas)
    covered = part >= 0
    at = np.nonzero(covered)
    p, n, pid = pos[at], nrm[at], part[at]
    n /= np.maximum(np.linalg.norm(n, axis=1), 1e-6)[:, None]
    ao = np.clip(occlusion[at], 0, 1)
    x, y, z = p[:, 0], p[:, 1], p[:, 2]
    names = np.array([model.parts[i].mat.name for i in range(len(model.parts))])
    mats = names[pid]
    painted = np.isin(mats, ("Ceramic", "Livery"))
    carbon = mats == "Carbon"
    metal = np.isin(mats, ("Alloy", "Steel"))
    visor = mats == "Visor"
    upward = smooth(0.2, 0.7, n[:, 2])

    edge, groove = features(model, pid, p, n, seed)
    groove *= painted | (carbon & (edge < 0.5))

    stripes = np.zeros(len(pid), np.float32)
    ink = np.zeros(len(pid), np.float32)
    part_names = [q.name for q in model.parts]

    def on(prefixes):
        ids = [i for i, q in enumerate(part_names) if q.startswith(prefixes)]
        return np.isin(pid, ids)

    px = 1.3 / atlas.density
    for prefixes, shear, centre, bands, *across in design["stripes"]:
        pick = np.nonzero(on(prefixes))[0]
        # The diagonal turns about |x| on top faces, and about the height z on flanks.
        side = z[pick] if across == ["z"] else x[pick] if across == ["x"] else np.abs(x[pick])
        t = y[pick] + shear * (side - centre)
        t = t / math.hypot(1, shear)
        for low, high in bands:
            low, high = low / math.hypot(1, shear), high / math.hypot(1, shear)
            stripes[pick] = np.maximum(stripes[pick], smooth(low - px, low + px, t) * smooth(high + px, high - px, t))
    # Where the big numbers landed: texels of print for each part, kept for the tests.
    numbers = {}
    for decal in design["decals"]:
        centre, right, up = (np.array(decal[k], np.float32) for k in ("at", "right", "up"))
        right, up = right / np.linalg.norm(right), up / np.linalg.norm(up)
        normal = np.cross(right, up)
        w, h = decal["size"]
        rel = p - centre
        u, v = rel @ right / w + 0.5, rel @ up / h + 0.5
        pick = np.nonzero(
            (u > 0) & (u < 1) & (v > 0) & (v < 1) & (n @ normal > 0.3) & (np.abs(rel @ normal) < 0.3) & on(decal["on"])
        )[0]
        coverage = sample(decal["bitmap"], u[pick], v[pick])
        groove[pick] = 0
        if decal.get("number"):
            # Measured with the hull's own number, and left off the map.
            for i, many in zip(*np.unique(pid[pick][coverage > 0.5], return_counts=True)):
                key = part_names[i]
                numbers[key] = numbers.get(key, 0) + int(many)
        elif decal["channel"] == "ink":
            ink[pick] = np.maximum(ink[pick], coverage)
        else:
            stripes[pick] = np.maximum(stripes[pick], coverage)
    big = noise3(x * 2.3, y * 2.3, z * 2.3, seed)
    mid = noise3(x * 9, y * 9, z * 9, seed + 1)
    fine = noise3(x * 34, y * 34, z * 34, seed + 2)
    grain = noise3(x * 150, y * 150, z * 150, seed + 3)
    # A value of its own for every plate, so that neighbours never match exactly.
    batch = np.random.default_rng(seed + 9).random(len(model.parts), np.float32)[pid] - 0.5

    # Paint gives way to bare metal only where the air hits an edge head on.
    broken = smooth(0.42, 0.62, noise3(x * 75, y * 75, z * 75, seed + 4))
    bare = smooth(0.016, 0.004, edge) * smooth(0.25, 0.55, n[:, 1]).astype(np.float32) * broken * painted
    # Fine scratches swept back by the air.
    scratch = smooth(0.80, 0.88, noise3(x * 230, y * 9, z * 230, seed + 5)) * smooth(0.45, 0.75, big) * painted
    scratch = np.maximum(scratch, smooth(0.84, 0.9, noise3(x * 120, y * 5, z * 120, seed + 10)) * smooth(0.6, 0.85, mid) * painted)
    # Rain streaks run aft on top and down the sides.
    streak = smooth(0.56, 0.84, noise3(x * 60, y * 2.0, z * 60, seed + 6) * 0.7 + fine * 0.3) * upward
    drip = smooth(0.6, 0.86, noise3(x * 55, y * 55, z * 3, seed + 7)) * (1 - upward)
    # Soot trails aft of vents and nozzles.
    soot = np.zeros(len(pid), np.float32)
    for sx, sy, sz, width, length in design.get("soot", ()):
        aft = (sy - y).astype(np.float32)
        away = np.hypot(x - sx, z - sz)
        soot = np.maximum(soot, smooth(width, width * 0.3, away) * smooth(-0.015, 0.03, aft) * smooth(length, 0.0, aft))
    soot *= 0.35 + 0.65 * smooth(0.3, 0.75, noise3(x * 45, y * 3, z * 45, seed + 12))
    grime = np.clip((1 - ao) * 1.3 + smooth(0.62, 0.9, big * 0.6 + mid * 0.4) * 0.3 + groove * 0.6, 0, 1)
    soil = np.clip(grime * (0.45 + 0.55 * fine) + (streak + drip) * 0.22 * big, 0, 1)

    # Beads half the old size, drawn out aft by the speed.
    big_drop, inside = droplets(x, y * 0.55, z, 0.017, 0.13, seed + 11)
    small_drop, speck = droplets(x, y * 0.4, z, 0.0085, 0.16, seed + 23)
    trail = smooth(0.83, 0.9, noise3(x * 210, y * 6, z * 210, seed + 24)) * smooth(0.4, 0.7, mid)
    wet = np.maximum(np.maximum(big_drop, small_drop), trail.astype(np.float32) * 0.0012) * ~visor
    wet = wet * smooth(-0.1, 0.35, n[:, 2]).astype(np.float32) * ~metal
    drop = (wet > 0).astype(np.float32)

    # What can be made out under the canopy glass: a seat, a headrest and a lit panel.
    inside_glass = np.ones(len(pid), np.float32)
    if "cockpit" in design:
        cy, cz = design["cockpit"]
        seat = smooth(1.15, 0.85, np.hypot(x / 0.13, (y - cy) / 0.20))
        shoulders = smooth(1.15, 0.85, np.hypot(x / 0.27, (y - cy - 0.16) / 0.16))
        tub = smooth(1.1, 0.9, np.hypot(x / 0.30, (y - cy - 0.35) / 0.95))
        console = smooth(1.1, 0.9, np.hypot(x / 0.21, (y - cy - 0.92) / 0.16))
        keys = (hashed(np.floor(x * 42).astype(np.int32), np.floor(y * 30).astype(np.int32), np.zeros(len(pid), np.int32), seed + 30) > 0.72)
        inside_glass = 1 - 0.30 * tub - 0.45 * np.maximum(seat, shoulders) + 0.75 * console * keys

    # Height in metres, for the normal map.
    weave = np.zeros(len(pid), np.float32)
    pitch = 0.026
    major = np.argmax(np.abs(n), axis=1)
    for axis in range(3):
        pick = carbon & (major == axis)
        a, b = AXES[axis * 2]
        u, v = p[pick, a] / pitch, p[pick, b] / pitch
        twill = ((np.floor(u * 2) + np.floor(v * 2)) % 2).astype(bool)
        weave[pick] = np.where(twill, np.sin(np.pi * ((u * 2) % 1)), np.sin(np.pi * ((v * 2) % 1)))
    height = -groove * 0.0034 + wet + weave * 0.0007 * carbon - bare * 0.0004
    height += (grain - 0.5) * np.where(metal, 0.0005, 0.00018) + (mid - 0.5) * 0.0005 * painted
    height -= scratch * 0.00025
    for bolt in model.bolts:
        near = np.nonzero((np.abs(x - bolt[0]) < 0.03) & (np.abs(y - bolt[1]) < 0.03) & (np.abs(z - bolt[2]) < 0.04))[0]
        r = np.linalg.norm(p[near] - np.array(bolt, np.float32), axis=1)
        ring = smooth(0.0045, 0.0015, np.abs(r - 0.011))
        height[near] -= ring * 0.0012
        soil[near] = np.maximum(soil[near], ring * 0.55)

    # Colour multiplier in stored (sRGB) values. The white armour sits near 0.62 albedo.
    ceramic = mats == "Ceramic"
    tone = 0.945 + (mid - 0.5) * 0.04 + (grain - 0.5) * 0.03 + (big - 0.5) * 0.05 + batch * 0.05
    tone = np.where(ceramic, tone - 0.06, tone)
    # Held down, so that the orange stays saturated under a bright sky.
    tone = np.where(mats == "Livery", tone - 0.09, tone)
    tone = np.where(metal, 0.9 + (noise3(x * 90, y * 5, z * 90, seed + 8) - 0.5) * 0.2 + (mid - 0.5) * 0.12, tone)
    tone = np.where(carbon, 0.80 + weave * 0.26 + (mid - 0.5) * 0.12, tone)
    tone = np.where(visor, (0.86 + (mid - 0.5) * 0.06) * inside_glass, tone)
    base = np.clip(tone, 0, 1)[:, None].repeat(3, 1).astype(np.float32)
    dirt = np.array((0.5, 0.47, 0.43), np.float32)
    amount = (soil * np.where(painted, 0.34, 0.24) * ~visor)[:, None]
    base = base * (1 - amount) + base * dirt * amount
    base *= (1 - soot * 0.62 * ~visor)[:, None]
    base += (scratch * -0.13)[:, None]
    base += (np.where(metal, scratch * 0.14, 0))[:, None]
    base *= (1 - groove * 0.5)[:, None]

    # Bare metal reads as a cold grey: the orange is swapped away first, then both are greyed.
    stripes = np.maximum(stripes, bare * (mats == "Livery") * 0.9)
    ink = np.maximum(ink, bare * 0.45)
    ink *= 1 - 0.3 * scratch

    # 0.6 is the finish's own roughness. The paint varies widely about it so that light
    # rolls across the form.
    rough = 0.58 + (big - 0.5) * 0.30 + (fine - 0.5) * 0.14 + batch * 0.12 + soil * 0.25 + soot * 0.3 + scratch * 0.14 - bare * 0.2
    rough = np.where(metal, 0.6 + (noise3(x * 90, y * 5, z * 90, seed + 8) - 0.5) * 0.3 + soil * 0.3, rough)
    rough = np.where(carbon, 0.40 + weave * 0.12 + (big - 0.5) * 0.15 + soil * 0.2, rough)
    rough = np.where(visor, 0.55 + (mid - 0.5) * 0.15 + streak * 0.3, rough)
    # The big number must not be lost in one highlight.
    rough = np.where(on(design.get("matte", ("-",))), rough + 0.16, rough)
    rough = rough * (1 - drop) + 0.10 * drop
    metalness = 1 - np.maximum(soil * 0.45, soot * 0.6)
    occluded = np.clip(0.12 + 0.88 * ao**1.15, 0, 1) * (1 - groove * 0.5)
    # Paint shows a little occlusion in colour too, so that gaps read under flat light.
    base *= (0.66 + 0.34 * smooth(0.15, 0.95, ao))[:, None]
    wear = np.clip(smooth(0.035, 0.004, edge) * fine + grime * 0.3 + soot * 0.5, 0, 1)

    def image(values, background):
        channels = values.shape[1] if values.ndim == 2 else 1
        canvas = np.full((size, size, channels), background, np.float32)
        canvas[at] = values.reshape(len(pid), channels)
        grown, _ = dilate(canvas, covered, 8)
        return grown

    # The shared patch of brushed metal for small machinery, in the corner of the atlas.
    s = atlas.swatch
    rng = np.random.default_rng(seed + 40)
    brush = np.repeat(rng.random((s, 1), np.float32), s, 1) * 0.5 + rng.random((s, s), np.float32) * 0.5
    brush = (brush + np.roll(brush, 1, 0) + np.roll(brush, 2, 1) + np.roll(brush, 3, 1)) / 4

    base_map = image(base.astype(np.float32), 0.82)
    base_map[:s, :s] = (0.82 + (brush - 0.5) * 0.34)[..., None]
    orm = image(np.stack((occluded, rough, metalness), 1).astype(np.float32), 0.6)
    orm[:s, :s, 0] = 1
    orm[:s, :s, 1] = 0.6 + (brush - 0.5) * 0.35
    orm[:s, :s, 2] = 1
    mask = image(np.stack((stripes, ink, wear), 1).astype(np.float32), 0)
    mask[:s, :s] = 0
    high = image(height.astype(np.float32), 0)[..., 0]
    high[:s, :s] = (brush - 0.5) * 0.0006
    normal = normals_from(high, atlas.density)

    stem = name.lower()
    for suffix, values, quality in zip(("base", "normal", "orm", "mask"), (base_map, normal, orm, mask), design.get("quality", (90, 92, 88, 92))):
        save(out / f"{stem}_{suffix}.webp", values, quality)
    (out.parent / "ships").mkdir(exist_ok=True)
    # In glTF space: +Y up, -Z forward.
    turned = lambda v: [round(float(v[0]), 4), round(float(v[2]), 4), round(float(-v[1]) + 0.0, 4)]
    decals = [
        {"at": turned(d["at"]), "right": turned(d["right"]), "up": turned(d["up"]), "size": list(d["size"]), "swap": d["channel"] == "swap"}
        for d in design["decals"]
        if d.get("number")
    ]
    info = {"number": design["number"], "decals": decals, "texels": dict(sorted(numbers.items())), "texels_per_metre": round(float(atlas.density))}
    (out.parent / "ships" / f"{stem}.json").write_text(json.dumps(info, indent=1) + "\n")


# Markings ----------------------------------------------------------------------------------------


def decal(on, at, right, up, size, bitmap, channel="ink"):
    return {"on": on, "at": at, "right": right, "up": up, "size": size, "bitmap": bitmap, "channel": channel}


def numbered(*args):
    """A place for the pilot's number."""
    return {**decal(*args), "number": True}


def zone_of(design, name):
    """The number decals a part takes, as bits."""
    marks = [d for d in design["decals"] if d.get("number")]
    return sum(1 << i for i, d in enumerate(marks) if name.startswith(d["on"]))


TOP_RIGHT, TOP_UP = (1, 0, 0), (0, 1, 0)


def label(on, at, text, height, right=TOP_RIGHT, up=TOP_UP, channel="ink"):
    bitmap, aspect = lettering(text)
    return decal(on, at, right, up, (height * aspect, height), bitmap, channel)


def box_mark(on, at, size, right=TOP_RIGHT, up=TOP_UP, channel="ink", kind="bars"):
    """Small printed furniture: barcode bars, hazard chevrons, triangles."""
    w, h = 256, 64
    gy, gx = np.mgrid[0:h, 0:w]
    if kind == "bars":
        bits = np.random.default_rng(int(abs(at[0] * 997 + at[1] * 131)) + 3).random(64) > 0.45
        bitmap = bits[gx // 4].astype(np.float32)
    elif kind == "hazard":
        bitmap = (((gx + gy) // 22) % 2).astype(np.float32)
    else:
        bitmap = ((gy < h - 8) & (gy > 6) & (np.abs(gx - w / 2) < (h - 8 - gy) * 2) & ~((np.abs(gx - w / 2) < 6) & (gy > 18) & (gy < 42))).astype(np.float32)
    return decal(on, at, right, up, size, bitmap, channel)


# Sides: a reader at +X sees +Y to the right, a reader at -X sees -Y to the right.
def sides(build):
    return [build(1, (0, 1, 0), (-1, 0, 0)), build(-1, (0, -1, 0), (1, 0, 0))]


def mantis_marks():
    """Five numbers: the tail deck, both blade flanks and the outer face of both tail fins."""
    big = number("13")
    out = [numbered(("taildeck",), (-0.06, -2.08, 0.36), TOP_RIGHT, TOP_UP, (0.48, 0.66), big)]
    # The flanks climb with the foreleg, so the figures are set along its 21 degree rise.
    c, t = math.cos(0.364), math.sin(0.364)
    for s in (1, -1):
        out.append(numbered((f"claw{s}.flank",), (2.11 * s, 0.50, 0.242), (0, s * c, s * t), (0, -t, c), (0.40, 0.21), big))
    for s in (1, -1):
        out.append(numbered((f"keelfin{s}.panel",), (0.57 * s, -2.48, 0.58), (0, s, 0), (0.09 * s, 0, 1), (0.34, 0.20), big))
    out += [label(("crown",), (0, 1.56, 0.33), "MANTIS", 0.075)]
    out += [label(("crown",), (0, 1.47, 0.33), "VENUM  ANTIGRAV  MK.IV", 0.022)]
    out += sides(lambda s, r, u: label((f"claw{s}.flankfore",), (2.10 * s, 1.55, 0.29), "AXIOM", 0.05, r, (0, 0, 1)))
    out += sides(lambda s, r, u: label((f"pod{s}.skirtfore",), (1.42 * s, -0.86, -0.09), "HALCYON ION", 0.052, r, (0, 0, 1)))
    out += sides(lambda s, r, u: box_mark((f"pod{s}.skirt.",), (1.42 * s, -1.95, -0.10), (0.20, 0.05), r, (0, 0, 1), kind="bars"))
    for s in (1, -1):
        out += [
            label((f"wing{s}.skin",), (0.56 * s, -1.32, 0.33), "NO STEP", 0.028),
            box_mark((f"wing{s}.skin",), (0.56 * s, -1.20, 0.33), (0.07, 0.048), kind="triangle"),
            label((f"claw{s}.femur",), (1.84 * s, 0.47, 0.48), "KIRO DYNAMICS", 0.032),
            label((f"claw{s}.femur",), (1.84 * s, 0.41, 0.48), "FOLD AXIS  VNM-13", 0.019),
            label((f"claw{s}.blade",), (1.60 * s, 2.36, 0.34), "LIFT POINT", 0.024),
            box_mark((f"pod{s}.brow",), (1.08 * s, -0.66, 0.24), (0.20, 0.05), kind="hazard"),
            label((f"pod{s}.rear",), (1.08 * s, -1.74, 0.26), "DANGER  ION EFFLUX", 0.024, channel="swap"),
            label((f"coaming{s}",), (0.46 * s, -0.55, 0.40), "RESCUE", 0.028),
        ]
    return out


def kestrel_marks():
    big = number("07")
    out = []
    mark = numbered
    # The flank panels ahead of the shoulders.
    for side in (1, -1):
        out.append(mark(("panel07",), (0.83 * side, 1.12, 0.0), (0, side, 0), (-0.33 * side, 0, 1), (0.68, 0.52), big))
    # The tail deck, read from the chase camera.
    out.append(mark(("taildeck",), (0, -2.24, 0.30), TOP_RIGHT, TOP_UP, (0.86, 0.66), big))
    # Both faces of both fins.
    for s in (1, -1):
        for face in (1, -1):
            out.append(mark((f"fin{s}.panel",), (1.565 * s, -2.02, 0.75), (0, s * face, 0), (0.46 * s, 0, 1), (0.52, 0.34), big))
    out += [label(("spear",), (0, 2.16, 0.12), "VENUM", 0.055)]
    out += [label(("spear",), (0, 2.09, 0.12), "ANTIGRAV RACING  MK.VII", 0.018)]
    out += sides(lambda s, r, u: label(("pod-1.skirtrear", "pod1.skirtrear"), (1.81 * s, -2.2, 0.05), "HALCYON ION", 0.055, r, (0, 0, 1)))
    out += sides(lambda s, r, u: box_mark(("pod-1.skirtrear", "pod1.skirtrear"), (1.81 * s, -2.2, -0.03), (0.17, 0.04), r, (0, 0, 1), kind="bars"))
    for s in (1, -1):
        out += [
            label(("wing",), (0.50 * s, 0.80, 0.4), "NO STEP", 0.024),
            box_mark(("wing",), (0.50 * s, 0.90, 0.4), (0.06, 0.042), kind="triangle"),
            box_mark(("tailside",), (0.52 * s, -2.52, 0.2), (0.13, 0.035), kind="hazard"),
            label((f"pod{s}.mid",), (1.18 * s, -0.66, 0.5), "KIRO DYNAMICS", 0.03),
            label((f"pod{s}.mid",), (1.18 * s, -0.71, 0.5), "COOLANT  VNM", 0.018),
            label((f"pod{s}.rear",), (1.30 * s, -1.98, 0.5), "DANGER  ION EFFLUX", 0.022, channel="swap"),
        ]
    return out


DESIGNS = {
    # (part prefixes, shear of the diagonal, |x| or z it turns about, bands in y)
    "Kestrel": lambda: {
        "stripes": [
            # The cover's three bold diagonals across the nose, carried down the flank.
            (("spear", "wing", "scoop", "nosevent"), 0.85, 0.0, [(1.30, 1.55), (1.63, 1.75), (1.83, 2.08)], "x"),
            (("panel07",), -1.0, 0.0, [(1.53, 1.69), (1.75, 1.81), (1.87, 2.12)], "z"),
            (("pod-1.mid", "pod1.mid"), -0.9, 1.3, [(-0.78, -0.56), (-0.50, -0.45)]),
            (("pod-1.rear", "pod1.rear"), 0.9, 1.3, [(-1.60, -1.54), (-1.72, -1.66), (-1.84, -1.78)]),
            (("pod-1.slope", "pod1.slope"), 0.0, 0.0, [(-2.42, -2.36)]),
            (("pod-1.skirtfront", "pod1.skirtfront"), -1.2, 0.0, [(-0.42, -0.34), (-0.28, -0.20)], "z"),
        ],
        "decals": kestrel_marks(),
        "number": "07",
        "soot": [
            *[(1.30 * s, -1.66, 0.50, 0.24, 0.75) for s in (1, -1)],
            *[(1.80 * s, -1.72, 0.02, 0.22, 0.6) for s in (1, -1)],
            *[(0.82 * s, -1.34, 0.33, 0.14, 0.55) for s in (1, -1)],
            *[(1.22 * s, -2.45, -0.07, 0.36, 0.35) for s in (1, -1)],
            (0, -2.45, -0.11, 0.55, 0.35),
        ],
        "cockpit": (-0.50, 0.0),
        "matte": ("taildeck",),
    },
    "Mantis": lambda: {
        "stripes": [
            # One bold triple diagonal on each blade, and one across the wing covers at the tail.
            (("claw-1.blade", "claw1.blade", "claw-1.point", "claw1.point", "claw-1.hatch", "claw1.hatch"), 1.1, 1.65, [(1.74, 2.04), (2.13, 2.27), (2.36, 2.43)]),
            (("cover-1.blade", "cover1.blade"), 1.6, 0.47, [(-1.93, -1.70), (-1.62, -1.54), (-1.48, -1.44)]),
        ],
        "decals": mantis_marks(),
        "number": "13",
        "soot": [
            *[(1.08 * s, -1.55, 0.24, 0.20, 0.5) for s in (1, -1)],
            *[(1.08 * s, -2.55, -0.10, 0.34, 0.4) for s in (1, -1)],
            *[(0.55 * s, -1.60, 0.30, 0.14, 0.5) for s in (1, -1)],
            (0, -2.55, -0.02, 0.30, 0.25),
        ],
        "cockpit": (0.0, 0.0),
        "matte": ("taildeck",),
        # WebP quality of base, normal, orm and mask: keeps the chunk under the Kestrel's.
        "quality": (86, 91, 80, 89),
    },
    "Stratos": stratos_design,
}
