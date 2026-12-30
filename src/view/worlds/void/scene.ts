/* The megastructure in orbit: what carries the road, what stands round it and what falls away. */
import * as T from 'three'
import { modules } from '../../modules.ts'
import type { SceneContext } from '../types.ts'
import { collars, keels, pylons, stubs, wreckage } from './layout.ts'
import { mirrors, mirrorSites } from './mirrors.ts'
import { streams } from './stream.ts'

/** Modules with a light form, and the metres at which it takes over. */
const FAR: Record<string, number> = {
  Keel: 130, Pylon: 160, CollarA: 320, CollarB: 320,
  ArcA: 1000, ArcB: 750, HullA: 520, HullB: 380, HullC: 300, GirderA: 340, GirderB: 300, Spire: 460,
}

export function scene({ scene, track, assets, random, center }: SceneContext) {
  const boxes = new Map<string, T.Box3>()
  const bounds = (name: string) => {
    let box = boxes.get(name)
    if (!box) boxes.set(name, (box = new T.Box3().setFromObject(assets.model(name))))
    return box
  }
  const lists = new Map<string, T.Matrix4[]>()
  const put = (name: string, at: T.Matrix4) => {
    const list = lists.get(name)
    if (list) list.push(at)
    else lists.set(name, [at])
  }
  for (const { name, at } of wreckage(track, random, bounds, center)) put(name, at)
  for (const { name, at } of collars(track)) put(name, at)
  for (const { at } of pylons(track)) put('Pylon', at)
  for (const at of keels(track)) put('Keel', at)
  for (const { at } of stubs(track)) put('TornStub', at)
  for (const at of mirrorSites(track)) put('MirrorFrame', at)
  mirrors(scene, track)
  for (const [name, list] of lists) modules(scene, assets, name, list, { far: FAR[name] })

  streams(scene, assets, track, random)
}
