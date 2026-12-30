/*
 * The shafts of daylight as light in the air. A shaft is a cylinder of thin dust along the sun's
 * line, its density falling to nothing at its wall, so that the light gathered along a ray has an
 * exact sum and no edge. The shaft's mesh draws it from its far side, on whatever lies behind the
 * whole of it; a surface standing inside adds only what lies between it and the eye.
 */
import * as T from 'three'
import { env } from '../../shading.ts'
import { BREACHES, FLOOR, mouth, SUN } from './places.ts'

const SHAFTS = BREACHES.filter(b => b.shaft > 0)
export const COUNT = SHAFTS.length

/** Height at which a shaft has faded into its breach. */
const TOP = 262

export const beamUniforms = {
  /** Where each shaft meets the floor, and its radius. */
  beamFoot: { value: SHAFTS.map(b => new T.Vector4(...mouth(b, FLOOR).toArray(), b.radius)) },
  beamPower: { value: SHAFTS.map(b => b.shaft) },
  beamTime: env.time,
}

export const beamGlsl = /* glsl */ `
  uniform vec4 beamFoot[${COUNT}];
  uniform float beamPower[${COUNT}];
  uniform float beamTime;
  float beamNoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f*f*(3. - 2.*f);
    vec4 h = fract(sin(dot(i, vec2(12.9898, 78.233)) + vec4(0., 12.9898, 78.233, 91.2228))*43758.5453);
    return mix(mix(h.x, h.y, f.x), mix(h.z, h.w, f.x), f.y);
  }
  // Light of shaft i gathered from the eye to 'reach' metres along 'ray'. 'leaves' returns where
  // the ray comes out of the shaft.
  vec3 beamAt(int i, vec3 ray, float reach, out float leaves) {
    vec3 axis = vec3(${SUN.x.toFixed(5)}, ${SUN.y.toFixed(5)}, ${SUN.z.toFixed(5)});
    vec4 foot = beamFoot[i];
    vec3 w = cameraPosition - foot.xyz;
    vec3 o = w - axis*dot(w, axis);
    vec3 d = ray - axis*dot(ray, axis);
    float dd = max(dot(d, d), 1e-4);
    float near = -dot(o, d)/dd;
    float miss = dot(o + d*near, o + d*near)/(foot.w*foot.w);
    leaves = -1.;
    if (miss >= 1.) return vec3(0.);
    float half_ = sqrt((1. - miss)*foot.w*foot.w/dd);
    leaves = near + half_;
    float a = max(near - half_, 0.), b = min(leaves, reach);
    if (b <= a) return vec3(0.);
    // The density is one less the squared share of the radius: its sum is exact.
    float u0 = a - near, u1 = b - near;
    float sum = (1. - miss)*(u1 - u0) - dd/(foot.w*foot.w)*(u1*u1*u1 - u0*u0*u0)/3.;
    vec3 at = cameraPosition + ray*(.5*(a + b));
    float high = at.y;
    float along = dot(at - foot.xyz, axis);
    float ends = smoothstep(${(FLOOR - 8).toFixed(1)}, ${(FLOOR + 90).toFixed(1)}, high)
      *(1. - smoothstep(${(TOP - 70).toFixed(1)}, ${TOP.toFixed(1)}, high))*(.55 + .45*smoothstep(0., 220., high));
    // Threads of thicker dust drawn down the shaft.
    float across = dot(o + d*near, normalize(cross(axis, ray)))/foot.w;
    float thread = .6 + .8*beamNoise(vec2(across*5. + 7. + float(i)*3., along*.012 - beamTime*.05))
      *beamNoise(vec2(across*13. - 3., along*.02 + beamTime*.03));
    float air = exp(-.5*(a + b)*.00025);
    return vec3(.34, .5, .78)*sum/foot.w*ends*thread*air*beamPower[i];
  }
  // What a surface at 'at' has in front of it: only shafts it stands in or before the far wall of.
  vec3 beamBefore(vec3 at) {
    vec3 ray = at - cameraPosition;
    float reach = length(ray);
    ray /= reach;
    vec3 total = vec3(0.);
    for (int i = 0; i < ${COUNT}; i++) {
      float leaves;
      vec3 light_ = beamAt(i, ray, reach, leaves);
      if (reach < leaves) total += light_;
    }
    return total;
  }
`

function shaft(i: number) {
  const foot = beamUniforms.beamFoot.value[i]
  const tall = (TOP + 10 - FLOOR) / SUN.y
  const geometry = new T.CylinderGeometry(foot.w * 1.02, foot.w * 1.02, tall, 28, 1, false)
  geometry.translate(0, tall / 2, 0)
  const material = new T.ShaderMaterial({
    uniforms: { ...beamUniforms, beamIndex: { value: i } },
    vertexShader: /* glsl */ `
      varying vec3 at_;
      #include <common>
      #include <logdepthbuf_pars_vertex>
      void main() {
        at_ = (modelMatrix*vec4(position, 1.)).xyz;
        gl_Position = projectionMatrix*viewMatrix*vec4(at_, 1.);
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: /* glsl */ `
      uniform int beamIndex;
      varying vec3 at_;
      #include <common>
      #include <logdepthbuf_pars_fragment>
      ${beamGlsl}
      void main() {
        #include <logdepthbuf_fragment>
        float leaves;
        gl_FragColor = vec4(beamAt(beamIndex, normalize(at_ - cameraPosition), 1e5, leaves), 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    side: T.BackSide,
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
  })
  const mesh = new T.Mesh(geometry, material)
  mesh.position.set(foot.x, foot.y, foot.z)
  mesh.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), SUN)
  return mesh
}

export const shafts = () => SHAFTS.map((_, i) => shaft(i))
