// Offline smoke test against the release file. No simulation hooks or save injection.
import assert from 'node:assert/strict'
import { copyFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { session } from './harness.mjs'
import { backup, freshProfile } from '../src/race/progress.ts'

const { browser, page, open, errors, sel, click, screen, snap, key, read, balance } = await session(800, 500)
try {
  await open()
  await screen('home')
  await key('ArrowDown')
  await key('Enter')
  await screen('cup')
  await click('format', 1)
  await click('cup-level', 0)
  await key('Escape')
  await click('options')
  await click('quality', 1)
  await click('auto', 1)
  // Most of this flow skips past the opening cinematic. It has its own checks at the end.
  await click('cinematics', 0)
  await click('controls')
  await screen('controls')
  await key('Escape')
  await key('Escape')
  await click('quick')
  await click('difficulty', 0)
  await click('less')
  await click('route', 0)
  await click('start')
  await screen('racing')
  await snap('countdown')
  await key('c')
  await page.locator('.hud.pod').waitFor()
  await snap('cabin')
  await key('Escape')
  await screen('pause')
  await click('resume')
  await key('c')
  await page.locator('.hud:not(.pod)').waitFor()
  await page.locator('#launch[hidden]').waitFor({ state: 'attached', timeout: 90000 })
  await page.keyboard.down('Shift')
  await key('Space')
  await page.keyboard.down('d')
  await page.waitForTimeout(460)
  await page.keyboard.up('d')
  await key('q')
  await snap('racing')
  assert.ok(Number(await read('#speed')) > 0)
  console.log(
    'Race started',
    await read('#time'),
    'speed',
    await read('#speed'),
    'pulse',
    await read('#lock'),
    'shield',
    await read('#shield'),
  )
  const start = Date.now()
  while ((await page.locator('.hud').count()) && Date.now() - start < 450000) {
    await page.waitForTimeout(4200)
    if (await page.locator('.hud').count()) {
      console.log(
        'Race time',
        await page
          .locator('#time')
          .textContent({ timeout: 1000 })
          .catch(() => '-'),
      )
      await key('Space')
    }
  }
  await page.keyboard.up('Shift')
  await screen('results')
  await snap('finish')
  console.log('Result', await read('.summary'))
  assert.equal(await page.locator('.board tbody tr').count(), 8)
  const amount = Number((await read('.earned')).match(/\d+/)[0])
  assert.ok(amount >= 30)
  await click('hangar')
  await page.locator('.showroom canvas').waitFor()
  assert.equal(await balance(), amount)
  await click('hull-next')
  await click('paint', 4)
  if (amount >= 60) await click('upgrade', 0)
  await snap('garage')
  await page.reload()
  await screen('home')
  assert.equal(await balance(), amount >= 60 ? amount - 60 : amount)
  await click('hangar')
  await page.locator('.showroom canvas').waitFor()
  assert.match(await read('.ship-line'), /mantis/i)
  assert.equal(await sel('paint', 4).getAttribute('aria-pressed'), 'true')
  assert.equal(await page.locator('.tiers .on').count(), amount >= 60 ? 1 : 0)
  await key('Escape')
  await click('cup')
  await click('gp-start')
  await screen('racing')
  await key('Escape')
  await click('retire')
  await click('quit')
  await screen('cup')
  assert.equal(await page.locator('.calendar .current').count(), 1)
  await page.reload()
  await click('cup')
  await click('abandon')
  await click('cup-clear')
  await screen('cup')
  assert.equal(await sel('format', 0).count(), 1)

  // An off-world circuit: one way, hull and lives on the HUD, V switches the view.
  await key('Escape')
  await click('quick')
  await click('group', 1)
  await click('route', 3)
  assert.equal(await sel('reverse', 1).count(), 0)
  await click('start')
  await screen('racing')
  assert.equal(await read('#hull'), '100')
  assert.match(await read('#lives'), /lives 3/i)
  await snap('offworld-chase')
  await key('v')
  await page.locator('.hud.pod #cluster').waitFor()
  await snap('offworld-pod')
  await key('v')
  await page.locator('.hud:not(.pod)').waitFor()
  await key('Escape')
  await click('retire')
  await click('quit')
  await screen('home')

  // The hidden code on the Grand Prix screen. Its final Space must not press a button.
  await click('cup')
  assert.equal(await sel('cheats').count(), 0)
  for (const k of 'Up Up Down Down Left Right Left Right'.split(' ')) await key('Arrow' + k)
  for (const k of ['b', 'a', 'Space']) await key(k)
  await screen('cheats')
  assert.equal(await sel('cheat', 3).getAttribute('aria-pressed'), 'false')
  await click('cheat', 3)
  await snap('cheats')
  await page.reload()
  await click('cup')
  await click('cheats')
  assert.equal(await sel('cheat', 3).getAttribute('aria-pressed'), 'true')
  await key('Escape')
  await key('Escape')

  // Unlock gates, then a theme and a recoloured part that survive a reload.
  await click('hangar')
  await click('tab', 2)
  assert.match(await read('.unlocks'), /complete 2 races · 1\/2/i)
  assert.match(await read('.incentive'), /1 more race|more credits/i)
  await snap('hangar-unlocks')
  await key('Escape')
  const rich = freshProfile()
  Object.assign(rich, { races: 3, points: 500 })
  await click('options')
  await click('profile')
  const picker = page.waitForEvent('filechooser')
  await click('import')
  await (
    await picker
  ).setFiles({ name: 'rich.json', mimeType: 'application/json', buffer: Buffer.from(backup(rich)) })
  await screen('importing')
  await click('restore')
  await key('Escape')
  await key('Escape')
  await click('hangar')
  await click('tab', 2)
  await click('unlock', 4)
  assert.equal(await balance(), 410)
  await click('tab', 1)
  await click('theme', 4)
  await click('part', 0)
  await click('part-colour', 6)
  await snap('hangar-paint')
  await page.reload()
  await click('hangar')
  await page.locator('.showroom canvas').waitFor()
  await click('tab', 1)
  assert.equal(await sel('theme', 4).getAttribute('aria-pressed'), 'true')
  await click('part', 0)
  assert.equal(await sel('part-colour', 6).getAttribute('aria-pressed'), 'true')

  // The opening cinematic: it plays, ends by itself and hands over to the countdown.
  await key('Escape')
  await click('options')
  assert.equal(await sel('cinematics', 0).getAttribute('aria-pressed'), 'false')
  await click('cinematics', 1)
  await key('Escape')
  await click('quick')
  await click('group', 0)
  await click('route', 0)
  await click('start')
  await screen('intro')
  const opened = Date.now()
  await page.locator('.intro .title-card h1').filter({ hasText: 'Neon Harbor' }).waitFor()
  assert.match(await read('.intro .title-card'), /sector 01[\s\S]*harbor · \d laps?/i)
  assert.equal(await page.locator('.hud').count(), 0)
  await page.waitForTimeout(1200)
  await snap('cinematic')
  await screen('racing')
  const ran = (Date.now() - opened) / 1000
  console.log('Cinematic ran', ran, 's')
  assert.ok(ran > 10 && ran < 15)
  await page.locator('#launch #count').waitFor()
  assert.equal(await read('#time'), '0:00.000')
  // Restarting a race in hand goes straight to the countdown.
  await key('Escape')
  await click('restart')
  await screen('racing')
  await key('Escape')
  await click('retire')
  await click('quit')

  // A key skips it, and does nothing else: no shot, no pause.
  for (const skip of ['Space', 'Escape']) {
    await click('quick')
    await click('start')
    await screen('intro')
    await key(skip)
    await screen('racing')
    await page.locator('#launch #count').waitFor()
    await page.waitForTimeout(500)
    assert.equal(await page.locator('body').getAttribute('data-screen'), 'racing')
    assert.doesNotMatch(await read('#lock'), / s$/)
    await key('p')
    await screen('pause')
    await click('retire')
    await click('quit')
  }
  await click('quick')
  await click('start')
  await screen('intro')
  await page.mouse.click(400, 250)
  await screen('racing')
  assert.deepEqual(errors, [])

  // The page moved away from its data folder says what is missing, and where it belongs.
  const alone = await mkdtemp(join(tmpdir(), 'venum-alone-'))
  try {
    await copyFile(process.env.VENUM_PAGE || 'dist/index.html', join(alone, 'index.html'))
    await page.goto(pathToFileURL(join(alone, 'index.html')).href)
    await screen('home')
    await click('quick')
    await click('start')
    await screen('error')
    assert.match(await read('.dialog'), /data\/core\.js[\s\S]*data folder/i)
    await snap('data-missing')
  } finally {
    await rm(alone, { recursive: true, force: true })
  }
  console.log('Offline browser flow passed')
} catch (e) {
  console.error(errors, await page.locator('body').getAttribute('data-screen'))
  await snap('browser-failure').catch(() => {})
  throw e
} finally {
  await browser.close()
}
