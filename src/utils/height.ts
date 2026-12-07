/**
 * Height on a level, as Foundry's token elevation: feet above the level's floor, in steps of a
 * square's side on the map's scale, and the way a creature moves there (types/movement.ts), which
 * is chosen for it as it goes. Where each way holds a creature:
 *
 *   walk    on the floor, where any liquid is too shallow to swim in
 *   swim    in liquid deep enough to swim in, from its surface down to its depth
 *   climb   above the floor and below the ceiling, beside something to climb: a tile made climbable
 *           in its cell, or a wall in a square beside it that is not made unclimbable
 *   fly     anywhere from the floor to the ceiling
 *   burrow  under the floor, in soil, down to its depth
 *
 * A cell of a level that holds nothing at all (a Super Tile the scene does not build there) is
 * open air: only a flyer holds it, and a flyer goes up through it from the level below, and down
 * through it to that level. A chasm (owner, 2026-11-30) is open air where the scene has a level
 * below; else its floor is its depth down, walked on there, and between that and the floor's
 * height a creature flies or climbs its sides, the solid ground round it; at the floor's height
 * only a flyer holds, and one left there falls. Nobody walks into one: from beside it a creature
 * that chooses to climb climbs a step down its side, and from a step down climbs out again.
 *
 * A step goes the way the creature prefers, if it chose one and it holds the creature there, and
 * otherwise the quickest of its ways that does. It is paid for that way, unless that way could not
 * have held the creature where it set out, as walking cannot up a wall or in deep water: then at
 * the slower of that and the way it leaves by, so climbing down a wall is still a climb. What each
 * way costs is the game system's.
 */
import { cellFeet } from './scale.ts'
import type { Vec } from '../types/grid.ts'
import type { GameMap, Tile } from '../types/map/map.ts'
import { MOVEMENT_ACTIONS } from '../config/movement.ts'
import { type ChosenAction, type MovementAction } from '../types/movement.ts'
import { same } from './grid.ts'
import { chasmAt, placedAt, tilesAt } from './map.ts'

/** The least depth of liquid a creature swims in, in feet: a Medium creature's height. Shallower, it wades. */
const SWIM_DEPTH_FEET = 5

/** What a square of movement costs each way a creature has, in any one unit: the less, the quicker. A way it lacks is missing. */
export type Paces = Partial<Record<MovementAction, number>>

/** The feet one step up or down is on a map: a square's side. */
export const heightStep = (map: GameMap): number => cellFeet(map.grid)

/** The highest a creature may be on a level: a step below the floor of the level above. */
export const ceilingOf = (map: GameMap): number => Math.max(0, map.height - heightStep(map))

/** A cell's tiles as its surface is made: a floor covers the ground under it. */
function surfaceOf(map: GameMap, at: Vec): Tile[] {
  const tiles = tilesAt(map, at) ?? []
  const floored = (placedAt(map, at) ?? []).some(each => map.tiles[each.tile]?.floor)
  return floored ? tiles.filter(tile => tile !== map.tiles[map.ground]) : tiles
}

/** How deep the liquid in a cell is, in feet: 0 for none. */
export const liquidDepth = (map: GameMap, at: Vec): number => Math.max(0, ...surfaceOf(map, at).map(tile => tile.liquid ?? 0))

/** How deep the soil in a cell is, in feet, for a burrower: 0 for none. */
export const soilDepth = (map: GameMap, at: Vec): number => Math.max(0, ...surfaceOf(map, at).map(tile => tile.soil ?? 0))

/** Whether a chasm in a cell opens onto the level below, the scene having one (owner, 2026-11-30). */
const opensBelow = (map: GameMap, at: Vec): boolean => chasmAt(map, at) > 0 && map.levels.some(each => each.level === map.level - 1)

/**
 * Whether a cell is open air: nothing at all is placed in it, or a chasm in it opens onto the level below, so a flyer passes up
 * and down through it.
 */
export const isOpenAir = (map: GameMap, at: Vec): boolean => {
  const row = map.rows[at.y]
  return row !== undefined && at.x >= 0 && at.x < row.length && (placedAt(map, at) === null || opensBelow(map, at))
}

/** How high the floor of a cell is: a chasm's floor its depth down, where it opens onto no level below; else the level's floor, 0. */
export function floorAt(map: GameMap, at: Vec): number {
  const depth = chasmAt(map, at)
  return depth === 0 || opensBelow(map, at) ? 0 : -depth
}

const SIDES: readonly Vec[] = [{ x: 0, y: -1 }, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: -1, y: 0 }]

/** Whether a tile may be climbed from beside it: one made climbable, or a wall not made unclimbable. */
const climbableBeside = (tile: Tile): boolean => tile.climbable ?? tile.blocks === true

/**
 * Whether there is something to climb at a cell: a tile made climbable in it, or one to climb in a square beside it; and in a
 * chasm below the floor's height (`inChasm`), its sides, the solid ground round it, unless made unclimbable.
 */
export function climbableAt(map: GameMap, at: Vec, inChasm = false): boolean {
  if ((tilesAt(map, at) ?? []).some(tile => tile.climbable === true)) return true
  return SIDES.some(side => {
    const beside = { x: at.x + side.x, y: at.y + side.y }
    const tiles = tilesAt(map, beside) ?? []
    if (tiles.some(climbableBeside)) return true
    return inChasm && tiles.length > 0 && chasmAt(map, beside) === 0 && !tiles.some(tile => tile.climbable === false)
  })
}

/** Whether a way of moving holds a creature at a height in a cell. */
export function holds(map: GameMap, at: Vec, elevation: number, way: MovementAction): boolean {
  if (elevation > ceilingOf(map)) return false
  if (isOpenAir(map, at)) return way === 'fly' && elevation >= 0
  // A chasm: walking on its floor, its depth down; above that, flying, or climbing its sides.
  const floor = floorAt(map, at)
  if (floor < 0 && elevation <= 0) {
    if (elevation === floor) return way === 'walk' || way === 'fly'
    if (elevation === 0) return way === 'fly'
    return elevation > floor && (way === 'fly' || (way === 'climb' && climbableAt(map, at, true)))
  }
  if (elevation < 0) return way === 'swim' ? -elevation <= liquidDepth(map, at) : way === 'burrow' && -elevation <= soilDepth(map, at)
  if (elevation === 0) return way === 'fly' || way === (liquidDepth(map, at) >= SWIM_DEPTH_FEET ? 'swim' : 'walk')
  return way === 'fly' || (way === 'climb' && climbableAt(map, at))
}

/** The way a creature goes into a square at a height: the one it prefers if that holds it there, else the quickest that does; null for none. */
export function wayInto(map: GameMap, at: Vec, elevation: number, paces: Paces, prefer: ChosenAction | null = null): MovementAction | null {
  let best: MovementAction | null = null
  for (const way of MOVEMENT_ACTIONS) {
    const pace = paces[way]
    if (pace === undefined || !holds(map, at, elevation, way)) continue
    if (way === prefer) return way
    if (best === null || pace < paces[best]!) best = way
  }
  return best
}

/**
 * The way a step from a square at a height is paid for: the way it arrives by, or where that way
 * could not hold the creature where it set out from, the slower of that and the way it leaves by.
 */
export function paidWay(map: GameMap, from: Vec, elevation: number, leaving: MovementAction, arriving: MovementAction, paces: Paces): MovementAction {
  if (holds(map, from, elevation, arriving)) return arriving
  const left = paces[leaving]
  const came = paces[arriving]
  return left !== undefined && came !== undefined && left > came ? leaving : arriving
}

/** The ways a creature has that work from where it is: at its height, or a step above or below it. */
export function waysFrom(map: GameMap, at: Vec, elevation: number, ways: readonly MovementAction[]): MovementAction[] {
  const step = heightStep(map)
  return ways.filter(way => [elevation, elevation + step, elevation - step].some(height => holds(map, at, height, way)))
}

/** Where a step takes a creature: a level of the scene, how high on it, and the way it moves there. */
export type Reached<Level> = { level: Level; elevation: number; way: MovementAction }

/**
 * Where a step from a square to the same one or a square beside it, at a height, takes a creature
 * moving at `paces`, which prefers `prefer`: on its own level, or, for a flyer going straight up or
 * down through open air, the level above or below (`beside`, by its map). Null for nowhere.
 */
export function reach<Level extends { map: GameMap }>(
  here: Level, from: Vec, to: Vec, wanted: number, paces: Paces, prefer: ChosenAction | null, beside: (by: 1 | -1) => Level | undefined,
): Reached<Level> | null {
  const way = wayInto(here.map, to, wanted, paces, prefer)
  if (way) return { level: here, elevation: wanted, way }
  // Nobody walks into a chasm (owner, 2026-11-30): from beside it, one who chooses to climb climbs a step down its side; and
  // from a step down its side, one climbs out onto the ground beside it.
  const step = heightStep(here.map)
  const [inFrom, inTo] = [floorAt(here.map, from) < 0, floorAt(here.map, to) < 0]
  const climbsDown = prefer === 'climb' && !inFrom && inTo && wanted === 0
  const climbsOut = inFrom && !inTo && wanted < 0 && -wanted <= step
  const over = climbsDown ? -step : climbsOut ? 0 : null
  const there = over === null || same(from, to) ? null : wayInto(here.map, to, over, paces, prefer)
  if (there && over !== null) return { level: here, elevation: over, way: there }
  if (paces.fly === undefined || !same(from, to)) return null
  const above = wanted > ceilingOf(here.map) ? beside(1) : undefined
  if (above && isOpenAir(above.map, to)) return { level: above, elevation: 0, way: 'fly' }
  const below = wanted < 0 && isOpenAir(here.map, to) ? beside(-1) : undefined
  return below && holds(below.map, to, ceilingOf(below.map), 'fly') ? { level: below, elevation: ceilingOf(below.map), way: 'fly' } : null
}
