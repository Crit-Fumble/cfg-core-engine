/**
 * Line of sight on a map's grid: a creature sees into a square when the straight line from the middle of the squares it
 * takes up, as a Foundry token's vision source is its middle (owner, 2026-11-28), to the middle of that square crosses no
 * square that blocks (a wall, solid rock) and stays on the map. Its own squares and the square looked at never block it. A
 * square is seen in part, as Foundry's fog follows the exact line of sight (owner, 2026-11-27), at points four by four over
 * it: each that a line from the eyes reaches unbroken. Light, cover and invisibility are not judged here.
 */
import type { Vec } from '../types/grid.ts'
import type { GameMap } from '../types/map/map.ts'
import type { Space } from '../types/footprint.ts'
import { centerOf, covers } from './footprint.ts'
import { tilesAt } from './map.ts'

/** How finely the line between two squares is walked, in squares: fine enough to touch every square it crosses but a corner. */
const STEP = 0.2

/** Whether a square blocks sight: off the map, or holding a tile that blocks. */
export function blocksSight(map: GameMap, at: Vec): boolean {
  const tiles = tilesAt(map, at)
  return tiles === null || tiles.some(tile => tile.blocks)
}

/** Whether one whose eyes are in the middle of a space sees a square on a map. */
export function sees(map: GameMap, from: Space, to: Vec): boolean {
  const eyes = centerOf(from)
  const [dx, dy] = [to.x + 0.5 - eyes.x, to.y + 0.5 - eyes.y]
  const steps = Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / STEP)
  for (let step = 1; step < steps; step++) {
    const at = { x: Math.floor(eyes.x + (dx * step) / steps), y: Math.floor(eyes.y + (dy * step) / steps) }
    if (covers(from, at) || (at.x === to.x && at.y === to.y)) continue
    if (blocksSight(map, at)) return false
  }
  return true
}

/** How many points a square is looked at, each way: four by four. */
export const POINTS_ACROSS = 4
/** Every point of a square, as bits. */
export const ALL_POINTS = (1 << (POINTS_ACROSS * POINTS_ACROSS)) - 1
/** How finely a line to a point is walked, in squares: fine enough that a wall's corner cuts it. */
const POINT_STEP = 0.1

/**
 * Which points of a square, four by four, a line from the middle of a space reaches unbroken, as bits: row by row from the
 * north-west, the first the lowest.
 */
export function pointsSeen(map: GameMap, from: Space, to: Vec): number {
  if (covers(from, to)) return ALL_POINTS
  const { x: startX, y: startY } = centerOf(from)
  let seen = 0
  for (let row = 0; row < POINTS_ACROSS; row++) {
    for (let column = 0; column < POINTS_ACROSS; column++) {
      const [endX, endY] = [to.x + (column + 0.5) / POINTS_ACROSS, to.y + (row + 0.5) / POINTS_ACROSS]
      const steps = Math.ceil(Math.hypot(endX - startX, endY - startY) / POINT_STEP)
      let open = true
      for (let step = 1; step < steps && open; step++) {
        const x = Math.floor(startX + ((endX - startX) * step) / steps)
        const y = Math.floor(startY + ((endY - startY) * step) / steps)
        if (covers(from, { x, y }) || (x === to.x && y === to.y)) continue
        open = !blocksSight(map, { x, y })
      }
      if (open) seen |= 1 << (row * POINTS_ACROSS + column)
    }
  }
  return seen
}
