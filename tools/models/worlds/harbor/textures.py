"""Neon Harbor's own textures: three window atlases and the sign atlas."""

import json

import numpy as np
from bake import lettering
from surfaces import coords, grey, groove, panels
from tex import fbm, save, smooth, tiling


# Facades and signs ---------------------------------------------------------------------------


# One repeat of a facade atlas: bays of 1.2 m across and 3 m floors up.
BAYS, FLOORS, BAY, FLOOR = 16, 16, 1.2, 3.0
# Thin panes in a bay, glazed height (from, to) of a floor, deep fin every so many bays.
FACADES = {
    "facade_a": {"seed": 51, "panes": 4, "glass": (0.22, 0.96), "fin": 2, "louvres": 0},
    "facade_b": {"seed": 55, "panes": 6, "glass": (0.36, 0.92), "fin": 8, "louvres": 3},
    "facade_c": {"seed": 58, "panes": 5, "glass": (0.40, 0.82), "fin": 4, "louvres": 0},
}
COLD = np.array((0.70, 0.85, 1.0), np.float32)
WARM = np.array((1.0, 0.62, 0.28), np.float32)


def lit_panes(rng, panes, share=0.064, warm=0.2):
    """Which panes are lit, as short level runs on a few floors, and each run's colour."""
    across = BAYS * panes
    level = np.zeros((FLOORS, across), np.float32)
    amber = np.zeros((FLOORS, across), bool)
    busy = rng.choice(FLOORS, FLOORS * 9 // 16, replace=False)
    want, cold_count, warm_count = int(share * FLOORS * across), 0, 0
    while cold_count + warm_count < want:
        floor, start, length = rng.choice(busy), rng.integers(across), int(rng.integers(2, 8))
        run = np.arange(start, start + length) % across
        fresh = int((level[floor, run] == 0).sum())
        # Amber is dealt out to hold its share exactly, whatever the dice do.
        is_warm = warm_count + fresh <= warm * (cold_count + warm_count + fresh) * 1.04
        level[floor, run] = rng.uniform(0.26, 0.62) * rng.uniform(0.8, 1.15, length)
        amber[floor, run] = is_warm
        cold_count, warm_count = int(((level > 0) & ~amber).sum()), int(((level > 0) & amber).sum())
    return level, amber


def facade(out, name, seed, panes, glass, fin, louvres, size=1024):
    """A curtain wall of thin panes between deep mullions, fins and spandrels. No curtains."""
    rng = np.random.default_rng(seed)
    u, v = coords(size)
    px = 1 / size
    fine = fbm(size, 256, seed + 1, 2)
    grime = fbm(size, 6, seed + 2, 5)
    across, up = u * BAYS, v * FLOORS
    bx, fy = np.floor(across).astype(int), np.floor(up).astype(int)
    lx, ly = across % 1, up % 1
    wall = lambda d, width: smooth(width + BAYS * px, width - BAYS * px, d)
    mullion = wall(np.minimum(lx, 1 - lx), 0.055)
    deep = wall(np.where(bx % fin == 0, lx, np.where((bx + 1) % fin == 0, 1 - lx, 1.0)), 0.13)
    pane = lx * panes
    divider = wall(np.minimum(pane % 1, 1 - pane % 1) / panes, 0.011)
    low, high = glass
    soft = FLOORS * px
    band = smooth(low - soft, low + soft, ly) * smooth(high + soft, high - soft, ly)
    window = band * (1 - np.maximum(mullion, deep))
    clear = window * (1 - divider)
    slab = smooth(0.07 + soft, 0.07 - soft, ly)
    sunshade = np.zeros_like(u)
    for i in range(louvres):
        sunshade = np.maximum(sunshade, smooth(0.028 + soft, 0.028 - soft, np.abs(ly - 0.07 - (i + 0.6) * (low - 0.07) / louvres)))
    level, amber = lit_panes(rng, panes)
    col = bx * panes + np.minimum(pane.astype(int), panes - 1)
    # A lit pane is brightest under its ceiling and dark at the sill.
    height_in = np.clip((ly - low) / (high - low), 0, 1)
    shade = (0.45 + 0.55 * smooth(0.0, 0.8, height_in)) * (0.82 + 0.36 * tiling(size, BAYS * panes, seed + 3, FLOORS * 4))
    colour = np.where(amber[fy, col][..., None], WARM, COLD)
    emissive = (colour * (level[fy, col] * shade * clear)[..., None]).astype(np.float32)
    frame = 0.13 + (fine - 0.5) * 0.05 + (grime - 0.5) * 0.08
    base = frame * (1 - window) + window * (0.05 + 0.035 * rng.random((FLOORS, BAYS * panes))[fy, col])
    base = base + np.maximum(mullion, deep) * 0.05 + slab * 0.11 + sunshade * 0.07 + divider * band * 0.07
    # Relief: glass set deep, mullions and slab edges proud, fins prouder.
    relief = -window * 0.22 + divider * band * 0.09 + mullion * 0.11 + deep * 0.34 + slab * 0.2 + sunshade * 0.12
    relief = relief + (fine - 0.5) * 0.006
    if name.endswith("_c"):
        # Plated metal between the slits.
        d, tone = panels(size, seed + 4, 9)
        seam = groove(d, 0.0016, px) * (1 - window)
        base = base * (1 - seam * 0.6) + (tone - 0.5) * 0.05 * (1 - window)
        relief = relief - seam * 0.05
    rough = (1 - window) * (0.52 + (grime - 0.5) * 0.3) + window * 0.1
    metal = (1 - window) * 0.55 + window * 0.78
    ao = 1 - 0.4 * smooth(high - 0.12, high, ly) * band - 0.3 * wall(np.minimum(lx, 1 - lx), 0.12) * (1 - mullion)
    # The atlas is not square in metres: slopes across and up are scaled apart.
    dx = (np.roll(relief, -1, 1) - np.roll(relief, 1, 1)) * 0.5 * size / (BAYS * BAY) * 0.45
    dy = (np.roll(relief, -1, 0) - np.roll(relief, 1, 0)) * 0.5 * size / (FLOORS * FLOOR) * 0.45
    inv = 1 / np.sqrt(dx * dx + dy * dy + 1)
    normal = (np.stack((-dx * inv, -dy * inv, inv), 2) * 0.5 + 0.5).astype(np.float32)
    save(out / f"{name}_base.webp", grey(base, (0.9, 0.98, 1.1)), 86)
    save(out / f"{name}_normal.webp", normal, 88)
    save(out / f"{name}_orm.webp", np.stack((ao, rough, metal), 2).astype(np.float32), 82)
    save(out / f"{name}_emissive.webp", emissive, 90)
    lit = level > 0
    return {
        "panes": panes,
        "pane_metres": [round(BAY / panes, 3), round((high - low) * FLOOR, 3)],
        "lit": round(float(lit.mean()), 4),
        "warm": round(float((lit & amber).sum() / lit.sum()), 4),
        "level": round(float(level[lit].mean()), 3),
    }


def facades(out, info_file):
    """The three window atlases, and what is in them for the tests."""
    made = {name: facade(out, name, **spec) for name, spec in FACADES.items()}
    info = {"bay": BAY, "floor": FLOOR, "bays": BAYS, "floors": FLOORS, "atlases": made}
    (info_file).write_text(json.dumps(info, indent=1) + "\n")


# Regions of the sign atlas in [0, 1] with V up: (u0, v0, u1, v1). kit.py maps onto them.
SIGNS = {
    "chevron": (0.0, 0.75, 0.5, 1.0),
    "billboard0": (0.5, 0.875, 0.75, 1.0),
    "billboard1": (0.75, 0.875, 1.0, 1.0),
    "billboard2": (0.5, 0.75, 0.75, 0.875),
    "billboard3": (0.75, 0.75, 1.0, 0.875),
    **{f"blade{i}": (i * 0.125, 0.25, (i + 1) * 0.125, 0.75) for i in range(8)},
    "coral": (0.01, 0.16, 0.09, 0.24),
    "teal": (0.135, 0.16, 0.215, 0.24),
    "white": (0.26, 0.16, 0.34, 0.24),
    "amber": (0.385, 0.16, 0.465, 0.24),
    "red": (0.51, 0.16, 0.59, 0.24),
    "dim": (0.635, 0.16, 0.715, 0.24),
}
CORAL = np.array((1.0, 0.27, 0.2), np.float32)
TEAL = np.array((0.12, 0.92, 0.9), np.float32)
WHITE = np.array((0.82, 0.92, 1.0), np.float32)
AMBER = np.array((1.0, 0.55, 0.1), np.float32)
VERMILION = np.array((1.0, 0.17, 0.025), np.float32)


def glyph(rng, w, h):
    """One character of an invented script: a few strokes on a three by four grid."""
    out = np.zeros((h, w), np.float32)
    t = max(2, w // 9)
    xs, ys = np.linspace(0, w - t, 3).astype(int), np.linspace(0, h - t, 4).astype(int)
    for _ in range(rng.integers(4, 8)):
        if rng.random() < 0.55:
            y = ys[rng.integers(4)]
            a, b = sorted(rng.choice(3, 2, replace=False))
            out[y : y + t, xs[a] : xs[b] + t] = 1
        else:
            x = xs[rng.integers(3)]
            a, b = sorted(rng.choice(4, 2, replace=False))
            out[ys[a] : ys[b] + t, x : x + t] = 1
    return out


def stamp(canvas, mask, x, y, colour):
    h, w = mask.shape
    region = canvas[y : y + h, x : x + w]
    region += (colour - region) * mask[: region.shape[0], : region.shape[1], None]


def word(canvas, text, x, y, height, colour, limit):
    bitmap, aspect = lettering(text)
    width = int(min(limit, height * aspect))
    rows = (np.arange(height) * bitmap.shape[0] / height).astype(int)
    cols = (np.arange(width) * bitmap.shape[1] / width).astype(int)
    stamp(canvas, bitmap[rows][:, cols], x + (limit - width) // 2, y, colour)


def signs(out, size=2048):
    rng = np.random.default_rng(61)
    canvas = np.zeros((size, size, 3), np.float32) + np.array((0.015, 0.02, 0.03), np.float32)

    def box(name):
        u0, v0, u1, v1 = SIGNS[name]
        return int(u0 * size), int(v0 * size), int(u1 * size), int(v1 * size)

    # Chevrons: three thick arrows of LED dots pointing to +U.
    x0, y0, x1, y1 = box("chevron")
    w, h = x1 - x0, y1 - y0
    gx, gy = np.meshgrid(np.arange(w, dtype=np.float32), np.arange(h, dtype=np.float32))
    lean = gx + np.abs(gy - h / 2) * 0.82
    arrows = np.zeros((h, w), np.float32)
    for start in (0.2, 0.47, 0.74):
        arrows = np.maximum(arrows, smooth(start * w - 2, start * w + 2, lean) * smooth(start * w + 0.135 * w + 2, start * w + 0.135 * w - 2, lean))
    arrows *= (gy > h * 0.1) & (gy < h * 0.9)
    # Square cells with dark gaps between, as on a matrix sign.
    cell = 21
    cells = smooth(8.6, 7.4, np.maximum(np.abs(gx % cell - cell / 2), np.abs(gy % cell - cell / 2)))
    on = arrows[np.minimum((gy // cell * cell + cell // 2).astype(int), h - 1), np.minimum((gx // cell * cell + cell // 2).astype(int), w - 1)]
    hot_spot = smooth(8.0, 0.0, np.hypot(gx % cell - cell / 2, gy % cell - cell / 2))
    glow = cells * (on * (0.78 + 0.22 * hot_spot) + (1 - on) * 0.035)
    canvas[y0:y1, x0:x1] = glow[..., None] * VERMILION + (cells * on * hot_spot * 0.18)[..., None] * AMBER

    brands = ("HALCYON", "AXIOM", "KIRO", "NOVA LINE")
    for i, brand in enumerate(brands):
        x0, y0, x1, y1 = box(f"billboard{i}")
        w, h = x1 - x0, y1 - y0
        colour = (CORAL, TEAL, AMBER, WHITE)[i]
        fade = np.linspace(0.05, 0.3, w, dtype=np.float32)[None, :, None]
        canvas[y0:y1, x0:x1] = colour * fade
        canvas[y0 + 8 : y0 + 14, x0 + 12 : x1 - 12] = colour
        canvas[y1 - 14 : y1 - 8, x0 + 12 : x1 - 12] = colour
        word(canvas, brand, x0 + 30, y0 + h // 2 - 10, h // 3, WHITE, w - 60)
        for k in range((w - 80) // 34):
            stamp(canvas, glyph(rng, 22, 32), x0 + 40 + k * 34, y0 + 28, colour)

    for i in range(8):
        x0, y0, x1, y1 = box(f"blade{i}")
        w, h = x1 - x0, y1 - y0
        colour = CORAL if i % 2 == 0 else TEAL
        backing = colour * (0.16 if i % 4 < 2 else 0.05)
        canvas[y0:y1, x0:x1] = 0.01
        canvas[y0 + 8 : y1 - 8, x0 + 20 : x1 - 20] = backing
        for edge in (x0 + 22, x1 - 30):
            canvas[y0 + 16 : y1 - 16, edge : edge + 8] = colour
        cell, y = 138 if i < 4 else 96, y1 - 40
        while y - cell > y0 + 110:
            y -= cell
            gw = 120 if i < 4 else 82
            stamp(canvas, glyph(rng, gw, int(gw * 1.05)), x0 + (w - gw) // 2, y, colour * 0.6 + WHITE * 0.4 if i % 3 == 0 else colour)
        word(canvas, ("ION", "VNM", "HX", "07")[i % 4], x0 + 36, y0 + 34, 56, WHITE, w - 72)

    for name, colour in (("coral", CORAL), ("teal", TEAL), ("white", WHITE), ("amber", AMBER), ("red", np.array((1, 0.05, 0.02))), ("dim", WHITE * 0.18)):
        x0, y0, x1, y1 = box(name)
        canvas[y0 - 8 : y1 + 8, x0 - 8 : x1 + 8] = colour
    # The lower strip carries flat dark paint for sign backs and frames.
    save(out / "signs.webp", canvas, 90)
