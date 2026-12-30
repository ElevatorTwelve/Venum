import * as T from 'three'
import { Frame } from '../race/track.ts'
import type { Race } from '../race/race.ts'
import type { Pilot } from '../race/pilot.ts'
import { HULLS, PAINTS, PILOTS, type Livery } from '../race/catalog.ts'
import type { Assets } from './assets.ts'
import { basis } from './assets.ts'
import { clamp } from '../util.ts'
import { Wake } from './wake.ts'
import type { Exhausts, ExhaustStyle, Flame } from './exhaust.ts'
import { FALL_TIME } from '../race/flight.ts'
import { dressShip, glowColor, ledGeometry } from './livery.ts'
import { ShipSkin } from './damage.ts'
import { numberMap } from './numbers.ts'
import { GUM_EXHAUSTS, gumdrop } from './gumdrop.ts'
import type { Stage } from './director.ts'

/**
 * Engine mouths of each hull: [x, y, z, width, height] in metres, +Z aft, facing +Z. A mouth
 * wider than it is high is a slot with round ends (a stadium); equal sides are a round nozzle.
 * The same numbers build the models (tools/models/kestrel.py, mantis.py and stratos.py).
 */
export const EXHAUSTS = [
  [
    [-1.22, -0.075, 2.74, 0.54, 0.15],
    [1.22, -0.075, 2.74, 0.54, 0.15],
    [0, -0.11, 2.74, 0.98, 0.19],
  ],
  [
    [-1.08, -0.1, 2.9, 0.46, 0.3],
    [1.08, -0.1, 2.9, 0.46, 0.3],
    [0, -0.02, 2.76, 0.4, 0.1],
  ],
  [
    [-1.198, -0.068, 2.637, 0.64, 0.64],
    [1.198, -0.068, 2.637, 0.64, 0.64],
    [0, 0.038, 2.784, 0.8, 0.8],
  ],
]
/**
 * Each hull's own burner, by hull number (ExhaustStyle in exhaust.ts), for instance
 * `1: { core: 2, ring: 0.8 }`. A hull left out burns with the common flame.
 */
export const EXHAUST_STYLES: Partial<Record<number, ExhaustStyle>> = {
  // The Stratos: orange, as the solid hot cores inside its burners.
  2: { color: 0xff5a14, hot: 0xffb470 },
}
/** Width of the nozzle that the flames are drawn for. */
const NOZZLE = 0.6

const ION = 0x0a6bff
const OVERDRIVE = 0x46ff2a

/** The auto shield: a hexagon lattice that brightens at the rim and ripples where struck. */
function bubble() {
  return new T.Mesh(
    new T.SphereGeometry(1, 32, 18),
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      uniforms: { time: { value: 0 }, ripple: { value: 0 }, struck: { value: new T.Vector3(0, 0, 1) } },
      vertexShader: `
        varying vec3 shell;
        varying float rim;
        void main(){
          shell=position;
          vec4 p=modelViewMatrix*vec4(position,1.);
          rim=pow(max(0.,1.-abs(dot(normalize(normalMatrix*normal),normalize(-p.xyz)))),2.1);
          gl_Position=projectionMatrix*p;
        }
      `,
      fragmentShader: `
        uniform float time, ripple;
        uniform vec3 struck;
        varying vec3 shell;
        varying float rim;
        float cell(vec2 p){
          const vec2 s=vec2(1.,1.732);
          vec2 a=mod(p,s)-s*.5, b=mod(p-s*.5,s)-s*.5;
          vec2 g=abs(dot(a,a)<dot(b,b) ? a : b);
          return .5-max(g.x,dot(g,s*.5));
        }
        void main(){
          float edge=1.-smoothstep(0.,.075,cell(vec2(atan(shell.x,shell.z+1e-5)*5.73,asin(clamp(shell.y,-1.,1.))*6.2)));
          float ring=(distance(shell,struck)-(1.-ripple)*2.4)*4.5;
          float wave=exp(-ring*ring)*ripple;
          float alpha=.02+.55*rim+edge*(.09+.55*rim)+wave*(.45+edge);
          vec3 color=mix(vec3(.05,.9,1.6),vec3(.8,2.6,3.2),max(edge*rim,wave));
          gl_FragColor=vec4(color,min(1.,alpha));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    }),
  )
}

export class Vehicle {
  root = new T.Group()
  wake: Wake
  body: T.Object3D
  skin: ShipSkin
  /** Where the engines are. They draw nothing themselves. */
  private jets = new T.Group()
  private exhausts: number[][]
  private shield: ReturnType<typeof bubble>
  private light = { place: new T.Object3D(), color: new T.Color(), visible: false }
  private flame: Flame = { color: new T.Color(), heat: 1, detail: true, tail: 0, width: 1 }
  private led?: T.MeshBasicMaterial
  private ledColor = new T.Color()
  /** Colour of flames, wake and ground light when not overdriven. */
  private tint = new T.Color(ION)
  private frame = new Frame()
  private rot = new T.Matrix4()
  private last = { distance: 0, air: 0, pitch: 0, time: 0 }
  /** The stretch of road the ship is shown on. */
  at = { distance: 0, lane: 0 }
  /** Short surge of the flames after a pad boost or drift release. */
  private flare = 0

  constructor(assets: Assets, p: Pilot, wake: Wake, livery?: Livery, rim?: number, edge = 0.35, rig = false) {
    this.wake = wake
    this.exhausts = p.gum ? GUM_EXHAUSTS : EXHAUSTS[p.hull]
    this.flame.style = p.gum ? undefined : EXHAUST_STYLES[p.hull]
    let body: T.Object3D
    const strength = 0.2 + edge * 1.1
    if (p.gum) {
      // The gumdrop brings its own materials, patched with the same wear and rim.
      body = new T.Group()
      this.skin = new ShipSkin(body, p.id, rim, strength, undefined, rig)
      body.add(gumdrop(PAINTS[p.paint][1], this.skin.uniforms))
    } else {
      body = assets.ship(p.hull, p.paint)
      if (livery) dressShip(body, livery)
      // The player wears the hull's number, a rival their own.
      this.skin = new ShipSkin(body, p.id, rim, strength, numberMap(p.id ? PILOTS[p.id].no : HULLS[p.hull].no), rig)
      const glow = glowColor(livery),
        own = glow ?? this.flame.style?.color
      if (own !== undefined) this.tint.set(own)
      if (livery?.led) {
        this.led = new T.MeshBasicMaterial()
        this.ledColor.set(glow ?? '#62faff')
        body.add(new T.Mesh(ledGeometry(p.hull, assets.model(HULLS[p.hull].name)), this.led))
      }
    }
    this.body = body
    this.root.add(this.body)
    for (const [x, y, z, width, height] of this.exhausts) {
      const jet = new T.Object3D()
      jet.position.set(x, y, z)
      // The flame takes the size and shape of the mouth: the jet's world matrix carries them.
      if (p.gum) jet.scale.set(0.62, 0.62, 1)
      else jet.scale.set(width / NOZZLE, height / NOZZLE, 1)
      jet.userData.mouth = [width, height]
      this.jets.add(jet)
    }
    this.body.add(this.jets)
    this.light.place.position.set(0, 0.091, 2.37)
    this.shield = bubble()
    this.shield.scale.set(2.41, 1.47, 3.87)
    this.root.add(this.light.place, this.shield)
  }

  /** Hand the engine light of this frame to the shared batches. */
  burn(exhausts: Exhausts) {
    if (!this.root.visible) return
    this.root.updateMatrixWorld()
    if (this.light.visible) exhausts.pool(this.light.place.matrixWorld, this.light.color)
    if (!this.jets.visible || !this.body.visible) return
    for (const jet of this.jets.children) exhausts.jet(jet.matrixWorld, this.flame)
  }

  /** `stage` shows the ship somewhere other than where the sim has it, for a cinematic. */
  update(r: Race, p: Pilot, t: number, pod: boolean, high: boolean, stage?: Stage) {
    const dt = clamp(t - this.last.time, 0, 0.1)
    this.last.time = t
    const gap = r.track.gap(r.player.distance, p.distance)
    this.root.visible = !!stage || p.id === 0 || (!p.finish && gap > -22 && gap < 530)
    this.at = stage ?? p
    if (!this.root.visible) return this.wake.hide()
    const ripple = this.shield.material.uniforms.ripple
    ripple.value = Math.max(0, ripple.value - dt * 2.2)
    this.flare = Math.max(0, this.flare - dt * 2.4)
    for (const e of r.events) {
      if ((e.kind === 'boost' || e.kind === 'drift' || e.kind === 'launch') && e.from === p.id) this.flare = 1
      if (e.kind === 'block' && e.to === p.id) {
        ripple.value = 1
        // The side of the bubble that faces the shooter.
        const from = r.pilots[e.from]
        this.shield.material.uniforms.struck.value
          .set((from.lane - p.lane) / 6, 0.25, r.track.gap(from.distance, p.distance) / 12)
          .normalize()
      }
    }
    const { distance, lane } = this.at
    const f = r.track.at(distance, this.frame, p.branch)
    f.point(lane, p.air, this.root.position)
    this.root.quaternion.setFromRotationMatrix(basis(f, this.rot))
    const overdrive = p.power === 'speed'
    const boosted = p.boosting || p.padTime > 0
    const height = 1.46 + Math.sin(t * 4.53 + p.style) * 0.067 + Math.sin(t * 7.4) * 0.022
    this.body.position.y = height + p.impact * 0.23
    const roll = -p.steering * 0.32 - clamp(p.lateral * 0.009, -0.18, 0.18) + (stage?.bank ?? 0)
    // Nose up on the way into a jump and down on the way out, following the arc flown.
    const travelled = p.distance - this.last.distance
    if (p.jump < 0) this.last.pitch = 0
    else if (travelled > 0.01)
      this.last.pitch = clamp(Math.atan2(p.air - this.last.air, travelled) * 1.3, -0.4, 0.4)
    this.last.distance = p.distance
    this.last.air = p.air
    const tumble = p.falling ? 1 - p.falling / FALL_TIME : 0
    this.body.rotation.set(
      Math.sin(t * 4 + p.style) * 0.014 +
        (boosted ? 0.037 : 0) -
        p.input.brake * 0.057 +
        this.last.pitch -
        tumble * 2.3,
      clamp(-p.lateral * 0.014, -0.28, 0.28) - p.steering * 0.059 - p.slip,
      roll + tumble * 3.4,
      'YXZ',
    )
    const wrecked = p.wrecked > 0 && p.jump < 0
    const lost = wrecked || p.falling > 0
    this.body.visible = !wrecked
    this.skin.update(p.integrity, t)
    this.led?.color.copy(this.ledColor).multiplyScalar(2.6 + Math.sin(t * 3.4) * 0.8)
    this.shield.position.y = height
    this.shield.visible = r.shielded(p) && !lost && !(p.id === 0 && pod)
    this.shield.material.uniforms.time.value = t
    this.jets.visible = !lost && (p.id === 0 ? !pod : !!stage || gap < (high ? 108 : 60))
    const detail = !!stage || p.id === 0 || gap < (high ? 55 : 28)
    const flare = Math.max(this.flare, stage?.flare ?? 0)
    const surge = flare + (boosted ? 1 : 0)
    const color = this.flame.color
    if (overdrive) color.set(OVERDRIVE)
    else color.copy(this.tint)
    this.flame.heat = 1.25 + surge * 1.1 + (overdrive ? 0.9 : 0)
    this.flame.detail = detail
    const speed = stage?.speed ?? p.speed
    const length =
      (0.46 + speed * 0.013 + (boosted ? 1.5 : 0) + flare * 1.6 + (overdrive ? 1.4 : 0)) *
      (0.94 + Math.sin(t * 63) * 0.06)
    for (const jet of this.jets.children) jet.scale.z = length
    // Undo part of the stretch of the jet so that the second stage keeps its own length.
    this.flame.tail = detail && (surge > 0.05 || overdrive) ? (2.4 + flare * 1.5) / length : 0
    this.flame.width = 1 + flare * 0.4
    const pool = this.light.place
    pool.scale.set(boosted ? 2.6 : 1, 1, boosted || overdrive ? 2.4 : 0.92)
    // Under boost the pool of light trails out behind, where the chase camera can see it.
    pool.position.z = boosted || overdrive ? 4.6 : 2.37
    this.light.color.copy(color).multiplyScalar(boosted || overdrive ? 3.2 : 0.9)
    this.light.visible = this.jets.visible && p.jump < 0
    this.wake.tint(color)
    this.wake.update(p, this.body, this.exhausts, t, this.jets.visible && (high || !p.id))
    // Keep the outer shell visible in the pod. The camera rides just ahead of the visor.
    if (!p.id && pod) {
      this.body.rotation.y *= 0.28
      this.body.rotation.z *= 0.42
    }
  }
}
