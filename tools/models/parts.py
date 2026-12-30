"""Pieces the racers are assembled from: exhausts, fins, canopies, vents and small machinery."""

import math

import numpy as np
from common import Shell, interp, material
from mathutils import Vector

ceramic = material("Ceramic", "e8e6e0", 0.15, 0.42)
carbon = material("Carbon", "1b212a", 0.55, 0.46)
alloy = material("Alloy", "8b949c", 0.9, 0.34)
steel = material("Steel", "404854", 0.8, 0.46)
glass = material("Visor", "0b141c", 0.6, 0.06)
ice = material("Ion", "62faff", 0.15, 0.2)
hot = material("Hot", "ff3210", 0.18, 0.25)
light = material("Light", "ccf4ff", 0.0, 0.18)
paint = material("Livery", "ff3816", 0.25, 0.34)

DECK_U = (-1, -0.72, -0.4, 0, 0.4, 0.72, 1)
POD_U = (-1, -0.55, 0.1, 0.66, 1)


def mirrored(values):
    """Heights for symmetric columns, given from the centre outward."""
    return [*reversed(values[1:]), *values]


def poly(shell_u_points, s=1):
    return [(u * s, y) for u, y in shell_u_points]


def engine(m, name, x, z, back, r):
    """A layered nozzle with petals and vanes. `back` is the y of its mouth."""
    n = m.seg(48, 10)
    at = (x, back, z)
    ahead = (0, 1, 0)
    m.lathe(name + ".cowl", carbon, at, ahead, [(0.66, r * 1.05), (0.4, r * 1.12), (0.13, r * 1.07), (0.07, r)], n)
    m.lathe(name + ".collar", steel, at, ahead, [(0.24, r * 1.16), (0.16, r * 1.17)], n, caps=True, bevel=0.008)
    m.lathe(name + ".ring", alloy, at, ahead, [(0.13, r * 1.04), (0.035, r * 1.08), (0.02, r * 0.97), (0.1, r * 0.9)], n, chart=False)
    m.lathe(name + ".throat", carbon, at, ahead, [(0.1, r * 0.9), (0.04, r * 0.83), (0.075, r * 0.72), (0.2, r * 0.66)], n, chart=False)
    m.lathe(name + ".glow", ice, at, ahead, [(0.07, r * 0.74), (0.052, r * 0.72), (0.05, r * 0.56), (0.072, r * 0.54)], n, chart=False)
    m.lathe(name + ".plug", steel, at, ahead, [(0.16, r * 0.5), (0.05, r * 0.45), (-0.008, r * 0.2), (-0.02, r * 0.02)], n, chart=False)
    m.lathe(name + ".heart", ice, at, ahead, [(0.047, r * 0.34), (0.03, r * 0.3)], n, caps=True, chart=False)
    if m.lod == 2:
        return
    count = m.seg(30, 12)
    for i in range(count):
        a = i * math.tau / count
        s, c = math.sin(a), math.cos(a)
        # Long thin petals that close toward the mouth.
        m.box(
            name + ".petal",
            alloy if i % 3 else steel,
            (x + s * r * 1.015, back + 0.085, z + c * r * 1.015),
            (r * 0.17, 0.2, 0.009),
            roll=a,
            bevel=0.0025,
            chart=False,
        )
        m.box(
            name + ".vane",
            steel,
            (x + s * r * 0.63, back + 0.065, z + c * r * 0.63),
            (0.008, 0.045, r * 0.2),
            roll=a + 0.35,
            chart=False,
        )
        if m.lod == 0 and i % 2 == 0:
            m.bolt(name + ".bolt", alloy, (x + s * r * 1.17, back + 0.2, z + c * r * 1.17), (s, 0, c))
    for d, k, thick in ((0.3, 1.13, 0.012), (0.5, 1.1, 0.009)):
        ring = [(x + math.sin(i * math.tau / n) * r * k, back + d, z + math.cos(i * math.tau / n) * r * k) for i in range(n + 1)]
        m.tube(name + ".line", alloy, ring, thick, m.seg(8), chart=False)


def flank(shell, s, floor, name="flank"):
    """A side shell standing just outside a pod's outer edge."""
    rows = []
    for i, y in enumerate(shell.y):
        top = shell.h[i][-1] - 0.02
        low = max(interp(y, *zip(*floor)) + 0.15, top - 0.36)
        x = shell.c[i] + shell.w[i]
        rows.append((y, (top + low) / 2, (top - low) / 2, [x - 0.015, x - 0.003, x - 0.021]))
    return Shell((-1, 0.2, 1), rows, side=s, flat=False)


def fins(m, name, profile, x, base, side, tilt, thick, mat, crisp=False):
    """An extruded (y, z) profile canted outward."""
    sections = [
        [Vector(((x + dx + tilt * (z - base)) * side, y, z)) for y, z in profile] for dx in (-thick / 2, thick / 2)
    ]
    m.rings(name, mat, sections, bevel=min(0.014 if not crisp else 0.008, thick * 0.3), angle=0.3, crisp=crisp)


def tail(m, s, x, base, tilt, root_back, root_front, tip_back, tip_front, height, thick=0.075):
    """A stubby swept fin: spar, orange skin plates with real gaps, white tip and root shoe."""
    profile = [(root_back, base), (tip_back, height), (tip_front, height + 0.02), (root_front, base)]
    name = f"fin{s}"

    def at(u, v):
        # u runs root to tip, v back to front.
        back = root_back + (tip_back - root_back) * u
        front = root_front + (tip_front - root_front) * u
        return back + (front - back) * v, base + (height - base) * u

    fins(m, name + ".spar", profile, x, base, s, tilt, thick * 0.55, carbon)
    for part, mat, u0, u1, v0, v1 in (
        ("low", paint, 0.04, 0.56, 0.03, 0.97),
        ("band", ceramic, 0.575, 0.74, 0.0, 1.0),
        ("tip", paint, 0.755, 1.0, 0.0, 1.0),
    ):
        outline = [at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1)]
        fins(m, f"{name}.{part}", outline, x, base, s, tilt, thick, mat)
    fins(m, name + ".shoe", [at(0.0, -0.04), at(0.17, -0.02), at(0.14, 0.7), at(0.0, 0.92)], x, base, s, tilt, thick * 1.7, steel)
    if m.lod < 2:
        lead = [at(0.08, 1.02), at(0.98, 1.02)]
        m.tube(name + ".lead", alloy, [((x + tilt * (z - base)) * s, y, z) for y, z in lead], 0.017, m.seg(8), chart=False)
        y, z = at(1.0, 0.45)
        m.box(name + ".lamp", hot, ((x + tilt * (z - base)) * s, y, z + 0.012), (0.03, 0.11, 0.018), chart=False)
        if m.lod == 0:
            for u in (0.14, 0.3, 0.46, 0.66, 0.86):
                for v in (0.1, 0.9):
                    y, z = at(u, v)
                    for face in (-1, 1):
                        m.bolt(name + ".bolt", alloy, ((x + face * thick / 2 + tilt * (z - base)) * s, y, z), (face * s, 0, -face * tilt))


def canopy(m, deck, back, front, width, height, name="canopy"):
    """A smoked teardrop sunk into the deck, with its frame, hoops and a little machinery inside."""
    rows, n = m.seg(64, 8), m.seg(56, 10)
    length = front - back

    def station(t):
        # Broad and tall aft of the middle, drawn out to a point ahead.
        w = width * max(0.0, math.sin(math.pi * min(1, t**0.82))) ** 0.62
        h = height * max(0.0, math.sin(math.pi * min(1, t**0.74))) ** 0.75
        y = back + length * t
        return y, max(w, 0.012), h, deck.height(deck.a(0, y), y) - 0.035

    def section(t, scale=1.0, lift=0.0):
        y, w, h, z = station(t)
        ring = []
        for i in range(n + 1):
            a = -0.12 * math.pi + i * 1.24 * math.pi / n
            c, s = math.cos(a), math.sin(a)
            ring.append(
                Vector((w * scale * math.copysign(abs(c) ** 0.86, c), y, z + h * scale * math.copysign(abs(s) ** 0.9, s) + lift))
            )
        return ring

    m.rings(name + ".glass", glass, [section(0.015 + 0.97 * i / rows) for i in range(rows + 1)], closed=False, caps=False)
    if m.lod == 2:
        return
    for s, k in ((1, 0), (-1, 1)):
        rail = []
        for i in range(m.seg(20, 8) + 1):
            y, w, h, z = station(0.015 + 0.97 * i / m.seg(20, 8))
            rail.append((s * w * 1.02, y, z + 0.035))
        m.tube(f"{name}.sill{k}", carbon, rail, 0.036, m.seg(10))
        m.tube(f"{name}.trim{k}", alloy, [(p[0] * 1.075, p[1], p[2] - 0.006) for p in rail], 0.012, m.seg(8), chart=False)
    for t in (0.2, 0.69):
        m.tube(f"{name}.hoop", carbon, section(t, 1.012), 0.02, m.seg(8), chart=False)
    y, w, h, z = station(0.0)
    m.box(name + ".heel", steel, (0, back - 0.02, z + 0.07), (width * 0.62, 0.2, 0.09), bevel=0.02)


def heatsink(m, name, x, y, z, count, pitch, size, yaw=0.0, mat=None):
    """A stack of fins on a bed."""
    if m.lod == 2:
        return
    count = count if m.lod == 0 else max(2, count // 2)
    pitch = pitch if m.lod == 0 else pitch * 2
    m.box(name + ".bed", carbon, (x, y + (count - 1) * pitch / 2, z - size[2] / 2), (size[0] * 1.08, count * pitch, 0.02), chart=False)
    for i in range(count):
        m.box(name, mat or alloy, (x, y + i * pitch, z), size, yaw=yaw, bevel=0.004 if m.lod == 0 else 0, chart=False)


def strut(m, name, a, b, r=0.022):
    """A hydraulic strut: sleeve, rod and clevis ends."""
    if m.lod == 2:
        return
    a, b = Vector(a), Vector(b)
    mid = a.lerp(b, 0.56)
    n = m.seg(12, 5)
    m.tube(name + ".sleeve", steel, [a, mid], r * 1.45, n, chart=False)
    m.tube(name + ".rod", alloy, [mid, b], r * 0.82, n, chart=False)
    m.tube(name + ".gland", alloy, [a.lerp(b, 0.53), a.lerp(b, 0.59)], r * 1.75, n, chart=False)
    if m.lod == 0:
        for p in (a, b):
            m.lathe(name + ".eye", steel, p - Vector((0.03, 0, 0)), (1, 0, 0), [(0, r * 1.7), (0.06, r * 1.7)], 10, caps=True, chart=False)


def cables(m, name, routes, r=0.014):
    if m.lod == 2:
        return
    for i, points in enumerate(routes if m.lod == 0 else routes[::2]):
        m.tube(f"{name}{i}", carbon if i % 3 else steel, points, r * (1 + 0.35 * (i % 2)), m.seg(8, 5), samples=10, chart=False)
        if m.lod == 0:
            for p, q in zip(points[1:-1], points[2:]):
                a = Vector(p)
                d = (Vector(q) - a).normalized()
                m.tube(f"{name}{i}.clip", alloy, [a, a + d * 0.035], r * 1.75, 8, chart=False)


def blade(m, name, shell, u, start, end, s, drop=0.03, thick=0.024, mat=None, proud=0.014):
    """A thin LED blade set into a graphite channel along a shell edge."""
    count = m.seg(16, 3)
    ys = [start + (end - start) * i / count for i in range(count + 1)]
    for label, mat_, out, tall, zoff in (("channel", carbon, -0.012, thick * 2.6, 0), ("led", mat or ice, proud, thick, 0)):
        sections = []
        for i, y in enumerate(ys):
            t = i / count
            fade = min(1.0, 0.25 + min(t, 1 - t) * 8)
            a = shell.a(u, y)
            x = (a + out) * s
            z = shell.height(a, y) - drop + zoff
            h = tall * fade / 2
            sections.append([Vector((x - 0.03 * s, y, z - h)), Vector((x, y, z - h)), Vector((x, y, z + h)), Vector((x - 0.03 * s, y, z + h))])
        m.rings(f"{name}.{label}", mat_, sections, chart=label == "channel")


def vents(m, name, shell, a, y, count, pitch, size, yaw=0.0):
    """Louvres standing in a frame on top of a plate."""
    if m.lod == 2:
        return
    for i in range(count):
        p = shell.point(a, y + i * pitch, 0.006)
        n = shell.normal(a, y + i * pitch)
        m.box(name, carbon, p, (size[0], size[1], 0.02), yaw=yaw, pitch=0.3, roll=math.atan2(n.x, n.z), bevel=0.004, chart=False)
    if m.lod == 0:
        for dx in (-size[0] / 2 - 0.012, size[0] / 2 + 0.012):
            pts = [shell.point(a + dx * shell.side, y - 0.02, 0.012), shell.point(a + dx * shell.side, y + (count - 1) * pitch + 0.02, 0.012)]
            m.tube(name + ".rim", alloy, pts, 0.009, 6, chart=False)


def machinery(m, name, x, y0, y1, z, seed, width=0.09):
    """A run of junction boxes, reservoirs, hard lines and screw heads in an open bay."""
    if m.lod == 2:
        return
    rng = np.random.default_rng(seed)
    y = y0
    while y < y1:
        length = rng.uniform(0.07, 0.19)
        h = rng.uniform(0.035, 0.075)
        at = (x + rng.uniform(-0.02, 0.02), y + length / 2, z(y + length / 2) + h / 2)
        mat = (steel, carbon, alloy)[rng.integers(3)]
        if rng.random() < 0.3:
            r = min(width, h * 1.4) / 2
            m.lathe(name + ".tank", mat, (at[0], y, at[2]), (0, 1, 0), [(0, r * 0.7), (0.012, r), (length - 0.012, r), (length, r * 0.7)], m.seg(20, 7), caps=True, chart=False)
            for band in (0.3, 0.7):
                m.lathe(name + ".band", alloy, (at[0], y + length * band, at[2]), (0, 1, 0), [(0, r * 1.12), (0.014, r * 1.12)], m.seg(20, 7), caps=True, chart=False)
        else:
            w = width * rng.uniform(0.6, 1.1)
            m.box(name + ".case", mat, at, (w, length * 0.9, h), bevel=0.008 if m.lod == 0 else 0, chart=False)
            m.box(name + ".lid", carbon, (at[0], at[1], at[2] + h / 2), (w * 0.65, length * 0.55, 0.014), bevel=0.003 if m.lod == 0 else 0, chart=False)
            for dx in (-0.36, 0.36):
                for dy in (-0.32, 0.32):
                    m.bolt(name + ".screw", alloy, (at[0] + dx * w, at[1] + dy * length, at[2] + h / 2), (0, 0, 1), r=0.008, h=0.005)
        y += length + 0.02
    if m.lod == 0:
        for k, dx in enumerate((-width * 0.7, width * 0.7, width * 0.95)):
            pts = [(x + dx + 0.015 * math.sin(i * 2.1 + k), yy, z(yy) + 0.02 + 0.012 * k) for i, yy in enumerate(np.linspace(y0, y1, 9))]
            m.tube(f"{name}.hard{k}", alloy if k else steel, pts, 0.007 + 0.002 * k, 8, samples=5, chart=False)


def emitters(m, points, r):
    """Anti-gravity pads under the hull."""
    for x, y, z in points:
        n = m.seg(28, 8)
        m.lathe("pad", steel, (x, y, z), (0, 0, -1), [(-0.05, r * 1.15), (0.02, r * 1.12), (0.03, r * 0.95)], n, caps=True, bevel=0.008, chart=False)
        m.lathe("pad.glow", ice, (x, y, z), (0, 0, -1), [(0.031, r * 0.82), (0.036, r * 0.8), (0.037, r * 0.62), (0.032, r * 0.6)], n, chart=False)
        m.lathe("pad.hub", carbon, (x, y, z), (0, 0, -1), [(0.02, r * 0.55), (0.055, r * 0.4)], n, caps=True, chart=False)


def intake(m, name, x, y, z, w, h, s):
    """A deep square intake with slats, a grille and the C-shaped running light."""

    def frame(sx, sz, dy):
        cut = 0.3
        pts = [(-1, -1 + cut), (-1 + cut, -1), (1 - cut, -1), (1, -1 + cut), (1, 1 - cut), (1 - cut, 1), (-1 + cut, 1), (-1, 1 - cut)]
        return [Vector((x * s + px * sx, y + dy - pz * 0.02, z + pz * sz)) for px, pz in pts]

    m.rings(
        name + ".lip",
        ceramic,
        [frame(w * 1.04, h * 1.06, -0.1), frame(w * 1.1, h * 1.12, 0.1), frame(w * 0.94, h * 0.92, 0.19), frame(w * 0.84, h * 0.8, 0.14)],
        caps=False,
        bevel=0.008,
        angle=0.4,
    )
    m.rings(name + ".duct", carbon, [frame(w * 0.84, h * 0.8, 0.14), frame(w * 0.66, h * 0.62, -0.12)], caps=False, chart=False)
    m.rings(name + ".back", carbon, [frame(w * 0.66, h * 0.62, -0.12), frame(w * 0.05, h * 0.05, -0.13)], caps=False, chart=False)
    if m.lod == 2:
        m.box(name + ".light", ice, (x * s + w * 0.6 * s, y + 0.19, z), (0.03, 0.02, h * 1.1), chart=False)
        return
    for i in range(m.seg(6, 3)):
        t = -0.55 + i * 1.1 / (m.seg(6, 3) - 1)
        m.box(name + ".slat", steel, (x * s - 0.04 * s, y + 0.03, z + t * h), (w * 1.35, 0.11, 0.014), pitch=-0.35, bevel=0.003, chart=False)
    # The light is a C opening toward the centre line.
    bar = [(0.02, 0.6), (0.55, 0.6), (0.7, 0.42), (0.7, -0.42), (0.55, -0.6), (0.02, -0.6)]
    pts = [(x * s + px * w * s, y + 0.165, z + pz * h) for px, pz in bar]
    m.tube(name + ".c", ice, pts, 0.019, m.seg(10, 5), chart=False)
    m.tube(name + ".c.back", carbon, [(px, py - 0.03, pz) for px, py, pz in pts], 0.033, m.seg(8, 4), chart=False)
    if m.lod == 0:
        for k in range(7):
            m.box(name + ".tick", light, (x * s + w * 0.52 * s, y + 0.17, z - h * 0.36 + k * h * 0.12), (0.052, 0.012, 0.011), chart=False)


def slab(m, name, mat, corners, thick, bevel=0.012):
    """A flat or gently folded armour plate: its top corners, extruded down."""
    top = [Vector(p) for p in corners]
    normal = (top[1] - top[0]).cross(top[2] - top[0]).normalized()
    if normal.z < 0:
        normal = -normal
    low = [p - normal * thick for p in top]
    return m.rings(name, mat, [low, top], bevel=bevel, angle=0.45, crisp=True)


def canopy_loft(m, name, visor, frame, trim, deck, back, front, width, height):
    """A long low teardrop sunk into the deck, drawn to a point ahead, with a sill round it."""
    rows, n = m.seg(72, 10), m.seg(52, 10)
    length = front - back

    def station(t):
        w = width * max(0.0, math.sin(math.pi * min(1, t**0.80))) ** 0.72
        h = height * max(0.0, math.sin(math.pi * min(1, t**0.78))) ** 0.82
        y = back + length * t
        return y, max(w, 0.01), h, deck.height(0, y) - 0.03

    def section(t):
        y, w, h, z = station(t)
        ring = []
        for i in range(n + 1):
            a = -0.10 * math.pi + i * 1.20 * math.pi / n
            c, s = math.cos(a), math.sin(a)
            ring.append(Vector((w * math.copysign(abs(c) ** 0.82, c), y, z + h * math.copysign(abs(s) ** 0.95, s))))
        return ring

    m.rings(name + ".glass", visor, [section(0.004 + 0.992 * i / rows) for i in range(rows + 1)], closed=False, caps=False)
    if m.lod == 2:
        return
    count = m.seg(30, 10)
    for k, side in enumerate((1, -1)):
        rail = []
        for i in range(count + 1):
            y, w, h, z = station(0.004 + 0.992 * i / count)
            rail.append((side * w * 1.015, y, z + 0.028))
        m.tube(f"{name}.sill{k}", frame, rail, 0.026, m.seg(8))
        m.tube(f"{name}.trim{k}", trim, [(p[0] * 1.08, p[1], p[2] - 0.012) for p in rail], 0.008, m.seg(6), chart=False)
    # One frame across the rear third; the front is left clean.
    y, w, h, z = station(0.24)
    m.tube(f"{name}.bow", frame, [p + Vector((0, 0, 0.004)) for p in section(0.24)], 0.013, m.seg(8), chart=False)


def rounded(cx, z, w, h, k):
    """4k points round a horizontal stadium, from the top right, anticlockwise seen from aft."""
    r = h / 2
    flat = w / 2 - r
    pts = [(cx + flat - 2 * flat * i / k, z + r) for i in range(k)]
    pts += [(cx - flat - r * math.sin(math.pi * i / k), z + r * math.cos(math.pi * i / k)) for i in range(k)]
    pts += [(cx - flat + 2 * flat * i / k, z - r) for i in range(k)]
    pts += [(cx + flat + r * math.sin(math.pi * i / k), z - r * math.cos(math.pi * i / k)) for i in range(k)]
    return pts


def stadium_exhaust(m, name, mouth, w, h, hull_ring, frame):
    """A recessed slot: a sculpted tail block from `hull_ring` back to the mouth plane, its lip,
    a deep throat with vanes and the glow at the bottom. `frame` is (width, height, centre z)."""
    x, y, z = mouth
    k = m.seg(12, 4)
    fw, fh, fz = frame
    # The block's aft outline is a chamfered oblong round the slot.
    ring = [Vector(p) for p in hull_ring]
    aft = []
    for p in ring:
        px = min(max(p.x, x - fw / 2 + 0.02), x + fw / 2 - 0.02)
        pz = min(max(p.z, fz - fh / 2), fz + fh / 2 - 0.04)
        aft.append(Vector((px, y + 0.035, pz)))
    m.rings(name + ".tail", carbon, [ring, aft], caps=False, bevel=0.012, angle=0.35, crisp=True)
    outer = []
    r = 0.09
    corners = [(fw / 2, fh / 2), (-fw / 2, fh / 2), (-fw / 2, -fh / 2), (fw / 2, -fh / 2)]
    inner = rounded(x, z, w + 0.07, h + 0.07, k)
    for i, (a, b) in enumerate(inner):
        side = i // k
        t = (i % k) / k
        p, q = corners[side], corners[(side + 1) % 4]
        if side % 2 == 0:
            ox, oz = x + p[0] + (q[0] - p[0]) * t, fz + p[1]
        else:
            ox, oz = x + p[0] - math.copysign(r, p[0]) * math.sin(math.pi * t) * -0.35, fz + p[1] + (q[1] - p[1]) * t
        outer.append(Vector((ox, y + 0.035, oz)))
    lip = [Vector((a, y, b)) for a, b in inner]
    mouth_ring = [Vector((a, y + 0.012, b)) for a, b in rounded(x, z, w, h, k)]
    throat = [Vector((a, y + 0.20, b)) for a, b in rounded(x, z, w * 0.88, h * 0.62, k)]
    n = len(lip)
    m.rings(name + ".face", paint if name == "stern" else carbon, [outer, lip], caps=False, chart=True, crisp=True)
    m.rings(name + ".lip", alloy, [lip, mouth_ring], caps=False, chart=False, crisp=True)
    m.rings(name + ".throat", carbon, [mouth_ring, throat], caps=False, chart=False)
    m.add(name + ".glow", ice, throat, [tuple(range(n))], chart=False)
    if m.lod < 2:
        count = max(2, round(w / 0.16) - 1)
        for i in range(count):
            vx = x - w / 2 + w * (i + 1) / (count + 1)
            m.box(name + ".vane", steel, (vx, y + 0.085, z), (0.014, 0.11, h * 0.94), bevel=0.003, chart=False)
        m.box(name + ".bar", steel, (x, y + 0.13, z), (w * 0.94, 0.04, 0.012), chart=False)
