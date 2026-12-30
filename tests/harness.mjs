import { mkdir } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { launchBrowser } from '../tools/browser.mjs'

export async function session(width, height, settings = {}) {
  await mkdir('artifacts', { recursive: true })
  const browser = await launchBrowser()
  const page = await browser.newPage({
    viewport: { width, height },
    acceptDownloads: true,
    offline: true,
    ...settings,
  })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', msg => {
    if (msg.type() === 'error') errors.push(msg.text())
  })
  page.on('request', req => {
    if (!/^(file|data|blob):/.test(req.url())) errors.push(req.url())
  })
  page.setDefaultTimeout(60000)
  const open = () => page.goto(pathToFileURL(resolve(process.env.VENUM_PAGE || 'dist/index.html')).href)
  const sel = (name, v) =>
    page.locator('[data-action="' + name + '"]' + (v === undefined ? '' : '[data-value="' + v + '"]')).first()
  const click = (name, v) => sel(name, v).click()
  const screen = name => page.locator('body[data-screen="' + name + '"]').waitFor()
  const snap = id => page.screenshot({ path: 'artifacts/' + id + '.png' })
  const key = k => page.keyboard.press(k)
  const read = s => page.locator(s).first().innerText()
  const balance = async () => parseInt((await read('.bank')).replaceAll(',', ''))
  return { browser, page, open, errors, sel, click, screen, snap, key, read, balance }
}
