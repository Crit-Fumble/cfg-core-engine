/**
 * The chat play keeps (owner, 2026-11-26), as Foundry keeps ChatMessage documents (kept.ts): what
 * is said out of character, emoted, rolled and whispered, the newest CHAT_KEPT. Each message is its world's, as
 * Foundry's chat is the world's (owner, 2026-11-27; play shared since 2026-11-29): everyone in that world, on whatever
 * map, is sent it as they come in and as it is said; words said aloud in character stay on their map. Each member is sent
 * only what Foundry's rules show them (ChatMessage#visible and #isContentVisible): a whisper, its
 * author and those it is to; a roll made privately, everyone on its map that it was made, and what it
 * came to only those it is whispered to and its author, unless it is blind. Who is who is by member, as
 * Foundry's users are, so a member who comes back finds what was whispered to them; what is whispered
 * to those who direct a scene reaches whoever directs one when they look, as Foundry's GM whispers do.
 */
import { CHAT_KEPT } from '../config/chat.ts'
import type { ChatStyle, ChatView } from '../types/chat.ts'
import type { ServerMessage } from '../types/protocol/server.ts'
import { directs } from '../utils/roles.ts'
import type { KeptChat } from '../types/kept.ts'
import { roleIn, type Player } from './places.ts'

const STYLE: Readonly<Record<KeptChat['style'], ChatStyle>> = { 0: 'roll', 1: 'ooc', 2: 'ic', 3: 'emote' }

type ChatLogHost = {
  /** Everyone at the table, connected or away. */
  players(): Iterable<Player>
  deliver(playerId: string, message: ServerMessage): void
}

/**
 * How a message shows to a member, by their user id and whether they direct a scene: whole, hidden (a roll made privately:
 * that it was made), or not at all.
 */
function shownTo(message: KeptChat, viewer: string, directing: boolean): 'whole' | 'hidden' | null {
  const to = message.whisper.includes(viewer) || Boolean(message.gm && directing)
  const own = message.author === viewer
  if (!message.whisper.length && !message.gm) return 'whole'
  // A blind draw shows nothing even to its author, as Foundry's blind messages, rolled or not.
  if (!message.rolls?.length && !message.blind) return own || to ? 'whole' : null
  return to || (own && !message.blind) ? 'whole' : 'hidden'
}

/** Whether a player sees a message at all: one said to a party, its members wherever they are; any other, those in its world. */
const inWorld = (message: KeptChat, player: Player): boolean =>
  (message.party ? player.party?.id === message.party.id : player.place.map.world === message.world)

/** A message as a member sees it, or null for one they do not. */
function chatView(message: KeptChat, viewer: string, directing: boolean): ChatView | null {
  const shown = shownTo(message, viewer, directing)
  if (!shown) return null
  const view: ChatView = {
    id: message._id, timestamp: message.timestamp, author: message.author, name: message.speaker.alias, style: STYLE[message.style], text: '',
  }
  if (message.to?.length) view.whisper = [...message.to]
  if (message.blind) view.blind = true
  if (message.author === viewer) view.own = true
  if (message.party) view.party = message.party.name
  if (message.table) view.table = message.table
  if (message.rolls?.length && (message.gm || message.whisper.length)) view.mode = message.blind ? 'blindroll' : message.gm ? 'gmroll' : 'selfroll'
  if (shown === 'hidden') return { ...view, hidden: true }
  return { ...view, text: message.content, ...(message.flavor ? { flavor: message.flavor } : {}), ...(message.rolls ? { rolls: message.rolls } : {}) }
}

export class ChatLog {
  readonly #host: ChatLogHost
  #messages: KeptChat[]

  constructor(host: ChatLogHost, kept: readonly KeptChat[]) {
    this.#host = host
    this.#messages = kept.slice(-CHAT_KEPT)
  }

  /** Keeps a message and sends it to everyone connected in its world who sees it. */
  post(message: KeptChat): void {
    this.#messages.push(message)
    if (this.#messages.length > CHAT_KEPT) this.#messages.splice(0, this.#messages.length - CHAT_KEPT)
    for (const player of this.#host.players()) {
      const view = player.away || !inWorld(message, player) ? null : chatView(message, player.who.userId, directs(player.role))
      if (view) this.#host.deliver(player.id, { t: 'chat', message: view })
    }
  }

  /** The last message whispered to a member, by their user id and whether they direct a scene, for `/reply`. */
  lastWhisperTo(user: string, directing: boolean): KeptChat | undefined {
    return this.#messages.findLast(message => (message.whisper.includes(user) || Boolean(message.gm && directing))
      && message.author !== user && !message.rolls?.length)
  }

  /** Sends a player the chat of the world they are in, as they may see it. */
  sendHistory(player: Player): void {
    const lines = this.#messages.flatMap(message => {
      const view = inWorld(message, player) ? chatView(message, player.who.userId, directs(player.role)) : null
      return view ? [{ t: 'chat' as const, message: view }] : []
    })
    if (lines.length) this.#host.deliver(player.id, { t: 'history', lines })
  }

  /**
   * A message's menu, as Foundry's (owner, 2026-11-28): its author or one who directs deletes it; one who directs, or its
   * author unless it is blind, reveals a roll made other than publicly to everyone; and one who directs or its author makes a
   * public roll private to those who direct. Everyone connected is sent it again as they may see it now, or that it went.
   */
  change(by: Player, id: string, what: 'delete' | 'reveal' | 'private'): void {
    const at = this.#messages.findIndex(message => message._id === id)
    const message = this.#messages[at]
    if (!message) return
    // Those who direct the message's world, not their own (places.ts roleIn).
    const gm = directs(roleIn(by, message.world))
    const author = message.author === by.who.userId
    const secret = message.whisper.length > 0 || Boolean(message.gm)
    if (what === 'delete' && (gm || author)) this.#messages.splice(at, 1)
    else if (what === 'reveal' && message.rolls?.length && secret && (gm || (author && !message.blind))) {
      this.#messages[at] = { ...message, whisper: [], blind: false, gm: undefined, to: undefined }
    } else if (what === 'private' && message.rolls?.length && !secret && (gm || author)) this.#messages[at] = { ...message, gm: true }
    else return
    const now = this.#messages.find(each => each._id === id)
    for (const player of this.#host.players()) {
      if (player.away || !inWorld(message, player)) continue
      const view = now ? chatView(now, player.who.userId, directs(player.role)) : null
      this.#host.deliver(player.id, view ? { t: 'chat', message: view } : { t: 'chat.deleted', id })
    }
  }

  /** Forgets every message of a world, as Foundry's Clear Chat Log deletes a world's, and tells everyone connected there. */
  clear(world: string): void {
    this.#messages = this.#messages.filter(message => message.world !== world || message.party)
    for (const player of this.#host.players()) if (!player.away && player.place.map.world === world) this.#host.deliver(player.id, { t: 'chat.cleared' })
  }

  /** What its table keeps. */
  keep(): KeptChat[] {
    return [...this.#messages]
  }
}
