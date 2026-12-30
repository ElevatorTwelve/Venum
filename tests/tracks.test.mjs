import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { Race, STEP } from '../src/race/race.ts'
import { NOSE, ROUTES, Track, reversible } from '../src/race/track.ts'
import { drift, idle, slideCap } from '../src/race/pilot.ts'
import { HULLS, PILOTS } from '../src/race/catalog.ts'
import { drive } from '../tools/balance.mjs'
import { clamp } from '../src/util.ts'

const config = {
  track: 3,
  reverse: false,
  laps: 2,
  difficulty: 1,
  seed: 5,
  hull: 0,
  paint: 0,
  levels: [0, 0, 0, 0],
}
const go = { ...idle(), throttle: 1 }
const kit = drift => ({ drift, laser: true, gun: true, mine: true })
const added = ROUTES.map((_, id) => id).filter(id => id >= 3)

/** A race past its countdown with the rivals parked far behind. */
function solo(options = {}) {
  const r = new Race({ ...config, ...options })
  for (let i = 0; i < 360; i++) r.step(idle())
  for (const p of r.pilots.slice(1)) {
    p.reaction = 1e9
    p.distance = -1500
  }
  r.events.length = 0
  return r
}
function place(r, distance, lane = 0, speed = 100) {
  Object.assign(r.player, { distance, lane, speed, lateral: 0, steering: 0, energy: 0 })
  return r.player
}
/** Steering that holds a lane, allowing for the corner slide. */
function hold(r, lane) {
  const p = r.player
  const slide = drift(p, r.track.turn(p.distance, p.branch), 1, slideCap(r.track)) * (p.drifting ? 0.2 : 1)
  return { ...go, steer: clamp(((lane - p.lane) * 3 - p.lateral * 0.41 - slide) / 21, -1, 1) }
}
/** The lane that takes a fork: hold the exit lane, then steer out into the wedge before the nose. */
function exitLane(track, b, d) {
  const edge = track.route.halfWidth
  return track.gap(d, b.from) > 0 ? b.side * (edge - 3) : b.join
}
function until(r, done, input = () => go) {
  let n = 0
  while (!done() && n++ < 6000) r.step(typeof input === 'function' ? input() : input)
  assert.ok(done(), 'condition was never reached')
  return n * STEP
}

test('the original three circuits keep their exact frames and generated pads', () => {
  const expected = [
    [0, false, 3079.4791327647918, 1540, 14, 'aaf7e13802842d0a'],
    [0, true, 3079.479132764801, 1540, 14, '47d624895715fcab'],
    [1, false, 3565.284155214572, 1783, 16, '9c6772e2ad3700c8'],
    [1, true, 3565.2841552145687, 1783, 16, '5cb4bb8975c3e7da'],
    [2, false, 3574.7377330710024, 1788, 18, '50ab6b357ad9dc20'],
    [2, true, 3574.737733071011, 1788, 18, '1cfc653866cb9269'],
  ]
  for (const [id, reverse, length, frames, pads, digest] of expected) {
    const t = new Track(id, reverse)
    const h = createHash('sha256')
    for (const f of t.frames) {
      const vectors = [f.pos, f.forward, f.right, f.up].map(v => v.toArray())
      h.update(JSON.stringify([...vectors, f.turn, f.bank]))
    }
    // Power and credit pads and the repair strip are later additions, laid on top.
    const generated = t.pads.filter(p => p.kind === 'boost' || p.kind === 'nova')
    h.update(JSON.stringify(generated.map(p => [p.at, p.lane, p.kind])))
    assert.deepEqual([t.length, t.frames.length, generated.length], [length, frames, pads])
    assert.equal(h.digest('hex').slice(0, 16), digest)
    assert.ok(reversible(id))
    assert.equal(t.branches.length + t.gaps.length + t.obstacles.length, 0)
    const count = kind => t.pads.filter(p => p.kind === kind).length
    assert.ok(count('power') >= 2 && count('power') <= 3 && count('credit') >= 1 && count('credit') <= 2)
    assert.deepEqual(t.zones, [
      { from: 40, to: 160, lane0: 5, lane1: ROUTES[id].halfWidth, kind: 'repair', branch: -1 },
    ])
  }
})

test('no two pads on any circuit, in either direction, can be taken in one pass', () => {
  for (const id of ROUTES.keys()) {
    for (const reverse of reversible(id) ? [false, true] : [false]) {
      const t = new Track(id, reverse)
      for (const [i, a] of t.pads.entries()) {
        for (const b of t.pads.slice(i + 1)) {
          // Arrows in one row are one station: a ship that clips two gets one of them.
          const row = a.kind === 'boost' && b.kind === 'boost' && a.at === b.at
          const near = Math.abs(t.gap(a.at, b.at)) < 12 && Math.abs(a.lane - b.lane) <= 6.8
          assert.ok(row || a.branch !== b.branch || !near, `${id} ${reverse} pads at ${a.at} and ${b.at}`)
        }
      }
    }
  }
  const r = solo()
  const row = r.track.pads.find(p => p.at === 2730 && p.lane === 0)
  const p = place(r, row.at - 0.5, 3)
  r.step(go)
  assert.equal(r.events.filter(e => e.kind === 'boost').length, 1)
  assert.ok(p.energy < 14)
})

// Every circuit after the first three has to pass these, whatever it contains.
for (const id of added) {
  const route = ROUTES[id]
  const name = id + ' ' + route.name

  test(name + ': closed, orthonormal and continuous on every road', () => {
    const t = new Track(id)
    assert.ok(t.length > 3000 && t.length < 4600, 'length ' + t.length)
    assert.ok(route.oneWay && !reversible(id) && route.world)
    assert.ok(t.at(t.length).pos.distanceTo(t.at(0).pos) < 0.001)
    const roads = [t.frames, ...t.branches.map(b => b.frames)]
    for (const [road, frames] of roads.entries()) {
      frames.forEach((f, i) => {
        for (const v of [f.forward, f.right, f.up]) assert.ok(Math.abs(v.length() - 1) < 1e-6)
        assert.ok(Math.abs(f.right.dot(f.forward)) < 1e-4 && Math.abs(f.up.dot(f.forward)) < 1e-4)
        const next = frames[road ? Math.min(i + 1, frames.length - 1) : (i + 1) % frames.length]
        const where = ' on road ' + (road - 1) + ' frame ' + i
        assert.ok(f.up.dot(next.up) > 0.99, 'up jumps' + where)
        assert.ok(f.right.dot(next.right) > 0.99, 'right jumps' + where)
        assert.ok(f.forward.dot(next.forward) > 0.98, 'forward jumps' + where)
        assert.ok(f.pos.distanceTo(next.pos) < 2.2)
      })
    }
    for (const [i, b] of t.branches.entries()) {
      const gain = (b.to - b.from) / b.length
      assert.ok(b.to - b.from < t.length / 2 && gain > 0.75 && gain < 1.6, 'branch ' + i + ' gains ' + gain)
      for (const [end, d] of [
        [0, b.from],
        [b.frames.length - 1, b.to - 1e-6],
      ]) {
        const main = t.at(d)
        const start = main.point(b.side * (route.halfWidth - b.halfWidth))
        assert.ok(b.frames[end].pos.distanceTo(start) < 0.5, 'branch ' + i + ' end is loose')
        assert.ok(b.frames[end].forward.dot(main.forward) > 0.99)
        assert.ok(b.frames[end].up.dot(main.up) > 0.99)
      }
      // Once the roads have parted they stay apart, or one passes well under the other.
      for (let d = b.from + b.peel; d <= b.to - b.peel; d += 2) {
        const f = t.at(d, undefined, i)
        assert.ok(
          t.frames.every(
            m =>
              f.pos.distanceTo(m.pos) > route.halfWidth + b.halfWidth || Math.abs(f.pos.y - m.pos.y) > 7,
          ),
          'branch ' + i + ' runs into the main line at ' + Math.round(d),
        )
      }
    }
  })

  test(name + ': the road never runs through itself', () => {
    const t = new Track(id)
    const n = t.frames.length
    const step = t.length / n
    for (let i = 0; i < n; i += 2) {
      for (let j = i + 2; j < n; j += 2) {
        if (Math.abs(t.gap(i * step, j * step)) < route.halfWidth * 4) continue
        const a = t.frames[i].pos,
          b = t.frames[j].pos
        assert.ok(
          a.distanceTo(b) >= route.halfWidth * 2 || Math.abs(a.y - b.y) >= 12,
          'roads overlap at ' + Math.round(i * step) + ' and ' + Math.round(j * step),
        )
      }
    }
  })

  test(name + ': features are ordered, inside the lap and on the road', () => {
    const t = new Track(id)
    const inside = r => r.from >= 0 && r.from < r.to && r.to < t.length
    const ranges = [
      ...t.gaps,
      ...t.zones,
      ...t.branches,
      ...(route.loops ?? []),
      ...(route.rolls ?? []),
    ]
    assert.ok(ranges.every(inside))
    assert.ok((route.rolls ?? []).every(r => Number.isInteger(r.turns) && r.turns))
    assert.ok(t.zones.some(z => z.kind === 'repair' && z.branch < 0 && z.from > 0 && z.to <= 200))
    for (const z of t.zones) assert.ok(z.lane0 < z.lane1)
    for (const item of [...t.pads, ...t.obstacles, ...t.gaps, ...t.zones]) {
      const b = t.branches[item.branch]
      const from = item.at ?? item.from,
        to = item.at ?? item.to
      assert.ok(from > 0 && to < t.length)
      if (b) assert.ok(from > b.from && to < b.to, 'branch feature outside its branch at ' + from)
    }
    const width = branch => t.branches[branch]?.halfWidth ?? route.halfWidth
    for (const p of t.pads) assert.ok(Math.abs(p.lane) <= width(p.branch) - 1.5, 'pad at ' + p.at)
    for (const o of t.obstacles) {
      assert.ok(Math.abs(o.lane) + (o.sway ?? 0) <= width(o.branch), 'obstacle at ' + o.at)
      // The widest ship can always get by on one side.
      const span = Math.max(...HULLS.map(h => h.span))
      assert.ok(width(o.branch) + Math.abs(o.lane) - o.radius > span + 1)
      assert.ok(!t.inGap(o.at, o.branch))
    }
    for (const item of [...t.pads, ...t.obstacles, ...t.gaps, ...t.zones]) {
      const b = t.branches[item.branch]
      if (b) assert.ok((item.at ?? item.from) > b.split && (item.at ?? item.to) < b.merge, 'before the nose')
    }
    for (const b of t.branches) {
      const clear = [
        ...t.gaps.filter(g => g.branch < 0),
        ...(route.loops ?? []),
        ...(route.rolls ?? []),
      ]
      assert.ok(clear.every(r => r.to < b.from || r.from > b.to), 'branch overlaps a gap, loop or roll')
    }
    for (const g of t.gaps.filter(g => g.need)) {
      const cue = p => p.kind === 'boost' && p.branch === g.branch && p.at < g.from && p.at > g.from - 150
      assert.ok(t.pads.some(cue), 'no boost pad ahead of the gap at ' + g.from)
      assert.ok(!t.surface(g.from + 1, g.branch) && t.surface(g.from - 1, g.branch))
    }
  })

  test(name + ': a full race finishes with eight times on every difficulty', () => {
    for (const difficulty of [0, 1, 2]) {
      const r = new Race({ ...config, track: id, laps: 1, difficulty, seed: difficulty + 1 })
      let input
      for (let n = 0; n < 30000 && !r.result && !r.failed; n++) {
        if (n % 10 === 0) input = drive(r, 2)
        r.step(input)
        for (const p of r.pilots) {
          const [left, right] = r.track.bounds(p.hull, p.distance, p.branch)
          // A ship is moved after it is clamped, so a narrowing wedge can leave it a hand over.
          assert.ok(p.lane >= left - 0.5 && p.lane <= right + 0.5, 'lane ' + p.lane + ' at ' + p.distance)
          assert.ok(p.integrity >= 0 && p.integrity <= 100)
        }
      }
      assert.equal(r.failed, '')
      assert.ok(r.result)
      assert.ok(r.result.times.every(t => t > 17 && t < 200))
      assert.equal(new Set(r.result.order).size, PILOTS.length)
      // Falling is a rare rival mistake, not a feature of the circuit.
      assert.ok(r.result.falls <= 3, 'falls ' + r.result.falls)
    }
  })
}

test('the demo circuit turns the road upside down in a loop and a corkscrew', () => {
  const t = new Track(3)
  for (const range of [ROUTES[3].loops[0], ROUTES[3].rolls[0]]) {
    assert.ok(t.frames.some((f, i) => t.within(range, (i * t.length) / t.frames.length) && f.up.y < -0.8))
    assert.ok(t.at(range.from - 2).up.y > 0.95 && t.at(range.to + 2).up.y > 0.95)
  }
  assert.ok(t.obstacles.length >= 4 && t.obstacles.some(o => o.sway))
  assert.ok(t.zones.some(z => z.kind === 'slick'))
  assert.ok(t.gaps.some(g => !g.need) && t.gaps.some(g => g.need))
  assert.ok(t.branches.some(b => b.secret) && t.branches.some(b => !b.secret))
  const o = t.obstacles.find(o => o.sway)
  assert.notEqual(t.obstacleLane(o, 1), t.obstacleLane(o, 2))
})

test('no two off-world circuits open the same way', () => {
  // Over the first 500 m: height, heading and roll every 50 m, and which side the repairs are on.
  const openings = added.map(id => {
    const t = new Track(id)
    const frames = Array.from({ length: 11 }, (_, i) => t.at(i * 50))
    const zone = t.zones.find(z => z.kind === 'repair' && z.branch < 0)
    return {
      height: frames.map(f => f.pos.y - frames[0].pos.y),
      heading: frames.map(f => Math.atan2(f.forward.x, -f.forward.z)),
      roll: frames.map(f => f.up.y),
      side: Math.sign(zone.lane0 + zone.lane1),
      // A narrow strip beside the wall, like a pit lane.
      pit: zone.lane1 - zone.lane0 < 5,
      from: zone.from,
    }
  })
  const apart = (a, b) => Math.max(...a.map((v, i) => Math.abs(v - b[i])))
  for (const [i, a] of openings.entries()) {
    assert.ok(a.from >= 40 && a.from <= 200)
    for (const [j, b] of openings.entries()) {
      if (j <= i) continue
      const shape = apart(a.height, b.height) > 5 || apart(a.heading, b.heading) > 0.25 || apart(a.roll, b.roll) > 0.5
      assert.ok(shape, `tracks ${added[i]} and ${added[j]} open with the same road`)
    }
  }
  assert.ok(openings.some(o => o.side < 0) && openings.some(o => o.side > 0) && openings.some(o => o.pit))
  // The grid and the launch are on a straight.
  for (const id of added) {
    const t = new Track(id)
    for (let d = -35; d <= 55; d += 5) assert.ok(Math.abs(t.at(d).forward.x) < 0.1, id + ' bends at ' + d)
  }
})

test('a required gap ends the player’s race without thrust and is cleared with it', () => {
  const r = solo()
  const gap = r.track.gaps.find(g => g.need)
  const p = place(r, gap.from - 1, 7, 100)
  r.step(go)
  r.step(go)
  assert.ok(p.falling > 0)
  assert.equal(r.failed, '')
  until(r, () => r.failed)
  assert.equal(r.failed, 'fall')
  assert.ok(p.air < -15)
  assert.equal(r.events.filter(e => e.kind === 'fall').length, 1)
  const stopped = [r.time, p.distance]
  r.step(go)
  assert.deepEqual([r.time, p.distance], stopped)

  // Pad thrust alone is only enough with Easy's assist.
  for (const thrust of ['boost', 'pad', 'speed']) {
    const r = solo({ difficulty: thrust === 'pad' ? 0 : 1 })
    const p = place(r, gap.from - 1, 7, thrust === 'speed' ? gap.need + 3 : 100)
    if (thrust === 'boost') p.energy = 80
    if (thrust === 'pad') p.padTime = 1
    r.step({ ...go, boost: thrust === 'boost' })
    r.step({ ...go, boost: thrust === 'boost' })
    assert.ok(p.jump >= 0, thrust)
    r.step(go)
    assert.ok(p.air > 0)
    until(r, () => p.jump < 0)
    assert.equal(r.failed, '')
    assert.equal(p.air, 0)
    assert.ok(r.events.some(e => e.kind === 'land'))
  }
})

test('a free ramp carries every ship, and a fallen rival is put back past the gap', () => {
  const r = solo()
  const ramp = r.track.gaps.find(g => !g.need)
  const p = place(r, ramp.from - 1, 3, 50)
  until(r, () => p.distance > ramp.to + 2)
  assert.equal(r.failed, '')
  assert.ok(r.events.some(e => e.kind === 'air'))

  const gap = r.track.gaps.find(g => g.need)
  const rival = r.pilots[1]
  Object.assign(rival, { distance: gap.from - 1, speed: 80 })
  r.step(go)
  r.step(go)
  assert.ok(rival.falling > 0)
  until(r, () => !rival.falling, idle())
  assert.ok(rival.distance > gap.to && rival.distance < gap.to + 10)
  assert.ok(rival.speed < 45)
  assert.equal(r.failed, '')
})

test('forks are entered through the wedge, keep the ship in place and merge back', () => {
  for (const [index, branch] of new Track(3).branches.entries()) {
    const r = solo()
    const edge = ROUTES[3].halfWidth
    const p = place(r, branch.from - 20, branch.side * (edge - 2))
    const world = () => r.track.at(p.distance, undefined, p.branch).point(p.lane)
    let last = world()
    const follow = () => {
      const next = world()
      // Any remapping of the lane has to leave the ship where it was.
      assert.ok(next.distanceTo(last) < 2.5, 'ship jumped ' + next.distanceTo(last))
      last = next
      return hold(r, p.branch < 0 ? exitLane(r.track, branch, p.distance) : 0)
    }
    until(r, () => p.branch === index, follow)
    assert.ok(Math.abs(p.distance - branch.split) < 3)
    until(r, () => p.branch < 0, follow)
    assert.ok(p.distance >= branch.merge && p.distance < branch.merge + 3)
    assert.equal(r.events.some(e => e.kind === 'rail'), false)

    const outside = solo()
    const other = place(outside, branch.from - 1, branch.side * (edge - 1.5))
    until(
      outside,
      () => other.distance > branch.split + 5,
      () => hold(outside, branch.side * (edge - 1.8)),
    )
    assert.equal(other.branch, -1)
    if (branch.secret) {
      const rival = outside.pilots[1]
      Object.assign(rival, { distance: branch.split - 1, lane: branch.join, speed: 90 })
      for (let i = 0; i < 20; i++) outside.step(go)
      assert.equal(rival.branch, -1)
    }
  }
})

test('ships on different roads do not lock on, draft or collide', () => {
  const r = solo()
  const p = place(r, 1900, 0, 60)
  const rival = r.pilots[1]
  Object.assign(rival, { distance: 1903, lane: 0, speed: 60 })
  p.branch = 0
  r.step(go)
  assert.equal(p.target, -1)
  const touched = () => r.events.some(e => e.kind === 'bump' && !e.from)
  assert.ok(!touched())
  rival.branch = 0
  rival.distance = p.distance + 3
  r.step(go)
  assert.ok(touched())
  assert.equal(p.integrity, 98)
})

test('the hidden cut is much faster than the main line', () => {
  const secret = new Track(3).branches.find(b => b.secret)
  const times = [false, true].map(enter => {
    const r = solo()
    const p = place(r, secret.from - 40, enter ? secret.side * 11 : 0)
    const time = until(
      r,
      () => p.distance > secret.to + 40,
      () => hold(r, !enter || p.branch >= 0 || p.distance > secret.split ? 0 : exitLane(r.track, secret, p.distance)),
    )
    assert.equal(r.events.some(e => e.kind === 'rail'), false)
    return time
  })
  assert.ok(times[1] < times[0] - 0.7, String(times))
})

test('the repair strip restores the hull at a cost in speed, and slick road blunts steering', () => {
  const r = solo()
  const p = place(r, 39, 8, 105)
  p.integrity = 40
  until(
    r,
    () => p.distance > 160,
    () => hold(r, 8),
  )
  assert.ok(p.integrity > 75 && p.energy > 12)
  assert.ok(p.speed < 100, 'speed ' + p.speed)
  assert.equal(r.events.filter(e => e.kind === 'repair').length, 1)

  const slick = r.track.zones.find(z => z.kind === 'slick')
  const lateral = [0, 8].map(lane => {
    const r = solo()
    const p = place(r, slick.from + 20, lane)
    for (let i = 0; i < 12; i++) r.step({ ...go, steer: -1 })
    return Math.abs(p.lateral)
  })
  assert.ok(lateral[0] < lateral[1] * 0.75, String(lateral))
})

test('obstacles, rails and weapons wear the hull until the ship has to rebuild', () => {
  const r = solo()
  const o = r.track.obstacles.find(o => !o.sway && o.branch < 0)
  const p = place(r, o.at - 0.5, o.lane)
  r.step(go)
  assert.equal(p.integrity, 80)
  assert.ok(p.speed < 63)
  assert.ok(r.events.some(e => e.kind === 'crash' && r.track.obstacles[e.value].at === o.at))

  p.integrity = 2
  place(r, 200, r.track.limit(p.hull), 90)
  p.lateral = 20
  p.wallTimer = 0
  r.step(go)
  assert.ok(p.wrecked > 0)
  assert.equal(r.wrecks, 1)
  assert.ok(r.events.some(e => e.kind === 'wreck'))
  const distance = p.distance
  for (let i = 0; i < 240; i++) r.step(go)
  assert.equal(p.distance, distance)
  until(r, () => !p.wrecked)
  assert.equal(p.integrity, 100)
  assert.ok(p.speed > 15 && p.speed < 25)
})

test('braking without steering is unchanged, and a held drift pays a short boost on release', () => {
  const straight = [true, false].map(on => {
    const r = solo({ kit: kit(on) })
    const p = place(r, 1300, 0, 100)
    for (let i = 0; i < 90; i++) r.step({ ...go, brake: 1 })
    return [p.distance, p.speed, p.lane]
  })
  assert.deepEqual(straight[0], straight[1])

  const r = solo()
  const p = place(r, 1060, 0, 100)
  for (let i = 0; i < 100; i++) r.step({ ...go, brake: 1, steer: 0.6 })
  assert.ok(p.drifting > 0 && p.slip > 0.2 && p.driftCharge > 0.8)
  assert.ok(p.speed > 90)
  r.step(go)
  assert.ok(p.padTime > 0.5 && p.padTime <= 2.2)
  assert.equal(p.driftCharge, 0)
  assert.ok(r.events.some(e => e.kind === 'drift' && e.value > 0.8))
})

test('drifting the hairpins is clearly quicker than braking for them', () => {
  // Brake above a chosen speed while the road is tight. Only the drifting driver keeps the wheel in.
  const pass = (track, from, to, on, above, brake) => {
    const r = solo({ track, kit: kit(on) })
    const p = place(r, from, 0, 100)
    return until(
      r,
      () => p.distance > to,
      () => {
        const now = r.track.turn(p.distance)
        const ahead = r.track.turn(p.distance + 30)
        const input = hold(r, Math.abs(ahead) > 0.008 ? Math.sign(ahead) * 5 : 0)
        if (Math.abs(now) > 0.01 && p.speed > above) {
          input.brake = brake
          if (on && p.lane * Math.sign(now) < 6)
            input.steer = Math.sign(now) * Math.max(0.4, input.steer * Math.sign(now))
        }
        return input
      },
    )
  }
  // Two hairpin passages on each drift circuit, with the margin that has to be won on each.
  for (const [track, from, to, margin] of [
    [3, 1000, 1320, 0.18],
    [3, 1540, 1960, 0.18],
    [4, 670, 920, 0.18],
    [4, 900, 1150, 0.18],
    [6, 210, 470, 0.18],
    [6, 2070, 2450, 0.15],
    [9, 450, 720, 0.15],
    [9, 920, 1190, 0.15],
  ]) {
    const drifting = pass(track, from, to, true, 46, 0.5)
    const braking = [65, 75, 82, 90, 200].map(above => pass(track, from, to, false, above, 1))
    const where = 'track ' + track + ' at ' + from + ': ' + drifting + ' vs ' + braking
    assert.ok(drifting < Math.min(...braking) - margin, where)
  }
})

test('feathering brake and steer on a straight earns nothing over holding the throttle', () => {
  // Half a second of drift, then release, for twenty seconds on a road with no bends.
  const average = (brake, off) => {
    const r = solo({ track: 2 })
    r.track.turn = () => 0
    r.track.pads.length = 0
    r.track.zones.length = 0
    const p = place(r, 10, 0, 100)
    for (let n = 0; n < 20 / STEP; n++) {
      const on = brake && (n * STEP) % (0.5 + off) < 0.5
      p.energy = 0
      r.step({
        ...go,
        throttle: on ? 1 - brake : 1,
        brake: on ? brake : 0,
        steer: on ? (p.lane > 0 ? -0.4 : 0.4) : clamp(-p.lane * 0.3 - p.lateral * 0.1, -1, 1),
      })
      assert.equal(p.driftCharge, 0)
    }
    assert.equal(r.events.filter(e => e.kind === 'drift').length, 0)
    return (p.distance - 10) / 20
  }
  const plain = average(0, 0.3)
  for (const brake of [0.31, 1]) {
    for (const off of [0.3, 0.4]) assert.ok(average(brake, off) <= plain, brake + ' ' + off)
  }
})

test('a surge needs a corner steered into, scales with the brake and then has to cool down', () => {
  const charge = (brake, steer) => {
    const r = solo()
    const p = place(r, 1060, 0, 100)
    for (let i = 0; i < 40; i++) r.step({ ...go, throttle: 1 - brake, brake, steer })
    return { r, p, gained: p.driftCharge }
  }
  assert.ok(charge(1, 0.6).gained > charge(0.31, 0.6).gained)
  assert.equal(charge(0.5, -0.6).gained, 0)

  const { r, p } = charge(0.5, 0.6)
  r.step(go)
  assert.equal(r.events.filter(e => e.kind === 'drift').length, 1)
  const again = () => {
    place(r, 1060, 0, 100)
    r.step({ ...go, brake: 0.5, steer: 0.6 })
    return p.driftCharge
  }
  for (let i = 0; i < 1.4 / STEP; i++) r.step(go)
  assert.equal(again(), 0)
  r.step(go)
  for (let i = 0; i < 0.2 / STEP; i++) r.step(go)
  assert.ok(again() > 0)
})

test('over a two-lap race, drifting pays on the drift circuits', () => {
  // One driver per style: [brake above this speed, pedal, when the bend is this tight, seen this far ahead,
  // release at this charge]. The rivals are parked, so only the lap time is compared.
  const time = (track, on, [above, brake, tight, look, release]) => {
    const r = new Race({ ...config, track, seed: 1, kit: kit(on) })
    r.time = 0
    for (const p of r.pilots.slice(1)) p.finish = 1
    // No power cells: what they hand out depends on the second the ship arrives.
    r.track.pads = r.track.pads.filter(pad => pad.kind !== 'power')
    const p = r.player
    for (let n = 0; n < 20000 && !r.result && !r.failed; n++) {
      const input = drive(r, 2)
      const bend = r.track.turn(p.distance + look, p.branch)
      const jump = r.track.gaps.some(g => {
        const ahead = r.track.gap(p.distance, g.from)
        return g.need && ahead > 0 && ahead < 170
      })
      if (!jump && Math.abs(bend) > tight && p.speed > above && (!release || p.driftCharge < release)) {
        Object.assign(input, { brake, throttle: 1 - brake, boost: false })
        if (on && p.lane * Math.sign(bend) < 6) {
          input.steer = Math.sign(bend) * Math.max(0.4, input.steer * Math.sign(bend))
        }
      }
      r.step(input)
    }
    assert.ok(r.result && !r.result.retired)
    return r.time
  }
  // The best drivers found by a wide search without drift, one or two per circuit.
  const steady = [
    [60, 0.31, 0.016, 0],
    [60, 0.31, 0.012, 0],
    [95, 1, 0.02, 15],
    [110, 0.5, 0.005, 8],
    [110, 0.5, 0.016, 8],
    [110, 0.5, 0.016, 15],
    [200, 1, 0.01, 0],
  ]
  for (const [track, drifter, margin] of [
    [3, [46, 0.31, 0.016, 15, 0], 0],
    [4, [46, 1, 0.02, 8, 0], 0.02],
    [6, [46, 0.5, 0.016, 8, 0], 0.04],
    [9, [46, 0.7, 0.016, 15, 0], 0.05],
  ]) {
    const drifting = time(track, true, drifter)
    const best = Math.min(...steady.map(style => time(track, false, style)))
    assert.ok(drifting <= best * (1 - margin), 'track ' + track + ': ' + drifting + ' vs ' + best)
  }
})

test('each completed lap quickens the field, up to three', () => {
  const top = laps => {
    const r = solo({ laps: 5 })
    const p = place(r, 1960, 0, 100)
    p.laps = Array(laps).fill(30)
    p.distance += laps * r.track.length
    for (let i = 0; i < 240; i++) r.step(hold(r, -8))
    return p.speed
  }
  const speeds = [0, 1, 2, 3, 4].map(top)
  assert.ok(speeds[1] > speeds[0] + 2 && speeds[2] > speeds[1] && speeds[3] > speeds[2], String(speeds))
  assert.equal(speeds[4], speeds[3])
})

test('Easy steers calmly and Hard answers at once', () => {
  const [easy, hard] = [0, 2].map(difficulty => {
    const r = solo({ difficulty })
    const p = place(r, 1900, 0, 80)
    for (let i = 0; i < 8; i++) r.step({ ...go, steer: 1 })
    return { steering: p.steering, lane: p.lane }
  })
  assert.ok(hard.steering > easy.steering + 0.08)
  assert.ok(hard.lane > easy.lane * 1.2)
})

test('the demo circuit replays exactly from its seed', () => {
  const run = () => {
    const r = new Race(config)
    let input
    for (let n = 0; n < 30000 && !r.result && !r.failed; n++) {
      if (n % 10 === 0) input = drive(r, 2)
      r.step(input)
    }
    return [r.result, r.pilots.map(p => [p.distance, p.lane, p.branch, p.integrity, p.falls])]
  }
  assert.deepEqual(run(), run())
})

const worlds = ['lava', 'ice', 'storm', 'crystal', 'ocean', 'toxic', 'dust', 'ring', 'void']

test('the nine off-world circuits cover the promised mix of features', () => {
  const tracks = added.map(id => new Track(id))
  assert.equal(ROUTES.length, 12)
  assert.deepEqual(
    tracks.map(t => t.world),
    worlds,
  )
  const count = has => tracks.filter(has).length
  const inverted = t => t.id > 3 && t.frames.some(f => f.up.y < -0.8)
  assert.ok(count(inverted) >= 6)
  assert.ok(count(t => t.gaps.some(g => g.need)) >= 6)
  assert.ok(count(t => t.branches.some(b => b.secret)) >= 5)
  assert.ok(count(t => t.obstacles.some(o => o.sway)) >= 4)
  for (const id of [3, 4, 6, 9]) assert.ok(ROUTES[id].drift, 'drift ' + id)
  for (const t of tracks) {
    const pads = kind => t.pads.filter(p => p.kind === kind).length
    assert.ok(pads('power') >= 2 && pads('power') <= 4, t.id + ' power pads ' + pads('power'))
    assert.ok(pads('credit') && pads('boost') && pads('nova'), 'pads on ' + t.id)
    assert.ok(t.obstacles.length >= 4, 'obstacles on ' + t.id)
    assert.ok(t.gaps.length, 'no jump on ' + t.id)
    assert.ok(
      t.branches.some(b => !b.secret),
      'no open fork on ' + t.id,
    )
  }
})

test('a required gap takes boost on Normal and Hard, even from a dry tank; on Easy the pads do', () => {
  // Full throttle down the middle from before the first cue pad.
  const attempt = (id, gap, difficulty, { boost = false, energy = 0, hull = 0, levels = [0, 0, 0, 0] } = {}) => {
    const r = solo({ track: id, difficulty, hull, levels })
    r.track.obstacles = []
    const p = place(r, gap.from - 300, 0, 200)
    p.speed = p.stats.speed
    p.energy = energy
    p.branch = gap.branch
    until(
      r,
      () => r.failed || p.jump >= 0,
      () => ({ ...hold(r, 0), boost }),
    )
    return r.failed
  }
  for (const id of added) {
    for (const gap of new Track(id).gaps.filter(g => g.need)) {
      const where = id + ' gap at ' + gap.from
      assert.equal(attempt(id, gap, 0), '', where + ' Easy pads')
      for (const difficulty of [1, 2]) {
        for (const hull of [0, 1, 2]) {
          for (const levels of [
            [0, 0, 0, 0],
            [3, 3, 3, 3],
          ]) {
            const what = where + ' on ' + difficulty + ' hull ' + hull + ' level ' + levels[0]
            assert.equal(attempt(id, gap, difficulty, { hull, levels }), 'fall', what + ' without boost')
            // Holding boost on an empty tank: each cue pad refills it.
            assert.equal(attempt(id, gap, difficulty, { hull, levels, boost: true }), '', what + ' dry')
          }
        }
        assert.equal(attempt(id, gap, difficulty, { boost: true, energy: 100 }), '', where + ' full tank')
      }
    }
  }
})

test('rivals save energy for required gaps and rarely fall', () => {
  const falls = [0, 0, 0]
  for (const id of added.filter(id => new Track(id).gaps.some(g => g.need))) {
    for (const difficulty of [0, 1, 2]) {
      for (let seed = 1; seed <= 3; seed++) {
        const r = new Race({ ...config, track: id, laps: 2, difficulty, seed, cheats: { lives: true } })
        let input
        for (let n = 0; n < 40000 && !r.result; n++) {
          if (n % 10 === 0) input = drive(r, 2)
          r.step(input)
          if (r.failed) r.failed = ''
        }
        falls[difficulty] += r.result.falls
      }
    }
  }
  // 21 races of seven rivals on each difficulty.
  assert.ok(falls[0] <= 8 && falls[1] <= 4 && falls[2] <= 4, String(falls))
})

test('rivals take every open fork on Normal', () => {
  for (const id of added) {
    const open = new Track(id).branches.flatMap((b, i) => (b.secret ? [] : [i]))
    const taken = new Set()
    for (let seed = 1; seed <= 4 && open.some(i => !taken.has(i)); seed++) {
      const r = new Race({ ...config, track: id, laps: 1, seed })
      let input
      for (let n = 0; n < 30000 && !r.result && !r.failed; n++) {
        if (n % 10 === 0) input = drive(r, 2)
        r.step(input)
        for (const p of r.pilots.slice(1)) taken.add(p.branch)
      }
    }
    for (const i of open) assert.ok(taken.has(i), 'no rival took branch ' + i + ' of ' + id)
  }
})

test('every hidden branch is quicker than the road it bypasses', () => {
  for (const id of added) {
    for (const [index, b] of new Track(id).branches.entries()) {
      if (!b.secret) continue
      const [main, cut] = [false, true].map(enter => {
        const r = solo({ track: id })
        const p = place(r, b.from - 40, enter ? b.side * (ROUTES[id].halfWidth - 2) : 0, 100)
        let entered = false
        const time = until(
          r,
          () => p.distance > b.to + 40,
          () => {
            entered ||= p.branch === index
            let lane = clamp(r.track.turn(p.distance + 35, p.branch) * 500, -5, 5)
            if (p.branch >= 0) lane = 0
            const ahead = r.track.gap(p.distance, b.split)
            if (enter && p.branch < 0 && ahead > 0 && ahead < 250) lane = exitLane(r.track, b, p.distance)
            // Both drivers steer round whatever stands on their road.
            for (const o of r.track.obstacles) {
              const ahead = r.track.gap(p.distance, o.at)
              if (o.branch !== p.branch || ahead < 0 || ahead > 80) continue
              const at = r.track.obstacleLane(o, r.time + ahead / Math.max(30, p.speed))
              if (Math.abs(lane - at) < o.radius + 3) lane = at + (at > 0 ? -1 : 1) * (o.radius + 3)
            }
            return hold(r, lane)
          },
        )
        assert.equal(entered, enter, id + ' branch ' + index)
        return time
      })
      assert.ok(cut < main - 0.4, id + ' branch ' + index + ': ' + cut + ' vs ' + main)
    }
  }
})

/** Every fork of every circuit. */
const forks = added.flatMap(id => {
  const t = new Track(id)
  return t.branches.map((b, i) => ({ t, b, i, where: id + ' branch ' + i }))
})

test('while two roads overlap, a fork lies exactly on the surface of the main road', () => {
  for (const { t, b, i, where } of forks) {
    const W = t.route.halfWidth
    for (const [from, to] of [
      [b.from, b.split],
      [b.merge, b.to - 0.01],
    ]) {
      for (let d = from; d <= to; d += 2) {
        const main = t.at(d),
          road = t.at(d, undefined, i)
        assert.ok(main.up.angleTo(road.up) < 0.005, where + ' tilts at ' + d)
        for (let lane = -b.halfWidth; lane <= b.halfWidth; lane += b.halfWidth / 4) {
          const point = road.point(lane)
          const offset = point.clone().sub(main.pos)
          const lat = offset.dot(main.right)
          if (Math.abs(lat) > W) continue
          assert.ok(point.distanceTo(main.point(lat)) < 0.01, where + ' leaves the deck at ' + d)
        }
      }
    }
    // By the time the branch takes its own shape, nothing of it is over the main road.
    for (const d of [b.from + b.peel, b.to - b.peel])
      assert.ok(t.offset(b, d) * b.side - b.halfWidth > W + NOSE, where + ' still overlaps at ' + d)
  }
})

test('the wedge is open road: a ship crossing it late takes the road it is on, untouched', () => {
  for (const { t, b, i, where } of forks) {
    if (b.secret && t.id !== 3) continue
    const W = t.route.halfWidth
    // Every lane of the wedge is inside the limits, right up to the nose.
    for (let d = b.from; d < b.split; d += 2) {
      const [left, right] = t.bounds(0, d)
      const far = b.side > 0 ? right : -left
      assert.ok(Math.abs(far - Math.max(t.limit(0), t.offset(b, d) * b.side + t.limit(0, i))) < 1e-9, where)
    }
    // A ship that has made up its mind 60 m out takes the fork without touching anything.
    const early = solo({ track: t.id })
    early.track.obstacles = []
    const taker = place(early, b.split - 60, b.side * (W - 2), 80)
    until(
      early,
      () => taker.distance > b.split + 8,
      () => hold(early, taker.branch >= 0 ? 0 : b.join),
    )
    assert.equal(taker.branch, i, where)
    assert.equal(early.events.some(e => e.kind === 'rail'), false, where + ' hit something')
    // Ten metres out it steers across, from either side. It ends on the road it is drawn over,
    // and is never moved further than a bounce off the cushion.
    for (const [start, goal] of [
      [W - 1.7, b.join * b.side],
      [W + NOSE + 4, W - 6],
    ]) {
      const r = solo({ track: t.id })
      r.track.obstacles = []
      const p = place(r, b.split - 10, b.side * start, 80)
      let last = r.track.at(p.distance).point(p.lane)
      until(
        r,
        () => p.distance > b.split + 8,
        () => {
          const next = r.track.at(p.distance, undefined, p.branch).point(p.lane)
          assert.ok(next.distanceTo(last) < 4, where + ' jumped ' + next.distanceTo(last))
          last = next
          return hold(r, p.branch >= 0 ? 0 : b.side * goal)
        },
      )
      const lane = p.branch >= 0 ? p.lane + r.track.offset(b, p.distance) : p.lane
      assert.equal(p.branch, lane * b.side > W + NOSE / 2 ? i : -1, where + ' at lane ' + lane)
      const [left, right] = r.track.bounds(0, p.distance, p.branch)
      assert.ok(p.lane >= left && p.lane <= right, where)
    }
  }
})

test('a merging wedge closes round a ship without a scrape, and ships in it touch', () => {
  for (const { t, b, i, where } of forks) {
    const r = solo({ track: t.id })
    r.track.obstacles = []
    const p = place(r, b.merge - 20, 0, 100)
    p.branch = i
    // Steering only against the slide of the bends, and off the rail itself.
    until(
      r,
      () => p.distance > b.to + 5,
      () => hold(r, clamp(p.lane, 2 - t.limit(0), t.limit(0) - 2)),
    )
    assert.equal(p.branch, -1, where)
    assert.ok(Math.abs(p.lane) <= t.limit(p.hull) + 0.1, where + ' left outside at ' + p.lane)
    assert.equal(r.events.some(e => e.kind === 'rail'), false, where + ' scraped')

    const two = solo({ track: t.id })
    const me = place(two, b.merge + 4, b.side * t.route.halfWidth, 60)
    const rival = two.pilots[1]
    Object.assign(rival, { distance: me.distance + 1, lane: me.lane + b.side, speed: 60 })
    two.step(go)
    assert.ok(two.events.some(e => e.kind === 'bump'), where + ' ships passed through each other')
  }
})
