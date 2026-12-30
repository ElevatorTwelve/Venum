/* Every light of Vitriol Mire that reaches a surface, each with what makes it. */
import * as T from 'three'
import type { Track } from '../../../race/track.ts'
import { chevronLamps, gateLamps, gateStations, padLamps } from '../../lamps.ts'
import { aimed, lamp, type LightGrid } from '../../lights.ts'
import type { Theme } from '../types.ts'
import { bridges, masts, opened, rings, washes, works } from './places.ts'

const LIQUOR = 0x62e014
const AMBER = 0xffa132
const WORK = 0xcfe0ff

export function lamps(grid: LightGrid, track: Track, theme: Theme) {
  const at = new T.Vector3(),
    to = new T.Vector3()
  const half = track.route.halfWidth
  chevronLamps(grid, track, 0xe8621c, theme.chevrons, opened)
  padLamps(grid, track)
  gateLamps(grid, track, theme)

  // The work lamps of the gates' masts.
  for (const { d } of gateStations(track, theme)) {
    const f = track.at(d - 1)
    for (const side of [-1, 1]) {
      f.point(side * 13.6, 6.2, at)
      grid.add({ ...aimed(lamp(at, WORK, 24, 17), -side * f.right.x * 0.7, -0.7, -side * f.right.z * 0.7, 0.3), glow: 0.3 })
    }
  }
  // The two hooded lamps under each rack of mains.
  for (const d of bridges(track)) {
    const f = track.at(d - 1)
    for (const side of [-1, 1]) {
      f.point(side * 7.5, 9.7, at)
      grid.add({ ...aimed(lamp(at, WORK, 34, 17), -f.up.x, -f.up.y, -f.up.z, 0.45), glow: 0.15 })
    }
  }
  for (const { d, side } of masts(track)) {
    const f = track.at(d)
    f.point(side * (half + 1.25), 8.6, at)
    grid.add({ ...aimed(lamp(at, WORK, 30, 19), -side * f.right.x * 0.45, -0.9, -side * f.right.z * 0.45, 0.35), glow: 0.3 })
  }

  // The washes: from the mast's head out on to the wall behind the rail.
  for (const { d, side } of washes(track)) {
    const f = track.at(d)
    f.point(side * (half + 5.9), 8.6, at)
    grid.add({ ...aimed(lamp(at, WORK, 110, 34), side * f.right.x * 0.9, -0.42, side * f.right.z * 0.9, 0.45), glow: 0.1 })
  }

  // Green on the deck only where the liquor stands beside it.
  const { vats, pours } = works(track)
  for (const vat of vats) {
    at.copy(vat.at).y += 15.6 * vat.scale
    grid.add({ ...lamp(at, LIQUOR, 26, 17 * vat.scale), dry: true })
    if (!vat.near) continue
    // A narrow streak on the wet deck from the lit brim beside it.
    track.at(vat.d - 3).point(vat.side * (half + 1.6), 1.1, at)
    track.at(vat.d + 3).point(vat.side * (half + 1.6), 1.1, to)
    grid.add(lamp(at, LIQUOR, 2, 9, to))
  }
  for (const pour of pours) {
    at.copy(pour.mouth).lerp(pour.foot, 0.45)
    grid.add({ ...lamp(at, LIQUOR, 30, 20), dry: true })
  }

  for (const d of rings(track)) {
    const f = track.at(d)
    const right = new T.Vector3(f.forward.x, 0, f.forward.z).normalize()
    right.set(-right.z, 0, right.x)
    for (const side of [-1, 1]) {
      at.copy(f.pos).addScaledVector(right, side * 16.5)
      at.y += side * 8
      grid.add({ ...lamp(at, WORK, 24, 24), glow: 0.2 })
    }
  }

  // The ways that leave: a mast's lamp over each.
  track.branches.forEach((fork, branch) => {
    for (let d = fork.split + 60; d < fork.merge - 40; d += 58) {
      if (track.inGap(d, branch)) continue
      const f = track.at(d, undefined, branch)
      f.point(fork.side * (fork.halfWidth + 0.7), 8.6, at)
      grid.add({ ...aimed(lamp(at, WORK, 30, 18), -fork.side * f.right.x * 0.4, -0.9, -fork.side * f.right.z * 0.4, 0.35), glow: 0.3 })
    }
  })

  // And the two lamps of each far face, under its edge.
  for (const gap of track.gaps) {
    const f = track.at(gap.to + 0.1, undefined, gap.branch)
    for (const x of [-9, 9]) {
      f.point(x, -2.6, at).addScaledVector(f.forward, -0.8)
      grid.add({ ...aimed(lamp(at, WORK, 70, 16), f.forward.x, 0.35, f.forward.z, 0.2), glow: 0.1 })
    }
  }

  // The broken road: lamps on the pylons turned in on the faces.
  for (const gap of track.gaps) {
    if (!gap.need) continue
    for (const [d, dir] of [
      [gap.from, -1],
      [gap.to, 1],
    ]) {
      const f = track.at(d + dir * 3.5, undefined, gap.branch)
      for (const side of [-1, 1]) {
        f.point(side * 17, 8, at)
        grid.add({ ...aimed(lamp(at, AMBER, 55, 26), -side * f.right.x * 0.9, -0.35, -side * f.right.z * 0.9, 0.3), glow: 0.08 })
      }
    }
  }
}
