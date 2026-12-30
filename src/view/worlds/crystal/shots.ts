import { lap, player, start, view } from '../shots.ts'
import type { Shot } from '../shots.ts'

/** Metres of lap at the foot of the loop. */
const LOOP = 1300

export const shots: Shot[] = [
  // Out from behind the black shoulder of the canyon: the shaft first, then the spire whole,
  // the road below it for its size.
  {
    secs: 3.8,
    ease: 'out',
    from: view(start({ d: 130, lane: -6, up: 9 }), start({ ahead: 440, lane: 120, up: 80 }), 68),
    to: view(start({ d: 215, lane: 30, up: 46 }), start({ ahead: 440, lane: 172, up: 78 }), 68),
  },
  // The course's signature, the loop, standing in the dark with the great shaft beyond it.
  {
    secs: 3.2,
    ease: 'linear',
    from: view(lap({ d: LOOP, ahead: 190, lane: 150, up: 14 }), lap({ d: LOOP, ahead: -70, lane: 62, up: 52 }), 60),
    to: view(lap({ d: LOOP, ahead: 118, lane: 112, up: 24 }), lap({ d: LOOP, ahead: -70, lane: 58, up: 56 }), 60),
  },
  // The field rolling up to the grid.
  {
    secs: 3,
    ease: 'out',
    from: view(player({ ahead: -11, lane: 5.5, up: 1.9 }), player({ ahead: 14, up: 3 }), 50),
    to: view(player({ ahead: -7.5, lane: 1.6, up: 2.5 }), player({ ahead: 30, up: 6 }), 50),
  },
  // Low off the nose, the horizon tipped, held, then round the flank into the seat.
  {
    secs: 4.4,
    hold: 1.5,
    from: view(player({ ahead: 5.7, lane: 4.8, up: 1.35 }), player({ up: 1.3, ahead: 0.8 }), 42, -9),
    via: player({ ahead: -2.4, lane: 8, up: 4 }),
    to: 'race',
  },
]
