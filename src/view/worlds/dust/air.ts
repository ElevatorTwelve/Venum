/*
 * What stands in the dry air before the storm: beams from the floodlights through the dust,
 * and thin dust devils walking the basin.
 */
import * as T from 'three'
import { env, noise } from '../../shading.ts'

export type Beam = { from: T.Vector3; dir: T.Vector3; length: number; spread: number; strength: number }

/** One soft cone of lit dust from each fixture, all in one draw. */
export function beams(list: Beam[]) {
  noise()
  const position: number[] = [],
    normal: number[] = [],
    look: number[] = [],
    index: number[] = []
  const turn = new T.Quaternion(),
    up = new T.Vector3(0, 1, 0)
  for (const beam of list) {
    const cone = new T.CylinderGeometry(beam.spread, 0.7, beam.length, 18, 6, true)
    cone.translate(0, beam.length / 2, 0)
    const along = cone.getAttribute('uv')
    cone.applyQuaternion(turn.setFromUnitVectors(up, beam.dir))
    cone.translate(beam.from.x, beam.from.y, beam.from.z)
    const first = position.length / 3
    const p = cone.getAttribute('position'),
      n = cone.getAttribute('normal')
    for (let i = 0; i < p.count; i++) {
      position.push(p.getX(i), p.getY(i), p.getZ(i))
      normal.push(n.getX(i), n.getY(i), n.getZ(i))
      look.push(along.getY(i), beam.strength)
    }
    for (const i of cone.index!.array) index.push(first + i)
    cone.dispose()
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(position, 3))
  g.setAttribute('normal', new T.Float32BufferAttribute(normal, 3))
  g.setAttribute('look', new T.Float32BufferAttribute(look, 2))
  g.setIndex(index)
  const material = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    blending: T.AdditiveBlending,
    fog: true,
    uniforms: { ...T.UniformsUtils.clone(T.UniformsLib.fog), time: env.time, envNoise: env.noise },
    vertexShader: `
      attribute vec2 look;
      varying vec3 face, seen, at;
      varying vec2 cone;
      #include <fog_pars_vertex>
      void main(){
        cone = look;
        vec4 world = modelMatrix*vec4(position, 1.);
        at = world.xyz;
        face = normalize(mat3(modelMatrix)*normal);
        seen = world.xyz - cameraPosition;
        vec4 mvPosition = viewMatrix*world;
        gl_Position = projectionMatrix*mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: `
      uniform float time;
      uniform sampler2D envNoise;
      varying vec3 face, seen, at;
      varying vec2 cone;
      #include <fog_pars_fragment>
      void main(){
        float depth = length(seen);
        // Thick through the middle, nothing at the silhouette: a volume, not a shell.
        float body_ = pow(abs(dot(normalize(face), seen/depth)), 2.4);
        // Grit blowing through it from the west.
        float grit = .45 + 1.1*texture2D(envNoise, vec2(at.x + at.z*.4 - time*16., at.y*2.2 + at.z*.3)/70.).r;
        float a = body_*pow(max(0., 1. - cone.x), 1.5)*cone.y*grit*smoothstep(10., 70., depth);
        #ifdef USE_FOG
          a *= exp(-fogDensity*fogDensity*depth*depth*.3);
        #endif
        gl_FragColor = vec4(vec3(.52, .68, 1.)*a, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  })
  const mesh = new T.Mesh(g, material)
  mesh.frustumCulled = false
  mesh.userData.unculled = 'beams all over the mine'
  mesh.userData.atlasOnly = true
  return mesh
}

/** Thin whirls of grit: one twisted sheet each, torn by noise, leaning with the wind. */
export function devils(sites: { at: T.Vector3; high: number }[]) {
  noise()
  const position: number[] = [],
    look: number[] = [],
    index: number[] = []
  const AROUND = 18,
    UP = 22
  for (const [i, site] of sites.entries()) {
    const first = position.length / 4
    for (let r = 0; r <= UP; r++)
      for (let a = 0; a <= AROUND; a++) {
        position.push(site.at.x, site.at.y, site.at.z, site.high)
        look.push(a / AROUND, r / UP, i * 0.37)
        if (r && a) {
          const p = first + (r - 1) * (AROUND + 1) + a - 1,
            q = first + r * (AROUND + 1) + a - 1
          index.push(p, q, p + 1, q, q + 1, p + 1)
        }
      }
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(position.filter((_, k) => k % 4 !== 3), 3))
  g.setAttribute('tall', new T.Float32BufferAttribute(position.filter((_, k) => k % 4 === 3), 1))
  g.setAttribute('look', new T.Float32BufferAttribute(look, 3))
  g.setIndex(index)
  const material = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    fog: true,
    uniforms: { ...T.UniformsUtils.clone(T.UniformsLib.fog), time: env.time, envNoise: env.noise },
    vertexShader: `
      attribute vec3 look;
      attribute float tall;
      uniform float time;
      varying vec3 tex, face, seen;
      #include <fog_pars_vertex>
      void main(){
        tex = look;
        float h = look.y, a = look.x*6.2831853;
        float wide = (.8 + pow(h, 1.8)*tall*.11)*(1. + .25*sin(h*13. - time*2. + look.z*9.));
        vec3 at = position + vec3(cos(a)*wide, h*tall, sin(a)*wide);
        // The column snakes and leans east, and the whole of it wanders.
        at.x += h*h*tall*.25 + sin(h*6. - time*1.1 + look.z*17.)*3.2*h + sin(time*.11 + look.z*11.)*14.;
        at.z += cos(h*5. - time*.9 + look.z*5.)*3.2*h + cos(time*.083 + look.z*7.)*14.;
        face = vec3(cos(a), 0., sin(a));
        seen = at - cameraPosition;
        vec4 mvPosition = viewMatrix*vec4(at, 1.);
        gl_Position = projectionMatrix*mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: `
      uniform float time;
      uniform sampler2D envNoise;
      varying vec3 tex, face, seen;
      #include <fog_pars_fragment>
      void main(){
        // Streaks wound round the column and drawn upward.
        float wind = texture2D(envNoise, vec2(tex.x*2. + tex.y*1.7 - time*.33, tex.y*.9 - time*.12 + tex.z)).r;
        float fine = texture2D(envNoise, vec2(tex.x*5. + tex.y*4. - time*.6, tex.y*2.5 - time*.25)).g;
        float body_ = smoothstep(.38, .72, wind*.65 + fine*.35);
        float thick = pow(abs(dot(normalize(face.xz), normalize(seen.xz))), 1.4);
        float a = body_*thick*.4*smoothstep(0., .08, tex.y)*(1. - smoothstep(.45, 1., tex.y))*smoothstep(25., 90., length(seen));
        gl_FragColor = vec4(vec3(.085, .032, .022), a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }
    `,
  })
  const mesh = new T.Mesh(g, material)
  mesh.frustumCulled = false
  mesh.userData.unculled = 'devils move in their own shader'
  mesh.userData.dynamic = true
  mesh.userData.atlasOnly = true
  return mesh
}

/** Cold mist lying in the chasm, lit by the lamps on its floor. */
export function mist(at: T.Vector3, long: number, wide: number) {
  noise()
  const sheets = new T.BufferGeometry()
  const position: number[] = [],
    uv: number[] = [],
    index: number[] = []
  for (let k = 0; k < 4; k++) {
    const y = at.y + k * 3.2
    for (const [u, v] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
      position.push(at.x + (u - 0.5) * long, y, at.z + (v - 0.5) * wide)
      uv.push(u + k * 0.31, v)
    }
    index.push(k * 4, k * 4 + 2, k * 4 + 1, k * 4 + 1, k * 4 + 2, k * 4 + 3)
  }
  sheets.setAttribute('position', new T.Float32BufferAttribute(position, 3))
  sheets.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  sheets.setIndex(index)
  const material = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    blending: T.AdditiveBlending,
    fog: true,
    uniforms: { ...T.UniformsUtils.clone(T.UniformsLib.fog), time: env.time, envNoise: env.noise },
    vertexShader: `
      varying vec2 tex;
      #include <fog_pars_vertex>
      void main(){
        tex = uv;
        vec4 mvPosition = modelViewMatrix*vec4(position, 1.);
        gl_Position = projectionMatrix*mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: `
      uniform float time;
      uniform sampler2D envNoise;
      varying vec2 tex;
      #include <fog_pars_fragment>
      void main(){
        float billow = texture2D(envNoise, tex*vec2(3., 1.) + vec2(time*.012, 0.)).r*.6 + texture2D(envNoise, tex*vec2(9., 3.) - time*.02).g*.4;
        float x = fract(tex.x);
        float a = smoothstep(.4, .75, billow)*smoothstep(0., .2, tex.y)*smoothstep(1., .8, tex.y);
        gl_FragColor = vec4(vec3(.1, .15, .26)*a*.24, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  })
  const mesh = new T.Mesh(sheets, material)
  mesh.userData.atlasOnly = true
  return mesh
}
