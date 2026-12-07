/**
 * Players who are away, for the world: a character stays on its map while its player is away
 * (world.ts), and one who directs the scene may play it for them, as they take over a creature, until
 * they let go or its player comes back (owner, 2026-11-27). Nothing is sent to one away but what the
 * one playing their character for them needs, which goes to them instead.
 */
import type { ServerMessage } from '../types/protocol/server.ts'
import { directs } from '../utils/roles.ts'
import type { Creatures } from './creatures/creatures.ts'
import type { Player } from './places.ts'

/** What is sent for a character whose player is away goes to the one playing it for them, if anyone does. */
const FOR_DRIVER: ReadonlySet<ServerMessage['t']> = new Set(['position', 'pace', 'notice'])

type AwayHost = {
  /** A player, connected or away, by id. */
  player(id: string): Player | undefined
  creatures(): Creatures
  /** Sends a message to a player who is connected. */
  send(playerId: string, message: ServerMessage): void
  sendPace(player: Player): void
}

export class Away {
  readonly #host: AwayHost

  constructor(host: AwayHost) {
    this.#host = host
  }

  /** Sends a player a message: to one away, nothing but what the one playing their character for them needs, which goes to them. */
  deliver(playerId: string, message: ServerMessage): void {
    const player = this.#host.player(playerId)
    if (!player?.away) return this.#host.send(playerId, message)
    if (player.driver && FOR_DRIVER.has(message.t)) this.#host.send(player.driver, message)
  }

  /** One who directs the scene plays a character on their map for its player, who is away, until they let go or the player comes back. */
  playFor(player: Player, other: Player): void {
    this.letGo(player)
    if (!other.away || !other.body || !directs(player.role) || other.place !== player.place) return
    if (other.driver) return this.deliver(player.id, { t: 'notice', text: `Someone else is playing ${other.character?.name ?? 'them'}.` })
    other.driver = player.id
    player.controlling = other.id
    this.deliver(player.id, { t: 'controlling', id: other.id })
    other.paceSent = ''
    this.#host.sendPace(other)
  }

  /** Lets go of what a player plays, a creature or an away character, if anything: it takes up from where it stands. */
  letGo(player: Player): void {
    const other = player.controlling ? this.#host.player(player.controlling) : undefined
    if (other?.driver === player.id) {
      other.driver = null
      player.controlling = null
      this.deliver(player.id, { t: 'controlling', id: null })
    }
    this.#host.creatures().followers.release(player)
  }

  /** The character one who directs the scene plays for its away player, if they play one. */
  playedBy(player: Player): Player | undefined {
    const other = player.controlling ? this.#host.player(player.controlling) : undefined
    return other?.away && other.driver === player.id ? other : undefined
  }
}
