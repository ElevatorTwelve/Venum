/*
 * The ice shell, built from the track: a shelf that rises to carry the course, pressure ridges
 * and crevasses off it, the service channel cut for the secret branch, open water under the
 * jumps and the melt pool under the harvester. The ocean far below lights it from underneath.
 */
import * as T from 'three'
import { Frame, type Track } from '../../../race/track.ts'
import { env } from '../../shading.ts'
import { clamp, randomSource } from '../../../util.ts'
import { basinHalf, basins, OCEAN, POOL } from './places.ts'

const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1)
  return t * t * (3 - 2 * t)
}

/** Seeded value noise in the plane, 0..1. */
function noise2(seed: number) {
  const random = randomSource(seed)
  const table = Float32Array.from({ length: 65536 }, () => random())
  const at = (x: number, y: number) => table[(x & 255) + ((y & 255) << 8)]
  return (x: number, y: number) => {
    const ix = Math.floor(x),
      iy = Math.floor(y)
    let fx = x - ix,
      fy = y - iy
    fx *= fx * (3 - 2 * fx)
    fy *= fy * (3 - 2 * fy)
    return (
      (at(ix, iy) * (1 - fx) + at(ix + 1, iy) * fx) * (1 - fy) + (at(ix, iy + 1) * (1 - fx) + at(ix + 1, iy + 1) * fx) * fy
    )
  }
}

type Sample = { x: number; y: number; z: number; width: number; branch: boolean; wall: number }
const CELL = 48
const REACH = 3

export type Surface = { height: number; glow: number; away: number }

/** The height of the ice at any point, from the roads that cross it. */
export function iceSurface(track: Track) {
  const cells = new Map<number, Sample[]>()
  const key = (i: number, j: number) => (i + 512) * 1024 + j + 512
  const add = (f: Frame, width: number, branch: boolean, wall = 0) => {
    const k = key(Math.floor(f.pos.x / CELL), Math.floor(f.pos.z / CELL))
    let list = cells.get(k)
    if (!list) cells.set(k, (list = []))
    // A banked road is held clear by its lower edge.
    list.push({ x: f.pos.x, y: f.pos.y - Math.abs(f.right.y) * width, z: f.pos.z, width, branch, wall })
  }
  track.frames.forEach((f, i) => i % 3 || add(f, track.route.halfWidth, false))
  for (const b of track.branches)
    b.frames.forEach((f, i) => {
      if (i % 3) return
      // The channel's walls rise only well inside it, never across its mouths.
      const u = i / b.frames.length
      add(f, b.halfWidth, !!b.secret, b.secret ? smooth(0.18, 0.26, u) * (1 - smooth(0.74, 0.82, u)) : 0)
    })
  const holes = basins(track)
  const n1 = noise2(11),
    n2 = noise2(29),
    n3 = noise2(47),
    n4 = noise2(83)

  return (x: number, z: number): Surface => {
    // The open sheet: swells, wind drifts and, away from the course, pressure ridges.
    let h = -40 + n1(x / 190, z / 190) * 15 + n2(x / 47, z / 47) * 3.5 + n3(x / 13, z / 13) * 0.8
    let away = 1000,
      weight = 0,
      level = 0,
      cap = Infinity,
      under = Infinity,
      // The service channel's walls, which stand close.
      bank = 1e9,
      floor = 0,
      cut = 0
    const ci = Math.floor(x / CELL),
      cj = Math.floor(z / CELL)
    for (let i = ci - REACH; i <= ci + REACH; i++)
      for (let j = cj - REACH; j <= cj + REACH; j++) {
        const list = cells.get(key(i, j))
        if (!list) continue
        for (const s of list) {
          const d = Math.hypot(s.x - x, s.z - z)
          const edge = d - s.width
          if (s.branch) {
            // The service channel: a flat floor just under the road, walls rising steeply.
            under = Math.min(under, s.y - 2.2 + Math.max(0, edge - 2) * 2.6)
            if (edge < bank) {
              bank = edge
              floor = s.y
              cut = s.wall
            }
          } else {
            const w = 1 / (d * d * d * d + 400)
            level += s.y * w
            weight += w
            cap = Math.min(cap, s.y - 7.5 + Math.max(0, edge - 4) * 0.62)
          }
          away = Math.min(away, edge)
        }
      }
    const far = smooth(30, 120, away)
    const wx = x + (n2(x / 90, z / 90) - 0.5) * 90,
      wz = z + (n2(z / 90 + 31, x / 90) - 0.5) * 90
    const ridge = 1 - Math.abs(n1(wx / 120 + 7, wz / 75) * 2 - 1)
    h += far * ridge ** 7 * 26 * (0.6 + n3(x / 21, z / 21) * 0.8)
    // Crevasses: thin warped seams cut to the water, their walls lit from below.
    const seam = Math.abs(n4(wx / 105, wz / 105) - 0.5)
    const open = smooth(0.42, 0.6, n3(x / 260 + 3, z / 260))
    let crack = (1 - smooth(0.006, 0.034, seam)) * open * smooth(14, 40, away)
    if (weight > 0) {
      const shelf = level / weight - 9.5 + (n2(x / 23, z / 23) - 0.5) * 3.2 + (n3(x / 8, z / 8) - 0.5) * 1.1
      h += (shelf - h) * (1 - smooth(10, 110, away))
    }
    if (cut > 0 && bank < 34) {
      const rough = n2(x / 9, z / 9) * 0.7 + n3(x / 4, z / 4) * 0.3
      const rise = smooth(2.5, 8, bank + (rough - 0.5) * 6) * (1 - smooth(14, 32, bank)) * cut
      const top = floor + 7 + rough * 9
      if (top > h) h += (top - h) * rise
    }
    h += (OCEAN - 6 - h) * crack
    let glow = crack * smooth(-22, -52, h)
    // Window ice: thin, clear patches beside the course where the ocean shines through.
    const window = smooth(0.7, 0.82, n4(x / 41 + 9, z / 41)) * (1 - smooth(16, 44, away)) * smooth(1, 6, away)
    glow += window * 0.45
    // The melt pool and its rotten rim.
    const pool = Math.hypot(x - POOL.x, z - POOL.z) + (n2(x / 29, z / 29) - 0.5) * 26
    const melt = 1 - smooth(POOL.radius - 8, POOL.radius + 34, pool)
    if (melt > 0) {
      h += (POOL.level - 9 - h) * melt
      glow = Math.max(glow, (1 - smooth(POOL.radius - 24, POOL.radius + 6, pool)) * 0.35)
    }
    h = Math.min(h, cap, under)
    // The jumps' crevasses: a low rim all round, and inside it a floor under the water. Their
    // walls are meshes of their own, so the ground is only cut back behind them.
    for (const b of holes) {
      const along = (x - b.x) * b.ax + (z - b.z) * b.az
      const across = (x - b.x) * -b.az + (z - b.z) * b.ax
      if (Math.abs(across) > b.reach + 40 || Math.abs(along) > b.half + b.open + 80) continue
      const half = basinHalf(b, across)
      const near = (1 - smooth(half + 22, half + 70, Math.abs(along))) * (1 - smooth(b.reach, b.reach + 40, Math.abs(across)))
      h += (b.deck - 12.5 + (n2(x / 17, z / 17) - 0.5) * 2 - h) * near
      h = Math.min(h, cap)
      if (half > 1 && Math.abs(along) < half + 2.5) {
        h = b.water - 4
        glow = 1
      }
    }
    return { height: h, glow: clamp(glow, 0, 1), away }
  }
}

/** Metres covered by one repeat of the ice and snow maps on the ground. */
const ICE_METRES = 17,
  SNOW_METRES = 11

/** The ground's material: ice on its walls, frost on its flats, the ocean's light from below. */
export function groundMaterial(ice: T.MeshStandardMaterial, snow: T.MeshStandardMaterial) {
  const material = new T.MeshStandardMaterial({ roughness: 1, metalness: 0, envMapIntensity: 0.8 })
  material.map = ice.map
  material.normalMap = ice.normalMap
  material.roughnessMap = ice.roughnessMap
  material.userData.snow = snow.map
  material.onBeforeCompile = shader => {
    shader.uniforms.snowMap = { value: snow.map }
    shader.uniforms.snowNormal = { value: snow.normalMap }
    shader.uniforms.iceTime = env.time
    shader.vertexShader =
      'attribute vec3 ground;\nvarying vec3 iceSpot, iceNormal, iceGround;\n' +
      shader.vertexShader.replace(
        '#include <fog_vertex>',
        `#include <fog_vertex>
        iceSpot = (modelMatrix*vec4(transformed,1.)).xyz;
        iceNormal = normalize(mat3(modelMatrix)*objectNormal);
        iceGround = ground;`,
      )
    shader.fragmentShader =
      `uniform sampler2D snowMap, snowNormal;
      uniform float iceTime;
      varying vec3 iceSpot, iceNormal, iceGround;
      vec3 iceW;
      float iceFrost;
      float iceHash(vec2 p){ vec3 q = fract(vec3(p.xyx)*.1031); q += dot(q, q.yzx+33.33); return fract((q.x+q.y)*q.z); }
      float iceNoise(vec2 p){
        vec2 c = floor(p), f = fract(p); f = f*f*(3.-2.*f);
        return mix(mix(iceHash(c),iceHash(c+vec2(1,0)),f.x), mix(iceHash(c+vec2(0,1)),iceHash(c+1.),f.x), f.y);
      }
      vec4 iceTri(sampler2D t, float metres){
        vec3 p = iceSpot/metres;
        return texture2D(t, p.zy)*iceW.x + texture2D(t, p.xz)*iceW.y + texture2D(t, p.xy)*iceW.z;
      }
      ` +
      shader.fragmentShader
        .replace(
          '#include <map_fragment>',
          `iceW = pow(abs(normalize(iceNormal)), vec3(4.));
          iceW /= iceW.x + iceW.y + iceW.z;
          vec3 ice_ = iceTri(map, ${ICE_METRES}.).rgb;
          // A second, far larger copy breaks the repeat.
          vec3 wide_ = vec3(iceNoise(iceSpot.xz/47. + iceSpot.y/19.)*.6 + iceNoise(iceSpot.zy/13.)*.4);
          ice_ *= .7 + wide_*.6;
          vec3 frost_ = texture2D(snowMap, iceSpot.xz/${SNOW_METRES}.).rgb;
          // Drifts lie in patches: between them the bare sheet shows its cracks.
          float drift_ = iceNoise(iceSpot.xz/61.)*.65 + iceNoise(iceSpot.xz/23. + 7.)*.35;
          iceFrost = smoothstep(.62, .9, iceNormal.y - iceGround.y*1.5) * smoothstep(.42, .72, drift_) * iceGround.x;
          diffuseColor.rgb = mix(ice_*.5, frost_*.78, iceFrost) * iceGround.z;`,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `// Faces that stand up are duller than the flats, so that lamps do not glint on them.
          float roughnessFactor = mix(clamp(iceTri(roughnessMap, ${ICE_METRES}.).g*1.1 + .22 + (1. - iceW.y)*.2, .3, .92), .88, iceFrost);`,
        )
        .replace(
          '#include <normal_fragment_maps>',
          `{
            vec3 p = iceSpot/${ICE_METRES}.;
            vec2 nx = texture2D(normalMap, p.zy).xy*2.-1., ny = texture2D(normalMap, p.xz).xy*2.-1., nz = texture2D(normalMap, p.xy).xy*2.-1.;
            vec2 drift = texture2D(snowNormal, iceSpot.xz/${SNOW_METRES}.).xy*2.-1.;
            ny = mix(ny, drift*.8, iceFrost);
            vec3 bent = vec3(0., nx.y, nx.x)*iceW.x + vec3(ny.x, 0., ny.y)*iceW.y + vec3(nz.x, nz.y, 0.)*iceW.z;
            float near_ = 1. - .7*smoothstep(60., 320., length(vViewPosition));
            normal = normalize((viewMatrix*vec4(normalize(iceNormal + bent*near_*1.1), 0.)).xyz);
          }`,
        )
        .replace(
          '#include <emissivemap_fragment>',
          `{
            // The ocean below: brightest deep in the cracks, veined where the ice is thin.
            float vein_ = dot(iceTri(map, ${ICE_METRES * 1.7}).rgb, vec3(.33));
            float breathe_ = .9 + .1*sin(iceTime*.6 + iceSpot.x*.021 + iceSpot.z*.017);
            float g_ = iceGround.y;
            totalEmissiveRadiance += vec3(.03,.27,.37) * g_*g_ * (.55 + 2.2*vein_*vein_) * breathe_;
          }`,
        )
  }
  material.customProgramCacheKey = () => 'ice ground'
  // The low setting: the same mass, lit once per vertex and kept in the vertex colours.
  // The ice map is blue of itself: the low setting's tint takes some of that out again.
  const simple = new T.MeshBasicMaterial({ vertexColors: true, map: ice.map, color: new T.Color(2.5, 2.1, 1.85) })
  simple.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader.replace(
      '#include <uv_vertex>',
      `#include <uv_vertex>
      #ifdef USE_MAP
        vMapUv = position.xz/${ICE_METRES * 2}.;
      #endif`,
    )
  }
  simple.customProgramCacheKey = () => 'ice ground low'
  material.userData.simple = simple
  return material
}

/** Metres a side of one tile of ground, so that what is off screen is not drawn. */
const TILE = 240
/** How far a tile's edge hangs, to close the seam against a coarser neighbour. */
const SKIRT = 9

export function iceField(
  scene: T.Scene,
  surface: ReturnType<typeof iceSurface>,
  material: T.MeshStandardMaterial,
  center: T.Vector3,
) {
  const sun = new T.Vector3(0.68, 0.42, -1).normalize()
  const x0 = Math.floor((center.x - 1200) / TILE),
    z0 = Math.floor((center.z - 1200) / TILE)
  for (let i = 0; i < 10; i++)
    for (let j = 0; j < 10; j++) {
      const left = (x0 + i) * TILE,
        top = (z0 + j) * TILE
      // Fine where the course runs, coarse on the horizon.
      let close = 1000
      for (let a = 0; a <= 4; a++)
        for (let b = 0; b <= 4; b++)
          close = Math.min(close, surface(left + (a * TILE) / 4, top + (b * TILE) / 4).away)
      const near = Math.hypot(left + TILE / 2 - POOL.x, top + TILE / 2 - POOL.z) < 220
      const n = close < 70 ? 56 : close < 240 || near ? 28 : 10
      const step = TILE / n
      const side = n + 1
      const heights = new Float32Array((side + 2) ** 2),
        glows = new Float32Array((side + 2) ** 2)
      for (let v = -1; v <= side; v++)
        for (let u = -1; u <= side; u++) {
          const s = surface(left + u * step, top + v * step)
          const k = (v + 1) * (side + 2) + u + 1
          heights[k] = s.height
          glows[k] = s.glow
        }
      const count = side * side + side * 4
      const position = new Float32Array(count * 3),
        normal = new Float32Array(count * 3),
        ground = new Float32Array(count * 3),
        color = new Float32Array(count * 3)
      const index: number[] = []
      const up = new T.Vector3()
      const put = (k: number, u: number, v: number, drop: number) => {
        const at = (v + 1) * (side + 2) + u + 1
        const h = heights[at]
        position.set([left + u * step, h - drop, top + v * step], k * 3)
        up.set(heights[at - 1] - heights[at + 1], 2 * step, heights[at - side - 2] - heights[at + side + 2]).normalize()
        up.toArray(normal, k * 3)
        // Hollows lie in shadow; ridge tops catch the light.
        const hollow = (heights[at - 1] + heights[at + 1] + heights[at - side - 2] + heights[at + side + 2]) / 4 - h
        const ao = clamp(1 - hollow / (step * 0.8), 0.45, 1.12) * clamp(1 + (h + 36) / 90, 0.55, 1.05)
        const g = glows[at]
        ground.set([1, g, ao], k * 3)
        const lit = (0.3 + 0.8 * Math.max(0, up.dot(sun))) * ao
        color.set([0.22 * lit + 0.042 + g * g * 0.01, 0.27 * lit + 0.052 + g * g * 0.16, 0.34 * lit + 0.068 + g * g * 0.2], k * 3)
      }
      for (let v = 0; v < side; v++) for (let u = 0; u < side; u++) put(v * side + u, u, v, 0)
      for (let v = 0; v < n; v++)
        for (let u = 0; u < n; u++) {
          const a = v * side + u
          index.push(a, a + side, a + 1, a + 1, a + side, a + side + 1)
        }
      // The skirt: each edge again, lower, joined to it.
      let next = side * side
      const edges: [number, number, number, number][] = [
        [0, 0, 1, 0],
        [n, n, -1, 0],
        [0, n, 0, -1],
        [n, 0, 0, 1],
      ]
      for (const [u, v, du, dv] of edges) {
        for (let s = 0; s < side; s++) {
          const eu = u + du * s,
            ev = v + dv * s
          put(next + s, eu, ev, SKIRT)
          if (!s) continue
          const a = (ev - dv) * side + eu - du,
            b = ev * side + eu
          index.push(a, b, next + s - 1, b, next + s, next + s - 1)
        }
        next += side
      }
      const geometry = new T.BufferGeometry()
      geometry.setAttribute('position', new T.BufferAttribute(position, 3))
      geometry.setAttribute('normal', new T.BufferAttribute(normal, 3))
      geometry.setAttribute('uv', new T.BufferAttribute(new Float32Array(count * 2), 2))
      geometry.setAttribute('ground', new T.BufferAttribute(ground, 3))
      geometry.setAttribute('color', new T.BufferAttribute(color, 3))
      geometry.setIndex(index)
      const mesh = new T.Mesh(geometry, material)
      mesh.receiveShadow = true
      scene.add(mesh)
    }
}

/** The ocean: black water with slow cold light moving under it, seen where the ice is gone. */
export function ocean(center: T.Vector3, level: number, size: number, strength: number) {
  const material = new T.ShaderMaterial({
    fog: true,
    uniforms: {
      ...T.UniformsUtils.clone(T.UniformsLib.fog),
      time: env.time,
      power: { value: strength },
    },
    vertexShader: `
      varying vec3 place;
      #include <fog_pars_vertex>
      void main(){
        place = (modelMatrix*vec4(position,1.)).xyz;
        vec4 mvPosition = viewMatrix*vec4(place,1.);
        gl_Position = projectionMatrix*mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: `
      uniform float time, power;
      varying vec3 place;
      #include <fog_pars_fragment>
      float hash(vec2 p){ vec3 q = fract(vec3(p.xyx)*.1031); q += dot(q, q.yzx+33.33); return fract((q.x+q.y)*q.z); }
      float noise(vec2 p){
        vec2 c = floor(p), f = fract(p); f = f*f*(3.-2.*f);
        return mix(mix(hash(c),hash(c+vec2(1,0)),f.x), mix(hash(c+vec2(0,1)),hash(c+1.),f.x), f.y);
      }
      void main(){
        vec2 p = place.xz;
        float a = noise(p/19. + vec2(time*.05, -time*.031)), b = noise(p/7. - vec2(time*.082, time*.063));
        float web = pow(1. - abs(noise(p/11. + a*1.8) - .5)*2., 6.);
        float body = smoothstep(.3, .85, noise(p/63.)*.7 + a*.3);
        vec3 view = normalize(cameraPosition - place);
        float sheen = pow(1. - max(0., view.y), 4.);
        vec3 color = vec3(.004,.016,.029) + vec3(.024,.105,.15)*body*power + vec3(.1,.3,.36)*web*(.25+b)*body*power
          + vec3(.02,.04,.08)*sheen;
        gl_FragColor = vec4(color, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }
    `,
  })
  const mesh = new T.Mesh(new T.PlaneGeometry(size, size).rotateX(-Math.PI / 2), material)
  mesh.position.set(center.x, level, center.z)
  return mesh
}
