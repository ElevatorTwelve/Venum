/* The Gum Drops cheat: a glossy sugared gumdrop that hovers where a racer would be. */
import * as T from 'three'
import { patch, type ShipUniforms } from './damage.ts'

/** Two little nozzles, in the same order as the hull exhaust tables. */
export const GUM_EXHAUSTS = [
  [-0.62, -0.05, 1.86, 0.4, 0.4],
  [0.62, -0.05, 1.86, 0.4, 0.4],
]

let dome: T.BufferGeometry | undefined
let nozzle: T.BufferGeometry | undefined

function geometries() {
  if (!dome) {
    // A flat sugared base, a slight belly and a rounded crown.
    const profile = [
      [0, -0.42],
      [1.25, -0.42],
      [1.55, -0.28],
      [1.62, 0.05],
      [1.5, 0.55],
      [1.3, 1.02],
      [0.98, 1.46],
      [0.55, 1.75],
      [0, 1.86],
    ].map(([x, y]) => new T.Vector2(x, y))
    dome = new T.LatheGeometry(profile, 36)
    dome.scale(1, 1, 1.17)
    dome.userData.shared = true
    nozzle = new T.CylinderGeometry(0.2, 0.27, 0.42, 12).rotateX(Math.PI / 2)
    nozzle.userData.shared = true
  }
  return { dome, nozzle: nozzle! }
}

const sugar = `
  float crystal(vec3 p){
    return fract(sin(dot(p,vec3(127.1,311.7,74.7)))*43758.5453);
  }
`

function candy(color: T.ColorRepresentation, uniforms: ShipUniforms) {
  const m = new T.MeshStandardMaterial({
    color,
    roughness: 0.14,
    metalness: 0,
    transparent: true,
    opacity: 0.86,
    envMapIntensity: 1.8,
  })
  patch(m, uniforms)
  const worn = m.onBeforeCompile
  m.onBeforeCompile = (shader, renderer) => {
    worn.call(m, shader, renderer)
    shader.fragmentShader =
      sugar +
      shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        `vec3 cell=floor(hullAt*13.);
        float grain=crystal(cell);
        vec3 facet=normalize(normal+vec3(crystal(cell+1.3),crystal(cell+2.7),crystal(cell+4.1))-.5);
        float facing=clamp(dot(normal,normalize(vViewPosition)),0.,1.);
        // Light carried through the jelly: strong in the thick middle and at the thin lip.
        outgoingLight+=diffuseColor.rgb*(.22+.55*pow(facing,3.)+.9*pow(1.-facing,2.))*(1.-damage);
        float glint=pow(max(0.,dot(facet,normalize(vec3(-.3,.75,.6)))),40.)*step(.55,grain);
        outgoingLight+=(vec3(3.2)*glint+vec3(.09)*step(.93,grain))*(1.-soot);
        diffuseColor.a=mix(diffuseColor.a,1.,max(glint,pow(1.-facing,2.)));
        #include <opaque_fragment>`,
      )
  }
  m.customProgramCacheKey = () => 'gumdrop'
  return m
}

export function gumdrop(color: T.ColorRepresentation, uniforms: ShipUniforms) {
  const { dome, nozzle } = geometries()
  const group = new T.Group()
  group.add(new T.Mesh(dome, candy(color, uniforms)))
  const metal = new T.MeshStandardMaterial({ color: 0x2b3240, metalness: 0.8, roughness: 0.35 })
  for (const [x, y, z] of GUM_EXHAUSTS) {
    const pipe = new T.Mesh(nozzle, metal)
    pipe.position.set(x, y, z - 0.2)
    group.add(pipe)
  }
  return group
}
