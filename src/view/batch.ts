/* Instanced placing along the road, used by the engine's track and by every world. */
import * as T from 'three'
import type { Frame } from '../race/track.ts'
import { basis } from './assets.ts'

export function batch(
  parent: T.Object3D,
  geometry: T.BufferGeometry,
  material: T.Material,
  transforms: T.Matrix4[],
) {
  if (!transforms.length) return
  const obj = new T.InstancedMesh(geometry, material, transforms.length)
  transforms.forEach((m, i) => obj.setMatrixAt(i, m))
  parent.add(obj)
  return obj
}

export function transform(f: Frame, lane: number, height: number, x = 1, y = 1, z = 1) {
  return basis(f)
    .scale(new T.Vector3(x, y, z))
    .setPosition(f.point(lane, height))
}
