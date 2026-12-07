/**
 * A chat message as Foundry's ChatMessage shows it to one member (owner, 2026-11-26): what is said out
 * of character, emoted, rolled with `/r` and its kin, or whispered (utils/chat-commands.ts).
 * Who sees what follows Foundry's rules: a whisper only its author and those it is to; a roll made
 * privately everyone sees was made, and only those it is whispered to, and its author unless it is
 * blind, see what it came to.
 */
import type { RollView } from './protocol/server.ts'

/** Foundry's dice roll modes (CONST.DICE_ROLL_MODES), each a chat command of its own (config/chat.ts). */
export type RollMode = 'publicroll' | 'gmroll' | 'blindroll' | 'selfroll'

/** How a message was said: out of character, in it, as an emote, or a roll (Foundry's CHAT_MESSAGE_STYLES, a roll apart). */
export type ChatStyle = 'ooc' | 'ic' | 'emote' | 'roll'

/**
 * Its id; its author, by player id, and the name it goes by (the speaking character's, or the
 * author's own); how it was said; its text, which may be HTML drawn safely, and its flavor; its rolls;
 * whom it was whispered to, by name; for a roll this member may not see, that it is hidden, and
 * whether it was blind; and whether it is this member's own.
 */
export type ChatView = {
  id: string
  /** When it was said, as Foundry's `timestamp`, in milliseconds since 1970. */
  timestamp: number
  author: string
  name: string
  style: ChatStyle
  text: string
  flavor?: string
  rolls?: RollView[]
  whisper?: string[]
  hidden?: true
  blind?: true
  /** This member's own message. */
  own?: true
  /** The roll mode of a roll made other than publicly. */
  mode?: RollMode
  /** Said to the viewer's party, by its name (owner, 2026-11-29). */
  party?: string
  /** A rollable table's draw card, by the table's id: its text the results drawn, its flavor what was drawn from. */
  table?: string
}
