// Compare reproducible driving strategies with identical starting grids and AI.
import { Race } from '../src/race/race.ts'
import { idle, drift, slideCap } from '../src/race/pilot.ts'
import { HULLS } from '../src/race/catalog.ts'
import { ROUTES } from '../src/race/track.ts'
import { clamp } from '../src/util.ts'

export function drive(r, skill) {
  const p = r.player,
    input = idle()
  input.throttle = 1
  if (!skill) return input
  const corner = r.track.turn(p.distance + 35, p.branch)
  let goal = clamp(corner * 500, -5, 5)
  if (skill >= 2) {
    for (const pad of r.track.pads) {
      const gap = r.track.gap(p.distance, pad.at)
      if (pad.branch === p.branch && gap > 0 && gap < 95) goal = pad.lane
    }
  }
  for (const o of r.track.obstacles) {
    const gap = r.track.gap(p.distance, o.at)
    if (o.branch !== p.branch || gap < 0 || gap > 90) continue
    const at = r.track.obstacleLane(o, r.time + gap / Math.max(30, p.speed))
    const room = o.radius + HULLS[p.hull].span * 0.5 + 1.2
    if (Math.abs(goal - at) < room) goal = at + (at > 0 ? -room : room)
  }
  // Every driver knows to thrust for a required gap.
  const jump = r.track.gaps.some(g => {
    const gap = r.track.gap(p.distance, g.from)
    return g.need && g.branch === p.branch && gap > 0 && gap < 170
  })
  if (jump) goal = 0
  const offset = (goal - p.lane) * 3 - p.lateral * 0.41 - drift(p, corner, 1, slideCap(r.track))
  input.steer = clamp(offset / (21 * p.stats.grip), -1, 1)
  if (skill === 1) input.steer = Math.round(input.steer * 0.72)
  input.boost = jump || (Math.abs(corner) < 0.005 && p.energy > 18 && p.speed > 15)
  input.fire = p.nova
    ? r.pilots.some(o => o.id && Math.abs(r.track.gap(p.distance, o.distance)) < 50)
    : p.target >= 0
  input.guard = p.incoming > 0 && p.incoming < 0.41
  // Power weapons: hold the gun on a locked rival, drop a mine on a close follower.
  const weapon = r.weapon(p)
  if (weapon === 'gun') input.firing = p.target >= 0
  if (weapon === 'laser') input.fire = p.target >= 0
  if (weapon === 'mine') {
    input.fire = r.pilots.some(o => {
      const gap = r.track.gap(p.distance, o.distance)
      return o.id && gap < -3 && gap > -30
    })
  }
  return input
}

export function run(track, difficulty, skill, seed, levels = [0, 0, 0, 0], hull = 0) {
  const r = new Race({ track, hull, levels, paint: 0, difficulty, laps: 2, seed, reverse: seed % 2 === 1 })
  let input
  let scrapes = 0,
    scraped = 0
  for (let n = 0; n < 40000 && !r.result && !r.failed; n++) {
    if (n % (skill === 1 ? 27 : 10) === 0) input = drive(r, skill)
    const before = r.player.integrity,
      seen = r.events.length
    r.step(input)
    if (r.events.slice(seen).some(e => e.kind === 'rail' && !e.from)) {
      scrapes++
      scraped += before - r.player.integrity
    }
  }
  const count = test => r.events.filter(test).length
  const rails = count(e => e.from === 0 && e.kind === 'rail')
  const attacks = count(e => e.from && e.kind === 'hit' && e.to === 0)
  const damage = [
    count(e => e.from && e.kind === 'wreck'),
    r.wrecks,
    scrapes ? scraped / scrapes : 0,
    r.result?.retired ? 1 : 0,
  ]
  // A fall or a retirement ends the player's race, so there is no time to average.
  if (!r.result) return [8, 0, NaN, NaN, NaN, rails, attacks, ...damage]
  const ai = r.result.times.slice(1)
  const time = r.result.retired ? NaN : r.time
  return [r.rank, r.rank === 1 ? 1 : 0, time, Math.min(...ai), Math.max(...ai), rails, attacks, ...damage]
}

if (import.meta.main) {
  const count = Number(process.argv[2] || 4)
  // Optional second argument: comma separated track ids.
  const ids = process.argv[3]?.split(',').map(Number) ?? ROUTES.map((_, i) => i)
  console.log(
    'Track | difficulty | driver | pos | win rate | time | first AI | last AI | walls | hits' +
      ' | rival wrecks | own wrecks | hull per scrape | retired',
  )
  for (const track of ids)
    for (const difficulty of [0, 1, 2])
      for (const skill of [0, 1, 2, 3]) {
        const rows = Array.from({ length: count }, (_, i) =>
          run(track, difficulty, skill, i + 2, skill === 3 ? [3, 3, 3, 3] : undefined),
        )
        const avg = rows[0].map((_, i) => (rows.reduce((a, row) => a + row[i], 0) / count).toFixed(2))
        console.log(track, difficulty, skill, ...avg)
      }
}
