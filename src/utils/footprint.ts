/**
 * A creature's space on the grid (owner, 2026-11-28: as Foundry's token width and height and the SRD's Space, Playing on a
 * Grid): a square block `size` squares across, `at` its north-west square, as a Foundry token's x and y are its top-left.
 * One square for Medium and smaller, 2 for Large, 3 for Huge, 4 for Gargantuan. Plain functions.
 */
import type { Terrain, Vec } from '../models/grid.ts'
import type { GameMap } from '../models/map.ts'
import type { GridRules } from '../models/system.ts'
import { isOpen } from './map.ts'

/**
 * A creature's space: its north-west square and how many squares across. Squeezed into an opening (`takenOn`), the squares
 * it takes up are fewer: `width` across and `height` down, where either is less than its size.
 */
export type Space = { at: Vec; size: number; width?: number; height?: number }

/** How many squares across and down a space is. */
export const acrossOf = (space: Space): number => space.width ?? space.size
export const downOf = (space: Space): number => space.height ?? space.size

/** A space by itself, apart from whatever it was read from. */
export const shapeOf = ({ at, size, width, height }: Space): Space =>
  ({ at: { x: at.x, y: at.y }, size, ...(width === undefined ? {} : { width }), ...(height === undefined ? {} : { height }) })

/** Every square of a space, row by row from its north-west one. */
export function cellsOf(space: Space): Vec[] {
  const cells: Vec[] = []
  for (let y = 0; y < downOf(space); y++) for (let x = 0; x < acrossOf(space); x++) cells.push({ x: space.at.x + x, y: space.at.y + y })
  return cells
}

/** Whether a square is one of a space's. */
export const covers = (space: Space, cell: Vec): boolean =>
  cell.x >= space.at.x && cell.y >= space.at.y && cell.x < space.at.x + acrossOf(space) && cell.y < space.at.y + downOf(space)

/** A space's middle, in squares from the map's north-west corner: a square's middle for one square, a corner of four for two. */
export const centerOf = (space: Space): { x: number; y: number } => ({ x: space.at.x + acrossOf(space) / 2, y: space.at.y + downOf(space) / 2 })

/**
 * The way straight on away from one space for another beside it, as a push goes: a square across each way they do not overlap,
 * so a Large creature beside a Medium one's flank is pushed straight, not on a slant.
 */
export function awayFrom(target: Space, from: Space): [number, number] {
  const side = (start: number, length: number, fromStart: number, fromLength: number): number =>
    (start >= fromStart + fromLength ? 1 : start + length <= fromStart ? -1 : 0)
  return [side(target.at.x, acrossOf(target), from.at.x, acrossOf(from)), side(target.at.y, downOf(target), from.at.y, downOf(from))]
}

/** The north-west square of a space of this size centered as near as it may be on a point, as a dragged token's lands under the pointer. */
export const anchorAround = (point: { x: number; y: number }, size: number): Vec => ({
  x: Math.floor(point.x - size / 2 + 0.5), y: Math.floor(point.y - size / 2 + 0.5),
})

/**
 * How far apart two spaces are, as the grid counts squares between squares (utils/grid.ts `squares`), from the nearest square of
 * one to the nearest of the other, a diagonal as one: 1 for spaces side by side, 0 for spaces that overlap.
 */
export function squaresApart(a: Space, b: Space): number {
  const apart = (from: number, fromSize: number, to: number, toSize: number): number => Math.max(0, to - (from + fromSize - 1), from - (to + toSize - 1))
  return Math.max(apart(a.at.x, acrossOf(a), b.at.x, acrossOf(b)), apart(a.at.y, downOf(a), b.at.y, downOf(b)))
}

/** Whether a space has room on a map: each of its squares open. */
export const fitsOn = (map: GameMap, space: Space): boolean => cellsOf(space).every(cell => isOpen(map, cell))

/** The spaces one square narrower inside a space of this size, as offsets from its north-west square. */
const innerOf = (size: number): Space[] => cellsOf({ at: { x: 0, y: 0 }, size: 2 }).map(at => ({ at, size: size - 1 }))

/**
 * The squares a space takes up squeezed into an opening, where it does not fit: as many as fit inside it, at least one
 * square narrower than it each way (the SRD's opening "sized for a creature one size smaller"), in an opening too narrow
 * for it, where no space of its own size around them fits; null for none. So in a corridor one square wide a Large
 * creature takes up two squares along it, and it never stands half in a wall it could step clear of.
 */
function squeezedInto(map: GameMap, { at, size }: Space): Space | null {
  const narrow = size - 1
  // The most squares first: its size along one way and one fewer the other, then one fewer both ways.
  for (const [width, height] of [[size, narrow], [narrow, size], [narrow, narrow]] as const) {
    for (let dy = 0; dy <= size - height; dy++) {
      for (let dx = 0; dx <= size - width; dx++) {
        const taken = { at: { x: at.x + dx, y: at.y + dy }, size, width, height }
        // Each space of its size that would hold these squares, by its north-west square.
        const from = { x: taken.at.x + width - size, y: taken.at.y + height - size }
        const around = cellsOf({ at: from, size: 1, width: size - width + 1, height: size - height + 1 })
        if (fitsOn(map, taken) && !around.some(each => fitsOn(map, { at: each, size }))) return taken
      }
    }
  }
  return null
}

/** Whether a space may stand where it is: it fits, or where the rules let it squeeze, it is squeezed into an opening (`squeezedInto`). */
export const standsOn = (map: GameMap, space: Space, squeezes: boolean): boolean =>
  fitsOn(map, space) || (squeezes && space.size > 1 && squeezedInto(map, space) !== null)

/**
 * The squares a space takes up where it stands (owner, 2026-11-28): all of them, or squeezed into an opening, only those it
 * is squeezed into. Who stands where, reach, areas and sight go by these; where it moves next goes by its whole space.
 */
export const takenOn = (map: GameMap, space: Space, squeezes: boolean): Space =>
  (squeezes && space.size > 1 && !fitsOn(map, space) ? (squeezedInto(map, space) ?? space) : space)

/**
 * A terrain as a space this many squares across moves over a map: a step it may take where each of its squares may take
 * the same step, so a wall's corner stops it as it stops one square; and where the rules let it squeeze, a step into an
 * opening too narrow for it (`standsOn`) that a space one square narrower inside it may take, so it passes a gap one square
 * narrower than it, squeezed (`spaceCost`).
 */
export function terrainFor(terrain: Terrain, map: GameMap, size: number, squeezes: boolean): Terrain {
  if (size <= 1) return terrain
  const steps = (body: Space, from: Vec, to: Vec): boolean =>
    cellsOf(body).every(({ x, y }) => terrain.canStep({ x: from.x + x, y: from.y + y }, { x: to.x + x, y: to.y + y }))
  const whole = { at: { x: 0, y: 0 }, size }
  return {
    width: terrain.width, height: terrain.height, ...(terrain.hex ? { hex: true } : {}),
    canStep: (from, to) =>
      steps(whole, from, to) || (squeezes && standsOn(map, { at: to, size }, true) && innerOf(size).some(inner => steps(inner, from, to))),
  }
}

/**
 * What a space costs to enter, by what each of its open squares costs: the most of them, and difficult where it does not fit
 * there, squeezed. Difficulty does not add up.
 */
export function spaceCost(map: GameMap, rules: GridRules, space: Space, cost: (cell: Vec) => number): number {
  if (space.size <= 1) return cost(space.at)
  const cells = cellsOf(space)
  const open = cells.filter(cell => isOpen(map, cell))
  const most = Math.max(1, ...open.map(cost))
  return open.length < cells.length ? Math.max(most, rules.difficultCost) : most
}

/** Whether two spaces share a square. */
export const overlaps = (a: Space, b: Space): boolean => squaresApart(a, b) === 0
