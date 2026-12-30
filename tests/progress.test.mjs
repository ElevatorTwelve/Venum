import test from 'node:test'
import assert from 'node:assert/strict'
import { Race } from '../src/race/race.ts'
import { specs, COSTS, ROUNDS } from '../src/race/catalog.ts'
import {
  award,
  backup,
  restore,
  bestKey,
  cupOver,
  freshProfile,
  readProfile,
  round,
  standings,
  upgrade,
} from '../src/race/progress.ts'
import { drive } from '../tools/balance.mjs'
import { formatTime } from '../src/util.ts'

const first = [0, 1, 2, 3, 4, 5, 6, 7],
  second = [1, 0, 2, 3, 4, 5, 6, 7]
const result = (order, time = 42) => ({ order, times: [], laps: [time] })
const start = format => ({ difficulty: 0, format, results: [], series: 0 })
const save = p => readProfile(JSON.stringify(p))

test('new pilots cannot overspend, upgrades apply to all hulls and max tiers are enforced', () => {
  const p = freshProfile()
  assert.equal(upgrade(p, 0), false)
  assert.equal(upgrade(p, -1), false)
  const baseline = [0, 1, 2].map(id => specs(id, p.levels))
  p.points = 4 * COSTS.reduce((a, b) => a + b)
  for (let i = 0; i < 4; i++) {
    for (const cost of COSTS) {
      const before = p.points
      assert.ok(upgrade(p, i))
      assert.equal(p.points, before - cost)
    }
    assert.equal(upgrade(p, i), false)
  }
  assert.equal(p.points, 0)
  for (let i = 0; i < 3; i++) {
    const stats = specs(i, p.levels)
    for (const key of Object.keys(stats)) assert.ok(stats[key] > baseline[i][key])
  }
  assert.deepEqual(save(p), p)
})

test('points, wins and personal bests are per finish, directional and safe to reload', () => {
  const p = freshProfile()
  const a = award(p, result(first), p.event, false)
  assert.ok(a.record && a.amount >= 110)
  assert.equal(p.points, a.amount)
  assert.equal(p.wins, 1)
  const b = award(p, result(second, 48), p.event, false)
  assert.equal(b.record, false)
  assert.equal(p.best[bestKey(p.event)], 42)
  p.event.reverse = true
  award(p, result([...first].reverse(), 56), p.event, false)
  assert.equal(p.races, 3)
  assert.equal(p.wins, 1)
  assert.equal(p.best[bestKey(p.event)], 56)
  assert.ok(p.points > a.amount + b.amount)
  p.options.camera = 'Pod'
  p.options.music = 0
  p.options.quality = 'High'
  p.hull = 2
  p.paints[2] = 3
  assert.deepEqual(save(p), p)
  assert.equal(formatTime(119.9999), '2:00.000')
})

test('incomplete or damaged storage cannot inject invalid indices or negative balances', () => {
  assert.deepEqual(readProfile('bad json'), freshProfile())
  assert.deepEqual(readProfile('null'), freshProfile())
  const p = readProfile(
    JSON.stringify({
      hull: 6,
      paints: [100, 1, 2],
      levels: [3, 4, 5, -1],
      points: -4,
      best: ['42', 43],
      options: { music: 777, quality: 'nonsense' },
      cup: { difficulty: 0, format: 'Points', results: [[1, 1, 1, 1, 1, 1, 1, 1]] },
    }),
  )
  assert.equal(p.hull, 0)
  assert.deepEqual(p.paints, [0, 1, 2])
  assert.deepEqual(p.levels, [3, 0, 0, 0])
  assert.equal(p.points, 0)
  assert.equal(p.options.music, 100)
  assert.equal(p.options.quality, 'Auto')
  assert.equal(p.cup, null)
  assert.deepEqual(p.best.slice(0, 2), [0, 43])
})

test('a nine-round Grand Prix can be reloaded after every round and awards the title exactly once', () => {
  let p = freshProfile()
  p.cup = start('Points')
  for (let i = 0; i < 9; i++) {
    const event = round(p.cup)
    assert.deepEqual(event, { ...ROUNDS[i], difficulty: 0 })
    assert.equal(cupOver(p.cup), false)
    const r = new Race({ ...event, hull: p.hull, paint: 0, levels: p.levels, seed: i + 80 })
    let input
    for (let n = 0; n < 24000 && !r.result; n++) {
      if (n % 10 === 0) input = drive(r, 2)
      r.step(input)
    }
    assert.ok(r.result)
    const earned = award(p, r.result, event, true)
    assert.equal(earned.trophy, i === 8)
    assert.equal(p.cup.results.length, i + 1)
    const rows = standings(p.cup)
    assert.equal(
      rows.reduce((a, b) => a + b.points, 0),
      58 * (i + 1),
    )
    assert.equal(
      rows.reduce((a, b) => a + b.wins, 0),
      i + 1,
    )
    p = save(p)
    if (p.points >= 60) upgrade(p, i % 4)
  }
  assert.equal(cupOver(p.cup), true)
  assert.equal(standings(p.cup)[0].id, 0)
  assert.equal(p.trophies, 1)
  award(p, result(second), p.event, false)
  assert.equal(p.cup.results.length, 9)
  assert.equal(p.trophies, 1)
})

test('best of nine clinches after five wins or resolves a split field at the ninth finish', () => {
  for (const winner of [first, second]) {
    const p = freshProfile()
    p.cup = start('Majority')
    for (let i = 0; i < 5; i++) {
      assert.equal(cupOver(p.cup), false)
      award(p, result(winner), round(p.cup), true)
    }
    assert.equal(cupOver(p.cup), true)
    assert.equal(p.trophies, winner[0] === 0 ? 1 : 0)
    assert.equal(standings(save(p).cup)[0].id, winner[0])
  }
  const split = start('Majority')
  split.results = [first, second, first, second, first, second, first, second, [2, 0, 1, 3, 4, 5, 6, 7]]
  assert.equal(cupOver(split), true)
  assert.equal(standings(split)[0].id, 0)
  const points = start('Points')
  points.results = [first, second]
  assert.equal(standings(points)[0].id, 1)
})

test('portable backup retains the Garage and live season and rejects partial or damaged imports', () => {
  const p = freshProfile()
  p.cup = start('Majority')
  award(p, result(first), round(p.cup), true)
  upgrade(p, 1)
  p.options.camera = 'Pod'
  p.event.laps = 3
  const raw = backup(p)
  assert.deepEqual(restore(raw), p)
  const base = JSON.parse(raw)
  for (const bad of [
    '{}',
    'bad JSON',
    raw.slice(0, -1),
    raw + ' '.repeat(65536),
    JSON.stringify({ ...base, version: 'wrong' }),
  ]) {
    assert.equal(restore(bad), null)
  }
  for (const patch of [
    { hull: 5 },
    { points: -2 },
    { paints: [] },
    { options: null },
    { levels: [4, 0, 0, 0] },
    { cup: { ...p.cup, results: [[1, 1, 2]] } },
    { wins: 42 },
    { event: { ...p.event, laps: '3' } },
  ]) {
    assert.equal(restore(JSON.stringify({ ...base, profile: { ...p, ...patch } })), null)
  }
  assert.deepEqual(restore(raw), p)
})

test('a retirement pays last place for the laps it covered, and still counts as a race', () => {
  const p = freshProfile()
  p.cup = start('Points')
  const out = { order: [1, 2, 3, 4, 5, 6, 7, 0], times: [], laps: [], retired: true }
  const earned = award(p, out, p.event, true)
  assert.equal(earned.record, false)
  assert.equal(earned.amount, 0)
  assert.equal(p.points, 0)
  assert.equal(p.races, 1)
  assert.equal(p.cup.results.length, 1)
  assert.deepEqual(p.best, freshProfile().best)
  assert.ok(p.best.every(Number.isFinite))
  // A lap that was finished before the retirement still counts, and pays its share.
  const half = award(p, { ...out, laps: [51] }, p.event, false)
  assert.equal(half.record, true)
  assert.equal(half.amount, Math.round((25 + 10 * p.event.laps) / 2) + 15)
  assert.equal(save(p).best[bestKey(p.event)], 51)
  // Road credits already collected are kept.
  assert.equal(award(p, { ...out, credits: 20 }, p.event, false).amount, 20)
})

test('a backup cannot own what its race count never opened, or run cheats it never found', () => {
  const p = freshProfile()
  Object.assign(p, { races: 3, unlocks: ['drift', 'ghost', 'neon'] })
  assert.deepEqual(restore(backup(p)), p)
  p.unlocks.push('laser')
  assert.equal(restore(backup(p)), null)
  p.races = 4
  assert.deepEqual(restore(backup(p)), p)

  p.cheats = { found: false, lives: true, shield: true, gun: true, gum: true }
  for (const loaded of [save(p), restore(backup(p))]) assert.deepEqual(loaded.cheats, freshProfile().cheats)
  p.cheats.found = true
  assert.deepEqual(restore(backup(p)).cheats, p.cheats)
})

test('lap records cover twelve circuits, and saves made with three still load and restore', () => {
  const p = freshProfile()
  p.event.track = 3
  award(p, result(first), p.event, false)
  assert.equal(save(p).best[6], 42)
  assert.equal(save(p).event.track, 3)
  const old = { ...p, event: { ...p.event, track: 1 }, best: [41, 0, 0, 0, 0, 43] }
  for (const loaded of [save(old), restore(backup(old))]) {
    assert.deepEqual(loaded.best, [...old.best, ...Array(18).fill(0)])
  }
})
