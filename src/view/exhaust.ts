/*
 * Engine light of the whole field. Ships only say where their jets are and how hot they run;
 * each kind of glow is then one draw for every ship together.
 */
import * as T from 'three'
import { softDepth } from './medium.ts'
import { WakeField } from './wake.ts'

const SHIPS = 8
const JETS = SHIPS * 3

/**
 * A hull's own burner, set in EXHAUST_STYLES in vehicles.ts. A field left out draws the common
 * flame. The outline of the flame (flat slot or round) follows the mouth in EXHAUSTS.
 */
export type ExhaustStyle = {
  /** Tightness of the hot core: 2 is a needle, 0.5 fills the mouth. 1 by default. */
  core?: number
  /** 0 to 1: how far the core is drawn as a hollow ring round a dark middle. 0 by default. */
  ring?: number
  /**
   * The flame's own colour, round the core: also that of its wake and its light on the road.
   * In place of the stock ion blue: a livery's Glow colour and overdrive still win.
   */
  color?: T.ColorRepresentation
  /** Colour temperature of the core, sRGB. A cyan white by default. */
  hot?: T.ColorRepresentation
}

/**
 * The half height of the thickest flame that is lit by its own depth: just over the Kestrel's
 * centre slot. A deeper flame is lit as if it were this deep, or a wide round mouth, seen near
 * its axis, would be several times fainter than a slot.
 */
const DEEP = 0.09

/*
 * A jet is a box round the flame, and the fragment shader walks the eye's ray through it. The
 * cross-section is a stadium as wide and high as the jet's own scale, so a slot gives a flat
 * flame and a round nozzle a round one. No plane ever shows: the light starts from nothing at
 * the lip, and fades into what it meets by the depth of the scene.
 */
function flames() {
  const material = new T.ShaderMaterial({
    blending: T.AdditiveBlending,
    depthWrite: false,
    transparent: true,
    uniforms: { time: { value: 0 }, softMap: softDepth.map, softFrame: softDepth.frame },
    vertexShader: `
      attribute vec3 tint;
      attribute vec2 burn;  // heat, second stage 0..1
      attribute vec2 nozzle; // half width and half height, metres
      attribute vec3 hot;    // colour of the core
      attribute vec2 look;   // core tightness, ring 0..1
      uniform float time;
      varying vec3 from, to, tone;
      varying vec3 shape; // half width, half height, length in metres
      varying vec2 fire, burner;
      varying vec3 core;
      varying float deep;
      void main(){
        mat3 m = mat3(instanceMatrix);
        vec3 size = vec3(length(m[0]), length(m[1]), length(m[2]));
        shape = vec3(nozzle*size.xy, size.z);
        tone = tint;
        fire = burn;
        core = hot;
        burner = look;
        // Metres in the jet's own frame: x across, y up, z down the flame.
        vec3 reach = vec3(shape.xy*2.2 + .04, shape.z);
        vec3 local = vec3(position.xy*2.*reach.xy, (position.z + .5)*reach.z - .04);
        vec3 axis0 = m[0]/size.x, axis1 = m[1]/size.y, axis2 = m[2]/size.z;
        vec3 world = instanceMatrix[3].xyz + axis0*local.x + axis1*local.y + axis2*local.z;
        vec3 eye = cameraPosition - instanceMatrix[3].xyz;
        from = vec3(dot(eye, axis0), dot(eye, axis1), dot(eye, axis2));
        to = local;
        vec4 seen = viewMatrix*vec4(world, 1.);
        deep = -seen.z;
        gl_Position = projectionMatrix*seen;
      }
    `,
    fragmentShader: `
      uniform float time;
      uniform sampler2D softMap;
      uniform vec3 softFrame;
      varying vec3 from, to, tone, shape;
      varying vec2 fire, burner;
      varying vec3 core;
      varying float deep;
      void main(){
        vec3 way = to - from;
        float far = length(way);
        vec3 dir = way/far;
        vec3 reach = vec3(shape.xy*2.2 + .04, shape.z*.5);
        vec3 middle = vec3(0., 0., shape.z*.5 - .04);
        vec3 inv = 1./(dir + step(abs(dir), vec3(1e-5))*2e-5);
        vec3 a = (middle - reach - from)*inv, b = (middle + reach - from)*inv;
        vec3 near_ = min(a, b), away = max(a, b);
        float t0 = max(0., max(near_.x, max(near_.y, near_.z)));
        float t1 = min(away.x, min(away.y, away.z));
        if (t1 <= t0) discard;
        // Metres of view depth a metre of the ray makes, to stop at the scene.
        float slope = deep/far;
        float limit = 1e6;
        if (softFrame.z > 0.) limit = texture2D(softMap, gl_FragCoord.xy*softFrame.xy).r;
        float step_ = (t1 - t0)/20.;
        float t = t0 + step_*fract(52.9829189*fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))) + time*7.);
        vec3 sum = vec3(0.);
        float lit = min(1., ${DEEP}/max(min(shape.x, shape.y), .01));
        for (int i = 0; i < 20; i++, t += step_) {
          vec3 p = from + dir*t;
          float u = p.z/shape.z;
          if (u < 0. || u > 1.) continue;
          // Distance to the flame's spine across a stadium, in half heights.
          float flat_ = max(shape.x - shape.y, 0.);
          float high = max(min(shape.x, shape.y), .01)*(1. - .55*u);
          float lick = .9 + .1*sin(p.z*23. - time*71. + p.x*9.) + .06*sin(p.z*51. - time*113.);
          float r = length(vec2(max(abs(p.x) - flat_*(1. - .35*u), 0.), p.y))/(high*lick);
          // Ramps in from the lip, so there is no hard base.
          float along = smoothstep(0., .09, u)*(1. - u)*(1. - u)*(1. - u);
          float hearth = exp(-r*r*3.4*burner.x);
          if (burner.y > 0.) hearth = mix(hearth, exp(-(r - .7)*(r - .7)*16.), burner.y);
          float inner = hearth*along*(1. - smoothstep(.0, .75, u));
          float halo = exp(-r*r*.75)*along*(1. - smoothstep(1.7, 2.2, r));
          float diamond = fire.y*pow(abs(sin(p.z*7.5 - time*34.)), 8.)*inner*2.;
          float soft = clamp((limit - t*slope)/.25, 0., 1.);
          sum += (core*(inner*1.25 + diamond) + tone*halo*.42)*soft*step_/(high*2.*lit);
        }
        sum *= fire.x*.46;
        // Seen along its axis the path is long: the total rolls off, so no flame burns to a flat bar.
        gl_FragColor = vec4(sum/(1. + .45*max(sum.g, sum.b)), 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  })
  // Over the finished frame there is no depth buffer: the shader tests the depth itself.
  material.onBeforeRender = () => (material.depthTest = !softDepth.frame.value.z)
  return material
}

/** Pale steel-cyan in place of the stock ion blue. Overdrive and livery glows keep their hue. */
export function ionTint(color: T.Color, out = new T.Color()) {
  return color.getHex() === STOCK ? out.set(0x8fe3ff) : out.copy(color)
}
const STOCK = 0x0a6bff

function pool(geometry: T.BufferGeometry, material: T.Material, count: number) {
  const mesh = new T.InstancedMesh(geometry, material, count)
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
  mesh.frustumCulled = false
  mesh.userData.dynamic = true
  mesh.userData.unculled = 'ships move along the whole course'
  mesh.count = 0
  return mesh
}

const attribute = (mesh: T.InstancedMesh, name: string, width: number) => {
  const a = new T.InstancedBufferAttribute(new Float32Array(mesh.instanceMatrix.count * width), width)
  mesh.geometry.setAttribute(name, a.setUsage(T.DynamicDrawUsage))
  return a
}

export type Flame = {
  color: T.Color
  heat: number
  /** Show the blades and the white core. Off for ships far away. */
  detail: boolean
  /** Length and width of the second stage, or 0. */
  tail: number
  width: number
  style?: ExhaustStyle
}

/**
 * Half width and height of the flame at a jet scale of one. Vehicle scales a jet by its mouth's
 * width and height over 0.6 m (see EXHAUSTS), so this lies just inside every lip.
 */
const NOZZLE = [0.27, 0.27]

export class Exhausts {
  wakes = new WakeField(SHIPS)
  private flame: T.InstancedMesh<T.BoxGeometry, T.ShaderMaterial>
  private flameTint: T.InstancedBufferAttribute
  private burnOf: T.InstancedBufferAttribute
  private nozzle: T.InstancedBufferAttribute
  private hot: T.InstancedBufferAttribute
  private look: T.InstancedBufferAttribute
  private tone = new T.Color()
  private matrix = new T.Matrix4()

  constructor(scene: T.Scene) {
    this.flame = pool(new T.BoxGeometry(), flames(), JETS) as T.InstancedMesh<T.BoxGeometry, T.ShaderMaterial>
    this.flame.userData.late = true
    this.flameTint = attribute(this.flame, 'tint', 3)
    this.burnOf = attribute(this.flame, 'burn', 2)
    this.nozzle = attribute(this.flame, 'nozzle', 2)
    this.hot = attribute(this.flame, 'hot', 3)
    this.look = attribute(this.flame, 'look', 2)
    scene.add(this.wakes.mesh, this.flame)
  }

  begin(time: number) {
    this.flame.count = 0
    this.flame.material.uniforms.time.value = time % 64
  }

  /** `world` is the jet: its x and y scale the nozzle, its z is the flame's run. */
  jet(world: T.Matrix4, { color, heat, detail, tail, style }: Flame, nozzle: number[] = NOZZLE) {
    const i = this.flame.count++
    const e = world.elements
    // Half the old length under boost, so that the ship is never hidden behind its own fire.
    const run = Math.hypot(e[8], e[9], e[10])
    const length = 0.3 + Math.min(1.35 + tail * 0.15, run * 0.62)
    this.matrix.copy(world)
    const m = this.matrix.elements
    for (let k = 8; k < 11; k++) m[k] *= length / run
    this.flame.setMatrixAt(i, this.matrix)
    ionTint(color, this.tone)
    this.flameTint.setXYZ(i, this.tone.r, this.tone.g, this.tone.b)
    this.burnOf.setXY(i, heat * (detail ? 1 : 1.3), Number(tail > 0))
    this.nozzle.setXY(i, nozzle[0], nozzle[1])
    if (style?.hot === undefined) this.tone.setRGB(0.75, 1, 1.05)
    else this.tone.set(style.hot)
    this.hot.setXYZ(i, this.tone.r, this.tone.g, this.tone.b)
    this.look.setXY(i, style?.core ?? 1, style?.ring ?? 0)
  }

  /**
   * Once a flat additive quad under each ship. Engines now light the road through the lamp
   * grid alone, and the wet surface streaks that light.
   */
  pool(_matrix: T.Matrix4, _color: T.Color) {}

  end() {
    this.flame.visible = this.flame.count > 0
    this.flame.instanceMatrix.needsUpdate = true
    for (const a of [this.flameTint, this.burnOf, this.nozzle, this.hot, this.look]) a.needsUpdate = true
    this.wakes.flush()
  }
}
