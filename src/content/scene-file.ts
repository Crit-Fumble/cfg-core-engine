/**
 * A scene's file and the scene it makes, with no reading or writing of files: a scene from what
 * its file holds, checked against the catalog, its world and the game system's start fields, and
 * a scene's file text as it is written.
 *
 * A scene file's legend names catalog tiles: one id, or a list from the ground up, where an item
 * may be `{ "tile": id, "turn": 90 }` to turn it. The scene as served carries the tiles it uses.
 */
import { ITEM_TILE } from '../config/map.ts'
import { SCALES, TILES_ACROSS } from '../config/scale.ts'
import { gridOf } from '../utils/scale.ts'
import { GROUND_LEVEL, LEVEL_FEET, OUTSIDE_SCENE } from '../config/space.ts'
import type { CreatureDef } from '../types/creature.ts'
import type { LightFile, MapFile, RegionFile, SoundFile, TileFile, TokenFile } from '../types/map/files.ts'
import type {
  Floor, GameMap, Placed, PlacedLight, PlacedSound, Region, RoadEncounters, SceneTile, Spot, Thing, Tile,
} from '../types/map/map.ts'
import type { Hex } from '../types/space.ts'
import type { OptionField, Options } from '../types/system/info.ts'
import { commandsOf } from '../utils/events.ts'
import { eventsOf } from '../utils/thing-uses.ts'
import { sameHex } from '../utils/hex.ts'
import { floorOf, isOpen, mapSize, nearestOpenCell, placedAt } from '../utils/map.ts'
import { checkOptions } from '../utils/options.ts'
import { inProvincialTile, sceneSuperTiles, superTilesOf } from '../utils/space.ts'
import { landingOf, type Landing } from '../utils/ways.ts'
import { ContentError, firstIssue, mapFile } from './schemas/schemas.ts'
import { isPropToken, thingOfToken, thingThrough, tokenOfThing } from './props.ts'
import { actorOf, creatureOf, NO_ACTORS, tokenOf, type ActorLookup } from './tokens.ts'

/**
 * What a scene is checked against beyond its own file: the catalog, the world it is in, the start fields of the game system,
 * and where its tokens find their Actors.
 */
type SceneContext = {
  catalog: Readonly<Record<string, Tile>>
  world: { id: string; provincialTiles: readonly Hex[] }
  startFields: readonly OptionField[]
  actors?: ActorLookup
}

/** A scene from what its file holds, checked. `path` names it in an error. */
export function sceneFrom(json: unknown, path: string, { catalog, world, startFields, actors = NO_ACTORS }: SceneContext, rev: number): GameMap {
  const parsed = mapFile.safeParse(json)
  if (!parsed.success) throw new ContentError(`${path} is not a scene: ${firstIssue(parsed.error)}`)
  const file = parsed.data
  const fail = (reason: string): never => {
    throw new ContentError(`${path}: ${reason}`)
  }
  // A level's creatures, from its tokens read through their Actors, or as a file kept them before tokens.
  const creaturesOf = (level: { creatures?: CreatureDef[]; tokens?: TokenFile[] }, where: string): CreatureDef[] => {
    if (level.creatures && level.tokens) fail(`${where} holds both creatures and tokens; a file keeps them as tokens`)
    return level.tokens?.filter(each => !isPropToken(each)).map(each => creatureOf(each, actorOf(each, world.id, actors))) ?? level.creatures ?? []
  }
  // A level's props, from its tokens read through their prop Actors (props.ts), or as a file kept them before tokens.
  const thingsOf = (level: { things?: Thing[]; tokens?: TokenFile[] }, where: string): Thing[] => {
    const tokens = level.tokens?.filter(isPropToken)
    if (level.things && tokens?.length) fail(`${where} holds both things and props' tokens; a file keeps props as tokens`)
    if (tokens?.length) return tokens.map(each => thingOfToken(each, actorOf(each, world.id, actors)))
    return (level.things ?? []).map(each => thingThrough(each, each.actorId ? (actors.get(world.id, each.actorId) ?? null) : null))
  }
  // Every scene may have an Item put down on it in play (world/loot.ts), so carries its kind.
  const tiles: Record<string, Tile> = Object.hasOwn(catalog, ITEM_TILE) ? { [ITEM_TILE]: catalog[ITEM_TILE]! } : {}
  const use = (id: string, where: string): string => {
    if (!Object.hasOwn(catalog, id)) fail(`${where} is "${id}", which tiles.json does not name`)
    tiles[id] = catalog[id]!
    return id
  }
  // A file kept before scenes had grids of their own names a scale (owner, 2026-11-29: any scale, any grid).
  const grid = file.grid ?? gridOf(SCALES[file.scale ?? 'personal'])
  if (Object.hasOwn(file.legend, OUTSIDE_SCENE)) fail(`"${OUTSIDE_SCENE}" in the legend is the mark of a Super Tile the scene does not hold`)
  const legend: Record<string, Placed[]> = {}
  for (const [mark, given] of Object.entries(file.legend)) {
    legend[mark] = (Array.isArray(given) ? given : [given]).map(item => {
      const placed = typeof item === 'string' ? { tile: item } : item
      use(placed.tile, `"${mark}" in the legend`)
      if (tiles[placed.tile]?.places !== undefined) fail(`"${mark}" in the legend is "${placed.tile}", a thing, which is placed freely rather than in a cell`)
      return placed
    })
  }
  let start: GameMap['start'] = null
  if (file.start) {
    const creation = checkOptions(startFields, file.start.creation)
    if (typeof creation === 'string') fail(`as a Starting Scene, ${creation}`)
    start = { creation: creation as Options }
  }

  // A level's Tiles, as Foundry's files keep them, or as the builder sends them.
  const sceneTilesOf = (level: { sceneTiles?: SceneTile[]; tiles?: TileFile[] }, where: string): SceneTile[] => {
    if (level.sceneTiles && level.tiles) fail(`${where} holds both scene tiles and tiles; a file keeps them as tiles`)
    const read = level.tiles?.map(sceneTileOf) ?? level.sceneTiles ?? []
    if (new Set(read.map(each => each.id)).size !== read.length) fail(`${where} has two Tiles with one id`)
    return read
  }

  // Every level, the ground first as the file holds it, then from the highest down.
  const given = [
    {
      level: GROUND_LEVEL, height: file.height ?? LEVEL_FEET, ground: file.ground, rows: file.rows, things: thingsOf(file, 'the ground level'),
      creatures: creaturesOf(file, 'the ground level'), sceneTiles: sceneTilesOf(file, 'the ground level'),
      light: file.light ?? 'bright', lights: (file.lights ?? []).map(placedLightOf), sounds: (file.sounds ?? []).map(placedSoundOf),
      ...(file.background ? { background: file.background } : {}),
    },
    ...(file.levels ?? []).map(({ tokens, creatures, tiles: sceneFileTiles, sceneTiles, ...level }) => ({
      ...level, ground: level.ground ?? file.ground, things: thingsOf({ tokens, things: level.things }, `level ${level.level}`),
      creatures: creaturesOf({ tokens, creatures }, `level ${level.level}`),
      sceneTiles: sceneTilesOf({ ...(sceneFileTiles ? { tiles: sceneFileTiles } : {}), ...(sceneTiles ? { sceneTiles } : {}) }, `level ${level.level}`),
      light: level.light ?? 'bright', lights: (level.lights ?? []).map(placedLightOf), sounds: (level.sounds ?? []).map(placedSoundOf),
    })),
  ]
  const numbers = given.map(each => each.level)
  if (new Set(numbers).size !== numbers.length) fail('two levels have the same number')
  const lowest = Math.min(...numbers)
  const highest = Math.max(...numbers)
  if (highest - lowest + 1 !== numbers.length) fail(`its levels run from ${lowest} to ${highest} with a gap; each level is on the one below it`)
  const elevation = (level: number): number => {
    const heightOf = (n: number): number => given.find(each => each.level === n)!.height
    let feet = 0
    for (let n = 0; n < level; n++) feet += heightOf(n)
    for (let n = -1; n >= level; n--) feet -= heightOf(n)
    return feet
  }

  const width = file.rows[0]!.length
  const long = file.rows.length
  if (width % TILES_ACROSS !== 0 || long % TILES_ACROSS !== 0) {
    fail(`a scene is whole Super Tiles of ${TILES_ACROSS} Base Tiles each way, and this one is ${width} by ${long}`)
  }
  const { at } = file
  if (!world.provincialTiles.some(each => sameHex(each, at.provincial))) {
    fail(`the scene is in the Provincial Tile at ${at.provincial.q}, ${at.provincial.r}, which is not one of its world's`)
  }
  if (!inProvincialTile(at.mega)) fail(`Mega Tile ${at.mega.x}, ${at.mega.y} lies outside its Provincial Tile`)
  if (at.super.x + width / TILES_ACROSS > TILES_ACROSS || at.super.y + long / TILES_ACROSS > TILES_ACROSS) {
    fail(`the scene runs past the edge of its Mega Tile, which is ${TILES_ACROSS} Super Tiles each way`)
  }

  const floors: Floor[] = given.sort((a, b) => b.level - a.level).map(each => {
    const where = each.level === GROUND_LEVEL ? 'the ground' : `the ground of level ${each.level}`
    use(each.ground, where)
    if (tiles[each.ground]?.blocks) fail(`${where} "${each.ground}" blocks, so nothing could stand anywhere`)
    const on = each.level === GROUND_LEVEL ? '' : ` of level ${each.level}`
    if (each.rows.length !== long) fail(`level ${each.level} is ${each.rows.length} rows long and the ground level ${long}`)
    each.rows.forEach((row, y) => {
      if (row.length !== width) fail(`row ${y}${on} is ${row.length} cells wide and row 0 of the ground level is ${width}`)
      const stray = [...row].find(mark => mark !== OUTSIDE_SCENE && !Object.hasOwn(legend, mark))
      if (stray !== undefined) fail(`row ${y}${on} has "${stray}", which the legend does not name`)
    })
    const held = superTilesOf(each.rows)
    if ('partly' in held) fail(`Super Tile ${held.partly.x}, ${held.partly.y}${on} is only partly in the scene; a Super Tile is in a level whole or not at all`)
    const thingIds = new Set<string>()
    for (const [index, placed] of each.things.entries()) {
      use(placed.tile, `thing ${index}${on}`)
      if (tiles[placed.tile]?.places === undefined) fail(`thing ${index}${on} is "${placed.tile}", which is not a thing but a cell's tile`)
      if (placed.x >= width || placed.y >= long) fail(`thing ${index}${on} stands off the scene`)
      // What a thing's events make it become, its own or its tile's, is drawn on the scene too, so it is the scene's.
      for (const command of commandsOf(eventsOf(placed, catalog))) {
        if (command.do !== 'become') continue
        use(command.tile, `what thing ${index}${on} becomes`)
        if (tiles[command.tile]?.places === undefined) fail(`thing ${index}${on} becomes "${command.tile}", which is no thing`)
      }
    }
    // A thing with no id is given one by its place on its level, kept once the scene is saved.
    const things = each.things.map((placed, index) => ({ ...placed, id: placed.id ?? `t${each.level}-${index}` }))
    for (const placed of things) {
      if (thingIds.has(placed.id)) fail(`two things${on} are called "${placed.id}"`)
      thingIds.add(placed.id)
    }
    return { ...each, things, elevation: elevation(each.level), spawn: { x: 0, y: 0 } }
  })
  if (sceneSuperTiles(floors, at).length === 0) fail('the scene holds no Super Tile')

  const arrival: Spot = { x: file.spawn.x, y: file.spawn.y, level: file.spawn.level ?? GROUND_LEVEL }
  const arrivalFloor = floors.find(each => each.level === arrival.level)
  if (!arrivalFloor) fail(`the spawn is on level ${arrival.level}, which the scene has not`)
  const base = {
    ...arrivalFloor!, id: file.id, world: world.id, name: file.name, grid, at, start, legend, tiles, levels: floors,
    ways: file.ways ?? [], regions: file.regions ?? [], events: file.events ?? [], arrival, rev, ...(file.music ? { music: file.music } : {}),
    ...(file.instance ? { instance: true } : {}),
    ...(hasEncounters(file.encounters) ? { encounters: file.encounters } : {}),
    ...(file.folder ? { folder: file.folder } : {}),
    ...(file.sort ? { sort: file.sort } : {}),
  }
  const shown = (level: number): GameMap => floorOf(base, level)!
  if (!isOpen(shown(arrival.level), arrival)) fail('the spawn is not on open floor')
  for (const floor of floors) {
    floor.spawn = floor.level === arrival.level
      ? { x: arrival.x, y: arrival.y }
      : (nearestOpenCell(shown(floor.level), arrival) ?? { x: arrival.x, y: arrival.y })
  }

  const ids = new Set<string>()
  for (const floor of floors) {
    for (const each of floor.creatures) {
      if (ids.has(each.id)) fail(`two creatures are called "${each.id}"`)
      ids.add(each.id)
      if (!isOpen(shown(floor.level), each)) fail(`the creature "${each.id}" does not start on open floor`)
    }
  }
  const map: GameMap = { ...base, ...arrivalFloor!, spawn: { x: arrival.x, y: arrival.y } }
  checkOwnWays(map, fail)
  return map
}

/** Throws, by `fail`, when a scene's way is not where it can be used, or leads somewhere in the scene that is not there. */
function checkOwnWays(map: GameMap, fail: (reason: string) => never): void {
  const ids = new Set<string>()
  const { width, height } = mapSize(map)
  const level = (number: number, where: string): GameMap => floorOf(map, number) ?? fail(`${where} is on level ${number}, which the scene has not`)
  const edges = new Set<string>()
  for (const way of map.ways) {
    const where = `the way "${way.id}"`
    if (ids.has(way.id)) fail(`two ways are called "${way.id}"`)
    ids.add(way.id)
    if (way.kind === 'edge') {
      level(way.level, where)
      if (edges.has(`${way.level} ${way.side}`)) fail(`two ways lead off the ${way.side} side of level ${way.level}`)
      edges.add(`${way.level} ${way.side}`)
    } else if (way.kind === 'elevator') {
      if (new Set(way.levels).size !== way.levels.length) fail(`${where} names a level twice`)
      for (const number of way.levels) if (!isOpen(level(number, where), way.at)) fail(`${where} does not stand on open floor of level ${number}`)
    } else {
      const floor = level(way.at.level, where)
      if (way.at.x >= width || way.at.y >= height || !placedAt(floor, way.at)) fail(`${where} stands off level ${way.at.level}`)
      if (way.kind === 'stairs' && !isOpen(floor, way.at)) fail(`${where} is walked onto, so it stands on open floor`)
    }
    if (way.kind === 'elevator' || (way.to.world ?? map.world) !== map.world || (way.to.scene ?? map.id) !== map.id) continue
    const landing = landingOf(way.to, { world: map.world, scene: map.id }, () => map)
    if (typeof landing === 'string') fail(`${where} ${landing}`)
    const { at, level: arrives } = landing as Landing
    const blocked = at && way.to.way === undefined && way.to.side === undefined && !isOpen(level(arrives, where), at)
    if (blocked) fail(`${where} leads to a square that is not open floor`)
  }
}

/** A Tile from a scene's file, as Foundry keeps it: its picture's link its texture's, standing under PlayTable's flags. */
const sceneTileOf = ({ _id, texture, flags, ...rest }: TileFile): SceneTile =>
  ({ id: _id, src: texture.src, ...rest, ...(flags?.playtable.standing ? { standing: true } : {}) })

/** A Tile as its scene's file keeps it, Foundry's TileDocument in squares. */
const tileFileOf = ({ id, src, standing, ...rest }: SceneTile): TileFile =>
  ({ _id: id, texture: { src }, ...rest, ...(standing ? { flags: { playtable: { standing: true } } } : {}) })

const FULL_TURN = 360
const HALF_SQUARE = 0.5

/**
 * A light from a scene's file, Foundry's AmbientLight in squares, standing in the square its middle is in; or as the builder
 * sends it. What Foundry leaves at its default is left out: all round, aimed south, stopped by walls, shining.
 */
function placedLightOf(light: PlacedLight | LightFile): PlacedLight {
  const { id, x, y, bright, dim, angle } = '_id' in light
    ? { id: light._id, x: Math.floor(light.x), y: Math.floor(light.y), ...light.config }
    : light
  return {
    id, x, y, bright, dim, ...(angle !== undefined && angle < FULL_TURN ? { angle } : {}), ...(light.rotation ? { rotation: light.rotation } : {}),
    ...(light.walls === false ? { walls: false } : {}), ...(light.hidden ? { hidden: true } : {}),
  }
}

/** A light as its scene's file keeps it, Foundry's AmbientLight in squares: its middle, and its reach under `config`. */
const lightFileOf = ({ id, x, y, bright, dim, angle, ...rest }: PlacedLight): LightFile =>
  ({ _id: id, x: x + HALF_SQUARE, y: y + HALF_SQUARE, ...rest, config: { bright, dim, ...(angle === undefined ? {} : { angle }) } })

/** A sound from a scene's file, Foundry's AmbientSound in squares, playing from the square its middle is in; or as the builder sends it. */
function placedSoundOf(sound: PlacedSound | SoundFile): PlacedSound {
  const { x, y, path, radius, volume } = sound
  return {
    id: '_id' in sound ? sound._id : sound.id, x: Math.floor(x), y: Math.floor(y), path, radius, volume,
    ...(sound.walls === false ? { walls: false } : {}), ...(sound.easing === false ? { easing: false } : {}), ...(sound.hidden ? { hidden: true } : {}),
  }
}

/** A sound as its scene's file keeps it, Foundry's AmbientSound in squares: its middle, looping. */
const soundFileOf = ({ id, x, y, ...rest }: PlacedSound): SoundFile => ({ _id: id, x: x + HALF_SQUARE, y: y + HALF_SQUARE, ...rest, repeat: true })

/**
 * A region as its scene's file keeps it, Foundry's RegionDocument in squares: its box one rectangle among its shapes, and its
 * level, its events and its hazard, PlayTable's own, under its flags.
 */
function regionFileOf({ id, name, level, area, events, hazard }: Region): RegionFile {
  const playtable = { level, ...(events.length ? { events } : {}), ...(hazard ? { hazard } : {}) }
  return { _id: id, name, shapes: [{ type: 'rectangle', ...area }], flags: { playtable } }
}

/** A creature as its scene's file keeps it: a token, written with what it holds apart from its Actor (tokens.ts). */
export type TokenFor = (creature: CreatureDef) => TokenFile
/** A prop as its scene's file keeps it: a token, written with what it holds apart from its prop Actor, if any (props.ts). */
export type ThingFor = (thing: Thing) => TokenFile

/** Whether a map's encounters on the way name any table, the map's or a country's. */
const hasEncounters = (encounters: RoadEncounters | undefined): encounters is RoadEncounters =>
  !!encounters && (!!encounters.tables?.length || Object.values(encounters.countries ?? {}).some(tables => tables.length > 0))

/**
 * A scene file as it is written: its creatures and props as Foundry's tokens, PlayTable's extras on its tokens and regions, and its
 * own events, under its flags.
 */
function withFlags(
  file: MapFile, tokenFor: TokenFor, thingFor: ThingFor,
): MapFile & { flags?: { playtable: { events?: unknown[]; music?: string; instance?: true; encounters?: RoadEncounters } } } {
  type Lists = {
    things?: Thing[]; creatures?: CreatureDef[]; tokens?: TokenFile[]; sceneTiles?: SceneTile[]; lights?: (PlacedLight | LightFile)[]
    sounds?: (PlacedSound | SoundFile)[]
  }
  const level = <L extends Lists>({ creatures, things, sceneTiles, lights, sounds, ...each }: L): L => {
    const tokens = [...(creatures ?? []).map(tokenFor), ...(things ?? []).map(thingFor)]
    const tiles = (sceneTiles ?? []).map(tileFileOf)
    const lit = (lights ?? []).map(light => lightFileOf(placedLightOf(light)))
    const heard = (sounds ?? []).map(sound => soundFileOf(placedSoundOf(sound)))
    const lists = { ...(tokens.length ? { tokens } : {}), ...(tiles.length ? { tiles } : {}), ...(lit.length ? { lights: lit } : {}) }
    return { ...each, ...lists, ...(heard.length ? { sounds: heard } : {}) } as L
  }
  const { events, music, instance, encounters, ...rest } = level(file)
  const flags = {
    ...(events?.length ? { events } : {}), ...(music ? { music } : {}), ...(instance ? { instance: true as const } : {}),
    ...(hasEncounters(encounters) ? { encounters } : {}),
  }
  return {
    ...rest, ...(file.levels ? { levels: file.levels.map(level) } : {}),
    ...(file.regions ? { regions: file.regions.map(each => ('_id' in each ? each : regionFileOf(each))) } : {}),
    ...(Object.keys(flags).length ? { flags: { playtable: flags } } : {}),
  }
}

/**
 * A scene as its file is written: one row of cells to a line and one legend entry, thing or way to
 * a line, so a change reads well in a diff, but a thing with flags written out in full. The ground
 * level comes first, then the other levels.
 */
export function sceneText(
  given: MapFile, tokenFor: TokenFor = creature => tokenOf(creature, null), thingFor: ThingFor = thing => tokenOfThing(thing, null, thing.tile),
): string {
  const file = withFlags(given, tokenFor, thingFor)
  const line = (value: unknown): string => JSON.stringify(value, null, 1).replace(/\n\s*/g, ' ').replace(/\[ /g, '[').replace(/ \]/g, ']')
  const legend = Object.entries(file.legend).map(([mark, placed]) => `    ${JSON.stringify(mark)}: ${line(placed)}`)
  const list = (indent: string, name: string, items: readonly unknown[], each: (item: unknown) => string): string =>
    `${indent}${JSON.stringify(name)}: [\n${items.map(item => `${indent}  ${each(item)}`).join(',\n')}\n${indent}]`
  /** A list whose items hold lists of their own, written out in full. */
  const nested = (indent: string, key: string, items: readonly unknown[]): string =>
    `${indent}"${key}": ${JSON.stringify(items, null, 2).split('\n').join(`\n${indent}`)}`
  const thingLine = (indent: string, thing: unknown): string =>
    (thing as { flags?: unknown }).flags ? JSON.stringify(thing, null, 2).split('\n').join(`\n${indent}  `) : line(thing)
  /** A level's lists, each closed by the one after it. */
  type Lists = { rows: string[]; things?: unknown[]; tokens?: unknown[]; tiles?: unknown[]; lights?: unknown[]; sounds?: unknown[]; background?: unknown }
  const lists = (indent: string, level: Lists): string[] => [
    ...(level.background ? [`${indent}"background": ${line(level.background)}`] : []),
    list(indent, 'rows', level.rows, row => JSON.stringify(row)),
    ...(level.things?.length ? [list(indent, 'things', level.things, thing => thingLine(indent, thing))] : []),
    ...(level.tokens?.length ? [nested(indent, 'tokens', level.tokens)] : []),
    ...(level.tiles?.length ? [list(indent, 'tiles', level.tiles, line)] : []),
    ...(level.lights?.length ? [list(indent, 'lights', level.lights, line)] : []),
    ...(level.sounds?.length ? [list(indent, 'sounds', level.sounds, line)] : []),
  ]
  const levels = (file.levels ?? []).map(level => [
    '    {',
    `      "level": ${level.level}, "height": ${level.height},${level.ground ? ` "ground": ${JSON.stringify(level.ground)},` : ''}`
      + `${level.light ? ` "light": ${JSON.stringify(level.light)},` : ''}`,
    lists('      ', level).join(',\n'),
    '    }',
  ].join('\n'))
  const tail = [
    ...lists('  ', file),
    ...(levels.length ? [`  "levels": [\n${levels.join(',\n')}\n  ]`] : []),
    ...(file.ways?.length ? [list('  ', 'ways', file.ways, line)] : []),
    ...(file.regions?.length ? [nested('  ', 'regions', file.regions)] : []),
    ...(file.flags ? [`  "flags": ${JSON.stringify(file.flags, null, 2).split('\n').join('\n  ')}`] : []),
  ]
  const spawn = file.spawn.level
    ? `{ "x": ${file.spawn.x}, "y": ${file.spawn.y}, "level": ${file.spawn.level} }`
    : `{ "x": ${file.spawn.x}, "y": ${file.spawn.y} }`
  return [
    '{',
    `  "id": ${JSON.stringify(file.id)},`,
    `  "name": ${JSON.stringify(file.name)},`,
    ...(file.folder ? [`  "folder": ${JSON.stringify(file.folder)},`] : []),
    ...(file.sort ? [`  "sort": ${file.sort},`] : []),
    `  "grid": ${line(file.grid)},`,
    `  "at": ${line(file.at)},`,
    ...(file.start ? [`  "start": ${line(file.start)},`] : []),
    `  "ground": ${JSON.stringify(file.ground)},`,
    ...(file.height !== undefined && file.height !== LEVEL_FEET ? [`  "height": ${file.height},`] : []),
    ...(file.light ? [`  "light": ${JSON.stringify(file.light)},`] : []),
    '  "legend": {',
    legend.join(',\n'),
    '  },',
    `  "spawn": ${spawn},`,
    tail.join(',\n'),
    '}',
    '',
  ].join('\n')
}
