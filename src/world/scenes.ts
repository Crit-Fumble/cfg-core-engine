/**
 * The places of play (places.ts): every level of every scene, each made from the content with what play kept of its
 * things, its exits worked out against every scene there is, and the settings of the world it is in. A scene saved again
 * is put in, keeping what play made of it (owner, 2026-11-27): its things, its creatures and its fights. A Game Master
 * goes from one to another. An instanced scene (owner, 2026-11-29) is played in copies, one for each party and each
 * solo player, each a scene of its own (utils/map.ts copySceneId), made as the first of them comes and kept.
 */
import type { Vec } from '../types/grid.ts'
import type { GameMap } from '../types/map/map.ts'
import { ENGINE_SETTINGS } from '../config/settings.ts'
import { baseScene, copyOfScene, copySceneId, floorKey, floorOf, isOpen, sceneKey, terrainOf } from '../utils/map.ts'
import { settingsOf } from '../utils/settings.ts'
import type { GameSystem } from '../types/system/system.ts'
import type { WorldContent } from './content.ts'
import type { Creatures } from './creatures/creatures.ts'
import { exitsOf, superTileIndex } from './exits.ts'
import type { Fights } from './fights/fights.ts'
import type { Heights } from './heights.ts'
import type { KeptThings } from '../types/kept.ts'
import { arrival, nearestOpen, type Place, type Player } from './places.ts'

type ScenesHost = {
  content: WorldContent
  system: GameSystem
  /** Each world's settings, by its id (config/settings.ts): those not set are their defaults. */
  settings(world: string): Readonly<Record<string, string>>
  creatures(): Creatures
  fights(): Fights
  heights(): Heights
  /** Everyone at the table, connected or away. */
  players(): Iterable<Player>
  /** How many of a cell's places the characters and creatures standing in it take, leaving one out. */
  others(place: Place, at: Vec, except: unknown): number
  /** How many of a square's places one takes while exploring. */
  placesOf(state: unknown, place: Place): number
  sendZone(playerId: string): void
  /** Lets go of what a player plays, a creature or an away character, if anything. */
  letGo(player: Player): void
}

export class Scenes {
  readonly #host: ScenesHost
  /** Every level of every scene, by floorKey. */
  readonly #places = new Map<string, Place>()
  /** Every scene, by sceneKey, as the world was last given it. */
  readonly #scenes = new Map<string, GameMap>()
  /** What its table kept of each level's things, by floorKey, until the level is made. */
  readonly #keptThings: Map<string, Readonly<KeptThings>>
  /** Each copy's name, by its key, as the first to come into it gave it. */
  readonly #copies = new Map<string, string>()

  constructor(host: ScenesHost, keptThings: Readonly<Record<string, Readonly<KeptThings>>>) {
    this.#host = host
    this.#keptThings = new Map(Object.entries(keptThings))
  }

  /**
   * Makes a place of every level of every scene in the content, then brings their creatures to life,
   * every level made first so a follower comes back on whatever level it was, then works out the exits.
   */
  build(): void {
    for (const map of this.#host.content.scenes.values()) {
      this.#scenes.set(sceneKey(map.world, map.id), map)
      for (const level of map.levels) this.#makePlace(floorOf(map, level.level)!, false)
    }
    for (const place of this.#places.values()) this.#host.creatures().spawn(place)
    this.#refreshExits()
  }

  /** The place a level of a scene is, if the world has it: a copy of an instanced scene made as it is first asked for. */
  placeAt(world: string, scene: string, level: number): Place | undefined {
    const known = this.#places.get(floorKey(world, scene, level))
    if (known) return known
    const copy = copyOfScene(scene)
    const base = copy === null ? undefined : this.#scenes.get(sceneKey(world, baseScene(scene)))
    if (!base?.instance || !base.levels.some(each => each.level === level)) return undefined
    for (const each of base.levels) if (!this.#places.has(floorKey(world, scene, each.level))) this.#makePlace(copyOf(base, each.level, copy!))
    this.#refreshExits()
    return this.#places.get(floorKey(world, scene, level))
  }

  /**
   * The place a player comes to on a level of a scene: their copy's, where it is an instance and they play in a copy, which
   * is named for them as it is made; the scene's own otherwise.
   */
  placeFor(player: Pick<Player, 'copy'>, world: string, scene: string, level: number): Place | undefined {
    const base = this.#scenes.get(sceneKey(world, baseScene(scene)))
    if (!base?.instance || !player.copy || copyOfScene(scene) !== null) return this.placeAt(world, scene, level)
    this.#copies.set(player.copy.key, player.copy.name)
    return this.placeAt(world, copySceneId(scene, player.copy.key), level)
  }

  /** The place a character with nowhere else to be arrives on a scene: the level its spawn is on, in its copy where it plays in one. */
  arrivalPlace(world: string, scene: string, player: Pick<Player, 'copy'> = { copy: null }): Place | undefined {
    const map = this.#scenes.get(sceneKey(world, baseScene(scene)))
    return map ? this.placeFor(player, world, scene, map.arrival.level) : undefined
  }

  /** A scene as the world was last given it; a copy's is its scene's. */
  scene(world: string, scene: string): GameMap | undefined {
    return this.#scenes.get(sceneKey(world, baseScene(scene)))
  }

  /** The copies of a world's instanced scenes in play: each its scene, its key and its name. */
  copies(world: string): { scene: string; copy: string; name: string }[] {
    const seen = new Map<string, { scene: string; copy: string; name: string }>()
    for (const { map } of this.#places.values()) {
      const copy = copyOfScene(map.id)
      if (map.world !== world || copy === null) continue
      seen.set(map.id, { scene: baseScene(map.id), copy, name: this.#copies.get(copy) ?? copy })
    }
    return [...seen.values()]
  }

  /** A world's scenes, by id. */
  sceneIds(world: string): string[] {
    return [...this.#scenes.values()].filter(map => map.world === world).map(map => map.id)
  }

  /** Every level of a scene, or of one of its copies, by its id, in play now. */
  placesOf(world: string, scene: string): Place[] {
    return [...this.#places.values()].filter(place => place.map.world === world && place.map.id === scene)
  }

  /** A level as its scene places it, before play made anything of its things: the scene's, or a copy's. */
  original(place: Place): GameMap {
    const { world, id, level } = place.map
    const base = this.#scenes.get(sceneKey(world, baseScene(id)))!
    const copy = copyOfScene(id)
    return copy === null ? floorOf(base, level)! : copyOf(base, level, copy)
  }

  /** A copy nobody is in goes from play, its creatures with it (a reset of it: resets.ts). */
  dropCopy(world: string, scene: string): void {
    for (const place of this.placesOf(world, scene)) {
      this.#host.creatures().clear(place)
      this.#places.delete(floorKey(world, scene, place.map.level))
    }
  }

  /** A copy's name, by its key, as it was given; its key for one not named. */
  copyName(copy: string): string {
    return this.#copies.get(copy) ?? copy
  }

  /** Where a character arriving on a map is put: its spawn, or the nearest cell to it that is not crowded for it. */
  arrival(place: Place, state?: unknown): Vec {
    return arrival(place, this.#host.system.grid, at => this.#host.others(place, at, null), state === undefined ? 1 : this.#host.placesOf(state, place))
  }

  /** Every one of the settings of a map's world, the engine's and the game system's, set or by default. */
  settingsOn(place: Place): Record<string, string> {
    return settingsOf([...ENGINE_SETTINGS, ...this.#host.system.settings], this.#host.settings(place.map.world))
  }

  /** What became of each level's things, by floorKey: those kept of levels not made, and those of every place. */
  keepThings(): Record<string, KeptThings> {
    return { ...Object.fromEntries(this.#keptThings), ...this.#host.fights().things.keep() }
  }

  /**
   * Puts a changed or new scene in the world, every level of it, keeping what play made of it: its
   * things, its creatures and its fights. A character or a creature whose square is no longer open is
   * moved to the nearest one that is, and one on a level the scene no longer has to its spawn.
   * Everyone on the scene is sent it again, and so is anyone whose exits it changed.
   */
  replaceMap(map: GameMap): void {
    this.#scenes.set(sceneKey(map.world, map.id), map)
    // Its copies change with it, each keeping what play made of it.
    const copies = new Set([...this.#places.values()].flatMap(({ map: each }) =>
      (each.world === map.world && baseScene(each.id) === map.id && copyOfScene(each.id) !== null ? [copyOfScene(each.id)!] : [])))
    this.#replaceOne(map, null)
    for (const copy of copies) this.#replaceOne(map, copy)
  }

  /** Puts a scene saved again in play, as it is or as one of its copies (see replaceMap). */
  #replaceOne(map: GameMap, copy: string | null): void {
    const { system } = this.#host
    const creatures = this.#host.creatures()
    const fights = this.#host.fights()
    const id = copy === null ? map.id : copySceneId(map.id, copy)
    const kept = new Set<Place>()
    for (const level of map.levels) {
      const shown = copy === null ? floorOf(map, level.level)! : copyOf(map, level.level, copy)
      const known = this.#places.get(floorKey(map.world, id, level.level))
      if (!known) {
        kept.add(this.#makePlace(shown))
        continue
      }
      kept.add(known)
      known.map = shown
      known.terrain = known.walkable = terrainOf(shown, system.grid)
      known.exits = new Map()
      // What became of its things in play is kept, by their ids.
      fights.things.apply(known)
      // Its creatures keep what play made of them, and a fight there goes on (owner, 2026-11-27).
      creatures.refresh(known)
      for (const player of this.#host.players()) {
        if (player.place !== known || !player.body || isOpen(shown, player.body.at)) continue
        player.body.at = nearestOpen(known, player.body.at, system.grid, at => this.#host.others(known, at, player))
      }
    }
    const gone = [...this.#places].filter(([, place]) => place.map.world === map.world && place.map.id === id && !kept.has(place))
    for (const [cell, place] of gone) {
      fights.endEncounter(place)
      creatures.clear(place)
      this.#places.delete(cell)
    }
    const arrivalPlace = this.#places.get(floorKey(map.world, id, map.arrival.level))!
    for (const player of this.#host.players()) {
      if (!gone.some(([, place]) => place === player.place)) continue
      const from = player.place
      player.place = arrivalPlace
      if (player.body) player.body.at = this.arrival(arrivalPlace)
      creatures.followers.bring(player, from)
    }
    // A character the changed scene no longer holds up where it is comes down.
    for (const player of this.#host.players()) if (kept.has(player.place)) this.#host.heights().settle(player)
    const changed = this.#refreshExits()
    for (const player of this.#host.players()) if (kept.has(player.place) || changed.has(player.place)) this.#host.sendZone(player.id)
  }

  /** A world was made, or where one lies changed: the exits are worked out again, and anyone whose exits changed is sent their zone again. */
  worldsChanged(): void {
    const changed = this.#refreshExits()
    for (const player of this.#host.players()) if (changed.has(player.place)) this.#host.sendZone(player.id)
  }

  /**
   * Takes one with no character, a Game Master, to another scene, of any world, or another level of
   * one: the level named, or the one the scene's spawn is on, letting go of what they play; to an instanced scene's copy
   * in play by its id, or with the scene's own to the scene as built. A character goes by walking, not this.
   */
  go(player: Player, world: string, scene: string, level: number | undefined): void {
    // To a copy of an instanced scene only as one plays in it: going makes none.
    const copy = copyOfScene(scene)
    if (copy !== null && !this.copies(world).some(each => each.copy === copy && each.scene === baseScene(scene))) return
    const place = level === undefined ? this.arrivalPlace(world, scene) : this.placeAt(world, scene, level)
    if (player.body || !place || player.place === place) return
    this.#host.letGo(player)
    player.place = place
    this.#host.sendZone(player.id)
  }

  /** A new place for a level of a scene, with its creatures brought to life unless `spawn` says not yet. Its exits come when they are next worked out. */
  #makePlace(map: GameMap, spawn = true): Place {
    const terrain = terrainOf(map, this.#host.system.grid)
    const place: Place = { map, terrain, exits: new Map(), walkable: terrain }
    const at = floorKey(map.world, map.id, map.level)
    this.#places.set(at, place)
    this.#host.fights().things.restore(place, this.#keptThings.get(at))
    this.#keptThings.delete(at)
    if (spawn) this.#host.creatures().spawn(place)
    return place
  }

  /** Works out every place's exits again, against every scene there is now. Returns the places whose exits changed. */
  #refreshExits(): Set<Place> {
    const worlds = this.#host.content.worlds
    const context = { index: superTileIndex(this.#scenes.values()), scenes: this.#scenes, within: (world: string) => worlds.get(world)?.within ?? null }
    const changed = new Set<Place>()
    for (const place of this.#places.values()) {
      // A copy's exits are its scene's.
      const exits = exitsOf(copyOfScene(place.map.id) === null ? place.map : { ...place.map, id: baseScene(place.map.id) }, context)
      const same = exits.size === place.exits.size && [...exits].every(([cell, landing]) => JSON.stringify(place.exits.get(cell)) === JSON.stringify(landing))
      if (same) continue
      place.exits = exits
      place.walkable = terrainOf(place.map, this.#host.system.grid, new Set(exits.keys()))
      changed.add(place)
    }
    return changed
  }
}

/** A level of an instanced scene's copy: the scene's level, under the copy's id. */
function copyOf(map: GameMap, level: number, copy: string): GameMap {
  return { ...floorOf(map, level)!, id: copySceneId(map.id, copy) }
}
