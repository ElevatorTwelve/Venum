"""The harbour's second kit: stackable towers, canyon walls, the monument, bridges, the
covered gallery and lamp fixtures. Same five or six shared materials as harbor.py.

Blender space: +Y forward (glTF -Z), +Z up, metres. See src/view/kit.ts for placement.
"""

import math

import numpy as np
from .kit import BLACK, DARK, LIGHT, MID, Kit, box_section, concrete, metal, rect, wall_a, wall_b, wall_c
from mathutils import Vector

# Storeys are 3 m; a stackable middle block holds eight.
BLOCK = 24.0


def extrude(k, mat, outline, x0, x1, tint=MID, bevel=0.0):
    """A (y, z) outline extruded along x."""
    sections = [[Vector((x, y, z)) for y, z in outline] for x in (x0, x1)]
    return k._done(k.m.rings("x", mat, sections, bevel=bevel), tint)


def spline(points, steps):
    """A smooth path through `points`."""
    p = [Vector(v) for v in points]
    p = [p[0] * 2 - p[1], *p, p[-1] * 2 - p[-2]]
    out = []
    for i in range(1, len(p) - 2):
        a, b, c, d = p[i - 1 : i + 3]
        for s in range(steps):
            t = s / steps
            out.append(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t**3))
    return out + [p[-2]]


def slot(k, colour, centre, size, facing=(0, -1, 0)):
    """A short light set back in a dark frame."""
    c, f = Vector(centre), Vector(facing)
    w, h = size
    across = Vector((abs(f.y), abs(f.x), 0))
    frame = across * (w + 0.5) + Vector((0, 0, h + 0.4)) + Vector((abs(f.x), abs(f.y), 0)) * 0.18
    k.box(metal, c, tuple(frame), BLACK)
    face = across * w + Vector((0, 0, h)) + Vector((abs(f.x), abs(f.y), 0)) * 0.04
    k.strip(colour, tuple(c + f * 0.1), tuple(face))


# Towers --------------------------------------------------------------------------------------


def podium(k, w, d, lod, height=12.0):
    k.tower(concrete, rect(w, d, 2.0), 0, height - 2, DARK)
    k.tower(metal, rect(w + 1.2, d + 1.2, 2.4), height - 2, height, BLACK)
    if lod:
        return
    k.tower(metal, rect(w + 0.6, d + 0.6, 2.2), 4.4, 5.0, MID)
    for s in (-1, 1):
        for i in range(int((w - 6) // 6)):
            x = -w / 2 + 6 + i * 6
            k.box(metal, (x, s * (d / 2 + 0.25), 2.2), (0.7, 0.5, 4.4), BLACK)
            if i % 3 == 1:
                slot(k, "amber", (x + 2.6, s * (d / 2 + 0.02), 1.5), (1.6, 2.4), (0, s, 0))
            if i % 4 == 2:
                slot(k, "coral", (x + 2.6, s * (d / 2 + 0.6), 10.9), (3.2, 0.18), (0, s, 0))


def walls(k, mat, w, d, z0, z1, lod, cut=0.0, shift=(0, 0), ledge=12.0, centre=0.0):
    """A curtain-walled block with a slab edge every few floors."""
    outline = rect(w, d, cut, (centre, 0))
    k.tower(mat, outline, z0, z1, LIGHT, 1.0, shift)
    if lod:
        return
    z = z0 + ledge
    while z <= z1 + 0.1:
        t = (z - z0) / (z1 - z0)
        k.tower(metal, rect(w + 0.55, d + 0.55, cut, (centre + shift[0] * t, shift[1] * t)), z - 0.35, z, MID)
        z += ledge


def mullion_fins(k, w, d, z0, z1, count, depth, thick=0.45, faces=(1, -1), centre=0.0, tint=DARK):
    """Deep vertical fins on the front and back walls."""
    for i in range(count):
        x = centre - w / 2 + w * (i + 0.5) / count
        for s in faces:
            k.box(metal, (x, s * (d / 2 + depth / 2 - 0.1), (z0 + z1) / 2), (thick, depth, z1 - z0), tint)


def mast(k, x, y, z, tall):
    k.beam(metal, (x, y, z), (x, y, z + tall), 0.4, tint=MID)
    for j in range(1, 4):
        k.beam(metal, (x - 1.0, y, z + tall * j / 4), (x + 1.0, y, z + tall * j / 4), 0.12, tint=DARK)
    k.strip("red", (x, y, z + tall + 0.2), (0.4, 0.4, 0.4))


def plantroom(k, z, w, d, rng, count=5):
    for _ in range(count):
        sx, sy, sz = rng.uniform(2, w * 0.3), rng.uniform(2, d * 0.45), rng.uniform(1.2, 4.0)
        x, y = rng.uniform(-w / 2 + sx / 2, w / 2 - sx / 2), rng.uniform(-d / 2 + sy / 2, d / 2 - sy / 2)
        k.box(metal, (x, y, z + sz / 2), (sx, sy, sz), DARK, bevel=0.15)
        k.box(metal, (x, y, z + sz + 0.15), (sx * 0.7, sy * 0.7, 0.3), MID)


def slab_base(lod):
    k = Kit("SlabBase" if not lod else "SlabBase_far", lod)
    podium(k, 48, 20, lod)
    return k.build(not lod, 3.0)


def slab_mid(lod):
    k = Kit("SlabMid" if not lod else "SlabMid_far", lod)
    walls(k, wall_b, 44, 14, 0, BLOCK, lod)
    # Blind end walls stand proud: the slab reads as two planes and a core.
    for s in (-1, 1):
        k.box(metal, (s * 22.6, 0, BLOCK / 2), (2.0, 15.2, BLOCK), DARK)
    if not lod:
        mullion_fins(k, 40, 14, 0, BLOCK, 4, 1.3, 0.7)
        for s in (-1, 1):
            k.box(metal, (s * 23.65, 0, BLOCK / 2), (0.12, 2.4, BLOCK), BLACK)
            slot(k, "white", (s * 23.7, 0, 9), (0.25, 4.5), (s, 0, 0))
    return k.build(not lod, 3.0)


def slab_crown(lod):
    k = Kit("SlabCrown" if not lod else "SlabCrown_far", lod)
    walls(k, wall_b, 44, 14, 0, 6, lod, ledge=6)
    k.tower(metal, rect(45, 15.2), 6, 10, BLACK)
    for x, h in ((-22.6, 17), (10.0, 23), (22.6, 15)):
        k.box(metal, (x, 0, h / 2), (2.0, 15.2, h), DARK)
    if not lod:
        for i in range(5):
            k.tower(metal, rect(45.6, 15.8), 6.4 + i * 0.75, 6.65 + i * 0.75, MID)
        plantroom(k, 10, 28, 12, np.random.default_rng(511))
        mast(k, -14, 0, 10, 16)
    return k.build(not lod, 3.0)


def zig_base(lod):
    k = Kit("ZigBase" if not lod else "ZigBase_far", lod)
    podium(k, 52, 52, lod)
    return k.build(not lod, 3.0)


def zig_tier(name, w, mat, lod):
    k = Kit(name if not lod else name + "_far", lod)
    walls(k, mat, w, w, 0, BLOCK, lod, cut=w * 0.14)
    if not lod:
        for s in (-1, 1):
            for x in (-w * 0.2, w * 0.2):
                k.box(metal, (x, s * (w / 2 + 0.55), BLOCK / 2), (1.0, 1.3, BLOCK), DARK)
                k.box(metal, (s * (w / 2 + 0.55), x, BLOCK / 2), (1.3, 1.0, BLOCK), DARK)
    return k.build(not lod, 3.0)


def zig_crown(lod):
    k = Kit("ZigCrown" if not lod else "ZigCrown_far", lod)
    for i, w in enumerate((18, 13, 8)):
        k.tower(metal, rect(w, w, w * 0.18), i * 4, i * 4 + 4, DARK if i % 2 else MID)
        if not lod:
            k.tower(metal, rect(w + 1.2, w + 1.2, w * 0.2), i * 4 + 3.5, i * 4 + 4, BLACK)
    k.beam(metal, (0, 0, 12), (0, 0, 36), 0.9, tint=MID)
    k.strip("red", (0, 0, 36.4), (0.7, 0.7, 0.7))
    if not lod:
        for s in (-1, 1):
            slot(k, "white", (0, s * 9.1, 2), (5, 0.22), (0, s, 0))
    return k.build(not lod, 3.0)


def twin_base(lod):
    k = Kit("TwinBase" if not lod else "TwinBase_far", lod)
    podium(k, 44, 24, lod)
    return k.build(not lod, 3.0)


def twin_mid(lod):
    k = Kit("TwinMid" if not lod else "TwinMid_far", lod)
    for s in (-1, 1):
        walls(k, wall_c, 13, 18, 0, BLOCK, lod, cut=2.5, centre=s * 11.5)
        k.box(metal, (s * 18.6, 0, BLOCK / 2), (1.4, 6, BLOCK), DARK)
    k.box(metal, (0, 0, BLOCK / 2), (3.0, 5.0, BLOCK), BLACK)
    if not lod:
        for s in (-1, 1):
            mullion_fins(k, 9, 18, 0, BLOCK, 2, 0.9, 0.5, centre=s * 11.5)
    return k.build(not lod, 3.0)


def twin_link(lod):
    """A sky bridge for the gap of TwinMid: place it at the same spot, raised."""
    k = Kit("TwinLink", lod)
    k.box(metal, (0, 0, 3.0), (11.0, 11, 6.0), DARK, bevel=0.3)
    k.box(wall_a, (0, 0, 3.0), (10.0, 11.4, 3.0))
    k.box(metal, (0, 0, -0.3), (12.0, 12, 0.6), BLACK)
    k.box(metal, (0, 0, 6.3), (12.0, 12, 0.6), MID)
    for s in (-1, 1):
        k.beam(metal, (-10, s * 5, -7), (0, s * 5, -0.5), 0.8, tint=MID)
        k.beam(metal, (10, s * 5, -7), (0, s * 5, -0.5), 0.8, tint=MID)
        slot(k, "coral", (0, s * 6.05, -0.3), (7, 0.16), (0, s, 0))
    return k.build(False)


def twin_crown(lod):
    k = Kit("TwinCrown" if not lod else "TwinCrown_far", lod)
    for s, h in ((-1, 22.0), (1, 9.0)):
        walls(k, wall_c, 13, 18, 0, h - 4, lod, cut=2.5, centre=s * 11.5, ledge=9)
        k.tower(metal, rect(14, 19, 2.8, (s * 11.5, 0)), h - 4, h, BLACK)
        if not lod:
            mast(k, s * 11.5, 0, h, 14 if s < 0 else 8)
    k.box(metal, (0, 0, 2.5), (3.0, 5.0, 5), BLACK)
    return k.build(not lod, 3.0)


LEAN = 2.4


def lean_base(lod):
    """A leaning tower's foot: four raking buttresses that carry the lean up into the sky."""
    k = Kit("LeanBase" if not lod else "LeanBase_far", lod)
    podium(k, 34, 30, lod)
    walls(k, wall_a, 22, 20, 12, 48, lod, cut=3.0)
    for y in (-10.5, 10.5):
        for s, foot, head in ((-1, -30, -11), (1, 22, 11)):
            path = spline([(foot, y * 1.5, 0), (foot * 0.62 + head * 0.38, y * 1.15, 24), (head, y, 48)], 4 if lod else 10)
            k.sweep(metal, path, lambda t: box_section(5.0 - 3.4 * t, 3.6 - 2.0 * t), DARK, up=(0, 1, 0))
            if not lod:
                for i in (6, 11, 15):
                    p = path[i]
                    k.beam(metal, p, (math.copysign(10.6, s), y, p.z + 3), 0.9, tint=MID)
    return k.build(not lod, 3.0)


def lean_mid(lod):
    k = Kit("LeanMid" if not lod else "LeanMid_far", lod)
    walls(k, wall_a, 22, 20, 0, BLOCK, lod, cut=3.0, shift=(LEAN, 0))
    for y in (-10.6, 10.6):
        for x in (-11.0, 11.0):
            k.beam(metal, (x, y, 0), (x + LEAN, y, BLOCK), 1.1, tint=DARK)
    if not lod:
        for x in (-4.0, 4.0):
            for y in (-10.4, 10.4):
                k.beam(metal, (x, y, 0), (x + LEAN, y, BLOCK), 0.45, tint=DARK)
    return k.build(not lod, 3.0)


def lean_crown(lod):
    k = Kit("LeanCrown" if not lod else "LeanCrown_far", lod)
    walls(k, wall_a, 22, 20, 0, 9, lod, cut=3.0, shift=(0.9, 0), ledge=9)
    # A raked blade of a roof.
    sections = [
        [Vector((x, y, z)) for x, z in ((-9.9, 9), (11.9, 9), (13.4, 26), (5.0, 15))]
        for y in (-10.4, 10.4)
    ]
    k._done(k.m.rings("c", metal, sections), DARK)
    k.beam(metal, (12.0, 0, 9), (15.6, 0, 40), 0.9, tint=MID)
    k.strip("red", (15.6, 0, 40.3), (0.6, 0.6, 0.6))
    if not lod:
        for s in (-1, 1):
            slot(k, "white", (9.6, s * 10.45, 14), (0.25, 5), (0, s, 0))
    return k.build(not lod, 3.0)


def block_base(lod):
    k = Kit("BlockBase" if not lod else "BlockBase_far", lod)
    podium(k, 84, 40, lod)
    return k.build(not lod, 3.0)


def block_mid(lod):
    k = Kit("BlockMid" if not lod else "BlockMid_far", lod)
    walls(k, wall_c, 78, 30, 0, BLOCK, lod, ledge=BLOCK)
    # Four service cores split the face into three deep bays.
    for x in (-39, -13, 13, 39):
        k.box(metal, (x, 0, BLOCK / 2), (4.0, 36, BLOCK), DARK)
    if not lod:
        for x in (-26, 0, 26):
            for s in (-1, 1):
                for z in (8, 16):
                    k.box(metal, (x, s * 15.9, z), (22, 1.8, 0.7), MID)
                mullion_fins(k, 20, 30, 0, BLOCK, 3, 0.9, 0.4, faces=(s,), centre=x)
        for x in (-39, 39):
            for s in (-1, 1):
                slot(k, "white", (x, s * 18.05, 11), (0.25, 5), (0, s, 0))
    return k.build(not lod, 3.0)


def block_crown(lod):
    k = Kit("BlockCrown" if not lod else "BlockCrown_far", lod)
    for i, (w, d, x) in enumerate(((82, 37, 0), (56, 30, -8), (28, 22, -18))):
        k.tower(metal, rect(w, d, 3.0, (x, 0)), i * 7, i * 7 + 7, DARK)
        k.tower(metal, rect(w + 1.6, d + 1.6, 3.4, (x, 0)), i * 7 + 6.3, i * 7 + 7, BLACK)
        if not lod:
            for s in (-1, 1):
                k.box(wall_c, (x, s * (d / 2 + 0.05), i * 7 + 3.4), (w - 8, 0.2, 3.6))
    if not lod:
        rng = np.random.default_rng(611)
        plantroom(k, 21, 24, 18, rng)
        for x, z in ((-26, 21), (20, 14), (36, 7)):
            mast(k, x, 0, z, 14)
    return k.build(not lod, 3.0)


# Canyon walls --------------------------------------------------------------------------------


def canyon(name, lod, seed, tall):
    """96 m of dark street wall. The pivot is on the road face, mid length; it faces -X."""
    k = Kit(name if not lod else name + "_far", lod)
    rng = np.random.default_rng(seed)
    length, half = 96.0, 48.0

    def mass(mat, x0, x1, z0, z1, y0=-half, y1=half, tint=LIGHT):
        return k.box(mat, ((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), (x1 - x0, y1 - y0, z1 - z0), tint)

    mass(concrete, 0.0, 24, 0, 4, tint=DARK)
    mass(metal, 1.8, 24, 4, 12, tint=BLACK)
    mass(metal, -0.6, 24, 12, 13.2, tint=DARK)
    # The wall above steps in and out every dozen metres or so.
    cuts = [-half]
    while cuts[-1] < half:
        cuts.append(min(half, cuts[-1] + float(rng.choice((12, 16, 20)))))
    for i, (y0, y1) in enumerate(zip(cuts, cuts[1:])):
        x = float(rng.choice((0.4, 1.8, 3.2)))
        top = 34 + float(rng.choice((-6, 0, 0, 5)))
        mass(wall_c if i % 3 else wall_b, x, 24, 13.2, top, y0, y1)
        mass(metal, x - 0.7, 24, top, top + 1.0, y0, y1, DARK)
        mass(wall_a if i % 2 else wall_c, x + 4.5, 24, top + 1.0, tall - float(rng.uniform(0, 6)), y0, y1)
        if tall > 60:
            mass(wall_b if i % 2 else wall_a, 11, 24, tall - 8, tall + float(rng.uniform(-4, 14)), y0 + 1.5, y1 - 1.5)
        if lod:
            continue
        mass(metal, x - 1.1, x + 0.6, 13.2, top + 2.6, y0, y0 + 1.1, DARK)
        for j in range(1, int((y1 - y0) // 4)):
            mass(metal, x - 0.45, x + 0.2, 13.2, top, y0 + j * 4, y0 + j * 4 + 0.3, DARK)
        if i % 2 == 0:
            slot(k, "white" if i % 4 else "coral", (x - 0.15, (y0 + y1) / 2 + 2, 22), (0.22, 7), (-1, 0, 0))
    if lod:
        return k.build(False)
    # Service level: piers, louvre banks, pipe runs and a few low lamps.
    for i in range(13):
        y = -half + 0.6 + i * 7.9
        mass(concrete, -0.2, 2.0, 0, 12, y - 0.6, y + 0.6, DARK)
    for i in range(12):
        y = -half + 4.5 + i * 7.9
        if i % 3 == 0:
            for j in range(9):
                k.box(metal, (1.7, y, 5.0 + j * 0.7), (0.35, 5.6, 0.14), MID, roll=0.6)
        elif i % 3 == 1:
            mass(metal, 1.4, 1.9, 4, 11, y - 2.2, y + 2.2, DARK)
            slot(k, "amber", (1.3, y, 5.6), (1.4, 0.2), (-1, 0, 0))
        else:
            slot(k, "white", (1.6, y - 1.0, 8), (0.2, 4), (-1, 0, 0))
        if i % 4 == 1:
            slot(k, "coral", (-0.05, y, 1.6), (3.4, 0.14), (-1, 0, 0))
    for x, z, r in ((0.8, 10.6, 0.45), (0.5, 9.4, 0.22), (1.2, 4.6, 0.3)):
        k.tube(metal, [(x, -half, z), (x, half, z)], r, 8, DARK)
    for i in range(9):
        mass(metal, -0.05, 0.3, 0.3, 3.6, -half + 3 + i * 10.8, -half + 3.25 + i * 10.8, BLACK)
    plant = np.random.default_rng(seed + 1)
    for _ in range(26):
        y, z = plant.uniform(-half + 2, half - 2), plant.uniform(14, 30)
        k.box(metal, (0.2, y, z), (0.8, 1.8, 1.0), MID, bevel=0.08)
    return k.build(True, 2.5)


# The monument --------------------------------------------------------------------------------


def monument(lod):
    """One flowing, buttressed form astride the course. The pivot is on the road centre at
    deck height, the road runs along it, and nothing stands within 18 m of the centre below
    14 m. Its foundations reach 60 m below the deck."""
    k = Kit("Monument" if not lod else "Monument_far", lod)
    fine = 3 if lod else 10
    ribs = (-40, -20, 0, 20, 40) if lod else tuple(range(-40, 41, 10))

    def crown(y):
        return 22 + 20 * math.cos(y / 46 * math.pi / 2) ** 2

    # The portal: a vault of pointed ribs that swallows the road.
    profiles = {}
    for y in ribs:
        h = crown(y)
        for s in (-1, 1):
            path = spline([(s * 40, y * 1.25, -60), (s * 25.5, y, -8), (s * 23.5, y, 9), (s * 18.8, y, h * 0.76), (s * 8, y, h * 0.95), (0, y, h)], 2 if lod else 6)
            profiles[(y, s)] = path
            k.sweep(metal, path, lambda t: box_section(4.6 - 2.0 * t, 3.4), DARK if y % 20 else MID)
    # Skin over the ribs, from shoulder to shoulder.
    rows = []
    for y in (-40, -30, -20, -10, 0, 10, 20, 30, 40):
        h = crown(y)
        arc = [(-25.5, 15), (-20, h * 0.83 + 1.5), (-9, h * 0.99 + 1.8), (0, h + 2.6), (9, h * 0.99 + 1.8), (20, h * 0.83 + 1.5), (25.5, 15)]
        rows.append([Vector((x, y, z)) for x, z in arc] + [Vector((x * 0.96, y, z - 1.0)) for x, z in reversed(arc)])
    k._done(k.m.rings("skin", metal, rows), BLACK)
    for y in (-41.8, 41.8):
        for s in (-1, 1):
            path = profiles[(40 if y > 0 else -40, s)]
            k.glow("coral", [(p.x * 0.89, y, p.z * 0.95) for p in path[len(path) // 4 :]], 0.22)
    # Swelling flanks: fins that sweep from the ground into the shoulders of the vault.
    for s in (-1, 1):
        for i, y in enumerate((-34, -17, 0, 17, 34)):
            reach = 84 - abs(y) * 0.7
            path = spline([(s * reach, y * 1.7, -60), (s * (reach * 0.66), y * 1.35, -6), (s * 36, y * 0.9, 24), (s * 22, y * 0.55, crown(y * 0.55) + 4)], fine)
            k.sweep(metal, path, lambda t: box_section(12 - 8.5 * t, 6.5 - 3.5 * t), DARK if i % 2 else MID)
            if not lod and i % 2 == 0:
                k.glow("white", [(p.x + s * (6.2 - 4.4 * j / len(path)), p.y, p.z + 0.4) for j, p in enumerate(path) if len(path) // 4 < j < len(path) - 4], 0.2)
        # A lower, heavier plinth between the fins.
        k.tower(concrete, [(s * 30, -38), (s * 62, -46), (s * 62, 46), (s * 30, 38)][:: s], -60, -10, DARK, 0.8)
    # The split shaft: two prongs that bow apart round an eye and close into a needle.
    for s in (-1, 1):
        path = spline([(s * 17, 0, 34), (s * 30, 0, 66), (s * 33, 0, 104), (s * 23, 0, 146), (s * 8, 0, 178), (s * 2.5, 0, 205)], fine)
        k.sweep(metal, path, lambda t: box_section(13 - 9 * t, 16 - 12 * t), MID, up=(0, 1, 0))
        inner = [(p.x - s * (6.8 - 4.5 * j / len(path)), p.y - (8.2 - 6 * j / len(path)), p.z) for j, p in enumerate(path)]
        k.glow("teal" if s > 0 else "white", inner[1:-3], 0.28)
        if not lod:
            # A rear blade behind each prong gives it depth from the side.
            back = spline([(s * 14, 16, 30), (s * 28, 20, 74), (s * 24, 15, 128), (s * 6, 6, 190)], fine)
            k.sweep(metal, back, lambda t: box_section(5 - 3.5 * t, 4 - 2.8 * t), DARK, up=(0, 1, 0))
    # The mass within the eye, and the decks that ring it.
    stages = ((36, 62, 17), (62, 96, 12.5), (96, 134, 8.5), (134, 176, 5))
    for z0, z1, w in stages:
        k.tower(wall_c, rect(w, w, w * 0.3), z0, z1, LIGHT, 0.82)
    n = 14 if lod else 40
    for z, r in ((62, 22), (96, 17), (134, 11)):
        circle = [(math.cos(i * math.tau / n) * r, math.sin(i * math.tau / n) * r * 0.82, z) for i in range(n + 1)]
        k.sweep(metal, circle, [(-4.5, -1.6), (1.5, -0.6), (2.0, 1.2), (-4.5, 1.2)], DARK, up=(0, 0, 1), caps=False)
        k.glow("coral" if z == 96 else "white", [(x * 1.09, y * 1.09, z - 0.2) for x, y, _ in circle], 0.22)
        if not lod:
            for i in range(0, n, 4):
                x, y, _ = circle[i]
                k.beam(metal, (x, y, z - 1), (x * 0.42, y * 0.42, z - 11), 1.0, tint=MID)
    k.beam(metal, (0, 0, 200), (0, 0, 262), 2.2, tint=MID)
    k.beam(metal, (0, 0, 176), (0, 0, 206), 5.0, tint=DARK)
    k.strip("red", (0, 0, 262.6), (1.6, 1.6, 1.6))
    # Flying buttresses from far out, into the widest part of the prongs.
    for sx in (-1, 1):
        for sy in (-1, 1):
            path = spline([(sx * 104, sy * 74, -60), (sx * 88, sy * 58, 16), (sx * 62, sy * 34, 66), (sx * 31, sy * 4, 96)], fine)
            k.sweep(metal, path, lambda t: box_section(9 - 5.5 * t, 6.5 - 3.5 * t), DARK)
            if not lod:
                for i in (7, 13, 19):
                    p = path[i]
                    k.beam(metal, p, (sx * 24, p.y * 0.35, p.z + 14), 1.4, tint=MID)
    return k.build(False)


# Bridges -------------------------------------------------------------------------------------

SPAN, SPRING, TURN = 48.0, -7.4, math.radians(12)


def soffit(y):
    return -2.3 + (SPRING + 2.3) * abs(y / (SPAN / 2)) ** 2.4


def span(name, lod, bend=False):
    """48 m of elevated deck between two piers. The deck top is 0.5 above the pivot."""
    k = Kit(name if not lod else name + "_far", lod)
    n = 8 if lod else 24
    ys = [-SPAN / 2 + SPAN * i / n for i in range(n + 1)]

    def lengthwise(mat, section, tint):
        """A section of (x, z) pairs carried along the deck in steps, so that it can bend."""
        sections = [[Vector((x, y, z)) for x, z in section] for y in ys]
        k._done(k.m.rings("d", mat, sections), tint)

    lengthwise(metal, [(-6.6, -0.2), (-5.4, -1.1), (5.4, -1.1), (6.6, -0.2), (6.6, 0.5), (-6.6, 0.5)], MID)
    for s in (-1, 1):
        lengthwise(concrete, [(s * 6.2, 0.5), (s * 6.7, 0.5), (s * 6.7, 1.35), (s * 6.35, 1.5)][:: s], DARK)
        # The girder, arched underneath and landing on the pier heads.
        girder = [[Vector((x, y, z)) for x, z in ((s * 3.4, -0.9), (s * 3.4, soffit(y)), (s * 5.0, soffit(y)), (s * 5.0, -0.9))] for y in ys]
        k._done(k.m.rings("g", metal, girder), DARK)
        for y0, y1 in zip(ys, ys[1:]):
            if not lod:
                k.beam(metal, (s * 5.05, y0, soffit(y0) + 0.18), (s * 5.05, y1, soffit(y1) + 0.18), 0.14, 0.36, tint=LIGHT)
                if int(round((y0 + SPAN / 2) / 2)) % 4 == 1:
                    k.strip("coral", (s * 6.66, (y0 + y1) / 2, 0.1), (0.06, 1.1, 0.14))
    if not lod:
        for i in range(9):
            y = -SPAN / 2 + 3 + i * 5.25
            depth = soffit(y) + 0.9
            k.box(metal, (0, y, -1.1 - (-1.1 - depth) * 0.3), (6.8, 0.5, (-1.1 - depth) * 0.6 + 0.2), DARK)
        for i in range(8):
            # Lamps set up into the coffers between the cross beams.
            y = -SPAN / 2 + 5.6 + i * 5.25
            k.box(metal, (0, y, -1.17), (2.6, 1.1, 0.14), BLACK)
            k.strip("white", (0, y, -1.22), (2.1, 0.3, 0.05))
        for s in (-1, 1):
            for i in range(9):
                k.beam(metal, (s * 6.45, -SPAN / 2 + 2 + i * 5.5, 1.45), (s * 6.45, -SPAN / 2 + 2 + i * 5.5, 2.5), 0.12, tint=LIGHT)
            lengthwise(metal, [(s * 6.4, 2.45), (s * 6.55, 2.45), (s * 6.55, 2.6), (s * 6.4, 2.6)][:: s], MID)
    if bend:
        radius = SPAN / TURN
        for part in k.m.parts:
            x, a = part.v[:, 0].copy(), part.v[:, 1] / radius
            part.v[:, 0] = radius - (radius - x) * np.cos(a)
            part.v[:, 1] = (radius - x) * np.sin(a)
    return k.build(False)


def bridge_pier(lod):
    """The pier under the joint of two spans. Same pivot height as the span: its foot is 60 m down."""
    k = Kit("BridgePier" if not lod else "BridgePier_far", lod)
    cap = [(-6.0, SPRING - 0.2), (6.0, SPRING - 0.2), (4.4, SPRING - 3.4), (-4.4, SPRING - 3.4)]
    k.prism(metal, cap, -2.6, 2.6, MID, bevel=0.0 if lod else 0.12)
    for s in (-1, 1):
        k.box(metal, (s * 4.2, 0, SPRING + 0.1), (1.9, 3.4, 0.5), BLACK)
    k.tower(concrete, rect(7.0, 3.6, 1.0), -60, SPRING - 3.4, DARK, 0.82)
    if not lod:
        for s in (-1, 1):
            k.beam(metal, (s * 3.9, 0, -60), (s * 3.1, 0, SPRING - 3.4), 0.9, 1.4, tint=DARK)
            slot(k, "coral", (0, s * 1.95, SPRING - 6.5), (0.25, 3.6), (0, s, 0))
    return k.build(False)


# Covered gallery -----------------------------------------------------------------------------

# Half section of a rib from its outrigger to the crown: clear of 9 m above the rails.
RIB = [(15.0, -1.6), (15.1, 3.0), (14.9, 7.4), (13.0, 10.4), (8.0, 12.2), (0.0, 13.0)]


def rib(k, y, wide, deep, tint, steps):
    for s in (-1, 1):
        path = spline([(s * x, y, z) for x, z in RIB], steps)
        k.sweep(metal, path, box_section(wide, deep, 0.25), tint)
        # The foot lands on an outrigger off the deck's edge.
        k.box(metal, (s * 14.55, y, -1.75), (2.7, deep + 0.5, 0.6), DARK, bevel=0.06)
        k.beam(metal, (s * 13.2, y, -3.2), (s * 15.4, y, -1.9), 0.4, tint=DARK)
        k.box(metal, (s * 15.0, y, -1.3), (wide + 0.5, deep + 0.3, 0.4), MID, bevel=0.05)


def gallery_bay(lod):
    """12 m of covered course, along +Y from -6 to 6. The rib stands at -6."""
    k = Kit("GalleryBay" if not lod else "GalleryBay_far", lod)
    rib(k, -6, 0.7, 0.8, MID, 2 if lod else 6)
    purlins = [(14.85, 8.2), (12.6, 10.95), (7.6, 12.6), (0.0, 13.35)]
    for x, z in purlins:
        for s in (-1, 1) if x else (1,):
            k.beam(metal, (s * x, -6, z), (s * x, 6, z), 0.3, 0.36, tint=DARK)
    for s in (-1, 1):
        # Solid upper walls with a long opening below, and a louvred roof over the road.
        k.beam(metal, (s * 14.8, -6, 5.6), (s * 14.8, 6, 5.6), 0.3, tint=DARK)
        for i in range(2 if lod else 6):
            y = -6 + (i + 0.5) * (12 / (2 if lod else 6))
            wide = 5.9 if lod else 1.35
            k.beam(metal, (s * 14.75, y, 8.4), (s * 12.7, y, 10.95), wide, 0.08, tint=BLACK)
            if i % 2 == 0 or lod:
                k.beam(metal, (s * 12.4, y, 11.1), (s * 7.8, y, 12.65), wide, 0.08, tint=BLACK)
    for i in range(3 if lod else 9):
        y = -6 + (i + 0.5) * (12 / (3 if lod else 9))
        k.box(metal, (0, y, 13.3), (14.6, 0.55 if not lod else 1.6, 0.08), BLACK, pitch=0.6)
    for s in (-1, 1):
        x, z = s * 8.6, 11.45
        k.box(metal, (x, 0, z), (0.46, 5.6, 0.2), BLACK, bevel=0.0 if lod else 0.04)
        k.strip("white", (x, 0, z - 0.115), (0.24, 5.3, 0.04))
        if not lod:
            for y in (-2.2, 2.2):
                k.beam(metal, (x, y, z), (x, y, 12.4), 0.06, tint=LIGHT)
            k.tube(metal, [(s * 14.6, -6, 7.6), (s * 14.6, 6, 7.6)], 0.14, 8, BLACK)
    return k.build(False)


def gallery_end(lod):
    """The heavy frame at a gallery's mouth and at its far end."""
    k = Kit("GalleryEnd", lod)
    rib(k, 0, 1.6, 1.8, DARK, 8)
    for s in (-1, 1):
        path = spline([(s * x * 0.945, -0.6, z * 0.96) for x, z in RIB[1:]], 5)
        k.glow("coral", [tuple(p) for p in path[2:-2]], 0.09)
    k.box(metal, (0, 0, 14.2), (18, 2.2, 1.2), DARK, bevel=0.15)
    return k.build(False)


# Lamp fixtures -------------------------------------------------------------------------------


def fixture_strip(lod):
    """A linear lamp. The pivot is on its mounting face; it shines down."""
    k = Kit("FixtureStrip", lod)
    k.box(metal, (0, 0, -0.07), (2.4, 0.22, 0.14), DARK, bevel=0.025)
    for x in (-1.22, 1.22):
        k.box(metal, (x, 0, -0.08), (0.08, 0.28, 0.18), MID, bevel=0.015)
    k.strip("white", (0, 0, -0.147), (2.2, 0.13, 0.02))
    return k.build(False)


def fixture_spot(lod):
    """A floodlight head on a yoke, hanging from its pivot and aimed down."""
    k = Kit("FixtureSpot", lod)
    k.box(metal, (0, 0, -0.04), (0.5, 0.3, 0.08), MID, bevel=0.02)
    for x in (-0.27, 0.27):
        k.box(metal, (x, 0, -0.28), (0.05, 0.14, 0.46), DARK)
    k.lathe(metal, (0, 0, -0.62), (0, 0, 1), [(0, 0.27), (0.22, 0.24), (0.36, 0.14)], 14, DARK, caps=True)
    k.lathe(metal, (0, 0, -0.66), (0, 0, 1), [(0, 0.3), (0.06, 0.29)], 14, BLACK)
    k.strip("white", (0, 0, -0.63), (0.3, 0.3, 0.015))
    return k.build(False)


def fixture_bracket(lod):
    """An arm off a wall or sign, along +X from its pivot, with a small lamp at its end."""
    k = Kit("FixtureBracket", lod)
    k.box(metal, (0.04, 0, 0), (0.08, 0.4, 0.6), MID, bevel=0.015)
    k.beam(metal, (0, 0, 0.18), (2.1, 0, 0.18), 0.09, tint=DARK)
    k.beam(metal, (0, 0, -0.24), (1.4, 0, 0.14), 0.06, tint=DARK)
    k.box(metal, (2.2, 0, 0.12), (0.42, 0.3, 0.18), DARK, bevel=0.03)
    k.strip("white", (2.2, 0, 0.022), (0.32, 0.2, 0.015))
    return k.build(False)


def pair(name, make):
    return (name, make, True)


MODULES = [
    pair("SlabBase", slab_base),
    pair("SlabMid", slab_mid),
    pair("SlabCrown", slab_crown),
    pair("ZigBase", zig_base),
    pair("ZigLow", lambda lod: zig_tier("ZigLow", 40, wall_a, lod)),
    pair("ZigMid", lambda lod: zig_tier("ZigMid", 30, wall_a, lod)),
    pair("ZigHigh", lambda lod: zig_tier("ZigHigh", 20, wall_a, lod)),
    pair("ZigCrown", zig_crown),
    pair("TwinBase", twin_base),
    pair("TwinMid", twin_mid),
    ("TwinLink", twin_link, False),
    pair("TwinCrown", twin_crown),
    pair("LeanBase", lean_base),
    pair("LeanMid", lean_mid),
    pair("LeanCrown", lean_crown),
    pair("BlockBase", block_base),
    pair("BlockMid", block_mid),
    pair("BlockCrown", block_crown),
    pair("CanyonA", lambda lod: canyon("CanyonA", lod, 71, 46)),
    pair("CanyonB", lambda lod: canyon("CanyonB", lod, 83, 72)),
    pair("Monument", monument),
    pair("SpanArch", lambda lod: span("SpanArch", lod)),
    pair("SpanBend", lambda lod: span("SpanBend", lod, True)),
    pair("BridgePier", bridge_pier),
    pair("GalleryBay", gallery_bay),
    ("GalleryEnd", gallery_end, False),
    ("FixtureStrip", fixture_strip, False),
    ("FixtureSpot", fixture_spot, False),
    ("FixtureBracket", fixture_bracket, False),
]
