"""Thunderhead Run's textures, all from seeded noise: the refinery's painted plate, its ribbed
pipework, the steel deck and the atlas of everything that glows."""

import json

import numpy as np
from surfaces import coords, near
from tex import fbm, normals_from, save, smooth, tiling


def half(a, k=2):
    n = a.shape[0] // k
    return a.reshape(n, k, n, k, *a.shape[2:]).mean((1, 3))


def write(out, name, base, height, metres, rough, metal, occlusion, base_size=1024, normal_size=1024):
    size = height.shape[0]
    normal = normals_from(height, size / metres, 1.0)
    orm = np.stack([np.broadcast_to(np.asarray(c, np.float32), (size, size)) for c in (occlusion, rough, metal)], 2)
    save(out / f"{name}_base.webp", half(np.ascontiguousarray(base), size // base_size), 88)
    save(out / f"{name}_normal.webp", half(normal, size // normal_size), 90)
    save(out / f"{name}_orm.webp", half(np.ascontiguousarray(orm), size // 1024), 86)


def tint(value, colour):
    return np.clip(value[..., None] * np.array(colour, np.float32), 0, 1).astype(np.float32)


def plate(out, size=1024):
    """8 m of painted refinery plate: welded courses, stiffeners, bolts and rain streaks."""
    u, v = coords(size)
    px = 1 / size
    rows, cols = 4, 3
    row = (v * rows).astype(int)
    across = u * cols + (row % 2) * 0.5
    col = across.astype(int) % cols
    lx, ly = across % 1, (v * rows) % 1
    who = np.random.default_rng(11).random((rows, cols)).astype(np.float32)[row, col]
    ex = np.minimum(lx, 1 - lx) * 8 / cols
    ey = np.minimum(ly, 1 - ly) * 8 / rows
    gap = smooth(0.03, 0.01, np.minimum(ex, ey)).astype(np.float32)
    bolt = smooth(0.05, 0.03, np.hypot((ex % 0.42) - 0.12, ey - 0.12)) * (ey < 0.2)
    rib = smooth(0.06, 0.02, near(u * 12, 0.5) / 12 * 8) * (who > 0.62)
    fine = fbm(size, 256, 12, 3)
    big = fbm(size, 5, 13, 5)
    streak = smooth(0.52, 0.82, tiling(size, 56, 14, 3)) * smooth(0.35, 0.8, fbm(size, 7, 15, 3))
    rust = smooth(0.66, 0.84, fbm(size, 22, 16, 4)) * smooth(0.4, 0.7, big)
    tone = 0.3 + (who - 0.5) * 0.07 + (fine - 0.5) * 0.04 + (big - 0.5) * 0.1 - streak * 0.08 - gap * 0.18 + bolt * 0.1
    colour = tone[..., None] * np.array((0.92, 0.96, 1.04), np.float32)
    colour = colour + rust[..., None] * np.array((0.07, 0.012, -0.03), np.float32)
    height = smooth(0.01, 0.07, np.minimum(ex, ey)) * 0.02 - gap * 0.016 + bolt * 0.014 + rib * 0.03 + (fine - 0.5) * 0.0015
    rough = np.clip(0.36 + rust * 0.4 + gap * 0.3 - streak * 0.14 + (big - 0.5) * 0.2, 0.18, 1)
    ao = 1 - gap * 0.6
    write(out, "plate", np.clip(colour, 0, 1).astype(np.float32), height, 8.0, rough, 0.45, ao)


def pipe(out, size=1024):
    """4 m of lagged and ribbed pipework: flanges every metre, seams along, grime under."""
    u, v = coords(size)
    fine = fbm(size, 220, 21, 3)
    big = fbm(size, 6, 22, 5)
    flange = smooth(0.05, 0.02, near(v * 4, 0.5) / 4 * 4)
    corr = 0.5 + 0.5 * np.sin(v * np.pi * 2 * 40)
    seam = smooth(0.008, 0.002, near(u * 3, 0.0) / 3)
    drip = smooth(0.55, 0.85, tiling(size, 60, 23, 3))
    tone = 0.26 + (big - 0.5) * 0.12 + (fine - 0.5) * 0.04 + flange * 0.08 - seam * 0.1 - drip * 0.05
    height = flange * 0.035 + corr * 0.004 * (1 - flange) - seam * 0.006 + (fine - 0.5) * 0.001
    rough = np.clip(0.34 + (big - 0.5) * 0.35 - drip * 0.12, 0.16, 1)
    write(out, "pipe", tint(tone, (0.95, 0.97, 1.0)), height, 4.0, rough, 0.65, 1 - seam * 0.4)


def deck(out, size=2048):
    """8 m of rain-slick steel deck: long plates, two guide channels, raised tread and paint."""
    u, v = coords(size)
    px = 1 / size
    fine = fbm(size, 420, 31, 2)
    big = fbm(size, 4, 32, 5)
    flow = fbm(size, 40, 33, 4, cells_y=6)
    groove = lambda d, w: smooth(w + px, w - px, d)
    seams = np.maximum(groove(near(v * 2, 0.0) / 2, 0.0016), groove(near(u * 2, 0.0) / 2, 0.0012))
    channel = np.maximum(groove(np.abs(u - 0.3), 0.007), groove(np.abs(u - 0.7), 0.007))
    # Raised lozenges of tread in the outer lanes, turned by turns.
    cell = 64
    cu, cv = u * cell, v * cell
    turn = ((np.floor(cu) + np.floor(cv)) % 2)
    a, b = cu % 1 - 0.5, cv % 1 - 0.5
    a, b = np.where(turn > 0.5, a, b), np.where(turn > 0.5, b, a)
    tread = smooth(1.05, 0.8, np.hypot(a / 0.36, b / 0.11))
    lanes = smooth(0.17, 0.19, np.abs(u - 0.5)) * smooth(0.215, 0.235, np.abs(u - 0.5))
    tread = tread * lanes
    scratch = smooth(0.82, 0.93, tiling(size, 700, 34, 6))
    worn = smooth(0.55, 0.8, fbm(size, 12, 35, 5, cells_y=3))
    tone = 0.16 + (flow - 0.5) * 0.06 + (big - 0.5) * 0.06 + (fine - 0.5) * 0.02 - seams * 0.09 + tread * 0.035
    tone = tone - channel * 0.1 + scratch * 0.04 + worn * 0.03
    height = (fine - 0.5) * 0.0005 - seams * 0.008 - channel * 0.014 + tread * 0.004
    rough = np.clip(0.3 + (big - 0.5) * 0.2 - worn * 0.1 + seams * 0.35 + scratch * 0.15, 0.16, 1)
    metal = np.clip(0.55 - seams * 0.3, 0, 1)
    ao = 1 - np.maximum(seams, channel) * 0.55
    write(out, "deck", tint(tone, (0.94, 0.97, 1.05)), height, 8.0, rough, metal, ao, base_size=2048, normal_size=2048)


# Regions of the glow atlas, as (u0, v0, u1, v1), V up.
ATLAS = {
    "chevron": (0.0, 0.75, 1.0, 1.0),
    "windows": (0.0, 0.45, 1.0, 0.75),
    "white": (0.0, 0.25, 0.2, 0.45),
    "cyan": (0.2, 0.25, 0.4, 0.45),
    "deep": (0.4, 0.25, 0.5, 0.45),
    "orange": (0.5, 0.25, 0.6, 0.45),
    "red": (0.6, 0.25, 0.8, 0.45),
    "dim": (0.8, 0.25, 1.0, 0.45),
    "slots": (0.0, 0.0, 1.0, 0.25),
}
CYAN = np.array((0.14, 0.82, 1.0), np.float32)
WHITE = np.array((0.82, 0.9, 1.0), np.float32)


def atlas(out, size=1024):
    canvas = np.zeros((size, size, 3), np.float32)

    def box(name):
        return tuple(int(round(c * size)) for c in ATLAS[name])

    x0, y0, x1, y1 = box("chevron")
    w, h = x1 - x0, y1 - y0
    gx, gy = np.meshgrid(np.arange(w, dtype=np.float32), np.arange(h, dtype=np.float32))
    lean = gx + np.abs(gy - h / 2) * 0.85
    arrows = np.zeros((h, w), np.float32)
    for start in (0.18, 0.45, 0.72):
        arrows = np.maximum(arrows, smooth(start * w - 2, start * w + 2, lean) * smooth(start * w + 0.13 * w + 2, start * w + 0.13 * w - 2, lean))
    arrows *= (gy > h * 0.08) & (gy < h * 0.92)
    canvas[y0:y1, x0:x1] = arrows[..., None] * CYAN + 0.008

    # Window strips: small panes, few of them lit, in runs.
    x0, y0, x1, y1 = box("windows")
    w, h = x1 - x0, y1 - y0
    rng = np.random.default_rng(41)
    rows, cols = 8, 64
    lit = np.zeros((rows, cols), np.float32)
    for _ in range(14):
        r, c, n = rng.integers(rows), rng.integers(cols), rng.integers(2, 7)
        lit[r, c : c + n] = rng.uniform(0.35, 0.9)
    gx, gy = np.meshgrid(np.arange(w) / w * cols, np.arange(h) / h * rows)
    pane = (np.abs(gx % 1 - 0.5) < 0.34) & (np.abs(gy % 1 - 0.5) < 0.2)
    value = lit[gy.astype(int) % rows, gx.astype(int) % cols] * pane
    colour = np.where((gy.astype(int) % 3 == 0)[..., None], WHITE, CYAN * 0.8)
    canvas[y0:y1, x0:x1] = value[..., None] * colour + 0.004

    for name, colour in (("white", WHITE), ("cyan", CYAN), ("deep", CYAN * 0.34), ("orange", np.array((1.0, 0.36, 0.04), np.float32)), ("red", np.array((1, 0.08, 0.05))), ("dim", WHITE * 0.14)):
        x0, y0, x1, y1 = box(name)
        canvas[y0:y1, x0:x1] = colour

    # A louvred vent with the plant's cold light behind it.
    x0, y0, x1, y1 = box("slots")
    w, h = x1 - x0, y1 - y0
    gx, gy = np.meshgrid(np.arange(w, dtype=np.float32), np.arange(h, dtype=np.float32))
    slot = smooth(0.2, 0.3, (gy / 30) % 1) * smooth(0.6, 0.5, (gy / 30) % 1) * smooth(3, 9, np.minimum(gx % 128, 128 - gx % 128))
    canvas[y0:y1, x0:x1] = (slot * (0.25 + 0.75 * tiling(1024, 9, 42)[:h, :w]))[..., None] * CYAN * 0.7 + 0.004
    save(out / "glow.webp", np.clip(canvas, 0, 1), 90)


def build(out, facts):
    plate(out)
    pipe(out)
    deck(out)
    atlas(out)
    facts.write_text(json.dumps({"metres": {"plate": 8, "pipe": 4, "deck": 8}, "atlas": ATLAS}, indent=1) + "\n")
