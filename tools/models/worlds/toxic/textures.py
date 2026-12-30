"""Vitriol Mire's textures, all from seeded noise: rusted plate, stained concrete, root bark,
the mire's skin and the atlas of everything that glows."""

import json

import numpy as np
from surfaces import coords, near
from tex import fbm, normals_from, save, smooth, tiling


def half(a, size):
    k = a.shape[0] // size
    return a.reshape(size, k, size, k, *a.shape[2:]).mean((1, 3))


def write(out, name, base, height, metres, rough, metal, occlusion, strength=1.0):
    size = height.shape[0]
    normal = normals_from(height, size / metres, strength)
    orm = np.stack([np.broadcast_to(np.asarray(c, np.float32), (size, size)) for c in (occlusion, rough, metal)], 2)
    save(out / f"{name}_base.webp", half(np.ascontiguousarray(base), 1024), 86)
    save(out / f"{name}_normal.webp", half(normal, 1024), 88)
    save(out / f"{name}_orm.webp", half(np.ascontiguousarray(orm), 512), 86)


def tint(value, colour):
    return (value[..., None] * np.array(colour, np.float32)).astype(np.float32)


def rust(out, size=2048):
    """4 m of old plate: riveted seams, scale lifting in patches, rust bleeding downward."""
    u, v = coords(size)
    px = 1 / size
    fine = fbm(size, 320, 11, 3)
    mid = fbm(size, 40, 12, 4)
    big = fbm(size, 4, 13, 5)
    seams = np.maximum(smooth(0.0022 + px, 0.0022 - px, near(v * 2, 0.0) / 2), smooth(0.0016 + px, 0.0016 - px, near(u * 2, 0.25) / 2))
    rivet = np.zeros_like(u)
    for at in (0.014, -0.014):
        d = np.hypot(near(u * 24, 0.5) / 24, near((v + at) * 2, 0.0) / 2)
        rivet = np.maximum(rivet, smooth(0.0065, 0.0035, d))
    bloom = smooth(0.52, 0.68, fbm(size, 9, 14, 5) * 0.75 + fine * 0.25)
    drip = smooth(0.52, 0.82, tiling(size, 60, 15, 3)) * smooth(0.35, 0.75, fbm(size, 7, 16, 4))
    pit = smooth(0.7, 0.82, fbm(size, 130, 17, 2)) * bloom
    tone = 0.16 + (mid - 0.5) * 0.1 + (big - 0.5) * 0.12 + (fine - 0.5) * 0.09
    steel = tint(tone, (0.95, 1.0, 1.06))
    oxide = tint(tone * 1.12 + (mid - 0.5) * 0.14, (1.45, 0.86, 0.55))
    mix = np.clip(bloom * 0.85 + drip * 0.5, 0, 1)[..., None]
    base = steel * (1 - mix) + oxide * mix
    base = base * (1 - seams * 0.55 - pit * 0.3)[..., None] + (rivet * 0.06)[..., None]
    height = (mid - 0.5) * 0.008 + (fine - 0.5) * 0.003 + bloom * 0.004 - pit * 0.006 - seams * 0.012 + rivet * 0.01
    rough = np.clip(0.42 + mix[..., 0] * 0.4 + (big - 0.5) * 0.3, 0.2, 1)
    metal = np.clip(0.7 - mix[..., 0] * 0.55, 0, 1)
    write(out, "rust", np.clip(base, 0, 1).astype(np.float32), height.astype(np.float32), 4.0, rough, metal, 1 - seams * 0.5 - pit * 0.3)


def concrete(out, size=2048):
    """8 m of acid-eaten shuttered concrete: pour lines, tie holes, cracks and black runs."""
    u, v = coords(size)
    fine = fbm(size, 300, 21, 3)
    mid = fbm(size, 24, 22, 4)
    big = fbm(size, 4, 23, 5)
    wander = (u + (fbm(size, 14, 24, 4) - 0.5) * 0.12) % 1
    crack = smooth(0.004, 0.0008, near(wander * 3, 0.4) / 3) * smooth(0.45, 0.6, fbm(size, 5, 25, 3))
    across = (v + (fbm(size, 10, 26, 4) - 0.5) * 0.14) % 1
    crack = np.maximum(crack, smooth(0.003, 0.0006, near(across * 2, 0.3) / 2) * smooth(0.5, 0.66, fbm(size, 6, 27, 3)))
    lifts = smooth(0.0022, 0.0008, near(v * 5, 0.0) / 5)
    ties = smooth(0.006, 0.004, np.hypot(near(u * 4, 0.5) / 4, near(v * 5, 0.5) / 5))
    runs = smooth(0.45, 0.8, tiling(size, 80, 28, 3)) * smooth(0.3, 0.75, fbm(size, 6, 29, 4))
    spall = smooth(0.66, 0.74, fbm(size, 11, 30, 5))
    tone = 0.26 + (mid - 0.5) * 0.14 + (big - 0.5) * 0.16 + (fine - 0.5) * 0.1
    tone = tone * (1 - runs * 0.55) * (1 - crack * 0.6) - lifts * 0.05 - ties * 0.08 - spall * 0.05
    height = (fine - 0.5) * 0.004 + (mid - 0.5) * 0.014 - crack * 0.03 - lifts * 0.012 - ties * 0.02 - spall * 0.03
    rough = np.clip(0.85 - runs * 0.35 + (big - 0.5) * 0.2, 0.3, 1)
    ao = 1 - crack * 0.6 - ties * 0.4 - spall * 0.2
    write(out, "concrete", np.clip(tint(tone, (1.0, 0.99, 0.95)), 0, 1).astype(np.float32), height.astype(np.float32), 8.0, rough, 0.02, ao)


def root(out, size=2048):
    """3 m of drowned bark: long fibres along V, split ridges and a tar stain."""
    u, v = coords(size)
    bend = (u + (fbm(size, 5, 41, 4) - 0.5) * 0.12) % 1
    fibre = tiling(size, 46, 42, 4)
    fibre = fibre + (tiling(size, 130, 43, 9) - 0.5) * 0.6
    ridge = np.abs(np.sin((bend * 13 + (fbm(size, 8, 44, 3) - 0.5) * 2.0) * np.pi)).astype(np.float32)
    split = smooth(0.22, 0.02, ridge)
    mid = fbm(size, 30, 45, 4)
    tar = smooth(0.5, 0.72, fbm(size, 6, 46, 5))
    tone = 0.14 + (fibre - 0.5) * 0.1 + (mid - 0.5) * 0.12 - split * 0.07 - tar * 0.04
    height = ridge * 0.035 + (fibre - 0.5) * 0.012 + (mid - 0.5) * 0.02
    rough = np.clip(0.8 - tar * 0.5, 0.25, 1)
    write(out, "root", np.clip(tint(tone, (1.08, 0.98, 0.86)), 0, 1).astype(np.float32), height.astype(np.float32), 3.0, rough, 0.0, 1 - split * 0.5)


def voronoi(size, cells, seed):
    rng = np.random.default_rng(seed)
    points = (0.5 + (rng.random((cells, cells, 2)) - 0.5) * 0.9).astype(np.float32)
    u, v = coords(size)
    x, y = u * cells, v * cells
    cx, cy = np.floor(x).astype(np.int32), np.floor(y).astype(np.int32)
    first = np.full((size, size), 9.0, np.float32)
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            i, j = (cx + dx) % cells, (cy + dy) % cells
            d = np.hypot(x - cx - dx - points[j, i, 0], y - cy - dy - points[j, i, 1])
            first = np.minimum(first, d)
    return first


def mire(out, size=1024):
    """The mire's skin. R: broad drifts, G: wrinkled scum, B: bubbles."""
    broad = fbm(size, 5, 51, 5)
    wrinkle = 1 - np.abs(fbm(size, 14, 52, 5) * 2 - 1)
    bubbles = np.zeros((size, size), np.float32)
    for cells, seed in ((11, 53), (29, 54)):
        d = voronoi(size, cells, seed)
        ring = smooth(0.34, 0.25, d) * (0.35 + 0.65 * smooth(0.1, 0.28, d))
        bubbles = np.maximum(bubbles, ring * smooth(0.45, 0.62, fbm(size, 6, seed + 9, 3)))
    save(out / "mire.webp", np.stack((broad, wrinkle**2, bubbles), 2).astype(np.float32), 90)


# Regions of the glow atlas, as (u0, v0, u1, v1), V up.
ATLAS = {
    "chevron": (0.0, 0.75, 1.0, 1.0),
    "hazard": (0.0, 0.5, 1.0, 0.75),
    "white": (0.0, 0.3, 0.2, 0.5),
    "amber": (0.2, 0.3, 0.4, 0.5),
    "orange": (0.4, 0.3, 0.6, 0.5),
    "red": (0.6, 0.3, 0.8, 0.5),
    "dim": (0.8, 0.3, 1.0, 0.5),
    "acid": (0.0, 0.0, 0.5, 0.3),
    "slots": (0.5, 0.0, 1.0, 0.3),
}
ORANGE = np.array((1.0, 0.36, 0.08), np.float32)
AMBER = np.array((1.0, 0.55, 0.09), np.float32)
WHITE = np.array((0.82, 0.9, 1.0), np.float32)
ACID = np.array((0.42, 1.0, 0.05), np.float32)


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
    wear = 0.75 + 0.25 * fbm(1024, 40, 61, 3)[:h, :w]
    canvas[y0:y1, x0:x1] = (arrows * wear * 0.45)[..., None] * ORANGE + 0.006

    x0, y0, x1, y1 = box("hazard")
    gx, gy = np.meshgrid(np.arange(x1 - x0, dtype=np.float32), np.arange(y1 - y0, dtype=np.float32))
    stripe = smooth(0.48, 0.52, ((gx + gy) / 128) % 1)
    canvas[y0:y1, x0:x1] = stripe[..., None] * AMBER * 0.45 + 0.008

    for name, colour in (("white", WHITE), ("amber", AMBER), ("orange", ORANGE), ("red", np.array((1, 0.05, 0.02))), ("dim", AMBER * 0.12)):
        x0, y0, x1, y1 = box(name)
        canvas[y0:y1, x0:x1] = colour

    # The liquor in a vat: dark skins adrift on a lit green.
    x0, y0, x1, y1 = box("acid")
    w, h = x1 - x0, y1 - y0
    skin = smooth(0.46, 0.62, fbm(512, 9, 62, 5))
    foam = smooth(0.3, 0.2, voronoi(512, 17, 63))
    heat = np.clip(0.75 - skin * 0.6 + foam * 0.35 + (fbm(512, 40, 64, 3) - 0.5) * 0.3, 0.05, 1)[:h, :w]
    canvas[y0:y1, x0:x1] = heat[..., None] * ACID * 0.8

    # A louvred vent with a sick light behind it.
    x0, y0, x1, y1 = box("slots")
    w, h = x1 - x0, y1 - y0
    gx, gy = np.meshgrid(np.arange(w, dtype=np.float32), np.arange(h, dtype=np.float32))
    slot = smooth(0.2, 0.3, (gy / 26) % 1) * smooth(0.62, 0.5, (gy / 26) % 1) * smooth(3, 8, np.minimum(gx % 128, 128 - gx % 128))
    canvas[y0:y1, x0:x1] = (slot * (0.3 + 0.7 * tiling(512, 9, 65)[:h, :w]))[..., None] * ACID * 0.7 + 0.004
    save(out / "glow.webp", np.clip(canvas, 0, 1), 90)


def build(out, facts):
    rust(out)
    concrete(out)
    root(out)
    mire(out)
    atlas(out)
    facts.write_text(json.dumps({"metres": {"rust": 4, "concrete": 8, "root": 3}, "atlas": ATLAS}, indent=1) + "\n")
