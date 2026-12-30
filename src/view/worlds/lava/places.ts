/* Where the things that both the furniture and the lamps care about stand on the course. */
import * as T from 'three'
import type { Track } from '../../../race/track.ts'
import { sane } from '../../layout.ts'
import { theme } from './theme.ts'

/** Metres between the saddles of the loop. */
const RIB = 13
/** Metres of one segment of tube. */
export const SEGMENT = 12

export function loopRibs(track: Track) {
  return (track.route.loops ?? []).flatMap(({ from, to }) => {
    const count = Math.floor((to - from) / RIB)
    return Array.from({ length: count }, (_, i) => from + (i + 0.5) * ((to - from) / count))
  })
}

/** The centres of the cage sections round the corkscrew, 29 m each. */
export function cages(track: Track) {
  return (track.route.rolls ?? []).flatMap(({ from, to }) => {
    const count = Math.floor((to - from - 10) / 29)
    const start = (from + to - (count - 1) * 29) / 2
    return Array.from({ length: count }, (_, i) => start + i * 29)
  })
}

/** Each tube as the centres of its segments. */
export function tubes(track: Track) {
  return theme.galleries.map(([from, to]) => {
    const count = Math.floor(((to - from) * track.length) / SEGMENT)
    return Array.from({ length: count }, (_, i) => from * track.length + (i + 0.5) * SEGMENT).filter(d =>
      sane(track, d, 6),
    )
  })
}

/** The arches the secret way dives under, as distances along its branch. */
export function secretArches(track: Track) {
  const list: { d: number; branch: number }[] = []
  track.branches.forEach((fork, branch) => {
    if (!fork.secret) return
    for (let d = fork.from + 115; d < fork.to - 165; d += 6.6) list.push({ d, branch })
  })
  return list
}

/** Work lamps under the tubes' roofs: where each hangs and which side it is on. */
export function tubeFloods(track: Track) {
  return tubes(track).flatMap(tube =>
    tube
      .filter((_, i) => i % 2 === 0)
      .map((d, i) => {
        const side = i % 2 ? 1 : -1
        return { at: track.at(d).point(side * 12.4, 11.5, new T.Vector3()), d, side }
      }),
  )
}

/** Posts either side of where the glass begins and ends. */
/** Which segment each place of each tube takes: one idea a tube. */
export const TUBE_KINDS = [
  // Shored by the works.
  ['TubeA', 'TubeE', 'TubeE', 'TubeC', 'TubeE', 'TubeA'],
  // A fall of rock that opens the wall on to the lava.
  ['TubeA', 'TubeC', 'TubeA', 'TubeB', 'TubeB', 'TubeB', 'TubeC', 'TubeA'],
  // Skylights.
  ['TubeC', 'TubeA', 'TubeD', 'TubeC', 'TubeA', 'TubeD', 'TubeA'],
]

export function slickPosts(track: Track) {
  const w = track.route.halfWidth + 1.3
  return track.zones
    .filter(z => z.kind === 'slick')
    .flatMap(z =>
      [z.from - 2, (z.from + z.to) / 2, z.to + 2].flatMap(d =>
        [-1, 1].map(side => ({ d, at: track.at(d, undefined, z.branch).point(side * w, 0, new T.Vector3()) })),
      ),
    )
}
