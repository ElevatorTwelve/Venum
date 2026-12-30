// No world's scenery may stand in the volume the ships fly through: the deck's width, from 0.3 to
// 6 m above it, on the main line and every branch, in both directions. See clearance.mjs.
import assert from 'node:assert/strict'
import test from 'node:test'
import * as T from 'three'
import { reversible, ROUTES, Track } from '../src/race/track.ts'
import { clearance, describe, probe, summary } from './clearance.mjs'

/**
 * Intrusions that stood when the check was written: metres of road, and the highest point inside
 * the volume. A world may only improve on its line; once clean, take its line out.
 */
const KNOWN = {
}

for (let id = 0; id < ROUTES.length; id++)
  for (const reverse of reversible(id) ? [false, true] : [false]) {
    const name = ROUTES[id].world + (reverse ? ' reverse' : '')
    test(name + ': its scenery keeps the racing deck clear', async t => {
      const { metres, depth, runs } = await clearance(t, id, reverse)
      const known = KNOWN[name] ?? { metres: 0, depth: 0 }
      const report = `${metres} m of road intruded on, to ${depth} m\n` + runs.map(describe).join('\n')
      assert.ok(metres <= known.metres && depth <= known.depth, report)
      if (metres) t.diagnostic(`KNOWN ${name}: ${metres} m, to ${depth} m`)
      if (metres < known.metres) t.diagnostic(`${name} has improved: lower its line in KNOWN`)
    })
  }

test('the clearance check finds what is in the way, and only that', () => {
  const track = new Track(0)
  const f = track.at(600)
  const look = (height, size, lane = 0, change = () => {}) => {
    const scene = new T.Scene()
    const mesh = new T.Mesh(new T.BoxGeometry(...size), new T.MeshStandardMaterial())
    mesh.position.copy(f.point(lane, height))
    mesh.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(f.right, f.up, f.forward.clone().negate()))
    change(mesh)
    scene.add(mesh)
    return summary(probe(track, scene))
  }
  // A thin post between two cross sections, a beam, and what reaches in from beside the road.
  assert.ok(look(2, [0.2, 3, 0.2], 3.3).metres > 0)
  assert.equal(look(5.5, [30, 0.4, 1]).depth, 5.7)
  assert.ok(look(1, [2, 1, 1], track.route.halfWidth).metres > 0)
  // Beside the deck, under it, on it as paint, and a roof far overhead.
  assert.equal(look(2, [2, 1, 1], track.route.halfWidth + 1.2).metres, 0)
  assert.equal(look(-3, [20, 2, 20]).metres, 0)
  assert.equal(look(0.1, [20, 0.1, 20]).metres, 0)
  assert.equal(look(14, [30, 1, 40]).metres, 0)
  // Marked as cover, or flown through.
  assert.equal(look(3, [2, 2, 2], 0, m => (m.userData.cover = true)).metres, 0)
  assert.equal(look(3, [2, 2, 2], 0, m => (m.material.transparent = true)).metres, 0)
})

test('the clearance check finds a deck that the ground has swallowed', () => {
  const track = new Track(0)
  const from = 500,
    to = 700
  // Ground that climbs through the deck, then stands 20 m over it, then falls away again.
  const rise = d => Math.min(20, Math.max(-4, Math.min(d - from, to - d) - 4))
  const points = [],
    index = []
  for (let i = 0, d = from - 10; d <= to + 10; i++, d += 4) {
    const f = track.at(d)
    for (const lane of [-30, 30]) points.push(...f.point(lane, rise(d)).toArray())
    if (i) index.push(2 * i - 2, 2 * i - 1, 2 * i, 2 * i, 2 * i - 1, 2 * i + 1)
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(points, 3))
  g.setIndex(index)
  const scene = new T.Scene()
  scene.add(new T.Mesh(g, new T.MeshStandardMaterial()))
  const { metres, depth, runs } = summary(probe(track, scene))
  assert.ok(metres > 180 && metres <= 205, 'metres ' + metres)
  assert.ok(depth > 18, 'depth ' + depth)
  assert.equal(runs.length, 1)
})
