import type { CreatureKind } from '../types/creature.ts'
import type { Disposition } from '../types/disposition.ts'
import type { EveryOf } from '../types/lists.ts'

const creatureKinds = ['npc', 'animal', 'monster'] as const
export const CREATURE_KINDS: EveryOf<CreatureKind, typeof creatureKinds> = creatureKinds
export const CREATURE_KIND_LABEL: Readonly<Record<CreatureKind, string>> = { npc: 'NPC', animal: 'Animal', monster: 'Monster' }
/** A creature's disposition while its Game Master sets none: a monster is hostile, anything else neutral. */
export const KIND_DISPOSITION: Readonly<Record<CreatureKind, Disposition>> = { npc: 'neutral', animal: 'neutral', monster: 'hostile' }

/** How far a creature hears a player speak, in squares. */
export const HEARING_SQUARES = 6
/** The most squares a creature that keeps away from a player wants between them. */
export const KEEP_AWAY_SQUARES = 6
