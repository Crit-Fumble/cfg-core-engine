/**
 * What the content files must hold, checked with zod: the catalog of tiles, a world's world.json
 * and a scene's file. A file that does not hold what it should is a ContentError, which names the
 * file and the first thing wrong with it. A creature written before events holds `behaviours`, each
 * read as an event of one page (owner, 2026-11-26), and is written with events the next time its
 * scene is saved.
 */
import { z } from 'zod'
import { FLAG_SHAPE } from '../../config/events.ts'
import { LIGHT_LEVELS, LIGHT_STEP_FEET, MOST_LIGHT_FEET, SQUARE_PLACES, THING_SCALE } from '../../config/map.ts'
import { MOST_SOUND_FEET, SOUND_STEP_FEET } from '../../config/sounds.ts'
import { commandsOf } from '../../utils/events.ts'
import { isLoopSource } from '../../utils/sounds.ts'
import { SCALES, TILES_ACROSS } from '../../config/scale.ts'
import { MOST_LEVELS } from '../../config/space.ts'
import type { GameEvent } from '../../types/events.ts'
import { type Region, type Way } from '../../types/map/map.ts'
import type { ScaleId } from '../../types/scale.ts'
import {
  artSource, background, cell, COLOR_SHAPE, CREATURE_ID_SHAPE, DEGREES, depth, DOCUMENT_ID_SHAPE, feet, height,
  heldItems, hex, hoardTables, MAP_ID_SHAPE, MAX_NAME, MAX_SIDE, MODEL_SHAPE, MOST_CELL_DISTANCE, MOST_CREATURES, MOST_HEXES,
  MOST_IN_A_CELL, MOST_INTERACTIONS, MOST_LIGHTS, MOST_REGIONS, MOST_THINGS, MOST_TILES, MOST_WAYS, PACK_SHAPE,
  quarterTurn, roadEncounters, surface, TERRAIN_SHAPE, THING_ID_SHAPE, TILE_ID_SHAPE, TILE_SIZE, tileId, unflagged, within,
} from './shapes.ts'
import { interaction, interactionsShape, events } from './events.ts'
import { creature, token } from './tokens.ts'

export class ContentError extends Error {}

/** How far a part of a model is turned or tipped, in degrees, either way. */
const swing = z.number().min(-DEGREES / 2).max(DEGREES / 2)

const art = z.object({
  pack: z.string().regex(PACK_SHAPE),
  model: z.string().regex(MODEL_SHAPE),
  feetPerUnit: feet.optional(),
  feet: feet.optional(),
  lift: z.number().min(0).max(100).optional(),
  varies: z.boolean().optional(),
  joins: z.boolean().optional(),
  lone: z.string().regex(MODEL_SHAPE).optional(),
  moved: z.object({
    part: z.string().regex(MODEL_SHAPE), turn: swing.optional(), tip: swing.optional(), raise: feet.optional(),
  }).strict().optional(),
}).strict().refine(given => (given.feetPerUnit === undefined) !== (given.feet === undefined), 'gives its size as feetPerUnit or as feet, one of the two')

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
  interactions: interactionsShape.optional(),
  events: events.optional(),
  openOf: tileId.optional(),
}).strict().refine(
  tile => tile.places === undefined || (!tile.blocks && !tile.floor),
  'a thing takes places in a square; it neither blocks a cell nor floors it',
).refine(tile => !tile.unbuilt || tile.blocks === true, 'an unbuilt tile is solid ground: it blocks')

type Bag = Record<string, unknown>
const isBag = (value: unknown): value is Bag => typeof value === 'object' && value !== null && !Array.isArray(value)

/** A catalog as written, each open thing (`openOf`) filled in from the one it is: all that one is, but for what it says itself. */
const withOpen = (read: unknown): unknown => (!isBag(read) ? read : Object.fromEntries(Object.entries(read).map(([id, tile]) => {
  const closed = isBag(tile) && typeof tile.openOf === 'string' && Object.hasOwn(read, tile.openOf) ? read[tile.openOf] : null
  if (!isBag(tile) || !isBag(closed)) return [id, tile]
  return [id, { ...closed, ...tile, ...(isBag(closed.art) ? { art: { ...closed.art, ...(isBag(tile.art) ? tile.art : {}) } } : {}) }]
})))

export const tilesFile = z.preprocess(withOpen, z.record(z.string().regex(TILE_ID_SHAPE), tileFile).superRefine((tiles, check) => {
  const isThing = (id: string): boolean => Object.hasOwn(tiles, id) && tiles[id]!.places !== undefined
  for (const [id, tile] of Object.entries(tiles)) {
    const wrong = (message: string): void => check.addIssue({ code: 'custom', path: [id], message })
    if (tile.places === undefined && (tile.interactions || tile.events || tile.openOf)) wrong('is no thing, so it neither opens nor comes with anything to do')
    if (tile.openOf !== undefined && (!isThing(tile.openOf) || tiles[tile.openOf]!.openOf !== undefined)) {
      wrong(`is "${tile.openOf}" open, which is no closed thing`)
    }
    for (const command of commandsOf((tile.events ?? []) as GameEvent[])) {
      if (command.do === 'become' && !isThing(command.tile)) wrong(`becomes "${command.tile}", which is no thing`)
    }
  }
}))

const placedItem = z.union([tileId, z.object({ tile: tileId, turn: quarterTurn.optional(), ...surface }).strict()])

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
  hoard: hoardTables.optional(),
  // Placed from a prop Actor (props.ts): which of the world's, and its name as read through it.
  actorId: z.string().regex(DOCUMENT_ID_SHAPE).optional(),
  name: z.string().trim().min(1).max(MAX_NAME).optional(),
}).strict())

const tokens = z.array(token).max(MOST_CREATURES)

const contentId = z.string().regex(MAP_ID_SHAPE)

const levelNumber = z.number().int().min(-MOST_LEVELS).max(MOST_LEVELS)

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
 * A region as the builder sends it, a box of squares (types/map/map.ts `Region`), or as a file keeps it, Foundry's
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

/** A light as the builder sends it or as a file keeps it, Foundry's AmbientLight (types/map/ `PlacedLight`, `LightFile`). */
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

/** A sound as the builder sends it or as a file keeps it, Foundry's AmbientSound (types/map/ `PlacedSound`, `SoundFile`). */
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

/** A Tile (types/map/map.ts `SceneTile`): where it is and how large, in squares, turned, faded, hidden, raised in feet. */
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
  encounters: roadEncounters.optional(),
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
