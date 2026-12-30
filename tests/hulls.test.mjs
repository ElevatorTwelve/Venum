// The game draws front sides only, so a face wound inside out leaves a hole that shows whatever lies
// behind it: a recess shades as pale mottled grey. Each level of each hull is drawn into a depth
// buffer from a ring of outside viewpoints, and the nearest surface must nearly never be a back face.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { HULLS } from '../src/race/catalog.ts'

// Sound hulls sit under 0.2 %: slivers, seen through the open backs of the exhaust slots and where
// a thin section such as the Kestrel's needle tip crosses itself. A single duct wound the wrong way
// costs about 0.25 %.
const LIMIT = 0.0025
const SIZE = 320
const REACH = 3.7 // half the width of the view, in metres: clear of a hull from any angle
const ELEVATIONS = [-60, -25, 0, 15, 35, 65, 89]
const AZIMUTHS = 16

async function load(file) {
  const bytes = await readFile(file)
  const data = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
  return (await new GLTFLoader().parseAsync(data, '')).scene
}

/** World space corners of every triangle, nine numbers each. */
function triangles(root) {
  const out = []
  const v = new Vector3()
  root.updateWorldMatrix(true, true)
  root.traverse(o => {
    if (!o.isMesh) return
    const { index, attributes } = o.geometry
    for (let i = 0; i < index.count; i++) {
      v.fromBufferAttribute(attributes.position, index.getX(i)).applyMatrix4(o.matrixWorld)
      out.push(v.x, v.y, v.z)
    }
  })
  return new Float64Array(out)
}

/** The share of covered pixels, over all views, whose nearest triangle faces away. */
function backShare(corners) {
  const depth = new Float64Array(SIZE * SIZE)
  const away = new Uint8Array(SIZE * SIZE)
  const screen = new Float64Array(corners.length)
  const scale = SIZE / (2 * REACH)
  let covered = 0
  let back = 0
  for (const elevation of ELEVATIONS)
    for (let k = 0; k < AZIMUTHS; k++) {
      const el = (elevation * Math.PI) / 180
      const az = (k * 2 * Math.PI) / AZIMUTHS + 0.01
      // Orthographic axes: right, up and toward the viewer.
      const toward = new Vector3(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az))
      const right = new Vector3(0, 1, 0).cross(toward).normalize()
      const up = toward.clone().cross(right)
      for (let i = 0; i < corners.length; i += 3) {
        const x = corners[i]
        const y = corners[i + 1]
        const z = corners[i + 2]
        screen[i] = (x * right.x + y * right.y + z * right.z + REACH) * scale
        screen[i + 1] = (x * up.x + y * up.y + z * up.z + REACH) * scale
        screen[i + 2] = x * toward.x + y * toward.y + z * toward.z
      }
      depth.fill(-Infinity)
      for (let i = 0; i < screen.length; i += 9) {
        const [ax, ay, az_, bx, by, bz, cx, cy, cz] = screen.subarray(i, i + 9)
        const area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay)
        if (area === 0) continue
        const left = Math.max(0, Math.ceil(Math.min(ax, bx, cx) - 0.5))
        const end = Math.min(SIZE - 1, Math.floor(Math.max(ax, bx, cx) - 0.5))
        const low = Math.max(0, Math.ceil(Math.min(ay, by, cy) - 0.5))
        const high = Math.min(SIZE - 1, Math.floor(Math.max(ay, by, cy) - 0.5))
        for (let row = low; row <= high; row++)
          for (let col = left; col <= end; col++) {
            const px = col + 0.5 - ax
            const py = row + 0.5 - ay
            const u = (px * (cy - ay) - (cx - ax) * py) / area
            const v = ((bx - ax) * py - px * (by - ay)) / area
            if (u < 0 || v < 0 || u + v > 1) continue
            const d = az_ + (bz - az_) * u + (cz - az_) * v
            const at = row * SIZE + col
            if (d <= depth[at]) continue
            depth[at] = d
            away[at] = area < 0 ? 1 : 0
          }
      }
      for (let at = 0; at < depth.length; at++)
        if (depth[at] > -Infinity) {
          covered++
          back += away[at]
        }
    }
  return back / covered
}

for (const hull of HULLS)
  test(`the ${hull.name} shows no inside-out faces at any level of detail`, async t => {
    const scene = await load(`assets/ships/${hull.name.toLowerCase()}.glb`)
    for (const lod of [0, 1, 2]) {
      const name = `${hull.name}_L${lod}`
      const share = backShare(triangles(scene.getObjectByName(name)))
      const report = `${name}: ${(share * 100).toFixed(3)} % of the first surfaces seen are back faces`
      t.diagnostic(report)
      assert.ok(share < LIMIT, report)
    }
  })
