/**
 * Vision and Light (SRD 5.2.1, Rules Glossary "Bright Light", "Dim Light", "Darkness", "Darkvision",
 * "Blindsight", "Truesight", "Blinded", "Invisible"; owner, 2026-11-27) on a map's grid. How lit each
 * square is: the level's light where none shines, then each light placed on it and each one carried
 * there, Bright Light out to its bright reach and Dim Light beyond, as far as a line from it runs
 * unbroken, so walls stop light as they stop sight, unless a placed light says walls do not stop it; a placed light
 * turned off sheds none (Foundry's AmbientLight, types/map/map.ts). And how well one sees each square from where it
 * stands: none beyond its line of sight; within it, as lit as the square is, Darkvision seeing Dim
 * Light as Bright and Darkness as Dim, Truesight seeing through Darkness, and Blindsight perceiving
 * everything within its reach. A Blinded eye sees only by Blindsight, and one with the Invisible
 * condition is seen only by Blindsight or Truesight.
 *
 * Reaches are counted in squares as the grid counts them, a diagonal as one (Playing the Game, "Grid
 * diagonals"; owner, 2026-11-27), so a light's reach and a sense's range are squares about the one
 * they are from.
 *
 * Grids are one number a square, row by row from the north-west corner: 0 for Darkness, unseen; 1 for
 * Dim Light, seen dimly; 2 for Bright Light, seen clearly. A square is seen as well as any of its points
 * is (sight.ts: four by four), so one a wall or a doorway cuts is seen in part, as Foundry's fog shows it
 * (owner, 2026-11-27), and one standing in it is seen.
 */
import { NORTH } from '../config/grid.ts'
import type { Facing, Vec } from '../types/grid.ts'
import type { GameMap, PlacedLight } from '../types/map/map.ts'
import { turned } from './facing.ts'
import { hexesApart } from './cells.ts'
import type { Space } from '../types/footprint.ts'
import { acrossOf, centerOf, covers, downOf, shapeOf, squaresApart } from './footprint.ts'
import { mapSize } from './map.ts'
import { ALL_POINTS, pointsSeen, sees } from './sight.ts'

const FULL_TURN = 360
const HALF_TURN = 180
const DEGREES_A_FACING = 45

export const DARK = 0
export const DIM = 1
export const BRIGHT = 2
const LEVEL = { dark: DARK, dim: DIM, bright: BRIGHT } as const

/**
 * Where a light shines or an eye looks from: the middle of the squares one takes up, `at` the north-west of them, one square
 * when no size is given (utils/footprint.ts).
 */
export type From = { at: Vec; size?: number; width?: number; height?: number }
/**
 * A light shining from a square or a space, its Bright Light's reach and its Dim Light's beyond that, in squares; a Cone only
 * the way it is aimed, by Foundry's rotation (0 toward the south, turning clockwise), its half-angle in degrees; and through
 * walls only where `walls` is false.
 */
export type Shine = From & { bright: number; dim: number; cone?: { rotation: number; half: number }; walls?: false }
/** What one sees with besides its eyes in the light, in squares (Darkvision's, Blindsight's and Truesight's ranges), and whether it is Blinded. */
export type Senses = { darkvision: number; blindsight: number; truesight: number; blinded: boolean }
export const NO_SENSES: Senses = { darkvision: 0, blindsight: 0, truesight: 0, blinded: false }
/** One looking out from a square or a space, with its senses. */
export type Eye = From & { senses: Senses }

/** The squares a light or an eye is from. */
const spaceOf = ({ at, size = 1, width, height }: From): Space => shapeOf({ at, size, ...(width ? { width } : {}), ...(height ? { height } : {}) })

/** How many squares a square is from a space, as the grid counts them, a diagonal as one. */
const apart = (from: Space, to: Vec): number => squaresApart(from, { at: to, size: 1 })

/** Each square within `reach` of a space that a line from its middle reaches, or each within it at all where walls stop nothing, with how far. */
function* reached(map: GameMap, from: Space, reach: number, walls = true): Generator<{ at: Vec; index: number; far: number }> {
  const { width, height } = mapSize(map)
  const edge = Math.floor(reach)
  const [right, bottom] = [from.at.x + acrossOf(from) - 1, from.at.y + downOf(from) - 1]
  for (let y = Math.max(0, from.at.y - edge); y <= Math.min(height - 1, bottom + edge); y++) {
    for (let x = Math.max(0, from.at.x - edge); x <= Math.min(width - 1, right + edge); x++) {
      const at = { x, y }
      // On hexes, a cell is as far as the hexes between: a light or an eye there takes up one.
      const far = map.grid.type === 'hex' ? hexesApart(from.at, at) : apart(from, at)
      if (!walls || sees(map, from, at)) yield { at, index: y * width + x, far }
    }
  }
}

/** A placed light as it shines: Foundry's `dim`, its whole reach, made Dim Light's beyond Bright Light's; a Cone where its angle is less than all round. */
function placedShine(light: PlacedLight, feetPerSquare: number): Shine {
  const angle = light.angle ?? FULL_TURN
  return {
    at: { x: light.x, y: light.y }, bright: light.bright / feetPerSquare, dim: Math.max(0, light.dim - light.bright) / feetPerSquare,
    ...(angle < FULL_TURN ? { cone: { rotation: light.rotation ?? 0, half: angle / 2 } } : {}), ...(light.walls === false ? { walls: false as const } : {}),
  }
}

/** How lit each square of a map's level is: its own light, its lights (their reach in feet, `feetPerSquare` to a square), and those carried. */
export function lightOf(map: GameMap, carried: readonly Shine[], feetPerSquare: number): Uint8Array {
  const { width, height } = mapSize(map)
  const grid = new Uint8Array(width * height).fill(LEVEL[map.light])
  for (const shine of [...map.lights.flatMap(light => (light.hidden ? [] : [placedShine(light, feetPerSquare)])), ...carried]) {
    const from = spaceOf(shine)
    for (const { at, index, far } of reached(map, from, shine.bright + shine.dim, shine.walls !== false)) {
      if (shine.cone && !covers(from, at) && !withinCone(centerOf(from), { x: at.x + 0.5, y: at.y + 0.5 }, shine.cone)) continue
      grid[index] = Math.max(grid[index]!, far <= shine.bright ? BRIGHT : DIM)
    }
  }
  return grid
}

/** The way one faces as Foundry's rotation: facing north, toward rotation 180; each eighth on, 45 degrees clockwise. */
export const rotationOfFacing = (facing: Facing): number => (facing * DEGREES_A_FACING + HALF_TURN) % FULL_TURN

/** The way Foundry's rotation faces, to the nearest eighth: rotation 0 faces south. */
export const facingOfRotation = (rotation: number): Facing => turned(NORTH, Math.round((rotation - HALF_TURN) / DEGREES_A_FACING))

/** Whether a point lies in a Cone from another the way it is aimed: within its half-angle. */
function withinCone(from: Vec, to: Vec, cone: { rotation: number; half: number }): boolean {
  const [dx, dy] = [to.x - from.x, to.y - from.y]
  if (!dx && !dy) return true
  // Foundry aims rotation 0 toward the south, and turns it clockwise on a map whose y runs south.
  const radians = (cone.rotation * Math.PI) / HALF_TURN
  const step = { x: -Math.sin(radians), y: Math.cos(radians) }
  const turned = Math.abs(Math.atan2(dx * step.y - dy * step.x, dx * step.x + dy * step.y)) * (180 / Math.PI)
  return turned <= cone.half + 1e-9
}

/**
 * How well an eye this far from a square lit so sees it: Blindsight clearly within its reach, Blinded not at all beyond it,
 * Truesight clearly within its range, Darkvision a step brighter within its range.
 */
const sightAt = (senses: Senses, far: number, lit: number): number =>
  within(far, senses.blindsight) ? BRIGHT : senses.blinded ? DARK : within(far, senses.truesight) ? BRIGHT
    : within(far, senses.darkvision) ? Math.min(BRIGHT, lit + 1) : lit

/** Whether an eye this far away sees one with the Invisible condition: by Blindsight, or by Truesight unless it is Blinded. */
const seesInvisible = (senses: Senses, far: number): boolean => within(far, senses.blindsight) || (!senses.blinded && within(far, senses.truesight))

/** Whether a sense of this range, none at 0, reaches so far. */
const within = (far: number, range: number): boolean => range > 0 && far <= range

/** How well eyes see a level: each square as well as any of its points is seen, and of those seen only in part, which points (sight.ts). */
export type Seeing = { grid: Uint8Array; parts: Map<number, number> }

/** How well these eyes, together, see each square of a map's level, lit as `light` says, and which points of those seen in part. */
export function sightOf(map: GameMap, light: Uint8Array, eyes: readonly Eye[]): Seeing {
  const { width, height } = mapSize(map)
  const grid = new Uint8Array(width * height)
  const points = new Uint16Array(width * height)
  const inside = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < width && y < height
  for (const eye of eyes) {
    const [at, { senses }] = [spaceOf(eye), eye]
    // Each square's middle first; then the points of one at the edge of what is seen, one by one, where it is not dark.
    const middle = new Uint8Array(width * height)
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) middle[y * width + x] = sees(map, at, { x, y }) ? 1 : 0
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const index = y * width + x
        const level = sightAt(senses, apart(at, { x, y }), light[index]!)
        if (!level) continue
        let edge = false
        for (let dy = -1; dy <= 1 && !edge; dy++) {
          for (let dx = -1; dx <= 1 && !edge; dx++) edge = inside(x + dx, y + dy) && middle[(y + dy) * width + x + dx] !== middle[index]
        }
        const seen = edge ? pointsSeen(map, at, { x, y }) : middle[index] ? ALL_POINTS : 0
        if (!seen) continue
        grid[index] = Math.max(grid[index]!, level)
        points[index] = points[index]! | seen
      }
    }
  }
  const parts = new Map<number, number>()
  for (const [index, seen] of points.entries()) if (grid[index] && seen !== ALL_POINTS) parts.set(index, seen)
  return { grid, parts }
}

/**
 * How well one eye sees one square of a map's level, lit as `light` says, or one standing there with the Invisible condition:
 * none out of its line of sight.
 */
export function seenBy(map: GameMap, light: Uint8Array, eye: Eye, to: Vec, invisible = false): number {
  const { width } = mapSize(map)
  const from = spaceOf(eye)
  if (!sees(map, from, to) && !pointsSeen(map, from, to)) return DARK
  const far = apart(from, to)
  if (invisible && !seesInvisible(eye.senses, far)) return DARK
  return sightAt(eye.senses, far, light[to.y * width + to.x] ?? DARK)
}

/** How many hex digits a square's points take where what was explored is kept: four, sixteen points. */
const DIGITS_A_SQUARE = 4

/** The points explored of each square of a level (sight.ts' bits), as hex: how a table keeps what was explored. */
export function packPoints(points: Uint16Array): string {
  return [...points].map(each => each.toString(16).padStart(DIGITS_A_SQUARE, '0')).join('')
}

/**
 * The points explored of each of a level's `squares`, as kept: four hex digits a square, or as tables kept it before squares
 * were seen in part, one bit a square, four squares a digit, each square explored whole.
 */
export function unpackPoints(text: string, squares: number): Uint16Array {
  const points = new Uint16Array(squares)
  const whole = text.length !== squares * DIGITS_A_SQUARE
  for (let at = 0; at < squares; at++) {
    points[at] = whole
      ? ((parseInt(text[at >> 2] ?? '0', 16) >> (at & 3)) & 1) * ALL_POINTS
      : parseInt(text.slice(at * DIGITS_A_SQUARE, (at + 1) * DIGITS_A_SQUARE) || '0', 16)
  }
  return points
}
