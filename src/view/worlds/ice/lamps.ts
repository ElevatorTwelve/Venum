/* Every fixed lamp of Glass Tide stands at its fixture: rails, masts, ribs, lips and posts. */
import * as T from 'three'
import type { Track } from '../../../race/track.ts'
import { chevronLamps, gateLamps, padLamps } from '../../lamps.ts'
import { aimed, lamp, type LightGrid } from '../../lights.ts'
import type { Theme } from '../types.ts'
import { basinHalf, basins, channelRibs, crossings, POOL, PYLONS, slickPosts, workLights } from './places.ts'

const CHEVRON = 0xff2c08,
  SODIUM = 0xff9a2a,
  OCEAN_LIGHT = 0x2fd4ff

export function lamps(grid: LightGrid, track: Track, theme: Theme) {
  const at = new T.Vector3(),
    to = new T.Vector3()
  const width = track.route.halfWidth
  chevronLamps(grid, track, CHEVRON, theme.chevrons)
  padLamps(grid, track)
  gateLamps(grid, track, theme)
  // Work lights: hooded heads over the deck's edge, throwing down and in.
  for (const { d, side, lane } of workLights(track)) {
    const f = track.at(d)
    f.point(side * (lane - 1.65), 8.3, at)
    const flood = aimed(lamp(at, SODIUM, 80, 18), -side * f.right.x * 0.55, -1, -side * f.right.z * 0.55, 0.62)
    // The haze of its cone fades for an eye inside it, so that no orange fills the frame unsourced.
    flood.soft = true
    grid.add(flood)
  }
  for (const { d, branch } of channelRibs(track)) {
    const f = track.at(d, undefined, branch)
    for (const side of [-1, 1]) {
      f.point(side * 5, 1.2, at)
      f.point(side * 5, 4.2, to)
      grid.add(aimed(lamp(at, OCEAN_LIGHT, 7, 9, to), -side * f.right.x, -0.3, -side * f.right.z, 0, true))
    }
    // Each cone hangs from one of the rib's two hoods.
    for (const side of [-1, 1]) {
      f.point(side * 2.6, 6.8, at)
      grid.add(aimed(lamp(at, SODIUM, 13, 11), 0, -1, 0, 0.55))
    }
  }
  for (const d of crossings(track)) {
    const f = track.at(d)
    f.point(-4.2, -2.4, at)
    f.point(4.2, -2.4, to)
    grid.add(aimed(lamp(at, OCEAN_LIGHT, 55, 19, to), 0, -1, 0, 0.05, true))
  }
  // The broken ends: cold floods under each lip, and the water's glow up the crevasse walls.
  for (const gap of track.gaps) {
    for (const [d, dir] of [
      [gap.from, 1],
      [gap.to, -1],
    ]) {
      const f = track.at(d, undefined, gap.branch)
      for (const lane of [-10, 10]) {
        f.point(lane, -2.9, at).addScaledVector(f.forward, dir * 0.8)
        grid.add(aimed(lamp(at, OCEAN_LIGHT, 40, 22), dir * f.forward.x * 0.5, -1, dir * f.forward.z * 0.5, 0.35))
      }
    }
  }
  // The water's own light, on the walls and on what hangs over it, and never in the air.
  for (const b of basins(track)) {
    for (const c of [-48, -16, 16, 48]) {
      for (const side of [-1, 1]) {
        const along = side * (basinHalf(b, c) - 6)
        at.set(b.x + b.ax * along - b.az * c, b.water + 3, b.z + b.az * along + b.ax * c)
        const glow = lamp(at, OCEAN_LIGHT, 80, 30)
        glow.dry = true
        grid.add(glow)
      }
    }
  }
  // The service sign's own light.
  for (const fork of track.branches) {
    if (!fork.secret) continue
    track.at(fork.from - 24).point(fork.side * (width + 0.2), 2.6, at)
    grid.add(lamp(at, SODIUM, 14, 9))
  }
  // Amber at two levels of each relay pylon.
  for (const [x, z] of PYLONS) {
    for (const y of [-10, 45]) {
      at.set(x, y, z)
      grid.add(lamp(at, SODIUM, 120, 30))
    }
  }
  for (const { d, side, branch } of slickPosts(track)) {
    const f = track.at(d, undefined, branch)
    f.point(side * (width + 1.15), 3.3, at)
    grid.add(lamp(at, SODIUM, 7, 8))
  }
  // Sodium on the harvester's deck and at its feet.
  for (const [x, y, z, power, reach] of [
    [0, 72, -16, 1600, 90],
    [0, 141, -14, 1000, 75],
    [0, 220, -12, 700, 60],
    [66, 4, 66, 220, 45],
    [-66, 4, 66, 220, 45],
  ]) {
    at.set(POOL.x + x, POOL.level + y, POOL.z + z)
    grid.add(lamp(at, SODIUM, power, reach))
  }
}
