import { lap, player, roll, sky, view } from '../shots.ts'
import type { Shot } from '../shots.ts'

export const shots: Shot[] = [
  // Rising off the southern straight to the broken reactor, the moon beside it.
  {
    secs: 3.4,
    ease: 'out',
    from: view(lap({ u: 0.733, lane: -9, up: 4 }), sky(-0.5, 0.2, 0.84), 62),
    to: view(lap({ u: 0.746, lane: 2, up: 15 }), sky(-0.54, 0.27, 0.8), 56, -2),
  },
  // From outside the cage on a long lens: the corkscrew's rings, the south tower behind them.
  {
    secs: 3.2,
    ease: 'linear',
    from: view(roll({ u: 0.25, lane: 56, up: 14 }), roll({ u: 0.45, up: 17 }), 36),
    to: view(roll({ u: 0.5, lane: 58, up: 22 }), roll({ u: 0.62, up: 15 }), 34),
  },
  // The field rolling up to the grid, the north tower standing behind the gate.
  {
    secs: 3,
    ease: 'out',
    from: view(player({ ahead: -13, lane: -6, up: 2.2 }), player({ ahead: 30, lane: 7, up: 8 }), 56),
    to: view(player({ ahead: -8, lane: -2.5, up: 2.8 }), player({ ahead: 40, lane: 14, up: 13 }), 56),
  },
  // Low off the nose, the horizon tipped, held, then round the flank into the seat.
  {
    secs: 4.6,
    hold: 1.5,
    from: view(player({ ahead: 5.5, lane: 3.6, up: 1.7 }), player({ up: 1.3, ahead: 0.9 }), 41, -9),
    via: player({ ahead: -1.2, lane: 9.2, up: 3.3 }),
    to: 'race',
  },
]
