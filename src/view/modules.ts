/* Modules of the asset kit placed by the hundred: one instanced mesh for each of their materials. */
import * as T from 'three'
import type { Assets } from './assets.ts'

export type Placing = {
  /** Metres beyond which the light `name_far` form stands in. */
  far?: number
  /** Metres beyond which a module with no light form is left out, as on the low setting. */
  within?: number
  /** Which of the module's meshes to draw, by material name. */
  keep?: (material: string) => boolean
  /** Replace a material, as to animate its lights. */
  swap?: (material: T.Material) => T.Material
  /** Replace a mesh's geometry, as to show other lettering. */
  shape?: (geometry: T.BufferGeometry, material: string) => T.BufferGeometry
}

export function modules(
  parent: T.Object3D,
  assets: Assets,
  name: string,
  at: T.Matrix4[],
  { far, within, keep, swap, shape }: Placing = {},
) {
  const made: T.InstancedMesh[] = []
  if (!at.length) return made
  const add = (source: string, band?: [number, number]) =>
    assets.model(source).traverse(o => {
      if (!(o instanceof T.Mesh) || (keep && !keep(o.material.name))) return
      const geometry = shape ? shape(o.geometry, o.material.name) : o.geometry
      const mesh = new T.InstancedMesh(geometry, swap ? swap(o.material) : o.material, at.length)
      at.forEach((m, i) => mesh.setMatrixAt(i, m))
      // Visibility draws each instance in one of the two forms, by its distance from the eye.
      if (band) mesh.userData.band = band
      parent.add(mesh)
      made.push(mesh)
    })
  if (within) add(name, [0, within])
  else if (!far) add(name)
  else {
    add(name, [0, far])
    add(name + '_far', [far, Infinity])
  }
  return made
}

/** A transform turned `yaw` about the vertical, scaled and then moved. */
export const stand = (at: { x: number; y: number; z: number }, yaw: number, x = 1, y = x, z = x) =>
  new T.Matrix4()
    .makeRotationY(yaw)
    .scale(new T.Vector3(x, y, z))
    .setPosition(at.x, at.y, at.z)

/** The turn that points a module's face (+Z) back at what comes along `forward`. */
export const facing = (forward: { x: number; z: number }) => Math.atan2(-forward.x, -forward.z)

/**
 * The sign atlas holds four hoardings side by side. A copy of a module's signs that shows
 * hoarding `n` where the model shows the first.
 */
export function hoarding(n: number) {
  return (geometry: T.BufferGeometry, material: string) => {
    if (material !== 'hb_signs' || !n || !geometry.getAttribute('uv')) return geometry
    const copy = geometry.clone()
    copy.userData = {}
    const uv = copy.getAttribute('uv')
    for (let i = 0; i < uv.count; i++) {
      const u = uv.getX(i),
        v = uv.getY(i)
      if (u > 0.499 && u < 0.751 && v > -0.001 && v < 0.126) uv.setXY(i, u + (n % 2) * 0.25, v + (n > 1 ? 0.125 : 0))
    }
    return copy
  }
}
