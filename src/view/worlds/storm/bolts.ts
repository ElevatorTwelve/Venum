/*
 * A forked strike, built once from its tip upward and stood on whatever it hits: tapering,
 * fading out into a lit patch of cloud overhead, with a bloom of light on the rod's tip.
 */
import * as T from 'three'
import type { Random } from '../../rock.ts'
import { BOLT } from './weather.ts'

export function bolt(random: Random, tall: number) {
  const position: number[] = [],
    way: number[] = [],
    data: number[] = [],
    index: number[] = []
  /** A jagged path from `a` to `b`, halving `steps` times. */
  const jag = (a: T.Vector3, b: T.Vector3, steps: number, spread: number) => {
    let path = [a, b]
    for (let s = 0; s < steps; s++, spread *= 0.55) {
      const next = [path[0]]
      for (let i = 1; i < path.length; i++) {
        const mid = path[i - 1].clone().lerp(path[i], 0.5)
        mid.x += (random() - 0.5) * spread
        mid.y += (random() - 0.5) * spread * 0.4
        mid.z += (random() - 0.5) * spread
        next.push(mid, path[i])
      }
      path = next
    }
    return path
  }
  /** `data` is side, width, kind: 0 a ribbon, 1 a soft patch of light. */
  const ribbon = (path: T.Vector3[], wide: number) => {
    const base = position.length / 3
    path.forEach((p, i) => {
      const along = path[Math.min(path.length - 1, i + 1)].clone().sub(path[Math.max(0, i - 1)]).normalize()
      // The path runs downward: thin where it leaves the cloud, thick where it lands.
      const thick = wide * (0.25 + 0.75 * (i / (path.length - 1)) ** 1.4)
      for (const side of [-1, 1]) {
        position.push(p.x, p.y, p.z)
        way.push(along.x, along.y, along.z)
        data.push(side, thick, 0)
      }
      if (!i) return
      const k = base + i * 2
      index.push(k - 2, k - 1, k, k - 1, k + 1, k)
    })
  }
  const patch = (at: T.Vector3, size: number) => {
    const base = position.length / 3
    for (const [u, v] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      position.push(at.x, at.y, at.z)
      way.push(u, v, 0)
      data.push(0, size, 1)
    }
    index.push(base, base + 1, base + 2, base + 1, base + 3, base + 2)
  }
  const from = new T.Vector3((random() - 0.5) * tall * 0.4, tall, (random() - 0.5) * tall * 0.4)
  const main = jag(from, new T.Vector3(), 6, tall * 0.26)
  ribbon(main, 1.5)
  for (let b = 0; b < 2; b++) {
    const start = main[14 + Math.floor(random() * 30)]
    const end = start.clone().add(new T.Vector3((random() - 0.5) * tall * 0.45, -tall * (0.12 + random() * 0.2), (random() - 0.5) * tall * 0.45))
    ribbon(jag(start, end, 4, tall * 0.1), 0.6)
  }
  patch(from.clone().setY(tall * 0.9), tall * 0.45)
  patch(new T.Vector3(0, 0.5, 0), 7)
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(position, 3))
  g.setAttribute('way', new T.Float32BufferAttribute(way, 3))
  g.setAttribute('data', new T.Float32BufferAttribute(data, 3))
  g.setIndex(index)
  g.computeBoundingSphere()
  const uniforms = { tip: { value: new T.Vector3() }, glow: { value: 0 }, tall: { value: tall } }
  const material = new T.ShaderMaterial({
    name: 'storm strike',
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    side: T.DoubleSide,
    uniforms,
    vertexShader: `
      attribute vec3 way, data;
      uniform vec3 tip;
      uniform float glow, tall;
      varying vec3 at;
      void main() {
        vec3 p = tip + position;
        vec3 to = cameraPosition - p;
        float lit = step(.002, glow);
        if (data.z > .5) {
          vec4 mv = viewMatrix*vec4(p, 1.);
          mv.xy += way.xy*data.y*lit;
          at = vec3(way.xy, position.y > tall*.5 ? 2. : 1.);
          gl_Position = projectionMatrix*mv;
          return;
        }
        // Never much thinner than a pixel.
        float wide = max(data.y, length(to)*.0009)*3.*lit;
        p += normalize(cross(way, to))*data.x*wide;
        // The upper part is lost in the cloud it comes from.
        at = vec3(data.x, 1. - smoothstep(.62, .98, position.y/tall), 0.);
        gl_Position = projectionMatrix*viewMatrix*vec4(p, 1.);
      }
    `,
    fragmentShader: `
      uniform float glow;
      varying vec3 at;
      void main() {
        vec3 tint = vec3(${BOLT.join(',')});
        vec3 color;
        if (at.z > .5) {
          float soft = max(0., 1. - dot(at.xy, at.xy));
          color = tint*soft*soft*soft*(at.z > 1.5 ? .14 : .7);
        } else {
          float a = abs(at.x);
          color = (vec3(1.9,1.8,2.5)*smoothstep(.34, .1, a) + tint*pow(1. - a, 3.)*.6)*at.y;
        }
        gl_FragColor = vec4(color*min(glow, 1.), 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  })
  const mesh = new T.Mesh(g, material)
  mesh.frustumCulled = false
  mesh.userData.unculled = 'stood by its shader on the rod that is struck'
  return { mesh, uniforms }
}
