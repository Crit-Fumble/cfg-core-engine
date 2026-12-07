/**
 * Who is hiding, for the fights (fights.ts): each fighter hidden, with the number a search must reach
 * to find it, kept with the table. Everyone on a hidden fighter's map is told how they see it: faint if
 * it is theirs, of the party's side, or they direct the scene; not at all if it is the party's foe.
 */
import type { Side } from '../types/encounter.ts'
import type { ServerMessage } from '../types/protocol/server.ts'
import { directs } from '../utils/roles.ts'
import type { Place, Player } from './places.ts'

type HidingHost = {
  players(): Iterable<Player>
  send(playerId: string, message: ServerMessage): void
  /** The map a fighter is on, and its side; null for none there is. */
  whereIs(id: string): { place: Place; side: Side } | null
}

export class Hiding {
  readonly #host: HidingHost
  readonly #dc = new Map<string, number>()

  constructor(host: HidingHost) {
    this.#host = host
  }

  has(id: string): boolean {
    return this.#dc.has(id)
  }

  /** The number a search must reach to find one hiding. */
  dc(id: string): number | undefined {
    return this.#dc.get(id)
  }

  /** Hides a fighter, with the number to find it, or with null shows it again, and tells everyone on its map how they see it. */
  set(id: string, dc: number | null): void {
    if (dc === null ? !this.#dc.delete(id) : this.#dc.get(id) === dc) return
    if (dc !== null) this.#dc.set(id, dc)
    const where = this.#host.whereIs(id)
    if (!where) return
    for (const player of this.#host.players()) {
      if (player.place === where.place) this.#host.send(player.id, { t: 'actor.hidden', id, hidden: this.#seenBy(player, id) })
    }
  }

  /** One gone from the world hides no longer; nobody is told. */
  forget(id: string): void {
    this.#dc.delete(id)
  }

  /** Tells a player how they see everyone hiding. */
  show(player: Player): void {
    for (const id of this.#dc.keys()) {
      const hidden = this.#seenBy(player, id)
      if (hidden) this.#host.send(player.id, { t: 'actor.hidden', id, hidden })
    }
  }

  keep(): Record<string, number> {
    return Object.fromEntries(this.#dc)
  }

  restore(kept: Readonly<Record<string, number>>): void {
    for (const [id, dc] of Object.entries(kept)) this.#dc.set(id, dc)
  }

  #seenBy(player: Player, id: string): 'faint' | 'gone' | null {
    if (!this.#dc.has(id)) return null
    const side = this.#host.whereIs(id)?.side
    if (side === undefined || directs(player.role) || id === player.id || side === 'party') return 'faint'
    return 'gone'
  }
}
