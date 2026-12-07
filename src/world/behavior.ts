/**
 * How a creature that no player plays walks, as plain functions the world calls: which square it
 * steps to next while walking up to someone, keeping away from them or going home. Going somewhere it takes the first step of the
 * shortest way round whatever is in the way; keeping away it takes the step that leaves it
 * furthest off. On a tie the straight step wins, then the squares in compass order, so the same
 * scene always plays the same way and no die is rolled for it.
 */
import { cellsBeside } from '../utils/cells.ts'
import { key, squares } from '../utils/grid.ts'
import type { Space } from '../types/footprint.ts'
import { squaresApart } from '../utils/footprint.ts'
import type { Terrain, Vec } from '../types/grid.ts'

/**
 * Where a creature is going: up to a square, its north-west square onto it, or toward or away from another, `around` the
 * squares it takes up, as the grid counts squares between spaces (SRD 5.2.1, Playing on a Grid: Ranges).
 */
export type Heading = { toward: Vec; within: number; around?: Space } | { awayFrom: Vec; farEnough: number; around?: Space }

/** How far a creature's space, `size` squares across, standing on a square is from where it is heading. */
function awayFrom(heading: Heading, size: number): (at: Vec) => number {
  const to = 'toward' in heading ? heading.toward : heading.awayFrom
  return at => (heading.around ? squaresApart({ at, size }, heading.around) : squares(at, to))
}

/** Whether a creature, its space `size` squares across, has got where it was going. */
export function arrived(at: Vec, heading: Heading, size = 1): boolean {
  const away = awayFrom(heading, size)(at)
  return 'toward' in heading ? away <= heading.within : away >= heading.farEnough
}

/** The most squares a creature searches for a way to where it is going; further than that, it waits. */
const FARTHEST_WAY = 2000

/**
 * The square a creature at `from`, its space `size` squares across, steps to next, among those it can step to and that
 * `free` accepts; null when there is no way, or no step gets it any further off.
 */
export function nextStep(terrain: Terrain, from: Vec, heading: Heading, free: (at: Vec) => boolean, size = 1): Vec | null {
  if (arrived(from, heading, size)) return null
  const away = awayFrom(heading, size)
  return 'toward' in heading ? firstStepOfWay(terrain, from, away, heading.within, free) : stepAway(terrain, from, heading.awayFrom, away, free)
}

/** The first step of the shortest way to any square `within` of where it heads, as `away` measures, searching outward step by step. */
function firstStepOfWay(terrain: Terrain, from: Vec, away: (at: Vec) => number, within: number, free: (at: Vec) => boolean): Vec | null {
  const came = new Map<string, Vec | null>([[key(from), null]])
  const queue: Vec[] = [from]
  for (let next = 0; next < queue.length && came.size <= FARTHEST_WAY; next++) {
    const here = queue[next]!
    if (here !== from && away(here) <= within) {
      let step = here
      for (let back = came.get(key(step)); back && key(back) !== key(from); back = came.get(key(back))) step = back
      return step
    }
    for (const to of cellsBeside(terrain, here)) {
      if (came.has(key(to)) || !terrain.canStep(here, to) || !free(to)) continue
      came.set(key(to), here)
      queue.push(to)
    }
  }
  return null
}

/** The step beside `from` that leaves a creature furthest from `awayFrom`, as `score` measures, if any leaves it further than it is. */
function stepAway(terrain: Terrain, from: Vec, awayFrom: Vec, score: (at: Vec) => number, free: (at: Vec) => boolean): Vec | null {
  const exact = (at: Vec): number => Math.hypot(at.x - awayFrom.x, at.y - awayFrom.y)
  let best: Vec | null = null
  for (const to of cellsBeside(terrain, from)) {
    if (!terrain.canStep(from, to) || !free(to) || score(to) <= score(from)) continue
    if (!best || score(to) > score(best) || (score(to) === score(best) && exact(to) > exact(best))) best = to
  }
  return best
}

/**
 * How a creature may leap on its way (owner, 2026-11-30: creatures jump where their way needs it, leaps.ts): the most squares any
 * leap of its goes, and whether it may leap from one square to another across a gap.
 */
export type Leaping = {
  reach: number; leaps(from: Vec, to: Vec): boolean
  /** Whether a square is at the edge of a gap: beside one a leap passes over and a step cannot enter. */
  edge(at: Vec): boolean
}

/** The squares within `reach` of a square, nearest first, a leap might land on. */
function landingsFrom(at: Vec, reach: number): Vec[] {
  const found: Vec[] = []
  for (let ring = 2; ring <= reach; ring++) {
    for (let y = at.y - ring; y <= at.y + ring; y++) {
      for (let x = at.x - ring; x <= at.x + ring; x++) if (Math.max(Math.abs(x - at.x), Math.abs(y - at.y)) === ring) found.push({ x, y })
    }
  }
  return found
}

/**
 * A creature's next move where it is heading, as nextStep's, where a leap may take it across what a step cannot: a step to the
 * square beside it, or a leap to the square it lands on; null for none. Going somewhere, the shortest way counts a leap as one
 * move; keeping away, a leap that leaves it further off than any step.
 */
export function nextMove(
  terrain: Terrain, from: Vec, heading: Heading, free: (at: Vec) => boolean, size: number, leaping: Leaping | null,
): { step: Vec } | { leap: Vec } | null {
  if (!leaping || leaping.reach < 2) {
    const step = nextStep(terrain, from, heading, free, size)
    return step ? { step } : null
  }
  if (arrived(from, heading, size)) return null
  const away = awayFrom(heading, size)
  if ('awayFrom' in heading) {
    const step = nextStep(terrain, from, heading, free, size)
    const landings = leaping.edge(from) ? landingsFrom(from, leaping.reach) : []
    const bar = away(step ?? from)
    const leap = landings.filter(to => free(to) && leaping.leaps(from, to))
      .reduce<Vec | null>((best, to) => (away(to) > (best ? away(best) : bar) ? to : best), null)
    return leap ? { leap } : step ? { step } : null
  }
  const came = new Map<string, { at: Vec; prev: Vec | null; leapt: boolean }>([[key(from), { at: from, prev: null, leapt: false }]])
  const queue: Vec[] = [from]
  for (let next = 0; next < queue.length && came.size <= FARTHEST_WAY; next++) {
    const here = queue[next]!
    if (here !== from && away(here) <= heading.within) {
      let at = came.get(key(here))!
      while (at.prev && at.prev !== from) at = came.get(key(at.prev))!
      return at.leapt ? { leap: at.at } : { step: at.at }
    }
    const visit = (to: Vec, leapt: boolean): void => {
      if (came.has(key(to))) return
      came.set(key(to), { at: to, prev: here, leapt })
      queue.push(to)
    }
    for (const to of cellsBeside(terrain, here)) if (terrain.canStep(here, to) && free(to)) visit(to, false)
    // A leap is looked for only from the edge of a gap.
    if (!leaping.edge(here)) continue
    for (const to of landingsFrom(here, leaping.reach)) if (!came.has(key(to)) && free(to) && leaping.leaps(here, to)) visit(to, true)
  }
  return null
}
