// The opening cinematics: their limits, that they resolve on their tracks, and where the camera goes.
import assert from 'node:assert/strict'
import test from 'node:test'
import * as T from 'three'
import { Race, STEP } from '../src/race/race.ts'
import { ROUTES, reversible } from '../src/race/track.ts'
import { backup, freshProfile, readProfile, restore } from '../src/race/progress.ts'
import { CINEMATICS } from '../src/view/cinematics.ts'
import { Cinematic, duration, ROLL_UP, stage, timeline } from '../src/view/director.ts'
import { CameraRig } from '../src/view/rig.ts'

const race = (track, reverse = false, seed = 2) =>
  new Race({ track, reverse, hull: track % 3, paint: 0, levels: [0, 0, 0, 0], laps: 2, difficulty: 1, seed })

const everyEvent = ROUTES.flatMap((_, id) => (reversible(id) ? [[id, false], [id, true]] : [[id, false]]))

test('every track has its own cinematic within the shot and time limits', () => {
  assert.equal(ROUTES.length, 12)
  assert.deepEqual(Object.keys(CINEMATICS).sort(), ROUTES.map(r => r.world).sort())
  for (const [world, shots] of Object.entries(CINEMATICS)) {
    assert.ok(shots.length >= 3 && shots.length <= 5, world + ' shots ' + shots.length)
    for (const shot of shots) assert.ok(shot.secs >= 3 && shot.secs <= 5, world + ' shot of ' + shot.secs)
    assert.ok(duration(shots) <= 15, world + ' runs ' + duration(shots))
    assert.equal(shots.at(-1).to, 'race', world + ' ends on the grid')
    assert.ok(shots.slice(0, -1).every(s => s.to !== 'race'))
  }
  assert.equal(new Set(Object.values(CINEMATICS).map(s => JSON.stringify(s))).size, 12)
})

test('the timeline gives each shot its span and holds the last frame after the end', () => {
  const shots = [{ secs: 3 }, { secs: 4 }, { secs: 5 }]
  assert.deepEqual(timeline(shots, 0), { index: 0, u: 0, done: false })
  assert.deepEqual(timeline(shots, 1.5), { index: 0, u: 0.5, done: false })
  assert.deepEqual(timeline(shots, 3), { index: 1, u: 0, done: false })
  assert.deepEqual(timeline(shots, 9.5), { index: 2, u: 0.5, done: false })
  assert.deepEqual(timeline(shots, 12), { index: 2, u: 1, done: true })
  assert.deepEqual(timeline(shots, 99), { index: 2, u: 1, done: true })
  assert.equal(duration(shots), 12)
})

test('ships roll up to their slots and are parked by the end, without moving the sim grid', () => {
  for (const [track, reverse] of everyEvent) {
    const r = race(track, reverse)
    const grid = JSON.stringify(r.pilots.map(p => [p.distance, p.lane]))
    const total = duration(CINEMATICS[r.track.world])
    for (const p of r.pilots) {
      let last = -Infinity
      for (let t = 0; t <= total; t += 0.1) {
        const at = stage(p, t, total)
        assert.ok(at.distance >= last && at.distance <= p.distance, 'rolls forward only')
        assert.ok(p.distance - at.distance <= ROLL_UP * 1.3 + 1e-6)
        last = at.distance
      }
      const end = stage(p, total, total)
      assert.ok(Math.abs(end.distance - p.distance) < 1e-9 && Math.abs(end.lane - p.lane) < 1e-9)
      assert.equal(end.speed, 0)
    }
    // Nothing on the approach to roll through.
    const tail = r.track.length - ROLL_UP * 1.3 - 40
    assert.ok(!r.track.gaps.some(g => g.branch < 0 && g.to > tail), 'gap before the grid')
    assert.ok(!r.track.obstacles.some(o => o.branch < 0 && o.at > tail), 'obstacle before the grid')
    assert.equal(JSON.stringify(r.pilots.map(p => [p.distance, p.lane])), grid)
  }
})

test('every anchor resolves on its track, and callouts name what is there', () => {
  for (const [track, reverse] of everyEvent) {
    const r = race(track, reverse)
    const cine = new Cinematic(r)
    for (let t = 0; t <= cine.total; t += 0.25) {
      cine.t = t
      const pose = cine.sample({ camera: 'Chase' }, 16 / 9, 0)
      assert.ok([...pose.position.toArray(), ...pose.quaternion.toArray(), pose.fov].every(Number.isFinite))
      assert.equal(typeof cine.callout, 'string')
    }
  }
  const anchor = { of: 'loop', lane: 0, up: 4 }
  const view = { eye: anchor, look: anchor, fov: 60 }
  const broken = new Cinematic(race(0), [{ secs: 3, from: view, to: view }])
  assert.throws(() => broken.sample({ camera: 'Chase' }, 1.6, 0), /No loop 0 on harbor/)
})

/** Whether a point is inside the deck or rails of any road, or close above the deck. */
function inRoad(track, at) {
  const offset = new T.Vector3()
  const roads = [
    [track.frames, track.route.halfWidth, -1],
    ...track.branches.map((b, i) => [b.frames, b.halfWidth, i]),
  ]
  for (const [frames, width, branch] of roads)
    for (const [i, f] of frames.entries()) {
      offset.subVectors(at, f.pos)
      if (offset.lengthSq() > 900 || Math.abs(offset.dot(f.forward)) > 1.2) continue
      if (branch < 0 && track.inGap(i * (track.length / frames.length))) continue
      const lane = Math.abs(offset.dot(f.right)),
        up = offset.dot(f.up)
      const deck = lane < width - 0.8 && up > -2.4 && up < 0.8
      const rail = lane >= width - 0.8 && lane < width + 1.6 && up > -2.4 && up < 2.2
      if (deck || rail) return { branch, i, lane, up }
    }
  return null
}

test('no camera path passes through the road, the rails or a ship', () => {
  for (const [track, reverse] of everyEvent)
    for (const seed of [2, 7, 19])
      for (const view of ['Chase', 'Pod']) {
        const r = race(track, reverse, seed)
        const cine = new Cinematic(r)
        const ship = new T.Vector3()
        const steps = Math.ceil(cine.total * 24)
        for (let i = 0; i <= steps; i++) {
          cine.t = (cine.total * i) / steps
          const { position } = cine.sample({ camera: view }, 16 / 9, 0)
          const where = `${r.track.world}${reverse ? ' reversed' : ''} ${view} seed ${seed} at ${cine.t.toFixed(2)} s`
          // The pod race camera itself sits inside the ship, and the path stops short of it.
          assert.deepEqual(inRoad(r.track, position), null, where)
          for (const [n, at] of cine.ships.entries()) {
            const f = r.track.at(at.distance)
            f.point(at.lane, 1.46, ship)
            // The pod view ends in the player's seat, which it enters from above the canopy.
            if (view === 'Pod' && n === 0 && position.distanceTo(ship) <= 2.6)
              assert.ok(ship.subVectors(position, ship).dot(f.up) > 0.6, where + ': inside the hull')
            else
              assert.ok(position.distanceTo(ship) > 2.6, `${where}: ${position.distanceTo(ship)} from ship ${n}`)
          }
        }
      }
})

test('the last shot keeps the player in view and hands over to the race camera', () => {
  for (const [track, reverse] of everyEvent) {
    const r = race(track, reverse)
    const cine = new Cinematic(r)
    const camera = new T.PerspectiveCamera(60, 16 / 9, 0.4, 3200)
    const ship = new T.Vector3()
    const last = cine.shots.at(-1)
    for (let t = cine.total - last.secs; t < cine.total; t += 0.1) {
      cine.t = t
      cine.frame(camera, { camera: 'Chase' }, 0)
      r.track.at(cine.ships[0].distance).point(cine.ships[0].lane, 1.46, ship)
      ship.project(camera)
      assert.ok(
        Math.abs(ship.x) < 0.95 && Math.abs(ship.y) < 0.95 && ship.z < 1,
        `${r.track.world} at ${t.toFixed(1)}: ${ship.x.toFixed(2)}, ${ship.y.toFixed(2)}`,
      )
    }
    cine.t = cine.total
    cine.frame(camera, { camera: 'Chase' }, 0)
    const eye = new T.PerspectiveCamera(60, 16 / 9)
    new CameraRig().update(eye, r.track, r.player, { camera: 'Chase', shake: 0.5 }, 0, 0)
    assert.ok(camera.position.distanceTo(eye.position) < 1e-6, r.track.world + ' position')
    assert.ok(camera.quaternion.angleTo(eye.quaternion) < 1e-4, r.track.world + ' aim')
    assert.ok(Math.abs(camera.fov - eye.fov) < 1e-9)
    // The pod view arrives in the pod, with no cut.
    cine.frame(camera, { camera: 'Pod' }, 0)
    new CameraRig().update(eye, r.track, r.player, { camera: 'Pod', shake: 0.5 }, 0, 0)
    assert.ok(camera.position.distanceTo(eye.position) < 1e-6, r.track.world + ' pod position')
    assert.ok(camera.quaternion.angleTo(eye.quaternion) < 1e-4, r.track.world + ' pod aim')
    assert.equal(r.time, -3)
  }
})

/** How many ships are in frame, in front of the camera and near enough to make out. */
function inFrame(cine, camera) {
  const at = new T.Vector3()
  return cine.ships.filter(s => {
    cine.race.track.at(s.distance).point(s.lane, 1.46, at)
    if (at.distanceTo(camera.position) > 150) return false
    at.project(camera)
    return Math.abs(at.x) < 0.95 && Math.abs(at.y) < 0.95 && at.z > -1 && at.z < 1
  }).length
}

test('every cinematic shows the field rolling up before its last shot, forward and reverse', () => {
  for (const [track, reverse] of everyEvent) {
    const r = race(track, reverse)
    const cine = new Cinematic(r)
    const camera = new T.PerspectiveCamera(60, 16 / 9, 0.4, 3200)
    const name = r.track.world + (reverse ? ' reversed' : '')
    let start = 0
    const shares = cine.shots.map(shot => {
      let seen = 0,
        field = 0
      for (let i = 0; i < 40; i++) {
        cine.t = start + (shot.secs * (i + 0.5)) / 40
        cine.frame(camera, { camera: 'Chase' }, 0)
        const n = inFrame(cine, camera)
        seen += Number(n > 0)
        field += Number(n >= 4)
      }
      start += shot.secs
      return { seen: seen / 40, field: field / 40 }
    })
    assert.ok(shares.filter(s => s.seen >= 0.4).length >= 2, name + ' ' + shares.map(s => s.seen))
    // The shot before the last is of the pack, still under way.
    assert.ok(shares.slice(0, -1).some(s => s.field >= 0.6), name + ' never shows the pack')
    const rolling = cine.total - cine.shots.at(-1).secs - 1.5
    assert.ok(stage(r.player, rolling, cine.total).speed > 3, name + ' is parked')
  }
})

test('no two worlds end on the same move', () => {
  const last = Object.values(CINEMATICS).map(shots => shots.at(-1))
  assert.equal(new Set(last.map(s => JSON.stringify([s.from.eye, s.via]))).size, 12)
})

test('the sim waits: the countdown is unchanged by a cinematic', () => {
  const r = race(3)
  const cine = new Cinematic(r)
  while (!cine.done) {
    cine.t += 0.05
    cine.sample({ camera: 'Chase' }, 1.6, 0)
  }
  assert.equal(r.time, -3)
  r.step(r.player.input)
  assert.ok(Math.abs(r.time - (-3 + STEP)) < 1e-9)
})

test('the option defaults on, survives a save and is filled into saves from before it', () => {
  const p = freshProfile()
  assert.equal(p.options.cinematics, true)
  p.options.cinematics = false
  assert.equal(readProfile(JSON.stringify(p)).options.cinematics, false)
  assert.deepEqual(restore(backup(p)), p)
  const old = JSON.parse(backup(freshProfile()))
  delete old.profile.options.cinematics
  assert.equal(readProfile(JSON.stringify(old.profile)).options.cinematics, true)
  assert.deepEqual(restore(JSON.stringify(old)), freshProfile())
  old.profile.options.cinematics = 'yes'
  assert.equal(restore(JSON.stringify(old)), null)
})
