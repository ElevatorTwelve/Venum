/*
 * Lights the world with the storm, off one clock (clock.ts): `flash` is the world's hook for the
 * engine's lights, and `director` stands each bolt on a rod in view with a lamp on its tip.
 */
import * as T from 'three'
import { env } from '../../shading.ts'
import type { Lamp } from '../../lights.ts'
import type { Flash, SceneContext } from '../types.ts'
import { bolt } from './bolts.ts'
import { heartBurst, pulse, SCRIPT, strike } from './clock.ts'
import { BOLT } from './weather.ts'

/** Which way the eye looks, level: the flash on the ship comes from behind it. */
const ahead = new T.Vector3(0, 0, -1)

export function flash(time: number, _eye: T.Vector3, out: Flash) {
  const { n, since, spire } = strike(time)
  const power = Math.min(1, Math.max(heartBurst(time), spire ? 0 : 0.7 * pulse(since)))
  if (power < 0.01) return
  // The script's third burst falls with the field on the grid and the eye close on the ship:
  // at half strength, or the hull flares white against a scene that has not.
  const grid = time >= SCRIPT[2] && time < SCRIPT[2] + 1.4
  out.power = (grid ? 4 : 8) * power
  out.ambient = 1.3 * power
  out.color.set(0xc9c4ff)
  // Behind and to one side by turns, well up.
  const side = n % 2 ? 0.75 : -0.75
  out.from.set(-ahead.x - ahead.z * side, 0.8, -ahead.z + ahead.x * side).normalize()
}

export function director({ scene, lamps, random }: SceneContext, spire: T.Vector3[], rods: T.Vector3[]) {
  const small = bolt(random, 150),
    great = bolt(random, 240)
  scene.add(small.mesh, great.mesh)
  const lamp: Lamp = { x: 0, y: -999, z: 0, ex: 0, ey: 0, ez: 0, reach: 60, r: 0, g: 0, b: 0 }
  lamps?.add(lamp)
  const target = new T.Vector3(),
    way = new T.Vector3()
  const at = new T.Vector3(Infinity, 0, 0)
  const tint = new T.Color().setRGB(...BOLT)
  let chosen = -2

  /** The tip to strike: the spire on its turn, else the best placed rod ahead. */
  const choose = (n: number, onSpire: boolean, eye: T.Vector3) => {
    const score = (p: T.Vector3) => {
      way.subVectors(p, eye).setY(0)
      const far = way.length()
      const facing = way.dot(ahead) / Math.max(1, far)
      return (facing > 0.82 ? 0 : 2000) + (far < 130 ? 1500 : 0) + far
    }
    // The spire: by turns the insulator of its ring nearest the eye, and its crown.
    if (onSpire) target.copy(n % 6 ? spire[0] : spire.slice(1).reduce((best, p) => (p.distanceToSquared(eye) < best.distanceToSquared(eye) ? p : best)))
    else target.copy(rods.reduce((best, p) => (score(p) < score(best) ? p : best), rods[0]))
  }

  small.mesh.onBeforeRender = (_renderer, _scene, camera) => {
    const time = env.time.value
    camera.getWorldDirection(way)
    if (way.x * way.x + way.z * way.z > 0.04) ahead.set(way.x, 0, way.z).normalize()
    const { n, since, spire: onSpire } = strike(time)
    if (n >= 0 && (n !== chosen || at.distanceToSquared(camera.position) > 150 ** 2)) {
      chosen = n
      at.copy(camera.position)
      choose(n, onSpire, camera.position)
    }
    const bright = n < 0 ? 0 : pulse(since)
    const live = onSpire ? great : small,
      idle = onSpire ? small : great
    idle.uniforms.glow.value = 0
    live.uniforms.glow.value = bright
    live.uniforms.tip.value.copy(target)
    lamp.x = target.x
    lamp.y = target.y
    lamp.z = target.z
    lamp.r = tint.r * 90 * bright
    lamp.g = tint.g * 90 * bright
    lamp.b = tint.b * 90 * bright

  }
}
