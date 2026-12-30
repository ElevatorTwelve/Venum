// What every theme owes the engine in shape, whatever optional hooks it sets. Shared by the
// view tests, the per-world suite and the hooks test.
import assert from 'node:assert/strict'
import { PLAIN } from '../src/view/worlds/base.ts'

const GROUPS = {
  fill: ['color', 'strength'],
  road: ['grain', 'grime', 'wear'],
  air: ['ground', 'fall', 'banks', 'scatter', 'sun', 'focus', 'glow'],
  caustic: ['color', 'strength', 'reach', 'edge'],
  liquid: ['color', 'glow', 'amount', 'under'],
  sss: ['color', 'glow', 'strength'],
  streak: ['color', 'strength'],
}
/** Keys a theme may leave out. Every other key of `fx` and `post` is required, and no more. */
const OPTIONAL = { fx: ['rimSun'], post: ['heat', 'shaftReach'] }
const needed = (part, values) => Object.keys(values).filter(k => !OPTIONAL[part].includes(k)).sort()

export function checkEffects({ fx }, world) {
  assert.deepEqual(needed('fx', fx), [...Object.keys(GROUPS), 'rim', 'wet'].sort(), world)
  for (const [group, keys] of Object.entries(GROUPS)) {
    assert.deepEqual(Object.keys(fx[group]).sort(), [...keys].sort(), world + ' ' + group)
    assert.ok(Object.values(fx[group]).every(Number.isFinite), world + ' ' + group)
  }
  assert.ok(fx.air.fall > 0 && fx.air.focus >= 1 && Number.isFinite(fx.rim + fx.wet), world)
  if (fx.rimSun !== undefined) assert.ok(fx.rimSun >= 0 && fx.rimSun <= 1, world + ' rimSun')
}

export function checkPost({ post }, world) {
  assert.deepEqual(needed('post', post), needed('post', PLAIN), world)
  if (post.shaftReach !== undefined) assert.ok(post.shaftReach > 0, world + ' shaftReach')
  if (post.heat) assert.ok(['strength', 'height', 'speed'].every(k => post.heat[k] >= 0), world + ' heat')
  for (const key of needed('post', post)) {
    const list = Array.isArray(post[key]) ? post[key] : [post[key]]
    assert.equal(list.length, ['lift', 'gamma', 'gain', 'shade'].includes(key) ? 3 : 1, world + ' ' + key)
    assert.ok(list.every(Number.isFinite), world + ' ' + key)
  }
  assert.ok(post.gamma.every(v => v > 0) && post.exposure > 0 && post.key > 0, world)
}

export function checkTheme(theme, world) {
  for (const field of ['fog', 'sky', 'light', 'road', 'accent', 'weather', 'ground', 'rock', 'fx', 'post'])
    assert.ok(theme[field], world + ' theme.' + field)
  assert.ok(Number.isInteger(theme.gates) && Array.isArray(theme.galleries), world)
  assert.ok(typeof theme.sky.body === 'string' && theme.sky.body.includes('sky'), world)
  checkEffects(theme, world)
  checkPost(theme, world)
}

/** Whatever opts out of frustum culling says why. */
export function checkUnculled(scene, where) {
  scene.traverse(o => {
    if (o.frustumCulled === false) assert.ok(o.userData.unculled, `no reason given ${where} for ${o.name || o.type}`)
  })
}
