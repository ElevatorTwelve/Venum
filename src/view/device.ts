import * as T from 'three'
import type { Options } from '../race/progress.ts'
import { TIERS, type TierName } from './tiers.ts'

export function createRenderer() {
  const renderer = new T.WebGLRenderer({
    canvas: document.querySelector<HTMLCanvasElement>('#scene')!,
    alpha: true,
    antialias: false,
    powerPreference: 'high-performance',
  })
  renderer.shadowMap.type = T.PCFShadowMap
  renderer.toneMapping = T.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.07
  renderer.setClearColor(0x000000, 0)
  return renderer
}

/** Whether the context is drawn by the processor, which the post chain is far too heavy for. */
export function software(renderer: T.WebGLRenderer) {
  const gl = renderer.getContext() as Partial<WebGL2RenderingContext>
  const info = gl.getExtension?.('WEBGL_debug_renderer_info')
  return !!info && /swiftshader|llvmpipe|software/i.test(String(gl.getParameter!(info.UNMASKED_RENDERER_WEBGL)))
}

/** The tier whose maps a race should be loaded with. */
export const textureTier = (quality: Options['quality']) =>
  TIERS[quality === 'Low' ? 'low' : quality === 'Medium' ? 'medium' : 'high']

const STEPS: TierName[] = ['high', 'medium', 'low']
/** Auto draws no more than this, whatever the tier allows: it starts where most machines hold 60. */
const AUTO_PIXELS = 2_000_000
/** Below this share of the resolution, Auto gives up a tier instead of more pixels. */
const FLOOR = 0.8

export class Resolution {
  private scale = 1
  private seconds = 0
  private frames = 0
  /** How many tiers Auto has stepped down. */
  private step = 0

  /** Size the drawing buffer and return the tier to draw with. */
  resize(renderer: T.WebGLRenderer, quality: Options['quality']): TierName {
    const w = innerWidth || 1,
      h = innerHeight || 1
    const auto = quality === 'Auto'
    const name = auto ? STEPS[this.step] : (quality.toLowerCase() as TierName)
    const tier = TIERS[name]
    const pixels = auto ? Math.min(AUTO_PIXELS, tier.pixels) * this.scale ** 2 : tier.pixels
    const scale = Math.min(
      devicePixelRatio,
      Math.sqrt(pixels / (w * h)),
      tier.scale,
      auto ? Math.max(0.52, 1.27 * this.scale) : 2,
    )
    const width = Math.max(1, Math.round(w * scale)),
      height = Math.max(1, Math.round(h * scale))
    if (renderer.domElement.width !== width || renderer.domElement.height !== height) {
      renderer.setSize(width, height, false)
    }
    return name
  }

  sample(dt: number) {
    this.seconds += dt
    this.frames++
    if (this.seconds < 1.3 && !(this.frames >= 4 && this.seconds / this.frames > 0.086)) return
    const fps = this.frames / this.seconds
    // Resolution gives way first and can recover. A tier once given up stays so until the next
    // grid, so that effects don't come and go during a race.
    if (fps < 20) this.scale = Math.max(0.41, this.scale - 0.34)
    else if (fps < 52) this.scale = Math.max(0.41, this.scale - 0.16)
    else if (fps > 58) this.scale = Math.min(1, this.scale + 0.07)
    if (this.scale < FLOOR && this.step < STEPS.length - 1) {
      this.step++
      this.scale = 1
    }
    this.seconds = this.frames = 0
  }
}
