/**
 * The camera's view of the stage as plain numbers (utils/view.ts does its arithmetic). One unit is
 * one cell; x runs east, z south, y up.
 */
export type Ground = { x: number; z: number }
export type Point = { x: number; y: number; z: number }
export type Area = { minX: number; minZ: number; maxX: number; maxZ: number }

/** What a view is framed around: the character it follows, with how high it is above the floor, and the area the player can see. */
export type Frame = { anchor: Ground & { y?: number }; eyeHeight: number; viewable: Area }

export type View = {
  /** The compass direction the camera faces, in radians: 0 is north, a quarter turn clockwise is east. */
  heading: number
  /** Third person: how far below the horizon the camera looks down at the character, in radians. */
  tilt: number
  /** First person: how far above the horizon the character looks, in radians; negative looks down. */
  gaze: number
  /** How far the camera sits behind the character's eyes, in cells. 0 is first person. */
  distance: number
  /** Third person: how far the looked-at point has been panned from the character. */
  pan: Ground
}
