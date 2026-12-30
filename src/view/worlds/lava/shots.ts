import { gap, player, start, view } from '../shots.ts'
import type { Shot } from '../shots.ts'

export const shots: Shot[] = [
  // Out of the black of the last lava tube on to the flows, the Halo dead ahead and the
  // mountain burning behind it.
  {
    secs: 3.4,
    ease: 'out',
    from: view(start({ d: -126, lane: 6, up: 2.6 }), start({ d: 250, lane: 2, up: 30 }), 58),
    to: view(start({ d: -62, lane: 9, up: 7 }), start({ d: 300, lane: 12, up: 36 }), 58, -3),
  },
  // The course's signature: from low in the gorge, looking up at the road broken over the
  // river of fire, and rising to see the far side.
  {
    secs: 3.2,
    ease: 'linear',
    from: view(gap({ n: 1, u: 0.12, lane: -17, up: -10 }), gap({ n: 1, u: 1, lane: 3, up: -3 }), 64),
    to: view(gap({ n: 1, u: 0.05, lane: -8, up: 9.5 }), gap({ n: 1, u: 1.5, up: -1 }), 60),
  },
  // The field rolling up to the grid under the Halo.
  {
    secs: 3,
    ease: 'out',
    from: view(player({ ahead: -11, lane: 5.5, up: 1.9 }), player({ ahead: 14, up: 3 }), 50),
    to: view(player({ ahead: -7.5, lane: 1.6, up: 2.5 }), player({ ahead: 30, up: 6 }), 50),
  },
  // This world's cousin of the box: low off the nose, the horizon tipped, the flows lighting
  // the hull from behind, held, then round the flank into the seat.
  {
    secs: 4.8,
    hold: 1.5,
    from: view(player({ ahead: 5.4, lane: 3.7, up: 1.85 }), player({ up: 1.35, ahead: 0.9 }), 41, -9),
    via: player({ ahead: -1.6, lane: 9, up: 3 }),
    to: 'race',
  },
]
