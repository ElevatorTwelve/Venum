"""Glass Tide: assets/worlds/ice.glb and tex/ice/. `npm run models -- ice`."""

from . import kit, textures


def build(assets, tex):
    textures.build(tex)
    kit.build(assets / "worlds" / "ice.glb")
