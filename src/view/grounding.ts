/*
 * Soft darkness on the road: contact occlusion under ships, obstacles and pads, and on High
 * the ships' sun shadows, cast along the same light as the cached static atlas. Ships are
 * left out of that atlas. These are quads in road space, so they hold on loops and rolls.
 */
import * as T from 'three'
import { Frame } from '../race/track.ts'
import type { Race } from '../race/race.ts'
import { basis } from './assets.ts'
import { env } from './shading.ts'
import { clamp } from '../util.ts'

type Caster = { root: T.Object3D; body: T.Object3D; at: { distance: number; lane: number } }

function blobs(count: number) {
  const geo = new T.PlaneGeometry(2, 2).rotateX(-Math.PI / 2)
  // Strength, and how far the outline is drawn into an arrowhead.
  const shape = new T.InstancedBufferAttribute(new Float32Array(count * 2), 2)
  geo.setAttribute('shape', shape)
  const material = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    vertexShader: `
      attribute vec2 shape;
      varying vec2 at, form;
      void main(){
        at = position.xz;
        form = shape;
        gl_Position = projectionMatrix*viewMatrix*modelMatrix*instanceMatrix*vec4(position,1.);
      }
    `,
    fragmentShader: `
      varying vec2 at, form;
      void main(){
        // +z is the tail. The nose narrows as the outline sharpens.
        float wide = 1. - form.y*.6*(1.-smoothstep(-1.,.5,at.y));
        float r = length(vec2(at.x/wide, at.y));
        gl_FragColor = vec4(0.,0.,0., form.x*(1.-smoothstep(.55,1.,r)));
      }
    `,
  })
  const mesh = new T.InstancedMesh(geo, material, count)
  mesh.frustumCulled = false
  mesh.userData.unculled = 'blobs ride with the ships and pads of the whole course'
  mesh.renderOrder = -1
  return { mesh, shape }
}

export class Grounding {
  /** Set while real shadows are drawn under the ships. */
  cascaded = false
  private fixed: ReturnType<typeof blobs>
  private moving: ReturnType<typeof blobs>
  private frame = new Frame()
  private matrix = new T.Matrix4()
  private at = new T.Vector3()
  private size = new T.Vector3()
  private flat = new T.Vector3()

  constructor(scene: T.Scene, race: Race) {
    const { track } = race
    const sways = track.obstacles.filter(o => o.sway || o.kind === 'drone')
    const still = [
      ...track.obstacles
        .filter(o => !o.sway && o.kind !== 'drone')
        .map(o => [o.at, o.lane, o.branch, o.radius * 2.1, o.radius * 2.1, 0.72]),
      ...track.pads
        .filter(p => p.kind === 'power' || p.kind === 'credit')
        .map(p => [p.at, p.lane, p.branch, 2.9, 2.9, 0.5]),
    ]
    this.fixed = blobs(still.length)
    this.moving = blobs(race.pilots.length * 2 + sways.length)
    this.moving.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
    this.moving.shape.setUsage(T.DynamicDrawUsage)
    still.forEach(([d, lane, branch, w, l, strength], i) =>
      this.put(this.fixed, i, race, d, lane, branch, w, l, strength, 0),
    )
    scene.add(this.fixed.mesh, this.moving.mesh)
  }

  private put(
    set: ReturnType<typeof blobs>,
    i: number,
    race: Race,
    d: number,
    lane: number,
    branch: number,
    width: number,
    length: number,
    strength: number,
    point: number,
  ) {
    const f = race.track.at(d, this.frame, branch)
    basis(f, this.matrix)
      .scale(this.size.set(width, 1, length))
      .setPosition(f.point(lane, 0.04, this.at))
    set.mesh.setMatrixAt(i, this.matrix)
    set.shape.setXY(i, strength, point)
  }

  update(race: Race, ships: Caster[], high: boolean) {
    const { track } = race
    let n = 0
    ships.forEach((ship, i) => {
      const p = race.pilots[i]
      // Nothing to fall on while airborne, falling or wrecked.
      if (!ship.root.visible || !ship.body.visible || p.jump >= 0 || p.falling) return
      const { distance, lane: at } = ship.at
      if (Math.abs(track.gap(race.player.distance, distance)) > 170) return
      const width = track.branches[p.branch]?.halfWidth ?? track.route.halfWidth
      const hover = ship.body.position.y
      // Where the shadow cascades already draw the ship, only the touch beneath it is added.
      this.put(this.moving, n++, race, distance, at, p.branch, 3.1, 4.6, this.cascaded ? 0.34 : 0.8, 0.5)
      if (!high) return
      const f = track.at(distance, this.frame, p.branch)
      const sun = env.sun.value
      const above = sun.dot(f.up)
      // A road facing away from the sun is in its own shadow.
      if (above < 0.12) return
      this.flat.copy(sun).addScaledVector(f.up, -above).multiplyScalar(-hover / Math.max(0.42, above))
      const lane = at + this.flat.dot(f.right)
      const strength =
        0.78 * clamp((above - 0.12) * 9, 0, 1) * clamp((width + 1 - Math.abs(lane)) / 2, 0, 1)
      if (!strength) return
      const along = this.flat.dot(f.forward)
      this.put(this.moving, n++, race, distance + along, lane, p.branch, 3.3, 4.8, strength, 1)
    })
    for (const o of track.obstacles) {
      if (!o.sway && o.kind !== 'drone') continue
      const lane = track.obstacleLane(o, race.time)
      this.put(this.moving, n++, race, o.at, lane, o.branch, o.radius * 1.9, o.radius * 1.9, 0.6, 0)
    }
    const { mesh, shape } = this.moving
    mesh.count = n
    mesh.instanceMatrix.needsUpdate = shape.needsUpdate = true
  }
}
