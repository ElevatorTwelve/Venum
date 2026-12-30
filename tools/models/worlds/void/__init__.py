"""Event Horizon: assets/worlds/void.glb and tex/void/. `npm run models -- void`."""

from . import kit, textures


def build(assets, tex):
    textures.build(tex)
    kit.build(assets / "worlds" / "void.glb")
