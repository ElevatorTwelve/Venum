// The workstation in a real browser, against the built page, with real mouse, touch and keyboard
// input. No localStorage writes, clock jumps or test-mode flags.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { session } from './harness.mjs'
import { INSTRUMENTS } from '../src/music/drums.mjs'
import { VOICES } from '../src/ui/kent-view.ts'

const { browser, page, open, errors, sel, click, screen, snap, key } = await session(1280, 720, { hasTouch: true })
const kent = (act, more = '') => page.locator(`.kent [data-kent="${act}"]${more}`).first()
const press = (act, more) => kent(act, more).click()
const cell = (device, kind, row, step) =>
  page.locator(`.kent-grid[data-d="${device}"] [data-cell="${kind}"][data-r="${row}"][data-s="${step}"]`)
const on = async (device, kind, row, step) =>
  (await cell(device, kind, row, step).getAttribute('aria-pressed')) === 'true'
const knob = path => page.locator(`[data-knob="${path}"]`).first()
const value = async path => Number(await knob(path).getAttribute('aria-valuenow'))
const step = () => page.locator('.kent').getAttribute('data-step')
const level = async () => Number(await page.locator('.kent-spectrum').getAttribute('data-level'))
const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem('venum.music.1')))
const workstation = async () => {
  await click('music')
  await screen('music')
  await page.locator('.kent').waitFor()
}

// Nothing may stick out sideways, apart from the song chain, which scrolls.
async function layout(width, height) {
  await page.setViewportSize({ width, height })
  await page.evaluate(() => document.fonts.ready)
  const info = await page.evaluate(() => {
    const rack = document.querySelector('.kent-rack')
    const out = [...document.querySelectorAll('.kent button, .kent output')]
      .filter(el => !el.closest('.kent-chain') && el.getClientRects().length)
      .filter(el => {
        const r = el.getBoundingClientRect()
        return r.left < -1 || r.right > innerWidth + 1
      })
      .map(el => el.getAttribute('aria-label') || el.textContent)
    const ui = document.querySelector('#ui')
    return { out, page: ui.scrollWidth, rack: rack.scrollWidth - rack.clientWidth, room: rack.clientHeight }
  })
  assert.deepEqual(info.out, [], `controls outside ${width} x ${height}`)
  assert.ok(info.page <= width + 1 && info.rack <= 1, `sideways scroll at ${width}: ${JSON.stringify(info)}`)
  assert.ok(info.room > height * 0.45, `the rack keeps only ${info.room}px of ${height}`)
  for (const id of ['a', 'b', 'd8', 'd9', 'mixer', 'master', 'song']) {
    await press('jump', `[data-v="${id}"]`)
    await snap(`kent-${width}-${id}`)
  }
  await press('jump', '[data-v="a"]')
}

// Listens to everything the rack puts out, and notes what the page sends it.
await page.addInitScript(() => {
  const rack = (window.rack = { peak: 0, song: null, sounds: [] })
  const Node = window.AudioWorkletNode
  window.AudioWorkletNode = class extends Node {
    constructor(ctx, name, options) {
      super(ctx, name, options)
      if (name !== 'venum-rack') return
      const tap = ctx.createScriptProcessor(1024, 2, 1)
      tap.onaudioprocess = e => {
        for (const c of [0, 1]) for (const x of e.inputBuffer.getChannelData(c)) rack.peak = Math.max(rack.peak, Math.abs(x))
      }
      this.connect(tap)
      tap.connect(ctx.destination)
      const post = this.port.postMessage.bind(this.port)
      this.port.postMessage = message => {
        if (message.type === 'update') rack.song = message.song
        if (message.type === 'sound') rack.sounds.push(message.name)
        post(message)
      }
    }
  }
})

/** The loudest sample over a stretch. */
async function loudest(ms = 700) {
  await page.evaluate(() => (window.rack.peak = 0))
  await page.waitForTimeout(ms)
  return page.evaluate(() => window.rack.peak)
}
/** Wait for tails to die, then report what is left. */
async function hush() {
  let left
  for (let i = 0; i < 8; i++) if ((left = await loudest(600)) < 0.001) break
  return left
}
const audible = async (what, least = 0.005) => {
  const got = await loudest()
  assert.ok(got > least, `${what} should be heard: ${got}`)
  return got
}
const silent = async what => {
  const got = await hush()
  assert.ok(got < 0.001, `${what} should be silent: ${got}`)
  return got
}
const isPressed = async (act, more) => (await kent(act, more).getAttribute('aria-pressed')) === 'true'
const toggle = async (act, more, to) => {
  await press(act, more)
  assert.equal(await isPressed(act, more), to, `${act}${more} pressed`)
}
const restart = async () => {
  await press('play')
  await press('play')
}

// Every control of the voice strip, for all twelve voices of both machines, by ear.
async function voices() {
  await press('new')
  const beats = async (d, name) => {
    for (const s of [0, 4, 8, 12]) await cell(d, 'drum', name, s).click()
  }
  for (const [d, machine] of [['d8', '808'], ['d9', '909']]) {
    for (const each of ['d8', 'd9']) await press('clear', `[data-d="${each}"]`)
    for (const voice of INSTRUMENTS) {
      const name = machine + '.' + voice
      const at = `[data-d="${d}"]`
      const what = `${d} ${voice}`
      await press('clear', at)
      await beats(d, name)
      await press('voice', `${at}[data-v="${voice}"]`)
      assert.match(await kent('voice-mute', at).innerText(), new RegExp('mute ' + VOICES[voice], 'i'))
      await press('play')
      const heard = await audible(what)
      await toggle('voice-mute', at, true)
      const muted = await silent(what + ' muted')
      // Mute holds in song mode, and through a stop and start in both.
      await press('mode', '[data-v="song"]')
      await restart()
      await silent(what + ' muted, song mode')
      await toggle('voice-mute', at, false)
      await audible(what + ' unmuted, song mode')
      await toggle('voice-mute', at, true)
      await silent(what + ' muted again, song mode')
      await press('mode', '[data-v="pattern"]')
      await restart()
      await silent(what + ' muted, after stop and start')
      // Hear is heard through the mute, stopped or playing.
      await press('voice-hear', at)
      await audible(what + ' Hear while muted and playing')
      await press('play')
      await hush()
      await press('voice-hear', at)
      await audible(what + ' Hear while muted and stopped')
      await toggle('voice-mute', at, false)
      // Solo: with only a voice that has no steps soloed, the rest falls silent.
      const other = voice === 'cowbell' ? 'kick' : 'cowbell'
      await press('voice', `${at}[data-v="${other}"]`)
      await press('play')
      await audible(what + ' before solo')
      await toggle('voice-solo', at, true)
      await silent(what + ' while another voice is soloed')
      await toggle('voice-solo', at, false)
      await press('voice', `${at}[data-v="${voice}"]`)
      await toggle('voice-solo', at, true)
      await audible(what + ' soloed')
      await toggle('voice-solo', at, false)
      await press('play')
      console.log(`Kent-338: ${d} ${voice.padEnd(8)} level ${heard.toFixed(4)}, muted ${muted.toFixed(4)}`)

      // Each knob reaches the rack, and those that shape the sound have it built again.
      for (const field of ['level', 'pan', 'tune', 'decay', 'send', ...(voice === 'kick' ? ['drive'] : [])]) {
        const path = `kit.${name}.${field}`
        const start = await value(path)
        await page.evaluate(() => (window.rack.sounds = []))
        await knob(path).focus()
        await key('Home')
        if ((await value(path)) === start) await key('End')
        const now = await value(path)
        assert.notEqual(now, start, path)
        await page.waitForFunction(
          ([name, field, now]) => Math.abs((window.rack.song?.drums.kit[name]?.[field] ?? NaN) - now) < 0.002,
          [name, field, now],
        )
        if (['tune', 'decay', 'drive'].includes(field))
          assert.ok((await page.evaluate(() => window.rack.sounds)).includes(name), path + ' rebuilt')
        await key('Delete')
      }
    }
  }
}

// Mute and solo of the four mixer channels.
async function channels() {
  for (const d of ['d8', 'd9']) {
    await press('clear', `[data-d="${d}"]`)
    for (const s of [0, 4, 8, 12]) await cell(d, 'drum', (d === 'd8' ? '808' : '909') + '.snare', s).click()
  }
  for (const d of ['a', 'b']) for (const s of [0, 4, 8, 12]) await cell(d, 'note', 0, s).click()
  for (const mode of ['pattern', 'song']) {
    await press('mode', `[data-v="${mode}"]`)
    await press('play')
    for (const d of ['a', 'b', 'd8', 'd9']) {
      const at = `[data-d="${d}"]`
      await toggle('solo', at, true)
      await audible(`${d} soloed, ${mode} mode`)
      await toggle('mute-channel', at, true)
      await silent(`${d} muted, ${mode} mode`)
      await restart()
      await silent(`${d} muted after stop and start, ${mode} mode`)
      await toggle('mute-channel', at, false)
      await audible(`${d} unmuted, ${mode} mode`)
      await toggle('solo', at, false)
    }
    await press('play')
  }
  // The mute and solo in each panel's header are the mixer's own switches.
  await press('mode', '[data-v="pattern"]')
  await press('play')
  for (const d of ['a', 'b', 'd8', 'd9']) {
    const header = page.locator(`#kent-${d} .kent-head`)
    const mixer = page.locator(`#kent-mixer [data-channel="${d}"]`)
    const lit = async (where, act) =>
      (await where.locator(`[data-kent="${act}"]`).getAttribute('aria-pressed')) === 'true'
    const push = (where, act) => where.locator(`[data-kent="${act}"]`).click()
    const both = async (act, to, what) => {
      assert.equal(await lit(header, act), to, `${d} header ${what}`)
      assert.equal(await lit(mixer, act), to, `${d} mixer ${what}`)
    }
    // Everything else is silenced by this machine's solo, so what is heard is the machine.
    await push(header, 'solo')
    await both('solo', true, 'solo from the header')
    await audible(`${d} soloed from its header`)
    await push(header, 'mute-channel')
    await both('mute-channel', true, 'mute from the header')
    await silent(`${d} muted from its header`)
    if (d === 'd8' || d === 'd9') assert.ok(await page.locator(`#kent-${d} .kent-silenced`).isVisible())
    await push(mixer, 'mute-channel')
    await both('mute-channel', false, 'unmute from the mixer')
    await audible(`${d} unmuted from the mixer`)
    if (d === 'd8' || d === 'd9') assert.ok(!(await page.locator(`#kent-${d} .kent-silenced`).isVisible()))
    await push(mixer, 'mute-channel')
    await both('mute-channel', true, 'mute from the mixer')
    await silent(`${d} muted from the mixer`)
    // One press, one step of undo.
    await press('undo')
    await both('mute-channel', false, 'after undo')
    await both('solo', true, 'solo after undo')
    await press('redo')
    await both('mute-channel', true, 'after redo')
    await push(header, 'mute-channel')
    await push(mixer, 'solo')
    await both('solo', false, 'solo off from the mixer')
    // Shift with M and O, from inside the machine's own grid.
    await page.locator(`.kent-grid[data-d="${d}"] .kent-cell[tabindex="0"]`).focus()
    await key('Shift+O')
    await both('solo', true, 'Shift+O')
    await key('Shift+M')
    await both('mute-channel', true, 'Shift+M')
    await silent(`${d} muted by Shift+M`)
    await key('Shift+M')
    await key('Shift+O')
    await both('mute-channel', false, 'Shift+M again')
  }
  await press('play')
  console.log('Kent-338: header mute and solo on all four machines, one with the mixer')

  // Dist is lit exactly when the channel is being driven.
  for (const d of ['a', 'b', 'd8', 'd9']) {
    const at = `[data-d="${d}"]`
    const path = d === 'a' || d === 'b' ? d + '.dist' : `mix.${d}.dist`
    assert.equal(await value(path), 0)
    assert.ok(!(await isPressed('dist', at)), d + ' unlit with no drive')
    await toggle('dist', at, true)
    assert.equal(await value(path), 0.3)
    await toggle('dist', at, false)
    await toggle('dist', at, true)
    await knob(path).focus()
    await key('Home')
    assert.ok(!(await isPressed('dist', at)), d + ' unlit at zero drive')
    await key('End')
    assert.ok(await isPressed('dist', at), d + ' lit when the knob drives it')
    await key('Home')
  }
  console.log('Kent-338: mixer mute and solo on all four channels, both modes')
}

try {
  await open()
  await screen('home')
  await workstation()
  assert.equal(await page.locator('.kent-song strong').innerText(), 'Pit Lane Acid')
  for (const size of [[1920, 1080], [768, 1024], [1280, 720]]) await layout(...size)

  // A blank song, edited on all four devices with the mouse.
  await press('new')
  await cell('a', 'note', 3, 2).click()
  await cell('b', 'note', 7, 4).click()
  await cell('d8', 'drum', '808.snare', 4).click()
  await cell('d9', 'drum', '909.clap', 12).click()
  assert.ok(await on('a', 'note', 3, 2))
  assert.ok(await on('b', 'note', 7, 4))
  assert.ok(await on('d8', 'drum', '808.snare', 4))
  assert.ok(await on('d9', 'drum', '909.clap', 12))
  // Drag to paint.
  const from = await cell('d9', 'drum', '909.closed', 0).boundingBox()
  const to = await cell('d9', 'drum', '909.closed', 5).boundingBox()
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 24 })
  await page.mouse.up()
  for (let s = 0; s <= 5; s++) assert.ok(await on('d9', 'drum', '909.closed', s), 'painted ' + s)
  // Touch.
  await cell('d9', 'drum', '909.open', 2).tap()
  assert.ok(await on('d9', 'drum', '909.open', 2))

  // The keyboard: notes on the piano row, flags, arrows, the drum grid.
  await cell('a', 'note', 3, 2).focus()
  await key('ArrowRight')
  await key('g')
  assert.ok(await on('a', 'note', 7, 3), 'G enters the fifth')
  await key('j')
  assert.ok(await on('a', 'note', 11, 4), 'and moves on')
  await key('ArrowLeft')
  await key('c')
  await key('v')
  await key('x')
  assert.ok(await on('a', 'accent', 'accent', 4))
  assert.ok(await on('a', 'slide', 'slide', 4))
  assert.ok(await on('a', 'octup', 'octup', 4))
  await cell('b', 'note', 7, 4).focus()
  await key('Delete')
  assert.ok(!(await on('b', 'note', 7, 4)))
  await key('s')
  assert.ok(await on('b', 'note', 2, 4))
  for (const device of ['d8', 'd9']) {
    await cell(device, 'drum', device === 'd8' ? '808.snare' : '909.clap', 4).focus()
    await key('ArrowRight')
    await key('ArrowRight')
    await key('Enter')
    const lane = device === 'd8' ? '808.snare' : '909.clap'
    assert.ok(await on(device, 'drum', lane, 6), device + ' keyboard step')
    await key('c')
    assert.match((await cell(device, 'drum', lane, 6).getAttribute('class')) ?? '', /accent/)
  }
  await key('Control+z')
  await key('Control+z')
  assert.ok(!(await on('d9', 'drum', '909.clap', 6)), 'undo')
  await key('Control+y')
  assert.ok(await on('d9', 'drum', '909.clap', 6), 'redo')
  // Patterns: copy, pick another, paste; length.
  await cell('a', 'note', 3, 2).focus()
  await key('Control+c')
  await key('2')
  assert.ok(!(await on('a', 'note', 3, 2)))
  await key('Control+v')
  assert.ok(await on('a', 'note', 3, 2))
  await key('1')
  await press('shorter', '[data-d="a"]')
  assert.equal(await page.locator('[data-length="a"]').innerText(), '15')
  await press('longer', '[data-d="a"]')

  // Knobs: drag, keys, double-click to the default.
  const before = await value('a.cutoff')
  const box = await knob('a.cutoff').boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2, box.y - 60, { steps: 8 })
  await page.mouse.up()
  const dragged = await value('a.cutoff')
  assert.ok(dragged > before * 1.5, `drag: ${before} to ${dragged}`)
  await key('ArrowDown')
  assert.ok((await value('a.cutoff')) < dragged)
  await knob('a.cutoff').dblclick()
  assert.equal(await value('a.cutoff'), 500)

  // Play: the playhead runs, sound comes out, and nothing on the page moves.
  const places = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('.kent-transport button, .kent-jump button, .kent-unit')].map(el => {
        const r = el.getBoundingClientRect()
        return [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)]
      }),
    )
  const still = await places()
  await cell('a', 'note', 3, 2).focus()
  await key('Space')
  await page.waitForFunction(() => Number(document.querySelector('.kent-spectrum').dataset.level) > 0.02)
  const seen = new Set()
  for (let i = 0; i < 12; i++) {
    seen.add(await step())
    await page.waitForTimeout(90)
  }
  assert.ok(seen.size > 4, 'the playhead moves: ' + [...seen])
  await page.waitForFunction(() => /\d/.test(document.querySelector('[data-lufs="short"]').textContent))
  await snap('kent-playing')
  assert.deepEqual(await places(), still, 'layout shifted while playing')
  // Mute everything: silence; unmute.
  for (const d of ['a', 'b', 'd8', 'd9']) await press('mute-channel', `[data-d="${d}"]`)
  await page.waitForTimeout(1500)
  assert.ok((await level()) < 0.01, 'muted: ' + (await level()))
  for (const d of ['a', 'b', 'd8', 'd9']) await press('mute-channel', `[data-d="${d}"]`)
  await page.waitForFunction(() => Number(document.querySelector('.kent-spectrum').dataset.level) > 0.02)
  await press('play')
  await page.waitForFunction(() => document.querySelector('.kent').dataset.step === '')

  // Song mode: a second bar, and the chain's playhead.
  await press('mode', '[data-v="song"]')
  await press('bar-add')
  assert.equal(await page.locator('.kent-bar').count(), 2)
  await press('bar', '[data-v="0"]')
  await press('play')
  await page.waitForFunction(() => document.querySelector('.kent-bar:nth-child(2)').classList.contains('playing'))
  await press('play')

  // Save under a name, reload, find it, and give it Neon Harbor.
  await press('save-as')
  await page.locator('.kent-dialog input').fill('Test Loop')
  await key('Enter')
  assert.equal(await page.locator('.kent-song span').innerText(), 'Saved')
  const id = (await stored()).songs[0].id
  await open()
  await screen('home')
  await workstation()
  assert.equal(await page.locator('.kent-song strong').innerText(), 'Test Loop')
  await press('open')
  await press('load-mine', `[data-v="${id}"]`)
  assert.ok(await on('d9', 'drum', '909.clap', 12), 'the saved steps came back')
  await press('race')
  await press('use', '[data-v="harbor"]')
  assert.match(await kent('place', '[data-v="harbor"]').innerText(), /test loop/i)
  await snap('kent-race-dialog')
  await key('Escape')
  await press('help')
  await snap('kent-help')
  await key('Escape')
  await press('open')
  await snap('kent-open-dialog')
  await key('Escape')

  // Export, then import the file again.
  const download = page.waitForEvent('download')
  await press('export')
  const file = await readFile(await (await download).path())
  assert.equal(JSON.parse(file.toString()).name, 'Test Loop')
  const chooser = page.waitForEvent('filechooser')
  await press('import')
  await (await chooser).setFiles({ name: 'loop.json', mimeType: 'application/json', buffer: file })
  await page.waitForFunction(() => document.querySelector('.kent-song span').textContent !== 'Saved')
  assert.ok(await on('d9', 'drum', '909.clap', 12))
  const bad = page.waitForEvent('filechooser')
  await press('import')
  await (await bad).setFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{"format":1}') })
  await page.getByText('That file is not a Kent-338 song.').first().waitFor()

  // A built-in track saved as a version of one's own takes its circuit.
  await press('open')
  await press('load-built', '[data-v="02-redline"]')
  if (await page.locator('.kent-dialog [data-kent="yes"]').count()) await press('yes')
  await press('save')
  assert.equal((await stored()).race.assign.lava, 'mine')

  await voices()
  await channels()

  // A real song exported under the earlier name, picked as the file it came in.
  const real = page.waitForEvent('filechooser')
  await press('import')
  await (await real).setFiles('tests/fixtures/race-tron.vebirth.json')
  // The edits above are unsaved, so it asks first.
  await press('yes')
  await page.waitForFunction(() => document.querySelector('.kent-song strong').textContent === 'Race-Tron')
  assert.equal(await knob('shuffle').getAttribute('aria-valuetext'), '0%')
  assert.ok(!(await isPressed('dist', '[data-d="d9"]')), 'Drive is kept but switched off')
  const again = page.waitForEvent('download')
  await press('export')
  assert.equal((await again).suggestedFilename(), 'Race-Tron.kent-338.json')

  // Back to the menu: the game has its own song again. Then race, and hear ours.
  await key('Escape')
  await screen('home')
  await page.waitForFunction(() => document.body.dataset.track === '15-race-tron', null, { timeout: 15000 })
  await click('options')
  await click('cinematics', 0)
  await key('Escape')
  await click('quick')
  await click('route', 0)
  await click('start')
  await screen('racing')
  await page.waitForFunction(id => document.body.dataset.track === id, id, { timeout: 30000 })
  await snap('kent-racing')
  console.log('Kent-338: the race plays the saved song', id)
  assert.deepEqual(errors, [])
  console.log('Kent-338 workstation: passed')
} finally {
  await browser.close()
}
