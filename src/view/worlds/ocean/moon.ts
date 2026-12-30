/* The one light: a low moon north of the course, behind the leviathan's head from the grid. */
export const AZIMUTH = 0.27
export const ELEVATION = 0.24
export const TO_MOON: [number, number, number] = [
  Math.sin(AZIMUTH) * Math.cos(ELEVATION),
  Math.sin(ELEVATION),
  -Math.cos(AZIMUTH) * Math.cos(ELEVATION),
]
/** Linear colour of its light. */
export const MOON: [number, number, number] = [0.5, 0.72, 0.82]
/** Still water, in metres of world height: the lowest road is at 2. */
export const SEA = -4.5
/** Warm sodium, the one colour of man-made light. */
export const SODIUM = 0xff9a34
