/*
 * What is left of the ring's polished inner face: great plates, each stood so that a stretch of
 * road that runs away from the hole sees it straight ahead, reflected. A plate's normal halves
 * the way to the hole and the way back along the view, and its shader runs the sky's own text on
 * the reflected ray: no extra pass, and dimmer than what it shows.
 */
import * as T from 'three'
import type { Track } from '../../../race/track.ts'
import { env } from '../../shading.ts'
import { BODY, TO_HOLE } from './hole.ts'

/** Metres of a plate, and of one of its panels. */
export const WIDE = 460,
  HIGH = 260
const PANEL = [46, 43.4]

/**
 * From the road at `d`, the plate stands `far` metres off, `turn` radians right of the way ahead
 * and `rise` above it.
 */
const SITES = [
  { d: 2150, turn: -0.2, rise: 0.17, far: 760, size: 1 },
  { d: 3760, turn: 0.2, rise: 0.17, far: 740, size: 1 },
  // Further off and larger, so that it does not stand over the grid.
  { d: 3290, turn: 0.2, rise: 0.17, far: 1220, size: 1.4 },
  { d: 4040, turn: -0.22, rise: 0.17, far: 740, size: 1 },
]

/** Where each plate stands and how it faces: +Z out of the glass. */
export function mirrorSites(track: Track) {
  const hole = new T.Vector3(...TO_HOLE)
  const up = new T.Vector3(0, 1, 0)
  return SITES.map(({ d, turn, rise, far, size }) => {
    const f = track.at(d)
    const view = new T.Vector3(f.forward.x, 0, f.forward.z)
      .normalize()
      .applyAxisAngle(up, -turn)
      .multiplyScalar(Math.cos(rise))
      .setY(Math.sin(rise))
    const centre = f.pos.clone().setY(f.pos.y + 6).addScaledVector(view, far)
    const normal = hole.clone().sub(view).normalize()
    const right = new T.Vector3().crossVectors(up, normal).normalize()
    const over = new T.Vector3().crossVectors(normal, right)
    return new T.Matrix4().makeBasis(right, over, normal).scale(new T.Vector3(size, size, size)).setPosition(centre)
  })
}

/** The sky's helpers, as src/view/sky.ts has them: a material of a world's own cannot reach those. */
const HELPERS = /* glsl */ `
  float hash(vec2 p){
    vec3 p3 = fract(vec3(p.xyx) * .1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }
  float noise(vec2 p){
    vec2 f=fract(p); f=f*f*(3.-2.*f); vec2 c=floor(p);
    return mix(mix(hash(c),hash(c+vec2(1.,0.)),f.x), mix(hash(c+vec2(0.,1.)),hash(c+vec2(1.)),f.x),f.y);
  }
  float cloud(vec2 p){
    mat2 spin=mat2(1.62,1.24,-1.24,1.62);
    float v=0., a=.53;
    for(int i=0;i<5;i++){ v+=a*noise(p); p = spin*p+vec2(13.,11.); a*=.5; }
    return v;
  }
  vec3 stars(vec3 d){
    vec2 st = d.xz/(abs(d.y)+.58)*390. + step(d.y,0.)*91.;
    float star = pow(hash(floor(st)),70.)*(1.-smoothstep(.06,.43,length(fract(st)-.5)));
    return vec3(1.5,1.7,2.)*star;
  }
`

export function mirrors(parent: T.Object3D, track: Track) {
  const material = new T.ShaderMaterial({
    uniforms: { time: env.time, toHole: { value: new T.Vector3(...TO_HOLE) }, size: { value: new T.Vector2(WIDE, HIGH) } },
    vertexShader: `
      varying vec3 at, face;
      varying vec2 on;
      void main(){
        on = position.xy;
        at = (modelMatrix*vec4(position, 1.)).xyz;
        face = mat3(modelMatrix)*normal;
        gl_Position = projectionMatrix*viewMatrix*vec4(at, 1.);
      }`,
    fragmentShader: `
      uniform float time;
      uniform vec3 toHole;
      uniform vec2 size;
      varying vec3 at, face;
      varying vec2 on;
      ${HELPERS}
      void main(){
        vec2 cell = vec2(${PANEL[0].toFixed(1)}, ${PANEL[1].toFixed(1)});
        vec2 id = floor((on + size*.5)/cell), in_ = fract((on + size*.5)/cell);
        float lot = hash(id + 3.7);
        // A panel gone here and there, mostly along the torn upper edge.
        if (lot > .955 || (on.y > size.y*.5 - cell.y && hash(id + 9.1) > .55)) discard;
        // Each panel sits a little out of true.
        vec3 tilt = (vec3(hash(id), hash(id + 1.3), hash(id + 2.9)) - .5)*.012;
        vec3 plate_ = normalize(normalize(face) + tilt);
        vec3 ray = normalize(at - cameraPosition);
        vec3 d = reflect(ray, plate_);
        vec3 sunDir = toHole;
        vec3 sky = vec3(0.);
        ${BODY}
        vec2 edge = min(in_, 1. - in_)*cell;
        float seam = smoothstep(.5, 1.5, min(edge.x, edge.y));
        float grime = .82 + .3*noise(on*.045);
        // Darks stay dark in polish: the image is pressed down, its bright held at half the sky's.
        vec3 glass = pow(max(sky, 0.), vec3(1.25))*(.42 + .1*hash(id + 5.))*grime*vec3(1., .93, .86);
        // Its own dark metal under the image, and the seams catching the key.
        float facing = max(0., dot(plate_, toHole));
        vec3 metal = vec3(.0012, .0011, .0026) + vec3(.008, .005, .0028)*facing*(.4 + .6*noise(on*vec2(.02, .3)));
        vec3 colour = mix(vec3(.05, .032, .018)*facing + vec3(.004), glass + metal, seam);
        gl_FragColor = vec4(colour, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })
  const geometry = new T.PlaneGeometry(WIDE, HIGH, 20, 12)
  // Very slightly dished, as a piece of a ring is.
  const p = geometry.getAttribute('position')
  for (let i = 0; i < p.count; i++) p.setZ(i, (p.getX(i) / WIDE) ** 2 * 9)
  geometry.computeVertexNormals()
  for (const at of mirrorSites(track)) {
    const mesh = new T.Mesh(geometry, material)
    at.decompose(mesh.position, mesh.quaternion, mesh.scale)
    parent.add(mesh)
  }
}
