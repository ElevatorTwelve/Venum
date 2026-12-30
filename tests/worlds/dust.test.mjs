// Redwall's own expectations: the land is cut to the banked deck, and never comes up through a road.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ROUTES } from '../../src/race/routes.ts'
import { Track } from '../../src/race/track.ts'
import { ground } from '../../src/view/worlds/dust/ground.ts'

test('the land stays under every road, across its full width and round every bank', () => {
  const track = new Track(ROUTES.findIndex(r => r.world === 'dust'))
  const height = ground(track)
  const faults = []
  const run = (from, to, branch, half) => {
    for (let d = from; d < to; d += 2) {
      if (track.inGap(d, branch)) continue
      const f = track.at(d, undefined, branch)
      // Left edge, centre, right edge and between, and a metre past each edge.
      for (const share of [-1, -0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75, 1]) {
        const p = f.point(share * half, 0)
        const over = height(p.x, p.z) - p.y
        if (over > -0.3) faults.push(`branch ${branch} d ${d.toFixed(0)} lane ${(share * half).toFixed(1)}: ${over.toFixed(2)} m`)
      }
      for (const side of [-1, 1]) {
        const edge = f.point(side * half, 0)
        const p = f.point(side * (half + 1), 0)
        const over = height(p.x, p.z) - edge.y
        if (over > -0.3) faults.push(`branch ${branch} d ${d.toFixed(0)} beside ${side}: ${over.toFixed(2)} m`)
      }
    }
  }
  run(0, track.length, -1, track.route.halfWidth)
  track.branches.forEach((b, i) => run(b.from, b.to, i, b.halfWidth))
  assert.equal(faults.length, 0, faults.length + ' places\n' + faults.slice(0, 40).join('\n'))
})
