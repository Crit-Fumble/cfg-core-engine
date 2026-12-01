import type { CreatureKind } from '../models/creature.ts'
import type { Disposition } from '../models/disposition.ts'

export const CREATURE_KINDS = ['npc', 'animal', 'monster'] as const
export const CREATURE_KIND_LABEL: Readonly<Record<CreatureKind, string>> = { npc: 'NPC', animal: 'Animal', monster: 'Monster' }
/** A creature's disposition while its Game Master sets none: a monster is hostile, anything else neutral. */
export const KIND_DISPOSITION: Readonly<Record<CreatureKind, Disposition>> = { npc: 'neutral', animal: 'neutral', monster: 'hostile' }

/** How far a creature hears a player speak, in squares. */
export const HEARING_SQUARES = 6
/** The most squares a creature that keeps away from a player wants between them. */
export const KEEP_AWAY_SQUARES = 6
