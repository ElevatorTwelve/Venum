/*
 * Night on an ocean world: the causeway over the swell, the bones of the leviathan round and
 * over it, the lighthouse, and the sea itself.
 */
import * as T from 'three'
import { basis } from '../../assets.ts'
import { forkModules, railModules } from '../../lamps.ts'
import { modules } from '../../modules.ts'
import type { SceneContext } from '../types.ts'
import { beams, spray } from './air.ts'
import { BEACON, layout, LIGHTHOUSE, stand } from './layout.ts'
import { lampPosts } from './lamps.ts'
import { SEA } from './moon.ts'
import { sea } from './sea.ts'
import { openRail } from './windows.ts'

/** Metres of the lap where great waves burst. */
const BREAKS = [120, 640, 1465, 3300]

/** Modules with a light form, and the metres at which it takes over. */
const FAR: Record<string, number> = {
  GapTower: 260,
  Fluke: 600, Pelvis: 600,
  Ruin: 420,
  DeckRib: 130,
  PierA: 260, PierB: 260, PierC: 260, SpanA: 300, SpanB: 300, SpanC: 300, BreakerA: 160, BreakerB: 160,
  RockA: 420, RockB: 420, RockC: 420, Vertebra: 700, VertebraFin: 700, VertebraLow: 700,
  RibA: 420, RibB: 420, RibC: 420, RibStray: 600, Skull: 1500, Lighthouse: 700,
}

export function scene({ scene, track, assets }: SceneContext) {
  const { placed, feet, lit } = layout(track)
  const lists = new Map<string, T.Matrix4[]>()
  for (const { name, at } of placed) lists.set(name, [...(lists.get(name) ?? []), at])
  const posts = lampPosts(track)
  lists.set('LampPost', posts.map(p => p.at))
  for (const [name, list] of lists) {
    const made = modules(scene, assets, name, list, { far: FAR[name] ?? (name === 'LampPost' ? 110 : undefined) })
    // Small things cast no shadow that anyone sees.
    if (name.startsWith('Breaker') || name === 'LampPost') for (const mesh of made) mesh.userData.atlasOnly = true
  }

  // Iron posts and a chain stand where the parapet is left out.
  const open = openRail(track)
  const width = track.route.halfWidth
  const posts4: T.Matrix4[] = []
  const rails = [...railModules(track).map(m => ({ ...m, branch: -1 })), ...forkModules(track)]
  for (const m of rails) {
    if (!open(m)) continue
    const half = m.branch < 0 ? width : track.branches[m.branch].halfWidth
    const f = track.at(m.d + m.step / 2, undefined, m.branch)
    const at = basis(f).setPosition(f.point(m.side * (half + 0.24), 0))
    // The module is made for the right side: turned about for the left.
    if (m.side < 0) at.multiply(new T.Matrix4().makeRotationY(Math.PI))
    posts4.push(at)
  }
  modules(scene, assets, 'RailLow', posts4, { far: 90 })

  scene.add(sea(feet, posts.map(p => p.head)))

  const bursts: Parameters<typeof spray>[0] = []
  for (let d = 70, i = 0; d < track.length; d += 34, i++) {
    const f = track.at(d)
    const high = f.pos.y - SEA
    if (high > 30 || f.up.y < 0.9 || track.inGap(d)) continue
    const side = i % 3 === 0 ? -1 : 1
    const out = f.right.clone().setY(0).normalize().multiplyScalar(side)
    const at = new T.Vector3(f.pos.x, SEA, f.pos.z).addScaledVector(out, width + 4.5)
    // Highest where the wall is lowest and the swell meets it squarely.
    bursts.push({ at, out, high: Math.max(5, 19 - high * 0.35) })
  }
  // Four places on the low road where the swell breaks clean over the edge.
  for (const [i, d] of BREAKS.entries()) {
    const f = track.at(d)
    const side = i % 2 ? -1 : 1
    const out = f.right.clone().setY(0).normalize().multiplyScalar(side)
    const at = new T.Vector3(f.pos.x, SEA, f.pos.z).addScaledVector(out, width + 3)
    bursts.push({ at, out, high: f.pos.y - SEA + 14, great: true })
  }
  scene.add(spray(bursts))

  const lantern = new T.Vector3(0, 136 * LIGHTHOUSE.scale, 0).applyMatrix4(stand(LIGHTHOUSE.x, SEA, LIGHTHOUSE.z, 0))
  scene.add(beams(lantern))
  const halo = assets.flare(0xff9a34, 62, 40, 0.5)
  halo.position.copy(lantern)
  scene.add(halo)
  for (const at of lit) {
    const glow = assets.flare(0xff9a34, 9, 7, 0.5)
    glow.position.copy(at)
    scene.add(glow)
  }
  const wedge = assets.flare(0xff9a34, 16, 11, 0.55)
  wedge.position.set(BEACON.x, SEA + 136 * BEACON.scale, BEACON.z)
  scene.add(wedge)
}
