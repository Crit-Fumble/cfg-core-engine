/**
 * Who is hiding, for the fights (fights.ts): each fighter hidden, with the number a search must reach
 * to find it, kept with the table. A player who may see one hidden sees it faint: it is theirs, of the
 * party's side, or they direct the scene. From any other it is hidden, and Vision (vision.ts) sends them
 * nothing of it, where it stands or goes included, until it is found or gives itself away.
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
  /** Works out again whom a player sees, at once, telling them of those come into sight and gone from it (Vision.refresh). */
  refreshSight(player: Player): void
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

  /** Whether a fighter is hidden from a player, who is told nothing of it. */
  from(player: Player, id: string): boolean {
    if (!this.#dc.has(id) || directs(player.role) || id === player.id) return false
    const side = this.#host.whereIs(id)?.side
    return side !== undefined && side !== 'party'
  }

  /** Hides a fighter, with the number to find it, or with null shows it again, for everyone on its map as they may see it. */
  set(id: string, dc: number | null): void {
    if (dc === null ? !this.#dc.delete(id) : this.#dc.get(id) === dc) return
    if (dc !== null) this.#dc.set(id, dc)
    const where = this.#host.whereIs(id)
    if (!where) return
    for (const player of this.#host.players()) {
      if (player.place !== where.place) continue
      this.#host.refreshSight(player)
      if (!this.from(player, id)) this.#host.send(player.id, { t: 'actor.hidden', id, hidden: dc === null ? null : 'faint' })
    }
  }

  /** One gone from the world hides no longer; nobody is told. */
  forget(id: string): void {
    this.#dc.delete(id)
  }

  /** Tells a player who is hiding of those they may see. */
  show(player: Player): void {
    for (const id of this.#dc.keys()) if (!this.from(player, id)) this.#host.send(player.id, { t: 'actor.hidden', id, hidden: 'faint' })
  }

  keep(): Record<string, number> {
    return Object.fromEntries(this.#dc)
  }

  restore(kept: Readonly<Record<string, number>>): void {
    for (const [id, dc] of Object.entries(kept)) this.#dc.set(id, dc)
  }
}
