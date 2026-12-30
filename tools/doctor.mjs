// Confirm that the built game is whole and that a browser can run it: every data file the page
// expects is beside it, WebGL 2 works, no page errors, nothing fetched from a network.
import { readFile, stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { session } from '../tests/harness.mjs'

const s = await session(1280, 720)
let failed = false
const report = (ok, label, detail = '') => {
  failed ||= !ok
  console.log((ok ? 'ok    ' : 'FAIL  ') + label + (detail ? ' • ' + detail : ''))
}
// Listen to what reaches the speakers, and to what the audio worklet reports.
await s.page.addInitScript(() => {
  const connect = AudioNode.prototype.connect
  AudioNode.prototype.connect = function (to, ...rest) {
    if (to === this.context.destination) connect.call(this, (window.ear = this.context.createAnalyser()))
    return connect.call(this, to, ...rest)
  }
  const Worklet = window.AudioWorkletNode
  window.AudioWorkletNode = class extends Worklet {
    constructor(...args) {
      super(...args)
      this.port.addEventListener('message', e => (window.rack = e.data))
    }
  }
})
// The loudest moment of two seconds: a sparse song has rests longer than one reading.
const heard = () =>
  s.page.evaluate(async () => {
    const x = new Float32Array(window.ear.fftSize)
    let loudest = 0
    for (let i = 0; i < 40; i++) {
      window.ear.getFloatTimeDomainData(x)
      loudest = Math.max(loudest, Math.sqrt(x.reduce((sum, v) => sum + v * v, 0) / x.length))
      await new Promise(next => setTimeout(next, 50))
    }
    return loudest
  })
// Wait for the worklet to report that it is playing the song whose id ends like this.
const playing = async name => {
  await s.page.waitForFunction(n => window.rack?.song?.endsWith(n) && window.rack.position > 0, name)
  const rms = await heard()
  const load = await s.page.evaluate(() => window.rack.load)
  return { rms, load }
}
try {
  const page = process.env.VENUM_PAGE || 'dist/index.html'
  // The build writes each chunk's size into the page.
  const list = (await readFile(page, 'utf8')).match(/\{"?core"?:\d+[^}]*\}/)?.[0] ?? ''
  const chunks = [...list.matchAll(/"?([\w-]+)"?:(\d+)/g)]
  const bad = []
  for (const [, name, size] of chunks) {
    const file = join(dirname(page), 'data', name + '.js')
    const found = await stat(file).then(i => i.size, () => -1)
    if (found !== Number(size)) bad.push(file + (found < 0 ? ' is missing' : ' is not the file this page was built with'))
  }
  report(chunks.length > 3 && !bad.length, 'every data file is beside the page and whole', bad.join(', ') || chunks.length + ' files')
  await s.open()
  await s.screen('home')
  report(true, 'the game page opens and shows the home screen')
  report(await s.page.evaluate(() => !window.ear), 'no audio before a key or a click')
  await s.page.mouse.click(5, 5)
  const menu = await playing('race-tron')
  report(menu.rms > 0.005, 'the menu track plays in the audio worklet', `RMS ${menu.rms.toFixed(3)}`)
  const gl = await s.page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2')
    if (!gl) return null
    const info = gl.getExtension('WEBGL_debug_renderer_info')
    return {
      renderer: info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : 'unknown',
      float: !!gl.getExtension('EXT_color_buffer_float'),
    }
  })
  report(!!gl, 'WebGL 2 is available', gl?.renderer)
  // Bloom and the HDR path need float targets. Without them the game uses the light path.
  if (gl) console.log((gl.float ? 'ok    ' : 'note  ') + 'HDR render targets' + (gl.float ? '' : ' are missing'))
  // The home screen loads no models and compiles no shaders. Only a race proves those work.
  await s.click('quick')
  await s.click('start')
  await s.page.locator('body[data-screen="intro"], body[data-screen="racing"]').waitFor()
  await s.key('Enter')
  await s.screen('racing')
  const frames = await s.page.evaluate(
    () =>
      new Promise(done => {
        let n = 0
        const end = performance.now() + 3000
        const tick = () => (++n, performance.now() < end ? requestAnimationFrame(tick) : done(n))
        requestAnimationFrame(tick)
      }),
  )
  report(frames > 3, 'a race loads and draws', frames + ' frames in 3 s')
  const race = await playing('pit-lane-acid')
  report(
    race.rms > 0.005,
    "the circuit's track plays",
    `RMS ${race.rms.toFixed(3)}, audio thread ${(race.load * 100).toFixed(0)}% busy`,
  )
  const remote = s.errors.filter(e => /^\w+:\/\//.test(e))
  report(!remote.length, 'the page asks the network for nothing', remote.join(', '))
  const errors = s.errors.filter(e => !remote.includes(e))
  report(!errors.length, 'the page reports no errors', errors.join(' | '))
} catch (e) {
  report(false, 'the browser session', e.message)
} finally {
  await s.browser.close()
}
console.log('note  this used the Chromium that Playwright installed, not your default browser')
process.exit(failed ? 1 : 0)
