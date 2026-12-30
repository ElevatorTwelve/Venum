"""Tileable PBR surface sets and the facade and sign atlases, all from seeded noise.

Every image repeats at its edges. base is sRGB colour, normal is tangent space (+Y up),
orm is occlusion / roughness / metalness.
"""


import numpy as np
from tex import fbm, normals_from, save, smooth, tiling


def coords(size):
    """Pixel centres in [0, 1), rows bottom to top."""
    t = (np.arange(size, dtype=np.float32) + 0.5) / size
    return np.meshgrid(t, t)


def groove(d, width, soft):
    return smooth(width + soft, width - soft, d)


def near(u, at):
    """Distance on the unit circle."""
    d = np.abs(u - at) % 1
    return np.minimum(d, 1 - d)


def speckle(size, seed, density, radius):
    """Random round dots that wrap at the edges, as coverage and dome height in pixels."""
    rng = np.random.default_rng(seed)
    height = np.zeros((size, size), np.float32)
    for _ in range(density):
        r = radius[0] + (radius[1] - radius[0]) * rng.random() ** 3
        cx, cy = rng.random(2) * size
        ry = r * rng.uniform(1.0, 1.35)
        x = np.arange(int(cx - r), int(cx + r) + 2)
        y = np.arange(int(cy - ry), int(cy + ry) + 2)
        d = ((x - cx) / r) ** 2 + (((y - cy) / ry) ** 2)[:, None]
        dome = np.sqrt(np.maximum(1 - d, 0)) * r * 0.55
        ix = np.ix_(y % size, x % size)
        height[ix] = np.maximum(height[ix], dome.astype(np.float32))
    return height


def pack(out, name, base, height, metres, rough, metal, occlusion=1.0, strength=1.0, quality=88, normal_size=None):
    size = height.shape[0]
    normal = normals_from(height, size / metres, strength)
    if normal_size and normal_size < size:
        k = size // normal_size
        normal = normal.reshape(normal_size, k, normal_size, k, 3).mean((1, 3))
    orm = np.stack([np.broadcast_to(np.asarray(c, np.float32), (size, size)) for c in (occlusion, rough, metal)], 2)
    save(out / f"{name}_base.webp", np.broadcast_to(base, (size, size, 3)).astype(np.float32), quality)
    save(out / f"{name}_normal.webp", normal, 92)
    save(out / f"{name}_orm.webp", np.ascontiguousarray(orm), quality)


def grey(value, tint=(1, 1, 1)):
    return (value[..., None] * np.array(tint, np.float32)).astype(np.float32)


def road(out, size=2048):
    """8 m of maglev deck: slab seams, two expansion joints and two inlaid rail strips."""
    u, v = coords(size)
    px = 1 / size
    fine = fbm(size, 256, 11, 3)
    stone = fbm(size, 640, 12, 2)
    big = fbm(size, 5, 13, 4)
    seams = np.maximum(groove(near(v, 0.0), 0.0016, px), groove(near(u, 0.0), 0.0016, px))
    seams = np.maximum(seams, groove(near(v, 0.5), 0.0008, px) * 0.7)
    joint = groove(near(v, 0.25), 0.006, px)
    teeth = joint * (((u * 96).astype(int)) % 2)
    rails = np.maximum(groove(np.abs(u - 0.3), 0.022, px), groove(np.abs(u - 0.7), 0.022, px))
    slot = np.maximum(groove(np.abs(u - 0.3), 0.004, px), groove(np.abs(u - 0.7), 0.004, px))
    bolts = rails * groove(np.hypot(near(v * 32, 0.5) / 32, np.minimum(np.abs(np.abs(u - 0.3) - 0.015), np.abs(np.abs(u - 0.7) - 0.015))), 0.0028, px)
    worn = smooth(0.55, 0.8, tiling(size, 26, 14, 2)) * 0.6
    tone = 0.2 + (stone - 0.5) * 0.11 + (fine - 0.5) * 0.06 + (big - 0.5) * 0.09 - worn * 0.035
    tone = tone * (1 - seams * 0.6)
    tone = tone * (1 - rails) + (0.34 + (tiling(size, 512, 15, 8) - 0.5) * 0.12) * rails
    tone = tone * (1 - joint) + (0.26 + teeth * 0.1) * joint
    tone = tone * (1 - slot * 0.85) + bolts * 0.18
    height = (stone - 0.5) * 0.004 + (fine - 0.5) * 0.002 - seams * 0.012 - joint * 0.01 + teeth * 0.006
    height = height * (1 - rails) + rails * (-0.004 - slot * 0.02) + bolts * 0.006
    rough = np.clip(0.62 + (big - 0.5) * 0.5 + (stone - 0.5) * 0.2 - worn * 0.25, 0.1, 1)
    rough = rough * (1 - rails) + 0.34 * rails
    metal = np.maximum(rails * 0.9, joint * 0.8)
    ao = 1 - np.maximum(seams, slot) * 0.6 - joint * 0.3
    pack(out, "surf_road", grey(tone, (0.96, 0.99, 1.05)), height, 8.0, rough, metal, ao)
    # Where water stands: low patches, the seams and the rail slots.
    low = smooth(0.46, 0.62, fbm(size // 2, 4, 16, 5))
    half = lambda a: a.reshape(size // 2, 2, size // 2, 2).mean((1, 3))
    puddle = np.clip(low + half(np.maximum(seams, slot)) * 0.8, 0, 1)
    depth = np.clip(0.5 + half(height) * 18, 0, 1)
    save(out / "surf_puddle.webp", np.stack((puddle, depth, half(stone)), 2).astype(np.float32), 90)


def concrete(out, size=2048):
    """4 m of painted precast concrete."""
    u, v = coords(size)
    px = 1 / size
    fine = fbm(size, 320, 21, 3)
    big = fbm(size, 4, 22, 5)
    pores = smooth(0.78, 0.86, fbm(size, 220, 23, 2))
    seams = np.maximum(groove(near(v, 0.0), 0.0014, px), groove(near(u * 2, 0.0) / 2, 0.0014, px))
    ties = groove(np.hypot(near(u * 4, 0.5) / 4, near(v * 4, 0.5) / 4), 0.006, px)
    streak = smooth(0.45, 0.85, tiling(size, 90, 24, 3)) * smooth(0.3, 0.9, fbm(size, 6, 25, 3))
    tone = 0.56 + (fine - 0.5) * 0.11 + (big - 0.5) * 0.2 - pores * 0.12 - streak * 0.14 - seams * 0.2 - ties * 0.15
    height = (fine - 0.5) * 0.0025 - pores * 0.004 - seams * 0.012 - ties * 0.01 + (big - 0.5) * 0.008
    rough = np.clip(0.78 + (big - 0.5) * 0.3 - streak * 0.3, 0.1, 1)
    pack(out, "surf_concrete", grey(tone, (0.98, 0.99, 1.02)), height, 4.0, rough, 0.04, 1 - seams * 0.5 - ties * 0.3)


def panels(size, seed, cells):
    """Rectangular panel seams that tile: distance to the nearest seam, and a tone per panel."""
    rng = np.random.default_rng(seed)
    u, v = coords(size)
    d = np.full((size, size), 1.0, np.float32)
    tone = np.zeros((size, size), np.float32)
    rows = np.sort(np.concatenate(([0.0, 1.0], rng.integers(1, 16, cells) / 16)))
    for y0, y1 in zip(rows, rows[1:]):
        if y1 - y0 < 1e-3:
            continue
        cols = np.sort(np.concatenate(([0.0, 1.0], rng.integers(1, 16, cells) / 16)))
        band = (v >= y0) & (v < y1)
        for x0, x1 in zip(cols, cols[1:]):
            if x1 - x0 < 1e-3:
                continue
            here = band & (u >= x0) & (u < x1)
            d[here] = np.minimum.reduce((u[here] - x0, x1 - u[here], v[here] - y0, y1 - v[here]))
            tone[here] = rng.random()
    return d, tone


def metals(out):
    size = 2048
    u, v = coords(size)
    px = 1 / size
    d, tone = panels(size, 31, 7)
    seam = groove(d, 0.0015, px)
    lip = groove(np.abs(d - 0.012), 0.001, px)
    rivet = groove(np.hypot(d - 0.012, np.minimum(near(u * 24, 0.5), near(v * 24, 0.5)) / 24), 0.0035, px)
    grime = fbm(size, 6, 32, 5)
    fine = fbm(size, 384, 33, 2)
    streak = smooth(0.5, 0.85, tiling(size, 110, 34, 3)) * smooth(0.35, 0.8, grime)
    chip = smooth(0.7, 0.8, fbm(size, 60, 35, 3)) * smooth(0.03, 0.004, d)
    value = 0.52 + (tone - 0.5) * 0.14 + (grime - 0.5) * 0.2 + (fine - 0.5) * 0.05 - streak * 0.14
    value = value * (1 - seam * 0.7) - lip * 0.05 + rivet * 0.12 + chip * 0.22
    height = -seam * 0.014 - lip * 0.002 + rivet * 0.006 + (fine - 0.5) * 0.0008
    rough = np.clip(0.46 + (grime - 0.5) * 0.4 + streak * 0.2 - chip * 0.15, 0.1, 1)
    pack(out, "surf_painted", grey(value, (0.97, 0.99, 1.04)), height, 4.0, rough, 0.45 + chip * 0.5, 1 - seam * 0.6)

    size = 1024
    brush = tiling(size, 12, 36, 700) * 0.6 + tiling(size, 40, 37, 1000) * 0.4
    big = fbm(size, 5, 38, 4)
    value = 0.62 + (brush - 0.5) * 0.3 + (big - 0.5) * 0.12
    pack(out, "surf_brushed", grey(value), (brush - 0.5) * 0.0006, 2.0, 0.3 + (brush - 0.5) * 0.25 + (big - 0.5) * 0.2, 0.95)

    u, v = coords(size)
    k = 40
    twill = ((np.floor(u * k * 2) + np.floor(v * k * 2)) % 2).astype(bool)
    weave = np.where(twill, np.sin(np.pi * ((u * k * 2) % 1)), np.sin(np.pi * ((v * k * 2) % 1))).astype(np.float32)
    fibre = np.where(twill, tiling(size, 8, 39, 900), tiling(size, 900, 40, 8))
    value = 0.09 + weave * 0.1 + (fibre - 0.5) * 0.08
    pack(out, "surf_carbon", grey(value, (0.95, 1, 1.08)), weave * 0.0006, 0.4, 0.34 + weave * 0.14, 0.5)


def weathering(out, size=1024):
    """A grey grime overlay (multiply) and the droplet and streak normals of wet surfaces."""
    u, v = coords(size)
    leaks = smooth(0.42, 0.85, tiling(size, 70, 41, 3) * 0.6 + tiling(size, 180, 42, 6) * 0.4)
    leaks *= smooth(0.35, 0.75, fbm(size, 5, 43, 4))
    blotch = smooth(0.45, 0.85, fbm(size, 6, 44, 6))
    speck = smooth(0.72, 0.84, fbm(size, 180, 45, 2))
    save(out / "surf_grime.webp", np.clip(1 - leaks * 0.55 - blotch * 0.3 - speck * 0.18, 0, 1), 90)
    drops = speckle(size, 46, 2600, (2.0, 11.0))
    drops = np.maximum(drops, speckle(size, 47, 9000, (1.0, 2.5)))
    runs = smooth(0.62, 0.9, tiling(size, 56, 48, 5)) * fbm(size, 9, 49, 3)
    save(out / "surf_droplets_normal.webp", normals_from((drops + runs * 3).astype(np.float32), 1.0, 1.0), 94)


def build(out):
    road(out)
    concrete(out)
    metals(out)
    weathering(out)
