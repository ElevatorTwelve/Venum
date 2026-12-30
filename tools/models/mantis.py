"""The Mantis: a triangular head on a narrow thorax between two long raptorial blades.

Each blade hangs from a knee joint ahead of its own engine nacelle, joined to the thorax by a
folded arm in front and a gull wing behind, so that daylight shows through the hull. A single
blade fin stands on the tail between two folded wing covers.

Blender space: +X right, +Y forward, +Z up, metres. 4.32 wide and 6.40 long, the collision box.
The exhaust mouths here are the ones listed in src/view/vehicles.ts.
"""

import math

import numpy as np
from common import Model, Shell, face_normals, interp, material, plate
from kestrel import outward
from mathutils import Vector
from parts import blade, cables, canopy_loft, emitters, fins, heatsink, intake, machinery, mirrored, slab, stadium_exhaust, strut, vents

ceramic = material("Ceramic", "e8e6e0", 0.15, 0.42)
paint = material("Livery", "ff3816", 0.25, 0.34)
carbon = material("Carbon", "1b212a", 0.55, 0.46)
alloy = material("Alloy", "8b949c", 0.9, 0.34)
steel = material("Steel", "404854", 0.8, 0.46)
glass = material("Visor", "0b141c", 0.6, 0.06)
ice = material("Ion", "62faff", 0.15, 0.2)
hot = material("Hot", "ff3210", 0.18, 0.25)

EDGE = 0.012

# Thorax and head: (y, half width, heights at u = 0, .22, .6, 1).
DECK_U = (-1, -0.6, -0.22, 0, 0.22, 0.6, 1)
DECK = [
    (-2.55, 0.36, [0.17, 0.17, 0.14, 0.06]),
    (-1.85, 0.52, [0.38, 0.38, 0.31, 0.17]),
    (-0.90, 0.58, [0.43, 0.43, 0.37, 0.21]),
    (0.10, 0.52, [0.42, 0.41, 0.34, 0.21]),
    (0.82, 0.33, [0.33, 0.32, 0.27, 0.17]),
    (1.06, 0.33, [0.31, 0.30, 0.25, 0.16]),
    (1.46, 0.70, [0.33, 0.31, 0.21, 0.065]),
    (1.66, 0.68, [0.29, 0.27, 0.18, 0.045]),
    (2.42, 0.17, [0.10, 0.09, 0.055, -0.02]),
    (2.60, 0.030, [0.025, 0.02, 0.008, -0.03]),
]
# A raptorial blade: (y, centre, half width, lift). The lift raises the foreleg into an elbow that
# climbs from the knee, peaks over the thorax's neck and falls to the tip.
CLAW_U = (-1, -0.45, 0.35, 1)
CLAW_LIFT = ((-0.30, 0.0), (1.05, 0.50), (1.25, 0.54), (1.95, 0.36), (2.60, 0.16), (3.36, 0.0))
CLAW = [
    (-0.28, 1.83, 0.26),
    (0.30, 1.84, 0.30),
    (1.05, 1.84, 0.31),
    (1.25, 1.84, 0.31),
    (1.95, 1.71, 0.255),
    (2.60, 1.47, 0.175),
    (3.36, 1.02, 0.028),
]
# Column heights over the lift. The outer two slope at about 33 degrees: a slope near 45 makes the
# atlas lay a plate's underside on the texels of its opposite slope.
CLAW_H = [0.12, 0.23, 0.215, 0.10]
# Engine nacelle skin: (y, centre, half width, heights). Same rule for the slopes.
POD_U = (-1, -0.5, 0.5, 1)
POD = [
    (-2.40, 1.06, 0.30, [0.07, 0.17, 0.17, 0.07]),
    (-2.00, 1.07, 0.34, [0.13, 0.25, 0.25, 0.13]),
    (-1.00, 1.08, 0.34, [0.13, 0.25, 0.25, 0.13]),
    (-0.48, 1.09, 0.27, [0.09, 0.19, 0.19, 0.09]),
]
# The gull wing from thorax to nacelle: (y, x of each column, height of each column).
WING_U = (-1, 0.05, 1)
WING = Shell(WING_U, [(y, 0.70, 0.28, [0.235, 0.40, 0.25]) for y in (-2.35, -0.55)])
# Nozzle axis and mouth: the engines sit close in under the thorax, off the chase camera's axis.
POD_X, POD_Z, MOUTH_Y = 1.08, -0.10, -2.90
# Exhaust mouths: (x, y, z, width, height). The two nacelles first: the wake trails leave them.
EXHAUSTS = [(-POD_X, MOUTH_Y, POD_Z, 0.46, 0.30), (POD_X, MOUTH_Y, POD_Z, 0.46, 0.30), (0.0, -2.76, -0.02, 0.40, 0.10)]


def deck_shell():
    return Shell(DECK_U, [(y, 0, w, mirrored(h)) for y, w, h in DECK])


def lift(y):
    return interp(y, *zip(*CLAW_LIFT))


def claw_shell(s):
    return Shell(CLAW_U, [(y, c, w, [h * (1 if y < 3.0 else 0.0) + lift(y) - (0.03 if y > 3.0 else 0) for h in CLAW_H]) for y, c, w in CLAW], side=s)


def claw_wall(s, inner=False):
    """The near-upright side of a blade, outboard or inboard."""
    top_of = claw_shell(s)
    rows = []
    for (y, c, w), h in zip(CLAW, top_of.h):
        top = (h[0] if inner else h[-1]) + 0.004
        depth = 0.36 if y < 1.5 else (0.29 if y < 2.3 else (0.18 if y < 3.0 else 0.03))
        edge = c - w if inner else c + w
        lean = 0.035 if w > 0.1 else 0.006
        x = [edge + lean, edge] if inner else [edge - lean, edge]
        rows.append((y, top - depth / 2, depth / 2, x))
    return Shell((-1, 1), rows, side=s, flat=False)


def pod_shell(s):
    return Shell(POD_U, [(y, c, w, h) for y, c, w, h in POD], side=s)


def pod_wall(s):
    rows = []
    for y, c, w, h in POD:
        top, low = h[-1] + 0.004, -0.24
        rows.append((y, (top + low) / 2, (top - low) / 2, [c + w - 0.03, c + w]))
    return Shell((-1, 1), rows, side=s, flat=False)


def chine(y):
    ys = [r[0] for r in DECK]
    return interp(y, ys, [r[1] for r in DECK]), interp(y, ys, [r[2][3] for r in DECK])


def floor_at(y):
    return interp(y, (-2.55, -1.85, -0.6, 0.6, 1.06, 1.6, 2.6), (-0.17, -0.34, -0.38, -0.29, -0.22, -0.20, -0.065))


def pl(m, name, mat, shell, outline, lift=0.006, thick=0.05, gap=0.016, **options):
    return plate(m, name, mat, shell, outline, lift=lift, thick=thick, gap=gap, bevel=EDGE, bolts=False, crisp=True, **options)


def rivets(m, name, shell, points, lift=0.006):
    if m.lod:
        return
    for u, y in points:
        a = shell.a(u, y)
        m.bolt(name, alloy, shell.point(a, y, lift), shell.normal(a, y), r=0.011, h=0.004)


def hexes(m, name, mat, at, axis, profile, n=6, **options):
    options.setdefault("caps", True)
    return m.lathe(name, mat, at, axis, profile, n, **options)


# The thorax and the head -------------------------------------------------------------------------


def body(m, deck):
    """The graphite hull under the plates, with trenches along the thorax and a waisted neck."""
    ys = sorted({*deck.y, -1.72, -1.70, 0.52, 0.54, -2.50} - ({-2.55} if m.lod < 2 else {-2.55, -1.72, 0.54}))
    sections = []
    for y in ys:
        w, edge = chine(y)
        trench = -1.71 < y < 0.53
        ring = []
        for u in DECK_U:
            a = u * w
            depth = 0.045 + (0.15 if trench and abs(u) == 1 else 0.04 if trench and abs(u) == 0.6 else 0)
            ring.append(Vector((a, y, deck.height(a, y) - depth)))
        floor = floor_at(y)
        low = min(edge - 0.075, floor + 0.17)
        side = 0.55 if 0.8 < y < 1.1 else 0.92
        ring += [Vector((w * side, y, low)), Vector((w * 0.6, y, floor)), Vector((-w * 0.6, y, floor)), Vector((-w * side, y, low))]
        sections.append(ring)
    m.rings("thorax.core", carbon, sections, caps=True, bevel=EDGE, angle=0.35, crisp=True)


def neck(m, deck):
    """Ribbed bellows and hydraulic lines where the head turns on the thorax."""
    count = m.seg(5, 2)
    for i in range(count):
        y = 0.845 + i * 0.19 / count
        w, edge = chine(y)
        floor = floor_at(y)

        def ring(yy, grow):
            top = [Vector((u * w * grow, yy, deck.height(u * w, y) - 0.045 + 0.022 * grow)) for u in DECK_U]
            return top + [Vector((w * 0.8 * grow, yy, floor + 0.03)), Vector((-w * 0.8 * grow, yy, floor + 0.03))]

        m.rings("neck.rib", steel if i % 2 else carbon, [ring(y, 1.04), ring(y + 0.19 / count * 0.55, 1.04)], chart=False, crisp=True)
    if m.lod == 2:
        return
    for s in (-1, 1):
        for k, (x, z, r) in enumerate(((0.33, 0.11, 0.026), (0.36, 0.02, 0.018), (0.29, -0.08, 0.03))[: 3 if m.lod == 0 else 1]):
            m.tube(f"neck.line{s}.{k}", (alloy, steel, carbon)[k], [(s * 0.34, 0.62, z), (s * (x + 0.06), 0.93, z - 0.015), (s * 0.45, 1.24, z - 0.03)], r, m.seg(12, 5), samples=8 if m.lod == 0 else 3, chart=False)
        strut(m, f"neckram{s}", (s * 0.27, 0.55, 0.17), (s * 0.50, 1.28, 0.04), 0.022)


def head(m, deck):
    """A broad triangular head: two faceted sensor eyes, a lit chine and a white crown."""
    pl(m, "crown", ceramic, deck, [(-0.24, 1.09), (0.24, 1.09), (0.52, 1.55), (0.45, 2.05), (0, 2.34), (-0.45, 2.05), (-0.52, 1.55)], lift=0.014)
    pl(m, "beak", paint, deck, [(0, 2.37), (0.55, 2.09), (0.98, 2.14), (0.5, 2.50), (0, 2.585), (-0.5, 2.50), (-0.98, 2.14), (-0.55, 2.09)], lift=0.010, gap=0.012)
    for s in (-1, 1):
        flip = lambda pts, s=s: [(u * s, y) for u, y in pts]
        pl(m, f"brow{s}", paint, deck, flip([(0.60, 1.57), (0.99, 1.60), (0.99, 2.09), (0.55, 2.03)]), lift=0.020)
        pl(m, f"temple{s}", carbon, deck, flip([(0.28, 1.09), (0.99, 1.09), (0.99, 1.30), (0.55, 1.50)]), lift=0.012)
        if m.lod < 2:
            pl(m, f"crownrail{s}", carbon, deck, flip([(0.16, 1.24), (0.27, 1.40), (0.30, 1.98), (0.17, 2.06)]), lift=0.036, thick=0.03)
        blade(m, f"chin{s}", deck, 1.0, 1.66, 2.48, s, drop=0.036, thick=0.034, proud=0.022)
        vents(m, f"headvent{s}", deck, deck.a(0.62 * s, 1.20), 1.16, 3, 0.07, (0.12, 0.032), yaw=0.55 * s)
        # A compound eye on each corner of the head.
        a = deck.a(0.80 * s, 1.45)
        at, up = deck.point(a, 1.45, 0.0), deck.normal(a, 1.45)
        axis = (up + Vector((0.30 * s, 0.28, 0.0))).normalized()
        if m.lod < 2:
            hexes(m, f"eye{s}.socket", carbon, at, axis, [(-0.07, 0.175), (0.02, 0.172), (0.038, 0.142), (0.012, 0.132)], bevel=0.006)
        hexes(m, f"eye{s}.glass", glass, at, axis, [(0.0, 0.128), (0.07, 0.105), (0.108, 0.055)])
        if m.lod < 2:
            hexes(m, f"eye{s}.iris", ice, at, axis, [(0.104, 0.028), (0.114, 0.022)], chart=False)
            hexes(m, f"eye{s}.ring", alloy, at, axis, [(0.026, 0.148), (0.045, 0.136), (0.026, 0.128)], caps=False, chart=False)
        # Ocellar sensor probes.
        if m.lod == 0:
            base = deck.point(0.13 * s, 2.06, 0.02)
            m.tube(f"probe{s}", steel, [base, base + Vector((0.10 * s, 0.26, 0.09))], 0.009, 8, chart=False)
            m.box(f"probe{s}.tip", hot, base + Vector((0.103 * s, 0.268, 0.093)), (0.022, 0.035, 0.022), chart=False)
    if m.lod < 2:
        at, up = deck.point(0, 2.16, 0.012), deck.normal(0, 2.16)
        hexes(m, "ocellus.ring", alloy, at, up, [(-0.01, 0.062), (0.022, 0.054), (0.026, 0.038)], 6, chart=False)
        hexes(m, "ocellus.glass", glass, at, up, [(0.02, 0.038), (0.038, 0.016)], 6)


def instruments(m, deck, back, front, width, height):
    """The head-up display and two panel lamps lit inside the glass, on canopy_loft's own surface."""
    if m.lod == 2:
        return

    def on_glass(y, angle):
        t = ((y - back) / (front - back) - 0.004) / 0.992
        w = width * math.sin(math.pi * t**0.80) ** 0.72
        h = height * math.sin(math.pi * t**0.78) ** 0.82
        c, sn = math.cos(angle), math.sin(angle)
        x = w * math.copysign(abs(c) ** 0.82, c) * 1.006
        return Vector((x, y, deck.height(0, y) - 0.03 + h * abs(sn) ** 0.95 * 1.006 + 0.002))

    for k, (y, a0, a1) in enumerate(((0.46, 1.16, 1.98), (0.40, 1.32, 1.82))):
        arc = [on_glass(y, a0 + (a1 - a0) * i / 6) for i in range(7)]
        m.tube(f"hud{k}", ice, arc, 0.0042, m.seg(6, 4), chart=False)
    for s in (-1, 1):
        for k, (y, mat) in enumerate(((0.30, ice), (0.24, hot), (0.18, ice))):
            angle = math.pi / 2 - s * 0.82
            m.tube(f"panel{s}.{k}", mat, [on_glass(y, angle), on_glass(y + 0.035, angle)], 0.0065, 4, chart=False)


def thorax(m, deck):
    """Layered armour round the canopy, open trenches down both sides and the tail deck."""
    canopy_loft(m, "canopy", glass, carbon, alloy, deck, -0.70, 0.86, 0.305, 0.285)
    instruments(m, deck, -0.70, 0.86, 0.305, 0.285)
    for s in (-1, 1):
        flip = lambda pts, s=s: [(u * s, y) for u, y in pts]
        pl(m, f"coaming{s}", ceramic, deck, flip([(0.60, -0.82), (0.99, -0.95), (0.99, -0.22), (0.72, 0.12), (0.60, -0.10)]), lift=0.024)
        pl(m, f"collar{s}", ceramic, deck, flip([(0.62, 0.02), (0.99, -0.12), (0.99, 0.78), (0.62, 0.70)]), lift=0.018)
        pl(m, f"rail{s}", carbon, deck, flip([(0.60, -0.02), (0.70, -0.02), (0.70, 0.60), (0.60, 0.66)]), lift=0.040, thick=0.03, gap=0.01)
        pl(m, f"flankaft{s}", paint, deck, flip([(0.62, -1.56), (0.99, -1.60), (0.99, -1.02), (0.62, -0.90)]), lift=0.012)
        pl(m, f"haunch{s}", ceramic, deck, flip([(0.62, -2.50), (0.99, -2.50), (0.99, -1.66), (0.62, -1.62)]), lift=0.010)
        rivets(m, f"collar{s}.bolt", deck, flip([(0.72, 0.12), (0.90, 0.10), (0.90, 0.64), (0.72, 0.60)]), 0.018)
        # The side plates that hang below the chine.
        side = thorax_side(s)
        pl(m, f"cheek{s}", ceramic, side, [(-0.9, -0.75), (0.9, -0.62), (0.9, 0.44), (-0.9, 0.62)], lift=0.004, thick=0.045)
        pl(m, f"cheekfoot{s}", paint, side, [(-0.9, -0.70), (-0.45, -0.66), (-0.45, 0.50), (-0.9, 0.56)], lift=0.022, thick=0.026, gap=0)
        pl(m, f"hip{s}", ceramic, side, [(-0.9, -2.35), (0.8, -2.35), (0.8, -1.35), (-0.9, -1.15)], lift=0.004, thick=0.045)
        if m.lod < 2:
            for i in range(m.seg(8, 4)):
                y = -1.10 + i * 0.30 / m.seg(8, 4)
                w = chine(y)[0]
                m.box(f"gill{s}", steel, (s * w * 0.90, y, -0.09), (0.07, 0.022, 0.17), yaw=0.45 * s, chart=False)
        trench(m, deck, s)

    # Behind the glass: a faceted pronotum ridge with louvres, down to the tail deck.
    sections = []
    for y, wide, tall in ((-0.55, 0.23, 0.17), (-0.90, 0.25, 0.20), (-1.36, 0.18, 0.11), (-1.60, 0.10, 0.02)):
        z = deck.height(0, y) - 0.02
        sections.append([Vector((-wide, y, z)), Vector((-wide * 0.5, y, z + tall)), Vector((wide * 0.5, y, z + tall)), Vector((wide, y, z))])
    m.rings("spine", ceramic, sections, bevel=EDGE, angle=0.3, crisp=True)
    if m.lod < 2:
        for i in range(5):
            y = -0.98 - i * 0.075
            z = deck.height(0, y) - 0.02 + interp(y, (-1.36, -0.90), (0.11, 0.20))
            m.box("spine.louvre", carbon, (0, y, z + 0.004), (0.17, 0.038, 0.022), pitch=-0.3, bevel=0.004, chart=False)
        for s in (-1, 1):
            blade(m, f"spineled{s}", deck, 0.42, -1.55, -0.80, s, drop=-0.014, thick=0.012, proud=0.004)

    # A clean sloped deck for the big number.
    pl(m, "taildeck", ceramic, deck, [(-0.55, -2.50), (0.55, -2.50), (0.60, -1.74), (0.25, -1.64), (-0.25, -1.64), (-0.60, -1.74)], lift=0.018)


def thorax_side(s):
    rows = []
    for y in (-2.45, -1.85, -0.90, 0.10, 0.66):
        w, edge = chine(y)
        top, low = edge - 0.035, floor_at(y) + 0.10
        rows.append((y, (top + low) / 2, (top - low) / 2, [w * 0.93 - 0.015, w + 0.012]))
    return Shell((-1, 1), rows, side=s, flat=False)


def trench(m, deck, s):
    """The open bay along each side of the canopy, down to its machinery."""
    def deep(y, lift):
        return deck.height(deck.a(0.93 * s, y), y) - lift

    machinery(m, f"bay{s}", 0.455 * s, -1.62, 0.44 if m.lod == 0 else -0.6, lambda y: deep(y, 0.17), 140 + s, 0.09)
    if m.lod == 2:
        return
    heatsink(m, f"bay{s}.sink", 0.53 * s, -1.50, deep(-1.2, 0.09), 8, 0.05, (0.07, 0.02, 0.07))
    for k, (x, lift, r) in enumerate(((0.45, 0.09, 0.028), (0.53, 0.12, 0.017), (0.40, 0.13, 0.012))[: 3 if m.lod == 0 else 2]):
        ys = np.linspace(-1.70, 0.50, 9)
        run = [(s * min(x, chine(y)[0] * (x + 0.06)) + 0.012 * s * math.sin(i * 1.9 + k), y, deep(y, lift)) for i, y in enumerate(ys)]
        m.tube(f"trench{s}.pipe{k}", (alloy, steel, alloy)[k], run, r, m.seg(10, 4), samples=4, chart=False)
        if m.lod == 0:
            for i in range(8):
                y = -1.60 + i * 0.26 + k * 0.04
                p = Vector((s * min(x, chine(y)[0] * (x + 0.06)), y, deep(y, lift)))
                m.lathe(f"trench{s}.band", steel, p, (0, 1, 0), [(0, r * 1.4), (0.022, r * 1.4)], 14, caps=True, chart=False)
    cables(
        m,
        f"loom{s}.",
        [
            [(0.50 * s, -1.68, 0.20), (0.56 * s, -1.05, 0.21), (0.45 * s, -0.45, 0.14), (0.54 * s, 0.10, 0.18), (0.40 * s, 0.55, 0.14)],
            [(0.44 * s, -1.66, 0.14), (0.40 * s, -1.00, 0.19), (0.57 * s, -0.55, 0.17), (0.43 * s, 0.05, 0.12), (0.37 * s, 0.55, 0.18)],
        ],
        r=0.015,
    ) if m.lod == 0 else None


# The blades and their arms -----------------------------------------------------------------------


def claw(m, deck, s):
    top = claw_shell(s)
    outer, inner = claw_wall(s), claw_wall(s, inner=True)
    name = f"claw{s}"
    v = lambda x, y, z: Vector((x * s, y, z))
    sections = []
    for y in sorted({*top.y, 0.0, 0.90, 1.85, 2.90}) if m.lod < 2 else (top.y[0], 1.05, 1.95, 2.60, top.y[-1]):
        c, w = interp(y, top.y, top.c), interp(y, top.y, top.w)
        ring = [v(top.a(u, y), y, top.height(top.a(u, y), y) - 0.046) for u in CLAW_U]
        low = interp(y, outer.y, [a - b for a, b in zip(outer.c, outer.w)])
        out = w - min(0.045, w * 0.4)
        # The keel is waisted, so that the armoured walls stand proud over a shadowed foot.
        ring += [v(c + out, y, low + 0.03), v(c + w * 0.42, y, low - 0.045), v(c - w * 0.42, y, low - 0.045), v(c - out, y, low + 0.03)]
        sections.append(ring)
    m.rings(name + ".core", carbon, sections, bevel=EDGE, angle=0.35, crisp=True)

    def on_top(label, mat, outline, **options):
        pl(m, f"{name}.{label}", mat, top, outline, **options)

    on_top("point", paint, [(-0.98, 2.66), (0.98, 2.54), (0.9, 3.33), (-0.9, 3.33)], lift=0.008, gap=0.012)
    on_top("blade", ceramic, [(-0.98, 1.68), (0.98, 1.60), (0.98, 2.48), (-0.98, 2.60)])
    # The elbow's cap, in solid livery: what the pilot behind sees of the foreleg.
    on_top("cap", paint, [(-0.98, 0.80), (0.98, 0.68), (0.98, 1.52), (-0.98, 1.62)], lift=0.014)
    on_top("femur", ceramic, [(-0.98, 0.26), (0.98, 0.16), (0.98, 0.58), (-0.98, 0.70)])
    on_top("root", carbon, [(-0.98, -0.24), (0.98, -0.24), (0.98, 0.08), (-0.98, 0.18)])
    on_top("crest", carbon, [(-0.22, 0.98), (0.26, 0.94), (0.16, 1.40), (-0.12, 1.44)], lift=0.042, thick=0.04)
    if m.lod < 2:
        on_top("hatch", carbon, [(-0.50, 0.34), (0.40, 0.29), (0.40, 0.52), (-0.50, 0.58)], lift=0.022, thick=0.026)
    on_top("tipcap", ceramic, [(-0.45, 2.78), (0.45, 2.72), (0.2, 3.06), (-0.2, 3.06)], lift=0.026, thick=0.028)
    # One short light across the foot of the elbow, facing aft.
    a, b = top.a(-0.8, 0.745), top.a(0.8, 0.645)
    m.tube(f"{name}.elbowled", ice, [top.point(a, 0.745, 0.008), top.point(b, 0.645, 0.008)], 0.016, m.seg(8, 4), chart=False)
    vents(m, f"{name}.vent", top, top.a(0.56, 1.76), 1.74, 5, 0.085, (0.13, 0.034), yaw=-0.3 * s)
    rivets(m, f"{name}.bolt", top, [(-0.78, 1.74), (0.78, 1.68), (-0.78, 2.46), (0.78, 2.36), (-0.80, 0.34), (0.80, 0.25), (-0.80, 0.92), (0.80, 0.80), (-0.80, 1.46), (0.80, 1.38)], 0.014)

    def wall(label, mat, shell, outline, **options):
        pl(m, f"{name}.{label}", mat, shell, outline, lift=options.pop("lift", 0.003), thick=options.pop("thick", 0.045), **options)

    # Outboard: the long plate that carries the number, a lit sill and louvres aft.
    wall("flank", ceramic, outer, [(-0.62, 0.02), (0.98, -0.04), (0.98, 1.14), (-0.62, 1.20)])
    wall("flankfore", paint, outer, [(-0.6, 1.26), (0.98, 1.20), (0.98, 2.54), (-0.6, 2.46)])
    wall("flanktip", ceramic, outer, [(-0.9, 2.52), (0.98, 2.62), (0.6, 3.28), (-0.6, 3.20)], gap=0.012)
    wall("flankaft", carbon, outer, [(-0.55, -0.26), (0.98, -0.26), (0.98, -0.08), (-0.55, -0.02)])
    if m.lod < 2:
        wall("sill", carbon, outer, [(-0.98, -0.10), (-0.72, -0.10), (-0.72, 2.36), (-0.98, 2.30)], lift=-0.006)
    # Inboard: armour over an open slot with a ram in it.
    wall("inner", ceramic, inner, [(-0.2, 1.52), (0.98, 1.40), (0.98, 2.56), (-0.2, 2.46)])
    wall("innertip", ceramic, inner, [(-0.6, 2.68), (0.98, 2.68), (0.6, 3.22), (-0.3, 3.18)], gap=0.012)
    wall("innerbrow", ceramic, inner, [(0.42, -0.12), (0.98, -0.12), (0.98, 1.32), (0.42, 1.38)])
    wall("innerfoot", carbon, inner, [(-0.98, -0.12), (-0.55, -0.12), (-0.55, 1.45), (-0.98, 1.45)])
    if m.lod < 2:
        x_in = lambda y: interp(y, top.y, [c - w for c, w in zip(top.c, top.w)])
        low = lambda y: interp(y, inner.y, [a - b for a, b in zip(inner.c, inner.w)])
        for k, (z, r) in enumerate(((0.12, 0.034), (0.05, 0.022))[: 2 if m.lod == 0 else 1]):
            run = [v(x_in(y) + 0.012, y, low(y) + z) for y in (-0.22, 0.45, 1.05, 1.50)]
            m.tube(f"{name}.ram{k}", (alloy, steel)[k], run, r, m.seg(10, 4), samples=4, chart=False)
        for i in range(m.seg(8, 4)):
            y = -0.05 + i * 1.45 / m.seg(8, 4)
            m.box(f"{name}.clip", steel, v(x_in(y) + 0.03, y, low(y) + 0.09), (0.05, 0.032, 0.15), chart=False)
    # The light: a long strip under the outboard chine and one inside the hook of the tip.
    blade(m, f"{name}.led", top, 1.0, 1.55, 3.22, s, drop=0.052, thick=0.028, proud=0.0)
    if m.lod < 2:
        blade(m, f"{name}.ledin", top, -1.0, 1.75, 3.10, s, drop=0.050, thick=0.016, proud=-0.010)
    # Spines along the inner edge, raked toward the tip as on the insect's forelimb.
    for i in range(7 if m.lod < 2 else 4):
        y = 0.40 + i * 1.90 / (7 if m.lod < 2 else 4)
        reach = 0.20 - 0.013 * i
        edge = lambda yy: interp(yy, top.y, [c - w for c, w in zip(top.c, top.w)])
        z = interp(y, top.y, [h[0] for h in top.h]) - 0.05
        rise = 0.10 - 0.008 * i
        foot = [(edge(y) + 0.03, y), (edge(y) - reach, y + 0.21), (edge(y + 0.19) + 0.03, y + 0.19)]
        m.rings(f"{name}.spine{i}", alloy, [[v(x, yy, z + dz + (rise if k == 1 else 0)) for k, (x, yy) in enumerate(foot)] for dz in (-0.026, 0.016)], bevel=0.006, angle=0.4, crisp=True)
        if m.lod == 0:
            a, b = v(edge(y) - reach * 0.45, y + 0.125, z + rise * 0.55 + 0.02), v(edge(y) - reach * 0.9, y + 0.198, z + rise * 0.93 + 0.02)
            m.tube(f"{name}.spineled", ice, [a, b], 0.008, 6, chart=False)

    # The knee: a big pivot on top of the joint, with the rams that fold the blade.
    at = v(1.80, -0.34, 0.13)
    axis = Vector((0.18 * s, 0, 1)).normalized()
    n = m.seg(36, 8 if m.lod < 2 else 6)
    m.lathe(f"knee{s}.drum", carbon, at, axis, [(-0.28, 0.20), (0.03, 0.21), (0.07, 0.19)], n, caps=True, bevel=0.01)
    if m.lod < 2:
        m.lathe(f"knee{s}.ring", alloy, at, axis, [(0.06, 0.175), (0.098, 0.168), (0.105, 0.13), (0.075, 0.12)], n, chart=False)
        m.lathe(f"knee{s}.cap", steel, at, axis, [(0.07, 0.115), (0.125, 0.095), (0.14, 0.05)], m.seg(8, 6), caps=True, bevel=0.006, chart=False)
        m.lathe(f"knee{s}.lamp", ice, at, axis, [(0.138, 0.042), (0.148, 0.032)], n, caps=True, chart=False)
    if m.lod == 0:
        for i in range(10):
            a = i * math.tau / 10
            m.bolt(f"knee{s}.bolt", alloy, at + Vector((math.cos(a) * 0.148, math.sin(a) * 0.148, 0.103)), axis, r=0.012, h=0.008)
    # Each ram ends in a clevis block, clear of the nacelle beside it.
    for k, (a, b) in enumerate((((1.56, -0.56, 0.05), (1.62, 0.04, 0.10)), ((1.74, -0.56, -0.19), (1.80, 0.02, -0.19)))):
        strut(m, f"knee{s}.ram{k}", v(*a), v(*b), 0.034)
        if m.lod < 2:
            for end, at_ in enumerate((a, b)):
                m.box(f"knee{s}.clevis{k}{end}", carbon, v(*at_), (0.085, 0.075, 0.085), bevel=0.012, chart=False)
    fairing = []
    for y, inner, out, low, top in ((-0.70, 1.72, 1.96, 0.10, 0.16), (-0.52, 1.64, 2.08, 0.06, 0.34), (-0.30, 1.68, 2.04, 0.20, 0.37), (-0.16, 1.74, 1.98, 0.20, 0.26)):
        mid, half = (inner + out) / 2, (out - inner) / 2
        fairing.append([v(mid - half, y, low), v(mid + half, y, low), v(mid + half * 0.55, y, top), v(mid - half * 0.55, y, top)])
    m.rings(f"knee{s}.fairing", paint, fairing, bevel=EDGE, angle=0.35, crisp=True)
    if m.lod < 2:
        m.box(f"knee{s}.joint", carbon, v(1.86, -0.715, 0.11), (0.27, 0.05, 0.10), bevel=0.01, chart=False)
        m.box(f"knee{s}.rearled", ice, v(1.86, -0.742, 0.115), (0.19, 0.008, 0.022), chart=False)
    m.box(f"knee{s}.axle", steel, v(1.62, -0.36, -0.05), (0.58, 0.14, 0.14), bevel=0.02, chart=False)
    m.box(f"knee{s}.case", carbon, v(1.80, -0.36, -0.15), (0.32, 0.28, 0.12), bevel=0.02, chart=False)
    arm(m, deck, s)


def arm(m, deck, s):
    """The folded forearm from the thorax out to the blade: an armoured link, a ram and lines."""
    v = lambda x, y, z: Vector((x * s, y, z))
    name = f"arm{s}"
    slab(m, name + ".link", carbon, [v(0.46, -0.05, 0.13), v(1.58, 0.40, 0.27), v(1.58, 0.80, 0.34), v(0.46, 0.36, 0.11)], 0.13, EDGE)
    slab(m, name + ".plate", ceramic, [v(0.56, 0.05, 0.175), v(1.24, 0.33, 0.260), v(1.24, 0.66, 0.295), v(0.56, 0.32, 0.160)], 0.04, EDGE)
    slab(m, name + ".cuff", paint, [v(1.30, 0.34, 0.272), v(1.60, 0.46, 0.312), v(1.60, 0.82, 0.368), v(1.30, 0.70, 0.328)], 0.06, EDGE)
    for k, (a, b) in enumerate((((0.40, 0.64, 0.02), (1.58, 1.02, 0.36)), ((0.45, -0.34, -0.02), (1.60, 0.20, 0.06)))):
        strut(m, f"{name}.ram{k}", v(*a), v(*b), 0.052)
    for k, at in enumerate((v(0.52, 0.14, 0.175), v(1.44, 0.58, 0.32))[: 0 if m.lod else 2]):
        hexes(m, f"{name}.pin{k}", alloy, at, (0, 0, 1), [(-0.02, 0.085), (0.04, 0.076), (0.058, 0.04)], m.seg(16, 6), bevel=0.005, chart=False)
    if m.lod == 0:
        cables(m, name + ".loom", [[v(0.45, 0.45, 0.04), v(0.90, 0.60, -0.02), v(1.30, 0.76, 0.10), v(1.58, 0.90, 0.20)], [v(0.46, 0.20, 0.0), v(0.96, 0.24, -0.08), v(1.56, 0.56, 0.08)]], r=0.022)


# The engines, wings and tail ---------------------------------------------------------------------


def nozzle(m, name, x, z, back, r, flat=0.66):
    """A deep thruster, pressed flat so that it never reads as a round disc from behind: a dim
    ring of light round a dark spike, with vanes across it."""
    n = m.seg(36, 9)
    at, ahead = (x, back, z), (0, 1, 0)
    first = len(m.parts)
    m.lathe(name + ".cowl", carbon, at, ahead, [(0.68, r * 1.06), (0.42, r * 1.16), (0.20, r * 1.12), (0.12, r * 1.02)], n)
    m.lathe(name + ".lip", alloy, at, ahead, [(0.11, r * 1.04), (0.02, r * 1.07), (0.01, r * 0.95), (0.09, r * 0.89)], n, chart=False)
    if m.lod == 2:
        # From far off only the ring of light is left, and it has to stay lit.
        m.lathe(name + ".glow", ice, at, ahead, [(0.07, r * 0.68), (0.07, r * 0.56)], n, chart=False)
    else:
        m.lathe(name + ".throat", carbon, at, ahead, [(0.09, r * 0.89), (0.10, r * 0.78), (0.24, r * 0.68), (0.34, r * 0.60)], n, chart=False)
        m.lathe(name + ".glow", ice, at, ahead, [(0.22, r * 0.69), (0.215, r * 0.62)], n, chart=False)
        m.lathe(name + ".core", steel, at, ahead, [(0.30, r * 0.62), (0.30, r * 0.30)], n, chart=False)
        m.lathe(name + ".spike", steel, at, ahead, [(0.34, r * 0.34), (0.20, r * 0.30), (0.06, r * 0.16), (-0.01, r * 0.02)], m.seg(12, 6), chart=False)
        for i in range(m.seg(8, 6)):
            a = (i + 0.5) * math.tau / m.seg(8, 6)
            side = Vector((math.cos(a) * 0.011, 0, -math.sin(a) * 0.011))
            p = lambda d, k: Vector((x + math.sin(a) * r * k, back + d, z + math.cos(a) * r * k))
            m.rings(name + ".vane", steel, [[p(0.11, k) - side, p(0.11, k) + side, p(0.21, k) + side, p(0.21, k) - side] for k in (0.30, 0.86)], chart=False, crisp=True)
    for part in m.parts[first:]:
        part.v[:, 2] = z + (part.v[:, 2] - z) * flat


def jaws(m, s):
    """Upper and lower armour jaws that overhang the mouth: a pinched hexagon in outline. Each
    facet is a plate of its own, so that no plate's underside can share another's texels."""
    name = f"pod{s}"
    v = lambda x, y, z: Vector((x * s, y, z))
    # (y, half width, crest above the axis)
    stations = ((-2.30, 0.31, 0.245), (-2.72, 0.31, 0.255), (-3.08, 0.19, 0.185))
    for label, way, mat in (("jawup", 1, paint), ("jawlow", -1, carbon)):
        for facet, edge in (("in", -1), ("top", 0), ("out", 1)):
            sections = []
            for y, half, crest in stations:
                if facet == "top":
                    a, b = (POD_X - half * 0.52, crest), (POD_X + half * 0.52, crest)
                else:
                    a, b = (POD_X + edge * half * 0.56, crest - 0.004), (POD_X + edge * half, 0.075)
                ring = [v(a[0], y, POD_Z + way * a[1]), v(b[0], y, POD_Z + way * b[1])]
                ring += [v(b[0], y, POD_Z + way * (b[1] - 0.045)), v(a[0], y, POD_Z + way * (a[1] - 0.045))]
                sections.append(ring)
            m.rings(f"{name}.{label}.{facet}", mat, sections, bevel=0.008, angle=0.45, crisp=True)
    m.box(f"{name}.tailbar", hot, v(POD_X, -2.97, POD_Z + 0.230), (0.15, 0.05, 0.018), pitch=0.2, chart=False)


def nacelle(m, s):
    pod = pod_shell(s)
    wall = pod_wall(s)
    name = f"pod{s}"
    v = lambda x, y, z: Vector((x * s, y, z))
    sections = []
    for y, c, w, _ in POD:
        ring = [v(pod.a(u, y), y, pod.height(pod.a(u, y), y) - 0.045) for u in POD_U]
        low = -0.34 if -2.2 < y < -0.6 else -0.28
        ring += [v(c + w - 0.035, y, -0.21), v(c + w * 0.5, y, low), v(c - w * 0.5, y, low), v(c - w + 0.02, y, -0.19)]
        sections.append(ring)
    m.rings(name + ".core", carbon, sections, caps=True, bevel=EDGE, angle=0.35, crisp=True)

    def top(label, mat, outline, **options):
        pl(m, f"{name}.{label}", mat, pod, outline, **options)

    top("brow", carbon, [(-0.98, -0.92), (0.98, -0.80), (0.98, -0.50), (-0.98, -0.50)], lift=0.014)
    top("mid", ceramic, [(-0.98, -1.66), (0.98, -1.56), (0.98, -0.83), (-0.98, -0.96)])
    top("rear", paint, [(-0.98, -2.40), (0.98, -2.40), (0.98, -1.61), (-0.98, -1.72)], lift=0.010)
    if m.lod < 2:
        top("door", carbon, [(-0.36, -1.44), (0.36, -1.40), (0.36, -1.02), (-0.36, -1.06)], lift=0.026, thick=0.028)
    vents(m, f"{name}.vent", pod, pod.a(0.0, -2.22), -2.22, 4, 0.085, (0.18, 0.034), yaw=0.12 * s)
    rivets(m, f"{name}.bolt", pod, [(-0.82, -1.56), (0.82, -1.46), (-0.82, -1.05), (0.82, -0.94)], 0.008)

    def side(label, mat, outline, **options):
        pl(m, f"{name}.{label}", mat, wall, outline, lift=options.pop("lift", 0.003), thick=options.pop("thick", 0.045), **options)

    # The lettered skirts stop below the light strip, which has a groove of its own along the chine.
    side("skirt", ceramic, [(-0.55, -2.38), (0.56, -2.38), (0.56, -1.40), (-0.55, -1.22)])
    side("skirtfore", ceramic, [(-0.55, -1.16), (0.56, -1.34), (0.56, -0.52), (-0.55, -0.52)])
    if m.lod < 2:
        side("groove", carbon, [(0.64, -2.38), (0.99, -2.38), (0.99, -0.52), (0.64, -0.52)], lift=-0.012)
        side("sill", carbon, [(-0.98, -2.36), (-0.62, -2.36), (-0.62, -0.55), (-0.98, -0.55)], lift=-0.004)
    for i in range(m.seg(4, 2)):
        y = -2.24 + i * 1.64 / m.seg(4, 2)
        m.box(f"{name}.led", ice, v(wall.height(0.0, y) + 0.002, y + 0.16, pod.heights(y + 0.16)[-1] - 0.058), (0.012, 0.30, 0.018), chart=False)

    intake(m, f"intake{s}", POD_X, -0.60, -0.05, 0.17, 0.10, s)
    nozzle(m, f"engine{s}", POD_X * s, POD_Z, MOUTH_Y, 0.228)
    jaws(m, s)


def wing(m, s):
    """The gull wing: up from the thorax to a crest and down on to the nacelle, open underneath."""
    shell = Shell(WING_U, list(zip(WING.y, WING.c, WING.w, WING.h)), side=s)
    name = f"wing{s}"
    v = lambda x, y, z: Vector((x * s, y, z))
    sections = []
    for x, z, back, front, thick in ((0.42, 0.20, -2.02, -0.55, 0.11), (0.70, 0.385, -2.18, -0.66, 0.095), (0.98, 0.25, -2.30, -0.84, 0.09)):
        sections.append([v(x, back, z - 0.04), v(x, front, z - 0.04), v(x, front - 0.12, z - thick - 0.02), v(x, back + 0.08, z - thick - 0.02)])
    m.rings(name + ".core", carbon, sections, bevel=EDGE, angle=0.35, crisp=True)
    pl(m, name + ".lead", paint, shell, [(-0.99, -0.78), (0.03, -0.92), (0.99, -1.10), (0.99, -0.90), (0.03, -0.70), (-0.99, -0.56)], thick=0.045)
    pl(m, name + ".skin", ceramic, shell, [(-0.99, -1.66), (0.03, -1.82), (0.99, -1.96), (0.99, -1.13), (0.03, -0.95), (-0.99, -0.81)], thick=0.045)
    pl(m, name + ".trail", ceramic, shell, [(-0.99, -1.96), (0.03, -2.18), (0.99, -2.30), (0.99, -1.99), (0.03, -1.85), (-0.99, -1.69)], thick=0.045)
    pl(m, name + ".tab", carbon, shell, [(0.16, -2.02), (0.80, -2.08), (0.80, -2.20), (0.16, -2.14)], lift=0.024, thick=0.028)
    rivets(m, name + ".bolt", shell, [(-0.80, -0.92), (-0.80, -1.56), (0.80, -1.20), (0.80, -1.86)], 0.008)
    if m.lod < 2:
        a = shell.a(-0.55, -1.86)
        p, q = shell.point(a, -1.86, 0.0), shell.point(shell.a(-0.55, -1.50), -1.50, 0.0)
        m.rings(f"{name}.strake", alloy, [[p + Vector((-0.012 * s, 0, 0)), p + Vector((0.012 * s, 0, 0)), p + Vector((0, 0, 0.055))], [q + Vector((-0.012 * s, 0, 0)), q + Vector((0.012 * s, 0, 0)), q + Vector((0, 0, 0.012))]], chart=False, crisp=True)
    # Kept at every level, so that the lamp does not go out as the ship draws away.
    m.tube(name + ".lamp", hot, [v(0.76, -2.215, 0.385), v(0.93, -2.285, 0.295)], 0.012 if m.lod < 2 else 0.018, m.seg(8, 3), chart=False)
    # The wing root, its pivots and the lines that cross under it.
    for k, y in enumerate((-0.82, -1.50)):
        strut(m, f"{name}.stay{k}", v(0.44, y - 0.20, -0.07), v(0.70, y, 0.27), 0.034)
        strut(m, f"{name}.brace{k}", v(0.70, y - 0.12, 0.27), v(0.80, y - 0.34, -0.02), 0.030)
    if m.lod == 0:
        cables(m, name + ".loom", [[v(0.48, -1.0, 0.02), v(0.62, -1.16, -0.05), v(0.72, -1.26, -0.04), v(0.80, -1.36, -0.02)], [v(0.48, -1.7, 0.04), v(0.64, -1.86, -0.08), v(0.80, -1.8, -0.06)]], r=0.020)


def cover(m, deck, s):
    """A folded wing cover: a long leaf of armour lying over the hip and running out past the tail."""
    v = lambda x, y, z: Vector((x * s, y, z))
    name = f"cover{s}"
    slab(m, name + ".blade", ceramic, [v(0.40, -1.50, 0.415), v(0.57, -1.56, 0.385), v(0.55, -2.50, 0.335), v(0.38, -2.92, 0.365), v(0.31, -2.36, 0.375)], 0.035, EDGE)
    slab(m, name + ".band", paint, [v(0.395, -2.06, 0.398), v(0.555, -2.14, 0.372), v(0.54, -2.36, 0.362), v(0.375, -2.28, 0.386)], 0.025, EDGE * 0.6)
    slab(m, name + ".root", carbon, [v(0.34, -1.20, 0.41), v(0.56, -1.30, 0.38), v(0.57, -1.62, 0.38), v(0.36, -1.56, 0.415)], 0.07, EDGE)
    for k, y in enumerate((-1.75, -2.28)):
        strut(m, f"{name}.post{k}", v(0.36, y - 0.1, 0.20), v(0.45, y, 0.305), 0.022)


def tail_fin(m, s):
    """One of a pair of low blade fins on the wing covers, canted outward and numbered outside.
    Between them the tail deck and the road ahead stay clear."""
    base, height, thick, x, tilt = 0.34, 0.76, 0.044, 0.55, 0.09
    back, front, tip_back, tip_front = -2.66, -1.86, -3.02, -2.54
    name = f"keelfin{s}"

    def at(u, t):
        a = back + (tip_back - back) * u
        b = front + (tip_front - front) * u
        return a + (b - a) * t, base + (height - base) * u

    fins(m, name + ".spar", [at(0, -0.02), at(1.0, 0.0), at(1.0, 1.0), at(0, 1.03)], x, base, s, tilt, thick * 0.55, carbon)
    for part, mat, u0, u1 in (("panel", ceramic, 0.12, 0.76), ("tip", paint, 0.78, 1.0)):
        fins(m, f"{name}.{part}", [at(u0, 0.03), at(u1, 0.03), at(u1, 0.97), at(u0, 0.97)], x, base, s, tilt, thick, mat, crisp=True)
    fins(m, name + ".shoe", [at(-0.04, -0.04), at(0.12, -0.02), at(0.10, 1.0), at(-0.04, 1.08)], x, base, s, tilt, thick * 2.4, carbon, crisp=True)
    y, z = at(1.0, 0.5)
    m.box(name + ".lamp", hot, ((x + tilt * (z - base)) * s, y, z + 0.010), (0.022, 0.12, 0.016), chart=False)


def stern(m, deck):
    w, _ = chine(-2.50)
    x, y, z, wide, tall = EXHAUSTS[2]
    rear = [(w * 0.92, -0.10), (w * 0.6, floor_at(-2.5)), (-w * 0.6, floor_at(-2.5)), (-w * 0.92, -0.10)]
    top = [(u * w, deck.height(u * w, -2.50) - 0.045) for u in DECK_U]
    stadium_exhaust(m, "stern", (x, y, z), wide, tall, [(a, -2.50, b) for a, b in [*top, *rear]], (0.48, 0.16, -0.02))


def tidy(m):
    """Drop the slivers that bevelling leaves where a chamfer runs out, which shade black, and
    turn out any closed part that the normal recalculation left inside out (long thin sills)."""
    for part in m.parts:
        _, area = face_normals(part.v, part.t)
        keep = area > 2e-9
        part.t, part.bevel = part.t[keep], part.bevel[keep]
        welded = np.unique(np.round(part.v, 5), axis=0, return_inverse=True)[1].ravel()[part.t]
        edges = np.sort(np.concatenate([welded[:, [0, 1]], welded[:, [1, 2]], welded[:, [2, 0]]]), axis=1)
        closed = (np.unique(edges, axis=0, return_counts=True)[1] == 2).all()
        v = part.v[part.t]
        if closed and np.einsum("ij,ij->", v[:, 0], np.cross(v[:, 1], v[:, 2])) < 0:
            part.t = part.t[:, ::-1].copy()


def mantis(lod=0):
    m = Model(lod)
    deck = deck_shell()
    body(m, deck)
    neck(m, deck)
    head(m, deck)
    thorax(m, deck)
    for s in (-1, 1):
        claw(m, deck, s)
        nacelle(m, s)
        wing(m, s)
        cover(m, deck, s)
        tail_fin(m, s)
    stern(m, deck)
    pads = [(POD_X, -0.9, -0.33), (-POD_X, -0.9, -0.33), (POD_X, -1.9, -0.33), (-POD_X, -1.9, -0.33), (0, -1.3, -0.37), (0, 0.3, -0.33)]
    emitters(m, pads[: (6, 4, 2)[lod]], 0.17)
    tidy(m)
    # A stray sliver stops `tidy` from seeing the starboard blade core as closed.
    for part in m.parts:
        if part.name == "claw1.core":
            outward(part)
    return m
