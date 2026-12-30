"""Vitriol Mire: assets/worlds/toxic.glb, toxic.json and tex/toxic/. `npm run models -- toxic`."""

from . import kit, textures


def build(assets, tex):
    textures.build(tex, assets / "worlds" / "toxic.json")
    kit.build(assets / "worlds" / "toxic.glb")
