/*
 * The molten rock: where it runs (a map of rivers and lakes made here), the surface that shows
 * it, the fountains it throws, and the light it casts up on everything above it.
 */
import * as T from 'three'
import { env, patch } from '../../shading.ts'
import { randomSource } from '../../../util.ts'

/** The square of ground the flow map covers. */
const AREA = { x: -850, z: -1650, size: 2400 }
const SIZE = 384

/** Rivers as [x, z, half width] along their way; the flow runs from first to last. */
const RIVERS: [number, number, number][][] = [
  // The one under the boost gap: the course's signature.
  [[180, -520, 10], [330, -575, 24], [430, -600, 36], [500, -590, 36], [610, -585, 26], [760, -660, 30], [1050, -690, 40]],
  // Down from the fissure and round the far side.
  [[1150, -1500, 60], [820, -1150, 40], [520, -1110, 28], [200, -1090, 22], [-90, -880, 26], [-190, -560, 30], [-430, -420, 40], [-700, -430, 40]],
  // Under the citadel.
  [[-440, -260, 20], [-90, -300, 16], [20, -370, 24], [120, -260, 14], [240, -150, 18], [380, -80, 22], [450, 110, 20], [640, 220, 30], [900, 260, 30]],
  // Along the last bend.
  [[-520, 260, 26], [-110, 150, 14], [80, 130, 12], [260, 160, 18], [330, 420, 30], [360, 700, 40]],
]
/** Lakes as [x, z, radius]. */
const LAKES: [number, number, number][] = [
  [22, -357, 38],
  [548, -215, 52],
  [790, -470, 80],
  [-330, -720, 110],
  [1000, -1300, 180],
  [-60, -130, 22],
]

let flow: T.DataTexture | undefined

/** R: how open the lava is, G and B: the way it runs. */
export function flowMap() {
  if (flow) return flow
  const data = new Uint8Array(SIZE * SIZE * 4)
  const random = randomSource(77)
  const wobble = Array.from({ length: 6 }, () => random() * 6.28)
  const segments = RIVERS.flatMap(river => river.slice(1).map((b, i) => [river[i], b]))
  for (let j = 0; j < SIZE; j++)
    for (let i = 0; i < SIZE; i++) {
      let x = AREA.x + ((i + 0.5) / SIZE) * AREA.size,
        z = AREA.z + ((j + 0.5) / SIZE) * AREA.size
      // Banks wander.
      x += 13 * Math.sin(z * 0.031 + wobble[0]) + 7 * Math.sin(z * 0.083 + x * 0.02 + wobble[1])
      z += 13 * Math.sin(x * 0.027 + wobble[2]) + 7 * Math.sin(x * 0.071 + z * 0.03 + wobble[3])
      let open = 0,
        fx = 0.7,
        fz = 0.7
      for (const [a, b] of segments) {
        const ex = b[0] - a[0],
          ez = b[1] - a[1]
        const t = Math.min(1, Math.max(0, ((x - a[0]) * ex + (z - a[1]) * ez) / (ex * ex + ez * ez)))
        const d = Math.hypot(x - a[0] - ex * t, z - a[1] - ez * t)
        const half = a[2] + (b[2] - a[2]) * t
        const share = Math.min(1, Math.max(0, 1.45 - d / half))
        if (share > open) {
          open = share
          const length = Math.hypot(ex, ez)
          fx = ex / length
          fz = ez / length
        }
      }
      for (const [lx, lz, r] of LAKES) {
        const share = Math.min(1, Math.max(0, 1.3 - Math.hypot(x - lx, z - lz) / r))
        if (share > open) {
          open = share
          fx = 0.35
          fz = 0.35
        }
      }
      data.set([open * 255, (fx * 0.5 + 0.5) * 255, (fz * 0.5 + 0.5) * 255, 255], (j * SIZE + i) * 4)
    }
  flow = new T.DataTexture(data, SIZE, SIZE)
  flow.magFilter = flow.minFilter = T.LinearFilter
  flow.needsUpdate = true
  flow.userData.shared = true
  return flow
}

const where = `
  uniform sampler2D lavaFlow;
  vec3 lavaAt(vec2 xz){ return texture2D(lavaFlow, (xz - vec2(${AREA.x}., ${AREA.z}.))/${AREA.size}.).rgb; }
`

// Black, dull red, orange, a yellow that is nearly white.
const glowOf = `
  vec3 glow(float h){
    vec3 c = mix(vec3(0.), vec3(.085,.006,.001), smoothstep(.12,.38,h));
    c = mix(c, vec3(.62,.07,.004), smoothstep(.36,.6,h));
    c = mix(c, vec3(2.1,.46,.02), smoothstep(.58,.82,h));
    return mix(c, vec3(3.6,1.6,.22), smoothstep(.82,1.04,h));
  }
`

/** The height of the lake: far enough under the deck for piers, near enough to be seen. */
export const LAKE = -28
/** The river in the gorge at the boost gap. */
export const GORGE = -15

/** The lake itself: plates of black crust adrift, bright in the joints, open in the rivers. */
export function lavaSurface(crust: T.Texture, level: number) {
  const material = new T.ShaderMaterial({
    fog: true,
    uniforms: {
      ...T.UniformsUtils.clone(T.UniformsLib.fog),
      crust: { value: crust },
      lavaFlow: { value: flowMap() },
      time: env.time,
      high: env.high,
    },
    vertexShader: `
      #include <fog_pars_vertex>
      varying vec3 spot;
      void main(){
        spot = (modelMatrix*vec4(position, 1.)).xyz;
        vec4 mvPosition = viewMatrix*vec4(spot, 1.);
        gl_Position = projectionMatrix*mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: `
      #include <fog_pars_fragment>
      uniform sampler2D crust;
      uniform float time, high;
      varying vec3 spot;
      ${where}
      ${glowOf}
      vec3 plates(vec2 uv, vec2 way){
        float a = fract(time*.045), b = fract(time*.045 + .5);
        vec3 one = texture2D(crust, uv - way*(a - .5)*.6).rgb;
        vec3 two = texture2D(crust, uv - way*(b - .5)*.6 + .37).rgb;
        return mix(one, two, abs(a - .5)*2.);
      }
      void main(){
        vec3 at = lavaAt(spot.xz);
        vec2 way = at.gb*2. - 1.;
        float open = smoothstep(.12,.75,at.r);
        vec2 uv = spot.xz/48.;
        vec3 big = texture2D(crust, uv*.17 + time*.0007).rgb;
        vec3 p = plates(uv + (big.gb - .5)*.09, way*mix(.25, 1., open));
        float surge = texture2D(crust, uv*.061 - way*time*.004).g;
        // Cold crust: black, with fine joints that glow where the rock below still moves.
        float joint = pow(p.r, 7.)*(.25 + .9*smoothstep(.35,.75,big.g + surge*.5 - .2));
        float cold = joint*.9 + pow(p.g, 3.)*.12*big.r;
        // Open flow: plates float on it, their edges eaten bright.
        float raft = smoothstep(.42,.5, fract(p.b*7.31))*(1. - smoothstep(.45,.8,p.r));
        float small = texture2D(crust, uv*3.3 - way*time*.012).r;
        float molten = .55 + .5*pow(p.r, 2.) + (surge - .5)*.55 - p.g*.22 + (small - .4)*.2;
        molten = mix(molten, .2 + p.g*.3, raft*(1. - .5*smoothstep(.7,1.,at.r)));
        float heat = mix(cold, molten, open);
        // The banks cool from orange through red.
        heat = max(heat, smoothstep(.0,.6,at.r)*.55*(1. - open)*(.4 + p.r));
        vec3 color = glow(heat) + vec3(.008,.0055,.006)*(.4 + 1.3*p.g)*(1. - open);
        color *= .9 + .1*sin(time*1.7 + big.b*30.);
        gl_FragColor = vec4(color, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #ifdef USE_FOG
          // The air takes less from what burns than from what is only lit.
          vec3 before = gl_FragColor.rgb;
          #include <fog_fragment>
          gl_FragColor.rgb = mix(gl_FragColor.rgb, before, smoothstep(.15,.8,heat)*.45);
        #endif
      }
    `,
  })
  material.userData.lava = true
  const mesh = new T.Mesh(new T.PlaneGeometry(4800, 4800).rotateX(-Math.PI / 2), material)
  mesh.position.set(280, level, -400)
  return mesh
}

/**
 * What the lake throws up on a surface: strongest low down, on faces that look at it and over
 * open flow. `lift` scales it for one material.
 */
export function lavaLit<M extends T.Material>(material: M, level: number, lift = 1) {
  patch(material, 'lava', shader => {
    Object.assign(shader.uniforms, {
      lavaFlow: { value: flowMap() },
      lavaLevel: { value: level },
      lavaLift: { value: lift },
      lavaClock: env.time,
    })
    shader.vertexShader =
      'varying vec3 lavaSpot;\n' +
      shader.vertexShader.replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vec4 lavaFrom = vec4(transformed, 1.);
        #ifdef USE_INSTANCING
          lavaFrom = instanceMatrix*lavaFrom;
        #endif
        lavaSpot = (modelMatrix*lavaFrom).xyz;`,
      )
    shader.fragmentShader =
      `varying vec3 lavaSpot;
      uniform float lavaLevel, lavaLift, lavaClock;
      ${where}
      ` +
      shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        `{
          vec3 up_ = normalize((vec4(normal,0.)*viewMatrix).xyz);
          // From below only, within a stone's throw of the flow, and nothing far from it.
          float high_ = max(lavaSpot.y - lavaLevel, 0.);
          float open_ = smoothstep(.02, .7, lavaAt(lavaSpot.xz + up_.xz*18.).r);
          float down = max(0., -up_.y);
          float facing_ = clamp(.3 - .9*up_.y, 0., 1.2);
          float flicker = .85 + .15*sin(lavaClock*2.3 + lavaSpot.x*.07 + lavaSpot.z*.05);
          float reach = exp(-high_*high_/520.)*(.12 + 2.8*open_) + exp(-high_/34.)*open_*.35;
          vec3 cast_ = vec3(1.,.17,.015) * reach*(facing_ + down*.25) * flicker * lavaLift;
          vec3 held = vec3(1.);
          #ifdef USE_COLOR
            held = clamp(vColor.rgb*1.6, .15, 1.);
          #endif
          outgoingLight += cast_ * (diffuseColor.rgb*3.2 + .006) * held;
        }
        #include <opaque_fragment>`,
      )
  })
  return material
}

/** Jets of molten rock from the lake: each a few hundred clots on their own arcs. */
export function fountains(spots: { x: number; z: number; tall: number; wide: number }[], level: number) {
  const each = 340
  const random = randomSource(31)
  const base = new T.PlaneGeometry(1, 1)
  const geometry = new T.InstancedBufferGeometry()
  geometry.index = base.index
  geometry.setAttribute('position', base.getAttribute('position'))
  geometry.setAttribute('uv', base.getAttribute('uv'))
  const from = new Float32Array(spots.length * each * 4),
    way = new Float32Array(spots.length * each * 4)
  spots.forEach((s, k) => {
    for (let i = 0; i < each; i++) {
      const at = (k * each + i) * 4
      const rise = s.tall * (0.25 + 0.75 * random() ** 1.6)
      const speed = Math.sqrt(2 * 9.8 * rise)
      const angle = random() * 6.28,
        out = random() * s.wide
      from.set([s.x, level, s.z, random()], at)
      way.set([Math.cos(angle) * out, speed, Math.sin(angle) * out, 0.28 + random() ** 2 * 0.85], at)
    }
  })
  geometry.setAttribute('from', new T.InstancedBufferAttribute(from, 4))
  geometry.setAttribute('way', new T.InstancedBufferAttribute(way, 4))
  geometry.instanceCount = spots.length * each
  const mesh = new T.Mesh(
    geometry,
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      uniforms: { time: env.time },
      vertexShader: `
        attribute vec4 from, way;
        uniform float time;
        varying vec2 tex;
        varying vec3 shade;
        void main(){
          tex = uv;
          float life = way.y/4.9;
          float age = fract(time/life + from.w)*life;
          vec3 at = from.xyz + way.xyz*age - vec3(0., 4.9*age*age, 0.);
          vec3 go = way.xyz - vec3(0., 9.8*age, 0.);
          float cool = age/life;
          shade = mix(vec3(3.2,1.35,.18), vec3(.55,.05,.0), smoothstep(.05,.75,cool))*(1. - smoothstep(.8,1.,cool));
          vec4 mv = viewMatrix*vec4(at, 1.);
          vec2 along = (mat3(viewMatrix)*go).xy;
          along = normalize(along + 1e-4);
          float size = max(way.w, -mv.z*.0016);
          mv.xy += along*position.y*size*4.5 + vec2(along.y, -along.x)*position.x*size;
          shade *= exp(-mv.z*mv.z*5e-7);
          gl_Position = projectionMatrix*mv;
        }
      `,
      fragmentShader: `
        varying vec2 tex;
        varying vec3 shade;
        void main(){
          float a = max(0., 1. - length((tex - .5)*2.));
          gl_FragColor = vec4(shade, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    }),
  )
  mesh.frustumCulled = false
  mesh.userData.unculled = 'fountains at a few places over the lake'
  return mesh
}

/** Slow plumes of steam from the towers' mouths, lit orange on their undersides. */
export function plumes(mouths: { x: number; y: number; z: number; wide: number }[]) {
  const each = 14
  const random = randomSource(53)
  const base = new T.PlaneGeometry(1, 1)
  const geometry = new T.InstancedBufferGeometry()
  geometry.index = base.index
  geometry.setAttribute('position', base.getAttribute('position'))
  geometry.setAttribute('uv', base.getAttribute('uv'))
  const from = new Float32Array(mouths.length * each * 4),
    seed = new Float32Array(mouths.length * each * 2)
  mouths.forEach((m, k) => {
    for (let i = 0; i < each; i++) {
      from.set([m.x, m.y, m.z, m.wide], (k * each + i) * 4)
      seed.set([(i + random() * 0.5) / each, random()], (k * each + i) * 2)
    }
  })
  geometry.setAttribute('from', new T.InstancedBufferAttribute(from, 4))
  geometry.setAttribute('seed', new T.InstancedBufferAttribute(seed, 2))
  geometry.instanceCount = mouths.length * each
  const mesh = new T.Mesh(
    geometry,
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { time: env.time },
      vertexShader: `
        attribute vec4 from;
        attribute vec2 seed;
        uniform float time;
        varying vec2 tex;
        varying vec2 age;
        void main(){
          tex = uv;
          float u = fract(seed.x + time*.016);
          age = vec2(u, seed.y);
          vec3 at = from.xyz + vec3(u*u*95. + sin(u*9. + seed.y*6.)*5., u*150., -u*u*30.);
          vec4 mv = viewMatrix*vec4(at, 1.);
          mv.xy += position.xy*from.w*(1. + u*3.4);
          gl_Position = projectionMatrix*mv;
        }
      `,
      fragmentShader: `
        uniform float time;
        varying vec2 tex;
        varying vec2 age;
        float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
        float noise(vec2 p){
          vec2 c = floor(p), f = fract(p);
          f = f*f*(3. - 2.*f);
          return mix(mix(hash(c), hash(c + vec2(1.,0.)), f.x), mix(hash(c + vec2(0.,1.)), hash(c + 1.), f.x), f.y);
        }
        void main(){
          vec2 p = tex*2. - 1.;
          vec2 q = tex*3.2 + age.y*9. - vec2(0., time*.05);
          float billow = noise(q)*.65 + noise(q*2.7)*.35;
          float a = smoothstep(1., .25, length(p) + (billow - .5)*.9);
          a *= smoothstep(0.,.08,age.x)*(1. - age.x)*.55;
          vec3 color = mix(vec3(.11,.03,.008), vec3(.018,.012,.014), smoothstep(0.,.45,age.x + p.y*.2));
          color *= .5 + billow;
          gl_FragColor = vec4(color, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    }),
  )
  mesh.frustumCulled = false
  mesh.userData.unculled = 'steam over a few towers'
  mesh.userData.rich = true
  return mesh
}

/**
 * Lava running in a channel or poured over a face: U across, V in metres along the flow. `fall`
 * is the sheet that drops down rock, ragged and streaked; otherwise the river with its plates.
 */
export function lavaRibbon(crust: T.Texture, fall: boolean) {
  const material = new T.ShaderMaterial({
    fog: true,
    side: T.DoubleSide,
    defines: fall ? { FALL: '' } : {},
    uniforms: { ...T.UniformsUtils.clone(T.UniformsLib.fog), crust: { value: crust }, time: env.time },
    vertexShader: `
      #include <fog_pars_vertex>
      varying vec2 at;
      varying vec3 spot;
      void main(){
        at = uv;
        spot = (modelMatrix*vec4(position, 1.)).xyz;
        vec4 mvPosition = viewMatrix*vec4(spot, 1.);
        gl_Position = projectionMatrix*mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: `
      #include <fog_pars_fragment>
      uniform sampler2D crust;
      uniform float time;
      varying vec2 at;
      varying vec3 spot;
      ${glowOf}
      void main(){
        float edge = abs(at.x - .5)*2.;
        #ifdef FALL
          float speed = time*.55;
          vec3 a = texture2D(crust, vec2(at.x*.3 + spot.x*.008, at.y/150. - speed*.1)).rgb;
          vec3 b = texture2D(crust, vec2(at.x*.7 + .37, at.y/90. - speed*.22)).rgb;
          vec3 c = texture2D(crust, vec2(at.x*1.3 + .11, at.y/55. - speed*.45)).rgb;
          if (edge + (b.g - .5)*.55 + (a.r - .5)*.3 > .86 || at.y < b.g*5. - 1.) discard;
          float heat = .63 + (a.g - .5)*.45 + pow(b.r, 3.)*.3 + (c.g - .5)*.2 - edge*edge*.28;
        #else
          // Plates of two sizes drawn out along the flow, and bright threads between them.
          vec3 w = texture2D(crust, vec2(at.x*.21, at.y/150. - time*.012)).rgb;
          vec2 bend = (w.gb - .5)*vec2(.12,.06);
          vec3 p = texture2D(crust, vec2(at.x*.5, at.y/90. - time*.028) + bend).rgb;
          vec3 q = texture2D(crust, vec2(at.x*1.6 + .4, at.y/34. - time*.085) + bend*2.).rgb;
          float raft = smoothstep(.3,.42, fract(p.b*7.31 + w.b))*(1. - smoothstep(.45,.82,p.r));
          float heat = .6 + pow(p.r,3.)*.45 + (q.g - .5)*.3 + (w.g - .5)*.3 - raft*(.36 + q.g*.2) - (1.-raft)*(1. - smoothstep(.2,.6,q.r))*.1;
          // The banks have cooled to a black skin with red in its cracks.
          float bank = smoothstep(.52, .95, edge + (q.g - .5)*.5);
          heat = mix(heat, .12 + pow(q.r, 4.)*.5, bank);
        #endif
        vec3 color = glow(heat) + vec3(.006,.004,.004);
        gl_FragColor = vec4(color, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #ifdef USE_FOG
          vec3 before = gl_FragColor.rgb;
          #include <fog_fragment>
          gl_FragColor.rgb = mix(gl_FragColor.rgb, before, smoothstep(.15,.8,heat)*.55);
        #endif
      }
    `,
  })
  material.userData.lava = true
  return material
}

/** Embers rising out of open lava, in its updraught: a few hundred over each place. */
export function embers(places: { x: number; y: number; z: number; wide: number }[]) {
  const each = 60
  const random = randomSource(67)
  const base = new T.PlaneGeometry(1, 1)
  const geometry = new T.InstancedBufferGeometry()
  geometry.index = base.index
  geometry.setAttribute('position', base.getAttribute('position'))
  geometry.setAttribute('uv', base.getAttribute('uv'))
  const from = new Float32Array(places.length * each * 4),
    seed = new Float32Array(places.length * each)
  places.forEach((p, k) => {
    for (let i = 0; i < each; i++) {
      const n = k * each + i
      from.set([p.x + (random() - 0.5) * p.wide, p.y, p.z + (random() - 0.5) * p.wide, 8 + random() * 34], n * 4)
      seed[n] = random()
    }
  })
  geometry.setAttribute('from', new T.InstancedBufferAttribute(from, 4))
  geometry.setAttribute('seed', new T.InstancedBufferAttribute(seed, 1))
  geometry.instanceCount = places.length * each
  const mesh = new T.Mesh(
    geometry,
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      uniforms: { time: env.time },
      vertexShader: `
        attribute vec4 from;
        attribute float seed;
        uniform float time;
        varying vec2 tex;
        varying vec3 shade;
        void main(){
          tex = uv;
          float u = fract(seed*7.3 + time*(.07 + seed*.09));
          vec3 at = from.xyz + vec3(sin(u*9. + seed*31.)*3. + u*7., u*from.w, cos(u*7. + seed*17.)*3.);
          vec4 mv = viewMatrix*vec4(at, 1.);
          float size = max(.09 + seed*.16, -mv.z*.0011);
          mv.xy += position.xy*size*vec2(1., 1.8);
          shade = vec3(2.6,.78,.09)*(1. - u)*(.6 + .4*sin(time*9. + seed*60.))*exp(-mv.z*mv.z*8e-6);
          gl_Position = projectionMatrix*mv;
        }
      `,
      fragmentShader: `
        varying vec2 tex;
        varying vec3 shade;
        void main(){
          float a = max(0., 1. - length((tex - .5)*2.));
          gl_FragColor = vec4(shade, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    }),
  )
  mesh.frustumCulled = false
  mesh.userData.unculled = 'over open lava all round the course'
  mesh.userData.rich = true
  return mesh
}

/** Flakes of ash coming down slowly round the camera, large and soft near the lens. */
export function ash(count = 420) {
  const random = randomSource(89)
  const base = new T.PlaneGeometry(1, 1)
  const geometry = new T.InstancedBufferGeometry()
  geometry.index = base.index
  geometry.setAttribute('position', base.getAttribute('position'))
  geometry.setAttribute('uv', base.getAttribute('uv'))
  geometry.setAttribute(
    'seed',
    new T.InstancedBufferAttribute(Float32Array.from({ length: count * 4 }, () => random()), 4),
  )
  geometry.instanceCount = count
  const mesh = new T.Mesh(
    geometry,
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { time: env.time },
      vertexShader: `
        attribute vec4 seed;
        uniform float time;
        varying vec2 tex;
        varying vec3 shade;
        varying float thin;
        void main(){
          tex = uv;
          vec3 room = vec3(46., 24., 46.);
          vec3 drift = vec3(.9 + sin(time*.7 + seed.w*20.)*.5, -1.1 - seed.w, .4);
          vec3 at = cameraPosition + mod(seed.xyz*room + drift*time - cameraPosition, room) - room*.5;
          vec4 mv = viewMatrix*vec4(at, 1.);
          float away = -mv.z;
          float turn = time*(1. + seed.w*2.) + seed.x*30.;
          vec2 p = mat2(cos(turn), sin(turn), -sin(turn), cos(turn))*(position.xy*vec2(1., .35 + .65*abs(sin(turn*.7))));
          mv.xy += p*(.04 + .09*seed.w*seed.w);
          gl_Position = projectionMatrix*mv;
          shade = mix(vec3(.028,.022,.024), vec3(.16,.07,.035), step(.7, seed.y));
          thin = smoothstep(.8, 4., away)*(1. - smoothstep(14., 23., away));
        }
      `,
      fragmentShader: `
        varying vec2 tex;
        varying vec3 shade;
        varying float thin;
        void main(){
          float a = smoothstep(.5, .2, length(tex - .5));
          gl_FragColor = vec4(shade, a*thin*.85);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    }),
  )
  mesh.frustumCulled = false
  mesh.userData.unculled = 'carried round the camera'
  mesh.userData.rich = true
  return mesh
}
