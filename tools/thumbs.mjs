// The circuit select thumbnails: one frame of each world's opening cinematic, in full colour.
// The menu mutes them in CSS, so a change of tone needs no new capture.
//
//   VENUM_GPU=1 npm run thumbs              every world
//   VENUM_GPU=1 npm run thumbs -- storm     some of them
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { launchBrowser } from './browser.mjs'
import { ROUTES } from '../src/race/routes.ts'

/**
 * Per world: the cinematic shot, how far through it (u), the world's clock where something must
 * flash (t), and a closer crop as [centre x, centre y, zoom]. A card is nearly square, so keep the
 * landmark near the middle.
 */
const SHOTS = {
  harbor: { shot: 0, u: 0.65 },
  rift: { shot: 2, u: 0.7, crop: [0.6, 0.45, 1.2] },
  polar: { shot: 0, u: 0.98, crop: [0.52, 0.55, 1.3] },
  lava: { shot: 0, u: 0.98, crop: [0.38, 0.55, 1.15] },
  ice: { shot: 0, u: 0.98 },
  // The first strike on the collector spire.
  storm: { shot: 0, u: 0.6, t: 52.82, crop: [0.42, 0.5, 1.2] },
  crystal: { shot: 0, u: 0.98 },
  ocean: { shot: 0, u: 0.9, crop: [0.55, 0.5, 1.1] },
  toxic: { shot: 0, u: 0.3 },
  dust: { shot: 1, u: 0.3, crop: [0.43, 0.55, 1.35] },
  ring: { shot: 0, u: 0.6, crop: [0.55, 0.58, 1.3] },
  void: { shot: 1, u: 0.3 },
}
const WIDE = 720,
  TALL = 405,
  LIMIT = 90 * 1024

const worlds = process.argv.slice(2)
const unknown = worlds.filter(w => !(w in SHOTS))
if (unknown.length) throw Error('No world ' + unknown + '. One of ' + Object.keys(SHOTS).join(' '))
await mkdir('assets/thumbs', { recursive: true })
const frames = pathToFileURL(resolve('artifacts/frames.html')).href
const browser = await launchBrowser()
try {
  const encoder = await browser.newPage()
  for (const world of worlds.length ? worlds : Object.keys(SHOTS)) {
    const { shot, u, t, crop = [0.5, 0.5, 1] } = SHOTS[world]
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, offline: true })
    // As in stills.mjs: seeded at every frame, so that spray and sparks repeat.
    await page.addInitScript(() => {
      let s = 1234567,
        frame = 0
      window.reseed = () => (s = 1234567 + 7919 * ++frame)
      Math.random = () => (s = (s * 48271) % 2147483647) / 2147483647
    })
    const errors = []
    page.on('pageerror', e => errors.push(e.message))
    const track = ROUTES.findIndex(r => r.world === world)
    const time = t === undefined ? '' : '&t=' + t
    await page.goto(`${frames}?track=${track}&shot=${shot}&u=${u}&high${time}`)
    await page.waitForSelector('body[data-ready=true]', { timeout: 200000 })
    if (errors.length) throw Error(world + ': ' + errors.join(' | '))
    const still = (await page.screenshot()).toString('base64')
    await page.close()
    const webp = await encoder.evaluate(
      async ({ still, crop: [x, y, zoom], wide, tall, limit }) => {
        const img = new Image()
        img.src = 'data:image/png;base64,' + still
        await img.decode()
        const canvas = document.createElement('canvas')
        canvas.width = wide
        canvas.height = tall
        const c = canvas.getContext('2d')
        c.imageSmoothingQuality = 'high'
        const w = img.width / zoom,
          h = img.height / zoom
        const left = Math.min(Math.max(x * img.width - w / 2, 0), img.width - w)
        const top = Math.min(Math.max(y * img.height - h / 2, 0), img.height - h)
        c.drawImage(img, left, top, w, h, 0, 0, wide, tall)
        // The best quality that fits the size limit.
        for (let q = 0.86; ; q -= 0.06) {
          const data = canvas.toDataURL('image/webp', q).split(',')[1]
          if (data.length * 0.75 <= limit || q < 0.4) return data
        }
      },
      { still, crop, wide: WIDE, tall: TALL, limit: LIMIT },
    )
    const data = Buffer.from(webp, 'base64')
    await writeFile(`assets/thumbs/${world}.webp`, data)
    console.log(world, (data.length / 1024).toFixed(0) + ' KB')
  }
} finally {
  await browser.close()
}
