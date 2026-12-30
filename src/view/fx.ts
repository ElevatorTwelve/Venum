/*
 * Every transient on the track: explosions, sparks, weapon fire, mines, goo and wreckage.
 * Everything is pooled when the race loads; an event only rewrites what is already there.
 */
import * as T from 'three'
import { BEAM_TIME, GOO_LIFE, type Goo, type Race, type Round } from '../race/race.ts'
import { HULLS, PAINTS } from '../race/catalog.ts'
import type { Pilot } from '../race/pilot.ts'
import type { RaceEvent } from '../race/flight.ts'
import { Frame } from '../race/track.ts'
import { clamp, lerp, wrap } from '../util.ts'
import { texture, type Assets } from './assets.ts'

let cloud: T.Texture | undefined
/** A ragged ball of overlapping lobes, far denser than the engine flare. */
export function smokeMap() {
  if (!cloud) {
    cloud = texture(128, 128, c => {
      for (let i = 0; i < 11; i++) {
        const x = 64 + Math.cos(i * 2.4) * i * 3,
          y = 64 + Math.sin(i * 2.4) * i * 3,
          r = 33 - i
        const g = c.createRadialGradient(x, y - r * 0.3, 1, x, y, r)
        g.addColorStop(0, '#ffffff')
        g.addColorStop(0.65, '#9a9a9ae0')
        g.addColorStop(1, '#55555500')
        c.fillStyle = g
        c.fillRect(x - r, y - r, r * 2, r * 2)
      }
    })
    cloud.userData.shared = true
  }
  return cloud
}

type RGB = [number, number, number]
type Kind = {
  life: number
  /** Diameter at birth and death, metres. */
  size: [number, number]
  from: RGB
  to: RGB
  alpha: number
  drag: number
  fall: number
  /** Seconds of travel the streak covers. */
  stretch: number
  /** Colour a third of the way through, for ramps that are not a straight fade. */
  mid?: RGB
}
const kind = (
  life: number,
  size: [number, number],
  from: RGB,
  to: RGB,
  alpha = 1,
  drag = 0,
  fall = 0,
  stretch = 0,
  mid?: RGB,
): Kind => ({ life, size, from, to, alpha, drag, fall, stretch, mid })

// Colours above 1 are what the HDR pass turns into bloom. Drag is slight: ships carry their
// wreckage at racing speed, and anything braked hard would vanish behind the camera at once.
const SPARK = kind(0.5, [0.042, 0.018], [6, 4.2, 1.8], [3.2, 0.55, 0.02], 1, 0.7, 19, 0.034)
const ARC = kind(0.32, [0.11, 0.04], [3, 5, 8], [2, 0.6, 5], 1, 2.5, 4, 0.03)
const FLASH = kind(0.12, [2.5, 6], [3.6, 1.8, 0.45], [1.6, 0.35, 0.02], 0.7)
const ZAP = kind(0.22, [3, 10], [2.5, 4.5, 9], [1.4, 0.4, 4])
// Hot core, then orange, then soot. Fire covers what is behind it rather than adding up to white.
const FIRE = kind(0.75, [1.6, 4.8], [2.8, 1.15, 0.16], [0.035, 0.025, 0.022], 0.9, 0.7, -2, 0, [0.95, 0.17, 0.008])
const SMOKE = kind(1.5, [1.2, 5], [0.2, 0.17, 0.16], [0.07, 0.07, 0.08], 0.75, 0.5, -3)
const HAZE = kind(0.8, [0.9, 3.2], [0.1, 0.085, 0.085], [0.07, 0.07, 0.08], 0.72, 0.3, -3.5)
const FLAME = kind(0.28, [0.85, 0.3], [6, 2.6, 0.5], [2, 0.2, 0.02], 0.9, 0.3, -5)
const DUST = kind(0.75, [0.8, 3.4], [0.55, 0.5, 0.45], [0.28, 0.26, 0.24], 0.68, 1, -1)
const HEAL = kind(0.8, [0.34, 0.08], [0.7, 6, 3], [0.1, 2.5, 1.2], 1, 1, -3)
const BLOB = kind(0.9, [0.55, 0.28], [1, 1, 1], [0.6, 0.6, 0.6], 0.95, 0.8, 17, 0.015)
const PICK = kind(0.4, [0.4, 0.1], [5, 5, 5], [2, 2, 2], 1, 3, 6, 0.035)
const GLINT = kind(0.28, [2, 5], [2, 2, 2], [1, 1, 1], 0.8)
const EMBER = kind(0.12, [0.9, 1.6], [7, 4.5, 1.6], [3, 1, 0.2])

// Position, velocity, gravity axis, age, life, size 0/1, colour 0/1, alpha, drag, fall, stretch.
const STRIDE = 26
const AGE = 9
const LIFE = 10
const MID = 23
/** Share of a life at which the middle colour peaks. */
const TURN = 0.35

const particleVertex = `
  attribute vec3 centre, axis;
  attribute vec4 shade;
  attribute float size;
  varying vec2 tex;
  varying vec4 tone;
  void main(){
    tex=uv;
    tone=shade;
    vec4 mv=modelViewMatrix*vec4(centre,1.);
    vec4 tail=mv-modelViewMatrix*vec4(axis,0.);
    // Measured on screen, so that sparks coming at the camera streak outwards too.
    vec2 along=(mv.xy/max(.5,-mv.z)-tail.xy/max(.5,-tail.z))*max(.5,-mv.z);
    // Short near the lens, where the pod camera would otherwise see slabs.
    float len=min(length(along),min(3.5,.14*max(0.,-mv.z)));
    vec2 x=len>1e-4 ? normalize(along) : vec2(1.,0.);
    // Nothing may fill more than a small part of the view just because it passes the lens.
    float wide=min(size,.5*max(0.,-mv.z));
    #ifdef HOT
      // A spark stays a thread, however close it flies.
      wide=min(wide,.0045*max(0.,-mv.z));
    #endif
    #ifndef MAPPED
      // Bare quads within 3 m would draw as solid white ovals: thin and fade them.
      float clear=clamp((-mv.z-.6)/2.4,0.,1.);
      wide*=mix(.25,1.,clear);
      tone.a*=clear;
    #endif
    mv.xy+=x*position.x*(wide+len)+vec2(-x.y,x.x)*position.y*wide;
    gl_Position=projectionMatrix*mv;
  }
`

/** A ring buffer of camera-facing quads drawn in one call. The oldest gives way when full. */
export class Particles {
  readonly capacity: number
  mesh: T.Mesh<T.InstancedBufferGeometry, T.ShaderMaterial>
  private data: Float32Array
  private head = 0
  private centre: T.InstancedBufferAttribute
  private axis: T.InstancedBufferAttribute
  private shade: T.InstancedBufferAttribute
  private size: T.InstancedBufferAttribute

  /** `hot` draws streaks with a white-hot head that cools to orange along the tail. */
  constructor(
    capacity: number,
    map: T.Texture | null,
    blending: T.Blending = T.AdditiveBlending,
    hot = false,
  ) {
    this.capacity = capacity
    this.data = new Float32Array(capacity * STRIDE)
    const quad = new T.PlaneGeometry(1, 1)
    const g = new T.InstancedBufferGeometry()
    g.index = quad.index
    g.setAttribute('position', quad.getAttribute('position'))
    g.setAttribute('uv', quad.getAttribute('uv'))
    const attribute = (name: string, width: number) => {
      const a = new T.InstancedBufferAttribute(new Float32Array(capacity * width), width)
      g.setAttribute(name, a.setUsage(T.DynamicDrawUsage))
      return a
    }
    this.centre = attribute('centre', 3)
    this.axis = attribute('axis', 3)
    this.shade = attribute('shade', 4)
    this.size = attribute('size', 1)
    g.instanceCount = 0
    this.mesh = new T.Mesh(
      g,
      new T.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending,
        uniforms: { map: { value: map } },
        defines: map ? { MAPPED: '' } : hot ? { HOT: '' } : {},
        vertexShader: particleVertex,
        fragmentShader: `
          uniform sampler2D map;
          varying vec2 tex;
          varying vec4 tone;
          void main(){
            #ifdef MAPPED
              vec4 t=texture2D(map,tex);
              gl_FragColor=vec4(tone.rgb*(.35+.65*t.r),tone.a*t.a);
            #else
              float a=max(0.,1.-length(tex*2.-1.));
              #ifdef HOT
                float lead=smoothstep(.15,.75,tex.x);
                float core=max(0.,1.-abs(tex.y*2.-1.)*2.2)*lead;
                vec3 tail=tone.r>tone.b ? tone.rgb*vec3(.55,.28,.12) : tone.rgb*.4;
                float peak=max(tone.r,max(tone.g,tone.b));
                gl_FragColor=vec4(mix(tail,tone.rgb,lead)+vec3(peak*core*.6),tone.a*min(1.,a*2.2));
              #else
                gl_FragColor=vec4(tone.rgb,tone.a*min(1.,a*1.9));
              #endif
            #endif
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }
        `,
      }),
    )
    this.mesh.frustumCulled = false
    this.mesh.userData.unculled = 'pooled particles, placed anywhere on the course'
    this.mesh.renderOrder = blending === T.NormalBlending ? 2 : 3
    this.mesh.visible = false
  }

  get alive() {
    const d = this.data
    let n = 0
    for (let i = 0; i < d.length; i += STRIDE) if (d[i + AGE] < d[i + LIFE]) n++
    return n
  }

  private next() {
    const i = this.head * STRIDE
    this.head = (this.head + 1) % this.capacity
    return i
  }

  spawn(k: Kind, at: T.Vector3, velocity: T.Vector3, up: T.Vector3, scale = 1, tint?: T.Color) {
    const d = this.data,
      i = this.next()
    at.toArray(d, i)
    velocity.toArray(d, i + 3)
    up.toArray(d, i + 6)
    d[i + AGE] = 0
    d[i + LIFE] = k.life * (0.7 + Math.random() * 0.6)
    d[i + 11] = k.size[0] * scale
    d[i + 12] = k.size[1] * scale
    for (let c = 0; c < 3; c++) {
      const t = tint ? (c === 0 ? tint.r : c === 1 ? tint.g : tint.b) : 1
      d[i + 13 + c] = k.from[c] * t
      d[i + 16 + c] = k.to[c] * t
      d[i + MID + c] = (k.mid ? k.mid[c] : lerp(k.from[c], k.to[c], TURN)) * t
    }
    d[i + 19] = k.alpha
    d[i + 20] = k.drag
    d[i + 21] = k.fall
    d[i + 22] = k.stretch
  }

  /** A single-frame streak from `at - axis/2` to `at + axis/2`. */
  put(at: T.Vector3, axis: T.Vector3 | null, r: number, g: number, b: number, size: number, alpha = 1) {
    const d = this.data,
      i = this.next()
    d.fill(0, i, i + STRIDE)
    at.toArray(d, i)
    // Stored as a velocity with one second of stretch.
    axis?.toArray(d, i + 3)
    d[i + LIFE] = 1e-6
    d[i + 11] = d[i + 12] = size
    d[i + 13] = d[i + 16] = d[i + MID] = r
    d[i + 14] = d[i + 17] = d[i + MID + 1] = g
    d[i + 15] = d[i + 18] = d[i + MID + 2] = b
    d[i + 19] = alpha
    d[i + 22] = 1
  }

  clear() {
    for (let i = 0; i < this.capacity; i++) this.data[i * STRIDE + LIFE] = 0
    this.head = 0
  }

  age(dt: number) {
    const d = this.data
    for (let i = 0; i < d.length; i += STRIDE) {
      if (d[i + AGE] >= d[i + LIFE]) continue
      d[i + AGE] += dt
      const keep = Math.exp(-d[i + 20] * dt)
      for (let c = 0; c < 3; c++) {
        d[i + 3 + c] = d[i + 3 + c] * keep - d[i + 6 + c] * d[i + 21] * dt
        d[i + c] += d[i + 3 + c] * dt
      }
    }
  }

  /** `camera` is the velocity of the viewer, which streaks are measured against. */
  write(camera?: T.Vector3) {
    const d = this.data
    const centre = this.centre.array,
      axis = this.axis.array,
      shade = this.shade.array,
      size = this.size.array
    let n = 0
    for (let i = 0; i < d.length; i += STRIDE) {
      if (d[i + AGE] >= d[i + LIFE]) continue
      const t = d[i + AGE] / d[i + LIFE]
      const moving = camera && d[i + LIFE] > 1e-5
      for (let c = 0; c < 3; c++) {
        centre[n * 3 + c] = d[i + c]
        const own = moving ? camera.getComponent(c) : 0
        axis[n * 3 + c] = (d[i + 3 + c] - own) * d[i + 22]
        shade[n * 4 + c] =
          t < TURN
            ? lerp(d[i + 13 + c], d[i + MID + c], t / TURN)
            : lerp(d[i + MID + c], d[i + 16 + c], (t - TURN) / (1 - TURN))
      }
      shade[n * 4 + 3] = d[i + 19] * (1 - t * t)
      size[n] = lerp(d[i + 11], d[i + 12], t)
      n++
    }
    this.mesh.geometry.instanceCount = n
    this.mesh.visible = n > 0
    if (!n) return
    for (const a of [this.centre, this.axis, this.shade, this.size]) {
      a.clearUpdateRanges()
      a.addUpdateRange(0, n * a.itemSize)
      a.needsUpdate = true
    }
  }
}

const RINGS = 8
const DEBRIS = 80
const BEAMS = 4
const MINES = 24
const PUDDLES = 16
const WRECKS = 8
const BOLTS = 8
const GOO_GRID = 8

type Ring = { mesh: T.Mesh<T.BufferGeometry, T.MeshBasicMaterial>; age: number; life: number; radius: number }
type Chunk = {
  age: number
  life: number
  size: number
  at: T.Vector3
  velocity: T.Vector3
  up: T.Vector3
  /** Height of the road along `up`, to bounce on. */
  floor: number
  color: T.Color
  spin: T.Vector3
}
type Wreck = { age: number; at: T.Vector3; up: T.Vector3; color: T.Color; gum: boolean; next: number }
type Puddle = { mesh: T.Mesh<T.BufferGeometry, T.ShaderMaterial>; of: Goo | null }

const WHITE = new T.Color(1, 1, 1)

function beamMaterial(color: RGB, soft: number) {
  return new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    uniforms: { color: { value: new T.Vector3(...color) }, soft: { value: soft }, time: { value: 0 } },
    vertexShader: `
      varying float facing, along;
      void main(){
        vec4 p=modelViewMatrix*vec4(position,1.);
        facing=abs(dot(normalize(normalMatrix*normal),normalize(-p.xyz)));
        along=position.y*length(modelMatrix[1].xyz);
        gl_Position=projectionMatrix*p;
      }
    `,
    fragmentShader: `
      uniform vec3 color;
      uniform float soft, time;
      varying float facing, along;
      void main(){
        float flow=.82+.18*sin(along*2.3-time*70.);
        gl_FragColor=vec4(color*flow,pow(facing,soft));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  })
}

const gooShader = {
  vertexShader: `
    varying vec2 at;
    void main(){
      at=uv*2.-1.;
      gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
    }
  `,
  fragmentShader: `
    uniform vec3 color;
    uniform float time, fade, seed;
    varying vec2 at;
    float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
    float noise(vec2 p){
      vec2 i=floor(p), f=fract(p);
      f=f*f*(3.-2.*f);
      return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);
    }
    float blob(vec2 p){
      float a=atan(p.y,p.x+1e-5);
      return length(p)+(noise(vec2(a*2.3+seed,seed))-.3)*.34+(noise(vec2(a*6.+seed*3.,2.))-.5)*.16;
    }
    float height(vec2 p){
      return (1.-smoothstep(.62,1.,blob(p)))*.55+noise(p*4.+seed+vec2(time*.3,-time*.2))*.2;
    }
    void main(){
      float d=blob(at);
      if(d>1.) discard;
      float h=height(at);
      vec3 n=normalize(vec3(h-height(at+vec2(.05,0.)),h-height(at+vec2(0.,.05)),.09));
      float spec=pow(max(0.,dot(n,normalize(vec3(.35,.5,.8)))),26.);
      vec2 g=at*4.5, cell=floor(g);
      float grow=fract(hash(cell+seed)*7.+time*(.25+.3*hash(cell)));
      float bubble=(1.-smoothstep(.02,.07,abs(length(fract(g)-.5)-grow*.36)))*(1.-grow)*step(.45,hash(cell+4.));
      float lip=smoothstep(.82,.97,d);
      vec3 c=color*(.42+.55*h+.9*lip)+color*bubble*1.4+vec3(2.6)*spec+vec3(.5)*bubble*spec;
      gl_FragColor=vec4(c,(.9-.14*h)*(1.-smoothstep(.95,1.,d))*fade);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }
  `,
}

/** Transients are written wherever the action is, from pools. */
const POOLED = 'pooled effect, placed anywhere on the course'

export class Effects {
  sparks: Particles
  fire: Particles
  glow: Particles
  smoke: Particles
  /** Rewritten every frame: tracers, arcs, strands and speed lines. */
  lines: Particles
  private aging: Particles[]
  private written: Particles[]
  private bolts: T.Sprite[] = []
  private rings: Ring[] = []
  private ring = 0
  private chunks: Chunk[] = []
  private chunk = 0
  private debris: T.InstancedMesh
  private beams: { core: T.Mesh; halo: T.Mesh }[] = []
  private core = beamMaterial([10, 5, 5], 0.6)
  private halo = beamMaterial([5, 0.2, 0.45], 1.6)
  private mines: T.InstancedMesh[]
  private puddles: Puddle[] = []
  private wrecks: Wreck[] = []
  private wreck = 0
  private lamp = new T.PointLight(0x37c6ff, 0, 22)
  /** Rounds fired per pilot, to alternate between the two barrels. */
  private shots = new Uint32Array(8)
  private smoulder = new Float32Array(8)
  private heal = new Float32Array(8)
  private frame = new Frame()
  private at = new T.Vector3()
  private to = new T.Vector3()
  private v = new T.Vector3()
  private axis = new T.Vector3()
  private up = new T.Vector3()
  private dummy = new T.Object3D()
  private tint = new T.Color()
  private time = 0
  private detail = 1

  constructor(scene: T.Scene, assets: Assets) {
    this.sparks = new Particles(900, null, T.AdditiveBlending, true)
    this.fire = new Particles(240, smokeMap(), T.NormalBlending)
    this.glow = new Particles(128, assets.glow)
    this.smoke = new Particles(240, smokeMap(), T.NormalBlending)
    this.lines = new Particles(384, null)
    // Over the smoke it has not yet turned into.
    this.fire.mesh.renderOrder = 2.5
    for (const p of [this.smoke, this.fire, this.glow, this.sparks, this.lines]) scene.add(p.mesh)
    this.aging = [this.sparks, this.fire, this.glow, this.smoke]
    this.written = [...this.aging, this.lines]

    for (let i = 0; i < BOLTS; i++) {
      const bolt = assets.flare(0xff6841, 3.3, 3.3, 2)
      bolt.material.color.multiplyScalar(2.6)
      const heart = assets.flare(0xffed91, 0.48, 0.48, 1.7)
      heart.material.color.multiplyScalar(5)
      bolt.add(heart)
      bolt.visible = false
      this.bolts.push(bolt)
      scene.add(bolt)
    }

    const band = new T.RingGeometry(0.92, 1, 56).rotateX(-Math.PI / 2)
    for (let i = 0; i < RINGS; i++) {
      const mesh = new T.Mesh(
        band,
        new T.MeshBasicMaterial({
          transparent: true,
          depthWrite: false,
          side: T.DoubleSide,
          blending: T.AdditiveBlending,
        }),
      )
      mesh.visible = false
      this.rings.push({ mesh, age: 1, life: 1, radius: 1 })
      scene.add(mesh)
    }

    this.debris = new T.InstancedMesh(
      new T.TetrahedronGeometry(1),
      new T.MeshStandardMaterial({ metalness: 0.55, roughness: 0.4, emissive: 0x2a0d02 }),
      DEBRIS,
    )
    this.debris.frustumCulled = false
    this.debris.userData.unculled = POOLED
    for (let i = 0; i < DEBRIS; i++) {
      this.debris.setColorAt(i, WHITE)
      this.chunks.push({
        age: 1,
        life: 0,
        size: 0,
        at: new T.Vector3(),
        velocity: new T.Vector3(),
        up: new T.Vector3(),
        floor: 0,
        color: new T.Color(),
        spin: new T.Vector3(),
      })
    }
    this.debris.count = 0
    scene.add(this.debris)

    const rod = new T.CylinderGeometry(1, 1, 1, 10, 1, true)
    for (let i = 0; i < BEAMS; i++) {
      const core = new T.Mesh(rod, this.core),
        halo = new T.Mesh(rod, this.halo)
      core.visible = halo.visible = false
      core.frustumCulled = halo.frustumCulled = false
      core.userData.unculled = halo.userData.unculled = POOLED
      this.beams.push({ core, halo })
      scene.add(halo, core)
    }

    const violet = new T.Color(0xd66bff)
    const part = (geometry: T.BufferGeometry, material: T.Material) => {
      const mesh = new T.InstancedMesh(geometry, material, MINES)
      mesh.count = 0
      mesh.frustumCulled = false
      mesh.userData.unculled = POOLED
      scene.add(mesh)
      return mesh
    }
    this.mines = [
      part(
        new T.CylinderGeometry(0.72, 1, 0.4, 8),
        new T.MeshStandardMaterial({ color: 0x252a36, metalness: 0.8, roughness: 0.34 }),
      ),
      part(
        new T.SphereGeometry(0.46, 14, 8),
        new T.MeshBasicMaterial({ color: violet.clone().multiplyScalar(5) }),
      ),
      part(
        new T.TorusGeometry(1.5, 0.08, 5, 24).rotateX(Math.PI / 2),
        new T.MeshBasicMaterial({
          color: violet.clone().multiplyScalar(3),
          transparent: true,
          depthWrite: false,
          blending: T.AdditiveBlending,
        }),
      ),
    ]

    for (let i = 0; i < PUDDLES; i++) {
      const geometry = new T.PlaneGeometry(2, 2, GOO_GRID, GOO_GRID)
      const mesh = new T.Mesh(
        geometry,
        new T.ShaderMaterial({
          ...gooShader,
          transparent: true,
          depthWrite: false,
          side: T.DoubleSide,
          polygonOffset: true,
          polygonOffsetFactor: -2,
          uniforms: {
            color: { value: new T.Color() },
            time: { value: 0 },
            fade: { value: 0 },
            seed: { value: i * 1.73 },
          },
        }),
      )
      mesh.frustumCulled = false
      mesh.userData.unculled = POOLED
      mesh.visible = false
      this.puddles.push({ mesh, of: null })
      scene.add(mesh)
    }

    for (let i = 0; i < WRECKS; i++)
      this.wrecks.push({
        age: 9,
        at: new T.Vector3(),
        up: new T.Vector3(),
        color: new T.Color(),
        gum: false,
        next: 0,
      })

    // Boost light thrown by the nearest rival. The player has its own in the world.
    scene.add(this.lamp)
  }

  /** The low setting drops the rival light from every shader, rather than running it at zero. */
  quality(high: boolean) {
    this.lamp.visible = high
  }

  /** Live and maximum entries of every pool. */
  usage() {
    const particles = (p: Particles) => [p.alive, p.capacity]
    return {
      sparks: particles(this.sparks),
      fire: particles(this.fire),
      glow: particles(this.glow),
      smoke: particles(this.smoke),
      lines: particles(this.lines),
      rings: [this.rings.filter(r => r.mesh.visible).length, RINGS],
      debris: [this.debris.count, DEBRIS],
      mines: [this.mines[0].count, MINES],
      puddles: [this.puddles.filter(p => p.mesh.visible).length, PUDDLES],
    }
  }

  // A point beside a ship, in its road frame. Leaves that frame in `this.frame`.
  private locate(r: Race, p: Pilot, out: T.Vector3, side = 0, height = 0, ahead = 0) {
    const f = r.track.at(p.distance, this.frame, p.branch)
    return f.point(p.lane + side, 1.46 + p.air + height, out).addScaledVector(f.forward, ahead)
  }

  // A velocity in the frame left by `locate`.
  private go(forward: number, right: number, up: number) {
    const f = this.frame
    return this.v
      .copy(f.forward)
      .multiplyScalar(forward)
      .addScaledVector(f.right, right)
      .addScaledVector(f.up, up)
  }

  private count(n: number) {
    return Math.ceil(n * this.detail)
  }

  private shockwave(
    at: T.Vector3,
    up: T.Vector3,
    radius: number,
    life: number,
    color: T.ColorRepresentation,
    power = 2,
  ) {
    const ring = this.rings[this.ring]
    this.ring = (this.ring + 1) % RINGS
    ring.age = 0
    ring.life = life
    ring.radius = radius
    ring.mesh.position.copy(at)
    ring.mesh.quaternion.setFromUnitVectors(this.axis.set(0, 1, 0), up)
    ring.mesh.material.color.set(color).multiplyScalar(power)
    ring.mesh.scale.setScalar(0.3)
    ring.mesh.visible = true
  }

  // Random directions around the carried velocity.
  private spray(
    pool: Particles,
    k: Kind,
    n: number,
    at: T.Vector3,
    carry: number,
    out: number,
    rise: number,
    scale = 1,
    tint?: T.Color,
  ) {
    for (let i = this.count(n); i > 0; i--) {
      const a = Math.random() * Math.PI * 2,
        s = out * (0.25 + Math.random() * 0.75)
      pool.spawn(
        k,
        at,
        this.go(carry + Math.cos(a) * s, Math.sin(a) * s, rise * (Math.random() * 1.4 - 0.2)),
        this.frame.up,
        scale,
        tint,
      )
    }
  }

  private explode(at: T.Vector3, carry: number, scale: number) {
    const up = this.frame.up
    this.glow.spawn(FLASH, at, this.go(carry, 0, 0), up, scale)
    this.spray(this.fire, FIRE, 9 * scale, at, carry, 8 * scale, 5 * scale, scale)
    this.spray(this.sparks, SPARK, 28 * scale, at, carry, 26, 14)
    this.spray(this.smoke, SMOKE, 4 * scale, at, carry * 0.6, 5, 2, scale * 0.8)
  }

  private shatter(at: T.Vector3, carry: number, color: T.Color, n: number) {
    const up = this.frame.up
    for (let i = this.count(n); i > 0; i--) {
      const c = this.chunks[this.chunk]
      this.chunk = (this.chunk + 1) % DEBRIS
      c.age = 0
      c.life = 1.3 + Math.random() * 1.1
      c.size = 0.16 + Math.random() ** 2 * 0.5
      c.at.copy(at)
      c.up.copy(up)
      c.floor = at.dot(up) - 1.35
      c.velocity.copy(this.go(carry + (Math.random() - 0.5) * 22, (Math.random() - 0.5) * 22, Math.random() * 15))
      c.color.copy(i % 3 ? color : this.tint.setRGB(0.04, 0.05, 0.07))
      c.spin.set(Math.random() * 14, Math.random() * 14, Math.random() * 14)
    }
  }

  private visible(r: Race, p: Pilot) {
    if (!p.id) return true
    const gap = r.track.gap(r.player.distance, p.distance)
    return !p.finish && gap > -30 && gap < 330
  }

  private paint(p: Pilot) {
    return this.tint.set(PAINTS[p.paint][1])
  }

  // Which of the two barrels a round left from: -1 or 1.
  private barrel(shot: number) {
    return shot & 1 ? 1 : -1
  }

  private handle(r: Race, e: RaceEvent) {
    // Events naming a victim are shown on the victim.
    const onTarget = e.kind === 'hit' || e.kind === 'tag' || e.kind === 'blast' || e.kind === 'block'
    const p = r.pilots[onTarget ? e.to : e.from]
    if (!p || !this.visible(r, p)) return
    const carry = p.speed * 0.9
    const at = this.locate(r, p, this.at, 0, 0, p.id ? 0 : 1.6)
    const up = this.frame.up
    // Kept smaller around the player's own camera.
    const near = p.id ? 1 : 0.7
    switch (e.kind) {
      case 'rail': {
        const side = e.value
        // Off the hull's own flank: a rail can be the edge of a wedge, in the middle of the road.
        const flank = p.lane + side * HULLS[p.hull].span * 0.5
        const f = this.frame
        const force = clamp(p.impact, 0.4, 1)
        for (let i = this.count(24 + 50 * force); i > 0; i--) {
          f.point(flank, 0.5 + p.air + Math.random() * 1.3, this.to).addScaledVector(
            f.forward,
            Math.random() * 3 - 1,
          )
          this.sparks.spawn(
            SPARK,
            this.to,
            this.go(p.speed * (0.35 + Math.random() * 0.55), -side * (2 + Math.random() * 15 * force), Math.random() * 11 - 1),
            up,
            0.8 + force * 0.7,
          )
        }
        f.point(flank - side * 0.2, 1.1 + p.air, this.to)
        this.glow.spawn(EMBER, this.to, this.go(carry, 0, 0), up, 0.8 + force)
        break
      }
      case 'hit':
        this.explode(at, carry, 0.85 * near)
        break
      case 'tag':
        // On the skin of the ship, facing the guns: the hull would hide anything at its centre.
        this.locate(r, p, this.to, Math.random() * 2.4 - 1.2, 0.4, -2.4)
        this.spray(this.sparks, SPARK, 14, this.to, carry, 15, 9, 1.3)
        this.glow.spawn(EMBER, this.to, this.go(carry, 0, 0), up, 1.5 * near)
        break
      case 'crash':
        this.explode(at, carry, near)
        this.shatter(at, carry, this.paint(p), 8)
        break
      case 'blast':
        this.glow.spawn(ZAP, at, this.go(carry, 0, 0), up, near)
        this.spray(this.sparks, ARC, 70, at, carry, 30, 16, 1.4)
        this.shockwave(this.locate(r, p, this.to, 0, -1.2), up, 11 * near, 0.4, 0x9a7bff)
        break
      case 'wreck': {
        const w = this.wrecks[this.wreck]
        this.wreck = (this.wreck + 1) % WRECKS
        w.age = w.next = 0
        w.gum = p.gum
        w.at.copy(at)
        w.up.copy(up)
        w.color.set(PAINTS[p.paint][1])
        this.shockwave(this.locate(r, p, this.to, 0, -1.1), up, 20 * near, 0.6, p.gum ? PAINTS[p.paint][1] : 0xff8a30)
        if (p.gum) {
          this.spray(this.smoke, BLOB, 50, at, 0, 15, 12, 1.6, w.color)
          this.glow.spawn(GLINT, at, this.go(0, 0, 0), up, 1.6, w.color)
        } else {
          this.explode(at, 0, 1.5 * near)
          this.shatter(at, 0, w.color, 26)
        }
        break
      }
      case 'fall':
        this.glow.spawn(ZAP, at, this.go(carry, 0, 0), up, 0.8)
        this.spray(this.sparks, ARC, 30, at, carry * 0.5, 12, 14)
        break
      case 'block':
        this.glow.spawn(GLINT, at, this.go(carry, 0, 0), up, near, this.tint.setRGB(0.3, 2, 2.4))
        this.spray(this.sparks, ARC, 18, at, carry, 16, 9)
        break
      case 'nova':
        this.shockwave(this.locate(r, p, this.to, 0, -0.4), up, 57, 0.5, 0xff7935)
        this.glow.spawn(FLASH, at, this.go(carry, 0, 0), up, 1.3 * near)
        break
      case 'land':
        this.locate(r, p, this.to, 0, -1.2)
        this.spray(this.smoke, DUST, 14, this.to, carry * 0.8, 9, 2)
        this.spray(this.sparks, SPARK, 20, this.to, carry, 12, 5)
        break
      case 'goo':
        this.locate(r, p, this.to, 0, -1)
        this.spray(this.smoke, BLOB, 18, this.to, carry * 0.7, 9, 8, 1, this.gooColor(r, p))
        break
      case 'power':
      case 'credit':
        this.tint.set(e.kind === 'credit' ? 0xffc02e : 0x8fe8ff)
        // Above the canopy, where the ship itself does not hide it.
        this.locate(r, p, this.to, 0, 1.2)
        this.glow.spawn(GLINT, this.to, this.go(p.speed, 0, 0), up, near, this.tint)
        this.spray(this.sparks, PICK, 24, this.to, p.speed, 9, 7, 1.3, this.tint)
        break
      case 'gun': {
        const side = this.barrel(++this.shots[p.id])
        this.locate(r, p, this.to, side * 1.75, -0.1, 1.5)
        this.glow.spawn(EMBER, this.to, this.go(p.speed, 0, 0), up, 1.3)
        this.spray(this.sparks, SPARK, 3, this.to, p.speed + 12, 4, 2)
        break
      }
      case 'beam': {
        this.locate(r, p, this.to, 0, -0.1, 3.2)
        this.glow.spawn(FLASH, this.to, this.go(carry, 0, 0), up, 0.5)
        const target = r.pilots[e.to]
        this.locate(r, target, this.to)
        this.glow.spawn(FLASH, this.to, this.go(target.speed * 0.9, 0, 0), up, 0.75)
        this.spray(this.sparks, SPARK, 34, this.to, target.speed * 0.9, 20, 12, 1.4)
        break
      }
      case 'mine':
        this.locate(r, p, this.to, 0, -1.1, -3)
        this.spray(this.sparks, ARC, 10, this.to, 0, 6, 4)
        break
    }
  }

  private gooColor(r: Race, p: Pilot) {
    for (const puddle of this.puddles) {
      const g = puddle.of
      if (g && g.branch === p.branch && Math.hypot(r.track.gap(p.distance, g.at), p.lane - g.lane) < g.radius + 2)
        return (puddle.mesh.material.uniforms.color.value as T.Color)
    }
    return this.tint.set(0xff4fa8)
  }

  update(r: Race, dt: number, high = true) {
    this.time += dt
    this.detail = high ? 1 : 0.45
    for (const pool of this.aging) pool.age(dt)
    this.lines.clear()
    this.puddleUpdate(r)
    for (const e of r.events) this.handle(r, e)
    this.ships(r, dt)
    this.projectiles(r)
    this.mineUpdate(r)
    this.wreckage(dt)
    const viewer = r.track.at(r.player.distance, this.frame, r.player.branch).forward
    this.v.copy(viewer).multiplyScalar(r.player.speed)
    for (const pool of this.written) pool.write(this.v)
    this.lights(r, high)
  }

  // Effects that last as long as a ship's condition does.
  private ships(r: Race, dt: number) {
    for (const p of r.pilots) {
      if (!this.visible(r, p) || p.falling || p.retired) continue
      this.locate(r, p, this.at)
      const up = this.frame.up
      const carry = p.speed * 0.9
      if (p.wrecked && p.jump < 0) continue
      if (p.integrity < 25) {
        this.smoulder[p.id] += dt * (p.integrity < 12 ? 34 : 20) * this.detail
        for (; this.smoulder[p.id] >= 1; this.smoulder[p.id]--) {
          this.locate(r, p, this.to, (Math.random() - 0.5) * 2.4, 0.15, -1.2 - Math.random() * 1.4)
          if (p.integrity < 12 && Math.random() < 0.6)
            this.fire.spawn(FLAME, this.to, this.go(p.speed * 0.93, 0, 1.5), up)
          else this.smoke.spawn(HAZE, this.to, this.go(carry, Math.random() - 0.5, 1.2), up)
          if (Math.random() < 0.28)
            this.sparks.spawn(SPARK, this.to, this.go(carry, Math.random() * 14 - 7, Math.random() * 8), up)
        }
      }
      if (p.zone === 'repair') {
        this.heal[p.id] += dt * 45 * this.detail
        for (; this.heal[p.id] >= 1; this.heal[p.id]--) {
          this.locate(r, p, this.to, (Math.random() - 0.5) * 4, -1 + Math.random(), Math.random() * 6 - 2)
          this.sparks.spawn(HEAL, this.to, this.go(p.speed * 0.97, 0, 2 + Math.random() * 3), up)
        }
      }
      if (p.mired) {
        const color = this.gooColor(r, p)
        for (let i = 0; i < 6; i++) {
          const side = ((i % 3) - 1) * 1.1
          const back = 3.5 + (i % 2) * 2 + Math.sin(this.time * 11 + i * 2) * 0.8
          this.locate(r, p, this.at, side, -0.7, -0.6)
          this.locate(r, p, this.to, side * 1.6, -1.35, -back)
          // Two chords give each strand its sag.
          this.v.copy(this.at).lerp(this.to, 0.55).addScaledVector(up, -0.35)
          for (const [a, b] of [
            [this.at, this.v],
            [this.v, this.to],
          ]) {
            this.axis.subVectors(b, a)
            this.up.copy(a).lerp(b, 0.5)
            this.lines.put(this.up, this.axis, color.r * 1.6, color.g * 1.6, color.b * 1.6, 0.14)
          }
        }
      }
      // Overdrive: air torn into green lines past the hull.
      if (p.power === 'speed') {
        for (let i = 0; i < this.count(14); i++) {
          const phase = wrap(this.time * 2.6 + i * 0.618, 1)
          const a = i * 2.4
          this.locate(r, p, this.to, Math.cos(a) * (2.2 + (i % 3) * 0.6), Math.sin(a) * 1.4 + 0.4, 6 - phase * 17)
          this.axis.copy(this.frame.forward).multiplyScalar(2 + phase * 3)
          this.lines.put(this.to, this.axis, 1.6, 6, 1.1, 0.13, Math.sin(phase * Math.PI))
        }
      }
    }
  }

  private projectiles(r: Race) {
    this.bolts.forEach((sprite, i) => {
      sprite.visible = !!r.bolts[i]
      if (!sprite.visible) return
      const pos = r.boltPosition(r.bolts[i])
      r.track.at(pos.distance, this.frame, pos.branch).point(pos.lane, pos.height, sprite.position)
      this.sparks.spawn(SPARK, sprite.position, this.go(30, 0, 1), this.frame.up, 1.1)
    })

    // Newest round first, so that each keeps the barrel it was fired from.
    for (let id = 0; id < r.pilots.length; id++) {
      let shot = this.shots[id]
      for (let i = r.rounds.length - 1; i >= 0; i--) {
        const round: Round = r.rounds[i]
        if (round.from !== id) continue
        const pos = r.roundPosition(round)
        const side = this.barrel(shot--) * 1.75 * (1 - round.age / round.duration)
        const f = r.track.at(pos.distance, this.frame, pos.branch)
        f.point(pos.lane + side, pos.height, this.to).addScaledVector(f.forward, 5)
        this.axis.copy(f.forward).multiplyScalar(5)
        this.lines.put(this.to, this.axis, 9, 6, 1.8, 0.2)
        this.lines.put(this.to, this.axis, 3, 1.2, 0.2, 0.4, 0.35)
      }
    }

    this.core.uniforms.time.value = this.halo.uniforms.time.value = this.time
    this.beams.forEach(({ core, halo }, i) => {
      const beam = r.beams[i]
      core.visible = halo.visible = !!beam
      if (!beam) return
      this.locate(r, r.pilots[beam.from], this.at, 0, -0.1, 3)
      this.locate(r, r.pilots[beam.to], this.to)
      this.axis.subVectors(this.to, this.at)
      const length = this.axis.length()
      this.axis.divideScalar(length || 1)
      const swell = 1 - 0.55 * clamp(beam.age / BEAM_TIME, 0, 1)
      for (const [mesh, width] of [
        [core, 0.24],
        [halo, 1.05],
      ] as const) {
        mesh.position.copy(this.at).lerp(this.to, 0.5)
        mesh.quaternion.setFromUnitVectors(this.v.set(0, 1, 0), this.axis)
        mesh.scale.set(width * swell, length, width * swell)
      }
    })
  }

  private mineUpdate(r: Race) {
    const [base, core, ring] = this.mines
    let n = 0
    for (const m of r.mines) {
      if (n === MINES) break
      const gap = r.track.gap(r.player.distance, m.at)
      if (gap < -30 || gap > 330) continue
      const f = r.track.at(m.at, this.frame, m.branch)
      const d = this.dummy
      d.quaternion.setFromUnitVectors(this.axis.set(0, 1, 0), f.up)
      const beat = Math.sin(this.time * 9 + m.at)
      f.point(m.lane, 0.3, d.position)
      d.scale.setScalar(1.35)
      d.updateMatrix()
      base.setMatrixAt(n, d.matrix)
      f.point(m.lane, 0.72, d.position)
      d.scale.setScalar(1.3 + beat * 0.22)
      d.updateMatrix()
      core.setMatrixAt(n, d.matrix)
      f.point(m.lane, 0.14, d.position)
      d.scale.setScalar(1 + wrap(this.time * 1.4 + m.at, 1) * 0.55)
      d.updateMatrix()
      ring.setMatrixAt(n, d.matrix)
      f.point(m.lane, 0.8, this.at)
      this.lines.put(this.at, null, 1.6, 0.6, 3.4, 1.9 + beat * 0.5, 0.4)
      // Arcs that jump to a new place a dozen times a second.
      const tick = Math.floor(this.time * 12)
      for (let a = 0; a < 3; a++) {
        const angle = Math.sin(tick * 12.9 + a * 78.2 + m.at) * 43758
        this.at.copy(d.position).addScaledVector(f.up, 0.45)
        for (let s = 1; s <= 3; s++) {
          const reach = s * 0.55,
            bend = angle + Math.sin(angle * s) * 0.9
          f.point(
            m.lane + Math.cos(bend) * reach,
            s === 3 ? 0.1 : 0.9 + Math.sin(angle * s * 3) * 0.45,
            this.to,
          ).addScaledVector(f.forward, Math.sin(bend) * reach)
          this.axis.subVectors(this.to, this.at)
          this.v.copy(this.at).lerp(this.to, 0.5)
          this.lines.put(this.v, this.axis, 3.5, 3, 8, 0.11)
          this.at.copy(this.to)
        }
      }
      n++
    }
    for (const mesh of this.mines) {
      mesh.count = n
      mesh.instanceMatrix.needsUpdate = true
    }
  }

  // A slot belongs to one patch of goo for as long as it lies there: its shape and colour are
  // set once, while the gumdrop that burst is still on the spot.
  private puddleUpdate(r: Race) {
    // The newest, if there are ever more than the pool holds.
    const shown = r.goo.slice(-PUDDLES)
    for (const puddle of this.puddles) {
      if (puddle.of && !shown.includes(puddle.of)) puddle.of = null
      puddle.mesh.visible = !!puddle.of
    }
    for (const goo of shown) {
      let puddle = this.puddles.find(p => p.of === goo)
      if (!puddle) this.lay(r, (puddle = this.puddles.find(p => !p.of)!), goo)
      const u = puddle.mesh.material.uniforms
      u.time.value = this.time
      u.fade.value = clamp(goo.life / 4, 0, 1) * clamp((GOO_LIFE - goo.life) * 6 + 0.4, 0, 1)
      puddle.mesh.visible = true
    }
  }

  private lay(r: Race, puddle: Puddle, goo: Goo) {
    puddle.of = goo
    const { mesh } = puddle
    const u = mesh.material.uniforms
    const source = r.pilots.find(
      p => p.gum && p.branch === goo.branch && Math.abs(r.track.gap(p.distance, goo.at)) < 1.5,
    )
    ;(u.color.value as T.Color).set(source ? PAINTS[source.paint][1] : '#ff4fa8')
    u.seed.value = wrap(goo.at * 0.37, 9)
    const position = mesh.geometry.getAttribute('position')
    const size = goo.radius * 1.1
    for (let row = 0; row <= GOO_GRID; row++) {
      const f = r.track.at(goo.at + size * (1 - (2 * row) / GOO_GRID), this.frame, goo.branch)
      for (let col = 0; col <= GOO_GRID; col++) {
        f.point(goo.lane + size * ((2 * col) / GOO_GRID - 1), 0.07, this.to)
        position.setXYZ(row * (GOO_GRID + 1) + col, this.to.x, this.to.y, this.to.z)
      }
    }
    position.needsUpdate = true
  }

  // Secondary fireballs, lingering smoke, shockwaves and tumbling parts.
  private wreckage(dt: number) {
    for (const w of this.wrecks) {
      if (w.age > 2.2) continue
      w.age += dt
      if (w.age < w.next) continue
      w.next += 0.11
      this.at.copy(w.at)
      this.at.x += Math.random() * 3 - 1.5
      this.at.z += Math.random() * 3 - 1.5
      this.at.addScaledVector(w.up, Math.random() * 1.5)
      this.v.copy(w.up).multiplyScalar(2 + Math.random() * 3)
      if (w.gum) {
        if (w.age < 0.5) this.smoke.spawn(BLOB, this.at, this.v.multiplyScalar(2), w.up, 1.3, w.color)
        continue
      }
      if (w.age < 0.5) {
        this.fire.spawn(FIRE, this.at, this.v, w.up, 1.5)
        this.glow.spawn(EMBER, this.at, this.v, w.up, 1.3)
      } else if (w.age < 0.9) this.fire.spawn(FIRE, this.at, this.v, w.up, 0.8)
      this.smoke.spawn(SMOKE, this.at, this.v, w.up, 0.9)
    }

    for (const ring of this.rings) {
      if (!ring.mesh.visible) continue
      ring.age += dt
      const t = ring.age / ring.life
      ring.mesh.scale.setScalar(lerp(0.3, ring.radius, 1 - (1 - t) ** 2))
      ring.mesh.material.opacity = 1 - t
      ring.mesh.visible = t < 1
    }

    let n = 0
    for (const c of this.chunks) {
      if (c.age >= c.life) continue
      c.age += dt
      c.velocity.addScaledVector(c.up, -24 * dt)
      c.at.addScaledVector(c.velocity, dt)
      const under = c.floor - c.at.dot(c.up)
      if (under > 0) {
        c.at.addScaledVector(c.up, under)
        const down = c.velocity.dot(c.up)
        c.velocity.addScaledVector(c.up, -1.45 * Math.min(0, down)).multiplyScalar(0.7)
      }
      const d = this.dummy
      d.position.copy(c.at)
      d.rotation.set(c.spin.x * c.age, c.spin.y * c.age, c.spin.z * c.age)
      d.scale.set(c.size, c.size * 0.45, c.size * 1.3).multiplyScalar(Math.min(1, (c.life - c.age) * 3))
      d.updateMatrix()
      this.debris.setMatrixAt(n, d.matrix)
      this.debris.setColorAt(n, c.color)
      n++
    }
    this.debris.count = n
    this.debris.instanceMatrix.needsUpdate = true
    this.debris.instanceColor!.needsUpdate = true
  }

  // On the high setting the light stays in the scene at zero: a change in the number of lights
  // picks another program for every material.
  private lights(r: Race, high: boolean) {
    this.quality(high)
    this.lamp.intensity = 0
    if (!high) return
    for (const p of r.order) {
      if (!p.id || !(p.boosting || p.padTime > 0) || p.wrecked || p.falling) continue
      const gap = r.track.gap(r.player.distance, p.distance)
      if (gap < -12 || gap > 90) continue
      this.locate(r, p, this.lamp.position, 0, -0.5, -3.4)
      this.lamp.intensity = 90
      return
    }
  }

  dispose() {
    this.debris.dispose()
  }
}
