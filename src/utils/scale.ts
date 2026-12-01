import { FEET_PER_MILE, SCALE_ORDER, SCALES } from '../constants/scale.ts'
import type { Scale, ScaleId, SceneGrid } from '../models/scale.ts'

/** How far so many cells are, in feet up to a mile and in miles from there. */
export function lengthText(cells: number, grid: SceneGrid): string {
  const feet = cells * cellFeet(grid)
  return feet >= FEET_PER_MILE ? `${Number((feet / FEET_PER_MILE).toFixed(1))} mi` : `${feet} ft`
}

/** A distance in cells as a player reads it: the cells, and how far that is. */
export function distanceText(cells: number, grid: SceneGrid): string {
  const cell = grid.type === 'hex' ? (cells === 1 ? 'hex' : 'hexes') : cells === 1 ? 'square' : 'squares'
  return `${cells} ${cell}, ${lengthText(cells, grid)}`
}

/** The grid of its world's layout, Base Tiles: 5-foot squares. */
export const BASE_GRID: SceneGrid = { type: 'square', distance: 5, units: 'ft' }

/** How many of its world's Base Tiles, 5-foot squares, one of a grid's cells is across. */
export const basesAcross = (grid: SceneGrid): number => cellFeet(grid) / SCALES.personal.feetPerCell

/** The feet across one of a grid's cells. */
export const cellFeet = (grid: SceneGrid): number => grid.distance * (grid.units === 'mi' ? FEET_PER_MILE : 1)

/** How many miles a cell is on a map travelers cross at a travel pace, one of cells a mile across or more; null for any other. */
export const travelMiles = (grid: SceneGrid): number | null => (cellFeet(grid) >= FEET_PER_MILE ? cellFeet(grid) / FEET_PER_MILE : null)

/** A scale's grid. */
export const gridOf = (scale: Scale): SceneGrid => {
  const miles = scale.feetPerCell >= FEET_PER_MILE
  return { type: scale.grid, distance: miles ? scale.feetPerCell / FEET_PER_MILE : scale.feetPerCell, units: miles ? 'mi' : 'ft' }
}

/** The scale whose grid a scene's grid is, if one is; null for a grid of its own. */
export const scaleOf = (grid: SceneGrid): ScaleId | null =>
  SCALE_ORDER.find(id => SCALES[id].grid === grid.type && SCALES[id].feetPerCell === cellFeet(grid)) ?? null

/**
 * Whether a scene lies in its world's layout of tiles, beside the scenes round it (utils/space.ts): one of 5-foot squares,
 * the layout's Base Tiles. A scene of any other grid stands on its own, reached by its ways.
 */
export const onLayout = (grid: SceneGrid): boolean => scaleOf(grid) === 'personal'
