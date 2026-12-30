"""Leviathan Causeway's own maps: tidal masonry, weathered bone, wet iron and the lamp atlas."""

import numpy as np
from surfaces import coords, grey, pack, speckle
from tex import fbm, save, smooth, tiling

SIZE = 1024
# Regions of the lamp atlas in [0, 1] with V up: (u0, v0, u1, v1). kit.py maps onto them.
ATLAS = {
    "chevron": (0.0, 0.5, 1.0, 1.0),
    "sodium": (0.02, 0.27, 0.23, 0.48),
    "hot": (0.27, 0.27, 0.48, 0.48),
    "dim": (0.52, 0.27, 0.73, 0.48),
    "cold": (0.77, 0.27, 0.98, 0.48),
    "pane": (0.02, 0.02, 0.48, 0.23),
    "red": (0.52, 0.02, 0.73, 0.23),
}
COLOURS = {
    "sodium": (1.0, 0.56, 0.16),
    "hot": (1.0, 0.82, 0.5),
    "dim": (0.34, 0.17, 0.05),
    "cold": (0.55, 0.8, 0.86),
    "red": (1.0, 0.12, 0.04),
}


def courses(u, v, rows, seed, blocks=(2, 5)):
    """Distance to the nearest joint of coursed blocks, in shares of the image, and a tone a block."""
    rng = np.random.default_rng(seed)
    row = np.floor(v * rows).astype(int) % rows
    d = np.minimum(v * rows % 1, 1 - v * rows % 1) / rows
    tone = np.zeros_like(u)
    for i in range(rows):
        cuts = np.sort(rng.random(int(rng.integers(*blocks))))
        on = row == i
        x = u[on]
        k = np.searchsorted(cuts, x) % len(cuts)
        tone[on] = rng.random(len(cuts))[k]
        near = np.min([np.minimum(np.abs(x - c), 1 - np.abs(x - c)) for c in cuts], axis=0)
        d[on] = np.minimum(d[on], near)
    return d, tone


def stone(out, metres=8.0):
    u, v = coords(SIZE)
    px = 1 / SIZE
    fine, coarse = fbm(SIZE, 96, 301, 4), fbm(SIZE, 7, 302, 5)
    warp_u = u + (fbm(SIZE, 12, 303, 3) - 0.5) * 0.012
    warp_v = v + (fbm(SIZE, 12, 304, 3) - 0.5) * 0.012
    d, tone = courses(warp_u % 1, warp_v % 1, 9, 305)
    joint = smooth(0.0045 + px, 0.0012, d)
    pits = speckle(SIZE, 306, 2600, (1.0, 5.0))
    weed = smooth(0.52, 0.72, fbm(SIZE, 5, 307, 5)) * smooth(0.35, 0.65, fbm(SIZE, 30, 308, 3))
    streak = smooth(0.55, 0.8, tiling(SIZE, 46, 309, 4))
    height = smooth(0.0, 0.016, d) * 0.07 + (coarse - 0.5) * 0.12 + (fine - 0.5) * 0.025 - pits / SIZE * metres * 0.6
    value = 0.2 + (tone - 0.5) * 0.09 + (fine - 0.5) * 0.12 + (coarse - 0.5) * 0.1
    value = value * (1 - joint * 0.55) * (1 - streak * 0.25)
    base = grey(value, (0.92, 1.0, 1.04))
    base += (grey(value * 0.62, (0.55, 1.0, 0.72)) - base) * weed[..., None]
    rough = np.clip(0.62 + (fine - 0.5) * 0.3 - streak * 0.28 + weed * 0.2 + joint * 0.2, 0.2, 1)
    pack(out, "stone", base, height, metres, rough, 0.02, 1 - joint * 0.35, 1.0, 86)


def bone(out, metres=10.0):
    """Weathered bone: smooth and pale over broad stains, freckled with pores, split here and
    there by a single clean crack. No grain that could be taken for bark."""
    u, v = coords(SIZE)
    fine, coarse = fbm(SIZE, 128, 321, 3), fbm(SIZE, 4, 322, 5)
    bend = (fbm(SIZE, 5, 323, 4) - 0.5) * 0.2
    lines = fbm(SIZE, 4, 325, 4)
    lines = lines[np.arange(SIZE)[:, None], (np.arange(SIZE)[None, :] + (bend * SIZE).astype(int)) % SIZE]
    crack = smooth(0.009, 0.002, np.abs(lines - 0.5)) * smooth(0.5, 0.68, fbm(SIZE, 5, 326, 3))
    pores = speckle(SIZE, 327, 5200, (0.8, 3.6)) * smooth(0.45, 0.65, fbm(SIZE, 7, 331, 4))
    crust = smooth(0.62, 0.76, fbm(SIZE, 8, 328, 5))
    barnacle = speckle(SIZE, 329, 2000, (2.0, 9.0)) * crust
    height = (coarse - 0.5) * 0.1 + (fine - 0.5) * 0.008 - crack * 0.07 - pores / SIZE * metres * 0.8 + barnacle / SIZE * metres * 1.2
    value = 0.36 + (coarse - 0.5) * 0.34 + (fine - 0.5) * 0.04 - crack * 0.2 - smooth(0.3, 2.0, pores) * 0.09
    base = grey(value, (1.0, 0.98, 0.91))
    weed = smooth(0.58, 0.74, fbm(SIZE, 4, 330, 5))
    base += (grey(value * 0.55, (0.62, 0.92, 0.82)) - base) * weed[..., None]
    base += (grey(value * 1.25, (0.95, 1.0, 1.0)) - base) * smooth(1.0, 4.0, barnacle)[..., None]
    rough = np.clip(0.46 + (coarse - 0.5) * 0.3 + crack * 0.3 + crust * 0.25 - weed * 0.15, 0.25, 1)
    ao = np.clip(1 - crack * 0.5 - smooth(0.5, 3.0, pores) * 0.3, 0, 1)
    pack(out, "bone", base, height, metres, rough, 0.04, ao, 1.0, 86)


def rock(out, metres=8.0):
    """Basalt: big broken facets and a few long joints, wet, with no course or mortar."""
    fine, mid, coarse = fbm(SIZE, 160, 361, 3), fbm(SIZE, 18, 362, 4), fbm(SIZE, 5, 363, 5)
    joints = fbm(SIZE, 6, 364, 3, cells_y=3)
    cross = fbm(SIZE, 4, 365, 3, cells_y=9)
    split = np.maximum(smooth(0.018, 0.004, np.abs(joints - 0.5)), smooth(0.012, 0.003, np.abs(cross - 0.55)) * smooth(0.4, 0.6, coarse))
    pits = speckle(SIZE, 366, 2600, (1.0, 6.0))
    height = (coarse - 0.5) * 0.3 + (mid - 0.5) * 0.14 + (fine - 0.5) * 0.02 - split * 0.11 - pits / SIZE * metres * 0.5
    value = 0.2 + (coarse - 0.5) * 0.12 + (mid - 0.5) * 0.1 + (fine - 0.5) * 0.08 - split * 0.09
    base = grey(value, (0.93, 0.99, 1.06))
    weed = smooth(0.56, 0.72, fbm(SIZE, 6, 367, 5))
    base += (grey(value * 0.7, (0.6, 0.98, 0.74)) - base) * weed[..., None]
    rough = np.clip(0.42 + (mid - 0.5) * 0.5 + split * 0.3 + weed * 0.2, 0.2, 1)
    pack(out, "rock", base, height, metres, rough, 0.02, 1 - split * 0.45, 1.0, 86)


def iron(out, metres=4.0):
    u, v = coords(SIZE)
    px = 1 / SIZE
    fine, coarse = fbm(SIZE, 160, 341, 3), fbm(SIZE, 6, 342, 5)
    d, tone = courses(u, v, 4, 343, (2, 4))
    seam = smooth(0.004, 0.001, d)
    rivets = np.zeros_like(u)
    for i in range(4):
        for dv in (0.024, -0.024):
            dy = (v - (i / 4 + dv) + 0.5) % 1 - 0.5
            dx = (u * 24 % 1 - 0.5) / 24
            rivets = np.maximum(rivets, np.sqrt(np.maximum(1 - (dx * dx + dy * dy) / 0.0062**2, 0)))
    rust = smooth(0.52, 0.7, fbm(SIZE, 9, 344, 5))
    run = smooth(0.55, 0.85, tiling(SIZE, 60, 345, 3)) * smooth(0.3, 0.6, coarse)
    height = rivets * 0.012 - seam * 0.01 + (fine - 0.5) * 0.004 + rust * (fine - 0.5) * 0.012
    value = 0.24 + (tone - 0.5) * 0.06 + (fine - 0.5) * 0.07 - seam * 0.14 + rivets * 0.07
    base = grey(value, (0.9, 0.98, 1.06))
    corroded = grey(value * 0.95, (1.18, 0.8, 0.55))
    base += (corroded - base) * np.maximum(rust, run * 0.6)[..., None]
    rough = np.clip(0.44 + (fine - 0.5) * 0.25 + rust * 0.3, 0.2, 1)
    pack(out, "iron", base, height, metres, rough, 0.7 - rust * 0.45, 1 - seam * 0.4, 1.0, 86)


def glow(out):
    canvas = np.zeros((SIZE, SIZE, 3), np.float32) + np.array((0.02, 0.016, 0.012), np.float32)

    def box(name):
        u0, v0, u1, v1 = ATLAS[name]
        return int(u0 * SIZE), int(v0 * SIZE), int(u1 * SIZE), int(v1 * SIZE)

    for name, colour in COLOURS.items():
        x0, y0, x1, y1 = box(name)
        canvas[y0 - 8 : y1 + 8, x0 - 8 : x1 + 8] = colour
    # Lantern glass: a hot core behind iron glazing bars.
    x0, y0, x1, y1 = box("pane")
    w, h = x1 - x0, y1 - y0
    gx, gy = np.meshgrid(np.linspace(0, 1, w, dtype=np.float32), np.linspace(0, 1, h, dtype=np.float32))
    core = 0.45 + 0.55 * np.exp(-(((gy - 0.45) / 0.3) ** 2))
    bars = smooth(0.42, 0.47, np.abs(gx * 8 % 1 - 0.5))
    lattice = 1 - np.maximum(bars, smooth(0.03, 0.015, np.abs(gy - 0.62)))
    canvas[y0:y1, x0:x1] = (core * lattice)[..., None] * np.array((1.0, 0.68, 0.3), np.float32)
    # Chevrons: three arrows of sodium lenses pointing to +U.
    x0, y0, x1, y1 = box("chevron")
    w, h = x1 - x0, y1 - y0
    gx, gy = np.meshgrid(np.arange(w, dtype=np.float32), np.arange(h, dtype=np.float32))
    lean = gx + np.abs(gy - h / 2) * 0.8
    arrows = np.zeros((h, w), np.float32)
    for start in (0.14, 0.42, 0.7):
        arrows = np.maximum(arrows, smooth(start * w - 3, start * w + 3, lean) * smooth(start * w + 0.14 * w + 3, start * w + 0.14 * w - 3, lean))
    arrows *= (gy > h * 0.12) & (gy < h * 0.88)
    cell = 32
    lens = smooth(14.0, 11.0, np.hypot(gx % cell - cell / 2, gy % cell - cell / 2))
    hot = smooth(12.0, 0.0, np.hypot(gx % cell - cell / 2, gy % cell - cell / 2))
    lit = lens * (arrows * (0.75 + 0.25 * hot) + (1 - arrows) * 0.03)
    canvas[y0:y1, x0:x1] = lit[..., None] * np.array((1.0, 0.5, 0.09), np.float32) + (lens * arrows * hot * 0.22)[..., None]
    save(out / "glow.webp", canvas, 92)


def build(out):
    stone(out)
    rock(out)
    bone(out)
    iron(out)
    glow(out)
