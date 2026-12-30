"""The Kestrel: a long faceted blade with armoured shoulders, after the cover art.

Blender space: +X right, +Y forward, +Z up, metres. 3.65 wide and 6.40 long, the collision box.
The exhaust mouths here are the ones listed in src/view/vehicles.ts.
"""

import copy
import math

import numpy as np
from common import Model, Shell, interp, material, plate
from mathutils import Vector
from parts import blade, cables, canopy_loft, emitters, fins, heatsink, machinery, mirrored, slab, stadium_exhaust, strut, vents
from stratos import orient

ceramic = material("Ceramic", "e8e6e0", 0.15, 0.42)
paint = material("Livery", "ff3816", 0.25, 0.34)
carbon = material("Carbon", "1b212a", 0.55, 0.46)
alloy = material("Alloy", "8b949c", 0.9, 0.34)
steel = material("Steel", "404854", 0.8, 0.46)
glass = material("Visor", "0b141c", 0.6, 0.06)
ice = material("Ion", "62faff", 0.15, 0.2)
hot = material("Hot", "ff3210", 0.18, 0.25)
light = material("Light", "ccf4ff", 0.0, 0.18)

# Chamfer width: it has to catch a line of light without rounding the form.
EDGE = 0.012

DECK_U = (-1, -0.6, -0.22, 0, 0.22, 0.6, 1)
# (y, half width, heights at u = 0, .22, .6, 1)
DECK = [
    (-2.72, 0.60, [0.10, 0.10, 0.085, 0.035]),
    (-1.75, 0.74, [0.465, 0.465, 0.40, 0.29]),
    (-0.40, 0.80, [0.43, 0.43, 0.39, 0.33]),
    (0.45, 0.78, [0.415, 0.415, 0.39, 0.345]),
    (1.35, 0.69, [0.31, 0.31, 0.29, 0.26]),
    (1.75, 0.60, [0.235, 0.23, 0.195, 0.135]),
    (2.60, 0.34, [0.092, 0.086, 0.058, 0.015]),
    (3.66, 0.010, [-0.066, -0.069, -0.072, -0.078]),
]
# The near-upright flank that carries the number: (y, top z, bottom z, x at the bottom, x at the top)
FLANK = [
    (0.20, 0.335, -0.33, 0.965, 0.775),
    (0.45, 0.340, -0.33, 0.965, 0.775),
    (1.35, 0.270, -0.33, 0.935, 0.685),
    (1.75, 0.135, -0.25, 0.775, 0.595),
    (2.40, 0.035, -0.14, 0.500, 0.390),
]
POD_U = (-1, -0.45, 0.4, 1)
# (y, inner x, outer x, heights at the columns)
POD = [
    (-2.70, 0.80, 1.640, [0.14, 0.20, 0.19, 0.08]),
    (-2.12, 0.80, 1.790, [0.34, 0.45, 0.43, 0.23]),
    (-1.20, 0.82, 1.8245, [0.39, 0.545, 0.50, 0.27]),
    (-0.20, 0.86, 1.800, [0.37, 0.505, 0.455, 0.235]),
    (0.50, 0.91, 1.660, [0.31, 0.40, 0.36, 0.185]),
    (0.96, 0.94, 1.520, [0.245, 0.29, 0.265, 0.14]),
]
# Exhaust mouths: (x, y, z, width, height).
EXHAUSTS = [(-1.22, -2.74, -0.075, 0.54, 0.15), (1.22, -2.74, -0.075, 0.54, 0.15), (0, -2.74, -0.11, 0.98, 0.19)]


def rewind(part, toward):
    """`orient` for this hull: the game draws front sides only, and the texture layout stays put."""
    before = part.t.copy()
    orient(part, toward)
    part.turned = (part.t != before).any(axis=1)


def outward(part):
    """Turn a closed part the right way out. Blender guesses wrong on the deck's hollow section."""
    a, b, c = (part.v[part.t[:, i]] for i in range(3))
    if (a * np.cross(b, c)).sum() < 0:
        part.t = part.t[:, [0, 2, 1]]
        part.turned = np.ones(len(part.t), dtype=bool)


def deck_shell():
    return Shell(DECK_U, [(y, 0, w, mirrored(h)) for y, w, h in DECK])


def flank_shell(s):
    rows = [(y, (top + low) / 2, (top - low) / 2, [bottom, up]) for y, top, low, bottom, up in FLANK]
    return Shell((-1, 1), rows, side=s, flat=False)


def pod_shell(s):
    return Shell(POD_U, [(y, (i + o) / 2, (o - i) / 2, h) for y, i, o, h in POD], side=s)


def outer_shell(s):
    """The outer wall of a shoulder, nearly upright."""
    rows = []
    for y, _, out, h in POD:
        top, low = h[-1] + 0.004, -0.15
        rows.append((y, (top + low) / 2, (top - low) / 2, [out - 0.035, out]))
    return Shell((-1, 1), rows, side=s, flat=False)


def chine(y):
    """Half width and height of the deck's outer edge."""
    ys = [r[0] for r in DECK]
    return interp(y, ys, [r[1] for r in DECK]), interp(y, ys, [r[2][3] for r in DECK])


def floor_at(y):
    return interp(y, (-2.72, -2.0, -1.0, 0.8, 2.0, 2.9, 3.66), (-0.27, -0.32, -0.37, -0.36, -0.245, -0.16, -0.088))


def hull(m, deck):
    """The graphite body under the deck plates, with the flank cut-out and the shoulder trench."""
    ys = sorted({*deck.y, -2.50, -1.36, -1.34, 0.19, 0.21, 1.08, 1.12, 2.38, 2.42} - {-2.72})
    sections = []
    for y in ys:
        w, edge = chine(y)
        trench = -1.35 < y < 0.20
        cut = 1.10 < y < 2.40
        ring = []
        for u in DECK_U:
            a = u * w
            depth = 0.045 + (0.13 if trench and abs(u) == 1 else 0.035 if trench and abs(u) == 0.6 else 0)
            ring.append(Vector((a, y, deck.height(a, y) - depth)))
        floor = floor_at(y)
        low = min(edge - 0.075, floor + 0.17)
        side = 0.50 if cut else 0.93
        belly = 0.40 if cut else 0.66
        ring += [Vector((w * side, y, low)), Vector((w * belly, y, floor)), Vector((-w * belly, y, floor)), Vector((-w * side, y, low))]
        sections.append(ring)
    outward(m.rings("deck.core", carbon, sections, caps=True, bevel=EDGE, angle=0.35, crisp=True))


def keel(m, deck, s):
    """The dark lower blade of the nose and the machinery framed above it."""
    sections = []
    for y in (0.35, 1.05, 2.40, 2.95, 3.35):
        w, _ = chine(y)
        floor = floor_at(y)
        out = w * (1.02 if y < 2.6 else 0.9)
        high = floor + (0.085 if y < 3.2 else 0.02)
        sections.append(
            [
                Vector((s * out, y, high)),
                Vector((s * (out + 0.04), y, high - 0.035)),
                Vector((s * out * 0.62, y, floor - 0.035)),
                Vector((s * out * 0.45, y, floor + 0.02)),
            ]
        )
    m.rings(f"keel{s}", carbon, sections, bevel=EDGE, angle=0.35, crisp=True)
    if m.lod == 2:
        return

    def along(y, share, z):
        return (s * chine(y)[0] * share, y, floor_at(y) + z)

    for k, (share, z, r) in enumerate(((0.62, 0.075, 0.046), (0.77, 0.12, 0.028), (0.84, 0.062, 0.018), (0.68, 0.175, 0.02))):
        pipe = [along(y, share, z) for y in (0.95, 1.45, 1.95, 2.45)]
        m.tube(f"gut{s}.{k}", (steel, alloy, carbon, alloy)[k], pipe, r, m.seg(14, 6), samples=4, chart=False)
        if m.lod == 0:
            for y in (1.25, 1.68, 2.1):
                p = Vector(along(y, share, z))
                m.tube(f"gut{s}.{k}.clamp", steel, [p, p + Vector((0, 0.035, 0))], r * 1.4, 12, chart=False)
    for i in range(m.seg(7, 3)):
        y = 1.2 + i * 1.1 / m.seg(7, 3)
        a, b = Vector(along(y, 0.56, 0.02)), Vector(along(y + 0.06, 0.9, 0.165))
        strut(m, f"gutstrut{s}", a, b, 0.017)
    machinery(m, f"gutbox{s}", s * 0.40, 1.15, 2.0, lambda y: floor_at(y) + 0.05, 30 + s, 0.11)


def nose(m, deck):
    plate(m, "tip", paint, deck, [(0, 3.645), (0.99, 3.06), (0.99, 2.90), (0.5, 2.72), (0, 3.02), (-0.5, 2.72), (-0.99, 2.90), (-0.99, 3.06)], lift=0.008, thick=0.058, gap=0.014, bevel=EDGE, bolts=False, crisp=True)
    plate(m, "spear", ceramic, deck, [(-0.56, 1.77), (0.56, 1.77), (0.58, 2.66), (0, 2.99), (-0.58, 2.66)], thick=0.04, gap=0.016, bevel=EDGE, bolts=False, crisp=True)
    for s in (-1, 1):
        flip = lambda pts: [(u * s, y) for u, y in pts]
        # The orange border of the arrowhead, a layer above the white.
        plate(m, f"edge{s}", paint, deck, flip([(0.63, 1.74), (1.0, 1.52), (1.0, 2.86), (0.63, 2.66)]), lift=0.022, thick=0.05, gap=0.016, bevel=EDGE, bolts=False, crisp=True)
        plate(m, f"wing{s}", ceramic, deck, flip([(0.60, 0.42), (1.0, 0.42), (1.0, 1.48), (0.60, 1.72), (0.48, 1.34)]), lift=0.018, thick=0.045, gap=0.016, bevel=EDGE, bolts=False, crisp=True)
        plate(m, f"coam{s}", carbon, deck, flip([(0.46, -1.25), (0.58, -0.9), (0.58, 0.45), (0.45, 1.35), (0.30, 1.68), (0.34, 1.2), (0.47, 0.35), (0.47, -1.15)]), lift=0.03, thick=0.05, bevel=EDGE, bolts=False, crisp=True)
        plate(m, f"aft{s}", ceramic, deck, flip([(0.60, -1.34), (0.76, -1.34), (0.76, 0.40), (0.60, 0.40)]), lift=0.008, thick=0.035, gap=0.014, bevel=EDGE, bolts=False, crisp=True)
        plate(m, f"haunch{s}", paint, deck, flip([(0.62, -1.73), (1.0, -1.73), (1.0, -1.38), (0.62, -1.38)]), lift=0.022, thick=0.045, bevel=EDGE, bolts=False, crisp=True)
        plate(m, f"tailside{s}", paint, deck, flip([(0.66, -2.71), (1.0, -2.71), (1.0, -1.79), (0.72, -1.79)]), lift=0.012, thick=0.045, gap=0.016, bevel=EDGE, bolts=False, crisp=True)
        blade(m, f"head{s}", deck, 1.0, 1.72, 3.38, s, drop=0.052, thick=0.04, proud=0.026)
        vents(m, f"nosevent{s}", deck, deck.a(0.34 * s, 1.84), 1.80, 3, 0.07, (0.085, 0.03), yaw=0.45 * s)
        # Shallow intake scoops ahead of the canopy.
        slab(m, f"scoop{s}", carbon, [deck.point(a * s, y, 0.014) for a, y in ((0.30, 1.90), (0.44, 1.82), (0.40, 2.06), (0.29, 2.20))], 0.04, EDGE * 0.6)
    plate(m, "taildeck", ceramic, deck, [(-0.64, -2.69), (0.64, -2.69), (0.70, -1.78), (-0.70, -1.78)], lift=0.02, thick=0.05, gap=0.016, bevel=EDGE, bolts=False, crisp=True)
    # The sensor eye on the nose.
    if m.lod < 2:
        eye, up = deck.point(0, 2.40, 0.008), deck.normal(0, 2.40)
        m.lathe("eye.ring", alloy, eye, up, [(-0.01, 0.07), (0.012, 0.066), (0.016, 0.048), (0.004, 0.046)], m.seg(24, 8), chart=False)
        m.lathe("eye.glass", glass, eye, up, [(0.004, 0.046), (0.018, 0.03), (0.024, 0.004)], m.seg(24, 8), caps=True)


def flanks(m, deck):
    for s in (-1, 1):
        side = flank_shell(s)
        # The number's own panel.
        outline = [(-0.99, 0.22), (0.99, 0.22), (0.99, 1.45), (0.30, 1.98), (-0.20, 1.86), (-0.99, 1.14)]
        plate(m, f"panel07{s}", ceramic, side, outline, lift=0.006, thick=0.06, gap=0.014, bevel=EDGE, bolts=False, crisp=True)
        plate(m, f"panelfoot{s}", paint, side, [(-0.99, 0.24), (-0.68, 0.24), (-0.68, 1.04), (-0.99, 1.0)], lift=0.028, thick=0.03, gap=0, bevel=EDGE * 0.6, bolts=False, crisp=True)
        plate(m, f"chine{s}", carbon, side, [(0.55, 1.97), (0.99, 1.62), (0.99, 2.40), (0.3, 2.34)], lift=0.004, thick=0.05, bevel=EDGE, bolts=False, crisp=True)
        if m.lod == 0:
            for a, y in ((0.8, 0.34), (-0.8, 0.34), (0.8, 1.35)):
                m.bolt(f"panel07{s}.bolt", steel, side.point(a, y, 0.006), side.normal(a, y), r=0.01, h=0.002)


def canopy(m, deck):
    canopy_loft(m, "canopy", glass, carbon, alloy, deck, -1.38, 1.74, 0.415, 0.275)
    # A faceted spine runs from the back of the glass to the tail deck.
    sections = []
    for y, wide, tall in ((-0.95, 0.30, 0.17), (-1.35, 0.30, 0.19), (-1.80, 0.22, 0.10), (-2.02, 0.12, 0.02)):
        z = deck.height(0, y) - 0.02
        sections.append(
            [Vector((-wide, y, z)), Vector((-wide * 0.55, y, z + tall)), Vector((wide * 0.55, y, z + tall)), Vector((wide, y, z))]
        )
    m.rings("spine", ceramic, sections, bevel=EDGE, angle=0.3, crisp=True)
    if m.lod < 2:
        for i in range(4):
            y = -1.44 - i * 0.085
            m.box("spine.louvre", carbon, (0, y, deck.height(0, y) + 0.158 - i * 0.02), (0.22, 0.045, 0.02), pitch=-0.25, bevel=0.004, chart=False)


def shoulder(m, deck, s):
    """A pod: an armoured shoulder with a raked, dark, lopsided intake."""
    pod = pod_shell(s)
    wall = outer_shell(s)
    name = f"pod{s}"
    v = lambda x, y, z: Vector((x * s, y, z))
    # The raked mouth: top row from inboard to outboard, then down and back inboard.
    front = [v(0.94, 0.95, 0.215), v(1.08, 0.87, 0.255), v(1.34, 0.70, 0.235), v(1.515, 0.50, 0.125), v(1.60, 0.30, -0.075), v(1.44, 0.20, -0.235), v(1.04, 0.52, -0.265), v(0.925, 0.74, -0.11)]
    rings = [front]
    for y, inner, out, _ in (POD[3], POD[2], POD[1], (-2.50, 0.80, 1.70, None)):
        ys = [r[0] for r in POD]
        if _ is None:
            inner, out = interp(y, ys, [r[1] for r in POD]), interp(y, ys, [r[2] for r in POD])
        top = [v(pod.a(u, y), y, pod.height(pod.a(u, y), y) - 0.045) for u in POD_U]
        rings.append(top + [v(out - 0.045, y, -0.14), v(out - 0.22, y, -0.27), v(inner + 0.12, y, -0.29), v(inner + 0.01, y, -0.12)])
    m.rings(name + ".core", carbon, rings, caps=False, bevel=EDGE, angle=0.35, crisp=True)

    centre = sum(front, Vector()) / len(front)
    inset = [centre.lerp(p, 0.72) + Vector((0, -0.015, 0)) for p in front]
    deep = [centre.lerp(p, 0.46) + Vector((0.015 * s, -0.50, 0)) for p in front]
    n = len(front)
    # The mouth, its duct and the back of the duct are open surfaces, so their sides are set here.
    mouth = sum((front[i].cross(front[(i + 1) % n]) for i in range(n)), Vector()).normalized()
    if mouth.y < 0:
        mouth.negate()
    throat = sum(deep, Vector()) / n - sum(inset, Vector()) / n

    def axis(p):
        return sum(inset, Vector()) / n + throat * ((p - sum(inset, Vector()) / n).dot(throat) / throat.length_squared) - p

    for i in range(n):
        j = (i + 1) % n
        mat = paint if i < 3 else carbon
        label = f"{name}.lip" if i < 3 else f"{name}.lipdark"
        rewind(m.add(label, mat, [front[i], front[j], inset[j], inset[i]], [(0, 1, 2, 3)], crisp=True), lambda p: mouth)
    rewind(m.rings(name + ".duct", carbon, [inset, deep], caps=False, chart=False, crisp=True), axis)
    rewind(m.add(name + ".ductback", carbon, deep, [tuple(range(n))], chart=False), lambda p: mouth)
    if m.lod < 2:
        for i in range(3):
            t = 0.28 + i * 0.22
            a, b = inset[0].lerp(inset[7], t).lerp(deep[0].lerp(deep[7], t), 0.35), inset[3].lerp(inset[5], t).lerp(deep[3].lerp(deep[5], t), 0.35)
            m.box(name + ".slat", steel, (a + b) / 2, ((b - a).length * 0.96, 0.10, 0.012), yaw=math.atan2(b.y - a.y, b.x - a.x), roll=-math.atan2(b.z - a.z, abs(b.x - a.x)) * (1 if b.x > a.x else -1), bevel=0.003, chart=False)
    if m.lod < 2:
        # A compressor face at the bottom of the duct.
        hub = sum(deep, Vector()) / n + Vector((0, 0.06, 0))
        m.lathe(name + ".fan.hub", alloy, hub, (0, 1, 0), [(-0.02, 0.055), (0.03, 0.045), (0.085, 0.008)], m.seg(24, 8), chart=False)
        m.lathe(name + ".fan.ring", steel, hub, (0, 1, 0), [(0, 0.165), (0.05, 0.17), (0.05, 0.15), (0, 0.145)], m.seg(40, 10), chart=False)
        for i in range(m.seg(19, 9)):
            a = i * math.tau / m.seg(19, 9)
            at = hub + Vector((math.sin(a) * 0.1, 0.012, math.cos(a) * 0.1))
            m.box(name + ".fan", steel, at, (0.03, 0.008, 0.095), yaw=0.5, roll=a, bevel=0.002 if m.lod == 0 else 0, chart=False)

    # A thin cyan lip in short segments down the outboard edge and along the foot.
    path = [inset[3], inset[4], inset[5], inset[6]]
    for k, (a, b) in enumerate(zip(path, path[1:])):
        pieces = (2, 2, 3)[k]
        for i in range(pieces):
            p = a.lerp(b, (i + 0.07) / pieces) + Vector((0, 0.022, 0))
            q = a.lerp(b, (i + 0.90) / pieces) + Vector((0, 0.022, 0))
            m.tube(name + ".c", ice, [p, q], 0.0115, m.seg(10, 4), chart=False)

    def top(label, mat, outline, lift=0.006, thick=0.05, **options):
        plate(m, f"{name}.{label}", mat, pod, outline, lift=lift, thick=thick, gap=0.016, bevel=EDGE, bolts=False, crisp=True, **options)

    top("nose", paint, [(-0.99, 0.955), (-0.45, 0.875), (0.40, 0.70), (0.99, 0.505), (0.99, -0.22), (-0.99, 0.08)])
    top("mid", ceramic, [(-0.99, 0.05), (0.99, -0.25), (0.99, -1.30), (-0.99, -1.05)])
    top("rear", paint, [(-0.99, -1.08), (0.99, -1.33), (0.99, -2.10), (-0.99, -2.10)])
    top("slope", paint, [(-0.99, -2.135), (0.99, -2.135), (0.99, -2.70), (-0.99, -2.70)])
    top("saddle", ceramic, [(-0.66, -0.38), (0.30, -0.46), (0.52, -1.05), (-0.66, -0.90)], lift=0.034, thick=0.035)
    top("brow", ceramic, [(-0.62, 0.66), (0.34, 0.50), (0.50, 0.04), (-0.62, 0.20)], lift=0.030, thick=0.03)
    top("hatch", carbon, [(-0.50, -1.45), (0.30, -1.52), (0.30, -1.95), (-0.50, -1.95)], lift=0.026, thick=0.03)
    # The middle tier: flush access plates, barely proud of the armour.
    top("door1", ceramic, [(0.56, -0.40), (0.88, -0.48), (0.88, -0.92), (0.56, -0.86)], lift=0.014, thick=0.02)
    top("door2", paint, [(-0.80, -1.22), (-0.62, -1.24), (-0.62, -1.90), (-0.80, -1.90)], lift=0.016, thick=0.02)
    top("door3", ceramic, [(0.50, -1.50), (0.86, -1.56), (0.86, -2.02), (0.50, -2.02)], lift=0.016, thick=0.02)
    top("door4", paint, [(0.55, 0.30), (0.85, 0.20), (0.85, -0.10), (0.55, -0.05)], lift=0.016, thick=0.02)
    vents(m, f"{name}.vent", pod, pod.a(-0.1, -1.56), -1.60, 4, 0.085, (0.26, 0.036), yaw=0.15 * s)

    def side(label, mat, outline, thick=0.05, **options):
        plate(m, f"{name}.{label}", mat, wall, outline, thick=thick, gap=0.016, bevel=EDGE, bolts=False, crisp=True, **options)

    side("skirtfront", paint, [(-0.99, 0.30), (0.99, 0.50), (0.99, -0.72), (-0.99, -0.95)])
    side("skirtrear", ceramic, [(-0.99, -1.80), (0.99, -1.66), (0.99, -2.69), (-0.99, -2.66)])
    side("skirtsill", carbon, [(-0.99, -0.95), (-0.55, -0.93), (-0.55, -1.80), (-0.99, -1.80)])
    side("skirtbrow", ceramic, [(0.62, -0.75), (0.99, -0.74), (0.99, -1.64), (0.62, -1.68)])
    if m.lod < 2:
        # The third cut-out: louvres with depth in the outer wall.
        for i in range(m.seg(9, 4)):
            y = -1.70 + i * 0.74 / m.seg(9, 4)
            x = wall.height(0.0, y) - 0.035
            m.box(name + ".gill", steel, (x * s, y, 0.015), (0.075, 0.028, 0.20), yaw=0.5 * s, bevel=0.004, chart=False)
        blade(m, f"skirtled{s}", pod, 1.0, -0.55, 0.32, s, drop=0.085, thick=0.014, proud=0.008)

    # The shoulder that bridges it to the deck: fore and aft of the trench.
    slab(m, f"bridge{s}", ceramic, [v(0.74, 0.18, 0.40), v(0.93, 0.10, 0.36), v(0.985, 0.90, 0.265), v(0.78, 1.04, 0.30)], 0.07, EDGE)
    slab(m, f"bridgeaft{s}", ceramic, [v(0.70, -1.38, 0.385), v(0.87, -1.30, 0.40), v(0.84, -2.20, 0.345), v(0.66, -2.34, 0.215)], 0.07, EDGE)

    # The second cut-out: the trench beside the canopy, open down to its machinery.
    machinery(m, f"bay{s}", 0.745 * s, -1.30, 0.14, lambda y: deck.height(deck.a(0.93 * s, y), y) - 0.13, 40 + s, 0.11)
    heatsink(m, f"bay{s}.sink", 0.845 * s, -1.28, deck.height(0.79, -0.9) - 0.10, 9, 0.052, (0.075, 0.022, 0.075))
    cables(
        m,
        f"loom{s}.",
        [
            [(0.82 * s, -1.40, 0.29), (0.86 * s, -0.75, 0.33), (0.81 * s, -0.20, 0.27), (0.88 * s, 0.22, 0.25)],
            [(0.80 * s, -1.38, 0.24), (0.78 * s, -0.80, 0.27), (0.85 * s, -0.30, 0.31), (0.82 * s, 0.22, 0.29)],
        ],
        r=0.016,
    )
    for k, (x, lift, r) in enumerate(((0.79, 0.085, 0.026), (0.865, 0.105, 0.017), (0.755, 0.13, 0.012))):
        run = [(x * s + 0.012 * s * math.sin(i * 1.9 + k), y, deck.height(deck.a(0.93 * s, y), y) - lift) for i, y in enumerate(np.linspace(-1.34, 0.18, 8))]
        m.tube(f"trench{s}.pipe{k}", (alloy, steel, alloy)[k], run, r, m.seg(14, 6), samples=6, chart=False)
        if m.lod == 0:
            for i in range(9):
                y = -1.25 + i * 0.16 + k * 0.03
                p = Vector((x * s, y, deck.height(deck.a(0.93 * s, y), y) - lift))
                m.lathe(f"trench{s}.band", steel, p, (0, 1, 0), [(0, r * 1.35), (0.022, r * 1.35)], 14, caps=True, chart=False)
    machinery(m, f"belly{s}", 0.42 * s, -1.9, 0.2, lambda y: floor_at(y) - 0.012, 50 + s, 0.15)
    strut(m, f"arm{s}a", (0.74 * s, -0.95, 0.22), (0.90 * s, -0.55, 0.30), 0.022)
    strut(m, f"arm{s}b", (0.72 * s, -0.20, 0.24), (0.90 * s, 0.14, 0.24), 0.022)
    fin(m, s)


def fin(m, s):
    """A thin swept fin, canted well outward."""
    base, height, x, tilt, thick = 0.40, 1.12, 1.40, 0.46, 0.042
    root_back, root_front, tip_back, tip_front = -2.42, -0.95, -2.74, -2.12
    name = f"fin{s}"

    def at(u, t):
        back = root_back + (tip_back - root_back) * u
        front = root_front + (tip_front - root_front) * u
        return back + (front - back) * t, base + (height - base) * u

    fins(m, name + ".spar", [at(0, -0.02), at(1.0, 0.0), at(1.0, 1.0), at(0, 1.03)], x, base, s, tilt, thick * 0.55, carbon)
    for part, mat, u0, u1 in (("root", paint, 0.06, 0.22), ("panel", ceramic, 0.235, 0.735), ("tip", paint, 0.755, 1.0)):
        fins(m, f"{name}.{part}", [at(u0, 0.03), at(u1, 0.03), at(u1, 0.97), at(u0, 0.97)], x, base, s, tilt, thick, mat, crisp=True)
    fins(m, name + ".shoe", [at(-0.06, -0.05), at(0.09, -0.02), at(0.07, 0.86), at(-0.06, 1.05)], x, base, s, tilt, thick * 2.4, carbon, crisp=True)
    if m.lod < 2:
        y, z = at(1.0, 0.5)
        m.box(name + ".lamp", hot, ((x + tilt * (z - base)) * s, y, z + 0.008), (0.022, 0.09, 0.012), chart=False)


def stern(m, deck):
    """The sculpted tail: a slot under the tail deck and one in each shoulder."""
    w, _ = chine(-2.50)
    x, y, z, wide, tall = EXHAUSTS[2]
    rear = [(w * 0.93, -0.125), (w * 0.66, floor_at(-2.5)), (-w * 0.66, floor_at(-2.5)), (-w * 0.93, -0.125)]
    top = [(u * w, deck.height(u * w, -2.50) - 0.045) for u in DECK_U]
    stadium_exhaust(m, "stern", (x, y, z), wide, tall, [(a, -2.50, b) for a, b in [*top, *rear]], (w * 1.98, 0.36, -0.10))
    for x, y, z, wide, tall in EXHAUSTS[:2]:
        s = 1 if x > 0 else -1
        pod = pod_shell(s)
        ys = [r[0] for r in POD]
        inner, out = interp(-2.50, ys, [r[1] for r in POD]), interp(-2.50, ys, [r[2] for r in POD])
        ring = [(pod.a(u, -2.50) * s, -2.50, pod.height(pod.a(u, -2.50), -2.50) - 0.045) for u in POD_U]
        ring += [(a * s, -2.50, b) for a, b in ((out - 0.045, -0.14), (out - 0.22, -0.27), (inner + 0.12, -0.29), (inner + 0.01, -0.12))]
        stadium_exhaust(m, f"nozzle{s}", (x, y, z), wide, tall, ring, (0.76, 0.34, -0.085))
        m.box(f"tailbar{s}", hot, (1.19 * s, -2.735, 0.085), (0.46, 0.012, 0.022), chart=False)
    if m.lod == 2:
        return
    # Diffuser blades under the tail.
    for i in range(7):
        x = -0.45 + i * 0.15
        m.rings(
            "diffuser",
            carbon,
            [[Vector((x + dx, a, b)) for a, b in ((-2.73, -0.235), (-2.10, -0.30), (-2.10, -0.345), (-2.70, -0.33))] for dx in (-0.008, 0.008)],
            chart=False,
            crisp=True,
        )


def slots(m):
    """Face the open shells of the three exhaust slots: aft, and inward down the throat."""
    for part in m.parts:
        stem, _, kind = part.name.partition(".")
        if stem.rstrip("-1") not in ("stern", "nozzle") or kind not in ("face", "lip", "throat", "glow"):
            continue
        x, _, z, wide, tall = min(EXHAUSTS, key=lambda e: abs(e[0] - part.v[:, 0].mean()))
        flat = (wide - tall) / 2
        if kind == "throat":
            rewind(part, lambda p: Vector((min(max(p.x, x - flat), x + flat) - p.x, 0, z - p.z)))
        else:
            rewind(part, lambda p: Vector((0, -1, 0)))


def kestrel(lod=0):
    m = Model(lod)
    deck = deck_shell()
    hull(m, deck)
    nose(m, deck)
    flanks(m, deck)
    canopy(m, deck)
    for s in (-1, 1):
        keel(m, deck, s)
        shoulder(m, deck, s)
    stern(m, deck)
    slots(m)
    emitters(m, [(0.34, 1.1, -0.36), (-0.34, 1.1, -0.36), (1.25, -1.2, -0.29), (-1.25, -1.2, -0.29), (0, -1.5, -0.35)], 0.22)
    # Plate clipping and chamfers leave slivers of no area, which have no normal to shade by.
    for part in m.parts:
        a, b, c = (part.v[part.t[:, i]] for i in range(3))
        keep = np.linalg.norm(np.cross(b - a, c - a), axis=1) > 2e-8
        if keep.all():
            continue
        part.layout = copy.copy(part)
        part.t, part.bevel = part.t[keep], part.bevel[keep]
        if part.turned is not None:
            part.turned = part.turned[keep]
    return m
