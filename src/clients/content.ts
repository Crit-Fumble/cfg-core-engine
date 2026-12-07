/**
 * The content, read at boot from a folder: `tiles.json` is the catalog of tiles scenes are made
 * of, shared by every world, and `worlds/` holds a folder for each world, named for its id, with
 * its `world.json` (its name, the game system it is played in, and its Provincial Tiles)
 * and a `scenes/` folder of one JSON file per scene, named for the scene's id. A folder with
 * nothing in it is content with no world, and the server still runs.
 *
 * A world may lie within a scene of another (`within`), never within itself however far round. A
 * world or a scene saved from the builder is checked as one read at boot is, then written to its
 * file, so the folder is the one copy. No two scenes of a world hold the same Super Tile, and a way
 * leads only to a scene there is, and to a level or a way it has. A scene file changed by hand is
 * read in again while the server runs.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, watch, writeFileSync } from 'node:fs'
import { join, sep } from 'node:path'
import type { MapFile } from '../types/map/files.ts'
import type { Destination, GameMap, Tile, WorldInfo } from '../types/map/map.ts'
import type { OptionField } from '../types/system/info.ts'
import { hexKey } from '../utils/hex.ts'
import { floorOf, isOpen, sceneKey } from '../utils/map.ts'
import { sceneSuperTiles } from '../utils/space.ts'
import { onLayout } from '../utils/scale.ts'
import { landingOf, type Landing } from '../utils/ways.ts'
import { tokenOfThing } from '../content/props.ts'
import { sceneFrom, sceneText, type ThingFor, type TokenFor } from '../content/scene-file.ts'
import { MAP_ID_SHAPE } from '../content/schemas/shapes.ts'
import { ContentError, firstIssue, mapFile, parseJson, tilesFile, worldFile } from '../content/schemas/schemas.ts'
import { actorOf, NO_ACTORS, tokenOf, type ActorLookup } from '../content/tokens.ts'

export { ContentError } from '../content/schemas/schemas.ts'
export { MAP_ID_SHAPE } from '../content/schemas/shapes.ts'
export { NO_ACTORS, type ActorLookup } from '../content/tokens.ts'


/**
 * What content is checked against that it does not hold: the game system the server plays, by id, the fields of a Starting
 * Scene's options, and where a scene's tokens find their Actors (tokens.ts), none unless given.
 */
/** `tokenSize`: how wide a creature of a stat block's token is written, in squares (the game system's `tokenSize`); one when not given. */
export type ContentRules = {
  system: string; startFields: readonly OptionField[]; actors?: ActorLookup; tokenSize?: (statBlock: string | null) => number
}

export type Content = {
  dir: string
  rules: ContentRules
  tiles: Readonly<Record<string, Tile>>
  worlds: Map<string, WorldInfo>
  /** Every world's scenes, by sceneKey. */
  scenes: Map<string, GameMap>
  /** Each scene file's text as last read or written, by sceneKey, so a file that has not changed is not read in again. */
  texts: Map<string, string>
}

const readJson = (path: string): unknown => parseJson(readFileSync(path, 'utf8'), path)

/** How long a scene file is left to settle after it changes before it is read: an editor touches a file more than once. */
const SETTLE_MS = 200

const worldDir = (content: Content, world: string): string => join(content.dir, 'worlds', world)
const scenePath = (content: Content, world: string, scene: string): string => join(worldDir(content, world), 'scenes', `${scene}.json`)

/** Writes a file beside where it goes and renames it over the old one, so a crash mid-write never leaves half a file. */
function writeWhole(path: string, text: string): void {
  writeFileSync(`${path}.next`, text)
  renameSync(`${path}.next`, path)
}

function readTiles(path: string): Record<string, Tile> {
  if (!existsSync(path)) return {}
  const parsed = tilesFile.safeParse(readJson(path))
  if (!parsed.success) throw new ContentError(`${path} is not a catalog of tiles: ${firstIssue(parsed.error)}`)
  return parsed.data as Record<string, Tile>
}

function worldFrom(json: unknown, id: string, path: string, rules: ContentRules): WorldInfo {
  const parsed = worldFile.safeParse(json)
  if (!parsed.success) throw new ContentError(`${path} is not a world: ${firstIssue(parsed.error)}`)
  const { name, system, provincialTiles, within } = parsed.data
  if (system !== rules.system) throw new ContentError(`${path}: the world is played in "${system}", and this server plays "${rules.system}"`)
  if (new Set(provincialTiles.map(hexKey)).size !== provincialTiles.length) throw new ContentError(`${path}: a Provincial Tile is named twice`)
  if (within?.world === id) throw new ContentError(`${path}: a world does not lie within itself`)
  return { id, name, system, provincialTiles, within: within ?? null }
}

/** Where each Super Tile a scene holds lies in its world, as a key: its Provincial Tile, Mega Tile and own place. */
/** The Super Tiles of its world's layout a scene holds: none for one that stands on its own, not of 5-foot squares (utils/scale.ts onLayout). */
const claims = (map: GameMap): string[] => !onLayout(map.grid) ? [] :
  sceneSuperTiles(map.levels, map.at).map(tile => `${hexKey(map.at.provincial)}/${map.at.mega.x},${map.at.mega.y}/${tile.x},${tile.y}`)

const sceneOf = (content: Content) => (world: string, scene: string): GameMap | undefined => content.scenes.get(sceneKey(world, scene))

/** Why a destination does not lead where it can be stood, or null when it does. */
function leadsNowhere(content: Content, destination: Destination, from: { world: string; scene: string }): string | null {
  const landing = landingOf(destination, from, sceneOf(content))
  if (typeof landing === 'string') return landing
  const { at, level, world, scene } = landing as Landing
  const floor = floorOf(content.scenes.get(sceneKey(world, scene))!, level)!
  return at && destination.x !== undefined && !isOpen(floor, at) ? 'leads to a square that is not open floor' : null
}

/** Throws when a way of a scene leads to another scene there is not, or to a level, a way or a square it has not. */
function checkWaysOut(content: Content, map: GameMap, path: string): void {
  for (const way of map.ways) {
    if (way.kind === 'elevator' || ((way.to.world ?? map.world) === map.world && (way.to.scene ?? map.id) === map.id)) continue
    const nowhere = leadsNowhere(content, way.to, { world: map.world, scene: map.id })
    if (nowhere) throw new ContentError(`${path}: the way "${way.id}" ${nowhere}`)
  }
}

/** Throws when a world lies within a world or a scene there is not, or within itself by way of others. */
function checkWithin(content: Content, world: WorldInfo, path: string): void {
  if (!world.within) return
  const seen = new Set([world.id])
  for (let at: WorldInfo | undefined = world; at?.within; at = content.worlds.get(at.within.world)) {
    if (seen.has(at.within.world)) throw new ContentError(`${path}: the world lies within itself, by way of "${at.within.world}"`)
    seen.add(at.within.world)
  }
  if (!content.worlds.has(world.within.world)) throw new ContentError(`${path}: the world lies within "${world.within.world}", which there is not`)
  const nowhere = leadsNowhere(content, world.within, { world: world.within.world, scene: world.within.scene })
  if (nowhere) throw new ContentError(`${path}: where the world lies ${nowhere}`)
}

/** Throws when a scene holds a Super Tile another of its world's scenes holds. */
function checkClaims(content: Content, map: GameMap, path: string, scenes: Iterable<GameMap> = content.scenes.values()): void {
  const mine = new Set(claims(map))
  for (const other of scenes) {
    if (other.world !== map.world || other.id === map.id) continue
    if (claims(other).some(claim => mine.has(claim))) throw new ContentError(`${path}: the scene holds a Super Tile that the scene "${other.id}" holds`)
  }
}

/** The world a scene is saved into, or a ContentError when there is none. */
function worldOf(content: Content, world: string): WorldInfo {
  const found = MAP_ID_SHAPE.test(world) ? content.worlds.get(world) : undefined
  if (!found) throw new ContentError(`There is no world called "${world}".`)
  return found
}

const contextFor = (content: Content, world: WorldInfo) => ({
  catalog: content.tiles, world, startFields: content.rules.startFields, ...(content.rules.actors ? { actors: content.rules.actors } : {}),
})

/** How a creature of a world's scene is written: as a token, with what it holds apart from its Actor. */
const tokenFor = (content: Content, world: string): TokenFor => creature => tokenOf(
  creature, actorOf({ actorId: creature.actorId ?? null }, world, content.rules.actors ?? NO_ACTORS), content.rules.tokenSize?.(creature.statBlock ?? null),
)

/** How a prop of a world's scene is written: as a token, with what it holds apart from its prop Actor. */
const thingFor = (content: Content, world: string): ThingFor => thing => tokenOfThing(
  thing, actorOf({ actorId: thing.actorId ?? null }, world, content.rules.actors ?? NO_ACTORS), content.tiles[thing.tile]?.name ?? thing.tile,
)

/**
 * Checks a scene sent from the builder as a scene file is checked at boot, writes it to its file,
 * and puts it in the content in place of the scene it replaces, if any. Returns the scene.
 */
export function saveScene(content: Content, world: string, json: unknown): GameMap {
  const info = worldOf(content, world)
  const id = (json as { id?: unknown } | null)?.id
  const known = typeof id === 'string' ? content.scenes.get(sceneKey(world, id)) : undefined
  const map = sceneFrom(json, 'the scene sent', contextFor(content, info), (known?.rev ?? 0) + 1)
  checkClaims(content, map, 'the scene sent')
  checkWaysOut(content, map, 'the scene sent')
  // Its grid as it was read, a file kept with a scale being written with that scale's grid.
  const file = { ...(mapFile.parse(json) as MapFile), grid: map.grid }
  mkdirSync(join(worldDir(content, world), 'scenes'), { recursive: true })
  const text = sceneText(file, tokenFor(content, world), thingFor(content, world))
  writeWhole(scenePath(content, world, map.id), text)
  content.texts.set(sceneKey(world, map.id), text)
  content.scenes.set(sceneKey(world, map.id), map)
  return map
}

/**
 * Saves scenes of a world as one change, as `saveScene` saves one: each is checked with the others
 * in place, and none is written unless every one passes. Returns the scenes, in the order sent.
 */
export function saveScenes(content: Content, world: string, jsons: readonly unknown[]): GameMap[] {
  const info = worldOf(content, world)
  const maps = jsons.map((json, index) => {
    const id = (json as { id?: unknown } | null)?.id
    const known = typeof id === 'string' ? content.scenes.get(sceneKey(world, id)) : undefined
    return sceneFrom(json, `scene ${index + 1} sent`, contextFor(content, info), (known?.rev ?? 0) + 1)
  })
  if (new Set(maps.map(map => map.id)).size !== maps.length) throw new ContentError('The scenes sent name one scene twice.')
  const after = new Map(content.scenes)
  for (const map of maps) after.set(sceneKey(world, map.id), map)
  for (const [index, map] of maps.entries()) {
    checkClaims(content, map, `scene ${index + 1} sent`, after.values())
    checkWaysOut({ ...content, scenes: after }, map, `scene ${index + 1} sent`)
  }
  mkdirSync(join(worldDir(content, world), 'scenes'), { recursive: true })
  for (const [index, map] of maps.entries()) {
    const text = sceneText({ ...(mapFile.parse(jsons[index]) as MapFile), grid: map.grid }, tokenFor(content, world), thingFor(content, world))
    writeWhole(scenePath(content, world, map.id), text)
    content.texts.set(sceneKey(world, map.id), text)
    content.scenes.set(sceneKey(world, map.id), map)
  }
  return maps
}

/**
 * Makes a world, or with an id that has one changes its name and Provincial Tiles, and writes its
 * world.json. A Provincial Tile that holds a scene stays. Returns the world.
 */
export function saveWorld(content: Content, id: string, json: unknown): WorldInfo {
  if (!MAP_ID_SHAPE.test(id)) throw new ContentError('A world\'s id is lower-case letters, digits and hyphens.')
  const given = { system: content.rules.system, ...(json as object | null) }
  const world = worldFrom(given, id, 'the world sent', content.rules)
  checkWithin(content, world, 'the world sent')
  const kept = new Set(world.provincialTiles.map(hexKey))
  const stranded = [...content.scenes.values()].find(map => map.world === id && !kept.has(hexKey(map.at.provincial)))
  if (stranded) {
    throw new ContentError(
      `The scene "${stranded.name}" is in the Provincial Tile at ${stranded.at.provincial.q}, ${stranded.at.provincial.r}, so that one stays.`,
    )
  }
  mkdirSync(join(worldDir(content, id), 'scenes'), { recursive: true })
  const file = { name: world.name, system: world.system, provincialTiles: world.provincialTiles, ...(world.within ? { within: world.within } : {}) }
  writeWhole(join(worldDir(content, id), 'world.json'), `${JSON.stringify(file, null, 2)}\n`)
  content.worlds.set(id, world)
  return world
}

/**
 * Reads a scene's file again. Returns the scene when the file holds a different scene than before,
 * and null when it holds the same one or is gone; throws a ContentError when it is not a scene.
 */
export function reloadScene(content: Content, world: string, id: string): GameMap | null {
  const info = MAP_ID_SHAPE.test(world) ? content.worlds.get(world) : undefined
  if (!info || !MAP_ID_SHAPE.test(id)) return null
  const path = scenePath(content, world, id)
  if (!existsSync(path)) return null
  const text = readFileSync(path, 'utf8')
  const key = sceneKey(world, id)
  if (content.texts.get(key) === text) return null
  const map = sceneFrom(parseJson(text, path), path, contextFor(content, info), (content.scenes.get(key)?.rev ?? 0) + 1)
  if (map.id !== id) throw new ContentError(`${world}/scenes/${id}.json holds the scene "${map.id}"; a scene's file is named for its id`)
  checkClaims(content, map, path)
  checkWaysOut(content, map, path)
  content.texts.set(key, text)
  content.scenes.set(key, map)
  return map
}

/** A scene's file as it is kept, read from the text last read or written; null for none. */
export function sceneFileOf(content: Content, world: string, id: string): MapFile | null {
  const text = content.texts.get(sceneKey(world, id))
  return text ? (parseJson(text, `${world}/scenes/${id}.json`) as MapFile) : null
}

/**
 * Deletes a scene, as Foundry deletes a Scene: its file goes, and the world forgets it. Refused while a way of another of
 * the world's scenes leads to it or a world lies within it, which would be left leading nowhere.
 */
export function deleteScene(content: Content, world: string, id: string): void {
  const key = sceneKey(world, id)
  if (!content.scenes.has(key)) throw new ContentError('There is no such scene.')
  const leading = [...content.scenes.values()].find(map => map.world === world && map.id !== id
    && map.ways.some(way => way.kind !== 'elevator' && way.to.scene === id && (way.to.world ?? world) === world))
  if (leading) throw new ContentError(`A way of ${leading.name} leads to it: lead that way elsewhere first.`)
  const inside = [...content.worlds.values()].find(info => info.within?.world === world && info.within.scene === id)
  if (inside) throw new ContentError(`The world ${inside.name} lies within it.`)
  rmSync(scenePath(content, world, id), { force: true })
  content.texts.delete(key)
  content.scenes.delete(key)
}

/**
 * Reads a world's scenes again through their Actors, as one of its Actors changed (owner, 2026-11-28: a token reads its
 * Actor as play goes). Returns the scenes whose creatures came out otherwise than before.
 */
export function readActorsAgain(content: Content, world: string): GameMap[] {
  const info = content.worlds.get(world)
  if (!info) return []
  const changed: GameMap[] = []
  for (const [key, map] of content.scenes) {
    const text = content.texts.get(key)
    if (map.world !== world || !text) continue
    const again = sceneFrom(parseJson(text, key), key, contextFor(content, info), map.rev + 1)
    const read = (scene: GameMap): string => JSON.stringify(scene.levels.map(level => [level.creatures, level.things]))
    if (read(again) === read(map)) continue
    content.scenes.set(key, again)
    changed.push(again)
  }
  return changed
}

/** Calls `changed` with each scene whose file changes on disk, and `refused` with why a changed file was not read in. */
export function watchScenes(content: Content, changed: (map: GameMap) => void, refused: (reason: string) => void): { close(): void } {
  const dir = join(content.dir, 'worlds')
  if (!existsSync(dir)) return { close() {} }
  const settling = new Map<string, NodeJS.Timeout>()
  const watcher = watch(dir, { recursive: true }, (_, name) => {
    const parts = name?.split(sep) ?? []
    const [world, folder, file] = parts
    if (parts.length !== 3 || folder !== 'scenes' || !world || !file?.endsWith('.json')) return
    const id = file.slice(0, -'.json'.length)
    const key = sceneKey(world, id)
    clearTimeout(settling.get(key))
    settling.set(key, setTimeout(() => {
      settling.delete(key)
      try {
        const map = reloadScene(content, world, id)
        if (map) changed(map)
      } catch (error) {
        refused(error instanceof ContentError ? error.message : `${world}/scenes/${file} could not be read`)
      }
    }, SETTLE_MS))
  })
  watcher.unref()
  return {
    close() {
      watcher.close()
      for (const timer of settling.values()) clearTimeout(timer)
    },
  }
}

export function loadContent(dir: string, rules: ContentRules): Content {
  const content: Content = { dir, rules, tiles: readTiles(join(dir, 'tiles.json')), worlds: new Map(), scenes: new Map(), texts: new Map() }
  const worldsDir = join(dir, 'worlds')
  const worldIds = existsSync(worldsDir)
    ? readdirSync(worldsDir, { withFileTypes: true }).filter(entry => entry.isDirectory()).map(entry => entry.name).sort()
    : []
  for (const id of worldIds) {
    const path = join(worldsDir, id, 'world.json')
    if (!MAP_ID_SHAPE.test(id)) throw new ContentError(`worlds/${id}: a world's folder is named for its id, in lower-case letters, digits and hyphens`)
    if (!existsSync(path)) throw new ContentError(`worlds/${id} has no world.json`)
    const world = worldFrom(readJson(path), id, path, rules)
    content.worlds.set(id, world)
    const scenesDir = join(worldsDir, id, 'scenes')
    const files = existsSync(scenesDir) ? readdirSync(scenesDir).filter(name => name.endsWith('.json')).sort() : []
    for (const name of files) {
      const scenePathNow = join(scenesDir, name)
      const text = readFileSync(scenePathNow, 'utf8')
      const map = sceneFrom(parseJson(text, scenePathNow), scenePathNow, contextFor(content, world), 1)
      if (`${map.id}.json` !== name) throw new ContentError(`worlds/${id}/scenes/${name} holds the scene "${map.id}"; a scene's file is named for its id`)
      checkClaims(content, map, scenePathNow)
      content.texts.set(sceneKey(id, map.id), text)
      content.scenes.set(sceneKey(id, map.id), map)
    }
  }
  // Ways and worlds lead to scenes and worlds read in after them, so they are checked once all are in.
  for (const world of content.worlds.values()) checkWithin(content, world, join(worldsDir, world.id, 'world.json'))
  for (const map of content.scenes.values()) checkWaysOut(content, map, join(worldsDir, map.world, 'scenes', `${map.id}.json`))
  return content
}
