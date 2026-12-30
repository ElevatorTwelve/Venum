// Exercise an early title with an earned save. Prepare four GP wins in the
// fixed-step simulation and drive the fifth round in the standalone game.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { Race } from '../src/race/race.ts'
import { award, backup, freshProfile, restore, round, upgrade } from '../src/race/progress.ts'
import { drive } from '../tools/balance.mjs'
import { session } from './harness.mjs'

function contender() {
  const p = freshProfile()
  p.hull = 2
  p.options.auto = true
  p.options.quality = 'Low'
  p.options.cinematics = false
  function finish() {
    const event = p.cup ? round(p.cup) : { track: 0, difficulty: 0, reverse: false, laps: 2 }
    const race = new Race({
      ...event,
      hull: p.hull,
      paint: p.paints[p.hull],
      levels: p.levels,
      seed: 100 + p.races,
    })
    let input
    for (let n = 0; n < 22000 && !race.result; n++) {
      if (n % 10 === 0) input = drive(race, 2)
      race.step(input)
    }
    assert.ok(race.result)
    if (p.cup) assert.equal(race.rank, 1)
    award(p, race.result, event, !!p.cup)
  }
  for (let tier = 0; tier < 3; tier++)
    for (let slot = 0; slot < 4; slot++) {
      while (!upgrade(p, slot)) {
        assert.ok(p.races < 60)
        finish()
      }
    }
  p.cup = { difficulty: 0, format: 'Majority', results: [] }
  for (let i = 0; i < 4; i++) finish()
  return p
}

const profile = contender()
const { browser, page, open, errors, click, screen, snap, key, read, balance } = await session(960, 540)
try {
  await open()
  await click('options')
  await click('profile')
  const picker = page.waitForEvent('filechooser')
  await click('import')
  await (
    await picker
  ).setFiles({ name: 'contender.json', mimeType: 'application/json', buffer: Buffer.from(backup(profile)) })
  await screen('importing')
  await click('restore')
  await key('Escape')
  await key('Escape')
  await screen('home')
  assert.equal(await read('.round-hint'), 'R5/9')
  await click('cup')
  assert.equal(await balance(), profile.points)
  assert.equal(await read('tr.you td:nth-child(3)'), '4')
  await click('gp-start')
  await screen('racing')
  await page.waitForFunction(() => !!document.querySelector('#launch.ready'))
  await page.keyboard.down('Shift')
  const start = Date.now()
  while (await page.locator('.hud').count()) {
    if (Date.now() - start > 240000) throw Error('Round five did not end')
    await page.waitForTimeout(410)
    if (!(await page.locator('.hud').count())) break
    await key('Space')
    if (await page.locator('#warning:not(:empty)').count()) await key('q')
  }
  await page.keyboard.up('Shift')
  await screen('results')
  await page.waitForTimeout(600)
  await snap('decider')
  console.log((await read('.summary')).replace(/\s+/g, ' '))
  assert.equal(await read('h1'), 'VICTORY')
  assert.match(await read('.summary'), /Title \+200/i)
  const credits = Number((await read('.earned')).match(/\d+/)[0])
  assert.equal(credits, Math.round((110 + 20) * 0.85) + 15 + 200)
  await click('cup')
  assert.equal(await read('h1'), 'CHAMPION')
  assert.equal(await balance(), profile.points + credits)
  assert.equal(await page.locator('[data-action="gp-start"]').count(), 0)
  await snap('champion')
  await page.reload()
  await click('options')
  await click('profile')
  const downloading = page.waitForEvent('download')
  await click('export')
  const data = restore(await readFile(await (await downloading).path(), 'utf8'))
  assert.equal(data.trophies, 1)
  assert.equal(data.cup.results.length, 5)
  assert.equal(data.points, profile.points + credits)
  assert.equal(data.wins, profile.wins + 1)
  assert.deepEqual(errors, [])
  console.log('Fifth win, champion screen, bonus, standings, persisted trophy and portable backup passed')
} catch (e) {
  await snap('champion-failure').catch(() => {})
  console.error(errors)
  throw e
} finally {
  await browser.close()
}
