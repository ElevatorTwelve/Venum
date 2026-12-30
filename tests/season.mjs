// Drive a full championship in the browser at game speed. Pass --best for a
// first-to-five campaign, which can end before round nine.
import assert from 'node:assert/strict'
import { session } from './harness.mjs'
import { ROUNDS } from '../src/race/catalog.ts'
import { ROUTES } from '../src/race/track.ts'

const {
  browser,
  page,
  open,
  errors,
  click: choose,
  screen,
  snap: capture,
  key,
  read,
  balance,
} = await session(680, 420)
const bestOfNine = process.argv.includes('--best')
const snap = id => capture((bestOfNine ? 'majority-' : 'season-') + id)
const ledger = new Map()
let completed = 0
const pointValues = [15, 12, 10, 8, 6, 4, 2, 1]
const standings = () =>
  [...ledger.values()].sort((a, b) => {
    const points = b.points - a.points,
      wins = b.wins - a.wins
    return (bestOfNine ? wins || points : points || wins) || a.position - b.position
  })
const verify = async () => {
  const rows = await page
    .locator('.board tbody tr')
    .evaluateAll(rows => rows.map(row => Array.from(row.cells, cell => cell.textContent.trim())))
  assert.deepEqual(
    rows,
    standings().map(({ name, points, wins }, i) => [String(i + 1), name, String(wins), String(points)]),
  )
  assert.equal(
    standings().reduce((sum, pilot) => sum + pilot.points, 0),
    58 * completed,
  )
  const height = await page.locator('#ui').evaluate(el => el.scrollHeight)
  assert.ok(height <= 422, 'Compact standings overflow with height ' + height)
}
try {
  await open()
  await choose('options')
  await choose('auto', 1)
  await choose('quality', 1)
  // Nine openings would add two minutes.
  await choose('cinematics', 0)
  await key('Escape')
  await choose('cup')
  if (bestOfNine) {
    assert.equal(await page.locator('[data-action="format"][aria-pressed=true]').innerText(), 'Best of 9')
  } else await choose('format', 0)
  await choose('cup-level', 0)
  let credits = 0,
    spent = 0
  for (const [i, round] of ROUNDS.entries()) {
    await screen('cup')
    const current = await read('.calendar .current')
    assert.ok(current.toLowerCase().includes(ROUTES[round.track].name.toLowerCase()))
    assert.ok(current.toLowerCase().includes(round.reverse ? 'reverse' : 'forward'))
    assert.equal(await balance(), credits - spent)
    console.log(
      'Start',
      i + 1,
      ROUTES[round.track].name,
      round.reverse ? 'reverse' : 'forward',
      round.laps,
      'laps',
    )
    await choose('gp-start')
    await screen('racing')
    assert.match(await read('.position'), new RegExp('/\\s*' + round.laps + '$'))
    await page.keyboard.down('Shift')
    if (i % 2 === 1) await key('c')
    const start = Date.now()
    let next = 0,
      logged = false
    while (await page.locator('.hud').count()) {
      if (Date.now() - start > 600000) throw new Error('No finish within ten minutes')
      if (errors.length) throw new Error(errors.join('\n'))
      await page.waitForTimeout(2150)
      if (!(await page.locator('.hud').count())) break
      await key('Space')
      if (next % 3 === 0) await key('q')
      if (!logged && next >= 4) {
        await snap('round-' + (i + 1))
        logged = true
      }
      next++
    }
    await page.keyboard.up('Shift')
    await screen('results')
    const earned = Number((await read('.earned')).match(/\d+/)[0])
    credits += earned
    const rows = await page.locator('.board tbody td:nth-child(2)').allTextContents()
    assert.equal(new Set(rows).size, 8)
    rows.forEach((name, position) => {
      const row = ledger.get(name) ?? { name, wins: 0, points: 0 }
      row.points += pointValues[position]
      row.wins += Number(position === 0)
      row.position = position
      ledger.set(name, row)
    })
    completed++
    console.log(
      'Finish',
      i + 1,
      (await read('.summary')).replace(/\s+/g, ' '),
      Math.round((Date.now() - start) / 1000) + 's wall',
    )
    await choose('cup')
    await screen('cup')
    assert.equal(await balance(), credits - spent)
    await verify()
    if (i < 4 && credits - spent >= 60) {
      await choose('hangar')
      await page.locator('.showroom canvas').waitFor()
      await choose('hull-next')
      await choose('upgrade', i)
      spent += 60
      await key('Escape')
    }
    await page.reload()
    await screen('home')
    await choose('cup')
    await screen('cup')
    assert.equal(await balance(), credits - spent)
    await verify()
    await snap('standings-' + (i + 1))
    if (bestOfNine && standings()[0].wins === 5) break
  }
  assert.equal(await page.locator('.calendar .current').count(), 0)
  assert.equal(await page.locator('[data-action="gp-start"]').count(), 0)
  assert.equal(await read('h1'), standings()[0].name === 'You' ? 'CHAMPION' : 'SEASON OVER')
  if (completed < 9) assert.ok(bestOfNine && standings()[0].wins === 5)
  await choose('cup-clear')
  await screen('cup')
  assert.equal(await page.locator('.calendar .current').count(), 1)
  assert.deepEqual(errors, [])
  console.log(
    'Championship passed in',
    completed,
    'rounds. Winner',
    standings()[0].name,
    'earned',
    credits,
    'spent',
    spent,
  )
} catch (e) {
  console.error(errors, await page.locator('body').getAttribute('data-screen'))
  await snap('failure').catch(() => {})
  throw e
} finally {
  await browser.close()
}
