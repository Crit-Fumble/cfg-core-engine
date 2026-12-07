/**
 * What one who directs the scene changes on a character or a creature on their map by hand, as a
 * Foundry Game Master edits an actor (owner, 2026-11-27): a pool its token shows set to a number, what
 * it carries given or taken away, and a fallen character brought back, each said in the game log, as
 * the game system says; and a character's sheet, which they read. A character's build is its player's, never changed here.
 */
import type { ServerMessage } from '../types/protocol/server.ts'
import { directs } from '../utils/roles.ts'
import type { Logged } from '../types/system/actions.ts'
import type { GameSystem } from '../types/system/system.ts'
import type { Fights } from './fights/fights.ts'
import type { Player } from './places.ts'
import type { Fighter } from './verbs.ts'

type ByHandHost = {
  system: GameSystem
  fights(): Fights
  /** A player, connected or away, by id. */
  player(id: string): Player | undefined
  send(playerId: string, message: ServerMessage): void
  /** Tells a fighter's driver how it moves now. */
  paceOf(fighter: Fighter): void
}

export class ByHand {
  readonly #host: ByHandHost

  constructor(host: ByHandHost) {
    this.#host = host
  }

  /** Sets a pool its token shows (the system's `settable`), by its bar's short name, to a number. */
  setBar(by: Player, id: string, bar: string, value: number): void {
    const fighter = this.#fighterFor(by, id)
    if (fighter) this.#done(by, fighter, this.#host.system.actions.setBar(fighter.state, bar, value))
  }

  /** Gives something to carry, by its name, or takes some away with a count below 0. */
  give(by: Player, id: string, item: string, count: number): void {
    const fighter = this.#fighterFor(by, id)
    if (fighter) this.#done(by, fighter, this.#host.system.actions.give(fighter.state, item, count))
  }

  /**
   * Gives a fighter something to carry, by its name, or with a count below 0 takes some away, as an Item taken or dropped on
   * the map moves (loot.ts); the game log says what `said` says, or what the game system says with none. Returns why not.
   */
  carry(fighter: Fighter, item: string, count: number, said: readonly Logged[] | null): string | null {
    const done = this.#host.system.actions.give(fighter.state, item, count)
    if ('refused' in done) return done.refused
    this.#settled(fighter, said ?? done.logged)
    return null
  }

  /** Brings a character on their map down or dead back, as a Foundry Game Master edits an actor's Hit Points, whether its player is there or away. */
  revive(by: Player, id: string): void {
    const other = this.#host.player(id)
    if (!directs(by.role) || !other?.body || other.place !== by.place) return
    this.#done(by, other, { logged: this.#host.system.actions.revive(other.state) })
  }

  /** Sends one who directs the scene the sheet of a character on their map. */
  showSheet(by: Player, id: string): void {
    const other = this.#host.player(id)
    if (!directs(by.role) || !other?.body || other.place !== by.place || !other.character?.view) return
    this.#host.send(by.id, { t: 'sheet', id, sheet: other.character.view })
  }

  /** A character or a creature on the map of one who directs the scene, as they may change it. */
  #fighterFor(by: Player, id: string): Fighter | null {
    if (!directs(by.role)) return null
    return this.#host.fights().present(by.place).find(each => each.fighter.id === id)?.fighter ?? null
  }

  #done(by: Player, fighter: Fighter, result: { logged: Logged[] } | { refused: string }): void {
    if ('refused' in result) return this.#host.send(by.id, { t: 'notice', text: result.refused })
    this.#settled(fighter, result.logged)
  }

  #settled(fighter: Fighter, logged: readonly Logged[]): void {
    const fights = this.#host.fights()
    for (const line of logged) fights.log(fighter, line)
    fights.settle()
    fights.verbs.send(fighter)
    this.#host.paceOf(fighter)
  }
}
