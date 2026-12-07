/**
 * Resets (owner, 2026-11-29): one who directs a world puts what play made of it back as built, since in the shared play a
 * creature killed or a chest emptied stays so for everyone until then. A creature comes back alive at its start, as its
 * scene places it; a thing goes back to its tile there. A scene's reset, or one copy's of an instanced scene, does so for
 * every creature and thing on it, a fight there ending; a copy nobody is in goes from play. A world's reset does so for
 * every scene and copy of it, and forgets its flags and variables. What characters explored, and the characters, stay.
 */
import type { GridRules } from '../types/system/info.ts'
import { copyOfScene, copySceneId, terrainOf } from '../utils/map.ts'
import type { Creatures } from './creatures/creatures.ts'
import type { Events } from './events/events.ts'
import type { Fights } from './fights/fights.ts'
import type { Place, Player } from './places.ts'
import type { Scenes } from './scenes.ts'

type ResetHost = {
  grid: GridRules
  scenes(): Scenes
  creatures(): Creatures
  fights(): Fights
  events(): Events
  /** Everyone in play, connected or away. */
  players(): Iterable<Player>
  sendZone(playerId: string): void
}

export class Resets {
  readonly #host: ResetHost

  constructor(host: ResetHost) {
    this.#host = host
  }

  /** A creature, by its id, back as its scene places it. Returns whether there was one. */
  creature(id: string): boolean {
    const [world, scene] = id.split('/')
    const places = world && scene ? this.#host.scenes().placesOf(world, scene) : []
    const place = places.find(each => each.map.creatures.some(def => id === `${world}/${scene}/${def.id}`))
    if (!place) return false
    this.#host.creatures().forget([id])
    this.#host.creatures().spawn(place)
    this.#told([place])
    return true
  }

  /** A thing, by its id, back as its scene places it on a level. */
  thing(place: Place, id: string): void {
    this.#host.fights().things.forget(place, [id])
    this.#remake(place)
    this.#told([place])
  }

  /** A scene, or one copy of an instanced scene, by its id, back as built (see above). Returns whether there was one in play. */
  scene(world: string, scene: string): boolean {
    const scenes = this.#host.scenes()
    const places = scenes.placesOf(world, scene)
    if (!places.length) return false
    const nobody = ![...this.#host.players()].some(player => places.includes(player.place))
    for (const place of places) {
      this.#host.fights().endEncounter(place)
      this.#host.creatures().forget(place.map.creatures.map(def => `${world}/${scene}/${def.id}`))
      this.#host.fights().things.forget(place, null)
    }
    if (copyOfScene(scene) !== null && nobody) {
      scenes.dropCopy(world, scene)
      return true
    }
    for (const place of places) {
      this.#remake(place)
      this.#host.creatures().spawn(place)
    }
    this.#told(places)
    return true
  }

  /** A world, every scene and copy of it, back as built, and its flags and variables forgotten. */
  world(world: string): void {
    const scenes = this.#host.scenes()
    const copies = scenes.copies(world).map(each => copySceneId(each.scene, each.copy))
    for (const scene of [...scenes.sceneIds(world), ...copies]) this.scene(world, scene)
    this.#host.events().flags.forgetWorld(world)
  }

  /** A level given its scene's map again, what play has left of its things put back over it. */
  #remake(place: Place): void {
    place.map = this.#host.scenes().original(place)
    place.terrain = terrainOf(place.map, this.#host.grid)
    place.walkable = terrainOf(place.map, this.#host.grid, new Set(place.exits.keys()))
    this.#host.fights().things.apply(place)
  }

  /** Everyone on these places is sent them again. */
  #told(places: readonly Place[]): void {
    for (const player of this.#host.players()) if (places.includes(player.place)) this.#host.sendZone(player.id)
  }
}
