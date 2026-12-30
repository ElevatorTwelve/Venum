"""The Stratos: the heavy interceptor. A blunt chisel prow with broad chine strakes, two square
intake sponsons that are widest at the tail, a centre engine riding the spine under a ram scoop,
and a full-width wing carried between two upright slab fins.

Blender space: +X right, +Y forward, +Z up, metres. 3.74 wide and 6.40 long, the collision box.
The exhaust mouths are the ones listed in src/view/vehicles.ts.
"""

import math

import numpy as np
from common import Model, Part, Shell, interp, material, plate
from mathutils import Vector
from parts import blade, cables, emitters, fins, heatsink, machinery, mirrored, slab, strut, vents

ceramic = material("Ceramic", "e8e6e0", 0.15, 0.42)
paint = material("Livery", "ff3816", 0.25, 0.34)
carbon = material("Carbon", "1b212a", 0.55, 0.46)
alloy = material("Alloy", "8b949c", 0.9, 0.34)
steel = material("Steel", "404854", 0.8, 0.46)
glass = material("Visor", "0b141c", 0.6, 0.06)
ice = material("Ion", "62faff", 0.15, 0.2)
hot = material("Hot", "ff3210", 0.18, 0.25)
light = material("Light", "ccf4ff", 0.0, 0.18)

EDGE = 0.012
LENGTH = (-2.96, 3.44)

DECK_U = (-1, -0.62, -0.25, 0, 0.25, 0.62, 1)
# The forebody: (y, half width, heights at u = 0, .25, .62, 1)
FORE = [
    (-2.45, 0.78, [0.44, 0.44, 0.41, 0.29]),
    (-1.20, 0.82, [0.47, 0.465, 0.42, 0.29]),
    (0.00, 0.80, [0.45, 0.44, 0.385, 0.255]),
    (0.90, 0.70, [0.385, 0.375, 0.30, 0.18]),
    (1.90, 0.57, [0.265, 0.25, 0.19, 0.085]),
    (2.80, 0.47, [0.145, 0.135, 0.095, 0.015]),
    (3.30, 0.40, [0.06, 0.055, 0.038, -0.012]),
]
# The strake beside it: (y, inner x, outer x). It draws in ahead of the intake, to meet the
# mouth's inner cheek and leave the mouth open.
STRAKE = [(0.50, 0.60, 0.84), (1.05, 0.60, 0.865), (1.45, 0.56, 0.99), (1.95, 0.48, 0.92), (2.70, 0.40, 0.67), (3.24, 0.33, 0.47)]
POD_U = (-1, -0.45, 0.4, 1)
# The engine sponsons: (y, inner x, outer x, heights at the columns)
POD = [
    (-2.50, 0.84, 1.800, [0.31, 0.345, 0.32, 0.20]),
    (-1.90, 0.82, 1.845, [0.40, 0.445, 0.41, 0.25]),
    (-1.35, 0.82, 1.8695, [0.45, 0.505, 0.46, 0.28]),
    (-0.90, 0.82, 1.8695, [0.455, 0.51, 0.465, 0.285]),
    (-0.20, 0.82, 1.790, [0.41, 0.465, 0.42, 0.26]),
    (0.45, 0.84, 1.620, [0.35, 0.405, 0.37, 0.215]),
]
NAC_U = (-1, -0.6, -0.22, 0.22, 0.6, 1)
# The centre nacelle: (y, half width, heights at u = 0(crest) .22, .6, 1). Its rear deck is a
# wide flat ramp tipped toward the chase camera, for the number.
NAC = [
    (-2.45, 0.53, [0.53, 0.53, 0.505, 0.27]),
    (-1.42, 0.585, [0.91, 0.91, 0.87, 0.39]),
    (-0.75, 0.535, [0.835, 0.83, 0.70, 0.41]),
    (-0.22, 0.45, [0.80, 0.775, 0.67, 0.44]),
]
# Exhaust mouths: (x, y, z, radius).
EXHAUSTS = [(-1.198, -2.637, -0.068, 0.32), (1.198, -2.637, -0.068, 0.32), (0.0, -2.784, 0.038, 0.40)]
# Fins: (y back, y front) at the root and the tip.
FIN = {"base": 0.24, "height": 1.20, "x": 1.660, "tilt": 0.085, "root": (-2.55, -1.20), "tip": (-2.955, -2.30)}
WING_X = 1.72


def orient(part, toward):
    """Turn every triangle of an open surface to face along `toward(centre)`. The game draws front
    sides only, and Model.add has to guess the side of a surface that is not closed."""
    a, b, c = (part.v[part.t[:, i]] for i in range(3))
    want = np.array([toward(Vector(p)) for p in (a + b + c) / 3])
    flip = (np.cross(b - a, c - a) * want).sum(1) < 0
    part.t[flip] = part.t[flip][:, [0, 2, 1]]
    return part


def revolve(m, name, mat, at, profile, n):
    """An open surface of revolution about +Y, `profile` as (distance ahead of `at`, radius). Run
    from the outer side, over the mouth, to the inside: the faces then look the right way."""
    x, y, z = at
    verts = [(x + math.sin(i * math.tau / n) * r, y + d, z + math.cos(i * math.tau / n) * r) for d, r in profile for i in range(n)]
    tris = []
    for row in range(0, len(verts) - n, n):
        for i in range(n):
            a, b = row + i, row + (i + 1) % n
            tris += [(a, a + n, b + n), (a, b + n, b)]
    m.parts.append(Part(name, mat, verts, tris, [False] * len(tris), False))


def torus(m, name, mat, loops, **options):
    """A closed frame through loops of equal length, the last joined back to the first."""
    n, k = len(loops[0]), len(loops)
    faces = [(j * n + i, j * n + (i + 1) % n, ((j + 1) % k) * n + (i + 1) % n, ((j + 1) % k) * n + i) for j in range(k) for i in range(n)]
    return m.add(name, mat, [p for loop in loops for p in loop], faces, **options)


def fore_shell():
    return Shell(DECK_U, [(y, 0, w, mirrored(h)) for y, w, h in FORE])


def pod_shell(s):
    return Shell(POD_U, [(y, (i + o) / 2, (o - i) / 2, h) for y, i, o, h in POD], side=s)


def wall_shell(s):
    """The outer wall of a sponson."""
    rows = []
    for y, _, out, h in POD:
        top, low = h[-1] + 0.004, -0.315
        rows.append((y, (top + low) / 2, (top - low) / 2, [out - 0.03, out]))
    return Shell((-1, 1), rows, side=s, flat=False)


def nac_shell():
    return Shell(NAC_U, [(y, 0, w, [h[3], h[2], h[1], h[1], h[2], h[3]]) for y, w, h in NAC])


def pod_at(y):
    ys = [r[0] for r in POD]
    return interp(y, ys, [r[1] for r in POD]), interp(y, ys, [r[2] for r in POD])


def chine(y):
    """Half width and height of the forebody's outer edge."""
    ys = [r[0] for r in FORE]
    return interp(y, ys, [r[1] for r in FORE]), interp(y, ys, [r[2][3] for r in FORE])


def floor_at(y):
    return interp(y, (-2.45, -1.5, 0.0, 1.4, 2.6, 3.3), (-0.31, -0.42, -0.43, -0.31, -0.17, -0.09))


def strake_shell(s):
    rows = []
    for y, i, o in STRAKE:
        z = chine(y)[1]
        rows.append((y, (i + o) / 2, (o - i) / 2, [z - 0.012, z - 0.05]))
    return Shell((-1, 1), rows, side=s)


def v3(s, x, y, z):
    return Vector((x * s, y, z))


# Plates too small to be told apart from the far level's distance.
TRIM = ("blade", "coam", "frame", "cheek", "patch", "skirtbrow", "sill")


def put(m, name, mat, shell, outline, lift=0.006, thick=0.045, gap=0.016, **options):
    if m.lod == 2 and name.split(".")[-1].rstrip("-10123456789").startswith(TRIM):
        return
    # A thin plate takes a narrower chamfer, or its two chamfers meet in slivers.
    return plate(m, name, mat, shell, outline, lift=lift, thick=thick, gap=gap, bevel=min(EDGE, thick * 0.28), bolts=False, crisp=True, **options)


def fasteners(m, name, shell, points, lift=0.006):
    if m.lod:
        return
    for u, y in points:
        a = shell.a(u, y)
        m.bolt(name + ".bolt", steel, shell.point(a, y, lift), shell.normal(a, y), r=0.011, h=0.003)


def led_run(m, name, mat, path, pieces, r=0.011):
    """A segmented light in a graphite channel along a polyline."""
    path = [Vector(p) for p in path]
    for k, (a, b) in enumerate(zip(path, path[1:])):
        for i in range(pieces):
            p, q = a.lerp(b, (i + 0.08) / pieces), a.lerp(b, (i + 0.9) / pieces)
            m.tube(name, mat, [p, q], r, m.seg(10, 4), chart=False)
    if m.lod < 2:
        m.tube(name + ".bed", carbon, [p + Vector((0, 0, -r * 1.3)) for p in path], r * 1.5, m.seg(8, 4), chart=False)


# Forebody --------------------------------------------------------------------------------------


def body(m, deck):
    """The graphite body under the plates, with the engine-bay trench on either side."""
    ys = sorted({*deck.y, -1.72, -1.70, 0.34, 0.36, 2.42})
    sections = []
    for y in ys:
        w, edge = chine(y)
        trench = -1.71 < y < 0.35
        ring = []
        for u in DECK_U:
            a = u * w
            depth = 0.045 + (0.13 if trench and abs(u) == 1 else 0.07 if trench and abs(u) == 0.62 else 0)
            ring.append(Vector((a, y, deck.height(a, y) - depth)))
        floor = floor_at(y)
        low = min(edge - 0.08, floor + 0.17)
        ring += [Vector((w * 0.94, y, low)), Vector((w * 0.62, y, floor)), Vector((-w * 0.62, y, floor)), Vector((-w * 0.94, y, low))]
        sections.append(ring)
    m.rings("fore.core", carbon, sections, caps=True, bevel=EDGE, angle=0.35, crisp=True)


def prow(m, deck):
    """The blunt chisel: a splitter blade, a slot of lamps and a sensor bar."""
    front = LENGTH[1]
    w = FORE[-1][1]
    face = [(w * 0.96, -0.03), (w * 0.5, 0.045), (-w * 0.5, 0.045), (-w * 0.96, -0.03), (-w * 0.7, -0.092), (w * 0.7, -0.092)]
    tip = [(w * 0.82, -0.045), (w * 0.42, 0.004), (-w * 0.42, 0.004), (-w * 0.82, -0.045), (-w * 0.62, -0.088), (w * 0.62, -0.088)]
    m.rings("prow", paint, [[Vector((x, 3.285, z)) for x, z in face], [Vector((x, front - 0.035, z)) for x, z in tip]], bevel=EDGE, angle=0.35, crisp=True)
    slab(m, "splitter", carbon, [(0.36, 3.20, -0.085), (0.31, front, -0.09), (-0.31, front, -0.09), (-0.36, 3.20, -0.085)], 0.028, 0.006)
    for s in (-1, 1):
        m.box("lamp.case", carbon, (0.19 * s, front - 0.038, -0.036), (0.17, 0.02, 0.052), bevel=0.006, chart=False)
        for i in range(0 if m.lod == 2 else 3):
            m.box("lamp", light, ((0.135 + i * 0.052) * s, front - 0.028, -0.036), (0.036, 0.01, 0.026), chart=False)
        if m.lod < 2:
            m.box("tusk", steel, (0.335 * s, front - 0.08, -0.04), (0.035, 0.12, 0.075), yaw=0.22 * s, bevel=0.008, chart=False)

    flip = lambda s, pts: [(u * s, y) for u, y in pts]
    put(m, "nose.tip", paint, deck, [(-0.97, 3.25), (0.97, 3.25), (0.97, 2.86), (0.30, 2.66), (-0.30, 2.66), (-0.97, 2.86)], lift=0.008, thick=0.05)
    put(m, "nose.spear", ceramic, deck, [(-0.27, 2.62), (0.27, 2.62), (0.56, 2.72), (0.60, 1.82), (0.34, 1.54), (-0.34, 1.54), (-0.60, 1.82), (-0.56, 2.72)], thick=0.04)
    for s in (-1, 1):
        put(m, f"nose.edge{s}", paint, deck, flip(s, [(0.63, 2.77), (1.0, 2.83), (1.0, 2.02), (0.66, 1.86)]), lift=0.016)
        put(m, f"nose.flank{s}", ceramic, deck, flip(s, [(0.66, 1.80), (1.0, 1.95), (1.0, 0.95), (0.62, 0.78), (0.40, 1.46)]), lift=0.012)
        put(m, f"nose.coam{s}", carbon, deck, flip(s, [(0.40, 1.42), (0.58, 0.82), (0.62, -0.20), (0.48, -0.20), (0.44, 0.75), (0.24, 1.46)]), lift=0.03, thick=0.05, gap=0)
        put(m, f"nose.cheek{s}", ceramic, deck, flip(s, [(0.66, 0.72), (1.0, 0.90), (1.0, 0.42), (0.66, 0.30)]), lift=0.01, thick=0.035)
        put(m, f"mid{s}", ceramic, deck, flip(s, [(0.64, 0.24), (0.99, 0.34), (0.99, -1.66), (0.70, -1.56)]), lift=-0.004, thick=0.03)
        put(m, f"nose.blade{s}", ceramic, deck, flip(s, [(0.28, 2.54), (0.50, 2.64), (0.52, 2.10), (0.34, 1.76)]), lift=0.028, thick=0.026)
        if m.lod == 0:
            vents(m, f"nose.vent{s}", deck, deck.a(0.78 * s, 1.34), 1.14, 4, 0.085, (0.13, 0.034), yaw=0.42 * s)
        fasteners(m, f"nose.spear{s}", deck, [(0.48 * s, 2.60), (0.50 * s, 1.88), (0.28 * s, 1.62)])
    if m.lod < 2:
        at, up = deck.point(0, 2.30, 0.006), deck.normal(0, 2.30)
        m.box("sensor.case", carbon, (0, 2.28, deck.height(0, 2.28) + 0.008), (0.17, 0.30, 0.02), pitch=-0.13, bevel=0.006, chart=False)
        m.lathe("sensor.ring", alloy, at, up, [(0.0, 0.062), (0.028, 0.056), (0.032, 0.04)], m.seg(24, 8), chart=False)
        m.lathe("sensor.glass", glass, at, up, [(0.02, 0.042), (0.036, 0.026), (0.042, 0.003)], m.seg(24, 8), caps=True)
        for k in range(3):
            y = 2.46 + k * 0.045
            m.box("sensor.slit", light, (0, y, deck.height(0, y) + 0.016), (0.09 - k * 0.022, 0.014, 0.006), pitch=-0.14, chart=False)


def strakes(m, deck, s):
    """A broad flat chine from the prow to the intake, lit along its edge, with pipework under it."""
    shell = strake_shell(s)
    sections = []
    for y, i, o in STRAKE:
        z = chine(y)[1]
        sections.append([v3(s, i - 0.04, y, z - 0.022), v3(s, o - 0.01, y, z - 0.062), v3(s, o - 0.045, y, z - 0.105), v3(s, i - 0.04, y, z - 0.10)])
    m.rings(f"strake{s}.core", carbon, sections, bevel=EDGE, angle=0.35, crisp=True)
    put(m, f"strake{s}.tip", paint, shell, [(-0.97, 3.20), (0.97, 3.14), (0.97, 2.64), (-0.97, 2.78)], lift=0.004, thick=0.03)
    put(m, f"strake{s}.fore", ceramic, shell, [(-0.97, 2.73), (0.97, 2.59), (0.97, 1.72), (-0.97, 2.02)], lift=0.008, thick=0.03)
    put(m, f"strake{s}.mid", carbon, shell, [(-0.97, 2.08), (0.97, 1.74), (0.97, 1.32), (-0.97, 1.58)], lift=0.004, thick=0.03)
    put(m, f"strake{s}.aft", paint, shell, [(-0.97, 1.46), (0.97, 1.24), (0.97, 0.52), (-0.97, 0.52)], lift=0.008, thick=0.03)
    if m.lod == 0:
        vents(m, f"strake{s}.vent", shell, shell.a(0.1, 0.72), 0.68, 4, 0.085, (0.17, 0.034), yaw=-0.2 * s)
    fasteners(m, f"strake{s}", shell, [(-0.7, 2.6), (0.7, 2.45), (-0.75, 1.9), (0.7, 1.6), (-0.7, 1.2), (0.6, 0.62)], lift=0.012)
    edge = [v3(s, o - 0.012, y, chine(y)[1] - 0.078) for y, _, o in STRAKE[::-1]]
    led_run(m, f"strake{s}.led", ice, edge, 1 if m.lod == 2 else 3, 0.0125)
    if m.lod == 2:
        return

    def outer(y):
        return interp(y, [r[0] for r in STRAKE], [r[2] for r in STRAKE])

    rows = []
    for y in (0.55, 1.05, 1.45, 1.95, 2.45):
        w, edge = chine(y)
        x = w + (outer(y) - w) * 0.6 + 0.02
        top, low = edge - 0.092, max(edge - 0.30, floor_at(y) + 0.11)
        rows.append((y, (top + low) / 2, (top - low) / 2, [x - 0.035, x]))
    cheek = Shell((-1, 1), rows, side=s, flat=False)
    put(m, f"cheekplate{s}", paint, cheek, [(-0.98, 0.56), (0.98, 0.56), (0.98, 2.42), (-0.98, 2.06)], lift=0.0, thick=0.04)
    fasteners(m, f"cheekplate{s}", cheek, [(-0.7, 0.66), (0.7, 0.66), (-0.7, 1.9), (0.7, 2.25)], lift=0.002)

    rail = []
    for y in (0.55, 1.2, 2.0, 2.75, 3.15):
        w, edge = chine(y)
        floor, o = floor_at(y), interp(y, [r[0] for r in STRAKE], [r[2] for r in STRAKE])
        x, high = w + (o - w) * 0.25, floor + min(0.085, (edge - floor) * 0.4)
        rail.append([v3(s, x - 0.02, y, high), v3(s, x + 0.05, y, high - 0.045), v3(s, w * 0.78, y, floor - 0.025), v3(s, w * 0.6, y, floor + 0.015)])
    m.rings(f"chin{s}", carbon, rail, bevel=EDGE, angle=0.35, crisp=True)
    edge_line = [p[1] + Vector((0.004 * s, 0, -0.004)) for p in rail]
    m.tube(f"chin{s}.trim", alloy, edge_line, 0.014, m.seg(8, 4), chart=False)

    def under(y, share, z):
        w = chine(y)[0]
        return v3(s, w * 0.86 + (outer(y) - w * 0.86) * share, y, max(chine(y)[1] - 0.11 + z, floor_at(y) + 0.06))

    for k, (share, z, r) in enumerate(((0.25, -0.19, 0.042), (0.55, -0.16, 0.028), (0.80, -0.20, 0.018), (0.40, -0.24, 0.022))):
        pipe = [under(y, share, z) for y in (0.55, 1.1, 1.65, 2.2)]
        m.tube(f"gut{s}.{k}", (steel, alloy, carbon, alloy)[k], pipe, r, m.seg(14, 6), samples=4, chart=False)
        if m.lod == 0:
            for y in (0.8, 1.35, 1.9):
                p = under(y, share, z)
                m.tube(f"gut{s}.{k}.clamp", steel, [p, p + Vector((0, 0.035, 0))], r * 1.4, 12, chart=False)
    for i in range(m.seg(6, 3)):
        y = 0.7 + i * 1.5 / m.seg(6, 3)
        strut(m, f"gutstrut{s}", under(y, 0.05, -0.22), under(y + 0.09, 0.7, -0.06), 0.015)


# Canopy ----------------------------------------------------------------------------------------

# A faceted glazing: (y, half width, height)
GLASS = [(-0.20, 0.23, 0.30), (0.12, 0.33, 0.375), (0.55, 0.355, 0.345), (0.98, 0.275, 0.205), (1.40, 0.035, 0.018)]
FACETS = [(1.08, -0.14), (0.86, 0.79), (0.53, 0.99), (0.0, 1.08), (-0.53, 0.99), (-0.86, 0.79), (-1.08, -0.14)]
# The side quarters stand open between these stations, so that the pilot shows.


def canopy(m, deck):
    def base_z(y):
        return deck.height(0, y) - 0.03

    def section(y, w, h):
        return [Vector((w * a, y, base_z(y) + h * b)) for a, b in FACETS]

    def at_y(y):
        ys = [g[0] for g in GLASS]
        return section(y, interp(y, ys, [g[1] for g in GLASS]), interp(y, ys, [g[2] for g in GLASS]))

    def outward(c):
        return (c.x, 0.0, c.z - base_z(c.y) + 0.02)

    def pane(name, ys, first, last):
        count = m.seg(8, 2)
        rows = []
        for y in ys:
            base = at_y(y)[first : last + 1]
            rows.append([a.lerp(b, i / count) for a, b in zip(base, base[1:]) for i in range(count)] + [base[-1]])
        orient(m.rings(name, glass, rows, closed=False, caps=False, crisp=True), outward)

    def stations(a, b):
        inner = [g[0] for g in GLASS if a < g[0] < b]
        knots = [a, *inner, b]
        out = []
        for p, q in zip(knots, knots[1:]):
            count = m.seg(9, 2)
            out += [p + (q - p) * i / count for i in range(count)]
        return out + [b]

    back, open_a, open_b, front = GLASS[0][0], 0.04, 0.92, GLASS[-1][0]
    pane("canopy.glass", stations(back, front), 1, 5)
    for k, (first, last) in enumerate(((0, 1), (5, 6))):
        pane(f"canopy.quarter{k}", stations(back, open_a), first, last)
        pane(f"canopy.screen{k}", stations(open_b, front), first, last)

    sections = [section(*g) for g in GLASS]
    r = 0.014
    for j in (0, 1, 3, 5, 6):
        if m.lod == 2 and j in (1, 3, 5):
            continue
        path = [sec[j] + Vector((0, 0, 0.004)) for sec in sections]
        m.tube(f"canopy.rail{j}", carbon if j in (0, 6) else steel, path, r * (1.8 if j in (0, 6) else 1.15), m.seg(10, 4), chart=False)
    if m.lod == 2:
        return
    for y in (open_a, open_b):
        ring = [p + Vector((0, 0, 0.004)) for p in at_y(y)]
        m.tube("canopy.bow", steel, ring, r * 1.35, m.seg(10, 4), chart=False)
    for j in (0, 6):
        side = 1 if j == 0 else -1
        m.tube(f"canopy.trim{j}", alloy, [sec[j] + Vector((0.035 * side, 0, -0.01)) for sec in sections], 0.009, m.seg(8, 4), chart=False)
    cockpit(m, deck)


def cockpit(m, deck):
    """What shows through the open quarters: seat, pilot and lit instruments."""
    z = deck.height(0, 0.3)
    n = m.seg(20, 8)
    m.box("cockpit.floor", carbon, (0, 0.46, z - 0.035), (0.54, 0.96, 0.02), chart=False)
    m.box("cockpit.seat", steel, (0, 0.10, z + 0.10), (0.30, 0.07, 0.24), pitch=-0.18, bevel=0.012, chart=False)
    m.box("cockpit.headrest", carbon, (0, 0.135, z + 0.24), (0.16, 0.07, 0.09), bevel=0.012, chart=False)
    slab(m, "cockpit.shoulders", paint, [(-0.20, 0.34, z + 0.12), (0.20, 0.34, z + 0.12), (0.14, 0.20, z + 0.16), (-0.14, 0.20, z + 0.16)], 0.07, 0.012)
    helmet = [(-0.092, 0.035), (-0.06, 0.082), (0.0, 0.096), (0.055, 0.080), (0.090, 0.030)]
    m.lathe("cockpit.helmet", ceramic, (0, 0.34, z + 0.175), (0, 0, 1), helmet, n, caps=True, chart=False)
    m.box("cockpit.visor", light, (0, 0.431, z + 0.175), (0.11, 0.016, 0.034), bevel=0.006, chart=False)
    m.box("cockpit.dash", carbon, (0, 0.86, z + 0.04), (0.44, 0.14, 0.09), pitch=-0.3, bevel=0.012, chart=False)
    for x, w in ((-0.135, 0.09), (0.0, 0.13), (0.135, 0.09)):
        m.box("cockpit.screen", ice, (x, 0.79, z + 0.085), (w, 0.012, 0.05), pitch=-0.3, chart=False)
    for s in (-1, 1):
        m.box("cockpit.side", steel, (0.245 * s, 0.50, z + 0.045), (0.07, 0.62, 0.05), bevel=0.008, chart=False)
        for i in range(5):
            m.box("cockpit.keys", hot if i % 3 == 0 else ice, (0.238 * s, 0.38 + i * 0.085, z + 0.075), (0.03, 0.045, 0.008), chart=False)
        m.tube("cockpit.stick", alloy, [(0.11 * s, 0.56, z - 0.02), (0.085 * s, 0.52, z + 0.075)], 0.012, m.seg(8, 4), chart=False)


# Centre nacelle --------------------------------------------------------------------------------


def nacelle(m, deck):
    """The third engine on the spine: armoured, louvred, fed by a ram scoop behind the canopy."""
    shell = nac_shell()
    ys = [-2.45, -1.42, -0.75, -0.34]
    w_at = lambda y: interp(y, [r[0] for r in NAC], [r[1] for r in NAC])

    def ring(y):
        w = w_at(y)
        top = [Vector((shell.a(u, y), y, shell.height(shell.a(u, y), y) - 0.045)) for u in NAC_U]
        return top + [Vector((w * 0.94, y, 0.10)), Vector((w * 0.6, y, -0.14)), Vector((-w * 0.6, y, -0.14)), Vector((-w * 0.94, y, 0.10))]

    # The scoop: a raked mouth, its duct and a splitter.
    front = [
        Vector((-0.45, -0.10, 0.46)),
        Vector((-0.30, 0.01, 0.695)),
        Vector((-0.11, 0.05, 0.775)),
        Vector((0.11, 0.05, 0.775)),
        Vector((0.30, 0.01, 0.695)),
        Vector((0.45, -0.10, 0.46)),
        Vector((0.40, -0.16, 0.34)),
        Vector((0.18, -0.16, 0.30)),
        Vector((-0.18, -0.16, 0.30)),
        Vector((-0.40, -0.16, 0.34)),
    ]
    m.rings("nac.core", carbon, [ring(y) for y in ys] + [front], caps=False, bevel=EDGE, angle=0.35, crisp=True)
    orient(m.add("nac.cap", carbon, ring(ys[0]), [tuple(range(len(front)))], crisp=True), lambda c: (0, -1, 0))
    centre = sum(front, Vector()) / len(front)
    inner = [centre.lerp(p, 0.76) + Vector((0, -0.01, 0)) for p in front]
    deep = [centre.lerp(p, 0.50) + Vector((0, -0.52, -0.02)) for p in front]
    n = len(front)
    for i in range(n):
        j = (i + 1) % n
        lip = i < 5
        quad = m.add("nac.lip" if lip else "nac.lipdark", paint if lip else carbon, [front[i], front[j], inner[j], inner[i]], [(0, 1, 2, 3)], crisp=True)
        orient(quad, lambda c: (0, 1, 0))
    duct = m.rings("nac.duct", carbon, [inner, deep], caps=False, chart=False, crisp=True)
    orient(duct, lambda c: (centre.x - c.x, 0, centre.z - c.z))
    orient(m.add("nac.ductback", carbon, deep, [tuple(range(n))], chart=False), lambda c: (0, 1, 0))
    if m.lod < 2:
        torus(m, "nac.frame", alloy, [[p + Vector((0, d, 0)) for p in [centre.lerp(q, k) for q in front]] for k, d in ((1.0, -0.005), (0.99, 0.022), (0.82, 0.022), (0.76, -0.012))], bevel=0.006, angle=0.4, crisp=True, chart=False)
    if m.lod < 2:
        m.box("nac.splitter", alloy, (0, -0.16, 0.57), (0.018, 0.30, 0.30), bevel=0.004, chart=False)
        for x in (-0.19, 0.19):
            m.box("nac.vane", steel, (x, -0.28, 0.555), (0.012, 0.20, 0.22), yaw=-0.25 * math.copysign(1, x), bevel=0.003, chart=False)
        for k in range(4):
            m.box("nac.grille", steel, (0, -0.47, 0.44 + k * 0.065), (0.34, 0.02, 0.014), bevel=0.003, chart=False)
        for s in (-1, 1):
            m.tube("nac.lipled", ice, [inner[0 if s < 0 else 5] + Vector((0, 0.02, 0)), inner[1 if s < 0 else 4] + Vector((0, 0.02, 0))], 0.011, m.seg(8, 4), chart=False)

    top = lambda label, mat, outline, lift=0.004, thick=0.042, **o: put(m, f"nac.{label}", mat, shell, outline, lift=lift, thick=thick, **o)
    top("brow", ceramic, [(-0.58, -0.30), (0.58, -0.30), (0.58, -0.86), (0.22, -1.08), (-0.22, -1.08), (-0.58, -0.86)], lift=0.008)
    top("number", ceramic, [(-0.69, -1.14), (0.69, -1.14), (0.69, -2.43), (-0.69, -2.43)], lift=0.014, thick=0.04, gap=0)
    for s in (-1, 1):
        flip = lambda pts: [(u * s, y) for u, y in pts]
        top(f"cheek{s}", ceramic, flip([(0.62, -0.30), (0.99, -0.36), (0.99, -1.00), (0.62, -0.94)]))
        top(f"haunch{s}", paint, flip([(0.74, -1.00), (0.99, -1.06), (0.99, -2.44), (0.74, -2.44)]), lift=0.020)
        fasteners(m, f"nac{s}", shell, [(0.5 * s, -0.40), (0.5 * s, -0.78), (0.9 * s, -0.5), (0.62 * s, -1.22), (0.62 * s, -2.34), (0.9 * s, -2.34)], lift=0.022)
        vents(m, f"nac.vent{s}", shell, shell.a(0.86 * s, -1.70), -1.90, 4, 0.085, (0.09, 0.034), yaw=0.18 * s)
    # Two hard lines run the length of the flank seam, and the nacelle is clamped to the body.
    for s in (-1, 1):
        for k, (lift, off, r) in enumerate(((0.035, 0.0, 0.030), (-0.035, 0.025, 0.018))):
            run = [Vector(((w_at(y) + off) * s, y, shell.height(shell.a(s, y), y) - 0.075 + lift)) for y in (-2.40, -1.9, -1.4, -0.9, -0.36)]
            if m.lod == 2:
                break
            m.tube(f"nac.line{s}.{k}", (alloy, steel)[k], run, r, m.seg(12, 5), samples=4, chart=False)
        for y in (-0.62, -1.35, -2.02):
            x = w_at(y)
            if m.lod < 2:
                slab(m, f"nac.clamp{s}", steel, [v3(s, x - 0.02, y + 0.07, 0.43), v3(s, x + 0.085, y + 0.06, 0.31), v3(s, x + 0.085, y - 0.06, 0.31), v3(s, x - 0.02, y - 0.07, 0.43)], 0.045, 0.008)


# Sponsons --------------------------------------------------------------------------------------


def sponson(m, deck, s):
    pod = pod_shell(s)
    wall = wall_shell(s)
    name = f"pod{s}"
    v = lambda x, y, z: v3(s, x, y, z)
    # The raked square mouth: top row inboard to outboard, down the outer edge and back.
    front = [v(0.89, 1.02, 0.305), v(1.14, 0.985, 0.355), v(1.45, 0.86, 0.335), v(1.60, 0.70, 0.19), v(1.57, 0.53, -0.22), v(1.40, 0.50, -0.34), v(1.00, 0.68, -0.34), v(0.875, 0.82, -0.19)]
    rings = [front]
    for y, inner, out, _ in POD[::-1]:
        if y > 0.3:
            continue
        top = [v(pod.a(u, y), y, pod.height(pod.a(u, y), y) - 0.045) for u in POD_U]
        floor = -0.40 if y > -2.0 else -0.385
        rings.append(top + [v(out - 0.045, y, -0.27), v(out - 0.19, y, floor), v(inner + 0.12, y, floor), v(inner + 0.01, y, -0.14)])
    m.rings(name + ".core", carbon, rings, caps=False, bevel=EDGE, angle=0.35, crisp=True)
    # The aft face is open round the nozzle: a flat cap would stand inside its throat. Both
    # outlines are sampled by angle about the nozzle, finely enough that the hole stays round.
    ex, ey, ez, er = EXHAUSTS[0 if s < 0 else 1]
    end = rings[-1]
    at_y = end[0].y
    turn = lambda p: math.atan2(p.x - ex, p.z - ez) % math.tau
    angles = sorted({*(turn(p) for p in end), *(i * math.tau / m.seg(40, 8) for i in range(m.seg(40, 8)))})
    rim, hole = [], []
    for a in angles:
        dx, dz = math.sin(a), math.cos(a)
        far = 0.0
        for p, q in zip(end, end[1:] + end[:1]):
            px, pz, sx, sz = p.x - ex, p.z - ez, q.x - p.x, q.z - p.z
            det = dz * sx - dx * sz
            if abs(det) < 1e-9:
                continue
            dist, share = (pz * sx - px * sz) / det, (dx * pz - dz * px) / det
            if dist > 0 and -1e-6 <= share <= 1 + 1e-6:
                far = max(far, dist)
        inner_r = min(er * 1.0, far - 0.002)
        rim.append(Vector((ex + dx * far, at_y, ez + dz * far)))
        hole.append(Vector((ex + dx * inner_r, at_y, ez + dz * inner_r)))
    orient(m.rings(name + ".aft", paint, [rim, hole], caps=False, crisp=True), lambda c: (0, -1, 0))
    socket = m.rings(name + ".socket", carbon, [hole, [Vector((q.x, ey + 0.46, q.z)) for q in hole]], caps=False, chart=False)
    orient(socket, lambda c: (ex - c.x, 0, ez - c.z))

    centre = sum(front, Vector()) / len(front)
    ring_at = lambda k, d: [centre.lerp(p, k) + Vector((0, d, 0)) for p in front]
    lip = ring_at(0.78, -0.012)
    deep = [centre.lerp(p, 0.52) + Vector((0.02 * s, -0.55, 0)) for p in front]
    n = len(front)
    # A raised metal frame, then a closed duct behind it.
    if m.lod == 2:
        m.rings(name + ".frame", alloy, [ring_at(1.0, -0.006), ring_at(0.99, 0.040), ring_at(0.84, 0.040), lip], caps=False, crisp=True)
    else:
        torus(m, name + ".frame", alloy, [ring_at(1.0, -0.006), ring_at(0.99, 0.040), ring_at(0.84, 0.040), lip], bevel=0.008, angle=0.4, crisp=True)
    duct = m.rings(name + ".duct", carbon, [lip, deep], caps=False, chart=False, crisp=True)
    orient(duct, lambda c: (centre.x - c.x, 0, centre.z - c.z))
    orient(m.add(name + ".ductback", carbon, deep, [tuple(range(n))], chart=False), lambda c: (0, 1, 0))
    if m.lod < 2:
        # Upright vanes, a splitter ramp and the face of the compressor.
        for i, x in enumerate((1.07, 1.23, 1.39)):
            m.box(name + ".vane", steel, (x * s, 0.57 - i * 0.05, 0.02), (0.018, 0.17, 0.46), yaw=0.28 * s, bevel=0.004, chart=False)
        m.box(name + ".ramp", alloy, (1.22 * s, 0.56, -0.13), (0.52, 0.22, 0.016), pitch=0.28, bevel=0.004, chart=False)
        hub = sum(deep, Vector()) / n + Vector((0, 0.05, 0))
        m.lathe(name + ".fan.hub", alloy, hub, (0, 1, 0), [(-0.02, 0.05), (0.03, 0.04), (0.085, 0.008)], m.seg(20, 8), chart=False)
        m.lathe(name + ".fan.ring", steel, hub, (0, 1, 0), [(0, 0.17), (0.04, 0.175), (0.04, 0.155), (0, 0.15)], m.seg(36, 10), chart=False)
        for i in range(m.seg(17, 9)):
            a = i * math.tau / m.seg(17, 9)
            at = hub + Vector((math.sin(a) * 0.1, 0.012, math.cos(a) * 0.1))
            m.box(name + ".fan", steel, at, (0.032, 0.008, 0.10), yaw=0.5, roll=a, chart=False)
    # The mouth's lamps sit just inside the duct.
    seat = [lip[i].lerp(centre, 0.07) + Vector((0, 0.012, 0)) for i in (2, 3, 4, 5, 6)]
    led_run(m, name + ".mouthled", ice, seat, 1 if m.lod == 2 else 2, 0.019)

    def top(label, mat, outline, lift=0.006, thick=0.05, **options):
        put(m, f"{name}.{label}", mat, pod, outline, lift=lift, thick=thick, **options)

    top("brow", paint, [(-0.99, 0.445), (0.99, 0.445), (0.99, -0.34), (0.15, -0.12), (-0.99, -0.20)], lift=0.008)
    top("shoulder", ceramic, [(-0.99, -0.25), (0.15, -0.17), (0.99, -0.39), (0.99, -0.98), (-0.99, -0.98)])
    top("deckrear", paint, [(-0.97, -1.40), (0.97, -1.40), (0.97, -2.34), (-0.97, -2.34)], lift=0.008)
    top("sill", ceramic, [(-0.97, -2.37), (0.97, -2.37), (0.97, -2.49), (-0.97, -2.49)], lift=0.014)
    # The heat exchanger lies open between the shoulder and the tail deck.
    for u in (-0.99, 0.95):
        top("frame", carbon, [(u, -1.0), (u + 0.05, -1.0), (u + 0.05, -1.38), (u, -1.38)], lift=0.004, gap=0)
    for x in (1.02, 1.50):
        heatsink(m, f"{name}.sink", x * s, -1.33, pod.height(x, -1.18) - 0.018, 6, 0.060, (0.34, 0.020, 0.05))
    if m.lod < 2:
        for x in (1.26, 1.74):
            run = [v(x, y, pod.height(x, y) - 0.012) for y in (-0.96, -1.16, -1.42)]
            m.tube(name + ".bridgepipe", alloy, run, 0.028, m.seg(14, 6), samples=3, chart=False)
            for p in (run[0], run[-1]):
                m.lathe(name + ".union", steel, p, (0, 1, 0), [(-0.03, 0.042), (0.03, 0.042)], m.seg(14, 6), caps=True, chart=False)
    fasteners(m, name, pod, [(-0.85, 0.38), (0.85, 0.38), (-0.85, -0.90), (0.85, -0.90), (-0.85, -1.48), (0.85, -1.48), (-0.85, -2.26), (0.85, -2.26), (0.0, -2.28)], lift=0.014)

    def side(label, mat, outline, thick=0.05, lift=0.0, **options):
        put(m, f"{name}.{label}", mat, wall, outline, thick=thick, lift=lift, **options)

    side("skirtfront", ceramic, [(-0.99, 0.42), (0.99, 0.45), (0.99, -0.64), (-0.99, -0.86)])
    side("skirtfoot", paint, [(-0.99, -0.90), (-0.56, -0.87), (-0.56, -1.60), (-0.99, -1.60)])
    side("skirtbrow", paint, [(0.64, -0.68), (0.99, -0.66), (0.99, -1.60), (0.64, -1.60)])
    side("skirtrear", paint, [(-0.99, -1.64), (0.99, -1.64), (0.99, -2.49), (-0.99, -2.49)])
    if m.lod < 2:
        # Gills with depth in the outer wall, and the hard lines behind them.
        for i in range(m.seg(8, 4)):
            y = -0.92 - i * 0.66 / (m.seg(8, 4) - 1)
            x = wall.height(0.0, y) - 0.04
            m.box(name + ".gill", steel, (x * s, y, -0.015), (0.08, 0.026, 0.25), yaw=0.55 * s, bevel=0.004 if m.lod == 0 else 0, chart=False)
        for k, z in enumerate((-0.06, 0.045)):
            run = [v(wall.height(0.0, y) - 0.085, y, z) for y in (-0.82, -1.2, -1.62)]
            m.tube(f"{name}.gillline{k}", alloy, run, 0.022, m.seg(12, 5), samples=3, chart=False)
        vents(m, f"{name}.deckvent", pod, pod.a(0.72, -0.20), -0.34, 4, 0.085, (0.18, 0.034), yaw=-0.2 * s)
    blade(m, f"{name}.edge", pod, 1.0, -0.62, 0.38, s, drop=0.05, thick=0.02, proud=0.006)
    # The rear skirt's three slot lights.
    for i in range(0 if m.lod == 2 else 3):
        y = -2.14 - i * 0.085
        x = wall.height(0.0, y)
        m.box(name + ".slot", hot, ((x - 0.001) * s, y, 0.06), (0.018, 0.038, 0.13), pitch=0.35, chart=False)

    # Bridges to the body, and the open trench between them beside the nacelle.
    slab(m, f"bridge{s}", ceramic, [v(0.68, 0.36, 0.36), v(0.90, 0.30, 0.36), v(0.93, 0.96, 0.30), v(0.72, 1.06, 0.295)], 0.07, EDGE)
    slab(m, f"bridgeaft{s}", ceramic, [v(0.66, -1.74, 0.40), v(0.87, -1.72, 0.44), v(0.87, -2.30, 0.35), v(0.66, -2.38, 0.34)], 0.07, EDGE)
    if m.lod == 0:
        machinery(m, f"bay{s}", 0.725 * s, -1.66, 0.30, lambda y: deck.height(deck.a(0.92 * s, y), y) - 0.14, 41 + s, 0.11)
    heatsink(m, f"bay{s}.sink", 0.80 * s, -0.62, 0.30, 8, 0.055, (0.06, 0.022, 0.09))
    for k, (x, z, r) in enumerate(((0.78, 0.245, 0.030), (0.845, 0.325, 0.019), (0.70, 0.215, 0.013))):
        run = [v(x + 0.012 * math.sin(i * 1.7 + k), y, z + 0.008 * math.sin(i * 2.3)) for i, y in enumerate(np.linspace(-1.74, 0.36, 9))]
        if m.lod == 2:
            break
        m.tube(f"trench{s}.pipe{k}", (alloy, steel, alloy)[k], run, r, m.seg(14, 6), samples=5 if m.lod == 0 else 2, chart=False)
        if m.lod == 0:
            for i in range(10):
                p = v(x, -1.62 + i * 0.2 + k * 0.04, z)
                m.lathe(f"trench{s}.band", steel, p, (0, 1, 0), [(0, r * 1.35), (0.022, r * 1.35)], 14, caps=True, chart=False)
    cables(
        m,
        f"loom{s}.",
        [
            [(0.80 * s, -1.72, 0.33), (0.74 * s, -1.10, 0.36), (0.83 * s, -0.50, 0.30), (0.76 * s, 0.30, 0.33)],
            [(0.72 * s, -1.70, 0.28), (0.82 * s, -1.20, 0.31), (0.70 * s, -0.40, 0.34), (0.82 * s, 0.34, 0.28)],
        ],
        r=0.015,
    )
    belly(m, s)


def belly(m, s):
    """Armour, ribs and a lit edge under a sponson, for what the hangar floor gives back."""
    flat = lambda x0, x1, y0, y1, z: [(x0 * s, y0, z), (x1 * s, y0, z), (x1 * s, y1, z), (x0 * s, y1, z)]
    if m.lod == 2:
        return
    slab(m, f"bellyfore{s}", ceramic, flat(1.00, 1.56, 0.34, -0.78, -0.412), 0.03, 0.01)
    slab(m, f"bellyaft{s}", ceramic, flat(0.96, 1.58, -1.42, -1.96, -0.412), 0.03, 0.01)
    slab(m, f"bellystrip{s}", carbon, flat(1.14, 1.24, 0.24, -0.70, -0.424), 0.02, 0.006)
    for y in (-1.52, -1.66, -1.80):
        m.box(f"bellyrib{s}", carbon, (1.27 * s, y, -0.416), (0.46, 0.05, 0.02), bevel=0.004, chart=False)
    led_run(m, f"bellyled{s}", ice, [(1.62 * s, 0.10, -0.405), (1.66 * s, -0.90, -0.405), (1.62 * s, -1.90, -0.392)], 3, 0.011)
    m.tube(f"bellypipe{s}", alloy, [(0.92 * s, 0.30, -0.40), (0.90 * s, -0.8, -0.41), (0.92 * s, -1.9, -0.39)], 0.026, m.seg(10, 5), samples=4, chart=False)


def nozzle(m, index, x, y, z, r):
    """A deep round burner: collar, petals, a throat, and at the bottom a solid hot core behind
    three heavy vanes. `y` is the mouth."""
    name = f"engine{index}"
    n = m.seg(44, 10)
    at = (x, y, z)

    def ring(label, mat, profile):
        revolve(m, f"{name}.{label}", mat, at, [(d, r * k) for d, k in profile], n)

    ring("cowl", carbon, [(0.66, 1.04), (0.40, 1.11), (0.13, 1.08), (0.07, 1.02)])
    ring("lip", alloy, [(0.12, 1.06), (0.025, 1.09), (0.0, 1.0), (0.03, 0.94)])
    ring("throat", carbon, [(0.03, 0.94), (0.16, 0.86), (0.30, 0.82)])
    ring("rim", hot, [(0.30, 0.82), (0.28, 0.70)])
    if m.lod < 2:
        ring("seat", carbon, [(0.28, 0.70), (0.26, 0.64), (0.29, 0.60)])
    ring("core", hot, [(0.29, 0.60), (0.235, 0.46)])
    ring("gap", carbon, [(0.235, 0.46), (0.215, 0.43), (0.23, 0.40)])
    ring("heart", hot, [(0.23, 0.40), (0.19, 0.004)])
    if m.lod < 2:
        ring("band", alloy, [(0.145, 0.878), (0.165, 0.832), (0.185, 0.868)])
        ring("inner", steel, [(0.05, 0.915), (0.07, 0.868), (0.085, 0.905)])
    # Three broad vanes: what tells this burner from a ringed one, near or far.
    for i in range(3):
        a = math.tau * i / 3
        way = Vector((math.sin(a), 0, math.cos(a)))
        mid = Vector(at) + way * r * 0.52 + Vector((0, 0.15, 0))
        m.box(f"{name}.vane", carbon, mid, (r * 0.22, 0.08, r * 0.76), roll=a, bevel=0.006 if m.lod == 0 else 0, chart=False)
        if m.lod == 0:
            m.box(f"{name}.edge", alloy, mid + Vector((0, -0.043, 0)), (r * 0.045, 0.008, r * 0.72), roll=a, chart=False)
    if m.lod < 2:
        m.lathe(f"{name}.hub", steel, (x, y + 0.11, z), (0, 1, 0), [(0.0, r * 0.14), (0.04, r * 0.21), (0.09, r * 0.21)], m.seg(24, 8), caps=True, chart=False)
    if m.lod == 2:
        return
    count = m.seg(22, 11)
    for i in range(count):
        a = i * math.tau / count
        s, c = math.sin(a), math.cos(a)
        # Petals closing toward the mouth.
        m.box(f"{name}.petal", alloy if i % 2 else steel, (x + s * r * 0.985, y + 0.075, z + c * r * 0.985), (r * 0.20, 0.13, 0.010), roll=a, chart=False)


def nozzle_armour(m, index, x, y, z, r):
    """Eight faceted armour segments standing round a nozzle, with gaps and a dark seat."""
    name = f"nozzle{index}"
    n = 8
    for i in range(n):
        a0, a1 = (i + 0.07) * math.tau / n, (i + 0.93) * math.tau / n
        am = (a0 + a1) / 2
        out = []
        for back, k0, k1 in ((0.04, 1.14, 1.245), (0.155, 1.19, 1.30), (0.34, 1.16, 1.26)):
            ring = []
            for a, k in ((a0, k1), (am, k1 * 1.015), (a1, k1), (a1, k0), (am, k0), (a0, k0)):
                ring.append(Vector((x + math.sin(a) * r * k, y + back, z + math.cos(a) * r * k)))
            out.append(ring)
        # The outer engines lose the segments that would cut into the sponson's inner wall.
        mat = (paint, paint, carbon, paint)[i % 4] if index == 2 else (paint, ceramic, paint, carbon)[i % 4]
        m.rings(f"{name}.seg{i}", mat, out, bevel=0.008, angle=0.35, crisp=True)
        if m.lod == 0:
            for a in (a0 + 0.08, a1 - 0.08):
                at = Vector((x + math.sin(a) * r * 1.3, y + 0.17, z + math.cos(a) * r * 1.3))
                m.bolt(name + ".bolt", alloy, at, (math.sin(a), 0, math.cos(a)))
    if m.lod < 2:
        for i in range(n):
            a = i * math.tau / n
            at = (x + math.sin(a) * r * 1.19, y + 0.13, z + math.cos(a) * r * 1.19)
            m.box(name + ".stay", alloy, at, (0.032, 0.22, 0.03), roll=a, bevel=0.005 if m.lod == 0 else 0, chart=False)


# Tail ------------------------------------------------------------------------------------------


def fin_at(u, t):
    """(y, z) on a fin: u runs root to tip, t back to front."""
    base, height = FIN["base"], FIN["height"]
    back = FIN["root"][0] + (FIN["tip"][0] - FIN["root"][0]) * u
    front = FIN["root"][1] + (FIN["tip"][1] - FIN["root"][1]) * u
    return back + (front - back) * t, base + (height - base) * u


def fin_x(z):
    return FIN["x"] + FIN["tilt"] * (z - FIN["base"])


def fin(m, s):
    name, x, base, tilt, thick = f"fin{s}", FIN["x"], FIN["base"], FIN["tilt"], 0.056
    at = fin_at
    fins(m, name + ".spar", [at(0, 0.0), at(1.0, 0.0), at(1.0, 1.0), at(0, 1.02)], x, base, s, tilt, thick * 0.55, carbon)
    for part, mat, u0, u1, t0, t1 in (
        ("root", paint, 0.05, 0.27, 0.025, 0.975),
        ("panel", ceramic, 0.285, 0.895, 0.025, 0.975),
        ("tip", paint, 0.91, 1.0, 0.02, 0.98),
    ):
        fins(m, f"{name}.{part}", [at(u0, t0), at(u1, t0), at(u1, t1), at(u0, t1)], x, base, s, tilt, thick, mat, crisp=True)
    fins(m, name + ".shoe", [at(-0.05, -0.02), at(0.10, 0.0), at(0.08, 0.84), at(-0.05, 1.04)], x, base, s, tilt, thick * 2.3, carbon, crisp=True)
    if m.lod == 2:
        return
    lead = [at(0.08, 1.015), at(0.99, 1.015)]
    m.tube(name + ".lead", alloy, [(fin_x(z) * s, y, z) for y, z in lead], 0.019, m.seg(10, 4), chart=False)
    y, z = at(1.0, 0.55)
    m.box(name + ".lamp", hot, (fin_x(z) * s, y, z + 0.012), (0.03, 0.12, 0.018), chart=False)
    y, z = at(0.62, -0.005)
    led_run(m, name + ".backled", hot, [(fin_x(at(0.34, 0)[1]) * s, at(0.34, -0.012)[0], at(0.34, 0)[1]), (fin_x(at(0.74, 0)[1]) * s, at(0.74, -0.012)[0], at(0.74, 0)[1])], 3, 0.01)
    if m.lod == 0:
        for u in (0.33, 0.73):
            for t in (0.08, 0.92):
                y, z = at(u, t)
                for face in (-1, 1):
                    m.bolt(name + ".bolt", alloy, ((fin_x(z) + face * thick / 2) * s, y, z), (face * s, 0, -face * tilt))


WING_U = (-1, -0.6, -0.23, 0.23, 0.6, 1)
# One thin blade in a shallow V, low enough to leave the road ahead open from the chase camera.
WING_Z = (0.755, 0.685, 0.635, 0.635, 0.685, 0.755)
WING_Y = (-2.90, -2.56)


def wing(m):
    back, front = WING_Y
    main = Shell(WING_U, [(y, 0, WING_X, [z + d for z in WING_Z]) for y, d in ((back, 0.0), (front, 0.012))])
    rows = []
    for y, d, thick in ((back - 0.008, -0.006, 0.022), (back + 0.14, -0.002, 0.045), (front + 0.008, 0.01, 0.022)):
        top = [Vector((u * WING_X, y, z + d - 0.016)) for u, z in zip(WING_U, WING_Z)]
        rows.append(top + [p + Vector((0, 0, -thick)) for p in reversed(top)])
    m.rings("wing.core", carbon, rows, caps=True, bevel=0.004, angle=0.4, crisp=True)
    lo, hi = back + 0.012, front - 0.012
    put(m, "wing.centre", carbon, main, [(-0.135, lo), (0.135, lo), (0.135, hi), (-0.135, hi)], lift=0.0, thick=0.022)
    for s in (-1, 1):
        flip = lambda pts: [(u * s, y) for u, y in pts]
        put(m, f"wing.inner{s}", ceramic, main, flip([(0.15, lo), (0.66, lo), (0.66, hi), (0.15, hi)]), lift=0.0, thick=0.022)
        put(m, f"wing.tip{s}", paint, main, flip([(0.68, lo), (0.975, lo), (0.975, hi), (0.68, hi)]), lift=0.0, thick=0.022)
        fasteners(m, f"wing{s}", main, [(u * s, y) for u in (0.2, 0.62, 0.93) for y in (lo + 0.05, hi - 0.05)], lift=0.002)
    trail = [(u * WING_X * 0.985, back - 0.018, z - 0.032) for u, z in zip(WING_U, WING_Z)]
    led_run(m, "wing.lamp", hot, trail, 1 if m.lod == 2 else 2, 0.010)
    # Two short stays from the tail of the nacelle.
    for s in (-1, 1):
        sections = []
        for y, z, d in ((-2.34, 0.45, 0.07), (-2.66, 0.61, 0.05)):
            sections.append([Vector((0.25 * s + dx, y + a, z + b)) for dx, a, b in ((-0.02, -d, -0.02), (0.02, -d, -0.02), (0.02, d, 0.01), (-0.02, d, 0.01))])
        m.rings(f"pylon{s}", steel, sections, bevel=0.008, angle=0.4, crisp=True)


def stern(m, deck):
    """The closed face between the engines: tail deck, lamp bars and diffuser blades."""
    w, _ = chine(-2.45)
    for i, (x, y, z, r) in enumerate(EXHAUSTS):
        nozzle(m, i, x, y, z, r)
        nozzle_armour(m, i, x, y, z, r)
    for s in (-1, 1):
        m.box(f"tailbar{s}.case", carbon, (1.22 * s, -2.505, 0.285), (0.66, 0.05, 0.062), bevel=0.01, chart=False)
        if m.lod == 2:
            m.box(f"tailbar{s}", hot, (1.22 * s, -2.533, 0.285), (0.57, 0.012, 0.026), chart=False)
        for i in range(0 if m.lod == 2 else 5):
            m.box(f"tailbar{s}", hot, ((0.98 + i * 0.12) * s, -2.533, 0.285), (0.09, 0.012, 0.026), chart=False)
        slab(m, f"taildeck{s}", paint, [v3(s, 0.46, -1.95, 0.44), v3(s, 0.68, -2.02, 0.40), v3(s, 0.68, -2.47, 0.33), v3(s, 0.52, -2.47, 0.33)], 0.05, EDGE)
    if m.lod == 2:
        return
    for i in range(9):
        x = -0.64 + i * 0.16
        if abs(x) < 0.01:
            continue
        m.rings(
            "diffuser",
            carbon,
            [[Vector((x + dx, a, b)) for a, b in ((-2.56, -0.36), (-1.90, -0.40), (-1.90, -0.46), (-2.52, -0.455))] for dx in (-0.009, 0.009)],
            chart=False,
            crisp=True,
        )


def keel(m):
    """Belly armour and the machinery either side of it."""
    if m.lod == 2:
        return
    slab(m, "keel.fore", ceramic, [(0.28, 1.45, floor_at(1.45) - 0.008), (-0.28, 1.45, floor_at(1.45) - 0.008), (-0.34, 0.2, floor_at(0.2) - 0.008), (0.34, 0.2, floor_at(0.2) - 0.008)], 0.03, EDGE)
    slab(m, "keel.aft", carbon, [(0.34, -0.1, floor_at(-0.1) - 0.008), (-0.34, -0.1, floor_at(-0.1) - 0.008), (-0.34, -1.5, floor_at(-1.5) - 0.008), (0.34, -1.5, floor_at(-1.5) - 0.008)], 0.03, EDGE)
    for s in (-1, 1):
        if m.lod == 0:
            machinery(m, f"belly{s}", 0.60 * s, -1.1, -0.1, lambda y: floor_at(y) - 0.012, 51 + s, 0.14)


def stratos(lod=0):
    m = Model(lod)
    deck = fore_shell()
    body(m, deck)
    prow(m, deck)
    canopy(m, deck)
    nacelle(m, deck)
    for s in (-1, 1):
        strakes(m, deck, s)
        sponson(m, deck, s)
        fin(m, s)
    wing(m)
    stern(m, deck)
    keel(m)
    if m.lod < 2:
        emitters(m, [(0.25, 1.05, -0.385), (-0.25, 1.05, -0.385)], 0.17)
    emitters(m, [(1.24, -1.1, -0.40), (-1.24, -1.1, -0.40), (0, -1.0, -0.44)][: 2 if m.lod == 2 else 3], 0.25)
    for part in m.parts:
        n = np.cross(part.v[part.t[:, 1]] - part.v[part.t[:, 0]], part.v[part.t[:, 2]] - part.v[part.t[:, 0]])
        keep = np.linalg.norm(n, axis=1) > 2e-8
        part.t, part.bevel = part.t[keep], part.bevel[keep]
    return m


# Markings ----------------------------------------------------------------------------------------


def design():
    """Stripes, race numbers, stencils and soot for tools/models/bake.py."""
    from bake import TOP_RIGHT, TOP_UP, box_mark, label, number, numbered, sides

    big = number("88")
    marks = []
    # The rear deck of the nacelle, read from the chase camera.
    marks.append(numbered(("nac.number",), (0, -1.77, 0.785), TOP_RIGHT, (0, 1, 0.39), (0.68, 0.88), big))
    for s in (1, -1):
        # The flanks of the sponsons.
        marks.append(numbered((f"pod{s}.skirtfront",), ((pod_at(-0.28)[1] - 0.02) * s, -0.27, -0.03), (0, s, 0), (0, 0, 1), (0.60, 0.40), big))
        # Both faces of both fins.
        for face in (1, -1):
            y, z = fin_at(0.65, 0.5)
            marks.append(numbered((f"fin{s}.panel",), (fin_x(z) * s, y, z), (0, s * face, 0), (FIN["tilt"] * s, 0, 1), (0.50, 0.34), big))
    out = list(marks)
    out += [label(("nose.spear",), (0, 1.95, 0.25), "VENUM", 0.085)]
    out += [label(("nose.spear",), (0, 1.84, 0.26), "ANTIGRAV RACING  MK.VII", 0.026)]
    out += [label(("nac.brow",), (0, -0.58, 0.84), "STRATOS", 0.075)]
    out += [label(("nac.brow",), (0, -0.70, 0.84), "INTERCEPTOR  CLASS", 0.030)]
    out += sides(lambda s, r, u: label((f"pod{s}.skirtrear",), (1.83 * s, -2.06, -0.16), "HALCYON ION", 0.055, r, (0, 0, 1), "swap"))
    out += sides(lambda s, r, u: box_mark((f"pod{s}.skirtrear",), (1.83 * s, -1.78, -0.15), (0.19, 0.05), r, (0, 0, 1), kind="bars"))
    for s in (1, -1):
        out += [
            box_mark(("wing.inner",), (0.70 * s, -2.73, 0.76), (0.30, 0.07), kind="hazard"),
            label((f"strake{s}.fore",), (0.62 * s, 2.02, 0.06), "LIFT POINT", 0.024),
            box_mark((f"strake{s}.aft",), (0.98 * s, 0.86, 0.14), (0.075, 0.052), kind="triangle"),
            label((f"strake{s}.aft",), (0.98 * s, 0.78, 0.14), "NO STEP", 0.028),
            label((f"pod{s}.shoulder",), (1.18 * s, -0.66, 0.5), "KIRO DYNAMICS", 0.034),
            label((f"pod{s}.shoulder",), (1.18 * s, -0.73, 0.5), "COOLANT  VNM", 0.022),
            label((f"pod{s}.brow",), (1.22 * s, 0.14, 0.43), "DANGER  INTAKE", 0.028, channel="swap"),
        ]
    return {
        "stripes": [
            # Three bold diagonals a side across the prow and strakes, swept like the cover's.
            (("nose.spear", "nose.edge", "nose.flank", "nose.blade", "nose.hatch", "strake1.fore", "strake-1.fore", "strake1.lid", "strake-1.lid"), 1.0, 0.45, [(1.72, 2.06), (2.14, 2.28), (2.36, 2.43)]),
            (("nose.cheek", "mid"), 1.0, 0.8, [(0.44, 0.62), (0.68, 0.74)]),
            (("strake1.aft", "strake-1.aft"), 0.9, 0.9, [(0.62, 0.74)]),
            (("pod1.shoulder", "pod-1.shoulder"), -0.8, 1.34, [(-0.80, -0.58), (-0.51, -0.45)]),
            # White diagonals across the livery fields aft, the side the chase camera sees.
            (("pod1.deckrear", "pod-1.deckrear"), 0.9, 1.34, [(-1.86, -1.66), (-1.58, -1.51)]),
            (("pod1.skirtfront", "pod-1.skirtfront"), -1.1, 0.0, [(0.30, 0.40), (-0.82, -0.68)], "z"),
            (("pod1.skirtrear", "pod-1.skirtrear"), -1.1, 0.0, [(-2.42, -2.30)], "z"),
            (("cheekplate",), -1.2, -0.05, [(1.30, 1.52), (1.60, 1.70), (1.78, 1.84)], "z"),
            (("nac.haunch",), 0.9, 0.45, [(-1.62, -1.50), (-1.42, -1.37)]),
            (("wing.tip",), 0.8, 1.45, [(-2.76, -2.66)]),
        ],
        "decals": out,
        "number": "88",
        # WebP quality of base, normal, orm and mask: holds the chunk to the Kestrel's size.
        "quality": (82, 88, 78, 88),
        "soot": [
            *[(1.82 * s, -1.66, 0.0, 0.22, 0.7) for s in (1, -1)],
            *[(1.28 * s, -1.36, 0.47, 0.34, 0.5) for s in (1, -1)],
            *[(1.198 * s, -2.30, 0.30, 0.34, 0.3) for s in (1, -1)],
            *[(0.80 * s, -0.66, 0.32, 0.16, 0.7) for s in (1, -1)],
        ],
        "cockpit": (0.18, 0.0),
        "matte": ("nac.number",),
    }
