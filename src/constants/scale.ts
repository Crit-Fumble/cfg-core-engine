/**
 * The scales a world is drawn at, a tile of each (constants/space.ts) a cell of its own scale. A
 * tile is TILES_ACROSS tiles of the scale below it across: 10 Base Tiles of 5 feet are a 50-foot
 * Super Tile, 10 of those a 500-foot Mega Tile, and 10 of those a Provincial Tile, a hex a mile
 * across. A mile is 5,280 feet (owner, 2026-11-27), so the ten Mega Tiles across a Provincial Tile
 * fall 280 feet short of it; a journey's time across miles is the Travel Pace table's.
 */
import type { Scale, ScaleId } from '../models/scale.ts'

/** How many tiles of the scale below a tile is across. */
export const TILES_ACROSS = 10

export const FEET_PER_MILE = 5280

export const SCALES = {
  personal: { id: 'personal', label: 'Personal Scale', grid: 'square', feetPerCell: 5, cellLabel: '5 ft', use: 'The base scale' },
  super: { id: 'super', label: 'Super Scale', grid: 'square', feetPerCell: 50, cellLabel: '50 ft', use: 'Regular vehicle combat' },
  mega: { id: 'mega', label: 'Mega Scale', grid: 'square', feetPerCell: 500, cellLabel: '500 ft', use: 'Large ship combat' },
  provincial: { id: 'provincial', label: 'Provincial Scale', grid: 'hex', feetPerCell: FEET_PER_MILE, cellLabel: '1 mi', use: null },
  national: { id: 'national', label: 'National Scale', grid: 'hex', feetPerCell: 6 * FEET_PER_MILE, cellLabel: '6 mi', use: null },
  continental: { id: 'continental', label: 'Continental Scale', grid: 'hex', feetPerCell: 60 * FEET_PER_MILE, cellLabel: '60 mi', use: null },
} as const satisfies Record<ScaleId, Scale>

/** Smallest cell first. */
export const SCALE_ORDER: readonly ScaleId[] = ['personal', 'super', 'mega', 'provincial', 'national', 'continental']
