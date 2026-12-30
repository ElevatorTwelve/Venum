// Measurements of stills, the same for every world and every critic.
//
//   node tools/metrics.mjs a.png [b.webp ...]          one row of figures per image
//   node tools/metrics.mjs --region x,y,w,h a.png      the same over part of it, as shares of the frame
//   node tools/metrics.mjs --diff before/ after/       largest and mean difference per file
//   node tools/metrics.mjs --hist a.png reference.webp histogram distance to a reference
//
// Images are decoded by the browser, so png, webp and jpg all work.
import { readFile, readdir, stat } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import { launchBrowser } from './browser.mjs'

const url = async path =>
  `data:image/${extname(path).slice(1).replace('jpg', 'jpeg')};base64,` + (await readFile(path)).toString('base64')

/** Runs in the page: the pixels of an image. */
const helpers = () => {
  window.pixels = async src => {
    const img = new Image()
    img.src = src
    await img.decode()
    const c = new OffscreenCanvas(img.width, img.height).getContext('2d', { willReadFrequently: true })
    c.drawImage(img, 0, 0)
    return { data: c.getImageData(0, 0, img.width, img.height).data, width: img.width, height: img.height }
  }
  window.figures = async (src, [x, y, w, h]) => {
    const whole = await window.pixels(src)
    const rows = []
    for (let j = Math.floor(y * whole.height); j < Math.floor((y + h) * whole.height); j++) {
      const from = (j * whole.width + Math.floor(x * whole.width)) * 4
      rows.push(whole.data.subarray(from, from + Math.floor(w * whole.width) * 4))
    }
    const data = new Uint8ClampedArray(rows.reduce((n, r) => n + r.length, 0))
    rows.reduce((at, r) => (data.set(r, at), at + r.length), 0)
    const n = data.length / 4
    const luma = new Uint32Array(256)
    let clipped = 0,
      black = 0,
      saturated = 0,
      blue = 0,
      sum = [0, 0, 0]
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i],
        g = data[i + 1],
        b = data[i + 2]
      const l = Math.round(0.21 * r + 0.72 * g + 0.07 * b)
      luma[l]++
      sum[0] += r
      sum[1] += g
      sum[2] += b
      if (l > 235) clipped++
      if (l < 8) black++
      const max = Math.max(r, g, b),
        min = Math.min(r, g, b)
      if (max > 90 && (max - min) / max > 0.75) {
        saturated++
        if (b === max && b > 100 && r < 40 && g < b * 0.5) blue++
      }
    }
    const at = share => {
      let seen = 0
      for (let l = 0; l < 256; l++) if ((seen += luma[l]) >= share * n) return l
      return 255
    }
    const pct = v => +((v / n) * 100).toFixed(2)
    return {
      'clipped>235 %': pct(clipped),
      'black<8 %': pct(black),
      'saturated %': pct(saturated),
      'ultrablue %': pct(blue),
      p5: at(0.05),
      median: at(0.5),
      p95: at(0.95),
      'mean rgb': sum.map(v => Math.round(v / n)).join(' '),
    }
  }
  window.histogram = async (a, b) => {
    const of = async src => {
      const { data } = await window.pixels(src)
      const bins = [new Float64Array(64), new Float64Array(64), new Float64Array(64)]
      for (let i = 0; i < data.length; i += 4) for (let c = 0; c < 3; c++) bins[c][data[i + c] >> 2] += 4 / data.length
      return bins
    }
    const [x, y] = [await of(a), await of(b)]
    // Earth mover's distance per channel, in levels of 0..255.
    return x.map((bins, c) => {
      let carried = 0,
        cost = 0
      for (let i = 0; i < 64; i++) {
        carried += bins[i] - y[c][i]
        cost += Math.abs(carried) * 4
      }
      return +cost.toFixed(1)
    })
  }
  window.diff = async (a, b) => {
    const [x, y] = [await window.pixels(a), await window.pixels(b)]
    if (x.width !== y.width || x.height !== y.height) return { size: 'differs' }
    let max = 0,
      sum = 0,
      moved = 0
    for (let i = 0; i < x.data.length; i += 4) {
      let worst = 0
      for (let c = 0; c < 3; c++) {
        const d = Math.abs(x.data[i + c] - y.data[i + c])
        sum += d
        worst = Math.max(worst, d)
      }
      max = Math.max(max, worst)
      if (worst > 8) moved++
    }
    return { max, mean: +(sum / ((x.data.length / 4) * 3)).toFixed(4), 'over 8 %': +((moved / (x.data.length / 4)) * 100).toFixed(3) }
  }
}

const args = process.argv.slice(2)
const at = args.indexOf('--region')
const region = at < 0 ? [0, 0, 1, 1] : args.splice(at, 2)[1].split(',').map(Number)
const browser = await launchBrowser()
const page = await browser.newPage()
await page.evaluate(helpers)
const rows = {}
try {
  if (args[0] === '--diff') {
    const [a, b] = args.slice(1)
    const directory = (await stat(a)).isDirectory()
    const names = directory ? (await readdir(a)).filter(f => f.endsWith('.png')) : ['']
    for (const name of names.sort()) {
      const [x, y] = directory ? [join(a, name), join(b, name)] : [a, b]
      rows[name || basename(a)] = await page.evaluate(([x, y]) => window.diff(x, y), [await url(x), await url(y)])
    }
  } else if (args[0] === '--hist') {
    const reference = await url(args.at(-1))
    for (const path of args.slice(1, -1)) {
      const [r, g, b] = await page.evaluate(([x, y]) => window.histogram(x, y), [await url(path), reference])
      rows[path] = { r, g, b }
    }
  } else for (const path of args) rows[path] = await page.evaluate(([src, region]) => window.figures(src, region), [await url(path), region])
  console.table(rows)
} finally {
  await browser.close()
}
