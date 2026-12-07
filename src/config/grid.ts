import type { CompassPoint, Facing, Vec } from '../types/grid.ts'
import type { EveryOf } from '../types/lists.ts'

/** The eight squares beside a square: the four sides first, then the four corners. */
export const NEIGHBORS: readonly Vec[] = [
  { x: 0, y: -1 }, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: -1, y: 0 },
  { x: 1, y: -1 }, { x: 1, y: 1 }, { x: -1, y: 1 }, { x: -1, y: -1 },
]

/** The eight facings by name, in facing order. */
const facingNames = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'] as const
export const FACING_NAMES: EveryOf<CompassPoint, typeof facingNames> = facingNames

export const NORTH: Facing = 0
