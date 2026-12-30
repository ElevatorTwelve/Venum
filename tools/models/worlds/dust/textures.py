"""Redwall's textures, all from seeded noise: layered sandstone, rippled sand, the dusty deck,
the mine's painted steel and the atlas of everything that glows."""

import numpy as np
from surfaces import coords, near
from tex import fbm, normals_from, save, smooth, tiling

# Regions of the glow atlas: (u0, v0, u1, v1).
ATLAS = {
    "chevron": (0.0, 0.75, 1.0, 1.0),
    "windows": (0.0, 0.25, 1.0, 0.75),
    "white": (0.0, 0.0, 0.2, 0.25),
    "cold": (0.2, 0.0, 0.4, 0.25),
    "red": (0.4, 0.0, 0.6, 0.25),
    "dim": (0.6, 0.0, 0.8, 0.25),
    "amber": (0.8, 0.0, 1.0, 0.25),
}


def half(a, k=2):
    n = a.shape[0] // k
    return a.reshape(n, k, n, k, *a.shape[2:]).mean((1, 3))


def tint(value, colour):
    return (value[..., None] * np.array(colour, np.float32)).astype(np.float32)


def write(out, name, base, height, metres, rough=None, base_size=1024, normal_size=1024, strength=1.0, metal=0.0, occlusion=1.0, quality=88):
    size = height.shape[0]
    normal = normals_from(height, size / metres, strength)
    save(out / f"{name}_base.webp", half(np.ascontiguousarray(base), size // base_size), 88)
    save(out / f"{name}_normal.webp", half(normal, size // normal_size), quality)
    if rough is not None:
        orm = np.stack([np.broadcast_to(np.asarray(c, np.float32), (size, size)) for c in (occlusion, rough, metal)], 2)
        save(out / f"{name}_orm.webp", half(np.ascontiguousarray(orm), size // 1024), 86)


def steps(v, count, seed, jitter=0.6):
    """Beds of uneven thickness that tile: the bed's number for each row and the place in it."""
    rng = np.random.default_rng(seed)
    edges = (np.arange(count) + rng.uniform(-jitter, jitter, count) * 0.5) / count
    edges = np.sort(edges % 1)
    bed = np.searchsorted(edges, v % 1) % count
    lower = edges[(bed - 1) % count]
    upper = edges[bed % count]
    thick = (upper - lower) % 1
    return bed, ((v - lower) % 1) / np.maximum(thick, 1e-4), thick


def rock(out, size=2048):
    """12 m of layered sandstone: hard beds that stand proud, soft ones cut back, joints that
    break each bed at its own places, pits and grit."""
    u, v = coords(size)
    fine = fbm(size, 320, 401, 3)
    mid = fbm(size, 40, 402, 4)
    big = fbm(size, 5, 403, 4)
    wander = v + (fbm(size, 7, 404, 3) - 0.5) * 0.035 + (fbm(size, 40, 405, 2) - 0.5) * 0.006
    bed, at, thick = steps(wander, 17, 406)
    rng = np.random.default_rng(407)
    hard = rng.uniform(0, 1, 17).astype(np.float32)[bed]
    shade = rng.uniform(-1, 1, 17).astype(np.float32)[bed]
    # A bed's lower lip is undercut, its top rounded over.
    profile = (smooth(0.0, 0.16, at) * smooth(1.0, 0.82, at)).astype(np.float32)
    # Joints: near-vertical, a different set in every bed.
    lean = u + (fbm(size, 10, 408, 3) - 0.5) * 0.03
    shift = rng.uniform(0, 1, 17).astype(np.float32)[bed]
    many = rng.integers(5, 12, 17)[bed]
    cell = (lean + shift) * many
    joint = np.abs(cell - np.round(cell)) / many
    crack = smooth(0.0022, 0.0004, joint)
    block = (np.sin(np.floor(cell) * 12.9898 + bed * 78.233) * 43758.5453 % 1).astype(np.float32)
    lamina = fbm(size, 4, 409, 4, cells_y=90)
    pits = smooth(0.7, 0.82, fbm(size, 130, 410, 2))
    height = profile * (0.07 + 0.2 * hard) + block * profile * 0.09 - crack * 0.1 + (mid - 0.5) * 0.12
    height = height + (lamina - 0.5) * 0.04 + (fine - 0.5) * 0.018 - pits * 0.02
    tone = 0.46 + shade * 0.1 + (block - 0.5) * 0.05 + (mid - 0.5) * 0.14 + (big - 0.5) * 0.12 + (fine - 0.5) * 0.09
    tone = tone + (lamina - 0.5) * 0.12 - crack * 0.22 - pits * 0.08 - (1 - profile) * 0.12
    iron = smooth(0.45, 0.7, fbm(size, 4, 411, 4, cells_y=24))
    base = tint(np.clip(tone, 0, 1), (1.0, 0.73, 0.62)) - iron[..., None] * np.array((0.02, 0.05, 0.05), np.float32)
    write(out, "rock", np.clip(base, 0, 1).astype(np.float32), height, 12.0, base_size=1024, normal_size=2048, quality=72)


def sand(out, size=1024):
    """10 m of wind rippled sand and grit."""
    u, v = coords(size)
    warp = (fbm(size, 6, 421, 4) - 0.5) * 0.11
    ripple = np.sin((u * 3 + v * 17 + warp * 14) * 2 * np.pi)
    ripple = np.sign(ripple) * np.abs(ripple) ** 0.6
    calm = smooth(0.35, 0.65, fbm(size, 4, 422, 4))
    fine = fbm(size, 400, 423, 2)
    stones = smooth(0.76, 0.85, fbm(size, 90, 424, 2))
    big = fbm(size, 5, 425, 4)
    height = ripple * 0.022 * calm + (fine - 0.5) * 0.006 + stones * 0.035
    tone = 0.5 + ripple * 0.05 * calm + (fine - 0.5) * 0.1 + (big - 0.5) * 0.2 - stones * 0.17
    write(out, "sand", np.clip(tint(tone, (1.0, 0.68, 0.5)), 0, 1).astype(np.float32), height.astype(np.float32), 10.0, base_size=1024, normal_size=1024)


def deck(out, size=2048):
    """8 m of maglev deck under a skin of dust: slabs, two rail strips, scour and grit."""
    u, v = coords(size)
    px = 1 / size
    fine = fbm(size, 480, 431, 2)
    big = fbm(size, 4, 432, 5)
    groove = lambda d, w: smooth(w + px, w - px, d)
    seams = np.maximum(groove(near(v * 2, 0.0) / 2, 0.0016), groove(near(u, 0.0), 0.002))
    seams = np.maximum(seams, groove(near(u * 4, 0.0) / 4, 0.0008) * 0.6)
    rails = np.maximum(groove(np.abs(u - 0.3), 0.014), groove(np.abs(u - 0.7), 0.014))
    slot = np.maximum(groove(np.abs(u - 0.3), 0.003), groove(np.abs(u - 0.7), 0.003))
    # Dust lies in long tongues along the travel; the lanes the ships use are scoured clean.
    drift = smooth(0.46, 0.74, fbm(size, 22, 433, 5, cells_y=3))
    lanes = np.maximum(smooth(0.15, 0.05, np.abs(u - 0.3)), smooth(0.15, 0.05, np.abs(u - 0.7)))
    dust = np.clip(drift * (1 - lanes * 0.65) + smooth(0.62, 0.85, big) * 0.4, 0, 1)
    scratch = smooth(0.82, 0.93, tiling(size, 700, 434, 6))
    grit = smooth(0.78, 0.86, fbm(size, 220, 435, 2))
    tone = 0.2 + (big - 0.5) * 0.07 + (fine - 0.5) * 0.05 - seams * 0.11 + scratch * 0.02 + grit * 0.035
    tone = tone * (1 - rails) + 0.36 * rails - slot * 0.26
    base = tint(np.clip(tone, 0, 1), (1.02, 0.96, 0.94))
    sandy = tint(np.clip(0.4 + (fine - 0.5) * 0.14, 0, 1), (1.0, 0.7, 0.5))
    base = base + (sandy - base) * (dust * 0.75)[..., None]
    height = (fine - 0.5) * 0.0005 - seams * 0.008 - slot * 0.01 + dust * 0.0015
    rough = np.clip(0.42 + (big - 0.5) * 0.2 + dust * 0.45 + seams * 0.3 + scratch * 0.1, 0.25, 1)
    rough = rough * (1 - rails) + 0.33 * rails
    metal = np.clip(0.25 + rails * 0.6 - dust * 0.3, 0, 1)
    ao = 1 - np.maximum(seams, slot) * 0.6
    write(out, "deck", np.clip(base, 0, 1).astype(np.float32), height, 8.0, rough, base_size=2048, normal_size=2048, metal=metal, occlusion=ao)


def steel(out, size=1024):
    """8 m of the mine's painted plate: welded panels, rivets, chips down to rust and dust."""
    u, v = coords(size)
    rows, cols = 5, 4
    row = (v * rows).astype(int)
    across = u * cols + (row % 3) * 0.37
    col = across.astype(int) % cols
    lx, ly = across % 1, (v * rows) % 1
    rng = np.random.default_rng(441)
    who = rng.random((rows, cols)).astype(np.float32)[row % rows, col]
    ex = np.minimum(lx, 1 - lx) * 8 / cols
    ey = np.minimum(ly, 1 - ly) * 8 / rows
    edge = np.minimum(ex, ey)
    gap = smooth(0.03, 0.012, edge).astype(np.float32)
    bolt = smooth(0.045, 0.028, np.hypot(np.abs((lx * 8 / cols) % 0.4 - 0.2), ey - 0.1))
    fine = fbm(size, 256, 442, 3)
    chips = smooth(0.66, 0.78, fbm(size, 30, 443, 5))
    streak = smooth(0.54, 0.86, tiling(size, 60, 444, 2)) * smooth(0.3, 0.75, fbm(size, 7, 445, 3))
    tone = 0.42 + (who - 0.5) * 0.12 + (fine - 0.5) * 0.08 - streak * 0.14 - gap * 0.24 + bolt * 0.1
    paint = tint(np.clip(tone, 0, 1), (1.0, 0.96, 0.93))
    rust = tint(np.clip(0.3 + (fine - 0.5) * 0.2, 0, 1), (1.0, 0.55, 0.36))
    base = paint + (rust - paint) * (chips * 0.85)[..., None]
    height = -gap * 0.016 + bolt * 0.012 - chips * 0.003 + (fbm(size, 10, 446, 3) - 0.5) * 0.014 + (fine - 0.5) * 0.0012
    rough = np.clip(0.48 + chips * 0.35 + gap * 0.3 + streak * 0.1, 0.25, 1)
    write(out, "steel", np.clip(base, 0, 1).astype(np.float32), height, 8.0, rough, metal=np.clip(0.55 - chips * 0.4, 0, 1), occlusion=1 - gap * 0.5)


def glow(out, size=1024):
    u, v = coords(size)
    image = np.zeros((size, size, 3), np.float32)

    def fill(region, colour, mask=None):
        u0, v0, u1, v1 = ATLAS[region]
        inside = (u >= u0) & (u < u1) & (v >= v0) & (v < v1)
        if mask is not None:
            inside = inside & mask
        image[inside] = colour

    for name, colour in (("white", (0.93, 0.97, 1.0)), ("cold", (0.45, 0.68, 1.0)), ("red", (1.0, 0.08, 0.04)),
                         ("dim", (0.16, 0.24, 0.36)), ("amber", (1.0, 0.45, 0.06))):
        fill(name, colour)
    # Chevrons, cold white on black, pointing toward +u.
    lx = (u * 8 - np.abs((v - 0.875) * 4 * 2) * 0.55) % 1
    fill("chevron", (0.012, 0.014, 0.018))
    fill("chevron", (0.62, 0.8, 1.0), (lx > 0.12) & (lx < 0.5) & (np.abs(v - 0.875) < 0.085))
    # Windows of the machines: small panes in clusters, few of them lit.
    rng = np.random.default_rng(451)
    cx, cy = (u * 64).astype(int), ((v - 0.25) * 64).astype(int) % 64
    lit = rng.random((64, 64)) < 0.05
    for _ in range(46):
        x, y, w = rng.integers(0, 58), rng.integers(0, 32), rng.integers(2, 6)
        lit[y, x : x + w] = True
    pane = (np.abs((u * 64) % 1 - 0.5) < 0.32) & (np.abs(((v - 0.25) * 64) % 1 - 0.5) < 0.24)
    fill("windows", (0.02, 0.022, 0.028))
    fill("windows", (0.7, 0.84, 1.0), pane & lit[cy, cx])
    save(out / "glow.webp", image, 92)


def build(out):
    out.mkdir(parents=True, exist_ok=True)
    rock(out)
    sand(out)
    deck(out)
    steel(out)
    glow(out)
