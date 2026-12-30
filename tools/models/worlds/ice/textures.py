"""Glass Tide's tiling maps, all from seeded noise.

ice_*    fractured glacial ice, 12 m, 2048 px: deep blue body, white fracture veins, trapped bubbles
snow_*   wind-packed frost, 8 m, 1024 px
metal_*  frosted painted steel, 4 m, 1024 px
deck_*   the racing deck: black ice with hairline cracks, frost blooms and polished lanes,
         12 m, 2048 px, U across the road and V along it
signs    a 1024 px atlas of lit regions (SIGNS), used as colour and emission
veins    1024 px mask of bright crack lines with frosted rims, for the slick sheets
"""

import numpy as np

from tex import fbm, normals_from, save, smooth, tiling

# Regions of the sign atlas as (u0, v0, u1, v1), rows bottom to top.
SIGNS = {
    "chevron": (0.0, 0.75, 0.5, 1.0),
    "amber": (0.5, 0.875, 0.625, 1.0),
    "red": (0.625, 0.875, 0.75, 1.0),
    "cyan": (0.75, 0.875, 0.875, 1.0),
    "white": (0.875, 0.875, 1.0, 1.0),
    "hazard": (0.5, 0.75, 1.0, 0.875),
    "heat": (0.0, 0.625, 0.25, 0.75),
    "window": (0.25, 0.625, 0.5, 0.75),
    "label0": (0.0, 0.5, 0.5, 0.625),
    "label1": (0.5, 0.5, 1.0, 0.625),
}


def voronoi(size, cells, seed, warp=None):
    """Distance to the nearest two points of a jittered tiling grid, in cells: F1 and F2 - F1."""
    rng = np.random.default_rng(seed)
    jitter = rng.random((cells, cells, 2), dtype=np.float32)
    t = np.arange(size, dtype=np.float32) * cells / size
    x, y = np.meshgrid(t, t)
    if warp is not None:
        x = x + warp[0]
        y = y + warp[1]
    ix, iy = np.floor(x).astype(np.int32), np.floor(y).astype(np.int32)
    first = np.full(x.shape, 9.0, np.float32)
    second = first.copy()
    ident = np.zeros(x.shape, np.float32)
    shade = rng.random((cells, cells), dtype=np.float32)
    for dj in (-1, 0, 1):
        for di in (-1, 0, 1):
            cx, cy = ix + di, iy + dj
            off = jitter[cy % cells, cx % cells]
            d = np.hypot(x - cx - off[..., 0], y - cy - off[..., 1])
            nearer = d < first
            second = np.where(nearer, first, np.minimum(second, d))
            ident = np.where(nearer, shade[cy % cells, cx % cells], ident)
            first = np.where(nearer, d, first)
    return first, second - first, ident


def warp(size, cells, seed, amount):
    return (
        (fbm(size, cells, seed, 4) - 0.5) * amount,
        (fbm(size, cells, seed + 31, 4) - 0.5) * amount,
    )


def mix(a, b, t):
    t = t[..., None]
    return np.array(a, np.float32) / 255 * (1 - t) + (np.array(b, np.float32) / 255 if np.ndim(b) == 1 else b) * t


def blend(base, colour, t):
    t = t[..., None]
    return base * (1 - t) + np.array(colour, np.float32) / 255 * t


def orm(rough, metal, occlusion=1.0):
    ones = np.ones_like(rough)
    return np.stack((ones * occlusion, np.clip(rough, 0, 1), ones * metal), axis=2)


def ice(tex):
    n = 2048
    _, edge, ident = voronoi(n, 6, 11, warp(n, 7, 3, 1.5))
    _, fine, _ = voronoi(n, 19, 12, warp(n, 11, 5, 1.1))
    cloud = fbm(n, 4, 21, 6)
    grain = fbm(n, 64, 22, 3)
    crack = 1 - smooth(0.0, 0.035, edge)
    hair = (1 - smooth(0.0, 0.025, fine)) * smooth(0.45, 0.62, fbm(n, 5, 23, 3))
    bloom = smooth(0.52, 0.8, fbm(n, 6, 24, 5))
    bubble, _, pick = voronoi(n, 96, 13)
    bubbles = (1 - smooth(0.06, 0.16, bubble)) * (pick > 0.72) * smooth(0.4, 0.7, cloud)
    colour = mix((66, 94, 116), (132, 164, 182), smooth(0.3, 0.75, cloud + (ident - 0.5) * 0.12))
    colour = blend(colour, (36, 60, 84), smooth(0.55, 0.8, fbm(n, 3, 25, 4)) * 0.7)
    colour = blend(colour, (208, 224, 232), np.clip(bloom * 0.6 * grain * 1.6, 0, 1))
    colour = blend(colour, (184, 210, 224), np.clip(crack * 0.34 + hair * 0.16, 0, 1))
    colour = blend(colour, (232, 246, 255), bubbles * 0.7)
    height = cloud * 0.09 + grain * 0.012 - crack * 0.02 - hair * 0.006 + (ident - 0.5) * 0.02 + bloom * 0.02
    rough = 0.16 + bloom * 0.5 + crack * 0.25 + (grain - 0.5) * 0.12
    save(tex / "ice_base.webp", colour, 88)
    save(tex / "ice_normal.webp", normals_from(height, n / 12), 90)
    save(tex / "ice_orm.webp", orm(rough, 0.0), 80)


def snow(tex):
    n = 1024
    drift = fbm(n, 5, 41, 5, cells_y=11)
    grain = tiling(n, 256, 43) * 0.6 + tiling(n, 512, 44) * 0.4
    pit, _, _ = voronoi(n, 40, 45)
    colour = mix((158, 172, 190), (222, 230, 238), smooth(0.25, 0.75, drift))
    colour = colour * (0.93 + 0.14 * grain)[..., None]
    height = drift * 0.22 + grain * 0.006 + smooth(0.0, 0.5, pit) * 0.02
    save(tex / "snow_base.webp", colour, 85)
    save(tex / "snow_normal.webp", normals_from(height, n / 8), 90)


def metal(tex):
    n = 1024
    y, x = np.mgrid[0:n, 0:n].astype(np.float32) / n
    panel_x, panel_y = np.abs((x * 2) % 1 - 0.5), np.abs((y * 4) % 1 - 0.5)
    seam = np.maximum(smooth(0.485, 0.497, panel_x), smooth(0.47, 0.49, panel_y))
    rivet = np.zeros((n, n), np.float32)
    for cx in (0.06, 0.44, 0.56, 0.94):
        for k in range(8):
            d = np.hypot(x - cx, y - (k + 0.5) / 8)
            rivet = np.maximum(rivet, 1 - smooth(0.004, 0.008, d))
    grime = fbm(n, 6, 51, 5)
    # Rime gathers along the seams and in patches.
    frost = smooth(0.56, 0.74, fbm(n, 9, 52, 5) + seam * 0.14) * smooth(0.3, 0.55, fbm(n, 3, 53, 3))
    grain = tiling(n, 320, 54)
    scratch = smooth(0.72, 0.8, tiling(n, 8, 55, 300)) * smooth(0.5, 0.7, fbm(n, 12, 56, 3))
    colour = mix((78, 88, 102), (112, 124, 138), grime)
    colour = blend(colour, (40, 45, 54), seam * 0.8)
    colour = blend(colour, (168, 178, 190), scratch * 0.5)
    colour = blend(colour, (190, 212, 230), np.clip(frost * (0.55 + grain * 0.5), 0, 1))
    height = -seam * 0.008 + rivet * 0.004 + frost * grain * 0.004
    save(tex / "metal_base.webp", colour, 85)
    save(tex / "metal_normal.webp", normals_from(height, n / 4), 90)
    save(tex / "metal_orm.webp", orm(0.38 + frost * 0.4 + grime * 0.12 - scratch * 0.1, 0.6, 1 - seam * 0.35), 80)


def deck(tex):
    n = 2048
    y, x = np.mgrid[0:n, 0:n].astype(np.float32) / n
    _, edge, ident = voronoi(n, 5, 61, warp(n, 9, 62, 0.9))
    _, fine, _ = voronoi(n, 14, 63, warp(n, 13, 64, 0.8))
    deep = fbm(n, 5, 65, 6)
    grain = tiling(n, 512, 66)
    crack = (1 - smooth(0.0, 0.012, edge)) * smooth(0.35, 0.6, fbm(n, 4, 67, 3))
    hair = (1 - smooth(0.0, 0.012, fine)) * smooth(0.55, 0.72, fbm(n, 6, 68, 3))
    halo = (1 - smooth(0.0, 0.09, edge)) * smooth(0.35, 0.6, fbm(n, 4, 67, 3))
    # Frost blooms: feathery patches where the mirror is spoiled.
    feather = fbm(n, 40, 69, 4)
    bloom = smooth(0.62, 0.72, fbm(n, 4, 70, 5) + (feather - 0.5) * 0.55)
    # Wind polish: long lanes along the way of travel.
    polish = smooth(0.45, 0.7, fbm(n, 24, 71, 3, cells_y=2))
    bubble, _, pick = voronoi(n, 128, 72)
    stars = (1 - smooth(0.05, 0.12, bubble)) * (pick > 0.86)
    colour = mix((9, 18, 31), (20, 40, 62), smooth(0.3, 0.75, deep + (ident - 0.5) * 0.25))
    colour = blend(colour, (48, 92, 122), halo * 0.35)
    colour = blend(colour, (118, 162, 190), np.clip(crack * 0.75 + hair * 0.4, 0, 1))
    colour = blend(colour, (96, 122, 148), bloom * (0.35 + 0.5 * feather))
    colour = blend(colour, (140, 176, 204), stars * 0.5)
    rough = 0.12 + bloom * 0.8 + crack * 0.2 - polish * 0.08 + (grain - 0.5) * 0.06
    # Kept almost flat, so that the reflections stay long and clean.
    height = -crack * 0.004 - hair * 0.0015 + bloom * feather * 0.0016 + (deep - 0.5) * 0.004
    save(tex / "deck_base.webp", colour, 90)
    save(tex / "deck_normal.webp", normals_from(height, n / 12), 92)
    save(tex / "deck_orm.webp", orm(rough, 0.3), 82)


def signs(tex):
    n = 1024
    img = np.zeros((n, n, 3), np.float32)

    def area(name):
        u0, v0, u1, v1 = SIGNS[name]
        box = slice(int(v0 * n), int(v1 * n)), slice(int(u0 * n), int(u1 * n))
        h, w = box[0].stop - box[0].start, box[1].stop - box[1].start
        yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
        return box, xx / w, yy / h, w, h

    def paint(name, mask, colour):
        box = area(name)[0]
        img[box] = img[box] * (1 - mask[..., None]) + np.array(colour, np.float32) / 255 * mask[..., None]

    # Vermilion chevrons of LED cells on a dark field, pointing toward +u.
    box, u, v, w, h = area("chevron")
    img[box] = np.array((10, 6, 8), np.float32) / 255
    lean = u * 4.2 + np.abs(v - 0.5) * 1.5
    arrow = ((lean % 1.4) < 0.62) & (v > 0.12) & (v < 0.88) & (u > 0.03) & (u < 0.97)
    cell = np.hypot((u * w / 9) % 1 - 0.5, (v * h / 9) % 1 - 0.5) < 0.43
    paint("chevron", (arrow & cell).astype(np.float32), (255, 62, 18))
    for name, colour in (("amber", (255, 156, 30)), ("red", (255, 36, 20)), ("cyan", (70, 225, 255)), ("white", (206, 230, 255))):
        box = area(name)[0]
        img[box] = np.array(colour, np.float32) / 255
    box, u, v, _, _ = area("hazard")
    img[box] = np.array((16, 14, 16), np.float32) / 255
    paint("hazard", (((u * 12 + v * 1.5) % 1) < 0.5).astype(np.float32), (224, 132, 22))
    # A heating element: a dull orange coil.
    box, u, v, _, _ = area("heat")
    img[box] = np.array((26, 8, 4), np.float32) / 255
    paint("heat", smooth(0.55, 0.95, np.abs(np.sin(u * 60))) * (np.abs(v - 0.5) < 0.3), (255, 96, 30))
    # Cabin windows: a few warm panes.
    box, u, v, _, _ = area("window")
    img[box] = np.array((8, 10, 14), np.float32) / 255
    rng = np.random.default_rng(77)
    lit = rng.random((3, 14))
    pane = (np.abs((u * 14) % 1 - 0.5) < 0.32) & (np.abs((v * 3) % 1 - 0.5) < 0.22)
    warm = pane & (lit[(v * 3).astype(int) % 3, (u * 14).astype(int) % 14] > 0.55)
    paint("window", warm.astype(np.float32), (255, 190, 104))
    # Stencil plates: blocks of glyph-like bars.
    for i, name in enumerate(("label0", "label1")):
        box, u, v, _, _ = area(name)
        img[box] = np.array((18, 24, 32), np.float32) / 255
        rng = np.random.default_rng(80 + i)
        glyph = rng.random((5, 40))
        on = glyph[np.clip(((v - 0.2) / 0.6 * 5).astype(int), 0, 4), (u * 40).astype(int) % 40] > 0.45
        on &= (v > 0.2) & (v < 0.8) & (u > 0.06) & (u < 0.82) & (((u * 40) % 5) < 4)
        paint(name, on.astype(np.float32), (168, 196, 214))
        paint(name, ((u > 0.86) & (u < 0.94) & (v > 0.2) & (v < 0.8)).astype(np.float32), (232, 140, 26))
    save(tex / "signs.webp", img, 92)


def veins(tex):
    n = 1024
    _, edge, _ = voronoi(n, 5, 91, warp(n, 8, 92, 1.1))
    _, fine, _ = voronoi(n, 13, 93, warp(n, 11, 94, 0.9))
    crack = (1 - smooth(0.0, 0.03, edge)) + (1 - smooth(0.0, 0.02, fine)) * 0.55
    glaze = smooth(0.55, 0.8, fbm(n, 5, 95, 5)) * 0.22
    save(tex / "veins.webp", np.clip(crack + glaze, 0, 1), 88)


def build(tex):
    ice(tex)
    snow(tex)
    metal(tex)
    deck(tex)
    signs(tex)
    veins(tex)
