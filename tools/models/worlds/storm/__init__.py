"""Thunderhead Run: assets/worlds/storm.glb, storm.json and tex/storm/. `npm run models -- storm`."""

from . import kit, textures


def build(assets, tex):
    textures.build(tex, assets / "worlds" / "storm.json")
    kit.build(assets / "worlds" / "storm.glb")
