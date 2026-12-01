/**
 * Grid geometry shared by the world and the game systems: distance, flood fill with a per-step cost, line of effect
 * and the nearest free cell; a hex grid's steps are cells.ts's.
 */
import { cellsBeside } from './cells.ts'
import type { Reached, Terrain, Vec } from '../models/grid.ts'

export const key = (v: Vec): string => `${v.x},${v.y}`
export const same = (a: Vec, b: Vec): boolean => a.x === b.x && a.y === b.y

/** Distance in squares, a diagonal counting as one. */
export const squares = (a: Vec, b: Vec): number => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y))

/**
 * Every square reachable from `start` for at most `budget`, cheapest first. `enter` prices one
 * step in the caller's unit, or returns null when the step is not allowed.
 */
export function flood(
  terrain: Terrain,
  start: Vec,
  budget: number,
  enter: (to: Vec, from: Vec) => number | null,
): Map<string, Reached> {
  const reached = new Map<string, Reached>([[key(start), { at: start, cost: 0, prev: null }]])
  const open: Reached[] = [reached.get(key(start))!]
  while (open.length > 0) {
    let cheapest = 0
    for (let i = 1; i < open.length; i++) if (open[i]!.cost < open[cheapest]!.cost) cheapest = i
    const here = open.splice(cheapest, 1)[0]!
    if (reached.get(key(here.at)) !== here) continue
    for (const to of cellsBeside(terrain, here.at)) {
      if (!terrain.canStep(here.at, to)) continue
      const price = enter(to, here.at)
      if (price === null) continue
      const cost = here.cost + price
      const known = reached.get(key(to))
      if (cost > budget || (known && known.cost <= cost)) continue
      const next = { at: to, cost, prev: key(here.at) }
      reached.set(key(to), next)
      open.push(next)
    }
  }
  return reached
}

/** The squares walked from the flood's start to `to`, the start itself left out. */
export function trace(reached: Map<string, Reached>, to: Vec): Vec[] {
  const path: Vec[] = []
  let at = reached.get(key(to))
  while (at && at.prev !== null) {
    path.unshift(at.at)
    at = reached.get(at.prev)
  }
  return path
}


/** The nearest square to `from` that `free` accepts, searching outward by walkable steps. */
export function nearestFree(terrain: Terrain, from: Vec, free: (at: Vec) => boolean, limit = 400): Vec | null {
  const seen = new Set<string>([key(from)])
  const queue: Vec[] = [from]
  while (queue.length > 0 && seen.size <= limit) {
    const here = queue.shift()!
    if (free(here)) return here
    for (const to of cellsBeside(terrain, here)) {
      if (seen.has(key(to)) || !terrain.canStep(here, to)) continue
      seen.add(key(to))
      queue.push(to)
    }
  }
  return null
}
