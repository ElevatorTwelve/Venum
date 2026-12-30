"""Event Horizon's own maps: hull plate, structural steel, torn metal, the glossy deck and the
lamp atlas."""

import numpy as np
from surfaces import coords, grey, groove, near, pack, panels, speckle
from tex import fbm, save, smooth, tiling

SIZE = 1024
# Regions of the lamp atlas in [0, 1] with V up: (u0, v0, u1, v1). kit.py maps onto them.
ATLAS = {
    "chevron": (0.0, 0.5, 1.0, 1.0),
    "violet": (0.02, 0.27, 0.23, 0.48),
    "hot": (0.27, 0.27, 0.48, 0.48),
    "dim": (0.52, 0.27, 0.73, 0.48),
    "ember": (0.77, 0.27, 0.98, 0.48),
}
COLOURS = {
    "violet": (0.62, 0.5, 1.0),
    "hot": (0.9, 0.86, 1.0),
    "dim": (0.2, 0.15, 0.4),
    "ember": (1.0, 0.55, 0.2),
}


def hull(out, metres=12.0):
    """Armour plate in unequal panels: bevelled seams, rows of fasteners, scorching."""
    u, v = coords(SIZE)
    px = 1 / SIZE
    d, tone = panels(SIZE, 401, 7)
    fine, coarse = fbm(SIZE, 160, 402, 3), fbm(SIZE, 5, 403, 5)
    seam = smooth(0.0035 + px, 0.001, d)
    lip = smooth(0.0035, 0.012, d)
    bolts = smooth(0.0045, 0.002, np.hypot(near(u * 40, 0.5) / 40, np.abs(d - 0.015)))
    scorch = smooth(0.55, 0.78, fbm(SIZE, 6, 404, 5))
    run = smooth(0.55, 0.85, tiling(SIZE, 110, 405, 6)) * smooth(0.35, 0.65, coarse)
    value = 0.3 + (tone - 0.5) * 0.16 + (fine - 0.5) * 0.07 + (coarse - 0.5) * 0.1
    value = value * (1 - seam * 0.7) * (1 - scorch * 0.45) * (1 - run * 0.2) + bolts * 0.12
    height = lip * 0.05 - seam * 0.03 + bolts * 0.02 + (fine - 0.5) * 0.006 + (coarse - 0.5) * 0.04
    rough = np.clip(0.42 + (tone - 0.5) * 0.2 + scorch * 0.3 + seam * 0.2, 0.2, 1)
    pack(out, "hull", grey(value, (0.96, 0.98, 1.06)), height, metres, rough, 0.55, 1 - seam * 0.5, 1.0, 86)


def frame(out, metres=6.0):
    """Structural steel: brushed along its length, weld beads and stiffener plates."""
    u, v = coords(SIZE)
    fine = tiling(SIZE, 420, 411, 8)
    coarse = fbm(SIZE, 5, 412, 5)
    ribs = groove(near(v * 6, 0.0) / 6, 0.006, 1 / SIZE)
    weld = groove(near(u * 3, 0.0) / 3, 0.004, 0.002)
    value = 0.2 + (fine - 0.5) * 0.08 + (coarse - 0.5) * 0.12 + weld * 0.06 - ribs * 0.08
    height = -ribs * 0.02 + weld * (0.012 + (fbm(SIZE, 200, 413, 2) - 0.5) * 0.008) + (fine - 0.5) * 0.001
    rough = np.clip(0.4 + (coarse - 0.5) * 0.4, 0.2, 1)
    pack(out, "frame", grey(value, (0.98, 0.98, 1.04)), height, metres, rough, 0.7, 1 - ribs * 0.4, 1.0, 86)


def torn(out, metres=8.0):
    """The broken faces: the structure's insides, decks and conduits in section."""
    u, v = coords(SIZE)
    px = 1 / SIZE
    d, tone = panels(SIZE, 421, 12)
    fine, mid = fbm(SIZE, 128, 422, 3), fbm(SIZE, 14, 423, 4)
    cell = smooth(0.012, 0.004, d)
    pipes = smooth(0.25, 0.5, np.abs(v * 48 % 1 - 0.5)) * smooth(0.5, 0.6, tiling(SIZE, 5, 424, 24))
    deep = (tone > 0.6).astype(np.float32) * (1 - cell)
    value = 0.16 + (mid - 0.5) * 0.2 + (fine - 0.5) * 0.1 - deep * 0.1 + cell * 0.07 + pipes * 0.08
    height = cell * 0.12 - deep * 0.16 + pipes * 0.05 + (mid - 0.5) * 0.1
    rough = np.clip(0.55 + (mid - 0.5) * 0.5, 0.2, 1)
    pack(out, "torn", grey(value, (1.08, 0.97, 0.94)), height, metres, rough, 0.45, 1 - deep * 0.6, 1.0, 86)


def deck(out, size=2048, metres=8.0):
    """8 m of polished composite deck: long plates, fine seams and two inlaid guide rails."""
    u, v = coords(size)
    px = 1 / size
    fine, stone = fbm(size, 320, 431, 2), fbm(size, 40, 432, 3)
    big = fbm(size, 4, 433, 4)
    across = np.minimum.reduce([near(u, a) for a in (0.0, 0.17, 0.5, 0.83)])
    seam = np.maximum(groove(across, 0.0009, px), groove(near(v, 0.0), 0.0012, px))
    seam = np.maximum(seam, groove(near(v, 0.5), 0.0007, px) * ((u > 0.17) & (u < 0.83)))
    rails = np.maximum(groove(np.abs(u - 0.32), 0.012, px), groove(np.abs(u - 0.68), 0.012, px))
    scuff = smooth(0.56, 0.82, tiling(size, 90, 434, 5)) * smooth(0.35, 0.65, big)
    value = 0.15 + (stone - 0.5) * 0.035 + (fine - 0.5) * 0.025 + (big - 0.5) * 0.04 + scuff * 0.025
    value = value * (1 - seam * 0.6) * (1 - rails) + (0.3 + (fine - 0.5) * 0.08) * rails
    height = -seam * 0.008 - rails * 0.003 + (fine - 0.5) * 0.0006 + (big - 0.5) * 0.004
    rough = np.clip(0.26 + (big - 0.5) * 0.18 + scuff * 0.16 + seam * 0.3, 0.14, 1)
    rough = rough * (1 - rails) + 0.22 * rails
    pack(out, "deck", grey(value, (0.95, 0.96, 1.08)), height, metres, rough, 0.35 + rails * 0.55, 1 - seam * 0.4, 1.0, 88)


def glow(out):
    canvas = np.zeros((SIZE, SIZE, 3), np.float32) + np.array((0.015, 0.012, 0.028), np.float32)

    def box(name):
        u0, v0, u1, v1 = ATLAS[name]
        return int(u0 * SIZE), int(v0 * SIZE), int(u1 * SIZE), int(v1 * SIZE)

    for name, colour in COLOURS.items():
        x0, y0, x1, y1 = box(name)
        canvas[y0 - 8 : y1 + 8, x0 - 8 : x1 + 8] = colour
    # Chevrons: three slim arrows of white-violet cells pointing to +U.
    x0, y0, x1, y1 = box("chevron")
    w, h = x1 - x0, y1 - y0
    gx, gy = np.meshgrid(np.arange(w, dtype=np.float32), np.arange(h, dtype=np.float32))
    lean = gx + np.abs(gy - h / 2) * 0.85
    arrows = np.zeros((h, w), np.float32)
    for start in (0.14, 0.42, 0.7):
        arrows = np.maximum(arrows, smooth(start * w - 3, start * w + 3, lean) * smooth(start * w + 0.11 * w + 3, start * w + 0.11 * w - 3, lean))
    arrows *= (gy > h * 0.14) & (gy < h * 0.86)
    bars = smooth(14.0, 12.0, np.abs(gy % 32 - 16)) * smooth(0.0, 2.0, np.abs(gx % 24 - 12) + 0.5)
    lit = bars * (arrows + (1 - arrows) * 0.03)
    canvas[y0:y1, x0:x1] = lit[..., None] * np.array((0.66, 0.54, 1.0), np.float32) + (lit * arrows * 0.18)[..., None]
    save(out / "glow.webp", canvas, 92)


def build(out):
    hull(out)
    frame(out)
    torn(out)
    deck(out)
    glow(out)
