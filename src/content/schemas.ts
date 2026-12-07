/**
 * What the content files must hold, checked with zod: the catalog of tiles, a world's world.json
 * and a scene's file. A file that does not hold what it should is a ContentError, which names the
 * file and the first thing wrong with it. A creature written before events holds `behaviours`, each
 * read as an event of one page (owner, 2026-11-26), and is written with events the next time its
 * scene is saved.
 */
import { SUBJECT_SCALE, TOKEN_SCALE } from '../config/token.ts'
import type { SoundId } from '../types/sounds.ts'
import { DISPOSITIONS } from '../config/disposition.ts'
import { z } from 'zod'
import { CREATURE_KINDS } from '../config/creatures.ts'
import { EVENT_LIMITS, FLAG_SHAPE, VISUAL_EFFECTS } from '../config/events.ts'
import { INTERACTION_KINDS, LIGHT_LEVELS, LIGHT_STEP_FEET, MOST_LIGHT_FEET, SQUARE_PLACES, THING_SCALE } from '../config/map.ts'
import { SAY_MAX } from '../config/protocol.ts'
import { MOST_SOUND_FEET, ONE_SHOTS, SOUND_STEP_FEET } from '../config/sounds.ts'
import { isLoopSource } from '../utils/sounds.ts'
import { SCALES, TILES_ACROSS } from '../config/scale.ts'
import { LOWEST_LEVEL_FEET, MOST_LEVELS, TALLEST_LEVEL_FEET } from '../config/space.ts'
import type { CreatureDef } from '../types/creature.ts'
import { type EventCommand, type GameEvent } from '../types/events.ts'
import type { Facing } from '../types/grid.ts'
import { type Region, type Way } from '../types/map.ts'
import type { ScaleId } from '../types/scale.ts'
import { branchesOf } from '../utils/events.ts'
import { formulaError } from '../utils/formula.ts'
import { isFacing } from '../utils/facing.ts'
import { isFileLink } from '../utils/files.ts'
import { isArtSource } from '../utils/models.ts'

export class ContentError extends Error {}

export const MAP_ID_SHAPE = /^[a-z0-9][a-z0-9-]{0,63}$/
const TILE_ID_SHAPE = MAP_ID_SHAPE
const PACK_SHAPE = /^[a-z0-9][a-z0-9-]{0,63}$/
const MODEL_SHAPE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/
const TERRAIN_SHAPE = /^[a-z][a-z-]{0,31}$/
const COLOR_SHAPE = /^#[0-9a-f]{6}$/i
/** Foundry's Dynamic Token Ring, as a token keeps it (models/token.ts). */
const tokenRing = z.object({
  enabled: z.boolean().optional(),
  colors: z.object({ ring: z.string().regex(COLOR_SHAPE).optional(), background: z.string().regex(COLOR_SHAPE).optional() }).strict().optional(),
  subject: z.object({ scale: z.number().min(SUBJECT_SCALE.least).max(SUBJECT_SCALE.most).optional() }).strict().optional(),
}).strict()
/** How a token is drawn (models/token.ts). */
export const tokenStyle = z.object({ scale: z.number().min(TOKEN_SCALE.least).max(TOKEN_SCALE.most).optional(), ring: tokenRing.optional() }).strict()
const MAX_SIDE = 512
const MAX_NAME = 80
const MOST_IN_A_CELL = 8
const MOST_THINGS = 10_000
const MOST_CREATURES = 500
/** The most Tiles a level holds, the least a Tile is across, and the highest it is raised above its floor, in feet. */
const MOST_TILES = 500
const TILE_SIZE = { least: 0.25, highestFeet: 1000 } as const
/** The widest token a file may hold, in squares: Foundry's tokens may be drawn larger than any SRD size. */
const MOST_TOKEN_SQUARES = 16
const FARTHEST_NOTICED = 12
const MAX_WORDS = 40
const CREATURE_ID_SHAPE = /^[a-z0-9][a-z0-9-]{0,39}$/
const speed = z.number().int().min(5).max(120).refine(feet => feet % 5 === 0, 'is a Speed in 5-foot steps')
const DEGREES = 360
/** The farthest a world's Provincial Tiles reach from its first, in provincialTiles each way. */
const FARTHEST_HEX = 1000
/** A stat block's id, as a game system names it: lower case words joined by hyphens. */
const STAT_BLOCK_SHAPE = /^[a-z0-9][a-z0-9-]{0,79}$/
/** A world document's id, as Foundry makes them and as one imported keeps it. */
const DOCUMENT_ID_SHAPE = /^[A-Za-z0-9_-]{1,64}$/
const MOST_HEXES = 10_000
const MOST_WAYS = 200
const MOST_REGIONS = 100
/** The most lights a level holds. */
const MOST_LIGHTS = 200
/** A thing's id, and an interaction's: lower case words and numbers joined by hyphens. */
const THING_ID_SHAPE = /^[a-z0-9][a-z0-9-]{0,39}$/
const MOST_INTERACTIONS = 12
/** The most different Items a thing holds as built, and the most of one. */
const MOST_HELD_ITEMS = 50
const MOST_HELD_COUNT = 9999
const MAX_INTERACTION_NAME = 40
/** The hardest check the SRD sets, Nearly Impossible, is DC 30. */
const MOST_DC = 30

const feet = z.number().positive().max(1000)
const art = z.object({
  pack: z.string().regex(PACK_SHAPE),
  model: z.string().regex(MODEL_SHAPE),
  feetPerUnit: feet.optional(),
  feet: feet.optional(),
  lift: z.number().min(0).max(100).optional(),
  varies: z.boolean().optional(),
  joins: z.boolean().optional(),
  lone: z.string().regex(MODEL_SHAPE).optional(),
}).strict().refine(given => (given.feetPerUnit === undefined) !== (given.feet === undefined), 'gives its size as feetPerUnit or as feet, one of the two')

/** How deep a tile's liquid, soil or chasm is, in feet: 0 on one placed tile is none, whatever its kind says. */
const depth = z.number().int().min(0).max(TALLEST_LEVEL_FEET)
/** What a Game Master may set on one placed tile or thing (models/map.ts's Surface). */
const surface = { climbable: z.boolean().optional(), liquid: depth.optional(), soil: depth.optional(), chasm: depth.optional() }

const tileFile = z.object({
  name: z.string().min(1).max(MAX_NAME),
  places: z.number().int().min(0).max(SQUARE_PLACES).optional(),
  container: z.boolean().optional(),
  floor: z.boolean().optional(),
  blocks: z.boolean().optional(),
  unbuilt: z.boolean().optional(),
  terrain: z.string().regex(TERRAIN_SHAPE).optional(),
  climbable: z.boolean().optional(),
  liquid: depth.optional(),
  soil: depth.optional(),
  chasm: depth.optional(),
  color: z.string().regex(COLOR_SHAPE).optional(),
  travel: z.object({ terrain: z.string().regex(TERRAIN_SHAPE).optional(), road: z.boolean().optional() }).strict().optional(),
  art: art.optional(),
}).strict().refine(
  tile => tile.places === undefined || (!tile.blocks && !tile.floor),
  'a thing takes places in a square; it neither blocks a cell nor floors it',
).refine(tile => !tile.unbuilt || tile.blocks === true, 'an unbuilt tile is solid ground: it blocks')
export const tilesFile = z.record(z.string().regex(TILE_ID_SHAPE), tileFile)

const tileId = z.string().regex(TILE_ID_SHAPE)
const quarterTurn = z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)])
const placedItem = z.union([tileId, z.object({ tile: tileId, turn: quarterTurn.optional(), ...surface }).strict()])
const cell = z.number().int().min(0).max(MAX_SIDE)
const hex = z.object({ q: z.number().int().min(-FARTHEST_HEX).max(FARTHEST_HEX), r: z.number().int().min(-FARTHEST_HEX).max(FARTHEST_HEX) }).strict()
const within = (count: number) => z.object({ x: z.number().int().min(0).lt(count), y: z.number().int().min(0).lt(count) }).strict()
// What comes of an interaction is its thing's events' to say (owner, 2026-11-27): a check and words written with one before are let go.
const interaction = z.object({
  id: z.string().regex(THING_ID_SHAPE), name: z.string().trim().min(1).max(MAX_INTERACTION_NAME), kind: z.enum(INTERACTION_KINDS),
})
const trigger = z.discriminatedUnion('on', [
  z.object({ on: z.literal('round') }).strict(),
  z.object({ on: z.literal('near'), within: z.number().int().min(1).max(FARTHEST_NOTICED) }).strict(),
  z.object({ on: z.literal('hears'), words: z.string().trim().min(1).max(MAX_WORDS) }).strict(),
  z.object({ on: z.literal('autorun') }).strict(),
  z.object({ on: z.literal('dies') }).strict(),
  z.object({ on: z.literal('enters') }).strict(),
  z.object({ on: z.literal('leaves') }).strict(),
  z.object({ on: z.literal('used'), interaction: z.string().regex(THING_ID_SHAPE).optional() }).strict(),
  z.object({
    on: z.literal('influenced'), ways: z.array(z.string().trim().min(1).max(MAX_WORDS)).max(EVENT_LIMITS.ways).optional(),
    result: z.enum(['success', 'failure']).optional(), least: z.number().int().min(1).max(EVENT_LIMITS.total).optional(),
  }).strict(),
])
const flagName = z.string().regex(FLAG_SHAPE)
const condition = z.discriminatedUnion('if', [
  z.object({ if: z.literal('flag'), flag: flagName, is: z.boolean() }).strict(),
  z.object({ if: z.literal('variable'), variable: flagName, compare: z.enum(['=', '!=', '<', '<=', '>', '>=']), value: z.number().int() }).strict(),
  z.object({ if: z.literal('self'), flag: flagName, is: z.boolean() }).strict(),
  z.object({ if: z.literal('fighting'), is: z.boolean() }).strict(),
])
const conditions = z.array(condition).max(EVENT_LIMITS.commands)
const command: z.ZodType<EventCommand> = z.lazy(() => z.union([
  z.object({ do: z.enum(['say', 'emote', 'ask']), text: z.string().trim().min(1).max(SAY_MAX) }).strict(),
  z.object({ do: z.enum(['approach', 'flee', 'go-home', 'face', 'fight', 'end']) }).strict(),
  z.object({ do: z.literal('disposition'), to: z.enum(DISPOSITIONS) }).strict(),
  z.object({ do: z.enum(['set-flag', 'set-self']), flag: flagName, to: z.boolean() }).strict(),
  z.object({ do: z.literal('set-variable'), variable: flagName, how: z.enum(['set', 'add', 'subtract']), value: z.number().int() }).strict(),
  z.object({ do: z.literal('wait'), rounds: z.number().int().min(1).max(100) }).strict(),
  z.object({ do: z.literal('if'), conditions: conditions.min(1), then: commands, else: commands }).strict(),
  z.object({
    do: z.literal('check'), skill: z.string().trim().min(1).max(MAX_WORDS), dc: z.number().int().min(1).max(MOST_DC), success: commands, failure: commands,
  }).strict(),
  z.object({
    do: z.literal('save'), ability: z.string().trim().min(1).max(MAX_WORDS), dc: z.number().int().min(1).max(MOST_DC), success: commands, failure: commands,
  }).strict(),
  z.object({
    do: z.literal('damage'), formula: z.string().trim().min(1).max(MAX_WORDS).refine(text => formulaError(text) === null, 'is a dice formula, as 2d6 + 1'),
    type: z.string().trim().min(1).max(MAX_WORDS),
  }).strict(),
  z.object({ do: z.literal('condition'), status: z.string().trim().min(1).max(MAX_WORDS), on: z.boolean() }).strict(),
  z.object({ do: z.literal('effect'), effect: z.enum(VISUAL_EFFECTS), on: z.enum(['it', 'them']) }).strict(),
  z.object({ do: z.literal('sound'), sound: z.enum(ONE_SHOTS as [SoundId, ...SoundId[]]) }).strict(),
  z.object({ do: z.literal('become'), tile: tileId }).strict(),
  z.object({ do: z.literal('remove') }).strict(),
  z.object({
    do: z.literal('ask-gm'),
    text: z.string().trim().min(1).max(SAY_MAX),
    choices: z.array(z.object({ label: z.string().trim().min(1).max(MAX_WORDS), then: commands }).strict()).max(EVENT_LIMITS.choices),
    alone: commands.nullable(),
  }).strict(),
]))
const commands: z.ZodType<EventCommand[]> = z.lazy(() => z.array(command).max(EVENT_LIMITS.commands))
/** How deep a list of commands goes: 1 for one with no branches. */
const depthOf = (list: readonly EventCommand[]): number => 1 + Math.max(0, ...list.flatMap(each => branchesOf(each).map(depthOf)))
const gameEvent = z.object({
  id: z.string().regex(FLAG_SHAPE),
  name: z.string().trim().min(1).max(MAX_NAME),
  pages: z.array(z.object({ conditions, trigger, commands }).strict()
    .refine(page => depthOf(page.commands) <= EVENT_LIMITS.depth, `holds branches at most ${EVENT_LIMITS.depth} deep`)).min(1).max(EVENT_LIMITS.pages),
  call: z.literal(true).optional(),
}).strict() satisfies z.ZodType<GameEvent>
const events = z.array(gameEvent).max(EVENT_LIMITS.events)
  .refine(list => new Set(list.map(each => each.id)).size === list.length, 'has two events with one id')
/** A thing's interactions and events, as a prop Actor gives them to those placed from it (props.ts), checked as a file's are. */
export const interactionsShape = z.array(interaction).max(MOST_INTERACTIONS)
export const eventsShape = events
/**
 * PlayTable's own extras on what a scene file holds (events, a thing's interactions, a creature's being for hire) sit under
 * Foundry's `flags.playtable` (owner, 2026-11-27), as a module's data does on Foundry's documents; read, they are lifted to
 * where the engine keeps them, and a file that holds them where it once did is read as well.
 */
/** What a Tile or a prop is drawn from: a member's picture or 3D model, by its link, or a model of the catalog (utils/models.ts). */
const artSource = z.string().refine(isArtSource, 'is no picture or 3D model among a member\'s files or the catalog')
const unflagged = <T extends z.ZodType>(shape: T) => z.preprocess(read => {
  if (!read || typeof read !== 'object' || !('flags' in read)) return read
  const { flags, ...rest } = read as { flags?: { playtable?: Record<string, unknown> } }
  return { ...rest, ...(flags?.playtable ?? {}) }
}, shape)
/** What a thing holds as built (owner, 2026-11-29): each Item by its name and how many. */
const heldItems = z.array(z.object({ name: z.string().trim().min(1).max(MAX_NAME), count: z.number().int().min(1).max(MOST_HELD_COUNT) }).strict())
  .max(MOST_HELD_ITEMS)

const thing = unflagged(z.object({
  id: z.string().regex(THING_ID_SHAPE).optional(),
  tile: tileId,
  x: z.number().min(0).max(MAX_SIDE),
  y: z.number().min(0).max(MAX_SIDE),
  turn: z.number().min(0).lt(DEGREES).optional(),
  scale: z.number().min(THING_SCALE.least).max(THING_SCALE.most).optional(),
  src: artSource.optional(),
  standing: z.boolean().optional(),
  ...surface,
  interactions: z.array(interaction).max(MOST_INTERACTIONS).optional(),
  events: events.optional(),
  container: z.boolean().optional(),
  items: heldItems.optional(),
  // Placed from a prop Actor (props.ts): which of the world's, and its name as read through it.
  actorId: z.string().regex(DOCUMENT_ID_SHAPE).optional(),
  name: z.string().trim().min(1).max(MAX_NAME).optional(),
}).strict())
/** A creature's rules before events, `{ when, do }`, each read as an event of one page doing the same. */
const oldRule = z.object({
  when: trigger,
  do: z.array(z.union([
    z.object({ act: z.enum(['say', 'emote', 'ask']), text: z.string().trim().min(1).max(SAY_MAX) }).strict(),
    z.object({ act: z.enum(['approach', 'flee', 'go-home']) }).strict(),
  ])).min(1).max(EVENT_LIMITS.commands),
}).strict()
const fromRules = (rules: z.infer<typeof oldRule>[]): GameEvent[] => rules.map((rule, index) => ({
  id: `rule-${index + 1}`, name: `Rule ${index + 1}`,
  pages: [{ conditions: [], trigger: rule.when, commands: rule.do.map(({ act, ...rest }) => ({ do: act, ...rest }) as EventCommand) }],
}))
const creature = unflagged(z.preprocess(read => {
  if (!read || typeof read !== 'object' || !('behaviours' in read) || 'events' in read) return read
  const { behaviours, ...rest } = read as { behaviours: unknown }
  const old = z.array(oldRule).max(EVENT_LIMITS.events).safeParse(behaviours)
  return { ...rest, events: old.success ? fromRules(old.data) : behaviours }
}, z.object({
  id: z.string().regex(CREATURE_ID_SHAPE),
  name: z.string().trim().min(1).max(MAX_NAME),
  kind: z.enum(CREATURE_KINDS),
  x: cell,
  y: cell,
  facing: z.custom<Facing>(isFacing),
  speed,
  speeds: z.object({ climb: speed.optional(), swim: speed.optional(), fly: speed.optional(), burrow: speed.optional() }).strict().optional(),
  disposition: z.enum(DISPOSITIONS).optional(),
  statBlock: z.string().regex(STAT_BLOCK_SHAPE).optional(),
  // A creature's or a region's events are written only when it has some (scene-file.ts): none read as none.
  events: events.default([]),
  hireable: z.boolean().optional(),
  rideable: z.boolean().optional(),
  trained: z.boolean().optional(),
  token: artSource.optional(),
  figure: z.literal('model').optional(),
  style: tokenStyle.optional(),
  actorId: z.string().regex(DOCUMENT_ID_SHAPE).optional(),
  hidden: z.boolean().optional(),
}).strict())) satisfies z.ZodType<CreatureDef, unknown>
/** Speeds as Foundry's 5e system keeps them, a token's own over its Actor's. */
const movement = z.object({
  walk: speed.optional(), climb: speed.optional(), swim: speed.optional(), fly: speed.optional(), burrow: speed.optional(),
}).strict()
/** How wide or deep a token is, in squares, as Foundry keeps it: a quarter of a square up to a scene's widest. */
const tokenSize = z.number().min(0.25).max(MOST_TOKEN_SQUARES)
/**
 * A creature or a prop as a scene's file keeps it, Foundry's Token document (models/map.ts `TokenFile`, content/tokens.ts,
 * props.ts): a creature's on its north-west square, turned in eighths; a prop's anywhere and any way round.
 */
export const token = z.object({
  _id: z.string().regex(CREATURE_ID_SHAPE),
  name: z.string().trim().min(1).max(MAX_NAME),
  actorId: z.string().regex(DOCUMENT_ID_SHAPE).nullable(),
  actorLink: z.literal(false).optional(),
  x: z.number().min(-1).max(MAX_SIDE),
  y: z.number().min(-1).max(MAX_SIDE),
  rotation: z.number().min(0).lt(DEGREES),
  texture: z.object({
    src: artSource, scaleX: z.number().min(THING_SCALE.least).max(THING_SCALE.most), scaleY: z.number().min(THING_SCALE.least).max(THING_SCALE.most),
  }).partial().strict().optional(),
  ring: tokenRing.optional(),
  disposition: z.number().int().min(-2).max(1).optional(),
  hidden: z.boolean().optional(),
  width: tokenSize.optional(),
  height: tokenSize.optional(),
  delta: z.object({ system: z.object({ attributes: z.object({ movement }).strict() }).strict() }).strict().optional(),
  flags: z.object({
    playtable: z.object({
      events: events.optional(), hireable: z.boolean().optional(), rideable: z.boolean().optional(), trained: z.boolean().optional(),
      figure: z.literal('model').optional(),
      source: z.string().max(MAX_NAME).optional(),
      kind: z.enum(CREATURE_KINDS).optional(), statBlock: z.string().regex(STAT_BLOCK_SHAPE).optional(),
      tile: tileId.optional(), interactions: z.array(interaction).max(MOST_INTERACTIONS).optional(), standing: z.boolean().optional(), ...surface,
      container: z.boolean().optional(), items: heldItems.optional(),
    }).strict(),
  }).strict().optional(),
}).strict()
  // A creature's token stands on a square and faces one of eight ways; a prop's, which says its tile, anywhere, any way round.
  .refine(each => each.flags?.playtable.tile !== undefined || (Number.isInteger(each.x) && Number.isInteger(each.y) && each.x >= 0 && each.y >= 0),
    'is a creature\'s token off a square')
  .refine(each => each.flags?.playtable.tile !== undefined || each.rotation % 45 === 0, 'is a creature\'s token turned other than in eighths')
const tokens = z.array(token).max(MOST_CREATURES)
const contentId = z.string().regex(MAP_ID_SHAPE)
const levelNumber = z.number().int().min(-MOST_LEVELS).max(MOST_LEVELS)
const height = z.number().int().min(LOWEST_LEVEL_FEET).max(TALLEST_LEVEL_FEET)
const side = z.enum(['north', 'east', 'south', 'west'])
const destinationShape = {
  world: contentId.optional(),
  scene: contentId.optional(),
  level: levelNumber.optional(),
  x: cell.optional(),
  y: cell.optional(),
  way: z.string().regex(CREATURE_ID_SHAPE).optional(),
  side: side.optional(),
}
type DestinationIn = { world?: string; scene?: string; x?: number; y?: number; way?: string; side?: string; level?: number }
const sensible = <T extends z.ZodType<DestinationIn>>(shape: T) => shape
  .refine(to => to.world === undefined || to.scene !== undefined, 'names the scene of the world it leads to')
  .refine(to => (to.x === undefined) === (to.y === undefined), 'gives a square as x and y, both or neither')
  .refine(
    to => [to.x !== undefined, to.way !== undefined, to.side !== undefined].filter(Boolean).length <= 1,
    'leads to a square, a way or a side, one at most',
  )
  .refine(to => to.way === undefined || to.level === undefined, 'leads to a way, which is on a level of its own')
const destination = sensible(z.object(destinationShape).strict())
const wayName = z.string().trim().min(1).max(MAX_NAME).optional()
const wayId = z.string().regex(CREATURE_ID_SHAPE)
const spot = z.object({ x: cell, y: cell, level: levelNumber.default(0) }).strict()
const steppedOrUsed = (kind: 'stairs' | 'teleporter') => z.object({ id: wayId, kind: z.literal(kind), name: wayName, at: spot, to: destination }).strict()
// A door way, as files had them before doors folded into teleporters (owner, 2026-11-27), is read as a teleporter.
const way = z.preprocess(read => (read && typeof read === 'object' && (read as { kind?: unknown }).kind === 'door' ? { ...read, kind: 'teleporter' } : read),
  z.discriminatedUnion('kind', [
    steppedOrUsed('stairs'),
    steppedOrUsed('teleporter'),
    z.object({
      id: wayId, kind: z.literal('elevator'), name: wayName, at: z.object({ x: cell, y: cell }).strict(), levels: z.array(levelNumber).min(2).max(MOST_LEVELS),
    }).strict(),
    z.object({ id: wayId, kind: z.literal('edge'), name: wayName, level: levelNumber.default(0), side, to: destination }).strict(),
  ])) satisfies z.ZodType<Way, unknown>
const rows = z.array(z.string().min(1).max(MAX_SIDE)).min(1).max(MAX_SIDE)
const across = z.number().int().min(1).max(MAX_SIDE)
const regionKeys = {
  name: z.string().trim().min(1).max(MAX_NAME),
  level: levelNumber,
  // A creature's or a region's events are written only when it has some (scene-file.ts): none read as none.
  events: events.default([]),
  hazard: z.string().regex(FLAG_SHAPE).optional(),
}
/**
 * A region as the builder sends it, a box of squares (models/map.ts `Region`), or as a file keeps it, Foundry's
 * RegionDocument in squares: one rectangle among its `shapes`, its level and what else is PlayTable's own under its flags.
 */
const region = unflagged(z.union([
  z.object({ id: z.string().regex(FLAG_SHAPE), area: z.object({ x: cell, y: cell, width: across, height: across }).strict(), ...regionKeys }).strict(),
  z.object({
    _id: z.string().regex(FLAG_SHAPE), ...regionKeys,
    shapes: z.tuple([z.object({ type: z.literal('rectangle'), x: cell, y: cell, width: across, height: across, rotation: z.literal(0).optional() }).strict()]),
  }).strict(),
]).transform((read): Region => {
  if (!('_id' in read)) return read
  const { _id, shapes: [{ x, y, width, height }], ...rest } = read
  return { id: _id, ...rest, area: { x, y, width, height } }
}))
/** A light's reach either way, in feet: as far as a Bullseye Lantern's 120 at most, in steps of 5. */
const lightFeet = z.number().int().min(0).max(MOST_LIGHT_FEET)
  .refine(feet => feet % LIGHT_STEP_FEET === 0, `is a reach in steps of ${LIGHT_STEP_FEET} feet`)
/** A light as the builder sends it or as a file keeps it, Foundry's AmbientLight (models/map.ts `PlacedLight`, `LightFile`). */
const lightAngle = z.number().min(0).max(DEGREES)
const lightKeys = { rotation: z.number().min(0).lt(DEGREES).optional(), walls: z.boolean().optional(), hidden: z.boolean().optional() }
const placedLight = z.object({
  id: z.string().regex(THING_ID_SHAPE), x: cell, y: cell, bright: lightFeet, dim: lightFeet, angle: lightAngle.optional(), ...lightKeys,
}).strict()
const lightFile = z.object({
  _id: z.string().regex(THING_ID_SHAPE), x: z.number().min(0).max(MAX_SIDE), y: z.number().min(0).max(MAX_SIDE), ...lightKeys,
  config: z.object({ bright: lightFeet, dim: lightFeet, angle: lightAngle.optional() }).strict(),
}).strict()
const lights = z.array(z.union([placedLight, lightFile])).max(MOST_LIGHTS)
  .refine(list => new Set(list.map(each => ('_id' in each ? each._id : each.id))).size === list.length, 'has two lights with one id')
const soundFeet = z.number().int().min(SOUND_STEP_FEET).max(MOST_SOUND_FEET)
  .refine(feet => feet % SOUND_STEP_FEET === 0, `is a reach in steps of ${SOUND_STEP_FEET} feet`)
/** What an ambient sound or a scene's music plays: a loop of the game's, or a member's sound file (utils/sounds.ts). */
const loopSource = z.string().refine(isLoopSource, 'is no loop of the game\'s nor a sound among a member\'s files')
/** A sound as the builder sends it or as a file keeps it, Foundry's AmbientSound (models/map.ts `PlacedSound`, `SoundFile`). */
const soundKeys = {
  path: loopSource, radius: soundFeet, volume: z.number().min(0).max(1),
  walls: z.boolean().optional(), easing: z.boolean().optional(), hidden: z.boolean().optional(),
}
const placedSound = z.object({ id: z.string().regex(THING_ID_SHAPE), x: cell, y: cell, ...soundKeys }).strict()
const soundFile = z.object({
  _id: z.string().regex(THING_ID_SHAPE), x: z.number().min(0).max(MAX_SIDE), y: z.number().min(0).max(MAX_SIDE), repeat: z.boolean().optional(),
  ...soundKeys,
}).strict()
const sounds = z.array(z.union([placedSound, soundFile])).max(MOST_LIGHTS)
  .refine(list => new Set(list.map(each => ('_id' in each ? each._id : each.id))).size === list.length, 'has two sounds with one id')
/** A picture laid on a level: one of a member's pictures, by its link. */
const picture = z.string().refine(src => isFileLink(src, 'image'), 'is no picture among a member\'s files')
const background = z.object({ src: picture }).strict()
/** A Tile (models/map.ts `SceneTile`): where it is and how large, in squares, turned, faded, hidden, raised in feet. */
const placedTile = {
  x: z.number().min(-MAX_SIDE).max(MAX_SIDE), y: z.number().min(-MAX_SIDE).max(MAX_SIDE),
  width: z.number().min(TILE_SIZE.least).max(MAX_SIDE), height: z.number().min(TILE_SIZE.least).max(MAX_SIDE),
  rotation: z.number().min(0).lt(DEGREES).optional(), alpha: z.number().min(0).max(1).optional(), hidden: z.boolean().optional(),
  elevation: z.number().min(0).max(TILE_SIZE.highestFeet).optional(),
}
const sceneTiles = z.array(z.object({ id: z.string().regex(THING_ID_SHAPE), src: artSource, ...placedTile, standing: z.boolean().optional() }).strict())
  .max(MOST_TILES)
const sceneTileFiles = z.array(z.object({
  _id: z.string().regex(THING_ID_SHAPE), texture: z.object({ src: artSource }).strict(), ...placedTile,
  flags: z.object({ playtable: z.object({ standing: z.boolean().optional() }).strict() }).strict().optional(),
}).strict()).max(MOST_TILES)
const levelFile = z.object({
  level: levelNumber.refine(level => level !== 0, 'is another level than the ground, which is the file\'s own rows'),
  height,
  ground: tileId.optional(),
  rows,
  things: z.array(thing).max(MOST_THINGS).optional(),
  creatures: z.array(creature).max(MOST_CREATURES).optional(),
  tokens: tokens.optional(),
  light: z.enum(LIGHT_LEVELS).optional(),
  lights: lights.optional(),
  sounds: sounds.optional(),
  background: background.optional(),
  sceneTiles: sceneTiles.optional(),
  tiles: sceneTileFiles.optional(),
}).strict()
/** The most a scene's cell is across, in its units: a hundred miles, or as many feet. */
const MOST_CELL_DISTANCE = 100_000

export const mapFile = unflagged(z.object({
  id: z.string().regex(MAP_ID_SHAPE),
  name: z.string().min(1).max(MAX_NAME),
  scale: z.custom<ScaleId>(value => typeof value === 'string' && Object.hasOwn(SCALES, value)).optional(),
  grid: z.object({ type: z.enum(['square', 'hex']), distance: z.number().positive().max(MOST_CELL_DISTANCE), units: z.enum(['ft', 'mi']) }).strict().optional(),
  at: z.object({ provincial: hex, mega: within(TILES_ACROSS), super: within(TILES_ACROSS) }).strict(),
  start: z.object({ creation: z.unknown() }).strict().optional(),
  ground: tileId,
  height: height.optional(),
  legend: z.record(z.string().length(1), z.union([placedItem, z.array(placedItem).max(MOST_IN_A_CELL)])),
  spawn: z.object({ x: cell, y: cell, level: levelNumber.optional() }).strict(),
  rows,
  things: z.array(thing).max(MOST_THINGS).optional(),
  creatures: z.array(creature).max(MOST_CREATURES).optional(),
  tokens: tokens.optional(),
  light: z.enum(LIGHT_LEVELS).optional(),
  lights: lights.optional(),
  sounds: sounds.optional(),
  music: loopSource.optional(),
  instance: z.boolean().optional(),
  folder: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/).nullable().optional(),
  sort: z.number().int().safe().optional(),
  background: background.optional(),
  sceneTiles: sceneTiles.optional(),
  tiles: sceneTileFiles.optional(),
  levels: z.array(levelFile).max(MOST_LEVELS - 1).optional(),
  ways: z.array(way).max(MOST_WAYS).optional(),
  regions: z.array(region).max(MOST_REGIONS)
    .refine(regions => new Set(regions.map(each => each.id)).size === regions.length, 'has two regions with one id').optional(),
  events: events.optional(),
}))

export const worldFile = z.object({
  name: z.string().trim().min(1).max(MAX_NAME),
  system: z.string().min(1).max(MAX_NAME),
  provincialTiles: z.array(hex).min(1).max(MOST_HEXES),
  within: sensible(z.object({ ...destinationShape, world: contentId, scene: contentId }).strict()).optional(),
}).strict()

export function parseJson(text: string, path: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    throw new ContentError(`${path} is not readable JSON`)
  }
}

export const firstIssue = (error: z.ZodError): string => `${error.issues[0]?.path.join('.')} ${error.issues[0]?.message}`

