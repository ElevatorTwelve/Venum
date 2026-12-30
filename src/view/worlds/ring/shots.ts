import { lap, pack, player, sky, start, view } from '../shots.ts'
import type { Shot } from '../shots.ts'

export const shots: Shot[] = [
  // Up from behind the dark of a station mass onto the ring climbing away to its hub.
  {
    secs: 3.5,
    ease: 'out',
    from: view(start({ d: -46, lane: 40, up: 24 }), sky(0.52, 0.24, -0.82), 60),
    to: view(start({ d: -10, lane: 30, up: 60 }), sky(0.72, 0.31, -0.62), 62),
  },
  // Out along the glazed gallery, the night side of the planet beyond its frames.
  {
    secs: 3.4,
    ride: true,
    ease: 'linear',
    from: view(lap({ d: 3752, lane: -7, up: 3.2 }), lap({ d: 3800, lane: 10, up: 5 }), 62, -5),
    to: view(lap({ d: 3850, lane: 5, up: 5 }), lap({ d: 3905, lane: 12, up: 6 }), 62),
  },
  // Down in front of the field as it rolls up, the others falling away past the lens until the
  // leader fills it.
  {
    secs: 3,
    ease: 'linear',
    from: view(pack({ d: 34, lane: -8, up: 7.5 }), pack({ up: 1.2 }), 54),
    to: view(player({ ahead: 8.4, lane: 5, up: 2.8 }), player({ up: 1.1 }), 39),
  },
  // Low off the nose, the horizon tipped, held, then round the flank into the seat.
  {
    secs: 4.3,
    hold: 1.5,
    from: view(player({ ahead: 5.8, lane: -3.9, up: 1.5 }), player({ up: 1.3, ahead: 0.8 }), 40, 9),
    via: player({ ahead: -1.8, lane: -8.4, up: 3.6 }),
    to: 'race',
  },
]
