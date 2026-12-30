/* Every lamp of the course has a fixture: the strips of the rails, rings, gates and masts, the tubes in the ice. */
import * as T from 'three'
import type { Track } from '../../../race/track.ts'
import { chevronLamps, gateStations, padLamps } from '../../lamps.ts'
import { aimed, lamp, type Lamp, type LightGrid } from '../../lights.ts'
import type { Theme } from '../types.ts'
import { gaps } from './crevasse.ts'
import { CROSSINGS, crownAt, floodLane, floods, outposts, PYLONS } from './places.ts'
import { tubes } from './walls.ts'

/** The station's LED white and the glacier blue it takes on in the ice, as sRGB. */
export const LED = 0xc4dcff
export const GLACIER = 0x6a9ce0

/** A lamp with a hood: soft, so that its cone never fills the lens with haze, and eased. */
const hooded = (l: Lamp) => Object.assign(l, { soft: true, eased: true })
/** A length of strip: it lights what is near it and barely shows in the air. */
const length = (l: Lamp, glow = 0.25) => Object.assign(l, { glow })

export function lamps(grid: LightGrid, track: Track, theme: Theme) {
  const width = track.route.halfWidth
  const at = new T.Vector3(),
    to_ = new T.Vector3()
  const open = gaps(track)
  chevronLamps(grid, track, LED, theme.chevrons, open)
  // The strip along each rail top, in lengths, on the main line and every fork.
  for (let d = 0; d < track.length; d += 20)
    for (const side of [-1, 1]) {
      if (track.inGap(d + 7) || open({ d, step: 14, side, branch: -1 })) continue
      track.at(d).point(side * (width - 0.3), 1.15, at)
      track.at(d + 14).point(side * (width - 0.3), 1.15, to_)
      grid.add(length(lamp(at, LED, 1.7, 7.5, to_), 0.05))
    }
  for (const [branch, fork] of track.branches.entries())
    for (let d = fork.from + 10; d < fork.to - 24; d += 24)
      for (const side of [-1, 1]) {
        track.at(d, undefined, branch).point(side * (fork.halfWidth - 0.3), 1.15, at)
        track.at(d + 14, undefined, branch).point(side * (fork.halfWidth - 0.3), 1.15, to_)
        grid.add(length(lamp(at, LED, 1.7, 7.5, to_), 0.05))
      }
  // The tubes in the canyon walls, carrying their blue out on to the road.
  for (const { from, to, sides, gap, tubes: [low, high] } of tubes())
    for (const side of sides)
      for (let d = from * track.length + 16, i = 0; d < to * track.length - 24; d += 16, i++) {
        const lane = side * (width + gap - 3.5)
        track.at(d).point(lane, low, at)
        track.at(d + 10).point(lane, low, to_)
        grid.add(length(lamp(at, GLACIER, 11, 15, to_), 0.12))
        if (!high || i % 2) continue
        track.at(d).point(lane, high, at)
        track.at(d + 10).point(lane, high, to_)
        grid.add(length(lamp(at, GLACIER, 16, 17, to_), 0.3))
      }
  for (const { d, side } of floods(track, theme.galleries)) {
    const f = track.at(d)
    f.point(side * (floodLane(track) - 2.3), 9, at)
    const grid_ = d > track.length - 90
    grid.add(hooded(aimed(lamp(at, LED, grid_ ? 50 : 34, grid_ ? 26 : 20), -side * f.right.x * 0.45, -1, -side * f.right.z * 0.45, grid_ ? 0.45 : 0.66)))
  }
  // The strip up each bridge mast and the flood on it.
  for (const share of CROSSINGS)
    for (const end of [-PYLONS, PYLONS]) {
      const f = track.at(share * track.length + end)
      for (const side of [-1, 1]) {
        f.point(side * (width + 0.8), 12.1, at)
        grid.add(hooded(aimed(lamp(at, LED, 26, 19), -side * f.right.x * 0.35, -1, -side * f.right.z * 0.35, 0.68)))
        f.point(side * (width + 2.6), 1.5, at)
        f.point(side * (width + 2.6), 16, to_)
        grid.add(length(lamp(at, LED, 3, 9, to_)))
      }
    }
  // The blue that comes up through the clear spans, on to the rails and whatever crosses them.
  for (const share of CROSSINGS)
    for (const along of [-6, 6]) {
      const f = track.at(share * track.length + along)
      for (const side of [-1, 1]) {
        f.point(side * (width - 1.5), 0.5, at)
        grid.add(lamp(at, GLACIER, 7, 10))
      }
    }
  // The ice tunnels: the ring of each rib, as two walls of light and one overhead.
  for (const [from, to] of theme.galleries)
    for (let d = from * track.length + 6; d < to * track.length; d += 12) {
      const f = track.at(d)
      for (const side of [-1, 1]) {
        f.point(side * 14.4, 1, at)
        f.point(side * 11.6, 10.5, to_)
        grid.add(length(lamp(at, LED, 3.4, 12, to_), 0.1))
      }
      f.point(-6, 14.6, at)
      f.point(6, 14.6, to_)
      grid.add(length(lamp(at, GLACIER, 9, 15, to_), 0.2))
    }
  for (const { d } of gateStations(track, theme)) {
    const f = track.at(d)
    for (const side of [-1, 1]) {
      f.point(side * 13.4, 6.7, at).addScaledVector(f.forward, 0.8)
      grid.add(hooded(aimed(lamp(at, LED, 14, 20), -side * f.right.x, -0.8, -side * f.right.z, 0.3)))
      f.point(side * 9.4, 9.7, at)
      grid.add(hooded(aimed(lamp(at, LED, 9, 16), 0, -1, 0, 0.45, true)))
      f.point(side * 14, 1, at)
      f.point(side * 14, 11, to_)
      grid.add(length(lamp(at, LED, 4, 9, to_)))
    }
    f.point(-13, 10.4, at)
    f.point(13, 10.4, to_)
    grid.add(length(lamp(at, LED, 4, 12, to_)))
  }
  // Each outpost's two wall floods and the light from its door.
  for (const { at: foot, yaw } of outposts.get(track) ?? []) {
    const out = new T.Vector3(Math.sin(yaw), 0, Math.cos(yaw)),
      along = new T.Vector3(out.z, 0, -out.x)
    const wall = (x: number, up: number, proud: number) => at.copy(foot).addScaledVector(along, x * 1.4).addScaledVector(out, proud * 1.4).setY(foot.y + up * 1.4)
    for (const x of [7, -9]) {
      wall(x, 14.8, 9.2)
      grid.add(hooded(aimed(lamp(at, LED, 70, 24), -out.x * 0.55, -1, -out.z * 0.55, 0.45)))
    }
    wall(4.4, 8.6, 9.6)
    grid.add(lamp(at, LED, 14, 12))
  }
  // The crown's own strips on its cladding and the ice about its piles.
  const crown = crownAt(track).at
  for (const [x, z] of [[-60, -60], [60, -60], [-60, 60], [60, 60]]) {
    at.set(crown.x + x * 2, crown.y + 185, crown.z + z * 2)
    grid.add(hooded(aimed(lamp(at, LED, 1100, 150), -x, 60, -z, 0.3, true)))
    at.set(crown.x + x * 2.4, crown.y + 30, crown.z + z * 1.4)
    grid.add({ ...lamp(at, GLACIER, 500, 120), dry: true })
  }
  padLamps(grid, track, { boost: 0x58a0ff, nova: 0xf2f6ff })
}
