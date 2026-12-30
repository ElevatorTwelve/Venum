import * as T from 'three'
import { randomSource, wrap } from '../util.ts'
import type { Theme, WeatherKind } from './theme.ts'

// fall and drift are box heights per second; length and slant shape each streak.
const STYLES: Record<WeatherKind, { fall: number; drift: number; dx: number; dy: number; trail: number }> = {
  rain: { fall: 1.12, drift: 0, dx: 0.072, dy: 0.52, trail: 0.008 },
  snow: { fall: 0.09, drift: 0, dx: 0.008, dy: 0.055, trail: 0.002 },
  embers: { fall: -0.14, drift: 0.03, dx: 0.02, dy: -0.09, trail: 0.0016 },
  dust: { fall: 0.03, drift: 0.34, dx: -0.28, dy: 0.02, trail: 0.003 },
  spores: { fall: -0.025, drift: 0.015, dx: 0.035, dy: 0.035, trail: 0.0006 },
  none: { fall: 0, drift: 0, dx: 0, dy: 0, trail: 0 },
}

/** Particles live in a box carried by the camera, so they read the same when it is inverted. */
export class Weather {
  private lines: T.LineSegments<T.BufferGeometry, T.LineBasicMaterial>
  private data: Float32Array
  private starts: Float32Array
  private style: (typeof STYLES)[WeatherKind]
  private travel = 0

  constructor(scene: T.Scene, { kind, color, opacity, count }: Theme['weather']) {
    const random = randomSource(975)
    this.style = STYLES[kind]
    this.data = new Float32Array(count * 6)
    this.starts = Float32Array.from({ length: count * 3 }, () => random())
    const geo = new T.BufferGeometry()
    geo.setAttribute('position', new T.BufferAttribute(this.data, 3))
    this.lines = new T.LineSegments(
      geo,
      new T.LineBasicMaterial({
        color,
        transparent: true,
        opacity,
        depthWrite: false,
        blending: T.AdditiveBlending,
      }),
    )
    this.lines.frustumCulled = false
    this.lines.userData.unculled = 'carried by the camera'
    this.lines.visible = count > 0
    scene.add(this.lines)
  }

  set visible(shown: boolean) {
    this.lines.visible = shown && this.data.length > 0
  }

  update(camera: T.Camera, t: number, speed: number, dt: number) {
    if (!this.lines.visible) return
    // Integrate distance so drops don't jump backwards under braking.
    this.travel = wrap(this.travel + dt * (speed * 0.51 + 3), 64)
    const a = this.data
    const { fall, drift, dx, dy, trail } = this.style
    for (let i = 0; i < this.starts.length; i += 3) {
      const x = this.starts[i],
        y = this.starts[i + 1],
        z = this.starts[i + 2]
      const j = i * 2
      a[j] = (wrap(x + t * drift, 1) - 0.5) * 53
      a[j + 1] = (wrap(y - t * fall, 1) - 0.5) * 24
      a[j + 2] = -wrap(z * 64 - this.travel, 64) - 1.8
      a[j + 3] = a[j] + dx
      a[j + 4] = a[j + 1] - dy
      a[j + 5] = a[j + 2] + speed * trail
    }
    this.lines.geometry.attributes.position.needsUpdate = true
    this.lines.position.copy(camera.position)
    this.lines.quaternion.copy(camera.quaternion)
  }
}
