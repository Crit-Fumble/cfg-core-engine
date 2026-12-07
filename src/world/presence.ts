/**
 * Who is where at the table, for the world (world.ts): every character and creature in play and the place it is on; how
 * many of a square's places those standing in it take, by the world's settings; and everyone on a level, as vision
 * (vision.ts) and a region's hazards (areas.ts) need them. How much room one takes is the game system's to say; nothing here
 * knows a rule.
 */
import type { Vec } from '../types/grid.ts'
import { takenOn } from '../utils/footprint.ts'
import { same } from '../utils/grid.ts'
import type { GameSystem } from '../types/system/system.ts'
import type { HazardBody } from './areas.ts'
import type { Creatures } from './creatures/creatures.ts'
import { playerView, type Place, type Player } from './places.ts'
import type { Fighter } from './verbs.ts'
import type { OnLevel } from './vision.ts'

type PresenceHost = {
  system: GameSystem
  /** Everyone at the table, on whatever map: connected, and characters whose players are away. */
  players(): Iterable<Player>
  player(id: string): Player | undefined
  creatures(): Creatures
  /** Every one of the world's settings for a map, the engine's and the game system's, set or by default. */
  settings(place: Place): Readonly<Record<string, string>>
}

export class Presence {
  readonly #host: PresenceHost

  constructor(host: PresenceHost) {
    this.#host = host
  }

  /** How many of a cell's places the characters and creatures standing in it take, leaving one out. */
  others(place: Place, at: Vec, except: unknown): number {
    let count = this.#host.creatures().count(place, at, except)
    for (const other of this.#host.players()) {
      // A rider takes no room of its own (mounts.ts).
      if (other !== except && !other.mount && other.place === place && other.body && same(other.body.at, at)) count += this.placesOf(other.state, place)
    }
    return count
  }

  /** How many of a square's places a character or a creature takes while exploring, by its world's settings (MovementRules.places). */
  placesOf(state: unknown, place: Place): number {
    return this.#host.system.movement.places(state, this.#host.settings(place))
  }

  /** Everyone on a level as Vision needs them: each character and creature as players are told of it, where it stands, and its state. */
  onLevel(place: Place): OnLevel[] {
    const characters = [...this.#host.players()].flatMap((each): OnLevel[] => (each.place === place && each.body
      ? [{ view: playerView(each, each.body, this.placesOf(each.state, place)), at: each.body.at, space: { at: each.body.at, size: 1 }, state: each.state }]
      : []))
    const creatures = this.#host.creatures().views(place).flatMap((view): OnLevel[] => {
      const found = this.#host.creatures().onPlace(view.id, place)
      const { movement, grid } = this.#host.system
      const space = found && takenOn(place.map, { at: found.at, size: movement.space(found.state) }, grid.squeezes)
      return found && space ? [{ view, at: found.at, space, state: found.state }] : []
    })
    return [...characters, ...creatures]
  }

  /** Every character and creature at the table. */
  /** Where a character or a creature in play is. */
  placeOf(fighter: Fighter): Place | undefined {
    return this.#host.player(fighter.id)?.place ?? this.#host.creatures().fighting(fighter.id)?.place
  }

  fighters(): Fighter[] {
    return [...this.#host.players(), ...this.#host.creatures().fighters()]
  }

  /** Every character and creature on a map, where it stands and whether it swims, as a region's hazard needs it. */
  bodies(): HazardBody[] {
    const characters = [...this.#host.players()].flatMap(each =>
      (each.body ? [{ id: each.id, place: each.place, at: each.body.at, size: 1, swimming: each.body.action === 'swim' }] : []))
    const creatures = this.#host.creatures().fighters().flatMap(each => {
      const found = this.#host.creatures().fighting(each.id)
      const { movement, grid } = this.#host.system
      const taken = found && takenOn(found.place.map, { at: found.body.at, size: movement.space(each.state) }, grid.squeezes)
      return found && taken ? [{ id: each.id, place: found.place, ...taken, swimming: found.body.action === 'swim' }] : []
    })
    return [...characters, ...creatures]
  }
}
