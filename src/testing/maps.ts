/**
 * Maps for engine tests, written as rows with one tile per character on a ground of plain floor.
 * Each is a scene of the world `test`, and none is checked as content is, so it may be any size.
 */
import type { GameEvent } from '../types/events.ts'
import type { GameMap, Tile } from '../types/map/map.ts'
import { BASE_GRID } from '../utils/scale.ts'

/** An event that makes a thing another tile as one of its interactions is used. */
const becoming = (interaction: string, tile: string): GameEvent =>
  ({ id: interaction, name: interaction, pages: [{ conditions: [], trigger: { on: 'used', interaction }, commands: [{ do: 'become', tile }] }] })

/** What a gate that opens and closes comes with, and a box that opens on what it holds. */
const GATE_USES: Pick<Tile, 'interactions' | 'events'> = {
  interactions: [{ id: 'open', name: 'Open', kind: 'interact', when: 'closed' }, { id: 'close', name: 'Close', kind: 'interact', when: 'open' }],
  events: [becoming('open', 'gate-open'), becoming('close', 'gate')],
}
const BOX_USES: Pick<Tile, 'interactions' | 'events'> = {
  interactions: [{ id: 'open', name: 'Open', kind: 'interact', when: 'closed' }], events: [becoming('open', 'box-open')],
}

export const TEST_TILES = {
  floor: { name: 'Floor' },
  wall: { name: 'Wall', blocks: true },
  pillar: { name: 'Pillar', blocks: true },
  rubble: { name: 'Rubble', terrain: 'rubble' },
  rock: { name: 'Rock', blocks: true, unbuilt: true },
  water: { name: 'Water', floor: true, liquid: 10 },
  shallows: { name: 'Shallows', floor: true, liquid: 2 },
  sand: { name: 'Sand', floor: true, soil: 10 },
  bog: { name: 'Bog', travel: { terrain: 'swamp' } },
  road: { name: 'Road', travel: { road: true } },
  ladder: { name: 'Ladder', climbable: true },
  chest: { name: 'Chest', places: 1 },
  'open-chest': { name: 'Open chest', places: 1 },
  door: { name: 'Door', places: 4 },
  gate: { name: 'Gate', places: 4, ...GATE_USES },
  'gate-open': { name: 'Gate', places: 0, openOf: 'gate', ...GATE_USES },
  box: { name: 'Box', places: 1, container: true, ...BOX_USES },
  'box-open': { name: 'Box', places: 1, container: true, openOf: 'box', ...BOX_USES },
  chasm: { name: 'Chasm', floor: true, chasm: 10 },
} satisfies Record<string, Tile>

/** A level of a test map other than the ground: its number, its rows, and its height, 10 feet unless it says. */
type TestLevel = { level: number; rows: string[]; height?: number }

type TestMap = Pick<GameMap, 'id' | 'rows'> & Partial<Pick<GameMap, 'name' | 'grid' | 'spawn' | 'world' | 'start' | 'at' | 'ways'>> & {
  legend: Record<string, keyof typeof TEST_TILES>
  levels?: TestLevel[]
}

/**
 * A map whose legend names one test tile for each character; a floor character places nothing on
 * the floor that is already there. Its rows are its ground level, and it may have others. Every
 * level's spawn is the map's.
 */
export function testMap({ legend, levels = [], rows, ...map }: TestMap): GameMap {
  const spawn = map.spawn ?? { x: 1, y: 1 }
  const given = [{ level: 0, rows, height: 10 }, ...levels].sort((a, b) => b.level - a.level)
  const heightOf = (level: number): number => given.find(each => each.level === level)?.height ?? 10
  const elevation = (level: number): number => {
    let feet = 0
    for (let n = 0; n < level; n++) feet += heightOf(n)
    for (let n = -1; n >= level; n--) feet -= heightOf(n)
    return feet
  }
  const floors = given.map(each => ({
    level: each.level, elevation: elevation(each.level), height: each.height ?? 10, ground: 'floor', rows: each.rows, things: [], creatures: [],
    spawn: { ...spawn },
    light: 'bright' as const, lights: [], sounds: [], sceneTiles: [],
  }))
  return {
    name: map.id, grid: { ...BASE_GRID }, world: 'test', start: { creation: {} }, ...map,
    ...floors.find(each => each.level === 0)!,
    at: map.at ?? { provincial: { q: 0, r: 0 }, mega: { x: 4, y: 4 }, super: { x: 0, y: 0 } },
    rev: 1,
    legend: Object.fromEntries(Object.entries(legend).map(([mark, tile]) => [mark, tile === 'floor' ? [] : [{ tile }]])),
    tiles: TEST_TILES,
    levels: floors,
    ways: map.ways ?? [],
    regions: [],
    events: [],
    arrival: { ...spawn, level: 0 },
  }
}
