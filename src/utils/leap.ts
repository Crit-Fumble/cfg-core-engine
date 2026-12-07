/**
 * A leap across a map of squares (owner, 2026-11-30: Foundry's Jump action, 5e's Long Jump): in a straight line from the square a
 * creature stands on to another, as far as the squares between them count for movement. It passes over what a step could not
 * cross, open air (a chasm) and things that fill a square, and over deep water, Difficult Terrain and clutter; a tile that blocks
 * (a wall) stops it, as does a diagonal past a filled corner where the game system's grid forbids one. It lands where the creature
 * fits. How far one may leap, what it costs and what landing does are the game system's.
 *
 * Squares only: a map of hexes is one travelers cross, where nobody leaps.
 */
import type { Vec } from '../types/grid.ts'
import type { GameMap } from '../types/map/map.ts'
import type { GridRules } from '../types/system/info.ts'
import { cellsOf, fitsOn } from './footprint.ts'
import { same, squares } from './grid.ts'
import { chasmAt, clutterAt, isOpen, tilesAt } from './map.ts'

/** How finely a leap's line is followed, in samples a square. */
const SAMPLES_PER_SQUARE = 8

/** Whether anyone leaps on a map: one of squares. */
export const leapsOn = (map: GameMap): boolean => map.grid.type === 'square'

/** Whether a leap passes over a cell: one on the map holding nothing that blocks, open air among them. */
function passesOver(map: GameMap, at: Vec): boolean {
  const row = map.rows[at.y]
  if (row === undefined || at.x < 0 || at.x >= row.length) return false
  return !(tilesAt(map, at) ?? []).some(tile => tile.blocks)
}

/** The squares a line from one square's middle to another's crosses, in order, its two ends left out; null where something stops it. */
function lineOver(map: GameMap, rules: Pick<GridRules, 'cutsCorners'>, from: Vec, to: Vec): Vec[] | null {
  const samples = squares(from, to) * SAMPLES_PER_SQUARE
  const over: Vec[] = []
  let here = from
  for (let i = 1; i <= samples; i++) {
    const t = i / samples
    const next = { x: Math.floor(from.x + 0.5 + (to.x - from.x) * t), y: Math.floor(from.y + 0.5 + (to.y - from.y) * t) }
    if (same(next, here)) continue
    if (!passesOver(map, next)) return null
    const diagonal = next.x !== here.x && next.y !== here.y
    if (diagonal && !rules.cutsCorners && !(passesOver(map, { x: next.x, y: here.y }) && passesOver(map, { x: here.x, y: next.y }))) return null
    if (!same(next, to)) over.push(next)
    here = next
  }
  return over
}

/**
 * The squares a creature `size` squares across passes over leaping from a square to another (each its space's north-west one),
 * every square of its space's line among them; null where something stops it, or where it would not fit, landing.
 */
export function leapOver(map: GameMap, rules: Pick<GridRules, 'cutsCorners'>, from: Vec, to: Vec, size = 1): Vec[] | null {
  if (!leapsOn(map) || same(from, to) || !fitsOn(map, { at: to, size })) return null
  if (cellsOf({ at: to, size }).some(cell => chasmAt(map, cell) > 0)) return null
  const landing = new Set(cellsOf({ at: to, size }).map(cell => `${cell.x},${cell.y}`))
  const over: Vec[] = []
  for (const offset of cellsOf({ at: { x: 0, y: 0 }, size })) {
    const line = lineOver(map, rules, { x: from.x + offset.x, y: from.y + offset.y }, { x: to.x + offset.x, y: to.y + offset.y })
    if (!line) return null
    over.push(...line.filter(cell => !landing.has(`${cell.x},${cell.y}`) && !over.some(each => same(each, cell))))
  }
  return over
}

/** Whether a square is a gap a leap may cross and a step may not: a chasm, or one a leap passes over that is not open. */
export const gapAt = (map: GameMap, at: Vec): boolean => passesOver(map, at) && (!isOpen(map, at) || chasmAt(map, at) > 0)

/** The first square a leap passes over that holds clutter or a prop, a low obstacle (5e's Long Jump); -1 for none. */
export const firstObstacle = (map: GameMap, over: readonly Vec[]): number => over.findIndex(cell => clutterAt(map, cell) > 0)

/**
 * The furthest square a creature leaps to in one direction (a square's step, `toward`), up to `most` squares away, that it may
 * leap to; null where there is none.
 */
export function furthestLeap(map: GameMap, rules: Pick<GridRules, 'cutsCorners'>, from: Vec, toward: Vec, most: number, size = 1): Vec | null {
  for (let squaresAway = most; squaresAway >= 1; squaresAway--) {
    const to = { x: from.x + toward.x * squaresAway, y: from.y + toward.y * squaresAway }
    if (leapOver(map, rules, from, to, size)) return to
  }
  return null
}
