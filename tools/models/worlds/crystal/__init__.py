"""Prism Hollow: assets/worlds/crystal.glb and tex/crystal/. `npm run models -- crystal`."""

from . import kit, textures


def build(assets, tex):
    textures.build(tex)
    kit.build(assets / "worlds" / "crystal.glb")
