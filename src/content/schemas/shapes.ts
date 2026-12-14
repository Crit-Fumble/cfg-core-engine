/** The limits and the small shapes every content schema is built from (schemas.ts). */
import { z } from 'zod'
import { LOWEST_LEVEL_FEET, TALLEST_LEVEL_FEET } from '../../config/space.ts'
import { isFileLink } from '../../utils/files.ts'
import { isArtSource } from '../../utils/models.ts'

export const MAP_ID_SHAPE = /^[a-z0-9][a-z0-9-]{0,63}$/

export const TILE_ID_SHAPE = MAP_ID_SHAPE

export const PACK_SHAPE = /^[a-z0-9][a-z0-9-]{0,63}$/

export const MODEL_SHAPE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/

export const TERRAIN_SHAPE = /^[a-z][a-z-]{0,31}$/

export const COLOR_SHAPE = /^#[0-9a-f]{6}$/i

export const MAX_SIDE = 512

export const MAX_NAME = 80

export const MOST_IN_A_CELL = 8

export const MOST_THINGS = 10_000

export const MOST_CREATURES = 500

/** The most Tiles a level holds, the least a Tile is across, and the highest it is raised above its floor, in feet. */
export const MOST_TILES = 500

export const TILE_SIZE = { least: 0.25, highestFeet: 1000 } as const

/** The widest token a file may hold, in squares: Foundry's tokens may be drawn larger than any SRD size. */
export const MOST_TOKEN_SQUARES = 16

export const FARTHEST_NOTICED = 12

export const MAX_WORDS = 40

export const CREATURE_ID_SHAPE = /^[a-z0-9][a-z0-9-]{0,39}$/

export const speed = z.number().int().min(5).max(120).refine(feet => feet % 5 === 0, 'is a Speed in 5-foot steps')

export const DEGREES = 360

/** The farthest a world's Provincial Tiles reach from its first, in provincialTiles each way. */
const FARTHEST_HEX = 1000

/** A stat block's id, as a game system names it: lower case words joined by hyphens. */
export const STAT_BLOCK_SHAPE = /^[a-z0-9][a-z0-9-]{0,79}$/

/** A world document's id, as Foundry makes them and as one imported keeps it. */
export const DOCUMENT_ID_SHAPE = /^[A-Za-z0-9_-]{1,64}$/

export const MOST_HEXES = 10_000

export const MOST_WAYS = 200

export const MOST_REGIONS = 100

/** The most lights a level holds. */
export const MOST_LIGHTS = 200

/** A thing's id, and an interaction's: lower case words and numbers joined by hyphens. */
export const THING_ID_SHAPE = /^[a-z0-9][a-z0-9-]{0,39}$/

export const MOST_INTERACTIONS = 12

/** The most different Items a thing holds as built, and the most of one. */
const MOST_HELD_ITEMS = 50

const MOST_HELD_COUNT = 9999

export const MAX_INTERACTION_NAME = 40

/** The hardest check the SRD sets, Nearly Impossible, is DC 30. */
export const MOST_DC = 30

export const feet = z.number().positive().max(1000)

/** How deep a tile's liquid, soil or chasm is, in feet: 0 on one placed tile is none, whatever its kind says. */
export const depth = z.number().int().min(0).max(TALLEST_LEVEL_FEET)

/** What a Game Master may set on one placed tile or thing (types/map/map.ts's Surface). */
export const surface = { climbable: z.boolean().optional(), liquid: depth.optional(), soil: depth.optional(), chasm: depth.optional() }

export const tileId = z.string().regex(TILE_ID_SHAPE)

export const quarterTurn = z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)])

export const cell = z.number().int().min(0).max(MAX_SIDE)

export const hex = z.object({ q: z.number().int().min(-FARTHEST_HEX).max(FARTHEST_HEX), r: z.number().int().min(-FARTHEST_HEX).max(FARTHEST_HEX) }).strict()

export const within = (count: number) => z.object({ x: z.number().int().min(0).lt(count), y: z.number().int().min(0).lt(count) }).strict()

/**
 * PlayTable's own extras on what a scene file holds (events, a thing's interactions, a creature's being for hire) sit under
 * Foundry's `flags.playtable` (owner, 2026-11-27), as a module's data does on Foundry's documents; read, they are lifted to
 * where the engine keeps them, and a file that holds them where it once did is read as well.
 */
/** What a Tile or a prop is drawn from: a member's picture or 3D model, by its link, or a model of the catalog (utils/models.ts). */
export const artSource = z.string().refine(isArtSource, 'is no picture or 3D model among a member\'s files or the catalog')

export const unflagged = <T extends z.ZodType>(shape: T) => z.preprocess(read => {
  if (!read || typeof read !== 'object' || !('flags' in read)) return read
  const { flags, ...rest } = read as { flags?: { playtable?: Record<string, unknown> } }
  return { ...rest, ...(flags?.playtable ?? {}) }
}, shape)

/** What a thing holds as built (owner, 2026-11-29): each Item by its name and how many. */
export const heldItems = z.array(z.object({ name: z.string().trim().min(1).max(MAX_NAME), count: z.number().int().min(1).max(MOST_HELD_COUNT) }).strict())
  .max(MOST_HELD_ITEMS)

/** The most Rollable Tables a container's hoard rolls on. */
const MOST_HOARD_TABLES = 10

/** The world's Rollable Tables a container's hoard rolls on as it is first opened, by their ids. */
export const hoardTables = z.array(z.string().regex(DOCUMENT_ID_SHAPE)).min(1).max(MOST_HOARD_TABLES)

/** The most Rollable Tables a map's, or one country's, encounters on the way roll on, and the most countries given tables of their own. */
const MOST_ROAD_TABLES = 10
const MOST_ROAD_COUNTRIES = 32

const roadTables = z.array(z.string().regex(DOCUMENT_ID_SHAPE)).max(MOST_ROAD_TABLES)

/** A map's encounters on the way (types/map/map.ts RoadEncounters): its tables, and each country's in their place. */
export const roadEncounters = z.object({
  tables: roadTables.optional(),
  countries: z.record(z.string().regex(TERRAIN_SHAPE), roadTables).refine(each => Object.keys(each).length <= MOST_ROAD_COUNTRIES).optional(),
}).strict()

export const height = z.number().int().min(LOWEST_LEVEL_FEET).max(TALLEST_LEVEL_FEET)

/** A picture laid on a level: one of a member's pictures, by its link. */
const picture = z.string().refine(src => isFileLink(src, 'image'), 'is no picture among a member\'s files')

export const background = z.object({ src: picture }).strict()

/** The most a scene's cell is across, in its units: a hundred miles, or as many feet. */
export const MOST_CELL_DISTANCE = 100_000
