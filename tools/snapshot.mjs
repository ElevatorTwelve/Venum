import { launchBrowser } from './browser.mjs'
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
const b = await launchBrowser()
const [width, height] = (process.env.SIZE || '1152x648').split('x').map(Number)
const page = await b.newPage({ viewport: { width, height }, offline: true })
page.on('console', msg => console.log(msg.type(), msg.text().slice(0, 20000)))
page.on('pageerror', e => console.log(e.stack))
await mkdir('artifacts', { recursive: true })
try {
  for (const arg of process.argv.slice(2)) {
    // name:query. Set SIZE=WxH for another viewport.
    const [filename, url] = arg.split(':')
    console.time(filename)
    await page.goto(pathToFileURL(resolve('artifacts/frames.html')).href + '?' + url, { waitUntil: 'load' })
    await page.waitForSelector('body[data-ready=true]', { timeout: Number(process.env.WAIT || 40000) })
    await page.screenshot({ path: 'artifacts/' + filename + '.png', fullPage: true })
    console.timeEnd(filename)
  }
} finally {
  await b.close()
}
