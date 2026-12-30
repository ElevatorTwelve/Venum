/* Neon Harbor's track furniture: which modules of its kit stand where. */
import type * as T from 'three'
import { modules } from '../../modules.ts'
import { barriers, galleries, gates, moduleSkirt, piers } from '../../skins.ts'
import { CORAL } from '../../surfaces.ts'
import type { Build } from '../types.ts'

export function furniture(build: Build) {
  barriers(build, { right: 'Barrier', left: 'BarrierLeft', kerb: 'Kerb', lit: 'hb_signs' })
  /** Shafts of the deck's piers and of the gates' legs, drawn as one batch. */
  const shafts: T.Matrix4[] = []
  piers(build, 'PierHead', shafts)
  gates(build, 'StartGate', shafts, { title: 'VENUM', accent: CORAL })
  galleries(build, 'GalleryBay', 'GalleryEnd')
  modules(build.scene, build.assets, 'PierShaft', shafts)
}

export const skirt = ({ assets, theme }: Build) => moduleSkirt(assets, theme, 'Barrier', 'hb_concrete')
