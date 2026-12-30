import * as T from 'three'
import type { Pilot } from '../race/pilot.ts'
import { clamp } from '../util.ts'
import { ionTint } from './exhaust.ts'

const SAMPLES = 24
/** Vertices of one ship's two trails. */
const SPAN = SAMPLES * 4

/** The trails of every ship, in one mesh. */
export class WakeField {
  mesh: T.Mesh<T.BufferGeometry, T.ShaderMaterial>
  position: T.BufferAttribute
  uv: T.BufferAttribute
  tone: T.BufferAttribute
  /** Which slots hold anything but zeros. */
  private used: boolean[]
  private dirty: boolean[]

  constructor(ships: number) {
    const geometry = new T.BufferGeometry()
    const attribute = (name: string, width: number) => {
      const a = new T.BufferAttribute(new Float32Array(ships * SPAN * width), width)
      geometry.setAttribute(name, a.setUsage(T.DynamicDrawUsage))
      return a
    }
    this.position = attribute('position', 3)
    this.uv = attribute('uv', 2)
    // Colour and strength of the ship that owns the vertex.
    this.tone = attribute('tone', 4)
    const indices: number[] = []
    for (let ship = 0; ship < ships; ship++)
      for (let i = 0; i < SAMPLES - 1; i++)
        for (const j of [4 * i, 4 * i + 2].map(j => j + ship * SPAN))
          indices.push(j, j + 1, j + 4, j + 4, j + 1, j + 5)
    geometry.setIndex(indices)
    const material = new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      side: T.DoubleSide,
      forceSinglePass: true,
      vertexShader: `
        attribute vec4 tone;
        varying vec2 trail;
        varying vec4 shade;
        void main(){
          trail=uv;
          shade=tone;
          gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        }
      `,
      fragmentShader: `
        varying vec2 trail;
        varying vec4 shade;
        void main(){
          float rim = max(0.,1.-abs(trail.x));
          float a=pow(rim,2.1)*max(0.,1.-trail.y);
          gl_FragColor=vec4(mix(shade.rgb,mix(shade.rgb,vec3(1.),.6),pow(rim,6.))*1.3,a*shade.a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    })
    this.mesh = new T.Mesh(geometry, material)
    this.mesh.frustumCulled = false
    this.mesh.userData.unculled = 'trails lie wherever the ships have been'
    this.mesh.userData.dynamic = true
    this.used = Array(ships).fill(false)
    this.dirty = Array(ships).fill(false)
  }

  wrote(slot: number) {
    this.used[slot] = this.dirty[slot] = true
  }

  hide(slot: number) {
    if (!this.used[slot]) return
    this.used[slot] = false
    this.dirty[slot] = true
    this.position.array.fill(0, slot * SPAN * 3, (slot + 1) * SPAN * 3)
  }

  flush() {
    this.mesh.visible = this.used.includes(true)
    for (const a of [this.position, this.uv, this.tone]) {
      a.clearUpdateRanges()
      this.dirty.forEach((dirty, i) => {
        if (!dirty) return
        a.addUpdateRange(i * SPAN * a.itemSize, SPAN * a.itemSize)
        a.needsUpdate = true
      })
    }
    this.dirty.fill(false)
  }
}

/** Two short ion trails. Retain the actual nacelle positions so steering, banking
 * and bumps remain visible in the wake. */
export class Wake {
  private trail = Array.from({ length: SAMPLES }, () => ({ time: -Infinity, pose: new T.Matrix4() }))
  private tip = new T.Vector3()
  private cursor = 0
  private color = new T.Color()
  private field: WakeField
  private slot: number

  constructor(field: WakeField, slot: number) {
    this.field = field
    this.slot = slot
  }

  tint(color: T.Color) {
    ionTint(color, this.color)
  }

  hide() {
    this.field.hide(this.slot)
  }

  update(p: Pilot, body: T.Object3D, exhausts: number[][], time: number, visible: boolean) {
    if (!visible || p.speed < 48) return this.hide()
    const { uv, position, tone } = this.field
    const boosted = p.boosting || p.padTime > 0
    const life = (p.id ? 0.116 : 0.067) * (boosted ? 1.28 : 1)
    const spread = boosted ? 0.16 : 0.09
    const strength = clamp((p.speed - 48) / 60, 0, 1) * (boosted ? 0.4 : 0.14)
    const { r, g, b } = this.color
    body.updateWorldMatrix(true, false)
    this.cursor = (this.cursor + 1) % SAMPLES
    const head = this.trail[this.cursor]
    head.pose.copy(body.matrixWorld)
    head.time = time
    let count = 0
    for (let i = 0; i < SAMPLES; i++) {
      const sample = this.trail[(this.cursor + SAMPLES - i) % SAMPLES]
      const age = (time - sample.time) / life
      // Avoid connecting separate passes through the camera frustum.
      if (age > 2.4 || (p.recovery && time - sample.time > 2 - p.recovery)) break
      for (let jet = 0; jet < 2; jet++) {
        const [x, y, z] = exhausts[jet]
        for (let edge = 0; edge < 2; edge++) {
          const index = this.slot * SPAN + i * 4 + jet * 2 + edge,
            side = edge * 2 - 1
          const tip = this.tip.set(x + spread * side, y, z + 0.14).applyMatrix4(sample.pose)
          position.setXYZ(index, tip.x, tip.y, tip.z)
          uv.setXY(index, side, age)
          tone.setXYZW(index, r, g, b, strength)
        }
      }
      count++
      if (age > 1) break
    }
    if (count < 2) return this.hide()
    // The unused tail folds onto the last sample, where it covers nothing.
    const last = this.slot * SPAN + (count - 1) * 4
    for (let i = count; i < SAMPLES; i++)
      for (let k = 0; k < 4; k++)
        position.setXYZ(
          this.slot * SPAN + i * 4 + k,
          position.getX(last + (k & 2)),
          position.getY(last + (k & 2)),
          position.getZ(last + (k & 2)),
        )
    this.field.wrote(this.slot)
  }
}
