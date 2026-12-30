/*
 * The cavern itself: one floor and one roof, each a single welded surface that closes on the other
 * at the edge, the breaches in the roof with the day beyond them, and the shafts that fall through.
 */
import * as T from 'three'
import type { SceneContext } from '../types.ts'
import { AREA, BREACHES, breached, FLOOR, floorAt, fbm, mouth, roofAt, SUN } from './places.ts'
import { shafts } from './beams.ts'
import { vaultMaterial } from './materials.ts'

/** Cells of one tile of a surface, a side: what can be culled. */
const TILE = 22

/**
 * A heightfield over the cavern in tiles that share their edge vertices' places and normals.
 * `keep` cuts holes; `colour` bakes what a vertex shows.
 */
function field(
  cell: number,
  height: (x: number, z: number) => number,
  colour: (x: number, z: number, y: number, up: number) => [number, number, number],
  material: T.Material,
  down: boolean,
  keep: (x: number, z: number) => boolean = () => true,
) {
  const [x0, x1, z0, z1] = AREA
  const nx = Math.ceil((x1 - x0) / cell),
    nz = Math.ceil((z1 - z0) / cell)
  const points: T.Vector3[] = []
  for (let k = 0; k <= nz; k++)
    for (let i = 0; i <= nx; i++) {
      // Jittered, so that no row of facets runs straight.
      const inner = i > 0 && i < nx && k > 0 && k < nz
      const x = x0 + i * cell + (inner ? Math.sin(i * 91.7 + k * 17.3) * cell * 0.3 : 0)
      const z = z0 + k * cell + (inner ? Math.sin(i * 33.1 + k * 57.9) * cell * 0.3 : 0)
      points.push(new T.Vector3(x, height(x, z), z))
    }
  const at = (i: number, k: number) =>
    points[Math.min(nz, Math.max(0, k)) * (nx + 1) + Math.min(nx, Math.max(0, i))]
  const u = new T.Vector3(),
    v = new T.Vector3()
  const normals = points.map((_, n) => {
    const i = n % (nx + 1),
      k = Math.floor(n / (nx + 1))
    u.subVectors(at(i + 1, k), at(i - 1, k))
    v.subVectors(at(i, k + 1), at(i, k - 1))
    const normal = new T.Vector3().crossVectors(v, u).normalize()
    return down ? normal.negate() : normal
  })
  const colours = points.map((p, n) => colour(p.x, p.z, p.y, normals[n].y))
  const meshes: T.Mesh[] = []
  for (let kz = 0; kz < nz; kz += TILE)
    for (let kx = 0; kx < nx; kx += TILE) {
      const position: number[] = [],
        normal: number[] = [],
        color: number[] = []
      const put = (i: number, k: number) => {
        const n = k * (nx + 1) + i
        position.push(...points[n].toArray())
        normal.push(...normals[n].toArray())
        color.push(...colours[n])
      }
      for (let k = kz; k < Math.min(nz, kz + TILE); k++)
        for (let i = kx; i < Math.min(nx, kx + TILE); i++) {
          const a = at(i, k),
            b = at(i + 1, k + 1)
          if (!keep((a.x + b.x) / 2, (a.z + b.z) / 2)) continue
          const quad = down ? [0, 0, 1, 0, 0, 1, 1, 0, 1, 1, 0, 1] : [0, 0, 0, 1, 1, 0, 1, 0, 0, 1, 1, 1]
          for (let c = 0; c < 12; c += 2) put(i + quad[c], k + quad[c + 1])
        }
      if (!position.length) continue
      const g = new T.BufferGeometry()
      g.setAttribute('position', new T.Float32BufferAttribute(position, 3))
      g.setAttribute('normal', new T.Float32BufferAttribute(normal, 3))
      g.setAttribute('color', new T.Float32BufferAttribute(color, 3))
      g.computeBoundingSphere()
      meshes.push(new T.Mesh(g, material))
    }
  return meshes
}

/** The day beyond a breach: cold, small and bright at its middle, seen up the throat of rock. */
function day(breach: (typeof BREACHES)[number]) {
  const material = new T.ShaderMaterial({
    uniforms: { power: { value: 0.7 + breach.shaft * 0.7 } },
    vertexShader: `varying vec2 u_;
      #include <common>
      #include <logdepthbuf_pars_vertex>
      void main() {
        u_ = uv;
        gl_Position = projectionMatrix*modelViewMatrix*vec4(position, 1.);
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: `uniform float power;
      varying vec2 u_;
      #include <common>
      #include <logdepthbuf_pars_fragment>
      void main() {
        #include <logdepthbuf_fragment>
        vec2 p = u_*2. - 1.;
        float cloud = sin(p.x*9. + sin(p.y*7.)*2.)*sin(p.y*13. + sin(p.x*11.)*1.5);
        float r = length(p - vec2(.12, -.08)) + .07*cloud;
        vec3 sky_ = vec3(.07, .12, .26) + vec3(.2, .3, .48)*smoothstep(.75, .15, r) + vec3(.7, .74, .72)*smoothstep(.34, .02, r);
        gl_FragColor = vec4(sky_*power*(1. + .12*cloud), 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    side: T.DoubleSide,
  })
  const centre = mouth(breach, 228)
  const mesh = new T.Mesh(new T.CircleGeometry(breach.radius * 2, 32), material)
  mesh.position.copy(mouth(breach, roofAt(centre.x, centre.z) + 62))
  mesh.rotation.x = Math.PI / 2
  return mesh
}

/**
 * The broken rock round a breach: it swells down out of the roof to a torn, overhanging lip and
 * goes back up as the wall of a throat, lit from above on the side the day strikes.
 */
function collar(breach: (typeof BREACHES)[number], material: T.Material) {
  const AROUND = 72
  // [radius as a share of the hole's, metres from the roof, how torn, light from the day]
  const profile: [number, number, number, number][] = [
    [2.35, 9, 0.05, 0.012],
    [1.85, -3, 0.12, 0.016],
    [1.4, -13, 0.2, 0.022],
    [1.08, -19, 0.22, 0.05],
    [0.94, -14, 0.24, 0.5],
    [0.98, -2, 0.16, 0.2],
    [1.06, 8, 0.2, 0.55],
    [1.16, 22, 0.14, 0.34],
    [1.28, 38, 0.18, 0.8],
    [1.5, 54, 0.1, 0.55],
    [2.1, 66, 0, 0.3],
  ]
  const centre = mouth(breach, 228)
  const base = roofAt(centre.x, centre.z)
  const toward = Math.atan2(-SUN.z, -SUN.x)
  const rings = profile.map(([share, rise, torn, light], k) =>
    Array.from({ length: AROUND + 1 }, (_, i) => {
      const a = ((i % AROUND) / AROUND) * Math.PI * 2
      // Long teeth and short, the same way all down the throat, and broken across it.
      const teeth = (fbm(Math.cos(a) * 5 + breach.x, Math.sin(a) * 5) - 0.5) * 2.2 + (fbm(Math.cos(a) * 17, Math.sin(a) * 17 + k * 2.7) - 0.5) * 1.6
      const r = breach.radius * share * (1 + teeth * torn)
      const y = base + rise + (fbm(a * 9 + k * 4.1, k * 1.7) - 0.5) * 18 * (k && k < profile.length - 1 ? 1 : 0)
      const at = mouth(breach, y)
      const x = at.x + Math.cos(a) * r,
        z = at.z + Math.sin(a) * r
      // The day comes from one side, so the far wall of the throat takes it.
      const faces = 0.3 + 0.7 * Math.max(0, Math.cos(a - toward)) ** 2
      const lit = light > 0.1 ? light * faces * (0.5 + fbm(a * 14, k * 3.3)) : light
      return { at: new T.Vector3(x, k ? y : Math.max(y, roofAt(x, z) + 4), z), color: [lit * 0.55, lit * 0.75, lit * 1.1] }
    }),
  )
  const position: number[] = [],
    color: number[] = []
  for (let k = 0; k + 1 < rings.length; k++)
    for (let i = 0; i < AROUND; i++)
      for (const [a, b] of [[k, i], [k + 1, i], [k, i + 1], [k + 1, i], [k + 1, i + 1], [k, i + 1]]) {
        position.push(...rings[a][b].at.toArray())
        color.push(...rings[a][b].color)
      }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(position, 3))
  geometry.setAttribute('color', new T.Float32BufferAttribute(color, 3))
  geometry.computeVertexNormals()
  return new T.Mesh(geometry, material)
}

/** Cold daylight spilled round the foot of a shaft, or round the lip of a breach. */
const spill = (x: number, z: number, wide: number, up: boolean) => {
  let sum = 0
  for (const b of BREACHES) {
    const c = mouth(b, up ? 225 : FLOOR)
    sum += b.shaft * 2 * Math.exp(-(((x - c.x) ** 2 + (z - c.z) ** 2) / (b.radius * wide) ** 2))
  }
  return sum
}

export function cavern({ scene, assets, theme }: SceneContext) {
  let rock: T.Material | undefined
  let map: T.Texture | undefined
  assets.model('PillarA').traverse(o => {
    if (o instanceof T.Mesh && o.material.name === 'cy_rock') rock = o.material
  })
  assets.model('cy_deck').traverse(o => {
    if (o instanceof T.Mesh) map ??= (o.material as T.MeshStandardMaterial).map ?? undefined
  })
  // The headless harness stands a block in for the kit.
  rock ??= new T.MeshStandardMaterial({ color: theme.rock.bottom, vertexColors: true })
  const vault = vaultMaterial(map ?? new T.Texture())

  const floor = field(
    14,
    floorAt,
    (x, z, _, up) => {
      const lit = spill(x, z, 1.1, false)
      // Wide patches of darker silt, so that the floor never reads as one tile.
      const k = 0.1 + 0.3 * up * up * fbm(x / 47, z / 47)
      // Beyond the shadow atlas the sun cannot be kept out, so the stone itself goes dark.
      const far = 1 - 0.8 * Math.min(1, Math.max(0, (Math.hypot(x - 420, z + 170) - 480) / 220))
      return [(k + lit * 0.5) * far, (k + lit * 0.65) * far, (k * 1.08 + lit) * far]
    },
    rock,
    false,
  )
  for (const mesh of floor) mesh.userData.atlasOnly = true
  // What keeps the sun out: the roof again for the shadow maps alone, open only at the breaches.
  const lid = new T.MeshStandardMaterial({ side: T.DoubleSide, vertexColors: true })
  const shade = field(24, (x, z) => roofAt(x, z) + 6, () => [1, 1, 1], lid, true, (x, z) => breached(x, z) <= 0)
  for (const mesh of shade) mesh.userData.shadowOnly = true
  scene.add(...shade)

  const roof = field(
    17,
    roofAt,
    (x, z, y) => {
      // Black overhead, a little paler where it hangs low into the air, lit round the breaches.
      const low = Math.min(1, Math.max(0, (250 - y) / 120))
      const lit = spill(x, z, 1.5, true)
      return [0.017 + low * 0.014 + lit * 0.1, 0.019 + low * 0.017 + lit * 0.14, 0.028 + low * 0.025 + lit * 0.22]
    },
    vault,
    true,
    (x, z) => breached(x, z, 1.6) <= 0,
  )
  scene.add(...floor, ...roof)
  for (const breach of BREACHES) scene.add(day(breach), collar(breach, vault))
  scene.add(...shafts())
}
