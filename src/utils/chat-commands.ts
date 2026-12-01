/**
 * Foundry's chat commands, as its ChatLog reads a line typed in chat (v13's MESSAGE_PATTERNS in
 * client/applications/sidebar/tabs/chat.mjs), matched the same way and in the same order: the dice
 * commands (`/r` and `/roll` in the member's roll mode, `/pr`, `/gmr`, `/br`, `/sr` in their own),
 * each a formula with flavor after `#`, and on several lines one roll a line; `/ic`, `/ooc`, `/em`
 * (`/emote`, `/me`); `/w` (`/whisper`) to a name or `[a, b]`, `/reply`, `/gm` and `/players`; `/m`
 * (`/macro`); and PlayTable's own `/act`, and `/p` (`/party`) to the speaker's party wherever its members are, its words
 * read again for `/ic`, `/ooc` or `/em` (owner, 2026-11-29). Any other line starting with a slash command is refused, as
 * Foundry refuses it; a line with none is said in character, or out of it with no character to speak.
 */

const DICE = '([^#]+)(?:#(.*))?'
const ANY = '([^]*)'

/** Each command by the name Foundry gives it, its pattern; the first that matches a line is its command. */
const MESSAGE_PATTERNS = {
  roll: new RegExp(`^(\\/r(?:oll)? )${DICE}$`, 'i'),
  gmroll: new RegExp(`^(\\/gmr(?:oll)? )${DICE}$`, 'i'),
  blindroll: new RegExp(`^(\\/b(?:lind)?r(?:oll)? )${DICE}$`, 'i'),
  selfroll: new RegExp(`^(\\/s(?:elf)?r(?:oll)? )${DICE}$`, 'i'),
  publicroll: new RegExp(`^(\\/p(?:ublic)?r(?:oll)? )${DICE}$`, 'i'),
  ic: new RegExp(`^(/ic )${ANY}`, 'i'),
  ooc: new RegExp(`^(/ooc )${ANY}`, 'i'),
  emote: new RegExp(`^(/(?:em(?:ote)?|me) )${ANY}`, 'i'),
  whisper: /^(\/w(?:hisper)?\s)(\[[^\]]+]|\S+)\s*([^]*)/i,
  reply: new RegExp(`^(/reply )${ANY}`, 'i'),
  gm: new RegExp(`^(/gm )${ANY}`, 'i'),
  players: new RegExp(`^(/players )${ANY}`, 'i'),
  macro: new RegExp(`^(\\/m(?:acro)? )${ANY}`, 'i'),
  act: new RegExp(`^(/act )${ANY}`, 'i'),
  party: new RegExp(`^(/p(?:arty)? )${ANY}`, 'i'),
  invalid: /^(\/\S+)/,
} as const

type ChatCommand = keyof typeof MESSAGE_PATTERNS | 'none'

/** The dice commands, which a line of several lines rolls once a line. */
const MULTILINE: ReadonlySet<ChatCommand> = new Set(['roll', 'gmroll', 'blindroll', 'selfroll', 'publicroll'])

/** A line read as Foundry reads it: its command, and what each of its lines matched (one but for dice). */
export function parseChat(message: string): { command: ChatCommand; matches: RegExpMatchArray[] } {
  for (const [command, pattern] of Object.entries(MESSAGE_PATTERNS) as [ChatCommand, RegExp][]) {
    if (MULTILINE.has(command)) {
      const lines = message.split('\n')
      if (!pattern.test(lines[0]!)) continue
      return { command, matches: lines.map(line => line.match(pattern)).filter((match): match is RegExpMatchArray => match !== null) }
    }
    const match = message.match(pattern)
    if (match) return { command, matches: [match] }
  }
  return { command: 'none', matches: [Object.assign([message, '', message], { index: 0, input: message }) as RegExpMatchArray] }
}
