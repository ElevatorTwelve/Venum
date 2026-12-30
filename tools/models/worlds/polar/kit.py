"""Polar Crown's kit. Four shared materials for every module, so that they batch: glacier ice,
wind-packed snow, frosted steel and one atlas of lights. See src/view/worlds/polar/kit.ts."""

from common import clear_scene, export

from . import formations, structures


def build(glb):
    clear_scene()
    for name, make, far in [*structures.MODULES, *formations.MODULES]:
        for lod in (0, 2) if far else (0,):
            obj = make(lod)
            size = obj.dimensions
            print("size", obj.name, f"{size.x:.1f} x {size.z:.1f} x {size.y:.1f}")
    export(glb, export_vertex_color="ACTIVE")
    clear_scene()
