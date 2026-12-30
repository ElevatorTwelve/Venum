/*
 * What is in the air on the higher settings: the sheet that boils along every hull, the plume
 * behind it, fine grains flung off both and, on some courses, what falls and splashes. Water,
 * dust, snow, embers or spores are one system with different figures; in vacuum there is only
 * the light of the engines on the deck. All of it takes its colour from the lamps around it.
 */
import * as T from 'three'
import type { Race } from '../race/race.ts'
import { Frame } from '../race/track.ts'
import { randomSource, wrap } from '../util.ts'
import { CELL, CELLS, PER_CELL, gridShader, gridUniforms } from './lights.ts'

type Triple = [number, number, number]

export type MediumSpec = {
  /** Unlit colour of the soft sheets and the grains, and the share of the lamps' light they take. */
  color: Triple
  lamps: number
  /** Grains that give light of their own, as embers and spores do. */
  bright?: Triple
  /** The sheet along each flank: puffs a ship, their opacity, size in metres, and the height they boil to. */
  sheet?: { count: number; opacity: number; size: number; height: number }
  /** The plume left behind: puffs a second, opacity, size at birth and death, seconds. */
  wake?: { rate: number; opacity: number; size: [number, number]; life: number }
  /** Drops, chips, flakes: how many a second, how long they live, how they leave and fall. */
  grains?: {
    rate: number
    opacity: number
    size: number
    life: number
    up: number
    out: number
    gravity: number
    /** Share of the ship's speed they start with, least and spread. Light ones ride along with it. */
    carry?: [number, number]
  }
  /** What falls through the air: drops drawn along their way past the lens. */
  falling?: { velocity: Triple; color: Triple; backlit: Triple; toward: Triple }
  /** Rings where the falling strikes the deck. */
  rings?: boolean
  /** Extra light the engines throw on the deck under each ship, for courses with no air. */
  ion?: { color: number; power: number; reach: number }
}

export const WATER: MediumSpec = {
  color: [0.13, 0.185, 0.24],
  lamps: 0.42,
  sheet: { count: 64, opacity: 0.3, size: 0.95, height: 1.28 },
  wake: { rate: 34, opacity: 0.09, size: [1.5, 5.1], life: 0.9 },
  grains: { rate: 440, opacity: 0.85, size: 0.0016, life: 0.3, up: 5, out: 7, gravity: 9 },
  // Rain shows when it is backlit: toward the sky's break, and where a lamp's cone falls.
  falling: { velocity: [1.6, -17, 0.9], color: [0.11, 0.16, 0.22], backlit: [0.34, 0.45, 0.56], toward: [0.34, 0.2, -0.92] },
  rings: true,
}
/** Grit and rolling clouds torn off a dry deck. */
export const DUST: MediumSpec = {
  color: [0.66, 0.4, 0.21],
  lamps: 0.3,
  sheet: { count: 40, opacity: 0.3, size: 1.3, height: 0.9 },
  wake: { rate: 46, opacity: 0.17, size: [2, 8], life: 1.6 },
  grains: { rate: 90, opacity: 0.5, size: 0.0022, life: 0.5, up: 3, out: 5, gravity: 6 },
}
/** Powder and ice crystals. */
export const SNOW: MediumSpec = {
  color: [0.42, 0.52, 0.64],
  lamps: 0.45,
  sheet: { count: 40, opacity: 0.26, size: 1.1, height: 1 },
  wake: { rate: 36, opacity: 0.12, size: [1.6, 6], life: 1.2 },
  grains: { rate: 220, opacity: 0.85, size: 0.0022, life: 0.7, up: 3, out: 6, gravity: 2 },
}
/** Ash churned up with live embers in it. */
export const EMBERS: MediumSpec = {
  color: [0.2, 0.14, 0.11],
  lamps: 0.25,
  bright: [3.2, 0.9, 0.14],
  sheet: { count: 36, opacity: 0.28, size: 1.1, height: 0.9 },
  wake: { rate: 26, opacity: 0.13, size: [1.6, 6], life: 1.4 },
  grains: { rate: 220, opacity: 0.95, size: 0.0034, life: 0.6, up: 2.5, out: 4, gravity: -1.5, carry: [0.92, 0.09] },
}
/** A thin reek, and spores that drift up glowing. */
export const SPORES: MediumSpec = {
  color: [0.08, 0.13, 0.04],
  lamps: 0.35,
  bright: [0.9, 2.2, 0.2],
  sheet: { count: 36, opacity: 0.26, size: 1.1, height: 1 },
  wake: { rate: 24, opacity: 0.1, size: [1.5, 5], life: 1.3 },
  grains: { rate: 110, opacity: 0.85, size: 0.003, life: 0.9, up: 2, out: 3, gravity: -0.6, carry: [0.93, 0.07] },
}
/** Vacuum: nothing to throw up, only the thrusters' glow on the deck. */
export const ION: MediumSpec = { color: [0, 0, 0], lamps: 0, ion: { color: 0x6db4ff, power: 14, reach: 11 } }

/**
 * The linear depth of the opaque scene while the see-through pass draws, so that puffs fade
 * into what they meet instead of being sliced by it. [0..1] one over the frame size, [2] on.
 */
export const softDepth = { map: { value: null as T.Texture | null }, frame: { value: new T.Vector3() } }

/** Light reaching a point from the lamps of its cell, with no surface to face. */
const glow = `
  ${gridShader}
  vec3 lampGlow(vec3 at){
    vec3 sum = vec3(0.);
    if (gridFrame.z <= 0.) return sum;
    ivec2 cell = ivec2(floor((at.xz - gridFrame.xy)/${CELL}.));
    if (any(lessThan(cell, ivec2(0))) || any(greaterThanEqual(cell, ivec2(${CELLS})))) return sum;
    for (int i = 0; i < ${PER_CELL}; i++) {
      int id = int(texelFetch(gridIndex, ivec2(cell.x*${PER_CELL / 4} + i/4, cell.y), 0)[i%4]*255. + .5);
      if (id == 0) break;
      vec4 a = texelFetch(gridLights, ivec2(0, id - 1), 0);
      vec4 line = texelFetch(gridLights, ivec2(1, id - 1), 0);
      // Lamps held for the camera light the ship, not the water in the air.
      if (line.w > .5) continue;
      vec3 b = line.xyz;
      float t = clamp(dot(at - a.xyz, b)/max(dot(b, b), 1e-4), 0., 1.);
      float d = distance(at, a.xyz + b*t);
      if (d >= a.w) continue;
      float near = d/a.w, fade = 1. - near*near*near*near;
      vec4 cone = texelFetch(gridLights, ivec2(3, id - 1), 0);
      float hood = cone.w > -1. ? smoothstep(cone.w, mix(cone.w, 1., .45), dot(at - a.xyz - b*t, cone.xyz)/max(d, 1e-3)) : 1.;
      sum += texelFetch(gridLights, ivec2(2, id - 1), 0).rgb*hood*fade*fade/(d*d*.35 + 2.);
    }
    return sum*gridFrame.z;
  }
`

const uniforms = () => ({ ...gridUniforms, softMap: softDepth.map, softFrame: softDepth.frame })

function instanced(count: number, attributes: Record<string, [Float32Array, number]>, material: T.ShaderMaterial) {
  const base = new T.PlaneGeometry(1, 1)
  const geometry = new T.InstancedBufferGeometry()
  geometry.index = base.index
  geometry.setAttribute('position', base.getAttribute('position'))
  geometry.setAttribute('uv', base.getAttribute('uv'))
  for (const [name, [data, width]] of Object.entries(attributes))
    geometry.setAttribute(name, new T.InstancedBufferAttribute(data, width).setUsage(T.DynamicDrawUsage))
  geometry.instanceCount = count
  const mesh = new T.Mesh(geometry, material)
  mesh.frustumCulled = false
  mesh.userData.unculled = 'water near the camera and the ships'
  mesh.userData.dynamic = true
  mesh.visible = false
  return mesh
}

/** Drops in a box of air that the camera flies through, drawn along their motion past it. */
function drops(count: number, spec: NonNullable<MediumSpec['falling']>) {
  const random = randomSource(975)
  const seed = Float32Array.from({ length: count * 3 }, () => random())
  const material = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    uniforms: {
      ...uniforms(),
      time: { value: 0 },
      travel: { value: new T.Vector3() },
      velocity: { value: new T.Vector3(...spec.velocity) },
      color: { value: new T.Vector3(...spec.color) },
      backlit: { value: new T.Vector3(...spec.backlit) },
      toward: { value: new T.Vector3(...spec.toward).normalize() },
    },
    vertexShader: `
      attribute vec3 seed;
      uniform float time;
      uniform vec3 travel, velocity, color, backlit, toward;
      varying vec3 shade;
      varying vec2 tex;
      ${glow}
      void main(){
        tex = uv;
        // A few fall right past the lens, where they streak across the frame at speed.
        float near_ = step(seed.z, .05);
        vec3 box = mix(vec3(46., 24., 46.), vec3(8., 4.5, 8.), near_);
        vec3 ahead = -vec3(viewMatrix[0].z, viewMatrix[1].z, viewMatrix[2].z);
        vec3 centre = cameraPosition + ahead*mix(19., 4.5, near_);
        vec3 fall = velocity - vec3(0., seed.x*7., 0.);
        vec3 at = centre + mod(seed*box + fall*time - centre, box) - box*.5;
        // Seen from a moving camera, a drop draws out along its path past the lens.
        vec3 along = (fall - travel)*.016;
        float len = length(along);
        along *= min(len, 2.6)/max(len, 1e-3);
        vec4 head = viewMatrix*vec4(at, 1.), tail = viewMatrix*vec4(at - along, 1.);
        vec4 mv = mix(tail, head, uv.y);
        vec2 way = normalize(head.xy/max(.3, -head.z) - tail.xy/max(.3, -tail.z) + 1e-5);
        mv.xy += vec2(-way.y, way.x)*(uv.x - .5)*(.018 + .012*seed.z);
        float depth = -mv.z;
        float back = pow(max(0., dot(normalize(at - cameraPosition), toward)), 5.);
        shade = (color + backlit*back + lampGlow(at)*1.7)
          *smoothstep(.8, 3.5, depth)*(1. - smoothstep(22., 40., depth))
          * min(1., .7/max(len, .5) + .35);
        gl_Position = projectionMatrix*mv;
      }
    `,
    fragmentShader: `
      varying vec3 shade;
      varying vec2 tex;
      void main(){
        float a = (1. - abs(tex.x*2. - 1.))*tex.y*(1. - tex.y)*4.;
        gl_FragColor = vec4(shade, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  })
  return instanced(count, { seed: [seed, 3] }, material)
}

/** What is thrown about: soft sheets, fine streaked grains and rings lying on the deck. */
function puffs(count: number, attributes: Record<string, [Float32Array, number]>, spec: MediumSpec) {
  return instanced(
    count,
    attributes,
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        ...uniforms(),
        color: { value: new T.Vector3(...spec.color) },
        lampShare: { value: spec.lamps },
        // Light of the grains' own; without it they are lit like the sheets, only brighter.
        bright: { value: new T.Vector3(...(spec.bright ?? [0, 0, 0])) },
        grain: { value: spec.grains?.size ?? 0.0019 },
      },
      vertexShader: `
        uniform vec3 color;
        uniform float lampShare, grain;
        attribute vec4 spot;  // centre, size
        attribute vec3 form;  // opacity, seed, kind: 0 mist, 1 splash ring, 2 drop
        attribute vec3 drift; // velocity past the camera
        varying vec2 tex;
        varying vec4 shade;
        varying float seed, kind, turn;
        varying float depth;
        ${glow}
        void main(){
          tex = uv;
          seed = form.y;
          kind = form.z;
          vec3 at = spot.xyz;
          // A splash is a ring on the water, not a card turned to the eye.
          if (kind > .5 && kind < 1.5) at += vec3(position.x, 0., position.y)*spot.w;
          vec4 mv = viewMatrix*vec4(at, 1.);
          vec3 way = mat3(viewMatrix)*drift;
          vec2 flat_ = way.xy - mv.xy*way.z/min(mv.z, -.5);
          float rate = length(flat_);
          vec2 along = rate > 1e-3 ? flat_/rate : vec2(0., -1.);
          // The sheet's own churn: each puff turns as it ages.
          turn = form.y*6.283 + spot.w*(form.y - .5)*2.2;
          if (kind < .5) {
            vec2 p = position.xy*spot.w*vec2(1., .72);
            p += along*dot(p, along)*min(1.8, rate*.035);
            mv.xy += p;
          } else if (kind > 1.5) {
            // A pixel or two wide, drawn out along its way across the frame.
            float wide = max(-mv.z, 1.)*grain;
            mv.xy += along*position.y*clamp(rate*.014, wide*2., .6) + vec2(-along.y, along.x)*position.x*wide;
          }
          depth = -mv.z;
          // Nothing may fill the lens.
          float clear = smoothstep(1.6, 5., depth);
          // The sheet on the hull stands in the ship's own light.
          vec3 lamp = lampGlow(spot.xyz + vec3(0., .5, 0.))*lampShare;
          // The engines sit in it: their light is held below white so that it keeps its grain.
          if (kind < 0.) lamp = (color*.9 + lamp)/(1. + .8*dot(lamp, vec3(.21, .72, .07)));
          shade = vec4(kind < 0. ? color*.6 + lamp : color + lamp, form.x*clear);
          gl_Position = projectionMatrix*mv;
        }
      `,
      fragmentShader: `
        uniform sampler2D softMap;
        uniform vec3 softFrame, bright;
        varying vec2 tex;
        varying vec4 shade;
        varying float seed, kind, turn, depth;
        float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7)))*43758.5453); }
        float noise(vec2 p){
          vec2 i = floor(p), f = fract(p);
          f = f*f*(3. - 2.*f);
          return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
        }
        void main(){
          vec2 p = tex*2. - 1.;
          float a;
          vec3 color = shade.rgb;
          if (kind < .5) {
            vec2 q = mat2(cos(turn), sin(turn), -sin(turn), cos(turn))*p;
            float body_ = noise(q*2.1 + seed*31.)*.6 + noise(q*4.7 - seed*17.)*.28 + noise(q*11. + turn)*.12;
            // The hull's sheet is torn finer than the plume behind.
            a = pow(max(0., 1. - dot(p, p)), 1.6)*smoothstep(kind < 0. ? .3 : .12, .95, body_)*(kind < 0. ? 2.2 : 1.7);
          } else if (kind < 1.5) {
            a = smoothstep(.16, 0., abs(length(p) - .8))*.8;
          } else {
            a = (1. - abs(p.x))*(1. - p.y*p.y);
            color = dot(bright, bright) > 0. ? bright : color*2.4;
          }
          float alpha = clamp(a*shade.a, 0., 1.);
          if (softFrame.z > 0.) {
            float behind = texture2D(softMap, gl_FragCoord.xy*softFrame.xy).r - depth;
            alpha *= smoothstep(-.1, .7, behind);
          }
          if (alpha < .004) discard;
          gl_FragColor = vec4(color, alpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    }),
  )
}

const PLUMES = 3000
const SPLASHES = 240
/** Ships whose hulls can carry a sheet at once. */
const HULLS = 8
/** Puffs of one ship's sheet. */
const SHEET = 64

export class Medium {
  readonly spec: MediumSpec
  private rain?: T.Mesh<T.InstancedBufferGeometry, T.ShaderMaterial>
  private spot = new Float32Array((PLUMES + HULLS * SHEET) * 4)
  private form = new Float32Array((PLUMES + HULLS * SHEET) * 3)
  /** Motion past the lens, which draws each puff out. */
  private streak = new Float32Array((PLUMES + HULLS * SHEET) * 3)
  private velocity = new Float32Array(PLUMES * 3)
  private age = new Float32Array(PLUMES).fill(9)
  private life = new Float32Array(PLUMES).fill(1)
  private wake = new Uint8Array(PLUMES)
  private plume: ReturnType<typeof puffs>
  private head = 0
  private owed = new Float32Array(HULLS * 2)
  private hits = new Float32Array(SPLASHES * 4)
  private kinds = new Float32Array(SPLASHES * 3)
  private splash?: ReturnType<typeof puffs>
  private since = new Float32Array(SPLASHES).fill(9)
  /** A fixed throw of dice for each place in a sheet. */
  private seeds: Float32Array
  private frame = new Frame()
  private at = new T.Vector3()
  private last = new T.Vector3()
  private travel = new T.Vector3()

  constructor(scene: T.Scene, spec: MediumSpec) {
    this.spec = spec
    const random = randomSource(613)
    this.seeds = Float32Array.from({ length: SHEET * 4 }, random)
    this.plume = puffs(
      PLUMES + HULLS * SHEET,
      { spot: [this.spot, 4], form: [this.form, 3], drift: [this.streak, 3] },
      spec,
    )
    if (spec.falling) {
      this.rain = drops(8500, spec.falling)
      scene.add(this.rain)
    }
    if (spec.rings) {
      this.splash = puffs(
        SPLASHES,
        { spot: [this.hits, 4], form: [this.kinds, 3], drift: [new Float32Array(SPLASHES * 3), 3] },
        spec,
      )
      scene.add(this.splash)
    }
    scene.add(this.plume)
  }

  private show(shown: boolean) {
    this.plume.visible = shown
    if (this.rain) this.rain.visible = shown
    if (this.splash) this.splash.visible = shown
  }

  hide() {
    this.show(false)
  }

  update(race: Race, camera: T.Camera, time: number, dt: number) {
    this.show(true)
    this.travel.subVectors(camera.position, this.last).divideScalar(Math.max(dt, 1e-3))
    // A cut of the camera is not a speed.
    if (dt > 0 && this.travel.lengthSq() < 250 ** 2) this.air.lerp(this.travel, 0.5)
    else this.air.set(0, 0, 0)
    this.last.copy(camera.position)
    if (this.rain) {
      this.rain.material.uniforms.time.value = time % 512
      this.rain.material.uniforms.travel.value.copy(this.air)
    }
    this.throw(race, dt)
    this.boil(race, time % 512)
    upload(this.plume)
    this.plume.geometry.getAttribute('drift').needsUpdate = true
    if (this.splash) this.strike(race, dt)
  }

  /** The camera's smoothed velocity. */
  private air = new T.Vector3()

  /** Whether a ship is throwing anything up, and how hard, 0..1. */
  private stirs(race: Race, p: Race['pilots'][number], reach: number) {
    if (p.wrecked || p.falling || p.air > 2.5 || p.speed < 25) return 0
    const gap = race.track.gap(race.player.distance, p.distance)
    return gap < -25 || gap > reach ? 0 : Math.min(1, (p.speed - 25) / 60)
  }

  /**
   * The sheet along each flank. It is placed afresh every frame from the clock, so it is as
   * unbroken at any speed and frame rate as the hull it clings to.
   */
  private boil(race: Race, time: number) {
    const { sheet } = this.spec
    const count = Math.min(SHEET, sheet?.count ?? 0)
    for (const [i, p] of race.pilots.entries()) {
      const force = this.stirs(race, p, 130)
      for (let j = 0; j < SHEET; j++) {
        const k = PLUMES + i * SHEET + j
        if (!sheet || !force || j >= count) {
          this.form[k * 3] = this.spot[k * 4 + 3] = 0
          continue
        }
        const [a, b, c, d] = this.seeds.subarray(j * 4, j * 4 + 4)
        const side = j % 2 ? 1 : -1
        // Born by the nose and torn off aft, spreading and rising as it goes.
        const phase = wrap(time * (2.6 + 1.7 * a) + b, 1)
        const back = -2.3 + phase * (5.4 + 1.6 * c)
        const out = 1.3 + 0.55 * Math.sin((back + 2.3) * 0.6) + phase * (0.5 + 1.1 * d) + Math.sin(time * 9 + j) * 0.12
        const height = 0.18 + sheet.height * Math.sqrt(phase) * (0.35 + 0.65 * c) + Math.sin(time * 13 + j * 2.1) * 0.08
        const f = race.track.at(p.distance - back, this.frame, p.branch)
        f.point(p.lane + side * out, height + p.air * 0.7, this.at).toArray(this.spot, k * 4)
        this.spot[k * 4 + 3] = sheet.size * (0.55 + 1.3 * phase) * (0.8 + 0.4 * d)
        this.form[k * 3] = sheet.opacity * force * Math.min(1, phase * 5) * (1 - phase * phase)
        this.form[k * 3 + 1] = wrap(a + j * 0.37, 1)
        this.form[k * 3 + 2] = -1
        const carry = p.speed * 0.9
        this.streak[k * 3] = f.forward.x * carry - this.air.x
        this.streak[k * 3 + 1] = f.forward.y * carry - this.air.y
        this.streak[k * 3 + 2] = f.forward.z * carry - this.air.z
      }
    }
  }

  /** The plume behind each ship and the grains flung off it. */
  private throw(race: Race, dt: number) {
    const { wake, grains } = this.spec
    for (const [i, p] of race.pilots.entries()) {
      const force = this.stirs(race, p, 240)
      if (!force) continue
      const near = race.track.gap(race.player.distance, p.distance) <= 90 ? 1 : 0.2
      for (const [slot, part] of [wake, grains].entries()) {
        if (!part) continue
        const due = i * 2 + slot
        this.owed[due] += dt * force * near * part.rate
        for (; this.owed[due] >= 1; this.owed[due]--) {
          const k = this.head
          this.head = (this.head + 1) % PLUMES
          const side = Math.random() < 0.5 ? -1 : 1
          const plume = !slot
          const back = plume ? 3 + Math.random() * 6 : -2.6 + Math.random() * 5.4
          const f = race.track.at(p.distance - back, this.frame, p.branch)
          const beam = plume ? Math.random() * 1.8 : 2.1 + Math.random() * 0.9
          f.point(p.lane + side * beam, 0.15 + Math.random() * 0.4 + p.air * 0.7, this.at)
          this.at.toArray(this.spot, k * 4)
          const [least, spread] = grains?.carry ?? [0.7, 0.24]
          const carry = p.speed * (plume ? 0.34 : least + Math.random() * spread),
            out = side * (plume ? Math.random() * 3 : grains!.out * (0.3 + 0.7 * Math.random())),
            up = plume ? 0.2 + Math.random() * 0.9 : 0.5 + Math.random() ** 2 * grains!.up
          this.velocity[k * 3] = f.forward.x * carry + f.right.x * out + f.up.x * up
          this.velocity[k * 3 + 1] = f.forward.y * carry + f.right.y * out + f.up.y * up
          this.velocity[k * 3 + 2] = f.forward.z * carry + f.right.z * out + f.up.z * up
          this.age[k] = 0
          this.life[k] = plume ? wake!.life * (0.65 + Math.random() * 0.7) : grains!.life * (0.45 + Math.random())
          this.form[k * 3 + 1] = Math.random()
          this.wake[k] = Number(plume)
        }
      }
    }
    const drag = Math.exp(-1.6 * dt)
    for (let k = 0; k < PLUMES; k++) {
      if (this.age[k] >= this.life[k]) {
        this.form[k * 3] = this.spot[k * 4 + 3] = 0
        continue
      }
      this.age[k] += dt
      const t = Math.min(1, this.age[k] / this.life[k])
      const plume = this.wake[k]
      this.velocity[k * 3 + 1] -= (plume ? 0.5 : (grains?.gravity ?? 9)) * dt
      // What rides with the ship is not slowed as a drop flung from it is.
      const slowed = plume || !grains?.carry ? drag : 1
      for (let c = 0; c < 3; c++) {
        this.velocity[k * 3 + c] *= slowed
        this.spot[k * 4 + c] += this.velocity[k * 3 + c] * dt
      }
      const [from, to] = wake?.size ?? [1, 2]
      this.spot[k * 4 + 3] = plume ? from + (to - from) * t : 0.04
      this.form[k * 3] = (plume ? (wake?.opacity ?? 0) : (grains?.opacity ?? 0)) * (1 - t) * Math.min(1, t * 6)
      this.form[k * 3 + 2] = plume ? 0 : 2
      this.streak[k * 3] = this.velocity[k * 3] - this.air.x
      this.streak[k * 3 + 1] = this.velocity[k * 3 + 1] - this.air.y
      this.streak[k * 3 + 2] = this.velocity[k * 3 + 2] - this.air.z
    }
  }

  private strike(race: Race, dt: number) {
    const track = race.track,
      me = race.player
    for (let k = 0; k < SPLASHES; k++) {
      this.since[k] += dt
      if (this.since[k] > 0.2) {
        this.since[k] = Math.random() * 0.06
        const d = me.distance - 4 + Math.random() ** 1.5 * 55
        const width = track.branches[me.branch]?.halfWidth ?? track.route.halfWidth
        const f = track.at(d, this.frame, me.branch)
        f.point((Math.random() * 2 - 1) * (width - 0.3), 0.1, this.at).toArray(this.hits, k * 4)
        this.kinds[k * 3 + 1] = Math.random()
        this.kinds[k * 3 + 2] = 1
      }
      const t = Math.min(1, this.since[k] / 0.2)
      this.hits[k * 4 + 3] = 0.1 + t * 0.38
      this.kinds[k * 3] = (1 - t) * 0.3
    }
    upload(this.splash!)
  }
}

function upload(mesh: T.Mesh<T.InstancedBufferGeometry, T.Material>) {
  mesh.geometry.getAttribute('spot').needsUpdate = true
  mesh.geometry.getAttribute('form').needsUpdate = true
}
