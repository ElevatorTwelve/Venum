"""Ember Rift's own textures, all from fixed seeds: sandstone strata, sand, the alloy deck,
the mask of the sand drifts and the atlas of lamps and LED cells.

Every array runs bottom row first, as the game loads them with V up.
"""

import numpy as np
from tex import fbm, normals_from, save, smooth, tiling

# Regions of the lit atlas as (u0, v0, u1, v1).
LIT = {
    "chevron": (0.0, 0.5, 1.0, 1.0),
    "amber": (0.0, 0.25, 0.25, 0.5),
    "red": (0.25, 0.25, 0.5, 0.5),
    "warm": (0.5, 0.25, 0.75, 0.5),
    "teal": (0.75, 0.25, 1.0, 0.5),
    "dim": (0.0, 0.0, 0.25, 0.25),
}


def srgb(r, g, b):
    return np.array((r, g, b), np.float32) / 255


def cracks(size, cells, seed, width):
    """Thin meandering joints: the ridge lines of a noise field."""
    n = fbm(size, cells, seed, 4)
    return 1 - smooth(0.0, width, np.abs(n - 0.5))


def strata(tex, size=2048):
    """64 m across and up of sandstone. Calm paint: beds differ by a tenth in value, two pale
    markers in 64 m, and the contrast is left to the form and to the seams' relief."""
    metres = 64
    rng = np.random.default_rng(7301)
    y = np.arange(size, dtype=np.float32)[:, None] / size * metres
    warp = (fbm(size, 4, 7302, 3) - 0.5) * 2.0 + (fbm(size, 24, 7303, 2) - 0.5) * 0.4
    at = np.mod(y + warp, metres)
    edges = [0.0]
    while edges[-1] < metres - 2.5:
        step = float(rng.choice([1.4, 2.6, 4.5, 7.5, 12.0], p=[0.2, 0.25, 0.25, 0.2, 0.1]))
        edges.append(min(metres, edges[-1] + step))
    edges[-1] = metres
    edges = np.array(edges, np.float32)
    count = len(edges) - 1
    layer = np.clip(np.searchsorted(edges, at, side="right") - 1, 0, count - 1)
    value = rng.uniform(0.93, 1.07, count).astype(np.float32)
    for k in (count // 4, (count * 2) // 3):
        value[k] = 1.3
    warm = rng.uniform(-1, 1, count).astype(np.float32)
    colour = srgb(146, 104, 84) * value[layer][..., None]
    colour = colour * (1 + warm[layer][..., None] * np.array((0.05, 0.0, -0.04), np.float32))
    mottle = fbm(size, 10, 7306, 5) - 0.5
    colour = colour * (1 + mottle * 0.3)[..., None]
    blotch = fbm(size, 6, 7314, 4) - 0.5
    colour = colour * (1 + blotch * 0.34)[..., None]
    low, high = edges[layer], edges[layer + 1]
    share = (at - low) / (high - low)
    seam = np.minimum(at - low, high - at)
    # Varnish hangs in short tongues from the ledges, and nowhere else.
    run = smooth(0.55, 0.8, fbm(size, 44, 7310, 3, cells_y=5)) * smooth(0.45, 0.95, share)
    colour = colour * (1 - 0.18 * run)[..., None]
    colour = colour * (1 - 0.16 * (1 - smooth(0.0, 0.16, seam)))[..., None]
    grain = tiling(size, size // 3, 7312) - 0.5
    colour = colour * (1 + grain * 0.1)[..., None]
    save(tex / "strata_base.webp", colour.astype(np.float32), 84)
    ledge = rng.uniform(0.15, 0.55, count).astype(np.float32)[layer]
    flute = fbm(size, 30, 7315, 3, cells_y=4) - 0.5
    height = ledge * smooth(0.0, 0.14, share) * (1 - smooth(0.86, 1.0, share)) + mottle * 0.7 + blotch * 0.9 + flute * 0.7 + (fbm(size, 48, 7313, 3) - 0.5) * 0.25
    save(tex / "strata_normal.webp", normals_from(height, size / metres, 1.0), 86)


def cells(size, across, up, seed, wob):
    """Voronoi cells that tile: distance to the nearest joint between them, and each cell's number.
    `wob` bends the joints."""
    rng = np.random.default_rng(seed)
    points = rng.uniform(0.12, 0.88, (up, across, 2)).astype(np.float32)
    y = np.arange(size, dtype=np.float32)[:, None] / size * up + wob[0]
    x = np.arange(size, dtype=np.float32)[None, :] / size * across + wob[1]
    x, y = np.broadcast_arrays(x, y)
    cx, cy = np.floor(x).astype(np.int64), np.floor(y).astype(np.int64)
    first = np.full(x.shape, 9.0, np.float32)
    second = first.copy()
    number = np.zeros(x.shape, np.int64)
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            ix, iy = (cx + dx) % across, (cy + dy) % up
            d = np.hypot(cx + dx + points[iy, ix, 0] - x, cy + dy + points[iy, ix, 1] - y).astype(np.float32)
            nearer = d < first
            second = np.where(nearer, first, np.minimum(second, d))
            number = np.where(nearer, iy * across + ix, number)
            first = np.minimum(first, d)
    return second - first, number


def grain(tex, size=1024):
    """4 m of the stone itself, for the reach of a ship: blocks a metre across parted by joints
    that run on, each broken face set at its own depth and tilt, the edges of thin beds chipped."""
    metres = 4
    y = np.arange(size, dtype=np.float32)[:, None] / size
    x = np.arange(size, dtype=np.float32)[None, :] / size
    wob = ((fbm(size, 6, 7801, 4) - 0.5) * 0.55, (fbm(size, 6, 7802, 4) - 0.5) * 0.55)
    edge, number = cells(size, 4, 6, 7803, wob)
    small_wob = ((fbm(size, 14, 7804, 3) - 0.5) * 0.6, (fbm(size, 14, 7805, 3) - 0.5) * 0.6)
    fine_edge, fine_number = cells(size, 11, 17, 7806, small_wob)
    rng = np.random.default_rng(7807)
    lift = rng.uniform(-1, 1, 24).astype(np.float32)[number]
    tone = rng.uniform(-1, 1, 24).astype(np.float32)[number]
    chip = rng.uniform(-1, 1, 187).astype(np.float32)[fine_number]
    joint = 1 - smooth(0.0, 0.055, edge)
    crack = (1 - smooth(0.0, 0.05, fine_edge)) * smooth(0.45, 0.62, fbm(size, 5, 7808, 3))
    warp = fbm(size, 3, 7809, 3)
    bed = np.sin((y * 13 + warp * 1.6) * 2 * np.pi)
    ledge = smooth(0.55, 0.95, bed) * smooth(0.35, 0.65, fbm(size, 4, 7810, 3))
    rough = fbm(size, 22, 7811, 4) - 0.5
    fine = tiling(size, size // 2, 7812) - 0.5
    value = 0.53 + tone * 0.05 + rough * 0.22 + fine * 0.1 - joint * 0.24 - crack * 0.09 + ledge * 0.05
    save(tex / "grain_base.webp", np.clip(value, 0, 1).astype(np.float32), 84)
    height = lift * 0.035 + chip * 0.012 - joint * 0.065 - crack * 0.012 + ledge * 0.03 + rough * 0.06 + fine * 0.003
    save(tex / "grain_normal.webp", normals_from(height, size / metres, 1.0), 86)


def sand(tex, size=1024):
    """8 m of wind-rippled sand and grit."""
    metres = 8
    y = np.arange(size, dtype=np.float32)[:, None] / size
    x = np.arange(size, dtype=np.float32)[None, :] / size
    warp = fbm(size, 3, 7401, 3)
    ripple = np.sin((y * 34 + x * 5 + warp * 4.0) * 2 * np.pi)
    ripple = (ripple * 0.5 + 0.5) ** 2 * smooth(0.3, 0.7, fbm(size, 4, 7402, 2))
    patches = fbm(size, 6, 7403, 4) - 0.5
    stones = smooth(0.72, 0.8, tiling(size, 150, 7404)) * smooth(0.45, 0.65, fbm(size, 5, 7405, 2))
    grain = tiling(size, size // 2, 7406) - 0.5
    colour = srgb(164, 112, 74) * (1 + patches * 0.45 + ripple * 0.07 + grain * 0.2 - stones * 0.3)[..., None]
    save(tex / "sand_base.webp", colour.astype(np.float32), 84)
    height = ripple * 0.035 + patches * 0.08 + stones * 0.04 + grain * 0.006
    save(tex / "sand_normal.webp", normals_from(height, size / metres, 1.0), 86)


def deck(tex, size=2048):
    """8 x 8 m of heat-polished alloy: welded plates, an expansion joint, scratches and dust."""
    metres = 8
    rng = np.random.default_rng(7501)
    y = np.arange(size, dtype=np.float32)[:, None] / size * metres
    x = np.arange(size, dtype=np.float32)[None, :] / size * metres
    ones = np.ones((size, size), np.float32)
    plates = np.zeros((size, size), np.int64)
    seam = np.full((size, size), 10.0, np.float32)
    # Two columns of plates, staggered, each with its own temper.
    for i, (x0, shift) in enumerate(((0.0, 0.0), (4.0, 3.0))):
        band = (x * ones >= x0) & (x * ones < x0 + 4)
        local = np.mod(y * ones - shift, 4.0)
        plates[band] = (np.floor(np.mod(y * ones - shift, 8.0) / 4)[band].astype(np.int64)) + 2 * i
        d = np.minimum(np.minimum(local, 4 - local), np.minimum(x * ones - x0, x0 + 4 - x * ones))
        seam[band] = d[band]
    temper = rng.uniform(0.82, 1.14, 4).astype(np.float32)[plates]
    hue = np.stack([srgb(128, 124, 126), srgb(144, 132, 122), srgb(116, 118, 130), srgb(136, 122, 122)])[plates]
    brushed = tiling(size, 700, 7502, 9) - 0.5 + (tiling(size, 180, 7503, 5) - 0.5)
    mottle = fbm(size, 7, 7504, 4) - 0.5
    scratch = smooth(0.76, 0.9, tiling(size, 520, 7505, 7)) * smooth(0.4, 0.7, fbm(size, 9, 7506, 2))
    dust = smooth(0.5, 0.78, fbm(size, 4, 7507, 5) * 0.75 + tiling(size, 90, 7508, 6) * 0.25)
    film = smooth(0.62, 0.82, fbm(size, 5, 7509, 4))
    groove = 1 - smooth(0.018, 0.038, seam)
    lip = smooth(0.038, 0.056, seam) * (1 - smooth(0.09, 0.115, seam))
    # The expansion joint: two steel fingers meshing every half metre, once in 8 m.
    across = np.mod(x * ones, 0.5)
    tooth = np.where(across < 0.25, 0.09, -0.09)
    joint = 1 - smooth(0.012, 0.028, np.abs(y * ones - 1.0 - tooth))
    collar = 1 - smooth(0.2, 0.22, np.abs(y * ones - 1.0))
    # Fasteners along both sides of the joint.
    bolt = np.zeros((size, size), np.float32)
    for row in (0.74, 1.26):
        r = np.hypot(np.mod(x * ones, 0.5) - 0.25, y * ones - row)
        bolt = np.maximum(bolt, 1 - smooth(0.028, 0.04, r))
    colour = hue * (temper * (1 + brushed * 0.1 + mottle * 0.3))[..., None]
    colour = colour * (1 - 0.75 * np.maximum(groove, joint) + 0.42 * lip + 0.3 * scratch - 0.2 * collar)[..., None]
    colour = colour + bolt[..., None] * 0.07
    tan = srgb(160, 124, 94)
    cover = (dust * 0.68)[..., None]
    colour = colour * (1 - cover) + tan * cover
    # Temper bands, straw then blue, where the welds ran hot.
    hot = (1 - smooth(0.05, 0.42, seam)) * smooth(0.035, 0.06, seam) * smooth(0.35, 0.65, fbm(size, 4, 7510, 3))
    straw, blue = hot * smooth(0.12, 0.2, seam), hot * (1 - smooth(0.12, 0.2, seam))
    colour = colour * (1 + straw[..., None] * np.array((0.28, 0.12, -0.14), np.float32) + blue[..., None] * np.array((-0.16, -0.04, 0.3), np.float32))
    colour = colour * (1 - film * 0.14)[..., None]
    save(tex / "deck_base.webp", colour.astype(np.float32), 86)
    height = -groove * 0.006 - joint * 0.012 + lip * 0.0015 + bolt * 0.006 + brushed * 0.00018 - scratch * 0.0003
    save(tex / "deck_normal.webp", normals_from(height, size / metres, 1.0), 88)
    worn(tex)


def worn(tex, size=1024):
    """Occlusion, roughness and metal over the deck's whole width (u, 24 m) and 16 m of it (v):
    two lanes the field has polished, matter plate between and beside them."""
    u = np.arange(size, dtype=np.float32)[None, :] / size
    ones = np.ones((size, size), np.float32)
    wander = fbm(size, 3, 7521, 3, cells_y=2) - 0.5
    lanes = 0
    for at in (0.34, 0.66):
        lanes = np.maximum(lanes, 1 - smooth(0.035, 0.11, np.abs(u * ones - at + wander * 0.03)))
    brushed = tiling(size, 600, 7522, 7) - 0.5
    mottle = fbm(size, 8, 7523, 4) - 0.5
    rough = 0.68 - 0.3 * lanes + mottle * 0.1 + brushed * 0.09 * (0.4 + lanes)
    metal = 0.22 + 0.34 * lanes + mottle * 0.06
    orm = np.stack((ones, np.clip(rough, 0.34, 0.9), np.clip(metal, 0, 1)), axis=2)
    save(tex / "deck_orm.webp", orm.astype(np.float32), 88)


def dust(tex, size=1024):
    """Dust over the deck's whole width (u) and 64 m of it (v): pale tongues driven in from one
    side across a third of it, two lanes swept clean by the field, and a little everywhere."""
    u = np.arange(size, dtype=np.float32)[None, :] / size
    v = np.arange(size, dtype=np.float32)[:, None] / size
    wander = fbm(size, 2, 7901, 3, cells_y=3) - 0.5
    # Streaks run along the deck and slant toward the lee.
    skew = np.mod(np.floor((v + u * 0.22) * size).astype(np.int64), size)
    base = fbm(size, 5, 7902, 4, cells_y=9)
    base = base[skew, np.arange(size)[None, :]]
    fine = fbm(size, 60, 7903, 3, cells_y=200)
    tongue = smooth(0.44, 0.7, base * 0.8 + fine * 0.3 - (u - 0.02) * 0.62 + 0.14)
    edges = 1 - smooth(0.0, 0.1, np.minimum(u, 1 - u) + wander * 0.05)
    lanes = 0
    for at in (0.34, 0.66):
        lanes = np.maximum(lanes, 1 - smooth(0.045, 0.1, np.abs(u - at + wander * 0.05)))
    cover = np.maximum(tongue * 0.95, edges * (0.55 + 0.45 * fine)) + 0.07 * smooth(0.45, 0.7, fine)
    cover = cover * (1 - 0.86 * lanes)
    save(tex / "dust.webp", np.clip(cover, 0, 1).astype(np.float32), 84)


def lit(tex, size=512):
    """LED chevrons in ember, and flat chips for lamps of each colour."""
    image = np.zeros((size, size, 3), np.float32)
    image[:] = 0.015
    half = size // 2
    y = (np.arange(half, dtype=np.float32)[:, None] + 0.5) / half
    x = (np.arange(size, dtype=np.float32)[None, :] + 0.5) / size
    # Three chevrons pointing +u.
    shape = np.zeros((half, size), np.float32)
    for k in range(3):
        d = x + np.abs(y - 0.5) * 0.19 - (0.28 + k * 0.23)
        shape = np.maximum(shape, smooth(0.0, 0.006, d) * (1 - smooth(0.085, 0.091, d)))
    shape *= smooth(0.12, 0.14, y) * (1 - smooth(0.86, 0.88, y))
    cell = np.hypot(np.mod(x * 64, 1) - 0.5, np.mod(y * 16, 1) - 0.5)
    cells = 1 - smooth(0.3, 0.46, cell)
    ember = np.array((1.0, 0.36, 0.05), np.float32)
    image[half:] = ember * (shape * (0.55 + 0.45 * cells))[..., None] + np.array((0.03, 0.022, 0.018), np.float32)
    q = size // 4
    for name, colour in (("amber", (1.0, 0.6, 0.18)), ("red", (1.0, 0.1, 0.03)), ("warm", (1.0, 0.86, 0.66)), ("teal", (0.2, 0.8, 0.8)), ("dim", (0.3, 0.14, 0.05))):
        u0, v0, u1, v1 = LIT[name]
        image[int(v0 * size) : int(v0 * size) + q, int(u0 * size) : int(u0 * size) + q] = colour
    save(tex / "lit.webp", image, 92)


def build(tex):
    strata(tex)
    grain(tex)
    sand(tex)
    deck(tex)
    dust(tex)
    lit(tex)
