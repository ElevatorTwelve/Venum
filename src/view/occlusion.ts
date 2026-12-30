/*
 * Which scenery hides which. Occluders are upright cylinders that lie wholly inside solid,
 * ground-standing geometry: the city towers. (Rock columns are too ragged and tapered: what
 * fits inside them hides next to nothing.) A horizon is swept outward
 * from the viewpoint in azimuth bins; a target is hidden when every bin it covers already
 * rises above its highest point. Occluders are shrunk by `slack`, so one sweep stays valid
 * for every viewpoint within that distance of where it was made.
 */
import * as T from 'three'

/** A solid cylinder in the unit space of an instanced mesh, from below the ground to `top`. */
export type Occluder = { x: number; z: number; r: number; top: number }
/** Bounding cylinder of something that may be hidden. */
export type Target = { x: number; z: number; r: number; top: number; hidden: boolean }

const BINS = 1024
const STEP = (Math.PI * 2) / BINS

/**
 * Occluders all reach down to the ground, so of those that share a footprint, as the blocks of
 * a stacked tower do, only the tallest hides anything.
 */
export function tallest(list: Occluder[]) {
  const by = new Map<string, Occluder>()
  for (const o of list) {
    const key = [o.x, o.z, o.r].map(v => Math.round(v * 10)).join()
    const other = by.get(key)
    if (!other || other.top < o.top) by.set(key, o)
  }
  return [...by.values()]
}

/** World cylinders of one instance. Tilted instances occlude nothing. */
export function place(local: Occluder[], m: T.Matrix4, out: Occluder[]) {
  const e = m.elements
  if (Math.abs(e[1]) + Math.abs(e[4]) + Math.abs(e[6]) + Math.abs(e[9]) > 1e-4) return
  const across = Math.min(Math.hypot(e[0], e[2]), Math.hypot(e[8], e[10]))
  const at = new T.Vector3()
  for (const o of local) {
    at.set(o.x, o.top, o.z).applyMatrix4(m)
    out.push({ x: at.x, z: at.z, r: o.r * across, top: at.y })
  }
}

export class Horizon {
  private occluders: Occluder[]
  private targets: Target[]
  private bins = new Float32Array(BINS)
  private near: Float32Array
  private far: Float32Array
  private half: Float32Array
  private slope: Float32Array
  private order: number[]
  private queue: number[] = []
  private from = new T.Vector3(Infinity, 0, 0)
  private last = new T.Vector3()
  private floor: number
  readonly slack: number

  constructor(occluders: Occluder[], targets: Target[], floor: number, slack = 4) {
    this.occluders = occluders
    this.targets = targets
    this.floor = floor
    this.slack = slack
    this.near = new Float32Array(targets.length)
    this.far = new Float32Array(occluders.length)
    this.half = new Float32Array(occluders.length)
    this.slope = new Float32Array(occluders.length)
    this.order = targets.map((_, i) => i)
  }

  /**
   * Mark the targets that are hidden from around `eye`. False while the old marks still hold.
   * A caller that shares its frames between horizons passes `turn` false for the ones that
   * should wait: they sweep then only if their marks no longer hold. On its turn a horizon
   * sweeps early, so as not to go stale while waiting for the next one.
   */
  update(eye: T.Vector3, turn?: boolean) {
    // How far the eye moves in a call, which a horizon on its turn keeps in hand twice over.
    const step = turn ? eye.distanceTo(this.last) : 0
    this.last.copy(eye)
    if (eye.distanceTo(this.from) + Math.min(2 * step, this.slack * 0.75) <= this.slack) return false
    this.from.copy(eye)
    const { occluders, targets, bins, near, far, half, slope, queue, slack } = this
    // Below the ground nothing stands on anything.
    if (eye.y <= this.floor) {
      for (const t of targets) t.hidden = false
      return true
    }
    queue.length = 0
    for (let i = 0; i < occluders.length; i++) {
      const o = occluders[i]
      const d = Math.hypot(o.x - eye.x, o.z - eye.z),
        r = o.r - slack
      if (r <= 1 || d <= o.r + 1) continue
      // Where the sight lines at the edge of the cylinder touch it.
      const touch = Math.sqrt(d * d - r * r)
      far[i] = d + r
      half[i] = Math.asin(r / d)
      slope[i] = (o.top - slack - eye.y) / touch
      queue.push(i)
    }
    queue.sort((a, b) => far[a] - far[b])
    for (let i = 0; i < targets.length; i++) {
      const t = targets[i]
      near[i] = Math.hypot(t.x - eye.x, t.z - eye.z) - t.r
    }
    this.order.sort((a, b) => near[a] - near[b])
    bins.fill(-Infinity)
    let next = 0
    for (const i of this.order) {
      const t = targets[i]
      t.hidden = false
      const d = near[i] + t.r
      if (near[i] <= 1) continue
      for (; next < queue.length && far[queue[next]] <= near[i]; next++) {
        const k = queue[next],
          o = occluders[k]
        const angle = Math.atan2(o.z - eye.z, o.x - eye.x)
        // Only bins the cylinder covers completely.
        const first = Math.ceil((angle - half[k]) / STEP),
          last = Math.floor((angle + half[k]) / STEP)
        for (let b = first; b < last; b++) {
          const cell = b & (BINS - 1)
          if (slope[k] > bins[cell]) bins[cell] = slope[k]
        }
      }
      const rise = t.top - eye.y
      const steep = rise / (rise >= 0 ? near[i] : d + t.r)
      const angle = Math.atan2(t.z - eye.z, t.x - eye.x),
        spread = Math.asin(Math.min(1, t.r / d))
      const last = Math.floor((angle + spread) / STEP)
      let b = Math.floor((angle - spread) / STEP)
      while (b <= last && bins[b & (BINS - 1)] > steep) b++
      t.hidden = b > last
    }
    return true
  }
}
