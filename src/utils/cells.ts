/**
 * A scene's cells as its grid shapes them (owner, 2026-11-29: any grid): squares, eight beside each, a diagonal one step;
 * or hexes pointing north and south in rows, six beside each, every odd row shoved half a hex east (Foundry's odd-row hex
 * grid), a cell's (x, y) its column and row. Stepping, routes, distances and facings all read the grid through here.
 */
import { NEIGHBORS } from '../constants/grid.ts'
import type { Facing, Terrain, Vec } from '../models/grid.ts'
import type { SceneGrid } from '../models/scale.ts'
import { facingNear, facingOfStep, headingOf } from './facing.ts'
import { squares } from './grid.ts'
import { hexDistance } from './hex.ts'

const SQRT3_HALF = Math.sqrt(3) / 2
const odd = (row: number): boolean => ((row % 2) + 2) % 2 === 1

/** The six hexes beside a hex of an even row, and of an odd one, as offsets: east, west, then north and south of each. */
const EVEN_ROW: readonly Vec[] = [{ x: 1, y: 0 }, { x: -1, y: 0 }, { x: -1, y: -1 }, { x: 0, y: -1 }, { x: -1, y: 1 }, { x: 0, y: 1 }]
const ODD_ROW: readonly Vec[] = [{ x: 1, y: 0 }, { x: -1, y: 0 }, { x: 0, y: -1 }, { x: 1, y: -1 }, { x: 0, y: 1 }, { x: 1, y: 1 }]

/** The hexes beside a hex. */
export const hexesBeside = (at: Vec): Vec[] => (odd(at.y) ? ODD_ROW : EVEN_ROW).map(step => ({ x: at.x + step.x, y: at.y + step.y }))

/** How many hexes apart two hexes are. */
export const hexesApart = (a: Vec, b: Vec): number => {
  const axial = ({ x, y }: Vec) => ({ q: x - (y - (odd(y) ? 1 : 0)) / 2, r: y })
  return hexDistance(axial(a), axial(b))
}

/** How many cells apart two cells are on a grid: hexes, or squares with a diagonal counting as one. */
export const cellsApart = (grid: SceneGrid, a: Vec, b: Vec): number => (grid.type === 'hex' ? hexesApart(a, b) : squares(a, b))

/** The cells one step from a cell, by the terrain's grid. */
export const cellsBeside = (terrain: Pick<Terrain, 'hex'>, at: Vec): Vec[] =>
  (terrain.hex ? hexesBeside(at) : NEIGHBORS.map(step => ({ x: at.x + step.x, y: at.y + step.y })))

/** A cell's middle, a cell across: on hexes, an odd row's half a hex east, and the rows closer together. */
export const cellMiddle = (grid: SceneGrid, at: Vec): Vec =>
  (grid.type === 'hex' ? { x: at.x + (odd(at.y) ? 0.5 : 0), y: at.y * SQRT3_HALF } : at)

/** The way a step from one cell to one beside it faces, the nearest of the eight on hexes; null for cells not beside each other. */
export function facingOfCellStep(grid: SceneGrid, from: Vec, to: Vec): Facing | null {
  if (grid.type !== 'hex') return facingOfStep(from, to)
  if (hexesApart(from, to) !== 1) return null
  const [a, b] = [cellMiddle(grid, from), cellMiddle(grid, to)]
  return facingNear(Math.atan2(b.x - a.x, a.y - b.y))
}

const HEX: SceneGrid = { type: 'hex', distance: 1, units: 'mi' }

/**
 * The hexes beside a hex nearest a way of the eight, nearest first, the two within an eighth of a turn and a half of it: one
 * walking north on hexes pointing north and south goes north-east, or north-west where that is barred.
 */
export function hexesToward(from: Vec, facing: Facing): Vec[] {
  const heading = headingOf(facing)
  const off = (to: Vec): number => {
    const [a, b] = [cellMiddle(HEX, from), cellMiddle(HEX, to)]
    const turn = Math.abs(Math.atan2(b.x - a.x, a.y - b.y) - heading) % (2 * Math.PI)
    return Math.min(turn, 2 * Math.PI - turn)
  }
  return hexesBeside(from).sort((a, b) => off(a) - off(b)).slice(0, 2)
}
