/*
 * Procedural pieces that the first looks of the off-world circuits are made of. A world that
 * gets modelled scenery stops using them; none of them needs changing for it.
 */
import * as T from 'three'
import { unlit, pier, place, plane, instance } from '../../assets.ts'
import { batch, transform } from '../../batch.ts'
import { formation } from '../../rock.ts'
import { strata } from '../../terrain.ts'
import { surface, type Lit, type Look } from '../../shading.ts'
import { dissolve, fadeOf, type Fade } from '../../imposter.ts'
import { CORAL, CYAN, neonAd } from '../../surfaces.ts'
import { sane } from '../../layout.ts'
import { weld } from '../../instances.ts'
import type { SceneContext } from '../types.ts'

/** A batch of rock columns or peaks, drawn as quads once they are far off. */
export function outcrops(
  { scene, theme, imposters }: SceneContext,
  geometry: T.BufferGeometry,
  material: Lit,
  transforms: T.Matrix4[],
) {
  const mesh = batch(scene, geometry, material, transforms)
  if (!mesh) return
  if (!imposters) return
  // Far enough for the haze to cover the change, whatever the world's air.
  const from = Math.min(750, Math.max(420, 0.95 / theme.fog.density))
  let fade: Fade = material.userData.fade
  if (!fade) {
    material.userData.fade = fade = fadeOf(from)
    dissolve(material, fade)
  }
  const far = imposters.stand(mesh, fade, material.userData.look)
  mesh.userData.far = far
  scene.add(far)
}

export const matrix = (x: number, y: number, z: number, w: number, h: number, d: number) =>
  new T.Matrix4().makeScale(w, h, d).setPosition(x, y, z)

const turned = new T.Quaternion()
const euler = new T.Euler()
export function pose(x: number, y: number, z: number, w: number, h: number, d: number, rx = 0, ry = 0, rz = 0) {
  return new T.Matrix4().compose(
    new T.Vector3(x, y, z),
    turned.setFromEuler(euler.set(rx, ry, rz)),
    new T.Vector3(w, h, d),
  )
}

export const metal = (color: number, roughness = 0.45) =>
  new T.MeshStandardMaterial({ color, metalness: 0.72, roughness })
export const lamp = (color: number, brightness = 2.5) => unlit(color, brightness)

export function glow(color: number, opacity: number) {
  const m = new T.MeshBasicMaterial({
    color,
    transparent: true,
    opacity,
    depthWrite: false,
    blending: T.AdditiveBlending,
    side: T.DoubleSide,
  })
  return m
}

/** Rim, transmitted light and water light, as far as the world has them. */
export function lit<M extends Lit>(material: M, { theme, level }: SceneContext, through = true) {
  const { sss, caustic, rim } = theme.fx
  const look: Look = { rim: { color: theme.light.rim, strength: rim } }
  if (through && sss.strength) look.sss = sss
  if (caustic.strength && !caustic.edge) look.caustic = { ...caustic, edge: false, floor: level }
  return surface(material, look)
}

/** Columns scattered over the free sites, plus the ring of peaks on the horizon. */
export function rocks(
  world: SceneContext,
  share: number,
  height: [number, number],
  size: [number, number],
  peaks: { count: number; height: number; size: number; flat?: boolean },
) {
  const { theme, random, sites, level, center, radius } = world
  const columns: T.Matrix4[] = [],
    ring: T.Matrix4[] = []
  for (const { x, z } of sites) {
    if (random() > share) continue
    const h = height[0] + random() ** 2 * height[1]
    const s = size[0] + random() * size[1]
    columns.push(pose(x, level - 5, z, s, h, s, 0, random() * 6.28))
  }
  for (let i = 0; i < peaks.count; i++) {
    const angle = (i * Math.PI * 2) / peaks.count
    const s = peaks.size * (0.75 + random() * 0.6)
    const far = radius + random() * 170
    ring.push(
      pose(
        center.x + Math.cos(angle) * far,
        level - 34,
        center.z + Math.sin(angle) * far,
        s,
        peaks.height * (0.7 + random() * 0.8),
        s,
        0,
        random() * 6.28,
      ),
    )
  }
  const stone = strata(theme, level)
  outcrops(world, formation(random, theme.rock, false), stone, columns)
  outcrops(world, formation(random, theme.rock, !peaks.flat), stone, ring)
}

/** Sites well away from the road, for landmarks. */
export function distant(world: SceneContext, count: number, margin: number) {
  const { sites, clear, random } = world
  const open = sites.filter(s => !clear.hits(s.x, s.z, margin))
  const picked: T.Vector3[] = []
  for (let i = 0; i < count && open.length; i++) {
    picked.push(...open.splice(Math.floor(random() * open.length), 1))
  }
  return picked
}

/** Spires, stacks and a ring of peaks: the open country of the first circuits. */
export function highland(world: SceneContext, snow: boolean) {
  const { scene, track, assets, theme, random, sites, level, center, radius: reach } = world
  const stacks: T.Matrix4[] = [],
    rock: T.Matrix4[] = [],
    peaks: T.Matrix4[] = [],
    nearby: T.Matrix4[] = []
  const course = track.frames.filter((_, i) => i % 12 === 0)
  for (const site of sites) {
    const { x, z } = site
    const h = 54 + random() ** 2 * (snow ? 99 : 197)
    const size = 21 + random() * 25
    if (random() < (snow ? 0.05 : 0.115)) {
      stacks.push(matrix(x, level, z, 1.13, 1.62 + random(), 1.17))
    } else if (random() < 0.77) {
      const m = new T.Matrix4().makeRotationY(random() * Math.PI * 2)
      m.scale(new T.Vector3(size, h, size)).setPosition(x, level - 5, z)
      if (course.some(f => (f.pos.x - x) ** 2 + (f.pos.z - z) ** 2 < 204 ** 2)) nearby.push(m)
      else rock.push(m)
    }
  }
  for (let i = 0; i < 86; i++) {
    const angle = (i * Math.PI * 2) / 86
    const size = random() * 157 + 152
    const radius = reach + random() * 170
    const height = (snow ? 223 : 189) * (0.74 + random() * 0.81)
    peaks.push(
      matrix(
        center.x + Math.cos(angle) * radius,
        level - 34,
        center.z + Math.sin(angle) * radius,
        size,
        height,
        size,
      ),
    )
  }
  const stone = strata(theme, level)
  const spire = formation(random, theme.rock, false)
  const close = spire.clone()
  // The close copy has no coarse form, and shares the captured views of the spire.
  close.userData = { form: spire.id }
  spire.userData.form = spire.id
  outcrops(world, close, stone, nearby)
  outcrops(world, spire, stone, rock)
  outcrops(world, formation(random, theme.rock, true), stone, peaks)
  instance(scene, assets.model('Stack'), stacks)
}

/** Neon boards on piers beside the course, and the radio masts opposite them. */
export function signs({ scene, track, assets, theme, clear, level }: SceneContext) {
  const ads = [
    ['VECTOR', 'ION SYSTEMS', CYAN],
    ['KAIRO', 'HYPERSPORT', CORAL],
    ['NOVA', 'KINETICS', '#f851c1'],
    ['VENUM', 'RACING SERIES', '#ffca5d'],
  ]
  const mats = ads.map(([title, subtitle, color]) => unlit(0xffffff, 2.48, neonAd(title, subtitle, color)))
  const frames: T.Matrix4[] = [],
    radio: T.Matrix4[] = []
  const boards = new T.Scene()
  const count = theme.signs
  // The first three circuits were laid out by hand around their signs.
  const crowded = !!track.route.oneWay
  const stand = (top: T.Vector3, width: number) => {
    if (theme.supports && (!crowded || clear.pier(top, width))) frames.push(pier(top, width, level))
  }
  for (let i = 0; i < count; i++) {
    const s = i % 2 ? 1 : -1
    const d = (track.length * (i + 0.7)) / count
    if (crowded && !sane(track, d, 20)) continue
    const f = track.at(d)
    const sign = plane(25.6, 6.4, mats[i % 4])
    place(sign, f, s * 31, 11 + (i % 4) * 2.5).rotateY(-s * 0.73)
    const { x, y, z } = sign.position
    if (crowded && clear.hits(x, z, 13, y - 8, y + 6)) continue
    boards.add(sign)
    sign.updateMatrix()
    frames.push(sign.matrix.clone().multiply(matrix(0, 0, -0.56, 26.4, 7.24, 1)))
    stand(new T.Vector3(0, 0, -1.62).applyMatrix4(sign.matrix), 1.82)
    stand(f.point(-s * 27, -5.78), 2.16)
    const mast = f.point(-s * 27, -7)
    if (theme.supports && (!crowded || !clear.hits(mast.x, mast.z, 2, mast.y - 4, mast.y + 16)))
      radio.push(transform(f, -s * 27, -7))
  }
  batch(
    scene,
    new T.BoxGeometry(),
    new T.MeshStandardMaterial({ color: 0x252f3a, metalness: 0.8, roughness: 0.52 }),
    frames,
  )
  instance(scene, assets.model('Beacon'), radio)
  weld(scene, boards)
}
