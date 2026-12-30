import { player, ride, start, view } from '../shots.ts'
import type { Shot } from '../shots.ts'

export const shots: Shot[] = [
  // In the dark beside the grid: the collector spire a black shape until the storm's heart goes
  // off behind it, and then the strike comes down on its ring (clock.ts).
  {
    secs: 4.2,
    ease: 'out',
    from: view(start({ d: 4, lane: -19, up: 13 }), start({ d: 820, lane: -175, up: 105 }), 60),
    to: view(start({ d: 70, lane: -30, up: 17 }), start({ d: 820, lane: -175, up: 150 }), 60),
  },
  // Down the corkscrew through its charge coils.
  ride(3, { of: 'roll' }, 20, 90, { up: 5, fov: 76, u: [0.05, 0.5] }),
  // The field rolling up to the grid, the gate lit over it and the spire beyond.
  {
    secs: 3,
    ease: 'out',
    from: view(player({ ahead: -15, lane: 6.5, up: 2.2 }), player({ ahead: 16, lane: -2, up: 5 }), 58),
    to: view(player({ ahead: -10, lane: 3, up: 3 }), player({ ahead: 30, lane: -5, up: 9 }), 58),
  },
  {
    secs: 3.9,
    hold: 1.5,
    from: view(player({ ahead: 5.4, lane: 3.7, up: 1.7 }), player({ up: 1.3, ahead: 0.9 }), 41, -9),
    via: player({ ahead: -2.4, lane: 12, up: 3.4 }),
    to: 'race',
  },
]
