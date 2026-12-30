/* Polar Crown's track furniture: which modules of its kit stand where. */
import type * as T from 'three'
import { modules } from '../../modules.ts'
import { barriers, gates, moduleSkirt, piers } from '../../skins.ts'
import type { Build } from '../types.ts'
import { gaps } from './crevasse.ts'

export function furniture(build: Build) {
  // The rails are open where a crevasse passes under, so that the eye falls into it.
  barriers(build, { right: 'Barrier', left: 'BarrierLeft', kerb: 'Kerb', lit: 'po_lights', skip: gaps(build.track) })
  const shafts: T.Matrix4[] = []
  piers(build, 'PierHead', shafts)
  gates(build, 'StartGate', shafts, { title: 'VENUM', accent: '#bfe0ff' })
  modules(build.scene, build.assets, 'PierShaft', shafts)
}

export const skirt = ({ assets, theme }: Build) => moduleSkirt(assets, theme, 'Barrier', 'po_steel')
