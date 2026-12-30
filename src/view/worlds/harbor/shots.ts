import { start, player, pack, view } from '../shots.ts'
import type { Shot } from '../shots.ts'

export const shots: Shot[] = [
  // Out of the black of the canyon wall, past its wet edge, to the monument and the lit break
  // behind it while the pack's lights cut the mist below.
  {
    secs: 3.3,
    ease: 'out',
    from: view(start({ d: -204, lane: -19, up: 8 }), start({ d: -20, lane: -44, up: 12 }), 50),
    to: view(start({ d: -158, lane: -3, up: 11 }), start({ d: 110, lane: 8, up: 24 }), 52, -2),
  },
  // A long lens at rail height on the leader of the story, chevrons streaking behind.
  {
    secs: 3,
    ease: 'linear',
    from: view(player({ ahead: 21, lane: 5.5, up: 1.9 }), player({ up: 1.2, ahead: 0.5 }), 19),
    to: view(player({ ahead: 15, lane: 6.5, up: 1.7 }), player({ up: 1.2, ahead: 0.5 }), 19),
  },
  // A crane coming down in front, settling on the leader of the story.
  {
    secs: 3.1,
    ease: 'out',
    from: view(pack({ d: 38, lane: 7, up: 9 }), pack({ up: 1.2 }), 50),
    to: view(player({ ahead: 11, lane: -7.5, up: 5.2 }), player({ up: 1.1 }), 36),
  },
  // The cover of the box: low off the nose, the horizon tipped, held, then round the flank
  // into the seat.
  {
    secs: 4.8,
    hold: 1.5,
    from: view(player({ ahead: 5.6, lane: 3.5, up: 2.15 }), player({ up: 1.3, ahead: 0.9 }), 41, -9),
    via: player({ ahead: -1, lane: 9.5, up: 3.6 }),
    to: 'race',
  },
]
