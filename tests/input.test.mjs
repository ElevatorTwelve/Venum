import test from 'node:test'
import assert from 'node:assert/strict'
import { Controls } from '../src/input.ts'
import { CODE, CheatCode } from '../src/ui/cheats.ts'
import { freshProfile } from '../src/race/progress.ts'
import { idle } from '../src/race/pilot.ts'

function setup(t) {
  const commands = []
  let racing = true,
    restricted = false,
    connected = true
  const pad = {
    mapping: 'standard',
    connected: true,
    axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
  }
  const window = new EventTarget()
  const document = new EventTarget()
  const nav = {
    getGamepads() {
      if (restricted) throw Error('Gamepad access disabled')
      return [null, connected ? pad : null]
    },
  }
  for (const [k, v] of Object.entries({ window, document, navigator: nav })) {
    const old = Object.getOwnPropertyDescriptor(globalThis, k)
    Object.defineProperty(globalThis, k, { configurable: true, value: v })
    t.after(() => {
      if (old) Object.defineProperty(globalThis, k, old)
      else delete globalThis[k]
    })
  }
  const controls = new Controls(
    cmd => commands.push(cmd),
    () => racing,
  )
  const opts = { ...freshProfile().options, touch: 'Off' }
  function press(...indices) {
    pad.buttons.forEach((b, i) => {
      b.pressed = indices.includes(i)
    })
    controls.poll()
  }
  function key(code, kind, repeat = false) {
    window.dispatchEvent(Object.assign(new Event(kind, { cancelable: true }), { code, repeat }))
  }
  return {
    commands,
    pad,
    press,
    opts,
    key,
    window,
    controls,
    read: () => controls.sample(opts),
    menu: () => (racing = false),
    disconnect: () => (connected = false),
    restrict: () => (restricted = true),
  }
}

test('standard gamepad triggers, stick, D-pad and action edges', t => {
  const { pad, press, commands, opts, read, controls, disconnect } = setup(t)
  pad.axes[0] = -0.087
  pad.buttons[6].value = 0.023
  press()
  assert.equal(controls.gamepad, true)
  assert.deepEqual(read(), idle())
  pad.axes[0] = 0.56
  pad.buttons[7].value = 1
  pad.buttons[6].value = 0.52
  press(0, 1, 2, 3, 4, 9)
  const first = read()
  assert.ok(Math.abs(first.steer - 0.5) < 1e-8)
  assert.ok(Math.abs(first.throttle - 0.5) < 1e-8)
  assert.ok(Math.abs(first.brake - 0.5) < 1e-8)
  assert.deepEqual(commands, ['camera', 'pause'])
  for (const k of ['boost', 'fire', 'guard', 'recover']) assert.equal(first[k], true)
  press(0, 1, 2, 3, 4, 9)
  const second = read()
  assert.equal(second.boost, true)
  for (const k of ['fire', 'guard', 'recover']) assert.equal(second[k], false)
  assert.deepEqual(commands, ['camera', 'pause'])
  press(14)
  assert.equal(read().steer, -1)
  opts.sensitivity = 80
  press(15)
  const digital = read()
  assert.equal(digital.steer, 1)
  assert.equal(digital.response, 0.8)
  press()
  assert.ok(read().steer < 0.5)
  opts.sensitivity = 140
  assert.ok(read().steer > 0.5)
  opts.sensitivity = 100
  disconnect()
  press()
  assert.equal(controls.gamepad, false)
  assert.deepEqual(read(), idle())
  assert.deepEqual(commands, ['camera', 'pause', 'pause'])
})

test('menus respond once to stick or button input until release', t => {
  const { menu, pad, press, commands } = setup(t)
  menu()
  pad.axes[1] = 0.73
  press()
  press()
  pad.axes[1] = 0
  press()
  for (const button of [12, 13, 14, 15, 0, 1, 9]) {
    press(button)
    press(button)
    press()
  }
  assert.deepEqual(commands, ['down', 'up', 'down', 'left', 'right', 'select', 'back', 'resume'])
})

test('a disabled controller API leaves keyboard taps, holds and blur intact', t => {
  const { window, key, read, press, restrict, commands, opts } = setup(t)
  restrict()
  press()
  key('KeyW', 'keydown')
  key('ArrowLeft', 'keydown')
  key('ArrowLeft', 'keyup')
  key('Space', 'keydown')
  key('Space', 'keyup')
  assert.deepEqual(read(), { ...idle(), throttle: 1, steer: -1, fire: true })
  assert.deepEqual(read(), { ...idle(), throttle: 1 })
  key('KeyC', 'keydown')
  key('KeyC', 'keydown', true)
  window.dispatchEvent(new Event('blur'))
  assert.deepEqual(commands, ['camera', 'pause'])
  assert.deepEqual(read(), idle())
  opts.auto = true
  key('KeyS', 'keydown')
  assert.deepEqual(read(), { ...idle(), brake: 1 })
})

test('V and C both switch the view', t => {
  const { key, commands } = setup(t)
  key('KeyV', 'keydown')
  key('KeyV', 'keydown', true)
  key('KeyC', 'keydown')
  assert.deepEqual(commands, ['camera', 'camera'])
})

test('held fire stays on for the machine gun while the tap fires once', t => {
  const { key, read, press, controls } = setup(t)
  key('Space', 'keydown')
  assert.deepEqual(read(), { ...idle(), fire: true, firing: true })
  assert.deepEqual(read(), { ...idle(), firing: true })
  key('Space', 'keyup')
  assert.deepEqual(read(), idle())
  press(2)
  assert.equal(read().firing, true)
  assert.equal(read().firing, true)
  press()
  assert.equal(read().firing, false)
  controls.reset()
  assert.deepEqual(read(), idle())
})

test('the cheat code matches only the exact sequence and consumes its action presses', () => {
  const code = new CheatCode()
  const run = tokens => tokens.map(token => code.push(token))
  const full = run([...CODE])
  assert.deepEqual(
    full.map(r => r.consumed),
    [false, false, false, false, false, false, false, false, true, true, true],
  )
  assert.deepEqual(
    full.map(r => r.done),
    [...Array(10).fill(false), true],
  )
  // A wrong key starts over, including the final press.
  run(CODE.slice(0, 10))
  assert.deepEqual(code.push('Enter'), { consumed: false, done: false })
  assert.deepEqual(code.push('go'), { consumed: false, done: false })
  // Extra leading directions don't spoil a code entered after them.
  assert.equal(run(['up', ...CODE]).at(-1).done, true)
  run(CODE.slice(0, 8))
  code.reset()
  assert.deepEqual(code.push('b'), { consumed: false, done: false })
})

test('menu input reaches the code listener, which can swallow a press', t => {
  const { key, press, commands, menu, controls } = setup(t)
  menu()
  const seen = []
  controls.code = token => (seen.push(token), token === 'go' || token === 'b')
  for (const k of ['KeyB', 'KeyA', 'Space']) key(k, 'keydown')
  for (const button of [12, 1, 0, 2, 9]) {
    press(button)
    press()
  }
  assert.deepEqual(seen, ['b', 'a', 'go', 'up', 'b', 'a', 'go', 'go'])
  assert.deepEqual(commands, ['up', 'select'])
})

test('a press that skips the cinematic does nothing else, and a key held from before does not skip', t => {
  const { commands, key, press, read, controls, menu } = setup(t)
  let skippable = true
  controls.skippable = () => skippable
  menu()
  // A held key repeating must not skip.
  key('KeyW', 'keydown', true)
  assert.deepEqual(commands, [])
  for (const code of ['Space', 'Escape', 'KeyP', 'Enter', 'ShiftLeft']) {
    commands.length = 0
    key(code, 'keydown')
    assert.deepEqual(commands, ['skip'], code)
    key(code, 'keydown', true)
    key(code, 'keyup')
    assert.deepEqual(commands, ['skip'], code)
  }
  assert.deepEqual(read(), idle())
  commands.length = 0
  press(0, 2, 9)
  assert.deepEqual(commands, ['skip'])
  skippable = false
  // Still held: neither boost nor fire, until pressed again.
  press(0, 2, 9)
  assert.deepEqual(read(), idle())
  press()
  press(0)
  assert.equal(read().boost, true)
})
