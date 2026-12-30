import { chromium } from 'playwright'

// Keep SwiftShader confined to offline test sessions. These flags are never
// part of the packaged game. Single process is optional for restricted runners.
// VENUM_GPU=1 runs on the machine's own GPU instead, for judging looks and frame time.
export function launchBrowser() {
  const gpu = process.env.VENUM_GPU === '1'
  const args = gpu
    ? [
        '--use-angle=' + (process.platform === 'darwin' ? 'metal' : 'default'),
        '--enable-gpu',
        '--ignore-gpu-blocklist',
        '--enable-webgl-developer-extensions',
        // Frames stay locked to the display: unthrottled, they starve shader compilation and
        // a race takes a minute to load.
      ]
    : ['--enable-unsafe-swiftshader']
  if (process.env.VENUM_SINGLE_PROCESS === '1') args.push('--single-process', '--in-process-gpu')
  // The default headless shell has no GPU path; the full Chromium build does.
  return chromium.launch(gpu ? { args, channel: 'chromium' } : { args })
}
