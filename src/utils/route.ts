/**
 * The way a character walks to somewhere picked on the map: the run of steps that costs the
 * least movement, round whatever stands in between. What a step costs is the game system's to
 * say. Pure, with no three.js and no DOM.
 */
import { flood, key, trace } from './grid.ts'
import type { Space } from '../types/footprint.ts'
import { acrossOf, centerOf, downOf, squaresApart } from './footprint.ts'
import type { Terrain, Vec } from '../types/grid.ts'

/**
 * A cell picked on the map. `beside` is true for a thing or another to walk up to, the squares `space` it takes up (that
 * cell alone when not given), false for floor to stand on.
 */
export type Picked = { cell: Vec; beside: boolean; space?: Space }

/** The cells to step through, in order, and the squares of movement they cost all told; what the Ruler says of it, where not that. */
export type Route = { steps: Vec[]; cost: number; says?: string }

/** The furthest a picked place can be, in squares of movement along the way there. */
export const FARTHEST_ROUTE = 60

/**
 * The way to stand on a picked square or beside a picked thing or another, and what it costs, for one whose space is `size`
 * squares across. `cost` is the squares of movement it takes to enter a cell. Beside is a square from it, space to space, as
 * the grid counts it. No steps when the character is already there; null when there is no way within reach.
 */
export function routeTo(terrain: Terrain, from: Vec, picked: Picked, cost: (to: Vec) => number, size = 1): Route | null {
  const reached = flood(terrain, from, FARTHEST_ROUTE, cost)
  let end = picked.beside ? null : (reached.get(key(picked.cell)) ?? null)
  if (picked.beside) {
    const them = picked.space ?? { at: picked.cell, size: 1 }
    // Of two that cost as much, the one squarer on to it (beside it before at its corner), then the one straighter on from the start.
    const middle = centerOf(them)
    const off = (at: Vec): [number, number] => {
      const mine = centerOf({ at, size })
      return [Math.hypot(mine.x - middle.x, mine.y - middle.y), Math.hypot(at.x - from.x, at.y - from.y)]
    }
    const nearer = (a: Vec, b: Vec): boolean => {
      const [[toA, fromA], [toB, fromB]] = [off(a), off(b)]
      return toA < toB || (toA === toB && fromA < fromB)
    }
    for (let y = them.at.y - size; y <= them.at.y + downOf(them); y++) {
      for (let x = them.at.x - size; x <= them.at.x + acrossOf(them); x++) {
        const stood = squaresApart({ at: { x, y }, size }, them) === 1 ? reached.get(key({ x, y })) : undefined
        if (stood && (!end || stood.cost < end.cost || (stood.cost === end.cost && nearer(stood.at, end.at)))) end = stood
      }
    }
  }
  return end && { steps: trace(reached, end.at), cost: end.cost }
}
