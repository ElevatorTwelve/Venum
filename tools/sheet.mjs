// A labelled contact sheet of stills.
//
//   node tools/sheet.mjs out.png [--cols 3] [--cell 640] a.png b.png ... (files or folders)
import { readFile, readdir, stat, writeFile } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import { launchBrowser } from './browser.mjs'

const args = process.argv.slice(2)
const option = (name, fallback) => {
  const i = args.indexOf('--' + name)
  return i < 0 ? fallback : Number(args.splice(i, 2)[1])
}
const cols = option('cols', 3),
  cell = option('cell', 640)
const [out, ...inputs] = args
const files = []
for (const path of inputs)
  if ((await stat(path)).isDirectory())
    files.push(...(await readdir(path)).filter(f => /\.(png|webp|jpg)$/.test(f)).sort().map(f => join(path, f)))
  else files.push(path)
/** Images to a page: more than this go on to out-2.png and so on. */
const PAGE = Math.ceil(36 / cols) * cols
const pages = Math.ceil(files.length / PAGE)
const browser = await launchBrowser()
try {
  const page = await browser.newPage()
  for (let n = 0; n < pages; n++) {
    const these = files.slice(n * PAGE, (n + 1) * PAGE)
    await page.evaluate(
      ({ count, cols, cell }) => {
        const tall = Math.round((cell * 9) / 16)
        const canvas = (window.sheet = document.createElement('canvas'))
        canvas.width = cols * cell
        canvas.height = Math.ceil(count / cols) * tall
        const c = canvas.getContext('2d')
        c.fillStyle = '#000'
        c.fillRect(0, 0, canvas.width, canvas.height)
      },
      { count: these.length, cols, cell },
    )
    // One at a time: all of a large set in one message is more than the browser will take.
    for (const [i, file] of these.entries()) {
      const image = {
        name: basename(file),
        src: `data:image/${extname(file).slice(1).replace('jpg', 'jpeg')};base64,` + (await readFile(file)).toString('base64'),
      }
      await page.evaluate(
        async ({ name, src, i, cols, cell }) => {
          const img = new Image()
          img.src = src
          await img.decode()
          const tall = Math.round((cell * 9) / 16)
          const x = (i % cols) * cell,
            y = Math.floor(i / cols) * tall
          const k = Math.min(cell / img.width, tall / img.height)
          const c = window.sheet.getContext('2d')
          c.font = '16px sans-serif'
          c.drawImage(img, x, y, img.width * k, img.height * k)
          c.fillStyle = '#000c'
          c.fillRect(x, y, c.measureText(name).width + 12, 22)
          c.fillStyle = '#ff0'
          c.fillText(name, x + 6, y + 16)
        },
        { ...image, i, cols, cell },
      )
    }
    const png = await page.evaluate(() => window.sheet.toDataURL('image/png').split(',')[1])
    const to = n ? out.replace(/(\.\w+)?$/, `-${n + 1}$1`) : out
    await writeFile(to, Buffer.from(png, 'base64'))
    console.log(to, these.length, 'images')
  }
} finally {
  await browser.close()
}
