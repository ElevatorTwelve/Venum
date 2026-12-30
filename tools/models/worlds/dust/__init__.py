"""Redwall Switchbacks: assets/worlds/dust.glb and tex/dust/. `npm run models -- dust`."""

from . import kit, textures


def build(assets, tex):
    textures.build(tex)
    kit.build(assets / "worlds" / "dust.glb")
