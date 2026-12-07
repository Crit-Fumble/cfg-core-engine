/**
 * Places and ways on a grid of squares. One square is one map tile; on a map, y grows southward.
 * A facing is one of the eight ways a character can face or step, counted in eighth-turns
 * clockwise from north: 0 is north, 2 east, 4 south, 6 west.
 */
export type Vec = { x: number; y: number }

/** A grid as movement sees it. */
export interface Terrain {
  readonly width: number
  readonly height: number
  /** Whether terrain alone lets a creature step one square, orthogonally or diagonally. */
  canStep(from: Vec, to: Vec): boolean
  /** Whether its cells are hexes, six beside each (utils/cells.ts); squares otherwise. */
  readonly hex?: boolean
}

/** A square a flood reached, what it cost to get there, and the square it was reached from. */
export type Reached = { at: Vec; cost: number; prev: string | null }

export type Facing = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7

/** Where a character stands and the way it faces. */
export type Standing = Vec & { facing: Facing }

export type CompassPoint = 'north' | 'north-east' | 'east' | 'south-east' | 'south' | 'south-west' | 'west' | 'north-west'
