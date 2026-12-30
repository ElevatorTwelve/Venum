// Use real keyboard, pointer, file chooser, download and touch events against
// the installed game. No localStorage writes, clock jumps or test-mode flags.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { session } from './harness.mjs'
import { restore } from '../src/race/progress.ts'

const { browser, page, open, errors, sel, click, screen, snap, key, read } = await session(1280, 720, {
  hasTouch: true,
})
const chosen = async (name, v) => assert.equal(await sel(name, v).getAttribute('aria-pressed'), 'true')
const focused = async name => assert.equal(await page.locator(':focus').getAttribute('data-action'), name)
const upload = async data => {
  const chooser = page.waitForEvent('filechooser')
  await click('import')
  await (await chooser).setFiles({ name: 'venum-save.json', mimeType: 'application/json', buffer: data })
}
const limit = async id => {
  await page.evaluate(() => document.fonts.ready)
  const info = await page.evaluate(() => {
    const ui = document.querySelector('#ui')
    const offscreen = Array.from(ui.querySelectorAll('button,input'))
      .filter(el => {
        const rect = el.getBoundingClientRect()
        return rect.left < -2 || rect.right > innerWidth + 2
      })
      .map(el => el.getAttribute('data-action') || el.getAttribute('data-setting'))
    return { width: ui.scrollWidth, height: ui.scrollHeight, offscreen }
  })
  const { width, height } = page.viewportSize()
  assert.ok(
    info.width <= width + 1,
    id + ' horizontal overflow at ' + width + ' x ' + height + ' ' + JSON.stringify(info),
  )
  assert.deepEqual(info.offscreen, [], id + ' controls outside the viewport at ' + width + ' x ' + height)
  if (height >= 416 && width >= 670 && width > height && id !== 'controls') {
    assert.ok(info.height <= height + 2, id + ' menu height ' + info.height + ' at ' + width + ' x ' + height)
  }
}
try {
  await open()
  await screen('home')
  await focused('quick')
  await sel('cup').hover()
  await focused('cup')
  await key('ArrowDown')
  await focused('hangar')
  await key('ArrowDown')
  await key('Enter')
  await screen('options')
  await click('view', 1)
  await click('quality', 1)
  // The cinematic is covered by test:browser. Off here, so that races start at the countdown.
  await click('cinematics', 0)
  const music = page.locator('[data-setting="music"]')
  await music.focus()
  await key('ArrowLeft')
  const oldVolume = await music.inputValue()
  await click('profile')
  await screen('profile')
  const downloaded = page.waitForEvent('download')
  await click('export')
  const download = await downloaded
  assert.equal(download.suggestedFilename(), 'venum-save.json')
  const raw = await readFile(await download.path())
  const saved = restore(raw.toString())
  assert.equal(saved.options.camera, 'Pod')
  assert.equal(saved.options.music, Number(oldVolume))
  await key('Escape')
  await click('view', 0)
  await click('profile')
  await upload(Buffer.from('{"version":"corrupted"}'))
  await page.locator('#notice').filter({ hasText: 'Unable to read' }).waitFor()
  await screen('profile')
  await upload(raw)
  await screen('importing')
  await key('Escape')
  await key('Escape')
  await chosen('view', 0)
  await click('profile')
  await upload(raw)
  await screen('importing')
  await click('restore')
  await screen('profile')
  await page.reload()
  await click('options')
  await chosen('view', 1)
  assert.equal(await music.inputValue(), oldVolume)
  await key('Escape')
  console.log(
    'Mouse and keyboard selection, downloaded backup, invalid import, cancelled restore and confirmed restore passed',
  )

  for (const [width, height] of [
    [320, 568],
    [390, 844],
    [680, 420],
    [768, 1024],
    [800, 500],
    [1280, 720],
    [1600, 900],
  ]) {
    await page.setViewportSize({ width, height })
    await limit('home')
    for (const id of ['quick', 'cup', 'options', 'controls']) {
      await click(id)
      await screen(id)
      await limit(id)
      if (id === 'options') {
        await click('profile')
        await limit('profile')
        await key('Escape')
      }
      await key('Escape')
    }
    console.log('Layout passed', width, height)
  }

  await page.setViewportSize({ width: 844, height: 390 })
  await click('quick')
  await click('route', 1)
  await click('reverse', 1)
  await click('difficulty', 2)
  await click('start')
  await screen('racing')
  await page.locator('.hud.pod.mobile').waitFor()
  await limit('race')
  await sel('camera').tap()
  await page.locator('.hud.mobile:not(.pod)').waitFor()
  await page.locator('#launch[hidden]').waitFor({ state: 'attached' })
  const touch = await page.context().newCDPSession(page)
  const multi = async names => {
    const points = await Promise.all(
      names.map(async (name, id) => {
        const rect = await page.locator('[data-hold="' + name + '"]').boundingBox()
        return { id, x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }
      }),
    )
    await touch.send('Input.dispatchTouchEvent', {
      type: names.length ? 'touchStart' : 'touchEnd',
      touchPoints: points,
    })
  }
  await multi(['left', 'boost'])
  await page.waitForFunction(() => document.querySelector('#power')?.textContent < 94)
  assert.equal(await page.locator('.holding').count(), 2)
  await snap('landscape-touch')
  await multi([])
  await page.locator('[data-hold=fire]').tap()
  await page.locator('[data-hold=guard]').tap()
  await page.locator('#shield').filter({ hasText: 'Active' }).waitFor()
  assert.ok(Number(await read('#speed')) > 0)
  await page.setViewportSize({ width: 390, height: 844 })
  await limit('race')
  await snap('portrait-touch')
  await sel('pause').tap()
  await screen('pause')
  await click('options')
  assert.equal(await sel('profile').count(), 0)
  await click('quality', 2)
  await click('touch', 1)
  await key('Escape')
  await click('resume')
  await page.locator('.hud:not(.mobile)').waitFor()
  await page.waitForTimeout(800)
  await snap('high-reverse')
  await key('p')
  await screen('pause')
  await click('options')
  await click('quality', 1)
  await key('Escape')
  await key('p')
  await screen('racing')
  await key('Escape')
  await click('retire')
  await click('quit')
  await screen('home')
  console.log('Multi-touch, rotation, combat, pause and mid-race renderer switch passed')
  await page.setViewportSize({ width: 1000, height: 580 })
  await click('quick')
  await click('route', 0)
  await click('reverse', 0)
  await click('start')
  await page.keyboard.down('w')
  await screen('racing')
  await page.locator('#launch.ready #count').waitFor({ timeout: 10000 })
  await key('Shift')
  await page.locator('#callout').filter({ hasText: 'Launch boost' }).waitFor({ timeout: 5000 })
  await page.waitForFunction(() => Number(document.querySelector('#speed')?.textContent) > 210)
  await page.keyboard.up('w')
  await page.keyboard.down('s')
  await page.waitForFunction(() => Number(document.querySelector('#speed')?.textContent) < 15)
  await page.keyboard.up('s')
  await page.locator('#launch-guide').waitFor()
  await page.keyboard.down('ArrowUp')
  await page.waitForFunction(() => Number(document.querySelector('#speed')?.textContent) > 105)
  await page.keyboard.up('ArrowUp')
  await key('r')
  await page.locator('#callout').filter({ hasText: 'Recentered' }).waitFor({ timeout: 5000 })
  await key('Escape')
  await click('restart')
  await screen('racing')
  await page.locator('#count').waitFor()
  assert.equal(await read('#speed'), '0')
  console.log(
    'Launch boost, manual throttle, brake, stationary prompt, arrow keys, recenter and restart passed',
  )
  assert.deepEqual(errors, [])
} catch (e) {
  console.error(errors, await page.locator('body').getAttribute('data-screen'))
  await snap('controls-failure').catch(() => {})
  throw e
} finally {
  await browser.close()
}
