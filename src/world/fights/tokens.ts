/**
 * What each fighter's token shows, for the fights (fights.ts), told as it changes: its bars (5e's Hit Points and Armor Class) and
 * what it carries to those who may see them, and its conditions to everyone on its map.
 */
import type { ServerMessage } from '../../types/protocol/server.ts'
import type { GameSystem } from '../../types/system/system.ts'
import type { Present } from '../encounters.ts'
import type { Place, Player } from '../places.ts'
import type { Fighter } from '../verbs.ts'

type TokensHost = {
  system: GameSystem
  send(playerId: string, message: ServerMessage): void
  tellPlace(place: Place, message: ServerMessage): void
  players(): Iterable<Player>
  fighters(): Fighter[]
  present(place: Place): Present[]
  /** Whether a player may see a fighter's bars and what it carries. */
  sees(player: Player, fighter: Fighter): boolean
}

export class Tokens {
  readonly #host: TokensHost
  /** The bars and the gear last sent for each fighter, by its id. */
  readonly #barsSent = new Map<string, string>()
  readonly #gearSent = new Map<string, string>()
  /** The statuses last told for each fighter, to everyone on its map. */
  readonly #statusesSent = new Map<string, string>()

  constructor(host: TokensHost) {
    this.#host = host
  }

  /** Tells a player the bars and gear of every fighter they may see, and the conditions every token on their map shows. */
  showTo(player: Player): void {
    const { actions } = this.#host.system
    for (const each of this.#host.fighters()) {
      if (!this.#host.sees(player, each)) continue
      this.#host.send(player.id, { t: 'bars', id: each.id, bars: actions.bars(each.state) })
      this.#host.send(player.id, { t: 'gear', id: each.id, gear: actions.gear(each.state) })
    }
    // Everyone on the map sees the conditions a token shows.
    for (const each of this.#host.present(player.place)) {
      const statuses = actions.statusesOf(each.fighter.state)
      if (statuses.length) this.#host.send(player.id, { t: 'actor.statuses', id: each.fighter.id, statuses })
    }
  }

  /** Tells what changed of a fighter's token: its conditions to everyone on its map, if it is on one, and its bars and gear. */
  sendChanged(fighter: Fighter, place: Place | null): void {
    const { actions } = this.#host.system
    const statuses = actions.statusesOf(fighter.state)
    if (place && JSON.stringify(statuses) !== (this.#statusesSent.get(fighter.id) ?? '[]')) {
      this.#statusesSent.set(fighter.id, JSON.stringify(statuses))
      this.#host.tellPlace(place, { t: 'actor.statuses', id: fighter.id, statuses })
    }
    this.#send(fighter, this.#barsSent, { t: 'bars', id: fighter.id, bars: actions.bars(fighter.state) })
    this.#send(fighter, this.#gearSent, { t: 'gear', id: fighter.id, gear: actions.gear(fighter.state) })
  }

  /** A fighter is gone: what was told of it is forgotten. */
  forget(id: string): void {
    for (const sent of [this.#barsSent, this.#gearSent, this.#statusesSent]) sent.delete(id)
  }

  /** Sends a fighter's bars or gear to those who may see them, when they differ from what was last sent. */
  #send(fighter: Fighter, sent: Map<string, string>, message: ServerMessage): void {
    const text = JSON.stringify(message)
    if (sent.get(fighter.id) === text) return
    sent.set(fighter.id, text)
    for (const player of this.#host.players()) if (this.#host.sees(player, fighter)) this.#host.send(player.id, message)
  }
}
