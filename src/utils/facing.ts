/** Turning and stepping by facing. */
import { NORTH } from '../constants/grid.ts'
import type { Facing, Vec } from '../models/grid.ts'

/** One cell's step in each facing's direction. On a map, y grows southward. */
const STEPS: readonly Vec[] = [
  { x: 0, y: -1 }, { x: 1, y: -1 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }, { x: -1, y: 1 }, { x: -1, y: 0 }, { x: -1, y: -1 },
]
const EIGHTH_TURN = Math.PI / 4

export const isFacing = (value: unknown): value is Facing => Number.isInteger(value) && (value as number) >= 0 && (value as number) < STEPS.length

export const stepOf = (facing: Facing): Vec => STEPS[facing]!

/** The facing a number of eighth-turns clockwise of another; a negative number turns the other way. */
export const turned = (facing: Facing, eighths: number): Facing => ((((facing + eighths) % STEPS.length) + STEPS.length) % STEPS.length) as Facing

/** The facing nearest a compass heading in radians, where 0 is north and a quarter turn clockwise is east. */
export const facingNear = (heading: number): Facing => turned(NORTH, Math.round(heading / EIGHTH_TURN))

/** A facing as a compass heading in radians. */
export const headingOf = (facing: Facing): number => facing * EIGHTH_TURN

/** The way a step from one cell to a cell beside it faces, or null when the two are not one step apart. */
export function facingOfStep(from: Vec, to: Vec): Facing | null {
  const index = STEPS.findIndex(step => step.x === to.x - from.x && step.y === to.y - from.y)
  return index < 0 ? null : (index as Facing)
}
