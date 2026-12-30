/*
 * The orbital ring itself, in the world: its centre, the two directions that span its plane and
 * the axis it turns about. It passes under the course and climbs away to the north-east, so that
 * its far side, the hub and the spokes stand in the sky ahead for most of the lap.
 */
import * as T from 'three'

/** Metres from the hub to the middle of the hull. Matches RADIUS in the kit. */
export const RADIUS = 2600
/** Where the ring runs under the course. */
const UNDER = new T.Vector3(470, -500, -140)
const azimuth = Math.PI / 4,
  climb = 0.42
/** From the point under the course toward the hub. */
export const TOWARD = new T.Vector3(Math.sin(azimuth) * Math.cos(climb), Math.sin(climb), -Math.cos(azimuth) * Math.cos(climb))
/** Along the ring where it passes under the course, rolled so that one arm climbs high. */
const roll = 0.45
export const ALONG = new T.Vector3(Math.cos(azimuth) * Math.cos(roll), Math.sin(roll), Math.sin(azimuth) * Math.cos(roll))
ALONG.addScaledVector(TOWARD, -ALONG.dot(TOWARD)).normalize()
/** The ring's axis, uppermost. */
export const AXIS = new T.Vector3().crossVectors(ALONG, TOWARD).normalize()
export const HUB = UNDER.clone().addScaledVector(TOWARD, RADIUS)

/** The point of the ring `angle` radians round from under the course, its tangent and the way in. */
export function around(angle: number) {
  const inward = TOWARD.clone()
    .multiplyScalar(Math.cos(angle))
    .addScaledVector(ALONG, -Math.sin(angle))
  const along = ALONG.clone()
    .multiplyScalar(Math.cos(angle))
    .addScaledVector(TOWARD, Math.sin(angle))
  return { at: HUB.clone().addScaledVector(inward, -RADIUS), along, inward }
}
