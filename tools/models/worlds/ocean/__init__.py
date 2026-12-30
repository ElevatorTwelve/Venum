"""Leviathan Causeway: assets/worlds/ocean.glb and tex/ocean/. `npm run models -- ocean`."""

from . import kit, textures


def build(assets, tex):
    textures.build(tex)
    kit.build(assets / "worlds" / "ocean.glb")
