// Whether the ship belongs to its scene: the light on the player's white paint over the average
// light of everything within 60 m that is not a ship or the sky, both before exposure, at the
// grid just before the start. Neon Harbor, the approved look, stands at 7.7. Needs a GPU.
//
//   npm run test:shiplight                     every world; exit 1 outside the limits
//   node tools/shiplight.mjs lava void         some of them
//     --fit                                    print the `hero.lift` each world's light asks for
//     --views [--shots dir]                    also the cinematic hero shot, a chase view mid lap
//                                              and the darkest stretch, with stills if asked
//     --lap 20                                 also chase views at so many places evenly round the lap
//                                              (the space worlds are swept unasked: LAP below)
//     --query 'medium&hull=1'                  added to the page's query (tools/frames.ts); no verdict
//     --page path/frames.html                  another build; unless given, this tree's is built
//     --json file                              the figures
import { execFileSync } from 'node:child_process'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { ROUTES } from '../src/race/routes.ts'

process.env.VENUM_GPU ??= '1'
const { launchBrowser } = await import('./browser.mjs')

const WORLDS = 'harbor rift polar lava ice storm crystal ocean toxic dust ring void'.split(' ')
/** Least and most ratio; the share of white paint over 235, %; and white on Low, of 255. */
const RANGE = [6, 11],
  CLIP = 20,
  LOW = 175
/** Worlds with a reason of their own: a bright sunset deck; black rock; a hard sun over a black hall. */
const OWN = { rift: [3.5, 11], crystal: [6, 17], ring: [6.5, 9], void: [11, 14.5] }
/**
 * The space worlds, where a white hull over black ground reads as a cut-out, are held all round
 * the lap: at `places` even steps the ratio at most `ratio` and the white over 235 at most `clip`
 * per cent, which also holds at the grid; and the hero shot's white at least `hero`, of 255.
 */
const LAP = { ring: { places: 20, ratio: 20, clip: 5, hero: 165 }, void: { places: 20, ratio: 19, clip: 5, hero: 112 }, polar: { places: 20, ratio: 14, clip: 10, hero: 170 } }
/** Measured and shown, never failed: the world's light is being remade. */
const PENDING = {}
/** The hero's shot in each world's cinematic, seconds, and its darkest stretch as a share of the lap. */
const HERO = { harbor: 10.3, rift: 11.02, polar: 10.9, lava: 10.5, ice: 10.7, storm: 11.1, crystal: 10.9, ocean: 10.8, toxic: 10.5, dust: 10.8, ring: 10.8, void: 10.9 }
const DARK = { harbor: 0.45, rift: 0.1, polar: 0.8, lava: 0.55, ice: 0.825, storm: 0.35, crystal: 0.375, ocean: 0.75, toxic: 0.425, dust: 0.025, ring: 0.7, void: 0.65 }

const args = process.argv.slice(2)
const option = name => {
  const i = args.indexOf('--' + name)
  return i < 0 ? undefined : args.splice(i, 2)[1]
}
const flag = name => {
  const i = args.indexOf('--' + name)
  return i >= 0 && !!args.splice(i, 1)
}
const shots = option('shots'),
  query = option('query'),
  json = option('json'),
  given = option('page'),
  asked = option('lap'),
  views = flag('views') || !!shots,
  fit = flag('fit')
const unknown = args.filter(a => !WORLDS.includes(a))
if (unknown.length) throw Error('Not a world: ' + unknown.join(' ') + '. One of ' + WORLDS.join(' '))

if (!given) execFileSync(process.execPath, ['tools/build.mjs', '--frames'], { stdio: 'ignore' })
const frames = pathToFileURL(resolve(given ?? 'artifacts/frames.html')).href
const kit = await readFile(new URL('./shiplight-page.js', import.meta.url), 'utf8')
if (shots) await mkdir(shots, { recursive: true })

const browser = await launchBrowser()
const rows = {},
  all = {},
  faults = []
try {
  for (const key of args.length ? args : WORLDS) {
    const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, offline: true })
    await page.addInitScript(() => {
      let s = 1234567,
        frame = 0
      window.reseed = () => (s = 1234567 + 7919 * ++frame)
      Math.random = () => (s = (s * 48271) % 2147483647) / 2147483647
    })
    const errors = []
    page.on('pageerror', e => errors.push(e.message))
    page.on('console', m => m.type() === 'error' && errors.push(m.text().slice(0, 600)))
    // cine: so that the Cinematic class can be reached.
    const track = ROUTES.findIndex(r => r.world === key)
    await page.goto(`${frames}?track=${track}&cine=0&still&${query ?? 'high'}`)
    await page.waitForSelector('body[data-ready=true]', { timeout: 200000 })
    await page.evaluate(kit)
    const setting = /(^|&)(low|medium)(&|$)/.exec(query ?? '')?.[2] ?? 'high'

    /** One view: its figures, and its still where asked. */
    const see = async (name, view, q = setting) => {
      const { figures, png } = await page.evaluate(
        ([view, q]) => {
          kit.put(view)
          kit.surround()
          kit.shoot(view, q === 'low' ? 3 : 14, q)
          const png = kit.png()
          kit.shoot(view, q === 'low' ? 3 : 14, q)
          return { figures: kit.measure(), png }
        },
        [view, q],
      )
      if (shots) await writeFile(`${shots}/${key}-${name}.png`, Buffer.from(png, 'base64'))
      return figures
    }
    const ratio = m => +((m.hdr?.white?.med ?? NaN) / m.hdr?.near?.log).toFixed(1)

    const grid = await see('grid', {})
    const figures = {
      ratio: ratio(grid),
      clip: grid.white?.clip,
      white: grid.white?.med,
      rivals: +((grid.hdr?.rivalWhite?.med ?? NaN) / grid.hdr?.white?.med).toFixed(2),
      level: grid.level,
      adapted: grid.adapted,
    }
    figures.low = (await see('gridlow', {}, 'low')).white?.med
    if (views)
      for (const [name, view] of Object.entries({ hero: { cine: HERO[key] }, mid: { at: 0.41 }, dark: { at: DARK[key] } })) {
        const m = await see(name, view)
        figures[name] = { ratio: ratio(m), white: m.white?.med, clip: m.white?.clip }
      }
    // The lap's limits are of High, as is the hero shot's.
    const places = asked === undefined ? (query ? 0 : (LAP[key]?.places ?? 0)) : Number(asked)
    if (places) {
      figures.lap = []
      for (let i = 0; i < places; i++) {
        const m = await see(`lap${String(i).padStart(2, '0')}`, { at: i / places })
        figures.lap.push({ at: +(i / places).toFixed(3), ratio: ratio(m), white: m.white?.med, clip: m.white?.clip })
      }
    }
    if (fit) {
      // Lift = (9 N - A) / H: N the surroundings, A the paint with the lamps off, H what they add.
      figures.fit = await page.evaluate(() => {
        const hero = (kit.w.theme.hero ??= {}),
          was = hero.lift
        const at = lift => {
          hero.lift = lift
          kit.put({})
          kit.surround()
          kit.shoot({})
          return kit.measure().hdr
        }
        const off = at(0),
          full = at(1)
        hero.lift = was
        const lift = (9 * full.near.log - off.white.med) / (full.white.med - off.white.med)
        return +Math.min(1, Math.max(0.35, lift)).toFixed(2)
      })
    }

    const [least, most] = OWN[key] ?? RANGE
    const round = query ? undefined : LAP[key]
    if (round && !figures.hero) figures.hero = { white: (await see('hero', { cine: HERO[key] })).white?.med }
    const worst = k => Math.max(...(figures.lap ?? []).map(v => v[k] ?? 0))
    const bad = query
      ? []
      : [
          !(figures.ratio >= least && figures.ratio <= most) && `ratio outside ${least}-${most}`,
          figures.clip > (round?.clip ?? CLIP) && 'white clips',
          round && worst('ratio') > round.ratio && `ratio over ${round.ratio} on the lap`,
          round && worst('clip') > round.clip && 'white clips on the lap',
          round && !(figures.hero.white >= round.hero) && `hero shot under ${round.hero}`,
          figures.low > LOW && 'too white on Low',
          ...errors,
        ].filter(Boolean)
    if (!PENDING[key]) faults.push(...bad.map(f => `${key}: ${f}`))
    rows[key] = {
      ratio: figures.ratio,
      'white clipped %': figures.clip,
      white: figures.white,
      'white on Low': figures.low,
      'rival/player': figures.rivals,
      ...(views && Object.fromEntries(['hero', 'mid', 'dark'].map(n => [n, `${figures[n].ratio} (${figures[n].white})`]))),
      ...(places && {
        'lap worst': Math.max(...figures.lap.map(v => v.ratio)),
        'lap clip %': Math.max(...figures.lap.map(v => v.clip ?? 0)),
      }),
      ...(fit && { 'lift asked': figures.fit }),
      verdict: query
        ? 'not judged'
        : PENDING[key]
          ? `pending: ${PENDING[key]}` + (bad.length ? ` (now: ${bad.join(', ')})` : '')
          : bad.join(', ') || 'ok',
    }
    all[key] = figures
    console.log(key.padEnd(8), JSON.stringify(rows[key]))
    await page.close()
  }
} finally {
  await browser.close()
}
console.table(rows)
if (json) await writeFile(json, JSON.stringify(all, null, 1))
if (faults.length) console.error(faults.join('\n'))
process.exitCode = faults.length ? 1 : 0
