"""Texture helpers: deterministic noise, image saving, dilation and height-to-normal."""

import bpy
import numpy as np

_PRIMES = (np.uint32(374761393), np.uint32(668265263), np.uint32(2246822519))


def hashed(ix, iy, iz, seed):
    """A value in [0, 1) for each integer lattice point."""
    h = (
        ix.astype(np.uint32) * _PRIMES[0]
        + iy.astype(np.uint32) * _PRIMES[1]
        + iz.astype(np.uint32) * _PRIMES[2]
        + np.uint32(seed * 1274126177 % 4294967296)
    )
    h = (h ^ (h >> np.uint32(13))) * np.uint32(1274126177)
    h = h ^ (h >> np.uint32(16))
    return (h >> np.uint32(8)).astype(np.float32) / np.float32(1 << 24)


def noise3(x, y, z, seed):
    """Smooth value noise of float32 coordinate arrays."""
    fx, fy, fz = np.floor(x), np.floor(y), np.floor(z)
    ix, iy, iz = fx.astype(np.int32), fy.astype(np.int32), fz.astype(np.int32)
    tx, ty, tz = x - fx, y - fy, z - fz
    tx, ty, tz = (t * t * (3 - 2 * t) for t in (tx, ty, tz))
    out = 0
    for dz, wz in ((0, 1 - tz), (1, tz)):
        for dy, wy in ((0, 1 - ty), (1, ty)):
            a = hashed(ix, iy + dy, iz + dz, seed)
            b = hashed(ix + 1, iy + dy, iz + dz, seed)
            out = out + (a + (b - a) * tx) * wy * wz
    return out


def tiling(size, cells, seed, cells_y=None):
    """Value noise over a size x size image that repeats at its edges."""
    cx, cy = cells, cells_y or cells
    grid = np.random.default_rng(seed).random((cy, cx), dtype=np.float32)

    def axis(c):
        t = np.arange(size, dtype=np.float32) * c / size
        i = t.astype(np.int64)
        f = t - i
        return i % c, (i + 1) % c, (f * f * (3 - 2 * f)).astype(np.float32)

    x0, x1, fx = axis(cx)
    y0, y1, fy = axis(cy)
    top = grid[y0][:, x0] * (1 - fx) + grid[y0][:, x1] * fx
    low = grid[y1][:, x0] * (1 - fx) + grid[y1][:, x1] * fx
    return top * (1 - fy[:, None]) + low * fy[:, None]


def fbm(size, cells, seed, octaves=4, cells_y=None):
    total, weight = 0, 0
    for i in range(octaves):
        w = 0.5**i
        total = total + tiling(size, cells * 2**i, seed + i, (cells_y or cells) * 2**i) * w
        weight += w
    return total / weight


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def dilate(image, covered, steps=10):
    """Grow covered texels outward so that mipmaps do not pull in the background."""
    image, covered = image.copy(), covered.copy()
    wide = image.ndim == 3
    for _ in range(steps):
        total = np.zeros_like(image)
        count = np.zeros(covered.shape, dtype=np.float32)
        for axis, shift in ((0, 1), (0, -1), (1, 1), (1, -1)):
            near = np.roll(covered, shift, axis)
            total += np.roll(image, shift, axis) * (near[..., None] if wide else near)
            count += near
        grow = ~covered & (count > 0)
        image[grow] = total[grow] / (count[grow][:, None] if wide else count[grow])
        covered |= grow
    return image, covered


def normals_from(height, per_metre, strength=1.0):
    """Tangent-space normals (+Y up, rows bottom to top) from a height field in metres."""
    dx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) * 0.5 * per_metre * strength
    dy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) * 0.5 * per_metre * strength
    inv = 1 / np.sqrt(dx * dx + dy * dy + 1)
    out = np.stack((-dx * inv, -dy * inv, inv), axis=2)
    return (out * 0.5 + 0.5).astype(np.float32)


def save(path, image, quality=90):
    """Write an array of rows bottom to top, with values as stored, to a WebP or PNG file."""
    h, w = image.shape[:2]
    rgba = np.ones((h, w, 4), dtype=np.float32)
    rgba[..., :3] = np.clip(image if image.ndim == 3 else image[..., None], 0, 1)
    picture = bpy.data.images.new("save", width=w, height=h, alpha=False)
    picture.colorspace_settings.name = "Non-Color"
    picture.pixels.foreach_set(rgba.ravel())
    picture.file_format = "WEBP" if str(path).endswith(".webp") else "PNG"
    picture.filepath_raw = str(path)
    picture.save(quality=quality)
    bpy.data.images.remove(picture)
    print("texture", path.name, w, "x", h)
