/**
 * Talk, for the world: what a player types in chat, read as Foundry's chat reads it
 * (utils/chat-commands.ts; owner, 2026-11-26). Words said in character, or after `/ic`, are
 * said aloud to everyone on the speaker's map, which may be HTML: everyone draws only what
 * utils/safe-html.ts keeps of it, and its plain text is what a creature hears, or says for one
 * playing it. A character hiding who speaks aloud may give itself away (its game system says).
 *
 * The rest is chat its table keeps, for everyone at it on whatever map (chat-log.ts; owner,
 * 2026-11-27): `/ooc` out of character, by the member's own name;
 * `/em` an emote; `/r` and its kin a roll, its formula's `@paths` read from the speaker's roll data,
 * in the member's roll mode or the command's own (Foundry's applyRollMode: a private or blind roll is
 * whispered to those who direct a scene, whoever they are when they look, a self roll to its author);
 * `/w` to members at the table by their names or their characters', `[a, b]` for several, `/gm` to
 * those who direct a scene as a private roll is, `/players` to the rest, and `/reply` to the last
 * whisper; `/p` (`/party`) to the speaker's party wherever its members are, in or out of character (owner, 2026-11-29). An inline roll,
 * `[[1d20]]`, in anything said is rolled as it is said. `/act` tries
 * something, as Act does; a macro runs in the member's browser; any other slash command is refused.
 * A player may say or try something only so often (improvised.ts asks too).
 */
import { randomUUID } from 'node:crypto'
import type { RollMode } from '../constants/chat.ts'
import { SAY_MAX } from '../constants/protocol.ts'
import type { RollView, ServerMessage } from '../models/protocol.ts'
import { parseChat } from '../utils/chat-commands.ts'
import { directs } from '../utils/roles.ts'
import { parseSafeHtml, textOf } from '../utils/safe-html.ts'
import type { Rng } from '../utils/dice.ts'
import { rollFormula, type RollData } from '../utils/formula.ts'
import { cleanChat, cleanSaid } from '../utils/text.ts'
import type { ChatLog } from './chat-log.ts'
import type { Creatures } from './creatures.ts'
import type { KeptChat } from './kept.ts'
import { keptName, type Player } from './places.ts'

/** A player may say or try this many things in any stretch this long. */
const SAY_LIMIT = { count: 5, withinMs: 10_000 }

/** Foundry's CHAT_MESSAGE_STYLES, a roll apart. */
const STYLE = { roll: 0, ooc: 1, ic: 2, emote: 3 } as const

/** An inline roll in what is said, `[[1d20 + 2]]`, rolled as it is said; one starting `/` is a command a page offers, not rolled here. */
const INLINE_ROLL = /\[\[(?!\/)([^\]]{1,200})\]\]/g
/** The most inline rolls one message rolls; any after stay as they were typed. */
const MOST_INLINE = 10

const escapeHtml = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

type ChatHost = {
  now(): number
  rng: Rng
  send(playerId: string, message: ServerMessage): void
  /** Tells everyone on a player's map something, but the player. */
  tellOthers(player: Player, message: ServerMessage): void
  /** Everyone at the table, connected or away. */
  players(): Iterable<Player>
  creatures: Creatures
  chatLog(): ChatLog
  /** A player's character spoke aloud, which may give it away where it hides. */
  spoke(player: Player): void
  /** The roll data of what a player speaks as: the creature they drive, or their character; none for neither. */
  rollData(player: Player): RollData
  /** A player's character tries something, as Act does (improvised.ts). */
  act(player: Player, text: string): void
}

export class Chat {
  readonly #host: ChatHost

  constructor(host: ChatHost) {
    this.#host = host
  }

  /** Whether a player may speak or act again now, by the limit on how often; tells them to wait when not. */
  mayTalk(player: Player): boolean {
    const now = this.#host.now()
    player.spokeAt = player.spokeAt.filter(at => now - at < SAY_LIMIT.withinMs)
    if (player.spokeAt.length >= SAY_LIMIT.count) {
      this.#host.send(player.id, { t: 'notice', text: 'You are talking too fast. Wait a moment.' })
      return false
    }
    player.spokeAt.push(now)
    return true
  }

  /** Says something to everyone on the speaker's map, the speaker included, and to the creatures who hear it. */
  say(player: Player, said: string): void {
    if (this.mayTalk(player)) this.#aloud(player, said)
  }

  /** A line typed in chat, in the member's roll mode (see above). */
  command(player: Player, typed: string, rollMode: RollMode): void {
    // Its lines are kept for what goes in the chat (#post); a command reads its first.
    const text = typed.replace(/\r/g, '').trim().slice(0, SAY_MAX)
    if (!cleanSaid(text, SAY_MAX) || !this.mayTalk(player)) return
    const { command, matches } = parseChat(text)
    const match = matches[0]!
    const speaks = Boolean(player.body || player.controlling)
    if (command === 'invalid') return this.#notice(player, `${match[1]} is not a chat command.`)
    if (command === 'macro') return this.#notice(player, 'A macro runs in your browser: run it from the Macros pane or the hotbar.')
    if (command === 'act') return this.#host.act(player, match[2] ?? '')
    if (command === 'party') return this.#toParty(player, match[2] ?? '', speaks)
    if (command === 'none' || command === 'ic') {
      if (command === 'ic' && !speaks) return this.#notice(player, 'You have no character to speak in character as.')
      return speaks ? this.#aloud(player, match[2] ?? '') : this.#post(player, 'ooc', match[2] ?? '')
    }
    if (command === 'emote') {
      if (!speaks) return this.#notice(player, 'You have no character to emote as.')
      return this.#post(player, 'emote', `${this.#speaker(player)} ${match[2] ?? ''}`)
    }
    if (command === 'ooc') return this.#post(player, 'ooc', match[2] ?? '')
    if (command === 'whisper' || command === 'reply' || command === 'gm' || command === 'players') return this.#whisper(player, command, match)
    this.#roll(player, command === 'roll' ? rollMode : command, matches)
  }

  /**
   * Words to the party, wherever its members are (owner, 2026-11-29), in or out of character as words in the world are
   * (owner): with no command in character, or out of it with no character to speak; `/ic`, `/ooc` and `/em` after `/p` say
   * which. Nobody else hears them, the creatures near included.
   */
  #toParty(player: Player, typed: string, speaks: boolean): void {
    const { party } = player
    if (!party) return this.#notice(player, 'You play with no party: /p speaks to the party you play with.')
    const { command, matches } = parseChat(typed)
    const words = matches[0]?.[2] ?? ''
    const to = { party: { id: party.id, name: party.name } }
    if (command === 'ooc' || (command === 'none' && !speaks)) return this.#post(player, 'ooc', words, to)
    if (command !== 'none' && command !== 'ic' && command !== 'emote') {
      return this.#notice(player, 'To the party, say something, or put /ic, /ooc or /em after /p.')
    }
    if (!speaks) return this.#notice(player, `You have no character to ${command === 'emote' ? 'emote' : 'speak in character'} as.`)
    this.#post(player, command === 'emote' ? 'emote' : 'ic', command === 'emote' ? `${this.#speaker(player)} ${words}` : words, to)
  }

  /** Words said aloud, in character: heard on the map, by the creatures near too, or said by the creature the player plays. */
  #aloud(player: Player, said: string): void {
    const text = this.#inline(player, cleanSaid(said, SAY_MAX))
    const plain = textOf(parseSafeHtml(text, { inline: true }))
    if (!plain) return
    // Words said while playing a creature are the creature's.
    if (this.#host.creatures.sayAs(player, plain)) return
    const message: ServerMessage = { t: 'said', id: player.id, text }
    this.#host.send(player.id, message)
    this.#host.tellOthers(player, message)
    this.#host.creatures.hear(player, plain)
    this.#host.spoke(player)
  }

  /** Rolls each formula, with flavor after `#`, in a roll mode, as Foundry's dice commands do. */
  #roll(player: Player, mode: RollMode, matches: readonly RegExpMatchArray[]): void {
    const data = this.#host.rollData(player)
    const rolls: RollView[] = []
    let flavor = ''
    for (const match of matches) {
      const rolled = rollFormula(match[2]!.trim(), this.#host.rng, { data })
      if ('error' in rolled) return this.#notice(player, rolled.error)
      flavor ||= (match[3] ?? '').trim()
      rolls.push({ label: (match[3] ?? '').trim() || 'Roll', formula: rolled.formula, faces: rolled.faces, total: rolled.total })
    }
    const total = rolls.reduce((sum, roll) => sum + roll.total, 0)
    this.#post(player, 'roll', String(total), { rolls, ...inMode(player, mode), ...(flavor ? { flavor } : {}) })
  }

  /** What a member did with the world's documents, told to everyone in it by the member's name, as Foundry's notifications (cards). */
  notify(player: Player, text: string): void {
    this.#post(player, 'emote', `${player.who.name ?? keptName(player)} ${text}`)
  }

  /** A rollable table's draw card for a player (roll-tables.ts), in their roll mode, as Foundry's draw posts one. */
  card(player: Player, card: { content: string; flavor: string; rolls?: RollView[]; table: string }): void {
    this.#post(player, 'roll', card.content, { ...inMode(player, player.rollMode), ...card })
  }

  /** A whisper, to members at the table by name, those who direct a scene, the other players, or whoever whispered last. */
  #whisper(player: Player, command: 'whisper' | 'reply' | 'gm' | 'players', match: RegExpMatchArray): void {
    const user = player.who.userId
    let to: Player[]
    let words: string
    if (command === 'whisper') {
      words = match[3] ?? ''
      const names = match[2]!.replace(/[[\]]/g, '').split(',').map(name => name.trim().toLowerCase()).filter(Boolean)
      to = this.#connected().filter(each => names.some(name => recipientNamed(each, name)))
    } else if (command === 'reply') {
      words = match[2] ?? ''
      const last = this.#host.chatLog().lastWhisperTo(user, directs(player.role))
      const group = new Set(last ? [...last.whisper, last.author] : [])
      to = this.#connected().filter(each => group.has(each.who.userId))
    } else if (command === 'gm') {
      // To those who direct a scene, whoever they are when they look, though none is here now.
      return this.#post(player, 'ooc', match[2] ?? '', { gm: true, to: ['the Game Masters'] })
    } else {
      words = match[2] ?? ''
      to = this.#connected().filter(each => !directs(each.role))
    }
    to = to.filter(each => each.who.userId !== user)
    if (!to.length) return this.#notice(player, 'Nobody at the table goes by that name to whisper to.')
    const whisper = [...new Set(to.map(each => each.who.userId))]
    this.#post(player, 'ooc', words, { whisper, to: [...new Set(to.map(each => each.character?.name ?? each.who.name ?? keptName(each)))] })
  }

  /** Keeps a message of the table's chat and sends it to all who see it (chat-log.ts). */
  #post(player: Player, style: keyof typeof STYLE, content: string, more: Partial<KeptChat> = {}): void {
    const { map } = player.place
    const text = style === 'roll' ? content : this.#inline(player, cleanChat(content, SAY_MAX))
    if (style !== 'roll' && !textOf(parseSafeHtml(text, { inline: true }))) return
    const alias = style === 'ooc' ? player.who.name ?? keptName(player) : this.#speaker(player)
    this.#host.chatLog().post({
      _id: randomUUID(), author: player.who.userId, speaker: { alias }, style: STYLE[style], content: text, whisper: [], blind: false,
      timestamp: this.#host.now(), world: map.world, scene: map.id, level: map.level, ...more,
    })
  }

  /**
   * What is said with its inline rolls rolled, as Foundry rolls `[[...]]` in a message as it is made: each its total, in bold,
   * and its formula after it; one that does not read stays as it was typed.
   */
  #inline(player: Player, text: string): string {
    if (!text.includes('[[')) return text
    const data = this.#host.rollData(player)
    let count = 0
    return text.replace(INLINE_ROLL, (whole, formula: string) => {
      if (++count > MOST_INLINE) return whole
      const rolled = rollFormula(formula.trim(), this.#host.rng, { data })
      return 'error' in rolled ? whole : `<strong>${rolled.total}</strong> (${escapeHtml(formula.trim())})`
    })
  }

  /** The name a player speaks as: the creature they drive, or their character, or their own. */
  #speaker(player: Player): string {
    return this.#host.creatures.drivenNameOf(player) ?? keptName(player)
  }

  #connected(): Player[] {
    return [...this.#host.players()].filter(each => !each.away)
  }

  #notice(player: Player, text: string): void {
    this.#host.send(player.id, { t: 'notice', text })
  }
}

/** Who a roll in a roll mode is whispered to, as Foundry's applyRollMode: a private or blind one those who direct, a self one its author. */
function inMode(player: Player, mode: RollMode): Pick<KeptChat, 'whisper' | 'blind' | 'gm'> {
  const toDirectors = mode === 'gmroll' || mode === 'blindroll'
  return { whisper: mode === 'selfroll' ? [player.who.userId] : [], blind: mode === 'blindroll', ...(toDirectors ? { gm: true as const } : {}) }
}

/** Whether a member at the table goes by a name, lower case: their own, or their character's, as Foundry's whisper recipients do. */
const recipientNamed = (player: Player, name: string): boolean =>
  player.who.name?.toLowerCase() === name || player.character?.name.toLowerCase() === name
