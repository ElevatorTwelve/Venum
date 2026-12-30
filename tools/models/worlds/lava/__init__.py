"""Cinder Halo: assets/worlds/lava.glb, lava.json and tex/lava/. `npm run models -- lava`."""

from . import kit, textures


def build(assets, tex):
    textures.build(tex, assets / "worlds" / "lava.json")
    kit.build(assets / "worlds" / "lava.glb")
