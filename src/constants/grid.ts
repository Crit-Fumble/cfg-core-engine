import type { Facing, Vec } from '../models/grid.ts'

/** The eight squares beside a square: the four sides first, then the four corners. */
export const NEIGHBORS: readonly Vec[] = [
  { x: 0, y: -1 }, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: -1, y: 0 },
  { x: 1, y: -1 }, { x: 1, y: 1 }, { x: -1, y: 1 }, { x: -1, y: -1 },
]

/** The eight facings by name, in facing order. */
export const FACING_NAMES = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'] as const

export const NORTH: Facing = 0
