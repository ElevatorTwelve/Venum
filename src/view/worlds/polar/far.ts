/*
 * What the station has strung out in the dark, too far to light anything: the masts up
 * the Horn's ridges with the hut under its summit, and a beacon on the odd peak of the ring. One
 * mesh of thin boxes, coloured at its corners.
 */
import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Track } from '../../../race/track.ts'
import { HORN } from './places.ts'

const LED: [number, number, number] = [0.9, 1.5, 2.3]
const DIM: [number, number, number] = [0.25, 0.45, 0.85]
const RED: [number, number, number] = [3, 0.12, 0.06]

export function distant(scene: T.Object3D, track: Track, horn: T.Mesh | undefined, level: number) {
  if (!horn) return
  const parts: T.BufferGeometry[] = []
  /** A bar from `a` to `b`, `thick` metres. */
  const bar = (a: T.Vector3, b: T.Vector3, thick: number, colour: [number, number, number]) => {
    const long = a.distanceTo(b)
    const box = new T.BoxGeometry(thick, thick, long)
    box.lookAt(b.clone().sub(a))
    box.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2)
    box.deleteAttribute('uv')
    box.deleteAttribute('normal')
    const n = box.getAttribute('position').count
    const tint = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) tint.set(colour, i * 3)
    box.setAttribute('color', new T.BufferAttribute(tint, 3))
    parts.push(box)
  }
  horn.updateMatrixWorld(true)
  const ray = new T.Raycaster()
  const down = new T.Vector3(0, -1, 0)
  const from = new T.Vector3()
  const ground = (x: number, z: number) => {
    ray.set(from.set(x, level + 2000, z), down)
    return ray.intersectObject(horn)[0]?.point.y ?? level
  }
  // The course lies north-west of the Horn: its two ridge lines of masts face that way.
  const summit = new T.Vector3(HORN.x, 0, HORN.z)
  const toward = new T.Vector3(track.at(0).pos.x - HORN.x, 0, track.at(0).pos.z - HORN.z).normalize()
  const across = new T.Vector3(-toward.z, 0, toward.x)
  for (const [swing, reach, masts] of [[0.75, 340, 14], [-0.6, 300, 10]]) {
    const foot = summit.clone().addScaledVector(toward, reach).addScaledVector(across, reach * swing)
    for (let i = 0; i < masts; i++) {
      const p = foot.clone().lerp(summit, (i / masts) * 0.94)
      p.y = ground(p.x, p.z) - 3
      const top = p.clone().setY(p.y + 19)
      bar(p, top, 2.2, i % 3 ? DIM : LED)
      bar(top, top.clone().setY(top.y + 3), 3.4, i % 3 ? LED : RED)
    }
  }
  // The hut under the summit: three floors of light on a shelf.
  const hut = summit.clone().addScaledVector(toward, 95)
  hut.y = ground(hut.x, hut.z) + 6
  for (const [up, half] of [[0, 34], [11, 28], [22, 16]]) {
    const a = hut.clone().addScaledVector(across, -half).setY(hut.y + up),
      b = hut.clone().addScaledVector(across, half).setY(hut.y + up)
    bar(a, b, 2.4, up ? DIM : LED)
    for (const end of [a, b]) bar(end, end.clone().setY(end.y + 11), 1.6, DIM)
  }
  bar(new T.Vector3(HORN.x, level + HORN.tall - 40, HORN.z), new T.Vector3(HORN.x, level + HORN.tall + 26, HORN.z), 3, RED)

  const geometry = mergeGeometries(parts)!
  for (const part of parts) part.dispose()
  geometry.computeBoundingSphere()
  const material = new T.MeshBasicMaterial({ vertexColors: true })
  material.userData.flat = true
  const mesh = new T.Mesh(geometry, material)
  mesh.name = 'po_far'
  scene.add(mesh)
}
