/*
 * The cloud masses: towers of billows with real depth, built once as closed lumpy lobes. Light
 * stands inside them (weather.ts): it leaks through the creases between billows and lines the
 * edges, and the billow tops stay dark against it. Also the forked strikes to the rods.
 */
import * as T from 'three'
import { env } from '../../shading.ts'
import type { Random } from '../../rock.ts'
import { BOLT, CELLS, flash, SKY } from './weather.ts'

const common = `
  float hash(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * .1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }
  float noise(vec2 p) {
    vec2 f = fract(p);
    f = f*f*(3. - 2.*f);
    vec2 c = floor(p);
    return mix(mix(hash(c), hash(c + vec2(1.,0.)), f.x),
      mix(hash(c + vec2(0.,1.)), hash(c + vec2(1.)), f.x), f.y);
  }
  float cloud(vec2 p) {
    mat2 spin = mat2(1.62,1.24,-1.24,1.62);
    float v = 0.;
    float a = .53;
    for (int i = 0; i < 5; i++) {
      v += a*noise(p);
      p = spin*p + vec2(13.,11.);
      a *= .5;
    }
    return v;
  }
`

/** The masses' material; `sea` for the floor, which takes no blotches. */
export function cloudMaterial(sea = false) {
  const at = CELLS.map(c => `vec4(${[...c.at, c.reach].map(v => v.toFixed(1)).join(',')})`)
  return new T.ShaderMaterial({
    name: 'storm cloud',
    defines: sea ? { SEA: '' } : {},
    uniforms: { time: env.time, envHigh: env.high },
    vertexShader: `
      attribute float bury;
      varying vec3 place, facing;
      varying float crease;
      varying vec4 lightsA;
      varying vec3 lightsB;
      uniform float time;
      ${common}
      void main() {
        vec4 world = modelMatrix*vec4(position, 1.);
        place = world.xyz;
        facing = normalize(mat3(modelMatrix)*normal);
        crease = bury;
        ${CELLS.map((_, i) => flash(i, i < 4 ? `lightsA[${i}]` : `lightsB[${i - 4}]`)).join('\n')}
        gl_Position = projectionMatrix*viewMatrix*world;
      }
    `,
    fragmentShader: `
      varying vec3 place, facing;
      varying float crease;
      varying vec4 lightsA;
      varying vec3 lightsB;
      uniform float time, envHigh;
      ${common}
      float solid(vec3 p) {
        vec3 c = floor(p), f = fract(p);
        f = f*f*(3. - 2.*f);
        vec2 o = c.xy + vec2(37., 17.)*c.z;
        float a = mix(mix(hash(o), hash(o + vec2(1.,0.)), f.x), mix(hash(o + vec2(0.,1.)), hash(o + vec2(1.)), f.x), f.y);
        o += vec2(37., 17.);
        float b = mix(mix(hash(o), hash(o + vec2(1.,0.)), f.x), mix(hash(o + vec2(0.,1.)), hash(o + vec2(1.)), f.x), f.y);
        return mix(a, b, f.z);
      }
      vec3 behind(vec3 d) {
        vec3 sky;
        ${SKY}
        return sky;
      }
      void main() {
        vec3 away = place - cameraPosition;
        float far = length(away);
        vec3 view = away/far;
        vec3 g = normalize(facing);
        vec3 q = place/62.;
        float n1 = solid(q), n2 = solid(q*2.7 + 5.), n3 = solid(q*6.8 + 11.);
        vec3 bend = vec3(solid(q*1.3 + 23.), solid(q*1.3 + 47.), solid(q*1.3 + 71.)) - .5;
        bend += (vec3(n2, solid(q*2.7 + 31.), solid(q*2.7 + 53.)) - .5)*.2;
        // The sea keeps smooth: its shapes are its billows, not blotches.
        #ifdef SEA
          float mottle = 0.;
        #else
          float mottle = smoothstep(-260., -60., place.y);
        #endif
        vec3 n = normalize(g + bend*mix(.1, .34, mottle));
        float billow = mix(.5, n1*.55 + n2*.3 + n3*.15, mottle);
        float gap = clamp(crease*.8 + (.5 - billow)*.4, 0., 1.);

        float open_ = max(0., g.y*.45 + .55);
        vec3 color = vec3(.0045,.0052,.012) + vec3(.008,.009,.021)*open_*open_*(1. - .4*gap) + vec3(.003,.004,.009)*(1. - envHigh);
        float lamp = 0.;
        float lining = 0.;
        ${at
          .map(
            (cell, i) => `{
          vec4 c = ${cell};
          vec3 to = c.xyz - place;
          float r = length(to)/c.w;
          to = normalize(to);
          float fall = 1./(1. + r*r*r*r);
          float a = ${i < 4 ? `lightsA[${i}]` : `lightsB[${i - 4}]`};
          float turned = max(0., dot(n, to)*.5 + .5);
          // A broad glow from the cell across the mass, the billows turned from it staying dark,
          // and near its heart the light welling out between them.
          lamp += a*fall*(.02 + turned*turned*(1. - .35*gap) + .4*fall*fall*gap*gap) + .35*a*pow(fall, 6.)*(.4 + gap);
          lining += a*fall*pow(max(0., dot(view, to)), 3.);
        }`,
          )
          .join('\n')}
        float rim = 1. - abs(dot(g, view));
        // The deep sea of cloud keeps its light to itself.
        float deep = mix(.11, 1., smoothstep(-240., -40., place.y));
        color += vec3(${BOLT.join(',')})*(lamp*1.45 + lining*rim*rim*3.4)*(.82 + .36*billow)*deep*(1. + 1.6*(1. - envHigh));
        // Depth of air between, then the edges melt into what stands behind.
        color = mix(color, vec3(.0082,.0088,.018), 1. - exp(-far*.00012));
        // Ragged, soft outlines: a wide fade torn by the noise at the billows' own scales.
        vec3 w_ = q*vec3(.9, 2.1, .9) + vec3(time*.02, 0., 0.);
        float wisp = solid(w_ + solid(w_*.6)*2.) - .5;
        color *= 1. + wisp*.3*mottle;
        float body = smoothstep(.0, .9, abs(dot(g, view)) + (n2 - .5)*.3 + wisp*.4*mottle);
        if (body < .995) color = mix(behind(view), color, body);
        // A soft knee: near billows never burn out.
        color /= 1. + 2.2*max(color.r, max(color.g, color.b));
        gl_FragColor = vec4(color, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  })
}

const fract = (v: number) => v - Math.floor(v)
const hash3 = (x: number, y: number, z: number) => fract(Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453)

/** How deep a point sits in the nearest of jittered billows one to a unit cell, 0 to 1. */
function billows(x: number, y: number, z: number) {
  const cx = Math.floor(x),
    cy = Math.floor(y),
    cz = Math.floor(z)
  let near = 4
  for (let i = -1; i <= 1; i++)
    for (let j = -1; j <= 1; j++)
      for (let k = -1; k <= 1; k++) {
        const a = cx + i,
          b = cy + j,
          c = cz + k
        const dx = a + 0.2 + 0.6 * hash3(a, b, c) - x,
          dy = b + 0.2 + 0.6 * hash3(b, c, a) - y,
          dz = c + 0.2 + 0.6 * hash3(c, a, b) - z
        near = Math.min(near, dx * dx + dy * dy + dz * dz)
      }
  return Math.sqrt(Math.max(0, 1 - near))
}

/** A flattened ball of the cloud's body. */
type Lobe = { x: number; y: number; z: number; r: number; flat: number }

/**
 * One closed skin round the lobes, welded where they meet, with two smaller scales of billow
 * raised on it and a level base. Surface nets over a distance field sampled every `step` metres.
 */
function skin(lobes: Lobe[], base: number, scale: number, step: number) {
  const lo = [Infinity, base - step * 2, Infinity],
    hi = [-Infinity, -Infinity, -Infinity]
  for (const l of lobes) {
    const pad = l.r + scale * 0.5
    lo[0] = Math.min(lo[0], l.x - pad)
    lo[2] = Math.min(lo[2], l.z - pad)
    hi[0] = Math.max(hi[0], l.x + pad)
    hi[1] = Math.max(hi[1], l.y + l.r * l.flat + scale * 0.5)
    hi[2] = Math.max(hi[2], l.z + pad)
  }
  const size = lo.map((v, i) => Math.ceil((hi[i] - v) / step) + 2)
  const [nx, ny, nz] = size
  const blend = scale * 0.34,
    reach = scale * 0.9
  const field = new Float32Array(nx * ny * nz).fill(reach)
  for (const l of lobes) {
    const out = l.r + reach
    const from = [l.x - out, l.y - out * l.flat, l.z - out].map((v, i) => Math.max(0, Math.floor((v - lo[i]) / step)))
    const to = [l.x + out, l.y + out * l.flat, l.z + out].map((v, i) => Math.min(size[i] - 1, Math.ceil((v - lo[i]) / step)))
    for (let k = from[2]; k <= to[2]; k++)
      for (let j = from[1]; j <= to[1]; j++)
        for (let i = from[0]; i <= to[0]; i++) {
          const dx = lo[0] + i * step - l.x,
            dy = (lo[1] + j * step - l.y) / l.flat,
            dz = lo[2] + k * step - l.z
          const d = (Math.hypot(dx, dy, dz) - l.r) * Math.min(1, l.flat)
          const at = i + nx * (j + ny * k)
          // A smooth union.
          const h = Math.max(0, blend - Math.abs(field[at] - d)) / blend
          field[at] = Math.min(field[at], d) - h * h * blend * 0.25
        }
  }
  const mid = scale * 0.82,
    fine = scale * 0.34
  for (let k = 0, at = 0; k < nz; k++)
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++, at++) {
        const x = lo[0] + i * step,
          y = lo[1] + j * step,
          z = lo[2] + k * step
        if (field[at] < reach * 0.9 && field[at] > -reach)
          field[at] -= (billows(x / mid, y / mid, z / mid) - 0.62) * mid * 0.95 + (billows(x / fine + 9, y / fine, z / fine) - 0.6) * fine * 0.75
        field[at] = Math.max(field[at], base - y)
      }
  const sample = (x: number, y: number, z: number) => {
    const c = [x, y, z].map((v, i) => Math.min(size[i] - 1, Math.max(0, Math.round((v - lo[i]) / step))))
    return field[c[0] + nx * (c[1] + ny * c[2])]
  }

  const position: number[] = [],
    index: number[] = []
  const cell = new Int32Array(nx * ny * nz).fill(-1)
  const stride = [1, nx, nx * ny]
  for (let k = 0; k < nz - 1; k++)
    for (let j = 0; j < ny - 1; j++)
      for (let i = 0; i < nx - 1; i++) {
        const at = i + nx * (j + ny * k)
        let x = 0,
          y = 0,
          z = 0,
          n = 0
        // Where the surface crosses the twelve edges of the cell, averaged.
        for (let axis = 0; axis < 3; axis++) {
          const u = (axis + 1) % 3,
            v = (axis + 2) % 3
          for (let e = 0; e < 4; e++) {
            const a = at + (e & 1) * stride[u] + (e >> 1) * stride[v]
            const p = field[a],
              q = field[a + stride[axis]]
            if (p < 0 === q < 0) continue
            const c = [0, 0, 0]
            c[axis] = p / (p - q)
            c[u] = e & 1
            c[v] = e >> 1
            x += c[0]
            y += c[1]
            z += c[2]
            n++
          }
        }
        if (!n) continue
        cell[at] = position.length / 3
        position.push(lo[0] + (i + x / n) * step, lo[1] + (j + y / n) * step, lo[2] + (k + z / n) * step)
      }
  // A quad across every grid edge the surface crosses, between the four cells that share it.
  for (let k = 1; k < nz - 1; k++)
    for (let j = 1; j < ny - 1; j++)
      for (let i = 1; i < nx - 1; i++) {
        const at = i + nx * (j + ny * k)
        for (let axis = 0; axis < 3; axis++) {
          const inside = field[at] < 0
          if (inside === field[at + stride[axis]] < 0) continue
          const u = stride[(axis + 1) % 3],
            v = stride[(axis + 2) % 3]
          const [a, b, c, d] = [cell[at - u - v], cell[at - v], cell[at], cell[at - u]]
          if (a < 0 || b < 0 || c < 0 || d < 0) continue
          if (inside) index.push(a, b, c, a, c, d)
          else index.push(a, c, b, a, d, c)
        }
      }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(position, 3))
  g.setIndex(index)
  g.computeVertexNormals()
  // How shut in each point is: little room just outside it means a crease between billows.
  const normal = g.attributes.normal,
    bury = new Float32Array(position.length / 3),
    off = scale * 0.34
  for (let i = 0; i < bury.length; i++) {
    const open = sample(
      position[i * 3] + normal.getX(i) * off,
      position[i * 3 + 1] + normal.getY(i) * off,
      position[i * 3 + 2] + normal.getZ(i) * off,
    )
    bury[i] = Math.min(1, Math.max(0, 1.1 - open / off))
  }
  g.setAttribute('bury', new T.BufferAttribute(bury, 1))
  g.computeBoundingSphere()
  return g
}

/**
 * A thunderhead from `foot` to `foot + tall`, `wide` across at its waist: great lobes stacked and
 * leaning, shoulders beside them, and an anvil spread over the top. `grain` is the number of
 * samples across the waist: the triangles go as its square.
 */
export function tower(x: number, foot: number, z: number, wide: number, tall: number, random: Random, grain: number) {
  const lobes: Lobe[] = []
  const lean = [(random() - 0.5) * wide * 0.4, (random() - 0.5) * wide * 0.4]
  const great = wide * 0.3
  const stories = Math.max(3, Math.round(tall / (great * 0.85)))
  for (let i = 0; i < stories; i++) {
    const t = i / (stories - 1)
    const belly = 1.05 + 0.2 * Math.sin(t * 7 + random() * 3) - t * 0.3
    const cx = x + lean[0] * t,
      cy = foot + tall * t * 0.92,
      cz = z + lean[1] * t
    lobes.push({ x: cx, y: cy, z: cz, r: great * belly, flat: 0.85 })
    // Shoulders that bulge out of the trunk, fewer and smaller toward the top.
    for (let k = 0, angle = random() * Math.PI * 2; k < (t < 0.7 ? 2 : 1); k++, angle += 2.4 + random()) {
      const r = great * (0.5 + random() * 0.3) * (1 - t * 0.3)
      const out = great * belly * (0.85 + random() * 0.35)
      lobes.push({ x: cx + Math.cos(angle) * out, y: cy + (random() - 0.45) * great * 0.7, z: cz + Math.sin(angle) * out, r, flat: 0.8 })
    }
  }
  // The anvil: the head dragged out downwind.
  const drift = random() * Math.PI * 2
  for (let i = 0; i < 3; i++)
    lobes.push({
      x: x + lean[0] + Math.cos(drift) * great * i * 0.8,
      y: foot + tall * 0.95 + i * great * 0.07,
      z: z + lean[1] + Math.sin(drift) * great * i * 0.8,
      r: great * (0.95 - i * 0.18),
      flat: 0.5,
    })
  return skin(lobes, foot - great * 0.5, great, wide / grain)
}

/** The floor of the storm: great rolling billows far under the causeway. */
export function sea(centre: T.Vector3, level: number) {
  const g = new T.PlaneGeometry(5600, 5600, 128, 128).rotateX(-Math.PI / 2).translate(centre.x, level, centre.z)
  const at = g.attributes.position
  const bury = new Float32Array(at.count)
  for (let i = 0; i < at.count; i++) {
    const x = at.getX(i),
      z = at.getZ(i)
    const swell = billows(x / 390, 0.5, z / 390),
      roll = billows(x / 165 + 5, 0.5, z / 165)
    at.setY(i, level - 120 + swell * 200 + roll * 95)
    bury[i] = Math.min(1, Math.max(0, 0.95 - swell * 0.75 - roll * 0.6))
  }
  g.setAttribute('bury', new T.BufferAttribute(bury, 1))
  g.deleteAttribute('uv')
  g.computeVertexNormals()
  g.computeBoundingSphere()
  return g
}
