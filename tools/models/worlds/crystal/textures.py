"""Prism Hollow's textures, from seeded noise: fractured near-black rock (triplanar, 9 m), the damp
basalt deck, mine steel and the atlas of the lamps."""

import numpy as np
from surfaces import coords, near
from tex import fbm, normals_from, save, smooth, tiling

from ..lava.textures import half, voronoi


def write(out, name, base, height, metres, rough, metal, occlusion, base_size, normal_size, orm_size):
    size = height.shape[0]
    normal = normals_from(height, size / metres, 1.0)
    orm = np.stack([np.broadcast_to(np.asarray(c, np.float32), (size, size)) for c in (occlusion, rough, metal)], 2)
    save(out / f"{name}_base.webp", half(np.ascontiguousarray(base), size // base_size), 88)
    save(out / f"{name}_normal.webp", half(normal, size // normal_size), 90)
    save(out / f"{name}_orm.webp", half(np.ascontiguousarray(orm), size // orm_size), 86)


def tint(value, colour):
    return (value[..., None] * np.array(colour, np.float32)).astype(np.float32)


def rock(out, size=2048):
    """9 m of fractured rock: two scales of broken facets, open joints and mineral dust."""
    fine = fbm(size, 256, 11, 3)
    mid = fbm(size, 36, 12, 4)
    big = fbm(size, 4, 13, 4)
    a1, a2, who = voronoi(size, 5, 14, 1.0)
    b1, b2, small = voronoi(size, 17, 15, 1.0)
    crack = 1 - smooth(0.0, 0.05, a2 - a1)
    hair = (1 - smooth(0.0, 0.045, b2 - b1)) * smooth(0.45, 0.62, fbm(size, 7, 16, 3))
    # Each broken face tilts its own way: flat planes meeting at sharp arrises.
    u, v = coords(size)
    tilt = lambda w, f: ((w * 53.1 % 1 - 0.5) * (u * f % 1) + (w * 91.7 % 1 - 0.5) * (v * f % 1)).astype(np.float32)
    height = (who - 0.5) * 0.14 + (small - 0.5) * 0.045 + (mid - 0.5) * 0.11 + (fine - 0.5) * 0.012
    c1, c2, third = voronoi(size, 9, 18, 1.0)
    height = height * 0.7 + tilt(third, 9) * 0.1 + tilt(who, 5) * 0.22 - crack * 0.05 - hair * 0.018
    dust = smooth(0.55, 0.78, fbm(size, 11, 17, 5))
    tone = 0.30 + (mid - 0.5) * 0.22 + (big - 0.5) * 0.20 + (fine - 0.5) * 0.12 + (who - 0.5) * 0.12 + (small - 0.5) * 0.06
    tone = tone * (1 - crack * 0.45) * (1 - hair * 0.25) + dust * 0.05
    rough = np.clip(0.62 + (big - 0.5) * 0.4 + dust * 0.25 - (who > 0.75) * 0.14, 0.3, 1)
    write(out, "rock", tint(np.clip(tone, 0, 1), (0.93, 0.95, 1.03)), height.astype(np.float32), 9.0, rough, 0.0,
          1 - crack * 0.55 - hair * 0.25, 1024, 1024, 512)


def deck(out, size=2048):
    """8 m of sawn and fused basalt paving, damp in films."""
    u, v = coords(size)
    px = 1 / size
    fine = fbm(size, 420, 201, 2)
    big = fbm(size, 4, 202, 5)
    mid = fbm(size, 24, 204, 4, cells_y=8)
    groove = lambda d, w: smooth(w + px, w - px, d)
    seams = np.maximum(groove(near(v * 2, 0.0) / 2, 0.0016), groove(near(u, 0.0), 0.002))
    seams = np.maximum(seams, groove(near(u * 3, 0.0) / 3, 0.0008) * 0.7)
    rails = np.maximum(groove(np.abs(u - 0.3), 0.01), groove(np.abs(u - 0.7), 0.01))
    slot = np.maximum(groove(np.abs(u - 0.3), 0.0025), groove(np.abs(u - 0.7), 0.0025))
    grit = smooth(0.56, 0.8, fbm(size, 22, 205, 5, cells_y=3))
    scratch = smooth(0.82, 0.93, tiling(size, 700, 207, 6))
    chips = smooth(0.8, 0.86, fbm(size, 190, 208, 2))
    tone = 0.14 + (mid - 0.5) * 0.06 + (big - 0.5) * 0.05 + (fine - 0.5) * 0.035
    tone = tone + grit * 0.05 - seams * 0.08 + scratch * 0.02 + chips * 0.05
    tone = tone * (1 - rails) + 0.22 * rails - slot * 0.16
    height = (fine - 0.5) * 0.0008 + (mid - 0.5) * 0.003 - seams * 0.012 - slot * 0.012 - chips * 0.002
    rough = np.clip(0.3 + (big - 0.5) * 0.3 + grit * 0.45 + seams * 0.4 + scratch * 0.1, 0.14, 1)
    metal = np.clip(0.15 + rails * 0.7, 0, 1)
    write(out, "deck", np.clip(tint(np.clip(tone, 0, 1), (0.95, 0.96, 1.04)), 0, 1), height.astype(np.float32), 8.0, rough,
          metal, 1 - np.maximum(seams, slot) * 0.6, 2048, 2048, 1024)


def steel(out, size=1024):
    """4 m of painted mine steel: plates, weld seams, bolts, rust bleeding downward."""
    u, v = coords(size)
    px = 1 / size
    fine = fbm(size, 256, 301, 3)
    big = fbm(size, 5, 303, 5)
    seam = np.maximum(smooth(0.006, 0.002, near(u * 2, 0.0) / 2), smooth(0.006, 0.002, near(v * 3, 0.0) / 3))
    bolt = smooth(0.011, 0.007, np.hypot(near(u * 8, 0.5) / 8, near(v * 3, 0.06) / 3))
    rust = smooth(0.62, 0.85, fbm(size, 30, 305, 4, cells_y=4)) * smooth(0.4, 0.75, big)
    tone = 0.3 + (big - 0.5) * 0.1 + (fine - 0.5) * 0.06 - seam * 0.14 + bolt * 0.1
    colour = tint(np.clip(tone, 0, 1), (0.92, 0.95, 1.02))
    colour = colour * (1 - rust[..., None] * 0.6) + rust[..., None] * np.array((0.13, 0.075, 0.045), np.float32)
    height = -seam * 0.008 + bolt * 0.012 + (fine - 0.5) * 0.001
    rough = np.clip(0.45 + rust * 0.35 + (big - 0.5) * 0.2, 0.2, 1)
    write(out, "steel", np.clip(colour, 0, 1).astype(np.float32), height.astype(np.float32), 4.0, rough,
          np.clip(0.6 - rust * 0.4, 0, 1).astype(np.float32), 1 - seam * 0.5, 512, 512, 512)


# Regions of the lamp atlas, (u0, v0, u1, v1), V up.
ATLAS = {
    "chevron": (0.0, 0.75, 1.0, 1.0),
    "hazard": (0.0, 0.5, 1.0, 0.75),
    "white": (0.0, 0.25, 0.25, 0.5),
    "violet": (0.25, 0.25, 0.5, 0.5),
    "red": (0.5, 0.25, 0.75, 0.5),
    "dim": (0.75, 0.25, 1.0, 0.5),
}
VIOLET = np.array((0.66, 0.24, 1.0), np.float32)
WHITE = np.array((0.78, 0.88, 1.0), np.float32)


def atlas(out, size=512):
    canvas = np.zeros((size, size, 3), np.float32)

    def box(name):
        return tuple(int(round(c * size)) for c in ATLAS[name])

    x0, y0, x1, y1 = box("chevron")
    w, h = x1 - x0, y1 - y0
    gx, gy = np.meshgrid(np.arange(w, dtype=np.float32), np.arange(h, dtype=np.float32))
    lean = gx + np.abs(gy - h / 2) * 0.85
    arrows = np.zeros((h, w), np.float32)
    for start in (0.18, 0.45, 0.72):
        arrows = np.maximum(arrows, smooth(start * w - 2, start * w + 2, lean) * smooth(start * w + 0.12 * w + 2, start * w + 0.12 * w - 2, lean))
    arrows *= (gy > h * 0.1) & (gy < h * 0.9)
    canvas[y0:y1, x0:x1] = arrows[..., None] * VIOLET * 0.24 + 0.004
    x0, y0, x1, y1 = box("hazard")
    gx, gy = np.meshgrid(np.arange(x1 - x0, dtype=np.float32), np.arange(y1 - y0, dtype=np.float32))
    canvas[y0:y1, x0:x1] = smooth(0.48, 0.52, ((gx + gy) / 64) % 1)[..., None] * WHITE * 0.45 + 0.008
    for name, colour in (("white", WHITE), ("violet", VIOLET), ("red", np.array((1, 0.08, 0.04))), ("dim", WHITE * 0.14)):
        x0, y0, x1, y1 = box(name)
        canvas[y0:y1, x0:x1] = colour
    save(out / "glow.webp", np.clip(canvas, 0, 1), 92)


def build(out):
    rock(out)
    deck(out)
    steel(out)
    atlas(out)
