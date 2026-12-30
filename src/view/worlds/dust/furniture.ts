/* Redwall's track furniture and its dusty deck. */
import * as T from 'three'
import type { SurfaceMaps } from '../../pbr.ts'
import { env, noise, patch } from '../../shading.ts'
import { barriers, gates, moduleSkirt } from '../../skins.ts'
import { dressSurface } from '../../surfaces.ts'
import type { Build } from '../types.ts'
import { OPEN_RUNS, openRail } from './places.ts'

export function furniture(build: Build) {
  barriers(build, { right: 'Barrier', left: 'BarrierLeft', kerb: 'Kerb', lit: 'rw_glow', high: 1, skip: openRail })
  edgeLines(build)
  // The gate's towers are founded in the bench themselves: the shafts listed for them are not drawn.
  const shafts: T.Matrix4[] = []
  gates(build, 'StartGate', shafts, { title: 'VENUM', accent: '#a8c8ff', legs: 15.2 })
}

/**
 * Cold lines of light on the deck and its edges: along the rails of the upper legs, low where the
 * rail is open, so that a leg shows from the one below; and two rows that close in toward each
 * jump.
 */
function edgeLines({ scene, track }: Build) {
  const position: number[] = []
  const half = track.route.halfWidth
  const lips: number[] = []
  /** A ribbon from `from` to `to` whose two edges are at the lanes and heights given. */
  const ribbon = (from: number, to: number, a: (d: number) => [number, number], b: (d: number) => [number, number], into = position) => {
    const n = Math.max(1, Math.ceil((to - from) / 3))
    for (let i = 0; i < n; i++) {
      const d0 = from + ((to - from) * i) / n,
        d1 = from + ((to - from) * (i + 1)) / n
      const f0 = track.at(d0),
        p = f0.point(...a(d0)),
        q = f0.point(...b(d0))
      const f1 = track.at(d1),
        r = f1.point(...a(d1)),
        s = f1.point(...b(d1))
      for (const v of [p, q, r, r, q, s]) into.push(v.x, v.y, v.z)
    }
  }
  for (const [from, to, side] of [
    [690, 990, -1],
    [1170, 1440, 1],
  ] as const) {
    let at: number = from
    for (const [a, b] of [...OPEN_RUNS.filter(r => r[2] === side && r[0] >= from && r[1] <= to), [to, to]]) {
      const x = side * (half + 0.36)
      if (a > at) ribbon(at, a, () => [x, 1.34], () => [x, 1.48])
      if (b > a) ribbon(a, b, () => [side * (half + 0.1), 0.16], () => [side * (half + 0.1), 0.3])
      at = b
    }
  }
  for (const gap of track.gaps)
    for (const from of [gap.from - 2.2, gap.to + 0.4]) ribbon(from, from + 1.2, () => [-half, 0.09], () => [half, 0.09], lips)
  for (const gap of track.gaps)
    for (let back = 80; back > 3; back -= 6.5) {
      const lane = half - 0.7 - (half - 0.7) * 0.55 * (1 - back / 80)
      for (const side of [-1, 1])
        ribbon(gap.from - back, gap.from - back + 2.4, () => [side * lane - 0.22, 0.07], () => [side * lane + 0.22, 0.07])
    }
  // The lips of a jump burn less than the fine lines: they are crossed at a metre's height.
  for (const [points, strength] of [[position, 2.2], [lips, 0.36]] as const) {
    const geometry = new T.BufferGeometry()
    geometry.setAttribute('position', new T.Float32BufferAttribute(points, 3))
    geometry.computeBoundingSphere()
    const material = new T.MeshBasicMaterial({ color: new T.Color(0xbcd4ff).multiplyScalar(strength), side: T.DoubleSide })
    material.userData.flat = true
    scene.add(new T.Mesh(geometry, material))
  }
}

/** The deck's edge, its underside and caps: the mine's rusted plate. */
export function skirt({ assets, theme }: Build) {
  const material = moduleSkirt(assets, theme, 'Barrier', 'rw_steel')
  material.color.set(0x5a3a2e)
  return material
}

/**
 * The deck: composite slabs under a skin of dust, with snakes of sand that the west wind drives
 * across it.
 */
export function deck(road: T.MeshStandardMaterial, { assets, theme, track, tier }: Build) {
  let source: T.MeshStandardMaterial | undefined
  assets.model('rw_deck').traverse(o => {
    if (o instanceof T.Mesh && (o.material as T.Material).name === 'rw_deck') source = o.material
  })
  road.color.set(theme.road.color).multiplyScalar(1.35)
  noise()
  road.envMapIntensity = 0.45
  patch(road, 'sand snakes', shader => {
    shader.uniforms.snakeTime = env.time
    shader.uniforms.snakeNoise = env.noise
    shader.uniforms.snakeTier = tier.live
    shader.vertexShader =
      'varying vec3 snakeAt;\nvarying float deckAcross;\n' +
      shader.vertexShader.replace(
        '#include <fog_vertex>',
        '#include <fog_vertex>\n  snakeAt = (modelMatrix*vec4(transformed, 1.)).xyz;\n  deckAcross = uv.x;',
      )
    shader.fragmentShader =
      'uniform float snakeTime, snakeTier;\nuniform sampler2D snakeNoise;\nvarying vec3 snakeAt;\nvarying float deckAcross;\nfloat drifted = 0.;\n' +
      shader.fragmentShader
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
          // Wind toward the east-north-east: thin ridges drawn out along it, writhing and broken.
          vec2 blow = vec2(.98, -.2);
          vec2 wind = vec2(dot(snakeAt.xz, blow), dot(snakeAt.xz, vec2(.2, .98)));
          float writhe = texture2D(snakeNoise, vec2(wind.x*.008 - snakeTime*.09, wind.y*.006)).r;
          float line = texture2D(snakeNoise, vec2(wind.x*.0045 - snakeTime*.055, wind.y*.07 + writhe*.22)).g;
          float patchy = smoothstep(.5, .72, texture2D(snakeNoise, vec2(wind.x*.012 - snakeTime*.12, wind.y*.02)).b);
          float grain = texture2D(snakeNoise, wind*.21).a;
          float snake = smoothstep(.016, .002, abs(line - .5))*patchy*(.3 + grain);
          float haze_ = smoothstep(.09, .0, abs(line - .5))*patchy*.35;
          // Which rail is upwind, from how the lane's coordinate runs over the ground.
          vec2 px = dFdx(snakeAt.xz), py = dFdy(snakeAt.xz);
          float det = px.x*py.y - px.y*py.x;
          vec2 across = vec2(dFdx(deckAcross)*py.y - dFdy(deckAcross)*px.y, dFdy(deckAcross)*px.x - dFdx(deckAcross)*py.x)/(abs(det) < 1e-7 ? 1e-7 : det);
          float lee = dot(normalize(across + 1e-6), blow);
          float heap = texture2D(snakeNoise, snakeAt.xz*.011).r;
          float wide = .02 + .085*heap*heap;
          float drift = max(
            smoothstep(wide, wide*.3, deckAcross + (grain - .5)*.02)*clamp(.6 + lee, 0., 1.),
            smoothstep(wide, wide*.3, 1. - deckAcross + (grain - .5)*.02)*clamp(.6 - lee, 0., 1.));
          drifted = clamp(drift, 0., 1.);
          vec3 sand_ = vec3(.17, .105, .075)*(.7 + .6*grain);
          diffuseColor.rgb = mix(diffuseColor.rgb, sand_, clamp(drifted + snake*.55 + haze_*.3, 0., .92));
          // Dry: nothing on it shines like water.
          roughnessFactor = mix(max(roughnessFactor, mix(.82, .78, min(snakeTier, 1.))), .97, drifted);`,
        )
        .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n  metalnessFactor *= .45*(1. - drifted);')
        .replace(
          '#include <opaque_fragment>',
          `// Low has neither the floods' streaks nor the grade: the deck is kept dark, grey and cool.
          float flat_ = 1. - min(snakeTier, 1.);
          outgoingLight = mix(outgoingLight, vec3(dot(outgoingLight, vec3(.3, .6, .1))) + vec3(.011, .014, .023), .75*flat_)*(1. - .3*flat_);
          #include <opaque_fragment>`,
        )
  })
  if (!source?.map) return
  road.roughness = road.metalness = 1
  road.normalScale.set(0.4, 0.4)
  dressSurface(road, { map: source.map, normalMap: source.normalMap!, orm: source.roughnessMap!, metres: 8 } as SurfaceMaps, track.route.halfWidth * 2, 24)
}
