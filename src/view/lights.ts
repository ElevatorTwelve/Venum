/*
 * Many small coloured lights. A grid of columns over the ground, carried ahead of the camera,
 * lists the lights that reach each cell. It is in world space, so the eye, the mirror and the
 * fog all read the same one. Every lit material gets the loop through three's shader chunks.
 * A light is a segment (a point when both ends meet), so that blades and rails light as strips.
 */
import * as T from 'three'

export const CELLS = 64
export const CELL = 8
export const PER_CELL = 24
/** An index must fit a byte, with 0 left to end a list. */
export const MAX_LIGHTS = 255

export type Lamp = {
  x: number
  y: number
  z: number
  /** From the first end of a strip to its second. Zero for a point. */
  ex: number
  ey: number
  ez: number
  /** Metres at which the light has faded out. */
  reach: number
  /** Linear colour times intensity. */
  r: number
  g: number
  b: number
  /** Lights surfaces only, without glowing in the air, as a lamp held for the camera. */
  dry?: boolean
  /**
   * The share of its light that shows in the air, 0 to 1: caps the round glow of a strong bare
   * lamp without dimming what it lights. 1 unless set.
   */
  glow?: number
  /** A hooded lamp whose glow in the air fades for an eye inside or near its cone. */
  soft?: boolean
  /** A hooded lamp seen from the side across the sky: no hard edge where rays pass close by. */
  eased?: boolean
  /** Lights ships' hulls only: not the road, the scenery or the air. */
  ship?: boolean
  /** The brightest its highlight may be on a hull. */
  gloss?: number
  /** A spot: unit direction the fixture faces and the cosine of the cone's edge. */
  aim?: [number, number, number, number]
}

/** Aim a lamp like a fixture with a hood. `edge` is the cosine of the cone's half angle. */
export function aimed(l: Lamp, x: number, y: number, z: number, edge = 0, dry = l.dry) {
  const length = Math.hypot(x, y, z) || 1
  l.aim = [x / length, y / length, z / length, edge]
  l.dry = dry
  return l
}

export function lamp(
  from: { x: number; y: number; z: number },
  color: T.ColorRepresentation,
  power: number,
  reach: number,
  to?: { x: number; y: number; z: number },
): Lamp {
  const c = new T.Color(color)
  return {
    x: from.x,
    y: from.y,
    z: from.z,
    ex: to ? to.x - from.x : 0,
    ey: to ? to.y - from.y : 0,
    ez: to ? to.z - from.z : 0,
    reach,
    r: c.r * power,
    g: c.g * power,
    b: c.b * power,
  }
}

/** Squared distance in the ground plane from a point to a segment. */
function toSegment(px: number, pz: number, x: number, z: number, ex: number, ez: number) {
  const length = ex * ex + ez * ez
  const t = length > 1e-9 ? Math.min(1, Math.max(0, ((px - x) * ex + (pz - z) * ez) / length)) : 0
  return (x + ex * t - px) ** 2 + (z + ez * t - pz) ** 2
}

/** Whether a light's footprint touches the square from (x0, z0) of side `size`. */
export function touches(l: Lamp, x0: number, z0: number, size: number) {
  const x1 = x0 + size,
    z1 = z0 + size
  // Does the segment itself cross the square? Clip it against both slabs.
  let low = 0,
    high = 1
  for (const [from, step, min, max] of [
    [l.x, l.ex, x0, x1],
    [l.z, l.ez, z0, z1],
  ]) {
    if (Math.abs(step) < 1e-9) {
      if (from < min || from > max) high = -1
      continue
    }
    const a = (min - from) / step,
      b = (max - from) / step
    low = Math.max(low, Math.min(a, b))
    high = Math.min(high, Math.max(a, b))
  }
  if (low <= high) return true
  const r = l.reach * l.reach
  // Otherwise the nearest pair is an end against the square, or a corner against the segment.
  for (const [px, pz] of [
    [l.x, l.z],
    [l.x + l.ex, l.z + l.ez],
  ]) {
    const dx = Math.max(x0 - px, 0, px - x1),
      dz = Math.max(z0 - pz, 0, pz - z1)
    if (dx * dx + dz * dz <= r) return true
  }
  return (
    toSegment(x0, z0, l.x, l.z, l.ex, l.ez) <= r ||
    toSegment(x1, z0, l.x, l.z, l.ex, l.ez) <= r ||
    toSegment(x0, z1, l.x, l.z, l.ex, l.ez) <= r ||
    toSegment(x1, z1, l.x, l.z, l.ex, l.ez) <= r
  )
}

/**
 * Write each light's number into the cells it touches. `out` holds PER_CELL bytes a cell, row
 * by row, ended by 0. Earlier lights take the places of a crowded cell.
 */
export function bin(
  lights: Lamp[],
  count: number,
  x0: number,
  z0: number,
  out: Uint8Array,
  fill: Uint8Array,
) {
  out.fill(0)
  fill.fill(0)
  for (let i = 0; i < count; i++) {
    const l = lights[i]
    const first = (v: number) => Math.max(0, Math.floor(v / CELL))
    const last = (v: number) => Math.min(CELLS - 1, Math.floor(v / CELL))
    const ax = first(Math.min(l.x, l.x + l.ex) - l.reach - x0),
      bx = last(Math.max(l.x, l.x + l.ex) + l.reach - x0)
    const az = first(Math.min(l.z, l.z + l.ez) - l.reach - z0),
      bz = last(Math.max(l.z, l.z + l.ez) + l.reach - z0)
    for (let j = az; j <= bz; j++)
      for (let k = ax; k <= bx; k++) {
        const cell = j * CELLS + k
        if (fill[cell] === PER_CELL || !touches(l, x0 + k * CELL, z0 + j * CELL, CELL)) continue
        out[cell * PER_CELL + fill[cell]++] = i + 1
      }
  }
}

const WIDE = (CELLS * PER_CELL) / 4
const data = new T.DataTexture(new Float32Array(4 * MAX_LIGHTS * 4), 4, MAX_LIGHTS, T.RGBAFormat, T.FloatType)
const index = new T.DataTexture(new Uint8Array(CELLS * CELLS * PER_CELL), WIDE, CELLS)
// Three clones the textures in a shader's uniforms; these two must stay the ones written to.
for (const map of [data, index]) {
  map.clone = () => map
  map.userData.shared = true
  map.needsUpdate = true
}

/** [0..1] grid origin, [2] strength (0 turns the loop off), [3] lights in the list. */
const frame = new Float32Array(4)
export const gridUniforms = {
  gridLights: { value: data },
  gridIndex: { value: index },
  gridFrame: { value: frame },
}

export const gridShader = /* glsl */ `
  uniform sampler2D gridLights, gridIndex;
  uniform vec4 gridFrame;
`

const loop = /* glsl */ `
#if defined( RE_Direct )
if (gridFrame.z > 0.) {
  vec3 gridAt = cameraPosition + geometryPosition * mat3(viewMatrix);
  ivec2 gridCell = ivec2(floor((gridAt.xz - gridFrame.xy) / ${CELL}.));
  if (all(greaterThanEqual(gridCell, ivec2(0))) && all(lessThan(gridCell, ivec2(${CELLS})))) {
    vec3 gridMirror = reflect(-geometryViewDir, geometryNormal);
    for (int i = 0; i < ${PER_CELL}; i++) {
      int id = int(texelFetch(gridIndex, ivec2(gridCell.x * ${PER_CELL / 4} + i / 4, gridCell.y), 0)[i % 4] * 255. + .5);
      if (id == 0) break;
      vec4 a = texelFetch(gridLights, ivec2(0, id - 1), 0);
      vec4 row = texelFetch(gridLights, ivec2(1, id - 1), 0);
      vec3 b = row.xyz;
      int flags = int(max(row.w, 0.) + .5);
      #ifndef SHIP_HULL
        if ((flags & 2) != 0) continue;
      #endif
      vec3 from = (viewMatrix * vec4(a.xyz, 1.)).xyz - geometryPosition;
      vec3 along = mat3(viewMatrix) * b;
      // The point of a strip that a mirror would show, so that highlights stretch with it.
      float aligned = dot(gridMirror, along);
      float t = clamp((dot(gridMirror, from) * aligned - dot(from, along))
        / max(dot(along, along) - aligned * aligned, 1e-4), 0., 1.);
      vec3 to = from + along * t;
      float d = length(to);
      if (d >= a.w) continue;
      float near = d / a.w;
      float fade = 1. - near * near * near * near;
      directLight.direction = to / max(d, 1e-4);
      directLight.color = texelFetch(gridLights, ivec2(2, id - 1), 0).rgb * gridFrame.z
        * fade * fade / (d * d * .35 + 2.);
      vec4 cone = texelFetch(gridLights, ivec2(3, id - 1), 0);
      if (cone.w > -1.) {
        directLight.color *= smoothstep(cone.w, mix(cone.w, 1., .45), dot(-directLight.direction, mat3(viewMatrix) * cone.xyz));
        if (directLight.color.r + directLight.color.g + directLight.color.b <= 0.) continue;
      }
      directLight.visible = true;
      #ifdef SHIP_HULL
        vec3 glossBefore = reflectedLight.directSpecular;
        #ifdef USE_CLEARCOAT
          vec3 coatBefore = clearcoatSpecularDirect;
        #endif
      #endif
      RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
      #ifdef SHIP_HULL
        if (flags >= 4) {
          vec3 most = vec3(float(flags/4 - 1)*.01);
          reflectedLight.directSpecular = min(reflectedLight.directSpecular, glossBefore + most);
          #ifdef USE_CLEARCOAT
            clearcoatSpecularDirect = min(clearcoatSpecularDirect, coatBefore + most);
          #endif
        }
      #endif
    }
  }
}
#endif
`

let installed = false
/** Add the grid to three's lit shaders. Called once, before any material is built. */
export function installGrid() {
  if (installed) return
  installed = true
  T.ShaderChunk.lights_pars_begin += gridShader
  T.ShaderChunk.lights_fragment_begin += loop
  for (const lib of [T.UniformsLib.lights, ...Object.values(T.ShaderLib).map(l => l.uniforms)])
    if ('ambientLightColor' in lib) Object.assign(lib, gridUniforms)
}
installGrid()

export class LightGrid {
  /** Fixed lamps of a world. */
  private fixed: Lamp[] = []
  /** Lamps of this frame only: engines, weapons, flashes. */
  private moving: Lamp[] = []
  private live: Lamp[] = []
  private score: number[] = []
  private order: number[] = []
  private fill = new Uint8Array(CELLS * CELLS)
  private pool: Lamp[] = []
  private used = 0

  add(light: Lamp) {
    this.fixed.push(light)
  }

  get size() {
    return this.fixed.length
  }

  begin() {
    this.used = 0
    this.moving.length = 0
  }

  /** A light for this frame. The record is pooled; `color` is linear. */
  flash(
    at: T.Vector3,
    color: T.Color,
    power: number,
    reach: number,
    to?: T.Vector3,
    dry = false,
    ship = false,
    gloss?: number,
  ) {
    let l = this.pool[this.used]
    if (!l) this.pool.push((l = { x: 0, y: 0, z: 0, ex: 0, ey: 0, ez: 0, reach: 0, r: 0, g: 0, b: 0 }))
    this.used++
    l.x = at.x
    l.y = at.y
    l.z = at.z
    l.ex = to ? to.x - at.x : 0
    l.ey = to ? to.y - at.y : 0
    l.ez = to ? to.z - at.z : 0
    l.reach = reach
    l.r = color.r * power
    l.g = color.g * power
    l.b = color.b * power
    l.dry = dry
    l.glow = undefined
    l.ship = ship
    l.gloss = gloss
    l.aim = undefined
    l.soft = l.eased = false
    this.moving.push(l)
  }

  /**
   * Choose the lights that matter from `eye`, looking along `ahead`, list them in the grid and
   * upload both textures. The list is ordered by how much each shows, which the fog relies on.
   */
  update(eye: T.Vector3, ahead: T.Vector3, strength: number) {
    const flat = Math.hypot(ahead.x, ahead.z)
    const push = flat > 0.05 ? 170 / flat : 0
    const half = (CELLS * CELL) / 2
    const cx = eye.x + ahead.x * push,
      cz = eye.z + ahead.z * push
    const x0 = Math.floor((cx - half) / CELL) * CELL,
      z0 = Math.floor((cz - half) / CELL) * CELL
    const live = this.live,
      score = this.score
    let n = 0
    for (const l of this.moving) {
      if (n === MAX_LIGHTS) break
      score[n] = Infinity
      live[n++] = l
    }
    const moving = n
    const order = this.order
    order.length = 0
    let m = 0
    for (let i = 0; i < this.fixed.length; i++) {
      const l = this.fixed[i]
      const x = l.x + l.ex / 2 - eye.x,
        z = l.z + l.ez / 2 - eye.z
      const px = l.x + l.ex / 2 - x0,
        pz = l.z + l.ez / 2 - z0
      if (px < -l.reach || pz < -l.reach || px > half * 2 + l.reach || pz > half * 2 + l.reach) continue
      const y = l.y + l.ey / 2 - eye.y
      // Behind the camera counts for less: only what it throws forward is seen.
      const facing = x * ahead.x + z * ahead.z < -l.reach ? 0.15 : 1
      score[moving + i] = (facing * (l.r + l.g + l.b) * l.reach) / (900 + x * x + y * y + z * z)
      order[m++] = i
    }
    order.sort((a, b) => score[moving + b] - score[moving + a])
    for (let i = 0; i < m && n < MAX_LIGHTS; i++) live[n++] = this.fixed[order[i]]
    const out = data.image.data as Float32Array
    for (let i = 0; i < n; i++) {
      const l = live[i]
      const k = i * 16
      out[k] = l.x
      out[k + 1] = l.y
      out[k + 2] = l.z
      out[k + 3] = l.reach
      out[k + 4] = l.ex
      out[k + 5] = l.ey
      out[k + 6] = l.ez
      // Bit 0 dry, bit 1 hulls only, and above them the gloss limit in hundredths, plus one.
      const gloss = l.gloss === undefined ? 0 : Math.round(l.gloss * 100) + 1
      const flags = (l.dry ? 1 : 0) + (l.ship ? 2 : 0) + gloss * 4
      // Below zero are the ways of a lamp in the air (post.ts): other readers take it for none.
      const ways = (l.soft ? 1 : 0) + (l.eased ? 2 : 0)
      out[k + 7] = flags || -ways
      out[k + 8] = l.r
      out[k + 9] = l.g
      out[k + 10] = l.b
      out[k + 11] = l.glow ?? 1
      if (l.aim) out.set(l.aim, k + 12)
      else out.fill(-1, k + 12, k + 16)
    }
    bin(live, n, x0, z0, index.image.data as Uint8Array, this.fill)
    data.needsUpdate = index.needsUpdate = true
    frame[0] = x0
    frame[1] = z0
    frame[2] = strength
    frame[3] = n
    return n
  }

  /** Turn the lamps off, for the low setting and when the world goes. */
  off() {
    frame[2] = 0
  }
}
