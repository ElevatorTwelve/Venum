/*
 * Wreckage falling into the hole in three great streams. Each runs along the line to the hole, so
 * that in perspective it leads the eye there: a dense core of small wreck, a few hulks the size
 * of buildings and thin strands of lit dust, winding about its axis and closing in as it goes,
 * faster the further it has come. The motion is all in the vertex shader, on the world's clock.
 * Two of them cross high over the deck.
 */
import * as T from 'three'
import type { Track } from '../../../race/track.ts'
import type { Assets } from '../../assets.ts'
import { env, patch } from '../../shading.ts'
import { TO_HOLE } from './hole.ts'

/** Metres of a stream's run, and metres a second half way along it: 0.83 to 1.17 of this. */
const RUN = 1300
const SPEED = 32
/** Metres a piece keeps from every road's middle, besides its own radius: clear of the deck's box. */
const CLEAR = 15

/** Where along the run the piece seated at `seat` is now: shared by the pieces and the dust. */
const along = /* glsl */ `
  float run = fract(own + streamTime*${(SPEED / RUN).toFixed(6)});
  float gone = run*(.83 + .17*run) - .5;
`

function drifting(source: T.MeshStandardMaterial, tumble: number) {
  const material = source.clone()
  material.userData = { shared: false }
  const move = (shader: Parameters<T.Material['onBeforeCompile']>[0]) => {
    shader.uniforms.streamTime = env.time
    shader.uniforms.streamWay = { value: new T.Vector3(...TO_HOLE) }
    shader.vertexShader =
      'uniform float streamTime;\nuniform vec3 streamWay;\n' +
      shader.vertexShader.replace(
        '#include <project_vertex>',
        `vec3 seat = instanceMatrix[3].xyz;
        float own = fract(sin(dot(seat, vec3(.0127, .0311, .0231)))*4375.85);
        ${along}
        // Each tumbles about itself, and is gone before it wraps.
        float turn = own*6.28 + streamTime*${tumble.toFixed(3)}*(.4 + own);
        float c = cos(turn), s = sin(turn);
        transformed.xy = mat2(c, s, -s, c)*transformed.xy;
        transformed *= smoothstep(0., .08, run)*(1. - smoothstep(.66, .86, run));
        vec4 mvPosition = instanceMatrix*vec4(transformed, 1.);
        mvPosition.xyz += streamWay*gone*${RUN.toFixed(1)};
        mvPosition = modelViewMatrix*mvPosition;
        gl_Position = projectionMatrix*mvPosition;`,
      )
  }
  patch(material, 'stream ' + tumble, move)
  // Low: shaded by the hole a vertex at a time, so that no piece is a flat card.
  const simple = new T.MeshBasicMaterial({ color: 0x625e6c, vertexColors: true })
  patch(simple, 'stream low ' + tumble, shader => {
    move(shader)
    shader.uniforms.holeAt = env.sun
    shader.vertexShader =
      'varying vec3 tint;\nuniform vec3 holeAt;\n' +
      shader.vertexShader.replace(
        'vec4 mvPosition',
        `vec3 world = normalize(mat3(instanceMatrix)*normal);
        tint = vec3(.05, .045, .09) + vec3(1., .62, .3)*max(0., dot(world, holeAt)) + vec3(.07, .06, .14)*max(0., world.y);
        vec4 mvPosition`,
      )
    shader.fragmentShader =
      'varying vec3 tint;\n' + shader.fragmentShader.replace('#include <opaque_fragment>', 'outgoingLight *= tint;\n#include <opaque_fragment>')
  })
  material.userData.simple = simple
  return material
}

/** Strands of dust lit by the disk: thin, faint, streaming with the pieces. */
function dust(axes: { at: T.Vector3; wide: number; phase: number }[]) {
  const way = new T.Vector3(...TO_HOLE)
  const across = new T.Vector3().crossVectors(way, new T.Vector3(0, 1, 0)).normalize()
  const over = new T.Vector3().crossVectors(across, way)
  const position: number[] = [],
    uv: number[] = [],
    index: number[] = []
  const STEPS = 48
  for (const { at, wide, phase } of axes)
    for (const side of [across, over]) {
      const base = position.length / 3
      for (let i = 0; i <= STEPS; i++) {
        const share = i / STEPS
        const wind = share * 17 + phase
        const p = at
          .clone()
          .addScaledVector(way, (share - 0.5) * RUN * 0.95)
          .addScaledVector(across, Math.cos(wind) * 34 * (1 - share))
          .addScaledVector(over, Math.sin(wind) * 15 * (1 - share))
        for (const v of [-1, 1]) {
          const q = p.clone().addScaledVector(side, v * wide * (1.2 - share))
          position.push(q.x, q.y, q.z)
          uv.push(share, v)
        }
        if (i < STEPS) {
          const a = base + i * 2
          index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2)
        }
      }
    }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(position, 3))
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  geometry.setIndex(index)
  const material = new T.ShaderMaterial({
    uniforms: { time: env.time },
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    blending: T.AdditiveBlending,
    vertexShader: `
      varying vec2 on;
      varying float near;
      void main(){
        on = uv;
        vec4 seen = modelViewMatrix*vec4(position, 1.);
        near = -seen.z;
        gl_Position = projectionMatrix*seen;
      }`,
    fragmentShader: `
      uniform float time;
      varying vec2 on;
      varying float near;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7)))*43758.5453); }
      float noise(vec2 p){
        vec2 c = floor(p), f = fract(p); f = f*f*(3. - 2.*f);
        return mix(mix(hash(c), hash(c + vec2(1., 0.)), f.x), mix(hash(c + vec2(0., 1.)), hash(c + 1.), f.x), f.y);
      }
      void main(){
        float flow = on.x*${(RUN / 38).toFixed(1)} - time*${(SPEED / 38).toFixed(3)};
        float clot = noise(vec2(flow, on.y*2.5))*noise(vec2(flow*2.7, on.y*6. + 9.));
        float soft = pow(max(0., 1. - on.y*on.y), 2.);
        float ends = smoothstep(0., .2, on.x)*(1. - smoothstep(.75, 1., on.x));
        float power = soft*ends*clot*clot*smoothstep(25., 90., near);
        gl_FragColor = vec4(vec3(.3, .14, .052)*power, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })
  const mesh = new T.Mesh(geometry, material)
  mesh.userData.flat = true
  return mesh
}

export function streams(parent: T.Object3D, assets: Assets, track: Track, random: () => number) {
  const way = new T.Vector3(...TO_HOLE)
  const across = new T.Vector3().crossVectors(way, new T.Vector3(0, 1, 0)).normalize()
  const over = new T.Vector3().crossVectors(across, way)
  const road: T.Vector3[] = []
  for (let d = 0; d < track.length; d += 10) road.push(track.at(d).pos.clone())
  for (const [branch, fork] of track.branches.entries())
    for (let d = fork.from; d < fork.to; d += 10) road.push(track.at(d, undefined, branch).pos.clone())
  /** Whether a piece seated at `at` would drift through or close past a road on its run. */
  const crosses = (at: T.Vector3, clear: number) => {
    const off = new T.Vector3()
    return road.some(p => {
      const s = T.MathUtils.clamp(off.subVectors(p, at).dot(way), -RUN / 2, RUN * 0.5)
      return off.addScaledVector(way, -s).lengthSq() < clear * clear
    })
  }
  // Two cross over the deck, the third passes out to one side.
  const axes = (
    [
      [1300, 0, 30],
      [3300, 0, 32],
      [2350, 110, 40],
    ] as const
  ).map(([d, out, up]) => {
    const f = track.at(d)
    const right = new T.Vector3(f.right.x, 0, f.right.z).normalize()
    return f.pos.clone().addScaledVector(right, out).setY(f.pos.y + up)
  })
  const names = ['ChunkA', 'ChunkB', 'ChunkC', 'HullC', 'HullB', 'GirderB']
  const lists = names.map(() => [] as T.Matrix4[])
  const reach = names.map(name => new T.Box3().setFromObject(assets.model(name + '_far')).getSize(new T.Vector3()).length() / 2)
  const seat = (kind: number, anchor: T.Vector3, spread: number, size: number) => {
    const share = random()
    const radius = spread * (1 - share * 0.72) * Math.pow(random(), 0.8)
    const angle = random() * 2.2 + share * 9
    const pos = anchor
      .clone()
      .addScaledVector(way, (share - 0.5) * RUN * 0.2)
      .addScaledVector(across, Math.cos(angle) * radius * 1.5)
      .addScaledVector(over, Math.sin(angle) * radius * 0.6)
    if (crosses(pos, CLEAR + reach[kind] * size)) return
    const turn = new T.Quaternion().setFromEuler(new T.Euler(random() * 6, random() * 6, random() * 6))
    lists[kind].push(new T.Matrix4().compose(pos, turn, new T.Vector3(size, size, size)))
  }
  for (const anchor of axes) {
    for (let i = 0; i < 900; i++) seat(i % 3, anchor, 34, 0.25 + random() ** 3 * 1.5)
    for (let i = 0; i < 26; i++) {
      const size = 0.45 + random() * 0.75
      const kind = 3 + (i % 3)
      seat(kind, anchor, 90, size)
    }
  }
  const made = new Map<string, T.Material>()
  for (const [n, name] of names.entries()) {
    if (!lists[n].length) continue
    const tumble = n < 3 ? 0.35 : 0.025
    assets.model(name + '_far').traverse(o => {
      if (!(o instanceof T.Mesh)) return
      const key = tumble + (o.material as T.Material).name
      let material = made.get(key)
      if (!material) made.set(key, (material = drifting(o.material as T.MeshStandardMaterial, tumble)))
      const mesh = new T.InstancedMesh(o.geometry, material, lists[n].length)
      lists[n].forEach((m, i) => mesh.setMatrixAt(i, m))
      // Moving: never batched or cast into the cached shadows.
      mesh.userData.dynamic = true
      mesh.frustumCulled = false
      mesh.userData.unculled = 'its instances drift along the whole stream'
      parent.add(mesh)
    })
  }
  parent.add(dust(axes.flatMap((at, i) => [0, 1, 2].map(k => ({ at: at.clone().addScaledVector(over, (k - 1) * 9), wide: 4 + k * 2, phase: i * 2 + k * 2.1 })))))
}
