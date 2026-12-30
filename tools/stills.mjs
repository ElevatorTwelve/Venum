// The fixed views every world is judged by, rendered from artifacts/frames.html with a seeded
// Math.random, so that the same code gives the same pixels twice.
//
//   node tools/build.mjs --frames
//   VENUM_GPU=1 node tools/stills.mjs harbor [--out artifacts/x] [--views start,pod] [--extra 'name:query']
//     [--hull 0] [--paint 0] [--reverse]
// Every view flies the Kestrel in factory paint unless said.
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { launchBrowser } from './browser.mjs'
import { ROUTES } from '../src/race/routes.ts'

export const VIEWS = {
  start: 'd=-30&high',
  mid: 'at=0.41&high',
  gal: 'at=0.19&high',
  far: 'at=0.6&high',
  pod: 'at=0.41&pod&high',
  boost: 'at=0.62&boost&speed=120&high',
  s0: 'shot=0&high',
  s1: 'shot=1&high',
  s2: 'shot=2&high',
  s3: 'shot=3&u=0.12&high',
  low: 'at=0.5&low',
  hangar: 'room=0',
}

const args = process.argv.slice(2)
const option = name => {
  const i = args.indexOf('--' + name)
  return i < 0 ? undefined : args.splice(i, 2)[1]
}
const flag = name => {
  const i = args.indexOf('--' + name)
  return i >= 0 && !!args.splice(i, 1)
}
/** Added to every view's query. */
let ship = flag('reverse') ? '&reverse' : ''
for (const name of ['hull', 'paint']) {
  const value = option(name)
  if (value !== undefined) ship += `&${name}=${value}`
}
const page_ = option('page') || 'artifacts/frames.html',
  out = option('out'),
  only = option('views')?.split(','),
  extra = option('extra'),
  size = (option('size') || '1920x1080').split('x').map(Number)
const world = args[0] || 'harbor'
const track = ROUTES.findIndex(r => r.world === world)
if (track < 0) throw Error('No world ' + world + '. One of ' + ROUTES.map(r => r.world).join(' '))
const dir = out || 'artifacts/stills/' + world
await mkdir(dir, { recursive: true })
const views = Object.entries(VIEWS).filter(([name]) => (only ? only.includes(name) : !extra))
if (extra) views.push([extra.slice(0, extra.indexOf(':')), extra.slice(extra.indexOf(':') + 1)])

const browser = await launchBrowser()
let failed = false
try {
  for (const [name, query] of views) {
    const page = await browser.newPage({ viewport: { width: size[0], height: size[1] }, offline: true })
    await page.addInitScript(() => {
      let s = 1234567,
        frame = 0
      // A seed of its own for every frame: one seed for all would throw every particle alike.
      window.reseed = () => (s = 1234567 + 7919 * ++frame)
      Math.random = () => (s = (s * 48271) % 2147483647) / 2147483647
    })
    const errors = []
    page.on('pageerror', e => errors.push(e.message))
    page.on('console', m => {
      if (m.type() === 'error') errors.push(m.text().slice(0, 2000))
      // The cinematic clearance report is a result, not noise.
      else if (m.text().startsWith('Clear ')) console.log(m.text())
    })
    const url = pathToFileURL(resolve(page_)).href + `?track=${track}&${query}${ship}`
    await page.goto(url)
    await page.waitForSelector('body[data-ready=true]', { timeout: Number(process.env.WAIT || 200000) })
    await page.screenshot({ path: `${dir}/${name}.png`, fullPage: true })
    await page.close()
    failed ||= errors.length > 0
    console.log(name, errors.length ? 'ERRORS ' + errors.join(' | ') : 'ok')
  }
} finally {
  await browser.close()
}
process.exitCode = failed ? 1 : 0
