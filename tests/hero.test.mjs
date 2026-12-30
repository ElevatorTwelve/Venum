import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { falloff, HERO, heroLamps, heroLift, rivalShare } from '../src/view/hero.ts'
import { themeFor } from '../src/view/worlds/index.ts'
import { flash } from '../src/view/worlds/storm/director.ts'
import { SCRIPT } from '../src/view/worlds/storm/clock.ts'

const WORLDS = 'harbor rift polar lava ice storm crystal ocean toxic dust ring void'.split(' ')
const luminance = c => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b
const near = (a, b, what) => assert.ok(Math.abs(a - b) < 1e-6, `${what}: ${a} is not ${b}`)

test('with nothing set the lamps are the cold night’s, at full power', () => {
  const lamps = heroLamps({ light: { sun: 0xff0000 } })
  for (const [name, [color, power]] of Object.entries(HERO)) {
    assert.equal(lamps[name].color.getHex(), color, name)
    assert.equal(lamps[name].power, power, name)
  }
  assert.equal(heroLift(undefined), 1)
  assert.equal(rivalShare(undefined, 0, 0, true), 0)
})

test('a tint colours the key and the fill by the sun at the same brightness', () => {
  const light = { sun: 0xffa45c }
  const plain = heroLamps({ light }),
    tinted = heroLamps({ light, hero: { tint: 0.35 } })
  for (const name of ['key', 'fill']) {
    near(tinted[name].power * luminance(tinted[name].color), plain[name].power * luminance(plain[name].color), name)
    const { r, b } = tinted[name].color
    assert.ok(r > b, name + ' warm')
  }
  for (const name of ['bounce', 'head']) assert.equal(tinted[name].color.getHex(), plain[name].color.getHex(), name)
  // All the way from white would be the sun's own colour.
  const sun = new T.Color(light.sun)
  sun.multiplyScalar(1 / sun.r)
  near(heroLamps({ light, hero: { tint: 1 } }).key.color.b, sun.b, 'full tint')
})

test('the cinematic’s own lift hands over to the race’s as the camera arrives', () => {
  const hero = { lift: 0.4, cine: 0.8 }
  near(heroLift(hero), 0.4, 'racing')
  near(heroLift(hero, 8), 0.8, 'hero shot')
  near(heroLift(hero, 0.5), 0.4, 'arrived')
  const between = heroLift(hero, 1.55)
  assert.ok(between > 0.4 && between < 0.8)
  near(heroLift({ lift: 0.4 }, 8), 0.4, 'no lift of its own')
})

test('rivals are lent light only close by, on the grid and in the cinematic', () => {
  const hero = { rivals: 0.7 }
  near(rivalShare(hero, 8, -3, false), 0.7, 'grid')
  near(rivalShare(hero, 8, 0, true), 0.7, 'cinematic')
  assert.equal(rivalShare(hero, 8, 2, false), 0, 'racing')
  assert.equal(rivalShare(hero, 45, -3, false), 0, 'far')
  assert.ok(falloff(5, 10) > falloff(6, 10) && falloff(10, 10) === 0)
})

test('every world but Harbor keeps its lamps to its scene', () => {
  for (const world of WORLDS) {
    const { hero, hull } = themeFor(world)
    const within = (value, least, most, what) =>
      value === undefined || assert.ok(value >= least && value <= most, `${world} ${what} ${value}`)
    within(hero?.lift, 0.15, 1, 'hero.lift')
    within(hero?.cine, 0.35, 1, 'hero.cine')
    within(hero?.tint, 0, 0.5, 'hero.tint')
    within(hero?.rivals, 0, 1, 'hero.rivals')
    within(hull?.low, 0, 1, 'hull.low')
    within(hull?.sun, 0, 1, 'hull.sun')
    within(hull?.shoulder, 0.2, 1, 'hull.shoulder')
    // Polar is refitted once its new light is in.
    if (world === 'harbor' || world === 'polar') continue
    assert.ok(hero?.lift !== undefined && hero.tint !== undefined, world + ' sets no lift or tint')
    within(hull?.key, 0, 0.4, 'hull.key')
    within(hull?.low, 0, 0.3, 'hull.low')
  }
  // Harbor is the approved look: its lamps stay as they were.
  const { hero, hull } = themeFor('harbor')
  assert.deepEqual([hero?.lift, hero?.tint, hero?.rivals, hull?.low], [undefined, undefined, undefined, 0])
  assert.deepEqual([hull?.sun, hull?.shoulder], [undefined, undefined])
})

test('the storm’s burst on the grid strikes at half strength', () => {
  const at = time => {
    const out = { power: 0, ambient: 0, color: new T.Color(), from: new T.Vector3() }
    flash(time, new T.Vector3(), out)
    return out.power
  }
  near(at(SCRIPT[2]), 4, 'on the grid')
  near(at(SCRIPT[1]), 8, 'in the cinematic')
})
