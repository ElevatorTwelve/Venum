"""Neon Harbor: assets/worlds/harbor.glb, harbor.json and tex/harbor/. `npm run models -- harbor`."""

from . import kit, textures


def build(assets, tex):
    textures.facades(tex, assets / "worlds" / "harbor.json")
    textures.signs(tex)
    kit.build(assets / "worlds" / "harbor.glb")
