/* The wind's snow: thin torn snakes of it across the deck, seen by the rails' light. */
import * as T from 'three'
import type { Track } from '../../../race/track.ts'
import { env, noise } from '../../shading.ts'

const PIECE = 300

export function drift(scene: T.Object3D, track: Track) {
  const material = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    fog: true,
    uniforms: T.UniformsUtils.merge([T.UniformsLib.fog]),
    vertexShader: `
      #include <fog_pars_vertex>
      varying vec2 at;
      varying float seen;
      void main(){
        at = uv;
        vec4 mvPosition = modelViewMatrix*vec4(position, 1.);
        // Nothing may fill the lens.
        seen = smoothstep(3., 14., -mvPosition.z);
        gl_Position = projectionMatrix*mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: `
      #include <fog_pars_fragment>
      uniform float time;
      uniform sampler2D grain;
      varying vec2 at;
      varying float seen;
      void main(){
        // at.x runs -1..1 across the deck, at.y is metres along it. Long snakes cross at an angle.
        vec2 m = vec2(at.x*13., at.y);
        vec2 wind = vec2(m.x - time*9., m.y*.34 - time*2.4 + m.x*1.3);
        float a = texture2D(grain, wind*vec2(.013, .006)).r;
        float b = texture2D(grain, wind*vec2(.049, .031) + .37).g;
        float c = texture2D(grain, m*.0031 + time*vec2(.003, .008)).b;
        float snake = smoothstep(.55, .74, a*.72 + b*.28) * smoothstep(.34, .62, c);
        float edge = smoothstep(1., .8, abs(at.x));
        float alpha = snake*edge*seen*.62;
        if (alpha < .004) discard;
        // Dark in the middle of the road, catching the rails' white at the sides.
        gl_FragColor = vec4(mix(vec3(.035, .06, .11), vec3(.3, .42, .6), smoothstep(.62, .98, abs(at.x))), alpha*.8);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }
    `,
  })
  material.uniforms.time = env.time
  material.uniforms.grain = { value: noise() }
  const width = track.route.halfWidth - 0.3
  const at = new T.Vector3()
  for (let from = 0; from < track.length; from += PIECE) {
    const position: number[] = [],
      uv: number[] = [],
      index: number[] = []
    const steps = 75
    for (let i = 0; i <= steps; i++) {
      const d = Math.min(track.length, from + (i * PIECE) / steps)
      const f = track.at(d)
      for (const [j, side] of [-1, -0.5, 0, 0.5, 1].entries()) {
        f.point(side * width, 0.11, at)
        position.push(at.x, at.y, at.z)
        uv.push(side, d)
        if (!i || !j) continue
        const a = (i - 1) * 5 + j - 1
        index.push(a, a + 1, a + 6, a, a + 6, a + 5)
      }
    }
    const geometry = new T.BufferGeometry()
    geometry.setAttribute('position', new T.Float32BufferAttribute(position, 3))
    geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
    geometry.setIndex(index)
    geometry.computeBoundingSphere()
    const mesh = new T.Mesh(geometry, material)
    mesh.renderOrder = 2
    mesh.userData.rich = true
    scene.add(mesh)
  }
}
