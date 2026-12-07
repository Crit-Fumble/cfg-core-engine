import type { RollMode } from '../types/chat.ts'
import type { EveryOf } from '../types/lists.ts'

/** Foundry's dice roll modes (CONST.DICE_ROLL_MODES), each a chat command of its own, and their names in its roll mode choice. */
const rollModes = ['publicroll', 'gmroll', 'blindroll', 'selfroll'] as const
export const ROLL_MODES: EveryOf<RollMode, typeof rollModes> = rollModes
export const ROLL_MODE_LABEL: Readonly<Record<RollMode, string>> = {
  publicroll: 'Public Roll', gmroll: 'Private GM Roll', blindroll: 'Blind GM Roll', selfroll: 'Self Roll',
}

/** The chat messages a table keeps, the newest. */
export const CHAT_KEPT = 200
