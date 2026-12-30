"""Halo Station: assets/worlds/ring.glb and tex/ring/. `npm run models -- ring`."""

from . import kit, textures


def build(assets, tex):
    textures.build(tex)
    kit.build(assets / "worlds" / "ring.glb")
