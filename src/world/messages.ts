/**
 * Who hears what, for the world: a message to everyone on a map, to everyone on a player's map but
 * them, or to everyone at the table; a line of the game log about a player's character; who is at
 * the table and in what role. A line of chat or game log sent on a map is kept for the table (the
 * History in kept.ts), and a player coming in on a level is sent the lines kept there. A line whose
 * rolls were made in a roll mode other than public is sent to each as Foundry shows it: whole to
 * those it is for (those who direct a scene for a private or blind roll, and its member unless blind;
 * its member alone for a self roll), and to anyone else as only that a roll was made, as Foundry hides
 * the whole roll (owner, 2026-11-27).
 */
import type { LogMessage, PersonView, ServerMessage } from '../types/protocol/server.ts'
import { directs } from '../utils/roles.ts'
import type { Logged } from '../types/system/actions.ts'
import type { KeptLine } from '../types/kept.ts'
import { History } from './kept.ts'
import { keptName, type Place, type Player } from './places.ts'

type MessagesHost = {
  /** Everyone at the table, connected or away. */
  players(): Iterable<Player>
  player(id: string): Player | undefined
  /** Sends a player a message: one away is sent only what the one playing their character for them needs (away.ts). */
  deliver(playerId: string, message: ServerMessage): void
}

export class Messages {
  readonly #host: MessagesHost
  readonly #history: History

  constructor(host: MessagesHost, kept: readonly KeptLine[]) {
    this.#host = host
    this.#history = new History(kept, id => {
      const player = host.player(id)
      return player && keptName(player)
    })
  }

  /** The lines of chat and game log kept, for the table to keep. */
  lines(): KeptLine[] {
    return this.#history.lines()
  }

  /** Sends a message to everyone on a map, leaving one player out if named; a line of chat or game log is kept. */
  tellPlace(place: Place, message: ServerMessage, except: Player | null = null): void {
    this.#history.remember(place.map, message)
    for (const player of this.#host.players()) if (player !== except && player.place === place) this.#send(player, message)
  }

  /**
   * Sends a message to everyone on a player's map but the player, and one more if named (the one
   * playing an away character, who moved it themselves); a line of chat or game log is kept.
   */
  tellOthers(player: Player, message: ServerMessage, also: string | null = null): void {
    this.#history.remember(player.place.map, message)
    for (const other of this.#host.players()) {
      if (other !== player && other.id !== also && other.place === player.place) this.#send(other, message)
    }
  }

  /** Sends a message to everyone at the table, on whatever map. */
  tellEveryone(message: ServerMessage): void {
    for (const player of this.#host.players()) this.#host.deliver(player.id, message)
  }

  /** Puts a line in the game log of the player's map, for everyone there, the player included. */
  log(player: Player, line: Logged): void {
    const message: ServerMessage = { t: 'log', id: player.id, ...line }
    this.#send(player, message)
    this.tellOthers(player, message)
  }

  /** Who is at the table and in what role, those away marked. */
  people(): PersonView[] {
    return [...this.#host.players()].map(player => ({
      id: player.id, userId: player.who.userId, role: player.role, admin: player.who.admin, ...(player.who.name ? { member: player.who.name } : {}),
      ...(player.character ? { name: player.character.name } : {}), ...(player.away ? { away: true } : {}),
    }))
  }

  /** Tells everyone connected who is here, and away, and in what role; or one player, by id. */
  sendPeople(playerId: string | null = null): void {
    const people = this.people()
    if (playerId !== null) return this.#host.deliver(playerId, { t: 'people', people })
    for (const player of this.#host.players()) this.#host.deliver(player.id, { t: 'people', people })
  }

  /** Sends a player the lines its table kept of the level they are on. */
  sendHistory(playerId: string): void {
    const player = this.#host.player(playerId)
    const lines = player ? this.#history.on(player.place.map).map(line => (line.t === 'log' ? seenAs(line, player) : line)) : []
    if (lines.length) this.#host.deliver(playerId, { t: 'history', lines })
  }

  /** Forgets every line kept of a world, as a Game Master clears its log. */
  clear(world: string): void {
    this.#history.clear(world)
  }

  #send(player: Player, message: ServerMessage): void {
    this.#host.deliver(player.id, message.t === 'log' ? seenAs(message, player) : message)
  }
}

/** A line of the game log as a player sees it: only that a roll was made, Foundry's way, where its roll mode keeps it from the player. */
function seenAs(message: LogMessage, viewer: Player): LogMessage {
  if (!message.mode || !message.rolls?.length) return message
  const own = message.by === viewer.who.userId
  const directing = directs(viewer.role)
  const whole = message.mode === 'selfroll' ? own : message.mode === 'blindroll' ? directing : directing || own
  if (whole) return message
  const { id, name, mode, by } = message
  return { t: 'log', id, ...(name ? { name } : {}), text: '', mode, ...(by ? { by } : {}), hidden: true }
}
