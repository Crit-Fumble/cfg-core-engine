/**
 * How much of a creature is cut off from where an attack or an effect comes from, as cover is measured (owner, 2026-11-27):
 * straight lines to points spread over each square it takes up, four by four (owner, 2026-11-28: over its whole space), each
 * cut off where it crosses a square that blocks sight (a wall, solid rock, a tile that blocks) or passes through another
 * creature's body, as wide as its pawn is drawn. The shares of lines cut off, by what blocks and by bodies, are what a game
 * system reads as cover, so cover depends on the way an attack or an effect comes from, as the SRD's does. One attacking
 * looks from wherever in the squares it takes up sees best: their middle or any corner, as the least of those. The squares
 * at either end never cut a line off.
 */
import type { Vec } from '../models/grid.ts'
import type { GameMap } from '../models/map.ts'
import { acrossOf, cellsOf, centerOf, covers, downOf, overlaps, type Space } from './footprint.ts'
import { blocksSight } from './sight.ts'

/** The points a square is measured at, four by four. */
const ACROSS = 4
/** How finely a line is walked, in squares. */
const STEP = 0.1
/** How wide a creature's body stands, from its middle, in squares a square across: its pawn's as drawn. */
const BODY_RADIUS = 0.28
/** How far inside a corner one attacking may look from, in squares. */
const INSIDE = 0.125

/** Where in the squares it takes up one attacking may look from: their middle, and just inside each corner. */
function looksFrom(space: Space): Vec[] {
  const [left, top, right, bottom] = [space.at.x + INSIDE, space.at.y + INSIDE, space.at.x + acrossOf(space) - INSIDE, space.at.y + downOf(space) - INSIDE]
  return [centerOf(space), { x: left, y: top }, { x: right, y: top }, { x: left, y: bottom }, { x: right, y: bottom }]
}

/**
 * How much of a square is cut off from a point: the share of lines, 0 to 1, that what blocks sight cuts off, and the share
 * that other creatures' bodies do, each by itself, for a game system to weigh each as its rules say.
 */
export type Cover = { blocked: number; bodies: number }

/** No cover. */
export const OPEN: Cover = { blocked: 0, bodies: 0 }

/** The cover of one's space from another's, as one attacking from it measures it: the least from any point it may look from. */
export function coverFrom(map: GameMap, from: Space, to: Space, bodies: readonly Space[]): Cover {
  const each = looksFrom(from).map(at => coverOf(map, at, to, bodies, from))
  // The least of what blocks sight first, then of bodies.
  return each.reduce((least, one) => (one.blocked < least.blocked || (one.blocked === least.blocked && one.bodies < least.bodies) ? one : least))
}

/**
 * The cover of one's space from a point, in the squares `own` (that point's square, or the space of one looking from it);
 * `bodies`, the spaces of other creatures.
 */
export function coverOf(map: GameMap, from: Vec, to: Space, bodies: readonly Space[], own?: Space): Cover {
  const mine = own ?? { at: { x: Math.floor(from.x), y: Math.floor(from.y) }, size: 1 }
  const outside = (at: Vec): boolean => !covers(mine, at) && !covers(to, at)
  const between = bodies.filter(body => !overlaps(body, mine) && !overlaps(body, to))
  const ends: Vec[] = []
  for (const square of cellsOf(to)) {
    for (let row = 0; row < ACROSS; row++) {
      for (let column = 0; column < ACROSS; column++) ends.push({ x: square.x + (column + 0.5) / ACROSS, y: square.y + (row + 0.5) / ACROSS })
    }
  }
  const share = (cuts: (point: Vec, square: Vec) => boolean): number =>
    ends.filter(end => cutOff(from, end, outside, cuts)).length / ends.length
  return {
    blocked: share((_point, square) => blocksSight(map, square)),
    bodies: share(point => between.some(body => {
      const middle = centerOf(body)
      return Math.hypot(point.x - middle.x, point.y - middle.y) < BODY_RADIUS * Math.min(acrossOf(body), downOf(body))
    })),
  }
}

/** Whether a line from one point to another is cut off on the way, between the squares at either end. */
function cutOff(from: Vec, to: Vec, outside: (at: Vec) => boolean, cuts: (point: Vec, square: Vec) => boolean): boolean {
  const steps = Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / STEP)
  for (let step = 1; step < steps; step++) {
    const point = { x: from.x + ((to.x - from.x) * step) / steps, y: from.y + ((to.y - from.y) * step) / steps }
    const square = { x: Math.floor(point.x), y: Math.floor(point.y) }
    if (outside(square) && cuts(point, square)) return true
  }
  return false
}
