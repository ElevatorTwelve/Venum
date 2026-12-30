/* Where things stand along the road, for the scenery, the furniture and its lamps alike. */
import type { Track } from '../../../race/track.ts'
import { sane } from '../../layout.ts'

/** Stretches of the lap, as shares of it, where pipe racks close in on the causeway. */
export const CANYONS = [
  [0.072, 0.125],
  [0.358, 0.405],
  [0.462, 0.49],
  [0.694, 0.744],
  [0.868, 0.892],
]

/** The hoops of the corkscrew. */
export function coils(track: Track) {
  return (track.route.rolls ?? []).flatMap(({ from, to }) => {
    const count = Math.floor((to - from) / 46)
    return Array.from({ length: count + 1 }, (_, i) => from + (i * (to - from)) / count)
  })
}

/** Lamp masts, by turns on either side, where the causeway is level and open. */
export function masts(track: Track) {
  const list: { d: number; side: -1 | 1 }[] = []
  let side: -1 | 1 = 1
  for (let d = 52; d < track.length - 30; d += 68) {
    const share = d / track.length
    const walled = CANYONS.some(([a, b]) => share > a - 0.005 && share < b + 0.005)
    const fork = track.branches.some(b => d > b.split - 20 && d < b.merge + 20)
    if (walled || fork || !sane(track, d, 10) || track.at(d).up.y < 0.9) continue
    list.push({ d, side })
    side = side > 0 ? -1 : 1
  }
  return list
}
