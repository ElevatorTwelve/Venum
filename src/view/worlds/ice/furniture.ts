/*
 * Glass Tide's track furniture: heated rails, insulated piers standing in the ice, the gates, the
 * black-ice deck and its underside.
 */
import * as T from 'three'
import { modules } from '../../modules.ts'
import { barriers, gates, moduleSkirt, piers } from '../../skins.ts'
import { gateStations } from '../../lamps.ts'
import { banner } from '../../surfaces.ts'
import { place, plane, unlit } from '../../assets.ts'
import type { Build } from '../types.ts'
import { held } from './kit.ts'

/** Metres to a repeat of the deck's maps. */
const DECK = 12

export function deck(road: T.MeshStandardMaterial, { assets, theme, track }: Build) {
  const maps = held(assets.model('Maps'), 'deck')
  if (!maps) return
  const tiled = (source: T.Texture) => {
    const t = source.clone()
    t.userData.shared = false
    t.repeat.set((track.route.halfWidth * 2) / DECK, 24 / DECK)
    t.needsUpdate = true
    return t
  }
  road.map = tiled(maps.map!)
  road.normalMap = tiled(maps.normalMap!)
  road.roughnessMap = road.metalnessMap = tiled(maps.roughnessMap!)
  road.color.set(theme.road.color)
  road.roughness = road.metalness = 1
  road.normalScale.set(0.5, 0.5)
  // Black ice still holds a little of the sky inside it, which the low setting would lose.
  road.emissive.set(0x050c17)
  // The low setting's sheen and patchiness come with these, with no droplets on ice.
  const wet = assets.surfaces
  if (wet) return { grime: wet.grime, droplets: LEVEL }
}

/** A flat normal map. */
const LEVEL = new T.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1)
LEVEL.needsUpdate = true

export function furniture(build: Build) {
  barriers(build, { right: 'Barrier', left: 'BarrierLeft', kerb: 'Kerb', lit: 'ic_signs' })
  const shafts: T.Matrix4[] = []
  piers(build, 'PierHead', shafts, 44)
  gates(build, 'StartGate', shafts, { title: 'VENUM', accent: '#ff8a1e', legs: 15.9 })
  modules(build.scene, build.assets, 'PierShaft', shafts)
  // The gates past the start carry the course's name, so that no board hangs blank.
  const name = unlit('white', 1.2, banner(build.track.route.name.toUpperCase(), '#ff8a1e'))
  for (const { i, d } of gateStations(build.track, build.theme)) {
    if (!i) continue
    const sign = plane(13, 1.6, name)
    place(sign, build.track.at(d), 0, 9.45).translateZ(0.92)
    build.scene.add(sign)
  }
}

export const skirt = ({ assets, theme }: Build) => moduleSkirt(assets, theme, 'Barrier', 'ic_metal')

/** The deck's underside and edge caps: dark insulated panels, never a flat grey slab. */
export function cap(material: T.MeshStandardMaterial) {
  material.color.set(0x141c27)
  material.roughness = 0.75
  material.metalness = 0.35
}
