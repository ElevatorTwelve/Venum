"""Ember Rift: assets/worlds/rift.glb and tex/rift/. `npm run models -- rift`."""

from . import kit, textures


def build(assets, tex):
    textures.build(tex)
    kit.build(assets / "worlds" / "rift.glb")
