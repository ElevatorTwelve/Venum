"""Polar Crown: assets/worlds/polar.glb and tex/polar/. `npm run models -- polar`."""

from . import kit, textures


def build(assets, tex):
    textures.build(tex)
    kit.build(assets / "worlds" / "polar.glb")
