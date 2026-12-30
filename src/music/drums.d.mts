export const INSTRUMENTS: string[]
export const MACHINES: string[]
export function drumSound(
  machine: string,
  name: string,
  settings?: { tune?: number; decay?: number; drive?: number },
): Float32Array
