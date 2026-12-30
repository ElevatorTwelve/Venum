"""Track furniture, the ice gallery, the drilling crown and the station's props."""

import math

import numpy as np

from .formations import noise
from .parts import BLACK, DARK, MID, WHITE, Kit, ice, snow, steel

FROST = (0.82, 0.9, 1.0)


def mirror(k):
    for part in k.m.parts:
        part.v[:, 0] *= -1
        part.t = part.t[:, ::-1].copy()
        if hasattr(part, "uv"):
            part.uv = part.uv[:, ::-1].copy()


def drift(k, x0, x1, height, seed, y0=-2.0, y1=2.0, steps=9):
    """Snow banked along the foot of something: high against x0, gone at x1."""
    rng = np.random.default_rng(seed)
    ys = np.linspace(y0, y1, steps)
    # The ends stay equal so that neighbours meet.
    lump = np.concatenate(([0.6], rng.uniform(0.35, 1.0, steps - 2), [0.6]))
    verts = []
    for y, h in zip(ys, lump):
        verts += [(x0, y, height * h), ((x0 + x1) / 2, y, height * h * 0.62), (x1, y, 0.0)]
    tris = []
    for j in range(steps - 1):
        for i in range(2):
            a = j * 3 + i
            quad = [(a, a + 1, a + 4), (a, a + 4, a + 3)]
            tris += quad if x1 > x0 else [t[::-1] for t in quad]
    k.mesh(snow, verts, tris, (0.82, 0.88, 1.0))


def barrier(lod, side=1):
    """4 m of frosted steel rail. `side` 1 has the road on -X. Chevrons point along +Y."""
    k = Kit("Barrier" if side > 0 else "BarrierLeft", lod)
    body = [(-0.14, 0.0), (0.36, 0.0), (0.4, 0.95), (0.3, 1.14), (-0.04, 1.14), (-0.14, 1.0), (-0.06, 0.9), (-0.08, 0.32), (-0.16, 0.24)]
    cap = [(-0.06, 1.13), (0.33, 1.13), (0.38, 1.21), (0.2, 1.3), (0.03, 1.27), (-0.08, 1.18)]
    if lod:
        k.prism(steel, [(-0.12, 0), (0.38, 0), (0.36, 1.18), (-0.12, 1.14)], -2, 2, MID)
        k.prism(snow, [(-0.06, 1.14), (0.36, 1.16), (0.2, 1.28)], -2, 2, FROST)
        k.panel("chevron", (-0.17, 0, 0.62), (0, -1, 0), (0, 0, 1), (2.6, 0.5), flip=True)
        k.strip("led", (-0.17, 0, 1.08), (0.04, 3.7, 0.07))
    else:
        k.prism(steel, body, -1.97, 1.97, MID, bevel=0.016)
        k.prism(snow, cap, -2.0, 2.0, FROST, bevel=0.03)
        for y in (-1.89, 1.89):
            k.prism(steel, [(-0.2, 0), (0.44, 0), (0.44, 1.0), (0.3, 1.19), (-0.08, 1.2), (-0.17, 1.02), (-0.11, 0.3), (-0.2, 0.22)], y - 0.1, y + 0.1, FROST, bevel=0.02)
        k.box(steel, (-0.085, 0, 0.62), (0.08, 2.86, 0.68), BLACK)
        k.panel("chevron", (-0.13, 0, 0.62), (0, -1, 0), (0, 0, 1), (2.66, 0.52), flip=True)
        for z, h in ((0.94, 0.07), (0.3, 0.06)):
            k.box(steel, (-0.12, 0, z), (0.13, 3.0, h), DARK, bevel=0.012)
        for y in (-1.45, 1.45):
            k.box(steel, (-0.12, y, 0.62), (0.12, 0.09, 0.68), DARK, bevel=0.012)
        k.box(steel, (0.44, 0, 0.6), (0.08, 3.5, 0.3), DARK, bevel=0.02)
        k.strip("led", (-0.15, 0, 1.08), (0.04, 3.7, 0.07))
        for z in (0.22, 0.36):
            k.tube(steel, [(0.44, -2, z), (0.44, 2, z)], 0.045, 6, BLACK)
        drift(k, -0.15, -0.24, 0.2, 11)
        drift(k, 0.38, 1.15, 0.85, 12)
        k.icicles((-0.11, -1.8, 0.98), 9, (0, 3.6, 0), (0.06, 0.2), 0.022)
    if side < 0:
        mirror(k)
    return k.build(True, 0.8)


def kerb(lod):
    """A heated vent grating at the rail's foot. Road toward -X."""
    k = Kit("Kerb", lod)
    k.box(steel, (0, 0, 0.02), (0.72, 4.0, 0.04), BLACK)
    for i in range(20):
        k.box(steel, (0, -1.9 + i * 0.2, 0.055), (0.58, 0.07, 0.035), MID)
    for x in (-0.34, 0.34):
        k.box(steel, (x, 0, 0.055), (0.07, 4.0, 0.06), FROST)
    k.strip("dim", (0, 0, 0.043), (0.4, 3.8, 0.004))
    return k.build(False)


def start_gate(lod):
    """A frost truss over the road: 26 m clear between its legs, 8.3 m under its beam."""
    k = Kit("StartGate", lod)
    for s in (-1, 1):
        x = s * 14.7
        for dx in (-0.8, 0.8):
            for dy in (-0.8, 0.8):
                k.box(steel, (x + dx, dy, 5.6), (0.34, 0.34, 11.2), FROST, bevel=0.03 if not lod else 0)
        for z in range(5):
            a, b = 0.4 + z * 2.2, 2.6 + z * 2.2
            for dy in (-0.8, 0.8):
                k.tube(steel, [(x - 0.8, dy, a), (x + 0.8, dy, b)], 0.09, 4, MID)
            k.box(steel, (x, 0, b), (1.9, 1.9, 0.14), DARK)
        k.box(steel, (x, 0, 0.5), (2.6, 2.6, 1.0), MID, bevel=0.15 if not lod else 0)
        drift(k, x + s * 1.2, x + s * 4.0, 1.8, 21 + s, -2.2, 2.2, 6)
        k.tube(steel, [(x, 0, 11.2), (x, 0, 14.4)], 0.09, 5, DARK)
        k.strip("red", (x, 0, 14.55), (0.3, 0.3, 0.3))
        # A sodium head on the inner face of each leg.
        k.box(steel, (s * 13.55, -0.6, 7.2), (0.5, 0.5, 0.8), DARK)
        k.strip("led", (s * 13.55, -0.6, 6.76), (0.36, 0.36, 0.08))
        # Strips up the leg's corners, front and back.
        for dx in (-0.8, 0.8):
            for dy in (-1.0, 1.0):
                k.strip("led" if dx * s < 0 else "tube", (x + dx, dy, 6.0), (0.12, 0.06, 10.2))
    for z in (10.6, 12.8):
        for y in (-0.8, 0.8):
            k.box(steel, (0, y, z), (31.4, 0.34, 0.34), FROST, bevel=0.03 if not lod else 0)
    for i in range(14):
        x = -15.4 + i * 2.2
        for y in (-0.8, 0.8):
            k.tube(steel, [(x, y, 10.6), (x + 1.1, y, 12.8), (x + 2.2, y, 10.6)], 0.08, 4, MID)
    for z in (10.6, 12.8):
        for y in (-0.99, 0.99):
            k.strip("led", (0, y, z), (31.4, 0.05, 0.11))
    k.box(snow, (0, 0, 13.1), (31.4, 1.9, 0.3), FROST, bevel=0.12 if not lod else 0)
    # The board the lettering hangs on, and hooded floods over the grid.
    k.box(steel, (0, -0.75, 9.45), (14.2, 0.16, 2.1), BLACK)
    # Under the lettering on the first gate; on the others the board is lit by its own arrows.
    for x, flip in ((-4.4, False), (4.4, True)):
        k.panel("chevron", (x, -0.85, 9.45), (1, 0, 0), (0, 0, 1), (3.6, 0.9), flip=flip)
    k.strip("led", (0, -0.85, 10.36), (13.6, 0.05, 0.07))
    for x in (-6.0, 6.0):
        k.box(steel, (x, -0.75, 10.45), (0.16, 0.16, 0.5), DARK)
    for x in (-10.5, -8.2, 8.2, 10.5):
        k.box(steel, (x, -0.3, 10.15), (0.9, 0.9, 0.5), DARK, bevel=0.06 if not lod else 0)
        k.strip("led", (x, -0.3, 9.87), (0.7, 0.6, 0.05))
    k.strip("led", (0, -0.85, 8.38), (13.6, 0.05, 0.07))
    for s in (-1, 1):
        k.icicles((s * 7.4, -0.8, 10.45), 14, (s * 6.0, 0, 0), (0.2, 1.1), 0.07)
    return k.build(True, 1.5)


def pier_head(lod):
    """A steel bracket under the deck; 11 m wide, 4.2 m up from its pivot to the deck."""
    k = Kit("PierHead", lod)
    k.box(steel, (0, 0, 3.75), (11.0, 2.2, 0.9), MID, bevel=0.08)
    k.box(steel, (0, 0, 0.35), (3.6, 2.6, 0.7), FROST, bevel=0.08)
    for s in (-1, 1):
        for y in (-0.9, 0.9):
            k.tube(steel, [(s * 1.4, y, 0.6), (s * 5.1, y, 3.4)], 0.2, 6, MID)
            k.tube(steel, [(s * 1.4, y, 0.6), (s * 1.4, y, 3.4)], 0.16, 6, DARK)
            k.tube(steel, [(s * 1.4, y, 3.4), (s * 3.6, y, 2.2)], 0.1, 5, DARK)
    k.icicles((-5.3, -1.1, 3.3), 30, (10.6, 0, 0), (0.3, 1.8), 0.11)
    return k.build(True, 2.0)


def pier_shaft(lod):
    """10 m of trestle, stacked or scaled in height, iced at its joints."""
    k = Kit("PierShaft", lod)
    for x in (-1.45, 1.45):
        for y in (-0.95, 0.95):
            k.box(steel, (x, y, 5), (0.5, 0.5, 10), MID, bevel=0.05 if not lod else 0)
    for i in range(2):
        a, b = i * 5.0, i * 5.0 + 5.0
        for y in (-0.95, 0.95):
            k.tube(steel, [(-1.45, y, a), (1.45, y, b)], 0.12, 5, DARK)
            k.tube(steel, [(1.45, y, a), (-1.45, y, b)], 0.12, 5, DARK)
        k.box(steel, (0, 0, a + 0.2), (3.4, 2.4, 0.35), FROST)
    k.box(ice, (0, 0, 5), (1.4, 1.0, 10), (0.5, 0.68, 0.85), bevel=0.3 if not lod else 0)
    return k.build(True, 1.5)


# The ice gallery -------------------------------------------------------------------------------


def arch(theta, a, b):
    return np.stack((a * np.cos(theta), b * np.sin(theta)), -1)


def gallery_rib(lod):
    """One steel rib of the ice tunnel with a strip round its inner face; the vault itself is
    swept at run time."""
    k = Kit("GalleryRib", lod)
    thetas = np.linspace(0, math.pi, 13 if lod else 29)
    rib = [(x, 0, z) for x, z in arch(thetas, 16.0, 16.6)]
    k.tube(steel, rib, 0.3, 4 if lod else 6, MID)
    k.glow("led", [(x, 0, z) for x, z in arch(thetas, 15.73, 16.34)], 0.09 if lod else 0.075, 3)
    for s in (-1, 1):
        k.box(steel, (s * 16.1, 0, -0.4), (1.5, 1.2, 2.0), FROST, bevel=0.08 if not lod else 0)
        for t in (0.2, 0.34):
            a = t * math.pi if s > 0 else math.pi * (1 - t)
            inner, outer = arch(np.array(a), 16.0, 16.6), arch(np.array(a), 17.2, 17.8)
            k.tube(steel, [(inner[0], 0, inner[1]), (outer[0], 0, outer[1])], 0.12, 4, DARK)
    return k.build(True, 1.0)


def icicles(lod):
    """A cluster hung from its pivot, 6 m along Y."""
    k = Kit("Icicles", lod)
    for x, y, long, r in ((0, -2.6, 1.4, 0.16), (0.1, -1.8, 3.2, 0.3), (-0.15, -1.2, 1.8, 0.2), (0, -0.2, 4.4, 0.36),
                          (0.2, 0.5, 2.0, 0.2), (-0.1, 1.3, 2.9, 0.26), (0, 2.1, 1.1, 0.14), (0.1, 2.7, 1.8, 0.18)):
        ring = [(x + r * math.cos(a), y + r * math.sin(a), 0.2) for a in np.linspace(0, math.tau, 6)[:-1]]
        tip = (x * 1.5, y, -long)
        k.mesh(ice, [*ring, tip], [(i, 5, (i + 1) % 5) for i in range(5)], (0.85, 0.97, 1.0))
    return k.build(False)


# The crown -------------------------------------------------------------------------------------


def outline(k, colour, centre, size, r):
    """A strip round the top edge of a block."""
    x, y, z = centre
    w, d, h = size
    for sy in (-1, 1):
        k.strip(colour, (x, y + sy * (d / 2 + r), z + h / 2), (w + 2 * r, r, r))
    for sx in (-1, 1):
        k.strip(colour, (x + sx * (w / 2 + r), y, z + h / 2), (r, d + 2 * r, r))


def ring(k, colour, centre, radius, r, n=24):
    x, y, z = centre
    k.glow(colour, [(x + radius * math.cos(a), y + radius * math.sin(a), z) for a in np.linspace(0, math.tau, n + 1)], r, 3)


def clad(k, centre, size, lod, seed, windows=True):
    """A block of the station: dark panels between proud ribs, a snow roof, a few lit panes."""
    x, y, z = centre
    w, d, h = size
    k.box(steel, centre, size, (0.55, 0.62, 0.74), bevel=0.8 if not lod else 0)
    k.box(snow, (x, y, z + h / 2 + 0.5), (w - 3, d - 3, 1.0), WHITE)
    if lod:
        return
    rng = np.random.default_rng(seed)
    for sy in (-1, 1):
        face = y + sy * (d / 2 + 0.3)
        for i in range(int(w // 9) + 1):
            k.box(steel, (x - w / 2 + 1 + i * (w - 2) / int(w // 9), face, z), (0.9, 0.7, h), (0.5, 0.56, 0.66))
        for level in (-0.22, 0.3):
            k.box(steel, (x, face, z + level * h), (w, 0.5, 0.7), (0.62, 0.7, 0.82))
        if windows:
            # One short run of lit ports to a face.
            at = x + rng.uniform(-w / 2 + 9, w / 2 - 21)
            level = z + h * rng.choice((0.08, -0.38))
            for i in range(4):
                k.strip("led", (at + i * 2.6, face + sy * 0.4, level), (0.8, 0.3, 0.45))


def flood(k, at, face):
    """A hooded flood on a short arm. `face` is the wall's outward direction, along x or y. The
    pool it throws is the lamps' to light, never painted."""
    x, y, z = at
    fx, fy = face
    k.box(steel, (x + fx * 0.9, y + fy * 0.9, z), (1.5, 1.5, 0.9), DARK)
    k.strip("led", (x + fx * 0.9, y + fy * 0.9, z - 0.55), (1.1, 1.1, 0.2))


def lattice(k, x, y, base, top, wide, narrow, leg, lod, clad_to=0.0, bays=10):
    """Four raking legs braced in bays; wind walls close the lower part."""
    def half(z):
        return wide - (wide - narrow) * (z - base) / (top - base)

    corners = ((-1, -1), (1, -1), (1, 1), (-1, 1))
    at = lambda c, z, out=0.0: (x + c[0] * (half(z) + out), y + c[1] * (half(z) + out), z)
    for c in corners:
        k.tube(steel, [at(c, base), at(c, top)], leg, 4 if lod else 6, FROST)
    levels = np.linspace(base, top, (bays // 2 if lod else bays) + 1)
    for z0, z1 in zip(levels, levels[1:]):
        solid = z0 < base + (top - base) * clad_to - 1
        for i in range(4):
            a, b = corners[i], corners[(i + 1) % 4]
            if solid:
                # A wind wall: two panels a face with a slot between.
                for u0, u1 in ((0.03, 0.47), (0.53, 0.97)):
                    mix = lambda u, z: tuple(np.array(at(a, z)) * (1 - u) + np.array(at(b, z)) * u)
                    quad = [mix(u0, z0 + 0.6), mix(u1, z0 + 0.6), mix(u1, z1 - 0.6), mix(u0, z1 - 0.6)]
                    shade = 0.42 + 0.16 * ((int(z0) + i) % 3)
                    k.mesh(steel, quad, [(0, 1, 2), (0, 2, 3)], (shade, shade * 1.12, shade * 1.35))
            k.tube(steel, [at(a, z1), at(b, z1)], leg * 0.5, 3, MID)
            if not solid:
                k.tube(steel, [at(a, z0), at(b, z1)], leg * 0.32, 3, MID)
                if not lod:
                    k.tube(steel, [at(b, z0), at(a, z1)], leg * 0.32, 3, MID)
    return half


def mound(k, x, y, radius, height, seed):
    """Drifted ice banked round a foot."""
    rng = np.random.default_rng(seed)
    n = 11
    ring = [(x + radius * rng.uniform(0.7, 1.25) * math.cos(a), y + radius * rng.uniform(0.7, 1.25) * math.sin(a), -3.0)
            for a in np.linspace(0, math.tau, n + 1)[:-1]]
    mid = [(x + (p[0] - x) * 0.5, y + (p[1] - y) * 0.5, height * rng.uniform(0.45, 0.8)) for p in ring]
    verts = ring + mid + [(x, y, height)]
    tris = []
    for i in range(n):
        j = (i + 1) % n
        tris += [(i, j, n + j), (i, n + j, n + i), (n + i, n + j, 2 * n)]
    k.mesh(snow, verts, tris, (0.8, 0.86, 0.96))


def derrick(lod):
    """The drilling crown: three decks of station on piles, a clad derrick, an observatory dome
    and a second tower. Lit by hooded floods and nothing else. Pivot on the ice."""
    k = Kit("Derrick", lod)
    for i, (x, y) in enumerate([(x, y) for x in (-78, -40, -4, 34, 72) for y in (-26, 26)]):
        k.box(steel, (x, y, 33), (7.0, 7.0, 66), (0.4, 0.45, 0.55), bevel=0.8 if not lod else 0)
        mound(k, x, y, 17, 11 + (i % 3) * 3, 700 + i)
    if not lod:
        for y in (-26, 26):
            for a, b in ((-78, -40), (-40, -4), (-4, 34), (34, 72)):
                k.tube(steel, [(a, y, 8), (b, y, 60)], 1.1, 4, DARK)
                k.tube(steel, [(b, y, 8), (a, y, 60)], 1.1, 4, DARK)
    clad(k, (-2, 0, 80), (92, 74, 28), lod, 1)
    clad(k, (-70, 6, 73), (48, 62, 24), lod, 2)
    clad(k, (68, -5, 79), (44, 56, 22), lod, 3)
    for x, y, z in ((-30, -37.6, 93), (32, -37.6, 93), (-74, -25.6, 84), (70, -33.6, 89)):
        flood(k, (x, y, z), (0, -1))
        flood(k, (x, -y if x > -40 else y + 63.2, z), (0, 1))
    for y in (-18, 18):
        flood(k, (-94.4, 6 + y, 84), (-1, 0))
        flood(k, (90.4, -5 + y, 89), (1, 0))

    for centre, size in (((-2, 0, 80), (92, 74, 28)), ((-70, 6, 73), (48, 62, 24)), ((68, -5, 79), (44, 56, 22))):
        outline(k, "led", centre, size, 1.3)
    for x in (-78, -4, 72):
        for y in (-30, 30):
            k.strip("tube", (x, y, 36), (1.4, 1.0, 56))

    half = lattice(k, 4, 0, 94, 238, 30, 5.0, 2.0, lod, clad_to=0.62, bays=10)
    for z in (122, 180):
        r = half(z) + 0.2
        flood(k, (4, -r - 1.2, z), (0, -1))
        flood(k, (4, r + 1.2, z), (0, 1))
    # Strips up the four legs, and hoops where the derrick's decks are.
    for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
        k.glow("led", [(4 + sx * (half(z) + 2.2), sy * (half(z) + 2.2), z) for z in (94, 238)], 1.15, 3)
    for z in (122, 151, 180, 209, 238):
        r = half(z) + 2.2
        k.glow("led" if z in (180, 238) else "tube", [(4 - r, -r, z), (4 + r, -r, z), (4 + r, r, z), (4 - r, r, z), (4 - r, -r, z)], 0.8, 3)
    k.box(steel, (4, 0, 241), (14, 14, 6), MID)
    k.box(snow, (4, 0, 244.6), (13, 13, 1.0), WHITE)
    k.tube(steel, [(4, 0, 245), (4, 0, 268)], 0.6, 4, DARK)
    k.strip("red", (4, 0, 269), (2.6, 2.6, 2.6))
    for z in (244,):
        for sx, sy in ((-1, -1), (1, 1), (-1, 1), (1, -1)):
            k.strip("red", (4 + sx * (half(min(z, 238)) + 1.6), sy * (half(min(z, 238)) + 1.6), z), (1.8, 1.8, 1.8))

    # The second, lower tower on the east deck.
    lattice(k, 70, -5, 90, 172, 13, 4.0, 1.1, lod, clad_to=0.5, bays=6)
    k.box(steel, (70, -5, 174), (9, 9, 4), MID)
    k.strip("red", (70, -5, 177.5), (1.8, 1.8, 1.8))
    flood(k, (70, -16.5, 120), (0, -1))
    for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
        k.glow("tube", [(70 + sx * 14.3, -5 + sy * 14.3, 90), (70 + sx * 5.0, -5 + sy * 5.0, 172)], 0.8, 3)
    outline(k, "led", (70, -5, 174), (9, 9, 4), 1.0)

    # The observatory dome on the west deck.
    seg = 12 if lod else 32
    r = 30.0
    profile = [(0, r * 0.93), (r * 0.12, r), (r * 0.36, r * 0.96), (r * 0.64, r * 0.77), (r * 0.86, r * 0.5), (r * 0.99, 0.6)]
    if lod:
        profile = profile[::2] + profile[-1:]
    k.lathe(snow, (-70, 6, 85), (0, 0, 1), profile, seg, (0.46, 0.52, 0.64))
    k.lathe(steel, (-70, 6, 85), (0, 0, 1), [(0, r + 1.4), (3.2, r + 1.4)], seg, DARK, caps=True)
    if not lod:
        for i in range(8):
            a = i * math.tau / 8
            k.box(steel, (-70 + (r + 1.9) * math.cos(a), 6 + (r + 1.9) * math.sin(a), 88.6), (1.0, 1.0, 0.8), DARK)
            k.strip("led", (-70 + (r + 1.9) * math.cos(a), 6 + (r + 1.9) * math.sin(a), 88.0), (0.8, 0.8, 0.2))
    ring(k, "led", (-70, 6, 88.4), r + 1.6, 0.9, 12 if lod else 32)
    ring(k, "tube", (-70, 6, 85 + r * 0.64), r * 0.79, 0.6, 12 if lod else 32)
    k.strip("red", (-70, 6, 85 + r), (1.6, 1.6, 1.6))
    # A dish and a crane, for the outline.
    axis = np.array((0.55, -0.5, 0.66))
    axis /= np.linalg.norm(axis)
    hub = np.array((84.0, 10.0, 108.0))
    k.tube(steel, [(84, 10, 90), tuple(hub)], 1.8, 6, MID)
    bowl = [(0.0, 1.0), (1.2, 7.0), (3.0, 12.5), (6.2, 18.0)]
    k.lathe(steel, tuple(hub), tuple(axis), bowl, seg, (0.55, 0.62, 0.74))
    k.lathe(steel, tuple(hub + axis * 0.6), tuple(axis), [(d * 0.96, v * 0.94) for d, v in bowl][::-1], seg, (0.35, 0.4, 0.5))
    k.tube(steel, [(-34, -10, 94), (-34, -10, 126)], 1.4, 4, MID)
    k.tube(steel, [(-34, -10, 122), (-112, -52, 138)], 1.0, 4, FROST)
    k.tube(steel, [(-34, -10, 138), (-112, -52, 138)], 0.35, 3, DARK)
    k.tube(steel, [(-34, -10, 138), (-34, -10, 122)], 0.7, 4, DARK)
    k.glow("led", [(-34, -10, 123.6), (-112, -52, 139.6)], 0.9, 3)
    k.glow("led", [(-34, -10, 139.4), (-112, -52, 139.4)], 0.6, 3)
    k.glow("tube", [(-34, -10, 94), (-34, -10, 139)], 0.8, 3)
    # The dish's rim.
    side = np.cross(axis, (0, 0, 1))
    side /= np.linalg.norm(side)
    over = np.cross(axis, side)
    k.glow("led", [tuple(hub + axis * 6.4 + 18.3 * (side * math.cos(a) + over * math.sin(a))) for a in np.linspace(0, math.tau, 25)], 0.75, 3)
    k.strip("red", (-112, -52, 139), (1.4, 1.4, 1.4))
    return k.build(False)


def dress(k):
    """What makes the cabin block read close up: framed plates proud of the walls, a lit door
    under a hood with its stair, pipes, roof plant, drifted snow and icicles at the eaves."""
    rng = np.random.default_rng(521)
    for side in (-1, 1):
        for level, high in ((8.6, 3.6), (13.3, 3.2)):
            for i in range(7):
                x = -13.2 + i * 4.4
                if side < 0 and level < 10 and i == 4:
                    continue
                shade = rng.uniform(0.5, 1.0)
                k.box(steel, (x, side * 7.45, level), (3.7, 0.5, high), (shade * 0.82, shade * 0.93, shade * 1.1))
                if (i + int(level)) % 3 == 0:
                    for slat in range(4):
                        k.box(steel, (x, side * 7.75, level - 0.9 + slat * 0.6), (2.6, 0.25, 0.22), DARK)
    # The door: a warm opening in a deep frame, a hood over it and a stair to the snow.
    k.strip("dim", (4.4, -7.35, 8.3), (1.7, 0.2, 3.2))
    for dx in (-1.15, 1.15):
        k.box(steel, (4.4 + dx, -7.7, 8.4), (0.45, 0.8, 3.9), FROST)
        k.strip("led", (4.4 + dx * 0.78, -8.15, 8.3), (0.12, 0.12, 3.6))
    k.strip("led", (4.4, -8.15, 10.2), (2.0, 0.12, 0.12))
    k.box(steel, (4.4, -8.2, 10.6), (3.6, 1.9, 0.35), FROST)
    k.box(snow, (4.4, -8.2, 10.95), (3.4, 1.7, 0.4), WHITE)
    k.box(steel, (4.4, -8.9, 6.35), (4.2, 2.8, 0.3), MID)
    for i in range(12):
        k.box(steel, (6.8 + i * 0.55, -9.4, 6.1 - i * 0.5), (0.6, 1.6, 0.16), MID)
    k.tube(steel, [(2.3, -10.2, 6.4), (2.3, -10.2, 7.7), (6.5, -10.2, 7.7), (13.3, -10.2, 1.6)], 0.09, 4, FROST)
    # Eaves: a steel lip, a lumpy load of snow above it and icicles below.
    for side in (-1, 1):
        k.box(steel, (0, side * 7.5, 16.0), (32.6, 0.6, 0.5), FROST)
        k.icicles((-15.8, side * 7.7, 15.75), 30, (31.6, 0, 0), (0.3, 1.5), 0.11)
        for i in range(11):
            x = -14.4 + i * 2.9 + rng.uniform(-0.6, 0.6)
            k.box(snow, (x, side * 6.6, 16.35), (rng.uniform(2.4, 4.2), rng.uniform(1.6, 2.6), rng.uniform(0.5, 1.3)), WHITE)
    k.icicles((-12.3, -5.8, 21.9), 16, (12.6, 0, 0), (0.3, 1.1), 0.09)
    # Plant on the roof and pipes down the gable.
    for x, y, r, h in ((6, 2, 1.5, 3.2), (10.5, -2.5, 1.1, 2.2), (13.5, 2.5, 0.8, 4.4)):
        k.lathe(steel, (x, y, 16.6), (0, 0, 1), [(0, r), (h, r), (h + 0.4, r * 0.55)], 10, FROST, caps=True)
    for y in (-3.0, -1.6):
        k.tube(steel, [(15.9, y, 16.3), (16.8, y, 15.6), (16.8, y, 2.0)], 0.35, 6, MID)
    for x in (-12, 0, 12):
        k.tube(steel, [(x, -5, 0.4), (x + 6 if x < 12 else x - 6, -5, 5.8)], 0.28, 4, DARK)


def outpost(lod):
    """A satellite of the station: a cabin block on stilts, a dish and a mast, lit by one
    flood. Pivot on the ice; faces -Y."""
    k = Kit("Outpost", lod)
    for x in (-12, 0, 12):
        for y in (-5, 5):
            k.box(steel, (x, y, 3), (1.2, 1.2, 6), DARK)
    clad(k, (0, 0, 11), (32, 14, 10), lod, 9)
    clad(k, (-6, 0, 19), (13, 11, 6), lod, 10, windows=False)
    outline(k, "led", (0, 0, 11), (32.6, 14.8, 10), 0.22)
    outline(k, "tube", (-6, 0, 19), (13.4, 11.4, 6), 0.2)
    for sx, sy in ((-1, -1), (1, 1)):
        k.glow("tube", [(-22 + sx * 3.4, sy * 3.4, 0), (-22 + sx * 1.15, sy * 1.15, 46)], 0.16, 3)
    flood(k, (7, -7.4, 15.5), (0, -1))
    flood(k, (-9, -7.4, 15.5), (0, -1))
    for i in range(3):
        k.strip("led", (-9 + i * 2.4, -5.7, 19.5), (0.7, 0.3, 0.45))
    axis = np.array((0.2, -0.6, 0.77))
    axis /= np.linalg.norm(axis)
    hub = np.array((9.0, 1.0, 24.0))
    k.tube(steel, [(9, 1, 16), tuple(hub)], 0.6, 5, MID)
    bowl = [(0.0, 0.6), (0.5, 3.4), (1.3, 6.0), (2.6, 8.0)]
    k.lathe(steel, tuple(hub), tuple(axis), bowl, 8 if lod else 22, FROST)
    k.lathe(steel, tuple(hub + axis * 0.3), tuple(axis), [(d * 0.95, v * 0.94) for d, v in bowl][::-1], 8 if lod else 22, (0.4, 0.46, 0.58))
    lattice(k, -22, 0, 0, 46, 3.2, 1.0, 0.3, lod, bays=6)
    k.strip("red", (-22, 0, 47), (1.2, 1.2, 1.2))
    for i, (x, y) in enumerate(((-13, 2), (4, -3), (15, 4))):
        mound(k, x, y, 8, 3.2, 800 + i)
    if not lod:
        dress(k)
    return k.build(False)


def pylon(lod):
    """A bridge mast beside the deck where it crosses a crevasse: stays down to the deck's
    edge, a red light aloft and a flood over the crossing. Pivot at deck level, arm to -X."""
    k = Kit("Pylon", lod)
    k.tube(steel, [(0.4, 0, -40), (0.4, 0, 24)], 0.6, 6, MID)
    k.tube(steel, [(0.4, 0, -22), (-3.6, 0, -7)], 0.4, 5, DARK)
    for y in (-22, -13, 13, 22):
        k.tube(steel, [(0.4, 0, 22.6), (0.0, y, -0.4)], 0.09, 3, FROST)
        k.glow("tube", [(0.3, 0, 22.4), (-0.1, y, -0.4)], 0.07, 3)
    k.strip("led", (-0.25, 0, 3.0), (0.14, 0.14, 38.0))
    k.tube(steel, [(0.4, 0, 12), (-2.2, 0, 12.6)], 0.16, 4, MID)
    k.box(steel, (-2.4, 0, 12.45), (0.9, 0.6, 0.34), DARK)
    k.strip("led", (-2.42, 0, 12.24), (0.66, 0.4, 0.06))
    k.strip("red", (0.4, 0, 24.5), (0.8, 0.8, 0.8))
    return k.build(True, 1.0)


# Lamps and props -------------------------------------------------------------------------------


def flood_pole(lod):
    """A work light on a 9 m mast, its hooded head hung toward -X."""
    k = Kit("FloodPole", lod)
    k.tube(steel, [(0, 0, -9.0), (0, 0, 9.0)], 0.16, 6, MID)
    k.box(steel, (0, 0, 0.0), (0.7, 0.7, 0.5), DARK, bevel=0.06)
    # Braced back to the trestle under the deck.
    k.tube(steel, [(0, 0, -4.0), (-2.2, 0, -6.4)], 0.1, 5, DARK)
    k.tube(steel, [(0, 0, 8.6), (-0.9, 0, 9.35), (-2.1, 0, 9.3)], 0.08, 5, MID)
    k.tube(steel, [(0, 0, 7.6), (-1.1, 0, 9.2)], 0.05, 4, DARK)
    k.box(steel, (-2.3, 0, 9.18), (0.9, 0.56, 0.3), DARK, bevel=0.07)
    k.box(snow, (-2.3, 0, 9.38), (0.82, 0.5, 0.12), FROST, bevel=0.05)
    k.strip("led", (-2.32, 0, 9.01), (0.66, 0.4, 0.04))
    return k.build(True, 0.8)


def marker(lod):
    """A snow marker mast with reflecting bands and a red aviation light."""
    k = Kit("Marker", lod)
    k.tube(steel, [(0, 0, -9.0), (0, 0, 7.0)], 0.08, 5, MID)
    for z in (3.2, 4.4, 5.6):
        k.lathe(steel, (0, 0, z), (0, 0, 1), [(0, 0.13), (0.45, 0.13)], 6, (1.6, 0.6, 0.12))
    for s in (-1, 1):
        k.tube(steel, [(0, 0, 4.0), (s * 0.9, 0, -1.6)], 0.02, 3, DARK)
    k.strip("tube", (0, -0.11, 3.9), (0.07, 0.05, 5.4))
    k.box(steel, (0, 0, 7.05), (0.34, 0.34, 0.12), DARK)
    k.strip("red", (0, 0, 7.24), (0.26, 0.26, 0.26))
    return k.build(False)


def cabin(lod):
    """A station cabin on stilts, lit from inside."""
    k = Kit("Cabin", lod)
    for x in (-1.7, 1.7):
        for y in (-5, 0, 5):
            k.box(steel, (x, y, 1.2), (0.3, 0.3, 2.4), DARK)
    k.box(steel, (0, 0, 4.4), (4.6, 12, 4.0), MID, bevel=0.35 if not lod else 0)
    k.box(snow, (0, 0, 6.65), (4.3, 11.6, 0.6), WHITE, bevel=0.25 if not lod else 0)
    for s in (-1, 1):
        k.panel("windows", (s * 2.33, 0, 4.6), (0, s, 0), (0, 0, 1), (10.2, 1.5))
    outline(k, "led", (0, 0, 4.4), (4.6, 12, 4.0), 0.1)
    k.tube(steel, [(1.6, 5, 6.6), (1.6, 5, 10.5)], 0.07, 4, DARK)
    k.strip("red", (1.6, 5, 10.65), (0.25, 0.25, 0.25))
    if not lod:
        k.icicles((-2.3, -5.8, 2.4), 20, (0, 11.6, 0), (0.2, 0.9), 0.07)
    drift(k, -1.9, -5.0, 1.6, 51, -6.0, 6.0, 8)
    return k.build(True, 1.5)


def dish(lod):
    """A tracking dish on a pedestal, 9 m across, turned up at the sky."""
    k = Kit("Dish", lod)
    seg = 8 if lod else 24
    k.box(steel, (0, 0, 2.0), (2.4, 2.4, 4.0), MID, bevel=0.3 if not lod else 0)
    axis = np.array((0.1, -0.6, 0.8))
    axis /= np.linalg.norm(axis)
    hub = np.array((0.0, 0.0, 5.4))
    bowl = [(0.0, 0.4), (0.3, 1.9), (0.8, 3.3), (1.6, 4.5)]
    k.lathe(steel, tuple(hub), tuple(axis), bowl, seg, FROST)
    k.lathe(steel, tuple(hub + axis * 0.16), tuple(axis), [(d * 0.95, v * 0.94) for d, v in bowl][::-1], seg, (0.55, 0.6, 0.7))
    side = np.cross(axis, (0, 0, 1))
    side /= np.linalg.norm(side)
    over = np.cross(axis, side)
    k.glow("led", [tuple(hub + axis * 1.66 + 4.56 * (side * math.cos(a) + over * math.sin(a))) for a in np.linspace(0, math.tau, seg + 1)], 0.11, 3)
    tip = hub + axis * 3.4
    for x in (-3.4, 3.4):
        k.tube(steel, [tuple(hub + np.array((x, 0, 0)) + axis * 0.9), tuple(tip)], 0.08, 4, DARK)
    k.strip("red", tuple(tip), (0.28, 0.28, 0.28))
    drift(k, 1.1, 3.6, 1.2, 61, -2.0, 2.0, 5)
    return k.build(True, 1.5)


def deck_carrier(lod):
    """Not placed: the loader hangs the deck's maps on it, where the road hook finds them."""
    k = Kit("PolarDeck", lod)
    k.box(steel, (0, 0, 0), (0.02, 0.02, 0.02), BLACK)
    return k.build(False)


MODULES = [
    ("PolarDeck", deck_carrier, False),
    ("Barrier", lambda lod: barrier(lod), True),
    ("BarrierLeft", lambda lod: barrier(lod, -1), True),
    ("Kerb", kerb, False),
    ("StartGate", start_gate, False),
    ("PierHead", pier_head, False),
    ("PierShaft", pier_shaft, False),
    ("GalleryRib", gallery_rib, True),
    ("Icicles", icicles, False),
    ("Derrick", derrick, True),
    ("Outpost", outpost, True),
    ("Pylon", pylon, False),
    ("FloodPole", flood_pole, False),
    ("Marker", marker, False),
    ("Cabin", cabin, True),
    ("Dish", dish, True),
]
