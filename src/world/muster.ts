/**
 * A fight begun by hand, for the world, as a Foundry Game Master begins one (owner, 2026-11-27): one who
 * directs the scene puts characters and creatures on their map in combat, from their HUD or the
 * tracker, marks who is surprised, and begins. Everyone put in rolls Initiative, and they alone are in
 * it (encounters.ts). With a fight on the map already, one put in joins it as the next round begins,
 * and one taken out leaves its order. Only those who direct the scene are shown who is put in.
 */
import type { MusterView } from '../types/encounter.ts'
import type { ServerMessage } from '../types/protocol/server.ts'
import { directs } from '../utils/roles.ts'
import type { Fights } from './fights/fights.ts'
import type { Place, Player } from './places.ts'
import type { Fighter } from './verbs.ts'

type MusterHost = {
  fights(): Fights
  /** Everyone at the table, connected or away. */
  players(): Iterable<Player>
  send(playerId: string, message: ServerMessage): void
  /** Tells a fighter's driver how it moves now. */
  paceOf(fighter: Fighter): void
}

export class Muster {
  readonly #host: MusterHost
  /** Who is put in combat on each map before the fight there begins, by id, with whether each is surprised. */
  readonly #mustered = new Map<Place, Map<string, boolean>>()

  constructor(host: MusterHost) {
    this.#host = host
  }

  /** Puts a character or a creature on the player's map in combat, or takes it out. */
  toggle(by: Player, id: string, on: boolean): void {
    if (!directs(by.role)) return
    const fights = this.#host.fights()
    const one = fights.present(by.place).find(each => each.fighter.id === id)
    if (!one) return
    const encounter = fights.encounters.on(by.place)
    if (encounter && on) return void fights.encounters.fight(by.place, [id], new Set(), true)
    if (encounter) {
      if (!fights.encounters.leave(encounter, id)) return this.#host.send(by.id, { t: 'notice', text: `End ${one.name}'s turn first.` })
      one.fighter.selected = {}
      fights.verbs.send(one.fighter)
      this.#host.paceOf(one.fighter)
      if (!fights.encounters.goesOn(encounter)) fights.combat.turns.stop(by.place)
      return
    }
    const mustered = this.#mustered.get(by.place) ?? new Map<string, boolean>()
    if (on) mustered.set(id, mustered.get(id) ?? false)
    else mustered.delete(id)
    this.#mustered.set(by.place, mustered)
    this.#send(by.place)
  }

  /** Marks one put in combat as surprised, or not, before the fight begins. */
  surprise(by: Player, id: string, on: boolean): void {
    const mustered = this.#mustered.get(by.place)
    if (!directs(by.role) || !mustered?.has(id)) return
    mustered.set(id, on)
    this.#send(by.place)
  }

  /** Begins the fight on the player's map with those put in combat there: they roll Initiative, and the first takes its turn. */
  begin(by: Player): void {
    if (!directs(by.role)) return
    const fights = this.#host.fights()
    if (fights.encounters.on(by.place)) return this.#host.send(by.id, { t: 'notice', text: 'A fight is on here already.' })
    const ids = this.#view(by.place)
    if (ids.length < 2) return this.#host.send(by.id, { t: 'notice', text: 'Put at least two in combat to begin.' })
    this.#mustered.delete(by.place)
    const surprised = new Set(ids.flatMap(one => (one.surprised ? [one.id] : [])))
    const started = fights.encounters.fight(by.place, ids.map(one => one.id), surprised, true)
    if (started) fights.combat.turns.begin(started)
    this.#send(by.place)
  }

  /** Tells one who directs the scene who is put in combat on their map; anyone else, nothing. */
  show(player: Player): void {
    if (directs(player.role)) this.#host.send(player.id, { t: 'muster', muster: this.#view(player.place) })
  }

  #send(place: Place): void {
    for (const player of this.#host.players()) if (player.place === place && !player.away) this.show(player)
  }

  /** Those put in combat on a map who are on it still. */
  #view(place: Place): MusterView[] {
    const present = new Map(this.#host.fights().present(place).map(each => [each.fighter.id, each.name]))
    return [...(this.#mustered.get(place) ?? [])].flatMap(([id, surprised]) => (present.has(id) ? [{ id, name: present.get(id)!, surprised }] : []))
  }
}
