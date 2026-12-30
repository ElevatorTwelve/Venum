"""Polar Crown's own textures: glacier ice, black rock, wind-packed snow, frosted steel, the black ice deck
with its mask and frost, and one atlas of lights. All from seeded noise and tiling."""

import numpy as np
from surfaces import coords, groove, near, panels, speckle
from tex import fbm, normals_from, save, smooth, tiling

# Regions of the light atlas in [0, 1] with V up: (u0, v0, u1, v1). kit.py maps onto them.
LIGHTS = {
    "chevron": (0.0, 0.75, 0.5, 1.0),
    "windows": (0.0, 0.5, 0.5, 0.75),
    "led": (0.51, 0.76, 0.59, 0.84),
    "red": (0.635, 0.76, 0.715, 0.84),
    "tube": (0.76, 0.76, 0.84, 0.84),
    "dim": (0.885, 0.76, 0.965, 0.84),
    "blue": (0.51, 0.635, 0.59, 0.715),
}
# One family: the cold white of LED tube, the same dimmed, glacier blue and the red of a beacon.
COLOURS = {
    "led": (0.74, 0.87, 1.0),
    "red": (1.0, 0.04, 0.02),
    "tube": (0.4, 0.52, 0.66),
    "dim": (0.07, 0.11, 0.17),
    "blue": (0.1, 0.36, 1.0),
}


def mix(a, b, t):
    return a + (np.asarray(b, np.float32) - a) * t[..., None]


def half(a):
    n = a.shape[0] // 2
    return a.reshape(n, 2, n, 2, *a.shape[2:]).mean((1, 3))


def pbr(out, name, base, height, metres, rough, ao, metal=0.0, strength=1.0):
    size = height.shape[0]
    save(out / f"{name}_base.webp", base.astype(np.float32), 86)
    save(out / f"{name}_normal.webp", normals_from(height, size / metres, strength), 90)
    orm = np.stack([np.broadcast_to(np.asarray(c, np.float32), (size, size)) for c in (ao, rough, metal)], 2)
    save(out / f"{name}_orm.webp", half(np.ascontiguousarray(orm)), 84)


def warped(u, v, seed, amount, cells=4):
    size = u.shape[0]
    a = fbm(size, cells, seed, 4) - 0.5
    b = fbm(size, cells, seed + 9, 4) - 0.5
    return (u + a * amount) % 1, (v + b * amount) % 1


def cracks(size, u, v, cells_x, cells_y, seed, width):
    """Thin dark lines along the zero crossings of stretched noise."""
    n = tiling(size, cells_x, seed, cells_y) * 0.65 + tiling(size, cells_x * 3, seed + 1, cells_y * 3) * 0.35
    iu = (u * size).astype(int) % size
    iv = (v * size).astype(int) % size
    return smooth(width, 0.0, np.abs(n[iv, iu] - 0.5))


def voronoi(size, cells, seed, warp=0.5):
    """Tiling cells: distances to the nearest point and the second, and the cell's number."""
    rng = np.random.default_rng(seed)
    points = (0.5 + (rng.random((cells, cells, 2)) - 0.5) * 0.9).astype(np.float32)
    ids = rng.random((cells, cells)).astype(np.float32)
    u, v = coords(size)
    x = u * cells + (fbm(size, cells * 2, seed + 1, 3) - 0.5) * warp
    y = v * cells + (fbm(size, cells * 2, seed + 2, 3) - 0.5) * warp
    cx, cy = np.floor(x).astype(np.int32), np.floor(y).astype(np.int32)
    first = np.full((size, size), 9.0, np.float32)
    second, who = first.copy(), np.zeros((size, size), np.float32)
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            i, j = (cx + dx) % cells, (cy + dy) % cells
            d = np.hypot(x - (cx + dx) - points[j, i, 0], y - (cy + dy) - points[j, i, 1]).astype(np.float32)
            better = d < first
            second = np.where(better, first, np.minimum(second, d))
            who = np.where(better, ids[j, i], who)
            first = np.minimum(first, d)
    return first, second, who


def ice(out, size=2048):
    """6 m of glacier face, hard and broken: conchoidal fracture dishes of a metre with sharp
    rims, melt cups of a hand's width inside them, healed white veins, black cracks, bubble
    trains and frost grain. Colour is the shader's: this map holds value alone."""
    u, v = coords(size)
    wu, wv = warped(u, v, 101, 0.05)
    body = fbm(size, 4, 102, 4)
    a1, a2, who = voronoi(size, 6, 103, 0.9)
    b1, b2, _ = voronoi(size, 20, 104, 0.7)
    c1, c2, _ = voronoi(size, 64, 105, 0.6)
    rim = smooth(0.09, 0.0, a2 - a1)
    deep = cracks(size, wu, wv, 5, 3, 106, 0.01) * smooth(0.45, 0.66, fbm(size, 4, 111, 3))
    vein = cracks(size, *warped(u, v, 107, 0.1), 9, 4, 108, 0.03) * smooth(0.42, 0.68, fbm(size, 5, 112, 3))
    hair = cracks(size, *warped(u, v, 113, 0.06), 26, 26, 114, 0.02) * smooth(0.5, 0.7, fbm(size, 7, 115, 3))
    grain = fbm(size, 300, 116, 2)
    fine = fbm(size, 90, 117, 3)
    bubbles = smooth(0.0, 1.2, speckle(size, 110, 5200, (0.8, 2.4))) * smooth(0.4, 0.75, fbm(size, 9, 118, 3))
    milk = smooth(0.45, 0.75, fbm(size, 7, 119, 5))
    value = 0.56 + (body - 0.5) * 0.3 + (who - 0.5) * 0.16 + milk * 0.2 + (grain - 0.5) * 0.12 + (fine - 0.5) * 0.12
    value = value + vein * 0.3 + hair * 0.12 + bubbles * 0.2 - deep * 0.16 + rim * 0.14
    # Metres of relief: dishes a few centimetres deep, cups of millimetres, then the grain.
    height = (np.minimum(a1, 0.8) ** 2 * 0.09 + (who - 0.5) * a1 * 0.05 + np.minimum(b1, 0.8) ** 2 * 0.022
              + np.minimum(c1, 0.7) ** 2 * 0.0055 + (grain - 0.5) * 0.0026 + (fine - 0.5) * 0.007 - deep * 0.005 + vein * 0.003)
    rough = np.clip(0.3 + milk * 0.4 + rim * 0.25 + deep * 0.3 + (grain - 0.5) * 0.35 + (who - 0.5) * 0.35, 0.02, 0.95)
    value = np.clip(value, 0.08, 1)
    pbr(out, "ice", np.repeat(value[..., None], 3, 2), height.astype(np.float32), 6.0, rough,
        np.clip(1 - deep * 0.2 - rim * 0.1 - np.minimum(a1, 0.8) * 0.08, 0, 1), strength=1.0)


def rock(out, size=1024):
    """6 m of black gneiss: tilted foliation, broken blocks, joints and lichen-free grit, with
    old snow caught in the joints."""
    u, v = coords(size)
    wu, wv = warped(u, v, 201, 0.07)
    a1, a2, who = voronoi(size, 5, 202, 0.8)
    b1, b2, bwho = voronoi(size, 17, 203, 0.8)
    band = (wu * 2 + wv * 9) % 1
    strata = smooth(0.0, 0.5, band) * smooth(1.0, 0.8, band)
    joint = smooth(0.07, 0.0, a2 - a1)
    split = smooth(0.08, 0.0, b2 - b1) * smooth(0.4, 0.65, fbm(size, 6, 204, 3))
    grain = fbm(size, 220, 205, 2)
    mid = fbm(size, 30, 206, 4)
    value = 0.2 + (who - 0.5) * 0.1 + (bwho - 0.5) * 0.06 + strata * 0.05 + (grain - 0.5) * 0.14 + (mid - 0.5) * 0.1
    value = value * (1 - joint * 0.18 - split * 0.1)
    snowed = smooth(0.62, 0.8, fbm(size, 12, 207, 4) + joint * 0.3 + split * 0.15)
    base = mix(value[..., None] * np.array((0.98, 1.0, 1.04), np.float32), (0.55, 0.6, 0.66), snowed * 0.55)
    height = (who * 0.07 + bwho * 0.025) * smooth(0.0, 0.2, a2 - a1) + strata * 0.03 + (mid - 0.5) * 0.06 + (grain - 0.5) * 0.008 - joint * 0.022 - split * 0.008
    rough = np.clip(0.72 + (mid - 0.5) * 0.3 + snowed * 0.1, 0.3, 1)
    pbr(out, "rock", np.clip(base, 0, 1), height.astype(np.float32), 6.0, rough, 1 - joint * 0.5 - split * 0.3, strength=1.0)


def snow(out, size=1024):
    """8 m of wind-packed snow: sastrugi ridges with sharp lee sides, and glitter."""
    u, v = coords(size)
    wu, wv = warped(u, v, 121, 0.09)
    phase = (wu * 3 + wv * 11) % 1
    ridge = np.where(phase < 0.8, phase / 0.8, (1 - phase) / 0.2).astype(np.float32)
    patch = smooth(0.35, 0.7, fbm(size, 4, 122, 4))
    soft = fbm(size, 24, 123, 4)
    grain = fbm(size, 220, 124, 2)
    height = ridge**2 * 0.045 * patch + (soft - 0.5) * 0.16 + (grain - 0.5) * 0.008
    value = 0.66 + (soft - 0.5) * 0.14 + ridge * patch * 0.03 + (grain - 0.5) * 0.08
    base = value[..., None] * np.array((0.93, 0.98, 1.06), np.float32)
    glint = smooth(0.82, 0.9, fbm(size, 420, 125, 1))
    rough = np.clip(0.82 - glint * 0.55 - (1 - patch) * 0.1, 0.15, 1)
    pbr(out, "snow", np.clip(base, 0, 1), height.astype(np.float32), 8.0, rough, 1 - (1 - ridge) * patch * 0.18, strength=1.0)


def steel(out, size=1024):
    """4 m of dark painted steel plate with rime settled in the seams and on the lips."""
    u, v = coords(size)
    px = 1 / size
    d, tone = panels(size, 131, 7)
    seam = groove(d, 0.0018, px)
    rivet = groove(np.hypot(d - 0.014, np.minimum(near(u * 20, 0.5), near(v * 20, 0.5)) / 20), 0.0045, px)
    grime = fbm(size, 6, 132, 5)
    fine = fbm(size, 300, 133, 2)
    rime = smooth(0.62, 0.86, fbm(size, 24, 134, 4) + smooth(0.05, 0.0, d) * 0.22 + (fine - 0.5) * 0.3)
    value = 0.27 + (tone - 0.5) * 0.08 + (grime - 0.5) * 0.14 + (fine - 0.5) * 0.04
    value = value * (1 - seam * 0.6) + rivet * 0.07
    base = value[..., None] * np.array((0.86, 0.96, 1.1), np.float32)
    base = mix(base, (0.42, 0.50, 0.60), rime * 0.55)
    height = -seam * 0.012 + rivet * 0.006 + rime * 0.006 + (fine - 0.5) * 0.002
    rough = np.clip(0.42 + (grime - 0.5) * 0.35 + rime * 0.4, 0.1, 1)
    # Occlusion: the seams and a broad shade beside them, the hollows of the dented plate.
    ao = (1 - seam * 0.5) * (1 - smooth(0.035, 0.0, d) * 0.3) * (0.55 + 0.45 * smooth(0.28, 0.68, fbm(size, 14, 135, 4)))
    pbr(out, "steel", np.clip(base, 0, 1), height.astype(np.float32), 4.0, rough, np.clip(ao + rivet * 0.3, 0, 1), 0.55 * (1 - rime))


def deck(out, size=2048):
    """8 m of deck under ice glaze: slab seams, two heated strips, frost ferns, blown snow films.
    U runs across the road and V along it."""
    u, v = coords(size)
    px = 1 / size
    fine = fbm(size, 260, 141, 3)
    stone = fbm(size, 640, 142, 2)
    big = fbm(size, 5, 143, 4)
    seams = np.maximum(groove(near(v, 0.0), 0.0016, px), groove(near(u, 0.0), 0.0016, px))
    seams = np.maximum(seams, groove(near(v, 0.5), 0.0008, px) * 0.6)
    strips = np.maximum(groove(np.abs(u - 0.3), 0.018, px), groove(np.abs(u - 0.7), 0.018, px))
    slats = strips * (((v * 160).astype(int)) % 2)
    # Films of snow drawn out along the road by the wind and the ships.
    film = tiling(size, 22, 144, 3) * 0.6 + tiling(size, 64, 145, 7) * 0.4
    film = smooth(0.54, 0.78, film + (fine - 0.5) * 0.25) * smooth(0.35, 0.65, fbm(size, 4, 146, 3))
    # Frost ferns: fine branching where the ridged noises cross, in patches.
    wu, wv = warped(u, v, 147, 0.05, 12)
    ferns = np.maximum(cracks(size, wu, wv, 46, 46, 148, 0.05), cracks(size, wu, wv, 90, 90, 149, 0.06) * 0.7)
    where = smooth(0.55, 0.72, fbm(size, 5, 150, 5))
    ferns = ferns * where
    dark = 0.11 + (stone - 0.5) * 0.06 + (fine - 0.5) * 0.04 + (big - 0.5) * 0.05
    dark = dark * (1 - seams * 0.55)
    dark = dark * (1 - strips) + (0.07 + slats * 0.04) * strips
    base = dark[..., None] * np.array((0.86, 0.98, 1.16), np.float32)
    base = mix(base, (0.50, 0.62, 0.72), np.clip(ferns * 0.75 + film * 0.7, 0, 0.85) * (1 - strips * 0.8))
    height = (stone - 0.5) * 0.003 + (fine - 0.5) * 0.001 - seams * 0.01 - slats * 0.004 + ferns * 0.001 + film * 0.002
    rough = np.clip(0.34 + (big - 0.5) * 0.35 + ferns * 0.4 + film * 0.45 - strips * 0.1, 0.08, 0.95)
    # Occlusion: joints and their shoulders, the heated strips' slots, the glaze's pits and pans.
    pits = smooth(0.3, 0.66, fbm(size, 48, 151, 4))
    pans = smooth(0.3, 0.7, fbm(size, 11, 152, 4))
    ao = (1 - seams * 0.5) * (1 - np.maximum(groove(near(v, 0.0), 0.008, px), groove(near(u, 0.0), 0.008, px)) * 0.3)
    ao = ao * (1 - strips * 0.25 - slats * 0.3) * (0.66 + 0.34 * pits) * (0.78 + 0.22 * pans)
    pbr(out, "deck", np.clip(base, 0, 1), height.astype(np.float32), 8.0, rough, np.clip(ao, 0, 1), strips * 0.4, strength=0.8)


def mask(out, size=1024):
    """Where the glaze is glassy black ice (R), surface height (G) and fine grain (B)."""
    low = smooth(0.46, 0.66, fbm(size, 3, 151, 5, 2))
    depth = np.clip(0.5 + (fbm(size, 40, 152, 3) - 0.5) * 0.8, 0, 1)
    grain = tiling(size, 220, 153, 60)
    save(out / "mask.webp", np.stack((low, depth, grain), 2).astype(np.float32), 90)


def frost(out, size=1024):
    """A grey multiply overlay of rime and scour, and the normals of frost close to the lens."""
    u, v = coords(size)
    blotch = smooth(0.4, 0.8, fbm(size, 7, 161, 5))
    scour = smooth(0.5, 0.85, tiling(size, 60, 162, 4))
    save(out / "grime.webp", np.clip(0.7 + blotch * 0.28 - scour * 0.14, 0, 1), 88)
    wu, wv = warped(u, v, 163, 0.05, 10)
    ferns = np.maximum(cracks(size, wu, wv, 38, 38, 164, 0.05), cracks(size, wu, wv, 80, 80, 165, 0.06) * 0.6)
    ferns = ferns * smooth(0.45, 0.65, fbm(size, 5, 166, 4))
    save(out / "frost_normal.webp", normals_from((ferns * 0.9 + fbm(size, 200, 167, 2) * 0.5).astype(np.float32), 1.0, 0.7), 90)


def lights(out, size=1024):
    rng = np.random.default_rng(171)
    canvas = np.zeros((size, size, 3), np.float32) + np.array((0.012, 0.016, 0.024), np.float32)

    def box(name):
        u0, v0, u1, v1 = LIGHTS[name]
        return int(u0 * size), int(v0 * size), int(u1 * size), int(v1 * size)

    # Chevrons: three thick arrows of LED cells pointing to +U, ice white.
    x0, y0, x1, y1 = box("chevron")
    w, h = x1 - x0, y1 - y0
    gx, gy = np.meshgrid(np.arange(w, dtype=np.float32), np.arange(h, dtype=np.float32))
    cell = 11
    cx = (gx // cell * cell + cell // 2).astype(np.float32)
    cy = (gy // cell * cell + cell // 2).astype(np.float32)
    lean = cx + np.abs(cy - h / 2) * 0.82
    arrows = np.zeros((h, w), np.float32)
    for start in (0.2, 0.47, 0.74):
        arrows = np.maximum(arrows, ((lean > start * w) & (lean < start * w + 0.13 * w)).astype(np.float32))
    arrows *= (cy > h * 0.1) & (cy < h * 0.9)
    cells = smooth(4.6, 3.6, np.maximum(np.abs(gx % cell - cell / 2), np.abs(gy % cell - cell / 2)))
    glow = cells * (arrows * 0.95 + (1 - arrows) * 0.025)
    canvas[y0:y1, x0:x1] = glow[..., None] * np.array((0.72, 0.87, 1.0), np.float32)

    # Cabin windows: a row of small cold panes, most of them dark.
    x0, y0, x1, y1 = box("windows")
    canvas[y0:y1, x0:x1] = 0.008
    for row in range(4):
        for col in range(16):
            roll = rng.random()
            if roll < 0.62:
                continue
            colour = np.array(COLOURS["led"] if roll < 0.92 else COLOURS["blue"], np.float32)
            x, y = x0 + 6 + col * 31, y0 + 12 + row * 62
            canvas[y : y + 36, x : x + 22] = colour * rng.uniform(0.35, 0.75)
            canvas[y + 17 : y + 19, x : x + 22] = 0.02

    for name, colour in COLOURS.items():
        x0, y0, x1, y1 = box(name)
        canvas[y0 - 8 : y1 + 8, x0 - 8 : x1 + 8] = colour
    save(out / "lights.webp", canvas, 92)


def build(out):
    ice(out)
    rock(out)
    snow(out)
    steel(out)
    deck(out)
    mask(out)
    frost(out)
    lights(out)
