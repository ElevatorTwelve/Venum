/* Every light of Cinder Halo that reaches a surface, each with what makes it. */
import * as T from 'three'
import type { Track } from '../../../race/track.ts'
import { chevronLamps, gateStations, padLamps } from '../../lamps.ts'
import { aimed, lamp, type LightGrid } from '../../lights.ts'
import type { Theme } from '../types.ts'
import { cages, loopRibs, secretArches, slickPosts, tubeFloods, tubes } from './places.ts'

const MOLTEN = 0xff5a0a
const WORK = 0xcfe0ff

export function lamps(grid: LightGrid, track: Track, theme: Theme) {
  const at = new T.Vector3(),
    to = new T.Vector3()
  const width = track.route.halfWidth
  chevronLamps(grid, track, 0xe8621c, theme.chevrons)
  padLamps(grid, track)

  // The gates' banks of lamps, facing the approach.
  // Only where a gate itself stands.
  for (const { i, d } of gateStations(track, theme)) {
    const f = track.at(d - 2)
    f.point(-width * 0.6, 8, at)
    f.point(width * 0.6, 8, to)
    grid.add(aimed(lamp(at, i ? WORK : 0xffa060, 22, 20, to), 0, -1, 0, 0.15))
  }

  // Under each work lamp of a tube, and the seep at the foot of its wall.
  for (const { at: from, d, side } of tubeFloods(track)) {
    const f = track.at(d)
    grid.add(aimed(lamp(from.clone().addScaledVector(f.up, -0.9), WORK, 30, 18), -f.up.x - f.right.x * side * 0.3, -f.up.y, -f.up.z - f.right.z * side * 0.3, 0.3))
  }
  for (const tube of tubes(track))
    tube.forEach((d, i) => {
      if (i % 2) return
      track.at(d - 5).point(15.4, 0.9, at)
      track.at(d + 5).point(15.4, 0.9, to)
      grid.add(lamp(at, MOLTEN, 9, 11, to))
    })
  secretArches(track).forEach(({ d, branch }, i) => {
    if (i % 3) return
    track.at(d, undefined, branch).point(8.6, 0.7, at)
    grid.add(lamp(at, MOLTEN, 8, 10))
  })

  // The claws of the loop's saddles light the deck ahead of them.
  loopRibs(track).forEach((d, i) => {
    if (!(i % 2)) return
    const f = track.at(d)
    for (const side of [-1, 1]) {
      f.point(side * 13.9, 1.0, at)
      grid.add(lamp(at, WORK, 8, 12))
    }
  })
  // The high road is lit cold, the secret way by its own fissures.
  track.branches.forEach((fork, branch) => {
    if (fork.secret) {
      for (let d = fork.split + 8; d < fork.from + 118; d += 11) {
        track.at(d, undefined, branch).point(fork.side * (fork.halfWidth + 3.2), 0.9, at)
        grid.add(lamp(at, 0xff2a06, 16, 14))
      }
      return
    }
    for (let d = fork.split + 40; d < fork.merge - 30; d += 34) {
      const f = track.at(d, undefined, branch)
      f.point(fork.side * (fork.halfWidth + 0.3), 7, at)
      grid.add(aimed(lamp(at, WORK, 40, 20), -fork.side * f.right.x * 0.6, -0.8, -fork.side * f.right.z * 0.6, 0.35))
    }
    // The prow's two faces.
    for (const y of [8, 22]) {
      const d = fork.split + 7 + y
      track.at(d).point(fork.side * (track.route.halfWidth + 1.2), 2.4, at)
      grid.add(lamp(at, 0xff6a14, 16, 11))
      track.at(d).point(fork.side * (track.route.halfWidth + 3 + y * 0.29), 2.4, at)
      grid.add(lamp(at, WORK, 16, 11))
    }
  })
  // Rocks just down light the deck round them.
  for (const o of track.obstacles) {
    if (o.kind !== 'rock') continue
    track.at(o.at - 2.6, undefined, o.branch).point(o.lane, 0.9, at)
    grid.add(lamp(at, MOLTEN, 22, 10))
  }
  for (const d of cages(track)) {
    const f = track.at(d)
    const right = new T.Vector3(f.forward.x, 0, f.forward.z).normalize()
    right.set(-right.z, 0, right.x)
    for (const side of [-1, 1]) {
      at.copy(f.pos).addScaledVector(right, side * 17)
      at.y += side * 8
      grid.add(lamp(at, WORK, 16, 20))
    }
  }

  // The break in the road: the pylons' heads on the approach, the channel in the broken faces,
  // and the river's own light on the undersides.
  for (const gap of track.gaps) {
    for (const [d, dir] of [
      [gap.from, -1],
      [gap.to, 1],
    ]) {
      track.at(d - dir * 0.3, undefined, gap.branch).point(-10, -4.2, at)
      track.at(d - dir * 0.3, undefined, gap.branch).point(10, -4.2, to)
      grid.add(lamp(at, MOLTEN, 18, 14, to))
      if (!gap.need) continue
      const f = track.at(d + dir * 3, undefined, gap.branch)
      for (const side of [-1, 1]) {
        f.point(side * 18.5, 19, at)
        grid.add(aimed(lamp(at, 0xff8a30, 70, 32), -side * f.right.x * 0.7, -0.75, -side * f.right.z * 0.7, 0.4))
      }
      // The river's light on the broken faces from below.
      f.point(-11, -11, at)
      f.point(11, -11, to)
      grid.add({ ...lamp(at, MOLTEN, 150, 22, to), dry: true })
    }
  }

  // And on the belly of whatever flies the gap.
  for (const gap of track.gaps) {
    if (!gap.need) continue
    for (const share of [0.25, 0.7]) {
      track.at(gap.from + (gap.to - gap.from) * share).point(0, -3, at)
      grid.add({ ...lamp(at, MOLTEN, 55, 18), dry: true })
    }
  }

  for (const { at: from } of slickPosts(track)) {
    at.copy(from).y += 3.6
    grid.add(lamp(at, 0xffa012, 5, 8))
  }
}
