import '../src/base.css'
import * as T from 'three'
import { createRenderer } from '../src/view/device.ts'
import { Assets } from '../src/view/assets.ts'
import { TIERS, type TierName } from '../src/view/tiers.ts'
import { worldFor } from '../src/view/worlds/index.ts'
import { ROUTES } from '../src/race/routes.ts'
import { World } from '../src/view/world.ts'
import { Cinematic, duration } from '../src/view/director.ts'
import type { CameraRig } from '../src/view/rig.ts'
import type { Visibility } from '../src/view/visibility.ts'
import { Showroom } from '../src/view/showroom.ts'
import { GOO_RADIUS, Race } from '../src/race/race.ts'
import { THEMES, type Hull, type PowerKey, type TrackId } from '../src/race/catalog.ts'
import { freshProfile, liveryOf } from '../src/race/progress.ts'
import type { EventName } from '../src/race/flight.ts'
import { idle } from '../src/race/pilot.ts'

/*
 * Offline stills. Query: track=id, then d=metres or at=lap fraction, branch=n, lane=m, air=m,
 * pod, high, medium, low, speed=m/s, drift, fall=0..1, wreck, frames=n (drive that long first),
 * reverse (race the other way, where the circuit allows), hull=0..2 and paint=0..7 (the Kestrel
 * in factory paint unless said), heat=strength[,height[,speed]], t=seconds (the world's clock in the
 * picture, for what moves or flashes with it),
 * cam=side,up,back and aim=side,up,ahead (metres in the road frame, for close-ups),
 * bench[=0.08,0.41,0.73] (build and first-frame time, then per position: median frame time,
 * draw calls, triangles, programs, textures, lights, lit pixel share and the top contributors,
 * as JSON on the console).
 * Ships: theme=key (player livery), integrity=0..100, others=0..100 (rival integrity),
 * power=key, boost, repair, mired, gum, close (rivals nearer).
 * Events: boom=kind (hit tag crash blast wreck fall nova land block goo power credit gun rail),
 * on=pilot (victim or actor, default 0), age=seconds since it. Also beam, rounds, mine, goo.
 * noocclusion draws what occlusion culling would leave out, for comparison.
 * run=seconds of effects before the shot. room=hull shows the hangar instead (with yaw=radians).
 * soak=seconds drives a scripted race full of events and logs pooled memory.
 * still shoots the second frame; otherwise a few frames fly first, so that history and blur settle.
 * strip=N flies N frames of real time at 60 Hz through the sim and lays them out in order as a
 * contact sheet (cols=6, cell=320 wide, every=1, crop=x,y,w,h as shares of the frame for a
 * closer look), to judge ghosting, pops, shimmer and the motion of chevrons, rain and spray.
 * cine=seconds shows the opening cinematic at that time, or shot=n (u=0..1 through it, mid by
 * default). clear casts rays along every cinematic path and logs what it passes through or near.
 */
async function render() {
  const params = new URLSearchParams(location.search)
  const track = Number(params.get('track') || 0) as TrackId
  const renderer = createRenderer()
  renderer.setSize(innerWidth, innerHeight, false)
  const assets = await Assets.load(renderer)
  const tier: TierName = params.has('low') ? 'low' : params.has('medium') ? 'medium' : 'high'
  await Promise.all([document.fonts.load('italic 800 120px Barlow'), document.fonts.load('700 50px Play')])
  const profile = freshProfile()
  // The protocol's ship is the cover's: the Kestrel, in factory livery.
  const hull = Number(params.get('hull') ?? 0) as Hull
  const paint = Number(params.get('paint') ?? 0)
  const theme = Math.max(0, THEMES.findIndex(t => t.key === params.get('theme')))
  for (const [i, livery] of profile.liveries.entries()) {
    livery.theme = theme
    if (THEMES[theme].paint >= 0) profile.paints[i] = THEMES[theme].paint
  }
  if (params.has('room')) {
    profile.hull = Number(params.get('room')) as Hull
    await assets.hulls(TIERS[tier])
    const panel = document.body.appendChild(document.createElement('div'))
    panel.style.cssText = 'position:fixed;inset:0;background:#0b1422'
    const room = new Showroom(renderer, assets, panel, profile)
    room.angle = Number(params.get('yaw') ?? -0.84)
    renderer.domElement.style.cssText = 'width:100%;height:100%'
    room.draw(0.001)
    document.body.dataset.ready = 'true'
    return
  }
  const r = new Race({
    track,
    hull,
    paint,
    levels: [0, 0, 0, 0],
    laps: 2,
    difficulty: 1,
    seed: 2,
    reverse: params.has('reverse'),
    livery: liveryOf(profile, hull),
    cheats: { lives: false, shield: false, gun: false, gum: params.has('gum') },
  })
  const module = worldFor(ROUTES[track].world)
  // For trying a shimmer on any world: heat=strength[,height[,speed]].
  if (params.has('heat')) {
    const [strength, height = 6, speed = 1] = params.get('heat')!.split(',').map(Number)
    module.theme.post.heat = { strength: strength || 0.005, height, speed }
  }
  await assets.enter(module, TIERS[tier], hull)
  const born = performance.now()
  const world = new World(assets, r)
  const built = performance.now() - born
  // A tool may reseed Math.random at every frame, so that spray and sparks repeat exactly
  // however many ids three has drawn from it in between.
  const reseed = (window as { reseed?: () => void }).reseed
  if (reseed) {
    const draw = world.draw.bind(world)
    world.draw = (...args) => (reseed(), draw(...args))
  }
  const opts = profile.options
  // The clock reads `t` at every draw, so that the still is of that instant.
  if (params.has('t')) {
    const at = Number(params.get('t'))
    const draw = world.draw.bind(world)
    world.draw = (renderer, dt, ...rest) => {
      ;(world as unknown as { t: number }).t = at - dt
      draw(renderer, dt, ...rest)
    }
  }
  if (params.has('clear')) console.log('Clear ' + r.track.world + ' ' + JSON.stringify(clearance(world, r)))
  if (params.has('pod')) opts.camera = 'Pod'
  if (params.has('high')) opts.quality = 'High'
  if (params.has('low')) opts.quality = 'Low'
  if (params.has('medium')) opts.quality = 'Medium'
  const frames = Number(params.get('frames'))
  const drive = idle()
  drive.throttle = 1
  for (let i = 0; i < frames; i++) {
    drive.steer = Math.min(1, Math.max(-1, -r.player.lane * 0.12 + r.track.turn(r.player.distance + 22) * 80))
    r.step(drive)
    r.events.length = 0
  }
  /** Put the player at the queried place, or at lap fraction `lap`. */
  const seat = (lap?: number) => {
    const p = r.player
    p.distance =
      lap !== undefined || !params.has('d')
        ? (lap ?? Number(params.get('at'))) * r.track.length
        : Number(params.get('d'))
    p.branch = Number(params.get('branch') ?? -1)
    p.lane = Number(params.get('lane') ?? 0)
    p.speed = Number(params.get('speed') ?? 95)
    const gap = r.track.gaps.findIndex(g => g.branch === p.branch && r.track.within(g, p.distance))
    if (gap >= 0) {
      p.jump = gap
      p.air = Number(params.get('air') ?? 4)
    }
    if (params.has('fall')) p.falling = 1.3 * (1 - Number(params.get('fall')))
    if (params.has('fall')) p.air = -20 * Number(params.get('fall')) ** 2
    if (params.has('wreck')) p.wrecked = 1.5
    if (params.has('drift')) {
      p.steering = 1
      p.lateral = 20
      p.slip = 0.45
      p.impact = 1
    }
    // Bring a few rivals along so that the frame shows ships on the road.
    r.pilots.slice(1, 4).forEach((other, i) => {
      other.distance = p.distance + 14 + i * 13
      other.branch = p.branch
      other.lane = [-4, 4.5, 0][i]
      other.speed = p.speed
    })
  }
  if (params.has('at') || params.has('d')) seat()
  const me = r.player
  if (params.has('integrity')) me.integrity = Number(params.get('integrity'))
  if (params.has('others')) for (const p of r.pilots.slice(1)) p.integrity = Number(params.get('others'))
  if (params.has('power')) me.power = params.get('power') as PowerKey
  if (params.has('boost')) me.padTime = 1
  if (params.has('repair')) me.zone = 'repair'
  if (params.has('mired')) me.mired = true
  if (params.has('close'))
    r.pilots.slice(1, 4).forEach((other, i) => {
      other.distance = me.distance + [7, 12, 18][i]
      other.lane = [-4.6, 4.6, 0.5][i]
    })
  if (params.has('goo'))
    for (const [ahead, lane] of [
      [13, -3],
      [24, 4],
      [3, 0.5],
    ])
      r.goo.push({ at: me.distance + ahead, lane, branch: me.branch, radius: GOO_RADIUS, life: 18 })
  if (params.has('mine'))
    for (const [ahead, lane] of [
      [11, -3],
      [19, 3.5],
      [34, 0],
    ])
      r.mines.push({ from: 1, at: me.distance + ahead, lane, branch: me.branch, life: 9 })
  const forced = ['boom', 'beam', 'rounds', 'run', 'mine', 'goo'].some(k => params.has(k))
  const high = tier
  const gl = renderer.getContext()
  const pixel = new Uint8Array(4)
  // Reading a pixel back waits for the frame to finish.
  const finish = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
  if (params.has('cam')) {
    const p = r.player
    const list = (key: string) => (params.get(key) || '0,3,0').split(',').map(Number)
    const [side, up, back] = list('cam')
    const [to, high, ahead] = list('aim')
    const f = r.track.at(p.distance, undefined, p.branch)
    const eye = f.point(side, up).addScaledVector(f.forward, -back)
    const aim = f.point(to, high).addScaledVector(f.forward, ahead)
    const rig = (world as unknown as { rig: CameraRig }).rig
    const update = rig.update.bind(rig)
    rig.update = (camera, ...rest) => {
      update(camera, ...rest)
      camera.position.copy(eye)
      camera.up.copy(f.up)
      camera.lookAt(aim)
      camera.updateMatrixWorld()
    }
  }
  if (params.has('cine') || params.has('shot')) {
    const cine = new Cinematic(r)
    cine.t = Number(params.get('cine'))
    if (params.has('shot')) {
      const n = Number(params.get('shot'))
      cine.t = duration(cine.shots.slice(0, n)) + cine.shots[n].secs * Number(params.get('u') ?? 0.5)
    }
    world.play(cine)
  }
  // For measuring scripts: the live objects of the still.
  Object.assign(window, { lab: { T, World, assets, world, race: r, renderer, opts, high, seat, finish } })
  // As the game does while loading: programs, and the captured surroundings.
  await world.prepare(renderer, tier)
  /** A few frames at speed, so that history, motion blur and adaptation settle. */
  const settle = (n = 14) => {
    const cine = world.cine
    for (let i = 0; i < n; i++) {
      if (cine) cine.t += 1 / 60
      else if (!params.has('cam'))
        for (const p of r.pilots) if (!p.wrecked && p.speed) p.distance += p.speed / 60
      world.draw(renderer, 1 / 60, opts, high)
    }
  }
  if (params.has('bench')) {
    const draw = () => {
      world.draw(renderer, 0.017, opts, high)
      finish()
    }
    let start = performance.now()
    draw()
    const first = performance.now() - start
    renderer.info.autoReset = false
    const laps = params.get('bench') ? params.get('bench')!.split(',').map(Number) : [0.08, 0.41, 0.73]
    const places = []
    for (const lap of laps) {
      seat(lap)
      for (let i = 0; i < 2; i++) draw()
      settle(30)
      // Timer queries overlap on tiled GPUs, so a pass costs what its absence saves: whole
      // frames with the field moving, each read back before the next begins.
      const { optics } = world as unknown as { optics: { skip: Set<string> } }
      const median = (n = 40) => {
        const times: number[] = []
        for (let i = 0; i < n; i++) {
          const from = performance.now()
          settle(1)
          finish()
          times.push(performance.now() - from)
        }
        return times.sort((a, b) => a - b)[n >> 1]
      }
      seat(lap)
      settle(30)
      const whole = median()
      const passes: Record<string, number> = { frame: +whole.toFixed(2) }
      for (const name of ['mirror', 'shadows', 'probe', 'occlusion', 'reflections', 'air', 'clear', 'velocity', 'temporal', 'motion', 'heat', 'late', 'bloom']) {
        seat(lap)
        optics.skip.add(name)
        settle(8)
        passes[name] = +(whole - median()).toFixed(2)
        optics.skip.delete(name)
      }
      seat(lap)
      const times: number[] = []
      for (let i = 0; i < Number(params.get('samples') ?? 7); i++) {
        renderer.info.reset()
        start = performance.now()
        draw()
        times.push(performance.now() - start)
      }
      times.sort((a, b) => a - b)
      const { calls, triangles } = renderer.info.render
      const top = contributors(world, renderer, draw)
      places.push({ lap, ms: +times[times.length >> 1].toFixed(1), passes, calls, triangles, top, lit: litShare(world, renderer) })
    }
    const lights: string[] = []
    world.scene.traverseVisible(o => {
      if ('isLight' in o) lights.push(o.type.replace('Light', ''))
    })
    console.log(
      'Bench ' +
        JSON.stringify({
          build: Math.round(built),
          first: Math.round(first),
          programs: renderer.info.programs!.length,
          ...renderer.info.memory,
          lights,
          places,
        }),
    )
    renderer.info.autoReset = true
  }
  if (params.has('profile')) {
    // Warm up the shadow atlas before measuring a typical draw.
    world.draw(renderer, 0.01, opts, high)
    const totals = new Map<string, number[]>()
    world.scene.traverse(obj => {
      if (!('geometry' in obj)) return
      obj.onBeforeRender = (_renderer, _scene, _camera, geometry, material) => {
        const label = geometry.type + '/' + (material.name || material.type)
        const counts = totals.get(label) ?? [0, 0]
        counts[0]++
        const instances = 'count' in obj ? Number(obj.count) : 1
        counts[1] +=
          (instances *
            Math.min(geometry.index?.count ?? geometry.attributes.position.count, geometry.drawRange.count)) /
          3
        totals.set(label, counts)
      }
    })
    renderer.info.autoReset = false
    renderer.info.reset()
    world.draw(renderer, 0.017, opts, high)
    console.log(JSON.stringify([...totals.entries()].sort((a, b) => b[1][1] - a[1][1]).slice(0, 12)))
  } else if (params.has('soak')) {
    soak(world, r, renderer, opts, high, Number(params.get('soak')))
  } else {
    if (params.has('noocclusion')) (world as unknown as { visibility: Visibility }).visibility.occlusion = false
    // The first frame of a world draws the shadow atlas with nothing culled; show the second.
    world.draw(renderer, 0.48, opts, high)
    world.draw(renderer, 0.001, opts, high)
    if (!forced && !params.has('still')) {
      if (world.cine) world.cine.t = Math.max(0, world.cine.t - 14 / 60)
      settle()
    }
    if (params.has('strip')) strip(world, r, renderer, opts, high, params)
    if (forced) {
      const on = Number(params.get('on') ?? 0)
      const kind = params.get('boom') as EventName | null
      const emit = (kind: EventName, from: number, to = from, value = 0) =>
        r.events.push({ kind, from, to, value })
      if (kind) {
        const onTarget = ['hit', 'tag', 'blast', 'block'].includes(kind)
        if (kind === 'wreck') r.pilots[on].wrecked = 2
        if (kind === 'rail') r.pilots[on].impact = 1
        const side = r.pilots[on].lane < 0 ? -1 : 1
        emit(kind, onTarget ? (on ? 0 : 1) : on, on, kind === 'rail' ? side : 0)
      }
      if (params.has('beam')) {
        r.beams.push({ from: 0, to: 2, age: 0.02 })
        emit('beam', 0, 2)
      }
      if (params.has('rounds'))
        for (let i = 0; i < 4; i++) {
          const shot = { from: 0, to: 3, age: 0.02 + i * 0.035, duration: 0.17 }
          r.rounds.push({ ...shot, start: me.distance, lane: me.lane, branch: me.branch })
          emit('gun', 0, 3)
        }
      const age = Number(params.get('age') ?? params.get('run') ?? 0.05)
      world.draw(renderer, 0.001, opts, high)
      r.events.length = 0
      for (let t = 0; t < age - 1e-6; t += 1 / 60) {
        const dt = Math.min(1 / 60, age - t)
        // The field keeps flying, so that trails and wreckage lie where they would in a race.
        if (!params.has('cam')) for (const p of r.pilots) if (!p.wrecked) p.distance += p.speed * dt
        world.draw(renderer, dt, opts, high)
      }
    }
  }
  console.log('Render', renderer.info.render.calls, renderer.info.render.triangles)
  document.body.dataset.ready = 'true'
}
/** Consecutive frames of a running race, side by side. */
function strip(
  world: World,
  r: Race,
  renderer: ReturnType<typeof createRenderer>,
  opts: ReturnType<typeof freshProfile>['options'],
  high: TierName,
  params: URLSearchParams,
) {
  const count = Number(params.get('strip')),
    cols = Number(params.get('cols') ?? 6),
    wide = Number(params.get('cell') ?? 320),
    every = Number(params.get('every') ?? 1)
  const [x, y, w, h] = (params.get('crop') ?? '0,0,1,1').split(',').map(Number)
  const view = renderer.domElement
  const tall = Math.round((wide * h * view.height) / (w * view.width))
  const sheet = document.createElement('canvas')
  sheet.width = cols * wide
  sheet.height = Math.ceil(count / cols) * tall
  const c = sheet.getContext('2d')!
  const drive = idle()
  drive.throttle = 1
  // Past the start lights, so that the field is free to move.
  const seated = r.pilots.map(p => [p.distance, p.speed, p.lane])
  while (!world.cine && r.time < 0) r.step(drive)
  r.pilots.forEach((p, i) => ([p.distance, p.speed, p.lane] = seated[i]))
  for (let i = 0; i < count * every; i++) {
    drive.steer = Math.min(1, Math.max(-1, -r.player.lane * 0.12 + r.track.turn(r.player.distance + 22) * 80))
    // The sim runs at twice the display's rate.
    if (world.cine) world.cine.t += 1 / 60
    else for (let s = 0; s < 2; s++) r.step(drive)
    world.draw(renderer, 1 / 60, opts, high)
    r.events.length = 0
    if (i % every) continue
    const n = i / every,
      left = (n % cols) * wide,
      top = Math.floor(n / cols) * tall
    c.drawImage(view, x * view.width, y * view.height, w * view.width, h * view.height, left, top, wide, tall)
    c.fillStyle = '#ff0'
    c.fillText(String(i), left + 4, top + 12)
  }
  sheet.style.cssText = 'position:absolute;left:0;top:0;z-index:9;width:' + sheet.width + 'px'
  document.body.style.overflow = 'visible'
  document.documentElement.style.overflow = 'visible'
  document.body.appendChild(sheet)
}

/** What solid geometry each cinematic path crosses, or passes within a metre of. */
function clearance(world: World, r: Race) {
  const solid: T.Mesh[] = []
  const sides = new Map<T.Material, T.Side>()
  const ships = (world as unknown as { vehicles: { root: T.Object3D }[] }).vehicles.map(v => v.root)
  world.scene.updateMatrixWorld()
  world.scene.traverse(o => {
    if (!(o instanceof T.Mesh) || !o.visible || o.userData.shadowOnly || ships.some(s => s === o.parent || s === o.parent?.parent)) return
    const m = o.material as T.Material
    // Glows, curtains and the sky are meant to be flown through.
    if (m.transparent || o.userData.unculled === 'surrounds every camera' || o.userData.fade) return
    sides.set(m, m.side)
    m.side = T.DoubleSide
    solid.push(o)
  })
  const cine = new Cinematic(r)
  const ray = new T.Raycaster()
  const found: Record<string, number> = {}
  const last = new T.Vector3()
  const step = new T.Vector3()
  const cast = (from: T.Vector3, dir: T.Vector3, far: number, label: string) => {
    ray.set(from, dir)
    ray.far = far
    const hit = ray.intersectObjects(solid, false)[0]
    if (!hit) return
    const o = hit.object as T.Mesh
    const material = o.material as T.MeshStandardMaterial
    const key = `${label} ${o.geometry.type}#${material.color?.getHexString() ?? material.type}`
    found[key] = (found[key] ?? 0) + 1
  }
  let start = 0
  for (const [n, shot] of cine.shots.entries()) {
    for (let i = 0; i <= 40; i++) {
      cine.t = start + (shot.secs * Math.min(i, 39.999)) / 40
      const at = cine.sample({ camera: 'Chase' }, 16 / 9, 0).position
      if (i) {
        step.subVectors(at, last)
        const length = step.length()
        if (length > 0.01) cast(last, step.normalize(), length, n + ' crosses')
      }
      for (const [x, y, z] of [
        [1, 0, 0],
        [-1, 0, 0],
        [0, 1, 0],
        [0, -1, 0],
        [0, 0, 1],
        [0, 0, -1],
      ])
        cast(at, step.set(x, y, z), 1, n + ' near')
      last.copy(at)
    }
    start += shot.secs
  }
  for (const [m, side] of sides) m.side = side
  return found
}

/** Draw calls and triangles of one frame, by object and material. */
function contributors(world: World, renderer: T.WebGLRenderer, draw: () => void) {
  const totals = new Map<string, [number, number]>()
  const hooked: [T.Object3D, T.Object3D['onBeforeRender']][] = []
  world.scene.traverse(obj => {
    if (!('geometry' in obj)) return
    hooked.push([obj, obj.onBeforeRender])
    obj.onBeforeRender = (_renderer, _scene, _camera, geometry, material) => {
      const { color, type } = material as T.MeshBasicMaterial
      const label = obj.name || geometry.type + '/' + type + (color ? '#' + color.getHexString() : '')
      const sum = totals.get(label) ?? [0, 0]
      totals.set(label, sum)
      sum[0]++
      const many = obj instanceof T.InstancedMesh ? obj.count : 1
      const size = geometry.index?.count ?? geometry.attributes.position.count
      if (obj instanceof T.Mesh) sum[1] += (many * Math.min(size, geometry.drawRange.count)) / 3
    }
  })
  renderer.info.reset()
  draw()
  for (const [obj, before] of hooked) obj.onBeforeRender = before
  const rows = [...totals].map(([label, [calls, triangles]]) => ({ label, calls, triangles }))
  return {
    calls: rows.sort((a, b) => b.calls - a.calls).slice(0, 8),
    triangles: [...rows].sort((a, b) => b.triangles - a.triangles).slice(0, 8),
  }
}

/** Share of the frame whose pixels run a lighting shader. */
function litShare(world: World, renderer: T.WebGLRenderer) {
  const white = new T.MeshBasicMaterial({ color: 0xffffff, side: T.DoubleSide, fog: false, toneMapped: false })
  const black = new T.MeshBasicMaterial({ color: 0x000000, side: T.DoubleSide, fog: false, toneMapped: false })
  const swapped: [T.Mesh, T.Material | T.Material[]][] = []
  const hidden: T.Object3D[] = []
  world.scene.traverseVisible(o => {
    if (o instanceof T.Sprite || o instanceof T.Points || o instanceof T.Line) return void hidden.push(o)
    if (!(o instanceof T.Mesh)) return
    const m = o.material as T.Material
    if (m.transparent || m instanceof T.ShaderMaterial && m.side === T.BackSide) return void hidden.push(o)
    swapped.push([o, o.material])
    o.material = 'isMeshStandardMaterial' in m || 'isMeshLambertMaterial' in m ? white : black
  })
  for (const o of hidden) o.visible = false
  const background = world.scene.background
  world.scene.background = new T.Color(0)
  renderer.render(world.scene, world.camera)
  world.scene.background = background
  for (const [mesh, material] of swapped) mesh.material = material
  for (const o of hidden) o.visible = true
  white.dispose()
  black.dispose()
  const gl = renderer.getContext()
  const w = gl.drawingBufferWidth,
    h = gl.drawingBufferHeight
  const pixels = new Uint8Array(w * h * 4)
  gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
  let lit = 0
  for (let i = 0; i < pixels.length; i += 4) if (pixels[i] > 127) lit++
  return +(lit / (w * h)).toFixed(3)
}

/** A field that fights, scrapes and wrecks for the given time, watching for leaks. */
function soak(
  world: World,
  r: Race,
  renderer: ReturnType<typeof createRenderer>,
  opts: ReturnType<typeof freshProfile>['options'],
  high: TierName,
  seconds: number,
) {
  const kinds: EventName[] = ['rail', 'hit', 'tag', 'crash', 'blast', 'wreck', 'fall', 'nova', 'land', 'goo']
  kinds.push('block', 'power', 'credit', 'gun', 'beam', 'mine', 'boost', 'drift', 'bump')
  const drive = idle()
  drive.throttle = 1
  renderer.setSize(320, 180, false)
  const count = () => JSON.stringify({ ...renderer.info.memory, children: world.scene.children.length })
  for (let i = 0; i < seconds * 30; i++) {
    drive.steer = Math.min(1, Math.max(-1, -r.player.lane * 0.12 + r.track.turn(r.player.distance + 22) * 80))
    drive.boost = i % 90 < 30
    for (let s = 0; s < 4; s++) r.step(drive)
    const me = r.player
    for (const p of r.pilots.slice(1, 5)) {
      p.distance = me.distance + p.id * 9
      p.lane = ((p.id % 3) - 1) * 4
    }
    for (let k = 0; k < 3; k++) {
      const kind = kinds[(i * 3 + k * 7) % kinds.length]
      r.events.push({ kind, from: (i + k) % 5, to: (i + k + 1) % 5, value: k % 2 ? 1 : -1 })
    }
    if (i % 4 === 0) {
      const here = { lane: 0, branch: me.branch }
      r.beams.push({ from: 1, to: 2, age: 0 })
      r.rounds.push({ ...here, from: 2, to: 3, age: 0, duration: 0.3, start: me.distance })
      r.mines.push({ ...here, from: 3, at: me.distance + 20, life: 2 })
      r.goo.push({ ...here, at: me.distance + 30, radius: GOO_RADIUS, life: 2 })
    }
    for (const p of r.pilots) p.integrity = (i + p.id * 40) % 100
    r.pilots[1].mired = i % 60 < 20
    r.pilots[2].power = i % 90 < 45 ? 'speed' : 'shield'
    r.pilots[3].zone = i % 60 < 30 ? 'repair' : ''
    world.draw(renderer, 1 / 30, opts, high)
    r.events.length = 0
    if (i === 150 || i === seconds * 15 || i === seconds * 30 - 1) console.log('Memory', i / 30, count())
  }
}
void render()
