/**
 * Where a scene's ways lead (types/map/map.ts), worked out against the scenes there are: the scene,
 * the level and the square a character arrives on, or why a way leads nowhere. Nothing here judges
 * whether the square is free: whoever moves the character finds room near it.
 */
import { GROUND_LEVEL } from '../config/space.ts'
import type { Vec } from '../types/grid.ts'
import type { Destination, GameMap, Side, Way } from '../types/map/map.ts'

/** What a way needs to know of a scene it may lead to. */
type WaysScene = Pick<GameMap, 'world' | 'id' | 'name' | 'levels' | 'ways' | 'arrival'>

/** Where a way leads: a scene, a level of it and a square of that, or null for the level's spawn. */
export type Landing = { world: string; scene: string; level: number; at: Vec | null }

/** Where along a side of a level's box a character left it: the side, and how far along it from its west or north end. */
type Crossing = { side: Side; along: number }

export const SIDES: readonly Side[] = ['north', 'east', 'south', 'west']

/** The side of a box a cell just off it lies beyond, or null for one on it or beyond a corner. */
export function sideBeyond(at: Vec, width: number, height: number): Side | null {
  const north = at.y < 0
  const south = at.y >= height
  const west = at.x < 0
  const east = at.x >= width
  if ([north, south, west, east].filter(Boolean).length !== 1) return null
  return north ? 'north' : south ? 'south' : west ? 'west' : 'east'
}

/** How far along its side of the box a cell beyond it lies. */
export const alongSide = (at: Vec, side: Side): number => (side === 'north' || side === 'south' ? at.x : at.y)

/** The cell of a box's side as far along it as asked, or its middle when nobody crossed a side to get there. */
function cellOnSide(side: Side, width: number, height: number, along: number | null): Vec {
  const across = side === 'north' || side === 'south' ? width : height
  const kept = Math.min(Math.max(along ?? Math.floor(across / 2), 0), across - 1)
  if (side === 'north') return { x: kept, y: 0 }
  if (side === 'south') return { x: kept, y: height - 1 }
  if (side === 'west') return { x: 0, y: kept }
  return { x: width - 1, y: kept }
}

/**
 * Where a destination leads from a level of a scene, for a character who left it crossing a side
 * or not, or why it leads nowhere. Its level is the ground unless it says, or the level of the way
 * it leads to; a destination naming nothing but its scene is the scene's spawn.
 */
export function landingOf(
  to: Destination,
  from: { world: string; scene: string; crossing?: Crossing },
  sceneOf: (world: string, scene: string) => WaysScene | undefined,
): Landing | string {
  const world = to.world ?? from.world
  const sceneId = to.scene ?? from.scene
  const scene = sceneOf(world, sceneId)
  if (!scene) {
    return to.world ? `leads to the scene "${sceneId}" of the world "${world}", which there is not` : `leads to the scene "${sceneId}", which there is not`
  }
  const there = { world, scene: sceneId }
  if (to.way !== undefined) {
    const way = scene.ways.find(each => each.id === to.way)
    if (!way) return `leads to the way "${to.way}" of ${scene.name}, which there is not`
    if (way.kind === 'edge' || way.kind === 'elevator') return `leads to the way "${to.way}" of ${scene.name}, which stands on no one square of one level`
    return { ...there, level: way.at.level, at: { x: way.at.x, y: way.at.y } }
  }
  const named = to.x !== undefined || to.side !== undefined || to.level !== undefined
  if (!named) return { ...there, level: scene.arrival.level, at: { x: scene.arrival.x, y: scene.arrival.y } }
  const level = to.level ?? GROUND_LEVEL
  const floor = scene.levels.find(each => each.level === level)
  if (!floor) return `leads to a level of ${scene.name} that it has not`
  const width = floor.rows[0]?.length ?? 0
  const height = floor.rows.length
  if (to.x !== undefined && to.y !== undefined) {
    if (to.x >= width || to.y >= height) return `leads off ${scene.name}`
    return { ...there, level, at: { x: to.x, y: to.y } }
  }
  if (to.side) return { ...there, level, at: cellOnSide(to.side, width, height, from.crossing?.along ?? null) }
  return { ...there, level, at: null }
}

/** A way as players are told of it: its name, or its kind's. */
export function wayName(way: Way): string {
  if (way.name) return way.name
  return { stairs: 'Stairs', door: 'Door', teleporter: 'Teleporter', elevator: 'Elevator', edge: 'The way on' }[way.kind]
}
