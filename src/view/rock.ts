import * as T from 'three'
import type { Theme } from './theme.ts'

export type Random = () => number

/** Weathered column / peak profiles. Each instance has a different scale and rotation. */
export function formation(random: Random, rock: Theme['rock'], peak: boolean) {
  const positions: number[] = [],
    colors: number[] = [],
    uvs: number[] = [],
    indices: number[] = []
  const ring = 18
  const ages = peak ? 9 : 14
  const profile = Array.from({ length: ring }, () => 0.72 + 0.28 * random())
  const color = new T.Color()
  const bottom = new T.Color(rock.bottom)
  const top = new T.Color(rock.top)
  for (let i = 0; i <= ages; i++) {
    const t = i / ages
    const erode = peak ? Math.pow(1 - t, 0.73) : 1 - 0.26 * t - (i === ages ? 0.42 : 0)
    const value = 0.56 + random() * 0.41
    const bend = t * t * (peak ? 0.29 : 0.14)
    for (let j = 0; j <= ring; j++) {
      const angle = (Math.PI * 2 * j) / ring
      const width = erode * profile[j % ring] * (0.85 + 0.15 * random())
      if (j === ring) {
        const first = i * (ring + 1) * 3
        positions.push(positions[first], positions[first + 1], positions[first + 2])
      } else
        positions.push(
          Math.cos(angle) * width + bend,
          t + (i < ages ? ((random() - 0.5) / ages) * 0.52 : 0),
          Math.sin(angle) * width,
        )
      uvs.push(j / ring, t)
      color.copy(bottom).lerp(top, Math.max(0, Math.min(1, t * rock.lift + random() * 0.19 - 0.15)))
      color.multiplyScalar(value * (0.8 + random() * 0.2))
      colors.push(color.r, color.g, color.b)
      if (j === ring) continue
      const k = i * (ring + 1) + j
      const b = k + 1
      if (i) indices.push(k - ring - 1, k, b, b, b - ring - 1, k - ring - 1)
      if (i === ages && !peak && j > 0 && j < ring - 1) indices.push(i * (ring + 1), b, k)
    }
  }
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  geo.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  geo.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  // The low setting can skip intermediate strata on distant formations.
  // Reuse the existing vertices so the summit and base remain in place.
  const coarse: number[] = []
  const stride = ring + 1
  for (let base = 0; base < ages; base += 3) {
    const upper = Math.min(base + 3, ages)
    for (let j = 0; j < ring; j += 2) {
      const a = base * stride + j
      const b = upper * stride + j
      coarse.push(a, b, b + 2, b + 2, a + 2, a)
      if (!peak && upper === ages && j >= 2 && j < ring - 2) coarse.push(ages * stride, b + 2, b)
    }
  }
  geo.userData.coarse = coarse
  return geo
}
