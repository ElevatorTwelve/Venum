// Frame times of the built game in its own loop: a real race, eight ships, vsync on.
//
//   VENUM_GPU=1 node tools/perf.mjs [track] [--quality High] [--size 2560x1440] [--seconds 20]
//
// `frame` is the interval between displayed frames, `cpu` the time inside the game's own
// animation callback (sim, culling, command submission, HUD).
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { launchBrowser } from './browser.mjs'
import { freshProfile, SAVE_KEY } from '../src/race/progress.ts'

const args = process.argv.slice(2)
const option = (name, fallback) => {
  const i = args.indexOf('--' + name)
  return i < 0 ? fallback : args.splice(i, 2)[1]
}
const quality = option('quality', 'High'),
  seconds = Number(option('seconds', 20)),
  [width, height] = option('size', '2560x1440').split('x').map(Number)
const track = Number(args[0] || 0)

const profile = freshProfile()
Object.assign(profile.options, { quality, cinematics: false, auto: true })
profile.event = { ...profile.event, track, difficulty: 0, laps: 3 }

const browser = await launchBrowser()
try {
  const page = await browser.newPage({ viewport: { width, height }, offline: true })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.addInitScript(
    ([key, save]) => {
      localStorage.setItem(key, save)
      const raf = window.requestAnimationFrame.bind(window)
      window.cpu = []
      window.requestAnimationFrame = callback =>
        raf(t => {
          const from = performance.now()
          callback(t)
          if (window.recording) window.cpu.push(performance.now() - from)
        })
    },
    [SAVE_KEY, JSON.stringify(profile)],
  )
  await page.goto(pathToFileURL(resolve(process.env.VENUM_PAGE || 'dist/index.html')).href)
  const from = Date.now()
  await page.locator('[data-action="quick"]').click()
  await page.locator('[data-action="start"]').click()
  await page.locator('body[data-screen="racing"]').waitFor({ timeout: 200000 })
  const load = (Date.now() - from) / 1000
  await page.keyboard.down('w')
  await page.locator('#launch[hidden]').waitFor({ state: 'attached', timeout: 90000 })
  const record = page.evaluate(
    seconds =>
      new Promise(done => {
        const frames = []
        let last
        const end = performance.now() + seconds * 1000
        window.recording = true
        const tick = () => {
          // The clock, not the callback's timestamp, which keeps to the schedule when work is late.
          const t = performance.now()
          if (last !== undefined) frames.push(t - last)
          last = t
          if (t < end) requestAnimationFrame(tick)
          else {
            window.recording = false
            done(frames)
          }
        }
        requestAnimationFrame(tick)
      }),
    seconds,
  )
  // Enough steering to stay off the rails for most of the lap.
  const until = Date.now() + seconds * 1000
  for (let i = 0; Date.now() < until; i++) {
    const k = i % 2 ? 'd' : 'a'
    await page.keyboard.down(k)
    await page.waitForTimeout(160)
    await page.keyboard.up(k)
    await page.waitForTimeout(520)
  }
  const frames = await record
  // The recorder's own callback passes through the timed wrapper too: keep the costly half.
  const all = await page.evaluate(() => window.cpu)
  const cpu = all.filter(v => v > 0.3)
  const stats = list => {
    const s = [...list].sort((a, b) => a - b)
    const at = q => +s[Math.min(s.length - 1, Math.floor(q * s.length))].toFixed(2)
    return { n: s.length, p50: at(0.5), p90: at(0.9), p95: at(0.95), p99: at(0.99), max: at(1) }
  }
  const state = await page.evaluate(() => {
    const canvas = document.querySelector('#scene')
    return { buffer: canvas.width + 'x' + canvas.height, time: document.querySelector('#time')?.textContent }
  })
  console.log(
    JSON.stringify({
      track,
      quality,
      viewport: width + 'x' + height,
      ...state,
      load: +load.toFixed(1),
      frame: stats(frames),
      // Intervals of more than one and a half refreshes: a frame the display had to repeat.
      dropped: frames.filter(f => f > 25).length,
      mean: +(frames.reduce((a, b) => a + b, 0) / frames.length).toFixed(2),
      cpu: stats(cpu.length ? cpu : all),
      errors,
    }),
  )
} finally {
  await browser.close()
}
