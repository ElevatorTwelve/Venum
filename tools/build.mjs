// Bundle the game into a small page and its data chunks. Nothing is fetched from a network:
// the page adds data/<name>.js as a script when it needs one, which works straight off the disk.
import { build } from 'esbuild'
import { copyFile, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { gzipSync } from 'node:zlib'

const frames = process.argv.includes('--frames')
const dev = process.argv.includes('--watch')
const release = process.argv.includes('--release')
/** For profiling: keep names in the bundle. */
const readable = dev || process.argv.includes('--readable')

/** GitHub refuses files of 100 MB; a chunk near this wants splitting long before. */
const CHUNK_LIMIT = 80 * 1048576

const exists = path => stat(path).then(() => true, () => false)
const list = async dir => ((await exists(dir)) ? (await readdir(dir)).sort() : [])

/** Every chunk as { name: { file in the chunk: path on disk } }. */
async function manifest() {
  const tex = await list('assets/tex')
  const core = { 'kit.glb': 'assets/kit.glb', 'surface.png': 'assets/surface.png' }
  for (const f of tex) if (f.startsWith('surf_')) core[f] = 'assets/tex/' + f
  const packs = { core }
  for (const glb of await list('assets/ships')) {
    if (!glb.endsWith('.glb')) continue
    const hull = glb.slice(0, -4)
    const pack = (packs['ship-' + hull] = { 'model.glb': 'assets/ships/' + glb })
    for (const f of tex) if (f.startsWith(hull + '_')) pack[f.slice(hull.length + 1)] = 'assets/tex/' + f
    if (await exists(`assets/ships/${hull}.json`)) pack['marks.json'] = `assets/ships/${hull}.json`
  }
  // A world has a chunk once it has a model or textures of its own.
  const worlds = new Set([
    ...(await list('assets/worlds')).filter(f => f.endsWith('.glb')).map(f => f.slice(0, -4)),
    ...tex.filter(f => !f.includes('.')),
  ])
  for (const key of [...worlds].sort()) {
    const pack = {}
    if (await exists(`assets/worlds/${key}.glb`)) pack['model.glb'] = `assets/worlds/${key}.glb`
    for (const f of await list('assets/tex/' + key)) pack[f] = `assets/tex/${key}/${f}`
    packs['world-' + key] = pack
  }
  return packs
}

/** Write data/<name>.js under `root`, and remove chunks of earlier builds. Returns their sizes. */
async function writePacks(root) {
  const dir = join(root, 'data')
  await mkdir(dir, { recursive: true })
  const sizes = {}
  for (const [name, files] of Object.entries(await manifest())) {
    const entries = await Promise.all(
      Object.entries(files).map(async ([file, path]) => {
        const data = await readFile(path)
        return [file, (file.endsWith('.glb') ? gzipSync(data, { level: 9 }) : data).toString('base64')]
      }),
    )
    const text = `venumPack(${JSON.stringify(name)},${JSON.stringify(Object.fromEntries(entries))})\n`
    if (text.length > CHUNK_LIMIT) throw Error(`data/${name}.js is ${(text.length / 1048576).toFixed(0)} MiB. Split it.`)
    await writeFile(join(dir, name + '.js'), text)
    sizes[name] = text.length
  }
  for (const f of await readdir(dir)) if (f.endsWith('.js') && !(f.slice(0, -3) in sizes)) await rm(join(dir, f))
  return sizes
}

async function bundle() {
  const out = frames ? 'artifacts' : 'dist'
  const sizes = await writePacks(out)
  // The soundtrack's AudioWorklet module travels inside the page as a string.
  const worklet = await build({
    entryPoints: ['src/music/worklet.mjs'],
    bundle: true,
    format: 'iife',
    target: 'es2022',
    minify: !readable,
    write: false,
  })
  const { outputFiles } = await build({
    entryPoints: [frames ? 'tools/frames.ts' : 'src/main.ts'],
    outdir: 'dist',
    platform: 'browser',
    bundle: true,
    format: 'iife',
    target: 'es2022',
    minify: !readable,
    write: false,
    legalComments: 'inline',
    define: {
      __PACKS__: JSON.stringify(sizes),
      __RACK_WORKLET__: JSON.stringify(worklet.outputFiles[0].text),
    },
    loader: { '.webp': 'dataurl', '.woff2': 'dataurl', '.png': 'dataurl' },
  })
  const js = outputFiles.find(f => f.path.endsWith('.js')).text.replace(/<\/script/gi, '<\\/script')
  const css = outputFiles.find(f => f.path.endsWith('.css'))?.text ?? ''
  const notices = await Promise.all(
    [
      'LICENSE',
      'node_modules/three/LICENSE',
      'assets/Barlow-OFL.txt',
      'assets/BarlowCondensed-OFL.txt',
      'assets/Play-OFL.txt',
    ].map(path => readFile(path, 'utf8')),
  )
  const page = (await readFile('src/index.html', 'utf8'))
    .replace('<!--STYLE-->', () => '<style>' + css + '</style>')
    .replace('<!--GAME-->', () => '<script>' + js + '</script>')
    .replace(
      '<!--LICENSES-->',
      () => '<script type="text/plain" id="licenses">\n' + notices.join('\n') + '\n</script>',
    )
  const target = join(out, frames ? 'frames.html' : 'index.html')
  await writeFile(target, page)
  if (release && !frames) {
    // The playable set at the root: venum_launch.html and the data folder beside it.
    await mkdir('data', { recursive: true })
    for (const name of Object.keys(sizes)) await copyFile(join(out, 'data', name + '.js'), join('data', name + '.js'))
    for (const f of await readdir('data')) if (f.endsWith('.js') && !(f.slice(0, -3) in sizes)) await rm(join('data', f))
    await copyFile(target, 'venum_launch.html')
  }
  const mib = n => (n / 1048576).toFixed(2) + ' MiB'
  console.log('Open ' + target + ' • ' + mib(Buffer.byteLength(page)))
  for (const [name, size] of Object.entries(sizes)) console.log('  data/' + name + '.js ' + mib(size))
}
// Poll this small tree instead of keeping OS-specific recursive watchers open.
// Serial rebuilds also prevent a slow write from overwriting a newer bundle.
async function snapshot() {
  const files = ['LICENSE']
  for (const root of ['src', 'assets']) {
    const paths = await readdir(root, { recursive: true })
    files.push(...paths.map(path => join(root, path)))
  }
  const entries = await Promise.all(
    files.sort().map(async path => {
      const info = await stat(path).catch(() => null)
      return [path, info?.mtimeMs, info?.size]
    }),
  )
  return JSON.stringify(entries)
}

if (dev) {
  let previous
  for (;;) {
    const current = await snapshot()
    if (current !== previous) {
      previous = current
      await bundle().catch(console.error)
    }
    await delay(400)
  }
} else await bundle()
