export const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x))
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t
export const wrap = (x: number, length: number) => x - Math.floor(x / length) * length
export const ease = (current: number, target: number, rate: number, dt: number) =>
  lerp(current, target, 1 - Math.exp(-rate * dt))

// Small deterministic generator so replays and simulator tests don't depend on Math.random.
export function randomSource(seed: number) {
  let x = seed | 0
  return () => {
    x = (Math.imul(x, 1664525) + 1013904223) | 0
    return (x >>> 0) / 4294967296
  }
}

export function formatTime(seconds: number) {
  if (!Number.isFinite(seconds) || seconds <= 0) return '–:––.–––'
  const ms = Math.round(seconds * 1000)
  return (
    Math.floor(ms / 60000) +
    ':' +
    String(Math.floor(ms / 1000) % 60).padStart(2, '0') +
    '.' +
    String(ms % 1000).padStart(3, '0')
  )
}

export function ordinal(n: number) {
  return n + (['th', 'st', 'nd', 'rd'][n] ?? 'th')
}
