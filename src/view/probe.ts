/*
 * What the hulls and canopies mirror: the city round the player, not round the start line.
 * One face of a small cube is drawn every other frame, then the set is filtered, so the
 * reflection slides past at the cost of a small extra view now and then.
 */
import * as T from 'three'

export class Probe {
  private cube = new T.WebGLCubeRenderTarget(128, { type: T.HalfFloatType })
  private camera = new T.CubeCamera(1, 420, this.cube)
  private pmrem: T.PMREMGenerator
  private filtered?: T.WebGLRenderTarget
  private step = 0

  constructor(renderer: T.WebGLRenderer) {
    this.pmrem = new T.PMREMGenerator(renderer)
    this.camera.coordinateSystem = renderer.coordinateSystem
    this.camera.updateCoordinateSystem()
  }

  get texture() {
    return this.filtered!.texture
  }

  /** Draw the next face from `at`, or filter once all six are in. `prepare` culls for a view. */
  update(renderer: T.WebGLRenderer, scene: T.Scene, at: T.Vector3, prepare?: (eye: T.PerspectiveCamera) => void) {
    if (this.step < 6) {
      // The whole cube is taken from one place.
      if (!this.step) {
        this.camera.position.copy(at)
        this.camera.updateMatrixWorld(true)
      }
      const eye = this.camera.children[this.step] as T.PerspectiveCamera
      prepare?.(eye)
      renderer.setRenderTarget(this.cube, this.step)
      renderer.render(scene, eye)
      renderer.setRenderTarget(null)
      this.step++
    } else {
      this.filtered = this.pmrem.fromCubemap(this.cube.texture, this.filtered as T.WebGLCubeRenderTarget)
      this.step = 0
    }
  }

  dispose() {
    this.cube.dispose()
    this.filtered?.dispose()
    this.pmrem.dispose()
  }
}
