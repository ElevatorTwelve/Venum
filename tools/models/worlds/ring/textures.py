"""Halo Station's own maps: hull plating, radiator ribbing, thermal foil, solar cells and the
lamp atlas with its window bands."""

import numpy as np
from surfaces import coords, grey, pack, speckle
from tex import fbm, save, smooth, tiling

SIZE = 1024
# Regions of the lamp atlas in [0, 1] with V up: (u0, v0, u1, v1). kit.py maps onto them.
# "rows" and "sparse" run the whole width and repeat along U.
ATLAS = {
    "chevron": (0.0, 0.75, 1.0, 1.0),
    "rows": (0.0, 0.53, 1.0, 0.72),
    "sparse": (0.0, 0.31, 1.0, 0.5),
    "amber": (0.02, 0.17, 0.23, 0.28),
    "warm": (0.27, 0.17, 0.48, 0.28),
    "ember": (0.52, 0.17, 0.73, 0.28),
    "red": (0.77, 0.17, 0.98, 0.28),
    "white": (0.02, 0.02, 0.23, 0.13),
}
COLOURS = {
    "amber": (1.0, 0.55, 0.13),
    "warm": (1.0, 0.8, 0.5),
    "ember": (0.34, 0.15, 0.03),
    "red": (1.0, 0.1, 0.04),
    "white": (0.85, 0.92, 1.0),
}


def near(u, at):
    d = np.abs(u - at) % 1
    return np.minimum(d, 1 - d)


def plates(u, v, rows, seed, cuts=(2, 6)):
    """Distance to the nearest seam of staggered plates, in shares of the image, and a tone each."""
    rng = np.random.default_rng(seed)
    row = np.floor(v * rows).astype(int) % rows
    d = np.minimum(v * rows % 1, 1 - v * rows % 1) / rows
    tone = np.zeros_like(u)
    for i in range(rows):
        at = np.sort(rng.integers(0, 16, int(rng.integers(*cuts)))) / 16
        at = np.unique(at)
        on = row == i
        x = u[on]
        k = np.searchsorted(at, x) % len(at)
        tone[on] = rng.random(len(at))[k]
        d[on] = np.minimum(d[on], np.min([near(x, c) for c in at], axis=0))
    return d, tone


def split(rng, x0, y0, x1, y1, out, depth=0):
    """Cut a rectangle of texels in two, across its longer side, until the pieces are plates."""
    w, h = x1 - x0, y1 - y0
    if depth > 1 and (max(w, h) < 190 or (depth > 3 and rng.random() < 0.3) or depth > 6):
        out.append((x0, y0, x1, y1))
        return
    share = rng.uniform(0.3, 0.7)
    if w >= h:
        at = x0 + int(w * share) // 8 * 8
        split(rng, x0, y0, at, y1, out, depth + 1)
        split(rng, at, y0, x1, y1, out, depth + 1)
    else:
        at = y0 + int(h * share) // 8 * 8
        split(rng, x0, y0, x1, at, out, depth + 1)
        split(rng, x0, at, x1, y1, out, depth + 1)


def hull(out, metres=12.0):
    """Plating of the pressure hull: plates of many sizes, hatches, fasteners, scorch."""
    u, v = coords(SIZE)
    px = 1 / SIZE
    fine, coarse = fbm(SIZE, 128, 701, 3), fbm(SIZE, 5, 702, 4)
    rng = np.random.default_rng(703)
    plate = []
    split(rng, 0, 0, SIZE, SIZE, plate)
    tone = np.zeros_like(u)
    d = np.zeros_like(u)
    lip = np.zeros_like(u)
    rivet = np.zeros_like(u)
    for x0, y0, x1, y1 in plate:
        if x1 - x0 < 2 or y1 - y0 < 2:
            continue
        gx, gy = np.meshgrid(np.arange(x1 - x0, dtype=np.float32) + 0.5, np.arange(y1 - y0, dtype=np.float32) + 0.5)
        edge = np.minimum(np.minimum(gx, x1 - x0 - gx), np.minimum(gy, y1 - y0 - gy))
        d[y0:y1, x0:x1] = edge / SIZE
        tone[y0:y1, x0:x1] = rng.random()
        lip[y0:y1, x0:x1] = rng.random() < 0.3
        if rng.random() < 0.45:
            dots = np.hypot((gx % 24) - 12, (gy % 24) - 12) < 2.6
            rivet[y0:y1, x0:x1] = dots & (edge > 7) & (edge < 17)
    seam = smooth(0.0028 + px, 0.0008, d)
    hatch = np.zeros_like(u)
    raised = np.zeros_like(u)
    for _ in range(12):
        cx, cy = rng.integers(0, 32, 2) / 32
        w, h = rng.integers(1, 4, 2) / 64
        box = np.maximum(near(u, cx) - w, near(v, cy) - h)
        hatch = np.maximum(hatch, smooth(0.0022, 0.0004, np.abs(box)))
        raised = np.maximum(raised, smooth(px, -px, box))
    streak = smooth(0.58, 0.82, tiling(SIZE, 90, 706, 3)) * smooth(0.4, 0.7, coarse)
    pits = speckle(SIZE, 707, 900, (0.8, 3.0))
    height = -seam * 0.05 - hatch * 0.025 + raised * 0.03 + rivet * 0.012 + lip * 0.035 + (tone - 0.5) * 0.02 - pits / SIZE * metres * 0.3
    value = 0.66 + (tone - 0.5) * 0.16 + (fine - 0.5) * 0.06 + (coarse - 0.5) * 0.08 + raised * 0.04 + rivet * 0.05
    value = value * (1 - seam * 0.36) * (1 - hatch * 0.4) * (1 - streak * 0.18)
    base = grey(value, (0.99, 1.0, 1.02))
    rough = np.clip(0.5 + (tone - 0.5) * 0.24 + (fine - 0.5) * 0.2 + streak * 0.2 + seam * 0.25, 0.25, 1)
    pack(out, "hull", base, height, metres, rough, 0.3, 1 - seam * 0.45, 1.0, 88)


def rib(out, metres=6.0):
    """Radiators and service trunking: ribs, grilles and pipe runs."""
    u, v = coords(SIZE)
    fine = fbm(SIZE, 128, 711, 3)
    d, tone = plates(u, v, 4, 712, (2, 5))
    seam = smooth(0.005, 0.0015, d)
    band = np.floor(v * 4).astype(int) % 4
    slats = 0.5 - 0.5 * np.cos(u * np.pi * 2 * np.where(band % 2 == 0, 48, 20))
    slats = np.where(tone > 0.4, slats, smooth(0.3, 0.45, near(v * 16 % 1, 0.0)))
    height = slats * 0.05 - seam * 0.04
    value = (0.42 + slats * 0.22 + (tone - 0.5) * 0.12 + (fine - 0.5) * 0.06) * (1 - seam * 0.5)
    rough = np.clip(0.55 + (fine - 0.5) * 0.25, 0.25, 1)
    pack(out, "rib", grey(value, (0.97, 0.99, 1.03)), height, metres, rough, 0.45, 0.6 + 0.4 * slats, 1.0, 86)


def foil(out, metres=5.0):
    """Creased thermal blanket, taped at its joins."""
    u, v = coords(SIZE)
    a, b = fbm(SIZE, 9, 721, 4), fbm(SIZE, 23, 722, 3)
    crease = np.abs(a - 0.5) * 2
    tape = smooth(0.004, 0.0015, np.minimum(near(u * 4, 0.0) / 4, near(v * 4, 0.0) / 4))
    height = crease * 0.1 + (b - 0.5) * 0.04
    value = 0.45 + (b - 0.5) * 0.25 + (a - 0.5) * 0.2 - tape * 0.2
    rough = np.clip(0.3 + (b - 0.5) * 0.3 + tape * 0.3, 0.15, 1)
    pack(out, "foil", grey(value, (1.0, 0.82, 0.56)), height, metres, rough, 0.85, 1.0, 1.0, 86)


def cells(out, metres=12.0):
    """Solar cells: dark blue glass in a bright frame."""
    u, v = coords(SIZE)
    fine = fbm(SIZE, 64, 731, 3)
    big = np.minimum(near(u * 3, 0.0) / 3, near(v * 3, 0.0) / 3)
    little = np.minimum(near(u * 24, 0.0) / 24, near(v * 36, 0.0) / 36)
    frame = smooth(0.008, 0.004, big)
    grid = smooth(0.0018, 0.0006, little)
    value = 0.07 + (tiling(SIZE, 24, 732, 36) - 0.5) * 0.05 + (fine - 0.5) * 0.02
    base = grey(value, (0.45, 0.62, 1.4))
    base += (grey(np.full_like(value, 0.3), (1, 1, 1)) - base) * np.maximum(frame, grid * 0.5)[..., None]
    height = frame * 0.05 + grid * 0.008
    rough = np.clip(0.42 + frame * 0.2 + grid * 0.15, 0.3, 1)
    pack(out, "cells", base, height, metres, rough, 0.2, 1.0, 1.0, 86)


def glow(out):
    canvas = np.zeros((SIZE, SIZE, 3), np.float32)

    def box(name):
        u0, v0, u1, v1 = ATLAS[name]
        return int(u0 * SIZE), int(v0 * SIZE), int(u1 * SIZE), int(v1 * SIZE)

    for name, colour in COLOURS.items():
        x0, y0, x1, y1 = box(name)
        canvas[y0 - 8 : y1 + 8, x0 - 8 : x1 + 8] = colour
    # Window bands: small panes in decks, most of them dark, lit in clusters.
    for name, share, decks, seed in (("rows", 0.62, 4, 741), ("sparse", 0.24, 3, 742)):
        x0, y0, x1, y1 = box(name)
        h, w = y1 - y0, x1 - x0
        rng = np.random.default_rng(seed)
        strip = np.zeros((h, w, 3), np.float32) + np.array((0.012, 0.009, 0.008), np.float32)
        deck = h // decks
        for j in range(decks):
            x = 0
            while x < w:
                run = int(rng.integers(2, 12))
                on = rng.random() < share
                warm = rng.random()
                for _ in range(run):
                    if x + 7 > w:
                        break
                    if on and rng.random() < 0.85:
                        colour = np.array((1.0, 0.56 + 0.2 * warm, 0.18 + 0.3 * warm * warm), np.float32)
                        strip[j * deck + deck // 4 : j * deck + deck * 3 // 4, x + 1 : x + 6] = colour * rng.uniform(0.45, 1.0)
                    x += 8
                x += int(rng.integers(1, 6)) * 8
        canvas[y0:y1, x0:x1] = strip
    # Chevrons: three arrows of amber lenses pointing to +U.
    x0, y0, x1, y1 = box("chevron")
    w, h = x1 - x0, y1 - y0
    gx, gy = np.meshgrid(np.arange(w, dtype=np.float32), np.arange(h, dtype=np.float32))
    lean = gx + np.abs(gy - h / 2) * 0.8
    arrows = np.zeros((h, w), np.float32)
    for start in (0.14, 0.42, 0.7):
        arrows = np.maximum(arrows, smooth(start * w - 3, start * w + 3, lean) * smooth(start * w + 0.14 * w + 3, start * w + 0.14 * w - 3, lean))
    arrows *= (gy > h * 0.14) & (gy < h * 0.86)
    cell = 32
    lens = smooth(14.0, 11.0, np.hypot(gx % cell - cell / 2, gy % cell - cell / 2))
    hot = smooth(12.0, 0.0, np.hypot(gx % cell - cell / 2, gy % cell - cell / 2))
    lit = lens * (arrows * (0.75 + 0.25 * hot) + (1 - arrows) * 0.025)
    canvas[y0:y1, x0:x1] = lit[..., None] * np.array((1.0, 0.5, 0.08), np.float32) + (lens * arrows * hot * 0.2)[..., None]
    save(out / "glow.webp", canvas, 92)


def build(out):
    hull(out)
    rib(out)
    foil(out)
    cells(out)
    glow(out)
