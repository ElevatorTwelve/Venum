// Every optional hook a world has, switched on at once over a circuit with forks, jumps,
// obstacles, slicks and repair zones. A world's own figures are its own tests' business.
import assert from 'node:assert/strict'
import test from 'node:test'
import * as T from 'three'
import { freshProfile } from '../src/race/progress.ts'
import { ROUTES, Track } from '../src/race/track.ts'
import { WORLDS } from '../src/view/worlds/index.ts'
import { buildWorld, context, counter, headless, lightModel, worldKit } from './headless.mjs'
import { checkTheme, checkUnculled } from './theme-shape.mjs'

const track = ROUTES.findIndex(r => r.world === 'lava')

/** Build the world with `change` laid over its module, and undo that afterwards. */
async function altered(t, change) {
  const module = WORLDS.lava
  const before = { track: module.track, scenery: module.scenery, theme: { ...module.theme } }
  t.after(() => {
    module.track = before.track
    module.scenery = before.scenery
    for (const key of Object.keys(module.theme)) if (!(key in before.theme)) delete module.theme[key]
    Object.assign(module.theme, before.theme)
  })
  change(module)
  return buildWorld(t, track)
}

test('the skin hooks are all called, and a loose obstacle model is noted', async t => {
  const parts = new Set()
  const called = []
  const { world } = await altered(t, module => {
    module.track = {
      ...module.track,
      road: (_material, { tier }) => void called.push('road ' + tier.name),
      cap: material => called.push('cap ' + material.name),
      slick: { border: true, material: () => called.push('slick') },
      obstacles: {
        rock: group => {
          group.add(new T.Mesh(new T.BoxGeometry(3, 1, 3), new T.MeshStandardMaterial()))
        },
        pylon: 'MyPylon',
      },
      obstacleMarks: {
        rock: { outline: 0xff00ff, ring: 0x00ff00, collar: true, beacon: true },
        drone: { beacon: false, collar: false },
      },
      pads: { near: 0.3, style: 'outline', cinematic: false, tint: { boost: 0xff0000, credit: 0x00ff00, power: 0x0000ff } },
      markings: {
        steel: 1,
        warn: 2,
        caution: 3,
        free: 4,
        boost: 5,
        alt: 6,
        gore: 7,
        hazard: 8,
        repair: 9,
        modules: { boostGantry: 'MyGantry', altGantry: 'MyGantry', board: 'MyBoard', lip: 'MyLip' },
        material: (_material, part) => void parts.add(part),
      },
    }
  })
  assert.deepEqual([...new Set(called)].sort(), ['cap deck cap', 'road high', 'slick'])
  const every = 'alt arrow banner-alt banner-boost caution chevron-boost chevron-free cushion free gore hazard'
  const more = 'repair-cross repair-curtain repair-edge repair-mote sign-arrow steel warn'
  assert.deepEqual([...parts].sort(), `${every} ${more}`.split(' ').sort())
  assert.ok(world.track.notes.some(n => n.startsWith('rock obstacle')), world.track.notes.join())
  const renderer = counter()
  const opts = { ...freshProfile().options, quality: 'High' }
  world.draw(renderer, 0.017, opts, true)
  // Pads and pickups sit out a cinematic where the skin says so, and come back.
  const { Cinematic } = await import('../src/view/director.ts')
  world.play(new Cinematic(world.race))
  world.draw(renderer, 0.017, opts, true)
  assert.equal(world.track.cells.visible, false)
  world.play()
  world.draw(renderer, 0.017, opts, true)
  assert.equal(world.track.cells.visible, true)
  world.dispose()
})

test('a shadow-only proxy casts, and no eye draws it', async t => {
  const proxy = new T.Mesh(new T.BoxGeometry(50, 50, 50), new T.MeshBasicMaterial())
  proxy.userData.shadowOnly = true
  const { world } = await altered(t, module => {
    const build = module.scenery
    module.scenery = context => {
      build(context)
      context.scene.add(proxy)
    }
  })
  const { PROXY, CASTERS } = await import('../src/view/cascades.ts')
  const only = new T.Layers()
  only.set(PROXY)
  assert.equal(proxy.layers.mask, only.mask)
  assert.ok(proxy.castShadow)
  assert.ok(!world.camera.layers.test(proxy.layers), 'the eye draws it')
  assert.ok(world.sun.shadow.camera.layers.test(proxy.layers), 'the cached atlas does not take it')
  const cascade = new T.Layers()
  cascade.set(CASTERS)
  cascade.enable(PROXY)
  assert.ok(cascade.test(proxy.layers))
  world.dispose()
})

test('the hero key, sun, hulls and chevrons take their settings', async t => {
  const { world, race } = await altered(t, ({ theme }) => {
    theme.heroKey = { shipOnly: true, specular: 0.4 }
    theme.sky = { ...theme.sky, sun: { azimuth: Math.PI / 2, elevation: Math.PI / 4 } }
    theme.light = { ...theme.light, sky: 0x2040ff }
    theme.hull = { wet: 0, dust: { color: 0xaa8866, amount: 0.5 } }
    theme.chevrons = { every: [6, 2], power: 7 }
    theme.post = { ...theme.post, heat: { strength: 0.004, height: 6, speed: 1 } }
  })
  const { env } = await import('../src/view/shading.ts')
  assert.ok(env.sun.value.distanceTo(new T.Vector3(1, 1, 0).normalize()) < 1e-6)
  assert.equal(world.scene.getObjectByProperty('isHemisphereLight', true).color.getHex(), 0x2040ff)
  const { hullAir } = await import('../src/view/damage.ts')
  const { railModules } = await import('../src/view/lamps.ts')
  const lit = spec => railModules(race.track, spec).filter(m => m.chevron).length
  assert.ok(lit(world.theme.chevrons) < lit())
  const renderer = counter()
  world.draw(renderer, 0.017, { ...freshProfile().options, quality: 'High' }, true)
  // Shared by every world and the hangar, so they are put back after the frame.
  assert.deepEqual([hullAir.wet.value, hullAir.dust.value, hullAir.low.value, env.tier.value], [1, 0, 0, 2])
  world.dispose()
})

test('scenery copies of a kit material keep its shader hooks, and are surfaced once', async t => {
  const { surface } = await import('../src/view/shading.ts')
  const made = (name, dress) => {
    const material = new T.MeshStandardMaterial({ name, vertexColors: true })
    material.userData.shared = true
    dress(material)
    return new T.InstancedMesh(new T.BoxGeometry(), material, 1)
  }
  let hooked, surfaced
  const { world } = await altered(t, module => {
    const build = module.scenery
    module.scenery = context => {
      build(context)
      hooked = made('hooked', m => {
        m.onBeforeCompile = shader => (shader.uniforms.mine = { value: 1 })
      })
      surfaced = made('surfaced', m => surface(m, { rim: { color: 0xffffff, strength: 1 } }))
      context.scene.add(hooked, surfaced)
    }
  })
  for (const mesh of [hooked, surfaced]) {
    assert.equal(mesh.material.userData.shared, false, 'not copied')
    const shader = {
      uniforms: {},
      vertexShader: T.ShaderLib.standard.vertexShader,
      fragmentShader: T.ShaderLib.standard.fragmentShader,
    }
    mesh.material.onBeforeCompile(shader)
    if (mesh === hooked) assert.ok(shader.uniforms.mine, 'the hook was dropped')
    assert.equal(shader.fragmentShader.split('uniform float envHigh, envTime;').length, 2, 'surfaced once')
    assert.ok(shader.fragmentShader.includes('vec3 occluded'), 'no baked occlusion')
  }
  world.dispose()
})

/** The rails of one world's kit laid on a circuit, on Harbor's theme. */
async function rails(t, id, spec, chevrons) {
  const { Circuit, assets } = await headless(t)
  const { barriers } = await import('../src/view/skins.ts')
  const { mouths } = await import('../src/view/layout.ts')
  const { THEMES } = await import('../src/view/theme.ts')
  const track = new Track(id)
  new Circuit(new T.Scene(), track, assets)
  const scene = new T.Scene()
  const theme = { ...THEMES.harbor, ...(chevrons && { chevrons }) }
  const kit = await worldKit('harbor')
  barriers(
    { scene, track, assets: { model: lightModel(kit) }, theme, openings: mouths(track) },
    { right: 'Barrier', left: 'BarrierLeft', kerb: 'Kerb', lit: 'hb_signs', ...spec },
  )
  return { scene, track, meshes: scene.children.filter(o => o.isInstancedMesh) }
}

const placed = meshes => meshes.reduce((n, m) => n + m.count, 0)

test('only the lit parts of a chevron module carry its place in the run', async t => {
  const coloured = meshes => new Set(meshes.filter(m => m.instanceColor).map(m => m.material.name))
  const plain = await rails(t, track, { tint: false })
  assert.deepEqual([...coloured(plain.meshes)], ['hb_signs'])
  // Harbor was approved with the tint on every part, and keeps it unasked.
  const harbor = await rails(t, track, {})
  assert.ok(coloured(harbor.meshes).size > 1)
})

test('a stretch of rail can be left open, and takes its lamps with it', async t => {
  const all = await rails(t, track, {})
  const skip = m => m.branch < 0 && m.d < all.track.length / 2
  const open = await rails(t, track, { skip })
  assert.ok(placed(open.meshes) < placed(all.meshes))
  const { chevronLamps } = await import('../src/view/lamps.ts')
  const { LightGrid } = await import('../src/view/lights.ts')
  const count = leave => {
    const grid = new LightGrid()
    chevronLamps(grid, all.track, 0xff0000, undefined, leave)
    return grid.size
  }
  assert.ok(count(skip) < count())
})

test('chevron lamps stand on the forks as on the main line', async () => {
  const { chevronLamps, forkModules, railModules } = await import('../src/view/lamps.ts')
  const { LightGrid } = await import('../src/view/lights.ts')
  const course = new Track(track)
  const grid = new LightGrid()
  chevronLamps(grid, course, 0xff0000)
  const lit = list => list.filter(m => m.chevron).length
  assert.ok(lit(forkModules(course)) > 0)
  assert.equal(grid.size, lit(railModules(course)) + lit(forkModules(course)))
  assert.ok(grid.fixed.every(l => [l.x, l.y, l.z, l.ex, l.ey, l.ez].every(Number.isFinite)))
})

test('a lamp shows its full share in the air unless it says otherwise', async () => {
  const { LightGrid, lamp, gridUniforms } = await import('../src/view/lights.ts')
  const grid = new LightGrid()
  const bare = lamp(new T.Vector3(), 0xffffff, 1, 10)
  const capped = { ...lamp(new T.Vector3(1, 0, 0), 0xffffff, 100, 10), glow: 0.25 }
  grid.add(bare)
  grid.add(capped)
  grid.begin()
  assert.equal(grid.update(new T.Vector3(), new T.Vector3(0, 0, -1), 1), 2)
  const data = gridUniforms.gridLights.value.image.data
  // Ordered by how much each shows: the strong one first. Alpha of the colour texel.
  assert.deepEqual([data[11], data[27]], [0.25, 1])
})

test("low's shade reaches the scenery's stand-ins only where the theme asks", async t => {
  const stand = world => {
    const found = new Set()
    for (const { simple } of world.detail.list) if (simple.customProgramCacheKey().startsWith('low shadow')) found.add(simple)
    return found.size
  }
  const plain = await altered(t, () => {})
  assert.equal(stand(plain.world), 0)
  plain.world.dispose()
  const { world } = await altered(t, ({ theme }) => {
    theme.light = { ...theme.light, lowShadows: [0.2, 0.25, 0.4] }
    theme.hull = { wet: 0, key: 0.8 }
  })
  assert.ok(stand(world) > 0)
  const { lowShadow } = await import('../src/view/detail.ts')
  const { hullAir } = await import('../src/view/damage.ts')
  assert.deepEqual(lowShadow.lowShadowTint.value.toArray(), [0.2, 0.25, 0.4])
  world.draw(counter(), 0.017, { ...freshProfile().options, quality: 'Low' }, false)
  // No atlas in a renderer that draws nothing: nothing is shaded, and nothing breaks.
  assert.equal(lowShadow.lowShadowOn.value, 0)
  assert.equal(hullAir.key.value, 0)
  world.dispose()
})

/** What a material's chain of compile hooks makes of three's standard shader. */
function compiled(material) {
  const shader = {
    uniforms: {},
    vertexShader: T.ShaderLib.standard.vertexShader,
    fragmentShader: T.ShaderLib.standard.fragmentShader,
  }
  material.onBeforeCompile(shader)
  return shader
}

const red = 'vec3(.11,.016,.004)'

test('the road takes the gutter sheen, rim share and probe blur only where the theme asks', async t => {
  const plain = await altered(t, () => {})
  const before = compiled(plain.world.track.floor.material)
  for (const name of ['envGutter', 'envRimShare', 'envBlur']) assert.ok(!(name in before.uniforms), name)
  assert.ok(!before.fragmentShader.includes('#define RIM_SHARE'))
  assert.equal(before.uniforms.envRimSun, undefined, 'lava decks have no rim of their own')
  plain.world.dispose()
  const { env, surface } = await import('../src/view/shading.ts')
  const deck = { grime: new T.Texture(), droplets: new T.Texture() }
  const sheen = gutter => compiled(surface(new T.MeshStandardMaterial(), { deck: { ...deck, gutter } }))
  assert.ok(sheen().fragmentShader.includes(red))
  assert.ok(!sheen(0x204060).fragmentShader.includes(red))
  assert.equal(sheen(0x204060).uniforms.envGutter.value.getHex(), 0x204060)
  const { world } = await altered(t, ({ theme }) => {
    theme.road = { ...theme.road, probeBlur: 0.5 }
    theme.light = { ...theme.light, rimDeck: 0 }
    theme.fx = { ...theme.fx, rimSun: 1 }
  })
  const shader = compiled(world.track.floor.material)
  assert.equal(shader.uniforms.envRimShare.value, 0)
  assert.equal(shader.uniforms.envBlur.value, 0.5)
  assert.ok(shader.fragmentShader.includes('#define RIM_SHARE'))
  assert.ok(shader.fragmentShader.includes('material.roughness = max(envKept, envBlur)'))
  assert.equal(env.rimSun.value, 1)
  const rimmed = compiled(surface(new T.MeshStandardMaterial(), { rim: { color: 0xffffff, strength: 1 } }))
  assert.equal(rimmed.uniforms.envRimSun, env.rimSun)
  // The share is of the second directional light: the rim light, behind the sun that casts.
  const lights = world.scene.children.filter(o => o.isDirectionalLight)
  assert.deepEqual(lights.map(l => [l.name, l.castShadow]), [['Sun', true], ['Rim', false]])
  assert.ok(T.ShaderChunk.lights_fragment_begin.includes('directLight.color *= max(envRimShare, envStrike);'))
  world.dispose()
})

test('the black lift shows in the Low frame alone', async t => {
  const { world } = await altered(t, ({ theme }) => (theme.light = { ...theme.light, lowLift: 0x0c0c12 }))
  const lift = world.scene.getObjectByName('Low black lift')
  assert.deepEqual(lift.material.uniforms.lift.value.toArray(), [12 / 255, 12 / 255, 18 / 255])
  const renderer = counter()
  const seen = []
  const render = renderer.render
  renderer.render = (scene, camera) => {
    if (scene === world.scene) seen.push(lift.visible)
    render(scene, camera)
  }
  world.draw(renderer, 0.017, { ...freshProfile().options, quality: 'Low' }, false)
  assert.equal(seen.at(-1), true)
  assert.equal(lift.visible, false, 'left on for the next pass')
  seen.length = 0
  world.draw(renderer, 0.017, { ...freshProfile().options, quality: 'High' }, true)
  assert.ok(seen.length && !seen.includes(true))
  world.dispose()
})

test("a skirt with no cap dresses the deck's edge too, but not on Harbor", async t => {
  const { DECK_CAP } = await import('../src/view/skins.ts')
  const capped = world => {
    let found = false
    world.scene.traverse(o => (found ||= o.material?.name === DECK_CAP))
    return found
  }
  const own = await altered(t, () => {})
  assert.ok(capped(own.world))
  own.world.dispose()
  const bare = await altered(t, module => (module.track = { ...module.track, cap: undefined }))
  assert.ok(!capped(bare.world))
  bare.world.dispose()
  const harbor = await buildWorld(t, ROUTES.findIndex(r => r.world === 'harbor'))
  assert.ok(capped(harbor.world))
  harbor.world.dispose()
})

test('the chevron choice is told its road', async () => {
  const { forkModules, railModules } = await import('../src/view/lamps.ts')
  const course = new Track(track)
  const seen = new Set()
  const lit = ({ branch }) => (seen.add(branch), branch >= 0)
  assert.ok(railModules(course, { lit }).every(m => !m.chevron))
  assert.ok(forkModules(course, { lit }).every(m => m.chevron))
  assert.deepEqual([...seen].sort(), [-1, ...course.branches.map((_, i) => i)])
})

test('pad lamps take a tint', async () => {
  const { padLamps, trackLamps } = await import('../src/view/lamps.ts')
  const { LightGrid, lamp } = await import('../src/view/lights.ts')
  const course = new Track(track)
  const colours = (...tint) => {
    const grid = new LightGrid()
    padLamps(grid, course, ...tint)
    return new Set(grid.fixed.map(l => [l.r, l.g, l.b].join()))
  }
  const of = hex => {
    const l = lamp(new T.Vector3(), hex, 4, 7)
    return [l.r, l.g, l.b].join()
  }
  assert.deepEqual(colours(), new Set([of(0x30e8ff), of(0xff6425)]))
  assert.deepEqual(colours({ boost: 0x0000ff }), new Set([of(0x0000ff), of(0xff6425)]))
  const { WORLDS } = await import('../src/view/worlds/index.ts')
  const all = new LightGrid()
  trackLamps(all, course, WORLDS.lava.theme, { boost: 0x0000ff, nova: 0x0000ff })
  assert.ok(all.fixed.some(l => [l.r, l.g, l.b].join() === of(0x0000ff)))
})

test('the floor of a repair zone follows the repair colour', async t => {
  const { Circuit, assets } = await headless(t)
  const module = WORLDS.lava
  const skin = module.track
  t.after(() => (module.track = skin))
  const painted = markings => {
    const used = []
    globalThis.document = {
      createElement: () => ({
        getContext: () => new Proxy(context, { set: (_, key, value) => (key === 'fillStyle' && used.push(value), true) }),
      }),
    }
    module.track = { markings }
    new Circuit(new T.Scene(), new Track(track), assets)
    return used
  }
  assert.ok(painted({}).includes('#0b3b2c9c'))
  const tinted = painted({ repair: 0x6480a0 })
  assert.ok(!tinted.includes('#0b3b2c9c'))
  assert.ok(tinted.includes('#171d259c'), tinted.join())
})

test('a theme may put the far plane further out, and the sky behind it', async t => {
  const plain = await altered(t, () => {})
  assert.equal(plain.world.camera.far, 1740)
  assert.equal(plain.world.scene.userData.sky.defines.DEEP, undefined)
  plain.world.dispose()
  const { world, race } = await altered(t, ({ theme }) => (theme.farPlane = 5000))
  assert.equal(world.camera.far, 5000)
  assert.equal(world.scene.userData.sky.defines.DEEP, '')
  const { Cinematic } = await import('../src/view/director.ts')
  const opts = { ...freshProfile().options, quality: 'High' }
  world.play(new Cinematic(race))
  world.draw(counter(), 0.017, opts, true)
  assert.equal(world.camera.far, 5000)
  world.play()
  assert.equal(world.camera.far, 5000)
  world.dispose()
})

test('a flash borrows the rim light and leaves nothing behind', async t => {
  const names = world => world.scene.children.filter(o => o.isDirectionalLight).map(o => o.name)
  const quiet = await altered(t, () => {})
  assert.deepEqual(names(quiet.world), ['Sun', 'Rim'])
  quiet.world.dispose()
  let s = 0
  const module = WORLDS.lava
  t.after(() => delete module.flash)
  const { world } = await altered(t, m => {
    m.theme.light = { ...m.theme.light, rimDeck: 0 }
    m.flash = (_time, _eye, out) => {
      if (!s) return
      out.power = 4 * s
      out.ambient = s
      out.color.set(0x00ff00)
      out.from.set(0, 0, -2)
    }
  })
  const { env } = await import('../src/view/shading.ts')
  // No light of its own: the count, and so every program, is as without it.
  assert.deepEqual(names(world), ['Sun', 'Rim'])
  const rim = world.scene.getObjectByName('Rim')
  const hemi = world.scene.getObjectByProperty('isHemisphereLight', true)
  const rest = () => [
    rim.intensity,
    rim.color.getHex(),
    ...rim.position.toArray(),
    hemi.intensity,
    world.scene.environmentIntensity,
    env.flash.value,
    env.strike.value,
  ]
  const opts = { ...freshProfile().options, quality: 'High' }
  const draw = (more = {}) => world.draw(counter(), 0.017, { ...opts, ...more }, true)
  draw()
  const before = rest()
  s = 1
  draw()
  assert.equal(rim.intensity, before[0] + 4)
  assert.equal(rim.color.getHex(), 0x00ff00)
  assert.deepEqual(rim.position.toArray(), [0, 0, -1])
  assert.equal(hemi.intensity, before[5] * 2)
  assert.equal(world.scene.environmentIntensity, before[6] * 2)
  assert.deepEqual([env.flash.value, env.strike.value], [1, 1])
  s = 0
  draw()
  assert.deepEqual(rest(), before)
  // Calmed: a quarter of it, and it fades instead of going out.
  s = 1
  draw({ reduceMotion: true })
  assert.equal(rim.intensity, before[0] + 1)
  s = 0
  draw({ reduceMotion: true })
  assert.ok(rim.intensity > before[0] && rim.intensity < before[0] + 1)
  world.dispose()
  assert.deepEqual([env.flash.value, env.strike.value], [0, 0])
})

test('every optional theme hook at once keeps the shape of a theme, and culling', async t => {
  const { world } = await altered(t, ({ theme }) => {
    theme.fog = { ...theme.fog, far: 3000 }
    theme.sky = { ...theme.sky, full: true, sun: { azimuth: 1, elevation: 0.5 } }
    theme.light = { ...theme.light, sky: 0x2040ff, rimDeck: 0, lowShadows: [0.2, 0.25, 0.4], lowLift: 0x0c0c12 }
    const streak = { dry: true, length: 1, width: 1, sharpness: 1, strength: 1 }
    theme.road = { ...theme.road, gutter: 0x204060, probeBlur: 0.5, streak }
    theme.farPlane = 5000
    theme.area = [-650, 1330, -1110, 1060]
    theme.mist = { density: 0.05, color: [0, 0, 0], lit: [0, 0, 0], toward: [0, 1, 0] }
    theme.hero = { key: [0xffffff, 1], keyAt: [-3.6, 4.4, -2.8] }
    theme.heroKey = { shipOnly: true, specular: 0.4 }
    theme.hull = { wet: 0, frost: 0.5, lens: true, key: 0.8, dust: { color: 0xaa8866, amount: 0.5 }, low: 0.5 }
    theme.chevrons = { every: [6, 2], lit: () => true, power: 7, reach: 9, edge: 0.3 }
    theme.fx = { ...theme.fx, rimSun: 1 }
    theme.post = { ...theme.post, shaftReach: 200, heat: { strength: 0.004, height: 6, speed: 1, floor: 0 } }
  })
  checkTheme(world.theme, 'lava')
  const renderer = counter()
  for (const quality of ['High', 'Low'])
    world.draw(renderer, 0.017, { ...freshProfile().options, quality }, quality === 'High')
  checkUnculled(world.scene, 'with every hook set')
  world.dispose()
})

test('the power badge takes its colour and size, and the ring keeps its own', async t => {
  const { Circuit, assets } = await headless(t)
  const module = WORLDS.lava
  const before = module.track
  t.after(() => (module.track = before))
  /** Build the circuit on a canvas that notes what is stroked, and draw the badges. */
  const badges = pickup => {
    module.track = { ...before, pads: { ...before?.pads, tint: { power: 0x0000ff }, pickup } }
    const strokes = []
    const spy = new Proxy(context, { set: (_, key, value) => (key === 'strokeStyle' && strokes.push(value), true) })
    globalThis.document = { createElement: () => ({ getContext: () => spy }) }
    const scene = new T.Scene()
    const circuit = new Circuit(scene, new Track(track), assets)
    circuit.animate(0)
    const sprites = []
    scene.traverse(o => o.isSprite && o.material.map?.isCanvasTexture && sprites.push(o))
    const shown = sprites.find(s => s.visible)
    return { strokes, size: shown.scale.x, height: shown.position.y }
  }
  const plain = badges()
  assert.ok(plain.strokes.includes('#2ff4ff') && plain.strokes.includes('#d66bff'))
  assert.equal(plain.size, 2.7)
  // It bobs; a larger badge rides higher by half of what it has grown.
  const own = badges({ color: 0x102030, scale: 2 })
  assert.ok(own.strokes.includes('#102030') && !own.strokes.includes('#2ff4ff'))
  assert.equal(own.size, 5.4)
  assert.ok(Math.abs(own.height - plain.height - 1.35) < 1e-9)
})

test('the bounce lamp stays off the road only where the theme says so', async t => {
  for (const bounceShipOnly of [undefined, true]) {
    const { world } = await altered(t, ({ theme }) => (theme.hero = { bounce: [0x00ff00, 15], bounceShipOnly }))
    const flashed = []
    const flash = world.lamps.flash.bind(world.lamps)
    world.lamps.flash = (...args) => (flashed.push({ color: args[1].getHex(), power: args[2], ship: args[6] }), flash(...args))
    world.draw(counter(), 0.017, { ...freshProfile().options, quality: 'High' }, true)
    // The lamps of a frame are gathered only for the post chain, which nothing here draws.
    flashed.length = 0
    world.flashes(world.race)
    const bounce = flashed.filter(f => f.color === 0x00ff00 && f.power === 15)
    assert.equal(bounce.length, 1)
    assert.equal(!!bounce[0].ship, !!bounceShipOnly)
    world.dispose()
  }
})

test('nearSun hands materials the live shadow map, and takes it back', async () => {
  const { nearShadow, returnShadow, shareShadow } = await import('../src/view/cascades.ts')
  // As three builds a material's uniforms before any cascade is drawn: a holder of its own.
  const uniforms = T.UniformsUtils.clone(T.ShaderLib.standard.uniforms)
  const own = uniforms.cascadeMap
  assert.notEqual(own, nearShadow.cascadeMap)
  const scene = new T.Scene().add(new T.Mesh(new T.BoxGeometry(), new T.MeshStandardMaterial()))
  const renderer = { properties: { get: () => ({ uniforms }) } }
  const lent = new Map()
  shareShadow(renderer, scene, lent)
  shareShadow(renderer, scene, lent)
  assert.equal(uniforms.cascadeMap, nearShadow.cascadeMap)
  returnShadow(lent)
  assert.equal(uniforms.cascadeMap, own)
})

test('a world sets how much air hangs where the eye is', async t => {
  const { world, race } = await buildWorld(t, track)
  const { air } = await import('../src/view/atmosphere.ts')
  const module = WORLDS.lava
  t.after(() => delete module.air)
  const opts = { ...freshProfile().options, quality: 'High' }
  const draw = () => (world.draw(counter(), 0.017, opts, true), [air[0], air[3], air[7]])
  race.player.distance = 900
  const full = draw()
  assert.ok(full.some(v => v > 0))
  let asked
  module.air = d => ((asked = d), 0.5)
  assert.deepEqual(draw(), full.map(v => v * 0.5))
  // The distance is that of the road beside the eye, which follows the ship.
  assert.ok(Math.abs(asked - 900) < 40, 'asked at ' + asked)
  const look = world.composition(0.017, opts, 0.5).look
  assert.deepEqual([look.haze, look.glow, look.shaft], ['haze', 'glow', 'shaft'].map(k => module.theme.post[k] * 0.5))
  module.air = () => 0
  assert.deepEqual(draw(), [0, 0, 0])
  delete module.air
  assert.deepEqual(draw(), full)
  world.dispose()
})

test('the lit jump bar joins a lip module of the world’s own only when asked', async t => {
  const { Circuit, assets } = await headless(t)
  const module = WORLDS.lava
  const before = module.track
  t.after(() => (module.track = before))
  /** Triangles of everything laid for one circuit with this lip setting. */
  const triangles = (lip, modules = { lip: 'MyLip' }) => {
    module.track = { markings: { modules, lip } }
    const scene = new T.Scene()
    new Circuit(scene, new Track(track), assets)
    let n = 0
    scene.traverse(o => o.geometry && (n += (o.geometry.index ?? o.geometry.getAttribute('position')).count / 3))
    return n
  }
  const jumps = new Track(track).gaps.length
  assert.ok(jumps > 0)
  const plain = triangles()
  assert.equal(triangles({ bar: 1.5, brightness: 2.4 }), plain)
  // Two bars, a box each, at both ends of every jump.
  assert.equal(triangles({ withModule: true }) - plain, jumps * 2 * 2 * 12)
  assert.equal(triangles({ withModule: true, bar: 0 }), plain)
})
