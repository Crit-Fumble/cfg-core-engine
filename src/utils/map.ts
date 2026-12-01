/**
 * Reading a map (models/map.ts): what stands in a cell, and what entering it costs under a game
 * system's grid rules. A square holds SQUARE_PLACES places, and a thing takes some of them. The
 * places things take in a square crowd it as creatures do, and when they take every place nothing
 * can enter it.
 */
import { SQUARE_PLACES } from '../constants/map.ts'
import { GROUND_LEVEL, LEVEL_FEET } from '../constants/space.ts'
import type { Terrain, Vec } from '../models/grid.ts'
import { SURFACE_KEYS, type Floor, type GameMap, type Placed, type Surface, type Thing, type Tile, type Way } from '../models/map.ts'
import type { GridRules } from '../models/system.ts'
import { key } from './grid.ts'
import { hexesApart } from './cells.ts'
import { scaleOf } from './scale.ts'

export const mapSize = (map: GameMap): { width: number; height: number } => ({ width: map.rows[0]?.length ?? 0, height: map.rows.length })

/** How a scene is known across every world: its world's id and its own. */
export const sceneKey = (world: string, scene: string): string => `${world}/${scene}`

/** How one level of a scene is known across every world. */
export const floorKey = (world: string, scene: string, level: number): string => `${sceneKey(world, scene)}@${level}`

/**
 * An instanced scene's copy (owner, 2026-11-29): each party, and each solo player, plays a copy of its own, its id the
 * scene's and the copy's key, `crypt~delvers`. In play the copy is a scene of its own, its creatures, things and what was
 * explored apart; to the player it is the scene, named by the copy's name.
 */
export const copySceneId = (scene: string, copy: string): string => `${scene}~${copy}`
/** The scene a copy is of, by its id; a scene's own id for one that is none. */
export const baseScene = (scene: string): string => scene.split('~')[0]!
/** The copy's key a scene id names; null for one that is no copy. */
export const copyOfScene = (scene: string): string | null => (scene.includes('~') ? scene.slice(scene.indexOf('~') + 1) : null)

/** The scene shown at another of its levels, or null for a level it has not. */
export function floorOf(map: GameMap, level: number): GameMap | null {
  if (map.level === level) return map
  const floor = map.levels.find(each => each.level === level)
  return floor ? { ...map, ...floor } : null
}

/** What a scene of one level is made from: that level's own, its light Bright Light unless it says otherwise. */
type OneLevel = Omit<GameMap, 'level' | 'elevation' | 'height' | 'levels' | 'ways' | 'regions' | 'events' | 'arrival' | 'light' | 'lights' | 'sounds'
  | 'sceneTiles'> & Partial<Pick<GameMap, 'light' | 'lights' | 'sounds' | 'sceneTiles'>>

/** A scene of one level, the ground, with no ways, regions or events, from what that level holds. */
export function oneLevel(map: OneLevel): GameMap {
  const floor: Floor = {
    level: GROUND_LEVEL, elevation: 0, height: LEVEL_FEET, ground: map.ground, rows: map.rows, things: map.things, creatures: map.creatures, spawn: map.spawn,
    light: map.light ?? 'bright', lights: map.lights ?? [], sounds: map.sounds ?? [], sceneTiles: map.sceneTiles ?? [],
  }
  return { ...map, ...floor, levels: [floor], ways: [], regions: [], events: [], arrival: { ...map.spawn, level: GROUND_LEVEL } }
}

/** A level as players are told it: the ground, or how many levels up or down. */
export const levelName = (level: number): string =>
  level === GROUND_LEVEL ? 'Ground level' : level > 0 ? `Level ${level}` : `Level −${-level}`

/** Whether a way stands on a level, and so is drawn and used there; an edge is on its level but on no square of it. */
export const wayOn = (way: Way, level: number): boolean =>
  (way.kind === 'elevator' ? way.levels.includes(level) : way.kind === 'edge' ? way.level === level : way.at.level === level)

/** The ways on the level a map shows that stand on a square, with that square. */
export const waysStanding = (map: GameMap): { way: Way; at: Vec }[] =>
  map.ways.flatMap(way => (way.kind !== 'edge' && wayOn(way, map.level) ? [{ way, at: { x: way.at.x, y: way.at.y } }] : []))

/** What is placed in a cell, from the ground up, or null for a cell off the map or on a Super Tile the scene does not hold. */
export function placedAt(map: GameMap, at: Vec): readonly Placed[] | null {
  const mark = map.rows[at.y]?.[at.x]
  return mark === undefined ? null : (map.legend[mark] ?? null)
}

/** How deep a chasm in a cell goes, in feet (Tile's `chasm`, as placed there): 0 for none. */
export const chasmAt = (map: GameMap, at: Vec): number => Math.max(0, ...(tilesAt(map, at) ?? []).map(tile => tile.chasm ?? 0))

/** Whether anything is drawn in a cell: one on a Super Tile the scene holds that holds no unbuilt tile, and no chasm. */
export function drawnAt(map: GameMap, at: Vec): boolean {
  const placed = placedAt(map, at)
  return placed !== null && !placed.some(each => map.tiles[each.tile]?.unbuilt) && chasmAt(map, at) === 0
}

/** The cell a point of the map lies in. */
export const cellOf = (point: { x: number; y: number }): Vec => ({ x: Math.floor(point.x), y: Math.floor(point.y) })

/** A thing's name: its prop Actor's, as read through it, or else its tile's (PlayTable's shared/utils/props.ts). */
export const thingName = (thing: Pick<Thing, 'name' | 'tile'>, tiles: Readonly<Record<string, { name: string }>>): string =>
  thing.name ?? tiles[thing.tile]?.name ?? thing.tile

const thingsByCell = new WeakMap<GameMap, Map<string, Thing[]>>()

/** The things standing in a cell. A map never changes once made, so each map's things are sorted into cells once. */
export function thingsAt(map: GameMap, at: Vec): readonly Thing[] {
  let byCell = thingsByCell.get(map)
  if (!byCell) {
    byCell = new Map()
    for (const thing of map.things) {
      const { x, y } = cellOf(thing)
      const key = `${x},${y}`
      byCell.set(key, [...(byCell.get(key) ?? []), thing])
    }
    thingsByCell.set(map, byCell)
  }
  return byCell.get(`${at.x},${at.y}`) ?? []
}

/** The places the things in a cell take, never more than the square holds. */
export const clutterAt = (map: GameMap, at: Vec): number =>
  Math.min(SQUARE_PLACES, thingsAt(map, at).reduce((sum, thing) => sum + (map.tiles[thing.tile]?.places ?? 0), 0))

/** A placed tile or thing as it is: its kind, with whatever a Game Master set on this one in place of the kind's. */
function asPlaced(tile: Tile, placed: Surface): Tile {
  const own = SURFACE_KEYS.filter(key => placed[key] !== undefined)
  return own.length ? { ...tile, ...Object.fromEntries(own.map(key => [key, placed[key]])) } : tile
}

/**
 * A map with what has become of some of its things, by id: each its tile now, or gone with null; and the things play put down
 * where the map had none, each given whole.
 */
export function thingsChanged(map: GameMap, changes: readonly { id: string; tile: string | null; thing?: Thing }[]): GameMap {
  if (!changes.length) return map
  const now = new Map(changes.map(change => [change.id, change.tile]))
  const things = map.things.flatMap(thing => {
    if (!thing.id || !now.has(thing.id)) return [thing]
    const tile = now.get(thing.id)
    return tile === null || tile === undefined ? [] : [{ ...thing, tile }]
  })
  const built = new Set(map.things.map(thing => thing.id))
  const added = changes.flatMap(change => (change.thing && change.tile !== null && !built.has(change.id) ? [{ ...change.thing, id: change.id }] : []))
  return { ...map, things: [...things, ...added] }
}

/** Whether a thing holds Items (owner, 2026-11-29): as its own window says, else as its kind does. */
export const holdsItems = (thing: Thing, tiles: Readonly<Record<string, Tile>>): boolean => thing.container ?? tiles[thing.tile]?.container === true

/** Every tile in a cell, as placed there: the ground first and the things standing in it last, or null for a cell off the map. */
export function tilesAt(map: GameMap, at: Vec): Tile[] | null {
  const placed = placedAt(map, at)
  if (!placed) return null
  const tiles: Tile[] = []
  const ground = map.tiles[map.ground]
  if (ground) tiles.push(ground)
  for (const each of [...placed, ...thingsAt(map, at)]) {
    const tile = map.tiles[each.tile]
    if (tile) tiles.push(asPlaced(tile, each))
  }
  return tiles
}

/** Whether a creature can stand in a cell: nothing there blocks, and things do not take every place. */
export function isOpen(map: GameMap, at: Vec): boolean {
  const tiles = tilesAt(map, at)
  return tiles !== null && !tiles.some(tile => tile.blocks) && clutterAt(map, at) < SQUARE_PLACES
}

/** The open cell nearest a square, ring by ring outward and each ring from north-west to south-east, or null when none is. */
export function nearestOpenCell(map: GameMap, from: Vec): Vec | null {
  if (isOpen(map, from)) return { x: from.x, y: from.y }
  const { width, height } = mapSize(map)
  for (let ring = 1; ring <= Math.max(width, height); ring++) {
    for (let y = from.y - ring; y <= from.y + ring; y++) {
      for (let x = from.x - ring; x <= from.x + ring; x++) {
        if (Math.max(Math.abs(x - from.x), Math.abs(y - from.y)) === ring && isOpen(map, { x, y })) return { x, y }
      }
    }
  }
  return null
}

/**
 * Whether a cell is crowded for one more creature taking `own` of its places, with `creatures` places
 * taken by those already in it and those its things take, by the game system's rules: whether they
 * would not all fit.
 */
export function isCrowded(map: GameMap, rules: GridRules, at: Vec, creatures: number, own = 1): boolean {
  const scale = scaleOf(map.grid)
  const crowdedAt = scale ? rules.crowdedAt[scale] : undefined
  return crowdedAt !== undefined && creatures + clutterAt(map, at) + own > crowdedAt
}

/**
 * Whether a cell is difficult for one more creature to enter: for its terrain, for its things
 * taking as many places as the system calls cluttered, or for a crowd.
 */
function isDifficult(map: GameMap, rules: GridRules, at: Vec, creatures: number, own = 1): boolean {
  const difficult = tilesAt(map, at)?.some(tile => tile.terrain !== undefined && rules.difficultTerrain.includes(tile.terrain)) ?? false
  const scale = scaleOf(map.grid)
  const clutteredAt = scale ? rules.clutteredAt[scale] : undefined
  const cluttered = clutteredAt !== undefined && clutterAt(map, at) >= clutteredAt
  return difficult || cluttered || isCrowded(map, rules, at, creatures, own)
}

/** Squares of movement it costs one taking `own` places to enter a cell whose creatures take `creatures` of its places, by the game system's rules. */
export const entryCost = (map: GameMap, rules: GridRules, at: Vec, creatures: number, own = 1): number =>
  isDifficult(map, rules, at, creatures, own) ? rules.difficultCost : 1

/**
 * The map as the geometry sees it, under a game system's rules. A step is between open cells, or
 * from one into an exit: a cell off the level that is open where it leads, by its key
 * (utils/grid.ts). Whether a diagonal step may pass a filled cell's corner is the system's to say.
 */
export function terrainOf(map: GameMap, rules: GridRules, exits: ReadonlySet<string> = new Set()): Terrain {
  const open = (at: Vec): boolean => isOpen(map, at) || exits.has(key(at))
  if (map.grid.type === 'hex') {
    return { ...mapSize(map), hex: true, canStep: (from, to) => isOpen(map, from) && open(to) && hexesApart(from, to) === 1 }
  }
  return {
    ...mapSize(map),
    canStep: (from, to) => {
      if (!isOpen(map, from) || !open(to)) return false
      const diagonal = from.x !== to.x && from.y !== to.y
      return !diagonal || rules.cutsCorners || (open({ x: to.x, y: from.y }) && open({ x: from.x, y: to.y }))
    },
  }
}

/** A terrain as a way on foot is found over it: into no chasm from beside one (owner, 2026-11-30), though along one's floor. */
export const avoidingChasms = (terrain: Terrain, map: GameMap): Terrain =>
  ({ ...terrain, canStep: (from, to) => terrain.canStep(from, to) && (chasmAt(map, to) === 0 || chasmAt(map, from) > 0) })

/**
 * The country a cell is on a map travelers cross, by its tiles' `travel`: the kind of the uppermost of its tiles that names one,
 * else its ground's; and whether any of its tiles is a good road.
 */
export function travelAt(map: GameMap, at: Vec): { terrain: string | null; road: boolean } {
  const tiles = (placedAt(map, at) ?? []).map(placed => map.tiles[placed.tile]).filter(tile => tile !== undefined)
  const terrain = [...tiles].reverse().find(tile => tile.travel?.terrain)?.travel?.terrain ?? map.tiles[map.ground]?.travel?.terrain ?? null
  return { terrain, road: tiles.some(tile => tile.travel?.road === true) }
}
