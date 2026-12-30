/*
 * The near sun for this world's own materials. A material built before the first cascade is drawn
 * takes its own copy of the blank map's uniform (three copies the holder, not only the texture),
 * so it never sees the real one and reads everything within reach of the cascades as shaded.
 * Handing it the engine's own holder at compile time lets the sun in. Harmless where the engine
 * already does so: delete this file when it does.
 */
import type * as T from 'three'
import { nearShadow } from '../../cascades.ts'
import { patch } from '../../shading.ts'

export function sunlit<M extends T.Material>(material: M) {
  patch(material, 'near sun', shader => {
    shader.uniforms.cascadeMap = nearShadow.cascadeMap
  })
  return material
}
