"""Cinder Halo's textures, all from seeded noise: columnar basalt, the obsidian deck, heat
shield tiles, the lava's crust and the atlas of everything that glows."""

import json

import numpy as np
from surfaces import coords, near
from tex import fbm, normals_from, save, smooth, tiling


def voronoi(size, cells, seed, jitter=0.85):
    """Tiling cells: distance to the nearest point and to the second, and the cell's number."""
    rng = np.random.default_rng(seed)
    points = (np.indices((cells, cells)).transpose(1, 2, 0) + 0.5 + (rng.random((cells, cells, 2)) - 0.5) * jitter).astype(np.float32)
    ids = rng.random((cells, cells)).astype(np.float32)
    u, v = coords(size)
    x, y = u * cells, v * cells
    # A little warping keeps the edges from running straight.
    x = x + (fbm(size, cells * 2, seed + 1, 3) - 0.5) * 0.55
    y = y + (fbm(size, cells * 2, seed + 2, 3) - 0.5) * 0.55
    cx, cy = np.floor(x).astype(np.int32), np.floor(y).astype(np.int32)
    first = np.full((size, size), 9.0, np.float32)
    second = first.copy()
    who = np.zeros((size, size), np.float32)
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            i, j = (cx + dx) % cells, (cy + dy) % cells
            px = points[j, i, 1] + (cx + dx - i)
            py = points[j, i, 0] + (cy + dy - j)
            d = np.hypot(x - px, y - py).astype(np.float32)
            better = d < first
            second = np.where(better, first, np.minimum(second, d))
            who = np.where(better, ids[j, i], who)
            first = np.minimum(first, d)
    return first, second, who


def half(a, k=2):
    n = a.shape[0] // k
    return a.reshape(n, k, n, k, *a.shape[2:]).mean((1, 3))


def write(out, name, base, height, metres, rough, metal, occlusion, base_size=1024, normal_size=2048, strength=1.0):
    size = height.shape[0]
    normal = normals_from(height, size / metres, strength)
    orm = np.stack([np.broadcast_to(np.asarray(c, np.float32), (size, size)) for c in (occlusion, rough, metal)], 2)
    save(out / f"{name}_base.webp", half(np.ascontiguousarray(base), size // base_size), 88)
    save(out / f"{name}_normal.webp", half(normal, size // normal_size), 90)
    save(out / f"{name}_orm.webp", half(np.ascontiguousarray(orm), size // 1024), 86)


def tint(value, colour):
    return (value[..., None] * np.array(colour, np.float32)).astype(np.float32)


def basalt(out, size=2048):
    """8 m of weathered columnar basalt: pits, broken faces, cross joints and settled ash."""
    u, v = coords(size)
    fine = fbm(size, 300, 101, 3)
    mid = fbm(size, 40, 102, 4)
    big = fbm(size, 5, 103, 4)
    f1, f2, who = voronoi(size, 4, 104)
    facet = smooth(0.0, 0.16, f2 - f1)
    crack = 1 - smooth(0.0, 0.035, f2 - f1)
    crack = crack * smooth(0.42, 0.62, fbm(size, 9, 105, 3))
    pits = smooth(0.73, 0.82, fbm(size, 150, 106, 2))
    # Cross joints, broken and wandering, every couple of metres.
    wander = v + (fbm(size, 12, 107, 3) - 0.5) * 0.09
    joint = smooth(0.006, 0.001, near(wander * 4, 0.0) / 4) * smooth(0.35, 0.6, tiling(size, 14, 108))
    ash = smooth(0.52, 0.75, fbm(size, 8, 109, 5))
    # Columns of a metre or so carried in the relief, so that sculpted masses read as basalt:
    # eight to a repeat, of uneven width, their edges wandering.
    rng = np.random.default_rng(110)
    edges = (np.arange(8) + rng.uniform(-0.3, 0.3, 8)) / 8
    bent = (u + (fbm(size, 6, 111, 3) - 0.5) * 0.035) % 1
    groove = np.min([near(bent, e) for e in edges], axis=0)
    column = smooth(0.0, 0.035, groove).astype(np.float32)
    groove_shade = 1 - smooth(0.012, 0.002, groove)
    tone = 0.175 + (mid - 0.5) * 0.14 + (big - 0.5) * 0.11 + (fine - 0.5) * 0.08 + (who - 0.5) * 0.07
    tone = tone * (1 - crack * 0.25) * (1 - joint * 0.3) - pits * 0.03 + ash * 0.04
    tone = tone * (0.78 + 0.22 * groove_shade)
    height = column * 0.13 + facet * 0.03 + who * 0.035 * facet + (mid - 0.5) * 0.09 + (fine - 0.5) * 0.012 - pits * 0.014 - joint * 0.04
    rough = np.clip(0.74 + (big - 0.5) * 0.35 - facet * (who > 0.7) * 0.26 + ash * 0.2, 0.2, 1)
    ao = 1 - crack * 0.6 - joint * 0.4 - pits * 0.25
    write(out, "basalt", tint(np.clip(tone, 0, 1), (1.0, 0.96, 0.98)), height, 8.0, rough, 0.02, ao)


def deck(out, size=2048):
    """8 m of obsidian deck: fused glass slabs on heat seams, ash films, scorch and rubbed lanes."""
    u, v = coords(size)
    px = 1 / size
    fine = fbm(size, 420, 201, 2)
    big = fbm(size, 4, 202, 5)
    swirl = fbm(size, 9, 203, 5)
    flow = fbm(size, 24, 204, 4, cells_y=6)
    groove = lambda d, w: smooth(w + px, w - px, d)
    seams = np.maximum(groove(near(v * 2, 0.0) / 2, 0.0014), groove(near(u, 0.0), 0.0018))
    seams = np.maximum(seams, groove(near(u * 4, 0.0) / 4, 0.0007) * 0.6)
    rails = np.maximum(groove(np.abs(u - 0.3), 0.012), groove(np.abs(u - 0.7), 0.012))
    slot = np.maximum(groove(np.abs(u - 0.3), 0.0025), groove(np.abs(u - 0.7), 0.0025))
    # Ash lies in films drawn along the travel, and scorch in long tongues behind the pads.
    ash = smooth(0.54, 0.78, fbm(size, 20, 205, 5, cells_y=3))
    scorch = smooth(0.6, 0.82, fbm(size, 14, 206, 4, cells_y=2)) * smooth(0.3, 0.7, swirl)
    scratch = smooth(0.82, 0.93, tiling(size, 700, 207, 6))
    chips = smooth(0.8, 0.86, fbm(size, 190, 208, 2))
    tone = 0.11 + (flow - 0.5) * 0.05 + (big - 0.5) * 0.05 + (fine - 0.5) * 0.02
    tone = tone + ash * 0.075 - scorch * 0.05 - seams * 0.06 + scratch * 0.02 + chips * 0.05
    tone = tone * (1 - rails) + 0.24 * rails - slot * 0.18
    height = (fine - 0.5) * 0.0006 + (swirl - 0.5) * 0.004 - seams * 0.01 - slot * 0.012 - chips * 0.002 + ash * 0.0008
    rough = np.clip(0.25 + (big - 0.5) * 0.18 + ash * 0.55 + scorch * 0.3 + seams * 0.4 + scratch * 0.12, 0.12, 1)
    rough = rough * (1 - rails) + 0.3 * rails
    metal = np.clip(0.3 + rails * 0.6 - ash * 0.3, 0, 1)
    ao = 1 - np.maximum(seams, slot) * 0.6
    base = tint(np.clip(tone, 0, 1), (0.98, 0.97, 1.04)) + ash[..., None] * np.array((0.012, 0.006, 0.0), np.float32)
    write(out, "deck", np.clip(base, 0, 1).astype(np.float32), height, 8.0, rough, metal, ao, base_size=2048)


def shield(out, size=1024):
    """8 m of heat shield: forged panels of 2.7 by 2 m, courses staggered, bolted at the corners,
    buckled, tinted by heat from blue to straw and streaked with soot."""
    u, v = coords(size)
    px = 1 / size
    rows, cols = 4, 3
    row = (v * rows).astype(int)
    across = u * cols + (row % 2) * 0.5
    col = across.astype(int) % cols
    lx, ly = across % 1, (v * rows) % 1
    rng = np.random.default_rng(301)
    who = rng.random((rows, cols)).astype(np.float32)[row, col]
    ex = np.minimum(lx, 1 - lx) * 8 / cols
    ey = np.minimum(ly, 1 - ly) * 8 / rows
    edge = np.minimum(ex, ey)
    gap = smooth(0.035, 0.012, edge).astype(np.float32)
    lip = smooth(0.012, 0.09, edge)
    bolt = smooth(0.055, 0.035, np.hypot(ex - 0.14, ey - 0.14))
    fine = fbm(size, 256, 302, 3)
    soot = smooth(0.42, 0.82, fbm(size, 5, 303, 5))
    streak = smooth(0.52, 0.85, tiling(size, 46, 304, 3)) * smooth(0.35, 0.8, fbm(size, 7, 305, 3))
    heat = smooth(0.45, 0.75, fbm(size, 4, 306, 4))
    buckle = fbm(size, 12, 307, 3)
    tone = 0.27 + (who - 0.5) * 0.04 + (fine - 0.5) * 0.05 - soot * 0.09 - streak * 0.06 - gap * 0.16 + bolt * 0.08
    colour = tone[..., None] * np.array((1.0, 0.96, 0.93), np.float32)
    straw = np.array((0.05, 0.022, -0.012), np.float32)
    blue = np.array((-0.014, 0.0, 0.03), np.float32)
    colour = colour + (heat * smooth(0.5, 0.9, who))[..., None] * straw + (heat * smooth(0.5, 0.1, who))[..., None] * blue
    height = lip * 0.022 - gap * 0.018 + bolt * 0.014 + (buckle - 0.5) * 0.02 + (fine - 0.5) * 0.0015
    rough = np.clip(0.4 + soot * 0.3 + gap * 0.4 + streak * 0.1, 0.2, 1)
    write(out, "shield", np.clip(colour, 0, 1).astype(np.float32), height, 8.0, rough, 0.35, 1 - gap * 0.6, base_size=1024, normal_size=1024)


def slick(out, size=1024):
    """8 m of vitrified glass: conchoidal fractures with a dull red deep in them."""
    f1, f2, who = voronoi(size, 5, 601, 1.0)
    g1, g2, _ = voronoi(size, 13, 602, 1.0)
    crack = np.maximum(smooth(0.045, 0.0, f2 - f1), smooth(0.03, 0.0, g2 - g1) * 0.5 * smooth(0.45, 0.7, fbm(size, 5, 603, 3)))
    ripples = 0.5 + 0.5 * np.sin(f1 * 38 + who * 20)
    heat = crack * (0.35 + 0.65 * smooth(0.35, 0.7, fbm(size, 4, 604, 4)))
    glow = np.stack((heat * 0.75, heat**2 * 0.1, heat * 0.01), 2)
    shell = smooth(0.8, 0.2, f1) * ripples * 0.05
    glow[..., 1] += shell * 0.25
    glow[..., 2] += shell * 0.3
    save(out / "slick.webp", np.clip(glow, 0, 1).astype(np.float32), 90)


def crust(out, size=2048):
    """The lava's skin, 48 m to a repeat. R: how near the edge of a plate (1 in the crack),
    G: the small cracks and ropes within, B: the plate's own number."""
    f1, f2, who = voronoi(size, 9, 401, 0.95)
    edge = f2 - f1
    wide = np.clip(1 - edge / 0.55, 0, 1)
    s1, s2, _ = voronoi(size, 34, 402, 0.95)
    small = np.clip(1 - (s2 - s1) / 0.3, 0, 1) ** 2 * smooth(0.42, 0.68, fbm(size, 6, 403, 3))
    ropes = fbm(size, 40, 404, 4, cells_y=18)
    skin = np.clip(small * 0.8 + (ropes - 0.5) * 0.9 + (fbm(size, 180, 405, 2) - 0.5) * 0.3, 0, 1)
    save(out / "crust.webp", np.stack((wide, skin, who), 2).astype(np.float32), 92)


# Regions of the glow atlas, as (u0, v0, u1, v1), V up.
ATLAS = {
    "chevron": (0.0, 0.75, 1.0, 1.0),
    "hazard": (0.0, 0.5, 1.0, 0.75),
    "white": (0.0, 0.3, 0.2, 0.5),
    "amber": (0.2, 0.3, 0.4, 0.5),
    "orange": (0.4, 0.3, 0.6, 0.5),
    "red": (0.6, 0.3, 0.8, 0.5),
    "dim": (0.8, 0.3, 1.0, 0.5),
    "molten": (0.0, 0.0, 0.5, 0.3),
    "slots": (0.5, 0.0, 1.0, 0.3),
}
ORANGE = np.array((1.0, 0.4, 0.11), np.float32)
AMBER = np.array((1.0, 0.56, 0.08), np.float32)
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
    canvas[y0:y1, x0:x1] = arrows[..., None] * ORANGE + 0.012

    x0, y0, x1, y1 = box("hazard")
    gx, gy = np.meshgrid(np.arange(x1 - x0, dtype=np.float32), np.arange(y1 - y0, dtype=np.float32))
    stripe = smooth(0.48, 0.52, ((gx + gy) / 128) % 1)
    canvas[y0:y1, x0:x1] = stripe[..., None] * AMBER * 0.6 + 0.01

    for name, colour in (("white", WHITE), ("amber", AMBER), ("orange", ORANGE), ("red", np.array((1, 0.06, 0.02))), ("dim", WHITE * 0.16)):
        x0, y0, x1, y1 = box(name)
        canvas[y0:y1, x0:x1] = colour

    # Molten metal: a skin of slag adrift on yellow heat.
    x0, y0, x1, y1 = box("molten")
    w, h = x1 - x0, y1 - y0
    f1, f2, who = voronoi(512, 7, 501)
    heat = np.clip(1 - (f2 - f1) / 0.4, 0, 1) ** 2 * 0.85 + 0.15 + (who - 0.5) * 0.15
    heat = heat[:h, :w]
    canvas[y0:y1, x0:x1] = np.stack((heat * 1.6, heat**2 * 0.75, heat**4 * 0.3), 2)

    # A louvred vent with heat behind it.
    x0, y0, x1, y1 = box("slots")
    w, h = x1 - x0, y1 - y0
    gx, gy = np.meshgrid(np.arange(w, dtype=np.float32), np.arange(h, dtype=np.float32))
    slot = smooth(0.2, 0.3, (gy / 26) % 1) * smooth(0.62, 0.5, (gy / 26) % 1) * smooth(3, 8, np.minimum(gx % 128, 128 - gx % 128))
    canvas[y0:y1, x0:x1] = (slot * (0.35 + 0.65 * tiling(512, 9, 502)[:h, :w]))[..., None] * ORANGE + 0.006
    save(out / "glow.webp", np.clip(canvas, 0, 1), 90)


def build(out, facts):
    basalt(out)
    deck(out)
    shield(out)
    slick(out)
    crust(out)
    atlas(out)
    facts.write_text(json.dumps({"metres": {"basalt": 8, "deck": 8, "shield": 8, "crust": 48}, "atlas": ATLAS}, indent=1) + "\n")
