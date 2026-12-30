import test from 'node:test'
import assert from 'node:assert/strict'
import { CREDIT_VALUE, GOO_RADIUS, MINE_LIFE, POWER_CYCLE, Race, STEP } from '../src/race/race.ts'
import { idle } from '../src/race/pilot.ts'
import {
  HULLS,
  PAINTS,
  PARTS,
  POWERS,
  POWER_TIME,
  ROUNDS,
  THEMES,
  UNLOCKS,
  rounds,
} from '../src/race/catalog.ts'
import {
  award,
  backup,
  cupOver,
  freshProfile,
  kitOf,
  liveryOf,
  readProfile,
  restore,
  round,
  setPart,
  setTheme,
  standings,
  unlock,
} from '../src/race/progress.ts'
import { ROUTES } from '../src/race/track.ts'
import { drive } from '../tools/balance.mjs'
import { Cockpit } from '../src/ui/cockpit.ts'

const config = {
  track: 0,
  reverse: false,
  laps: 2,
  difficulty: 1,
  seed: 11,
  hull: 0,
  paint: 0,
  levels: [0, 0, 0, 0],
}
const go = { ...idle(), throttle: 1 }
const index = key => POWERS.findIndex(p => p.key === key)

/** A race past its countdown with the rivals parked far behind. */
function solo(options = {}) {
  const r = new Race({ ...config, ...options })
  for (let i = 0; i < 360; i++) r.step(idle())
  r.pilots.slice(1).forEach((p, i) => {
    p.reaction = 1e9
    p.distance = -600 - i * 20
  })
  // Only the pads a test lays itself, so that nothing else changes the power in hand.
  if (!r.config.track) r.track.pads = r.track.pads.filter(p => p.kind === 'boost' || p.kind === 'nova')
  r.events.length = 0
  return r
}
function place(r, distance, lane = 0, speed = 80, p = r.player) {
  return Object.assign(p, { distance, lane, speed, lateral: 0, steering: 0 })
}
function steps(r, count, input = go) {
  for (let i = 0; i < count; i++) r.step(input)
}
function give(p, key) {
  p.power = key
  p.powerTime = POWER_TIME
  p.weaponTimer = 0
}
/** Let a parked rival think again, so that it attacks on its next step. */
function provoke(rival) {
  Object.assign(rival, { reaction: 0, nextThink: 0, attackAt: -1 })
}
/** A power pad of the test's own, on a straight stretch. */
function addPad(r, at, kind = 'power') {
  r.track.pads.push({ at, lane: 0, kind, branch: -1 })
  return r.track.pads.length - 1
}
const seen = (r, kind) => r.events.filter(e => e.kind === kind)

test('a power pad grants what it shows, at once, for fifteen seconds, and replaces the last one', () => {
  const r = solo()
  const i = addPad(r, 60)
  const p = place(r, 59.5)
  p.power = 'mine'
  p.powerTime = 3
  const shown = r.powerAt(i)
  // The pad is crossed within one step, so the clock the HUD read still holds.
  r.step(go)
  assert.equal(p.power, shown)
  assert.equal(p.powerTime, POWER_TIME)
  assert.deepEqual(seen(r, 'power'), [{ kind: 'power', from: 0, to: 0, value: index(shown) }])
  steps(r, Math.round(POWER_TIME / STEP) - 1)
  assert.equal(p.power, shown)
  r.step(go)
  assert.equal(p.power, '')
  assert.equal(p.powerTime, 0)
  assert.deepEqual(seen(r, 'expire'), [{ kind: 'expire', from: 0, to: 0, value: index(shown) }])
})

test('the pad clock cycles every option the kit allows, out of step between pads', () => {
  const cycle = kit => {
    const r = solo({ kit })
    const found = new Set()
    for (let t = 0; t < 8; t++) {
      r.time = t * POWER_CYCLE + 0.01
      found.add(r.powerAt(0))
    }
    return [...found].sort()
  }
  const none = { drift: false, laser: false, gun: false, mine: false }
  assert.deepEqual(cycle(undefined), POWERS.map(p => p.key).sort())
  assert.deepEqual(cycle(none), ['shield', 'speed'])
  assert.deepEqual(cycle({ ...none, gun: true }), ['gun', 'shield', 'speed'])
  const r = solo({ kit: none })
  r.time = 1
  assert.ok(new Set([0, 1, 2, 3].map(i => r.powerAt(i))).size > 1)
  // Rivals are not held to the player's hangar.
  const rival = r.pilots[1]
  const found = new Set()
  for (let t = 0; t < 8; t++) {
    r.time = t * POWER_CYCLE + 0.01
    found.add(r.powerAt(0, rival))
  }
  assert.equal(found.size, POWERS.length)
})

test('auto shield blocks every hit without energy, and overdrive is free speed that clears gaps', () => {
  const r = solo()
  const p = place(r, 60)
  const rival = place(r, 30, 0, 80, r.pilots[1])
  give(p, 'shield')
  give(rival, 'laser')
  p.energy = 40
  provoke(rival)
  r.step(go)
  assert.equal(seen(r, 'beam').length, 1)
  assert.equal(p.integrity, 100)
  assert.equal(p.stunned, 0)
  assert.equal(seen(r, 'block').length, 1)
  assert.ok(p.energy < 41)

  const top = power => {
    const r = solo()
    const p = place(r, 100, 0, 105)
    p.power = power
    p.powerTime = POWER_TIME
    p.energy = 50
    steps(r, 150)
    return [p.speed, p.energy]
  }
  const [fast, plain] = [top('speed'), top('')]
  assert.ok(fast[0] > plain[0] + 8, String([fast, plain]))
  assert.equal(fast[1], plain[1])

  for (const power of ['', 'speed']) {
    const r = solo({ track: 3 })
    const gap = r.track.gaps.find(g => g.need)
    const p = place(r, gap.from - 1, 7, 70)
    p.power = power
    p.powerTime = power ? POWER_TIME : 0
    steps(r, 4)
    assert.equal(p.falling > 0, !power)
  }
})

test('the laser strikes the locked rival at once, on a cooldown, and leaves a short beam', () => {
  const r = solo()
  const p = place(r, 60)
  const rival = place(r, 130, 0, 80, r.pilots[1])
  give(p, 'laser')
  r.step({ ...go, fire: true })
  assert.deepEqual(
    r.beams.map(b => [b.from, b.to]),
    [[0, 1]],
  )
  assert.equal(r.bolts.length, 0)
  assert.ok(rival.stunned > 0)
  assert.ok(Math.abs(rival.integrity - (100 - 34 * rival.armor)) < 1e-9)
  r.step({ ...go, fire: true })
  assert.equal(seen(r, 'beam').length, 1)
  steps(r, 140)
  assert.equal(r.beams.length, 0)
  place(r, p.distance + 70, p.lane, 80, rival)
  r.step({ ...go, fire: true })
  assert.equal(seen(r, 'beam').length, 2)
  assert.ok(Math.abs(rival.integrity - (100 - 68 * rival.armor)) < 1e-9)
})

test('the machine gun streams while fire is held, wearing and slowing without a stun', () => {
  const r = solo()
  const p = place(r, 60)
  const rival = place(r, 120, 0, 80, r.pilots[1])
  give(p, 'gun')
  let tracers = 0
  for (let i = 0; i < 120; i++) {
    r.step({ ...go, firing: true })
    tracers = Math.max(tracers, r.rounds.length)
    for (const b of r.rounds) assert.ok(r.roundPosition(b).distance >= p.distance - 100)
  }
  const fired = seen(r, 'gun').length
  assert.ok(fired >= 9 && fired <= 11, 'rounds ' + fired)
  assert.ok(tracers > 0)
  assert.ok(seen(r, 'tag').length >= 7)
  assert.ok(rival.integrity < 95 && rival.integrity > 70)
  assert.equal(rival.stunned, 0)
  steps(r, 60)
  assert.equal(seen(r, 'gun').length, fired)

  // Beyond the cone's reach the rounds fly on and hit nothing.
  place(r, p.distance + 200, p.lane, 80, rival)
  r.step({ ...go, firing: true })
  assert.equal(r.rounds.at(-1).to, -1)
  assert.ok(r.roundPosition(r.rounds.at(-1)).distance > p.distance)
})

test('mines drop behind, three at most, catch the next ship on their line and time out', () => {
  const r = solo()
  const p = place(r, 200)
  give(p, 'mine')
  for (let i = 0; i < 4; i++) {
    p.weaponTimer = 0
    r.step({ ...go, fire: true })
  }
  assert.equal(r.mines.length, 3)
  const rival = r.pilots[1]
  r.mines.splice(0, 2)
  const mine = r.mines[0]
  place(r, mine.at - 1, mine.lane + 5, 80, rival)
  steps(r, 3)
  assert.equal(rival.stunned, 0)
  place(r, mine.at - 1, mine.lane + 2, 80, rival)
  steps(r, 3)
  assert.ok(rival.stunned > 0 && rival.integrity < 100)
  assert.equal(r.mines.length, 0)
  assert.deepEqual(
    seen(r, 'blast').map(e => [e.from, e.to]),
    [[0, 1]],
  )
  p.weaponTimer = 0
  r.step({ ...go, fire: true })
  steps(r, Math.round(MINE_LIFE / STEP) + 1, idle())
  assert.equal(r.mines.length, 0)
})

test('a power weapon takes the fire button before nova, which is kept for later', () => {
  const r = solo()
  const p = place(r, 60)
  place(r, 90, 0, 80, r.pilots[1])
  p.nova = true
  give(p, 'laser')
  r.step({ ...go, fire: true })
  assert.equal(p.nova, true)
  p.powerTime = STEP / 2
  r.step(go)
  r.step({ ...go, fire: true })
  assert.equal(p.nova, false)
  assert.equal(seen(r, 'nova').length, 1)
})

test('the cheat gun leaves nova its fire press', () => {
  const r = solo({ cheats: { gun: true } })
  const p = place(r, 60)
  const rival = place(r, 90, 0, 80, r.pilots[1])
  p.nova = true
  r.step({ ...go, fire: true, firing: true })
  assert.equal(p.nova, false)
  assert.equal(seen(r, 'nova').length, 1)
  assert.ok(rival.stunned > 0)
  assert.equal(seen(r, 'gun').length, 1)
  steps(r, 30, { ...go, firing: true })
  assert.ok(seen(r, 'gun').length >= 3)
})

test('wrecked and falling ships are never locked, so no shot is wasted on them', () => {
  for (const state of ['wrecked', 'falling']) {
    for (const power of ['laser', 'gun', '']) {
      const r = solo()
      const p = place(r, 60)
      const down = place(r, 90, 0, 0, r.pilots[1])
      down[state] = 1
      const next = place(r, 130, 0, 80, r.pilots[2])
      if (power) give(p, power)
      r.step({ ...go, fire: true, firing: true })
      assert.equal(p.target, 2, state)
      const shot = power === 'laser' ? r.beams[0] : power === 'gun' ? r.rounds[0] : r.bolts[0]
      assert.equal(shot.to, next.id, state + ' ' + power)
    }
  }
})

test('a wreck names its attacker', () => {
  const r = solo()
  const p = place(r, 60)
  const rival = place(r, 90, 0, 80, r.pilots[1])
  rival.integrity = 1
  give(p, 'laser')
  r.step({ ...go, fire: true })
  assert.deepEqual(seen(r, 'wreck'), [{ kind: 'wreck', from: 1, to: 1, value: 0 }])
  place(r, 200, r.track.limit(p.hull), 90)
  Object.assign(p, { integrity: 1, lateral: 20, wallTimer: 0 })
  r.step(go)
  assert.equal(seen(r, 'wreck').at(-1).value, -1)
})

test('only damage that got through cracks the pod glass', () => {
  const cracks = (kind, from, to) => {
    const pod = { glass: { cracks: [], integrity: 100 } }
    Cockpit.prototype.event.call(pod, { kind, from, to, value: 0 })
    return pod.glass.cracks.length
  }
  for (const kind of ['blast', 'block', 'guard']) assert.equal(cracks(kind, 1, 0), 0, kind)
  assert.equal(cracks('hit', 1, 0), 1)
  assert.equal(cracks('crash', 0, 0), 1)
  assert.equal(cracks('wreck', 0, 0), 1)
  assert.equal(cracks('hit', 0, 1), 0)

  // A shielded mine blasts and is blocked, with no hit.
  const r = solo()
  const p = place(r, 60)
  give(p, 'shield')
  r.mines.push({ from: 1, at: 60.3, lane: 0, branch: -1, life: 9 })
  r.step(go)
  assert.deepEqual(
    r.events.filter(e => e.to === 0 && e.from === 1).map(e => e.kind),
    ['blast', 'block'],
  )
})

test('credit pads bank points that reach the award as a bonus', () => {
  const r = solo()
  addPad(r, 60, 'credit')
  place(r, 59.5)
  r.step(go)
  assert.equal(r.credits, CREDIT_VALUE)
  assert.deepEqual(seen(r, 'credit'), [{ kind: 'credit', from: 0, to: 0, value: CREDIT_VALUE }])
  place(r, 59.5, 0, 80, r.pilots[1])
  r.step(go)
  assert.equal(r.credits, CREDIT_VALUE)

  const result = { order: [0, 1, 2, 3, 4, 5, 6, 7], times: [], laps: [42] }
  const spec = freshProfile().event
  const plain = award(freshProfile(), result, spec, false)
  const p = freshProfile()
  const rich = award(p, { ...result, credits: 30 }, spec, false)
  assert.equal(plain.bonus, 0)
  assert.equal(rich.bonus, 30)
  assert.equal(rich.amount, plain.amount + 30)
  assert.equal(p.points, rich.amount)
})

function wreck(r) {
  const p = place(r, 200, r.track.limit(r.player.hull), 90)
  Object.assign(p, { integrity: 1, lateral: 20, wallTimer: 0, wrecked: 0 })
  r.step(go)
  assert.ok(p.wrecked > 0)
}

test('each wreck costs a life, and the last one retires the player at the back of a full result', () => {
  const r = solo()
  assert.equal(r.lives, 3)
  for (const left of [2, 1]) {
    wreck(r)
    assert.equal(r.lives, left)
    assert.equal(r.result, null)
  }
  // The field races on to the flag once the player is out.
  r.pilots.slice(1).forEach(p => (p.reaction = 0))
  wreck(r)
  assert.equal(r.lives, 0)
  assert.ok(r.result)
  assert.equal(r.result.retired, true)
  assert.equal(r.result.order.at(-1), 0)
  assert.equal(r.result.times[0], 0)
  assert.ok(r.result.times.slice(1).every(t => t > 0))
  assert.equal(r.result.wrecks, 3)
  assert.equal(seen(r, 'retire').length, 1)
  assert.deepEqual(
    seen(r, 'life').map(e => e.value),
    [2, 1, 0],
  )

  // No lap was completed, so there is no record to keep.
  const p = freshProfile()
  assert.equal(award(p, r.result, p.event, false).record, false)
  assert.deepEqual(p.best, freshProfile().best)
})

test('a failed jump costs a life and restarts, unless it was the last', () => {
  const fall = options => {
    const r = solo({ track: 3, ...options })
    const gap = r.track.gaps.find(g => g.need)
    place(r, gap.from - 1, 7, 70)
    for (let i = 0; i < 600 && !r.failed && !r.result; i++) r.step(go)
    return r
  }
  const first = fall()
  assert.equal(first.failed, 'fall')
  assert.equal(first.lives, 2)
  assert.equal(fall({ lives: 2 }).lives, 1)
  const last = fall({ lives: 1 })
  assert.equal(last.failed, '')
  assert.equal(last.result.retired, true)
  const cheat = fall({ lives: 1, cheats: { lives: true } })
  assert.equal(cheat.failed, 'fall')
  assert.equal(cheat.lives, 1)
})

test('cheats: endless lives, a permanent shield and a standing machine gun', () => {
  const endless = solo({ cheats: { lives: true } })
  for (let i = 0; i < 4; i++) wreck(endless)
  assert.equal(endless.lives, 3)
  assert.equal(endless.result, null)

  const shielded = solo({ cheats: { shield: true } })
  const p = place(shielded, 60)
  const rival = place(shielded, 30, 0, 80, shielded.pilots[1])
  give(rival, 'laser')
  provoke(rival)
  shielded.step(go)
  assert.equal(seen(shielded, 'block').length, 1)
  assert.equal(p.integrity, 100)
  assert.equal(shielded.shielded(rival), false)

  const armed = solo({ cheats: { gun: true } })
  const q = place(armed, 60)
  assert.equal(armed.weapon(q), 'gun')
  assert.equal(armed.weapon(armed.pilots[1]), '')
  give(q, 'shield')
  assert.equal(armed.weapon(q), 'gun')
  give(q, 'mine')
  assert.equal(armed.weapon(q), 'mine')
  q.power = ''
  steps(armed, 30, { ...go, firing: true })
  assert.ok(seen(armed, 'gun').length >= 2)
})

test('Normal and Hard rivals steer round mines and goo, and Easy ones plough straight in', () => {
  for (const kind of ['mine', 'goo']) {
    for (const difficulty of [0, 1, 2]) {
      let struck = 0
      for (let seed = 1; seed <= 12; seed++) {
        const r = solo({ difficulty, seed })
        // Past the opening second, when rivals hold their grid lanes.
        r.time = 5
        const rival = place(r, 60, 0, 70, r.pilots[1])
        Object.assign(rival, { reaction: 0, nextThink: 0 })
        // Far enough ahead to react to, on the line the rival is flying.
        const hazard = { at: 130, lane: 0, branch: -1, life: 20 }
        if (kind === 'mine') r.mines.push({ ...hazard, from: 0 })
        else r.goo.push({ ...hazard, radius: GOO_RADIUS })
        steps(r, 180)
        struck += seen(r, kind === 'mine' ? 'blast' : 'goo').length
      }
      const where = kind + ' on ' + difficulty + ': ' + struck
      if (!difficulty) assert.ok(struck >= 6, where)
      else assert.ok(struck <= 4, where)
    }
  }
})

test('Gum Drops wreck in a few hits and leave goo that slows anyone, once per entry', () => {
  const r = solo({ cheats: { gum: true } })
  assert.ok(r.pilots.slice(1).every(p => p.gum) && !r.player.gum)
  const p = place(r, 60)
  const rival = place(r, 130, 0, 80, r.pilots[1])
  for (let shot = 0; shot < 2; shot++) {
    give(p, 'laser')
    place(r, p.distance + 70, p.lane, 80, rival)
    rival.protection = 0
    r.step({ ...go, fire: true })
  }
  assert.ok(rival.wrecked > 0)
  assert.equal(r.goo.length, 1)
  const goo = r.goo[0]
  assert.ok(goo.radius > 4 && goo.life > 19)

  for (const ship of [p, r.pilots[2]]) {
    place(r, goo.at - 8, goo.lane, 100, ship)
    r.events.length = 0
    let slowest = 100
    for (let i = 0; i < 40; i++) {
      r.step(go)
      slowest = Math.min(slowest, ship.speed)
    }
    assert.ok(slowest <= ship.stats.speed * 0.55 + 0.01, 'speed ' + slowest)
    assert.equal(seen(r, 'goo').filter(e => e.from === ship.id).length, 1)
  }
  steps(r, Math.round(20 / STEP), idle())
  assert.equal(r.goo.length, 0)
  assert.equal(solo().pilots[1].gum, false)
})

test('the kit controls the player’s drift and leaves rivals theirs', () => {
  const slide = kit => {
    const r = solo({ kit })
    const p = place(r, 100, 0, 90)
    steps(r, 40, { ...go, brake: 1, steer: 0.6 })
    return p.drifting
  }
  const kit = { drift: true, laser: false, gun: false, mine: false }
  assert.ok(slide(kit) > 0)
  assert.equal(slide({ ...kit, drift: false }), 0)
})

test('a race full of power pads and Gum Drops replays exactly from its seed', () => {
  const run = () => {
    const r = new Race({ ...config, laps: 1, cheats: { gum: true, lives: true } })
    for (let at = 250; at < r.track.length - 100; at += 180) addPad(r, at)
    let input
    for (let n = 0; n < 30000 && !r.result; n++) {
      if (n % 10 === 0) input = drive(r, 2)
      r.step(input)
    }
    assert.ok(r.result)
    assert.ok(r.events.some(e => e.kind === 'power' && e.from > 0))
    return [r.result, r.pilots.map(p => [p.distance, p.lane, p.integrity, p.power]), r.events.length]
  }
  assert.deepEqual(run(), run())
})

test('unlocks need both the races and the points', () => {
  const p = freshProfile()
  assert.deepEqual(kitOf(p), { drift: false, laser: false, gun: false, mine: false })
  for (const [key, races] of [
    ['drift', 2],
    ['laser', 4],
    ['gun', 6],
    ['mine', 8],
  ]) {
    const item = UNLOCKS.find(u => u.key === key)
    assert.equal(item.races, races)
    Object.assign(p, { races: races - 1, points: 1000 })
    assert.equal(unlock(p, key), false)
    Object.assign(p, { races, points: item.cost - 1 })
    assert.equal(unlock(p, key), false)
    p.points = item.cost
    assert.equal(unlock(p, key), true)
    assert.equal(p.points, 0)
    p.points = 1000
    assert.equal(unlock(p, key), false)
  }
  assert.equal(unlock(p, 'rocket'), false)
  assert.deepEqual(kitOf(p), { drift: true, laser: true, gun: true, mine: true })
  for (const theme of THEMES.slice(1)) assert.ok(UNLOCKS.some(u => u.key === theme.key))
})

test('themes and recolours resolve to a livery for each hull', () => {
  assert.equal(PAINTS.length, 16)
  assert.deepEqual(
    PARTS.map(p => p.name),
    ['Hull', 'Panels', 'Frame', 'Trim', 'Canopy', 'Glow'],
  )
  const p = freshProfile()
  const stock = liveryOf(p, 1)
  assert.equal(stock.theme, 'factory')
  assert.equal(stock.led, false)
  assert.ok(stock.parts.every(part => part.stock === (part.name !== 'Panels')))
  assert.equal(stock.parts[1].color, PAINTS[HULLS[1].color][1])

  const vanta = THEMES.findIndex(t => t.key === 'vanta')
  assert.equal(setTheme(p, 1, vanta), false)
  Object.assign(p, { races: 20, points: 1000 })
  unlock(p, 'vanta')
  assert.equal(setTheme(p, 1, vanta), true)
  assert.equal(p.paints[1], THEMES[vanta].paint)
  assert.equal(setPart(p, 1, 5, 2), true)
  assert.equal(setPart(p, 1, 5, 16), false)
  assert.equal(setPart(p, 1, 6, 0), false)
  const look = liveryOf(p, 1)
  assert.equal(look.theme, 'vanta')
  assert.equal(look.parts[0].roughness, THEMES[vanta].parts[0].roughness)
  assert.equal(look.parts[5].color, PAINTS[2][1])
  assert.ok(look.parts.every(part => !part.stock))
  assert.deepEqual(liveryOf(p, 0), liveryOf(freshProfile(), 0))
  assert.deepEqual(readProfile(JSON.stringify(p)), p)
  assert.deepEqual(restore(backup(p)), p)
  setPart(p, 1, 5, -1)
  setPart(p, 1, 1, 3)
  assert.equal(liveryOf(p, 1).parts[5].color, THEMES[vanta].parts[5].color)
  assert.equal(p.paints[1], 3)

  // A theme that was never bought does not load.
  p.unlocks = []
  assert.equal(readProfile(JSON.stringify(p)).liveries[1].theme, 0)
  assert.equal(restore(backup(p)), null)
})

// Exactly what the game wrote before unlocks, themes, cheats and the second series.
const OLD_SAVE = `{"hull":1,"paints":[4,1,2],"levels":[1,0,2,0],"points":137,"races":6,"wins":2,"trophies":0,
"best":[41.5,0,0,0,52.25,0],
"options":{"camera":"Chase","effects":70,"music":36,"muted":false,"auto":true,"shake":50,"sensitivity":100,"quality":"Auto","touch":"Auto"},
"event":{"track":1,"reverse":false,"difficulty":1,"laps":2},
"cup":{"difficulty":1,"format":"Points","results":[[0,1,2,3,4,5,6,7]]}}`

test('a save and a backup from before the expansion load and restore intact', () => {
  const old = JSON.parse(OLD_SAVE)
  const loaded = readProfile(OLD_SAVE)
  const restored = restore(JSON.stringify({ version: 'venum.profile.1', profile: old }))
  assert.deepEqual(restored, loaded)
  for (const key of ['hull', 'paints', 'levels', 'points', 'races', 'wins', 'event']) {
    assert.deepEqual(loaded[key], old[key], key)
  }
  // The cinematic toggle is newer than this save, and starts on.
  assert.deepEqual(loaded.options, { ...old.options, cinematics: true })
  assert.deepEqual(loaded.best.slice(0, 6), old.best)
  assert.deepEqual(loaded.cup, { ...old.cup, series: 0 })
  assert.deepEqual(loaded.unlocks, [])
  assert.deepEqual(loaded.liveries, freshProfile().liveries)
  assert.deepEqual(loaded.cheats, freshProfile().cheats)
  assert.deepEqual(round(loaded.cup), { ...ROUNDS[1], difficulty: 1 })
  for (const patch of [{ unlocks: ['rocket'] }, { cheats: { gum: 1 } }, { liveries: [] }]) {
    const bad = { ...loaded, ...patch }
    assert.equal(restore(backup(bad)), null, JSON.stringify(patch))
  }
  loaded.cheats = { found: true, lives: true, shield: false, gun: true, gum: true }
  assert.deepEqual(restore(backup(loaded)), loaded)
})

test('both series run their own calendar, validate and crown a champion', t => {
  assert.equal(rounds(0), ROUNDS)
  const off = rounds(1)
  assert.equal(off.length, Math.min(9, ROUTES.length - 3))
  assert.deepEqual(
    off.map(e => [e.track, e.reverse, e.laps]),
    off.map((_, i) => [i + 3, false, i < 6 ? 2 : 3]),
  )
  if (off.length < 9) t.diagnostic(`only ${off.length} of 9 off-world tracks exist yet`)
  for (const series of [0, 1]) {
    const p = freshProfile()
    p.cup = { difficulty: 2, format: 'Points', results: [], series }
    const calendar = rounds(series)
    for (const [i, event] of calendar.entries()) {
      assert.equal(cupOver(p.cup), false)
      assert.deepEqual(round(p.cup), { ...event, difficulty: 2 })
      const earned = award(p, { order: [0, 1, 2, 3, 4, 5, 6, 7], times: [], laps: [60] }, round(p.cup), true)
      assert.equal(earned.trophy, i === calendar.length - 1)
      assert.deepEqual(readProfile(JSON.stringify(p)).cup, p.cup)
    }
    assert.equal(cupOver(p.cup), true)
    assert.equal(standings(p.cup)[0].id, 0)
    p.cup.results.push([0, 1, 2, 3, 4, 5, 6, 7])
    assert.equal(readProfile(JSON.stringify(p)).cup, null)
  }
  const p = freshProfile()
  p.cup = { difficulty: 0, format: 'Points', results: [], series: 2 }
  assert.equal(readProfile(JSON.stringify(p)).cup, null)
})

test('a ship on its run-up to a required gap cannot be knocked off it', () => {
  const run = thrust => {
    // A pad alone only carries the jump with Easy's assist.
    const r = solo({ track: 4, difficulty: thrust === 'pad' ? 0 : 1 })
    const gap = r.track.gaps.find(g => g.need)
    const p = place(r, gap.from - 30, 0, 80)
    p.branch = gap.branch
    p.energy = 60
    if (thrust === 'pad') p.padTime = 1
    r.bolts.push({ from: 1, to: 0, age: 0, duration: STEP / 2, start: p.distance - 20, lane: 0 })
    const input = { ...go, boost: thrust === 'boost' }
    r.step(input)
    assert.equal(p.stunned, 0)
    assert.ok(p.speed >= 80)
    assert.ok(p.integrity < 100)
    assert.equal(seen(r, 'block').length, 1)
    for (let i = 0; i < 600 && !r.failed && p.distance < gap.to + 5; i++) r.step(input)
    assert.equal(r.failed, '', thrust)
  }
  run('boost')
  run('pad')

  // No mine or goo goes down on a run-up, and a nearly spent hull is not finished off there.
  const r = solo({ track: 4, cheats: { gum: true } })
  const gap = r.track.gaps.find(g => g.need)
  const p = place(r, gap.from - 60, 0, 80)
  p.branch = gap.branch
  give(p, 'mine')
  r.step({ ...go, fire: true })
  assert.equal(r.mines.length, 0)
  p.integrity = 2
  r.bolts.push({ from: 1, to: 0, age: 0, duration: STEP / 2, start: p.distance - 20, lane: 0 })
  r.step(go)
  assert.equal(p.wrecked, 0)
  assert.ok(p.integrity >= 1)
})
