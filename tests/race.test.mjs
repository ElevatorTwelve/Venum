import test from 'node:test'
import assert from 'node:assert/strict'
import { engineMix } from '../src/audio.ts'
import { Race, STEP } from '../src/race/race.ts'
import { Track } from '../src/race/track.ts'
import { idle, PULSE_TIME, GUARD_COST, NOVA_RANGE } from '../src/race/pilot.ts'
import { PILOTS, ROUNDS } from '../src/race/catalog.ts'
import { drive } from '../tools/balance.mjs'

const config = {
  track: 0,
  reverse: false,
  laps: 1,
  difficulty: 1,
  seed: 42,
  hull: 0,
  paint: 0,
  levels: [0, 0, 0, 0],
}
const go = { ...idle(), throttle: 1 }
function race(options = {}) {
  const r = new Race({ ...config, ...options })
  for (let i = 0; i < 3 / STEP; i++) r.step(go)
  return r
}
function solo() {
  const r = race()
  for (const p of r.pilots.slice(1)) p.reaction = 200
  r.player.distance = 40
  r.player.lane = 0
  return r
}
function steps(r, count, input = go) {
  for (let i = 0; i < count; i++) r.step(input)
}

test('all six routes are smooth, closed, banked and reversible at equivalent arc distances', () => {
  for (const id of [0, 1, 2]) {
    const a = new Track(id),
      b = new Track(id, true)
    assert.ok(a.length > 2800 && a.length < 4100)
    assert.ok(Math.abs(a.length - b.length) < 0.01)
    assert.ok(a.frames.some(f => Math.abs(f.bank) > 0.28))
    assert.ok(a.at(a.length).pos.distanceTo(a.at(0).pos) < 0.001)
    for (let d = -99; d < a.length + 20; d += 8) {
      const f = a.at(d),
        next = a.at(d + 1),
        rev = b.at(-d)
      assert.ok(Math.abs(f.pos.distanceTo(next.pos) - 1) < 0.02)
      assert.ok(f.pos.distanceTo(rev.pos) < 0.03)
      assert.ok(f.forward.dot(rev.forward) < -0.999)
      assert.ok(Math.abs(f.turn + rev.turn) < 0.0007)
      assert.ok(f.up.y > 0.81)
      assert.ok(Math.abs(f.right.dot(f.forward)) < 0.0001)
      assert.ok(f.up.dot(next.up) > 0.998)
      assert.ok(Math.abs(f.turn) < 0.022)
    }
    // The generated pads stay wholly inside every hull's reach. The added cells sit wider.
    for (const p of a.pads) {
      if (p.kind === 'boost' || p.kind === 'nova')
        assert.ok([0, 1, 2].every(hull => Math.abs(p.lane) + 3.4 < a.limit(hull)))
      else assert.ok(Math.abs(p.lane) <= a.route.halfWidth - 1.5)
    }
    assert.ok(Math.abs(a.gap(a.length - 1, 1) - 2) < 1e-8)
    assert.ok(Math.abs(a.gap(1, a.length - 1) + 2) < 1e-8)
  }
})

test('countdown holds the grid, controls respond, braking cuts speed and release preserves momentum', () => {
  const r = race()
  assert.equal(r.time, 0)
  assert.equal(r.player.distance, -35)
  assert.equal(r.rank, 7)
  assert.deepEqual(
    r.events.map(e => e.kind),
    ['tick', 'tick', 'tick', 'start'],
  )
  const a = solo()
  steps(a, 75)
  const v = a.player.speed
  assert.ok(v > 18 && v < 30)
  steps(a, 45, { ...go, steer: 1 })
  assert.ok(a.player.lane > 2)
  const before = a.player.speed
  steps(a, 12, { ...idle(), brake: 1 })
  assert.ok(a.player.speed < before - 5)
  const lane = a.player.lane
  steps(a, 10)
  assert.ok(a.player.lane > lane)
  a.step({ ...idle(), recover: true })
  assert.ok(Math.abs(a.player.lane) < 0.01)
  assert.ok(a.player.speed < before * 0.6)
})

test('pads trigger exactly once per crossing, boost stacks without runaway speed, rail glances cost speed', () => {
  const r = solo(),
    p = r.player
  const pad = r.track.pads[0]
  p.lane = pad.lane
  p.distance = pad.at - 0.1
  p.speed = 105
  p.energy = 30
  r.step(go)
  assert.ok(p.padTime > 1 && p.energy > 42)
  steps(r, 10, go)
  assert.equal(r.events.filter(e => e.kind === 'boost').length, 1)
  p.energy = 100
  p.speed = 157
  steps(r, 30, { ...go, boost: true })
  assert.ok(p.speed <= 157 && p.speed > 146)
  const speed = p.speed
  r.step(go)
  assert.ok(p.speed < speed && p.speed > speed - 1)
  p.lane = r.track.limit(p.hull)
  p.lateral = 22
  r.step({ ...go, steer: 1 })
  assert.ok(p.lane <= r.track.limit(p.hull) && p.lateral < 0)
  assert.ok(p.speed < speed * 0.84)
  assert.ok(r.events.some(e => e.kind === 'rail'))
})

test('pulse locks on the nearest racer and travels over time', () => {
  const r = solo(),
    p = r.player,
    target = r.pilots[1]
  target.lane = p.lane
  target.distance = p.distance + 49
  r.pilots[2].distance = p.distance + 76
  r.step({ ...idle(), fire: true })
  assert.equal(r.bolts[0].to, 1)
  assert.equal(p.fireTimer, PULSE_TIME)
  assert.equal(target.hitFlash, 0)
  assert.ok(target.incoming > 0)
  steps(r, 119, idle())
  assert.equal(r.bolts.length, 0)
  assert.ok(target.stunned > 0)
  assert.ok(r.events.some(e => e.kind === 'hit' && e.to === 1))
  assert.ok(p.fireTimer > 3)
})

test('an incoming AI pulse can be blocked with the player shield and refunds energy', () => {
  for (const block of [true, false]) {
    const r = solo(),
      p = r.player,
      rival = r.pilots[1]
    p.distance = 240
    rival.lane = p.lane
    rival.distance = p.distance - 49
    rival.reaction = 0
    rival.attackAt = -1
    r.step(idle())
    assert.equal(r.bolts[0].to, 0)
    p.energy = 60
    r.step({ ...idle(), guard: block })
    assert.ok(p.incoming > 0)
    if (block) assert.ok(p.energy < 61 - GUARD_COST)
    steps(r, 119, idle())
    assert.equal(r.bolts.length, 0)
    assert.equal(!!p.stunned, !block)
    assert.ok(r.events.some(e => e.kind === (block ? 'block' : 'hit') && e.to === 0))
    if (block) assert.ok(p.energy > 60 - GUARD_COST + 10)
  }
})

test('nova is collected on the racing line and can hit in front and behind', () => {
  const r = solo(),
    p = r.player,
    cell = r.track.pads.find(p => p.kind === 'nova')
  p.distance = cell.at - 0.08
  p.lane = cell.lane
  p.speed = 85
  r.step(go)
  assert.equal(p.nova, true)
  for (const [i, d] of [
    [1, -21],
    [2, 18],
    [3, NOVA_RANGE + 1],
  ])
    r.pilots[i].distance = p.distance + d
  r.step({ ...go, fire: true })
  assert.equal(p.nova, false)
  assert.ok(r.pilots[1].stunned > 0 && r.pilots[2].stunned > 0)
  assert.equal(r.pilots[3].stunned, 0)
})

test('drafting refills the capacitor and contact separates nearby ships, including over the timing line', () => {
  const r = solo(),
    p = r.player,
    b = r.pilots[1]
  b.distance = 72
  b.lane = 0
  p.speed = 63
  p.energy = 38
  steps(r, 12)
  assert.ok(p.drafting && p.energy > 39)
  p.distance = r.track.length - 3
  b.distance = 0.07
  p.lane = b.lane = 0
  r.step(go)
  assert.ok(r.events.some(e => e.kind === 'bump'))
  assert.ok(Math.abs(p.lane - b.lane) > 1)
})

test('passive driving loses on Normal, rivals contest the lead, and Hard is faster than Easy', () => {
  const times = []
  for (const difficulty of [0, 1, 2]) {
    const r = race({ difficulty, track: 1 })
    steps(r, 10000)
    const { order, times: all } = r.result
    assert.ok(difficulty === 0 || order.at(-1) === 0)
    assert.ok(r.events.some(e => e.kind === 'bolt' && e.from > 0))
    assert.ok(r.events.some(e => e.kind === 'hit' && e.from > 0))
    assert.ok(r.events.some(e => e.kind === 'boost' && e.from > 0))
    times.push(Math.min(...all.slice(1)))
  }
  assert.ok(times[0] > times[1] && times[1] > times[2], String(times))
})

test('every circuit and GP round resolves eight real finish times, exactly one award opportunity and correct laps', () => {
  for (const [i, event] of ROUNDS.entries()) {
    const r = race({ ...event, difficulty: 0, hull: i % 3, seed: i + 1 })
    let input
    for (let n = 0; n < 22000 && !r.result; n++) {
      if (n % 10 === 0) input = drive(r, 2)
      r.step(input)
      assert.ok(Math.abs(r.player.lane) <= r.track.limit(r.player.hull))
      // Overdrive from a power cell adds its own 18 m/s, and the momentum outlasts it.
      assert.ok(r.player.speed < 191)
    }
    assert.ok(r.result)
    const { order, times, laps } = r.result
    assert.equal(new Set(order).size, PILOTS.length)
    assert.equal(laps.length, event.laps)
    assert.ok(times.every(t => t > 17 && t < 180))
    assert.ok(order.every((id, k) => !k || times[id] >= times[order[k - 1]]))
    assert.ok(Math.abs(laps.reduce((a, b) => a + b) - times[0]) < 0.0001)
    assert.ok(r.rank <= 3)
    assert.equal(r.events.filter(e => e.kind === 'finish' && e.from === 0).length, 1)
    const locked = JSON.stringify(r.result)
    steps(r, 50)
    assert.equal(JSON.stringify(r.result), locked)
  }
})

test('repeating a seed and inputs reproduces rankings and timing', () => {
  const first = race(),
    second = race()
  steps(first, 13000)
  steps(second, 13000)
  assert.deepEqual(first.result, second.result)
})

test('launch rewards a rising edge in the cyan window, and braking cancels automatic thrust', () => {
  const timed = new Race(config),
    early = new Race(config),
    basic = new Race(config),
    abort = new Race(config)
  for (let i = 0; i < 360; i++) {
    timed.step({ ...go, boost: i === 330 })
    early.step({ ...go, boost: i >= 132 })
    basic.step(go)
    abort.step({ ...go, boost: i === 340, brake: i > 340 })
  }
  assert.equal(timed.time, 0)
  assert.equal(timed.launchReady, true)
  assert.equal(early.launchReady, false)
  assert.equal(early.player.padTime, 0)
  assert.equal(abort.player.padTime, 0)
  assert.equal(timed.events.filter(e => e.kind === 'launch').length, 1)
  assert.equal(timed.player.energy, timed.player.stats.cell)
  steps(timed, 60)
  steps(basic, 60)
  assert.ok(timed.player.speed > basic.player.speed + 10)
  const before = timed.player.speed
  steps(timed, 20, { ...idle(), brake: 1, boost: true })
  assert.ok(timed.player.speed < before - 10)
  assert.equal(timed.player.boosting, false)
})

test('result telemetry counts only the player and only successful hits', () => {
  const r = race()
  let driveInput
  for (let i = 0; i < 13000 && !r.result; i++) {
    if (i % 15 === 0) driveInput = drive(r, 2)
    r.step(driveInput)
  }
  const personal = r.events.filter(e => !e.from)
  assert.equal(r.result.pads, personal.filter(e => e.kind === 'boost').length)
  assert.equal(r.result.hits, personal.filter(e => e.kind === 'hit').length)
  assert.ok(r.result.peakSpeed > 120 && r.result.peakSpeed < 166)
})

test('steering sensitivity changes turn-in without capping sustained digital steering', () => {
  const slow = solo(),
    fast = solo()
  for (const r of [slow, fast]) r.player.speed = 75
  for (const [race, response] of [
    [slow, 0.6],
    [fast, 1.4],
  ]) {
    steps(race, 10, { ...go, response, steer: 1 })
  }
  assert.ok(fast.player.lane > slow.player.lane)
  assert.ok(fast.player.steering > slow.player.steering + 0.18)
  steps(slow, 65, { ...go, response: 0.6, steer: 1 })
  assert.ok(slow.player.steering > 0.99)
})

test('nearby engine audio pans, attenuates and drops in pitch on a pass across the seam', () => {
  const r = solo(),
    listener = r.player,
    other = r.pilots[1]
  listener.speed = 88
  listener.distance = 3
  other.lane = 5
  other.speed = 129
  other.distance = r.track.length - 8
  const approaching = engineMix(r, 1)
  other.distance = 14
  const leaving = engineMix(r, 1)
  assert.ok(approaching.frequency > leaving.frequency)
  assert.ok(approaching.pan > 0 && leaving.pan > 0)
  other.lane = -5
  other.distance = 75
  const far = engineMix(r, 1)
  assert.ok(far.pan < 0 && far.gain < leaving.gain)
  other.distance = 150
  assert.equal(engineMix(r, 1), null)
  other.distance = 4
  other.finish = 11
  assert.equal(engineMix(r, 1), null)
})

// The driver of tests/champion.mjs: throttle and boost held, fire and shield now and then, no steering.
test('a hands-off ship in a full hangar survives every Circuit round on Easy and places in the top half', () => {
  for (const [i, event] of ROUNDS.entries()) {
    const r = new Race({ ...event, difficulty: 0, seed: i + 1, hull: 2, paint: 2, levels: [3, 3, 3, 3], kit: {} })
    for (let n = 0; n < 40000 && !r.result; n++) {
      const poll = n % 49 === 0
      r.step({ ...go, boost: r.time >= -0.5, fire: poll, guard: poll && r.player.incoming > 0 })
    }
    assert.equal(r.result.retired, false, 'retired in round ' + (i + 1))
    assert.ok(r.rank <= 4, 'round ' + (i + 1) + ' rank ' + r.rank)
    // The browser champion test asserts an exact award, so a ship left to run banks no credits.
    assert.equal(r.result.credits, 0, 'credits in round ' + (i + 1))
  }
})

test('side-by-side ships resolve a wall squeeze without pushing either through the rail', () => {
  for (const dir of [-1, 1]) {
    const r = solo()
    const p = r.player,
      other = r.pilots[1]
    p.lane = dir * r.track.limit(p.hull)
    other.lane = dir * (r.track.limit(other.hull) - 1)
    other.distance = p.distance
    r.step(idle())
    assert.ok(Math.abs(p.lane) <= r.track.limit(p.hull))
    assert.ok(Math.abs(other.lane) <= r.track.limit(other.hull))
    assert.ok(Math.abs(p.lane - other.lane) > 3.98)
    assert.ok(r.events.some(e => e.kind === 'bump'))
  }
})
