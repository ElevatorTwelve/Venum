"""Build Venum's original model kit in Blender. +Y is forward, +Z is up.

Everything under assets/ that is a model or a texture is made here from code, with fixed seeds:
kit.glb and surface.png (track furniture), ships/<hull>.glb, the shared surface sets in tex/, and
for each world with models of its own worlds/<key>.glb and tex/<key>/ (models/worlds/<key>).
Run with `npm run models`, or pass `-- furniture`, `ships`, `surfaces` or a world's key.
"""

import importlib
import math
import sys
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils.bvhtree import BVHTree

sys.path.insert(0, str(Path(__file__).resolve().parent / "models"))  # noqa: E402
import common  # noqa: E402

OUT = Path(__file__).resolve().parent.parent / "assets"
TEX = OUT / "tex"
TEX.mkdir(parents=True, exist_ok=True)
HERE = Path(__file__).resolve().parent / "models"
# A world is a module or a package in models/worlds with build(assets, tex).
WORLDS = sorted(p.stem for p in (HERE / "worlds").iterdir() if not p.name.startswith("_") and (p.is_dir() or p.suffix == ".py"))
GROUPS = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else ["furniture", "ships", *WORLDS, "surfaces"]
common.clear_scene()


def furniture_materials():
    global carbon, metal, ice, hot, steel, light, orange
    carbon = common.material("Carbon", "161d28", 0.52, 0.4)
    metal = common.material("Alloy", "86939d", 0.87, 0.31)
    ice = common.material("Ion", "62faff", 0.15, 0.2)
    hot = common.material("Hot", "ff3210", 0.18, 0.25)
    steel = common.material("Steel", "343e50", 0.68, 0.48)
    light = common.material("Light", "ccf4ff", 0.0, 0.18)
    orange = common.material("Marker", "ff6414", 0.38, 0.38)


class Model:
    def __init__(self, name):
        self.name = name
        self.vertices = []
        self.faces = []
        self.materials = []
        self.indices = []

    def part(self, points, faces, mat):
        if mat not in self.materials:
            self.materials.append(mat)
        offset = len(self.vertices)
        self.vertices.extend(points)
        self.faces.extend([tuple(offset + v for v in face) for face in faces])
        self.indices.extend([self.materials.index(mat)] * len(faces))

    def rings(self, mat, sections):
        n = len(sections[0])
        verts = [v for ring in sections for v in ring]
        faces = [tuple(range(n)), tuple(reversed(range(len(verts) - n, len(verts))))]
        for row in range(0, len(verts) - n, n):
            for i in range(n):
                a, b = row + i, row + (i + 1) % n
                faces.append((a, a + n, b + n, b))
        self.part(verts, faces, mat)

    def loft(self, mat, stations, mirror=1, cut=0.25):
        # Each station describes distance along the hull, centre, half-width and vertical limits.
        sections = []
        for y, x, w, bottom, top in stations:
            k = 1 - cut
            cross = [(-k, 1), (k, 1), (1, 0.60), (1, -0.52), (k, -1), (-k, -1), (-1, -0.52), (-1, 0.60)]
            sections.append(
                [((x + dx * w) * mirror, y, (top + bottom + dz * (top - bottom)) / 2) for dx, dz in cross]
            )
        self.rings(mat, sections)

    def box(self, mat, center, size, angle=0):
        x, y, z = center
        a, b, h = (v / 2 for v in size)
        c, s = math.cos(angle), math.sin(angle)
        self.rings(
            mat,
            [
                [
                    (x + u * c - v * s, y + u * s + v * c, z + t)
                    for u, v in [(-a, -b), (a, -b), (a, b), (-a, b)]
                ]
                for t in [-h, h]
            ],
        )

    def export(self, bevel=0, occlusion=False):
        mesh = bpy.data.meshes.new(self.name)
        mesh.from_pydata(self.vertices, [], self.faces)
        for mat in self.materials:
            mesh.materials.append(mat)
        for face, index in zip(mesh.polygons, self.indices):
            face.material_index = index
        obj = bpy.data.objects.new(self.name, mesh)
        bpy.context.collection.objects.link(obj)
        bm = bmesh.new()
        bm.from_mesh(mesh)
        bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
        if bevel:
            edges = [
                e
                for e in bm.edges
                if e.calc_face_angle(0) > 0.45
                and e.calc_length() > 0.06
                and self.materials[e.link_faces[0].material_index] in (steel, carbon)
            ]
            bmesh.ops.bevel(bm, geom=edges, offset=bevel, segments=1, affect="EDGES", clamp_overlap=True)
        bmesh.ops.triangulate(bm, faces=list(bm.faces))
        # Triangulation can return equal meshes in a different face order. Keep
        # the glTF index buffers stable without changing the winding of a face.
        bm.verts.index_update()
        ordered = sorted(bm.faces, key=lambda f: (f.material_index, tuple(sorted(v.index for v in f.verts))))
        for index, face in enumerate(ordered):
            face.index = index
        bm.faces.sort()
        bm.faces.index_update()
        bm.normal_update()
        bm.to_mesh(mesh)
        bm.free()
        mesh.update()
        if occlusion:
            bake_shading(mesh)
        print(self.name, len(mesh.polygons), "triangles")


def bake_shading(mesh):
    """Bake ambient occlusion in linear space to a glTF vertex color channel."""
    tree = BVHTree.FromPolygons([v.co for v in mesh.vertices], [f.vertices[:] for f in mesh.polygons])
    colors = mesh.color_attributes.new(name="AO", type="BYTE_COLOR", domain="CORNER")
    for face in mesh.polygons:
        n = face.normal
        u = n.orthogonal().normalized()
        v = n.cross(u)
        rays = [
            (n + (u * math.cos(a) + v * math.sin(a)) * s).normalized()
            for s in (0.57, 1.82)
            for a in (i * math.pi / 3 for i in range(6))
        ]
        for li in face.loop_indices:
            origin = mesh.vertices[mesh.loops[li].vertex_index].co.lerp(face.center, 0.16) + n * 0.006
            hits = [tree.ray_cast(origin, ray, 0.58)[3] for ray in rays]
            ao = 1 - 0.76 * sum(1 - d / 0.58 for d in hits if d is not None) / len(hits)
            if mesh.materials[face.material_index] in (ice, hot):
                ao = 1
            colors.data[li].color = (ao, ao, ao, 1)


def circuit_kit():
    # All overhead structures have a 26 m clear span and an 8 m vertical clearance.
    m = Model("Gantry")
    for s in (-1, 1):
        m.box(steel, (s * 14.68, 0, 1.32), (3.01, 3.14, 6.3))
        m.box(metal, (s * 14.45, 0, 6.97), (1.67, 1.89, 7.34))
        m.box(steel, (s * 13.70, 0, 8.92), (2.31, 1.86, 4.23))
        m.box(orange, (s * 14.1, -1.58, 1.65), (1.67, 0.061, 4.81))
        m.box(light, (s * 13.6, -1.64, 1.54), (0.142, 0.071, 4.41))
        m.box(steel, (s * 11, 0, 9.37), (5.7, 1.8, 1.76))
        m.box(orange, (s * 10.5, -1.02, 9.43), (4.65, 0.58, 1.28))
        m.box(light, (s * 10.5, -1.32, 9.43), (4.59, 0.038, 0.26))
        m.box(steel, (s * 13.91, -0.41, 11.11), (0.17, 0.17, 3.53))
        m.box(hot, (s * 13.91, -0.41, 12.92), (0.21, 0.21, 0.22))
        for i in range(5):
            m.box(steel, (s * (8.55 + i * 0.95), -0.55, 10.37), (0.284, 1.274, 0.56))
    m.box(steel, (0, 0, 10.09), (25.1, 1.58, 1.66))
    m.box(carbon, (0, -0.53, 9.42), (16.1, 1.674, 2.844))
    m.box(light, (0, -0.745, 8.03), (18.4, 0.831, 0.129))
    m.box(metal, (0, 0, 11.06), (25.98, 1.23, 0.237))
    m.export(0.052)

    m = Model("Spine")
    m.box(steel, (0, 0, -1.21), (4.35, 6.65, 2.17))
    m.box(metal, (0, 0, -3), (3.31, 3.29, 4.13))
    # The vertical pier below this joint is sized to the elevation in the game.
    m.box(steel, (0, 0, -4.5), (2.91, 2.91, 5))
    m.box(metal, (0, 0, -6.25), (3.48, 3.48, 1.25))
    m.box(steel, (0, 0, 1.13), (2.02, 1.01, 4.15))
    m.box(orange, (0, 0, 3.43), (2.27, 1.22, 0.63))
    m.box(light, (0, 0, 3.81), (2.29, 1.27, 0.103))
    m.export(0.06)

    m = Model("Beacon")
    m.box(steel, (0, 0, 5.2), (2.08, 2, 10.6))
    m.box(metal, (0, 0, 10.36), (2.61, 2.57, 1.062))
    m.box(steel, (0, 0, 13.71), (0.81, 0.75, 6.38))
    m.box(orange, (0, 0, 17.39), (2.32, 2.1, 4.7))
    m.box(light, (0, 0, 18.87), (2.46, 2.26, 0.32))
    m.box(carbon, (0, 0, 20.31), (2.91, 2.37, 1.1))
    m.box(metal, (0, 0, 23.36), (0.21, 0.21, 6.53))
    m.box(hot, (0, 0, 26.73), (0.43, 0.43, 0.39))
    for i in [-1, 1]:
        m.box(carbon, (1.44 * i, 0, 7.53), (0.75, 1.38, 3.83))
        m.box(light, (1.82 * i, 0, 7.53), (0.076, 1.01, 3.47))
        m.box(steel, (2.16 * i, 0, 10.46), (2.16, 1.58, 0.64))
        m.box(metal, (2.86 * i, 0, 11.87), (0.15, 0.38, 3.92))
    m.export(0.087)

    m = Model("Stack")
    m.box(steel, (0, 0, 17), (14, 14, 34))
    for z in (6, 12, 18, 24, 30, 33):
        m.box(metal, (0, 0, z), (15.27, 15.25, 1.38))
        m.box(orange, (0, 0, z + 0.24), (15.31, 15.32, 0.373))
    for x in [-3.66, 3.66]:
        for y in [-3.66, 3.66]:
            m.box(carbon, (x, y, 41.41), (5.6, 5.6, 17.4))
            m.box(metal, (x, y, 49.71), (6.09, 6.09, 2.03))
            m.box(hot, (x, y, 48.4), (5.92, 5.92, 0.713))
    m.export(0.126)


def surface():
    """Bake a tiling tangent-space surface. Red/green store normal XY, blue roughness."""
    n = 512
    rng = np.random.default_rng(2459)
    y, x = np.mgrid[0:n, 0:n]

    def field(sx, sy):
        v = rng.normal(size=(sy, sx))
        fx, fy = x * sx / n, y * sy / n
        ix, iy = fx.astype(int), fy.astype(int)
        jx, jy = (ix + 1) % sx, (iy + 1) % sy
        tx, ty = fx - ix, fy - iy
        tx = tx * tx * (3 - 2 * tx)
        ty = ty * ty * (3 - 2 * ty)
        return (v[iy, ix] * (1 - tx) + v[iy, jx] * tx) * (1 - ty) + (
            v[jy, ix] * (1 - tx) + v[jy, jx] * tx
        ) * ty

    grain = field(n, n)
    grooves = field(181, 7) * 0.38 + field(401, 29) * 0.21
    patches = field(8, 6) * 0.46 + field(21, 17) * 0.18 + field(54, 35) * 0.14
    height = grain * 0.046 + grooves * 0.15 + patches * 0.18
    for row in (0, 256):
        height[(y == row) | (x == row)] -= 0.45
    for i in range(320):
        px, py = rng.integers(0, n, size=2)
        length = rng.integers(3, 43)
        t = np.arange(length)
        height[(py + t) % n, (px + (t * rng.normal() * 0.15).astype(int)) % n] -= rng.uniform(0.04, 0.24)
    dx = (np.roll(height, 1, axis=1) - np.roll(height, -1, axis=1)) * 0.67
    dy = (np.roll(height, 1, axis=0) - np.roll(height, -1, axis=0)) * 0.67
    roughness = 0.56 + patches * 0.19 + grooves * 0.14 + grain * 0.032
    packed = np.clip(np.stack((0.5 + dx, 0.5 + dy, roughness, np.ones_like(dx)), axis=2), 0, 1)
    image = bpy.data.images.new("Surface", width=n, height=n, alpha=False)
    image.colorspace_settings.name = "Non-Color"
    image.pixels.foreach_set(packed.astype("f").ravel())
    image.update()
    image.file_format = "PNG"
    image.filepath_raw = str(OUT / "surface.png")
    image.save()


def furniture():
    furniture_materials()
    circuit_kit()
    surface()
    bpy.ops.export_scene.gltf(
        filepath=str(OUT / "kit.glb"),
        export_format="GLB",
        export_vertex_color="ACTIVE",
        export_normals=True,
        export_texcoords=False,
        export_animations=False,
        export_yup=True,
    )
    common.clear_scene()
    for mat in tuple(bpy.data.materials):
        bpy.data.materials.remove(mat)


def racers():
    """ships/<hull>.glb: each hull as a group of three levels of detail, with one texture set."""
    import bake
    import ships

    built = {}
    for name, build in ships.SHIPS.items():
        size = 4096 if name in ("Kestrel", "Mantis", "Stratos") else 2048
        full = build(0)
        full.name = name
        atlas = common.Atlas(full, size)
        design = bake.DESIGNS[name]()
        bake.compose(full, atlas, design, 100 + len(built), TEX, size // 2)
        built[name] = (full, atlas, design)
    (OUT / "ships").mkdir(exist_ok=True)
    for name, (full, atlas, design) in built.items():
        common.clear_scene()
        root = bpy.data.objects.new(name, None)
        bpy.context.collection.objects.link(root)
        for lod in range(3):
            model = full if lod == 0 else ships.SHIPS[name](lod)
            shade = common.vertex_occlusion(model, skip=ships.LAMPS)
            occlusion = lambda part: np.ones((len(part.t), 3)) if part.chart else shade(part)
            zone = lambda part: bake.zone_of(design, part.name)
            obj = common.join(model, f"{name}_L{lod}", atlas, occlusion=occlusion, zone=zone)
            obj.parent = root
            print(name, "level", lod, len(obj.data.polygons), "triangles")
        common.export(OUT / "ships" / f"{name.lower()}.glb", export_vertex_color="ACTIVE", export_attributes=True)
    common.clear_scene()


if "furniture" in GROUPS:
    furniture()
if "ships" in GROUPS:
    racers()
for key in WORLDS:
    if key in GROUPS:
        folder = TEX / key
        folder.mkdir(exist_ok=True)
        importlib.import_module(f"worlds.{key}").build(OUT, folder)
if "surfaces" in GROUPS:
    import surfaces

    surfaces.build(TEX)
