/**
 * The camera's view of the stage as plain numbers: which way it faces, how steeply it looks
 * down, how far back it sits, and how far it has been panned from the character it follows.
 * Zoomed all the way in, the view is first person: the camera is the character's eyes.
 *
 * Pure arithmetic, with no three.js and no DOM: view-controls.ts turns input into these calls
 * and puts the camera where `pose` says. One unit is one cell; x runs east, z south, y up.
 */
import { FACING_NAMES } from '../constants/grid.ts'
import { facingNear } from './facing.ts'
import type { CompassPoint } from '../models/grid.ts'
import type { Frame, Point, View } from '../models/view.ts'

const DEGREES = Math.PI / 180
const FULL_TURN = 2 * Math.PI

/** Closer than this the camera would sit inside the character, so the view is first person instead. */
export const FIRST_PERSON_WITHIN = 0.5
export const FARTHEST = 40
/** One zoom step: half a cell close to the character, a share of the distance further out. */
const ZOOM_STEP_CELLS = 0.5
const ZOOM_STEP_SHARE = 0.2
/** A third-person camera stays above the ground and short of straight down, where "up" has no meaning. */
export const SHALLOWEST = 5 * DEGREES
export const STEEPEST = 85 * DEGREES
/** How far up or down first person can look. */
export const GAZE_LIMIT = 83 * DEGREES
const THIRD_PERSON_FIELD_OF_VIEW = 50
const FIRST_PERSON_FIELD_OF_VIEW = 78

export const START: View = { heading: 0, tilt: 42 * DEGREES, gaze: 0, distance: 8, pan: { x: 0, z: 0 } }

const clamp = (value: number, low: number, high: number): number => Math.min(Math.max(value, low), high)

export const isFirstPerson = (view: View): boolean => view.distance === 0

/** The compass point the camera faces. */
export const facing = (view: View): CompassPoint => FACING_NAMES[facingNear(view.heading)]

/**
 * Turn the camera clockwise by `clockwise` radians and raise where it looks by `up` radians. In
 * third person looking up means a shallower tilt; in first person it lifts the character's gaze.
 */
export function turn(view: View, clockwise: number, up: number): View {
  const heading = (((view.heading + clockwise) % FULL_TURN) + FULL_TURN) % FULL_TURN
  return isFirstPerson(view)
    ? { ...view, heading, gaze: clamp(view.gaze + up, -GAZE_LIMIT, GAZE_LIMIT) }
    : { ...view, heading, tilt: clamp(view.tilt - up, SHALLOWEST, STEEPEST) }
}

/**
 * Zoom by `steps`: negative moves in, positive out. Moving in closer than a character's own
 * width enters first person, on the character and looking level; moving out of first person
 * returns to third person at the tilt it had.
 */
export function zoom(view: View, steps: number): View {
  let distance = view.distance
  for (let step = 0; step < Math.abs(steps); step++) {
    distance += Math.sign(steps) * Math.max(ZOOM_STEP_CELLS, distance * ZOOM_STEP_SHARE)
  }
  if (distance < FIRST_PERSON_WITHIN) return isFirstPerson(view) ? view : { ...view, distance: 0, gaze: 0, pan: { x: 0, z: 0 } }
  return { ...view, distance: Math.min(distance, FARTHEST) }
}

/**
 * Slide the looked-at point across the ground, `right` and `forward` cells as the camera faces,
 * no further than the area the player can see. First person stays on the character.
 */
export function pan(view: View, right: number, forward: number, frame: Frame): View {
  if (isFirstPerson(view)) return view
  const { anchor, viewable } = frame
  const east = right * Math.cos(view.heading) + forward * Math.sin(view.heading)
  const south = right * Math.sin(view.heading) - forward * Math.cos(view.heading)
  return {
    ...view,
    pan: {
      x: clamp(anchor.x + view.pan.x + east, viewable.minX, viewable.maxX) - anchor.x,
      z: clamp(anchor.z + view.pan.z + south, viewable.minZ, viewable.maxZ) - anchor.z,
    },
  }
}

/** Bring the looked-at point back to the character. */
export const recenter = (view: View): View => (view.pan.x || view.pan.z ? { ...view, pan: { x: 0, z: 0 } } : view)

/** Where the camera stands, the point it looks at, and how wide it sees, in degrees. */
export function pose(view: View, frame: Frame): { position: Point; target: Point; fieldOfView: number } {
  const eyes = { x: frame.anchor.x, y: frame.eyeHeight + (frame.anchor.y ?? 0), z: frame.anchor.z }
  const north = -Math.cos(view.heading)
  const east = Math.sin(view.heading)
  if (isFirstPerson(view)) {
    const level = Math.cos(view.gaze)
    return {
      position: eyes,
      target: { x: eyes.x + east * level, y: eyes.y + Math.sin(view.gaze), z: eyes.z + north * level },
      fieldOfView: FIRST_PERSON_FIELD_OF_VIEW,
    }
  }
  const target = { x: eyes.x + view.pan.x, y: eyes.y, z: eyes.z + view.pan.z }
  const back = view.distance * Math.cos(view.tilt)
  return {
    position: { x: target.x - east * back, y: target.y + view.distance * Math.sin(view.tilt), z: target.z - north * back },
    target,
    fieldOfView: THIRD_PERSON_FIELD_OF_VIEW,
  }
}
