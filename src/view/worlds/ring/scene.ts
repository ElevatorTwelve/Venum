/* Halo Station: the ring in the sky and the station the course is built on. */
import * as T from 'three'
import { modules } from '../../modules.ts'
import type { SceneContext } from '../types.ts'
import { layout, sky } from './layout.ts'

/** Modules with a light form, and the metres at which it takes over. */
const FAR: Record<string, number> = {
  Keel: 130,
  Trunk: 220,
  Mast: 120,
  Gantry: 260,
  Crane: 320,
  Tower: 320,
  BlockA: 340,
  BlockB: 340,
  BlockC: 300,
  BlockD: 340,
  BlockF: 340,
  BlockG: 300,
  BlockH: 320,
  BlockI: 300,
  Spine: 260,
  HangarBay: 220,
  HangarWindow: 220,
  HydroBay: 200,
  GlazeBay: 200,
}

export function scene({ scene, track, assets }: SceneContext) {
  const place = (list: { name: string; at: T.Matrix4 }[], distant: boolean) => {
    const lists = new Map<string, T.Matrix4[]>()
    for (const { name, at } of list) lists.set(name, [...(lists.get(name) ?? []), at])
    for (const [name, at] of lists) {
      const made = modules(scene, assets, name, at, { far: FAR[name] })
      // The cascades end long before these: they are left to the cached atlas.
      if (distant) for (const mesh of made) mesh.userData.atlasOnly = true
    }
  }
  place(sky(), true)
  place(layout(track).placed, false)
}
