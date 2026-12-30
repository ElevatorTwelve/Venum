/* Every light of Prism Hollow that reaches a surface, each with what makes it. */
import * as T from 'three'
import type { Track } from '../../../race/track.ts'
import { chevronLamps, gateStations, padLamps } from '../../lamps.ts'
import { aimed, lamp, type LightGrid } from '../../lights.ts'
import { Clearance } from '../../layout.ts'
import type { Theme } from '../types.ts'
import { BREACHES, clusters, FLOOR, floods, loopRibs, masts, SPIRE } from './places.ts'

const CRYSTAL = 0x8a2cff
const WORK = 0xcfe0ff

export function lamps(grid: LightGrid, track: Track, theme: Theme) {
  const at = new T.Vector3(),
    to = new T.Vector3()
  const width = track.route.halfWidth
  const clear = new Clearance(track)
  chevronLamps(grid, track, 0x9a48ff, theme.chevrons)
  // The pads in this world's violet, not the engine's cyan.
  padLamps(grid, track, { boost: CRYSTAL })

  // Where a breach lets the day on to the road: its pool, hung at the height the shaft falls from.
  for (const b of BREACHES) {
    if (!b.road) continue
    const [x, y, z] = b.road
    at.set(x + 9, y + 30, z - 11)
    const day = aimed(lamp(at, 0xb4ccff, 5000, 62), -9, -30, 11, 0.84)
    grid.add({ ...day, dry: true })
  }

  // Work lamps off the deck's edge, thrown up the rock: what models the canyons.
  for (const { d, side, at: foot } of floods(track)) {
    const f = track.at(d)
    at.copy(foot).addScaledVector(f.up, 0.5)
    const lit = aimed(lamp(at, WORK, 130, 34), side * f.right.x * 0.8, 0.6, side * f.right.z * 0.8, 0.15)
    grid.add({ ...lit, soft: true, glow: 0.04 })
  }

  for (const { d } of gateStations(track, theme)) {
    const f = track.at(d - 2)
    f.point(-width * 0.6, 8, at)
    f.point(width * 0.6, 8, to)
    grid.add(aimed(lamp(at, WORK, 16, 20, to), 0, -1, 0, 0.3))
  }

  // Under the head of each mine lamp.
  for (const { d, side, at: foot } of masts(track, clear)) {
    const f = track.at(d)
    at.copy(foot).addScaledVector(f.right, -side * 2.75).addScaledVector(f.up, 8.4)
    const lit = aimed(lamp(at, WORK, 80, 24), -side * f.right.x * 0.35, -1, -side * f.right.z * 0.35, 0.45)
    grid.add({ ...lit, soft: true, glow: 0.06 })
  }

  // The clusters wash the rock and the road about them with their own light.
  for (const c of clusters(track, clear)) {
    at.copy(c.at).y += 12 * c.scale
    grid.add({ ...lamp(at, CRYSTAL, 300 * c.scale, 55 * c.scale), glow: 0.04 })
  }
  for (const side of [-1, 1]) {
    at.set(SPIRE.x + side * 45, FLOOR + 40, SPIRE.z + 55)
    grid.add({ ...lamp(at, CRYSTAL, 2600, 110), glow: 0.02 })
  }

  loopRibs(track).forEach((d, i) => {
    if (i % 2) return
    const f = track.at(d)
    for (const side of [-1, 1]) {
      f.point(side * 13.2, 1.9, at)
      grid.add({ ...lamp(at, WORK, 9, 13), glow: 0.3 })
    }
  })

  // The geode gallery glows from its ribs; the fissure from its one crystal.
  track.branches.forEach((fork, branch) => {
    if (fork.secret) {
      const d = (fork.from + fork.to) / 2
      track.at(d, undefined, branch).point(fork.side * (fork.halfWidth + 16), 2, at)
      grid.add({ ...lamp(at, CRYSTAL, 500, 44), glow: 0.08 })
      return
    }
    for (let d = fork.from + 40; d < fork.to - 30; d += 34) {
      track.at(d, undefined, branch).point(0, 14, at)
      grid.add({ ...lamp(at, CRYSTAL, 70, 30), glow: 0.08 })
    }
  })

  // The crystal under the jump's ends.
  for (const gap of track.gaps)
    for (const [d, side] of [
      [gap.from - 4, -1],
      [gap.to + 4, 1],
    ]) {
      track.at(d).point(side * 17, -12, at)
      grid.add({ ...lamp(at, CRYSTAL, 220, 34), glow: 0.04 })
    }

  for (const o of track.obstacles) {
    if (o.kind !== 'rock') continue
    track.at(o.at - 1.5, undefined, o.branch).point(o.lane, 2.4, at)
    grid.add({ ...lamp(at, CRYSTAL, 34, 12), glow: 0.06 })
  }
}
